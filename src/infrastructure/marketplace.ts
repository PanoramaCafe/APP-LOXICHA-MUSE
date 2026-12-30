// Marketplace público: capa de descubrimiento municipal.
// Lee SOLO las vistas marketplace_* (columnas públicas, tiendas opt-in).
// Sin Supabase configurado muestra tiendas de ejemplo etiquetadas; nunca
// mezcla datos reales con demo y nunca sustituye un error real por demo.
import { supabase } from '../lib/supabase';
import type {
  ChoiceSelection, ChoiceSnapshot, ProductChoiceGroup, PublicPaymentMethod,
} from '../domain/types';
import {
  activeChoiceGroups, buildChoicesPayload, choiceSnapshot,
  choiceSnapshotLabel, choicesPrice, normalizeSelections,
  requiredChoicesFromPrice, selectionsKey, validateChoiceSelections,
} from '../domain/choiceGroups';

export type { ChoiceSelection, ChoiceSnapshot, ProductChoiceGroup };
import {
  FOOD_SECTORS, isFoodSector, normalizeSector,
} from '../shared/catalogLabels';
import { resolveImageValues } from './media';
import {
  FULFILLMENT_LABELS, FULFILLMENT_SHORT_LABELS, customerStatusLabel,
  isFulfillmentType, readyLabel, type FulfillmentType,
} from '../domain/orderFlow';
import {
  evaluateOpening, normalizeOpeningHours, normalizeOpenOverride,
  type DayHours, type OpenOverride,
} from '../domain/openingHours';
import { rankBySearch, searchScore } from '../domain/searchText';
import { offlineSubmitError } from '../domain/pwaPolicy';
import {
  hasCapability, normalizeExtraCapabilities, sectorProfile,
  visibleFulfillments,
} from '../domain/sectorProfile';

export type { DayHours, OpenOverride };

export {
  FULFILLMENT_LABELS, FULFILLMENT_SHORT_LABELS, customerStatusLabel,
  isFulfillmentType, readyLabel,
};
export type { FulfillmentType };

export { FOOD_SECTORS, isFoodSector };
export {
  hasCapability, sectorProfile,
} from '../domain/sectorProfile';

export type { PublicPaymentMethod };

export interface MarketStore {
  id: string;
  slug: string;
  name: string;
  accentColor: string | null;
  sector: string;
  municipality: string | null;
  locality: string | null;
  state: string | null;
  description: string;
  schedule: string | null;
  isOpen: boolean;
  /** Horario semanal estructurado (migración 022); vacío = legado is_open. */
  timezone?: string;
  openingHours?: DayHours[];
  openOverride?: OpenOverride;
  /** «Abierto · Cierra a las 20:00» / «Cerrado · Abre mañana a las 8:00». */
  openLabel?: string;
  /** Opt-in del negocio para recibir solicitudes (migración 008). */
  acceptsPublicRequests: boolean;
  paymentMethods: PublicPaymentMethod[];
  /** Entrega de pedidos (migración 011): solo se ofrece lo activado. */
  offersDelivery: boolean;
  deliveryFee: number;
  deliveryMinimum: number;
  deliveryZones: string;
  offersPickup: boolean;
  offersDineIn: boolean;
  /** Capacidades extra de negocio mixto (migración 024); ausente = solo
   * su giro. Un consultorio sin 'pedidos' aquí no muestra pedidos,
   * pick up ni comer dentro aunque queden banderas viejas encendidas. */
  extraCapabilities?: string[];
  prepTimeMinutes: number | null;
  contactPhone: string | null;
  contactWhatsapp: string | null;
  /** Portada/logo de la vista cliente (migración 014); null = icono. */
  coverImageUrl?: string | null;
  logoImageUrl?: string | null;
  /** Agenda y citas (migración 019); ausente/false = sin agenda en línea. */
  agendaEnabled?: boolean;
  acceptsOnlineAppointments?: boolean;
  agendaMinNoticeMinutes?: number;
  agendaHorizonDays?: number;
  agendaCancelNoticeMinutes?: number;
  /** Alojamiento y eventos (migración 020); ausente/false = sin venta
   * en línea de reservaciones/boletos. */
  lodgingEnabled?: boolean;
  acceptsOnlineLodging?: boolean;
  lodgingCheckinTime?: string;
  lodgingCheckoutTime?: string;
  lodgingMinNights?: number;
  lodgingMaxNights?: number;
  lodgingMinNoticeDays?: number;
  lodgingHorizonDays?: number;
  lodgingCancelNoticeHours?: number;
  lodgingDepositType?: 'ninguno' | 'porcentaje' | 'monto';
  lodgingDepositValue?: number;
  eventsEnabled?: boolean;
  acceptsOnlineEvents?: boolean;
  eventMinNoticeHours?: number;
  eventHorizonDays?: number;
  eventCancelNoticeHours?: number;
}

/** ¿Esta tienda pública recibe citas en línea? (Bloque E) */
export const canBookAppointments = (store: MarketStore): boolean =>
  store.agendaEnabled === true
  && store.acceptsOnlineAppointments === true;

/** ¿Esta tienda pública recibe reservaciones en línea? (Bloque F) */
export const canReserveLodging = (store: MarketStore): boolean =>
  store.lodgingEnabled === true
  && store.acceptsOnlineLodging === true;

/** ¿Esta tienda pública vende boletos en línea? (Bloque F) */
export const canBuyTickets = (store: MarketStore): boolean =>
  store.eventsEnabled === true
  && store.acceptsOnlineEvents === true;

/** Formas de entrega que esta tienda ofrece, en orden de presentación. */
export function offeredFulfillments(store: MarketStore): FulfillmentType[] {
  // Perfil por giro: sin capacidad de pedidos (de nacimiento o mixta
  // activada) no hay entregas que mostrar; «comer dentro» solo comida.
  return visibleFulfillments(store);
}

export const storeOffersFulfillment = (
  store: MarketStore, fulfillment: FulfillmentType,
): boolean => offeredFulfillments(store).includes(fulfillment);

/** Costo de envío que se muestra/cobra según la entrega elegida. */
export const deliveryFeeFor = (
  store: MarketStore, fulfillment: FulfillmentType | '',
): number => (fulfillment === 'domicilio' ? store.deliveryFee : 0);

export interface MarketCategory {
  id: string;
  storeId: string;
  name: string;
  sortOrder: number;
  /** Foto del carrusel de categorías (migración 014); null = icono. */
  imageUrl?: string | null;
}

export interface MarketVariant {
  id: string;
  productId: string;
  storeId: string;
  name: string;
  /** Precio FINAL de la variante (la vista ya suma base + delta). */
  price: number;
  available: boolean;
  sortOrder: number;
}

/** Extra marcable de un grupo: precio ADICIONAL por unidad (+$15). */
export interface MarketExtra {
  id: string;
  productId: string;
  storeId: string;
  name: string;
  price: number;
  available: boolean;
  sortOrder: number;
}

export interface MarketProduct {
  id: string;
  storeId: string;
  categoryId: string | null;
  name: string;
  description: string;
  kind: string;
  price: number;
  unit: string;
  imageUrl: string | null;
  /** false = se muestra atenuado «No disponible» y no se puede pedir. */
  available: boolean;
  /** Opciones del grupo (variantes con precio final propio). */
  variants: MarketVariant[];
  /** Extras marcables con precio adicional por unidad. */
  extras: MarketExtra[];
  /** Grupos de elección (salsas, sabores…); ausente antes de la migración 013. */
  choiceGroups?: ProductChoiceGroup[];
  /** Destacado elegido por el negocio (migración 014). */
  featured?: boolean;
}

const normalizeMarketName = (value: string): string =>
  value.trim().toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');

/**
 * Defensa de presentación ante duplicados ya guardados: si la vista
 * pública trae dos veces el mismo producto de una tienda (misma
 * categoría+nombre normalizados), se muestra una sola vez el más
 * completo. La corrección de raíz es import_catalog (migración 015) y
 * el script de deduplicación; esto solo evita verlos repetidos.
 */
export function dedupeMarketProducts(
  products: MarketProduct[], categories: MarketCategory[] = [],
): MarketProduct[] {
  const categoryNameById = new Map(
    categories.map((c) => [c.id, normalizeMarketName(c.name)]));
  const completeness = (p: MarketProduct): number =>
    p.variants.length * 1000 + p.extras.length * 100
    + (p.choiceGroups ?? []).length * 10
    + (p.choiceGroups ?? []).reduce(
      (total, g) => total + g.options.length, 0)
    + (p.imageUrl ? 5 : 0) + (p.featured ? 3 : 0)
    + (p.description.trim() ? 1 : 0) + (p.available ? 1 : 0);
  const byKey = new Map<string, MarketProduct>();
  const order: string[] = [];
  for (const product of products) {
    const categoryKey = product.categoryId
      ? categoryNameById.get(product.categoryId) ?? product.categoryId
      : '';
    const key = [
      product.storeId, categoryKey, normalizeMarketName(product.name),
    ].join('|');
    const current = byKey.get(key);
    if (!current) {
      byKey.set(key, product);
      order.push(key);
    } else if (completeness(product) > completeness(current)) {
      byKey.set(key, product);
    }
  }
  return order.map((key) => byKey.get(key)!);
}

/**
 * «Destacados» del cliente: SOLO productos que el negocio marcó como
 * destacados y están disponibles. Sin ventas, calificaciones ni
 * descuentos inventados; si no hay ninguno, la sección se oculta.
 */
export function featuredProducts(
  products: MarketProduct[], limit = 10,
): MarketProduct[] {
  return products
    .filter((p) => p.featured && p.available)
    .slice(0, limit);
}

/** Precio «desde» público: menor variante disponible, o el precio base. */
export function marketFromPrice(product: MarketProduct): number {
  const groups = activeChoiceGroups(product);
  const available = product.variants.filter((v) => v.available);
  if (available.length === 0) {
    return Math.round((product.price
      + requiredChoicesFromPrice(groups, null)) * 100) / 100;
  }
  return Math.min(...available.map((v) => Math.round(
    (v.price + requiredChoicesFromPrice(groups, v.id)) * 100) / 100));
}

export interface MarketPromotion {
  id: string;
  storeId: string;
  name: string;
  description: string;
  discountType: 'porcentaje' | 'monto';
  discountValue: number;
  startsAt: string | null;
  endsAt: string | null;
}

export interface MarketBranch {
  id: string;
  storeId: string;
  name: string;
  address: string | null;
}

export interface MarketAppointmentService {
  id: string; storeId: string; name: string; description: string;
  durationMinutes: number; price: number; imageUrl: string | null;
  sortOrder: number;
}

export interface MarketProfessional {
  id: string; storeId: string; branchId: string; name: string;
  serviceIds: string[]; sortOrder: number;
}

export interface MarketAgenda {
  /** false = falta la migración 019 en el servidor (se avisa, no se finge). */
  available: boolean;
  services: MarketAppointmentService[];
  professionals: MarketProfessional[];
}

export interface MarketLodgingUnit {
  id: string; storeId: string; branchId: string; name: string;
  description: string; capacityGuests: number; nightlyRate: number;
  imageUrl: string | null; sortOrder: number;
}
export interface MarketLodging {
  /** false = falta la migración 020 (se avisa, no se finge). */
  available: boolean;
  units: MarketLodgingUnit[];
}
export interface MarketEvent {
  id: string; storeId: string; branchId: string; name: string;
  description: string; venue: string; imageUrl: string | null;
  sortOrder: number;
}
export interface MarketEventSession {
  id: string; storeId: string; eventId: string;
  startsAt: string; endsAt: string; capacityTotal: number;
  remaining: number;
}
export interface MarketEventTicketType {
  id: string; storeId: string; eventId: string; name: string;
  price: number; quotaPerSession: number; sortOrder: number;
}
export interface MarketEventSessionTicket {
  sessionId: string; storeId: string; eventId: string;
  ticketTypeId: string; remaining: number;
}
export interface MarketEvents {
  /** false = falta la migración 020 (se avisa, no se finge). */
  available: boolean;
  events: MarketEvent[];
  sessions: MarketEventSession[];
  ticketTypes: MarketEventTicketType[];
  sessionTickets: MarketEventSessionTicket[];
}

export interface MarketCatalog {
  store: MarketStore;
  branches: MarketBranch[];
  categories: MarketCategory[];
  products: MarketProduct[];
  promotions: MarketPromotion[];
  agenda?: MarketAgenda;
  lodging?: MarketLodging;
  events?: MarketEvents;
}

export const SECTOR_LABELS: Record<string, string> = {
  cafeteria: 'Cafetería',
  restaurante: 'Restaurante',
  bar: 'Bar',
  tienda: 'Tienda',
  papeleria: 'Papelería',
  abarrotes: 'Abarrotes',
  ropa: 'Ropa',
  servicios: 'Servicios',
  odontologia: 'Odontología / dentista',
  consultorio: 'Consultorio general',
  barberia: 'Barbería',
  salon: 'Salón de belleza',
  hotel: 'Hotel',
  cabanas: 'Cabañas',
  entretenimiento: 'Entretenimiento',
  comida: 'Comida',
  otro: 'Otro giro',
};

export const sectorLabel = (sector: string): string =>
  SECTOR_LABELS[normalizeSector(sector)]
  ?? (sector ? sector[0].toUpperCase() + sector.slice(1) : 'Negocio');

/**
 * Grupos de giro del ecosistema (estructurados, no condicionales dispersos).
 * La primera pantalla es de comida; los demás giros son bloques de
 * búsqueda más específica. `searchTerms` permite encontrar, por ejemplo,
 * "dentista" en salud o "hotel" en alojamiento aunque el sector guardado
 * sea consultorio/cabanas.
 */
export interface SectorGroup {
  id: string;
  label: string;
  description: string;
  sectors: string[];
  searchTerms: string[];
}

export const SECTOR_GROUPS: SectorGroup[] = [
  {
    id: 'comida', label: 'Comida',
    description: 'Cafeterías, restaurantes y lugares para comer',
    sectors: [...FOOD_SECTORS],
    searchTerms: ['comida', 'antojitos', 'desayuno'],
  },
  {
    id: 'comercio', label: 'Tiendas y comercio',
    description: 'Abarrotes, papelería, ropa y tiendas de la comunidad',
    sectors: ['tienda', 'papeleria', 'abarrotes', 'ropa'],
    searchTerms: ['tienda', 'comercio', 'despensa'],
  },
  {
    id: 'servicios', label: 'Servicios y profesionales',
    description: 'Oficios y servicios profesionales',
    sectors: ['servicios'],
    searchTerms: ['servicio', 'profesional', 'taller', 'reparacion'],
  },
  {
    id: 'salud', label: 'Salud y belleza',
    description: 'Consultorios, dentistas, barberías y salones',
    sectors: ['odontologia', 'consultorio', 'barberia', 'salon'],
    searchTerms: ['dentista', 'odontologia', 'dental', 'doctor', 'medico', 'salud', 'belleza'],
  },
  {
    id: 'alojamiento', label: 'Alojamiento y hoteles',
    description: 'Hoteles, cabañas y hospedaje',
    sectors: ['hotel', 'cabanas'],
    searchTerms: ['hospedaje', 'alojamiento', 'habitacion'],
  },
  {
    id: 'entretenimiento', label: 'Entretenimiento y eventos',
    description: 'Eventos, diversión y actividades',
    sectors: ['entretenimiento'],
    searchTerms: ['evento', 'entretenimiento', 'fiesta', 'diversion'],
  },
];

/**
 * Grupo por id de la URL (`?grupo=`). Además de los grupos de
 * SECTOR_GROUPS acepta los modos de la primera pantalla aprobada por
 * Jordy (30-dic-2026): «servicios» reúne servicios + salud y belleza
 * (un consultorio como Integra+ se encuentra ahí, no solo en «salud»,
 * que sigue funcionando) y «eventos» es el nombre corto de
 * entretenimiento. Sin grupo desconocido se inventa nada: null.
 */
export const sectorGroup = (groupId: string | null | undefined): SectorGroup | null => {
  if (!groupId) return null;
  if (groupId === 'servicios') {
    const parts = SECTOR_GROUPS.filter(
      (g) => g.id === 'servicios' || g.id === 'salud');
    return {
      id: 'servicios', label: 'Servicios',
      description: 'Servicios, salud y belleza de tu comunidad',
      sectors: [...new Set(parts.flatMap((g) => g.sectors))],
      searchTerms: [...new Set(parts.flatMap((g) => g.searchTerms))],
    };
  }
  if (groupId === 'eventos') {
    const group = SECTOR_GROUPS.find((g) => g.id === 'entretenimiento');
    return group ? { ...group, id: 'eventos', label: 'Eventos' } : null;
  }
  return SECTOR_GROUPS.find((g) => g.id === groupId) ?? null;
};

export const groupForSector = (sector: string): SectorGroup | null =>
  SECTOR_GROUPS.find((g) => g.sectors.includes(normalizeSector(sector))) ?? null;

export const storesInGroup = (stores: MarketStore[], groupId: string): MarketStore[] => {
  const group = sectorGroup(groupId);
  if (!group) return [];
  return sortMarketStores(stores.filter((s) => group.sectors.includes(normalizeSector(s.sector))));
};

export const PAYMENT_METHOD_LABELS: Record<PublicPaymentMethod, string> = {
  efectivo: 'Efectivo en el negocio',
  tarjeta: 'Tarjeta en la terminal del negocio',
  transferencia: 'Transferencia directa al negocio',
};

/** Explicación honesta: en la app no se cobra nada. */
export const PAYMENT_METHOD_DESCRIPTIONS: Record<PublicPaymentMethod, string> = {
  efectivo: 'Pagas en efectivo al recibir tu pedido (en tu domicilio, al recoger o en tu mesa).',
  tarjeta: 'Pagas con tu tarjeta en la terminal física del negocio al recibir tu pedido. Nunca te pediremos los datos de tu tarjeta en esta app.',
  transferencia: 'Transfieres directamente al negocio y el negocio verifica el pago. La app no procesa la transferencia.',
};

export const PUBLIC_PAYMENT_METHODS: PublicPaymentMethod[] =
  ['efectivo', 'tarjeta', 'transferencia'];

export function isPublicPaymentMethod(value: unknown): value is PublicPaymentMethod {
  return value === 'efectivo' || value === 'tarjeta' || value === 'transferencia';
}

/** Normaliza métodos de la vista/demo: válidos, sin duplicados, orden fijo. */
export function normalizePaymentMethods(value: unknown): PublicPaymentMethod[] {
  const list = Array.isArray(value) ? value : [];
  const found = PUBLIC_PAYMENT_METHODS.filter((m) => list.includes(m));
  return found.length > 0 ? found : ['efectivo'];
}

/** ¿Se puede enviar una solicitud a esta tienda ahora mismo? */
export function canRequestFromStore(store: MarketStore): boolean {
  return hasCapability(store, 'pedidos')
    && store.isOpen && store.acceptsPublicRequests
    && store.paymentMethods.length > 0
    && offeredFulfillments(store).length > 0;
}

// Carrito y validación de la solicitud pública (lógica pura, probada) --------

export interface CartLine {
  productId: string;
  /** Opción elegida del grupo; null/ausente solo en productos sin opciones. */
  variantId?: string | null;
  /** Extras marcados (ids); aplican a CADA unidad de la línea. */
  extraIds?: string[];
  /** Elecciones del cliente (salsas/sabor); aplican a CADA unidad. */
  choices?: ChoiceSelection[];
  quantity: number;
  /** Comentario para el negocio («sin cebolla»), máximo 200 caracteres. */
  note?: string;
}

export const MAX_CART_EXTRAS = 10;

/** Extras normalizados: ids únicos, ordenados, máximo 10. */
export const normalizeExtraIds = (extraIds?: string[] | null): string[] =>
  [...new Set((extraIds ?? []).filter((id) => typeof id === 'string' && id))]
    .sort().slice(0, MAX_CART_EXTRAS);

/** Identidad de una línea: grupo + opción + conjunto de extras. */
export const cartLineKey = (line: CartLine): string =>
  `${line.productId}|${line.variantId ?? ''}|${normalizeExtraIds(line.extraIds).join(',')}|${selectionsKey(line.choices)}`;

export const MAX_NOTE_LENGTH = 200;

/** Nota de una línea del carrito (recortada a lo que acepta la RPC). */
export function setCartNote(
  cart: CartLine[], productId: string, note: string,
  variantId?: string | null, extraIds?: string[],
  choices?: ChoiceSelection[],
): CartLine[] {
  const clean = note.slice(0, MAX_NOTE_LENGTH);
  return cart.map((l) => (sameLine(l, productId, variantId, extraIds, choices)
    ? { ...l, note: clean } : l));
}

/**
 * Carrito de UNA sola tienda, persistido en el navegador: si la persona
 * entra a otra tienda con productos de la anterior, la UI pide confirmar
 * vaciarlo antes de agregar (nunca se mezclan tiendas en un pedido).
 */
export interface StoredCart {
  storeSlug: string;
  storeName: string;
  lines: CartLine[];
}

export const CART_STORAGE_KEY = 'app-restaurante-carrito-v1';

export function parseStoredCart(raw: string | null): StoredCart | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StoredCart>;
    if (typeof parsed.storeSlug !== 'string' || !parsed.storeSlug
        || !Array.isArray(parsed.lines)) return null;
    const lines = parsed.lines
      .filter((l): l is CartLine => Boolean(l)
        && typeof l.productId === 'string'
        && Number.isInteger(l.quantity) && l.quantity > 0)
      .slice(0, MAX_CART_LINES)
      .map((l) => ({
        productId: l.productId,
        variantId: typeof l.variantId === 'string' ? l.variantId : null,
        extraIds: normalizeExtraIds(
          Array.isArray(l.extraIds) ? l.extraIds : []),
        ...choicesField(Array.isArray(l.choices) ? l.choices : []),
        quantity: Math.min(l.quantity, MAX_CART_QUANTITY),
        note: typeof l.note === 'string'
          ? l.note.slice(0, MAX_NOTE_LENGTH) : undefined,
      }));
    if (lines.length === 0) return null;
    return {
      storeSlug: parsed.storeSlug,
      storeName: typeof parsed.storeName === 'string'
        ? parsed.storeName : parsed.storeSlug,
      lines,
    };
  } catch {
    return null;
  }
}

export function loadStoredCart(): StoredCart | null {
  try {
    return parseStoredCart(localStorage.getItem(CART_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function saveStoredCart(cart: StoredCart | null): void {
  try {
    if (!cart || cart.lines.length === 0) {
      localStorage.removeItem(CART_STORAGE_KEY);
    } else {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
    }
  } catch {
    // Sin almacenamiento el carrito sigue funcionando en memoria.
  }
}

/** ¿Hay que confirmar vaciar el carrito de otra tienda antes de agregar? */
export function cartConflict(
  stored: StoredCart | null, storeSlug: string,
): StoredCart | null {
  return stored && stored.storeSlug !== storeSlug && stored.lines.length > 0
    ? stored : null;
}

const choicesField = (
  choices?: ChoiceSelection[] | null,
): { choices: ChoiceSelection[] } | Record<string, never> => {
  const normalized = normalizeSelections(choices)
    .filter((c) => c.optionIds.length > 0);
  return normalized.length > 0 ? { choices: normalized } : {};
};

const sameLine = (
  l: CartLine, productId: string, variantId?: string | null,
  extraIds?: string[], choices?: ChoiceSelection[],
) => l.productId === productId
  && (l.variantId ?? null) === (variantId ?? null)
  && normalizeExtraIds(l.extraIds).join(',')
    === normalizeExtraIds(extraIds).join(',')
  && selectionsKey(l.choices) === selectionsKey(choices);

export const MAX_CART_LINES = 30;
export const MAX_CART_QUANTITY = 99;
export const MAX_REQUEST_TOTAL = 50000;

export function addToCart(
  cart: CartLine[], productId: string, variantId?: string | null,
  extraIds?: string[], note?: string, choices?: ChoiceSelection[],
): CartLine[] {
  const existing = cart.find(
    (l) => sameLine(l, productId, variantId, extraIds, choices));
  if (existing) {
    const next = setCartQuantity(
      cart, productId, existing.quantity + 1, variantId, extraIds,
      undefined, choices);
    // El comentario más reciente del grupo manda en esa línea.
    return note?.trim()
      ? setCartNote(next, productId, note, variantId, extraIds, choices)
      : next;
  }
  if (cart.length >= MAX_CART_LINES) return cart;
  return [...cart, {
    productId, variantId: variantId ?? null,
    extraIds: normalizeExtraIds(extraIds),
    ...choicesField(choices), quantity: 1,
    ...(note?.trim() ? { note: note.slice(0, MAX_NOTE_LENGTH) } : {}),
  }];
}

/** Cantidad 0 o menor quita la línea; se acota a 99 como en la RPC. */
export function setCartQuantity(
  cart: CartLine[], productId: string, quantity: number,
  variantId?: string | null, extraIds?: string[], note?: string,
  choices?: ChoiceSelection[],
): CartLine[] {
  const qty = Math.trunc(quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    return cart.filter(
      (l) => !sameLine(l, productId, variantId, extraIds, choices));
  }
  const capped = Math.min(qty, MAX_CART_QUANTITY);
  if (!cart.some((l) => sameLine(l, productId, variantId, extraIds, choices))) {
    return cart.length >= MAX_CART_LINES
      ? cart
      : [...cart, {
        productId, variantId: variantId ?? null,
        extraIds: normalizeExtraIds(extraIds),
        ...choicesField(choices), quantity: capped,
        ...(note?.trim() ? { note: note.slice(0, MAX_NOTE_LENGTH) } : {}),
      }];
  }
  const next = cart.map((l) => (sameLine(l, productId, variantId, extraIds, choices)
    ? {
      ...l, variantId: l.variantId ?? null,
      extraIds: normalizeExtraIds(l.extraIds),
      choices: undefined, ...choicesField(l.choices), quantity: capped,
    } : l));
  return note?.trim()
    ? setCartNote(next, productId, note, variantId, extraIds, choices) : next;
}

/** Cantidad en carrito de una opción con un conjunto de extras (stepper). */
export function cartQuantityOf(
  cart: CartLine[], productId: string, variantId?: string | null,
  extraIds?: string[], choices?: ChoiceSelection[],
): number {
  return cart.find((l) => sameLine(l, productId, variantId, extraIds, choices))
    ?.quantity ?? 0;
}

/** Unidades de una opción sumando todas sus combinaciones de elecciones. */
export const cartVariantQuantity = (
  cart: CartLine[], productId: string, variantId?: string | null,
): number => cart
  .filter((l) => l.productId === productId
    && (l.variantId ?? null) === (variantId ?? null))
  .reduce((acc, l) => acc + l.quantity, 0);

/**
 * Quita UNA unidad de una opción (stepper −): de la última línea agregada
 * de esa opción, para no tocar las demás combinaciones.
 */
export function decrementCartVariant(
  cart: CartLine[], productId: string, variantId?: string | null,
): CartLine[] {
  const index = cart.map((l, i) => ({ l, i }))
    .filter(({ l }) => l.productId === productId
      && (l.variantId ?? null) === (variantId ?? null))
    .at(-1)?.i;
  if (index === undefined) return cart;
  const line = cart[index];
  if (line.quantity <= 1) return cart.filter((_, i) => i !== index);
  return cart.map((l, i) => (i === index
    ? { ...l, quantity: l.quantity - 1 } : l));
}

/**
 * Corrige las elecciones (y extras/comentario) de una línea del carrito.
 * Si choca con otra línea igual, se fusionan sumando cantidades.
 */
export function updateCartLineChoices(
  cart: CartLine[], lineKey: string,
  patch: { choices: ChoiceSelection[]; extraIds?: string[]; note?: string },
): CartLine[] {
  const index = cart.findIndex((l) => cartLineKey(l) === lineKey);
  if (index < 0) return cart;
  const changed: CartLine = {
    ...cart[index],
    choices: undefined, ...choicesField(patch.choices),
    ...(patch.extraIds !== undefined
      ? { extraIds: normalizeExtraIds(patch.extraIds) } : {}),
    ...(patch.note !== undefined
      ? { note: patch.note.slice(0, MAX_NOTE_LENGTH) } : {}),
  };
  const rest = cart.filter((_, i) => i !== index);
  const clash = rest.findIndex((l) => cartLineKey(l) === cartLineKey(changed));
  if (clash < 0) return cart.map((l, i) => (i === index ? changed : l));
  return rest.map((l, i) => (i === clash ? {
    ...l,
    quantity: Math.min(MAX_CART_QUANTITY, l.quantity + changed.quantity),
    note: changed.note?.trim() ? changed.note : l.note,
  } : l));
}

/** Unidades totales de un grupo en el carrito (badge de la tarjeta). */
export const cartGroupQuantity = (cart: CartLine[], productId: string): number =>
  cart.filter((l) => l.productId === productId)
    .reduce((acc, l) => acc + l.quantity, 0);

/**
 * Marca/desmarca un extra en una línea existente (hoja del carrito).
 * Si al cambiar extras la línea choca con otra igual, se fusionan
 * sumando cantidades (tope 99) y se conserva el comentario no vacío.
 */
export function toggleCartLineExtra(
  cart: CartLine[], lineKey: string, extraId: string,
): CartLine[] {
  const index = cart.findIndex((l) => cartLineKey(l) === lineKey);
  if (index < 0) return cart;
  const line = cart[index];
  const current = normalizeExtraIds(line.extraIds);
  const nextExtras = current.includes(extraId)
    ? current.filter((id) => id !== extraId)
    : normalizeExtraIds([...current, extraId]);
  const changed: CartLine = { ...line, extraIds: nextExtras };
  const rest = cart.filter((_, i) => i !== index);
  const clash = rest.findIndex((l) => cartLineKey(l) === cartLineKey(changed));
  if (clash < 0) {
    return cart.map((l, i) => (i === index ? changed : l));
  }
  return rest.map((l, i) => (i === clash ? {
    ...l,
    quantity: Math.min(MAX_CART_QUANTITY, l.quantity + changed.quantity),
    note: l.note?.trim() ? l.note : changed.note,
  } : l));
}

export const cartCount = (cart: CartLine[]): number =>
  cart.reduce((acc, l) => acc + l.quantity, 0);

export interface CartLineDetail {
  line: CartLine;
  product: MarketProduct;
  variant: MarketVariant | undefined;
  extras: MarketExtra[];
  /** Elecciones de la línea (snapshot para mostrar). */
  choices: ChoiceSnapshot[];
  /** Precio de la opción sin extras ni elecciones. */
  optionPrice: number;
  /** Suma de extras por unidad. */
  extrasPrice: number;
  /** Suma de elecciones por unidad. */
  choicesPrice: number;
  /** Precio por unidad ya con extras y elecciones. */
  unitPrice: number;
  lineTotal: number;
  /** «Tortas · tasajo con quesillo + chorizo extra» */
  label: string;
}

/** Detalle de una línea contra el catálogo publicado (null si ya no existe). */
export function cartLineDetail(
  line: CartLine, products: MarketProduct[],
): CartLineDetail | null {
  const product = products.find((p) => p.id === line.productId);
  if (!product) return null;
  const variant = line.variantId
    ? product.variants.find((v) => v.id === line.variantId) : undefined;
  const extras = normalizeExtraIds(line.extraIds)
    .map((id) => product.extras.find((e) => e.id === id))
    .filter((e): e is MarketExtra => !!e);
  const optionPrice = variant ? variant.price : product.price;
  const extrasPrice = Math.round(
    extras.reduce((acc, e) => acc + e.price, 0) * 100) / 100;
  const groups = activeChoiceGroups(product);
  const choices = choiceSnapshot(groups, line.choices);
  const lineChoicesPrice = choicesPrice(groups, line.choices);
  const unitPrice = Math.round(
    (optionPrice + extrasPrice + lineChoicesPrice) * 100) / 100;
  return {
    line, product, variant, extras, choices, optionPrice, extrasPrice,
    choicesPrice: lineChoicesPrice, unitPrice,
    lineTotal: Math.round(unitPrice * line.quantity * 100) / 100,
    label: [
      product.name,
      variant?.name ?? '',
      choiceSnapshotLabel(choices),
      extras.length > 0 ? `+ ${extras.map((e) => e.name).join(', + ')}` : '',
    ].filter(Boolean).join(' · '),
  };
}

export const cartLineDetails = (
  cart: CartLine[], products: MarketProduct[],
): CartLineDetail[] => cart
  .map((line) => cartLineDetail(line, products))
  .filter((d): d is CartLineDetail => !!d);

/** Total con precios del catálogo publicado; la RPC recalcula desde la base. */
export function cartTotal(cart: CartLine[], products: MarketProduct[]): number {
  const total = cartLineDetails(cart, products)
    .reduce((acc, d) => acc + d.lineTotal, 0);
  return Math.round(total * 100) / 100;
}

/** Subtotal de un grupo en el carrito (total de la selección desplegada). */
export const cartGroupTotal = (
  cart: CartLine[], products: MarketProduct[], productId: string,
): number => Math.round(cartLineDetails(
  cart.filter((l) => l.productId === productId), products,
).reduce((acc, d) => acc + d.lineTotal, 0) * 100) / 100;

/** Teléfono México a 10 dígitos (acepta +52 / 521), igual que la RPC. */
export function normalizePhone10(phone: string): string {
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('52')) digits = digits.slice(2);
  if (digits.length === 13 && digits.startsWith('521')) digits = digits.slice(3);
  return digits;
}

export interface PublicRequestInput {
  customerName: string;
  customerPhone: string;
  paymentMethod: PublicPaymentMethod | '';
  cart: CartLine[];
  products: MarketProduct[];
  store: MarketStore;
  /** Forma de entrega elegida; '' = aún no elige (checkout nuevo). */
  fulfillmentType?: FulfillmentType | '';
  deliveryAddress?: string;
  deliveryReferences?: string;
  tableLabel?: string;
}

/** Errores en español, en el mismo orden en que se muestran. [] = válido. */
export function validatePublicRequest(input: PublicRequestInput): string[] {
  const errors: string[] = [];
  if (!input.store.isOpen) {
    errors.push('La tienda está cerrada en este momento.');
  } else if (!hasCapability(input.store, 'pedidos')
      || !input.store.acceptsPublicRequests) {
    errors.push('Esta tienda aún no acepta pedidos en línea.');
  }
  if (input.cart.length === 0) {
    errors.push('Agrega al menos un producto a tu pedido.');
  }
  if (input.cart.length > MAX_CART_LINES) {
    errors.push(`El pedido puede incluir hasta ${MAX_CART_LINES} productos distintos.`);
  }
  if (input.cart.some((l) => !Number.isInteger(l.quantity)
      || l.quantity < 1 || l.quantity > MAX_CART_QUANTITY)) {
    errors.push('Cada cantidad debe ser un entero entre 1 y 99.');
  }
  const byId = new Map(input.products.map((p) => [p.id, p]));
  if (input.cart.some((l) => !byId.has(l.productId))) {
    errors.push('Un producto ya no está en el catálogo. Actualiza tu carrito.');
  } else if (input.cart.some((l) => {
    const p = byId.get(l.productId)!;
    if (!p.available) return true;
    if (p.variants.length > 0) {
      const v = l.variantId
        ? p.variants.find((x) => x.id === l.variantId) : undefined;
      if (!v || !v.available) return true;
    } else if (l.variantId) return true;
    // Extras: solo los de ESE grupo y disponibles (la RPC revalida en BD).
    const extraIds = l.extraIds ?? [];
    if (extraIds.length > MAX_CART_EXTRAS
        || new Set(extraIds).size !== extraIds.length) return true;
    return extraIds.some((id) => {
      const extra = p.extras.find((e) => e.id === id);
      return !extra || !extra.available;
    });
  })) {
    errors.push('Un producto, opción o extra ya no está disponible. Actualiza tu carrito.');
  }
  for (const l of input.cart) {
    const p = byId.get(l.productId);
    if (!p) continue;
    errors.push(...validateChoiceSelections(
      p.name, activeChoiceGroups(p), l.variantId ?? null, l.choices));
  }
  if (input.cart.some((l) => (l.note ?? '').length > MAX_NOTE_LENGTH)) {
    errors.push('La nota de cada producto puede tener hasta 200 caracteres.');
  }
  const subtotal = cartTotal(input.cart, input.products);
  const fulfillment = input.fulfillmentType ?? '';
  if (fulfillment !== '' && !storeOffersFulfillment(input.store, fulfillment)) {
    errors.push('Esta tienda no ofrece esa forma de entrega. Elige otra de las opciones disponibles.');
  }
  if (fulfillment === 'domicilio') {
    const address = (input.deliveryAddress ?? '').trim()
      .replace(/\s+/g, ' ');
    if (address.length < 8 || address.length > 300) {
      errors.push('Escribe la dirección de entrega completa (calle, número y colonia).');
    }
    if ((input.deliveryReferences ?? '').length > 300) {
      errors.push('Las referencias pueden tener hasta 300 caracteres.');
    }
    if (input.cart.length > 0 && subtotal < input.store.deliveryMinimum) {
      errors.push(
        `El pedido mínimo para envío a domicilio es de $${input.store.deliveryMinimum.toFixed(2)} en productos. Agrega más productos o elige otra forma de entrega.`);
    }
  }
  if (fulfillment === 'comer_dentro'
      && (input.tableLabel ?? '').length > 60) {
    errors.push('La mesa indicada puede tener hasta 60 caracteres.');
  }
  const total = subtotal + deliveryFeeFor(input.store, fulfillment);
  if (input.cart.length > 0 && subtotal <= 0) {
    errors.push('El total del pedido debe ser mayor que cero.');
  }
  if (total > MAX_REQUEST_TOTAL) {
    errors.push('El pedido supera el máximo en línea de $50,000.00. Contacta directamente al negocio.');
  }
  const name = input.customerName.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 80) {
    errors.push('Escribe tu nombre (de 2 a 80 caracteres).');
  }
  if (!/^[0-9]{10}$/.test(normalizePhone10(input.customerPhone))) {
    errors.push('Escribe un teléfono válido de 10 dígitos.');
  }
  if (!isPublicPaymentMethod(input.paymentMethod)) {
    errors.push('Elige un método de pago.');
  } else if (!input.store.paymentMethods.includes(input.paymentMethod)) {
    errors.push('La tienda no acepta ese método de pago para pedidos en línea.');
  }
  return errors;
}

export interface PublicRequestResult {
  folio: string;
  trackingCode: string;
  subtotal: number;
  deliveryFee: number;
  total: number;
  fulfillmentType: FulfillmentType | null;
  status: string;
  paymentStatus: string;
  storeName: string;
  createdAt: string;
  idempotentReplay: boolean;
}

export interface PublicRequestStatusItem {
  name: string;
  variantName?: string;
  /** Extras snapshot de la línea (nombre + precio adicional por unidad). */
  extras?: { name: string; price: number }[];
  /** Elecciones snapshot (salsas/sabor) de la línea. */
  choices?: ChoiceSnapshot[];
  note?: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface PublicRequestStatus {
  folio: string;
  status: string;
  statusReason: string;
  paymentStatus: string;
  subtotal: number;
  deliveryFee: number;
  total: number;
  storeName: string;
  storeSlug: string;
  paymentMethod: PublicPaymentMethod | null;
  fulfillmentType: FulfillmentType | null;
  deliveryAddress: string | null;
  deliveryReferences: string | null;
  tableLabel: string | null;
  prepTimeMinutes: number | null;
  contactPhone: string | null;
  contactWhatsapp: string | null;
  createdAt: string;
  updatedAt: string;
  items: PublicRequestStatusItem[];
}

/** Parámetros exactos de la RPC; nunca se manda ningún precio ni envío. */
export function buildPublicRequestPayload(input: {
  storeSlug: string;
  customerName: string;
  customerPhone: string;
  paymentMethod: PublicPaymentMethod;
  cart: CartLine[];
  idempotencyKey: string;
  fulfillmentType?: FulfillmentType;
  deliveryAddress?: string;
  deliveryReferences?: string;
  tableLabel?: string;
}): Record<string, unknown> {
  const fulfillment = input.fulfillmentType ?? 'recoger';
  return {
    p_store_slug: input.storeSlug,
    p_customer_name: input.customerName.trim().replace(/\s+/g, ' '),
    p_customer_phone: normalizePhone10(input.customerPhone),
    p_payment_method: input.paymentMethod,
    p_items: input.cart.map((l) => ({
      product_id: l.productId,
      ...(l.variantId ? { variant_id: l.variantId } : {}),
      // Solo ids de extras: el precio adicional lo pone la base de datos.
      ...(normalizeExtraIds(l.extraIds).length > 0
        ? { extra_ids: normalizeExtraIds(l.extraIds) } : {}),
      // Solo ids de elecciones: reglas y precios los pone la base.
      ...(buildChoicesPayload(l.choices).length > 0
        ? { choices: buildChoicesPayload(l.choices) } : {}),
      quantity: l.quantity,
      ...((l.note ?? '').trim()
        ? { note: (l.note ?? '').trim().replace(/\s+/g, ' ') } : {}),
    })),
    p_idempotency_key: input.idempotencyKey,
    p_fulfillment_type: fulfillment,
    p_delivery_address: fulfillment === 'domicilio'
      ? (input.deliveryAddress ?? '').trim().replace(/\s+/g, ' ') : '',
    p_delivery_references: fulfillment === 'domicilio'
      ? (input.deliveryReferences ?? '').trim().replace(/\s+/g, ' ') : '',
    p_table_label: fulfillment === 'comer_dentro'
      ? (input.tableLabel ?? '').trim().replace(/\s+/g, ' ') : '',
  };
}

export function mapPublicRequestResult(row: Row): PublicRequestResult {
  const total = num(row.total);
  const deliveryFee = num(row.delivery_fee);
  return {
    folio: str(row.folio),
    trackingCode: str(row.tracking_code),
    subtotal: row.subtotal === undefined
      ? Math.round((total - deliveryFee) * 100) / 100 : num(row.subtotal),
    deliveryFee,
    total,
    fulfillmentType: isFulfillmentType(row.fulfillment_type)
      ? row.fulfillment_type : null,
    status: str(row.status) || 'solicitada',
    paymentStatus: str(row.payment_status) || 'pendiente',
    storeName: str(row.store_name),
    createdAt: str(row.created_at),
    idempotentReplay: row.idempotent_replay === true,
  };
}

export function mapPublicRequestStatus(row: Row): PublicRequestStatus {
  const total = num(row.total);
  const deliveryFee = num(row.delivery_fee);
  const items = Array.isArray(row.items) ? row.items : [];
  return {
    folio: str(row.folio),
    status: str(row.status),
    statusReason: str(row.status_reason),
    paymentStatus: str(row.payment_status),
    subtotal: row.subtotal === undefined
      ? Math.round((total - deliveryFee) * 100) / 100 : num(row.subtotal),
    deliveryFee,
    total,
    storeName: str(row.store_name),
    storeSlug: str(row.store_slug),
    paymentMethod: isPublicPaymentMethod(row.payment_method)
      ? row.payment_method : null,
    fulfillmentType: isFulfillmentType(row.fulfillment_type)
      ? row.fulfillment_type : null,
    deliveryAddress: strOrNull(row.delivery_address),
    deliveryReferences: strOrNull(row.delivery_references),
    tableLabel: strOrNull(row.table_label),
    prepTimeMinutes: row.prep_time_minutes === null
        || row.prep_time_minutes === undefined
      ? null : num(row.prep_time_minutes),
    contactPhone: strOrNull(row.contact_phone),
    contactWhatsapp: strOrNull(row.contact_whatsapp),
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
    items: items.map((item) => {
      const r = (item ?? {}) as Row;
      const quantity = num(r.quantity);
      const unitPrice = num(r.unit_price);
      const extras = Array.isArray(r.extras) ? r.extras : [];
      return {
        name: str(r.name),
        variantName: str(r.variant_name) || undefined,
        extras: extras.map((extra) => {
          const e = (extra ?? {}) as Row;
          return { name: str(e.name), price: num(e.price) };
        }).filter((e) => e.name),
        choices: (Array.isArray(r.choices) ? r.choices : []).map((choice) => {
          const c = (choice ?? {}) as Row;
          return {
            groupId: str(c.group_id) || undefined,
            groupName: str(c.group_name),
            label: str(c.label) || undefined,
            options: (Array.isArray(c.options) ? c.options : []).map((o) => {
              const opt = (o ?? {}) as Row;
              return {
                id: str(opt.id) || undefined,
                name: str(opt.name), price: num(opt.price),
              };
            }).filter((o) => o.name),
          };
        }).filter((c) => c.options.length > 0),
        note: str(r.note) || undefined,
        quantity,
        unitPrice,
        lineTotal: r.line_total === undefined
          ? Math.round(quantity * unitPrice * 100) / 100
          : num(r.line_total),
      };
    }),
  };
}

export interface MarketFilters {
  query?: string;
  sector?: string | null;
  group?: string | null;
  municipality?: string | null;
  onlyOpen?: boolean;
}

/** Abiertas primero; dentro de cada grupo, orden alfabético por nombre. */
export function sortMarketStores(stores: MarketStore[]): MarketStore[] {
  return [...stores].sort((a, b) => {
    if (a.isOpen !== b.isOpen) return a.isOpen ? -1 : 1;
    return a.name.localeCompare(b.name, 'es');
  });
}

export function filterMarketStores(
  stores: MarketStore[],
  filters: MarketFilters,
): MarketStore[] {
  const base = stores.filter((store) => {
    if (filters.onlyOpen && !store.isOpen) return false;
    if (filters.sector && normalizeSector(store.sector) !== normalizeSector(filters.sector)) return false;
    if (filters.group) {
      const group = sectorGroup(filters.group);
      if (!group || !group.sectors.includes(normalizeSector(store.sector))) return false;
    }
    if (filters.municipality && store.municipality !== filters.municipality) return false;
    return true;
  });
  const query = (filters.query ?? '').trim();
  if (!query) return sortMarketStores(base);
  // Búsqueda tolerante (acentos/errores/sinónimos, Bloque H); abiertas
  // primero como desempate, comida primero no se toca (primera pantalla).
  return rankBySearch(base, query, (store) => {
    const group = groupForSector(store.sector);
    return {
      name: store.name,
      extra: [
        sectorLabel(store.sector), group?.label ?? '',
        ...(group?.searchTerms ?? []),
        store.municipality ?? '', store.locality ?? '',
        store.state ?? '', store.description,
      ].join(' '),
    };
  }, (a, b) => sortMarketStores([a, b])[0] === a ? -1 : 1);
}

export function marketSectors(stores: MarketStore[]): string[] {
  return [...new Set(stores.map((s) => s.sector).filter(Boolean))]
    .sort((a, b) => sectorLabel(a).localeCompare(sectorLabel(b), 'es'));
}

export function marketMunicipalities(stores: MarketStore[]): string[] {
  return [...new Set(stores.map((s) => s.municipality).filter((m): m is string => !!m))]
    .sort((a, b) => a.localeCompare(b, 'es'));
}

/** Promociones vigentes en un momento dado (la vista ya filtra; esto cubre demo). */
export function activePromotions(
  promotions: MarketPromotion[],
  at: Date = new Date(),
): MarketPromotion[] {
  return promotions.filter((p) =>
    (!p.startsAt || new Date(p.startsAt) <= at)
    && (!p.endsAt || new Date(p.endsAt) >= at));
}


// Marketplace de comida (primera pantalla) -----------------------------------

export interface MarketFoodProduct {
  product: MarketProduct;
  store: MarketStore;
  categoryName: string | null;
}

/**
 * Cruza productos públicos con su tienda y categoría. Solo entran productos
 * de establecimientos de comida (FOOD_SECTORS); la vista ya filtra tiendas
 * públicas/activas y productos activos/disponibles, sin stock ni costos.
 */
export function buildFoodProducts(
  stores: MarketStore[],
  products: MarketProduct[],
  categories: MarketCategory[],
): MarketFoodProduct[] {
  const storeById = new Map(stores.map((s) => [s.id, s]));
  const categoryById = new Map(categories.map((c) => [c.id, c.name]));
  return dedupeMarketProducts(products, categories)
    .flatMap((product) => {
      const store = storeById.get(product.storeId);
      // Primera pantalla: solo lo que sí se puede pedir hoy.
      if (!store || !isFoodSector(store.sector) || !product.available) return [];
      if (product.variants.length > 0
        && !product.variants.some((v) => v.available)) return [];
      return [{
        product,
        store,
        categoryName: product.categoryId
          ? categoryById.get(product.categoryId) ?? null
          : null,
      }];
    })
    .sort(sortFoodProducts);
}

/** Abiertas primero; luego tienda y producto en orden alfabético. */
export function sortFoodProducts(a: MarketFoodProduct, b: MarketFoodProduct): number {
  if (a.store.isOpen !== b.store.isOpen) return a.store.isOpen ? -1 : 1;
  const byStore = a.store.name.localeCompare(b.store.name, 'es');
  return byStore !== 0 ? byStore : a.product.name.localeCompare(b.product.name, 'es');
}

export function foodCategories(items: MarketFoodProduct[]): string[] {
  return [...new Set(items.map((i) => i.categoryName).filter((c): c is string => !!c))]
    .sort((a, b) => a.localeCompare(b, 'es'));
}

export function filterFoodProducts(
  items: MarketFoodProduct[],
  filters: { query?: string; category?: string | null },
): MarketFoodProduct[] {
  const base = items.filter((item) =>
    !filters.category || item.categoryName === filters.category);
  const query = (filters.query ?? '').trim();
  if (!query) return [...base].sort(sortFoodProducts);
  return rankBySearch(base, query, (item) => ({
    name: item.product.name,
    extra: [
      item.product.description, item.categoryName ?? '',
      item.store.name, sectorLabel(item.store.sector),
      item.store.locality ?? '', item.store.municipality ?? '',
      ...item.product.variants.map((v) => v.name),
    ].join(' '),
  }), sortFoodProducts);
}

// Primera pantalla aprobada por Jordy (30-dic-2026) -------------------------
// Zona predominante, modos por giro, filtros en píldoras y chips de
// acción por giro. Todo con datos reales ya cargados: las tiendas de
// todos los giros llegan en fetchFoodMarketplace (fetchMarketStores) y
// solo el catálogo se acota a comida, así que «Negocios de tu
// comunidad» no descarga nada extra.

/** Modos por giro de arriba: Comida vive en `/`, el resto filtra el
 * marketplace por grupo (servicios incluye salud; eventos es corto). */
export interface HomeMode {
  id: string;
  label: string;
  icon: string;
  href: string;
}

export const HOME_MODES: HomeMode[] = [
  { id: 'comida', label: 'Comida', icon: 'gastronomia', href: '/' },
  {
    id: 'servicios', label: 'Servicios', icon: 'agenda',
    href: '/marketplace?grupo=servicios',
  },
  {
    id: 'alojamiento', label: 'Alojamiento', icon: 'alojamiento',
    href: '/marketplace?grupo=alojamiento',
  },
  {
    id: 'eventos', label: 'Eventos', icon: 'eventos',
    href: '/marketplace?grupo=eventos',
  },
];

/**
 * Zona que se muestra arriba: municipio (o localidad si no hay
 * municipio) con más negocios publicados; empate en orden alfabético.
 * Sin negocios con zona devuelve null y la pantalla dice «Tu zona»,
 * nunca un lugar inventado.
 */
export function predominantZone(stores: MarketStore[]): string | null {
  const counts = new Map<string, number>();
  for (const store of stores) {
    const zone = (store.municipality ?? store.locality ?? '').trim();
    if (zone) counts.set(zone, (counts.get(zone) ?? 0) + 1);
  }
  const ranked = [...counts.entries()].sort((a, b) =>
    b[1] - a[1] || a[0].localeCompare(b[0], 'es'));
  return ranked[0]?.[0] ?? null;
}

/** Filtros en píldoras: solo hechos reales de la tienda pública. */
export type HomeFilterId = 'abiertos' | 'pedidos' | 'recoger' | 'cita';

export const HOME_FILTERS: { id: HomeFilterId; label: string; icon: string }[] = [
  { id: 'abiertos', label: 'Abiertos ahora', icon: 'reloj' },
  { id: 'pedidos', label: 'Acepta pedidos', icon: 'carrito' },
  { id: 'recoger', label: 'Para recoger', icon: 'inventario' },
  { id: 'cita', label: 'Agendar cita', icon: 'agenda' },
];

/**
 * ¿La tienda cumple TODOS los filtros activos? «Acepta pedidos» y
 * «Para recoger» exigen poder pedir ahora mismo (abierta, aceptando
 * en línea y con forma de entrega real; perfil por giro incluido, un
 * consultorio nunca cumple pedidos por banderas viejas). «Agendar
 * cita» es la agenda en línea real, aunque el local esté cerrado.
 */
export function storeMatchesHomeFilters(
  store: MarketStore, filters: readonly HomeFilterId[],
): boolean {
  return filters.every((filter) => {
    if (filter === 'abiertos') return store.isOpen;
    if (filter === 'pedidos') return canRequestFromStore(store);
    if (filter === 'recoger') {
      return canRequestFromStore(store)
        && offeredFulfillments(store).includes('recoger');
    }
    return canBookAppointments(store);
  });
}

/** Negocios de la comunidad: todos los giros, búsqueda + píldoras. */
export function filterHomeStores(
  stores: MarketStore[],
  filters: { query?: string; homeFilters?: readonly HomeFilterId[] },
): MarketStore[] {
  return filterMarketStores(stores, { query: filters.query })
    .filter((store) => storeMatchesHomeFilters(
      store, filters.homeFilters ?? []));
}

/** «Comida para ti»: búsqueda + categoría + píldoras sobre la tienda. */
export function filterHomeFoodProducts(
  items: MarketFoodProduct[],
  filters: {
    query?: string; category?: string | null;
    homeFilters?: readonly HomeFilterId[];
  },
): MarketFoodProduct[] {
  return filterFoodProducts(items, filters)
    .filter((item) => storeMatchesHomeFilters(
      item.store, filters.homeFilters ?? []));
}

/**
 * Chips de acción real de la tarjeta según perfil por giro: solo lo
 * que hoy se puede hacer en línea (pedir ahora con sus entregas,
 * agendar cita, reservar, boletos). La acción principal del giro va
 * primero; un negocio mixto muestra también sus extras activados.
 * Cerrado o sin aceptar en línea: sin chip, la insignia lo dice.
 */
export function storeActionChips(store: MarketStore): string[] {
  const byCapability: Record<string, string | null> = {
    pedidos: canRequestFromStore(store)
      ? `Acepta pedidos · ${offeredFulfillments(store)
        .map((f) => FULFILLMENT_SHORT_LABELS[f]).join(' · ')}`
      : null,
    citas: canBookAppointments(store) ? 'Agendar cita' : null,
    reservaciones: canReserveLodging(store) ? 'Reservar' : null,
    boletos: canBuyTickets(store) ? 'Boletos' : null,
    catalogo: null,
  };
  const primary = sectorProfile(store.sector).primaryCapability;
  const order = [primary, 'pedidos', 'citas', 'reservaciones', 'boletos']
    .filter((cap, i, all) => all.indexOf(cap) === i);
  return order
    .map((cap) => byCapability[cap])
    .filter((chip): chip is string => !!chip);
}

// Búsqueda entre establecimientos (Bloque H) ---------------------------------
// Productos y servicios de TODOS los giros en un solo resultado, con su
// establecimiento y municipio/localidad. Solo vistas públicas: sin
// costos, stock ni datos internos. La primera pantalla sigue siendo de
// comida; esto vive en /marketplace al buscar.

export type MarketSearchKind =
  | 'producto' | 'servicio' | 'alojamiento' | 'evento';

export const MARKET_SEARCH_KIND_LABEL: Record<MarketSearchKind, string> = {
  producto: 'Producto',
  servicio: 'Servicio',
  alojamiento: 'Alojamiento',
  evento: 'Evento',
};

export interface MarketSearchItem {
  id: string;
  kind: MarketSearchKind;
  name: string;
  description: string;
  /** Precio público; null cuando el giro no publica precio (eventos). */
  price: number | null;
  priceSuffix: string;
  categoryName: string | null;
  store: MarketStore;
  /** Ruta a la tienda (con producto preseleccionado si aplica). */
  href: string;
  available: boolean;
}

export function buildMarketSearchItems(input: {
  stores: MarketStore[];
  products: MarketProduct[];
  categories: MarketCategory[];
  services?: MarketAppointmentService[];
  lodgingUnits?: MarketLodgingUnit[];
  events?: MarketEvent[];
}): MarketSearchItem[] {
  const storeById = new Map(input.stores.map((s) => [s.id, s]));
  const categoryById = new Map(input.categories.map((c) => [c.id, c.name]));
  const items: MarketSearchItem[] = [];
  for (const product of dedupeMarketProducts(input.products, input.categories)) {
    const store = storeById.get(product.storeId);
    if (!store) continue;
    items.push({
      id: `producto-${product.id}`, kind: 'producto',
      name: product.name, description: product.description,
      price: marketFromPrice(product),
      priceSuffix: product.variants.length > 0
        || activeChoiceGroups(product).length > 0 ? 'desde' : '',
      categoryName: product.categoryId
        ? categoryById.get(product.categoryId) ?? null : null,
      store,
      href: `/marketplace/${store.slug}?producto=${encodeURIComponent(product.id)}`,
      available: product.available,
    });
  }
  for (const service of input.services ?? []) {
    const store = storeById.get(service.storeId);
    if (!store) continue;
    items.push({
      id: `servicio-${service.id}`, kind: 'servicio',
      name: service.name, description: service.description,
      price: service.price, priceSuffix: '',
      categoryName: `${service.durationMinutes} min`,
      store, href: `/marketplace/${store.slug}`, available: true,
    });
  }
  for (const unit of input.lodgingUnits ?? []) {
    const store = storeById.get(unit.storeId);
    if (!store) continue;
    items.push({
      id: `alojamiento-${unit.id}`, kind: 'alojamiento',
      name: unit.name, description: unit.description,
      price: unit.nightlyRate, priceSuffix: 'por noche',
      categoryName: `Hasta ${unit.capacityGuests} personas`,
      store, href: `/marketplace/${store.slug}`, available: true,
    });
  }
  for (const event of input.events ?? []) {
    const store = storeById.get(event.storeId);
    if (!store) continue;
    items.push({
      id: `evento-${event.id}`, kind: 'evento',
      name: event.name, description: event.description,
      price: null, priceSuffix: '',
      categoryName: event.venue || null,
      store, href: `/marketplace/${store.slug}`, available: true,
    });
  }
  return items;
}

/** Busca entre establecimientos; opcionalmente acota por municipio. */
export function searchMarketItems(
  items: MarketSearchItem[],
  query: string,
  filters: { municipality?: string | null; limit?: number } = {},
): MarketSearchItem[] {
  const base = filters.municipality
    ? items.filter((i) => i.store.municipality === filters.municipality)
    : items;
  const ranked = rankBySearch(base, query, (item) => ({
    name: item.name,
    extra: [
      item.description, item.categoryName ?? '',
      MARKET_SEARCH_KIND_LABEL[item.kind],
      item.store.name, sectorLabel(item.store.sector),
      item.store.locality ?? '', item.store.municipality ?? '',
      item.store.state ?? '',
    ].join(' '),
  }), (a, b) => {
    if (a.store.isOpen !== b.store.isOpen) return a.store.isOpen ? -1 : 1;
    if (a.available !== b.available) return a.available ? -1 : 1;
    return a.name.localeCompare(b.name, 'es');
  });
  return ranked.slice(0, filters.limit ?? 40);
}

export { searchScore };

/** Acceso de negocio de la primera pantalla según sesión/membresía. */
export function businessAccessLink(input: {
  hasSession: boolean;
  membershipSlugs: string[];
}): { href: string; label: string } {
  const slug = input.membershipSlugs[0];
  if (input.hasSession && slug) {
    return { href: `/panel/${slug}`, label: 'Mi negocio' };
  }
  // Sin membresía: puerta de negocios (registrar mi negocio / ya tengo cuenta).
  return { href: '/soy-negocio', label: 'Soy negocio' };
}

/** Carrito inicial al llegar desde la primera pantalla con ?producto=. */
export function initialCartForProduct(
  catalog: MarketCatalog,
  productId: string | null,
): CartLine[] {
  if (!productId || !canRequestFromStore(catalog.store)) return [];
  const product = catalog.products.find((p) => p.id === productId);
  // Con opciones o extras no se agrega solo: la tarjeta del grupo se
  // despliega y la persona elige opción, extras y cantidad con steppers.
  return product && product.available && product.variants.length === 0
      && product.extras.length === 0
      && activeChoiceGroups(product).length === 0
    ? [{ productId, variantId: null, extraIds: [], quantity: 1 }]
    : [];
}

// Mapeo de filas de las vistas públicas -------------------------------------

type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const num = (v: unknown): number => {
  const n = typeof v === 'string' ? Number(v) : (v as number);
  return Number.isFinite(n) ? n : 0;
};

export function mapMarketStore(row: Row): MarketStore {
  // Horario semanal (022): si la vista aún no lo trae, manda el legado
  // is_open y no se inventa horario. Con horario, el cliente recalcula
  // abierto/cerrado en la zona del negocio (la vista ya trae el efectivo
  // y la RPC lo revalida en servidor).
  const openingHours = normalizeOpeningHours(row.opening_hours);
  const openOverride = normalizeOpenOverride(row.open_override);
  const timezone = str(row.timezone) || 'America/Mexico_City';
  const openStatus = evaluateOpening({
    hours: openingHours, override: openOverride,
    legacyOpen: row.is_open === true, timezone,
  });
  return {
    id: str(row.id),
    slug: str(row.slug),
    name: str(row.name),
    accentColor: strOrNull(row.accent_color),
    sector: str(row.sector) || 'otro',
    municipality: strOrNull(row.municipality),
    locality: strOrNull(row.locality),
    state: strOrNull(row.state),
    description: str(row.public_description),
    schedule: strOrNull(row.schedule),
    isOpen: openingHours.length > 0 || openOverride !== 'auto'
      ? openStatus.isOpen : row.is_open === true,
    timezone, openingHours, openOverride, openLabel: openStatus.label,
    // Sin la migración 008 estas columnas no vienen: no se aceptan
    // solicitudes hasta que el servidor las exponga (nada se finge).
    acceptsPublicRequests: row.accepts_public_requests === true,
    paymentMethods: normalizePaymentMethods(row.public_payment_methods),
    // Sin la migración 011: solo recoger (comportamiento anterior), sin
    // inventar envíos, costos ni contacto.
    offersDelivery: row.offers_delivery === true,
    deliveryFee: Math.max(0, num(row.delivery_fee)),
    deliveryMinimum: Math.max(0, num(row.delivery_minimum)),
    deliveryZones: str(row.delivery_zones),
    // Sin columna (vista vieja): el defecto es el de su giro, no pick up
    // para todos (un consultorio no ofrece recoger nada).
    offersPickup: row.offers_pickup === undefined
      ? sectorProfile(str(row.sector) || 'otro').defaults.offersPickup
      : row.offers_pickup === true,
    offersDineIn: row.offers_dine_in === true,
    extraCapabilities: normalizeExtraCapabilities(
      row.extra_capabilities),
    prepTimeMinutes: row.prep_time_minutes === null
        || row.prep_time_minutes === undefined
      ? null : num(row.prep_time_minutes),
    contactPhone: strOrNull(row.contact_phone),
    contactWhatsapp: strOrNull(row.contact_whatsapp),
    // Sin la migración 014 no vienen: portada/logo con icono, sin fingir.
    coverImageUrl: strOrNull(row.cover_image_url),
    logoImageUrl: strOrNull(row.logo_image_url),
    // Sin la migración 019 no vienen: sin agenda en línea, sin fingir.
    agendaEnabled: row.agenda_enabled === true,
    acceptsOnlineAppointments:
      row.accepts_online_appointments === true,
    agendaMinNoticeMinutes: num(row.agenda_min_notice_minutes),
    agendaHorizonDays: num(row.agenda_horizon_days),
    agendaCancelNoticeMinutes: num(row.agenda_cancel_notice_minutes),
    // Sin la migración 020 no vienen: sin reservar/boletos, sin fingir.
    lodgingEnabled: row.lodging_enabled === true,
    acceptsOnlineLodging: row.accepts_online_lodging === true,
    lodgingCheckinTime: str(row.lodging_checkin_time) || '15:00',
    lodgingCheckoutTime: str(row.lodging_checkout_time) || '12:00',
    lodgingMinNights: num(row.lodging_min_nights) || 1,
    lodgingMaxNights: num(row.lodging_max_nights) || 30,
    lodgingMinNoticeDays: num(row.lodging_min_notice_days),
    lodgingHorizonDays: num(row.lodging_horizon_days) || 180,
    lodgingCancelNoticeHours: num(row.lodging_cancel_notice_hours),
    lodgingDepositType: row.lodging_deposit_type === 'porcentaje'
      || row.lodging_deposit_type === 'monto'
      ? row.lodging_deposit_type : 'ninguno',
    lodgingDepositValue: num(row.lodging_deposit_value),
    eventsEnabled: row.events_enabled === true,
    acceptsOnlineEvents: row.accepts_online_events === true,
    eventMinNoticeHours: num(row.event_min_notice_hours),
    eventHorizonDays: num(row.event_horizon_days) || 180,
    eventCancelNoticeHours: num(row.event_cancel_notice_hours),
  };
}

export function mapMarketProduct(row: Row): MarketProduct {
  return {
    id: str(row.id),
    storeId: str(row.store_id),
    categoryId: strOrNull(row.category_id),
    name: str(row.name),
    description: str(row.description),
    kind: str(row.kind) || 'producto',
    price: num(row.price),
    unit: str(row.unit) || 'pieza',
    imageUrl: strOrNull(row.image_url),
    // Vista anterior a la migración 010 no traía la columna: disponible.
    available: row.is_available !== false,
    variants: [],
    extras: [],
    featured: row.is_featured === true,
  };
}

export function mapMarketExtra(row: Row): MarketExtra {
  return {
    id: str(row.id),
    productId: str(row.product_id),
    storeId: str(row.store_id),
    name: str(row.name),
    price: num(row.price),
    available: row.is_available !== false,
    sortOrder: num(row.sort_order),
  };
}

/** Pega los extras públicos a su grupo (ordenados). */
export function attachExtras(
  products: MarketProduct[], extras: MarketExtra[],
): MarketProduct[] {
  const byProduct = new Map<string, MarketExtra[]>();
  for (const e of extras) {
    const list = byProduct.get(e.productId) ?? [];
    list.push(e);
    byProduct.set(e.productId, list);
  }
  return products.map((p) => ({
    ...p,
    extras: (byProduct.get(p.id) ?? [])
      .sort((a, b) => a.sortOrder - b.sortOrder
        || a.name.localeCompare(b.name, 'es')),
  }));
}

export interface MarketChoiceRows {
  groups: Row[]; options: Row[]; limits: Row[];
}

/** Pega grupos de elección públicos a su producto (ordenados). */
export function attachChoiceGroups(
  products: MarketProduct[], rows: MarketChoiceRows,
): MarketProduct[] {
  const limitsByGroup = new Map<string, Record<string, number>>();
  for (const row of rows.limits) {
    const groupId = str(row.group_id);
    const variantId = str(row.variant_id);
    if (!groupId || !variantId) continue;
    const current = limitsByGroup.get(groupId) ?? {};
    current[variantId] = num(row.max_selections);
    limitsByGroup.set(groupId, current);
  }
  const optionsByGroup = new Map<string, ProductChoiceGroup['options']>();
  for (const row of rows.options) {
    const groupId = str(row.group_id);
    const list = optionsByGroup.get(groupId) ?? [];
    list.push({
      id: str(row.id), tenantId: str(row.store_id),
      productId: str(row.product_id), groupId,
      name: str(row.name), price: num(row.price),
      available: row.is_available !== false, active: true,
      sortOrder: num(row.sort_order),
    });
    optionsByGroup.set(groupId, list);
  }
  const groupsByProduct = new Map<string, ProductChoiceGroup[]>();
  for (const row of rows.groups) {
    const group: ProductChoiceGroup = {
      id: str(row.id), tenantId: str(row.store_id),
      productId: str(row.product_id), name: str(row.name),
      kitchenLabel: str(row.kitchen_label),
      required: row.is_required === true,
      minSelections: num(row.min_selections),
      maxSelections: num(row.max_selections),
      variantMax: limitsByGroup.get(str(row.id)) ?? {},
      options: (optionsByGroup.get(str(row.id)) ?? [])
        .sort((a, b) => a.sortOrder - b.sortOrder
          || a.name.localeCompare(b.name, 'es')),
      active: true, sortOrder: num(row.sort_order),
    };
    const list = groupsByProduct.get(group.productId) ?? [];
    list.push(group);
    groupsByProduct.set(group.productId, list);
  }
  return products.map((product) => ({
    ...product,
    choiceGroups: (groupsByProduct.get(product.id) ?? [])
      .sort((a, b) => a.sortOrder - b.sortOrder
        || a.name.localeCompare(b.name, 'es')),
  }));
}

const emptyChoiceRows = (): MarketChoiceRows =>
  ({ groups: [], options: [], limits: [] });

export function mapMarketVariant(row: Row): MarketVariant {
  return {
    id: str(row.id),
    productId: str(row.product_id),
    storeId: str(row.store_id),
    name: str(row.name),
    price: num(row.price),
    available: row.is_available !== false,
    sortOrder: num(row.sort_order),
  };
}

/** Pega las variantes públicas a su producto (ordenadas). */
export function attachVariants(
  products: MarketProduct[], variants: MarketVariant[],
): MarketProduct[] {
  const byProduct = new Map<string, MarketVariant[]>();
  for (const v of variants) {
    const list = byProduct.get(v.productId) ?? [];
    list.push(v);
    byProduct.set(v.productId, list);
  }
  return products.map((p) => ({
    ...p,
    variants: (byProduct.get(p.id) ?? [])
      .sort((a, b) => a.sortOrder - b.sortOrder
        || a.name.localeCompare(b.name, 'es')),
  }));
}

export function mapMarketPromotion(row: Row): MarketPromotion {
  return {
    id: str(row.id),
    storeId: str(row.store_id),
    name: str(row.name),
    description: str(row.description),
    discountType: row.discount_type === 'monto' ? 'monto' : 'porcentaje',
    discountValue: num(row.discount_value),
    startsAt: strOrNull(row.starts_at),
    endsAt: strOrNull(row.ends_at),
  };
}

// Lectura real (anon, sin login) --------------------------------------------

function requireClient() {
  if (!supabase) throw new Error('Supabase no está configurado en este entorno.');
  return supabase;
}

/**
 * Sin conexión ninguna solicitud se finge enviada (Bloque H): se bloquea
 * antes de la red y el carrito/datos se conservan para reintentar.
 */
export function assertOnlineForSubmit(): void {
  const error = offlineSubmitError(
    typeof navigator === 'undefined' ? true : navigator.onLine);
  if (error) throw new Error(error);
}

/**
 * Resuelve referencias storage://… a URLs firmadas para mostrar. Es solo
 * presentación: estos objetos nunca se guardan de vuelta en la base.
 */
async function resolveStoreImages(
  stores: MarketStore[],
): Promise<MarketStore[]> {
  const resolved = await resolveImageValues(
    stores.flatMap((s) => [s.coverImageUrl, s.logoImageUrl]));
  return stores.map((store) => ({
    ...store,
    coverImageUrl: store.coverImageUrl
      ? resolved.get(store.coverImageUrl) ?? null : null,
    logoImageUrl: store.logoImageUrl
      ? resolved.get(store.logoImageUrl) ?? null : null,
  }));
}

async function resolveProductImages(
  products: MarketProduct[],
): Promise<MarketProduct[]> {
  const resolved = await resolveImageValues(
    products.map((p) => p.imageUrl));
  return products.map((product) => ({
    ...product,
    imageUrl: product.imageUrl
      ? resolved.get(product.imageUrl) ?? null : null,
  }));
}

async function resolveCategoryImages(
  categories: MarketCategory[],
): Promise<MarketCategory[]> {
  const resolved = await resolveImageValues(
    categories.map((c) => c.imageUrl));
  return categories.map((category) => ({
    ...category,
    imageUrl: category.imageUrl
      ? resolved.get(category.imageUrl) ?? null : null,
  }));
}

/**
 * Junta páginas hasta agotar: PostgREST corta en 1000 filas por respuesta
 * SIN avisar, así que una consulta sin paginar desaparece productos en
 * silencio cuando la plataforma crece. Aquí se pide página por página
 * (solo hay peticiones extra si de verdad hay más de una página).
 */
export async function collectPages<T>(
  fetchPage: (from: number, to: number) => Promise<T[]>,
  pageSize = 1000,
): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const page = await fetchPage(from, from + pageSize - 1);
    all.push(...page);
    if (page.length < pageSize) return all;
  }
}

interface ViewQueryResult { data: Row[] | null; error: unknown }

/**
 * Lee una vista pública completa (paginada), opcionalmente acotada a
 * ciertas tiendas. Devuelve el error en vez de lanzarlo para conservar el
 * comportamiento «sin migración X, esa parte llega vacía».
 */
async function fetchViewRows(
  view: string,
  options: { storeIds?: string[]; orderBy?: string[] } = {},
): Promise<{ rows: Row[]; error: unknown }> {
  const client = requireClient();
  if (options.storeIds && options.storeIds.length === 0) {
    return { rows: [], error: null };
  }
  let firstError: unknown = null;
  const rows = await collectPages<Row>(async (from, to) => {
    let query = client.from(view).select('*');
    if (options.storeIds) query = query.in('store_id', options.storeIds);
    for (const column of options.orderBy ?? []) {
      query = query.order(column);
    }
    const result = await query.range(from, to) as unknown as ViewQueryResult;
    if (result.error) {
      firstError = result.error;
      return [];
    }
    return result.data ?? [];
  });
  return { rows, error: firstError };
}

/**
 * Tiendas públicas sin resolver fotos todavía (paginado: PostgREST corta
 * en 1000 filas sin avisar). Separado de fetchMarketStores para que la
 * primera pantalla firme las fotos EN PARALELO con el catálogo en vez de
 * esperar una oleada extra antes de pedirlo (datos móviles, 30-dic-2026).
 */
export async function fetchMarketStoresRaw(): Promise<MarketStore[]> {
  const client = requireClient();
  const rows = await collectPages<Row>(async (from, to) => {
    const { data, error } = await client
      .from('marketplace_stores')
      .select('*')
      .order('is_open', { ascending: false })
      .order('name')
      .order('slug')
      .range(from, to);
    if (error) throw error;
    return (data ?? []) as Row[];
  });
  return rows.map((row) => mapMarketStore(row));
}

export async function fetchMarketStores(): Promise<MarketStore[]> {
  return resolveStoreImages(await fetchMarketStoresRaw());
}


export interface MarketStorePromotion extends MarketPromotion {
  storeName: string;
  storeSlug: string;
}

export interface FoodMarketplaceData {
  stores: MarketStore[];
  foodProducts: MarketFoodProduct[];
  /** Promociones reales vigentes de tiendas de comida (vacío = se oculta). */
  promotions: MarketStorePromotion[];
}

/** Pega nombre/slug de tienda a promociones vigentes de comida. */
export function storePromotions(
  stores: MarketStore[], promotions: MarketPromotion[],
  at: Date = new Date(),
): MarketStorePromotion[] {
  const byId = new Map(stores.map((s) => [s.id, s]));
  return activePromotions(promotions, at)
    .flatMap((promo) => {
      const store = byId.get(promo.storeId);
      return store && isFoodSector(store.sector)
        ? [{ ...promo, storeName: store.name, storeSlug: store.slug }]
        : [];
    });
}

/**
 * ¿El error es «la RPC get_food_home aún no existe» (migración 025 sin
 * aplicar)? Solo entonces se cae al camino de vistas: cualquier otro
 * error (red, permisos) se reporta tal cual, sin duplicar la espera
 * reintentando por otro camino en datos móviles.
 */
export function isMissingFoodHomeRpcError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const e = error as { code?: unknown; message?: unknown; status?: unknown };
  if (e.code === 'PGRST202' || e.code === '42883') return true;
  const message = typeof e.message === 'string' ? e.message.toLowerCase() : '';
  return message.includes('get_food_home')
    && (message.includes('schema cache') || message.includes('not find')
      || message.includes('does not exist') || message.includes('no existe'));
}

const rpcRows = (payload: Row, key: string): Row[] =>
  (Array.isArray(payload[key]) ? payload[key] as Row[] : []);

/**
 * Mapea la respuesta de get_food_home (migración 025) a la misma forma
 * de la primera pantalla. La RPC devuelve las MISMAS filas públicas de
 * las vistas marketplace_* (tiendas de todos los giros; catálogo solo
 * de comida, sin extras porque la primera pantalla no los pinta), así
 * que se reutilizan los mapeadores existentes y no se amplía la
 * exposición de datos. Las fotos quedan como referencia: las firma el
 * llamador en un solo lote.
 */
export function mapFoodHomeRpc(payload: unknown): FoodMarketplaceData {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('La primera pantalla llegó en un formato inesperado.');
  }
  const data = payload as Row;
  const stores = rpcRows(data, 'stores').map((row) => mapMarketStore(row));
  const products = attachChoiceGroups(attachVariants(
    rpcRows(data, 'products').map((row) => mapMarketProduct(row)),
    rpcRows(data, 'variants').map((row) => mapMarketVariant(row)),
  ), {
    groups: rpcRows(data, 'choice_groups'),
    options: rpcRows(data, 'choice_options'),
    limits: rpcRows(data, 'choice_variant_limits'),
  });
  return {
    stores,
    foodProducts: buildFoodProducts(
      stores,
      products,
      rpcRows(data, 'categories').map((row) => ({
        id: str(row.id), storeId: str(row.store_id), name: str(row.name),
        sortOrder: num(row.sort_order), imageUrl: strOrNull(row.image_url),
      })),
    ),
    promotions: storePromotions(stores,
      rpcRows(data, 'promotions').map((row) => mapMarketPromotion(row))),
  };
}

/**
 * Primera pantalla en UNA petición (migración 025): la RPC pública
 * get_food_home junta tiendas + catálogo de comida en el servidor.
 * Antes eran 9 peticiones en 2 oleadas (tiendas, luego 8 vistas en
 * paralelo); medido el 30-dic-2026 contra Supabase real con la clave
 * pública: ~16.7 KB comprimidos en total pero 0.65–0.9 s por petición
 * desde aquí, o sea el costo era la latencia por petición, no el
 * tamaño. Si la migración aún no está aplicada, se cae al camino de
 * vistas de siempre (una petición fallida extra, solo hasta aplicarla)
 * y la pantalla no se rompe. Sin caché de datos: siempre red.
 */
export async function fetchFoodMarketplace(): Promise<FoodMarketplaceData> {
  const client = requireClient();
  const { data, error } = await client.rpc('get_food_home');
  if (error) {
    if (isMissingFoodHomeRpcError(error)) {
      return fetchFoodMarketplaceViews();
    }
    throw error;
  }
  const home = mapFoodHomeRpc(data);
  // Firmar fotos de tiendas y productos en UN solo lote (antes podían
  // ser dos peticiones); sin referencias storage:// no hay petición.
  const resolved = await resolveImageValues([
    ...home.stores.flatMap((s) => [s.coverImageUrl, s.logoImageUrl]),
    ...home.foodProducts.map((item) => item.product.imageUrl),
  ]);
  const stores = home.stores.map((store) => ({
    ...store,
    coverImageUrl: store.coverImageUrl
      ? resolved.get(store.coverImageUrl) ?? null : null,
    logoImageUrl: store.logoImageUrl
      ? resolved.get(store.logoImageUrl) ?? null : null,
  }));
  const storeById = new Map(stores.map((s) => [s.id, s]));
  return {
    stores,
    foodProducts: home.foodProducts.map((item) => ({
      ...item,
      store: storeById.get(item.store.id) ?? item.store,
      product: {
        ...item.product,
        imageUrl: item.product.imageUrl
          ? resolved.get(item.product.imageUrl) ?? null : null,
      },
    })),
    promotions: home.promotions,
  };
}

/**
 * Camino anterior por vistas (respaldo honesto mientras la migración
 * 025 no esté aplicada): tiendas públicas + catálogo de comida entre
 * tiendas, solo columnas públicas de las vistas marketplace_*.
 */
async function fetchFoodMarketplaceViews(): Promise<FoodMarketplaceData> {
  // Primero las tiendas (consulta chica) y después SOLO el catálogo de las
  // de comida: en datos móviles no se descarga el catálogo de todos los
  // giros para mostrar la primera pantalla (las tiendas de todos los
  // giros ya vienen aquí para «Negocios de tu comunidad», sin duplicar).
  // Todo paginado (sin corte silencioso en 1000 filas). Dos oleadas en
  // total: tiendas, y luego catálogo + firma de fotos en paralelo
  // (antes firmar fotos de tiendas y de productos eran dos esperas
  // secuenciales extra). Sin caché de datos: siempre red, nunca datos
  // viejos presentados como actuales.
  const storesRaw = await fetchMarketStoresRaw();
  const foodStoreIds = storesRaw
    .filter((store) => isFoodSector(store.sector))
    .map((store) => store.id);
  const productsPromise = fetchViewRows(
    'marketplace_products', { storeIds: foodStoreIds, orderBy: ['name'] });
  // Firmar fotos de productos en cuanto llegan los productos, sin
  // esperar a que terminen las demás consultas del catálogo.
  const productImagesPromise = productsPromise.then(({ rows }) =>
    resolveImageValues(rows.map((row) => strOrNull(row.image_url))));
  const [stores, products, categories, variants, extras,
    choiceGroups, choiceOptions, choiceLimits, promotions,
    productImages] = await Promise.all([
    resolveStoreImages(storesRaw),
    productsPromise,
    fetchViewRows('marketplace_categories', { storeIds: foodStoreIds, orderBy: ['sort_order', 'name'] }),
    fetchViewRows('marketplace_product_variants', { storeIds: foodStoreIds, orderBy: ['sort_order'] }),
    fetchViewRows('marketplace_product_extras', { storeIds: foodStoreIds, orderBy: ['sort_order'] }),
    fetchViewRows('marketplace_product_choice_groups', { storeIds: foodStoreIds, orderBy: ['sort_order'] }),
    fetchViewRows('marketplace_product_choice_options', { storeIds: foodStoreIds, orderBy: ['sort_order'] }),
    fetchViewRows('marketplace_product_choice_variant_limits', { storeIds: foodStoreIds }),
    fetchViewRows('marketplace_promotions', { storeIds: foodStoreIds, orderBy: ['name'] }),
    productImagesPromise,
  ]);
  if (products.error) throw products.error;
  if (categories.error) throw categories.error;
  // Sin la migración 010 la vista de variantes aún no existe: se muestra el
  // catálogo sin variantes (nada se inventa) hasta que el servidor la tenga.
  const marketVariants = variants.error
    ? []
    : variants.rows.map((row) => mapMarketVariant(row as Row));
  // Sin la migración 012 la vista de extras aún no existe: sin extras.
  const marketExtras = extras.error
    ? []
    : extras.rows.map((row) => mapMarketExtra(row as Row));
  // Sin la migración 013 las vistas de elecciones aún no existen.
  const marketChoices: MarketChoiceRows = choiceGroups.error
      || choiceOptions.error || choiceLimits.error
    ? emptyChoiceRows()
    : {
      groups: choiceGroups.rows,
      options: choiceOptions.rows,
      limits: choiceLimits.rows,
    };
  const marketProducts = attachChoiceGroups(attachExtras(attachVariants(
    products.rows.map((row) => mapMarketProduct(row as Row)),
    marketVariants), marketExtras), marketChoices)
    .map((product) => ({
      ...product,
      imageUrl: product.imageUrl
        ? productImages.get(product.imageUrl) ?? null : null,
    }));
  return {
    stores,
    foodProducts: buildFoodProducts(
      stores,
      marketProducts,
      categories.rows.map((row) => {
        const r = row as Row;
        return { id: str(r.id), storeId: str(r.store_id), name: str(r.name), sortOrder: num(r.sort_order), imageUrl: strOrNull(r.image_url) };
      }),
    ),
    // Promociones reales vigentes; sin vista o sin promos, carrusel oculto.
    promotions: promotions.error
      ? []
      : storePromotions(stores,
        promotions.rows.map((row) => mapMarketPromotion(row as Row))),
  };
}

/**
 * Búsqueda entre establecimientos (Bloque H): productos de todos los
 * giros + servicios de agenda + unidades de alojamiento + eventos, solo
 * vistas públicas. Si falta una migración (019/020) esa parte llega
 * vacía y el resto sigue; nunca se inventan resultados.
 */
export async function fetchMarketSearchItems(
  stores?: MarketStore[],
): Promise<MarketSearchItem[]> {
  const [storeRows, products, categories, variants,
    services, lodgingUnits, events] = await Promise.all([
    stores ? Promise.resolve(stores) : fetchMarketStores(),
    fetchViewRows('marketplace_products', { orderBy: ['name'] }),
    fetchViewRows('marketplace_categories', { orderBy: ['name'] }),
    fetchViewRows('marketplace_product_variants', { orderBy: ['sort_order'] }),
    fetchViewRows('marketplace_appointment_services', { orderBy: ['name'] }),
    fetchViewRows('marketplace_lodging_units', { orderBy: ['name'] }),
    fetchViewRows('marketplace_events', { orderBy: ['name'] }),
  ]);
  if (products.error) throw products.error;
  if (categories.error) throw categories.error;
  const marketProducts = attachVariants(
    products.rows.map((row) => mapMarketProduct(row as Row)),
    variants.error
      ? [] : variants.rows.map((row) => mapMarketVariant(row as Row)));
  return buildMarketSearchItems({
    stores: storeRows,
    products: marketProducts,
    categories: categories.rows.map((row) => {
      const r = row as Row;
      return {
        id: str(r.id), storeId: str(r.store_id), name: str(r.name),
        sortOrder: num(r.sort_order), imageUrl: strOrNull(r.image_url),
      };
    }),
    services: services.error ? [] : mapMarketAgenda({
      services: services.rows, professionals: [],
    }).services,
    lodgingUnits: lodgingUnits.error
      ? [] : mapMarketLodging(lodgingUnits.rows).units,
    events: events.error ? [] : mapMarketEvents({
      events: events.rows, sessions: [],
      ticketTypes: [], sessionTickets: [],
    }).events,
  });
}

export async function fetchMarketCatalog(slug: string): Promise<MarketCatalog | null> {
  const client = requireClient();
  const { data: storeRows, error: storeError } = await client
    .from('marketplace_stores')
    .select('*')
    .eq('slug', slug)
    .limit(1);
  if (storeError) throw storeError;
  if (!storeRows?.length) return null;
  const store = mapMarketStore(storeRows[0] as Row);

  const [branches, categories, products, promotions, variants, extras,
    choiceGroups, choiceOptions, choiceLimits,
    agendaServices, agendaProfessionals,
    lodgingUnits, marketEvents, eventSessions, eventTicketTypes,
    eventSessionTickets] = await Promise.all([
    client.from('marketplace_branches').select('*').eq('store_id', store.id).order('name'),
    client.from('marketplace_categories').select('*').eq('store_id', store.id)
      .order('sort_order').order('name'),
    client.from('marketplace_products').select('*').eq('store_id', store.id).order('name'),
    client.from('marketplace_promotions').select('*').eq('store_id', store.id).order('name'),
    client.from('marketplace_product_variants').select('*')
      .eq('store_id', store.id).order('sort_order'),
    client.from('marketplace_product_extras').select('*')
      .eq('store_id', store.id).order('sort_order'),
    client.from('marketplace_product_choice_groups').select('*')
      .eq('store_id', store.id).order('sort_order'),
    client.from('marketplace_product_choice_options').select('*')
      .eq('store_id', store.id).order('sort_order'),
    client.from('marketplace_product_choice_variant_limits').select('*')
      .eq('store_id', store.id),
    // Agenda (019): si falta la migración, available=false y se avisa.
    client.from('marketplace_appointment_services').select('*')
      .eq('store_id', store.id).order('sort_order').order('name'),
    client.from('marketplace_appointment_professionals').select('*')
      .eq('store_id', store.id).order('sort_order').order('name'),
    // Alojamiento/eventos (020): si falta, available=false y se avisa.
    client.from('marketplace_lodging_units').select('*')
      .eq('store_id', store.id).order('sort_order').order('name'),
    client.from('marketplace_events').select('*')
      .eq('store_id', store.id).order('sort_order').order('name'),
    client.from('marketplace_event_sessions').select('*')
      .eq('store_id', store.id).order('starts_at'),
    client.from('marketplace_event_ticket_types').select('*')
      .eq('store_id', store.id).order('sort_order').order('name'),
    client.from('marketplace_event_session_tickets').select('*')
      .eq('store_id', store.id),
  ]);
  for (const result of [branches, categories, products, promotions]) {
    if (result.error) throw result.error;
  }
  // Variantes: si la migración 010 aún no está aplicada, catálogo sin ellas.
  const marketVariants = variants.error
    ? []
    : (variants.data ?? []).map((row) => mapMarketVariant(row as Row));
  const marketExtras = extras.error
    ? []
    : (extras.data ?? []).map((row) => mapMarketExtra(row as Row));
  const marketChoices: MarketChoiceRows = choiceGroups.error
      || choiceOptions.error || choiceLimits.error
    ? emptyChoiceRows()
    : {
      groups: (choiceGroups.data ?? []) as Row[],
      options: (choiceOptions.data ?? []) as Row[],
      limits: (choiceLimits.data ?? []) as Row[],
    };
  const [resolvedStore] = await resolveStoreImages([store]);
  const marketCategories = await resolveCategoryImages(
    (categories.data ?? []).map((row) => {
      const r = row as Row;
      return { id: str(r.id), storeId: str(r.store_id), name: str(r.name), sortOrder: num(r.sort_order), imageUrl: strOrNull(r.image_url) };
    }));
  const marketProducts = await resolveProductImages(
    attachChoiceGroups(attachExtras(attachVariants(
      (products.data ?? []).map((row) => mapMarketProduct(row as Row)),
      marketVariants), marketExtras), marketChoices));
  return {
    store: resolvedStore,
    branches: (branches.data ?? []).map((row) => {
      const r = row as Row;
      return { id: str(r.id), storeId: str(r.store_id), name: str(r.name), address: strOrNull(r.address) };
    }),
    categories: marketCategories,
    products: dedupeMarketProducts(marketProducts, marketCategories),
    promotions: (promotions.data ?? []).map((row) => mapMarketPromotion(row as Row)),
    agenda: await resolveAgendaImages(
      mapMarketAgenda(
        agendaServices.error || agendaProfessionals.error
          ? null
          : {
            services: (agendaServices.data ?? []) as Row[],
            professionals: (agendaProfessionals.data ?? []) as Row[],
          })),
    lodging: await resolveLodgingImages(
      mapMarketLodging(lodgingUnits.error
        ? null : (lodgingUnits.data ?? []) as Row[])),
    events: await resolveEventImages(
      mapMarketEvents(
        marketEvents.error || eventSessions.error
          || eventTicketTypes.error || eventSessionTickets.error
          ? null
          : {
            events: (marketEvents.data ?? []) as Row[],
            sessions: (eventSessions.data ?? []) as Row[],
            ticketTypes: (eventTicketTypes.data ?? []) as Row[],
            sessionTickets: (eventSessionTickets.data ?? []) as Row[],
          })),
  };
}


/** Envía la solicitud real (RPC create_public_request, anon sin login). */
export async function submitPublicRequest(input: {
  storeSlug: string;
  customerName: string;
  customerPhone: string;
  paymentMethod: PublicPaymentMethod;
  cart: CartLine[];
  idempotencyKey: string;
  fulfillmentType: FulfillmentType;
  deliveryAddress?: string;
  deliveryReferences?: string;
  tableLabel?: string;
}): Promise<PublicRequestResult> {
  assertOnlineForSubmit();
  const { data, error } = await requireClient()
    .rpc('create_public_request', buildPublicRequestPayload(input));
  if (error) throw error;
  return mapPublicRequestResult((data ?? {}) as Row);
}

/** Seguimiento por código; null si el código no existe. */
export async function fetchPublicRequestStatus(
  trackingCode: string,
): Promise<PublicRequestStatus | null> {
  const { data, error } = await requireClient()
    .rpc('get_public_request_status', { p_tracking_code: trackingCode.trim() });
  if (error) throw error;
  return data ? mapPublicRequestStatus(data as Row) : null;
}

/** Cancelación del cliente por código; la RPC solo permite en solicitada. */
export async function cancelPublicRequest(
  trackingCode: string, reason = '',
): Promise<{ folio: string; status: string }> {
  const { data, error } = await requireClient()
    .rpc('cancel_public_request', {
      p_tracking_code: trackingCode.trim(),
      p_reason: reason.trim(),
    });
  if (error) throw error;
  const row = (data ?? {}) as Row;
  return { folio: str(row.folio), status: str(row.status) || 'cancelada' };
}

// Datos de demostración (solo sin Supabase; siempre etiquetados) -------------

export const DEMO_MARKET_STORES: MarketStore[] = [
  {
    id: 'demo-panorama', slug: 'panorama-cafe-demo', name: 'Panorama Café (ejemplo)',
    accentColor: null, sector: 'cafeteria', municipality: 'San Agustín Loxicha',
    locality: null, state: 'Oaxaca',
    description: 'Café de especialidad y antojitos. Tienda de ejemplo para probar el marketplace.',
    schedule: 'Lun a sáb, 8:00 a 20:00', isOpen: true,
    acceptsPublicRequests: true,
    paymentMethods: ['efectivo', 'tarjeta', 'transferencia'],
    offersDelivery: true, deliveryFee: 25, deliveryMinimum: 80,
    deliveryZones: 'San Agustín Loxicha centro (ejemplo)', offersPickup: true,
    offersDineIn: true, prepTimeMinutes: 20,
    contactPhone: '9510000000', contactWhatsapp: '9510000000',
    coverImageUrl: null, logoImageUrl: null,
  },
  {
    id: 'demo-papeleria', slug: 'papeleria-ejemplo', name: 'Papelería La Esquina (ejemplo)',
    accentColor: null, sector: 'papeleria', municipality: 'San Agustín Loxicha',
    locality: null, state: 'Oaxaca',
    description: 'Útiles escolares, copias e impresiones. Tienda de ejemplo.',
    schedule: 'Lun a vie, 9:00 a 18:00', isOpen: true,
    acceptsPublicRequests: true, paymentMethods: ['efectivo', 'transferencia'],
    offersDelivery: false, deliveryFee: 0, deliveryMinimum: 0,
    deliveryZones: '', offersPickup: true, offersDineIn: false,
    prepTimeMinutes: null, contactPhone: null, contactWhatsapp: null,
    coverImageUrl: null, logoImageUrl: null,
  },
  {
    id: 'demo-abarrotes', slug: 'abarrotes-ejemplo', name: 'Abarrotes Doña Mary (ejemplo)',
    accentColor: null, sector: 'abarrotes', municipality: 'San Bartolomé Loxicha',
    locality: null, state: 'Oaxaca',
    description: 'Despensa y productos de la región. Tienda de ejemplo.',
    schedule: 'Todos los días, 7:00 a 21:00', isOpen: false,
    acceptsPublicRequests: true, paymentMethods: ['efectivo'],
    offersDelivery: false, deliveryFee: 0, deliveryMinimum: 0,
    deliveryZones: '', offersPickup: true, offersDineIn: false,
    prepTimeMinutes: null, contactPhone: null, contactWhatsapp: null,
    coverImageUrl: null, logoImageUrl: null,
  },
  {
    id: 'demo-dental', slug: 'dental-ejemplo', name: 'Consultorio Dental (ejemplo)',
    accentColor: null, sector: 'consultorio', municipality: 'San Agustín Loxicha',
    locality: null, state: 'Oaxaca',
    description: 'Consultorio de ejemplo para probar la búsqueda de dentista.',
    schedule: 'Lun a sáb, 9:00 a 18:00', isOpen: true,
    acceptsPublicRequests: false, paymentMethods: ['efectivo'],
    offersDelivery: false, deliveryFee: 0, deliveryMinimum: 0,
    deliveryZones: '', offersPickup: false, offersDineIn: false,
    prepTimeMinutes: null, contactPhone: null, contactWhatsapp: null,
    coverImageUrl: null, logoImageUrl: null,
  },
  {
    // Bloque E: barbería de DEMOSTRACIÓN con agenda en línea de ejemplo.
    id: 'demo-barberia', slug: 'barberia-ejemplo',
    name: 'Barbería Ejemplo (ejemplo)',
    accentColor: null, sector: 'barberia',
    municipality: 'San Agustín Loxicha', locality: null, state: 'Oaxaca',
    description: 'Barbería de ejemplo para probar «Agendar cita». Nada es real.',
    schedule: 'Lun a sáb, 9:00 a 19:00 (ejemplo)', isOpen: true,
    acceptsPublicRequests: false,
    paymentMethods: ['efectivo', 'tarjeta', 'transferencia'],
    offersDelivery: false, deliveryFee: 0, deliveryMinimum: 0,
    deliveryZones: '', offersPickup: false, offersDineIn: false,
    prepTimeMinutes: null,
    contactPhone: '9510000000', contactWhatsapp: '9510000000',
    coverImageUrl: null, logoImageUrl: null,
    agendaEnabled: true, acceptsOnlineAppointments: true,
    agendaMinNoticeMinutes: 60, agendaHorizonDays: 30,
    agendaCancelNoticeMinutes: 120,
  },
  {
    // Bloque F: cabañas y eventos de DEMOSTRACIÓN («Reservar» y
    // «Comprar boletos» de ejemplo; nada es real ni se guarda).
    id: 'demo-hotel', slug: 'hotel-ejemplo',
    name: 'Cabañas y Eventos Ejemplo (ejemplo)',
    accentColor: null, sector: 'cabanas',
    municipality: 'San Agustín Loxicha', locality: null, state: 'Oaxaca',
    description: 'Cabañas y evento de ejemplo para probar «Reservar» y «Comprar boletos». Nada es real.',
    schedule: 'Recepción todos los días (ejemplo)', isOpen: true,
    acceptsPublicRequests: false,
    paymentMethods: ['efectivo', 'tarjeta', 'transferencia'],
    offersDelivery: false, deliveryFee: 0, deliveryMinimum: 0,
    deliveryZones: '', offersPickup: false, offersDineIn: false,
    prepTimeMinutes: null,
    contactPhone: '9510000000', contactWhatsapp: '9510000000',
    coverImageUrl: null, logoImageUrl: null,
    lodgingEnabled: true, acceptsOnlineLodging: true,
    lodgingCheckinTime: '15:00', lodgingCheckoutTime: '12:00',
    lodgingMinNights: 1, lodgingMaxNights: 30, lodgingMinNoticeDays: 0,
    lodgingHorizonDays: 180, lodgingCancelNoticeHours: 48,
    lodgingDepositType: 'porcentaje', lodgingDepositValue: 30,
    eventsEnabled: true, acceptsOnlineEvents: true,
    eventMinNoticeHours: 0, eventHorizonDays: 180,
    eventCancelNoticeHours: 24,
  },
];

const DEMO_FOOD_CATEGORIES: MarketCategory[] = [
  { id: 'demo-panorama-cat-bebidas', storeId: 'demo-panorama', name: 'Bebidas', sortOrder: 0, imageUrl: null },
  { id: 'demo-panorama-cat-antojitos', storeId: 'demo-panorama', name: 'Antojitos', sortOrder: 1, imageUrl: null },
];

// Demo etiquetada de grupos de elección (ejemplo, no menú real cargado):
// alitas con salsas según tamaño y malteadas por sabor.
const DEMO_SALSAS = [
  'natural', 'BBQ original', 'BBQ miel', 'BBQ chipotle', 'BBQ picante',
  'Buffalo clásica', 'Buffalo red', 'BBQ habanero', 'Valentina clásica',
  'salsa brava', 'mango habanero dulce', 'extrapicante',
  'tamarindo habanero', 'mango habanero infierno', 'habanero',
];
const demoChoiceOptions = (
  productId: string, groupId: string,
  options: { name: string; price?: number }[],
): ProductChoiceGroup['options'] => options.map((option, i) => ({
  id: `${groupId}-op-${i}`, tenantId: 'demo-panorama', productId, groupId,
  name: option.name, price: option.price ?? 0,
  available: true, active: true, sortOrder: i,
}));

const DEMO_FOOD_PRODUCTS: MarketProduct[] = [
  {
    id: 'demo-panorama-cafe-americano', storeId: 'demo-panorama',
    categoryId: 'demo-panorama-cat-bebidas', name: 'Café americano (ejemplo)',
    description: 'Producto de demostración, no es el menú real.',
    kind: 'producto', price: 35, unit: 'pieza', imageUrl: null,
    available: true,
    featured: true, variants: [], extras: [],
  },
  {
    id: 'demo-panorama-chocolate', storeId: 'demo-panorama',
    categoryId: 'demo-panorama-cat-bebidas', name: 'Chocolate caliente (ejemplo)',
    description: 'Producto de demostración, no es el menú real.',
    kind: 'producto', price: 45, unit: 'pieza', imageUrl: null,
    available: true,
    featured: false, variants: [], extras: [],
  },
  {
    id: 'demo-panorama-tlayuda', storeId: 'demo-panorama',
    categoryId: 'demo-panorama-cat-antojitos', name: 'Tlayuda (ejemplo)',
    description: 'Producto de demostración, no es el menú real.',
    kind: 'producto', price: 80, unit: 'pieza', imageUrl: null,
    available: true,
    featured: true, variants: [], extras: [],
  },
  {
    id: 'demo-panorama-alitas', storeId: 'demo-panorama',
    categoryId: 'demo-panorama-cat-antojitos', name: 'Alitas (ejemplo)',
    description: 'Ejemplo: 5 piezas llevan 1 salsa; 7 y 10 piezas, hasta 2. No es el menú real.',
    kind: 'producto', price: 100, unit: 'orden', imageUrl: null,
    available: true,
    featured: true,
    variants: [
      { id: 'demo-alitas-5', productId: 'demo-panorama-alitas', storeId: 'demo-panorama', name: '5 piezas', price: 100, available: true, sortOrder: 0 },
      { id: 'demo-alitas-7', productId: 'demo-panorama-alitas', storeId: 'demo-panorama', name: '7 piezas', price: 125, available: true, sortOrder: 1 },
      { id: 'demo-alitas-10', productId: 'demo-panorama-alitas', storeId: 'demo-panorama', name: '10 piezas', price: 175, available: true, sortOrder: 2 },
    ],
    extras: [],
    choiceGroups: [{
      id: 'demo-alitas-salsas', tenantId: 'demo-panorama',
      productId: 'demo-panorama-alitas', name: 'Elige tu salsa',
      kitchenLabel: 'Salsas', required: true,
      minSelections: 1, maxSelections: 2,
      variantMax: {
        'demo-alitas-5': 1, 'demo-alitas-7': 2, 'demo-alitas-10': 2,
      },
      options: demoChoiceOptions(
        'demo-panorama-alitas', 'demo-alitas-salsas',
        DEMO_SALSAS.map((name) => ({ name }))),
      active: true, sortOrder: 0,
    }],
  },
  {
    id: 'demo-panorama-malteadas', storeId: 'demo-panorama',
    categoryId: 'demo-panorama-cat-bebidas', name: 'Malteadas (ejemplo)',
    description: 'Ejemplo: elige tu sabor, mismo precio. No es el menú real.',
    kind: 'producto', price: 40, unit: 'pieza', imageUrl: null,
    available: true,
    featured: false, variants: [], extras: [],
    choiceGroups: [{
      id: 'demo-malteadas-sabor', tenantId: 'demo-panorama',
      productId: 'demo-panorama-malteadas', name: 'Elige tu sabor',
      kitchenLabel: '', required: true,
      minSelections: 1, maxSelections: 1, variantMax: {},
      options: demoChoiceOptions(
        'demo-panorama-malteadas', 'demo-malteadas-sabor', [
          { name: 'fresa' }, { name: 'vainilla' }, { name: 'galleta' },
          { name: 'napolitano' }, { name: 'chocolate' },
          { name: 'Gansito', price: 15 }, { name: 'Ferrero', price: 15 },
        ]),
      active: true, sortOrder: 0,
    }],
  },
  {
    id: 'demo-panorama-tortas', storeId: 'demo-panorama',
    categoryId: 'demo-panorama-cat-antojitos', name: 'Tortas (ejemplo)',
    description: 'Grupo de ejemplo: elige opción, extras y cantidad. No es el menú real.',
    kind: 'producto', price: 40, unit: 'pieza', imageUrl: null,
    available: true,
    featured: false,
    variants: [
      { id: 'demo-torta-jamon', productId: 'demo-panorama-tortas', storeId: 'demo-panorama', name: 'jamón', price: 40, available: true, sortOrder: 0 },
      { id: 'demo-torta-jamon-quesillo', productId: 'demo-panorama-tortas', storeId: 'demo-panorama', name: 'jamón con quesillo', price: 45, available: true, sortOrder: 1 },
      { id: 'demo-torta-quesillo', productId: 'demo-panorama-tortas', storeId: 'demo-panorama', name: 'quesillo', price: 50, available: true, sortOrder: 2 },
      { id: 'demo-torta-chorizo', productId: 'demo-panorama-tortas', storeId: 'demo-panorama', name: 'chorizo', price: 50, available: true, sortOrder: 3 },
      { id: 'demo-torta-choriqueso', productId: 'demo-panorama-tortas', storeId: 'demo-panorama', name: 'choriqueso', price: 55, available: true, sortOrder: 4 },
      { id: 'demo-torta-tasajo', productId: 'demo-panorama-tortas', storeId: 'demo-panorama', name: 'tasajo', price: 50, available: true, sortOrder: 5 },
      { id: 'demo-torta-tasajo-quesillo', productId: 'demo-panorama-tortas', storeId: 'demo-panorama', name: 'tasajo con quesillo', price: 55, available: true, sortOrder: 6 },
    ],
    extras: [
      { id: 'demo-torta-x-chorizo', productId: 'demo-panorama-tortas', storeId: 'demo-panorama', name: 'chorizo extra', price: 15, available: true, sortOrder: 0 },
      { id: 'demo-torta-x-queso', productId: 'demo-panorama-tortas', storeId: 'demo-panorama', name: 'queso extra', price: 10, available: true, sortOrder: 1 },
    ],
  },
  {
    id: 'demo-panorama-agotado', storeId: 'demo-panorama',
    categoryId: 'demo-panorama-cat-antojitos', name: 'Pan dulce (ejemplo)',
    description: 'Ejemplo de producto no disponible: se ve atenuado.',
    kind: 'producto', price: 25, unit: 'pieza', imageUrl: null,
    available: false,
    featured: false, variants: [], extras: [],
  },
];

const DEMO_PROMOTIONS: MarketPromotion[] = [{
  id: 'demo-promo-panorama', storeId: 'demo-panorama',
  name: 'Promoción de ejemplo',
  description: 'Así se verá una promoción real vigente. Datos de demostración.',
  discountType: 'porcentaje', discountValue: 10,
  startsAt: null, endsAt: null,
}];

/** Primera pantalla en demo: comida de ejemplo, siempre etiquetada. */
export function demoFoodMarketplace(): FoodMarketplaceData {
  return {
    stores: DEMO_MARKET_STORES,
    foodProducts: buildFoodProducts(
      DEMO_MARKET_STORES, DEMO_FOOD_PRODUCTS, DEMO_FOOD_CATEGORIES),
    promotions: storePromotions(DEMO_MARKET_STORES, DEMO_PROMOTIONS),
  };
}

/** Búsqueda entre establecimientos en demo (datos de ejemplo etiquetados). */
export function demoMarketSearchItems(): MarketSearchItem[] {
  const catalogs = DEMO_MARKET_STORES
    .map((store) => demoMarketCatalog(store.slug))
    .filter((catalog): catalog is MarketCatalog => !!catalog);
  return buildMarketSearchItems({
    stores: DEMO_MARKET_STORES,
    products: catalogs.flatMap((c) => c.products),
    categories: catalogs.flatMap((c) => c.categories),
    services: catalogs.flatMap((c) => c.agenda?.services ?? []),
    lodgingUnits: catalogs.flatMap((c) => c.lodging?.units ?? []),
    events: catalogs.flatMap((c) => c.events?.events ?? []),
  });
}

export function demoMarketCatalog(slug: string): MarketCatalog | null {
  const store = DEMO_MARKET_STORES.find((s) => s.slug === slug);
  if (!store) return null;
  if (store.id === 'demo-panorama') {
    return {
      store, branches: [], categories: DEMO_FOOD_CATEGORIES,
      products: DEMO_FOOD_PRODUCTS, promotions: DEMO_PROMOTIONS,
    };
  }
  if (store.id === 'demo-barberia') {
    return {
      store, branches: [], categories: [], products: [], promotions: [],
      agenda: demoMarketAgenda(),
    };
  }
  if (store.id === 'demo-hotel') {
    return {
      store, branches: [], categories: [], products: [], promotions: [],
      lodging: demoMarketLodging(),
      events: demoMarketEvents(),
    };
  }
  const categories: MarketCategory[] = [
    { id: `${store.id}-cat-1`, storeId: store.id, name: 'Destacados', sortOrder: 0, imageUrl: null },
    { id: `${store.id}-cat-2`, storeId: store.id, name: 'General', sortOrder: 1, imageUrl: null },
  ];
  const products: MarketProduct[] = [
    {
      id: `${store.id}-p1`, storeId: store.id, categoryId: categories[0].id,
      name: 'Producto de ejemplo', description: 'Así se verá un producto real con su precio.',
      kind: 'producto', price: 45, unit: 'pieza', imageUrl: null,
      available: true, featured: false, variants: [], extras: [],
    },
    {
      id: `${store.id}-p2`, storeId: store.id, categoryId: categories[1].id,
      name: 'Otro producto de ejemplo', description: 'Datos de demostración, no es una tienda real.',
      kind: 'producto', price: 30, unit: 'pieza', imageUrl: null,
      available: true, featured: false, variants: [], extras: [],
    },
  ];
  return { store, branches: [], categories, products, promotions: [] };
}

// Agenda y citas públicas (Bloque E, migración 019) --------------------------
// Solo vistas/RPC públicas curadas: servicios y profesionales publicados,
// horas libres sin datos de otros clientes, crear/consultar/cancelar la
// propia cita por código. Sin pago en línea: se cobra al atender.

export function mapMarketAgenda(
  rows: { services: Row[]; professionals: Row[] } | null,
): MarketAgenda {
  if (!rows) return { available: false, services: [], professionals: [] };
  return {
    available: true,
    services: rows.services.map((row) => ({
      id: str(row.id), storeId: str(row.store_id),
      name: str(row.name), description: str(row.description),
      durationMinutes: num(row.duration_minutes),
      price: num(row.price),
      imageUrl: strOrNull(row.image_ref),
      sortOrder: num(row.sort_order),
    })),
    professionals: rows.professionals.map((row) => ({
      id: str(row.id), storeId: str(row.store_id),
      branchId: str(row.branch_id), name: str(row.name),
      serviceIds: Array.isArray(row.service_ids)
        ? row.service_ids.filter(
          (v): v is string => typeof v === 'string')
        : [],
      sortOrder: num(row.sort_order),
    })),
  };
}

async function resolveAgendaImages(
  agenda: MarketAgenda,
): Promise<MarketAgenda> {
  const resolved = await resolveImageValues(
    agenda.services.map((s) => s.imageUrl));
  return {
    ...agenda,
    services: agenda.services.map((service) => ({
      ...service,
      imageUrl: service.imageUrl
        ? resolved.get(service.imageUrl) ?? null : null,
    })),
  };
}

export interface AppointmentSlotOption {
  /** Hora local del negocio "09:30". */
  time: string;
  startsAt: string;
  endsAt: string;
  professionalId: string;
  professionalName: string;
}

/** Horas libres reales de un día (RPC; sin nombres de otros clientes). */
export async function fetchAppointmentAvailability(input: {
  storeSlug: string; serviceId: string;
  professionalId?: string | null; dateKey: string;
}): Promise<AppointmentSlotOption[]> {
  const { data, error } = await requireClient()
    .rpc('get_public_appointment_availability', {
      p_store_slug: input.storeSlug,
      p_service_id: input.serviceId,
      p_professional_id: input.professionalId ?? null,
      p_date: input.dateKey,
    });
  if (error) throw error;
  const rows = Array.isArray(data) ? data : [];
  return rows.map((row) => {
    const r = (row ?? {}) as Row;
    return {
      time: str(r.slot_time).slice(0, 5),
      startsAt: str(r.starts_at),
      endsAt: str(r.ends_at),
      professionalId: str(r.professional_id),
      professionalName: str(r.professional_name),
    };
  }).filter((slot) => slot.time && slot.startsAt);
}

export interface PublicAppointmentResult {
  folio: string; trackingCode: string; status: string;
  paymentStatus: string; storeName: string; serviceName: string;
  professionalName: string; startsAt: string; endsAt: string;
  total: number; paymentMethod: PublicPaymentMethod | null;
  createdAt: string; idempotentReplay: boolean;
}

export function mapPublicAppointmentResult(
  row: Row,
): PublicAppointmentResult {
  return {
    folio: str(row.folio),
    trackingCode: str(row.tracking_code),
    status: str(row.status) || 'solicitada',
    paymentStatus: str(row.payment_status) || 'pendiente',
    storeName: str(row.store_name),
    serviceName: str(row.service_name),
    professionalName: str(row.professional_name),
    startsAt: str(row.starts_at),
    endsAt: str(row.ends_at),
    total: num(row.total),
    paymentMethod: isPublicPaymentMethod(row.payment_method)
      ? row.payment_method : null,
    createdAt: str(row.created_at),
    idempotentReplay: row.idempotent_replay === true,
  };
}

/** Parámetros exactos de la RPC; nunca se manda ningún precio. */
export function buildPublicAppointmentPayload(input: {
  storeSlug: string; serviceId: string;
  professionalId?: string | null; startsAt: string;
  customerName: string; customerPhone: string;
  paymentMethod: PublicPaymentMethod; note?: string;
  idempotencyKey: string;
}): Record<string, unknown> {
  return {
    p_store_slug: input.storeSlug,
    p_service_id: input.serviceId,
    p_professional_id: input.professionalId ?? null,
    p_starts_at: input.startsAt,
    p_customer_name: input.customerName.trim().replace(/\s+/g, ' '),
    p_customer_phone: normalizePhone10(input.customerPhone),
    p_payment_method: input.paymentMethod,
    p_note: (input.note ?? '').trim().replace(/\s+/g, ' '),
    p_idempotency_key: input.idempotencyKey,
  };
}

export async function submitPublicAppointment(input: {
  storeSlug: string; serviceId: string;
  professionalId?: string | null; startsAt: string;
  customerName: string; customerPhone: string;
  paymentMethod: PublicPaymentMethod; note?: string;
  idempotencyKey: string;
}): Promise<PublicAppointmentResult> {
  assertOnlineForSubmit();
  const { data, error } = await requireClient()
    .rpc('create_public_appointment',
      buildPublicAppointmentPayload(input));
  if (error) throw error;
  return mapPublicAppointmentResult((data ?? {}) as Row);
}

export interface PublicAppointmentStatus {
  folio: string; status: string; statusReason: string;
  paymentStatus: string; total: number;
  storeName: string; storeSlug: string;
  serviceName: string; professionalName: string;
  startsAt: string; endsAt: string; durationMinutes: number;
  paymentMethod: PublicPaymentMethod | null;
  customerNote: string;
  contactPhone: string | null; contactWhatsapp: string | null;
  cancelNoticeMinutes: number;
  createdAt: string; updatedAt: string;
}

export function mapPublicAppointmentStatus(
  row: Row,
): PublicAppointmentStatus {
  return {
    folio: str(row.folio),
    status: str(row.status),
    statusReason: str(row.status_reason),
    paymentStatus: str(row.payment_status),
    total: num(row.total),
    storeName: str(row.store_name),
    storeSlug: str(row.store_slug),
    serviceName: str(row.service_name),
    professionalName: str(row.professional_name),
    startsAt: str(row.starts_at),
    endsAt: str(row.ends_at),
    durationMinutes: num(row.duration_minutes),
    paymentMethod: isPublicPaymentMethod(row.payment_method)
      ? row.payment_method : null,
    customerNote: str(row.customer_note),
    contactPhone: strOrNull(row.contact_phone),
    contactWhatsapp: strOrNull(row.contact_whatsapp),
    cancelNoticeMinutes: num(row.cancel_notice_minutes),
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
  };
}

/** Seguimiento de la cita por código; null si el código no existe. */
export async function fetchPublicAppointmentStatus(
  trackingCode: string,
): Promise<PublicAppointmentStatus | null> {
  const { data, error } = await requireClient()
    .rpc('get_public_appointment_status', {
      p_tracking_code: trackingCode.trim(),
    });
  if (error) throw error;
  return data ? mapPublicAppointmentStatus(data as Row) : null;
}

/**
 * Cancelación del cliente por código (regla documentada): solicitada
 * siempre; aceptada solo con la anticipación configurada. La RPC impone.
 */
export async function cancelPublicAppointment(
  trackingCode: string, reason = '',
): Promise<{ folio: string; status: string }> {
  const { data, error } = await requireClient()
    .rpc('cancel_public_appointment', {
      p_tracking_code: trackingCode.trim(),
      p_reason: reason.trim(),
    });
  if (error) throw error;
  const row = (data ?? {}) as Row;
  return { folio: str(row.folio), status: str(row.status) || 'cancelada' };
}

export interface MyAppointment {
  folio: string; trackingCode: string; status: string;
  paymentStatus: string; total: number;
  storeName: string; storeSlug: string;
  serviceName: string; professionalName: string;
  startsAt: string; endsAt: string; createdAt: string;
}

/** Citas enviadas con sesión de cliente (historial propio, 019). */
export async function listMyAppointments(): Promise<MyAppointment[]> {
  const { data, error } = await requireClient()
    .rpc('list_my_appointments');
  if (error) throw error;
  const rows = Array.isArray(data) ? data : [];
  return rows.map((row) => {
    const r = (row ?? {}) as Row;
    return {
      folio: str(r.folio),
      trackingCode: str(r.tracking_code),
      status: str(r.status),
      paymentStatus: str(r.payment_status),
      total: num(r.total),
      storeName: str(r.store_name),
      storeSlug: str(r.store_slug),
      serviceName: str(r.service_name),
      professionalName: str(r.professional_name),
      startsAt: str(r.starts_at),
      endsAt: str(r.ends_at),
      createdAt: str(r.created_at),
    };
  });
}

/** Agenda de la barbería DEMO (etiquetada; no guarda nada real). */
export function demoMarketAgenda(): MarketAgenda {
  return {
    available: true,
    services: [
      { id: 'demo-svc-corte', storeId: 'demo-barberia',
        name: 'Corte de cabello (ejemplo)',
        description: 'Corte clásico o degradado. Servicio de demostración.',
        durationMinutes: 30, price: 120, imageUrl: null, sortOrder: 0 },
      { id: 'demo-svc-barba', storeId: 'demo-barberia',
        name: 'Arreglo de barba (ejemplo)',
        description: 'Perfilado y arreglo. Servicio de demostración.',
        durationMinutes: 20, price: 80, imageUrl: null, sortOrder: 1 },
      { id: 'demo-svc-combo', storeId: 'demo-barberia',
        name: 'Corte + barba (ejemplo)',
        description: 'Servicio completo de demostración.',
        durationMinutes: 45, price: 180, imageUrl: null, sortOrder: 2 },
    ],
    professionals: [
      { id: 'demo-pro-1', storeId: 'demo-barberia', branchId: '',
        name: 'Profesional de ejemplo 1',
        serviceIds: ['demo-svc-corte', 'demo-svc-barba', 'demo-svc-combo'],
        sortOrder: 0 },
      { id: 'demo-pro-2', storeId: 'demo-barberia', branchId: '',
        name: 'Profesional de ejemplo 2',
        serviceIds: ['demo-svc-corte', 'demo-svc-combo'],
        sortOrder: 1 },
    ],
  };
}

// Alojamiento y eventos públicos (Bloque F, migración 020) -------------------
// Solo vistas/RPC públicas curadas: unidades/eventos publicados,
// disponibilidad mínima sin datos de otros clientes, crear/consultar/
// cancelar lo propio por código. Sin pago en línea ni datos de tarjeta:
// el total y el anticipo los calcula el servidor.

export function mapMarketLodging(rows: Row[] | null): MarketLodging {
  if (!rows) return { available: false, units: [] };
  return {
    available: true,
    units: rows.map((row) => ({
      id: str(row.id), storeId: str(row.store_id),
      branchId: str(row.branch_id), name: str(row.name),
      description: str(row.description),
      capacityGuests: num(row.capacity_guests),
      nightlyRate: num(row.nightly_rate),
      imageUrl: strOrNull(row.image_ref),
      sortOrder: num(row.sort_order),
    })),
  };
}

export function mapMarketEvents(rows: {
  events: Row[]; sessions: Row[]; ticketTypes: Row[];
  sessionTickets: Row[];
} | null): MarketEvents {
  if (!rows) {
    return {
      available: false, events: [], sessions: [], ticketTypes: [],
      sessionTickets: [],
    };
  }
  return {
    available: true,
    events: rows.events.map((row) => ({
      id: str(row.id), storeId: str(row.store_id),
      branchId: str(row.branch_id), name: str(row.name),
      description: str(row.description), venue: str(row.venue),
      imageUrl: strOrNull(row.image_ref),
      sortOrder: num(row.sort_order),
    })),
    sessions: rows.sessions.map((row) => ({
      id: str(row.id), storeId: str(row.store_id),
      eventId: str(row.event_id),
      startsAt: str(row.starts_at), endsAt: str(row.ends_at),
      capacityTotal: num(row.capacity_total),
      remaining: num(row.remaining),
    })),
    ticketTypes: rows.ticketTypes.map((row) => ({
      id: str(row.id), storeId: str(row.store_id),
      eventId: str(row.event_id), name: str(row.name),
      price: num(row.price),
      quotaPerSession: num(row.quota_per_session),
      sortOrder: num(row.sort_order),
    })),
    sessionTickets: rows.sessionTickets.map((row) => ({
      sessionId: str(row.session_id), storeId: str(row.store_id),
      eventId: str(row.event_id),
      ticketTypeId: str(row.ticket_type_id),
      remaining: num(row.remaining),
    })),
  };
}

async function resolveLodgingImages(
  lodging: MarketLodging,
): Promise<MarketLodging> {
  const resolved = await resolveImageValues(
    lodging.units.map((u) => u.imageUrl));
  return {
    ...lodging,
    units: lodging.units.map((unit) => ({
      ...unit,
      imageUrl: unit.imageUrl
        ? resolved.get(unit.imageUrl) ?? null : null,
    })),
  };
}

async function resolveEventImages(
  events: MarketEvents,
): Promise<MarketEvents> {
  const resolved = await resolveImageValues(
    events.events.map((e) => e.imageUrl));
  return {
    ...events,
    events: events.events.map((event) => ({
      ...event,
      imageUrl: event.imageUrl
        ? resolved.get(event.imageUrl) ?? null : null,
    })),
  };
}

export interface LodgingAvailabilityOption {
  unitId: string; unitName: string; description: string;
  capacityGuests: number; nightlyRate: number; availableQuantity: number;
  nights: number; total: number; depositDue: number; balanceDue: number;
}

/** Unidades libres reales en las fechas (RPC; total/anticipo del servidor). */
export async function fetchLodgingAvailability(input: {
  storeSlug: string; checkIn: string; checkOut: string; guests: number;
}): Promise<LodgingAvailabilityOption[]> {
  const { data, error } = await requireClient()
    .rpc('get_public_lodging_availability', {
      p_store_slug: input.storeSlug,
      p_check_in: input.checkIn,
      p_check_out: input.checkOut,
      p_guests: input.guests,
    });
  if (error) throw error;
  const rows = Array.isArray(data) ? data : [];
  return rows.map((row) => {
    const r = (row ?? {}) as Row;
    return {
      unitId: str(r.unit_id), unitName: str(r.unit_name),
      description: str(r.description),
      capacityGuests: num(r.capacity_guests),
      nightlyRate: num(r.nightly_rate),
      availableQuantity: num(r.available_quantity),
      nights: num(r.nights), total: num(r.total),
      depositDue: num(r.deposit_due),
      balanceDue: num(r.balance_due ?? (num(r.total) - num(r.deposit_due))),
    };
  }).filter((option) => option.unitId);
}

export interface PublicLodgingResult {
  folio: string; trackingCode: string; status: string;
  paymentStatus: string; storeName: string; unitName: string;
  checkIn: string; checkOut: string; nights: number; guests: number;
  nightlyRate: number; total: number; depositDue: number;
  balanceDue: number; paidAmount: number;
  paymentMethod: PublicPaymentMethod | null;
  createdAt: string; idempotentReplay: boolean;
}

export function mapPublicLodgingResult(row: Row): PublicLodgingResult {
  return {
    folio: str(row.folio),
    trackingCode: str(row.tracking_code),
    status: str(row.status) || 'solicitada',
    paymentStatus: str(row.payment_status) || 'pendiente',
    storeName: str(row.store_name),
    unitName: str(row.unit_name),
    checkIn: str(row.check_in),
    checkOut: str(row.check_out),
    nights: num(row.nights),
    guests: num(row.guests),
    nightlyRate: num(row.nightly_rate),
    total: num(row.total),
    depositDue: num(row.deposit_due),
    balanceDue: num(row.balance_due),
    paidAmount: num(row.paid_amount ?? row.paid),
    paymentMethod: isPublicPaymentMethod(row.payment_method)
      ? row.payment_method : null,
    createdAt: str(row.created_at),
    idempotentReplay: row.idempotent_replay === true,
  };
}

/** Parámetros exactos de la RPC; nunca se manda tarifa ni total. */
export function buildPublicLodgingPayload(input: {
  storeSlug: string; unitId: string; checkIn: string; checkOut: string;
  guests: number; customerName: string; customerPhone: string;
  paymentMethod: PublicPaymentMethod; note?: string;
  idempotencyKey: string;
}): Record<string, unknown> {
  return {
    p_store_slug: input.storeSlug,
    p_unit_id: input.unitId,
    p_check_in: input.checkIn,
    p_check_out: input.checkOut,
    p_guests: input.guests,
    p_customer_name: input.customerName.trim().replace(/\s+/g, ' '),
    p_customer_phone: normalizePhone10(input.customerPhone),
    p_payment_method: input.paymentMethod,
    p_note: (input.note ?? '').trim().replace(/\s+/g, ' '),
    p_idempotency_key: input.idempotencyKey,
  };
}

export async function submitPublicLodgingReservation(input: {
  storeSlug: string; unitId: string; checkIn: string; checkOut: string;
  guests: number; customerName: string; customerPhone: string;
  paymentMethod: PublicPaymentMethod; note?: string;
  idempotencyKey: string;
}): Promise<PublicLodgingResult> {
  assertOnlineForSubmit();
  const { data, error } = await requireClient()
    .rpc('create_public_lodging_reservation',
      buildPublicLodgingPayload(input));
  if (error) throw error;
  return mapPublicLodgingResult((data ?? {}) as Row);
}

export interface PublicLodgingStatus {
  folio: string; status: string; statusReason: string;
  paymentStatus: string; total: number; paidAmount: number;
  depositDue: number; balanceDue: number;
  storeName: string; storeSlug: string; unitName: string;
  checkIn: string; checkOut: string; nights: number; guests: number;
  nightlyRate: number; checkinTime: string; checkoutTime: string;
  paymentMethod: PublicPaymentMethod | null; customerNote: string;
  contactPhone: string | null; contactWhatsapp: string | null;
  cancelNoticeHours: number; createdAt: string; updatedAt: string;
}

export function mapPublicLodgingStatus(row: Row): PublicLodgingStatus {
  return {
    folio: str(row.folio),
    status: str(row.status),
    statusReason: str(row.status_reason),
    paymentStatus: str(row.payment_status),
    total: num(row.total),
    paidAmount: num(row.paid_amount ?? row.paid),
    depositDue: num(row.deposit_due),
    balanceDue: num(row.balance_due),
    storeName: str(row.store_name),
    storeSlug: str(row.store_slug),
    unitName: str(row.unit_name),
    checkIn: str(row.check_in),
    checkOut: str(row.check_out),
    nights: num(row.nights),
    guests: num(row.guests),
    nightlyRate: num(row.nightly_rate),
    checkinTime: str(row.checkin_time).slice(0, 5) || '15:00',
    checkoutTime: str(row.checkout_time).slice(0, 5) || '12:00',
    paymentMethod: isPublicPaymentMethod(row.payment_method)
      ? row.payment_method : null,
    customerNote: str(row.customer_note),
    contactPhone: strOrNull(row.contact_phone),
    contactWhatsapp: strOrNull(row.contact_whatsapp),
    cancelNoticeHours: num(row.cancel_notice_hours),
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
  };
}

/** Seguimiento de la reservación por código; null si no existe. */
export async function fetchPublicLodgingStatus(
  trackingCode: string,
): Promise<PublicLodgingStatus | null> {
  const { data, error } = await requireClient()
    .rpc('get_public_lodging_status', {
      p_tracking_code: trackingCode.trim(),
    });
  if (error) throw error;
  return data ? mapPublicLodgingStatus(data as Row) : null;
}

/**
 * Cancelación del cliente por código (regla documentada): solicitada
 * siempre; aceptada solo con la anticipación configurada y sin cobro.
 */
export async function cancelPublicLodgingReservation(
  trackingCode: string, reason = '',
): Promise<{ folio: string; status: string }> {
  const { data, error } = await requireClient()
    .rpc('cancel_public_lodging_reservation', {
      p_tracking_code: trackingCode.trim(),
      p_reason: reason.trim(),
    });
  if (error) throw error;
  const row = (data ?? {}) as Row;
  return { folio: str(row.folio), status: str(row.status) || 'cancelada' };
}

export interface MyLodgingReservation {
  folio: string; trackingCode: string; status: string;
  paymentStatus: string; total: number; paidAmount: number;
  balanceDue: number; storeName: string; storeSlug: string;
  unitName: string; checkIn: string; checkOut: string;
  nights: number; guests: number; createdAt: string;
}

/** Reservaciones enviadas con sesión de cliente (historial propio). */
export async function listMyLodgingReservations(
): Promise<MyLodgingReservation[]> {
  const { data, error } = await requireClient()
    .rpc('list_my_lodging_reservations');
  if (error) throw error;
  const rows = Array.isArray(data) ? data : [];
  return rows.map((row) => {
    const r = (row ?? {}) as Row;
    return {
      folio: str(r.folio),
      trackingCode: str(r.tracking_code),
      status: str(r.status),
      paymentStatus: str(r.payment_status),
      total: num(r.total),
      paidAmount: num(r.paid_amount ?? r.paid),
      balanceDue: num(r.balance_due),
      storeName: str(r.store_name),
      storeSlug: str(r.store_slug),
      unitName: str(r.unit_name),
      checkIn: str(r.check_in),
      checkOut: str(r.check_out),
      nights: num(r.nights),
      guests: num(r.guests),
      createdAt: str(r.created_at),
    };
  });
}

export interface EventAvailabilityOption {
  ticketTypeId: string; typeName: string; price: number;
  quotaPerSession: number; remaining: number;
  sessionRemaining: number; capacityTotal: number;
}

/** Cupo restante real por tipo en la sesión (RPC mínima). */
export async function fetchEventAvailability(input: {
  storeSlug: string; sessionId: string;
}): Promise<EventAvailabilityOption[]> {
  const { data, error } = await requireClient()
    .rpc('get_public_event_availability', {
      p_store_slug: input.storeSlug,
      p_session_id: input.sessionId,
    });
  if (error) throw error;
  const rows = Array.isArray(data) ? data : [];
  return rows.map((row) => {
    const r = (row ?? {}) as Row;
    return {
      ticketTypeId: str(r.ticket_type_id),
      typeName: str(r.type_name),
      price: num(r.price),
      quotaPerSession: num(r.quota_per_session),
      remaining: num(r.remaining),
      sessionRemaining: num(r.session_remaining),
      capacityTotal: num(r.capacity_total),
    };
  }).filter((option) => option.ticketTypeId);
}

export interface PublicEventTicket {
  ticketId: string; typeName: string; price: number;
  accessCode: string; enteredAt: string | null;
}
export interface PublicEventOrderResult {
  folio: string; trackingCode: string; status: string;
  paymentStatus: string; storeName: string; eventName: string;
  venue: string; sessionStartsAt: string; sessionEndsAt: string;
  total: number; paidAmount: number; balanceDue: number;
  paymentMethod: PublicPaymentMethod | null;
  tickets: PublicEventTicket[];
  createdAt: string; idempotentReplay: boolean;
}

function mapPublicEventTickets(value: unknown): PublicEventTicket[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    const r = (item ?? {}) as Row;
    return {
      ticketId: str(r.ticket_id),
      typeName: str(r.type_name),
      price: num(r.price),
      accessCode: str(r.access_code),
      enteredAt: strOrNull(r.entered_at),
    };
  }).filter((ticket) => ticket.accessCode);
}

export function mapPublicEventOrderResult(
  row: Row,
): PublicEventOrderResult {
  return {
    folio: str(row.folio),
    trackingCode: str(row.tracking_code),
    status: str(row.status) || 'solicitada',
    paymentStatus: str(row.payment_status) || 'pendiente',
    storeName: str(row.store_name),
    eventName: str(row.event_name),
    venue: str(row.venue),
    sessionStartsAt: str(row.session_starts_at),
    sessionEndsAt: str(row.session_ends_at),
    total: num(row.total),
    paidAmount: num(row.paid_amount ?? row.paid),
    balanceDue: num(row.balance_due),
    paymentMethod: isPublicPaymentMethod(row.payment_method)
      ? row.payment_method : null,
    tickets: mapPublicEventTickets(row.tickets),
    createdAt: str(row.created_at),
    idempotentReplay: row.idempotent_replay === true,
  };
}

/** Parámetros exactos de la RPC; nunca se manda precio ni total. */
export function buildPublicEventOrderPayload(input: {
  storeSlug: string; sessionId: string;
  selections: { ticketTypeId: string; quantity: number }[];
  customerName: string; customerPhone: string;
  paymentMethod: PublicPaymentMethod; note?: string;
  idempotencyKey: string;
}): Record<string, unknown> {
  return {
    p_store_slug: input.storeSlug,
    p_session_id: input.sessionId,
    p_selections: input.selections
      .filter((s) => s.quantity > 0)
      .map((s) => ({
        ticket_type_id: s.ticketTypeId, quantity: s.quantity,
      })),
    p_customer_name: input.customerName.trim().replace(/\s+/g, ' '),
    p_customer_phone: normalizePhone10(input.customerPhone),
    p_payment_method: input.paymentMethod,
    p_note: (input.note ?? '').trim().replace(/\s+/g, ' '),
    p_idempotency_key: input.idempotencyKey,
  };
}

export async function submitPublicEventOrder(input: {
  storeSlug: string; sessionId: string;
  selections: { ticketTypeId: string; quantity: number }[];
  customerName: string; customerPhone: string;
  paymentMethod: PublicPaymentMethod; note?: string;
  idempotencyKey: string;
}): Promise<PublicEventOrderResult> {
  assertOnlineForSubmit();
  const { data, error } = await requireClient()
    .rpc('create_public_event_order',
      buildPublicEventOrderPayload(input));
  if (error) throw error;
  return mapPublicEventOrderResult((data ?? {}) as Row);
}

export interface PublicEventOrderStatus {
  folio: string; status: string; statusReason: string;
  paymentStatus: string; total: number; paidAmount: number;
  balanceDue: number; storeName: string; storeSlug: string;
  eventName: string; venue: string;
  sessionStartsAt: string; sessionEndsAt: string;
  paymentMethod: PublicPaymentMethod | null; customerNote: string;
  contactPhone: string | null; contactWhatsapp: string | null;
  cancelNoticeHours: number; tickets: PublicEventTicket[];
  createdAt: string; updatedAt: string;
}

export function mapPublicEventOrderStatus(
  row: Row,
): PublicEventOrderStatus {
  return {
    folio: str(row.folio),
    status: str(row.status),
    statusReason: str(row.status_reason),
    paymentStatus: str(row.payment_status),
    total: num(row.total),
    paidAmount: num(row.paid_amount ?? row.paid),
    balanceDue: num(row.balance_due),
    storeName: str(row.store_name),
    storeSlug: str(row.store_slug),
    eventName: str(row.event_name),
    venue: str(row.venue),
    sessionStartsAt: str(row.session_starts_at),
    sessionEndsAt: str(row.session_ends_at),
    paymentMethod: isPublicPaymentMethod(row.payment_method)
      ? row.payment_method : null,
    customerNote: str(row.customer_note),
    contactPhone: strOrNull(row.contact_phone),
    contactWhatsapp: strOrNull(row.contact_whatsapp),
    cancelNoticeHours: num(row.cancel_notice_hours),
    tickets: mapPublicEventTickets(row.tickets),
    createdAt: str(row.created_at),
    updatedAt: str(row.updated_at),
  };
}

/** Seguimiento de la compra por código; null si no existe. */
export async function fetchPublicEventOrderStatus(
  trackingCode: string,
): Promise<PublicEventOrderStatus | null> {
  const { data, error } = await requireClient()
    .rpc('get_public_event_status', {
      p_tracking_code: trackingCode.trim(),
    });
  if (error) throw error;
  return data ? mapPublicEventOrderStatus(data as Row) : null;
}

/** Cancelación del cliente por código (misma regla documentada). */
export async function cancelPublicEventOrder(
  trackingCode: string, reason = '',
): Promise<{ folio: string; status: string }> {
  const { data, error } = await requireClient()
    .rpc('cancel_public_event_order', {
      p_tracking_code: trackingCode.trim(),
      p_reason: reason.trim(),
    });
  if (error) throw error;
  const row = (data ?? {}) as Row;
  return { folio: str(row.folio), status: str(row.status) || 'cancelada' };
}

export interface MyEventOrder {
  folio: string; trackingCode: string; status: string;
  paymentStatus: string; total: number; paidAmount: number;
  balanceDue: number; storeName: string; storeSlug: string;
  eventName: string; venue: string; sessionStartsAt: string;
  ticketCount: number; enteredCount: number; createdAt: string;
}

/** Compras de boletos con sesión de cliente (historial propio). */
export async function listMyEventOrders(): Promise<MyEventOrder[]> {
  const { data, error } = await requireClient()
    .rpc('list_my_event_orders');
  if (error) throw error;
  const rows = Array.isArray(data) ? data : [];
  return rows.map((row) => {
    const r = (row ?? {}) as Row;
    return {
      folio: str(r.folio),
      trackingCode: str(r.tracking_code),
      status: str(r.status),
      paymentStatus: str(r.payment_status),
      total: num(r.total),
      paidAmount: num(r.paid_amount ?? r.paid),
      balanceDue: num(r.balance_due),
      storeName: str(r.store_name),
      storeSlug: str(r.store_slug),
      eventName: str(r.event_name),
      venue: str(r.venue),
      sessionStartsAt: str(r.session_starts_at),
      ticketCount: num(r.ticket_count ?? r.tickets),
      enteredCount: num(r.entered_count ?? r.entered),
      createdAt: str(r.created_at),
    };
  });
}

/** Cabañas DEMO (etiquetadas; no guardan nada real). */
export function demoMarketLodging(): MarketLodging {
  return {
    available: true,
    units: [
      { id: 'demo-unit-1', storeId: 'demo-hotel', branchId: '',
        name: 'Cabaña para 2 (ejemplo)',
        description: 'Cabaña de ejemplo con vista al cerro.',
        capacityGuests: 2, nightlyRate: 650, imageUrl: null,
        sortOrder: 0 },
      { id: 'demo-unit-2', storeId: 'demo-hotel', branchId: '',
        name: 'Cabaña familiar (ejemplo)',
        description: 'Cabaña de ejemplo para la familia.',
        capacityGuests: 6, nightlyRate: 950, imageUrl: null,
        sortOrder: 1 },
    ],
  };
}

/** Evento DEMO (etiquetado; sesión futura de ejemplo, no real). */
export function demoMarketEvents(): MarketEvents {
  const start = new Date();
  start.setDate(start.getDate() + 5);
  start.setHours(19, 0, 0, 0);
  const end = new Date(start.getTime() + 3 * 60 * 60 * 1000);
  return {
    available: true,
    events: [
      { id: 'demo-event-1', storeId: 'demo-hotel', branchId: '',
        name: 'Noche de música (ejemplo)',
        description: 'Evento de ejemplo en el patio.',
        venue: 'Patio de ejemplo', imageUrl: null, sortOrder: 0 },
    ],
    sessions: [
      { id: 'demo-session-1', storeId: 'demo-hotel',
        eventId: 'demo-event-1', startsAt: start.toISOString(),
        endsAt: end.toISOString(), capacityTotal: 80, remaining: 77 },
    ],
    ticketTypes: [
      { id: 'demo-ttype-1', storeId: 'demo-hotel',
        eventId: 'demo-event-1', name: 'General (ejemplo)', price: 100,
        quotaPerSession: 60, sortOrder: 0 },
      { id: 'demo-ttype-2', storeId: 'demo-hotel',
        eventId: 'demo-event-1', name: 'Niños (ejemplo)', price: 50,
        quotaPerSession: 20, sortOrder: 1 },
    ],
    sessionTickets: [
      { sessionId: 'demo-session-1', storeId: 'demo-hotel',
        eventId: 'demo-event-1', ticketTypeId: 'demo-ttype-1',
        remaining: 58 },
      { sessionId: 'demo-session-1', storeId: 'demo-hotel',
        eventId: 'demo-event-1', ticketTypeId: 'demo-ttype-2',
        remaining: 19 },
    ],
  };
}
