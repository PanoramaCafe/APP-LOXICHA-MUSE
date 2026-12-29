// Marketplace público: capa de descubrimiento municipal.
// Lee SOLO las vistas marketplace_* (columnas públicas, tiendas opt-in).
// Sin Supabase configurado muestra tiendas de ejemplo etiquetadas; nunca
// mezcla datos reales con demo y nunca sustituye un error real por demo.
import { supabase } from '../lib/supabase';
import type { PublicPaymentMethod } from '../domain/types';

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
  /** Opt-in del negocio para recibir solicitudes (migración 008). */
  acceptsPublicRequests: boolean;
  paymentMethods: PublicPaymentMethod[];
}

export interface MarketCategory {
  id: string;
  storeId: string;
  name: string;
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

export interface MarketCatalog {
  store: MarketStore;
  branches: MarketBranch[];
  categories: MarketCategory[];
  products: MarketProduct[];
  promotions: MarketPromotion[];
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
  consultorio: 'Consultorio',
  barberia: 'Barbería',
  salon: 'Salón de belleza',
  hotel: 'Hotel',
  cabanas: 'Cabañas',
  entretenimiento: 'Entretenimiento',
  comida: 'Comida',
  otro: 'Otro giro',
};

export const sectorLabel = (sector: string): string =>
  SECTOR_LABELS[sector] ?? (sector ? sector[0].toUpperCase() + sector.slice(1) : 'Negocio');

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
    sectors: ['cafeteria', 'restaurante', 'comida', 'bar'],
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
    sectors: ['consultorio', 'barberia', 'salon'],
    searchTerms: ['dentista', 'dental', 'doctor', 'medico', 'salud', 'belleza'],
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

export const FOOD_SECTORS: ReadonlySet<string> = new Set(
  SECTOR_GROUPS.find((g) => g.id === 'comida')?.sectors ?? [],
);

export const isFoodSector = (sector: string): boolean =>
  FOOD_SECTORS.has(sector.trim().toLowerCase());

export const sectorGroup = (groupId: string | null | undefined): SectorGroup | null =>
  SECTOR_GROUPS.find((g) => g.id === groupId) ?? null;

export const groupForSector = (sector: string): SectorGroup | null =>
  SECTOR_GROUPS.find((g) => g.sectors.includes(sector.trim().toLowerCase())) ?? null;

export const storesInGroup = (stores: MarketStore[], groupId: string): MarketStore[] => {
  const group = sectorGroup(groupId);
  if (!group) return [];
  return sortMarketStores(stores.filter((s) => group.sectors.includes(s.sector)));
};

export const PAYMENT_METHOD_LABELS: Record<PublicPaymentMethod, string> = {
  efectivo: 'Efectivo en el negocio',
  tarjeta: 'Tarjeta en la terminal del negocio',
  transferencia: 'Transferencia directa al negocio',
};

/** Explicación honesta: en la app no se cobra nada. */
export const PAYMENT_METHOD_DESCRIPTIONS: Record<PublicPaymentMethod, string> = {
  efectivo: 'Pagas en efectivo al recoger tu pedido en el negocio.',
  tarjeta: 'Pagas con tu tarjeta en la terminal física del negocio al recoger. Nunca te pediremos los datos de tu tarjeta en esta app.',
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
  return store.isOpen && store.acceptsPublicRequests
    && store.paymentMethods.length > 0;
}

// Carrito y validación de la solicitud pública (lógica pura, probada) --------

export interface CartLine { productId: string; quantity: number }

export const MAX_CART_LINES = 30;
export const MAX_CART_QUANTITY = 99;
export const MAX_REQUEST_TOTAL = 50000;

export function addToCart(cart: CartLine[], productId: string): CartLine[] {
  const existing = cart.find((l) => l.productId === productId);
  if (existing) return setCartQuantity(cart, productId, existing.quantity + 1);
  if (cart.length >= MAX_CART_LINES) return cart;
  return [...cart, { productId, quantity: 1 }];
}

/** Cantidad 0 o menor quita la línea; se acota a 99 como en la RPC. */
export function setCartQuantity(
  cart: CartLine[], productId: string, quantity: number,
): CartLine[] {
  const qty = Math.trunc(quantity);
  if (!Number.isFinite(qty) || qty <= 0) {
    return cart.filter((l) => l.productId !== productId);
  }
  const capped = Math.min(qty, MAX_CART_QUANTITY);
  if (!cart.some((l) => l.productId === productId)) {
    return cart.length >= MAX_CART_LINES
      ? cart
      : [...cart, { productId, quantity: capped }];
  }
  return cart.map((l) => (l.productId === productId
    ? { ...l, quantity: capped } : l));
}

export const cartCount = (cart: CartLine[]): number =>
  cart.reduce((acc, l) => acc + l.quantity, 0);

/** Total con precios del catálogo publicado; la RPC recalcula desde la base. */
export function cartTotal(cart: CartLine[], products: MarketProduct[]): number {
  const price = new Map(products.map((p) => [p.id, p.price]));
  const total = cart.reduce(
    (acc, l) => acc + (price.get(l.productId) ?? 0) * l.quantity, 0);
  return Math.round(total * 100) / 100;
}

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
}

/** Errores en español, en el mismo orden en que se muestran. [] = válido. */
export function validatePublicRequest(input: PublicRequestInput): string[] {
  const errors: string[] = [];
  if (!input.store.isOpen) {
    errors.push('La tienda está cerrada en este momento.');
  } else if (!input.store.acceptsPublicRequests) {
    errors.push('Esta tienda aún no acepta solicitudes en línea.');
  }
  if (input.cart.length === 0) {
    errors.push('Agrega al menos un producto a tu solicitud.');
  }
  if (input.cart.length > MAX_CART_LINES) {
    errors.push(`La solicitud puede incluir hasta ${MAX_CART_LINES} productos distintos.`);
  }
  if (input.cart.some((l) => !Number.isInteger(l.quantity)
      || l.quantity < 1 || l.quantity > MAX_CART_QUANTITY)) {
    errors.push('Cada cantidad debe ser un entero entre 1 y 99.');
  }
  const known = new Set(input.products.map((p) => p.id));
  if (input.cart.some((l) => !known.has(l.productId))) {
    errors.push('Un producto ya no está en el catálogo. Actualiza tu carrito.');
  }
  const total = cartTotal(input.cart, input.products);
  if (input.cart.length > 0 && total <= 0) {
    errors.push('El total de la solicitud debe ser mayor que cero.');
  }
  if (total > MAX_REQUEST_TOTAL) {
    errors.push('La solicitud supera el máximo en línea de $50,000.00. Contacta directamente al negocio.');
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
    errors.push('La tienda no acepta ese método de pago para solicitudes en línea.');
  }
  return errors;
}

export interface PublicRequestResult {
  folio: string;
  trackingCode: string;
  total: number;
  status: string;
  paymentStatus: string;
  storeName: string;
  createdAt: string;
  idempotentReplay: boolean;
}

export interface PublicRequestStatus {
  folio: string;
  status: string;
  paymentStatus: string;
  total: number;
  storeName: string;
  storeSlug: string;
  paymentMethod: PublicPaymentMethod | null;
  createdAt: string;
}

/** Parámetros exactos de la RPC; nunca se manda ningún precio. */
export function buildPublicRequestPayload(input: {
  storeSlug: string;
  customerName: string;
  customerPhone: string;
  paymentMethod: PublicPaymentMethod;
  cart: CartLine[];
  idempotencyKey: string;
}): Record<string, unknown> {
  return {
    p_store_slug: input.storeSlug,
    p_customer_name: input.customerName.trim().replace(/\s+/g, ' '),
    p_customer_phone: normalizePhone10(input.customerPhone),
    p_payment_method: input.paymentMethod,
    p_items: input.cart.map((l) => ({
      product_id: l.productId, quantity: l.quantity,
    })),
    p_idempotency_key: input.idempotencyKey,
  };
}

export function mapPublicRequestResult(row: Row): PublicRequestResult {
  return {
    folio: str(row.folio),
    trackingCode: str(row.tracking_code),
    total: num(row.total),
    status: str(row.status) || 'solicitada',
    paymentStatus: str(row.payment_status) || 'pendiente',
    storeName: str(row.store_name),
    createdAt: str(row.created_at),
    idempotentReplay: row.idempotent_replay === true,
  };
}

export function mapPublicRequestStatus(row: Row): PublicRequestStatus {
  return {
    folio: str(row.folio),
    status: str(row.status),
    paymentStatus: str(row.payment_status),
    total: num(row.total),
    storeName: str(row.store_name),
    storeSlug: str(row.store_slug),
    paymentMethod: isPublicPaymentMethod(row.payment_method)
      ? row.payment_method : null,
    createdAt: str(row.created_at),
  };
}

const normalize = (value: string): string =>
  value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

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
  const query = normalize(filters.query ?? '');
  return sortMarketStores(stores.filter((store) => {
    if (filters.onlyOpen && !store.isOpen) return false;
    if (filters.sector && store.sector !== filters.sector) return false;
    if (filters.group) {
      const group = sectorGroup(filters.group);
      if (!group || !group.sectors.includes(store.sector)) return false;
    }
    if (filters.municipality && store.municipality !== filters.municipality) return false;
    if (!query) return true;
    const group = groupForSector(store.sector);
    const haystack = normalize([
      store.name,
      sectorLabel(store.sector),
      group?.label ?? '',
      ...(group?.searchTerms ?? []),
      store.municipality ?? '',
      store.locality ?? '',
      store.description,
    ].join(' '));
    return query.split(/\s+/).every((word) => haystack.includes(word));
  }));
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
  return products
    .flatMap((product) => {
      const store = storeById.get(product.storeId);
      if (!store || !isFoodSector(store.sector)) return [];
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
  const query = normalize(filters.query ?? '');
  return items.filter((item) => {
    if (filters.category && item.categoryName !== filters.category) return false;
    if (!query) return true;
    const haystack = normalize([
      item.product.name,
      item.product.description,
      item.categoryName ?? '',
      item.store.name,
      sectorLabel(item.store.sector),
      item.store.locality ?? '',
      item.store.municipality ?? '',
    ].join(' '));
    return query.split(/\s+/).every((word) => haystack.includes(word));
  }).sort(sortFoodProducts);
}

/** Acceso de negocio de la primera pantalla según sesión/membresía. */
export function businessAccessLink(input: {
  hasSession: boolean;
  membershipSlugs: string[];
}): { href: string; label: string } {
  const slug = input.membershipSlugs[0];
  if (input.hasSession && slug) {
    return { href: `/panel/${slug}`, label: 'Mi negocio' };
  }
  // Sin sesión, /panel/:slug muestra el login de negocio existente.
  return { href: '/panel/panorama-cafe', label: 'Soy negocio' };
}

/** Carrito inicial al llegar desde la primera pantalla con ?producto=. */
export function initialCartForProduct(
  catalog: MarketCatalog,
  productId: string | null,
): CartLine[] {
  if (!productId || !canRequestFromStore(catalog.store)) return [];
  return catalog.products.some((p) => p.id === productId)
    ? [{ productId, quantity: 1 }]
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
    isOpen: row.is_open === true,
    // Sin la migración 008 estas columnas no vienen: no se aceptan
    // solicitudes hasta que el servidor las exponga (nada se finge).
    acceptsPublicRequests: row.accepts_public_requests === true,
    paymentMethods: normalizePaymentMethods(row.public_payment_methods),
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
  };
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

export async function fetchMarketStores(): Promise<MarketStore[]> {
  const { data, error } = await requireClient()
    .from('marketplace_stores')
    .select('*')
    .order('is_open', { ascending: false })
    .order('name');
  if (error) throw error;
  return (data ?? []).map((row) => mapMarketStore(row as Row));
}


export interface FoodMarketplaceData {
  stores: MarketStore[];
  foodProducts: MarketFoodProduct[];
}

/**
 * Primera pantalla: tiendas públicas + productos/categorías públicos entre
 * tiendas. Las vistas marketplace_* ya exponen store_id y solo columnas
 * públicas, así que el cruce se hace aquí sin ampliar la exposición de la
 * base (sin costos, stock, SKU ni datos internos) y sin migración nueva.
 */
export async function fetchFoodMarketplace(): Promise<FoodMarketplaceData> {
  const client = requireClient();
  const [stores, products, categories] = await Promise.all([
    fetchMarketStores(),
    client.from('marketplace_products').select('*').order('name'),
    client.from('marketplace_categories').select('*').order('sort_order').order('name'),
  ]);
  if (products.error) throw products.error;
  if (categories.error) throw categories.error;
  return {
    stores,
    foodProducts: buildFoodProducts(
      stores,
      (products.data ?? []).map((row) => mapMarketProduct(row as Row)),
      (categories.data ?? []).map((row) => {
        const r = row as Row;
        return { id: str(r.id), storeId: str(r.store_id), name: str(r.name), sortOrder: num(r.sort_order) };
      }),
    ),
  };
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

  const [branches, categories, products, promotions] = await Promise.all([
    client.from('marketplace_branches').select('*').eq('store_id', store.id).order('name'),
    client.from('marketplace_categories').select('*').eq('store_id', store.id)
      .order('sort_order').order('name'),
    client.from('marketplace_products').select('*').eq('store_id', store.id).order('name'),
    client.from('marketplace_promotions').select('*').eq('store_id', store.id).order('name'),
  ]);
  for (const result of [branches, categories, products, promotions]) {
    if (result.error) throw result.error;
  }
  return {
    store,
    branches: (branches.data ?? []).map((row) => {
      const r = row as Row;
      return { id: str(r.id), storeId: str(r.store_id), name: str(r.name), address: strOrNull(r.address) };
    }),
    categories: (categories.data ?? []).map((row) => {
      const r = row as Row;
      return { id: str(r.id), storeId: str(r.store_id), name: str(r.name), sortOrder: num(r.sort_order) };
    }),
    products: (products.data ?? []).map((row) => mapMarketProduct(row as Row)),
    promotions: (promotions.data ?? []).map((row) => mapMarketPromotion(row as Row)),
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
}): Promise<PublicRequestResult> {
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
  },
  {
    id: 'demo-papeleria', slug: 'papeleria-ejemplo', name: 'Papelería La Esquina (ejemplo)',
    accentColor: null, sector: 'papeleria', municipality: 'San Agustín Loxicha',
    locality: null, state: 'Oaxaca',
    description: 'Útiles escolares, copias e impresiones. Tienda de ejemplo.',
    schedule: 'Lun a vie, 9:00 a 18:00', isOpen: true,
    acceptsPublicRequests: true, paymentMethods: ['efectivo', 'transferencia'],
  },
  {
    id: 'demo-abarrotes', slug: 'abarrotes-ejemplo', name: 'Abarrotes Doña Mary (ejemplo)',
    accentColor: null, sector: 'abarrotes', municipality: 'San Bartolomé Loxicha',
    locality: null, state: 'Oaxaca',
    description: 'Despensa y productos de la región. Tienda de ejemplo.',
    schedule: 'Todos los días, 7:00 a 21:00', isOpen: false,
    acceptsPublicRequests: true, paymentMethods: ['efectivo'],
  },
  {
    id: 'demo-dental', slug: 'dental-ejemplo', name: 'Consultorio Dental (ejemplo)',
    accentColor: null, sector: 'consultorio', municipality: 'San Agustín Loxicha',
    locality: null, state: 'Oaxaca',
    description: 'Consultorio de ejemplo para probar la búsqueda de dentista.',
    schedule: 'Lun a sáb, 9:00 a 18:00', isOpen: true,
    acceptsPublicRequests: false, paymentMethods: ['efectivo'],
  },
  {
    id: 'demo-hotel', slug: 'hotel-ejemplo', name: 'Hotel del Centro (ejemplo)',
    accentColor: null, sector: 'hotel', municipality: 'San Agustín Loxicha',
    locality: null, state: 'Oaxaca',
    description: 'Hospedaje de ejemplo para probar la búsqueda de hotel.',
    schedule: 'Recepción todos los días', isOpen: true,
    acceptsPublicRequests: false, paymentMethods: ['efectivo'],
  },
];

const DEMO_FOOD_CATEGORIES: MarketCategory[] = [
  { id: 'demo-panorama-cat-bebidas', storeId: 'demo-panorama', name: 'Bebidas', sortOrder: 0 },
  { id: 'demo-panorama-cat-antojitos', storeId: 'demo-panorama', name: 'Antojitos', sortOrder: 1 },
];

const DEMO_FOOD_PRODUCTS: MarketProduct[] = [
  {
    id: 'demo-panorama-cafe-americano', storeId: 'demo-panorama',
    categoryId: 'demo-panorama-cat-bebidas', name: 'Café americano (ejemplo)',
    description: 'Producto de demostración, no es el menú real.',
    kind: 'producto', price: 35, unit: 'pieza', imageUrl: null,
  },
  {
    id: 'demo-panorama-chocolate', storeId: 'demo-panorama',
    categoryId: 'demo-panorama-cat-bebidas', name: 'Chocolate caliente (ejemplo)',
    description: 'Producto de demostración, no es el menú real.',
    kind: 'producto', price: 45, unit: 'pieza', imageUrl: null,
  },
  {
    id: 'demo-panorama-tlayuda', storeId: 'demo-panorama',
    categoryId: 'demo-panorama-cat-antojitos', name: 'Tlayuda (ejemplo)',
    description: 'Producto de demostración, no es el menú real.',
    kind: 'producto', price: 80, unit: 'pieza', imageUrl: null,
  },
];

/** Primera pantalla en demo: comida de ejemplo, siempre etiquetada. */
export function demoFoodMarketplace(): FoodMarketplaceData {
  return {
    stores: DEMO_MARKET_STORES,
    foodProducts: buildFoodProducts(
      DEMO_MARKET_STORES, DEMO_FOOD_PRODUCTS, DEMO_FOOD_CATEGORIES),
  };
}

export function demoMarketCatalog(slug: string): MarketCatalog | null {
  const store = DEMO_MARKET_STORES.find((s) => s.slug === slug);
  if (!store) return null;
  if (store.id === 'demo-panorama') {
    return {
      store, branches: [], categories: DEMO_FOOD_CATEGORIES,
      products: DEMO_FOOD_PRODUCTS, promotions: [],
    };
  }
  const categories: MarketCategory[] = [
    { id: `${store.id}-cat-1`, storeId: store.id, name: 'Destacados', sortOrder: 0 },
    { id: `${store.id}-cat-2`, storeId: store.id, name: 'General', sortOrder: 1 },
  ];
  const products: MarketProduct[] = [
    {
      id: `${store.id}-p1`, storeId: store.id, categoryId: categories[0].id,
      name: 'Producto de ejemplo', description: 'Así se verá un producto real con su precio.',
      kind: 'producto', price: 45, unit: 'pieza', imageUrl: null,
    },
    {
      id: `${store.id}-p2`, storeId: store.id, categoryId: categories[1].id,
      name: 'Otro producto de ejemplo', description: 'Datos de demostración, no es una tienda real.',
      kind: 'producto', price: 30, unit: 'pieza', imageUrl: null,
    },
  ];
  return { store, branches: [], categories, products, promotions: [] };
}
