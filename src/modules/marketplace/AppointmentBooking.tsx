// Cita del cliente en la tienda pública (Bloque E): elegir servicio,
// profesional o cualquiera, día y hora libres reales, nombre/teléfono y
// método de pago al atender. Sin cuenta obligatoria; sin pago en línea.
// Seguimiento/cancelación por código con la regla documentada. En demo
// todo es simulado y etiquetado; no se guarda nada real.
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  PAYMENT_METHOD_LABELS, cancelPublicAppointment,
  fetchAppointmentAvailability, fetchPublicAppointmentStatus,
  submitPublicAppointment,
  type AppointmentSlotOption, type MarketAgenda, type MarketStore,
  type PublicAppointmentResult, type PublicAppointmentStatus,
  type PublicPaymentMethod,
} from './services';
import {
  addDaysKey, appointmentCustomerLabel, availableSlots,
  customerCanCancelAppointment, localDateKey,
  validateAppointmentRequest,
} from '../../domain/agenda';
import type {
  AppointmentService, Professional, ProfessionalSchedule,
} from '../../domain/types';
import { telLink, whatsappLink } from '../../domain/orderFlow';
import { Icon } from '../../shared/icons';
import { money } from './format';

const fmtWhen = (iso: string): string =>
  new Date(iso).toLocaleString('es-MX', {
    weekday: 'long', day: 'numeric', month: 'long',
    hour: 'numeric', minute: '2-digit',
  });
const fmtDay = (dateKey: string): string => {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-MX', {
    weekday: 'short', day: 'numeric', month: 'short',
  });
};

function friendlyAppointmentError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/create_public_appointment|get_public_appointment|does not exist|schema cache/i.test(message)) {
    return 'Las citas en línea aún no están activadas en el servidor. Inténtalo más tarde o contacta al negocio.';
  }
  if (/fetch|network|failed/i.test(message)) {
    return 'No se pudo conectar. Revisa tu conexión y vuelve a intentarlo: si la cita sí llegó, el reintento no la duplica.';
  }
  if (/horario|ocupado|disponible|anticipación|teléfono|nombre|método|nota|citas activas|muchas citas|clave de envío|cancelar|contacta|servicio|profesional|fecha/i.test(message)) {
    return message;
  }
  return 'No se pudo agendar la cita. Inténtalo de nuevo; tus datos se conservaron.';
}

/** Horarios demo de la barbería ejemplo (lun–sáb), etiquetados. */
function demoSlots(input: {
  store: MarketStore; agenda: MarketAgenda; serviceId: string;
  professionalId: string | null; dateKey: string;
}): AppointmentSlotOption[] {
  const service = input.agenda.services.find((s) => s.id === input.serviceId);
  if (!service) return [];
  const domainService: AppointmentService = {
    id: service.id, tenantId: service.storeId, name: service.name,
    description: service.description,
    durationMinutes: service.durationMinutes, price: service.price,
    available: true, active: true, sortOrder: service.sortOrder,
  };
  const professionals: Professional[] = input.agenda.professionals.map((p) => ({
    id: p.id, tenantId: p.storeId, branchId: p.branchId, name: p.name,
    serviceIds: p.serviceIds, active: true, sortOrder: p.sortOrder,
  }));
  const schedules: ProfessionalSchedule[] = professionals.flatMap((p, i) =>
    [1, 2, 3, 4, 5, 6].flatMap((weekday) => (i === 0
      ? [
        { id: `${p.id}-${weekday}a`, tenantId: p.tenantId,
          professionalId: p.id, weekday,
          startTime: '09:00', endTime: '14:00' },
        { id: `${p.id}-${weekday}b`, tenantId: p.tenantId,
          professionalId: p.id, weekday,
          startTime: '16:00', endTime: '19:00' },
      ]
      : [{
        id: `${p.id}-${weekday}`, tenantId: p.tenantId,
        professionalId: p.id, weekday,
        startTime: '10:00', endTime: '18:00',
      }])));
  return availableSlots({
    dateKey: input.dateKey,
    service: domainService,
    professionals, schedules, blocks: [], appointments: [],
    occupyingOperationIds: new Set(),
    professionalId: input.professionalId,
    minNoticeMinutes: input.store.agendaMinNoticeMinutes ?? 60,
    now: new Date(),
  });
}

export function AppointmentStatusCard({ tracking, demo = false, onCancel,
  cancelling = false, cancelError = null }: {
  tracking: PublicAppointmentStatus;
  demo?: boolean;
  onCancel?: (reason: string) => void;
  cancelling?: boolean;
  cancelError?: string | null;
}) {
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const call = telLink(tracking.contactPhone);
  const whats = whatsappLink(tracking.contactWhatsapp,
    `Hola ${tracking.storeName}, tengo una duda sobre mi cita ${tracking.folio}.`);
  const canCancel = Boolean(onCancel) && customerCanCancelAppointment({
    status: tracking.status,
    startsAt: tracking.startsAt,
    cancelNoticeMinutes: tracking.cancelNoticeMinutes,
    now: new Date(),
  });
  const cancelHint = tracking.status === 'solicitada'
    ? 'Puedes cancelar mientras el negocio aún no acepta tu cita.'
    : tracking.status === 'confirmada'
      ? `Puedes cancelar en línea hasta ${tracking.cancelNoticeMinutes} minutos antes; después contacta al negocio.`
      : null;
  return (
    <div className="market-order-status" role="status">
      <div className="market-order-status-head">
        <div>
          <strong>{tracking.storeName}</strong>
          <small>Folio {tracking.folio}</small>
        </div>
        <span className="market-status-badge">
          {appointmentCustomerLabel(tracking.status)}
        </span>
      </div>
      {demo && (
        <p className="market-note">
          Demostración: cita simulada, ningún negocio la recibió.
        </p>
      )}
      {tracking.statusReason
        && ['rechazada', 'cancelada', 'vencida'].includes(tracking.status) && (
        <p className="market-form-errors" role="note">
          Motivo: {tracking.statusReason}
        </p>
      )}
      <dl className="market-confirmation-data">
        <div><dt>Servicio</dt><dd>{tracking.serviceName}</dd></div>
        <div><dt>Profesional</dt><dd>{tracking.professionalName}</dd></div>
        <div><dt>Fecha y hora</dt><dd>{fmtWhen(tracking.startsAt)}</dd></div>
        <div><dt>Duración</dt><dd>{tracking.durationMinutes} min</dd></div>
        <div>
          <dt>Precio a pagar al atender</dt>
          <dd>{money(tracking.total)}</dd>
        </div>
        {tracking.paymentMethod && (
          <div>
            <dt>Método de pago</dt>
            <dd>{PAYMENT_METHOD_LABELS[tracking.paymentMethod]}</dd>
          </div>
        )}
        <div>
          <dt>Cobro</dt>
          <dd>{tracking.paymentStatus === 'pagada'
            ? 'Pagado'
            : tracking.paymentStatus === 'reembolsada'
              ? 'Reembolsado' : 'Pendiente (se paga al atender)'}</dd>
        </div>
        {tracking.customerNote && (
          <div><dt>Tu nota</dt><dd>{tracking.customerNote}</dd></div>
        )}
      </dl>
      {(call || whats) && (
        <p className="market-contact-actions">
          {call && (
            <a className="market-secondary-btn" href={call}>
              Llamar al negocio
            </a>
          )}
          {whats && (
            <a className="market-secondary-btn" href={whats}
              target="_blank" rel="noreferrer">
              WhatsApp al negocio
            </a>
          )}
        </p>
      )}
      {cancelHint && onCancel && (
        <p className="market-checkout-hint">{cancelHint}</p>
      )}
      {cancelError && (
        <p className="market-form-errors" role="alert">{cancelError}</p>
      )}
      {canCancel && !confirming && (
        <button type="button" className="market-secondary-btn"
          onClick={() => setConfirming(true)}>
          Cancelar mi cita
        </button>
      )}
      {canCancel && confirming && (
        <div className="market-cancel-box">
          <label>
            Motivo (opcional)
            <input type="text" value={reason} maxLength={300}
              placeholder="Ej. Me surgió un imprevisto"
              onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="market-contact-actions">
            <button type="button" className="market-primary-btn"
              disabled={cancelling}
              onClick={() => onCancel?.(reason.trim())}>
              {cancelling ? 'Cancelando…' : 'Sí, cancelar mi cita'}
            </button>
            <button type="button" className="market-secondary-btn"
              onClick={() => setConfirming(false)}>
              Conservar mi cita
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function AppointmentTracking({ initialCode = '', demo = false }: {
  initialCode?: string;
  demo?: boolean;
}) {
  const [code, setCode] = useState(initialCode);
  const [tracking, setTracking] = useState<PublicAppointmentStatus | null>(
    null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const activeCodeRef = useRef(initialCode.trim());

  const load = useCallback(async (value: string, silent = false) => {
    const clean = value.trim();
    if (!clean) return;
    if (!silent) setLoading(true);
    try {
      const found = await fetchPublicAppointmentStatus(clean);
      if (activeCodeRef.current !== clean) return;
      if (!found) {
        setTracking(null);
        setError('No encontramos una cita con ese código. Revisa que esté completo.');
      } else {
        setTracking(found);
        setError(null);
      }
    } catch (err) {
      if (!silent) setError(friendlyAppointmentError(err));
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (demo || !initialCode.trim()) return;
    activeCodeRef.current = initialCode.trim();
    const kick = window.setTimeout(
      () => { void load(initialCode); }, 0);
    const timer = window.setInterval(
      () => { void load(initialCode, true); }, 15_000);
    return () => {
      window.clearTimeout(kick);
      window.clearInterval(timer);
    };
  }, [demo, initialCode, load]);

  const cancel = async (reason: string) => {
    if (demo) {
      setTracking((current) => (current ? {
        ...current, status: 'cancelada',
        statusReason: 'Cancelada por el cliente (demostración).',
      } : current));
      return;
    }
    setCancelling(true);
    setCancelError(null);
    try {
      await cancelPublicAppointment(activeCodeRef.current, reason);
      await load(activeCodeRef.current, true);
    } catch (err) {
      setCancelError(friendlyAppointmentError(err));
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div>
      {!initialCode && (
        <form className="market-tracking-form"
          onSubmit={(e) => {
            e.preventDefault();
            activeCodeRef.current = code.trim();
            void load(code);
          }}>
          <label>
            Código de seguimiento de tu cita
            <input type="text" value={code} autoComplete="off"
              placeholder="Pega tu código"
              onChange={(e) => setCode(e.target.value)} />
          </label>
          <button type="submit" className="market-primary-btn"
            disabled={loading || !code.trim()}>
            {loading ? 'Consultando…' : 'Ver mi cita'}
          </button>
        </form>
      )}
      {error && <p className="market-form-errors" role="alert">{error}</p>}
      {tracking && (
        <AppointmentStatusCard
          tracking={tracking} demo={demo}
          onCancel={(reason) => { void cancel(reason); }}
          cancelling={cancelling} cancelError={cancelError} />
      )}
    </div>
  );
}

export function AppointmentBooking({ store, agenda, demo,
  initialName = '', initialPhone = '' }: {
  store: MarketStore;
  agenda: MarketAgenda;
  demo: boolean;
  initialName?: string;
  initialPhone?: string;
}) {
  const horizon = Math.min(180, Math.max(1, store.agendaHorizonDays ?? 30));
  const todayKey = localDateKey(new Date());
  const [serviceId, setServiceId] = useState(agenda.services[0]?.id ?? '');
  const [professionalId, setProfessionalId] = useState('');
  const [dateKey, setDateKey] = useState(todayKey);
  const [slots, setSlots] = useState<AppointmentSlotOption[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(!demo);
  const [slotsError, setSlotsError] = useState<string | null>(null);
  const [slotTime, setSlotTime] = useState('');
  const [name, setName] = useState(initialName);
  const [phone, setPhone] = useState(initialPhone);
  const [method, setMethod] = useState<PublicPaymentMethod | ''>('');
  const [note, setNote] = useState('');
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<
    (PublicAppointmentResult & {
      demoSimulated: boolean;
      demoStatus?: PublicAppointmentStatus;
    }) | null>(null);
  const idempotencyRef = useRef<{ key: string; fingerprint: string } | null>(
    null);

  // Si el perfil llega después, prellena sin pisar lo ya escrito.
  const [seenInitial, setSeenInitial] = useState(
    { name: initialName, phone: initialPhone });
  if (initialName !== seenInitial.name
      || initialPhone !== seenInitial.phone) {
    setSeenInitial({ name: initialName, phone: initialPhone });
    if (initialName) setName((current) => current || initialName);
    if (initialPhone) setPhone((current) => current || initialPhone);
  }

  const service = agenda.services.find((s) => s.id === serviceId)
    ?? agenda.services[0];
  const professionals = service
    ? agenda.professionals.filter((p) => p.serviceIds.includes(service.id))
    : [];
  // En demostración las horas se calculan al renderizar (sin servidor).
  const demoSlotOptions = demo && service ? demoSlots({
    store, agenda, serviceId: service.id,
    professionalId: professionalId || null, dateKey,
  }) : null;
  const visibleSlots = demoSlotOptions ?? slots;
  const slot = visibleSlots.find((s) => s.time === slotTime) ?? null;
  const dayOptions = Array.from(
    { length: Math.min(horizon, 14) }, (_, i) => addDaysKey(todayKey, i));

  useEffect(() => {
    if (!service || demo) return;
    let cancelled = false;
    fetchAppointmentAvailability({
      storeSlug: store.slug, serviceId: service.id,
      professionalId: professionalId || null, dateKey,
    }).then((found) => {
      if (cancelled) return;
      setSlots(found);
      setSlotsError(null);
    }).catch((err) => {
      if (cancelled) return;
      setSlots([]);
      setSlotsError(friendlyAppointmentError(err));
    }).finally(() => {
      if (!cancelled) setSlotsLoading(false);
    });
    return () => { cancelled = true; };
  }, [demo, store, agenda, service, professionalId, dateKey]);

  if (!agenda.available) {
    return (
      <section className="market-checkout" id="agendar"
        aria-label="Agendar cita">
        <h2 className="market-section-title">Agendar cita</h2>
        <p className="market-closed-note" role="note">
          Las citas en línea aún no están activadas en el servidor (falta
          aplicar la migración 019). Contacta directamente al negocio; no
          se muestra disponibilidad inventada.
        </p>
      </section>
    );
  }

  if (confirmation) {
    return (
      <section className="market-checkout" id="agendar"
        aria-label="Cita solicitada">
        <h2 className="market-section-title">
          {confirmation.demoSimulated
            ? 'Cita de demostración' : '¡Cita solicitada!'}
        </h2>
        <p>
          {confirmation.demoSimulated
            ? 'Así se verá tu confirmación real. Ningún negocio recibió esta cita.'
            : `${confirmation.storeName} recibió tu cita y debe aceptarla. Te pueden contactar al teléfono que dejaste.`}
        </p>
        <dl className="market-confirmation-data">
          <div><dt>Folio</dt><dd>{confirmation.folio}</dd></div>
          <div><dt>Servicio</dt><dd>{confirmation.serviceName}</dd></div>
          <div>
            <dt>Profesional</dt><dd>{confirmation.professionalName}</dd>
          </div>
          <div>
            <dt>Fecha y hora</dt><dd>{fmtWhen(confirmation.startsAt)}</dd>
          </div>
          <div>
            <dt>Total a pagar al atender</dt>
            <dd>{money(confirmation.total)}</dd>
          </div>
          {!confirmation.demoSimulated && (
            <div>
              <dt>Código de seguimiento</dt>
              <dd className="market-tracking-code">
                {confirmation.trackingCode}
              </dd>
            </div>
          )}
        </dl>
        {confirmation.demoSimulated && confirmation.demoStatus && (
          <AppointmentStatusCard
            tracking={confirmation.demoStatus} demo
            onCancel={() => setConfirmation((current) => (current
              && current.demoStatus ? {
                ...current, status: 'cancelada',
                demoStatus: {
                  ...current.demoStatus, status: 'cancelada',
                  statusReason: 'Cancelada por el cliente (demostración).',
                },
              } : current))} />
        )}
        {!confirmation.demoSimulated && (
          <>
            <p className="market-checkout-hint">
              Guarda tu código de seguimiento: con él sigues o cancelas tu
              cita sin cuenta. Esta vista se actualiza sola.
            </p>
            <AppointmentTracking
              key={confirmation.trackingCode}
              initialCode={confirmation.trackingCode} />
          </>
        )}
        <div className="market-confirmation-actions">
          <button type="button" className="market-secondary-btn"
            onClick={() => setConfirmation(null)}>
            Agendar otra cita
          </button>
        </div>
      </section>
    );
  }

  const submit = async () => {
    if (!service) return;
    const errors = validateAppointmentRequest({
      customerName: name, customerPhone: phone,
      paymentMethod: method, paymentMethods: store.paymentMethods, note,
    });
    if (!slot) errors.unshift('Elige una hora disponible para tu cita.');
    setFormErrors(errors);
    setSubmitError(null);
    if (errors.length > 0 || !slot || !method) return;

    if (demo) {
      const folio = `DEMO-CITA-${Math.floor(1000 + Math.random() * 9000)}`;
      const demoStatus: PublicAppointmentStatus = {
        folio, status: 'solicitada', statusReason: '',
        paymentStatus: 'pendiente', total: service.price,
        storeName: store.name, storeSlug: store.slug,
        serviceName: service.name,
        professionalName: slot.professionalName,
        startsAt: slot.startsAt, endsAt: slot.endsAt,
        durationMinutes: service.durationMinutes,
        paymentMethod: method, customerNote: note.trim(),
        contactPhone: store.contactPhone,
        contactWhatsapp: store.contactWhatsapp,
        cancelNoticeMinutes: store.agendaCancelNoticeMinutes ?? 120,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
      setConfirmation({
        folio, trackingCode: 'codigo-de-demostracion',
        status: 'solicitada', paymentStatus: 'pendiente',
        storeName: store.name, serviceName: service.name,
        professionalName: slot.professionalName,
        startsAt: slot.startsAt, endsAt: slot.endsAt,
        total: service.price, paymentMethod: method,
        createdAt: demoStatus.createdAt, idempotentReplay: false,
        demoSimulated: true, demoStatus,
      });
      return;
    }

    const fingerprint = JSON.stringify({
      slug: store.slug, serviceId: service.id, professionalId,
      startsAt: slot.startsAt, name: name.trim(), phone, method, note,
    });
    if (!idempotencyRef.current
        || idempotencyRef.current.fingerprint !== fingerprint) {
      idempotencyRef.current = {
        key: globalThis.crypto?.randomUUID
          ? globalThis.crypto.randomUUID()
          : `cita-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`,
        fingerprint,
      };
    }
    setSubmitting(true);
    try {
      const sent = await submitPublicAppointment({
        storeSlug: store.slug, serviceId: service.id,
        professionalId: professionalId || null,
        startsAt: slot.startsAt,
        customerName: name, customerPhone: phone,
        paymentMethod: method, note,
        idempotencyKey: idempotencyRef.current.key,
      });
      setConfirmation({ ...sent, demoSimulated: false });
      idempotencyRef.current = null;
    } catch (err) {
      setSubmitError(friendlyAppointmentError(err));
      // Si el horario se ocupó, refresca las horas libres reales.
      fetchAppointmentAvailability({
        storeSlug: store.slug, serviceId: service.id,
        professionalId: professionalId || null, dateKey,
      }).then(setSlots).catch(() => undefined);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="market-checkout" id="agendar"
      aria-label="Agendar cita">
      <h2 className="market-section-title">
        <Icon name="agenda" size={20} /> Agendar cita
      </h2>
      <p className="market-note">
        {demo
          ? 'Demostración: servicios y horarios de ejemplo; la cita es simulada y no se guarda nada real.'
          : 'Elige servicio, profesional y hora libre real. No pagas en línea: pagas al atender, por el método que elijas.'}
      </p>
      {agenda.services.length === 0 ? (
        <p className="market-closed-note" role="note">
          Este negocio aún no publica servicios agendables. Contáctalo
          directamente para agendar.
        </p>
      ) : (
        <form className="market-appointment-form"
          onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <fieldset>
            <legend>1. Elige tu servicio</legend>
            <div className="market-service-grid">
              {agenda.services.map((option) => (
                <button key={option.id} type="button"
                  className={`market-service-card${service?.id === option.id ? ' active' : ''}`}
                  aria-pressed={service?.id === option.id}
                  onClick={() => {
                    setServiceId(option.id);
                    setProfessionalId('');
                    setSlotTime(''); if (!demo) setSlotsLoading(true);
                  }}>
                  {option.imageUrl && (
                    <img src={option.imageUrl} alt="" loading="lazy" decoding="async" />
                  )}
                  <strong>{option.name}</strong>
                  {option.description && <small>{option.description}</small>}
                  <span>
                    {option.durationMinutes} min · {money(option.price)}
                  </span>
                </button>
              ))}
            </div>
          </fieldset>
          <label>
            2. Profesional
            <select value={professionalId}
              onChange={(e) => { setProfessionalId(e.target.value); setSlotTime(''); if (!demo) setSlotsLoading(true); }}>
              <option value="">Cualquiera disponible</option>
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend>3. Día</legend>
            <div className="market-day-grid" role="group"
              aria-label="Día de la cita">
              {dayOptions.map((key) => (
                <button key={key} type="button"
                  className={dateKey === key ? 'active' : ''}
                  aria-pressed={dateKey === key}
                  onClick={() => { setDateKey(key); setSlotTime(''); if (!demo) setSlotsLoading(true); }}>
                  {key === todayKey ? 'Hoy' : fmtDay(key)}
                </button>
              ))}
            </div>
            {horizon > 14 && (
              <label>
                Otro día (hasta {horizon} días)
                <input type="date" value={dateKey} min={todayKey}
                  max={addDaysKey(todayKey, horizon)}
                  onChange={(e) => { setDateKey(e.target.value || todayKey); setSlotTime(''); if (!demo) setSlotsLoading(true); }} />
              </label>
            )}
          </fieldset>
          <fieldset>
            <legend>4. Hora disponible</legend>
            {slotsLoading
              ? <p className="market-note">Consultando horas libres…</p>
              : slotsError
                ? <p className="market-form-errors" role="alert">{slotsError}</p>
                : visibleSlots.length === 0
                  ? (
                    <p className="market-closed-note" role="note">
                      No hay horas libres ese día con esa elección.
                      Prueba otro día u otro profesional.
                    </p>
                  )
                  : (
                    <div className="market-slot-grid" role="group"
                      aria-label="Horas disponibles">
                      {visibleSlots.map((option) => (
                        <button key={option.time} type="button"
                          className={slotTime === option.time ? 'active' : ''}
                          aria-pressed={slotTime === option.time}
                          onClick={() => setSlotTime(option.time)}>
                          {option.time}
                        </button>
                      ))}
                    </div>
                  )}
            {slot && !professionalId && (
              <p className="market-note">
                Te atiende {slot.professionalName} (primer disponible).
              </p>
            )}
          </fieldset>
          <div className="market-form-grid">
            <label>
              Tu nombre *
              <input type="text" value={name} maxLength={80} required
                autoComplete="name"
                onChange={(e) => setName(e.target.value)} />
            </label>
            <label>
              Teléfono (10 dígitos) *
              <input type="tel" value={phone} inputMode="tel" required
                autoComplete="tel" placeholder="951 000 0000"
                onChange={(e) => setPhone(e.target.value)} />
            </label>
          </div>
          <label>
            Nota administrativa (opcional)
            <textarea value={note} maxLength={300} rows={2}
              placeholder="Ej. Llego 10 minutos antes. No escribas datos de salud."
              onChange={(e) => setNote(e.target.value)} />
          </label>
          <fieldset>
            <legend>5. Pago al atender (sin pago en línea)</legend>
            {store.paymentMethods.map((option) => (
              <label key={option} className="market-extra-row">
                <input type="radio" name="metodo-cita"
                  checked={method === option}
                  onChange={() => setMethod(option)} />
                <span>{PAYMENT_METHOD_LABELS[option]}</span>
              </label>
            ))}
          </fieldset>
          {formErrors.length > 0 && (
            <ul className="market-form-errors" role="alert">
              {formErrors.map((error) => <li key={error}>{error}</li>)}
            </ul>
          )}
          {submitError && (
            <p className="market-form-errors" role="alert">{submitError}</p>
          )}
          <button type="submit" className="market-primary-btn"
            disabled={submitting || !slot}>
            {submitting
              ? 'Agendando…'
              : slot && service
                ? `Solicitar cita · ${fmtDay(dateKey)} ${slot.time} · ${money(service.price)} al atender`
                : 'Elige una hora para continuar'}
          </button>
          <p className="market-checkout-hint">
            El negocio debe aceptar tu cita. Puedes cancelarla en línea
            mientras esté solicitada; ya aceptada, hasta{' '}
            {store.agendaCancelNoticeMinutes ?? 120} minutos antes.
          </p>
        </form>
      )}
    </section>
  );
}
