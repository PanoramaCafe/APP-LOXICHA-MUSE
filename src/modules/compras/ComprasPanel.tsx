// Módulo «compras» (Bloque C): registrar compra a proveedor con recepción
// inmediata. Al guardar entra la mercancía al inventario de la sucursal
// con costo promedio ponderado; efectivo sale de caja (exige caja
// abierta), transferencia no mueve caja y crédito deja saldo con abonos.
// Reglas reales en la RPC register_purchase (migración 017); en demo, el
// espejo local etiquetado de application/finanzas.ts.
import { useMemo, useState } from 'react';
import type { PanelContext as Ctx } from '../../shared/panel';
import { money } from '../../shared/panel';
import { Icon } from '../../shared/icons';
import { scoped } from '../../infrastructure/repository';
import { uid, type PurchasePaymentMethod } from '../../domain/types';
import {
  purchaseBalance, purchasesCsv, supplierBalances,
} from '../../domain/finanzas';
import {
  cancelPurchaseDemo, registerPurchaseDemo,
  registerPurchasePaymentDemo,
} from '../../application/finanzas';
import {
  cancelPurchase, registerPurchase, registerPurchasePayment,
} from './services';
import '../../shared/finanzas.css';

const todayLocal = (): string =>
  new Date().toLocaleDateString('en-CA');
const fmtDay = (date: string): string =>
  new Date(`${date}T12:00:00`).toLocaleDateString('es-MX',
    { dateStyle: 'medium' });

const PAY_LABEL: Record<PurchasePaymentMethod, string> = {
  efectivo: 'Efectivo de caja',
  transferencia: 'Transferencia',
  credito: 'Crédito del proveedor',
};

interface LineState {
  key: string; productId: string; name: string; unit: string;
  isSupply: boolean; price: string; quantity: string; unitCost: string;
}
const emptyLine = (): LineState => ({
  key: uid(), productId: '', name: '', unit: 'pieza', isSupply: true,
  price: '', quantity: '1', unitCost: '',
});

function downloadCsv(name: string, content: string) {
  const url = URL.createObjectURL(
    new Blob([content], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

export function ComprasPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const suppliers = scoped(db, user, tenant.id, db.suppliers)
    .filter((s) => s.active);
  const products = scoped(db, user, tenant.id, db.products)
    .filter((p) => p.active && p.kind === 'producto')
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  const purchases = scoped(db, user, tenant.id, db.purchases ?? [])
    .sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate)
      || b.createdAt.localeCompare(a.createdAt));
  const balances = useMemo(
    () => supplierBalances(db, tenant.id, todayLocal()),
    [db, tenant.id]);
  const totalBalance = balances.reduce((a, b) => a + b.balance, 0);
  const overdue = balances.reduce((a, b) => a + b.overdue, 0);
  const cashOpen = db.cashSessions.some((c) => c.tenantId === tenant.id
    && c.branchId === ctx.branchId && c.status === 'abierta');
  const canEdit = ctx.canDo('compras.editar');
  const canCancel = ctx.canDo('compras.cancelar');
  const canCreateSupplier = ctx.canDo('proveedores.editar');
  const finanzasOff = ctx.source === 'supabase'
    && ctx.raw?.finanzasAvailable === false;

  const [supplierId, setSupplierId] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(todayLocal());
  const [paymentMethod, setPaymentMethod] =
    useState<PurchasePaymentMethod>('efectivo');
  const [dueDate, setDueDate] = useState('');
  const [invoiceRef, setInvoiceRef] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<LineState[]>([emptyLine()]);
  const [idempotencyKey, setIdempotencyKey] = useState(uid());
  const [openId, setOpenId] = useState<string | null>(null);

  const total = lines.reduce((a, l) =>
    a + Math.round((Number(l.quantity) || 0)
      * (Number(l.unitCost) || 0) * 100) / 100, 0);

  const setLine = (key: string, patch: Partial<LineState>) =>
    setLines((prev) => prev.map((l) =>
      l.key === key ? { ...l, ...patch } : l));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const items = lines.map((l) => ({
      productId: l.productId || undefined,
      name: l.productId ? undefined : l.name.trim(),
      unit: l.unit.trim() || 'pieza',
      isSupply: l.isSupply,
      price: Number(l.price) || 0,
      quantity: Number(l.quantity),
      unitCost: Number(l.unitCost),
    }));
    if (items.some((i) => (!i.productId && !i.name)
        || !(i.quantity > 0) || !(i.unitCost >= 0))) {
      ctx.notify('Revisa cada renglón: producto o insumo, cantidad mayor que cero y costo.');
      return;
    }
    if (!supplierId && !supplierName.trim()) {
      ctx.notify('Elige el proveedor o escribe su nombre.');
      return;
    }
    const reset = () => {
      setLines([emptyLine()]);
      setSupplierName(''); setInvoiceRef(''); setNotes('');
      setDueDate(''); setIdempotencyKey(uid());
    };
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => registerPurchase({
          storeId: tenant.id, branchId: ctx.branchId,
          supplierId: supplierId || null,
          supplierName: supplierId ? undefined : supplierName.trim(),
          purchaseDate, paymentMethod,
          dueDate: paymentMethod === 'credito' && dueDate ? dueDate : null,
          invoiceRef, notes,
          items: items.map((i) => ({
            product_id: i.productId ?? null, name: i.name, unit: i.unit,
            is_supply: i.isSupply, price: i.price,
            quantity: i.quantity, unit_cost: i.unitCost,
          })),
          idempotencyKey,
        }),
        paymentMethod === 'credito'
          ? 'Compra registrada a crédito: mercancía en inventario y saldo por pagar.'
          : 'Compra registrada: mercancía en inventario con su costo.',
      ).then((ok) => { if (ok) reset(); });
      return;
    }
    if (ctx.mutate((d) => {
      registerPurchaseDemo(d, {
        tenantId: tenant.id, branchId: ctx.branchId, userId: ctx.userId,
        supplierId: supplierId || undefined,
        supplierName: supplierId ? undefined : supplierName.trim(),
        purchaseDate, paymentMethod,
        dueDate: paymentMethod === 'credito' && dueDate ? dueDate : undefined,
        invoiceRef, notes, items,
      });
    })) {
      reset();
      ctx.notify('Compra registrada (demo): mercancía en inventario.');
    }
  };

  return (
    <section>
      <h1>Compras</h1>
      <p className="page-intro">
        Registra lo que compras a tus proveedores. Al guardar, la mercancía
        entra a tu inventario con su costo, para saber después cuánto te
        cuesta lo que vendes.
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

      {totalBalance > 0 && (
        <div className={`saldo-alerta${overdue > 0 ? ' vencido' : ''}`}
          role="status">
          <Icon name="alerta" size={18} />
          <span>
            Debes <strong>{money(totalBalance, tenant.currency)}</strong> a
            proveedores
            {overdue > 0
              && <> · <strong>{money(overdue, tenant.currency)} vencido</strong></>}
            . Abre la compra a crédito para registrar un abono.
          </span>
        </div>
      )}

      {canEdit && !finanzasOff && (
        <form className="card form" onSubmit={submit}>
          <h3>Registrar compra</h3>
          <div className="form-grid">
            <label>Proveedor
              <select value={supplierId}
                onChange={(e) => setSupplierId(e.target.value)}>
                <option value="">
                  {canCreateSupplier
                    ? 'Proveedor nuevo (escribe su nombre abajo)'
                    : 'Elige un proveedor'}
                </option>
                {suppliers.map((s) => (
                  <option key={s.id} value={s.id}>{s.name}</option>
                ))}
              </select>
            </label>
            {!supplierId && canCreateSupplier && (
              <label>Nombre del proveedor nuevo
                <input value={supplierName}
                  onChange={(e) => setSupplierName(e.target.value)}
                  placeholder="Ej. Abarrotes del centro" />
              </label>
            )}
            <label>Fecha de compra
              <input type="date" value={purchaseDate} required
                max={todayLocal()}
                onChange={(e) => setPurchaseDate(e.target.value)} />
            </label>
            <label>¿Cómo pagaste?
              <select value={paymentMethod}
                onChange={(e) => setPaymentMethod(
                  e.target.value as PurchasePaymentMethod)}>
                <option value="efectivo">Efectivo de caja</option>
                <option value="transferencia">Transferencia</option>
                <option value="credito">Crédito del proveedor (pago después)</option>
              </select>
              <span className="field-help">
                {paymentMethod === 'efectivo'
                  && (cashOpen
                    ? 'Saldrá de la caja abierta de esta sucursal.'
                    : 'Necesitas la caja abierta en esta sucursal.')}
                {paymentMethod === 'transferencia'
                  && 'Queda pagada; no mueve la caja.'}
                {paymentMethod === 'credito'
                  && 'Queda un saldo por pagar; registra abonos cuando pagues.'}
              </span>
            </label>
            {paymentMethod === 'credito' && (
              <label>Vence el (opcional)
                <input type="date" value={dueDate} min={purchaseDate}
                  onChange={(e) => setDueDate(e.target.value)} />
              </label>
            )}
            <label>Folio de factura o nota (opcional)
              <input value={invoiceRef}
                onChange={(e) => setInvoiceRef(e.target.value)} />
            </label>
          </div>

          <h4>¿Qué compraste?</h4>
          {lines.map((line, index) => (
            <div className="compra-linea" key={line.key}>
              <label>Producto o insumo
                <select value={line.productId}
                  onChange={(e) => setLine(line.key,
                    { productId: e.target.value })}>
                  <option value="">Nuevo (escribe su nombre abajo)</option>
                  {products.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}{p.isSupply ? ' (insumo)' : ''}
                      {` · quedan ${p.stock} ${p.unit}`}
                    </option>
                  ))}
                </select>
              </label>
              {!line.productId && (
                <>
                  <label>Nombre nuevo
                    <input value={line.name}
                      onChange={(e) => setLine(line.key,
                        { name: e.target.value })}
                      placeholder="Ej. Café en grano, tortillas, refresco…" />
                  </label>
                  <label className="check">
                    <input type="checkbox" checked={line.isSupply}
                      onChange={(e) => setLine(line.key,
                        { isSupply: e.target.checked })} />
                    Es insumo (no se vende: solo se usa o se consume)
                  </label>
                  {!line.isSupply && (
                    <label>Precio de venta
                      <input type="number" min="0" step="0.01"
                        inputMode="decimal" value={line.price}
                        onChange={(e) => setLine(line.key,
                          { price: e.target.value })} />
                    </label>
                  )}
                  <label>Unidad
                    <input value={line.unit}
                      onChange={(e) => setLine(line.key,
                        { unit: e.target.value })}
                      placeholder="pieza, kg, litro, caja…" />
                  </label>
                </>
              )}
              <div className="linea-grid">
                <label>Cantidad
                  <input type="number" min="0.001" step="0.001"
                    inputMode="decimal" required value={line.quantity}
                    onChange={(e) => setLine(line.key,
                      { quantity: e.target.value })} />
                </label>
                <label>Costo por unidad ($)
                  <input type="number" min="0" step="0.01"
                    inputMode="decimal" required value={line.unitCost}
                    onChange={(e) => setLine(line.key,
                      { unitCost: e.target.value })} />
                </label>
                <span className="field">
                  Total del renglón
                  <span className="linea-total">
                    {money(Math.round((Number(line.quantity) || 0)
                      * (Number(line.unitCost) || 0) * 100) / 100,
                    tenant.currency)}
                  </span>
                </span>
              </div>
              {lines.length > 1 && (
                <button type="button" className="ghost"
                  onClick={() => setLines((prev) =>
                    prev.filter((l) => l.key !== line.key))}>
                  Quitar renglón {index + 1}
                </button>
              )}
            </div>
          ))}
          <button type="button"
            onClick={() => setLines((prev) => [...prev, emptyLine()])}>
            + Agregar otro producto
          </button>
          <label>Nota (opcional)
            <input value={notes}
              onChange={(e) => setNotes(e.target.value)} />
          </label>
          <button className="primary big" type="submit"
            disabled={paymentMethod === 'efectivo' && !cashOpen}>
            Guardar compra · {money(total, tenant.currency)}
          </button>
          {paymentMethod === 'efectivo' && !cashOpen && (
            <p className="muted small">
              Abre la caja en el módulo Caja o elige otra forma de pago.
            </p>
          )}
        </form>
      )}
      {!canEdit && (
        <p className="notice warn"><Icon name="alerta" size={18} />
          <span>Tu perfil puede ver las compras, pero no registrarlas.
            Pide el permiso «compras.editar» al propietario.</span></p>
      )}

      {balances.length > 0 && (
        <div className="card">
          <h3>Saldo por proveedor</h3>
          <div className="lista-finanzas">
            {balances.map((b) => (
              <div className="fila-finanzas" key={b.supplierId}>
                <div className="principal">
                  <strong>{b.supplierName}</strong>
                  <div className="muted small">
                    {b.purchases} compra{b.purchases === 1 ? '' : 's'} a crédito
                    {b.nextDueDate
                      && ` · vence ${fmtDay(b.nextDueDate)}`}
                    {b.overdue > 0
                      && ` · vencido ${money(b.overdue, tenant.currency)}`}
                  </div>
                </div>
                <span className="monto">
                  {money(b.balance, tenant.currency)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <div className="row spread wrap">
          <h3>Compras registradas</h3>
          <button type="button" onClick={() => downloadCsv(
            `compras-${todayLocal()}.csv`,
            purchasesCsv(db, tenant.id, '2020-01-01', todayLocal()))}>
            Exportar CSV
          </button>
        </div>
        {purchases.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="compras" size={28} /></span>
            <strong>Aún no registras compras</strong>
            <p>Cuando compres mercancía o insumos, regístralo aquí:
              entrará a tu inventario con su costo.</p>
          </div>
        )}
        <div className="lista-finanzas">
          {purchases.map((purchase) => {
            const supplier = db.suppliers
              .find((s) => s.id === purchase.supplierId);
            const balance = purchaseBalance(purchase);
            const open = openId === purchase.id;
            const items = (db.purchaseItems ?? [])
              .filter((i) => i.purchaseId === purchase.id);
            const payments = (db.purchasePayments ?? [])
              .filter((p) => p.purchaseId === purchase.id)
              .sort((a, b) => a.paidOn.localeCompare(b.paidOn));
            return (
              <div key={purchase.id}>
                <div className={`fila-finanzas${purchase.status === 'cancelada' ? ' cancelada' : ''}`}>
                  <div className="principal">
                    <strong>{purchase.folio} · {supplier?.name ?? 'Proveedor'}</strong>
                    <div className="muted small">
                      {fmtDay(purchase.purchaseDate)} ·{' '}
                      {PAY_LABEL[purchase.paymentMethod]}
                      {purchase.status === 'cancelada' && ' · cancelada'}
                      {balance > 0
                        && ` · saldo ${money(balance, tenant.currency)}`}
                      {purchase.dueDate && balance > 0
                        && ` · vence ${fmtDay(purchase.dueDate)}`}
                    </div>
                  </div>
                  <span className="monto">
                    {money(purchase.total, tenant.currency)}
                  </span>
                  <span className="acciones">
                    <button type="button"
                      onClick={() => setOpenId(open ? null : purchase.id)}>
                      {open ? 'Cerrar' : 'Ver detalle'}
                    </button>
                  </span>
                </div>
                {open && (
                  <div className="detalle-compra">
                    {items.map((i) => (
                      <p key={i.id}>
                        {i.productName}{i.isSupply ? ' (insumo)' : ''}:{' '}
                        {i.quantity} {i.unit} ×{' '}
                        {money(i.unitCost, tenant.currency)} ={' '}
                        <strong>{money(i.lineTotal, tenant.currency)}</strong>
                      </p>
                    ))}
                    <p>
                      Total {money(purchase.total, tenant.currency)} ·
                      pagado {money(purchase.amountPaid, tenant.currency)} ·
                      saldo {money(balance, tenant.currency)}
                      {purchase.invoiceRef
                        && ` · factura/nota ${purchase.invoiceRef}`}
                    </p>
                    {purchase.notes && <p>Nota: {purchase.notes}</p>}
                    {purchase.status === 'cancelada' && (
                      <p>Cancelada{purchase.cancelReason
                        ? `: ${purchase.cancelReason}` : ''}.
                        El historial se conserva.</p>
                    )}
                    {payments.map((p) => (
                      <p key={p.id} className="muted">
                        Abono {fmtDay(p.paidOn)} ·{' '}
                        {p.method === 'efectivo'
                          ? 'efectivo de caja' : 'transferencia'} ·{' '}
                        {money(p.amount, tenant.currency)}
                        {p.status === 'revertido' && ' · revertido'}
                        {p.notes && ` · ${p.notes}`}
                      </p>
                    ))}
                    {canEdit && balance > 0 && !finanzasOff && (
                      <AbonoForm ctx={ctx} purchaseId={purchase.id}
                        balance={balance} cashOpen={cashOpen} />
                    )}
                    {canCancel && purchase.status === 'registrada'
                      && !finanzasOff && (
                      <CancelPurchaseForm ctx={ctx}
                        purchaseId={purchase.id} folio={purchase.folio} />
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

function AbonoForm({ ctx, purchaseId, balance, cashOpen }: {
  ctx: Ctx; purchaseId: string; balance: number; cashOpen: boolean;
}) {
  const [amount, setAmount] = useState('');
  const [method, setMethod] =
    useState<'efectivo' | 'transferencia'>('efectivo');
  const [paidOn, setPaidOn] = useState(todayLocal());
  const [key, setKey] = useState(uid());
  return (
    <form className="form inline" onSubmit={(e) => {
      e.preventDefault();
      const value = Number(amount);
      if (!(value > 0) || value > balance) {
        ctx.notify(`El abono debe ser mayor que cero y no pasar del saldo (${money(balance, ctx.tenant.currency)}).`);
        return;
      }
      if (ctx.runRemote) {
        void ctx.runRemote(
          () => registerPurchasePayment({
            purchaseId, amount: value, method, paidOn,
            idempotencyKey: key,
          }),
          'Abono registrado; el saldo se actualizó.',
        ).then((ok) => { if (ok) { setAmount(''); setKey(uid()); } });
        return;
      }
      if (ctx.mutate((d) => registerPurchasePaymentDemo(d, {
        tenantId: ctx.tenant.id, userId: ctx.userId, purchaseId,
        amount: value, method, paidOn,
      }))) {
        setAmount(''); setKey(uid());
        ctx.notify('Abono registrado (demo).');
      }
    }}>
      <label>Registrar abono ($)
        <input type="number" min="0.01" step="0.01" inputMode="decimal"
          required value={amount}
          onChange={(e) => setAmount(e.target.value)} />
      </label>
      <label>Cómo abonaste
        <select value={method}
          onChange={(e) => setMethod(
            e.target.value as 'efectivo' | 'transferencia')}>
          <option value="efectivo">Efectivo de caja</option>
          <option value="transferencia">Transferencia</option>
        </select>
      </label>
      <label>Fecha
        <input type="date" value={paidOn} max={todayLocal()} required
          onChange={(e) => setPaidOn(e.target.value)} />
      </label>
      <button className="primary" type="submit"
        disabled={method === 'efectivo' && !cashOpen}>
        Guardar abono
      </button>
      {method === 'efectivo' && !cashOpen && (
        <span className="muted small">
          Abre la caja para abonar en efectivo.
        </span>
      )}
    </form>
  );
}

function CancelPurchaseForm({ ctx, purchaseId, folio }: {
  ctx: Ctx; purchaseId: string; folio: string;
}) {
  const [reason, setReason] = useState('');
  return (
    <form className="form inline" onSubmit={(e) => {
      e.preventDefault();
      if (!reason.trim()) {
        ctx.notify('Escribe el motivo de la cancelación o devolución.');
        return;
      }
      if (!window.confirm(
        `¿Cancelar la compra ${folio}? Se revierte el inventario y el saldo; el historial se conserva.`)) {
        return;
      }
      if (ctx.runRemote) {
        void ctx.runRemote(
          () => cancelPurchase(purchaseId, reason.trim()),
          `Compra ${folio} cancelada; inventario y saldo revertidos.`,
        );
        return;
      }
      if (ctx.mutate((d) => cancelPurchaseDemo(
        d, ctx.tenant.id, purchaseId, ctx.userId, reason.trim()))) {
        ctx.notify(`Compra ${folio} cancelada (demo).`);
      }
    }}>
      <label>Cancelar / devolver: motivo
        <input value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Ej. mercancía dañada, error de captura…" />
      </label>
      <button className="danger" type="submit">Cancelar compra</button>
    </form>
  );
}
