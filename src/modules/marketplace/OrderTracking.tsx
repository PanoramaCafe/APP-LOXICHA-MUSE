// Seguimiento del pedido del cliente (docs/FLUJO_PEDIDO_CLIENTE.md §3-4):
// vista de estado que se actualiza sola por consulta periódica (cada 10 s
// mientras el pedido sigue vivo; sin fingir push ni realtime), línea de
// estados según la entrega, productos con variantes/notas, total, pago,
// contacto del negocio por llamada/WhatsApp y cancelación solo en
// «Orden recibida». Funciona por código sin cuenta; con cuenta el historial
// enlaza aquí con el mismo código.
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import {
  cancelPublicRequest, customerStatusLabel, fetchPublicRequestStatus,
  FULFILLMENT_LABELS, PAYMENT_METHOD_LABELS,
  type PublicRequestStatus,
} from './services';
import {
  customerCanCancel, customerWhatsAppMessage, isTerminalStatus,
  orderTimeline, telLink, whatsappLink,
} from '../../domain/orderFlow';
import { choiceSnapshotLabel } from '../../domain/choiceGroups';
import { money } from './format';

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pendiente: 'Pago pendiente (se paga al recibir tu pedido)',
  pagada: 'Pagado',
  reembolsada: 'Reembolsado',
};

export const TRACKING_POLL_MS = 10_000;

function friendlyTrackingError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/cancel_public_request|get_public_request_status|does not exist|schema cache/i.test(message)) {
    return 'El seguimiento en línea aún no está activado en el servidor. Inténtalo más tarde o contacta al negocio.';
  }
  if (/fetch|network|failed/i.test(message)) {
    return 'No se pudo conectar. Revisa tu conexión; el estado se volverá a consultar solo.';
  }
  if (/ya fue aceptado|No encontramos|motivo/i.test(message)) return message;
  return 'No se pudo consultar el estado. Inténtalo de nuevo.';
}

/** Tarjeta de estado de un pedido ya consultado (sin lógica de red). */
export function OrderStatusCard({ tracking, demo = false, onCancel, cancelling = false, cancelError = null }: {
  tracking: PublicRequestStatus;
  demo?: boolean;
  onCancel?: (reason: string) => void;
  cancelling?: boolean;
  cancelError?: string | null;
}) {
  const [confirmingCancel, setConfirmingCancel] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const timeline = orderTimeline(tracking.status, tracking.fulfillmentType);
  const call = telLink(tracking.contactPhone);
  const whats = whatsappLink(
    tracking.contactWhatsapp,
    customerWhatsAppMessage(tracking.storeName, tracking.folio),
  );
  const canCancel = customerCanCancel(tracking.status) && Boolean(onCancel);

  return (
    <div className="market-order-status" role="status">
      <div className="market-order-status-head">
        <div>
          <strong>{tracking.storeName}</strong>
          <small>Folio {tracking.folio}</small>
        </div>
        <span className="market-status-badge">
          {customerStatusLabel(tracking.status, tracking.fulfillmentType)}
        </span>
      </div>
      {demo && (
        <p className="market-note">
          Demostración: estado simulado, ningún negocio recibió este pedido.
        </p>
      )}
      <ol className="market-timeline" aria-label="Estado de tu pedido">
        {timeline.map((step) => (
          <li key={step.status} className={step.state}
            aria-current={step.state === 'current' ? 'step' : undefined}>
            <span className="market-timeline-dot" aria-hidden="true" />
            <span>{step.label}</span>
          </li>
        ))}
      </ol>
      {tracking.statusReason
        && (tracking.status === 'rechazada'
          || tracking.status === 'cancelada'
          || tracking.status === 'vencida') && (
        <p className="market-form-errors" role="note">
          Motivo: {tracking.statusReason}
        </p>
      )}
      {tracking.items.length > 0 && (
        <ul className="market-order-items">
          {tracking.items.map((item, i) => (
            <li key={`${item.name}-${i}`}>
              <span>
                {item.quantity} × {item.name}
                {item.variantName ? ` · ${item.variantName}` : ''}
                {choiceSnapshotLabel(item.choices)
                  ? ` · ${choiceSnapshotLabel(item.choices)}` : ''}
                {(item.extras ?? []).length > 0
                  ? ` + ${(item.extras ?? []).map((e) => e.name).join(', + ')}`
                  : ''}
                {item.note ? <small>Comentario: {item.note}</small> : null}
              </span>
              <strong>{money(item.lineTotal)}</strong>
            </li>
          ))}
        </ul>
      )}
      <dl className="market-confirmation-data">
        {tracking.fulfillmentType && (
          <div>
            <dt>Entrega</dt>
            <dd>{FULFILLMENT_LABELS[tracking.fulfillmentType]}</dd>
          </div>
        )}
        {tracking.deliveryAddress && (
          <div><dt>Dirección</dt><dd>{tracking.deliveryAddress}</dd></div>
        )}
        {tracking.deliveryReferences && (
          <div><dt>Referencias</dt><dd>{tracking.deliveryReferences}</dd></div>
        )}
        {tracking.tableLabel && (
          <div><dt>Mesa</dt><dd>{tracking.tableLabel}</dd></div>
        )}
        {tracking.prepTimeMinutes !== null
          && !isTerminalStatus(tracking.status) && (
          <div>
            <dt>Tiempo estimado</dt>
            <dd>{tracking.prepTimeMinutes} min de preparación</dd>
          </div>
        )}
        <div><dt>Subtotal</dt><dd>{money(tracking.subtotal)}</dd></div>
        {tracking.deliveryFee > 0 && (
          <div><dt>Envío a domicilio</dt><dd>{money(tracking.deliveryFee)}</dd></div>
        )}
        <div><dt>Total</dt><dd>{money(tracking.total)}</dd></div>
        <div>
          <dt>Pago</dt>
          <dd>
            {PAYMENT_STATUS_LABELS[tracking.paymentStatus]
              ?? tracking.paymentStatus}
            {tracking.paymentMethod
              ? ` · ${PAYMENT_METHOD_LABELS[tracking.paymentMethod]}` : ''}
          </dd>
        </div>
      </dl>

      {(call || whats) && (
        <div className="market-contact-actions">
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
        </div>
      )}

      {canCancel && !confirmingCancel && (
        <button type="button" className="market-danger-btn"
          onClick={() => setConfirmingCancel(true)}>
          Cancelar mi pedido
        </button>
      )}
      {canCancel && confirmingCancel && (
        <div className="market-cancel-box">
          <p>
            Puedes cancelar porque el negocio aún no acepta tu pedido.
            Esta acción no se puede deshacer.
          </p>
          <label>
            Motivo (opcional)
            <input type="text" value={cancelReason} maxLength={300}
              placeholder="Ej. Me equivoqué de producto"
              onChange={(e) => setCancelReason(e.target.value)} />
          </label>
          {cancelError && (
            <p className="market-form-errors" role="alert">{cancelError}</p>
          )}
          <div className="market-contact-actions">
            <button type="button" className="market-danger-btn"
              disabled={cancelling}
              onClick={() => onCancel?.(cancelReason)}>
              {cancelling ? 'Cancelando…' : 'Sí, cancelar pedido'}
            </button>
            <button type="button" className="market-secondary-btn"
              disabled={cancelling}
              onClick={() => setConfirmingCancel(false)}>
              No, conservarlo
            </button>
          </div>
        </div>
      )}
      {!isTerminalStatus(tracking.status) && (
        <p className="market-checkout-hint">
          Esta vista se actualiza sola cada pocos segundos mientras el
          pedido sigue en curso.
        </p>
      )}
    </div>
  );
}

/**
 * Seguimiento por código con consulta periódica. `initialCode` permite
 * abrirlo directo tras enviar el pedido o desde el historial de la cuenta.
 */
export function OrderTracking({ initialCode = '', demo = false }: {
  initialCode?: string;
  demo?: boolean;
}) {
  const [code, setCode] = useState(initialCode);
  const [activeCode, setActiveCode] = useState(initialCode.trim());
  const [tracking, setTracking] = useState<PublicRequestStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(Boolean(initialCode.trim()) && !demo);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const statusRef = useRef<string>('');
  const inputId = useId();

  const refresh = useCallback(async (trackingCode: string) => {
    const found = await fetchPublicRequestStatus(trackingCode);
    if (!found) {
      setTracking(null);
      statusRef.current = '';
      setError('No encontramos un pedido con ese código. Revisa que esté completo.');
      return null;
    }
    setTracking(found);
    statusRef.current = found.status;
    setError(null);
    return found;
  }, []);

  useEffect(() => {
    if (demo || !activeCode) return;
    let cancelled = false;
    const kick = window.setTimeout(() => {
      refresh(activeCode)
        .catch((err: unknown) => {
          if (!cancelled) setError(friendlyTrackingError(err));
        })
        .finally(() => { if (!cancelled) setBusy(false); });
    }, 0);
    const timer = window.setInterval(() => {
      if (isTerminalStatus(statusRef.current)) return;
      refresh(activeCode).catch(() => undefined);
    }, TRACKING_POLL_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(kick);
      window.clearInterval(timer);
    };
  }, [activeCode, demo, refresh]);

  const consult = () => {
    const trimmed = code.trim();
    if (!trimmed) {
      setError('Escribe tu código de seguimiento.');
      return;
    }
    if (demo) {
      setTracking(null);
      setError('Demostración: el seguimiento real funciona cuando la tienda está conectada; aquí no se guardó ningún pedido.');
      return;
    }
    setCancelError(null);
    if (trimmed === activeCode) {
      setBusy(true);
      refresh(trimmed)
        .catch((err: unknown) => setError(friendlyTrackingError(err)))
        .finally(() => setBusy(false));
    } else {
      setActiveCode(trimmed);
    }
  };

  const cancel = async (reason: string) => {
    if (!activeCode) return;
    setCancelling(true);
    setCancelError(null);
    try {
      await cancelPublicRequest(activeCode, reason);
      await refresh(activeCode);
    } catch (err) {
      setCancelError(friendlyTrackingError(err));
      // Si el negocio lo aceptó justo antes, el estado nuevo se refleja.
      refresh(activeCode).catch(() => undefined);
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div>
      <div className="market-tracking-form">
        <label className="sr-only" htmlFor={inputId}>
          Código de seguimiento
        </label>
        <input
          id={inputId} type="text" value={code}
          placeholder="Pega tu código de seguimiento"
          onChange={(e) => setCode(e.target.value)}
        />
        <button type="button" className="market-secondary-btn"
          disabled={busy} onClick={consult}>
          {busy ? 'Consultando…' : 'Consultar'}
        </button>
      </div>
      {error && <p className="market-form-errors" role="alert">{error}</p>}
      {tracking && (
        <OrderStatusCard
          tracking={tracking}
          onCancel={(reason) => void cancel(reason)}
          cancelling={cancelling}
          cancelError={cancelError}
        />
      )}
    </div>
  );
}
