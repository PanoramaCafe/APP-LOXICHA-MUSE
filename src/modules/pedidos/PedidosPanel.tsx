// Módulo «pedidos» del panel: bandeja de pedidos de clientes y cocina
// (docs/FLUJO_PEDIDO_CLIENTE.md §3 y §5). Entrantes destacados, aceptar /
// rechazar con motivo, preparación, listo según entrega, entregado y cobro
// registrado conectado a caja (efectivo exige caja abierta, igual que POS).
import type { PanelContext as Ctx } from '../../shared/panel';
import { audit } from '../../application/services';
import { TRANSITIONS, payOperation, refundOperation, transitionOperation } from '../../domain/operations';
import {
  nowISO, uid, type DB, type Operation, type OperationStatus,
  type PublicPaymentMethod,
} from '../../domain/types';
import {
  businessStatusLabel, businessWhatsAppMessage, FULFILLMENT_LABELS,
  readyLabel, telLink, whatsappLink,
} from '../../domain/orderFlow';
import { scoped } from '../../infrastructure/repository';
import { Icon } from '../../shared/icons';
import { fmtDate, money } from '../../shared/panel';
import {
  acknowledgeOrder, cancelOperationRemote, createOperation,
  payOperationRemote, refundOperationRemote, transitionOperationRemote,
  upsertProduct,
} from './services';
import { useEffect, useState } from 'react';
import './pedidos.css';

const PAY_METHOD_LABEL: Record<string, string> = {
  efectivo: 'Efectivo al recibir',
  tarjeta: 'Tarjeta en terminal del negocio',
  transferencia: 'Transferencia directa (verificar)',
  otro: 'Otro',
};

export function PedidosPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products).filter((p) => p.active);
  const categories = scoped(db, user, tenant.id, db.categories);
  const ops = scoped(db, user, tenant.id, db.operations);
  const priority = (op: Operation): number => {
    if (op.channel === 'marketplace' && op.status === 'solicitada'
        && !op.acknowledgedAt) return 0;
    if (op.status === 'solicitada') return 1;
    if (op.status === 'confirmada') return 2;
    if (op.status === 'en_ejecucion') return 3;
    if (op.status === 'lista') return 4;
    return 5;
  };
  const sortedOps = [...ops].sort((a, b) =>
    priority(a) - priority(b)
    || b.createdAt.localeCompare(a.createdAt));
  const incoming = sortedOps.filter((op) =>
    op.channel === 'marketplace' && op.status === 'solicitada'
    && !op.acknowledgedAt);
  const openCash = db.cashSessions.find((s) =>
    s.tenantId === tenant.id && s.branchId === ctx.branchId
    && s.status === 'abierta');
  const [cart, setCart] = useState<{ productId: string; variantId?: string; quantity: number }[]>([]);
  const [channel, setChannel] = useState('mesa');
  const [table, setTable] = useState('Mesa 1');
  const [customer, setCustomer] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pendingReason, setPendingReason] = useState<{
    opId: string; to: 'rechazada' | 'cancelada';
  } | null>(null);
  const [reason, setReason] = useState('');
  const [payMethodByOp, setPayMethodByOp] =
    useState<Record<string, PublicPaymentMethod | 'otro'>>({});

  // Bandeja viva: recarga silenciosa periódica en modo real (sin fingir
  // realtime; la alarma del panel usa su propia consulta cada 15 s).
  const refreshRemote = ctx.refreshRemote;
  useEffect(() => {
    if (!refreshRemote) return;
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
      void refreshRemote();
    }, 20_000);
    return () => window.clearInterval(timer);
  }, [refreshRemote]);

  const add = (id: string, variantId?: string) => setCart((c) => {
    const ex = c.find((x) => x.productId === id && x.variantId === variantId);
    return ex
      ? c.map((x) => (x.productId === id && x.variantId === variantId
        ? { ...x, quantity: x.quantity + 1 } : x))
      : [...c, { productId: id, variantId, quantity: 1 }];
  });
  const create = () => {
    const items = cart.map((c) => {
      const p = products.find((x) => x.id === c.productId)!;
      const v = c.variantId ? p.variants.find((x) => x.id === c.variantId) : undefined;
      return {
        productId: p.id, name: p.name, quantity: c.quantity,
        unitPrice: v ? v.price : p.price,
        variantId: v?.id, variantName: v?.name,
      };
    });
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
          variant_id: i.variantId ?? null, variant_name: i.variantName ?? null,
        })),
      }), 'Pedido creado en Supabase (solicitado). Acéptalo para enviarlo a cocina.')
        .then((ok) => { if (ok) setCart([]); });
      return;
    }
    const ok = ctx.mutate((d) => {
      d.operations.unshift({ id: uid(), tenantId: tenant.id, branchId: ctx.branchId, type: 'pedido', channel,
        tableLabel: channel === 'mesa' ? table : 'Para llevar', customerName: customer || 'Cliente', items,
        subtotal: items.reduce((a, i) => a + i.quantity * i.unitPrice, 0),
        deliveryFee: 0,
        total: items.reduce((a, i) => a + i.quantity * i.unitPrice, 0), status: 'solicitada', paymentStatus: 'pendiente',
        notes: '', history: [{ status: 'solicitada', at: nowISO(), userId: ctx.userId }], createdAt: nowISO(),
        folio: `P-${String(d.operations.filter((o) => o.tenantId === tenant.id).length + 1).padStart(4, '0')}` });
      audit(d, tenant.id, ctx.userId, 'pedido.crear', `${channel} ${channel === 'mesa' ? table : ''}`);
    });
    if (ok) { setCart([]); ctx.notify('Pedido creado (solicitado). Acéptalo para enviarlo a cocina.'); }
  };

  const act = (fn: (d: DB) => void, msg: string) => {
    if (ctx.mutate(fn)) ctx.notify(msg);
  };

  /** Transición demo con las mismas reglas que la RPC (motivo, alarma, cliente). */
  const transitionDemo = (op: Operation, to: OperationStatus, note = '') => {
    act((d) => {
      const i = d.operations.findIndex((o) => o.id === op.id);
      const current = d.operations[i];
      if (to === 'cancelada' && current.paymentStatus === 'pagada') {
        const cashPaid = d.cashMovements.some((m) =>
          m.operationId === current.id && m.type === 'venta_efectivo');
        const session = d.cashSessions.find((s) =>
          s.tenantId === tenant.id && s.branchId === current.branchId
          && s.status === 'abierta');
        if (cashPaid && !session) {
          throw new Error('Abre la caja de esta sucursal para registrar el reembolso en efectivo antes de cancelar. (Demostración)');
        }
        if (cashPaid && session) {
          d.cashMovements.unshift({
            id: uid(), tenantId: tenant.id, sessionId: session.id,
            type: 'salida', amount: current.total,
            reason: `Reembolso por cancelación ${current.folio} (demo)`,
            userId: ctx.userId, createdAt: nowISO(),
            operationId: current.id,
          });
        }
        current.paymentStatus = 'reembolsada';
      }
      const next = transitionOperation(current, to, ctx.userId);
      if ((to === 'rechazada' || to === 'cancelada') && note) {
        next.statusReason = note;
      }
      if (current.status === 'solicitada'
          && current.channel === 'marketplace' && !next.acknowledgedAt) {
        next.acknowledgedAt = nowISO();
        next.acknowledgedBy = ctx.userId;
      }
      if (to === 'confirmada' && current.channel === 'marketplace'
          && current.customerPhone && !next.customerId) {
        let linked = d.customers.find((c) =>
          c.tenantId === tenant.id && c.phone === current.customerPhone
          && c.active);
        if (!linked) {
          linked = {
            id: uid(), tenantId: tenant.id,
            name: current.customerName || 'Cliente',
            phone: current.customerPhone, email: '', notes: '',
            segment: '', active: true,
          };
          d.customers.push(linked);
        }
        next.customerId = linked.id;
      }
      d.operations[i] = next;
      audit(d, tenant.id, ctx.userId, 'operacion.transicion',
        `${op.folio}: ${op.status} → ${to}${note ? ` (${note})` : ''}`);
    }, `${op.folio}: ${businessStatusLabel(to, op.fulfillmentType)}${ctx.source === 'demo' ? ' (demostración)' : ''}`);
  };

  const transition = (op: Operation, to: OperationStatus, note = '') => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => to === 'cancelada'
          ? cancelOperationRemote(op.id, note)
          : transitionOperationRemote(op.id, to, note),
        to === 'cancelada'
          ? `${op.folio} cancelado; el cliente ve el motivo y la base revirtió cobro/caja si aplicaba.`
          : `${op.folio}: ${businessStatusLabel(to, op.fulfillmentType)} (Supabase).`,
      ).then((ok) => { if (ok) { setPendingReason(null); setReason(''); } });
      return;
    }
    transitionDemo(op, to, note);
    setPendingReason(null);
    setReason('');
  };

  const acknowledge = (op: Operation) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => acknowledgeOrder(op.id),
        `${op.folio} atendido: quedó registrado quién y cuándo; la alarma se detiene.`,
      );
      return;
    }
    act((d) => {
      const target = d.operations.find((o) => o.id === op.id);
      if (target && !target.acknowledgedAt) {
        target.acknowledgedAt = nowISO();
        target.acknowledgedBy = ctx.userId;
      }
      audit(d, tenant.id, ctx.userId, 'pedido.atendido', op.folio);
    }, `${op.folio} atendido (demostración): quedó registrado quién y cuándo.`);
  };

  const payMethodOf = (op: Operation): PublicPaymentMethod | 'otro' =>
    payMethodByOp[op.id] ?? op.requestedPaymentMethod ?? 'efectivo';

  const registerPayment = (op: Operation) => {
    const method = payMethodOf(op);
    if (method === 'efectivo' && !openCash) {
      ctx.notify('Abre la caja de esta sucursal antes de cobrar en efectivo (igual que en el POS).');
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => payOperationRemote({
          storeId: tenant.id, operationId: op.id, amount: op.total,
          userId: ctx.userId, method,
        }),
        method === 'efectivo'
          ? `${op.folio} cobrado en efectivo y registrado en caja (Supabase).`
          : `${op.folio} marcado cobrado (${PAY_METHOD_LABEL[method]}); sin movimiento de caja.`,
      );
      return;
    }
    act((d) => {
      const i = d.operations.findIndex((o) => o.id === op.id);
      d.operations[i] = payOperation(d.operations[i], ctx.userId);
      if (method === 'efectivo' && openCash) {
        d.cashMovements.unshift({
          id: uid(), tenantId: tenant.id, sessionId: openCash.id,
          type: 'venta_efectivo', amount: op.total,
          reason: `Cobro en efectivo del pedido ${op.folio} (demo)`,
          userId: ctx.userId, createdAt: nowISO(), operationId: op.id,
        });
      }
      audit(d, tenant.id, ctx.userId, 'operacion.pago',
        `${op.folio} ${method}`);
    }, method === 'efectivo'
      ? `${op.folio} cobrado en efectivo y registrado en caja (demostración).`
      : `${op.folio} marcado cobrado (${PAY_METHOD_LABEL[method]}, demostración); sin movimiento de caja.`);
  };

  const actionLabel = (op: Operation, to: OperationStatus): string => {
    switch (to) {
      case 'confirmada': return 'Aceptar pedido';
      case 'en_ejecucion': return 'Empezar preparación';
      case 'lista': return `Marcar listo · ${readyLabel(op.fulfillmentType)}`;
      case 'finalizada': return 'Entregado';
      case 'rechazada': return 'Rechazar con motivo';
      case 'cancelada': return 'Cancelar con motivo';
      case 'vencida': return 'Marcar vencido';
      default: return businessStatusLabel(to, op.fulfillmentType);
    }
  };

  const ago = (iso: string) => {
    const mins = Math.max(0, Math.round((nowMs - new Date(iso).getTime()) / 60000));
    if (mins < 1) return 'recién creado';
    if (mins < 60) return `hace ${mins} min`;
    const hrs = Math.floor(mins / 60);
    return hrs < 24 ? `hace ${hrs} h ${mins % 60} min` : fmtDate(iso);
  };

  const renderOperation = (op: Operation) => {
    const urgent = op.channel === 'marketplace'
      && op.status === 'solicitada' && !op.acknowledgedAt;
    const call = telLink(op.customerPhone);
    const whats = whatsappLink(
      op.customerPhone, businessWhatsAppMessage(tenant.name, op.folio));
    const acknowledgedByName = op.acknowledgedBy
      ? (db.users.find((u) => u.id === op.acknowledgedBy)?.name
        ?? 'una persona del equipo')
      : null;
    const canPay = op.paymentStatus === 'pendiente'
      && ['confirmada', 'en_ejecucion', 'lista', 'finalizada']
        .includes(op.status);
    return (
      <article key={op.id} className={`op${urgent ? ' urgent' : ''}`}>
        <div className="op-head">
          <strong>
            {op.folio} · {op.customerName}
            {op.fulfillmentType
              ? ` · ${FULFILLMENT_LABELS[op.fulfillmentType]}`
              : ` · ${op.tableLabel}`}
          </strong>
          <span className="kpi" style={{ fontSize: '1.15rem', margin: 0 }}>
            {money(op.total, tenant.currency)}
          </span>
        </div>
        {urgent && (
          <p role="alert"><strong>Pedido nuevo sin atender.</strong>{' '}
            Acéptalo, recházalo o marca «Ya lo estoy atendiendo» para
            detener la alarma.</p>
        )}
        <p className="small">
          {op.items.map((i) =>
            `${i.name}${i.variantName ? ` · ${i.variantName}` : ''} × ${i.quantity}${i.note ? ` (nota: ${i.note})` : ''}`,
          ).join(' · ') || 'Sin artículos'}
        </p>
        {op.channel === 'marketplace' && (
          <>
            <p className="small">
              <span className="badge">Pedido de cliente</span>{' '}
              {op.customerName}
              {op.customerPhone ? ` · ${op.customerPhone}` : ''}
              {op.requestedPaymentMethod && (
                <> · Pagará: <strong>{PAY_METHOD_LABEL[op.requestedPaymentMethod]}</strong></>
              )}
              {op.fulfillmentType === 'domicilio' && op.deliveryAddress && (
                <><br />Dirección: <strong>{op.deliveryAddress}</strong>
                  {op.deliveryReferences
                    ? ` · Referencias: ${op.deliveryReferences}` : ''}</>
              )}
              {op.fulfillmentType === 'comer_dentro' && (
                <><br />Mesa: <strong>{op.tableLabel || 'por asignar al aceptar'}</strong></>
              )}
              <br />
              <span className="muted">
                Sin cobro en la app: el pago se registra aquí cuando cobres
                al entregar. Efectivo exige caja abierta y genera
                movimiento de caja.
              </span>
            </p>
            {(call || whats) && (
              <p className="op-contact-actions">
                {call && <a href={call}>Llamar al cliente</a>}
                {whats && (
                  <a href={whats} target="_blank" rel="noreferrer">
                    WhatsApp al cliente
                  </a>
                )}
              </p>
            )}
          </>
        )}
        {(op.subtotal !== undefined || (op.deliveryFee ?? 0) > 0) && (
          <p className="small muted">
            Subtotal {money(op.subtotal ?? op.total, tenant.currency)}
            {(op.deliveryFee ?? 0) > 0
              ? ` · Envío ${money(op.deliveryFee ?? 0, tenant.currency)}`
              : ''}
            {' · '}Total {money(op.total, tenant.currency)}
          </p>
        )}
        {op.statusReason && (
          <p className="small">Motivo: <strong>{op.statusReason}</strong></p>
        )}
        {op.acknowledgedAt && (
          <p className="small muted">
            Atendido por {acknowledgedByName} · {fmtDate(op.acknowledgedAt)}
          </p>
        )}
        <p className="muted small">Pedido {ago(op.createdAt)} · {fmtDate(op.createdAt)}</p>
        <p className="row wrap" style={{ margin: '8px 0' }}>
          <span className={`status-pill ${op.status}`}>
            {businessStatusLabel(op.status, op.fulfillmentType)}
          </span>
          <span className={`pay-pill ${op.paymentStatus}`}>
            {op.paymentStatus === 'pagada' ? 'Pagado'
              : op.paymentStatus === 'reembolsada' ? 'Reembolsado'
                : 'Pago pendiente'}
          </span>
        </p>
        <div className="row wrap">
          {urgent && (
            <button type="button" className="primary"
              disabled={!ctx.canDo('operaciones.editar')}
              onClick={() => acknowledge(op)}>
              Ya lo estoy atendiendo
            </button>
          )}
          {TRANSITIONS[op.status]
            .filter((to) => to !== 'vencida' || op.channel !== 'marketplace')
            .map((to) => (
              <button key={to} type="button"
                className={to === 'cancelada' || to === 'rechazada' ? 'danger' : ''}
                disabled={!ctx.canDo('operaciones.editar')}
                onClick={() => {
                  if (to === 'rechazada' || to === 'cancelada') {
                    setPendingReason({ opId: op.id, to });
                    setReason('');
                    return;
                  }
                  transition(op, to);
                }}>
                {actionLabel(op, to)}
              </button>
            ))}
          {op.paymentStatus === 'pagada' && (
            <button type="button" disabled={!ctx.canDo('operaciones.editar')}
              onClick={() => ctx.runRemote
                ? void ctx.runRemote(() => refundOperationRemote(op.id), `${op.folio} marcado reembolsado en Supabase.`)
                : act((d) => {
                  const i = d.operations.findIndex((o) => o.id === op.id);
                  d.operations[i] = refundOperation(d.operations[i], ctx.userId);
                }, `${op.folio} reembolsado.`)}>
              Reembolsar
            </button>
          )}
        </div>
        {pendingReason?.opId === op.id && (
          <div className="op-reason-box">
            <label>
              {pendingReason.to === 'rechazada'
                ? 'Motivo del rechazo (lo verá el cliente)'
                : 'Motivo de la cancelación (lo verá el cliente)'}
              <input type="text" value={reason} maxLength={300}
                placeholder={pendingReason.to === 'rechazada'
                  ? 'Ej. Ya cerramos la cocina por hoy'
                  : 'Ej. Se acabó un ingrediente'}
                onChange={(e) => setReason(e.target.value)} />
            </label>
            <div className="row wrap">
              <button type="button" className="danger"
                disabled={!reason.trim()}
                onClick={() => transition(op, pendingReason.to, reason.trim())}>
                {pendingReason.to === 'rechazada'
                  ? 'Confirmar rechazo' : 'Confirmar cancelación'}
              </button>
              <button type="button"
                onClick={() => { setPendingReason(null); setReason(''); }}>
                Volver
              </button>
            </div>
          </div>
        )}
        {canPay && (
          <div className="op-pay-box">
            <label>
              Cobro al entregar:{' '}
              <select
                value={payMethodOf(op)}
                aria-label={`Método de cobro del pedido ${op.folio}`}
                onChange={(e) => setPayMethodByOp((current) => ({
                  ...current,
                  [op.id]: e.target.value as PublicPaymentMethod | 'otro',
                }))}>
                <option value="efectivo">Efectivo</option>
                <option value="tarjeta">Tarjeta en terminal</option>
                <option value="transferencia">Transferencia verificada</option>
                <option value="otro">Otro</option>
              </select>
            </label>
            <button type="button" className="primary"
              disabled={!ctx.canDo('operaciones.editar')
                || !ctx.canDo('ventas.crear')}
              onClick={() => registerPayment(op)}>
              Registrar cobro · {money(op.total, tenant.currency)}
            </button>
            {payMethodOf(op) === 'efectivo' && !openCash && (
              <span className="muted small" role="note">
                Abre la caja de esta sucursal antes de cobrar en efectivo.
              </span>
            )}
            {!ctx.canDo('ventas.crear') && (
              <span className="muted small">
                Tu perfil no tiene permiso para registrar cobros.
              </span>
            )}
          </div>
        )}
        <p className="muted small">
          Historial: {op.history.map((h) =>
            `${businessStatusLabel(h.status, op.fulfillmentType)} ${fmtDate(h.at)}`,
          ).join(' → ')}
        </p>
      </article>
    );
  };

  return (
    <section><h1>Pedidos y cocina</h1>
      <p className="page-intro">
        Bandeja de pedidos de clientes y comandas: orden recibida, aceptada,
        en preparación, listo según entrega y entregado. El cobro es un eje
        separado y se registra al entregar.
        {ctx.source === 'demo'
          ? ' Demostración: datos de ejemplo, nada real se guarda.'
          : ''}
      </p>
      <div className="card">
        <h3>
          Bandeja de pedidos
          {incoming.length > 0
            ? ` · ${incoming.length} nuevo${incoming.length === 1 ? '' : 's'} sin atender`
            : ''}
        </h3>
        {sortedOps.map(renderOperation)}
        {ops.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="gastronomia" size={36} /></span>
            <strong>Sin pedidos en curso</strong>
            <p>Cuando un cliente pida desde tu tienda pública aparecerá aquí como «Orden recibida» con alarma. También puedes crear un pedido interno abajo.</p>
          </div>
        )}
      </div>
            <div className="card form"><h3>Nuevo pedido</h3>
        <label>Canal<select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="mesa">Mesa / en establecimiento</option><option value="para_llevar">Para llevar</option><option value="mostrador">Mostrador</option></select></label>
        {channel === 'mesa' && <label>Mesa<select value={table} onChange={(e) => setTable(e.target.value)}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n}>Mesa {n}</option>)}</select></label>}
        <label>Cliente<input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Nombre (opcional)" /></label>
        {cart.map((c) => {
          const p = products.find((x) => x.id === c.productId);
          const v = c.variantId ? p?.variants.find((x) => x.id === c.variantId) : undefined;
          return (
            <p key={`${c.productId}-${c.variantId ?? ''}`}>
              {p?.name}{v ? ` · ${v.name}` : ''} × {c.quantity}
              {p ? ` — ${money((v ? v.price : p.price) * c.quantity, tenant.currency)}` : ''}
            </p>
          );
        })}
        <button className="primary" disabled={cart.length === 0} onClick={create}>Crear pedido</button>
      </div>
            <div className="card"><h3>Menú digital (disponibilidad)</h3>
        {categories.map((cat) => (
          <div key={cat.id}><h4>{cat.name}</h4>
            {products.filter((p) => p.categoryId === cat.id).map((p) => {
              const variants = p.variants.filter((v) => v.active);
              const from = variants.filter((v) => v.available).length > 0
                ? Math.min(...variants.filter((v) => v.available).map((v) => v.price))
                : p.price;
              return (
                <div key={p.id}>
                  <div className="row spread">
                    <span>{p.name} — {variants.length > 0
                      ? `desde ${money(from, tenant.currency)}`
                      : money(p.price, tenant.currency)}
                      {p.available ? '' : ' (no disponible)'}</span>
                    <span className="row">
                      {ctx.canDo('productos.editar') && <button onClick={() => ctx.runRemote
                        ? void ctx.runRemote(() => upsertProduct({ id: p.id, store_id: tenant.id, name: p.name, is_available: !p.available }), 'Disponibilidad actualizada en Supabase.')
                        : ctx.mutate((d) => { const x = d.products.find((y) => y.id === p.id)!; x.available = !x.available; })}>{p.available ? 'Marcar no disponible' : 'Marcar disponible'}</button>}
                      {variants.length === 0 && (
                        <button disabled={!p.available || !ctx.canDo('operaciones.editar')}
                          onClick={() => add(p.id)}>Agregar al pedido</button>
                      )}
                    </span>
                  </div>
                  {variants.length > 0 && (
                    <div className="row wrap" style={{ margin: '4px 0 10px' }}>
                      {variants.map((v) => (
                        <button key={v.id} type="button"
                          disabled={!p.available || !v.available || !ctx.canDo('operaciones.editar')}
                          onClick={() => add(p.id, v.id)}>
                          {v.name} · {money(v.price, tenant.currency)}
                          {v.available ? '' : ' · No disponible'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}</div>
        ))}
      </div>
    </section>
  );
}
