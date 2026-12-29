import { describe, expect, it } from 'vitest';
import {
  activePromotions, demoMarketCatalog, filterMarketStores, mapMarketProduct,
  mapMarketStore, marketMunicipalities, marketSectors, sortMarketStores,
  type MarketStore,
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

const STORES: MarketStore[] = [
  store({ slug: 'cerrada', name: 'Abarrotes Cerrado', sector: 'abarrotes', isOpen: false }),
  store({ slug: 'cafe', name: 'Panorama Café', sector: 'cafeteria', description: 'Café y antojitos' }),
  store({ slug: 'papeleria', name: 'Papelería Sol', sector: 'papeleria', municipality: 'San Bartolomé Loxicha' }),
];

describe('marketplace: orden y filtros', () => {
  it('pone las tiendas abiertas primero y luego orden alfabético', () => {
    expect(sortMarketStores(STORES).map((s) => s.slug))
      .toEqual(['cafe', 'papeleria', 'cerrada']);
  });

  it('busca sin importar acentos ni mayúsculas', () => {
    expect(filterMarketStores(STORES, { query: 'cafe' }).map((s) => s.slug)).toEqual(['cafe']);
    expect(filterMarketStores(STORES, { query: 'PAPELERÍA' }).map((s) => s.slug)).toEqual(['papeleria']);
    expect(filterMarketStores(STORES, { query: 'san agustin' }).map((s) => s.slug))
      .toEqual(['cafe', 'cerrada']);
  });

  it('filtra por sector, municipio y solo abiertas', () => {
    expect(filterMarketStores(STORES, { sector: 'abarrotes' }).map((s) => s.slug)).toEqual(['cerrada']);
    expect(filterMarketStores(STORES, { municipality: 'San Bartolomé Loxicha' }).map((s) => s.slug))
      .toEqual(['papeleria']);
    expect(filterMarketStores(STORES, { onlyOpen: true }).map((s) => s.slug))
      .toEqual(['cafe', 'papeleria']);
    expect(filterMarketStores(STORES, { query: 'no existe' })).toEqual([]);
  });

  it('deriva chips de sector y municipio sin duplicados', () => {
    expect(marketSectors(STORES)).toEqual(['abarrotes', 'cafeteria', 'papeleria']);
    expect(marketMunicipalities(STORES))
      .toEqual(['San Agustín Loxicha', 'San Bartolomé Loxicha']);
  });
});

describe('marketplace: mapeo de vistas públicas', () => {
  it('mapea la tienda pública sin campos internos', () => {
    const mapped = mapMarketStore({
      id: '1', slug: 'panorama-cafe', name: 'Panorama Café', accent_color: null,
      sector: 'cafeteria', municipality: 'San Agustín Loxicha', locality: null,
      state: 'Oaxaca', public_description: 'Café', schedule: null, is_open: true,
      // Aunque la fila trajera campos internos, el mapeo no los expone.
      tax_rate: 0.16, phone: '555',
    });
    expect(mapped.isOpen).toBe(true);
    expect(mapped).not.toHaveProperty('tax_rate');
    expect(mapped).not.toHaveProperty('phone');
  });

  it('mapea precio numeric-como-string y no expone costo ni stock', () => {
    const mapped = mapMarketProduct({
      id: 'p1', store_id: '1', category_id: null, name: 'Café', description: '',
      kind: 'producto', price: '45.00', unit: 'pieza', image_url: null,
      cost: 14, sku: 'CAF-1',
    });
    expect(mapped.price).toBe(45);
    expect(mapped).not.toHaveProperty('cost');
    expect(mapped).not.toHaveProperty('sku');
  });

  it('solo promociones vigentes', () => {
    const at = new Date('2026-12-28T12:00:00Z');
    const promos = [
      { id: 'a', storeId: '1', name: 'Vigente', description: '', discountType: 'porcentaje' as const, discountValue: 10, startsAt: null, endsAt: null },
      { id: 'b', storeId: '1', name: 'Vencida', description: '', discountType: 'porcentaje' as const, discountValue: 10, startsAt: null, endsAt: '2026-12-01T00:00:00Z' },
      { id: 'c', storeId: '1', name: 'Futura', description: '', discountType: 'monto' as const, discountValue: 20, startsAt: '2027-01-01T00:00:00Z', endsAt: null },
    ];
    expect(activePromotions(promos, at).map((p) => p.id)).toEqual(['a']);
  });

  it('el catálogo demo está etiquetado como ejemplo', () => {
    const catalog = demoMarketCatalog('panorama-cafe-demo');
    expect(catalog?.store.name).toContain('ejemplo');
    expect(demoMarketCatalog('no-existe')).toBeNull();
  });
});
