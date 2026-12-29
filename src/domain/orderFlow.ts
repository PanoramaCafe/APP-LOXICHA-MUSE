// Flujo del pedido del cliente (docs/FLUJO_PEDIDO_CLIENTE.md): etiquetas y
// reglas puras compartidas por marketplace, pedidos, cuenta de cliente y
// alarma. Sin React ni infraestructura: todo se prueba con unit tests.

/** Forma de entrega que el negocio puede ofrecer (configuración por tienda). */
import { choiceSnapshotLabel } from './choiceGroups';
import type { ChoiceSnapshot } from './types';

export type FulfillmentType = 'domicilio' | 'recoger' | 'comer_dentro';

export const FULFILLMENT_TYPES: FulfillmentType[] = [
  'domicilio', 'recoger', 'comer_dentro',
];

export function isFulfillmentType(value: unknown): value is FulfillmentType {
  return value === 'domicilio' || value === 'recoger'
    || value === 'comer_dentro';
}

export const FULFILLMENT_LABELS: Record<FulfillmentType, string> = {
  domicilio: 'A domicilio',
  recoger: 'Pick up · pasar a recoger',
  comer_dentro: 'Comer dentro del negocio',
};

export const FULFILLMENT_SHORT_LABELS: Record<FulfillmentType, string> = {
  domicilio: 'Domicilio',
  recoger: 'Pick up',
  comer_dentro: 'Comer dentro',
};

/** Etiqueta de «listo» según la entrega elegida (nunca genérica). */
export function readyLabel(
  fulfillment: FulfillmentType | null | undefined,
): string {
  switch (fulfillment) {
    case 'domicilio': return 'Listo, sale a domicilio';
    case 'comer_dentro': return 'Listo en mesa';
    default: return 'Listo para recoger';
  }
}

/** Etiqueta de la entrega final según la forma elegida. */
export function deliveredLabel(
  fulfillment: FulfillmentType | null | undefined,
): string {
  switch (fulfillment) {
    case 'domicilio': return 'Entregado en tu domicilio';
    case 'comer_dentro': return 'Entregado en tu mesa';
    default: return 'Entregado';
  }
}

/**
 * Lo que ve el cliente por estado interno. `lista` y `finalizada` cambian
 * según la entrega; rechazada/cancelada llevan motivo aparte.
 */
export function customerStatusLabel(
  status: string,
  fulfillment?: FulfillmentType | null,
): string {
  switch (status) {
    case 'solicitada': return 'Orden recibida';
    case 'confirmada': return 'Orden aceptada';
    case 'en_ejecucion': return 'En preparación';
    case 'lista': return readyLabel(fulfillment);
    case 'finalizada': return deliveredLabel(fulfillment);
    case 'rechazada': return 'No pudimos aceptar tu pedido';
    case 'cancelada': return 'Pedido cancelado';
    case 'vencida': return 'Pedido vencido';
    default: return status;
  }
}

/** Lo que ve el negocio en su bandeja. */
export function businessStatusLabel(
  status: string,
  fulfillment?: FulfillmentType | null,
): string {
  switch (status) {
    case 'solicitada': return 'Nuevo · por atender';
    case 'confirmada': return 'Aceptado';
    case 'en_ejecucion': return 'En preparación';
    case 'lista': return readyLabel(fulfillment);
    case 'finalizada': return 'Entregado';
    case 'rechazada': return 'Rechazado';
    case 'cancelada': return 'Cancelado';
    case 'vencida': return 'Vencido';
    default: return status;
  }
}

/** Estados terminales: ya no cambian ni se sigue consultando. */
export const TERMINAL_STATUSES = [
  'finalizada', 'rechazada', 'cancelada', 'vencida',
];

export const isTerminalStatus = (status: string): boolean =>
  TERMINAL_STATUSES.includes(status);

/** El cliente solo puede cancelar mientras está en «Orden recibida». */
export const customerCanCancel = (status: string): boolean =>
  status === 'solicitada';

export interface TimelineStep {
  status: string;
  label: string;
  state: 'done' | 'current' | 'pending';
}

const TIMELINE_ORDER = [
  'solicitada', 'confirmada', 'en_ejecucion', 'lista', 'finalizada',
];

/**
 * Línea de estados del seguimiento. En rechazada/cancelada/vencida se
 * muestra el recorrido hasta donde llegó y el cierre como paso actual;
 * el motivo se muestra aparte (status_reason de la base).
 */
export function orderTimeline(
  status: string,
  fulfillment?: FulfillmentType | null,
): TimelineStep[] {
  if (status === 'rechazada' || status === 'cancelada'
      || status === 'vencida') {
    return [
      { status: 'solicitada', label: 'Orden recibida', state: 'done' },
      {
        status,
        label: customerStatusLabel(status, fulfillment),
        state: 'current',
      },
    ];
  }
  const index = TIMELINE_ORDER.indexOf(status);
  const current = index >= 0 ? index : 0;
  return TIMELINE_ORDER.map((step, i) => ({
    status: step,
    label: customerStatusLabel(step, fulfillment),
    state: i < current ? 'done' : i === current ? 'current' : 'pending',
  }));
}

/** Teléfono México a 10 dígitos (acepta +52 / 521), igual que la RPC. */
export function normalizePhone10(phone: string): string {
  let digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('52')) digits = digits.slice(2);
  if (digits.length === 13 && digits.startsWith('521')) digits = digits.slice(3);
  return digits;
}

export const isValidPhone10 = (phone: string): boolean =>
  /^[0-9]{10}$/.test(normalizePhone10(phone));

/** Enlace tel: con lada de México; null si el teléfono no es válido. */
export function telLink(phone: string | null | undefined): string | null {
  if (!phone || !isValidPhone10(phone)) return null;
  return `tel:+52${normalizePhone10(phone)}`;
}

/**
 * Enlace wa.me con mensaje prellenado (folio incluido cuando se conoce).
 * null si el teléfono no es válido: nunca se inventa un número.
 */
export function whatsappLink(
  phone: string | null | undefined,
  message: string,
): string | null {
  if (!phone || !isValidPhone10(phone)) return null;
  return `https://wa.me/52${normalizePhone10(phone)}`
    + `?text=${encodeURIComponent(message)}`;
}

/** Mensaje del negocio al cliente por WhatsApp, con el folio del pedido. */
export const businessWhatsAppMessage = (
  storeName: string, folio: string,
): string => `Hola, te escribimos de ${storeName} por tu pedido ${folio}.`;

/** Mensaje del cliente al negocio por WhatsApp, con el folio del pedido. */
export const customerWhatsAppMessage = (
  storeName: string, folio: string,
): string => `Hola ${storeName}, tengo una duda sobre mi pedido ${folio}.`;

/**
 * Siguiente paso claro del negocio según estado y entrega (botón principal
 * de la bandeja/cocina). null = sin siguiente paso operativo (terminal).
 * Rechazar/cancelar con motivo son acciones secundarias aparte.
 */
export function nextOrderAction(
  status: string,
  fulfillment?: FulfillmentType | null,
): { to: string; label: string } | null {
  switch (status) {
    case 'solicitada': return { to: 'confirmada', label: 'Aceptar pedido' };
    case 'confirmada': return { to: 'en_ejecucion', label: 'Empezar preparación' };
    case 'en_ejecucion':
      return { to: 'lista', label: `Marcar listo · ${readyLabel(fulfillment)}` };
    case 'lista': return { to: 'finalizada', label: 'Entregado' };
    default: return null;
  }
}

/** ¿Se puede rechazar (solo al recibir) o cancelar con motivo? */
export const canRejectOrder = (status: string): boolean =>
  status === 'solicitada';
export const canCancelOrder = (status: string): boolean =>
  ['solicitada', 'confirmada', 'en_ejecucion', 'lista'].includes(status);

/** ¿Se puede registrar el cobro en este estado? (eje de pago separado) */
export const canRegisterPayment = (
  status: string, paymentStatus: string,
): boolean => paymentStatus === 'pendiente'
  && ['confirmada', 'en_ejecucion', 'lista', 'finalizada'].includes(status);

/**
 * Etiqueta de una línea para cocina/historial:
 * «Alitas · 7 piezas · Salsas: BBQ miel, Buffalo clásica»,
 * «Malteadas · Fresa», «Tortas · tasajo con quesillo · + chorizo extra».
 */
export function orderLineLabel(item: {
  name: string;
  variantName?: string;
  extras?: { name: string }[];
  choices?: ChoiceSnapshot[];
}): string {
  const extras = (item.extras ?? []).map((e) => e.name).filter(Boolean);
  return [
    item.name,
    item.variantName ?? '',
    choiceSnapshotLabel(item.choices),
    extras.length > 0 ? `+ ${extras.join(', + ')}` : '',
  ].filter(Boolean).join(' · ');
}
