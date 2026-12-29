// Menú agrupado con opciones y extras + carrito desplegable + detalle de
// pedido en cocina (correcciones de Jordy, 29-dic-2026). Lógica pura.
import { describe, expect, it } from 'vitest';
import {
  addToCart, buildPublicRequestPayload, cartCount, cartGroupQuantity,
  cartGroupTotal, cartLineDetails, cartLineKey, cartQuantityOf, cartTotal,
  demoMarketCatalog, initialCartForProduct, parseStoredCart,
  setCartQuantity, toggleCartLineExtra, validatePublicRequest,
  type CartLine, type MarketProduct, type MarketStore,
} from '../src/infrastructure/marketplace';
import {
  canCancelOrder, canRegisterPayment, canRejectOrder, nextOrderAction,
  orderLineLabel,
} from '../src/domain/orderFlow';
import {
  exportCatalogCsv, parseImportCsv, planImport,
} from '../src/modules/productos/catalogo';
import type { Category, Product } from '../src/domain/types';
import panoramaAgrupadoCsv from '../docs/menus/panorama-cafe-2026-agrupado.csv?raw';

const STORE: MarketStore = {
  id: 's1', slug: 'panorama-cafe', name: 'Panorama Café', accentColor: null,
  sector: 'cafeteria', municipality: 'San Agustín Loxicha', locality: null,
  state: 'Oaxaca', description: '', schedule: null, isOpen: true,
  acceptsPublicRequests: true, paymentMethods: ['efectivo'],
  offersDelivery: false, deliveryFee: 0, deliveryMinimum: 0,
  deliveryZones: '', offersPickup: true, offersDineIn: false,
  prepTimeMinutes: 20, contactPhone: null, contactWhatsapp: null,
};

// Ejemplo de Jordy: grupo Tortas, opciones con precio propio y extras +$X.
const TORTAS: MarketProduct = {
  id: 'p-tortas', storeId: 's1', categoryId: null, name: 'Tortas',
  description: 'Del fogón', kind: 'producto', price: 40, unit: 'pieza',
  imageUrl: null, available: true,
  variants: [
    { id: 'v-jamon', productId: 'p-tortas', storeId: 's1', name: 'jamón', price: 40, available: true, sortOrder: 0 },
    { id: 'v-quesillo', productId: 'p-tortas', storeId: 's1', name: 'quesillo', price: 50, available: true, sortOrder: 1 },
    { id: 'v-tasajo-quesillo', productId: 'p-tortas', storeId: 's1', name: 'tasajo con quesillo', price: 55, available: true, sortOrder: 2 },
  ],
  extras: [
    { id: 'x-chorizo', productId: 'p-tortas', storeId: 's1', name: 'chorizo extra', price: 15, available: true, sortOrder: 0 },
    { id: 'x-queso', productId: 'p-tortas', storeId: 's1', name: 'queso extra', price: 10, available: true, sortOrder: 1 },
    { id: 'x-aguacate', productId: 'p-tortas', storeId: 's1', name: 'aguacate extra', price: 20, available: false, sortOrder: 2 },
  ],
};
const CAFE: MarketProduct = {
  id: 'p-cafe', storeId: 's1', categoryId: null, name: 'Café americano',
  description: '', kind: 'producto', price: 35, unit: 'pieza',
  imageUrl: null, available: true, variants: [],
  extras: [
    { id: 'x-shot', productId: 'p-cafe', storeId: 's1', name: 'shot extra', price: 10, available: true, sortOrder: 0 },
  ],
};
const PRODUCTS = [TORTAS, CAFE];

describe('menú agrupado: steppers por opción', () => {
  it('quesillo $50 y tasajo con quesillo $55 se acumulan por separado', () => {
    let cart: CartLine[] = [];
    cart = setCartQuantity(cart, 'p-tortas', 1, 'v-quesillo');
    cart = setCartQuantity(cart, 'p-tortas', 2, 'v-tasajo-quesillo');
    expect(cartQuantityOf(cart, 'p-tortas', 'v-quesillo')).toBe(1);
    expect(cartQuantityOf(cart, 'p-tortas', 'v-tasajo-quesillo')).toBe(2);
    expect(cartGroupQuantity(cart, 'p-tortas')).toBe(3);
    expect(cartGroupTotal(cart, PRODUCTS, 'p-tortas')).toBe(50 + 110);
    // Bajar a 0 quita solo esa opción.
    cart = setCartQuantity(cart, 'p-tortas', 0, 'v-quesillo');
    expect(cart).toHaveLength(1);
    expect(cartTotal(cart, PRODUCTS)).toBe(110);
  });

  it('extras marcados se cobran una vez por unidad', () => {
    let cart: CartLine[] = [];
    cart = addToCart(cart, 'p-tortas', 'v-tasajo-quesillo', ['x-chorizo'], 'sin cebolla');
    cart = addToCart(cart, 'p-tortas', 'v-tasajo-quesillo', ['x-chorizo']);
    // 2 × (55 + 15) = 140; misma línea, comentario conservado.
    expect(cart).toHaveLength(1);
    expect(cart[0].quantity).toBe(2);
    expect(cart[0].note).toBe('sin cebolla');
    expect(cartTotal(cart, PRODUCTS)).toBe(140);
    const [detail] = cartLineDetails(cart, PRODUCTS);
    expect(detail.label).toBe('Tortas · tasajo con quesillo · + chorizo extra');
    expect(detail.optionPrice).toBe(55);
    expect(detail.extrasPrice).toBe(15);
    expect(detail.unitPrice).toBe(70);
  });

  it('misma opción con extras distintos son líneas distintas', () => {
    let cart: CartLine[] = [];
    cart = addToCart(cart, 'p-tortas', 'v-quesillo', []);
    cart = addToCart(cart, 'p-tortas', 'v-quesillo', ['x-queso']);
    expect(cart).toHaveLength(2);
    expect(cartTotal(cart, PRODUCTS)).toBe(50 + 60);
    expect(cartQuantityOf(cart, 'p-tortas', 'v-quesillo', [])).toBe(1);
    expect(cartQuantityOf(cart, 'p-tortas', 'v-quesillo', ['x-queso'])).toBe(1);
  });

  it('hoja del carrito: marcar/desmarcar extra fusiona líneas iguales', () => {
    let cart: CartLine[] = [];
    cart = addToCart(cart, 'p-tortas', 'v-quesillo', []);
    cart = addToCart(cart, 'p-tortas', 'v-quesillo', ['x-queso']);
    const plainKey = cartLineKey(cart[0]);
    cart = toggleCartLineExtra(cart, plainKey, 'x-queso');
    expect(cart).toHaveLength(1);
    expect(cart[0].quantity).toBe(2);
    expect(cartTotal(cart, PRODUCTS)).toBe(120);
    cart = toggleCartLineExtra(cart, cartLineKey(cart[0]), 'x-queso');
    expect(cartTotal(cart, PRODUCTS)).toBe(100);
    expect(cartCount(cart)).toBe(2);
  });

  it('carrito persistido conserva extras y descarta ids repetidos', () => {
    const stored = parseStoredCart(JSON.stringify({
      storeSlug: 'panorama-cafe', storeName: 'Panorama Café',
      lines: [{
        productId: 'p-tortas', variantId: 'v-quesillo',
        extraIds: ['x-queso', 'x-queso', 'x-chorizo'], quantity: 2,
        note: 'sin cebolla',
      }],
    }));
    expect(stored?.lines[0].extraIds).toEqual(['x-chorizo', 'x-queso']);
    expect(stored?.lines[0].note).toBe('sin cebolla');
  });

  it('llegar con ?producto= a un grupo no agrega solo: se despliega', () => {
    const catalog = { store: STORE, branches: [], categories: [],
      products: PRODUCTS, promotions: [] };
    expect(initialCartForProduct(catalog, 'p-tortas')).toEqual([]);
    expect(initialCartForProduct(catalog, 'p-cafe')).toEqual([]);
  });

  it('demo etiquetada trae el grupo Tortas con extras de ejemplo', () => {
    const demo = demoMarketCatalog('panorama-cafe-demo');
    const tortas = demo?.products.find((p) => p.name.includes('Tortas'));
    expect(tortas?.variants.map((v) => [v.name, v.price])).toContainEqual(
      ['quesillo', 50]);
    expect(tortas?.variants.map((v) => [v.name, v.price])).toContainEqual(
      ['tasajo con quesillo', 55]);
    expect(tortas?.extras.map((e) => [e.name, e.price])).toEqual([
      ['chorizo extra', 15], ['queso extra', 10],
    ]);
  });
});

describe('validación y payload con extras', () => {
  const base = {
    customerName: 'Ana López', customerPhone: '9511234567',
    paymentMethod: 'efectivo' as const, products: PRODUCTS, store: STORE,
    fulfillmentType: 'recoger' as const,
  };

  it('extra ajeno o no disponible se rechaza en cliente (y en servidor)', () => {
    const ajeno = validatePublicRequest({
      ...base,
      cart: [{ productId: 'p-tortas', variantId: 'v-quesillo',
        extraIds: ['x-shot'], quantity: 1 }],
    });
    expect(ajeno.some((e) => e.includes('extra'))).toBe(true);
    const noDisponible = validatePublicRequest({
      ...base,
      cart: [{ productId: 'p-tortas', variantId: 'v-quesillo',
        extraIds: ['x-aguacate'], quantity: 1 }],
    });
    expect(noDisponible.some((e) => e.includes('extra'))).toBe(true);
    const ok = validatePublicRequest({
      ...base,
      cart: [{ productId: 'p-tortas', variantId: 'v-quesillo',
        extraIds: ['x-chorizo'], quantity: 1, note: 'sin cebolla' }],
    });
    expect(ok).toEqual([]);
  });

  it('el payload solo manda ids de extras, nunca precios', () => {
    const payload = buildPublicRequestPayload({
      storeSlug: 'panorama-cafe', customerName: 'Ana López',
      customerPhone: '9511234567', paymentMethod: 'efectivo',
      cart: [{ productId: 'p-tortas', variantId: 'v-tasajo-quesillo',
        extraIds: ['x-chorizo'], quantity: 2, note: 'sin cebolla' }],
      idempotencyKey: 'clave-extras-1', fulfillmentType: 'recoger',
    });
    expect(payload.p_items).toEqual([{
      product_id: 'p-tortas', variant_id: 'v-tasajo-quesillo',
      extra_ids: ['x-chorizo'], quantity: 2, note: 'sin cebolla',
    }]);
    expect(JSON.stringify(payload)).not.toContain('price');
  });
});

describe('CSV ampliado con extras (sin romper el anterior)', () => {
  const categories: Category[] = [
    { id: 'cat-tortas', tenantId: 't1', name: 'Tortas', active: true },
  ];
  const products: Product[] = [{
    id: 'p-tortas', tenantId: 't1', categoryId: 'cat-tortas', name: 'Tortas',
    description: 'Del fogón', kind: 'producto', sku: '', price: 40,
    cost: 0, stock: 0, minStock: 0, unit: 'pieza', available: true,
    active: true,
    variants: [
      { id: 'v-quesillo', tenantId: 't1', productId: 'p-tortas', name: 'quesillo', price: 50, available: true, active: true, sortOrder: 0 },
    ],
    extras: [
      { id: 'x-chorizo', tenantId: 't1', productId: 'p-tortas', name: 'chorizo extra', price: 15, available: true, active: true, sortOrder: 0 },
    ],
  }];

  it('exporta opciones y extras; reimportar no duplica', () => {
    const csv = exportCatalogCsv(categories, products);
    expect(csv).toContain('extra,precio_extra,disponible_extra');
    expect(csv).toContain('quesillo,50,si');
    expect(csv).toContain('chorizo extra,15,si');
    const parsed = parseImportCsv(csv);
    expect(parsed.errors).toEqual([]);
    const plan = planImport(parsed, categories, products);
    expect(plan.summary.newProducts).toBe(0);
    expect(plan.summary.newVariants).toBe(0);
    expect(plan.summary.newExtras).toBe(0);
    expect(plan.summary.updatedExtras).toBe(1);
  });

  it('el CSV anterior de 8 columnas sigue importando', () => {
    const csv = [
      'categoria,producto,descripcion,precio,disponible,variante,precio_variante,disponible_variante',
      'Tortas,Tortas,Del fogón,40,si,quesillo,50,si',
    ].join('\n');
    const parsed = parseImportCsv(csv);
    expect(parsed.errors).toEqual([]);
    expect(parsed.rows[0].extra).toBe('');
  });

  it('extra sin precio adicional es error por fila en español', () => {
    const csv = [
      'categoria,producto,descripcion,precio,disponible,variante,precio_variante,disponible_variante,extra,precio_extra,disponible_extra',
      'Tortas,Tortas,Del fogón,40,si,,,,chorizo extra,,si',
    ].join('\n');
    const parsed = parseImportCsv(csv);
    expect(parsed.rows).toHaveLength(0);
    expect(parsed.errors[0].message).toContain('precio adicional');
  });
});

describe('detalle y siguiente estado en cocina', () => {
  it('siguiente acción clara según estado y entrega', () => {
    expect(nextOrderAction('solicitada', 'recoger')?.label)
      .toBe('Aceptar pedido');
    expect(nextOrderAction('confirmada', 'recoger')?.label)
      .toBe('Empezar preparación');
    expect(nextOrderAction('en_ejecucion', 'recoger')?.label)
      .toContain('Listo para recoger');
    expect(nextOrderAction('en_ejecucion', 'domicilio')?.label)
      .toContain('sale a domicilio');
    expect(nextOrderAction('en_ejecucion', 'comer_dentro')?.label)
      .toContain('Listo en mesa');
    expect(nextOrderAction('lista', 'recoger')?.label).toBe('Entregado');
    expect(nextOrderAction('finalizada', 'recoger')).toBeNull();
    expect(nextOrderAction('rechazada', 'recoger')).toBeNull();
  });

  it('rechazar solo al recibir; cancelar y cobrar según estado', () => {
    expect(canRejectOrder('solicitada')).toBe(true);
    expect(canRejectOrder('confirmada')).toBe(false);
    expect(canCancelOrder('en_ejecucion')).toBe(true);
    expect(canCancelOrder('finalizada')).toBe(false);
    expect(canRegisterPayment('lista', 'pendiente')).toBe(true);
    expect(canRegisterPayment('solicitada', 'pendiente')).toBe(false);
    expect(canRegisterPayment('lista', 'pagada')).toBe(false);
  });

  it('etiqueta de línea grupo · opción · extras', () => {
    expect(orderLineLabel({
      name: 'Tortas', variantName: 'tasajo con quesillo',
      extras: [{ name: 'chorizo extra' }, { name: 'queso extra' }],
    })).toBe('Tortas · tasajo con quesillo · + chorizo extra, + queso extra');
    expect(orderLineLabel({ name: 'Café americano' })).toBe('Café americano');
  });
});

describe('CSV agrupado de Panorama Café', () => {
  it('parsea sin errores y conserva opciones/extras/precios reales', () => {
    const csv = panoramaAgrupadoCsv;
    const parsed = parseImportCsv(csv);
    expect(parsed.errors).toEqual([]);
    const tortas = parsed.rows.filter((r) => r.product === 'Tortas');
    expect(tortas.filter((r) => r.variant).map((r) => [r.variant, r.variantPrice]))
      .toContainEqual(['tasajo con quesillo', 55]);
    expect(tortas.filter((r) => r.extra).map((r) => [r.extra, r.extraPrice]))
      .toEqual([['chorizo extra', 15], ['queso extra', 10]]);
    const hamburguesas = parsed.rows.filter((r) => r.product === 'Hamburguesas');
    expect(hamburguesas.filter((r) => r.extra).map((r) => r.extraPrice))
      .toEqual([15, 15]);
    // Menos tarjetas que productos sueltos del menú original.
    const grupos = new Set(parsed.rows.map((r) => r.product));
    expect(grupos.size).toBeLessThan(60);
  });
});
