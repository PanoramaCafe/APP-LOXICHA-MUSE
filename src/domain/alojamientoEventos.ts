// Alojamiento y eventos (Bloque F): lógica pura compartida por el panel,
// la tienda pública y la demo. Sin React ni red: se prueba sola en
// tests/alojamientoEventos.test.ts. El servidor (migración 020) revalida
// todo con las mismas reglas y es la única verdad de disponibilidad/cupo;
// esto solo evita errores antes de enviar y calcula lo que se muestra.
//
// Modelo: cada reservación es una operación tipo 'reservacion' y cada
// compra de boletos una operación tipo 'boleto' del motor transversal
// (folio, seguimiento, alarma, cobro/caja, historial y cliente se
// reutilizan). Sin pasarela ni datos de tarjeta: anticipo/cobro/saldo se
// registran administrativamente por el negocio.
import { normalizeSector } from '../shared/catalogLabels';
import { normalizePhone10 } from './agenda';
import type {
  EventItem, EventOrder, EventSession, EventSettings, EventTicket,
  EventTicketType, LodgingBlock, LodgingReservation, LodgingSettings,
  LodgingUnit, PublicPaymentMethod, Tenant,
} from './types';
import { round2 } from './types';

export { normalizePhone10 };

/** Giros que nacen con alojamiento / eventos (registro, migración 016/020). */
export const LODGING_SECTORS: ReadonlySet<string> = new Set([
  'hotel', 'cabanas',
]);
export const EVENT_SECTORS: ReadonlySet<string> = new Set([
  'entretenimiento',
]);
export const isLodgingSector = (sector: string): boolean =>
  LODGING_SECTORS.has(normalizeSector(sector));
export const isEventSector = (sector: string): boolean =>
  EVENT_SECTORS.has(normalizeSector(sector));

/** Estados de operación que ocupan unidad/cupo (solicitada ya aparta). */
export const OCCUPYING_STATUSES: ReadonlySet<string> = new Set([
  'solicitada', 'confirmada', 'en_ejecucion',
]);

// ------------------------------------------------------------- fechas ----

/** ¿Fecha AAAA-MM-DD real? Devuelve ms UTC o null. */
export function parseDateKey(key: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec((key ?? '').trim());
  if (!match) return null;
  const ms = Date.UTC(Number(match[1]), Number(match[2]) - 1,
    Number(match[3]));
  const date = new Date(ms);
  if (date.getUTCFullYear() !== Number(match[1])
      || date.getUTCMonth() !== Number(match[2]) - 1
      || date.getUTCDate() !== Number(match[3])) return null;
  return ms;
}

export const isDateKey = (key: string): boolean =>
  parseDateKey(key) !== null;

/** Noches entre entrada y salida (salida exclusiva); null si no aplica. */
export function nightsBetween(checkIn: string, checkOut: string):
  number | null {
  const start = parseDateKey(checkIn);
  const end = parseDateKey(checkOut);
  if (start === null || end === null) return null;
  const nights = Math.round((end - start) / 86_400_000);
  return nights > 0 ? nights : null;
}

/** Suma días a una fecha AAAA-MM-DD (UTC, sin zona). */
export function addDaysToKey(key: string, days: number): string {
  const ms = parseDateKey(key);
  if (ms === null) return key;
  return new Date(ms + days * 86_400_000).toISOString().slice(0, 10);
}

/** Cada noche ocupada [entrada, salida) como AAAA-MM-DD. */
export function nightsList(checkIn: string, checkOut: string): string[] {
  const nights = nightsBetween(checkIn, checkOut);
  if (nights === null || nights > 366) return [];
  return Array.from({ length: nights }, (_, i) => addDaysToKey(checkIn, i));
}

// ---------------------------------------------------------- alojamiento ----

export const lodgingTotal = (nights: number, nightlyRate: number): number =>
  round2(Math.max(0, nights) * Math.max(0, nightlyRate));

/** Anticipo debido según regla del negocio (snapshot al reservar). */
export function depositDue(
  total: number,
  settings: Pick<LodgingSettings, 'depositType' | 'depositValue'>,
): number {
  if (settings.depositType === 'porcentaje') {
    const pct = Math.min(100, Math.max(0, settings.depositValue));
    return round2((total * pct) / 100);
  }
  if (settings.depositType === 'monto') {
    return round2(Math.min(total, Math.max(0, settings.depositValue)));
  }
  return 0;
}

/** Saldo visible: total − cobros completados (nunca negativo). */
export const balanceDue = (total: number, paid: number): number =>
  round2(Math.max(0, total - Math.max(0, paid)));

/**
 * Unidades libres de un tipo idéntico en [entrada, salida): cantidad −
 * ocupación máxima de una noche (reservaciones vivas + bloqueos cuentan).
 * La salida no ocupa esa noche: otra reservación puede entrar ese día.
 */
export function lodgingAvailableQuantity(input: {
  unit: Pick<LodgingUnit, 'id' | 'quantity'>;
  checkIn: string; checkOut: string;
  reservations: LodgingReservation[];
  blocks: LodgingBlock[];
  occupyingOperationIds: ReadonlySet<string>;
  excludeOperationId?: string;
}): number {
  const nights = nightsList(input.checkIn, input.checkOut);
  if (nights.length === 0) return 0;
  let maxOccupied = 0;
  for (const night of nights) {
    let occupied = 0;
    for (const reservation of input.reservations) {
      if (reservation.unitId !== input.unit.id) continue;
      if (!input.occupyingOperationIds.has(reservation.operationId)) continue;
      if (reservation.operationId === input.excludeOperationId) continue;
      if (reservation.checkIn <= night && night < reservation.checkOut) {
        occupied += 1;
      }
    }
    for (const block of input.blocks) {
      if (block.unitId !== input.unit.id) continue;
      if (block.startsOn <= night && night <= block.endsOn) {
        occupied += Math.max(0, block.quantity);
      }
    }
    maxOccupied = Math.max(maxOccupied, occupied);
  }
  return Math.max(0, input.unit.quantity - maxOccupied);
}

export interface LodgingOption {
  unit: LodgingUnit;
  availableQuantity: number;
  nights: number;
  total: number;
  deposit: number;
}

/** Opciones reales para el cliente: disponibles, con tarifa, cupo y capacidad. */
export function lodgingOptions(input: {
  units: LodgingUnit[];
  checkIn: string; checkOut: string; guests: number;
  settings: Pick<LodgingSettings, 'depositType' | 'depositValue'>;
  reservations: LodgingReservation[];
  blocks: LodgingBlock[];
  occupyingOperationIds: ReadonlySet<string>;
}): LodgingOption[] {
  const nights = nightsBetween(input.checkIn, input.checkOut);
  if (nights === null) return [];
  return input.units
    .filter((unit) => unit.active && unit.available
      && unit.nightlyRate > 0 && unit.capacityGuests >= input.guests)
    .map((unit) => {
      const total = lodgingTotal(nights, unit.nightlyRate);
      return {
        unit,
        availableQuantity: lodgingAvailableQuantity({
          unit, checkIn: input.checkIn, checkOut: input.checkOut,
          reservations: input.reservations, blocks: input.blocks,
          occupyingOperationIds: input.occupyingOperationIds,
        }),
        nights,
        total,
        deposit: depositDue(total, input.settings),
      };
    })
    .filter((option) => option.availableQuantity > 0)
    .sort((a, b) => a.unit.sortOrder - b.unit.sortOrder
      || a.unit.name.localeCompare(b.unit.name, 'es'));
}

/** Ocupación de una noche para el calendario sencillo del negocio. */
export function lodgingOccupancyOn(input: {
  units: LodgingUnit[];
  dateKey: string;
  reservations: LodgingReservation[];
  blocks: LodgingBlock[];
  occupyingOperationIds: ReadonlySet<string>;
}): { unit: LodgingUnit; occupied: number; blocked: number; free: number }[] {
  return input.units.filter((unit) => unit.active).map((unit) => {
    const next = addDaysToKey(input.dateKey, 1);
    const free = lodgingAvailableQuantity({
      unit, checkIn: input.dateKey, checkOut: next,
      reservations: input.reservations, blocks: input.blocks,
      occupyingOperationIds: input.occupyingOperationIds,
    });
    const blocked = input.blocks
      .filter((b) => b.unitId === unit.id
        && b.startsOn <= input.dateKey && input.dateKey <= b.endsOn)
      .reduce((sum, b) => sum + Math.max(0, b.quantity), 0);
    const occupied = Math.max(0, unit.quantity - free - blocked);
    return { unit, occupied, blocked, free };
  });
}

export const DEFAULT_LODGING_SETTINGS: Omit<LodgingSettings, 'tenantId'> = {
  acceptsOnline: false,
  checkinTime: '15:00',
  checkoutTime: '12:00',
  minNights: 1,
  maxNights: 30,
  minNoticeDays: 0,
  horizonDays: 180,
  cancelNoticeHours: 48,
  depositType: 'ninguno',
  depositValue: 0,
};

export function validateLodgingSettings(
  input: Omit<LodgingSettings, 'tenantId' | 'acceptsOnline'>,
): string[] {
  const errors: string[] = [];
  const timeOk = (value: string) =>
    /^([01]\d|2[0-3]):[0-5]\d$/.test(value ?? '');
  if (!timeOk(input.checkinTime) || !timeOk(input.checkoutTime)) {
    errors.push('Escribe las horas de entrada y salida en formato 24 h (ej. 15:00 y 12:00).');
  }
  if (!Number.isInteger(input.minNights)
      || input.minNights < 1 || input.minNights > 90) {
    errors.push('Las noches mínimas deben ser de 1 a 90.');
  }
  if (!Number.isInteger(input.maxNights)
      || input.maxNights < input.minNights || input.maxNights > 365) {
    errors.push('Las noches máximas deben ser al menos las mínimas y hasta 365.');
  }
  if (!Number.isInteger(input.minNoticeDays)
      || input.minNoticeDays < 0 || input.minNoticeDays > 365) {
    errors.push('La anticipación mínima debe ser de 0 a 365 días.');
  }
  if (!Number.isInteger(input.horizonDays)
      || input.horizonDays < 1 || input.horizonDays > 730) {
    errors.push('Los días para reservar deben ser de 1 a 730.');
  }
  if (!Number.isInteger(input.cancelNoticeHours)
      || input.cancelNoticeHours < 0 || input.cancelNoticeHours > 8760) {
    errors.push('La anticipación para cancelar debe ser de 0 a 8,760 horas.');
  }
  if (input.depositType === 'porcentaje'
      && (input.depositValue < 0 || input.depositValue > 100)) {
    errors.push('El anticipo en porcentaje debe ser de 0 a 100%.');
  }
  if (input.depositType === 'monto'
      && (input.depositValue < 0 || input.depositValue > 100000)) {
    errors.push('El anticipo en monto debe ser de $0 a $100,000.00.');
  }
  return errors;
}

export function validateLodgingUnitInput(input: {
  name: string; capacityGuests: number; nightlyRate: number;
  quantity: number; description?: string;
}): string[] {
  const errors: string[] = [];
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (name.length < 1 || name.length > 120) {
    errors.push('Escribe el nombre de la habitación o cabaña (hasta 120 caracteres).');
  }
  if (!Number.isInteger(input.capacityGuests)
      || input.capacityGuests < 1 || input.capacityGuests > 100) {
    errors.push('La capacidad debe ser de 1 a 100 huéspedes.');
  }
  if (!Number.isFinite(input.nightlyRate) || input.nightlyRate < 0
      || input.nightlyRate > 100000) {
    errors.push('La tarifa por noche debe ser de $0 a $100,000.00.');
  }
  if (!Number.isInteger(input.quantity)
      || input.quantity < 1 || input.quantity > 500) {
    errors.push('La cantidad de unidades idénticas debe ser de 1 a 500.');
  }
  if ((input.description ?? '').length > 500) {
    errors.push('La descripción puede tener hasta 500 caracteres.');
  }
  return errors;
}

/** Validación del pedido de reservación (cliente o manual) antes de enviar. */
export function validateLodgingRequest(input: {
  checkIn: string; checkOut: string; guests: number;
  settings: Pick<LodgingSettings, 'minNights' | 'maxNights'>;
  customerName: string; customerPhone: string;
  paymentMethod: PublicPaymentMethod | '';
  paymentMethods: PublicPaymentMethod[];
  note?: string;
}): string[] {
  const errors: string[] = [];
  const nights = nightsBetween(input.checkIn, input.checkOut);
  if (nights === null) {
    errors.push('Elige una fecha de salida después de la fecha de entrada.');
  } else if (nights < input.settings.minNights) {
    errors.push(`La estancia mínima es de ${input.settings.minNights} noche(s).`);
  } else if (nights > input.settings.maxNights) {
    errors.push(`La estancia máxima en línea es de ${input.settings.maxNights} noche(s). Contacta al negocio para una estancia más larga.`);
  }
  if (!Number.isInteger(input.guests)
      || input.guests < 1 || input.guests > 100) {
    errors.push('Escribe cuántos huéspedes serán (de 1 a 100).');
  }
  errors.push(...validateCustomerContact(input));
  return errors;
}

export function validateCustomerContact(input: {
  customerName: string; customerPhone: string;
  paymentMethod: PublicPaymentMethod | '';
  paymentMethods: PublicPaymentMethod[];
  note?: string;
}): string[] {
  const errors: string[] = [];
  const name = input.customerName.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 80) {
    errors.push('Escribe tu nombre (de 2 a 80 caracteres).');
  }
  if (!/^[0-9]{10}$/.test(normalizePhone10(input.customerPhone))) {
    errors.push('Escribe un teléfono válido de 10 dígitos.');
  }
  if (!input.paymentMethod
      || !input.paymentMethods.includes(input.paymentMethod)) {
    errors.push('Elige un método de pago de los que acepta el negocio.');
  }
  if ((input.note ?? '').length > 300) {
    errors.push('La nota puede tener hasta 300 caracteres.');
  }
  return errors;
}

// --------------------------------------------------------------- eventos ----

export interface TicketSelection { ticketTypeId: string; quantity: number }

/** Total de boletos calculado con precios del catálogo (servidor revalida). */
export function eventOrderTotal(
  selections: TicketSelection[], types: EventTicketType[],
): number {
  const byId = new Map(types.map((t) => [t.id, t]));
  return round2(selections.reduce((sum, selection) => {
    const type = byId.get(selection.ticketTypeId);
    if (!type || selection.quantity <= 0) return sum;
    return sum + type.price * selection.quantity;
  }, 0));
}

export const ticketCount = (selections: TicketSelection[]): number =>
  selections.reduce((sum, s) => sum + Math.max(0, s.quantity), 0);

/**
 * Cupo restante de una sesión: capacidad total y cupo por tipo, contando
 * boletos de operaciones vivas (solicitada ya aparta).
 */
export function eventRemaining(input: {
  session: Pick<EventSession, 'id' | 'capacityTotal'>;
  types: EventTicketType[];
  orders: EventOrder[];
  tickets: EventTicket[];
  occupyingOperationIds: ReadonlySet<string>;
}): { sessionRemaining: number; byType: Map<string, number> } {
  const sessionOrderIds = new Set(input.orders
    .filter((order) => order.sessionId === input.session.id
      && input.occupyingOperationIds.has(order.operationId))
    .map((order) => order.id));
  const sold = input.tickets
    .filter((ticket) => sessionOrderIds.has(ticket.orderId));
  const byType = new Map<string, number>();
  for (const type of input.types) {
    const soldOfType = sold
      .filter((ticket) => ticket.ticketTypeId === type.id).length;
    byType.set(type.id, Math.max(0, type.quotaPerSession - soldOfType));
  }
  return {
    sessionRemaining: Math.max(
      0, input.session.capacityTotal - sold.length),
    byType,
  };
}

/** ¿Cabe la selección en capacidad total y en cada cupo por tipo? */
export function eventSelectionFits(input: {
  selections: TicketSelection[];
  sessionRemaining: number;
  remainingByType: ReadonlyMap<string, number>;
}): boolean {
  const clean = input.selections.filter((s) => s.quantity > 0);
  if (clean.length === 0) return false;
  if (ticketCount(clean) > input.sessionRemaining) return false;
  return clean.every((selection) =>
    selection.quantity
      <= (input.remainingByType.get(selection.ticketTypeId) ?? 0));
}

export const DEFAULT_EVENT_SETTINGS: Omit<EventSettings, 'tenantId'> = {
  acceptsOnline: false,
  minNoticeHours: 0,
  horizonDays: 180,
  cancelNoticeHours: 24,
};

export function validateEventSettings(
  input: Omit<EventSettings, 'tenantId' | 'acceptsOnline'>,
): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(input.minNoticeHours)
      || input.minNoticeHours < 0 || input.minNoticeHours > 8760) {
    errors.push('La anticipación mínima debe ser de 0 a 8,760 horas.');
  }
  if (!Number.isInteger(input.horizonDays)
      || input.horizonDays < 1 || input.horizonDays > 730) {
    errors.push('Los días para comprar deben ser de 1 a 730.');
  }
  if (!Number.isInteger(input.cancelNoticeHours)
      || input.cancelNoticeHours < 0 || input.cancelNoticeHours > 8760) {
    errors.push('La anticipación para cancelar debe ser de 0 a 8,760 horas.');
  }
  return errors;
}

export function validateEventRequest(input: {
  selections: TicketSelection[];
  customerName: string; customerPhone: string;
  paymentMethod: PublicPaymentMethod | '';
  paymentMethods: PublicPaymentMethod[];
  note?: string;
}): string[] {
  const errors: string[] = [];
  const clean = input.selections.filter((s) => s.quantity > 0);
  if (clean.length === 0) {
    errors.push('Elige al menos un boleto.');
  }
  if (clean.some((s) => !Number.isInteger(s.quantity)
      || s.quantity > 20)) {
    errors.push('Puedes comprar hasta 20 boletos por tipo en una compra.');
  }
  if (ticketCount(clean) > 50) {
    errors.push('Puedes comprar hasta 50 boletos en una compra. Contacta al negocio para un grupo más grande.');
  }
  errors.push(...validateCustomerContact(input));
  return errors;
}

// --------------------------------------------------------------- estados ----

export function lodgingCustomerLabel(status: string): string {
  switch (status) {
    case 'solicitada': return 'Reservación solicitada';
    case 'confirmada': return 'Reservación aceptada';
    case 'en_ejecucion': return 'Hospedado (check-in hecho)';
    case 'finalizada': return 'Estancia terminada (check-out)';
    case 'rechazada': return 'No pudimos aceptar tu reservación';
    case 'cancelada': return 'Reservación cancelada';
    case 'no_asistio': return 'No se presentó';
    case 'vencida': return 'Reservación vencida';
    default: return status;
  }
}

export function lodgingBusinessLabel(status: string): string {
  switch (status) {
    case 'solicitada': return 'Nueva · por aceptar';
    case 'confirmada': return 'Aceptada · por llegar';
    case 'en_ejecucion': return 'Hospedado';
    case 'finalizada': return 'Check-out hecho';
    case 'rechazada': return 'Rechazada';
    case 'cancelada': return 'Cancelada';
    case 'no_asistio': return 'No se presentó';
    case 'vencida': return 'Vencida';
    default: return status;
  }
}

export function eventCustomerLabel(status: string): string {
  switch (status) {
    case 'solicitada': return 'Boletos solicitados';
    case 'confirmada': return 'Boletos aceptados';
    case 'en_ejecucion': return 'Ya entró al evento';
    case 'finalizada': return 'Evento terminado';
    case 'rechazada': return 'No pudimos aceptar tu compra';
    case 'cancelada': return 'Compra cancelada';
    case 'no_asistio': return 'No asistió';
    case 'vencida': return 'Compra vencida';
    default: return status;
  }
}

export function eventBusinessLabel(status: string): string {
  switch (status) {
    case 'solicitada': return 'Nueva · por aceptar';
    case 'confirmada': return 'Aceptada · por entrar';
    case 'en_ejecucion': return 'Entrando / adentro';
    case 'finalizada': return 'Terminada';
    case 'rechazada': return 'Rechazada';
    case 'cancelada': return 'Cancelada';
    case 'no_asistio': return 'No asistió';
    case 'vencida': return 'Vencida';
    default: return status;
  }
}

export function bookingStatusBadge(status: string): string {
  switch (status) {
    case 'solicitada': return 'warn';
    case 'confirmada': return 'info';
    case 'en_ejecucion': return 'warn';
    case 'finalizada': return 'ok';
    case 'rechazada': case 'cancelada': case 'no_asistio': return 'bad';
    default: return '';
  }
}

export const paymentStatusLabel = (
  paymentStatus: string, total: number, paid: number,
): string => {
  if (paymentStatus === 'pagada') return 'Pagado por completo';
  if (paymentStatus === 'reembolsada') return 'Reembolsado';
  if (paymentStatus === 'parcial' || paid > 0) {
    return `Anticipo registrado · saldo ${balanceDue(total, paid).toFixed(2)}`;
  }
  return 'Pendiente de pago';
};

/**
 * Cancelación del cliente en línea (regla documentada, igual en servidor):
 * solicitada siempre; aceptada solo con la anticipación configurada antes
 * de la entrada/sesión; con cobro registrado contacta al negocio.
 */
export function customerCanCancelBooking(input: {
  status: string;
  startsAtMs: number;
  cancelNoticeHours: number;
  paid: number;
  now: Date;
}): boolean {
  if (input.paid > 0) return false;
  if (input.status === 'solicitada') return true;
  if (input.status !== 'confirmada') return false;
  if (!Number.isFinite(input.startsAtMs)) return false;
  return input.startsAtMs - input.now.getTime()
    >= Math.max(0, input.cancelNoticeHours) * 3_600_000;
}

/** ¿Se puede registrar anticipo/cobro/saldo en este estado? */
export const canRegisterBookingPayment = (
  status: string, paymentStatus: string,
): boolean => paymentStatus !== 'pagada'
  && paymentStatus !== 'reembolsada'
  && ['confirmada', 'en_ejecucion', 'finalizada'].includes(status);

// ------------------------------------------------------------ plantillas ----

export interface LodgingTemplateUnit {
  name: string; description: string; capacityGuests: number; quantity: number;
}
export interface LodgingTemplate {
  id: string; label: string; description: string;
  units: LodgingTemplateUnit[];
}

/** Arranque en blanco: unidades de ejemplo en $0/no disponibles. */
export const LODGING_TEMPLATES: LodgingTemplate[] = [
  {
    id: 'hotel',
    label: 'Hotel / hospedaje',
    description: 'Habitaciones de ejemplo. Pon tu tarifa y enciende «Disponible».',
    units: [
      { name: 'Habitación sencilla', description: 'Cama individual o matrimonial.', capacityGuests: 2, quantity: 1 },
      { name: 'Habitación doble', description: 'Dos camas.', capacityGuests: 4, quantity: 1 },
      { name: 'Habitación familiar', description: 'Para familia o grupo.', capacityGuests: 6, quantity: 1 },
    ],
  },
  {
    id: 'cabanas',
    label: 'Cabañas',
    description: 'Cabañas de ejemplo. Pon tu tarifa y enciende «Disponible».',
    units: [
      { name: 'Cabaña para 2', description: 'Cabaña pequeña para pareja.', capacityGuests: 2, quantity: 1 },
      { name: 'Cabaña familiar', description: 'Cabaña para familia o grupo.', capacityGuests: 6, quantity: 1 },
      { name: 'Cabaña grande', description: 'Cabaña amplia para grupos.', capacityGuests: 10, quantity: 1 },
    ],
  },
];

export interface EventTemplate {
  id: string; label: string; description: string;
  eventName: string; eventDescription: string; venue: string;
  ticketTypes: { name: string; quotaPerSession: number }[];
}

/** Arranque en blanco: evento y boletos de ejemplo en $0/no disponibles. */
export const EVENT_TEMPLATES: EventTemplate[] = [
  {
    id: 'evento',
    label: 'Evento / función',
    description: 'Evento de ejemplo con boletos general y preferente en $0.',
    eventName: 'Evento de ejemplo',
    eventDescription: 'Cambia el nombre, la descripción y el lugar por los de tu evento.',
    venue: '',
    ticketTypes: [
      { name: 'General', quotaPerSession: 100 },
      { name: 'Preferente', quotaPerSession: 30 },
      { name: 'Niños', quotaPerSession: 50 },
    ],
  },
];

// ------------------------------------------------------------- checklist ----

export interface BookingChecklistItem {
  id: string; label: string; help: string;
  status: 'listo' | 'pendiente' | 'opcional';
}
export interface BookingChecklist {
  items: BookingChecklistItem[];
  blocking: BookingChecklistItem[];
  ready: boolean;
}

const finishChecklist = (
  items: BookingChecklistItem[],
): BookingChecklist => {
  const blocking = items.filter((i) => i.status === 'pendiente');
  return { items, blocking, ready: blocking.length === 0 };
};

export function lodgingChecklist(input: {
  tenant: Pick<Tenant, 'isPublic' | 'publicPaymentMethods'>;
  settings: LodgingSettings | null;
  units: LodgingUnit[];
}): BookingChecklist {
  const active = input.units.filter((u) => u.active);
  const ready = active.filter((u) => u.available && u.nightlyRate > 0);
  const zero = active.filter((u) => u.nightlyRate <= 0);
  const settings = input.settings;
  return finishChecklist([
    {
      id: 'unidades',
      label: 'Habitaciones o cabañas con tarifa y disponibles',
      help: ready.length > 0
        ? `${ready.length} tipo(s) de unidad listo(s) para reservar.`
        : zero.length > 0
          ? 'Tus unidades de ejemplo están en $0: pon tu tarifa por noche y enciende «Disponible».'
          : 'Crea tu primera habitación o cabaña o usa una plantilla de arranque.',
      status: ready.length > 0 ? 'listo' : 'pendiente',
    },
    {
      id: 'reglas',
      label: 'Reglas de estancia y anticipo',
      help: settings
        ? `Entrada ${settings.checkinTime} · salida ${settings.checkoutTime} · ${settings.minNights}–${settings.maxNights} noches.`
        : 'Revisa horas de entrada/salida, noches mínima/máxima y anticipo.',
      status: settings ? 'listo' : 'pendiente',
    },
    {
      id: 'publica',
      label: 'Tienda visible en el marketplace',
      help: input.tenant.isPublic
        ? 'Tu tienda se ve en el marketplace.'
        : 'Activa «Mostrar mi tienda» en Configuración.',
      status: input.tenant.isPublic ? 'listo' : 'pendiente',
    },
    {
      id: 'en-linea',
      label: 'Reservaciones en línea activadas',
      help: settings?.acceptsOnline
        ? 'Los clientes pueden reservar desde tu tienda pública.'
        : 'Activa «Aceptar reservaciones en línea» cuando estés listo; mientras tanto reservas tú por teléfono o en persona.',
      status: settings?.acceptsOnline ? 'listo' : 'pendiente',
    },
  ]);
}

export function eventChecklist(input: {
  tenant: Pick<Tenant, 'isPublic' | 'publicPaymentMethods'>;
  settings: EventSettings | null;
  events: EventItem[];
  sessions: EventSession[];
  ticketTypes: EventTicketType[];
  now?: Date;
}): BookingChecklist {
  const nowMs = (input.now ?? new Date()).getTime();
  const readyEvents = input.events.filter(
    (e) => e.active && e.available);
  const futureSessions = input.sessions.filter((s) => s.active
    && s.available && new Date(s.startsAt).getTime() > nowMs
    && readyEvents.some((e) => e.id === s.eventId));
  const readyTypes = input.ticketTypes.filter((t) => t.active
    && t.available && t.price > 0
    && futureSessions.some((s) => s.eventId === t.eventId));
  const settings = input.settings;
  return finishChecklist([
    {
      id: 'evento',
      label: 'Evento disponible',
      help: readyEvents.length > 0
        ? `${readyEvents.length} evento(s) disponible(s).`
        : input.events.some((e) => e.active)
          ? 'Enciende «Disponible» en tu evento cuando tenga sesiones y boletos con precio.'
          : 'Crea tu primer evento o usa la plantilla de arranque.',
      status: readyEvents.length > 0 ? 'listo' : 'pendiente',
    },
    {
      id: 'sesiones',
      label: 'Sesión futura con capacidad',
      help: futureSessions.length > 0
        ? `${futureSessions.length} sesión(es) futura(s) en venta.`
        : 'Agrega una sesión con fecha, hora y capacidad total.',
      status: futureSessions.length > 0 ? 'listo' : 'pendiente',
    },
    {
      id: 'boletos',
      label: 'Boletos con precio y cupo',
      help: readyTypes.length > 0
        ? `${readyTypes.length} tipo(s) de boleto listo(s).`
        : 'Pon precio mayor a $0, cupo por sesión y enciende «Disponible» en al menos un boleto.',
      status: readyTypes.length > 0 ? 'listo' : 'pendiente',
    },
    {
      id: 'publica',
      label: 'Tienda visible en el marketplace',
      help: input.tenant.isPublic
        ? 'Tu tienda se ve en el marketplace.'
        : 'Activa «Mostrar mi tienda» en Configuración.',
      status: input.tenant.isPublic ? 'listo' : 'pendiente',
    },
    {
      id: 'en-linea',
      label: 'Venta de boletos en línea activada',
      help: settings?.acceptsOnline
        ? 'Los clientes pueden comprar boletos desde tu tienda pública.'
        : 'Activa «Vender boletos en línea» cuando estés listo; mientras tanto vendes tú en taquilla.',
      status: settings?.acceptsOnline ? 'listo' : 'pendiente',
    },
  ]);
}
