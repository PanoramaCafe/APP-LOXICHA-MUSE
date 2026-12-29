// Módulo «gastos» (Bloque C): registro rápido de gastos del negocio con
// categoría sencilla editable, forma de pago, nota y foto de comprobante
// privada opcional (bucket store-media, <tienda>/comprobantes/…; solo la
// ve quien tiene gastos.ver). Gastos recurrentes = plantilla mensual con
// recordatorio y registro manual del periodo; nunca se cobra solo.
// Reglas reales en las RPC de la migración 017; demo espejo etiquetada.
import { useMemo, useState } from 'react';
import type { PanelContext as Ctx } from '../../shared/panel';
import { money } from '../../shared/panel';
import { Icon } from '../../shared/icons';
import { ImageUploadField } from '../../shared/ImageUploadField';
import { useResolvedImage } from '../../shared/useResolvedImage';
import { scoped } from '../../infrastructure/repository';
import {
  uid, type Expense, type ExpensePaymentMethod,
} from '../../domain/types';
import {
  DEFAULT_EXPENSE_CATEGORIES, dueRecurringExpenses, expensesCsv,
} from '../../domain/finanzas';
import {
  cancelExpenseDemo, registerExpenseDemo,
  registerRecurringExpenseDemo,
} from '../../application/finanzas';
import { audit } from '../../application/services';
import {
  cancelExpense, registerExpense, registerRecurringExpense,
  upsertExpenseCategory, upsertRecurringExpense,
} from './services';
import '../../shared/finanzas.css';

const todayLocal = (): string =>
  new Date().toLocaleDateString('en-CA');
const fmtDay = (date: string): string =>
  new Date(`${date}T12:00:00`).toLocaleDateString('es-MX',
    { dateStyle: 'medium' });

const PAY_LABEL: Record<ExpensePaymentMethod, string> = {
  efectivo: 'Efectivo de caja',
  transferencia: 'Transferencia',
  tarjeta: 'Tarjeta',
  otro: 'Otro',
};

function downloadCsv(name: string, content: string) {
  const url = URL.createObjectURL(
    new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

export function GastosPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const categories = scoped(db, user, tenant.id,
    db.expenseCategories ?? [])
    .sort((a, b) => a.sortOrder - b.sortOrder
      || a.name.localeCompare(b.name, 'es'));
  const activeCategories = categories.filter((c) => c.active);
  const expenses = scoped(db, user, tenant.id, db.expenses ?? [])
    .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate)
      || b.createdAt.localeCompare(a.createdAt));
  const templates = scoped(db, user, tenant.id,
    db.recurringExpenses ?? []);
  const due = useMemo(
    () => dueRecurringExpenses(db, tenant.id, todayLocal()),
    [db, tenant.id]);
  const cashOpen = db.cashSessions.some((c) => c.tenantId === tenant.id
    && c.branchId === ctx.branchId && c.status === 'abierta');
  const canEdit = ctx.canDo('gastos.editar');
  const canCancel = ctx.canDo('gastos.cancelar');
  const finanzasOff = ctx.source === 'supabase'
    && ctx.raw?.finanzasAvailable === false;
  const monthTotal = expenses
    .filter((e) => e.status === 'registrado'
      && e.expenseDate.slice(0, 7) === todayLocal().slice(0, 7))
    .reduce((a, e) => a + e.amount, 0);

  const [categoryName, setCategoryName] = useState('Otros');
  const [newCategory, setNewCategory] = useState('');
  const [concept, setConcept] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(todayLocal());
  const [paymentMethod, setPaymentMethod] =
    useState<ExpensePaymentMethod>('efectivo');
  const [notes, setNotes] = useState('');
  const [receiptRef, setReceiptRef] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(uid());

  const categoryOptions = activeCategories.length > 0
    ? activeCategories.map((c) => c.name)
    : [...DEFAULT_EXPENSE_CATEGORIES];

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const value = Number(amount);
    const category = (newCategory.trim() || categoryName).trim();
    if (!category) {
      ctx.notify('Elige o escribe la categoría del gasto.');
      return;
    }
    if (!(value > 0)) {
      ctx.notify('El monto del gasto debe ser mayor que cero.');
      return;
    }
    const categoryRow = activeCategories.find((c) => c.name === category);
    const reset = () => {
      setAmount(''); setConcept(''); setNotes(''); setReceiptRef('');
      setNewCategory(''); setIdempotencyKey(uid());
    };
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => registerExpense({
          storeId: tenant.id, branchId: ctx.branchId,
          categoryId: categoryRow?.id ?? null,
          categoryName: categoryRow ? undefined : category,
          concept, amount: value, expenseDate, paymentMethod, notes,
          receiptRef: receiptRef || null, idempotencyKey,
        }),
        'Gasto registrado.',
      ).then((ok) => { if (ok) reset(); });
      return;
    }
    if (ctx.mutate((d) => {
      registerExpenseDemo(d, {
        tenantId: tenant.id, branchId: ctx.branchId, userId: ctx.userId,
        categoryId: categoryRow?.id, categoryName: category,
        concept, amount: value, expenseDate, paymentMethod, notes,
        receiptRef: receiptRef || undefined,
      });
    })) {
      reset();
      ctx.notify('Gasto registrado (demo).');
    }
  };

  return (
    <section>
      <h1>Gastos</h1>
      <p className="page-intro">
        Apunta renta, luz, gas, nómina y demás gastos. Así el reporte puede
        decirte cuánto ganas, no solo cuánto vendes.
        {ctx.source === 'demo'
          && ' Estás en la demostración: los cambios se guardan solo en este navegador.'}
      </p>

      {finanzasOff && (
        <p className="notice warn" role="alert">
          <Icon name="alerta" size={18} />
          <span>
            Compras y gastos aún no están activados en el servidor (falta
            aplicar la migración 017). No se guardará nada hasta activarlos;
            el resto del panel sigue funcionando.
          </span>
        </p>
      )}

      <div className="card finanzas-strip">
        <span className="dato">
          <span>Gastos de este mes</span>
          <strong>{money(monthTotal, tenant.currency)}</strong>
        </span>
        <span className="dato">
          <span>Recurrentes por registrar</span>
          <strong>{due.length}</strong>
        </span>
      </div>

      {due.length > 0 && canEdit && !finanzasOff && (
        <div className="card">
          <h3>Toca registrar</h3>
          <p className="muted small">
            Gastos de cada mes que ya llegaron a su fecha. Se registran
            cuando tú confirmas; nunca se cobran solos.
          </p>
          <div className="lista-finanzas">
            {due.map((item) => {
              const template = templates
                .find((t) => t.id === item.templateId);
              if (!template) return null;
              return (
                <div className="fila-finanzas" key={item.templateId}>
                  <div className="principal">
                    <strong>{template.concept}</strong>
                    <div className="muted small">
                      {template.categoryName} · {fmtDay(item.dueDate)} ·{' '}
                      {PAY_LABEL[template.paymentMethod]}
                    </div>
                  </div>
                  <span className="monto">
                    {money(template.amount, tenant.currency)}
                  </span>
                  <span className="acciones">
                    <button type="button" className="primary"
                      disabled={template.paymentMethod === 'efectivo'
                        && !cashOpen}
                      onClick={() => {
                        if (ctx.runRemote) {
                          void ctx.runRemote(
                            () => registerRecurringExpense(
                              template.id, item.periodKey),
                            `Gasto «${template.concept}» registrado.`,
                          );
                          return;
                        }
                        if (ctx.mutate((d) =>
                          registerRecurringExpenseDemo(
                            d, tenant.id, template.id, item.periodKey,
                            ctx.userId))) {
                          ctx.notify(
                            `Gasto «${template.concept}» registrado (demo).`);
                        }
                      }}>
                      Registrar
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
          {!cashOpen && due.some((item) => templates
            .find((t) => t.id === item.templateId)
            ?.paymentMethod === 'efectivo') && (
            <p className="muted small">
              Para registrar en efectivo, abre primero la caja.
            </p>
          )}
        </div>
      )}

      {canEdit && !finanzasOff && (
        <form className="card form" onSubmit={submit}>
          <h3>Registrar gasto</h3>
          <span className="field">Categoría
            <span className="chips-categoria">
              {categoryOptions.map((name) => (
                <button key={name} type="button"
                  className={!newCategory && categoryName === name
                    ? 'activa' : ''}
                  onClick={() => {
                    setCategoryName(name); setNewCategory('');
                  }}>
                  {name}
                </button>
              ))}
            </span>
          </span>
          <label>Otra categoría (opcional)
            <input value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
              placeholder="Ej. Internet, limpieza, permisos…" />
          </label>
          <div className="form-grid">
            <label>Monto ($)
              <input type="number" min="0.01" step="0.01"
                inputMode="decimal" required value={amount}
                onChange={(e) => setAmount(e.target.value)} />
            </label>
            <label>Fecha
              <input type="date" value={expenseDate} required
                max={todayLocal()}
                onChange={(e) => setExpenseDate(e.target.value)} />
            </label>
            <label>¿Cómo pagaste?
              <select value={paymentMethod}
                onChange={(e) => setPaymentMethod(
                  e.target.value as ExpensePaymentMethod)}>
                <option value="efectivo">Efectivo de caja</option>
                <option value="transferencia">Transferencia</option>
                <option value="tarjeta">Tarjeta</option>
                <option value="otro">Otro</option>
              </select>
              <span className="field-help">
                {paymentMethod === 'efectivo'
                  ? (cashOpen
                    ? 'Saldrá de la caja abierta de esta sucursal.'
                    : 'Necesitas la caja abierta en esta sucursal.')
                  : 'Queda registrado; no mueve la caja.'}
              </span>
            </label>
            <label>Concepto (opcional)
              <input value={concept}
                onChange={(e) => setConcept(e.target.value)}
                placeholder="Ej. Recibo de mayo, tanque de gas…" />
            </label>
          </div>
          <label>Nota (opcional)
            <input value={notes}
              onChange={(e) => setNotes(e.target.value)} />
          </label>
          <ImageUploadField
            label="Foto del comprobante (opcional, privada)"
            help="Solo la ve quien tiene permiso de gastos en tu negocio. Nunca se publica."
            value={receiptRef}
            onChange={setReceiptRef}
            storeId={tenant.id}
            kind="comprobantes"
            demo={ctx.source === 'demo'}
            allowUrl={false}
          />
          <button className="primary big" type="submit"
            disabled={paymentMethod === 'efectivo' && !cashOpen}>
            Guardar gasto{Number(amount) > 0
              ? ` · ${money(Number(amount), tenant.currency)}` : ''}
          </button>
        </form>
      )}
      {!canEdit && (
        <p className="notice warn"><Icon name="alerta" size={18} />
          <span>Tu perfil puede ver los gastos, pero no registrarlos.
            Pide el permiso «gastos.editar» al propietario.</span></p>
      )}

      {canEdit && !finanzasOff && (
        <RecurringTemplates ctx={ctx} categories={activeCategories} />
      )}
      {canEdit && !finanzasOff && (
        <CategoryEditor ctx={ctx} categories={categories} />
      )}

      <div className="card">
        <div className="row spread wrap">
          <h3>Gastos registrados</h3>
          <button type="button" onClick={() => downloadCsv(
            `gastos-${todayLocal()}.csv`,
            expensesCsv(db, tenant.id, '2020-01-01', todayLocal()))}>
            Exportar CSV
          </button>
        </div>
        {expenses.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="gastos" size={28} /></span>
            <strong>Aún no registras gastos</strong>
            <p>Empieza con la renta, la luz o el gas: cada gasto cuenta
              para saber tu utilidad.</p>
          </div>
        )}
        <div className="lista-finanzas">
          {expenses.map((expense) => (
            <ExpenseRow key={expense.id} ctx={ctx} expense={expense}
              canCancel={canCancel && !finanzasOff} />
          ))}
        </div>
      </div>
    </section>
  );
}

function ExpenseRow({ ctx, expense, canCancel }: {
  ctx: Ctx; expense: Expense; canCancel: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const receipt = useResolvedImage(expense.receiptRef ?? null);
  return (
    <div>
      <div className={`fila-finanzas${expense.status === 'cancelado' ? ' cancelada' : ''}`}>
        <div className="principal">
          <strong>
            {expense.categoryName}
            {expense.concept ? ` · ${expense.concept}` : ''}
          </strong>
          <div className="muted small">
            {fmtDay(expense.expenseDate)} ·{' '}
            {PAY_LABEL[expense.paymentMethod]}
            {expense.status === 'cancelado' && ' · cancelado'}
            {expense.receiptRef && ' · con comprobante'}
          </div>
        </div>
        <span className="monto">
          {money(expense.amount, ctx.tenant.currency)}
        </span>
        <span className="acciones">
          <button type="button" onClick={() => setOpen(!open)}>
            {open ? 'Cerrar' : 'Ver detalle'}
          </button>
        </span>
      </div>
      {open && (
        <div className="detalle-compra">
          {expense.notes && <p>Nota: {expense.notes}</p>}
          {expense.status === 'cancelado' && (
            <p>Cancelado{expense.cancelReason
              ? `: ${expense.cancelReason}` : ''}. El historial se conserva.</p>
          )}
          {receipt && (
            <p>
              <a href={receipt} target="_blank" rel="noreferrer">
                Ver foto del comprobante
              </a>
            </p>
          )}
          {canCancel && expense.status === 'registrado' && (
            <form className="form inline" onSubmit={(e) => {
              e.preventDefault();
              if (!reason.trim()) {
                ctx.notify('Escribe el motivo de la cancelación.');
                return;
              }
              if (!window.confirm(
                '¿Cancelar este gasto? Si fue en efectivo, el dinero regresa a la caja abierta; el historial se conserva.')) {
                return;
              }
              if (ctx.runRemote) {
                void ctx.runRemote(
                  () => cancelExpense(expense.id, reason.trim()),
                  'Gasto cancelado.',
                );
                return;
              }
              if (ctx.mutate((d) => cancelExpenseDemo(
                d, ctx.tenant.id, expense.id, ctx.userId, reason.trim()))) {
                ctx.notify('Gasto cancelado (demo).');
              }
            }}>
              <label>Cancelar: motivo
                <input value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Ej. error de captura…" />
              </label>
              <button className="danger" type="submit">
                Cancelar gasto
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

function RecurringTemplates({ ctx, categories }: {
  ctx: Ctx;
  categories: { id: string; name: string }[];
}) {
  const { db, tenant } = ctx;
  const templates = (db.recurringExpenses ?? [])
    .filter((t) => t.tenantId === tenant.id);
  const [concept, setConcept] = useState('');
  const [categoryName, setCategoryName] = useState(
    categories[0]?.name ?? 'Renta');
  const [amount, setAmount] = useState('');
  const [day, setDay] = useState('1');
  const [method, setMethod] =
    useState<ExpensePaymentMethod>('transferencia');

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const value = Number(amount);
    const dayNum = Math.min(28, Math.max(1, Number(day) || 1));
    if (!concept.trim() || !(value > 0)) {
      ctx.notify('Escribe el concepto y un monto mayor que cero.');
      return;
    }
    const category = categories.find((c) => c.name === categoryName);
    const reset = () => { setConcept(''); setAmount(''); };
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => upsertRecurringExpense({
          storeId: tenant.id, branchId: ctx.branchId,
          categoryId: category?.id ?? null, categoryName,
          concept: concept.trim(), amount: value, paymentMethod: method,
          dayOfMonth: dayNum, createdBy: ctx.userId,
        }),
        'Gasto de cada mes guardado; te avisaremos aquí cuando toque.',
      ).then((ok) => { if (ok) reset(); });
      return;
    }
    if (ctx.mutate((d) => {
      (d.recurringExpenses ??= []).push({
        id: uid(), tenantId: tenant.id, branchId: ctx.branchId,
        categoryId: category?.id, categoryName,
        concept: concept.trim(), amount: value, paymentMethod: method,
        dayOfMonth: dayNum, notes: '', active: true,
      });
      audit(d, tenant.id, ctx.userId, 'gasto.recurrente',
        `${concept.trim()} (demo)`);
    })) {
      reset();
      ctx.notify('Gasto de cada mes guardado (demo).');
    }
  };

  const toggle = (templateId: string, active: boolean) => {
    const template = templates.find((t) => t.id === templateId);
    if (!template) return;
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => upsertRecurringExpense({
          id: template.id, storeId: tenant.id,
          branchId: template.branchId,
          categoryId: template.categoryId ?? null,
          categoryName: template.categoryName,
          concept: template.concept, amount: template.amount,
          paymentMethod: template.paymentMethod,
          dayOfMonth: template.dayOfMonth, notes: template.notes,
          isActive: active,
        }),
        active ? 'Plantilla reactivada.' : 'Plantilla desactivada.',
      );
      return;
    }
    if (ctx.mutate((d) => {
      const row = (d.recurringExpenses ?? [])
        .find((t) => t.id === templateId);
      if (row) row.active = active;
    })) ctx.notify(active ? 'Plantilla reactivada (demo).'
      : 'Plantilla desactivada (demo).');
  };

  return (
    <div className="card">
      <h3>Gastos de cada mes</h3>
      <p className="muted small">
        Renta, luz, internet… La app te recuerda aquí cuando toca
        registrarlos; tú confirmas cada mes. Nada se cobra solo.
      </p>
      <div className="lista-finanzas">
        {templates.map((t) => (
          <div className={`fila-finanzas${t.active ? '' : ' cancelada'}`}
            key={t.id}>
            <div className="principal">
              <strong>{t.concept}</strong>
              <div className="muted small">
                {t.categoryName} · día {t.dayOfMonth} de cada mes ·{' '}
                {PAY_LABEL[t.paymentMethod]}
                {!t.active && ' · desactivado'}
              </div>
            </div>
            <span className="monto">{money(t.amount, tenant.currency)}</span>
            <span className="acciones">
              <button type="button"
                onClick={() => toggle(t.id, !t.active)}>
                {t.active ? 'Desactivar' : 'Reactivar'}
              </button>
            </span>
          </div>
        ))}
        {templates.length === 0 && (
          <p className="muted">Todavía no tienes gastos de cada mes.</p>
        )}
      </div>
      <form className="form" onSubmit={save}>
        <div className="form-grid">
          <label>Concepto
            <input value={concept}
              onChange={(e) => setConcept(e.target.value)}
              placeholder="Ej. Renta del local" required />
          </label>
          <label>Categoría
            <select value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}>
              {(categories.length > 0
                ? categories.map((c) => c.name)
                : [...DEFAULT_EXPENSE_CATEGORIES]).map((name) => (
                <option key={name} value={name}>{name}</option>
              ))}
            </select>
          </label>
          <label>Monto de cada mes ($)
            <input type="number" min="0.01" step="0.01"
              inputMode="decimal" required value={amount}
              onChange={(e) => setAmount(e.target.value)} />
          </label>
          <label>Día del mes (1 a 28)
            <input type="number" min="1" max="28" required value={day}
              onChange={(e) => setDay(e.target.value)} />
          </label>
          <label>Cómo se paga
            <select value={method}
              onChange={(e) => setMethod(
                e.target.value as ExpensePaymentMethod)}>
              <option value="transferencia">Transferencia</option>
              <option value="efectivo">Efectivo de caja</option>
              <option value="tarjeta">Tarjeta</option>
              <option value="otro">Otro</option>
            </select>
          </label>
        </div>
        <button className="primary" type="submit">
          Guardar gasto de cada mes
        </button>
      </form>
    </div>
  );
}

function CategoryEditor({ ctx, categories }: {
  ctx: Ctx;
  categories: { id: string; name: string; sortOrder: number;
    active: boolean }[];
}) {
  const { tenant } = ctx;
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');

  const saveCategory = (
    category: { id: string; name: string; sortOrder: number;
      active: boolean },
    patch: { name?: string; active?: boolean },
  ) => {
    const nextName = (patch.name ?? category.name).trim();
    if (!nextName) {
      ctx.notify('La categoría necesita un nombre.');
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => upsertExpenseCategory({
          id: category.id, storeId: tenant.id, name: nextName,
          sortOrder: category.sortOrder,
          isActive: patch.active ?? category.active,
        }),
        'Categoría actualizada. Los gastos ya registrados conservan su nombre.',
      ).then((ok) => { if (ok) setEditingId(null); });
      return;
    }
    if (ctx.mutate((d) => {
      const row = (d.expenseCategories ?? [])
        .find((c) => c.id === category.id);
      if (row) {
        row.name = nextName;
        if (patch.active !== undefined) row.active = patch.active;
      }
      audit(d, tenant.id, ctx.userId, 'gasto.categoria',
        `${nextName} (demo)`);
    })) {
      setEditingId(null);
      ctx.notify('Categoría actualizada (demo).');
    }
  };

  return (
    <details className="card">
      <summary><strong>Categorías de gasto</strong></summary>
      <p className="muted small">
        Renombra o desactiva categorías. Los gastos ya registrados
        conservan el nombre que tenían.
      </p>
      <div className="lista-finanzas">
        {categories.map((category) => (
          <div className={`fila-finanzas${category.active ? '' : ' cancelada'}`}
            key={category.id}>
            <div className="principal">
              {editingId === category.id ? (
                <input value={name} aria-label="Nombre de la categoría"
                  onChange={(e) => setName(e.target.value)} />
              ) : (
                <strong>{category.name}</strong>
              )}
              {!category.active && (
                <div className="muted small">Desactivada</div>
              )}
            </div>
            <span className="acciones">
              {editingId === category.id ? (
                <>
                  <button type="button" className="primary"
                    onClick={() => saveCategory(category, { name })}>
                    Guardar
                  </button>
                  <button type="button"
                    onClick={() => setEditingId(null)}>
                    Cancelar
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={() => {
                    setEditingId(category.id); setName(category.name);
                  }}>
                    Renombrar
                  </button>
                  <button type="button" onClick={() => saveCategory(
                    category, { active: !category.active })}>
                    {category.active ? 'Desactivar' : 'Reactivar'}
                  </button>
                </>
              )}
            </span>
          </div>
        ))}
        {categories.length === 0 && (
          <p className="muted">
            Se crearán las categorías básicas al registrar tu primer gasto.
          </p>
        )}
      </div>
    </details>
  );
}
