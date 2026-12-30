// Compra de boletos del cliente en la tienda pública (Bloque F):
// elegir sesión y cantidad por tipo con cupo restante real, total del
// servidor, nombre/teléfono MX y método habilitado. Folio, código de
// seguimiento y código de acceso por boleto. Sin pago en línea ni
// datos de tarjeta. En demo todo es simulado y etiquetado.
import { useEffect, useMemo, useState } from 'react';
import {
  PAYMENT_METHOD_LABELS, cancelPublicEventOrder,
  fetchEventAvailability, fetchPublicEventOrderStatus,
  submitPublicEventOrder,
  type EventAvailabilityOption, type MarketEvents,
  type MarketStore, type PublicEventOrderResult,
  type PublicEventOrderStatus, type PublicPaymentMethod,
} from './services';
import {
  customerCanCancelBooking, eventCustomerLabel, eventOrderTotal,
  paymentStatusLabel, ticketCount, validateEventRequest,
  type TicketSelection,
} from '../../domain/alojamientoEventos';
import { telLink, whatsappLink } from '../../domain/orderFlow';
import { Icon } from '../../shared/icons';
import { money } from './format';
import { newIdempotencyKey } from '../booking/bookingUi';
import '../booking/booking.css';

const fmtWhen = (iso: string): string =>
  new Date(iso).toLocaleString('es-MX', {
    weekday: 'long', day: 'numeric', month: 'long',
    hour: 'numeric', minute: '2-digit',
  });
const fmtTime = (iso: string): string =>
  new Date(iso).toLocaleTimeString('es-MX', {
    hour: 'numeric', minute: '2-digit',
  });

function friendlyEventError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/event|does not exist|schema cache/i.test(message)
      && !/evento|sesión|boleto|cupo/i.test(message)) {
    return 'La venta de boletos en línea aún no está activada en el servidor. Inténtalo más tarde o contacta al negocio.';
  }
  if (/fetch|network|failed/i.test(message)) {
    return 'No se pudo conectar. Revisa tu conexión y vuelve a intentarlo: si la compra sí llegó, el reintento no la duplica.';
  }
  if (/cupo|disponible|anticipación|teléfono|nombre|método|nota|compras|muchas|clave de envío|cancelar|contacta|sesión|boleto|evento|cobro/i.test(message)) {
    return message;
  }
  return 'No se pudo enviar la compra. Inténtalo de nuevo; tus datos se conservaron.';
}

export function EventStatusCard({ tracking, demo = false, onCancel,
  cancelling = false, cancelError = null }: {
  tracking: PublicEventOrderStatus;
  demo?: boolean;
  onCancel?: (reason: string) => void;
  cancelling?: boolean;
  cancelError?: string | null;
}) {
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const call = telLink(tracking.contactPhone);
  const whats = whatsappLink(tracking.contactWhatsapp,
    `Hola ${tracking.storeName}, tengo una duda sobre mis boletos ${tracking.folio}.`);
  const canCancel = Boolean(onCancel) && customerCanCancelBooking({
    status: tracking.status,
    startsAtMs: new Date(tracking.sessionStartsAt).getTime(),
    cancelNoticeHours: tracking.cancelNoticeHours,
    paid: tracking.paidAmount, now: new Date(),
  });
  const cancelHint = tracking.status === 'solicitada'
    ? 'Puedes cancelar mientras el negocio aún no acepta tu compra.'
    : tracking.status === 'confirmada'
      ? tracking.paidAmount > 0
        ? 'Ya hay un cobro registrado: contacta al negocio para revisar tu cancelación y reembolso.'
        : `Puedes cancelar en línea hasta ${tracking.cancelNoticeHours} horas antes de la sesión; después contacta al negocio.`
      : null;
  return (
    <div className="market-order-status" role="status">
      <div className="market-order-status-head">
        <div>
          <strong>{tracking.storeName}</strong>
          <small>Folio {tracking.folio}</small>
        </div>
        <span className="market-status-badge">
          {eventCustomerLabel(tracking.status)}
        </span>
      </div>
      {demo && (
        <p className="market-note">
          Demostración: compra simulada, ningún negocio la recibió.
        </p>
      )}
      {tracking.statusReason
        && ['rechazada', 'cancelada', 'vencida'].includes(tracking.status) && (
        <p className="market-form-errors" role="note">
          Motivo: {tracking.statusReason}
        </p>
      )}
      <dl className="market-confirmation-data">
        <div><dt>Evento</dt><dd>{tracking.eventName}</dd></div>
        <div><dt>Sesión</dt>
          <dd>{fmtWhen(tracking.sessionStartsAt)} – {fmtTime(tracking.sessionEndsAt)}</dd></div>
        {tracking.venue && (
          <div><dt>Lugar</dt><dd>{tracking.venue}</dd></div>
        )}
        <div><dt>Total</dt><dd>{money(tracking.total)}</dd></div>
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
      <strong>Tus códigos de acceso</strong>
      <p className="market-note">
        Presenta el código de cada boleto o tu folio {tracking.folio} en
        la entrada. Cada boleto entra una sola vez.
        {tracking.status === 'solicitada'
          ? ' El acceso se habilita cuando el negocio acepte tu compra.'
          : ''}
      </p>
      <ul>
        {tracking.tickets.map((ticket) => (
          <li key={ticket.ticketId}>
            {ticket.typeName} · {money(ticket.price)}
            {' · '}{ticket.enteredAt
              ? `Ya entró (${fmtWhen(ticket.enteredAt)})`
              : 'Sin entrar'}
            <div className="booking-code">{ticket.accessCode}</div>
          </li>
        ))}
      </ul>
      <p className="market-note">
        No se te cobró en línea. El pago se hace directo con el negocio
        por el método elegido.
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
          Cancelar mi compra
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
              {cancelling ? 'Cancelando…' : 'Sí, cancelar compra'}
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

export function EventTracking({ demo = false }: { demo?: boolean }) {
  const [code, setCode] = useState('');
  const [tracking, setTracking] = useState<PublicEventOrderStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const search = async () => {
    if (!code.trim()) {
      setError('Pega tu código de seguimiento de la compra.');
      return;
    }
    if (demo) {
      setError('En la demostración no hay compras reales que consultar.');
      return;
    }
    setBusy(true); setError(null); setCancelError(null);
    try {
      const found = await fetchPublicEventOrderStatus(code);
      if (!found) {
        setTracking(null);
        setError('No se encontró una compra con ese código. Revisa que esté completo.');
      } else setTracking(found);
    } catch (err) {
      setError(friendlyEventError(err));
    } finally { setBusy(false); }
  };

  const cancel = async (reason: string) => {
    setCancelling(true); setCancelError(null);
    try {
      await cancelPublicEventOrder(code, reason);
      const found = await fetchPublicEventOrderStatus(code);
      if (found) setTracking(found);
    } catch (err) {
      setCancelError(friendlyEventError(err));
    } finally { setCancelling(false); }
  };

  return (
    <div>
      <div className="market-tracking-form">
        <label>Código de seguimiento de tu compra
          <input value={code} autoComplete="off"
            placeholder="Pega el código que recibiste"
            onChange={(e) => setCode(e.target.value)} />
        </label>
        <button type="button" className="primary" disabled={busy}
          onClick={() => void search()}>
          {busy ? 'Buscando…' : 'Ver mis boletos'}
        </button>
      </div>
      {error && <p className="market-form-errors" role="alert">{error}</p>}
      {tracking && (
        <EventStatusCard tracking={tracking} demo={demo}
          onCancel={(reason) => void cancel(reason)}
          cancelling={cancelling} cancelError={cancelError} />
      )}
    </div>
  );
}

export function EventBooking({ store, events, demo = false }: {
  store: MarketStore;
  events: MarketEvents;
  demo?: boolean;
}) {
  const sessions = useMemo(
    () => [...events.sessions]
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
    [events.sessions]);
  const [sessionId, setSessionId] = useState(sessions[0]?.id ?? '');
  const [availability, setAvailability] = useState<
    EventAvailabilityOption[]>([]);
  const [loadingAvailability, setLoadingAvailability] = useState(false);
  const [availabilityError, setAvailabilityError] = useState<
    string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [method, setMethod] = useState<PublicPaymentMethod>(
    store.paymentMethods[0] ?? 'efectivo');
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PublicEventOrderResult | null>(null);
  const [idemKey] = useState(() => newIdempotencyKey('bol'));
  const session = sessions.find((s) => s.id === sessionId) ?? null;
  const event = session
    ? events.events.find((e) => e.id === session.eventId) ?? null
    : null;
  const selections: TicketSelection[] = availability
    .map((option) => ({
      ticketTypeId: option.ticketTypeId,
      quantity: Number(quantities[option.ticketTypeId] ?? 0),
    }))
    .filter((s) => s.quantity > 0);
  const total = eventOrderTotal(selections, availability.map((o) => ({
    id: o.ticketTypeId, tenantId: store.id, eventId: session?.eventId ?? '',
    name: o.typeName, price: o.price,
    quotaPerSession: o.quotaPerSession,
    available: true, active: true, sortOrder: 0,
  })));

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      if (!session) { setAvailability([]); return; }
      setLoadingAvailability(true); setAvailabilityError(null);
      try {
        let found: EventAvailabilityOption[];
        if (demo) {
          found = events.ticketTypes
            .filter((t) => t.eventId === session.eventId)
            .map((t) => {
              const remaining = events.sessionTickets.find(
                (x) => x.sessionId === session.id
                  && x.ticketTypeId === t.id)?.remaining
                ?? session.remaining;
              return {
                ticketTypeId: t.id, typeName: t.name, price: t.price,
                quotaPerSession: t.quotaPerSession, remaining,
                sessionRemaining: session.remaining,
                capacityTotal: session.capacityTotal,
              };
            });
        } else {
          found = await fetchEventAvailability({
            storeSlug: store.slug, sessionId: session.id,
          });
        }
        if (!cancelled) setAvailability(found);
      } catch (err) {
        if (!cancelled) {
          setAvailability([]);
          setAvailabilityError(friendlyEventError(err));
        }
      } finally {
        if (!cancelled) setLoadingAvailability(false);
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [session, demo, events.ticketTypes, events.sessionTickets,
    store.slug]);

  const submit = async () => {
    const validation = validateEventRequest({
      selections, customerName: name, customerPhone: phone,
      paymentMethod: method, paymentMethods: store.paymentMethods,
      note,
    });
    if (validation.length > 0) { setError(validation[0]); return; }
    if (!session || !event) {
      setError('Elige una sesión disponible.');
      return;
    }
    setBusy(true); setError(null);
    try {
      if (demo) {
        const tickets = selections.flatMap((selection) => {
          const option = availability.find(
            (o) => o.ticketTypeId === selection.ticketTypeId)!;
          return Array.from({ length: selection.quantity }, (_, i) => ({
            ticketId: `demo-ticket-${selection.ticketTypeId}-${i}`,
            typeName: option.typeName, price: option.price,
            accessCode: `codigo-demo-${selection.ticketTypeId}-${i + 1}`,
            enteredAt: null,
          }));
        });
        setResult({
          folio: 'BOL-DEMO', trackingCode: 'codigo-de-demostracion',
          status: 'solicitada', paymentStatus: 'pendiente',
          storeName: store.name, eventName: event.name,
          venue: event.venue, sessionStartsAt: session.startsAt,
          sessionEndsAt: session.endsAt, total, paidAmount: 0,
          balanceDue: total, paymentMethod: method, tickets,
          createdAt: new Date().toISOString(), idempotentReplay: false,
        });
        return;
      }
      const created = await submitPublicEventOrder({
        storeSlug: store.slug, sessionId: session.id, selections,
        customerName: name, customerPhone: phone,
        paymentMethod: method, note, idempotencyKey: idemKey,
      });
      setResult(created);
    } catch (err) {
      setError(friendlyEventError(err));
    } finally { setBusy(false); }
  };

  if (result) {
    return (
      <div className="market-confirmation" role="status">
        <h3>
          <Icon name="ok" size={20} /> Compra enviada
          {demo ? ' (demostración)' : ''}
        </h3>
        <p>
          {demo
            ? 'Así se vería tu confirmación. Ningún negocio recibió esta compra de ejemplo.'
            : 'El negocio debe aceptarla. Tu cupo ya quedó apartado mientras la revisan; el acceso se habilita al aceptarla.'}
        </p>
        <dl className="market-confirmation-data">
          <div><dt>Folio</dt><dd>{result.folio}</dd></div>
          <div><dt>Evento</dt><dd>{result.eventName}</dd></div>
          <div><dt>Sesión</dt>
            <dd>{fmtWhen(result.sessionStartsAt)} – {fmtTime(result.sessionEndsAt)}</dd></div>
          {result.venue && (
            <div><dt>Lugar</dt><dd>{result.venue}</dd></div>
          )}
          <div><dt>Total</dt><dd>{money(result.total)}</dd></div>
          <div><dt>Saldo</dt><dd>{money(result.balanceDue)}</dd></div>
        </dl>
        <strong>Códigos de acceso por boleto</strong>
        <ul>
          {result.tickets.map((ticket) => (
            <li key={ticket.ticketId}>
              {ticket.typeName} · {money(ticket.price)}
              <div className="booking-code">{ticket.accessCode}</div>
            </li>
          ))}
        </ul>
        <p className="market-note">
          Guarda también tu código de seguimiento para ver el estado o
          cancelar según la regla del negocio:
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
        Sin pago en línea: pagas directo con el negocio. Cancelación en
        línea según la anticipación del negocio.
        {demo ? ' Demostración etiquetada: nada se guarda.' : ''}
      </p>
      {events.events.map((item) => (
        <article key={item.id} className="booking-card">
          {item.imageUrl && (
            <img className="booking-photo" src={item.imageUrl}
              alt={item.name} loading="lazy" decoding="async" />
          )}
          <div className="booking-title">{item.name}</div>
          {item.venue && <p className="booking-sub">{item.venue}</p>}
          {item.description && (
            <p className="booking-note">{item.description}</p>
          )}
        </article>
      ))}
      <div className="booking-form">
        <label>Sesión
          <select value={sessionId}
            onChange={(e) => {
              setSessionId(e.target.value);
              setQuantities({});
            }}>
            {sessions.map((s) => {
              const item = events.events.find((e) => e.id === s.eventId);
              return (
                <option key={s.id} value={s.id}>
                  {item?.name ?? 'Evento'} · {fmtWhen(s.startsAt)}
                  {' · quedan '}{s.remaining} lugares
                </option>
              );
            })}
          </select>
        </label>
      </div>
      <h3>Boletos</h3>
      {loadingAvailability ? (
        <p className="market-note">Revisando cupo real…</p>
      ) : availabilityError ? (
        <p className="market-form-errors" role="alert">
          {availabilityError}
        </p>
      ) : availability.length === 0 ? (
        <p className="market-note">
          No hay boletos disponibles en esta sesión.
        </p>
      ) : (
        <div className="booking-form">
          {availability.map((option) => (
            <label key={option.ticketTypeId}>
              {option.typeName} · {money(option.price)}
              {' · quedan '}{option.remaining}
              <input type="number" min="0"
                max={Math.min(20, option.remaining)}
                inputMode="numeric"
                value={quantities[option.ticketTypeId] ?? '0'}
                disabled={option.remaining <= 0}
                onChange={(e) => setQuantities({
                  ...quantities,
                  [option.ticketTypeId]: e.target.value,
                })} />
            </label>
          ))}
        </div>
      )}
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
            onChange={(e) => setNote(e.target.value)} />
        </label>
        <p className="market-note" role="status">
          {ticketCount(selections)} boleto(s) · Total {money(total)}.
          El total final lo confirma el servidor al enviar.
        </p>
        {error && (
          <p className="market-form-errors" role="alert">{error}</p>
        )}
        <div className="booking-actions">
          <button type="button" className="primary" disabled={busy}
            onClick={() => void submit()}>
            {busy ? 'Enviando…' : 'Comprar boletos'}
          </button>
        </div>
      </div>
    </div>
  );
}
