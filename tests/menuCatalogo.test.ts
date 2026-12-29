import { describe, expect, it } from 'vitest';
import panoramaCsv from '../docs/menus/panorama-cafe-2026.csv?raw';
import {
  applyImportPlanDemo, CSV_TEMPLATE, exportCatalogCsv, fromPrice,
  importSummaryText, parseCsvRows, parseImportCsv, planImport,
  variantFinalPrice, variantPriceDelta,
} from '../src/modules/productos/catalogo';
import { catalogLabel, isFoodSector } from '../src/shared/catalogLabels';
import {
  addToCart, buildPublicRequestPayload, cartTotal, marketFromPrice,
  setCartQuantity, validatePublicRequest,
  type MarketProduct, type MarketStore,
} from '../src/infrastructure/marketplace';
import type { Category, DB, Product } from '../src/domain/types';
import { seedDB } from '../src/infrastructure/seed';

const CATEGORIES: Category[] = [
  { id: 'cat-1', tenantId: 't1', name: 'Alitas', active: true },
  { id: 'cat-2', tenantId: 't1', name: 'Bebidas', active: true },
];
const PRODUCTS: Product[] = [
  {
    id: 'p-alitas', tenantId: 't1', categoryId: 'cat-1', name: 'Alitas',
    description: 'Con salsa, papitas', kind: 'producto', sku: '', price: 100,
    cost: 0, stock: 0, minStock: 0, unit: 'orden', available: true,
    active: true,
    variants: [
      { id: 'v5', tenantId: 't1', productId: 'p-alitas', name: '5 piezas', price: 100, available: true, active: true, sortOrder: 0 },
      { id: 'v7', tenantId: 't1', productId: 'p-alitas', name: '7 piezas', price: 125, available: true, active: true, sortOrder: 1 },
      { id: 'v10', tenantId: 't1', productId: 'p-alitas', name: '10 piezas', price: 175, available: false, active: true, sortOrder: 2 },
    ], extras: [],
  },
  {
    id: 'p-cafe', tenantId: 't1', categoryId: 'cat-2', name: 'Café americano',
    description: '', kind: 'producto', sku: '', price: 35, cost: 0, stock: 0,
    minStock: 0, unit: 'pieza', available: false, active: true, variants: [], extras: [],
  },
];

describe('etiqueta Menú/Catálogo por giro', () => {
  it('comida dice Menú y otros giros Catálogo, con acentos/mayúsculas', () => {
    expect(catalogLabel('cafeteria')).toBe('Menú');
    expect(catalogLabel('Cafetería')).toBe('Menú');
    expect(catalogLabel('restaurante')).toBe('Menú');
    expect(catalogLabel('bar')).toBe('Menú');
    expect(catalogLabel('papeleria')).toBe('Catálogo');
    expect(catalogLabel('hotel')).toBe('Catálogo');
    expect(isFoodSector(' Comida ')).toBe(true);
  });
});

describe('variantes: precio final, delta y «desde»', () => {
  it('convierte precio final ↔ delta sin perder centavos', () => {
    expect(variantPriceDelta(100, 125)).toBe(25);
    expect(variantFinalPrice(100, 25)).toBe(125);
    expect(variantPriceDelta(35.5, 45.25)).toBe(9.75);
    expect(variantFinalPrice(35.5, 9.75)).toBe(45.25);
  });
  it('desde = menor variante disponible; sin disponibles, precio base', () => {
    expect(fromPrice(PRODUCTS[0])).toBe(100);
    const sinCinco = {
      ...PRODUCTS[0],
      variants: PRODUCTS[0].variants.map((v) => (
        v.id === 'v5' ? { ...v, available: false } : v)),
    };
    expect(fromPrice(sinCinco)).toBe(125);
    const ninguna = {
      ...PRODUCTS[0],
      variants: PRODUCTS[0].variants.map((v) => ({ ...v, available: false })),
    };
    expect(fromPrice(ninguna)).toBe(100);
    expect(fromPrice(PRODUCTS[1])).toBe(35);
  });
});

describe('CSV: parseo robusto', () => {
  it('comillas con comas, comillas escapadas, CRLF y BOM de Excel', () => {
    const text = '\uFEFFcategoria,producto,descripcion,precio,disponible,variante,precio_variante,disponible_variante\r\n'
      + 'Alitas,Alitas,"Con salsa, papitas y ""dip""",100,si,7 piezas,125,si\r\n';
    const parsed = parseImportCsv(text);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows[0].description).toBe('Con salsa, papitas y "dip"');
    expect(parsed.rows[0].variantPrice).toBe(125);
  });
  it('separador punto y coma con precio decimal con coma', () => {
    const text = 'categoria;producto;descripcion;precio;disponible;variante;precio_variante;disponible_variante\n'
      + 'Bebidas;Café;;35,50;si;;;\n';
    const parsed = parseImportCsv(text);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows[0].price).toBe(35.5);
  });
  it('errores por fila en español: precio, nombre vacío, duplicado', () => {
    const text = [
      'categoria,producto,descripcion,precio,disponible,variante,precio_variante,disponible_variante',
      'Bebidas,Café,,abc,si,,,',
      'Bebidas,,,35,si,,,',
      'Alitas,Alitas,,100,si,7 piezas,125,si',
      'alitas,ALITAS,,100,si,7 Piezas,130,si',
      'Bebidas,Té,,25,quizas,,,',
      'Bebidas,Chocolate,,50,si,,60,si',
    ].join('\n');
    const parsed = parseImportCsv(text);
    expect(parsed.rows).toHaveLength(1);
    expect(parsed.errors.map((e) => e.line)).toEqual([2, 3, 5, 6, 7]);
    expect(parsed.errors[0].message).toContain('Precio inválido');
    expect(parsed.errors[1].message).toContain('vacío');
    expect(parsed.errors[2].message).toContain('Duplicado');
  });
  it('encabezado sin columnas obligatorias se explica', () => {
    const parsed = parseImportCsv('nombre,costo\nCafé,10\n');
    expect(parsed.rows).toEqual([]);
    expect(parsed.errors[0].message).toContain('plantilla');
  });
  it('parseCsvRows conserva saltos dentro de comillas', () => {
    expect(parseCsvRows('a,b\n"x\ny",2\n')).toEqual([['a', 'b'], ['x\ny', '2']]);
  });
});

describe('exportar → importar (roundtrip) y plan', () => {
  it('exporta una fila por variante y reimporta igual', () => {
    const csv = exportCatalogCsv(CATEGORIES, PRODUCTS);
    const parsed = parseImportCsv(csv);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows).toHaveLength(4); // 3 variantes + café sin variante
    const plan = planImport(parsed, CATEGORIES, PRODUCTS);
    expect(plan.summary).toMatchObject({
      newProducts: 0, updatedProducts: 2, newVariants: 0,
      updatedVariants: 3, newCategories: 0,
    });
    const alitas = plan.products.find((p) => p.product === 'Alitas')!;
    expect(alitas.variants.map((v) => [v.name, v.price, v.available]))
      .toEqual([['5 piezas', 100, true], ['7 piezas', 125, true], ['10 piezas', 175, false]]);
  });
  it('actualiza por nombre+categoría sin acentos; crea lo nuevo', () => {
    const text = [
      'categoria,producto,descripcion,precio,disponible,variante,precio_variante,disponible_variante',
      'bebidas,cafe americano,,40,si,,,',
      'Postres,Flan,,45,si,,,',
    ].join('\n');
    const plan = planImport(parseImportCsv(text), CATEGORIES, PRODUCTS);
    expect(plan.summary).toMatchObject({
      newProducts: 1, updatedProducts: 1, newCategories: 1,
    });
    expect(plan.products[0].productId).toBe('p-cafe');
    expect(importSummaryText(plan.summary)).toContain('Nada se borra');
  });
  it('la plantilla de ejemplo es válida', () => {
    const parsed = parseImportCsv(CSV_TEMPLATE);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows.length).toBeGreaterThan(3);
  });
  it('aplicar en demo crea/actualiza y nunca borra lo ausente', () => {
    const db: DB = seedDB();
    const tenantId = db.tenants[0].id;
    const before = db.products.filter((p) => p.tenantId === tenantId).length;
    const text = [
      'categoria,producto,descripcion,precio,disponible,variante,precio_variante,disponible_variante',
      'Alimentos,Alitas (demo),Con la salsa de tu preferencia,100,si,5 piezas,100,si',
      'Alimentos,Alitas (demo),Con la salsa de tu preferencia,100,si,7 piezas,130,si',
      'Nueva,Producto nuevo,,50,si,,,',
    ].join('\n');
    const plan = planImport(
      parseImportCsv(text),
      db.categories.filter((c) => c.tenantId === tenantId),
      db.products.filter((p) => p.tenantId === tenantId));
    applyImportPlanDemo(db, tenantId, plan);
    const after = db.products.filter((p) => p.tenantId === tenantId);
    expect(after.length).toBe(before + 1);
    const alitas = after.find((p) => p.name === 'Alitas (demo)')!;
    // 7 piezas actualizada a 130; 10 piezas ausente se conserva.
    expect(alitas.variants.find((v) => v.name === '7 piezas')?.price).toBe(130);
    expect(alitas.variants.some((v) => v.name === '10 piezas')).toBe(true);
  });
});

const STORE: MarketStore = {
  id: 's1', slug: 'panorama-cafe', name: 'Panorama Café', accentColor: null,
  sector: 'cafeteria', municipality: 'San Agustín Loxicha', locality: null,
  state: 'Oaxaca', description: '', schedule: null, isOpen: true,
  acceptsPublicRequests: true, paymentMethods: ['efectivo'],
    offersDelivery: false, deliveryFee: 0, deliveryMinimum: 0,
    deliveryZones: '', offersPickup: true, offersDineIn: false,
    prepTimeMinutes: null, contactPhone: null, contactWhatsapp: null,
};
const MARKET_PRODUCTS: MarketProduct[] = [
  {
    id: 'p-alitas', storeId: 's1', categoryId: null, name: 'Alitas',
    description: '', kind: 'producto', price: 100, unit: 'orden',
    imageUrl: null, available: true,
    variants: [
      { id: 'v5', productId: 'p-alitas', storeId: 's1', name: '5 piezas', price: 100, available: true, sortOrder: 0 },
      { id: 'v7', productId: 'p-alitas', storeId: 's1', name: '7 piezas', price: 125, available: true, sortOrder: 1 },
      { id: 'v10', productId: 'p-alitas', storeId: 's1', name: '10 piezas', price: 175, available: false, sortOrder: 2 },
    ], extras: [],
  },
  {
    id: 'p-pan', storeId: 's1', categoryId: null, name: 'Pan dulce',
    description: '', kind: 'producto', price: 25, unit: 'pieza',
    imageUrl: null, available: false, variants: [], extras: [],
  },
];

describe('carrito público con variantes', () => {
  it('líneas separadas por variante y total con precio de variante', () => {
    let cart = addToCart([], 'p-alitas', 'v5');
    cart = addToCart(cart, 'p-alitas', 'v7');
    cart = addToCart(cart, 'p-alitas', 'v7');
    expect(cart).toHaveLength(2);
    expect(cartTotal(cart, MARKET_PRODUCTS)).toBe(100 + 250);
    cart = setCartQuantity(cart, 'p-alitas', 0, 'v5');
    expect(cart).toEqual([{ productId: 'p-alitas', variantId: 'v7', extraIds: [], quantity: 2 }]);
    expect(marketFromPrice(MARKET_PRODUCTS[0])).toBe(100);
  });
  it('payload lleva variant_id y nunca precios', () => {
    const payload = buildPublicRequestPayload({
      storeSlug: 'panorama-cafe', customerName: 'Ana López',
      customerPhone: '9511234567', paymentMethod: 'efectivo',
      cart: [{ productId: 'p-alitas', variantId: 'v7', quantity: 1 }],
      idempotencyKey: 'clave-12345678',
    });
    expect(payload.p_items).toEqual([
      { product_id: 'p-alitas', variant_id: 'v7', quantity: 1 },
    ]);
  });
  it('validación rechaza no disponible, variante no disponible o ausente', () => {
    const base = {
      customerName: 'Ana López', customerPhone: '9511234567',
      paymentMethod: 'efectivo' as const, products: MARKET_PRODUCTS,
      store: STORE,
    };
    expect(validatePublicRequest({
      ...base, cart: [{ productId: 'p-alitas', variantId: 'v7', quantity: 1 }],
    })).toEqual([]);
    expect(validatePublicRequest({
      ...base, cart: [{ productId: 'p-alitas', quantity: 1 }],
    }).join(' ')).toContain('no está disponible');
    expect(validatePublicRequest({
      ...base, cart: [{ productId: 'p-alitas', variantId: 'v10', quantity: 1 }],
    }).join(' ')).toContain('no está disponible');
    expect(validatePublicRequest({
      ...base, cart: [{ productId: 'p-pan', quantity: 1 }],
    }).join(' ')).toContain('no está disponible');
  });
});


describe('menú real Panorama Café transcrito', () => {
  it('el CSV del PDF parsea sin errores: 125 productos, 10 variantes', () => {
    const parsed = parseImportCsv(panoramaCsv);
    expect(parsed.errors).toEqual([]);
    const plan = planImport(parsed, [], []);
    expect(plan.summary.newProducts).toBe(125);
    expect(plan.summary.newVariants).toBe(10);
    expect(plan.summary.newCategories).toBe(21);
    const alitas = plan.products.find((p) => p.product === 'Alitas')!;
    expect(alitas.variants.map((v) => [v.name, v.price])).toEqual([
      ['5 piezas', 100], ['7 piezas', 125], ['10 piezas', 175],
    ]);
  });
});
