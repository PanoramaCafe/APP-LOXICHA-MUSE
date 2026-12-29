// Grupos de elección del cliente (migración 013): reglas puras, carrito,
// payload público y CSV. Ejemplos reales: Alitas (salsa según tamaño) y
// Malteadas (sabor requerido; Gansito +$15 según menú real).
import { describe, expect, it } from 'vitest';
import {
  buildChoicesPayload, choiceInstruction, choiceSnapshot,
  choiceSnapshotLabel, choicesPrice, effectiveMaxSelections,
  pruneSelectionsForVariant, requiredChoicesFromPrice, toggleChoiceOption,
  validateChoiceSelections,
} from '../src/domain/choiceGroups';
import { orderLineLabel } from '../src/domain/orderFlow';
import type {
  Category, Product, ProductChoiceGroup,
} from '../src/domain/types';
import {
  addToCart, buildPublicRequestPayload, cartLineDetails, cartLineKey,
  cartTotal, cartVariantQuantity, decrementCartVariant,
  demoMarketCatalog, initialCartForProduct, marketFromPrice,
  updateCartLineChoices, validatePublicRequest,
  type CartLine, type MarketProduct, type MarketStore,
} from '../src/infrastructure/marketplace';
import {
  CSV_TEMPLATE, exportCatalogCsv, parseImportCsv, planImport,
} from '../src/modules/productos/catalogo';
import panoramaAgrupadoCsv from '../docs/menus/panorama-cafe-2026-agrupado.csv?raw';

const opt = (
  id: string, productId: string, groupId: string, name: string,
  price = 0, available = true, sortOrder = 0,
) => ({
  id, tenantId: 's1', productId, groupId, name, price, available,
  active: true, sortOrder,
});

const SALSAS: ProductChoiceGroup = {
  id: 'g-salsas', tenantId: 's1', productId: 'p-alitas',
  name: 'Elige tu salsa', kitchenLabel: 'Salsas', required: true,
  minSelections: 1, maxSelections: 2,
  variantMax: { 'v-5': 1, 'v-7': 2, 'v-10': 2 },
  options: [
    opt('o-bbq', 'p-alitas', 'g-salsas', 'BBQ miel', 0, true, 0),
    opt('o-buffalo', 'p-alitas', 'g-salsas', 'Buffalo clásica', 0, true, 1),
    opt('o-habanero', 'p-alitas', 'g-salsas', 'habanero', 0, false, 2),
  ],
  active: true, sortOrder: 0,
};
const SABOR: ProductChoiceGroup = {
  id: 'g-sabor', tenantId: 's1', productId: 'p-malteadas',
  name: 'Elige tu sabor', kitchenLabel: '', required: true,
  minSelections: 1, maxSelections: 1, variantMax: {},
  options: [
    opt('o-fresa', 'p-malteadas', 'g-sabor', 'fresa', 0, true, 0),
    opt('o-vainilla', 'p-malteadas', 'g-sabor', 'vainilla', 0, true, 1),
    opt('o-gansito', 'p-malteadas', 'g-sabor', 'Gansito', 15, true, 2),
  ],
  active: true, sortOrder: 0,
};

const ALITAS: MarketProduct = {
  id: 'p-alitas', storeId: 's1', categoryId: null, name: 'Alitas',
  description: 'Con papitas', kind: 'producto', price: 100, unit: 'orden',
  imageUrl: null, available: true,
  variants: [
    { id: 'v-5', productId: 'p-alitas', storeId: 's1', name: '5 piezas', price: 100, available: true, sortOrder: 0 },
    { id: 'v-7', productId: 'p-alitas', storeId: 's1', name: '7 piezas', price: 125, available: true, sortOrder: 1 },
    { id: 'v-10', productId: 'p-alitas', storeId: 's1', name: '10 piezas', price: 175, available: true, sortOrder: 2 },
  ],
  extras: [], choiceGroups: [SALSAS],
};
const MALTEADAS: MarketProduct = {
  id: 'p-malteadas', storeId: 's1', categoryId: null, name: 'Malteadas',
  description: 'Elaboradas con helado.', kind: 'producto', price: 40,
  unit: 'pieza', imageUrl: null, available: true, variants: [], extras: [],
  choiceGroups: [SABOR],
};
const PRODUCTS = [ALITAS, MALTEADAS];
const STORE: MarketStore = {
  id: 's1', slug: 'panorama-cafe', name: 'Panorama Café', accentColor: null,
  sector: 'cafeteria', municipality: 'San Agustín Loxicha', locality: null,
  state: 'Oaxaca', description: '', schedule: null, isOpen: true,
  acceptsPublicRequests: true, paymentMethods: ['efectivo'],
  offersDelivery: false, deliveryFee: 0, deliveryMinimum: 0,
  deliveryZones: '', offersPickup: true, offersDineIn: false,
  prepTimeMinutes: 20, contactPhone: null, contactWhatsapp: null,
};

describe('reglas de elección (lógica pura)', () => {
  it('máximo según variante: 5 piezas → 1 salsa; 7/10 → 2', () => {
    expect(effectiveMaxSelections(SALSAS, 'v-5')).toBe(1);
    expect(effectiveMaxSelections(SALSAS, 'v-7')).toBe(2);
    expect(effectiveMaxSelections(SALSAS, 'v-10')).toBe(2);
    expect(effectiveMaxSelections(SALSAS, null)).toBe(2);
    expect(effectiveMaxSelections(SABOR, null)).toBe(1);
  });

  it('contador claro para el cliente', () => {
    expect(choiceInstruction(SALSAS, 'v-5', 0)).toBe('Elige 1 salsa (0 de 1)');
    expect(choiceInstruction(SALSAS, 'v-7', 1))
      .toBe('Elige hasta 2 salsas (1 de 2)');
    expect(choiceInstruction(SABOR, null, 0)).toBe('Elige 1 sabor (0 de 1)');
  });

  it('máximo 1 reemplaza como radio; máximo 2 bloquea la tercera', () => {
    expect(toggleChoiceOption(SABOR, null, ['o-fresa'], 'o-vainilla'))
      .toEqual(['o-vainilla']);
    expect(toggleChoiceOption(SALSAS, 'v-7', ['o-bbq', 'o-buffalo'], 'o-x'))
      .toEqual(['o-bbq', 'o-buffalo']);
    expect(toggleChoiceOption(SALSAS, 'v-5', ['o-bbq'], 'o-buffalo'))
      .toEqual(['o-buffalo']);
    // Tocar la elegida la desmarca.
    expect(toggleChoiceOption(SALSAS, 'v-7', ['o-bbq'], 'o-bbq')).toEqual([]);
  });

  it('al bajar de 7 a 5 piezas se recorta a la primera salsa', () => {
    expect(pruneSelectionsForVariant([SALSAS], 'v-5', [
      { groupId: 'g-salsas', optionIds: ['o-bbq', 'o-buffalo'] },
    ])).toEqual([{ groupId: 'g-salsas', optionIds: ['o-bbq'] }]);
  });

  it('validación: falta requerida, excede máximo, ajena y no disponible', () => {
    expect(validateChoiceSelections('Alitas', [SALSAS], 'v-5', []))
      .toEqual([expect.stringContaining('Elige 1 salsa')]);
    expect(validateChoiceSelections('Alitas', [SALSAS], 'v-5', [
      { groupId: 'g-salsas', optionIds: ['o-bbq', 'o-buffalo'] },
    ])).toEqual([expect.stringContaining('permite hasta 1')]);
    expect(validateChoiceSelections('Malteadas', [SABOR], null, [
      { groupId: 'g-sabor', optionIds: ['o-fresa', 'o-vainilla'] },
    ])).toEqual([expect.stringContaining('permite hasta 1')]);
    expect(validateChoiceSelections('Alitas', [SALSAS], 'v-7', [
      { groupId: 'g-salsas', optionIds: ['o-fresa'] },
    ])).toEqual([expect.stringContaining('ya no está disponible')]);
    expect(validateChoiceSelections('Alitas', [SALSAS], 'v-7', [
      { groupId: 'g-salsas', optionIds: ['o-habanero'] },
    ])).toEqual([expect.stringContaining('ya no está disponible')]);
    expect(validateChoiceSelections('Alitas', [SALSAS], 'v-7', [
      { groupId: 'g-salsas', optionIds: ['o-bbq', 'o-buffalo'] },
    ])).toEqual([]);
  });

  it('precio, snapshot y etiqueta para cocina', () => {
    const sel = [{ groupId: 'g-salsas', optionIds: ['o-buffalo', 'o-bbq'] }];
    expect(choicesPrice([SALSAS], sel)).toBe(0);
    expect(choicesPrice([SABOR], [
      { groupId: 'g-sabor', optionIds: ['o-gansito'] },
    ])).toBe(15);
    // Snapshot en orden del menú, no en orden de toque.
    const snapshot = choiceSnapshot([SALSAS], sel);
    expect(choiceSnapshotLabel(snapshot))
      .toBe('Salsas: BBQ miel, Buffalo clásica');
    expect(choiceSnapshotLabel(choiceSnapshot([SABOR], [
      { groupId: 'g-sabor', optionIds: ['o-fresa'] },
    ]))).toBe('fresa');
    expect(orderLineLabel({
      name: 'Alitas', variantName: '7 piezas', choices: snapshot,
    })).toBe('Alitas · 7 piezas · Salsas: BBQ miel, Buffalo clásica');
    expect(orderLineLabel({
      name: 'Malteadas',
      choices: choiceSnapshot([SABOR], [
        { groupId: 'g-sabor', optionIds: ['o-fresa'] },
      ]),
    })).toBe('Malteadas · fresa');
  });

  it('payload solo ids y precio «desde» con obligatorias', () => {
    expect(buildChoicesPayload([
      { groupId: 'g-sabor', optionIds: ['o-gansito'] },
    ])).toEqual([{ group_id: 'g-sabor', option_ids: ['o-gansito'] }]);
    // Sabor incluido no mueve el desde; Gansito +$15 no es el mínimo.
    expect(requiredChoicesFromPrice([SABOR])).toBe(0);
    expect(marketFromPrice(MALTEADAS)).toBe(40);
    expect(marketFromPrice(ALITAS)).toBe(100);
  });
});

describe('carrito con elecciones', () => {
  const bbq = [{ groupId: 'g-salsas', optionIds: ['o-bbq'] }];
  const buffalo = [{ groupId: 'g-salsas', optionIds: ['o-buffalo'] }];

  it('misma variante con salsas distintas son líneas distintas', () => {
    let cart: CartLine[] = [];
    cart = addToCart(cart, 'p-alitas', 'v-7', [], undefined, bbq);
    cart = addToCart(cart, 'p-alitas', 'v-7', [], undefined,
      [{ groupId: 'g-salsas', optionIds: ['o-bbq', 'o-buffalo'] }]);
    cart = addToCart(cart, 'p-alitas', 'v-7', [], undefined, bbq);
    expect(cart).toHaveLength(2);
    expect(cartVariantQuantity(cart, 'p-alitas', 'v-7')).toBe(3);
    expect(cartTotal(cart, PRODUCTS)).toBe(375);
    const labels = cartLineDetails(cart, PRODUCTS).map((d) => d.label);
    expect(labels).toContain('Alitas · 7 piezas · Salsas: BBQ miel');
    expect(labels).toContain(
      'Alitas · 7 piezas · Salsas: BBQ miel, Buffalo clásica');
    // Stepper − quita de la última línea agregada de ese tamaño.
    cart = decrementCartVariant(cart, 'p-alitas', 'v-7');
    expect(cartVariantQuantity(cart, 'p-alitas', 'v-7')).toBe(2);
  });

  it('corregir elecciones fusiona si choca con otra línea igual', () => {
    let cart: CartLine[] = [];
    cart = addToCart(cart, 'p-alitas', 'v-5', [], undefined, bbq);
    cart = addToCart(cart, 'p-alitas', 'v-5', [], undefined, buffalo);
    cart = updateCartLineChoices(cart, cartLineKey(cart[1]), { choices: bbq });
    expect(cart).toHaveLength(1);
    expect(cart[0].quantity).toBe(2);
    expect(cartTotal(cart, PRODUCTS)).toBe(200);
  });

  it('malteada Gansito suma +$15; fresa no suma', () => {
    let cart: CartLine[] = [];
    cart = addToCart(cart, 'p-malteadas', null, [], undefined,
      [{ groupId: 'g-sabor', optionIds: ['o-gansito'] }]);
    cart = addToCart(cart, 'p-malteadas', null, [], undefined,
      [{ groupId: 'g-sabor', optionIds: ['o-fresa'] }]);
    expect(cartTotal(cart, PRODUCTS)).toBe(95);
    const details = cartLineDetails(cart, PRODUCTS);
    expect(details[0].unitPrice).toBe(55);
    expect(details[0].choicesPrice).toBe(15);
    expect(details[1].unitPrice).toBe(40);
  });

  it('producto con elecciones no se autoagrega al abrir su enlace', () => {
    const catalog = {
      store: STORE, branches: [], categories: [], products: PRODUCTS,
      promotions: [],
    };
    expect(initialCartForProduct(catalog, 'p-malteadas')).toEqual([]);
    expect(initialCartForProduct(catalog, 'p-alitas')).toEqual([]);
  });

  it('validación pública y payload sin precios', () => {
    const base = {
      store: STORE, products: PRODUCTS, customerName: 'Ana',
      customerPhone: '9510000000', paymentMethod: 'efectivo' as const,
      fulfillmentType: 'recoger' as const,
    };
    const sinSalsa = validatePublicRequest({
      ...base,
      cart: [{ productId: 'p-alitas', variantId: 'v-5', quantity: 1 }],
    });
    expect(sinSalsa.join(' ')).toContain('Elige 1 salsa');
    const excede = validatePublicRequest({
      ...base,
      cart: [{
        productId: 'p-alitas', variantId: 'v-5', quantity: 1,
        choices: [{ groupId: 'g-salsas', optionIds: ['o-bbq', 'o-buffalo'] }],
      }],
    });
    expect(excede.join(' ')).toContain('permite hasta 1');
    const cart: CartLine[] = [{
      productId: 'p-malteadas', variantId: null, quantity: 2,
      choices: [{ groupId: 'g-sabor', optionIds: ['o-gansito'] }],
    }];
    expect(validatePublicRequest({ ...base, cart })).toEqual([]);
    const payload = buildPublicRequestPayload({
      storeSlug: 'panorama-cafe', customerName: 'Ana',
      customerPhone: '9510000000', paymentMethod: 'efectivo',
      cart, fulfillmentType: 'recoger', idempotencyKey: 'k1',
    });
    const items = payload.p_items as Record<string, unknown>[];
    expect(items[0].choices)
      .toEqual([{ group_id: 'g-sabor', option_ids: ['o-gansito'] }]);
    expect(JSON.stringify(items)).not.toContain('price');
  });

  it('demo etiquetada trae alitas y malteadas de ejemplo', () => {
    const catalog = demoMarketCatalog('panorama-cafe-demo');
    const products = catalog?.products ?? [];
    const alitas = products.find((p) => p.name.includes('Alitas'));
    const malteadas = products.find((p) => p.name.includes('Malteadas'));
    expect(alitas?.choiceGroups?.[0]?.name).toBe('Elige tu salsa');
    expect(alitas?.choiceGroups?.[0]?.options).toHaveLength(15);
    expect(malteadas?.choiceGroups?.[0]?.name).toBe('Elige tu sabor');
    expect(malteadas?.price).toBe(40);
  });
});

describe('CSV con elecciones', () => {
  const categories: Category[] = [{
    id: 'c1', tenantId: 's1', name: 'Alitas y pollo', sortOrder: 0,
    active: true,
  } as Category];
  const product: Product = {
    id: 'p-alitas', tenantId: 's1', categoryId: 'c1', name: 'Alitas',
    description: 'Con papitas', kind: 'producto', sku: '', price: 100,
    cost: 0, stock: 0, minStock: 0, unit: 'orden', available: true,
    active: true,
    variants: [
      { id: 'v-5', tenantId: 's1', productId: 'p-alitas', name: '5 piezas', price: 100, available: true, active: true, sortOrder: 0 },
      { id: 'v-7', tenantId: 's1', productId: 'p-alitas', name: '7 piezas', price: 125, available: true, active: true, sortOrder: 1 },
      { id: 'v-10', tenantId: 's1', productId: 'p-alitas', name: '10 piezas', price: 175, available: true, active: true, sortOrder: 2 },
    ] as Product['variants'],
    extras: [], choiceGroups: [SALSAS],
  };

  it('exportar → importar conserva grupo, opciones y límites', () => {
    const csv = exportCatalogCsv(categories, [product]);
    const parsed = parseImportCsv(csv);
    expect(parsed.errors).toEqual([]);
    const plan = planImport(parsed, categories, []);
    expect(plan.summary.newChoiceGroups).toBe(1);
    expect(plan.summary.newChoiceOptions).toBe(3);
    const group = plan.products[0].choiceGroups?.[0];
    expect(group?.name).toBe('Elige tu salsa');
    expect(group?.min).toBe(1);
    expect(group?.max).toBe(2);
    expect(group?.variantLimits).toEqual([
      { variantName: '5 piezas', max: 1 },
      { variantName: '7 piezas', max: 2 },
      { variantName: '10 piezas', max: 2 },
    ]);
  });

  it('plantilla descargable importa sin errores', () => {
    const parsed = parseImportCsv(CSV_TEMPLATE);
    expect(parsed.errors).toEqual([]);
    const plan = planImport(parsed, [], []);
    const names = plan.products.map((p) => p.product);
    expect(names).toContain('Alitas');
    expect(names).toContain('Malteadas');
  });

  it('CSV anterior (sin columnas de elección) sigue importando', () => {
    const old = [
      'categoria,producto,descripcion,precio,disponible,variante,precio_variante,disponible_variante',
      'Tortas,Tortas,Del fogón,40,si,quesillo,50,si',
    ].join('\n');
    const parsed = parseImportCsv(old);
    expect(parsed.errors).toEqual([]);
    const plan = planImport(parsed, [], []);
    expect(plan.products[0].choiceGroups).toEqual([]);
    expect(plan.summary.newChoiceGroups).toBe(0);
  });

  it('CSV real de Panorama: alitas 15 salsas y malteadas por sabor', () => {
    const parsed = parseImportCsv(panoramaAgrupadoCsv);
    expect(parsed.errors).toEqual([]);
    const plan = planImport(parsed, [], []);
    const alitas = plan.products.find((p) => p.product === 'Alitas');
    expect(alitas?.variants.map((v) => [v.name, v.price])).toEqual([
      ['5 piezas', 100], ['7 piezas', 125], ['10 piezas', 175],
    ]);
    expect(alitas?.choiceGroups).toHaveLength(1);
    expect(alitas?.choiceGroups[0].options).toHaveLength(15);
    expect(alitas?.choiceGroups[0].variantLimits).toEqual([
      { variantName: '5 piezas', max: 1 },
      { variantName: '7 piezas', max: 2 },
      { variantName: '10 piezas', max: 2 },
    ]);
    const malteadas = plan.products.find((p) => p.product === 'Malteadas');
    expect(malteadas?.price).toBe(40);
    expect(malteadas?.variants).toEqual([]);
    expect(malteadas?.choiceGroups[0].options.map((o) => [o.name, o.price]))
      .toEqual([
        ['fresa', 0], ['vainilla', 0], ['galleta', 0], ['napolitano', 0],
        ['chocolate', 0], ['Gansito', 15], ['Ferrero', 15],
      ]);
  });

  it('reglas inconsistentes entre filas se reportan', () => {
    const bad = [
      'categoria,producto,descripcion,precio,disponible,variante,precio_variante,disponible_variante,extra,precio_extra,disponible_extra,eleccion,etiqueta_cocina,eleccion_requerida,eleccion_min,eleccion_max,opcion_eleccion,precio_opcion_eleccion,disponible_opcion_eleccion,limite_por_variante',
      'Malteadas,Malteadas,,40,si,,,,,,,Elige tu sabor,,si,1,1,fresa,0,si,',
      'Malteadas,Malteadas,,40,si,,,,,,,Elige tu sabor,,si,1,2,vainilla,0,si,',
    ].join('\n');
    const parsed = parseImportCsv(bad);
    expect(parsed.errors.length).toBeGreaterThan(0);
  });
});
