import { describe, expect, it } from 'vitest';
import {
  buildFoodProducts, businessAccessLink, demoFoodMarketplace,
  filterFoodProducts, filterMarketStores, foodCategories,
  initialCartForProduct, isFoodSector, storesInGroup,
  type MarketCategory, type MarketProduct, type MarketStore,
} from '../src/infrastructure/marketplace';

const store = (patch: Partial<MarketStore>): MarketStore => ({
  id: patch.slug ?? 'x', slug: 'x', name: 'Tienda', accentColor: null,
  sector: 'cafeteria', municipality: 'San Agustín Loxicha', locality: null,
  state: 'Oaxaca', description: '', schedule: null, isOpen: true,
  acceptsPublicRequests: true, paymentMethods: ['efectivo'],
    offersDelivery: false, deliveryFee: 0, deliveryMinimum: 0,
    deliveryZones: '', offersPickup: true, offersDineIn: false,
    prepTimeMinutes: null, contactPhone: null, contactWhatsapp: null,
  ...patch,
});
const product = (patch: Partial<MarketProduct>): MarketProduct => ({
  id: 'p', storeId: 'cafe', categoryId: null, name: 'Platillo',
  description: '', kind: 'producto', price: 50, unit: 'pieza',
  imageUrl: null, available: true, variants: [], extras: [], ...patch,
});

const STORES: MarketStore[] = [
  store({ slug: 'cafe', name: 'Panorama Café', sector: 'cafeteria' }),
  store({ slug: 'tacos', name: 'Tacos Cerrados', sector: 'restaurante', isOpen: false }),
  store({ slug: 'dental', name: 'Dental Sonrisa', sector: 'consultorio' }),
  store({ slug: 'hotel', name: 'Hotel Centro', sector: 'hotel' }),
  store({ slug: 'papeleria', name: 'Papelería Sol', sector: 'papeleria' }),
];
const CATEGORIES: MarketCategory[] = [
  { id: 'bebidas', storeId: 'cafe', name: 'Bebidas', sortOrder: 0 },
  { id: 'tacos-cat', storeId: 'tacos', name: 'Tacos', sortOrder: 0 },
];
const PRODUCTS: MarketProduct[] = [
  product({ id: 'p-cafe', storeId: 'cafe', categoryId: 'bebidas', name: 'Café americano' }),
  product({ id: 'p-taco', storeId: 'tacos', categoryId: 'tacos-cat', name: 'Taco al pastor' }),
  product({ id: 'p-limpieza', storeId: 'dental', name: 'Limpieza dental' }),
  product({ id: 'p-cuarto', storeId: 'hotel', name: 'Habitación sencilla' }),
  product({ id: 'p-huerfano', storeId: 'no-existe', name: 'Sin tienda' }),
];

describe('primera pantalla: marketplace de comida', () => {
  it('define los giros de comida de forma estructurada', () => {
    expect(isFoodSector('cafeteria')).toBe(true);
    expect(isFoodSector('restaurante')).toBe(true);
    expect(isFoodSector('bar')).toBe(true);
    expect(isFoodSector('consultorio')).toBe(false);
    expect(isFoodSector('hotel')).toBe(false);
    expect(isFoodSector('abarrotes')).toBe(false);
  });

  it('solo productos de establecimientos de comida, abiertas primero', () => {
    const items = buildFoodProducts(STORES, PRODUCTS, CATEGORIES);
    expect(items.map((i) => i.product.id)).toEqual(['p-cafe', 'p-taco']);
    expect(items[0].categoryName).toBe('Bebidas');
    expect(items[0].store.name).toBe('Panorama Café');
  });

  it('chips desde categorías reales y filtro por categoría', () => {
    const items = buildFoodProducts(STORES, PRODUCTS, CATEGORIES);
    expect(foodCategories(items)).toEqual(['Bebidas', 'Tacos']);
    expect(filterFoodProducts(items, { category: 'Tacos' })
      .map((i) => i.product.id)).toEqual(['p-taco']);
    expect(filterFoodProducts(items, { category: 'Postres' })).toEqual([]);
  });

  it('busca comida sin acentos por platillo, tienda y localidad', () => {
    const items = buildFoodProducts(STORES, PRODUCTS, CATEGORIES);
    expect(filterFoodProducts(items, { query: 'cafe' })
      .map((i) => i.product.id)).toEqual(['p-cafe']);
    expect(filterFoodProducts(items, { query: 'pastor' })
      .map((i) => i.product.id)).toEqual(['p-taco']);
    expect(filterFoodProducts(items, { query: 'san agustin' })).toHaveLength(2);
  });

  it('otros giros en bloques y búsqueda específica dentista/hotel', () => {
    expect(storesInGroup(STORES, 'salud').map((s) => s.slug)).toEqual(['dental']);
    expect(storesInGroup(STORES, 'alojamiento').map((s) => s.slug)).toEqual(['hotel']);
    expect(storesInGroup(STORES, 'comercio').map((s) => s.slug)).toEqual(['papeleria']);
    expect(filterMarketStores(STORES, { query: 'dentista' })
      .map((s) => s.slug)).toEqual(['dental']);
    expect(filterMarketStores(STORES, { query: 'hotel' })
      .map((s) => s.slug)).toEqual(['hotel']);
    expect(filterMarketStores(STORES, { group: 'salud' })
      .map((s) => s.slug)).toEqual(['dental']);
  });

  it('acceso de negocio: login existente o su panel si ya tiene sesión', () => {
    expect(businessAccessLink({ hasSession: false, membershipSlugs: [] }))
      .toEqual({ href: '/panel/panorama-cafe', label: 'Soy negocio' });
    expect(businessAccessLink({ hasSession: true, membershipSlugs: ['panorama-cafe'] }))
      .toEqual({ href: '/panel/panorama-cafe', label: 'Mi negocio' });
    expect(businessAccessLink({ hasSession: true, membershipSlugs: ['otra-tienda'] }))
      .toEqual({ href: '/panel/otra-tienda', label: 'Mi negocio' });
    expect(businessAccessLink({ hasSession: true, membershipSlugs: [] }).label)
      .toBe('Soy negocio');
  });

  it('llegar con ?producto= agrega solo si la tienda acepta solicitudes', () => {
    const open = {
      store: STORES[0], branches: [], categories: CATEGORIES,
      products: [PRODUCTS[0]], promotions: [],
    };
    expect(initialCartForProduct(open, 'p-cafe'))
      .toEqual([{ productId: 'p-cafe', variantId: null, extraIds: [], quantity: 1 }]);
    expect(initialCartForProduct(open, 'no-existe')).toEqual([]);
    expect(initialCartForProduct(open, null)).toEqual([]);
    const closed = { ...open, store: { ...STORES[0], isOpen: false } };
    expect(initialCartForProduct(closed, 'p-cafe')).toEqual([]);
  });

  it('demo de comida etiquetada como ejemplo', () => {
    const demo = demoFoodMarketplace();
    expect(demo.foodProducts.length).toBeGreaterThan(0);
    expect(demo.foodProducts.every((i) => i.product.name.includes('ejemplo')))
      .toBe(true);
    expect(demo.foodProducts.every((i) => isFoodSector(i.store.sector))).toBe(true);
  });
});
