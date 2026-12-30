// Reservación del cliente en la tienda pública (Bloque F): fechas,
// huéspedes, unidades libres reales, total/anticipo/saldo del servidor,
// nombre/teléfono MX y método habilitado. Sin cuenta obligatoria; sin
// pago en línea ni datos de tarjeta. Seguimiento/cancelación por código
// con la regla documentada. En demo todo es simulado y etiquetado.
import { useEffect, useState } from 'react';
import {
  PAYMENT_METHOD_LABELS, cancelPublicLodgingReservation,
  fetchLodgingAvailability, fetchPublicLodgingStatus,
  submitPublicLodgingReservation,
  type LodgingAvailabilityOption, type MarketLodging,
  type MarketStore, type PublicLodgingResult,
  type PublicLodgingStatus, type PublicPaymentMethod,
} from './services';
import {
  addDaysToKey, customerCanCancelBooking, depositDue,
  lodgingCustomerLabel, lodgingTotal, nightsBetween,
  paymentStatusLabel, validateLodgingRequest,
} from '../../domain/alojamientoEventos';
import { localDateKey } from '../../domain/agenda';
import { telLink, whatsappLink } from '../../domain/orderFlow';
import { Icon } from '../../shared/icons';
import { money } from './format';
import { newIdempotencyKey } from '../booking/bookingUi';
import '../booking/booking.css';

const fmtDay = (dateKey: string): string => {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(y, m - 1, d).toLocaleDateString('es-MX', {
    weekday: 'long', day: 'numeric', month: 'long',
  });
};

function friendlyLodgingError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/lodging|does not exist|schema cache/i.test(message)) {
    return 'Las reservaciones en línea aún no están activadas en el servidor. Inténtalo más tarde o contacta al negocio.';
  }
  if (/fetch|network|failed/i.test(message)) {
    return 'No se pudo conectar. Revisa tu conexión y vuelve a intentarlo: si la reservación sí llegó, el reintento no la duplica.';
  }
  if (/ocupad|disponible|anticipación|teléfono|nombre|método|nota|reservaciones|muchas|clave de envío|cancelar|contacta|unidad|fecha|noches|huéspedes|cobro/i.test(message)) {
    return message;
  }
  return 'No se pudo enviar la reservación. Inténtalo de nuevo; tus datos se conservaron.';
}

export function LodgingStatusCard({ tracking, demo = false, onCancel,
  cancelling = false, cancelError = null }: {
  tracking: PublicLodgingStatus;
  demo?: boolean;
  onCancel?: (reason: string) => void;
  cancelling?: boolean;
  cancelError?: string | null;
}) {
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const call = telLink(tracking.contactPhone);
  const whats = whatsappLink(tracking.contactWhatsapp,
    `Hola ${tracking.storeName}, tengo una duda sobre mi reservación ${tracking.folio}.`);
  const startAt = new Date(
    `${tracking.checkIn}T${tracking.checkinTime}:00`);
  const canCancel = Boolean(onCancel) && customerCanCancelBooking({
    status: tracking.status, startsAtMs: startAt.getTime(),
    cancelNoticeHours: tracking.cancelNoticeHours,
    paid: tracking.paidAmount, now: new Date(),
  });
  const cancelHint = tracking.status === 'solicitada'
    ? 'Puedes cancelar mientras el negocio aún no acepta tu reservación.'
    : tracking.status === 'confirmada'
      ? tracking.paidAmount > 0
        ? 'Ya hay un cobro registrado: contacta al negocio para revisar tu cancelación y reembolso.'
        : `Puedes cancelar en línea hasta ${tracking.cancelNoticeHours} horas antes de la entrada; después contacta al negocio.`
      : null;
  return (
    <div className="market-order-status" role="status">
      <div className="market-order-status-head">
        <div>
          <strong>{tracking.storeName}</strong>
          <small>Folio {tracking.folio}</small>
        </div>
        <span className="market-status-badge">
          {lodgingCustomerLabel(tracking.status)}
        </span>
      </div>
      {demo && (
        <p className="market-note">
          Demostración: reservación simulada, ningún negocio la recibió.
        </p>
      )}
      {tracking.statusReason
        && ['rechazada', 'cancelada', 'vencida'].includes(tracking.status) && (
        <p className="market-form-errors" role="note">
          Motivo: {tracking.statusReason}
        </p>
      )}
      <dl className="market-confirmation-data">
        <div><dt>Unidad</dt><dd>{tracking.unitName}</dd></div>
        <div><dt>Entrada</dt>
          <dd>{fmtDay(tracking.checkIn)} desde las {tracking.checkinTime}</dd></div>
        <div><dt>Salida</dt>
          <dd>{fmtDay(tracking.checkOut)} hasta las {tracking.checkoutTime}</dd></div>
        <div><dt>Noches</dt><dd>{tracking.nights}</dd></div>
        <div><dt>Huéspedes</dt><dd>{tracking.guests}</dd></div>
        <div><dt>Total</dt><dd>{money(tracking.total)}</dd></div>
        {tracking.depositDue > 0 && (
          <div><dt>Anticipo pedido</dt>
            <dd>{money(tracking.depositDue)}</dd></div>
        )}
        <div><dt>Cobrado</dt><dd>{money(tracking.paidAmount)}</dd></div>
        <div><dt>Saldo pendiente</dt>
          <dd>{money(tracking.balanceDue)}</dd></div>
        <div><dt>Cobro</dt>
          <dd>{paymentStatusLabel(
            tracking.paymentStatus, tracking.total,
            tracking.paidAmount)}</dd></div>
        {tracking.paymentMethod && (
          <div><dt>Método de pago</dt>
            <dd>{PAYMENT_METHOD_LABELS[tracking.paymentMethod]}</dd></div>
        )}
        {tracking.customerNote && (
          <div><dt>Tu nota</dt><dd>{tracking.customerNote}</dd></div>
        )}
      </dl>
      <p className="market-note">
        No se te cobró en línea. El anticipo y el saldo se pagan directo
        con el negocio por el método elegido.
      </p>
      {(call || whats) && (
        <div className="market-contact-actions">
          {call && <a href={call}>Llamar al negocio</a>}
          {whats && (
            <a href={whats} target="_blank" rel="noreferrer">
              WhatsApp al negocio
            </a>
          )}
        </div>
      )}
      {cancelHint && onCancel && (
        <p className="market-note">{cancelHint}</p>
      )}
      {cancelError && (
        <p className="market-form-errors" role="alert">{cancelError}</p>
      )}
      {canCancel && !confirming && (
        <button type="button" className="market-danger-button"
          onClick={() => setConfirming(true)}>
          Cancelar mi reservación
        </button>
      )}
      {canCancel && confirming && (
        <div className="market-cancel-box">
          <label>Motivo (opcional)
            <textarea rows={2} maxLength={300} value={reason}
              onChange={(e) => setReason(e.target.value)} />
          </label>
          <div className="market-contact-actions">
            <button type="button" className="market-danger-button"
              disabled={cancelling}
              onClick={() => onCancel?.(reason.trim())}>
              {cancelling ? 'Cancelando…' : 'Sí, cancelar reservación'}
            </button>
            <button type="button" disabled={cancelling}
              onClick={() => setConfirming(false)}>
              Volver
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export function LodgingTracking({ demo = false }: { demo?: boolean }) {
  const [code, setCode] = useState('');
  const [tracking, setTracking] = useState<PublicLodgingStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const search = async () => {
    if (!code.trim()) {
      setError('Pega tu código de seguimiento de la reservación.');
      return;
    }
    if (demo) {
      setError('En la demostración no hay reservaciones reales que consultar.');
      return;
    }
    setBusy(true); setError(null); setCancelError(null);
    try {
      const found = await fetchPublicLodgingStatus(code);
      if (!found) {
        setTracking(null);
        setError('No se encontró una reservación con ese código. Revisa que esté completo.');
      } else setTracking(found);
    } catch (err) {
      setError(friendlyLodgingError(err));
    } finally { setBusy(false); }
  };

  const cancel = async (reason: string) => {
    setCancelling(true); setCancelError(null);
    try {
      await cancelPublicLodgingReservation(code, reason);
      const found = await fetchPublicLodgingStatus(code);
      if (found) setTracking(found);
    } catch (err) {
      setCancelError(friendlyLodgingError(err));
    } finally { setCancelling(false); }
  };

  return (
    <div>
      <div className="market-tracking-form">
        <label>Código de seguimiento de tu reservación
          <input value={code} autoComplete="off"
            placeholder="Pega el código que recibiste"
            onChange={(e) => setCode(e.target.value)} />
        </label>
        <button type="button" className="primary" disabled={busy}
          onClick={() => void search()}>
          {busy ? 'Buscando…' : 'Ver mi reservación'}
        </button>
      </div>
      {error && <p className="market-form-errors" role="alert">{error}</p>}
      {tracking && (
        <LodgingStatusCard tracking={tracking} demo={demo}
          onCancel={(reason) => void cancel(reason)}
          cancelling={cancelling} cancelError={cancelError} />
      )}
    </div>
  );
}

export function LodgingBooking({ store, lodging, demo = false }: {
  store: MarketStore;
  lodging: MarketLodging;
  demo?: boolean;
}) {
  const today = localDateKey(new Date());
  const minCheckIn = addDaysToKey(
    today, store.lodgingMinNoticeDays ?? 0);
  const [checkIn, setCheckIn] = useState(
    addDaysToKey(minCheckIn, 1));
  const [checkOut, setCheckOut] = useState(
    addDaysToKey(minCheckIn, 3));
  const [guests, setGuests] = useState('2');
  const [options, setOptions] = useState<LodgingAvailabilityOption[]>([]);
  const [loadingOptions, setLoadingOptions] = useState(false);
  const [optionsError, setOptionsError] = useState<string | null>(null);
  const [unitId, setUnitId] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [method, setMethod] = useState<PublicPaymentMethod>(
    store.paymentMethods[0] ?? 'efectivo');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PublicLodgingResult | null>(null);
  const [idemKey] = useState(() => newIdempotencyKey('res'));
  const nights = nightsBetween(checkIn, checkOut) ?? 0;
  const selected = options.find((o) => o.unitId === unitId) ?? null;

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (nights <= 0 || Number(guests) < 1) {
        setOptions([]); setUnitId('');
        return;
      }
      setLoadingOptions(true); setOptionsError(null);
      try {
        let found: LodgingAvailabilityOption[];
        if (demo) {
          found = lodging.units
            .filter((u) => u.capacityGuests >= Number(guests))
            .map((u) => {
              const total = lodgingTotal(nights, u.nightlyRate);
              const due = depositDue(total, {
                depositType: store.lodgingDepositType ?? 'ninguno',
                depositValue: store.lodgingDepositValue ?? 0,
              });
              return {
                unitId: u.id, unitName: u.name,
                description: u.description,
                capacityGuests: u.capacityGuests,
                nightlyRate: u.nightlyRate, availableQuantity: 1,
                nights, total, depositDue: due,
                balanceDue: Math.round((total - due) * 100) / 100,
              };
            });
        } else {
          found = await fetchLodgingAvailability({
            storeSlug: store.slug, checkIn, checkOut,
            guests: Number(guests),
          });
        }
        if (cancelled) return;
        setOptions(found);
        setUnitId((current) => found.some((o) => o.unitId === current)
          ? current : found[0]?.unitId ?? '');
      } catch (err) {
        if (!cancelled) {
          setOptions([]); setUnitId('');
          setOptionsError(friendlyLodgingError(err));
        }
      } finally {
        if (!cancelled) setLoadingOptions(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [checkIn, checkOut, guests, nights, demo, lodging.units,
    store.slug, store.lodgingDepositType, store.lodgingDepositValue]);

  const submit = async () => {
    const validation = validateLodgingRequest({
      checkIn, checkOut, guests: Number(guests),
      settings: {
        minNights: store.lodgingMinNights ?? 1,
        maxNights: store.lodgingMaxNights ?? 30,
      },
      customerName: name, customerPhone: phone,
      paymentMethod: method, paymentMethods: store.paymentMethods,
      note,
    });
    if (validation.length > 0) { setError(validation[0]); return; }
    if (!selected) {
      setError('Elige una unidad disponible en esas fechas.');
      return;
    }
    setBusy(true); setError(null);
    try {
      if (demo) {
        setResult({
          folio: 'RES-DEMO', trackingCode: 'codigo-de-demostracion',
          status: 'solicitada', paymentStatus: 'pendiente',
          storeName: store.name, unitName: selected.unitName,
          checkIn, checkOut, nights, guests: Number(guests),
          nightlyRate: selected.nightlyRate, total: selected.total,
          depositDue: selected.depositDue,
          balanceDue: selected.balanceDue, paidAmount: 0,
          paymentMethod: method, createdAt: new Date().toISOString(),
          idempotentReplay: false,
        });
        return;
      }
      const created = await submitPublicLodgingReservation({
        storeSlug: store.slug, unitId: selected.unitId,
        checkIn, checkOut, guests: Number(guests),
        customerName: name, customerPhone: phone,
        paymentMethod: method, note,
        idempotencyKey: idemKey,
      });
      setResult(created);
    } catch (err) {
      setError(friendlyLodgingError(err));
    } finally { setBusy(false); }
  };

  if (result) {
    return (
      <div className="market-confirmation" role="status">
        <h3>
          <Icon name="ok" size={20} /> Reservación enviada
          {demo ? ' (demostración)' : ''}
        </h3>
        <p>
          {demo
            ? 'Así se vería tu confirmación. Ningún negocio recibió esta reservación de ejemplo.'
            : 'El negocio debe aceptarla. Tu unidad ya quedó apartada mientras la revisan; te contactarán por teléfono o WhatsApp.'}
        </p>
        <dl className="market-confirmation-data">
          <div><dt>Folio</dt><dd>{result.folio}</dd></div>
          <div><dt>Unidad</dt><dd>{result.unitName}</dd></div>
          <div><dt>Entrada</dt>
            <dd>{fmtDay(result.checkIn)} desde las {store.lodgingCheckinTime ?? '15:00'}</dd></div>
          <div><dt>Salida</dt>
            <dd>{fmtDay(result.checkOut)} hasta las {store.lodgingCheckoutTime ?? '12:00'}</dd></div>
          <div><dt>Noches</dt><dd>{result.nights}</dd></div>
          <div><dt>Total</dt><dd>{money(result.total)}</dd></div>
          {result.depositDue > 0 && (
            <div><dt>Anticipo pedido</dt>
              <dd>{money(result.depositDue)}</dd></div>
          )}
          <div><dt>Saldo</dt><dd>{money(result.balanceDue)}</dd></div>
        </dl>
        <p className="market-note">
          Guarda tu código de seguimiento para ver el estado o cancelar
          según la regla del negocio:
        </p>
        <p className="booking-code">{result.trackingCode}</p>
        <p className="market-note">
          No se te cobró en línea ni se pidieron datos de tarjeta.
        </p>
      </div>
    );
  }

  return (
    <div>
      <p className="market-note">
        Entrada desde las {store.lodgingCheckinTime ?? '15:00'} · Salida
        hasta las {store.lodgingCheckoutTime ?? '12:00'} · De{' '}
        {store.lodgingMinNights ?? 1} a {store.lodgingMaxNights ?? 30}{' '}
        noches. Sin pago en línea: pagas directo con el negocio.
        {demo ? ' Demostración etiquetada: nada se guarda.' : ''}
      </p>
      <div className="booking-form">
        <div className="booking-grid2">
          <label>Fecha de entrada
            <input type="date" value={checkIn} min={minCheckIn}
              onChange={(e) => setCheckIn(e.target.value)} />
          </label>
          <label>Fecha de salida
            <input type="date" value={checkOut}
              min={addDaysToKey(checkIn, 1)}
              onChange={(e) => setCheckOut(e.target.value)} />
          </label>
        </div>
        <label>Huéspedes
          <input type="number" min="1" max="50" inputMode="numeric"
            value={guests} onChange={(e) => setGuests(e.target.value)} />
        </label>
      </div>
      <h3>Unidades disponibles</h3>
      {loadingOptions ? (
        <p className="market-note">Revisando disponibilidad real…</p>
      ) : optionsError ? (
        <p className="market-form-errors" role="alert">{optionsError}</p>
      ) : options.length === 0 ? (
        <p className="market-note">
          No hay unidades libres para esas fechas y huéspedes. Prueba
          otras fechas.
        </p>
      ) : options.map((option) => {
        const unit = lodging.units.find((u) => u.id === option.unitId);
        return (
          <article key={option.unitId}
            className={`booking-card${unitId === option.unitId ? ' focused' : ''}`}>
            {unit?.imageUrl && (
              <img className="booking-photo" src={unit.imageUrl}
                alt={option.unitName} loading="lazy" decoding="async" />
            )}
            <div className="booking-row">
              <span className="booking-title">{option.unitName}</span>
              <strong>{money(option.total)}</strong>
            </div>
            <p className="booking-sub">
              Hasta {option.capacityGuests} huéspedes ·{' '}
              {money(option.nightlyRate)} por noche · {option.nights}
              {option.nights === 1 ? ' noche' : ' noches'} ·{' '}
              {option.availableQuantity} libre(s)
            </p>
            {option.description && (
              <p className="booking-note">{option.description}</p>
            )}
            <p className="booking-sub">
              {option.depositDue > 0
                ? `Anticipo ${money(option.depositDue)} · Saldo ${money(option.balanceDue)}`
                : 'Sin anticipo'}
            </p>
            <div className="booking-actions">
              <button type="button"
                className={unitId === option.unitId ? 'primary' : ''}
                aria-pressed={unitId === option.unitId}
                onClick={() => setUnitId(option.unitId)}>
                {unitId === option.unitId
                  ? 'Unidad elegida' : 'Elegir esta unidad'}
              </button>
            </div>
          </article>
        );
      })}
      <div className="booking-form">
        <div className="booking-grid2">
          <label>Tu nombre
            <input value={name} maxLength={80} autoComplete="name"
              onChange={(e) => setName(e.target.value)} />
          </label>
          <label>Teléfono (10 dígitos)
            <input value={phone} inputMode="tel" maxLength={20}
              autoComplete="tel"
              onChange={(e) => setPhone(e.target.value)} />
          </label>
        </div>
        <label>Método de pago con el negocio
          <select value={method}
            onChange={(e) => setMethod(
              e.target.value as PublicPaymentMethod)}>
            {store.paymentMethods.map((m) => (
              <option key={m} value={m}>{PAYMENT_METHOD_LABELS[m]}</option>
            ))}
          </select>
        </label>
        <label>Nota para el negocio (opcional)
          <textarea rows={2} maxLength={300} value={note}
            placeholder="Ej. Llegamos en la tarde"
            onChange={(e) => setNote(e.target.value)} />
        </label>
        {selected && (
          <p className="market-note" role="status">
            Total {money(selected.total)}
            {selected.depositDue > 0
              ? ` · Anticipo ${money(selected.depositDue)} · Saldo ${money(selected.balanceDue)}`
              : ' · Sin anticipo'}
            . El total final lo confirma el servidor al enviar.
          </p>
        )}
        {error && (
          <p className="market-form-errors" role="alert">{error}</p>
        )}
        <div className="booking-actions">
          <button type="button" className="primary" disabled={busy}
            onClick={() => void submit()}>
            {busy ? 'Enviando…' : 'Enviar reservación'}
          </button>
        </div>
      </div>
    </div>
  );
}
