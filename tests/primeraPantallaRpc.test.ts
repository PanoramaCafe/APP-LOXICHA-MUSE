// Primera pantalla en una sola RPC (migración 025, 30-dic-2026):
// mapeo de get_food_home a la forma de siempre y respaldo honesto si
// la migración aún no está aplicada (solo ese error cae a vistas).
import { describe, expect, it } from 'vitest';
import {
  isMissingFoodHomeRpcError, mapFoodHomeRpc, marketFromPrice,
} from '../src/infrastructure/marketplace';

const storeRow = (patch: Record<string, unknown>) => ({
  id: 'cafe', slug: 'panorama-cafe', name: 'Panorama Café',
  sector: 'cafeteria', municipality: 'San Agustín Loxicha',
  locality: 'Barrio Santa María', is_open: true,
  accepts_public_requests: true, public_payment_methods: ['efectivo'],
  offers_pickup: true, ...patch,
});

describe('get_food_home: mapeo a la primera pantalla', () => {
  it('tiendas de todos los giros, comida con variantes y elecciones', () => {
    const home = mapFoodHomeRpc({
      stores: [
        storeRow({}),
        storeRow({
          id: 'dental', slug: 'integra', name: 'Integra+',
          sector: 'consultorio', accepts_public_requests: false,
          offers_pickup: false,
        }),
      ],
      products: [{
        id: 'alitas', store_id: 'cafe', category_id: 'cat-1',
        name: 'Alitas', description: '', kind: 'producto', price: 100,
        unit: 'orden', image_url: null, is_available: true,
        is_featured: true,
      }],
      categories: [{
        id: 'cat-1', store_id: 'cafe', name: 'Comida', sort_order: 0,
        image_url: null,
      }],
      variants: [{
        id: 'v5', product_id: 'alitas', store_id: 'cafe',
        name: '5 piezas', price: 100, is_available: true, sort_order: 0,
      }, {
        id: 'v7', product_id: 'alitas', store_id: 'cafe',
        name: '7 piezas', price: 125, is_available: true, sort_order: 1,
      }],
      choice_groups: [{
        id: 'g1', store_id: 'cafe', product_id: 'alitas',
        name: 'Elige tu salsa', kitchen_label: 'salsa',
        is_required: true, min_selections: 1, max_selections: 1,
        sort_order: 0,
      }],
      choice_options: [{
        id: 'o1', store_id: 'cafe', product_id: 'alitas', group_id: 'g1',
        name: 'BBQ', price: 0, is_available: true, sort_order: 0,
      }, {
        id: 'o2', store_id: 'cafe', product_id: 'alitas', group_id: 'g1',
        name: 'Mango habanero', price: 15, is_available: true,
        sort_order: 1,
      }],
      choice_variant_limits: [],
      promotions: [{
        id: 'promo-1', store_id: 'cafe', name: 'Promo', description: '',
        discount_type: 'porcentaje', discount_value: 10,
        starts_at: null, ends_at: null,
      }],
    });

    expect(home.stores.map((s) => s.slug))
      .toEqual(['panorama-cafe', 'integra']);
    expect(home.foodProducts).toHaveLength(1);
    expect(home.foodProducts[0].categoryName).toBe('Comida');
    expect(home.foodProducts[0].product.featured).toBe(true);
    // Precio «desde» igual que por vistas: variante menor + elección
    // obligatoria más barata (BBQ $0).
    expect(marketFromPrice(home.foodProducts[0].product)).toBe(100);
    expect(home.promotions).toHaveLength(1);
    expect(home.promotions[0].storeSlug).toBe('panorama-cafe');
  });

  it('respuesta vacía o parcial no inventa datos', () => {
    const home = mapFoodHomeRpc({ stores: [], products: [] });
    expect(home.stores).toEqual([]);
    expect(home.foodProducts).toEqual([]);
    expect(home.promotions).toEqual([]);
    expect(() => mapFoodHomeRpc(null)).toThrow(/formato inesperado/);
  });
});

describe('respaldo si la migración 025 aún no está aplicada', () => {
  it('solo «función no existe» cae al camino de vistas', () => {
    expect(isMissingFoodHomeRpcError({ code: 'PGRST202' })).toBe(true);
    expect(isMissingFoodHomeRpcError({
      code: 'PGRST202',
      message: 'Could not find the function public.get_food_home '
        + 'in the schema cache',
    })).toBe(true);
    expect(isMissingFoodHomeRpcError({ code: '42883' })).toBe(true);
  });

  it('red o permisos NO se disfrazan de respaldo', () => {
    expect(isMissingFoodHomeRpcError(
      new Error('Failed to fetch'))).toBe(false);
    expect(isMissingFoodHomeRpcError({
      code: '42501', message: 'permission denied for function get_food_home',
    })).toBe(false);
    expect(isMissingFoodHomeRpcError(null)).toBe(false);
  });
});
