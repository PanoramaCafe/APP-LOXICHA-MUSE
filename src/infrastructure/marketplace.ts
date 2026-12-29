// Marketplace público: capa de descubrimiento municipal.
// Lee SOLO las vistas marketplace_* (columnas públicas, tiendas opt-in).
// Sin Supabase configurado muestra tiendas de ejemplo etiquetadas; nunca
// mezcla datos reales con demo y nunca sustituye un error real por demo.
import { supabase } from '../lib/supabase';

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
  otro: 'Otro giro',
};

export const sectorLabel = (sector: string): string =>
  SECTOR_LABELS[sector] ?? (sector ? sector[0].toUpperCase() + sector.slice(1) : 'Negocio');

const normalize = (value: string): string =>
  value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

export interface MarketFilters {
  query?: string;
  sector?: string | null;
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
    if (filters.municipality && store.municipality !== filters.municipality) return false;
    if (!query) return true;
    const haystack = normalize([
      store.name,
      sectorLabel(store.sector),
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

// Datos de demostración (solo sin Supabase; siempre etiquetados) -------------

export const DEMO_MARKET_STORES: MarketStore[] = [
  {
    id: 'demo-panorama', slug: 'panorama-cafe-demo', name: 'Panorama Café (ejemplo)',
    accentColor: null, sector: 'cafeteria', municipality: 'San Agustín Loxicha',
    locality: null, state: 'Oaxaca',
    description: 'Café de especialidad y antojitos. Tienda de ejemplo para probar el marketplace.',
    schedule: 'Lun a sáb, 8:00 a 20:00', isOpen: true,
  },
  {
    id: 'demo-papeleria', slug: 'papeleria-ejemplo', name: 'Papelería La Esquina (ejemplo)',
    accentColor: null, sector: 'papeleria', municipality: 'San Agustín Loxicha',
    locality: null, state: 'Oaxaca',
    description: 'Útiles escolares, copias e impresiones. Tienda de ejemplo.',
    schedule: 'Lun a vie, 9:00 a 18:00', isOpen: true,
  },
  {
    id: 'demo-abarrotes', slug: 'abarrotes-ejemplo', name: 'Abarrotes Doña Mary (ejemplo)',
    accentColor: null, sector: 'abarrotes', municipality: 'San Bartolomé Loxicha',
    locality: null, state: 'Oaxaca',
    description: 'Despensa y productos de la región. Tienda de ejemplo.',
    schedule: 'Todos los días, 7:00 a 21:00', isOpen: false,
  },
];

export function demoMarketCatalog(slug: string): MarketCatalog | null {
  const store = DEMO_MARKET_STORES.find((s) => s.slug === slug);
  if (!store) return null;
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
