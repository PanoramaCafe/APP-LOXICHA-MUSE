import { describe, expect, it } from 'vitest';
import {
  buildFoodProducts, businessAccessLink, demoFoodMarketplace,
  filterFoodProducts, filterHomeFoodProducts, filterHomeStores,
  filterMarketStores, foodCategories, HOME_MODES,
  initialCartForProduct, isFoodSector, predominantZone, sectorGroup,
  storeActionChips, storeMatchesHomeFilters, storesInGroup,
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
      .toEqual({ href: '/soy-negocio', label: 'Soy negocio' });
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

  it('modos por giro: servicios incluye salud y eventos es corto', () => {
    expect(HOME_MODES.map((m) => m.label))
      .toEqual(['Comida', 'Servicios', 'Alojamiento', 'Eventos']);
    expect(HOME_MODES[0].href).toBe('/');
    // Un consultorio (Integra+) se encuentra en Servicios, no solo en salud.
    expect(storesInGroup(STORES, 'servicios').map((s) => s.slug))
      .toEqual(['dental']);
    expect(filterMarketStores(STORES, { group: 'servicios' })
      .map((s) => s.slug)).toEqual(['dental']);
    expect(sectorGroup('eventos')?.sectors).toEqual(['entretenimiento']);
    expect(sectorGroup('salud')?.label).toBe('Salud y belleza');
    expect(sectorGroup('no-existe')).toBeNull();
  });

  it('zona predominante de los negocios publicados, sin inventar', () => {
    expect(predominantZone(STORES)).toBe('San Agustín Loxicha');
    expect(predominantZone([
      store({ slug: 'a', municipality: 'San Bartolomé Loxicha' }),
      store({ slug: 'b', municipality: 'San Agustín Loxicha' }),
      store({ slug: 'c', municipality: 'San Bartolomé Loxicha' }),
    ])).toBe('San Bartolomé Loxicha');
    // Empate: orden alfabético; sin municipio manda la localidad.
    expect(predominantZone([
      store({ slug: 'a', municipality: null, locality: 'Zimatlán' }),
      store({ slug: 'b', municipality: null, locality: 'Ayoquezco' }),
    ])).toBe('Ayoquezco');
    expect(predominantZone([])).toBeNull();
    expect(predominantZone([
      store({ slug: 'a', municipality: null, locality: null }),
    ])).toBeNull();
  });

  it('filtros en píldoras sobre negocios y comida, con datos reales', () => {
    const cafe = STORES[0]; // abierto, acepta pedidos, pick up
    const dental = {
      ...STORES[2], agendaEnabled: true, acceptsOnlineAppointments: true,
      // Banderas viejas de comida en un consultorio: no crean pedidos.
      acceptsPublicRequests: true, offersPickup: true, offersDineIn: true,
    };
    const closed = STORES[1];
    expect(storeMatchesHomeFilters(cafe, ['abiertos', 'pedidos', 'recoger']))
      .toBe(true);
    expect(storeMatchesHomeFilters(cafe, ['cita'])).toBe(false);
    expect(storeMatchesHomeFilters(dental, ['cita'])).toBe(true);
    expect(storeMatchesHomeFilters(dental, ['pedidos'])).toBe(false);
    expect(storeMatchesHomeFilters(dental, ['recoger'])).toBe(false);
    expect(storeMatchesHomeFilters(closed, ['abiertos'])).toBe(false);
    expect(storeMatchesHomeFilters(closed, ['pedidos'])).toBe(false);
    expect(storeMatchesHomeFilters(cafe, [])).toBe(true);
    // Comunidad: todos los giros, filtrados por píldora y búsqueda.
    const all = [cafe, closed, dental, STORES[3], STORES[4]];
    expect(filterHomeStores(all, { homeFilters: ['cita'] })
      .map((s) => s.slug)).toEqual(['dental']);
    expect(filterHomeStores(all, { homeFilters: ['abiertos'] })
      .map((s) => s.slug)).not.toContain('tacos');
    expect(filterHomeStores(all, { query: 'hotel' })
      .map((s) => s.slug)).toEqual(['hotel']);
    // Comida para ti: la píldora de cita deja la comida fuera.
    const items = buildFoodProducts(STORES, PRODUCTS, CATEGORIES);
    expect(filterHomeFoodProducts(items, { homeFilters: ['recoger'] })
      .map((i) => i.product.id)).toEqual(['p-cafe']);
    expect(filterHomeFoodProducts(items, { homeFilters: ['cita'] }))
      .toEqual([]);
    expect(filterHomeFoodProducts(items, { category: 'Tacos' })
      .map((i) => i.product.id)).toEqual(['p-taco']);
  });

  it('chips de acción por giro: solo lo que hoy se puede hacer', () => {
    expect(storeActionChips(STORES[0]))
      .toEqual(['Acepta pedidos · Pick up']);
    expect(storeActionChips({
      ...STORES[0], offersDelivery: true, offersDineIn: true,
    })).toEqual(['Acepta pedidos · Domicilio · Pick up · Comer dentro']);
    // Cerrado: sin chip de pedidos, la insignia Cerrado lo dice.
    expect(storeActionChips(STORES[1])).toEqual([]);
    // Consultorio con agenda: Agendar cita, nunca pedidos/pick up.
    expect(storeActionChips({
      ...STORES[2], agendaEnabled: true, acceptsOnlineAppointments: true,
      acceptsPublicRequests: true, offersPickup: true,
    })).toEqual(['Agendar cita']);
    // Consultorio sin agenda en línea: sin chip (no se inventa).
    expect(storeActionChips(STORES[2])).toEqual([]);
    expect(storeActionChips({
      ...STORES[3], lodgingEnabled: true, acceptsOnlineLodging: true,
    })).toEqual(['Reservar']);
    expect(storeActionChips(store({
      slug: 'foro', sector: 'entretenimiento',
      eventsEnabled: true, acceptsOnlineEvents: true,
    }))).toEqual(['Boletos']);
    // Mixto explícito: su acción principal va primero.
    expect(storeActionChips({
      ...STORES[0], agendaEnabled: true, acceptsOnlineAppointments: true,
    })).toEqual(['Acepta pedidos · Pick up', 'Agendar cita']);
  });

  it('demo de comida etiquetada como ejemplo', () => {
    const demo = demoFoodMarketplace();
    expect(demo.foodProducts.length).toBeGreaterThan(0);
    expect(demo.foodProducts.every((i) => i.product.name.includes('ejemplo')))
      .toBe(true);
    expect(demo.foodProducts.every((i) => isFoodSector(i.store.sector))).toBe(true);
  });
});
