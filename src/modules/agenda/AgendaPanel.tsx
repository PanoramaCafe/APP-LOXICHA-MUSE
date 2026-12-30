// Módulo «agenda» del panel (Bloque E): citas del día/semana para el
// teléfono, detalle con acciones (aceptar, empezar, terminar, no
// asistió, cancelar con motivo, reprogramar) y cobro conectado a caja
// igual que pedidos. Cita manual por teléfono/presencial. Salud y
// belleza solo administrativo: sin expediente clínico ni diagnósticos.
import { useEffect, useRef, useState } from 'react';
import type { PanelContext as Ctx } from '../../shared/panel';
import { fmtDate, money } from '../../shared/panel';
import { audit } from '../../application/services';
import {
  OCCUPYING_STATUSES, addDaysKey, agendaChecklist,
  appointmentBusinessLabel,
  appointmentStatusBadge, availableSlots, canRegisterAppointmentPayment,
  localDateKey, nextAppointmentAction, normalizePhone10,
  validateAppointmentRequest,
} from '../../domain/agenda';
import { payOperation, transitionOperation } from '../../domain/operations';
import { telLink, whatsappLink } from '../../domain/orderFlow';
import {
  nowISO, uid, type Appointment, type Operation, type OperationStatus,
  type PublicPaymentMethod,
} from '../../domain/types';
import { scoped } from '../../infrastructure/repository';
import {
  AgendaArranque, AgendaChecklistCard, AgendaProfessionals,
  AgendaRules, AgendaServices, type AgendaData,
} from './AgendaConfig';
import {
  PAY_METHOD_LABEL, dateKeyOfIso, fmtAppointmentDay, fmtAppointmentWhen,
  fmtTime, newIdempotencyKey,
} from './agendaUi';
import {
  acknowledgeAppointment, cancelOperationRemote, createManualAppointment,
  payOperationRemote, rescheduleAppointment, transitionOperationRemote,
  updateAppointmentPrivateNote,
} from './services';
import './agenda.css';

type Section = 'citas' | 'servicios' | 'profesionales' | 'reglas';

export function AgendaPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const canEdit = ctx.canDo('agenda.editar');
  const canConfig = ctx.canDo('agenda.configurar');
  const agendaAvailable = ctx.source === 'demo'
    || ctx.raw?.agendaAvailable !== false;

  const data: AgendaData = {
    services: scoped(db, user, tenant.id, db.appointmentServices ?? []),
    professionals: scoped(db, user, tenant.id, db.professionals ?? []),
    schedules: scoped(db, user, tenant.id, db.professionalSchedules ?? []),
    blocks: scoped(db, user, tenant.id, db.professionalBlocks ?? []),
    settings: (db.agendaSettings ?? [])
      .find((s) => s.tenantId === tenant.id) ?? null,
  };
  const appointments = scoped(db, user, tenant.id, db.appointments ?? []);
  const operations = scoped(db, user, tenant.id, db.operations);
  const opById = new Map(operations.map((op) => [op.id, op]));

  const [section, setSection] = useState<Section>('citas');
  const [view, setView] = useState<'dia' | 'semana'>('dia');
  const [dateKey, setDateKey] = useState(() => localDateKey(new Date()));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reasonFor, setReasonFor] = useState<{
    appointmentId: string; to: 'rechazada' | 'cancelada';
  } | null>(null);
  const [reason, setReason] = useState('');
  const [payMethodByOp, setPayMethodByOp] = useState<
    Record<string, PublicPaymentMethod | 'otro'>>({});
  const [privateNoteDraft, setPrivateNoteDraft] = useState<
    Record<string, string>>({});
  const [rescheduleFor, setRescheduleFor] = useState<string | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState(
    () => localDateKey(new Date()));
  const focusRef = useRef<HTMLElement | null>(null);

  // Desde la alarma: abrir directo en esa cita (ajuste al renderizar
  // cuando cambia el foco, patrón recomendado por React).
  const [handledFocus, setHandledFocus] = useState<string | null>(null);
  if (ctx.focusOperationId && ctx.focusOperationId !== handledFocus) {
    const target = appointments.find(
      (a) => a.operationId === ctx.focusOperationId);
    if (target) {
      setHandledFocus(ctx.focusOperationId);
      setSection('citas');
      setDateKey(dateKeyOfIso(target.startsAt));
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

  const openCash = db.cashSessions.find((s) =>
    s.tenantId === tenant.id && s.branchId === ctx.branchId
    && s.status === 'abierta');

  const occupyingIds = new Set(
    operations
      .filter((op) => op.type === 'cita'
        && OCCUPYING_STATUSES.has(op.status))
      .map((op) => op.id));

  const sorted = [...appointments]
    .filter((a) => opById.has(a.operationId))
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const weekKeys = Array.from({ length: 7 }, (_, i) => addDaysKey(dateKey, i));
  const visible = view === 'dia'
    ? sorted.filter((a) => dateKeyOfIso(a.startsAt) === dateKey)
    : sorted.filter((a) => weekKeys.includes(dateKeyOfIso(a.startsAt)));
  const newRequests = sorted.filter((a) => {
    const op = opById.get(a.operationId);
    return op?.status === 'solicitada' && !op.acknowledgedAt
      && a.channel === 'agenda_en_linea';
  });
  const todayCount = sorted.filter((a) => {
    const op = opById.get(a.operationId);
    return dateKeyOfIso(a.startsAt) === localDateKey(new Date())
      && op && OCCUPYING_STATUSES.has(op.status);
  }).length;

  const checklist = agendaChecklist({
    tenant, settings: data.settings, services: data.services,
    professionals: data.professionals, schedules: data.schedules,
  });

  // ---------------------------------------------------------- acciones ----
  const transitionDemo = (
    appointment: Appointment, op: Operation,
    to: OperationStatus, note: string,
  ) => {
    const ok = ctx.mutate((d) => {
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
          && current.channel === 'agenda_en_linea'
          && !next.acknowledgedAt) {
        next.acknowledgedAt = nowISO();
        next.acknowledgedBy = ctx.userId;
      }
      if (to === 'confirmada' && current.customerPhone && !next.customerId) {
        const phone = normalizePhone10(current.customerPhone);
        let linked = d.customers.find((c) =>
          c.tenantId === tenant.id && c.active
          && normalizePhone10(c.phone) === phone);
        if (!linked) {
          linked = {
            id: uid(), tenantId: tenant.id,
            name: current.customerName || 'Cliente',
            phone, email: '', notes: '', segment: '', active: true,
          };
          d.customers.push(linked);
        }
        next.customerId = linked.id;
      }
      d.operations[i] = next;
      audit(d, tenant.id, ctx.userId, 'agenda.transicion',
        `${op.folio}: ${op.status} → ${to}${note ? ` (${note})` : ''} (demo)`);
    });
    if (ok) {
      ctx.notify(`${op.folio}: ${appointmentBusinessLabel(to)} (demostración).`);
    }
    void appointment;
  };

  const transition = (
    appointment: Appointment, op: Operation,
    to: OperationStatus, note = '',
  ) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => to === 'cancelada'
          ? cancelOperationRemote(op.id, note)
          : transitionOperationRemote(op.id, to, note),
        to === 'cancelada'
          ? `${op.folio} cancelada; el cliente ve el motivo y la base revirtió cobro/caja si aplicaba.`
          : `${op.folio}: ${appointmentBusinessLabel(to)}.`,
      ).then((ok) => {
        if (ok) { setReasonFor(null); setReason(''); }
      });
      return;
    }
    transitionDemo(appointment, op, to, note);
    setReasonFor(null);
    setReason('');
  };

  const acknowledge = (op: Operation) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => acknowledgeAppointment(op.id),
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
      audit(d, tenant.id, ctx.userId, 'agenda.atendida', `${op.folio} (demo)`);
    });
    ctx.notify(`${op.folio} atendida (demostración).`);
  };

  const registerPayment = (op: Operation) => {
    const method = payMethodByOp[op.id]
      ?? op.requestedPaymentMethod ?? 'efectivo';
    if (method === 'efectivo' && !openCash) {
      ctx.notify('Abre la caja de esta sucursal antes de cobrar en efectivo (igual que en pedidos).');
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => payOperationRemote({
          storeId: tenant.id, operationId: op.id, amount: op.total,
          userId: ctx.userId, method,
        }),
        method === 'efectivo'
          ? `${op.folio} cobrada en efectivo y registrada en caja.`
          : `${op.folio} marcada cobrada (${PAY_METHOD_LABEL[method]}); sin movimiento de caja.`,
      );
      return;
    }
    const ok = ctx.mutate((d) => {
      const i = d.operations.findIndex((o) => o.id === op.id);
      if (d.operations[i].paymentStatus === 'pagada') return;
      d.operations[i] = payOperation(d.operations[i], ctx.userId);
      (d.payments ??= []).unshift({
        id: uid(), tenantId: tenant.id, operationId: op.id, method,
        amount: op.total, status: 'completado', createdAt: nowISO(),
      });
      if (method === 'efectivo' && openCash) {
        d.cashMovements.unshift({
          id: uid(), tenantId: tenant.id, sessionId: openCash.id,
          type: 'venta_efectivo', amount: op.total,
          reason: `Cobro en efectivo de la cita ${op.folio} (demo)`,
          userId: ctx.userId, createdAt: nowISO(), operationId: op.id,
        });
      }
      audit(d, tenant.id, ctx.userId, 'agenda.pago', `${op.folio} ${method} (demo)`);
    });
    if (ok) {
      ctx.notify(method === 'efectivo'
        ? `${op.folio} cobrada en efectivo y registrada en caja (demostración).`
        : `${op.folio} marcada cobrada (${PAY_METHOD_LABEL[method]}, demostración); sin movimiento de caja.`);
    }
  };

  const savePrivateNote = (appointment: Appointment) => {
    const note = (privateNoteDraft[appointment.id]
      ?? appointment.privateNote).trim();
    if (note.length > 500) {
      ctx.notify('La nota privada puede tener hasta 500 caracteres.');
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => updateAppointmentPrivateNote({
          appointmentId: appointment.id, privateNote: note }),
        'Nota privada guardada. El cliente nunca la ve.',
      );
      return;
    }
    ctx.mutate((d) => {
      const target = (d.appointments ?? [])
        .find((a) => a.id === appointment.id);
      if (target) target.privateNote = note;
    });
    ctx.notify('Nota privada guardada (demostración). El cliente nunca la ve.');
  };

  const doReschedule = (
    appointment: Appointment, op: Operation, startsAt: string,
    professionalId: string, professionalName: string,
  ) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => rescheduleAppointment({
          appointmentId: appointment.id, startsAt, professionalId }),
        `${op.folio} reprogramada para ${fmtAppointmentWhen(startsAt)} con ${professionalName}.`,
      ).then((ok) => { if (ok) setRescheduleFor(null); });
      return;
    }
    // Demo: revalida choque contra citas vivas del profesional.
    const endMs = new Date(startsAt).getTime()
      + appointment.durationMinutes * 60_000;
    const clash = appointments.some((other) =>
      other.id !== appointment.id
      && other.professionalId === professionalId
      && occupyingIds.has(other.operationId)
      && new Date(other.startsAt).getTime() < endMs
      && new Date(startsAt).getTime() < new Date(other.endsAt).getTime());
    if (clash) {
      ctx.notify('Ese horario ya está ocupado para ese profesional (demostración). Elige otra hora.');
      return;
    }
    ctx.mutate((d) => {
      const target = (d.appointments ?? [])
        .find((a) => a.id === appointment.id);
      if (target) {
        target.startsAt = startsAt;
        target.endsAt = new Date(endMs).toISOString();
        target.professionalId = professionalId;
        target.professionalName = professionalName;
      }
      audit(d, tenant.id, ctx.userId, 'agenda.reprogramada',
        `${op.folio} → ${startsAt} (demo)`);
    });
    setRescheduleFor(null);
    ctx.notify(`${op.folio} reprogramada para ${fmtAppointmentWhen(startsAt)} (demostración).`);
  };

  // ------------------------------------------------------------- render ----
  if (!agendaAvailable) {
    return (
      <section>
        <h1>Agenda y citas</h1>
        <p className="notice warn" role="alert">
          La agenda aún no está activada en el servidor (falta aplicar la
          migración 019). Tu panel y tus pedidos siguen funcionando igual;
          aquí no se guarda nada hasta que se active. No se muestran datos
          de demostración en su lugar.
        </p>
      </section>
    );
  }

  const renderAppointment = (appointment: Appointment) => {
    const op = opById.get(appointment.operationId)!;
    const urgent = op.status === 'solicitada' && !op.acknowledgedAt
      && appointment.channel === 'agenda_en_linea';
    const focused = ctx.focusOperationId === op.id;
    const selected = selectedId === appointment.id;
    const next = nextAppointmentAction(op.status);
    const canPay = canRegisterAppointmentPayment(op.status, op.paymentStatus);
    const call = telLink(op.customerPhone);
    const whats = whatsappLink(op.customerPhone,
      `Hola ${op.customerName || ''}, te escribimos de ${tenant.name} por tu cita ${op.folio}.`);
    const history = sorted.filter((other) =>
      other.id !== appointment.id
      && ((op.customerId
        && opById.get(other.operationId)?.customerId === op.customerId)
        || (op.customerPhone
          && normalizePhone10(
            opById.get(other.operationId)?.customerPhone ?? '')
            === normalizePhone10(op.customerPhone))));
    const service = data.services.find((s) => s.id === appointment.serviceId)
      ?? {
        id: appointment.serviceId ?? '', durationMinutes:
          appointment.durationMinutes,
      };
    const rescheduleSlots = rescheduleFor === appointment.id
      ? availableSlots({
        dateKey: rescheduleDate,
        service,
        professionals: data.professionals,
        schedules: data.schedules,
        blocks: data.blocks,
        appointments,
        occupyingOperationIds: occupyingIds,
        professionalId: appointment.professionalId,
        minNoticeMinutes: 0,
        now: new Date(),
        excludeOperationId: op.id,
      })
      : [];
    return (
      <article key={appointment.id}
        ref={focused ? (el) => { focusRef.current = el; } : undefined}
        aria-label={`Cita ${op.folio} de ${op.customerName || 'cliente'}`}
        className={`cita-card${urgent ? ' urgent' : ''}${focused ? ' focused' : ''}`}>
        <div className="cita-head">
          <span>
            <span className="cita-time">{fmtTime(appointment.startsAt)}</span>
            {' – '}{fmtTime(appointment.endsAt)}
            {' · '}<strong>{appointment.serviceName}</strong>
          </span>
          <span className={`badge ${appointmentStatusBadge(op.status)}`}>
            {appointmentBusinessLabel(op.status)}
          </span>
        </div>
        <p className="cita-meta">
          {op.folio} · {op.customerName || 'Cliente'}
          {op.customerPhone ? ` · ${op.customerPhone}` : ''}
          {' · '}{appointment.professionalName}
          {' · '}{money(op.total, tenant.currency)}
          {' · '}{op.paymentStatus === 'pagada' ? 'Cobrada'
            : op.paymentStatus === 'reembolsada' ? 'Reembolsada'
              : `Por cobrar (${PAY_METHOD_LABEL[op.requestedPaymentMethod ?? 'efectivo']})`}
          {' · '}{appointment.channel === 'agenda_en_linea'
            ? 'En línea' : 'Manual'}
        </p>
        {urgent && (
          <p className="notice error" role="alert">
            Cita nueva en línea sin atender. Acéptala, recházala con motivo
            o marca que ya la estás atendiendo.
          </p>
        )}
        <div className="row wrap">
          <button type="button" aria-expanded={selected}
            onClick={() => setSelectedId(selected ? null : appointment.id)}>
            {selected ? 'Cerrar detalle' : 'Ver detalle'}
          </button>
          {canEdit && next && (
            <button type="button" className="primary"
              onClick={() => transition(
                appointment, op, next.to as OperationStatus)}>
              {next.label}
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
              <div><dt>Fecha y hora</dt>
                <dd>{fmtAppointmentWhen(appointment.startsAt)} – {fmtTime(appointment.endsAt)} ({appointment.durationMinutes} min)</dd></div>
              <div><dt>Servicio</dt><dd>{appointment.serviceName}</dd></div>
              <div><dt>Profesional</dt><dd>{appointment.professionalName}</dd></div>
              <div><dt>Cliente</dt>
                <dd>{op.customerName || '—'}{op.customerPhone ? ` · ${op.customerPhone}` : ''}</dd></div>
              <div><dt>Precio</dt><dd>{money(op.total, tenant.currency)}</dd></div>
              <div><dt>Cobro</dt>
                <dd>{op.paymentStatus === 'pagada' ? 'Cobrada'
                  : `Pendiente · ${PAY_METHOD_LABEL[op.requestedPaymentMethod ?? 'efectivo']}`}</dd></div>
              <div><dt>Creada</dt><dd>{fmtDate(op.createdAt)}</dd></div>
              {op.statusReason && (
                <div><dt>Motivo</dt><dd>{op.statusReason}</dd></div>
              )}
              {appointment.customerNote && (
                <div><dt>Nota del cliente</dt><dd>{appointment.customerNote}</dd></div>
              )}
            </dl>
            {(call || whats) && (
              <div className="cita-contact">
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
                <strong>Historial administrativo del cliente</strong>
                <ul>
                  {history.slice(0, 8).map((other) => {
                    const otherOp = opById.get(other.operationId)!;
                    return (
                      <li key={other.id}>
                        {fmtAppointmentWhen(other.startsAt)} ·{' '}
                        {other.serviceName} ·{' '}
                        {appointmentBusinessLabel(otherOp.status)}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
            {canEdit && (
              <>
                <label>Nota privada del negocio (el cliente nunca la ve)
                  <textarea rows={2} maxLength={500}
                    placeholder="Solo administrativo. Sin diagnósticos ni datos de salud."
                    value={privateNoteDraft[appointment.id]
                      ?? appointment.privateNote}
                    onChange={(e) => setPrivateNoteDraft({
                      ...privateNoteDraft,
                      [appointment.id]: e.target.value,
                    })} />
                </label>
                <button type="button"
                  onClick={() => savePrivateNote(appointment)}>
                  Guardar nota privada
                </button>
              </>
            )}
            {canEdit && canPay && (
              <div className="op-pay-box">
                <label>Método de cobro
                  <select
                    value={payMethodByOp[op.id]
                      ?? op.requestedPaymentMethod ?? 'efectivo'}
                    onChange={(e) => setPayMethodByOp({
                      ...payMethodByOp,
                      [op.id]: e.target.value as PublicPaymentMethod,
                    })}>
                    {(tenant.publicPaymentMethods ?? ['efectivo'])
                      .map((method) => (
                        <option key={method} value={method}>
                          {PAY_METHOD_LABEL[method]}
                        </option>
                      ))}
                  </select>
                </label>
                <button type="button" className="primary"
                  onClick={() => registerPayment(op)}>
                  Registrar cobro {money(op.total, tenant.currency)}
                </button>
                <span className="cita-meta">
                  Efectivo exige caja abierta y genera movimiento;
                  tarjeta/transferencia no. Registrar dos veces no duplica.
                </span>
              </div>
            )}
            {canEdit && (
              <div className="cita-actions">
                {op.status === 'solicitada' && (
                  <button type="button" className="danger"
                    onClick={() => {
                      setReasonFor({
                        appointmentId: appointment.id, to: 'rechazada' });
                      setReason('');
                    }}>
                    Rechazar con motivo
                  </button>
                )}
                {(op.status === 'solicitada' || op.status === 'confirmada') && (
                  <button type="button"
                    onClick={() => {
                      setRescheduleFor(
                        rescheduleFor === appointment.id
                          ? null : appointment.id);
                      setRescheduleDate(dateKeyOfIso(appointment.startsAt));
                    }}>
                    Reprogramar
                  </button>
                )}
                {op.status === 'confirmada' && (
                  <button type="button"
                    onClick={() => transition(appointment, op, 'no_asistio')}>
                    No asistió
                  </button>
                )}
                {['solicitada', 'confirmada', 'en_ejecucion']
                  .includes(op.status) && (
                  <button type="button" className="danger"
                    onClick={() => {
                      setReasonFor({
                        appointmentId: appointment.id, to: 'cancelada' });
                      setReason('');
                    }}>
                    Cancelar con motivo
                  </button>
                )}
              </div>
            )}
            {reasonFor?.appointmentId === appointment.id && (
              <div className="op-reason-box">
                <label>
                  {reasonFor.to === 'rechazada'
                    ? 'Motivo del rechazo (lo ve el cliente)'
                    : 'Motivo de la cancelación (lo ve el cliente)'}
                  <input value={reason} maxLength={300}
                    placeholder="Ej. Ese día cerramos por mantenimiento"
                    onChange={(e) => setReason(e.target.value)} />
                </label>
                <div className="row wrap">
                  <button type="button" className="danger"
                    disabled={reason.trim().length < 3}
                    onClick={() => transition(
                      appointment, op, reasonFor.to, reason.trim())}>
                    {reasonFor.to === 'rechazada'
                      ? 'Confirmar rechazo' : 'Confirmar cancelación'}
                  </button>
                  <button type="button" onClick={() => setReasonFor(null)}>
                    Volver
                  </button>
                </div>
              </div>
            )}
            {rescheduleFor === appointment.id && (
              <div className="card" aria-label="Reprogramar cita">
                <strong>Reprogramar con {appointment.professionalName}</strong>
                <p className="cita-meta">
                  Solo se ofrecen horas libres según su horario, bloqueos y
                  citas. El servidor vuelve a validar el choque.
                </p>
                <label>Día
                  <input type="date" value={rescheduleDate}
                    min={localDateKey(new Date())}
                    onChange={(e) => setRescheduleDate(e.target.value)} />
                </label>
                {rescheduleSlots.length === 0
                  ? <p className="notice info">No hay horas libres ese día para este profesional.</p>
                  : (
                    <div className="agenda-slot-grid">
                      {rescheduleSlots.map((slot) => (
                        <button type="button" key={slot.time}
                          onClick={() => doReschedule(
                            appointment, op, slot.startsAt,
                            slot.professionalId, slot.professionalName)}>
                          {slot.time}
                        </button>
                      ))}
                    </div>
                  )}
                <button type="button"
                  onClick={() => setRescheduleFor(null)}>
                  Cancelar reprogramación
                </button>
              </div>
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <section>
      <h1>Agenda y citas{ctx.source === 'demo' ? ' (demostración)' : ''}</h1>
      <p className="page-intro">
        Servicios, profesionales y citas de {tenant.name}. Solo
        administrativo: sin expediente clínico ni datos de salud.
        {todayCount > 0
          && ` Hoy tienes ${todayCount} cita(s) por atender.`}
      </p>
      <nav className="agenda-tabs" aria-label="Secciones de agenda">
        {([
          ['citas', 'Citas'],
          ['servicios', 'Servicios'],
          ['profesionales', 'Profesionales y horarios'],
          ['reglas', 'Reglas y arranque'],
        ] as [Section, string][]).map(([key, label]) => (
          <button key={key} type="button"
            className={section === key ? 'active' : ''}
            aria-pressed={section === key}
            onClick={() => setSection(key)}>
            {label}
            {key === 'citas' && newRequests.length > 0
              ? ` (${newRequests.length} nueva${newRequests.length > 1 ? 's' : ''})`
              : ''}
          </button>
        ))}
      </nav>

      {section === 'servicios' && (
        <>
          {data.services.length === 0 && canConfig && (
            <AgendaArranque ctx={ctx} data={data} />
          )}
          <AgendaServices ctx={ctx} data={data} canConfig={canConfig} />
        </>
      )}
      {section === 'profesionales' && (
        <AgendaProfessionals ctx={ctx} data={data} canConfig={canConfig} />
      )}
      {section === 'reglas' && (
        <AgendaRules ctx={ctx} data={data} canConfig={canConfig}
          onGoSection={setSection} />
      )}

      {section === 'citas' && (
        <>
          {!checklist.ready && (
            <AgendaChecklistCard ctx={ctx} data={data}
              onGoSection={setSection} />
          )}
          {newRequests.length > 0 && (
            <p className="notice warn" role="alert">
              Tienes {newRequests.length} cita(s) en línea por aceptar.
              Están marcadas en la agenda; la alarma suena hasta atenderlas.
            </p>
          )}
          <div className="agenda-datebar" aria-label="Día y vista de agenda">
            <button type="button"
              onClick={() => setDateKey(addDaysKey(
                dateKey, view === 'dia' ? -1 : -7))}>
              ← Antes
            </button>
            <input type="date" value={dateKey} aria-label="Día de la agenda"
              onChange={(e) => setDateKey(
                e.target.value || localDateKey(new Date()))} />
            <button type="button"
              onClick={() => setDateKey(localDateKey(new Date()))}>
              Hoy
            </button>
            <button type="button"
              onClick={() => setDateKey(addDaysKey(
                dateKey, view === 'dia' ? 1 : 7))}>
              Después →
            </button>
            <span className="row" role="group" aria-label="Vista">
              <button type="button"
                className={view === 'dia' ? 'active' : ''}
                aria-pressed={view === 'dia'}
                onClick={() => setView('dia')}>Día</button>
              <button type="button"
                className={view === 'semana' ? 'active' : ''}
                aria-pressed={view === 'semana'}
                onClick={() => setView('semana')}>Semana</button>
            </span>
          </div>
          {view === 'dia' ? (
            <>
              <h2 className="agenda-day-title">
                {fmtAppointmentDay(dateKey)}
              </h2>
              {visible.length === 0
                ? <p className="notice info">Sin citas este día. Agenda una manual abajo o revisa otro día.</p>
                : visible.map(renderAppointment)}
            </>
          ) : (
            weekKeys.map((key) => {
              const dayAppointments = visible.filter(
                (a) => dateKeyOfIso(a.startsAt) === key);
              return (
                <div key={key}>
                  <h2 className="agenda-day-title">
                    {fmtAppointmentDay(key)}
                    {dayAppointments.length > 0
                      ? ` · ${dayAppointments.length} cita(s)` : ''}
                  </h2>
                  {dayAppointments.length === 0
                    ? <p className="cita-meta">Sin citas.</p>
                    : dayAppointments.map(renderAppointment)}
                </div>
              );
            })
          )}
          {canEdit
            ? (
              <ManualAppointmentForm
                ctx={ctx} data={data} appointments={appointments}
                occupyingIds={occupyingIds} />
            )
            : (
              <p className="notice info">
                Puedes ver la agenda; atender citas es de recepción,
                personal o administración.
              </p>
            )}
        </>
      )}
    </section>
  );
}

function ManualAppointmentForm({ ctx, data, appointments, occupyingIds }: {
  ctx: Ctx;
  data: AgendaData;
  appointments: Appointment[];
  occupyingIds: ReadonlySet<string>;
}) {
  const bookable = data.services.filter(
    (s) => s.active && s.available && s.price > 0);
  const [serviceId, setServiceId] = useState('');
  const [professionalId, setProfessionalId] = useState('');
  const [dateKey, setDateKey] = useState(() => localDateKey(new Date()));
  const [slotTime, setSlotTime] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [method, setMethod] = useState<PublicPaymentMethod | ''>('');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [idemKey, setIdemKey] = useState(
    () => newIdempotencyKey('manual'));
  const service = bookable.find((s) => s.id === serviceId) ?? bookable[0];
  const methods = ctx.tenant.publicPaymentMethods ?? ['efectivo'];
  const slots = service
    ? availableSlots({
      dateKey, service,
      professionals: data.professionals,
      schedules: data.schedules,
      blocks: data.blocks,
      appointments,
      occupyingOperationIds: occupyingIds,
      professionalId: professionalId || null,
      minNoticeMinutes: 0,
      now: new Date(),
    })
    : [];
  const slot = slots.find((s) => s.time === slotTime) ?? null;

  const submit = () => {
    if (!service) {
      setError('Primero crea un servicio disponible con precio en «Servicios».');
      return;
    }
    if (!slot) {
      setError('Elige una hora libre para la cita.');
      return;
    }
    const errors = validateAppointmentRequest({
      customerName: name, customerPhone: phone,
      paymentMethod: method, paymentMethods: methods, note,
    });
    if (errors.length > 0) { setError(errors.join(' ')); return; }
    setError(null);
    const cleanPhone = normalizePhone10(phone);
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => createManualAppointment({
          storeId: ctx.tenant.id, branchId: ctx.branchId,
          serviceId: service.id,
          professionalId: professionalId || null,
          startsAt: slot.startsAt,
          customerName: name.trim(), customerPhone: cleanPhone,
          paymentMethod: method, note: note.trim(),
          idempotencyKey: idemKey,
        }),
        `Cita manual creada y aceptada para ${fmtAppointmentWhen(slot.startsAt)}.`,
      ).then((ok) => {
        if (ok) {
          setName(''); setPhone(''); setNote(''); setSlotTime('');
          setIdemKey(newIdempotencyKey('manual'));
        }
      });
      return;
    }
    const ok = ctx.mutate((d) => {
      // Revalida choque en demo igual que el servidor.
      const endMs = new Date(slot.startsAt).getTime()
        + service.durationMinutes * 60_000;
      const clash = (d.appointments ?? []).some((other) =>
        other.tenantId === ctx.tenant.id
        && other.professionalId === slot.professionalId
        && occupyingIds.has(other.operationId)
        && new Date(other.startsAt).getTime() < endMs
        && new Date(slot.startsAt).getTime()
          < new Date(other.endsAt).getTime());
      if (clash) {
        throw new Error('Ese horario ya está ocupado para ese profesional (demostración). Elige otra hora.');
      }
      let customer = d.customers.find((c) =>
        c.tenantId === ctx.tenant.id && c.active
        && normalizePhone10(c.phone) === cleanPhone);
      if (!customer) {
        customer = {
          id: uid(), tenantId: ctx.tenant.id, name: name.trim(),
          phone: cleanPhone, email: '', notes: '', segment: '',
          active: true,
        };
        d.customers.push(customer);
      }
      const folio = `CITA-${String(
        d.operations.filter((o) => o.tenantId === ctx.tenant.id
          && o.type === 'cita').length + 1).padStart(6, '0')}`;
      const operationId = uid();
      d.operations.unshift({
        id: operationId, tenantId: ctx.tenant.id, branchId: ctx.branchId,
        type: 'cita', channel: 'agenda_manual', tableLabel: 'Agenda',
        customerId: customer.id, customerName: name.trim(),
        customerPhone: cleanPhone,
        requestedPaymentMethod: method as PublicPaymentMethod,
        items: [{
          productId: '', name: service.name, quantity: 1,
          unitPrice: service.price,
        }],
        total: service.price, status: 'confirmada',
        paymentStatus: 'pendiente', notes: '',
        history: [{ status: 'confirmada', at: nowISO(), userId: ctx.userId }],
        createdAt: nowISO(), folio,
        acknowledgedAt: nowISO(), acknowledgedBy: ctx.userId,
      });
      (d.appointments ??= []).unshift({
        id: uid(), tenantId: ctx.tenant.id, branchId: ctx.branchId,
        operationId, serviceId: service.id, serviceName: service.name,
        durationMinutes: service.durationMinutes,
        professionalId: slot.professionalId,
        professionalName: slot.professionalName,
        startsAt: slot.startsAt, endsAt: slot.endsAt,
        customerNote: note.trim(), privateNote: '',
        channel: 'agenda_manual', createdAt: nowISO(),
      });
      audit(d, ctx.tenant.id, ctx.userId, 'agenda.manual',
        `${folio} (demostración)`);
    });
    if (ok) {
      setName(''); setPhone(''); setNote(''); setSlotTime('');
      setIdemKey(newIdempotencyKey('manual'));
      ctx.notify(`Cita manual creada y aceptada para ${fmtAppointmentWhen(slot.startsAt)} (demostración).`);
    }
  };

  return (
    <form className="card form" aria-label="Cita manual"
      onSubmit={(e) => { e.preventDefault(); submit(); }}>
      <h3>Agendar cita manual (teléfono o presencial)</h3>
      <p className="page-intro">
        Nace aceptada y valida horario, bloqueos y choques igual que la
        cita en línea.
      </p>
      {error && <p className="notice error" role="alert">{error}</p>}
      {bookable.length === 0 ? (
        <p className="notice info">
          Aún no hay servicios disponibles con precio. Créales precio y
          enciéndelos en «Servicios» para poder agendar.
        </p>
      ) : (
        <>
          <label>Servicio
            <select value={service?.id ?? ''}
              onChange={(e) => {
                setServiceId(e.target.value); setSlotTime('');
              }}>
              {bookable.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} · {s.durationMinutes} min ·{' '}
                  {money(s.price, ctx.tenant.currency)}
                </option>
              ))}
            </select>
          </label>
          <label>Profesional
            <select value={professionalId}
              onChange={(e) => {
                setProfessionalId(e.target.value); setSlotTime('');
              }}>
              <option value="">Cualquiera disponible</option>
              {data.professionals
                .filter((p) => p.active && service
                  && p.serviceIds.includes(service.id))
                .map((p) => (
                  <option key={p.id} value={p.id}>{p.name}</option>
                ))}
            </select>
          </label>
          <label>Día
            <input type="date" value={dateKey}
              min={localDateKey(new Date())}
              onChange={(e) => {
                setDateKey(e.target.value); setSlotTime('');
              }} />
          </label>
          {slots.length === 0
            ? <p className="notice info">No hay horas libres ese día con esa elección. Revisa horarios y bloqueos en «Profesionales y horarios».</p>
            : (
              <div>
                <span className="cita-meta">Hora libre:</span>
                <div className="agenda-slot-grid">
                  {slots.map((s) => (
                    <button type="button" key={s.time}
                      className={slotTime === s.time ? 'active' : ''}
                      aria-pressed={slotTime === s.time}
                      onClick={() => setSlotTime(s.time)}>
                      {s.time}
                    </button>
                  ))}
                </div>
                {slot && !professionalId && (
                  <p className="cita-meta">
                    Atiende {slot.professionalName} (primer disponible).
                  </p>
                )}
              </div>
            )}
          <div className="form-grid">
            <label>Nombre del cliente *
              <input value={name} maxLength={80} required
                onChange={(e) => setName(e.target.value)} />
            </label>
            <label>Teléfono (10 dígitos) *
              <input value={phone} inputMode="tel" required
                placeholder="951 000 0000"
                onChange={(e) => setPhone(e.target.value)} />
            </label>
          </div>
          <label>Método de pago al atender
            <select value={method}
              onChange={(e) => setMethod(
                e.target.value as PublicPaymentMethod)}>
              <option value="">Elige…</option>
              {methods.map((m) => (
                <option key={m} value={m}>{PAY_METHOD_LABEL[m]}</option>
              ))}
            </select>
          </label>
          <label>Nota administrativa (opcional)
            <textarea value={note} maxLength={300} rows={2}
              placeholder="Ej. Llega 10 min antes. Sin datos de salud."
              onChange={(e) => setNote(e.target.value)} />
          </label>
          <button type="submit" className="primary big">
            Crear cita aceptada
          </button>
        </>
      )}
    </form>
  );
}
