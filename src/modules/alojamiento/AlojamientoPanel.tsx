// Módulo «alojamiento» del panel (Bloque F): ocupación sencilla en el
// teléfono, reservaciones por llegar/hoy/activas, aceptar/rechazar,
// check-in, check-out, no se presentó, cancelar con motivo, anticipo/
// cobro/saldo conectado a caja, reservación manual, bloqueos de fechas
// y configuración de unidades/reglas con plantilla $0. Sin pasarela:
// el anticipo es administrativo y el saldo queda visible.
import { useEffect, useRef, useState } from 'react';
import type { PanelContext as Ctx } from '../../shared/panel';
import { money } from '../../shared/panel';
import { ImageUploadField } from '../../shared/ImageUploadField';
import { audit } from '../../application/services';
import {
  DEFAULT_LODGING_SETTINGS, LODGING_TEMPLATES, OCCUPYING_STATUSES,
  addDaysToKey, balanceDue, bookingStatusBadge,
  canRegisterBookingPayment, depositDue, lodgingAvailableQuantity,
  lodgingBusinessLabel, lodgingChecklist, lodgingOccupancyOn,
  lodgingTotal, nightsBetween, paymentStatusLabel,
  validateLodgingRequest, validateLodgingSettings,
  validateLodgingUnitInput,
} from '../../domain/alojamientoEventos';
import { localDateKey, normalizePhone10 } from '../../domain/agenda';
import { telLink, whatsappLink } from '../../domain/orderFlow';
import {
  nowISO, uid, type LodgingReservation, type LodgingSettings,
  type LodgingUnit, type Operation, type OperationStatus,
  type PublicPaymentMethod,
} from '../../domain/types';
import { scoped } from '../../infrastructure/repository';
import {
  PAY_METHOD_LABEL, balanceOf, demoBookingPayment,
  demoBookingTransition, fmtDateKey, fmtDateKeyLong,
  newIdempotencyKey, paidAmountOf,
} from '../booking/bookingUi';
import {
  acknowledgeBooking, applyLodgingTemplate, cancelOperationRemote,
  createManualLodgingReservation, deleteLodgingBlock,
  registerPartialPayment, saveLodgingBlock,
  saveLodgingSettings, saveLodgingUnit, transitionOperationRemote,
  updateLodgingPrivateNote, updateStore,
} from './services';
import '../booking/booking.css';

type Section = 'reservaciones' | 'calendario' | 'unidades' | 'reglas';
type Filter = 'nuevas' | 'hoy' | 'por_llegar' | 'activas' | 'todas';

const PAY_METHODS: PublicPaymentMethod[] = [
  'efectivo', 'tarjeta', 'transferencia',
];

export function AlojamientoPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const canEdit = ctx.canDo('alojamiento.editar');
  const canConfig = ctx.canDo('alojamiento.configurar');
  const available = ctx.source === 'demo'
    || ctx.raw?.alojamientoEventosAvailable !== false;

  const units = scoped(db, user, tenant.id, db.lodgingUnits ?? [])
    .sort((a, b) => a.sortOrder - b.sortOrder
      || a.name.localeCompare(b.name));
  const settings: LodgingSettings = (db.lodgingSettings ?? [])
    .find((s) => s.tenantId === tenant.id)
    ?? { tenantId: tenant.id, ...DEFAULT_LODGING_SETTINGS };
  const blocks = scoped(db, user, tenant.id, db.lodgingBlocks ?? []);
  const reservations = scoped(
    db, user, tenant.id, db.lodgingReservations ?? []);
  const operations = scoped(db, user, tenant.id, db.operations);
  const opById = new Map(operations.map((op) => [op.id, op]));
  const today = localDateKey(new Date());

  const [section, setSection] = useState<Section>('reservaciones');
  const [filter, setFilter] = useState<Filter>('todas');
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
    const target = reservations.find(
      (r) => r.operationId === ctx.focusOperationId);
    if (target) {
      setHandledFocus(ctx.focusOperationId);
      setSection('reservaciones');
      setFilter('todas');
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

  const sorted = [...reservations]
    .filter((r) => opById.has(r.operationId))
    .sort((a, b) => a.checkIn.localeCompare(b.checkIn)
      || a.createdAt.localeCompare(b.createdAt));
  const statusOf = (r: LodgingReservation) =>
    opById.get(r.operationId)!.status;
  const newRequests = sorted.filter((r) => {
    const op = opById.get(r.operationId)!;
    return op.status === 'solicitada' && !op.acknowledgedAt
      && r.channel === 'alojamiento_en_linea';
  });
  const arrivalsToday = sorted.filter((r) =>
    r.checkIn === today
    && ['solicitada', 'confirmada'].includes(statusOf(r)));
  const hosted = sorted.filter((r) => statusOf(r) === 'en_ejecucion');
  const departuresToday = sorted.filter((r) =>
    r.checkOut === today && statusOf(r) === 'en_ejecucion');
  const visible = sorted.filter((r) => {
    const status = statusOf(r);
    if (filter === 'nuevas') return status === 'solicitada';
    if (filter === 'hoy') {
      return (r.checkIn === today
        && ['solicitada', 'confirmada'].includes(status))
        || (r.checkOut === today && status === 'en_ejecucion')
        || status === 'en_ejecucion';
    }
    if (filter === 'por_llegar') {
      return r.checkIn >= today
        && ['solicitada', 'confirmada'].includes(status);
    }
    if (filter === 'activas') return OCCUPYING_STATUSES.has(status);
    return true;
  });

  const occupyingReservations = reservations.filter((r) =>
    OCCUPYING_STATUSES.has(statusOf(r)));

  // ---------------------------------------------------------- acciones ----
  const transition = (
    reservation: LodgingReservation, op: Operation,
    to: OperationStatus, note = '',
  ) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => to === 'cancelada'
          ? cancelOperationRemote(op.id, note)
          : transitionOperationRemote(op.id, to, note),
        to === 'cancelada'
          ? `${op.folio} cancelada; el huésped ve el motivo y la base revirtió cobro/caja si aplicaba.`
          : `${op.folio}: ${lodgingBusinessLabel(to)} (Supabase).`,
      ).then((ok) => {
        if (ok) { setReasonFor(null); setReason(''); }
      });
      return;
    }
    const ok = ctx.mutate((d) => {
      demoBookingTransition(d, tenant.id, ctx.userId, op.id, to, note,
        'alojamiento.transicion');
    });
    if (ok) {
      ctx.notify(`${op.folio}: ${lodgingBusinessLabel(to)} (demostración).`);
      setReasonFor(null); setReason('');
    }
    void reservation;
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
      audit(d, tenant.id, ctx.userId, 'alojamiento.atendida',
        `${op.folio} (demo)`);
    });
    ctx.notify(`${op.folio} atendida (demostración).`);
  };

  const registerPayment = (
    reservation: LodgingReservation, op: Operation,
    kind: 'anticipo' | 'cobro' | 'saldo',
  ) => {
    const method = payMethodByOp[op.id]
      ?? op.requestedPaymentMethod ?? 'efectivo';
    const balance = balanceOf(db, op);
    const rawAmount = payAmountByOp[op.id];
    const amount = kind === 'saldo'
      ? balance
      : rawAmount !== undefined && rawAmount !== ''
        ? Number(rawAmount)
        : kind === 'anticipo' && reservation.depositDue > 0
          ? Math.min(reservation.depositDue, balance)
          : balance;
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
          idempotencyKey: newIdempotencyKey('pago-res'), kind,
        }),
        method === 'efectivo'
          ? `${label} de ${money(amount, tenant.currency)} registrado en caja para ${op.folio} (Supabase).`
          : `${label} de ${money(amount, tenant.currency)} registrado para ${op.folio}; sin movimiento de caja.`,
      );
      return;
    }
    const ok = ctx.mutate((d) => {
      demoBookingPayment(d, tenant.id, ctx.userId, op.id, method,
        amount, kind, 'alojamiento.pago');
    });
    if (ok) {
      ctx.notify(`${label} de ${money(amount, tenant.currency)} registrado para ${op.folio} (demostración)${method === 'efectivo' ? ' y en caja' : '; sin movimiento de caja'}.`);
    }
  };

  const savePrivateNote = (reservation: LodgingReservation) => {
    const note = (noteDraft[reservation.id]
      ?? reservation.privateNote).trim();
    if (note.length > 500) {
      ctx.notify('La nota privada puede tener hasta 500 caracteres.');
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => updateLodgingPrivateNote({
          reservationId: reservation.id, privateNote: note }),
        'Nota privada guardada. El huésped nunca la ve (Supabase).',
      );
      return;
    }
    ctx.mutate((d) => {
      const target = (d.lodgingReservations ?? [])
        .find((r) => r.id === reservation.id);
      if (target) target.privateNote = note;
    });
    ctx.notify('Nota privada guardada (demostración). El huésped nunca la ve.');
  };

  if (!available) {
    return (
      <section>
        <h1>Alojamiento</h1>
        <p className="notice warn" role="alert">
          Alojamiento y eventos aún no están activados en el servidor
          (falta aplicar la migración 020). Tu panel y tus pedidos siguen
          funcionando igual; aquí no se guarda nada hasta que se active.
          No se muestran datos de demostración en su lugar.
        </p>
      </section>
    );
  }

  const renderReservation = (reservation: LodgingReservation) => {
    const op = opById.get(reservation.operationId)!;
    const urgent = op.status === 'solicitada' && !op.acknowledgedAt
      && reservation.channel === 'alojamiento_en_linea';
    const focused = ctx.focusOperationId === op.id;
    const selected = selectedId === reservation.id;
    const paid = paidAmountOf(db, op.id);
    const balance = balanceDue(op.total, paid);
    const canPay = canRegisterBookingPayment(op.status, op.paymentStatus)
      && balance > 0;
    const call = telLink(op.customerPhone);
    const whats = whatsappLink(op.customerPhone,
      `Hola ${op.customerName || ''}, te escribimos de ${tenant.name} por tu reservación ${op.folio}.`);
    const history = sorted.filter((other) =>
      other.id !== reservation.id
      && ((op.customerId
        && opById.get(other.operationId)?.customerId === op.customerId)
        || (op.customerPhone
          && normalizePhone10(
            opById.get(other.operationId)?.customerPhone ?? '')
            === normalizePhone10(op.customerPhone))));
    return (
      <article key={reservation.id}
        ref={focused ? (el) => { focusRef.current = el; } : undefined}
        aria-label={`Reservación ${op.folio} de ${op.customerName || 'huésped'}`}
        className={`booking-card${urgent ? ' new' : ''}${focused ? ' focused' : ''}`}>
        <div className="booking-row">
          <span>
            <span className="booking-title">{reservation.unitName}</span>
            {' · '}{fmtDateKey(reservation.checkIn)}
            {' → '}{fmtDateKey(reservation.checkOut)}
            {' · '}{reservation.nights}
            {reservation.nights === 1 ? ' noche' : ' noches'}
          </span>
          <span className={`badge ${bookingStatusBadge(op.status)}`}>
            {lodgingBusinessLabel(op.status)}
          </span>
        </div>
        <p className="booking-sub">
          {op.folio} · {op.customerName || 'Huésped'}
          {op.customerPhone ? ` · ${op.customerPhone}` : ''}
          {' · '}{reservation.guests}
          {reservation.guests === 1 ? ' huésped' : ' huéspedes'}
          {' · '}{money(op.total, tenant.currency)}
          {' · '}{paymentStatusLabel(op.paymentStatus, op.total, paid)}
          {balance > 0 && op.paymentStatus !== 'reembolsada'
            ? ` · Saldo ${money(balance, tenant.currency)}` : ''}
          {' · '}{reservation.channel === 'alojamiento_en_linea'
            ? 'En línea' : 'Manual'}
        </p>
        {urgent && (
          <p className="notice error" role="alert">
            Reservación nueva en línea sin atender. Ya aparta la unidad:
            acéptala, recházala con motivo o marca que la estás
            atendiendo.
          </p>
        )}
        <div className="booking-actions">
          <button type="button" aria-expanded={selected}
            onClick={() => setSelectedId(
              selected ? null : reservation.id)}>
            {selected ? 'Cerrar detalle' : 'Ver detalle'}
          </button>
          {canEdit && op.status === 'solicitada' && (
            <button type="button" className="primary"
              onClick={() => transition(reservation, op, 'confirmada')}>
              Aceptar reservación
            </button>
          )}
          {canEdit && op.status === 'confirmada' && (
            <button type="button" className="primary"
              onClick={() => transition(reservation, op, 'en_ejecucion')}>
              Registrar llegada (check-in)
            </button>
          )}
          {canEdit && op.status === 'en_ejecucion' && (
            <button type="button" className="primary"
              onClick={() => transition(reservation, op, 'finalizada')}>
              Registrar salida (check-out)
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
              <div><dt>Unidad</dt><dd>{reservation.unitName}</dd></div>
              <div><dt>Entrada</dt>
                <dd>{fmtDateKeyLong(reservation.checkIn)} desde las {settings.checkinTime}</dd></div>
              <div><dt>Salida</dt>
                <dd>{fmtDateKeyLong(reservation.checkOut)} hasta las {settings.checkoutTime}</dd></div>
              <div><dt>Noches</dt><dd>{reservation.nights}</dd></div>
              <div><dt>Huéspedes</dt><dd>{reservation.guests}</dd></div>
              <div><dt>Tarifa por noche</dt>
                <dd>{money(reservation.nightlyRate, tenant.currency)}</dd></div>
              <div><dt>Total</dt><dd>{money(op.total, tenant.currency)}</dd></div>
              <div><dt>Anticipo pedido</dt>
                <dd>{reservation.depositDue > 0
                  ? money(reservation.depositDue, tenant.currency)
                  : 'Sin anticipo'}</dd></div>
              <div><dt>Cobrado</dt><dd>{money(paid, tenant.currency)}</dd></div>
              <div><dt>Saldo pendiente</dt>
                <dd>{money(balance, tenant.currency)}</dd></div>
              <div><dt>Método elegido</dt>
                <dd>{PAY_METHOD_LABEL[op.requestedPaymentMethod ?? 'efectivo']}</dd></div>
              <div><dt>Huésped</dt>
                <dd>{op.customerName || '—'}{op.customerPhone ? ` · ${op.customerPhone}` : ''}</dd></div>
              {op.statusReason && (
                <div><dt>Motivo</dt><dd>{op.statusReason}</dd></div>
              )}
              {reservation.customerNote && (
                <div><dt>Nota del huésped</dt>
                  <dd>{reservation.customerNote}</dd></div>
              )}
            </dl>
            {(call || whats) && (
              <div className="booking-actions">
                {call && <a href={call}>Llamar al huésped</a>}
                {whats && (
                  <a href={whats} target="_blank" rel="noreferrer">
                    WhatsApp al huésped
                  </a>
                )}
              </div>
            )}
            {history.length > 0 && (
              <div>
                <strong>Historial del huésped</strong>
                <ul>
                  {history.slice(0, 8).map((other) => (
                    <li key={other.id}>
                      {fmtDateKey(other.checkIn)} → {fmtDateKey(other.checkOut)}
                      {' · '}{other.unitName}
                      {' · '}{lodgingBusinessLabel(statusOf(other))}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {canEdit && (
              <>
                <div className="booking-form">
                  <label>Nota privada del negocio (el huésped nunca la ve)
                    <textarea rows={2} maxLength={500}
                      value={noteDraft[reservation.id]
                        ?? reservation.privateNote}
                      onChange={(e) => setNoteDraft({
                        ...noteDraft,
                        [reservation.id]: e.target.value,
                      })} />
                  </label>
                </div>
                <div className="booking-actions">
                  <button type="button"
                    onClick={() => savePrivateNote(reservation)}>
                    Guardar nota privada
                  </button>
                </div>
              </>
            )}
            {canEdit && canPay && (
              <div className="booking-form">
                <p className="booking-note">
                  Sin pago en línea: registra aquí el anticipo o cobro
                  que recibas de verdad. En efectivo entra a caja; con
                  tarjeta o transferencia no mueve caja.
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
                      inputMode="decimal"
                      placeholder={String(
                        reservation.depositDue > 0 && paid === 0
                          ? Math.min(reservation.depositDue, balance)
                          : balance)}
                      value={payAmountByOp[op.id] ?? ''}
                      onChange={(e) => setPayAmountByOp({
                        ...payAmountByOp, [op.id]: e.target.value,
                      })} />
                  </label>
                </div>
                <div className="booking-actions">
                  {reservation.depositDue > 0 && paid === 0 && (
                    <button type="button"
                      onClick={() => registerPayment(
                        reservation, op, 'anticipo')}>
                      Registrar anticipo
                    </button>
                  )}
                  <button type="button"
                    onClick={() => registerPayment(
                      reservation, op, 'cobro')}>
                    Registrar cobro
                  </button>
                  <button type="button" className="primary"
                    onClick={() => registerPayment(
                      reservation, op, 'saldo')}>
                    Cobrar saldo completo ({money(balance, tenant.currency)})
                  </button>
                </div>
              </div>
            )}
            {canEdit && (
              <div className="booking-actions">
                {op.status === 'confirmada' && (
                  <button type="button"
                    onClick={() => transition(
                      reservation, op, 'no_asistio')}>
                    No se presentó
                  </button>
                )}
                {op.status === 'solicitada' && (
                  <button type="button" className="danger"
                    onClick={() => {
                      setReasonFor({ id: reservation.id, to: 'rechazada' });
                      setReason('');
                    }}>
                    Rechazar con motivo
                  </button>
                )}
                {['solicitada', 'confirmada', 'en_ejecucion']
                  .includes(op.status) && (
                  <button type="button" className="danger"
                    onClick={() => {
                      setReasonFor({ id: reservation.id, to: 'cancelada' });
                      setReason('');
                    }}>
                    Cancelar con motivo
                  </button>
                )}
              </div>
            )}
            {reasonFor?.id === reservation.id && (
              <div className="booking-form">
                <label>
                  {reasonFor.to === 'rechazada'
                    ? 'Motivo del rechazo (lo ve el huésped)'
                    : 'Motivo de la cancelación (lo ve el huésped)'}
                  <textarea rows={2} maxLength={300} value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Ej. Mantenimiento urgente en la unidad" />
                </label>
                <p className="booking-note">
                  Si ya hubo cobro, se revierte el pago y la caja por el
                  monto realmente cobrado.
                </p>
                <div className="booking-actions">
                  <button type="button" className="primary"
                    disabled={!reason.trim()}
                    onClick={() => transition(
                      reservation, op, reasonFor.to, reason.trim())}>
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
        <h1>Alojamiento</h1>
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
          <strong>{arrivalsToday.length}</strong>
          <span>Llegan hoy</span>
        </div>
        <div className="booking-stat">
          <strong>{hosted.length}</strong>
          <span>Hospedados</span>
        </div>
        <div className="booking-stat">
          <strong>{departuresToday.length}</strong>
          <span>Salen hoy</span>
        </div>
      </div>
      <div className="booking-tabs" role="tablist"
        aria-label="Secciones de alojamiento">
        {([
          ['reservaciones', 'Reservaciones'],
          ['calendario', 'Calendario'],
          ['unidades', 'Unidades'],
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

      {section === 'reservaciones' && (
        <>
          <div className="booking-tabs" aria-label="Filtro de reservaciones">
            {([
              ['todas', 'Todas'],
              ['nuevas', 'Nuevas'],
              ['hoy', 'Hoy'],
              ['por_llegar', 'Por llegar'],
              ['activas', 'Activas'],
            ] as [Filter, string][]).map(([key, label]) => (
              <button key={key} type="button"
                className={filter === key ? 'on' : ''}
                onClick={() => setFilter(key)}>
                {label}
              </button>
            ))}
          </div>
          {canEdit && (
            <div className="booking-actions">
              <button type="button" className="primary"
                onClick={() => setShowManual(!showManual)}>
                {showManual ? 'Cerrar reservación manual'
                  : 'Nueva reservación manual'}
              </button>
            </div>
          )}
          {showManual && canEdit && (
            <ManualReservationForm ctx={ctx} units={units}
              reservations={occupyingReservations} blocks={blocks}
              onDone={() => setShowManual(false)} />
          )}
          {visible.length === 0 ? (
            <p className="booking-note">
              No hay reservaciones en esta vista. Cuando un cliente
              reserve en línea o registres una manual, aparecerá aquí.
            </p>
          ) : visible.map(renderReservation)}
        </>
      )}

      {section === 'calendario' && (
        <OccupancyCalendar units={units}
          reservations={occupyingReservations} blocks={blocks}
          today={today} />
      )}

      {section === 'unidades' && (
        <UnitsConfig ctx={ctx} units={units} blocks={blocks}
          canConfig={canConfig} />
      )}

      {section === 'reglas' && (
        <RulesConfig ctx={ctx} units={units} settings={settings}
          canConfig={canConfig} />
      )}
    </section>
  );
}

// ---------------------------------------------------------- calendario ----
function OccupancyCalendar({ units, reservations, blocks, today }: {
  units: LodgingUnit[];
  reservations: LodgingReservation[];
  blocks: { id: string; tenantId: string; unitId: string;
    startsOn: string; endsOn: string; quantity: number;
    reason: string }[];
  today: string;
}) {
  const [start, setStart] = useState(today);
  const days = Array.from({ length: 14 }, (_, i) => addDaysToKey(start, i));
  const activeUnits = units.filter((u) => u.active);
  return (
    <div>
      <div className="booking-actions">
        <button type="button"
          onClick={() => setStart(addDaysToKey(start, -7))}>
          Semana anterior
        </button>
        <button type="button" onClick={() => setStart(today)}>
          Hoy
        </button>
        <button type="button"
          onClick={() => setStart(addDaysToKey(start, 7))}>
          Semana siguiente
        </button>
      </div>
      {activeUnits.length === 0 ? (
        <p className="booking-note">
          Todavía no hay unidades. Créalas en «Unidades» o usa una
          plantilla de arranque.
        </p>
      ) : activeUnits.map((unit) => (
        <article key={unit.id} className="booking-card">
          <div className="booking-row">
            <span className="booking-title">{unit.name}</span>
            <span className="booking-sub">
              {unit.quantity} {unit.quantity === 1 ? 'unidad' : 'unidades'}
              {' · '}hasta {unit.capacityGuests} huéspedes
              {unit.available ? '' : ' · No disponible en línea'}
            </span>
          </div>
          <div className="booking-occ">
            {days.map((day) => {
              const occupancy = lodgingOccupancyOn({
                units: [unit], dateKey: day, reservations, blocks,
                occupyingOperationIds: new Set(
                  reservations.map((r) => r.operationId)),
              })[0];
              const occupied = occupancy
                ? occupancy.occupied + occupancy.blocked : 0;
              const free = occupancy?.free ?? unit.quantity;
              return (
                <div key={day} className="booking-occ-row">
                  <span>{fmtDateKey(day)}{day === today ? ' · hoy' : ''}</span>
                  <span className="booking-bar" aria-hidden="true">
                    <i style={{
                      width: `${unit.quantity
                        ? Math.min(100, occupied / unit.quantity * 100)
                        : 0}%`,
                    }} />
                  </span>
                  <span>{free} libre{free === 1 ? '' : 's'}</span>
                </div>
              );
            })}
          </div>
        </article>
      ))}
      <p className="booking-note">
        La ocupación cuenta reservaciones nuevas, aceptadas y hospedados,
        más bloqueos de mantenimiento. La noche de salida no se ocupa:
        otra reservación puede entrar ese día.
      </p>
    </div>
  );
}

// ------------------------------------------------------ manual (panel) ----
function ManualReservationForm({ ctx, units, reservations, blocks, onDone }: {
  ctx: Ctx;
  units: LodgingUnit[];
  reservations: LodgingReservation[];
  blocks: { unitId: string; startsOn: string; endsOn: string;
    quantity: number }[];
  onDone: () => void;
}) {
  const { tenant } = ctx;
  const today = localDateKey(new Date());
  const usable = units.filter((u) => u.active);
  const [unitId, setUnitId] = useState(usable[0]?.id ?? '');
  const [checkIn, setCheckIn] = useState(today);
  const [checkOut, setCheckOut] = useState(addDaysToKey(today, 1));
  const [guests, setGuests] = useState('2');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [method, setMethod] = useState<PublicPaymentMethod>('efectivo');
  const [note, setNote] = useState('');
  const [key] = useState(() => newIdempotencyKey('res-manual'));
  const unit = usable.find((u) => u.id === unitId);
  const nights = nightsBetween(checkIn, checkOut) ?? 0;
  const free = unit
    ? lodgingAvailableQuantity({
      unit, checkIn, checkOut, reservations,
      blocks: blocks.map((b) => ({
        id: '', tenantId: tenant.id, reason: '', ...b })),
      occupyingOperationIds: new Set(
        reservations.map((r) => r.operationId)),
    })
    : 0;
  const total = unit && nights > 0 ? lodgingTotal(nights, unit.nightlyRate) : 0;

  const submit = () => {
    if (!unit) { ctx.notify('Elige una unidad.'); return; }
    const errors = validateLodgingRequest({
      checkIn, checkOut, guests: Number(guests),
      settings: { minNights: 1, maxNights: 365 },
      customerName: name, customerPhone: phone,
      paymentMethod: method, paymentMethods: PAY_METHODS, note,
    });
    if (errors.length > 0) { ctx.notify(errors[0]); return; }
    if (checkIn < today) {
      ctx.notify('La reservación manual debe ser hoy o una fecha futura.');
      return;
    }
    if (Number(guests) > unit.capacityGuests) {
      ctx.notify(`Esa unidad es para máximo ${unit.capacityGuests} huéspedes.`);
      return;
    }
    if (free <= 0) {
      ctx.notify('Esa unidad ya está ocupada o bloqueada en esas fechas.');
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => createManualLodgingReservation({
          storeId: tenant.id, branchId: ctx.branchId, unitId: unit.id,
          checkIn, checkOut, guests: Number(guests),
          customerName: name.trim(), customerPhone: phone,
          paymentMethod: method, note: note.trim(),
          idempotencyKey: key,
        }),
        'Reservación manual creada y aceptada (Supabase).',
      ).then((ok) => { if (ok) onDone(); });
      return;
    }
    const ok = ctx.mutate((d) => {
      const opId = uid();
      const folio = `RES-${String(
        d.operations.filter((o) => o.tenantId === tenant.id
          && o.type === 'reservacion').length + 1).padStart(6, '0')}`;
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
      const settings = (d.lodgingSettings ?? [])
        .find((s) => s.tenantId === tenant.id);
      const due = settings ? depositDue(total, settings) : 0;
      d.operations.unshift({
        id: opId, tenantId: tenant.id, branchId: ctx.branchId,
        type: 'reservacion', channel: 'alojamiento_manual',
        tableLabel: 'Alojamiento', customerId: customer.id,
        customerName: name.trim(), customerPhone: phone10,
        requestedPaymentMethod: method,
        items: [{ productId: '', name: unit.name, quantity: nights,
          unitPrice: unit.nightlyRate }],
        total, status: 'confirmada', paymentStatus: 'pendiente',
        notes: '', folio,
        history: [{ status: 'confirmada', at: nowISO(),
          userId: ctx.userId }],
        createdAt: nowISO(), acknowledgedAt: nowISO(),
        acknowledgedBy: ctx.userId,
      });
      (d.lodgingReservations ??= []).unshift({
        id: uid(), tenantId: tenant.id, branchId: ctx.branchId,
        operationId: opId, unitId: unit.id, unitName: unit.name,
        checkIn, checkOut, nights, guests: Number(guests),
        nightlyRate: unit.nightlyRate, depositDue: due,
        customerNote: note.trim(), privateNote: '',
        channel: 'alojamiento_manual', createdAt: nowISO(),
      });
      audit(d, tenant.id, ctx.userId, 'alojamiento.manual',
        `${folio} ${unit.name} (demo)`);
    });
    if (ok) {
      ctx.notify('Reservación manual creada y aceptada (demostración).');
      onDone();
    }
  };

  return (
    <article className="booking-card">
      <h3>Reservación manual (teléfono o presencial)</h3>
      <p className="booking-note">
        Nace aceptada y aparta la unidad. Respeta ocupación y bloqueos;
        no aplica anticipación ni noches mínima/máxima en línea.
      </p>
      <div className="booking-form">
        <label>Unidad
          <select value={unitId} onChange={(e) => setUnitId(e.target.value)}>
            {usable.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name} · hasta {u.capacityGuests} huéspedes ·{' '}
                {money(u.nightlyRate, tenant.currency)}/noche
              </option>
            ))}
          </select>
        </label>
        <div className="booking-grid2">
          <label>Fecha de entrada
            <input type="date" value={checkIn} min={today}
              onChange={(e) => setCheckIn(e.target.value)} />
          </label>
          <label>Fecha de salida
            <input type="date" value={checkOut}
              min={addDaysToKey(checkIn, 1)}
              onChange={(e) => setCheckOut(e.target.value)} />
          </label>
        </div>
        <div className="booking-grid2">
          <label>Huéspedes
            <input type="number" min="1" max="50" inputMode="numeric"
              value={guests} onChange={(e) => setGuests(e.target.value)} />
          </label>
          <label>Método de pago
            <select value={method}
              onChange={(e) => setMethod(
                e.target.value as PublicPaymentMethod)}>
              {PAY_METHODS.map((m) => (
                <option key={m} value={m}>{PAY_METHOD_LABEL[m]}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="booking-grid2">
          <label>Nombre del huésped
            <input value={name} maxLength={80}
              onChange={(e) => setName(e.target.value)} />
          </label>
          <label>Teléfono (10 dígitos)
            <input value={phone} inputMode="tel" maxLength={20}
              onChange={(e) => setPhone(e.target.value)} />
          </label>
        </div>
        <label>Nota (opcional)
          <textarea rows={2} maxLength={300} value={note}
            onChange={(e) => setNote(e.target.value)} />
        </label>
        <p className="booking-note" role="status">
          {nights > 0
            ? `${nights} ${nights === 1 ? 'noche' : 'noches'} · Total ${money(total, tenant.currency)} · ${free} unidad(es) libre(s) en esas fechas`
            : 'Elige fechas válidas: la salida debe ser después de la entrada.'}
        </p>
        <div className="booking-actions">
          <button type="button" className="primary" onClick={submit}>
            Crear reservación aceptada
          </button>
        </div>
      </div>
    </article>
  );
}

// --------------------------------------------------------- unidades -------
function UnitsConfig({ ctx, units, blocks, canConfig }: {
  ctx: Ctx;
  units: LodgingUnit[];
  blocks: { id: string; unitId: string; startsOn: string;
    endsOn: string; quantity: number; reason: string }[];
  canConfig: boolean;
}) {
  const { tenant } = ctx;
  const [editing, setEditing] = useState<string | null>(null);
  const [form, setForm] = useState({
    name: '', description: '', capacityGuests: '2', nightlyRate: '0',
    quantity: '1', imageRef: '', available: false, active: true,
  });
  const [blockForm, setBlockForm] = useState({
    unitId: '', startsOn: localDateKey(new Date()),
    endsOn: localDateKey(new Date()), quantity: '1', reason: '',
  });

  const startEdit = (unit?: LodgingUnit) => {
    setEditing(unit?.id ?? 'nueva');
    setForm(unit ? {
      name: unit.name, description: unit.description,
      capacityGuests: String(unit.capacityGuests),
      nightlyRate: String(unit.nightlyRate),
      quantity: String(unit.quantity),
      imageRef: unit.imageUrl ?? '',
      available: unit.available, active: unit.active,
    } : {
      name: '', description: '', capacityGuests: '2', nightlyRate: '0',
      quantity: '1', imageRef: '', available: false, active: true,
    });
  };

  const save = () => {
    const errors = validateLodgingUnitInput({
      name: form.name, capacityGuests: Number(form.capacityGuests),
      nightlyRate: Number(form.nightlyRate),
      quantity: Number(form.quantity), description: form.description,
    });
    if (form.available && Number(form.nightlyRate) <= 0) {
      errors.push('Pon una tarifa mayor a $0 antes de marcar la unidad disponible.');
    }
    if (errors.length > 0) { ctx.notify(errors[0]); return; }
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => saveLodgingUnit({
          storeId: tenant.id, branchId: ctx.branchId,
          unitId: editing === 'nueva' ? null : editing,
          name: form.name.trim(), description: form.description.trim(),
          capacityGuests: Number(form.capacityGuests),
          nightlyRate: Number(form.nightlyRate),
          quantity: Number(form.quantity),
          imageRef: form.imageRef || null,
          available: form.available, active: form.active,
        }),
        'Unidad guardada (Supabase).',
      ).then((ok) => { if (ok) setEditing(null); });
      return;
    }
    const ok = ctx.mutate((d) => {
      const list = (d.lodgingUnits ??= []);
      if (editing === 'nueva') {
        list.push({
          id: uid(), tenantId: tenant.id, branchId: ctx.branchId,
          name: form.name.trim(), description: form.description.trim(),
          capacityGuests: Number(form.capacityGuests),
          nightlyRate: Number(form.nightlyRate),
          quantity: Number(form.quantity),
          imageUrl: form.imageRef || undefined,
          available: form.available, active: form.active,
          sortOrder: list.length,
        });
      } else {
        const target = list.find((u) => u.id === editing);
        if (target) Object.assign(target, {
          name: form.name.trim(), description: form.description.trim(),
          capacityGuests: Number(form.capacityGuests),
          nightlyRate: Number(form.nightlyRate),
          quantity: Number(form.quantity),
          imageUrl: form.imageRef || undefined,
          available: form.available, active: form.active,
        });
      }
      audit(d, tenant.id, ctx.userId, 'alojamiento.unidad',
        `${form.name.trim()} (demo)`);
    });
    if (ok) { ctx.notify('Unidad guardada (demostración).'); setEditing(null); }
  };

  const applyTemplate = (templateId: string, label: string) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => applyLodgingTemplate({
          storeId: tenant.id, branchId: ctx.branchId, templateId }),
        `Plantilla ${label} aplicada: unidades en $0 y no disponibles hasta que pongas tarifa y actives (Supabase).`,
      );
      return;
    }
    const template = LODGING_TEMPLATES.find((t) => t.id === templateId);
    if (!template) return;
    let created = 0;
    const ok = ctx.mutate((d) => {
      const list = (d.lodgingUnits ??= []);
      for (const item of template.units) {
        if (list.some((u) => u.tenantId === tenant.id
            && u.name.toLowerCase() === item.name.toLowerCase())) continue;
        list.push({
          id: uid(), tenantId: tenant.id, branchId: ctx.branchId,
          name: item.name, description: item.description,
          capacityGuests: item.capacityGuests, nightlyRate: 0,
          quantity: 1, available: false, active: true,
          sortOrder: list.length,
        });
        created += 1;
      }
      audit(d, tenant.id, ctx.userId, 'alojamiento.plantilla',
        `${templateId}: ${created} (demo)`);
    });
    if (ok) {
      ctx.notify(created > 0
        ? `Plantilla ${label} aplicada: ${created} unidad(es) en $0 y no disponibles (demostración).`
        : 'Esa plantilla ya estaba aplicada; no se duplicó nada.');
    }
  };

  const saveBlock = () => {
    const unitId = blockForm.unitId || units[0]?.id || '';
    if (!unitId) { ctx.notify('Primero crea una unidad.'); return; }
    if (blockForm.endsOn < blockForm.startsOn) {
      ctx.notify('La fecha final del bloqueo debe ser igual o después de la inicial.');
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => saveLodgingBlock({
          storeId: tenant.id, unitId,
          startsOn: blockForm.startsOn, endsOn: blockForm.endsOn,
          quantity: Number(blockForm.quantity),
          reason: blockForm.reason.trim(),
        }),
        'Bloqueo guardado: esas fechas ya no se ofrecen (Supabase).',
      );
      return;
    }
    const ok = ctx.mutate((d) => {
      (d.lodgingBlocks ??= []).push({
        id: uid(), tenantId: tenant.id, unitId,
        startsOn: blockForm.startsOn, endsOn: blockForm.endsOn,
        quantity: Number(blockForm.quantity),
        reason: blockForm.reason.trim(),
      });
      audit(d, tenant.id, ctx.userId, 'alojamiento.bloqueo', '(demo)');
    });
    if (ok) ctx.notify('Bloqueo guardado (demostración).');
  };

  const removeBlock = (blockId: string) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => deleteLodgingBlock({ storeId: tenant.id, blockId }),
        'Bloqueo eliminado (Supabase).',
      );
      return;
    }
    ctx.mutate((d) => {
      d.lodgingBlocks = (d.lodgingBlocks ?? [])
        .filter((b) => b.id !== blockId);
    });
    ctx.notify('Bloqueo eliminado (demostración).');
  };

  return (
    <div>
      {!canConfig && (
        <p className="booking-warn">
          Puedes ver las unidades, pero configurarlas requiere el permiso
          de configuración de alojamiento.
        </p>
      )}
      {canConfig && (
        <article className="booking-card">
          <h3>Arranque en blanco</h3>
          <p className="booking-note">
            La plantilla crea unidades de ejemplo en $0 y no disponibles.
            Nada se ofrece al cliente hasta que pongas tu tarifa real y
            marques «Disponible». Repetirla no duplica.
          </p>
          <div className="booking-actions">
            {LODGING_TEMPLATES.map((template) => (
              <button key={template.id} type="button"
                onClick={() => applyTemplate(template.id, template.label)}>
                Plantilla {template.label}
              </button>
            ))}
            <button type="button" className="primary"
              onClick={() => startEdit()}>
              Nueva unidad
            </button>
          </div>
        </article>
      )}
      {editing && canConfig && (
        <article className="booking-card">
          <h3>{editing === 'nueva' ? 'Nueva unidad' : 'Editar unidad'}</h3>
          <div className="booking-form">
            <label>Nombre (ej. Cabaña para 2)
              <input value={form.name} maxLength={80}
                onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </label>
            <label>Descripción
              <textarea rows={2} maxLength={500} value={form.description}
                onChange={(e) => setForm({
                  ...form, description: e.target.value })} />
            </label>
            <div className="booking-grid2">
              <label>Capacidad de huéspedes
                <input type="number" min="1" max="50" inputMode="numeric"
                  value={form.capacityGuests}
                  onChange={(e) => setForm({
                    ...form, capacityGuests: e.target.value })} />
              </label>
              <label>Tarifa por noche
                <input type="number" min="0" step="0.01" inputMode="decimal"
                  value={form.nightlyRate}
                  onChange={(e) => setForm({
                    ...form, nightlyRate: e.target.value })} />
              </label>
            </div>
            <label>Cantidad si son idénticas
              <input type="number" min="1" max="500" inputMode="numeric"
                value={form.quantity}
                onChange={(e) => setForm({
                  ...form, quantity: e.target.value })} />
            </label>
            <ImageUploadField label="Foto de la unidad (opcional)"
              help="Se muestra al cliente solo si la unidad está publicada."
              value={form.imageRef}
              onChange={(imageRef) => setForm({ ...form, imageRef })}
              storeId={tenant.id} kind="alojamiento"
              demo={ctx.source === 'demo'} icon="alojamiento" wide />
            <label className="booking-check">
              <input type="checkbox" checked={form.available}
                onChange={(e) => setForm({
                  ...form, available: e.target.checked })} />
              <span>Disponible para reservar (requiere tarifa mayor a $0)</span>
            </label>
            <label className="booking-check">
              <input type="checkbox" checked={form.active}
                onChange={(e) => setForm({
                  ...form, active: e.target.checked })} />
              <span>Unidad activa</span>
            </label>
            <div className="booking-actions">
              <button type="button" className="primary" onClick={save}>
                Guardar unidad
              </button>
              <button type="button" onClick={() => setEditing(null)}>
                Cancelar
              </button>
            </div>
          </div>
        </article>
      )}
      {units.length === 0 ? (
        <p className="booking-note">
          Todavía no hay unidades. Usa una plantilla o crea la primera.
        </p>
      ) : units.map((unit) => (
        <article key={unit.id} className="booking-card">
          <div className="booking-row">
            <span className="booking-title">{unit.name}</span>
            <span className={`badge ${unit.available && unit.active
              && unit.nightlyRate > 0 ? 'ok' : 'warn'}`}>
              {unit.available && unit.active && unit.nightlyRate > 0
                ? 'Publicable' : 'No disponible'}
            </span>
          </div>
          <p className="booking-sub">
            Hasta {unit.capacityGuests} huéspedes ·{' '}
            {money(unit.nightlyRate, tenant.currency)} por noche ·{' '}
            {unit.quantity} idéntica{unit.quantity === 1 ? '' : 's'}
            {unit.active ? '' : ' · Inactiva'}
          </p>
          {unit.description && (
            <p className="booking-note">{unit.description}</p>
          )}
          {canConfig && (
            <div className="booking-actions">
              <button type="button" onClick={() => startEdit(unit)}>
                Editar
              </button>
            </div>
          )}
        </article>
      ))}

      <h3>Bloquear fechas / mantenimiento</h3>
      <p className="booking-note">
        Los bloqueos cuentan contra la disponibilidad: esas unidades no se
        ofrecen en esas noches.
      </p>
      {canConfig && units.length > 0 && (
        <article className="booking-card">
          <div className="booking-form">
            <label>Unidad
              <select value={blockForm.unitId || units[0].id}
                onChange={(e) => setBlockForm({
                  ...blockForm, unitId: e.target.value })}>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>{u.name}</option>
                ))}
              </select>
            </label>
            <div className="booking-grid2">
              <label>Desde (primera noche)
                <input type="date" value={blockForm.startsOn}
                  onChange={(e) => setBlockForm({
                    ...blockForm, startsOn: e.target.value })} />
              </label>
              <label>Hasta (última noche)
                <input type="date" value={blockForm.endsOn}
                  onChange={(e) => setBlockForm({
                    ...blockForm, endsOn: e.target.value })} />
              </label>
            </div>
            <div className="booking-grid2">
              <label>Unidades bloqueadas
                <input type="number" min="1" inputMode="numeric"
                  value={blockForm.quantity}
                  onChange={(e) => setBlockForm({
                    ...blockForm, quantity: e.target.value })} />
              </label>
              <label>Motivo
                <input value={blockForm.reason} maxLength={200}
                  placeholder="Ej. Mantenimiento"
                  onChange={(e) => setBlockForm({
                    ...blockForm, reason: e.target.value })} />
              </label>
            </div>
            <div className="booking-actions">
              <button type="button" className="primary" onClick={saveBlock}>
                Guardar bloqueo
              </button>
            </div>
          </div>
        </article>
      )}
      {blocks.length === 0 ? (
        <p className="booking-note">No hay bloqueos.</p>
      ) : blocks.map((block) => (
        <article key={block.id} className="booking-card">
          <div className="booking-row">
            <span>
              {units.find((u) => u.id === block.unitId)?.name ?? 'Unidad'}
              {' · '}{fmtDateKey(block.startsOn)} → {fmtDateKey(block.endsOn)}
              {' · '}{block.quantity} bloqueada{block.quantity === 1 ? '' : 's'}
            </span>
            {canConfig && (
              <button type="button" className="danger"
                onClick={() => removeBlock(block.id)}>
                Eliminar
              </button>
            )}
          </div>
          {block.reason && <p className="booking-sub">{block.reason}</p>}
        </article>
      ))}
    </div>
  );
}

// ------------------------------------------------------------ reglas ------
function RulesConfig({ ctx, units, settings, canConfig }: {
  ctx: Ctx;
  units: LodgingUnit[];
  settings: LodgingSettings;
  canConfig: boolean;
}) {
  const { tenant } = ctx;
  const [form, setForm] = useState({
    acceptsOnline: settings.acceptsOnline,
    checkinTime: settings.checkinTime,
    checkoutTime: settings.checkoutTime,
    minNights: String(settings.minNights),
    maxNights: String(settings.maxNights),
    minNoticeDays: String(settings.minNoticeDays),
    horizonDays: String(settings.horizonDays),
    cancelNoticeHours: String(settings.cancelNoticeHours),
    depositType: settings.depositType,
    depositValue: String(settings.depositValue),
  });
  const [methods, setMethods] = useState<PublicPaymentMethod[]>(
    tenant.publicPaymentMethods ?? ['efectivo']);
  const checklist = lodgingChecklist({
    tenant: {
      isPublic: tenant.isPublic ?? false,
      publicPaymentMethods: methods,
    },
    settings: {
      tenantId: tenant.id,
      acceptsOnline: form.acceptsOnline,
      checkinTime: form.checkinTime,
      checkoutTime: form.checkoutTime,
      minNights: Number(form.minNights) || 1,
      maxNights: Number(form.maxNights) || 30,
      minNoticeDays: Number(form.minNoticeDays) || 0,
      horizonDays: Number(form.horizonDays) || 180,
      cancelNoticeHours: Number(form.cancelNoticeHours) || 0,
      depositType: form.depositType,
      depositValue: Number(form.depositValue) || 0,
    },
    units,
  });

  const save = () => {
    const values = {
      acceptsOnline: form.acceptsOnline,
      checkinTime: form.checkinTime,
      checkoutTime: form.checkoutTime,
      minNights: Number(form.minNights),
      maxNights: Number(form.maxNights),
      minNoticeDays: Number(form.minNoticeDays),
      horizonDays: Number(form.horizonDays),
      cancelNoticeHours: Number(form.cancelNoticeHours),
      depositType: form.depositType,
      depositValue: Number(form.depositValue),
    };
    const errors = validateLodgingSettings(values);
    if (errors.length > 0) { ctx.notify(errors[0]); return; }
    if (methods.length === 0) {
      ctx.notify('Activa al menos un método de pago.');
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(async () => {
        await updateStore(tenant.id, {
          public_payment_methods: methods });
        return saveLodgingSettings({ storeId: tenant.id, ...values });
      }, 'Reglas de alojamiento guardadas (Supabase).');
      return;
    }
    const ok = ctx.mutate((d) => {
      const targetTenant = d.tenants.find((t) => t.id === tenant.id);
      if (targetTenant) targetTenant.publicPaymentMethods = methods;
      const list = (d.lodgingSettings ??= []);
      const existing = list.find((s) => s.tenantId === tenant.id);
      if (existing) Object.assign(existing, values);
      else list.push({ tenantId: tenant.id, ...values });
      audit(d, tenant.id, ctx.userId, 'alojamiento.reglas', '(demo)');
    });
    if (ok) ctx.notify('Reglas de alojamiento guardadas (demostración).');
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
            ? 'Listo: el cliente ya puede reservar en tu tienda pública.'
            : 'Completa los puntos pendientes para recibir reservaciones en línea.'}
        </p>
      </article>
      {!canConfig ? (
        <p className="booking-warn">
          Puedes ver las reglas, pero cambiarlas requiere el permiso de
          configuración de alojamiento.
        </p>
      ) : (
        <article className="booking-card">
          <h3>Reglas de reservación</h3>
          <div className="booking-form">
            <label className="booking-check">
              <input type="checkbox" checked={form.acceptsOnline}
                onChange={(e) => setForm({
                  ...form, acceptsOnline: e.target.checked })} />
              <span>Aceptar reservaciones en línea en mi tienda pública</span>
            </label>
            <div className="booking-grid2">
              <label>Hora de entrada
                <input type="time" value={form.checkinTime}
                  onChange={(e) => setForm({
                    ...form, checkinTime: e.target.value })} />
              </label>
              <label>Hora de salida
                <input type="time" value={form.checkoutTime}
                  onChange={(e) => setForm({
                    ...form, checkoutTime: e.target.value })} />
              </label>
            </div>
            <div className="booking-grid2">
              <label>Noches mínima
                <input type="number" min="1" max="365" inputMode="numeric"
                  value={form.minNights}
                  onChange={(e) => setForm({
                    ...form, minNights: e.target.value })} />
              </label>
              <label>Noches máxima
                <input type="number" min="1" max="365" inputMode="numeric"
                  value={form.maxNights}
                  onChange={(e) => setForm({
                    ...form, maxNights: e.target.value })} />
              </label>
            </div>
            <div className="booking-grid2">
              <label>Anticipación mínima (días)
                <input type="number" min="0" max="365" inputMode="numeric"
                  value={form.minNoticeDays}
                  onChange={(e) => setForm({
                    ...form, minNoticeDays: e.target.value })} />
              </label>
              <label>Reservar hasta (días adelante)
                <input type="number" min="1" max="730" inputMode="numeric"
                  value={form.horizonDays}
                  onChange={(e) => setForm({
                    ...form, horizonDays: e.target.value })} />
              </label>
            </div>
            <label>
              Cancelación del cliente: horas antes de la entrada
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
            <div className="booking-grid2">
              <label>Anticipo (administrativo, sin pago en línea)
                <select value={form.depositType}
                  onChange={(e) => setForm({
                    ...form,
                    depositType: e.target.value as typeof form.depositType,
                  })}>
                  <option value="ninguno">Sin anticipo</option>
                  <option value="porcentaje">Porcentaje del total</option>
                  <option value="monto">Monto fijo</option>
                </select>
              </label>
              <label>
                {form.depositType === 'porcentaje'
                  ? 'Porcentaje (1–100)' : 'Monto del anticipo'}
                <input type="number" min="0" step="0.01"
                  inputMode="decimal" value={form.depositValue}
                  disabled={form.depositType === 'ninguno'}
                  onChange={(e) => setForm({
                    ...form, depositValue: e.target.value })} />
              </label>
            </div>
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
      <p className="booking-note">
        Unidades publicables hoy (activas, disponibles y con tarifa):{' '}
        {units.filter((u) => u.active && u.available
          && u.nightlyRate > 0).length}.
      </p>
    </div>
  );
}
