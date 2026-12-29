// Módulo «eventos» del panel (Bloque F): ventas por sesión, cupo
// restante total y por tipo, lista de asistentes, aceptar/rechazar,
// validar acceso por código/folio sin duplicar entrada, cancelar con
// reversa de caja si hubo cobro, cobro/anticipo/saldo en caja, venta
// manual en taquilla y configuración con plantilla $0. Sin pasarela.
import { useEffect, useRef, useState } from 'react';
import type { PanelContext as Ctx } from '../../shared/panel';
import { money } from '../../shared/panel';
import { ImageUploadField } from '../../shared/ImageUploadField';
import { audit } from '../../application/services';
import {
  DEFAULT_EVENT_SETTINGS, EVENT_TEMPLATES, OCCUPYING_STATUSES,
  balanceDue, bookingStatusBadge, canRegisterBookingPayment,
  eventBusinessLabel, eventChecklist, eventOrderTotal,
  eventSelectionFits, paymentStatusLabel, ticketCount,
  validateEventRequest, validateEventSettings,
  type TicketSelection,
} from '../../domain/alojamientoEventos';
import { localDateKey, normalizePhone10 } from '../../domain/agenda';
import { telLink, whatsappLink } from '../../domain/orderFlow';
import {
  nowISO, uid, type EventItem, type EventOrder, type EventSession,
  type EventSettings, type EventTicket, type EventTicketType,
  type Operation, type OperationStatus, type PublicPaymentMethod,
} from '../../domain/types';
import { scoped } from '../../infrastructure/repository';
import {
  PAY_METHOD_LABEL, balanceOf, demoBookingPayment,
  demoBookingTransition, fmtAppointmentWhen, fmtTime,
  newIdempotencyKey, paidAmountOf,
} from '../booking/bookingUi';
import {
  acknowledgeBooking, applyEventTemplate, cancelOperationRemote,
  createManualEventOrder, registerPartialPayment,
  saveEvent, saveEventSession, saveEventSettings, saveEventTicketType,
  transitionOperationRemote, updateEventPrivateNote, updateStore,
  validateEventAccess,
} from './services';
import '../booking/booking.css';

type Section = 'ventas' | 'acceso' | 'eventos' | 'reglas';
const PAY_METHODS: PublicPaymentMethod[] = [
  'efectivo', 'tarjeta', 'transferencia',
];

export function EventosPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const canEdit = ctx.canDo('eventos.editar');
  const canConfig = ctx.canDo('eventos.configurar');
  const available = ctx.source === 'demo'
    || ctx.raw?.alojamientoEventosAvailable !== false;

  const events = scoped(db, user, tenant.id, db.eventItems ?? [])
    .sort((a, b) => a.sortOrder - b.sortOrder
      || a.name.localeCompare(b.name));
  const sessions = scoped(db, user, tenant.id, db.eventSessions ?? [])
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const ticketTypes = scoped(db, user, tenant.id, db.eventTicketTypes ?? [])
    .sort((a, b) => a.sortOrder - b.sortOrder
      || a.name.localeCompare(b.name));
  const settings: EventSettings = (db.eventSettings ?? [])
    .find((s) => s.tenantId === tenant.id)
    ?? { tenantId: tenant.id, ...DEFAULT_EVENT_SETTINGS };
  const orders = scoped(db, user, tenant.id, db.eventOrders ?? []);
  const tickets = scoped(db, user, tenant.id, db.eventTickets ?? []);
  const operations = scoped(db, user, tenant.id, db.operations);
  const opById = new Map(operations.map((op) => [op.id, op]));
  const today = localDateKey(new Date());

  const [section, setSection] = useState<Section>('ventas');
  const [sessionFilter, setSessionFilter] = useState<string>('todas');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reasonFor, setReasonFor] = useState<{
    id: string; to: 'rechazada' | 'cancelada';
  } | null>(null);
  const [reason, setReason] = useState('');
  const [payMethodByOp, setPayMethodByOp] = useState<
    Record<string, PublicPaymentMethod | 'otro'>>({});
  const [payAmountByOp, setPayAmountByOp] = useState<
    Record<string, string>>({});
  const [noteDraft, setNoteDraft] = useState<Record<string, string>>({});
  const [showManual, setShowManual] = useState(false);
  const focusRef = useRef<HTMLElement | null>(null);

  const [handledFocus, setHandledFocus] = useState<string | null>(null);
  if (ctx.focusOperationId && ctx.focusOperationId !== handledFocus) {
    const target = orders.find(
      (o) => o.operationId === ctx.focusOperationId);
    if (target) {
      setHandledFocus(ctx.focusOperationId);
      setSection('ventas');
      setSessionFilter('todas');
      setSelectedId(target.id);
    }
  }
  useEffect(() => {
    if (!handledFocus) return;
    const timer = window.setTimeout(() => {
      focusRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [handledFocus]);

  const statusOf = (order: EventOrder) =>
    opById.get(order.operationId)!.status;
  const sortedOrders = [...orders]
    .filter((o) => opById.has(o.operationId))
    .sort((a, b) => a.sessionStartsAt.localeCompare(b.sessionStartsAt)
      || a.createdAt.localeCompare(b.createdAt));
  const visibleOrders = sessionFilter === 'todas'
    ? sortedOrders
    : sortedOrders.filter((o) => o.sessionId === sessionFilter);
  const newRequests = sortedOrders.filter((o) => {
    const op = opById.get(o.operationId)!;
    return op.status === 'solicitada' && !op.acknowledgedAt
      && o.channel === 'eventos_en_linea';
  });
  const todaySessions = sessions.filter((s) =>
    s.active && localDateKey(new Date(s.startsAt)) === today);
  const enteredCount = tickets.filter((t) => t.enteredAt).length;

  const soldForSession = (sessionId: string): number => {
    const orderIds = new Set(orders
      .filter((o) => o.sessionId === sessionId
        && OCCUPYING_STATUSES.has(statusOf(o)))
      .map((o) => o.id));
    return tickets.filter((t) => orderIds.has(t.orderId)).length;
  };
  const soldForType = (sessionId: string, typeId: string): number => {
    const orderIds = new Set(orders
      .filter((o) => o.sessionId === sessionId
        && OCCUPYING_STATUSES.has(statusOf(o)))
      .map((o) => o.id));
    return tickets.filter((t) => orderIds.has(t.orderId)
      && t.ticketTypeId === typeId).length;
  };

  // ---------------------------------------------------------- acciones ----
  const transition = (
    order: EventOrder, op: Operation,
    to: OperationStatus, note = '',
  ) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => to === 'cancelada'
          ? cancelOperationRemote(op.id, note)
          : transitionOperationRemote(op.id, to, note),
        to === 'cancelada'
          ? `${op.folio} cancelada; el cliente ve el motivo y la base revirtió cobro/caja si aplicaba.`
          : `${op.folio}: ${eventBusinessLabel(to)} (Supabase).`,
      ).then((ok) => {
        if (ok) { setReasonFor(null); setReason(''); }
      });
      return;
    }
    const ok = ctx.mutate((d) => {
      demoBookingTransition(d, tenant.id, ctx.userId, op.id, to, note,
        'eventos.transicion');
    });
    if (ok) {
      ctx.notify(`${op.folio}: ${eventBusinessLabel(to)} (demostración).`);
      setReasonFor(null); setReason('');
    }
    void order;
  };

  const acknowledge = (op: Operation) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => acknowledgeBooking(op.id),
        `${op.folio} atendida: quedó registrado quién y cuándo; la alarma se detiene.`,
      );
      return;
    }
    ctx.mutate((d) => {
      const target = d.operations.find((o) => o.id === op.id);
      if (target && !target.acknowledgedAt) {
        target.acknowledgedAt = nowISO();
        target.acknowledgedBy = ctx.userId;
      }
      audit(d, tenant.id, ctx.userId, 'eventos.atendida',
        `${op.folio} (demo)`);
    });
    ctx.notify(`${op.folio} atendida (demostración).`);
  };

  const registerPayment = (
    op: Operation, kind: 'anticipo' | 'cobro' | 'saldo',
  ) => {
    const method = payMethodByOp[op.id]
      ?? op.requestedPaymentMethod ?? 'efectivo';
    const balance = balanceOf(db, op);
    const rawAmount = payAmountByOp[op.id];
    const amount = kind === 'saldo'
      ? balance
      : rawAmount !== undefined && rawAmount !== ''
        ? Number(rawAmount) : balance;
    if (!Number.isFinite(amount) || amount <= 0) {
      ctx.notify('Escribe un monto mayor a $0 para registrar el cobro.');
      return;
    }
    if (amount > balance) {
      ctx.notify(`El monto supera el saldo pendiente (${money(balance, tenant.currency)}).`);
      return;
    }
    const openCash = db.cashSessions.find((s) =>
      s.tenantId === tenant.id && s.branchId === op.branchId
      && s.status === 'abierta');
    if (method === 'efectivo' && !openCash) {
      ctx.notify('Abre la caja de esta sucursal antes de cobrar en efectivo (igual que en pedidos).');
      return;
    }
    const label = kind === 'anticipo' ? 'Anticipo'
      : kind === 'saldo' ? 'Saldo' : 'Cobro';
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => registerPartialPayment({
          operationId: op.id, method, amount,
          idempotencyKey: newIdempotencyKey('pago-bol'), kind,
        }),
        method === 'efectivo'
          ? `${label} de ${money(amount, tenant.currency)} registrado en caja para ${op.folio} (Supabase).`
          : `${label} de ${money(amount, tenant.currency)} registrado para ${op.folio}; sin movimiento de caja.`,
      );
      return;
    }
    const ok = ctx.mutate((d) => {
      demoBookingPayment(d, tenant.id, ctx.userId, op.id, method,
        amount, kind, 'eventos.pago');
    });
    if (ok) {
      ctx.notify(`${label} de ${money(amount, tenant.currency)} registrado para ${op.folio} (demostración)${method === 'efectivo' ? ' y en caja' : '; sin movimiento de caja'}.`);
    }
  };

  const savePrivateNote = (order: EventOrder) => {
    const note = (noteDraft[order.id] ?? order.privateNote).trim();
    if (note.length > 500) {
      ctx.notify('La nota privada puede tener hasta 500 caracteres.');
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => updateEventPrivateNote({
          orderId: order.id, privateNote: note }),
        'Nota privada guardada. El cliente nunca la ve (Supabase).',
      );
      return;
    }
    ctx.mutate((d) => {
      const target = (d.eventOrders ?? []).find((o) => o.id === order.id);
      if (target) target.privateNote = note;
    });
    ctx.notify('Nota privada guardada (demostración). El cliente nunca la ve.');
  };

  if (!available) {
    return (
      <section>
        <h1>Eventos</h1>
        <p className="notice warn" role="alert">
          Alojamiento y eventos aún no están activados en el servidor
          (falta aplicar la migración 020). Tu panel y tus pedidos siguen
          funcionando igual; aquí no se guarda nada hasta que se active.
          No se muestran datos de demostración en su lugar.
        </p>
      </section>
    );
  }

  const renderOrder = (order: EventOrder) => {
    const op = opById.get(order.operationId)!;
    const urgent = op.status === 'solicitada' && !op.acknowledgedAt
      && order.channel === 'eventos_en_linea';
    const focused = ctx.focusOperationId === op.id;
    const selected = selectedId === order.id;
    const orderTickets = tickets.filter((t) => t.orderId === order.id);
    const entered = orderTickets.filter((t) => t.enteredAt).length;
    const paid = paidAmountOf(db, op.id);
    const balance = balanceDue(op.total, paid);
    const canPay = canRegisterBookingPayment(op.status, op.paymentStatus)
      && balance > 0;
    const call = telLink(op.customerPhone);
    const whats = whatsappLink(op.customerPhone,
      `Hola ${op.customerName || ''}, te escribimos de ${tenant.name} por tus boletos ${op.folio}.`);
    const history = sortedOrders.filter((other) =>
      other.id !== order.id
      && ((op.customerId
        && opById.get(other.operationId)?.customerId === op.customerId)
        || (op.customerPhone
          && normalizePhone10(
            opById.get(other.operationId)?.customerPhone ?? '')
            === normalizePhone10(op.customerPhone))));
    return (
      <article key={order.id}
        ref={focused ? (el) => { focusRef.current = el; } : undefined}
        aria-label={`Compra ${op.folio} de ${op.customerName || 'cliente'}`}
        className={`booking-card${urgent ? ' new' : ''}${focused ? ' focused' : ''}`}>
        <div className="booking-row">
          <span>
            <span className="booking-title">{order.eventName}</span>
            {' · '}{fmtAppointmentWhen(order.sessionStartsAt)}
          </span>
          <span className={`badge ${bookingStatusBadge(op.status)}`}>
            {eventBusinessLabel(op.status)}
          </span>
        </div>
        <p className="booking-sub">
          {op.folio} · {op.customerName || 'Cliente'}
          {op.customerPhone ? ` · ${op.customerPhone}` : ''}
          {' · '}{orderTickets.length}
          {orderTickets.length === 1 ? ' boleto' : ' boletos'}
          {entered > 0 ? ` · ${entered} ya entró` : ''}
          {' · '}{money(op.total, tenant.currency)}
          {' · '}{paymentStatusLabel(op.paymentStatus, op.total, paid)}
          {balance > 0 && op.paymentStatus !== 'reembolsada'
            ? ` · Saldo ${money(balance, tenant.currency)}` : ''}
          {' · '}{order.channel === 'eventos_en_linea'
            ? 'En línea' : 'Taquilla'}
        </p>
        {urgent && (
          <p className="notice error" role="alert">
            Compra nueva en línea sin atender. Ya aparta el cupo:
            acéptala, recházala con motivo o marca que la estás
            atendiendo. El acceso se habilita al aceptarla.
          </p>
        )}
        <div className="booking-actions">
          <button type="button" aria-expanded={selected}
            onClick={() => setSelectedId(selected ? null : order.id)}>
            {selected ? 'Cerrar detalle' : 'Ver detalle'}
          </button>
          {canEdit && op.status === 'solicitada' && (
            <button type="button" className="primary"
              onClick={() => transition(order, op, 'confirmada')}>
              Aceptar compra
            </button>
          )}
          {canEdit && urgent && (
            <button type="button" onClick={() => acknowledge(op)}>
              Ya la estoy atendiendo
            </button>
          )}
        </div>
        {selected && (
          <div>
            <dl className="op-detail-grid">
              <div><dt>Evento</dt><dd>{order.eventName}</dd></div>
              <div><dt>Sesión</dt>
                <dd>{fmtAppointmentWhen(order.sessionStartsAt)} – {fmtTime(order.sessionEndsAt)}</dd></div>
              {order.venue && (
                <div><dt>Lugar</dt><dd>{order.venue}</dd></div>
              )}
              <div><dt>Cliente</dt>
                <dd>{op.customerName || '—'}{op.customerPhone ? ` · ${op.customerPhone}` : ''}</dd></div>
              <div><dt>Total</dt><dd>{money(op.total, tenant.currency)}</dd></div>
              <div><dt>Cobrado</dt><dd>{money(paid, tenant.currency)}</dd></div>
              <div><dt>Saldo pendiente</dt>
                <dd>{money(balance, tenant.currency)}</dd></div>
              <div><dt>Método elegido</dt>
                <dd>{PAY_METHOD_LABEL[op.requestedPaymentMethod ?? 'efectivo']}</dd></div>
              {op.statusReason && (
                <div><dt>Motivo</dt><dd>{op.statusReason}</dd></div>
              )}
              {order.customerNote && (
                <div><dt>Nota del cliente</dt>
                  <dd>{order.customerNote}</dd></div>
              )}
            </dl>
            <strong>Boletos y códigos de acceso</strong>
            <ul>
              {orderTickets.map((ticket) => (
                <li key={ticket.id}>
                  {ticket.typeName} · {money(ticket.price, tenant.currency)}
                  {' · '}{ticket.enteredAt
                    ? `Ya entró (${fmtAppointmentWhen(ticket.enteredAt)})`
                    : 'Sin entrar'}
                  <div className="booking-code">{ticket.accessCode}</div>
                </li>
              ))}
            </ul>
            {(call || whats) && (
              <div className="booking-actions">
                {call && <a href={call}>Llamar al cliente</a>}
                {whats && (
                  <a href={whats} target="_blank" rel="noreferrer">
                    WhatsApp al cliente
                  </a>
                )}
              </div>
            )}
            {history.length > 0 && (
              <div>
                <strong>Historial del cliente</strong>
                <ul>
                  {history.slice(0, 8).map((other) => (
                    <li key={other.id}>
                      {fmtAppointmentWhen(other.sessionStartsAt)}
                      {' · '}{other.eventName}
                      {' · '}{eventBusinessLabel(statusOf(other))}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {canEdit && (
              <>
                <div className="booking-form">
                  <label>Nota privada del negocio (el cliente nunca la ve)
                    <textarea rows={2} maxLength={500}
                      value={noteDraft[order.id] ?? order.privateNote}
                      onChange={(e) => setNoteDraft({
                        ...noteDraft, [order.id]: e.target.value,
                      })} />
                  </label>
                </div>
                <div className="booking-actions">
                  <button type="button"
                    onClick={() => savePrivateNote(order)}>
                    Guardar nota privada
                  </button>
                </div>
              </>
            )}
            {canEdit && canPay && (
              <div className="booking-form">
                <p className="booking-note">
                  Sin pago en línea: registra aquí el cobro que recibas
                  de verdad. En efectivo entra a caja; con tarjeta o
                  transferencia no mueve caja.
                </p>
                <div className="booking-grid2">
                  <label>Método de cobro
                    <select
                      value={payMethodByOp[op.id]
                        ?? op.requestedPaymentMethod ?? 'efectivo'}
                      onChange={(e) => setPayMethodByOp({
                        ...payMethodByOp,
                        [op.id]: e.target.value as PublicPaymentMethod,
                      })}>
                      {PAY_METHODS.map((method) => (
                        <option key={method} value={method}>
                          {PAY_METHOD_LABEL[method]}
                        </option>
                      ))}
                      <option value="otro">{PAY_METHOD_LABEL.otro}</option>
                    </select>
                  </label>
                  <label>Monto a registrar
                    <input type="number" min="0" step="0.01"
                      inputMode="decimal" placeholder={String(balance)}
                      value={payAmountByOp[op.id] ?? ''}
                      onChange={(e) => setPayAmountByOp({
                        ...payAmountByOp, [op.id]: e.target.value,
                      })} />
                  </label>
                </div>
                <div className="booking-actions">
                  <button type="button"
                    onClick={() => registerPayment(op, 'cobro')}>
                    Registrar cobro
                  </button>
                  <button type="button" className="primary"
                    onClick={() => registerPayment(op, 'saldo')}>
                    Cobrar saldo completo ({money(balance, tenant.currency)})
                  </button>
                </div>
              </div>
            )}
            {canEdit && (
              <div className="booking-actions">
                {['confirmada', 'en_ejecucion'].includes(op.status) && (
                  <button type="button"
                    onClick={() => transition(order, op, 'finalizada')}>
                    Finalizar compra
                  </button>
                )}
                {op.status === 'confirmada' && (
                  <button type="button"
                    onClick={() => transition(order, op, 'no_asistio')}>
                    No asistió
                  </button>
                )}
                {op.status === 'solicitada' && (
                  <button type="button" className="danger"
                    onClick={() => {
                      setReasonFor({ id: order.id, to: 'rechazada' });
                      setReason('');
                    }}>
                    Rechazar con motivo
                  </button>
                )}
                {['solicitada', 'confirmada', 'en_ejecucion']
                  .includes(op.status) && (
                  <button type="button" className="danger"
                    onClick={() => {
                      setReasonFor({ id: order.id, to: 'cancelada' });
                      setReason('');
                    }}>
                    Cancelar / reembolso administrativo
                  </button>
                )}
              </div>
            )}
            {reasonFor?.id === order.id && (
              <div className="booking-form">
                <label>
                  {reasonFor.to === 'rechazada'
                    ? 'Motivo del rechazo (lo ve el cliente)'
                    : 'Motivo de la cancelación (lo ve el cliente)'}
                  <textarea rows={2} maxLength={300} value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Ej. Sesión cancelada por lluvia" />
                </label>
                <p className="booking-note">
                  Si ya hubo cobro, se revierte el pago y la caja por el
                  monto realmente cobrado (reembolso administrativo, sin
                  pasarela).
                </p>
                <div className="booking-actions">
                  <button type="button" className="primary"
                    disabled={!reason.trim()}
                    onClick={() => transition(
                      order, op, reasonFor.to, reason.trim())}>
                    Confirmar {reasonFor.to === 'rechazada'
                      ? 'rechazo' : 'cancelación'}
                  </button>
                  <button type="button"
                    onClick={() => setReasonFor(null)}>
                    Volver
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <section>
      <div className="booking-head">
        <h1>Eventos</h1>
        {ctx.source === 'demo' && (
          <span className="badge">Demostración etiquetada</span>
        )}
      </div>
      <div className="booking-stats">
        <div className="booking-stat">
          <strong>{newRequests.length}</strong>
          <span>Nuevas por atender</span>
        </div>
        <div className="booking-stat">
          <strong>{todaySessions.length}</strong>
          <span>Sesiones hoy</span>
        </div>
        <div className="booking-stat">
          <strong>{enteredCount}</strong>
          <span>Boletos ya entraron</span>
        </div>
      </div>
      <div className="booking-tabs" role="tablist"
        aria-label="Secciones de eventos">
        {([
          ['ventas', 'Ventas y asistentes'],
          ['acceso', 'Validar acceso'],
          ['eventos', 'Eventos y boletos'],
          ['reglas', 'Reglas'],
        ] as [Section, string][]).map(([key, label]) => (
          <button key={key} type="button" role="tab"
            aria-selected={section === key}
            className={section === key ? 'on' : ''}
            onClick={() => setSection(key)}>
            {label}
          </button>
        ))}
      </div>

      {section === 'ventas' && (
        <>
          <h3>Ventas por sesión y cupo restante</h3>
          {sessions.filter((s) => s.active).length === 0 ? (
            <p className="booking-note">
              Todavía no hay sesiones. Crea el evento, sus boletos y una
              sesión en «Eventos y boletos».
            </p>
          ) : sessions.filter((s) => s.active).map((session) => {
            const event = events.find((e) => e.id === session.eventId);
            const sold = soldForSession(session.id);
            const remaining = Math.max(
              0, session.capacityTotal - sold);
            const types = ticketTypes.filter(
              (t) => t.eventId === session.eventId && t.active);
            return (
              <article key={session.id} className="booking-card">
                <div className="booking-row">
                  <span className="booking-title">
                    {event?.name ?? 'Evento'} ·{' '}
                    {fmtAppointmentWhen(session.startsAt)}
                  </span>
                  <span className="badge">
                    {remaining} lugares restantes
                  </span>
                </div>
                <p className="booking-sub">
                  Vendidos {sold} de {session.capacityTotal}
                  {session.available ? '' : ' · Sesión no disponible'}
                </p>
                <ul>
                  {types.map((type) => {
                    const typeSold = soldForType(session.id, type.id);
                    const typeRemaining = Math.min(
                      remaining,
                      Math.max(0, type.quotaPerSession - typeSold));
                    return (
                      <li key={type.id}>
                        {type.name}: {typeSold} vendidos · quedan{' '}
                        {typeRemaining} (cupo {type.quotaPerSession})
                      </li>
                    );
                  })}
                </ul>
                <div className="booking-actions">
                  <button type="button"
                    onClick={() => setSessionFilter(session.id)}>
                    Ver asistentes de esta sesión
                  </button>
                </div>
              </article>
            );
          })}
          <h3>
            {sessionFilter === 'todas'
              ? 'Lista de asistentes (todas las sesiones)'
              : 'Asistentes de la sesión elegida'}
          </h3>
          <div className="booking-actions">
            <button type="button"
              onClick={() => setSessionFilter('todas')}>
              Ver todas
            </button>
            {canEdit && (
              <button type="button" className="primary"
                onClick={() => setShowManual(!showManual)}>
                {showManual ? 'Cerrar taquilla'
                  : 'Venta manual en taquilla'}
              </button>
            )}
          </div>
          {showManual && canEdit && (
            <ManualSaleForm ctx={ctx} events={events}
              sessions={sessions} ticketTypes={ticketTypes}
              soldForSession={soldForSession} soldForType={soldForType}
              onDone={() => setShowManual(false)} />
          )}
          {visibleOrders.length === 0 ? (
            <p className="booking-note">
              No hay compras en esta vista. Cuando un cliente compre en
              línea o vendas en taquilla, aparecerá aquí.
            </p>
          ) : visibleOrders.map(renderOrder)}
        </>
      )}

      {section === 'acceso' && (
        <AccessValidator ctx={ctx} canEdit={canEdit} orders={orders}
          tickets={tickets} opById={opById} />
      )}

      {section === 'eventos' && (
        <EventsConfig ctx={ctx} events={events} sessions={sessions}
          ticketTypes={ticketTypes} canConfig={canConfig}
          soldForSession={soldForSession} />
      )}

      {section === 'reglas' && (
        <RulesConfig ctx={ctx} events={events} sessions={sessions}
          ticketTypes={ticketTypes} settings={settings}
          canConfig={canConfig} />
      )}
    </section>
  );
}

// ------------------------------------------------------ validar acceso ----
function AccessValidator({ ctx, canEdit, orders, tickets, opById }: {
  ctx: Ctx;
  canEdit: boolean;
  orders: EventOrder[];
  tickets: EventTicket[];
  opById: Map<string, Operation>;
}) {
  const { tenant } = ctx;
  const [code, setCode] = useState('');
  const [result, setResult] = useState<string | null>(null);
  const [resultKind, setResultKind] = useState<'ok' | 'warn'>('ok');

  const validate = () => {
    const clean = code.trim();
    if (!clean) {
      ctx.notify('Escribe o pega el código del boleto o el folio de la compra.');
      return;
    }
    if (ctx.runRemote) {
      void (async () => {
        let detail: Awaited<ReturnType<typeof validateEventAccess>> | null =
          null;
        const ok = await ctx.runRemote!(async () => {
          detail = await validateEventAccess(
            { storeId: tenant.id, code: clean });
          return detail;
        }, 'Acceso validado.');
        if (ok && detail) {
          const d = detail as Awaited<
            ReturnType<typeof validateEventAccess>>;
          if (d.already_entered) {
            setResultKind('warn');
            setResult(`Ya entró: ${d.folio} (${d.customer_name}) ya tenía `
              + 'la entrada marcada. No se duplicó.');
          } else {
            setResultKind('ok');
            setResult(`Entrada marcada: ${d.folio} · ${d.event_name} · `
              + `${d.customer_name} · ${d.entered_count} boleto(s)`
              + (d.already_entered_count > 0
                ? ` (${d.already_entered_count} ya había entrado).`
                : '.'));
          }
          setCode('');
        }
      })();
      return;
    }
    // Demo: espeja al servidor (una sola entrada; segundo intento avisa).
    let message = '';
    let kind: 'ok' | 'warn' = 'ok';
    const ok = ctx.mutate((d) => {
      const allTickets = d.eventTickets ?? [];
      const byCode = allTickets.find((t) =>
        t.tenantId === tenant.id
        && t.accessCode.toLowerCase() === clean.toLowerCase());
      let order: EventOrder | undefined;
      let targets: EventTicket[] = [];
      if (byCode) {
        order = (d.eventOrders ?? []).find((o) => o.id === byCode.orderId);
        targets = [byCode];
      } else {
        const op = d.operations.find((o) =>
          o.tenantId === tenant.id && o.type === 'boleto'
          && (o.folio ?? '').toUpperCase() === clean.toUpperCase());
        if (op) {
          order = (d.eventOrders ?? [])
            .find((o) => o.operationId === op.id);
          targets = allTickets.filter((t) => t.orderId === order?.id);
        }
      }
      if (!order || targets.length === 0) {
        throw new Error('No se encontró ese código o folio en este establecimiento. (Demostración)');
      }
      const op = d.operations.find((o) => o.id === order!.operationId)!;
      if (op.status === 'solicitada') {
        throw new Error('Esta compra aún no está aceptada. Acéptala antes de dar acceso. (Demostración)');
      }
      if (!['confirmada', 'en_ejecucion'].includes(op.status)) {
        throw new Error(`Esta compra no da acceso (${eventBusinessLabel(op.status)}). (Demostración)`);
      }
      const fresh = targets.filter((t) => !t.enteredAt);
      const already = targets.length - fresh.length;
      for (const ticket of fresh) ticket.enteredAt = nowISO();
      if (fresh.length > 0 && op.status === 'confirmada') {
        op.status = 'en_ejecucion';
        op.history.push({ status: 'en_ejecucion', at: nowISO(),
          userId: ctx.userId });
      }
      audit(d, tenant.id, ctx.userId, 'eventos.acceso',
        `${op.folio}: ${fresh.length} entrada(s) (demo)`);
      if (fresh.length === 0) {
        kind = 'warn';
        message = `Ya entró: ${op.folio} (${op.customerName}) ya tenía la entrada marcada. No se duplicó.`;
      } else if (already > 0) {
        message = `Entrada marcada para ${fresh.length} boleto(s) de ${op.folio} (${op.customerName}). ${already} ya había entrado.`;
      } else {
        message = `Entrada marcada: ${op.folio} · ${order.eventName} · ${op.customerName} · ${fresh.length} boleto(s).`;
      }
    });
    if (ok) {
      setResult(message);
      setResultKind(kind);
      setCode('');
    }
    void orders; void tickets; void opById;
  };

  return (
    <article className="booking-card">
      <h3>Validar acceso en puerta</h3>
      <p className="booking-note">
        Escribe el código de un boleto o el folio completo de la compra
        (marca todos sus boletos restantes). Cada boleto entra una sola
        vez: el segundo intento avisa que ya entró y no duplica.
      </p>
      {!canEdit ? (
        <p className="booking-warn">
          Validar acceso requiere el permiso de operar eventos.
        </p>
      ) : (
        <div className="booking-form">
          <label>Código del boleto o folio (BOL-…)
            <input value={code} autoComplete="off"
              placeholder="Pega el código o escribe el folio"
              onChange={(e) => setCode(e.target.value)} />
          </label>
          <div className="booking-actions">
            <button type="button" className="primary" onClick={validate}>
              Marcar entrada
            </button>
          </div>
        </div>
      )}
      {result && (
        <p className={resultKind === 'ok' ? 'booking-ok' : 'booking-warn'}
          role="status">
          {result}
        </p>
      )}
    </article>
  );
}

// ---------------------------------------------------------- taquilla ------
function ManualSaleForm({ ctx, events, sessions, ticketTypes,
  soldForSession, soldForType, onDone }: {
  ctx: Ctx;
  events: EventItem[];
  sessions: EventSession[];
  ticketTypes: EventTicketType[];
  soldForSession: (sessionId: string) => number;
  soldForType: (sessionId: string, typeId: string) => number;
  onDone: () => void;
}) {
  const { tenant } = ctx;
  const [nowMs] = useState(() => Date.now());
  const usableSessions = sessions.filter((s) => s.active
    && new Date(s.endsAt).getTime() > nowMs);
  const [sessionId, setSessionId] = useState(usableSessions[0]?.id ?? '');
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [method, setMethod] = useState<PublicPaymentMethod>('efectivo');
  const [note, setNote] = useState('');
  const [key] = useState(() => newIdempotencyKey('bol-manual'));
  const session = usableSessions.find((s) => s.id === sessionId);
  const types = session
    ? ticketTypes.filter((t) => t.eventId === session.eventId && t.active)
    : [];
  const selections: TicketSelection[] = types
    .map((t) => ({
      ticketTypeId: t.id,
      quantity: Number(quantities[t.id] ?? 0),
    }))
    .filter((s) => s.quantity > 0);
  const total = eventOrderTotal(selections, types);

  const submit = () => {
    if (!session) { ctx.notify('Elige una sesión vigente.'); return; }
    const errors = validateEventRequest({
      selections, customerName: name, customerPhone: phone,
      paymentMethod: method, paymentMethods: PAY_METHODS, note,
    });
    if (errors.length > 0) { ctx.notify(errors[0]); return; }
    const fits = eventSelectionFits({
      selections,
      sessionRemaining: Math.max(
        0, session.capacityTotal - soldForSession(session.id)),
      remainingByType: new Map(types.map((t) => [
        t.id,
        Math.max(0, t.quotaPerSession - soldForType(session.id, t.id)),
      ])),
    });
    if (!fits) {
      ctx.notify('Ya no hay cupo suficiente en esa sesión para esa cantidad.');
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => createManualEventOrder({
          storeId: tenant.id, branchId: ctx.branchId,
          sessionId: session.id,
          selections: selections.map((s) => ({
            ticket_type_id: s.ticketTypeId, quantity: s.quantity })),
          customerName: name.trim(), customerPhone: phone,
          paymentMethod: method, note: note.trim(),
          idempotencyKey: key,
        }),
        'Venta en taquilla creada y aceptada (Supabase).',
      ).then((ok) => { if (ok) onDone(); });
      return;
    }
    const event = events.find((e) => e.id === session.eventId);
    const ok = ctx.mutate((d) => {
      const opId = uid();
      const orderId = uid();
      const folio = `BOL-${String(
        d.operations.filter((o) => o.tenantId === tenant.id
          && o.type === 'boleto').length + 1).padStart(6, '0')}`;
      const phone10 = normalizePhone10(phone);
      let customer = d.customers.find((c) =>
        c.tenantId === tenant.id && c.active
        && normalizePhone10(c.phone) === phone10);
      if (!customer) {
        customer = {
          id: uid(), tenantId: tenant.id, name: name.trim(),
          phone: phone10, email: '', notes: '', segment: '',
          active: true,
        };
        d.customers.push(customer);
      }
      d.operations.unshift({
        id: opId, tenantId: tenant.id, branchId: ctx.branchId,
        type: 'boleto', channel: 'eventos_manual', tableLabel: 'Eventos',
        customerId: customer.id, customerName: name.trim(),
        customerPhone: phone10, requestedPaymentMethod: method,
        items: selections.map((s) => {
          const type = types.find((t) => t.id === s.ticketTypeId)!;
          return { productId: '', name: type.name,
            quantity: s.quantity, unitPrice: type.price };
        }),
        total, status: 'confirmada', paymentStatus: 'pendiente',
        notes: '', folio,
        history: [{ status: 'confirmada', at: nowISO(),
          userId: ctx.userId }],
        createdAt: nowISO(), acknowledgedAt: nowISO(),
        acknowledgedBy: ctx.userId,
      });
      (d.eventOrders ??= []).unshift({
        id: orderId, tenantId: tenant.id, branchId: ctx.branchId,
        operationId: opId, eventId: session.eventId,
        sessionId: session.id, eventName: event?.name ?? 'Evento',
        venue: event?.venue ?? '', sessionStartsAt: session.startsAt,
        sessionEndsAt: session.endsAt, customerNote: note.trim(),
        privateNote: '', channel: 'eventos_manual',
        createdAt: nowISO(),
      });
      for (const selection of selections) {
        const type = types.find((t) => t.id === selection.ticketTypeId)!;
        for (let i = 0; i < selection.quantity; i += 1) {
          (d.eventTickets ??= []).push({
            id: uid(), tenantId: tenant.id, orderId, operationId: opId,
            ticketTypeId: type.id, typeName: type.name,
            price: type.price,
            accessCode: globalThis.crypto?.randomUUID
              ? globalThis.crypto.randomUUID() : uid(),
          });
        }
      }
      audit(d, tenant.id, ctx.userId, 'eventos.taquilla',
        `${folio} (demo)`);
    });
    if (ok) {
      ctx.notify('Venta en taquilla creada y aceptada (demostración).');
      onDone();
    }
  };

  return (
    <article className="booking-card">
      <h3>Venta manual en taquilla</h3>
      <p className="booking-note">
        Nace aceptada y respeta el cupo total y por tipo. Permite sesión
        ya iniciada si aún no termina.
      </p>
      <div className="booking-form">
        <label>Sesión
          <select value={sessionId}
            onChange={(e) => setSessionId(e.target.value)}>
            {usableSessions.map((s) => (
              <option key={s.id} value={s.id}>
                {events.find((e) => e.id === s.eventId)?.name ?? 'Evento'}
                {' · '}{fmtAppointmentWhen(s.startsAt)}
              </option>
            ))}
          </select>
        </label>
        {types.map((type) => (
          <label key={type.id}>
            {type.name} · {money(type.price, tenant.currency)}
            {' · quedan '}{Math.min(
              Math.max(0, (session?.capacityTotal ?? 0)
                - (session ? soldForSession(session.id) : 0)),
              Math.max(0, type.quotaPerSession
                - (session ? soldForType(session.id, type.id) : 0)))}
            <input type="number" min="0" max="20" inputMode="numeric"
              value={quantities[type.id] ?? '0'}
              onChange={(e) => setQuantities({
                ...quantities, [type.id]: e.target.value })} />
          </label>
        ))}
        <div className="booking-grid2">
          <label>Nombre del cliente
            <input value={name} maxLength={80}
              onChange={(e) => setName(e.target.value)} />
          </label>
          <label>Teléfono (10 dígitos)
            <input value={phone} inputMode="tel" maxLength={20}
              onChange={(e) => setPhone(e.target.value)} />
          </label>
        </div>
        <label>Método de pago
          <select value={method}
            onChange={(e) => setMethod(
              e.target.value as PublicPaymentMethod)}>
            {PAY_METHODS.map((m) => (
              <option key={m} value={m}>{PAY_METHOD_LABEL[m]}</option>
            ))}
          </select>
        </label>
        <label>Nota (opcional)
          <textarea rows={2} maxLength={300} value={note}
            onChange={(e) => setNote(e.target.value)} />
        </label>
        <p className="booking-note" role="status">
          {ticketCount(selections)} boleto(s) · Total{' '}
          {money(total, tenant.currency)}
        </p>
        <div className="booking-actions">
          <button type="button" className="primary" onClick={submit}>
            Vender en taquilla
          </button>
        </div>
      </div>
    </article>
  );
}

// ------------------------------------------------------ configuración -----
function EventsConfig({ ctx, events, sessions, ticketTypes, canConfig,
  soldForSession }: {
  ctx: Ctx;
  events: EventItem[];
  sessions: EventSession[];
  ticketTypes: EventTicketType[];
  canConfig: boolean;
  soldForSession: (sessionId: string) => number;
}) {
  const { tenant } = ctx;
  const [editingEvent, setEditingEvent] = useState<string | null>(null);
  const [eventForm, setEventForm] = useState({
    name: '', description: '', venue: '', imageRef: '',
    available: false, active: true,
  });
  const [sessionForm, setSessionForm] = useState({
    eventId: '', startsAt: '', endsAt: '', capacityTotal: '50',
    available: true,
  });
  const [typeForm, setTypeForm] = useState({
    eventId: '', name: '', price: '0', quotaPerSession: '50',
    available: false,
  });

  const startEditEvent = (event?: EventItem) => {
    setEditingEvent(event?.id ?? 'nuevo');
    setEventForm(event ? {
      name: event.name, description: event.description,
      venue: event.venue, imageRef: event.imageUrl ?? '',
      available: event.available, active: event.active,
    } : {
      name: '', description: '', venue: '', imageRef: '',
      available: false, active: true,
    });
  };

  const saveEventForm = () => {
    if (eventForm.name.trim().length < 2) {
      ctx.notify('Escribe el nombre del evento.');
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => saveEvent({
          storeId: tenant.id, branchId: ctx.branchId,
          eventId: editingEvent === 'nuevo' ? null : editingEvent,
          name: eventForm.name.trim(),
          description: eventForm.description.trim(),
          venue: eventForm.venue.trim(),
          imageRef: eventForm.imageRef || null,
          available: eventForm.available, active: eventForm.active,
        }),
        'Evento guardado (Supabase).',
      ).then((ok) => { if (ok) setEditingEvent(null); });
      return;
    }
    const ok = ctx.mutate((d) => {
      const list = (d.eventItems ??= []);
      if (editingEvent === 'nuevo') {
        list.push({
          id: uid(), tenantId: tenant.id, branchId: ctx.branchId,
          name: eventForm.name.trim(),
          description: eventForm.description.trim(),
          venue: eventForm.venue.trim(),
          imageUrl: eventForm.imageRef || undefined,
          available: eventForm.available, active: eventForm.active,
          sortOrder: list.length,
        });
      } else {
        const target = list.find((e) => e.id === editingEvent);
        if (target) Object.assign(target, {
          name: eventForm.name.trim(),
          description: eventForm.description.trim(),
          venue: eventForm.venue.trim(),
          imageUrl: eventForm.imageRef || undefined,
          available: eventForm.available, active: eventForm.active,
        });
      }
      audit(d, tenant.id, ctx.userId, 'eventos.evento',
        `${eventForm.name.trim()} (demo)`);
    });
    if (ok) {
      ctx.notify('Evento guardado (demostración).');
      setEditingEvent(null);
    }
  };

  const applyTemplate = (templateId: string, label: string) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => applyEventTemplate({
          storeId: tenant.id, branchId: ctx.branchId, templateId }),
        `Plantilla ${label} aplicada: evento y boletos en $0/no disponibles, sin sesión (la fecha la pones tú) (Supabase).`,
      );
      return;
    }
    const template = EVENT_TEMPLATES.find((t) => t.id === templateId);
    if (!template) return;
    let created = false;
    const ok = ctx.mutate((d) => {
      const list = (d.eventItems ??= []);
      let event = list.find((e) => e.tenantId === tenant.id
        && e.name.toLowerCase() === template.eventName.toLowerCase());
      if (!event) {
        event = {
          id: uid(), tenantId: tenant.id, branchId: ctx.branchId,
          name: template.eventName,
          description: template.eventDescription,
          venue: template.venue, available: false, active: true,
          sortOrder: list.length,
        };
        list.push(event);
        created = true;
      }
      const types = (d.eventTicketTypes ??= []);
      for (const item of template.ticketTypes) {
        if (types.some((t) => t.eventId === event!.id
            && t.name.toLowerCase() === item.name.toLowerCase())) continue;
        types.push({
          id: uid(), tenantId: tenant.id, eventId: event.id,
          name: item.name, price: 0,
          quotaPerSession: item.quotaPerSession,
          available: false, active: true, sortOrder: types.length,
        });
        created = true;
      }
      audit(d, tenant.id, ctx.userId, 'eventos.plantilla',
        `${templateId} (demo)`);
    });
    if (ok) {
      ctx.notify(created
        ? `Plantilla ${label} aplicada: evento y boletos en $0/no disponibles, sin sesión (demostración).`
        : 'Esa plantilla ya estaba aplicada; no se duplicó nada.');
    }
  };

  const saveSessionForm = () => {
    const eventId = sessionForm.eventId || events[0]?.id || '';
    if (!eventId) { ctx.notify('Primero crea un evento.'); return; }
    if (!sessionForm.startsAt || !sessionForm.endsAt
        || sessionForm.endsAt <= sessionForm.startsAt) {
      ctx.notify('La sesión debe terminar después de que empieza.');
      return;
    }
    const startsAt = new Date(sessionForm.startsAt).toISOString();
    const endsAt = new Date(sessionForm.endsAt).toISOString();
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => saveEventSession({
          storeId: tenant.id, eventId, startsAt, endsAt,
          capacityTotal: Number(sessionForm.capacityTotal),
          available: sessionForm.available,
        }),
        'Sesión guardada (Supabase).',
      );
      return;
    }
    const ok = ctx.mutate((d) => {
      (d.eventSessions ??= []).push({
        id: uid(), tenantId: tenant.id, eventId, startsAt, endsAt,
        capacityTotal: Number(sessionForm.capacityTotal),
        available: sessionForm.available, active: true,
      });
      audit(d, tenant.id, ctx.userId, 'eventos.sesion', '(demo)');
    });
    if (ok) ctx.notify('Sesión guardada (demostración).');
  };

  const toggleSession = (session: EventSession) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => saveEventSession({
          storeId: tenant.id, eventId: session.eventId,
          sessionId: session.id, startsAt: session.startsAt,
          endsAt: session.endsAt, capacityTotal: session.capacityTotal,
          available: !session.available, active: session.active,
        }),
        session.available
          ? 'Sesión marcada no disponible (Supabase).'
          : 'Sesión marcada disponible (Supabase).',
      );
      return;
    }
    ctx.mutate((d) => {
      const target = (d.eventSessions ?? [])
        .find((s) => s.id === session.id);
      if (target) target.available = !target.available;
    });
    ctx.notify(session.available
      ? 'Sesión marcada no disponible (demostración).'
      : 'Sesión marcada disponible (demostración).');
  };

  const saveTypeForm = () => {
    const eventId = typeForm.eventId || events[0]?.id || '';
    if (!eventId) { ctx.notify('Primero crea un evento.'); return; }
    if (typeForm.name.trim().length < 2) {
      ctx.notify('Escribe el nombre del tipo de boleto.');
      return;
    }
    if (typeForm.available && Number(typeForm.price) <= 0) {
      ctx.notify('Pon un precio mayor a $0 antes de marcar el boleto disponible.');
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => saveEventTicketType({
          storeId: tenant.id, eventId, name: typeForm.name.trim(),
          price: Number(typeForm.price),
          quotaPerSession: Number(typeForm.quotaPerSession),
          available: typeForm.available,
        }),
        'Tipo de boleto guardado (Supabase).',
      );
      return;
    }
    const ok = ctx.mutate((d) => {
      const list = (d.eventTicketTypes ??= []);
      list.push({
        id: uid(), tenantId: tenant.id, eventId,
        name: typeForm.name.trim(), price: Number(typeForm.price),
        quotaPerSession: Number(typeForm.quotaPerSession),
        available: typeForm.available, active: true,
        sortOrder: list.length,
      });
      audit(d, tenant.id, ctx.userId, 'eventos.boleto',
        `${typeForm.name.trim()} (demo)`);
    });
    if (ok) ctx.notify('Tipo de boleto guardado (demostración).');
  };

  const editTypePrice = (type: EventTicketType) => {
    const raw = window.prompt(
      `Precio de «${type.name}» (actual ${type.price}). `
      + 'Al guardar con precio mayor a $0 queda disponible.',
      String(type.price));
    if (raw === null) return;
    const price = Number(raw);
    if (!Number.isFinite(price) || price < 0) {
      ctx.notify('Escribe un precio válido.');
      return;
    }
    const available = price > 0;
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => saveEventTicketType({
          storeId: tenant.id, eventId: type.eventId,
          ticketTypeId: type.id, name: type.name, price,
          quotaPerSession: type.quotaPerSession,
          available, active: type.active, sortOrder: type.sortOrder,
        }),
        available
          ? 'Precio guardado y boleto disponible (Supabase).'
          : 'Precio en $0: boleto no disponible (Supabase).',
      );
      return;
    }
    ctx.mutate((d) => {
      const target = (d.eventTicketTypes ?? [])
        .find((t) => t.id === type.id);
      if (target) { target.price = price; target.available = available; }
    });
    ctx.notify(available
      ? 'Precio guardado y boleto disponible (demostración).'
      : 'Precio en $0: boleto no disponible (demostración).');
  };

  return (
    <div>
      {!canConfig && (
        <p className="booking-warn">
          Puedes ver eventos y boletos, pero configurarlos requiere el
          permiso de configuración de eventos.
        </p>
      )}
      {canConfig && (
        <article className="booking-card">
          <h3>Arranque en blanco</h3>
          <p className="booking-note">
            La plantilla crea un evento de ejemplo con boletos en $0 y no
            disponibles, sin sesión: la fecha la pones tú. Nada se vende
            hasta que pongas precio, sesión y actives. Repetirla no
            duplica.
          </p>
          <div className="booking-actions">
            {EVENT_TEMPLATES.map((template) => (
              <button key={template.id} type="button"
                onClick={() => applyTemplate(template.id, template.label)}>
                Plantilla {template.label}
              </button>
            ))}
            <button type="button" className="primary"
              onClick={() => startEditEvent()}>
              Nuevo evento
            </button>
          </div>
        </article>
      )}
      {editingEvent && canConfig && (
        <article className="booking-card">
          <h3>{editingEvent === 'nuevo' ? 'Nuevo evento' : 'Editar evento'}</h3>
          <div className="booking-form">
            <label>Nombre del evento
              <input value={eventForm.name} maxLength={100}
                onChange={(e) => setEventForm({
                  ...eventForm, name: e.target.value })} />
            </label>
            <label>Descripción
              <textarea rows={2} maxLength={500}
                value={eventForm.description}
                onChange={(e) => setEventForm({
                  ...eventForm, description: e.target.value })} />
            </label>
            <label>Lugar
              <input value={eventForm.venue} maxLength={200}
                placeholder="Ej. Patio del café, centro"
                onChange={(e) => setEventForm({
                  ...eventForm, venue: e.target.value })} />
            </label>
            <ImageUploadField label="Foto del evento (opcional)"
              help="Se muestra al cliente solo si el evento está publicado."
              value={eventForm.imageRef}
              onChange={(imageRef) => setEventForm({
                ...eventForm, imageRef })}
              storeId={tenant.id} kind="eventos"
              demo={ctx.source === 'demo'} icon="eventos" wide />
            <label className="booking-check">
              <input type="checkbox" checked={eventForm.available}
                onChange={(e) => setEventForm({
                  ...eventForm, available: e.target.checked })} />
              <span>Evento disponible para vender boletos</span>
            </label>
            <label className="booking-check">
              <input type="checkbox" checked={eventForm.active}
                onChange={(e) => setEventForm({
                  ...eventForm, active: e.target.checked })} />
              <span>Evento activo</span>
            </label>
            <div className="booking-actions">
              <button type="button" className="primary"
                onClick={saveEventForm}>
                Guardar evento
              </button>
              <button type="button" onClick={() => setEditingEvent(null)}>
                Cancelar
              </button>
            </div>
          </div>
        </article>
      )}
      {events.length === 0 ? (
        <p className="booking-note">
          Todavía no hay eventos. Usa la plantilla o crea el primero.
        </p>
      ) : events.map((event) => {
        const eventSessions = sessions.filter(
          (s) => s.eventId === event.id);
        const eventTypes = ticketTypes.filter(
          (t) => t.eventId === event.id);
        return (
          <article key={event.id} className="booking-card">
            <div className="booking-row">
              <span className="booking-title">{event.name}</span>
              <span className={`badge ${event.available && event.active
                ? 'ok' : 'warn'}`}>
                {event.available && event.active
                  ? 'Publicable' : 'No disponible'}
              </span>
            </div>
            <p className="booking-sub">
              {event.venue || 'Sin lugar'} · {eventSessions.length}
              {' sesión(es) · '}{eventTypes.length} tipo(s) de boleto
              {event.active ? '' : ' · Inactivo'}
            </p>
            {event.description && (
              <p className="booking-note">{event.description}</p>
            )}
            <strong>Sesiones</strong>
            {eventSessions.length === 0 ? (
              <p className="booking-note">Sin sesiones todavía.</p>
            ) : (
              <ul>
                {eventSessions.map((session) => (
                  <li key={session.id}>
                    {fmtAppointmentWhen(session.startsAt)} –{' '}
                    {fmtTime(session.endsAt)} · capacidad{' '}
                    {session.capacityTotal} · vendidos{' '}
                    {soldForSession(session.id)}
                    {session.available ? '' : ' · No disponible'}
                    {canConfig && (
                      <>
                        {' '}
                        <button type="button"
                          onClick={() => toggleSession(session)}>
                          {session.available
                            ? 'Marcar no disponible'
                            : 'Marcar disponible'}
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <strong>Tipos de boleto</strong>
            {eventTypes.length === 0 ? (
              <p className="booking-note">Sin tipos de boleto todavía.</p>
            ) : (
              <ul>
                {eventTypes.map((type) => (
                  <li key={type.id}>
                    {type.name} · {money(type.price, tenant.currency)}
                    {' · cupo '}{type.quotaPerSession} por sesión
                    {type.available && type.price > 0
                      ? '' : ' · No disponible'}
                    {canConfig && (
                      <>
                        {' '}
                        <button type="button"
                          onClick={() => editTypePrice(type)}>
                          Poner precio
                        </button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canConfig && (
              <div className="booking-actions">
                <button type="button"
                  onClick={() => startEditEvent(event)}>
                  Editar evento
                </button>
              </div>
            )}
          </article>
        );
      })}

      {canConfig && events.length > 0 && (
        <>
          <article className="booking-card">
            <h3>Nueva sesión</h3>
            <div className="booking-form">
              <label>Evento
                <select value={sessionForm.eventId || events[0].id}
                  onChange={(e) => setSessionForm({
                    ...sessionForm, eventId: e.target.value })}>
                  {events.map((e) => (
                    <option key={e.id} value={e.id}>{e.name}</option>
                  ))}
                </select>
              </label>
              <div className="booking-grid2">
                <label>Empieza
                  <input type="datetime-local" value={sessionForm.startsAt}
                    onChange={(e) => setSessionForm({
                      ...sessionForm, startsAt: e.target.value })} />
                </label>
                <label>Termina
                  <input type="datetime-local" value={sessionForm.endsAt}
                    onChange={(e) => setSessionForm({
                      ...sessionForm, endsAt: e.target.value })} />
                </label>
              </div>
              <label>Capacidad total de la sesión
                <input type="number" min="1" max="100000"
                  inputMode="numeric" value={sessionForm.capacityTotal}
                  onChange={(e) => setSessionForm({
                    ...sessionForm, capacityTotal: e.target.value })} />
              </label>
              <label className="booking-check">
                <input type="checkbox" checked={sessionForm.available}
                  onChange={(e) => setSessionForm({
                    ...sessionForm, available: e.target.checked })} />
                <span>Sesión disponible para vender</span>
              </label>
              <div className="booking-actions">
                <button type="button" className="primary"
                  onClick={saveSessionForm}>
                  Guardar sesión
                </button>
              </div>
            </div>
          </article>
          <article className="booking-card">
            <h3>Nuevo tipo de boleto</h3>
            <div className="booking-form">
              <label>Evento
                <select value={typeForm.eventId || events[0].id}
                  onChange={(e) => setTypeForm({
                    ...typeForm, eventId: e.target.value })}>
                  {events.map((e) => (
                    <option key={e.id} value={e.id}>{e.name}</option>
                  ))}
                </select>
              </label>
              <label>Nombre (ej. General, Preferente, Niños)
                <input value={typeForm.name} maxLength={60}
                  onChange={(e) => setTypeForm({
                    ...typeForm, name: e.target.value })} />
              </label>
              <div className="booking-grid2">
                <label>Precio
                  <input type="number" min="0" step="0.01"
                    inputMode="decimal" value={typeForm.price}
                    onChange={(e) => setTypeForm({
                      ...typeForm, price: e.target.value })} />
                </label>
                <label>Cupo por sesión
                  <input type="number" min="1" max="100000"
                    inputMode="numeric" value={typeForm.quotaPerSession}
                    onChange={(e) => setTypeForm({
                      ...typeForm, quotaPerSession: e.target.value })} />
                </label>
              </div>
              <label className="booking-check">
                <input type="checkbox" checked={typeForm.available}
                  onChange={(e) => setTypeForm({
                    ...typeForm, available: e.target.checked })} />
                <span>Disponible para vender (requiere precio mayor a $0)</span>
              </label>
              <div className="booking-actions">
                <button type="button" className="primary"
                  onClick={saveTypeForm}>
                  Guardar tipo de boleto
                </button>
              </div>
            </div>
          </article>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------ reglas ------
function RulesConfig({ ctx, events, sessions, ticketTypes, settings,
  canConfig }: {
  ctx: Ctx;
  events: EventItem[];
  sessions: EventSession[];
  ticketTypes: EventTicketType[];
  settings: EventSettings;
  canConfig: boolean;
}) {
  const { tenant } = ctx;
  const [form, setForm] = useState({
    acceptsOnline: settings.acceptsOnline,
    minNoticeHours: String(settings.minNoticeHours),
    horizonDays: String(settings.horizonDays),
    cancelNoticeHours: String(settings.cancelNoticeHours),
  });
  const [methods, setMethods] = useState<PublicPaymentMethod[]>(
    tenant.publicPaymentMethods ?? ['efectivo']);
  const checklist = eventChecklist({
    tenant: {
      isPublic: tenant.isPublic ?? false,
      publicPaymentMethods: methods,
    },
    settings: {
      tenantId: tenant.id,
      acceptsOnline: form.acceptsOnline,
      minNoticeHours: Number(form.minNoticeHours) || 0,
      horizonDays: Number(form.horizonDays) || 180,
      cancelNoticeHours: Number(form.cancelNoticeHours) || 0,
    },
    events, sessions, ticketTypes,
  });

  const save = () => {
    const values = {
      acceptsOnline: form.acceptsOnline,
      minNoticeHours: Number(form.minNoticeHours),
      horizonDays: Number(form.horizonDays),
      cancelNoticeHours: Number(form.cancelNoticeHours),
    };
    const errors = validateEventSettings(values);
    if (errors.length > 0) { ctx.notify(errors[0]); return; }
    if (methods.length === 0) {
      ctx.notify('Activa al menos un método de pago.');
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(async () => {
        await updateStore(tenant.id, {
          public_payment_methods: methods });
        return saveEventSettings({ storeId: tenant.id, ...values });
      }, 'Reglas de eventos guardadas (Supabase).');
      return;
    }
    const ok = ctx.mutate((d) => {
      const targetTenant = d.tenants.find((t) => t.id === tenant.id);
      if (targetTenant) targetTenant.publicPaymentMethods = methods;
      const list = (d.eventSettings ??= []);
      const existing = list.find((s) => s.tenantId === tenant.id);
      if (existing) Object.assign(existing, values);
      else list.push({ tenantId: tenant.id, ...values });
      audit(d, tenant.id, ctx.userId, 'eventos.reglas', '(demo)');
    });
    if (ok) ctx.notify('Reglas de eventos guardadas (demostración).');
  };

  return (
    <div>
      <article className="booking-card">
        <h3>Checklist de publicación</h3>
        <ul className="booking-checklist">
          {checklist.items.map((item) => (
            <li key={item.id}
              className={item.status === 'listo' ? 'done' : ''}>
              <span aria-hidden="true">
                {item.status === 'listo' ? '✓' : '○'}
              </span>
              <span>{item.label} — {item.help}</span>
            </li>
          ))}
        </ul>
        <p className="booking-note">
          {checklist.ready
            ? 'Listo: el cliente ya puede comprar boletos en tu tienda pública.'
            : 'Completa los puntos pendientes para vender boletos en línea.'}
        </p>
      </article>
      {!canConfig ? (
        <p className="booking-warn">
          Puedes ver las reglas, pero cambiarlas requiere el permiso de
          configuración de eventos.
        </p>
      ) : (
        <article className="booking-card">
          <h3>Reglas de venta</h3>
          <div className="booking-form">
            <label className="booking-check">
              <input type="checkbox" checked={form.acceptsOnline}
                onChange={(e) => setForm({
                  ...form, acceptsOnline: e.target.checked })} />
              <span>Vender boletos en línea en mi tienda pública</span>
            </label>
            <div className="booking-grid2">
              <label>Anticipación mínima (horas)
                <input type="number" min="0" max="8760" inputMode="numeric"
                  value={form.minNoticeHours}
                  onChange={(e) => setForm({
                    ...form, minNoticeHours: e.target.value })} />
              </label>
              <label>Vender hasta (días adelante)
                <input type="number" min="1" max="730" inputMode="numeric"
                  value={form.horizonDays}
                  onChange={(e) => setForm({
                    ...form, horizonDays: e.target.value })} />
              </label>
            </div>
            <label>
              Cancelación del cliente: horas antes de la sesión
              <input type="number" min="0" max="8760" inputMode="numeric"
                value={form.cancelNoticeHours}
                onChange={(e) => setForm({
                  ...form, cancelNoticeHours: e.target.value })} />
            </label>
            <p className="booking-note">
              Antes de que aceptes, el cliente siempre puede cancelar en
              línea. Ya aceptada, solo con esta anticipación y si no hay
              cobro registrado; con cobro te contacta para el reembolso.
            </p>
            <fieldset>
              <legend>Métodos de pago habilitados</legend>
              {PAY_METHODS.map((method) => (
                <label key={method} className="booking-check">
                  <input type="checkbox"
                    checked={methods.includes(method)}
                    onChange={(e) => setMethods(e.target.checked
                      ? [...methods, method]
                      : methods.filter((m) => m !== method))} />
                  <span>{PAY_METHOD_LABEL[method]}</span>
                </label>
              ))}
              <p className="booking-note">
                Son los mismos métodos de tu tienda. No se piden datos de
                tarjeta en la app.
              </p>
            </fieldset>
            <div className="booking-actions">
              <button type="button" className="primary" onClick={save}>
                Guardar reglas
              </button>
            </div>
          </div>
        </article>
      )}
    </div>
  );
}
