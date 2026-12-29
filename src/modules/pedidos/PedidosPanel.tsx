// Módulo «pedidos» del panel (extraído de PanelApp.tsx en la
// modularización del Bloque B, sin cambiar comportamiento).
// Solo se importa desde el index público del módulo; ver
// docs/ARQUITECTURA_MODULAR.md.
import type { PanelContext as Ctx } from '../../shared/panel';
import { audit } from '../../application/services';
import { TRANSITIONS, payOperation, refundOperation, transitionOperation } from '../../domain/operations';
import { nowISO, uid, type DB, type OperationStatus } from '../../domain/types';
import { scoped } from '../../infrastructure/repository';
import { Icon } from '../../shared/icons';
import { fmtDate, money } from '../../shared/panel';
import { cancelOperationRemote, createOperation, payOperationRemote, refundOperationRemote, transitionOperationRemote, upsertProduct } from './services';
import { useState } from 'react';

export function PedidosPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products).filter((p) => p.active);
  const categories = scoped(db, user, tenant.id, db.categories);
  const ops = scoped(db, user, tenant.id, db.operations);
  // Las solicitudes nuevas (marketplace o internas) se atienden primero.
  const sortedOps = [...ops].sort((a, b) =>
    (a.status === 'solicitada' ? 0 : 1) - (b.status === 'solicitada' ? 0 : 1));
  const payMethodLabel: Record<string, string> = {
    efectivo: 'Efectivo en el negocio',
    tarjeta: 'Tarjeta en terminal del negocio',
    transferencia: 'Transferencia directa (verificar)',
  };
  const [cart, setCart] = useState<{ productId: string; quantity: number }[]>([]);
  const [channel, setChannel] = useState('mesa');
  const [table, setTable] = useState('Mesa 1');
  const [customer, setCustomer] = useState('');
  const [nowMs] = useState(() => Date.now());
  const add = (id: string) => setCart((c) => { const ex = c.find((x) => x.productId === id); return ex ? c.map((x) => x.productId === id ? { ...x, quantity: x.quantity + 1 } : x) : [...c, { productId: id, quantity: 1 }]; });
  const create = () => {
    const items = cart.map((c) => { const p = products.find((x) => x.id === c.productId)!; return { productId: p.id, name: p.name, quantity: c.quantity, unitPrice: p.price }; });
    if (ctx.runRemote) {
      const tableRow = ctx.raw?.restaurantTables.find(
        (t) => t.branch_id === ctx.branchId && t.name === table && t.is_active);
      void ctx.runRemote(() => createOperation({
        storeId: tenant.id, branchId: ctx.branchId, channel,
        customerName: customer || 'Cliente', tableId: tableRow?.id,
        userId: ctx.userId,
        items: items.map((i) => ({
          product_id: i.productId, product_name: i.name,
          quantity: i.quantity, unit_price: i.unitPrice,
        })),
      }), 'Pedido creado en Supabase (solicitado). Confírmalo para enviarlo a cocina.')
        .then((ok) => { if (ok) setCart([]); });
      return;
    }
    const ok = ctx.mutate((d) => {
      d.operations.unshift({ id: uid(), tenantId: tenant.id, branchId: ctx.branchId, type: 'pedido', channel,
        tableLabel: channel === 'mesa' ? table : 'Para llevar', customerName: customer || 'Cliente', items,
        total: items.reduce((a, i) => a + i.quantity * i.unitPrice, 0), status: 'solicitada', paymentStatus: 'pendiente',
        notes: '', history: [{ status: 'solicitada', at: nowISO(), userId: ctx.userId }], createdAt: nowISO(),
        folio: `P-${String(d.operations.filter((o) => o.tenantId === tenant.id).length + 1).padStart(4, '0')}` });
      audit(d, tenant.id, ctx.userId, 'pedido.crear', `${channel} ${channel === 'mesa' ? table : ''}`);
    });
    if (ok) { setCart([]); ctx.notify('Pedido creado (solicitado). Confírmalo para enviarlo a cocina.'); }
  };
  const act = (_opId: string, fn: (d: DB) => void, msg: string) => { if (ctx.mutate(fn)) ctx.notify(msg); };
  const actRemote = (opId: string, to: OperationStatus) => {
    if (!ctx.runRemote) return;
    void ctx.runRemote(
      () => to === 'cancelada'
        ? cancelOperationRemote(opId, 'Cancelación desde pedidos')
        : transitionOperationRemote(opId, to),
      to === 'cancelada'
        ? 'Operación cancelada en Supabase; efectos revertidos por la base.'
        : 'Estado actualizado en Supabase (RPC transition_operation).',
    );
  };
  const statusLabel: Record<string, string> = { solicitada: 'Nuevo', confirmada: 'Confirmado', en_ejecucion: 'En preparación', finalizada: 'Listo / entregado', rechazada: 'Rechazado', cancelada: 'Cancelado', vencida: 'Vencido' };
  const actionLabel: Record<string, string> = { confirmada: 'Confirmar pedido', en_ejecucion: 'Empezar preparación', finalizada: 'Marcar listo', rechazada: 'Rechazar', cancelada: 'Cancelar pedido', vencida: 'Marcar vencido' };
  const ago = (iso: string) => {
    const mins = Math.max(0, Math.round((nowMs - new Date(iso).getTime()) / 60000));
    if (mins < 1) return 'recién creado';
    if (mins < 60) return `hace ${mins} min`;
    const hrs = Math.floor(mins / 60);
    return hrs < 24 ? `hace ${hrs} h ${mins % 60} min` : fmtDate(iso);
  };
  return (
    <section><h1>Pedidos y cocina</h1>
      <p className="page-intro">Sigue cada pedido como en una app de delivery: nuevo, confirmado, en preparación y listo. El pago se controla por separado.</p>
      <div className="card"><h3>Menú digital (disponibilidad)</h3>
        {categories.map((cat) => (
          <div key={cat.id}><h4>{cat.name}</h4>
            {products.filter((p) => p.categoryId === cat.id).map((p) => (
              <div key={p.id} className="row spread"><span>{p.name} — {money(p.price, tenant.currency)} {p.available ? '' : '(no disponible)'}</span>
                <span className="row">
                  {ctx.canDo('productos.editar') && <button onClick={() => ctx.runRemote
                    ? void ctx.runRemote(() => upsertProduct({ id: p.id, store_id: tenant.id, name: p.name, is_available: !p.available }), 'Disponibilidad actualizada en Supabase.')
                    : ctx.mutate((d) => { const x = d.products.find((y) => y.id === p.id)!; x.available = !x.available; })}>{p.available ? 'Marcar no disponible' : 'Marcar disponible'}</button>}
                  <button disabled={!p.available || !ctx.canDo('operaciones.editar')} onClick={() => add(p.id)}>Agregar al pedido</button>
                </span></div>
            ))}</div>
        ))}
      </div>
      <div className="card form"><h3>Nuevo pedido</h3>
        <label>Canal<select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="mesa">Mesa / en establecimiento</option><option value="para_llevar">Para llevar</option><option value="mostrador">Mostrador</option></select></label>
        {channel === 'mesa' && <label>Mesa<select value={table} onChange={(e) => setTable(e.target.value)}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n}>Mesa {n}</option>)}</select></label>}
        <label>Cliente<input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Nombre (opcional)" /></label>
        {cart.map((c) => <p key={c.productId}>{products.find((p) => p.id === c.productId)?.name} × {c.quantity}</p>)}
        <button className="primary" disabled={cart.length === 0} onClick={create}>Crear pedido</button>
      </div>
      <div className="card"><h3>Comandas / cocina y pedidos</h3>
        {sortedOps.map((op) => (
          <article key={op.id} className="op">
            <div className="op-head"><strong>{op.folio} · {op.tableLabel} · {op.customerName}</strong><span className="kpi" style={{ fontSize: '1.15rem', margin: 0 }}>{money(op.total, tenant.currency)}</span></div>
            <p className="small">{op.items.map((i) => `${i.name} × ${i.quantity}`).join(' · ') || 'Sin artículos'}</p>
            {op.channel === 'marketplace' && (
              <p className="small">
                <span className="badge">Solicitud marketplace</span>{' '}
                {op.customerName}
                {op.customerPhone && (
                  <> · <a href={`tel:+52${op.customerPhone}`}>{op.customerPhone}</a></>
                )}
                {op.requestedPaymentMethod && (
                  <> · Pagará: <strong>{payMethodLabel[op.requestedPaymentMethod]}</strong></>
                )}
                <br />
                <span className="muted">
                  Sin cobro en la app: confirma o rechaza la solicitud; el
                  pago se registra aquí cuando cobres en el negocio.
                </span>
              </p>
            )}
            <p className="muted small">Pedido {ago(op.createdAt)} · {fmtDate(op.createdAt)}</p>
            <p className="row wrap" style={{ margin: '8px 0' }}>
              <span className={`status-pill ${op.status}`}>{statusLabel[op.status]}</span>
              <span className={`pay-pill ${op.paymentStatus}`}>{op.paymentStatus === 'pagada' ? 'Pagado' : op.paymentStatus === 'reembolsada' ? 'Reembolsado' : 'Pago pendiente'}</span>
            </p>
            <div className="row wrap">
              {TRANSITIONS[op.status].map((to) => (
                <button key={to} className={to === 'cancelada' || to === 'rechazada' ? 'danger' : ''} disabled={!ctx.canDo('operaciones.editar')} onClick={() => {
                  if ((to === 'cancelada' || to === 'rechazada') && !window.confirm(`¿${to === 'cancelada' ? 'Cancelar' : 'Rechazar'} el pedido ${op.folio}? Esta acción no se puede deshacer.`)) return;
                  if (ctx.runRemote) {
                    actRemote(op.id, to as OperationStatus);
                  } else {
                    act(op.id, (d) => {
                      const i = d.operations.findIndex((o) => o.id === op.id);
                      d.operations[i] = transitionOperation(d.operations[i], to as OperationStatus, ctx.userId);
                      audit(d, tenant.id, ctx.userId, 'operacion.transicion', `${op.folio}: ${op.status} → ${to}`);
                    }, `${op.folio}: ${statusLabel[to]}`);
                  }
                }}>{actionLabel[to] ?? statusLabel[to]}</button>
              ))}
              {op.paymentStatus === 'pendiente' && ['confirmada', 'en_ejecucion', 'finalizada'].includes(op.status) && (
                <button className="primary" disabled={!ctx.canDo('operaciones.editar')} onClick={() => ctx.runRemote
                  ? void ctx.runRemote(() => payOperationRemote({
                      storeId: tenant.id, operationId: op.id, amount: op.total,
                      userId: ctx.userId,
                      // Método que eligió el cliente, preseleccionado.
                      method: op.requestedPaymentMethod ?? 'efectivo',
                    }), `${op.folio} marcado pagado en Supabase.`)
                  : act(op.id, (d) => {
                  const i = d.operations.findIndex((o) => o.id === op.id);
                  d.operations[i] = payOperation(d.operations[i], ctx.userId);
                  audit(d, tenant.id, ctx.userId, 'operacion.pago', op.folio);
                }, `${op.folio} marcado pagado.`)}>Registrar pago{op.requestedPaymentMethod ? ` (${payMethodLabel[op.requestedPaymentMethod]})` : ''}</button>
              )}
              {op.paymentStatus === 'pagada' && (
                <button disabled={!ctx.canDo('operaciones.editar')} onClick={() => ctx.runRemote
                  ? void ctx.runRemote(() => refundOperationRemote(op.id), `${op.folio} marcado reembolsado en Supabase.`)
                  : act(op.id, (d) => {
                  const i = d.operations.findIndex((o) => o.id === op.id);
                  d.operations[i] = refundOperation(d.operations[i], ctx.userId);
                }, `${op.folio} reembolsado.`)}>Reembolsar</button>
              )}
            </div>
            <p className="muted small">Historial: {op.history.map((h) => `${h.status} ${fmtDate(h.at)}`).join(' → ')}</p>
          </article>
        ))}
        {ops.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="gastronomia" size={36} /></span>
            <strong>Sin pedidos en curso</strong>
            <p>Crea un pedido desde el menú de arriba: elige los platillos, la mesa o para llevar, y confírmalo para enviarlo a cocina.</p>
          </div>
        )}
      </div>
    </section>
  );
}
