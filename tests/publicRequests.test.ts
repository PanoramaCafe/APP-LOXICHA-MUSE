import { describe, expect, it } from 'vitest';
import {
  addToCart, buildPublicRequestPayload, canRequestFromStore, cartCount,
  cartTotal, mapMarketStore, mapPublicRequestResult, mapPublicRequestStatus,
  normalizePaymentMethods, normalizePhone10, setCartQuantity,
  validatePublicRequest, type CartLine, type MarketProduct,
  type MarketStore,
} from '../src/infrastructure/marketplace';

const STORE: MarketStore = {
  id: 'store-1', slug: 'panorama-cafe', name: 'Panorama Café',
  accentColor: null, sector: 'cafeteria', municipality: 'San Agustín Loxicha',
  locality: null, state: 'Oaxaca', description: '', schedule: null,
  isOpen: true, acceptsPublicRequests: true,
  paymentMethods: ['efectivo', 'transferencia'],
  offersDelivery: true, deliveryFee: 25, deliveryMinimum: 80,
  deliveryZones: 'Centro', offersPickup: true, offersDineIn: true,
  prepTimeMinutes: 20, contactPhone: '9510000000',
  contactWhatsapp: '9510000000',
};

const PRODUCTS: MarketProduct[] = [
  {
    id: 'p-cafe', storeId: 'store-1', categoryId: null, name: 'Café',
    description: '', kind: 'producto', price: 45, unit: 'pieza', imageUrl: null,
    available: true, variants: [], extras: [],
  },
  {
    id: 'p-pan', storeId: 'store-1', categoryId: null, name: 'Pan dulce',
    description: '', kind: 'producto', price: 25.5, unit: 'pieza', imageUrl: null,
    available: true, variants: [], extras: [],
  },
];

const validInput = (patch: Partial<Parameters<typeof validatePublicRequest>[0]> = {}) => ({
  customerName: 'Ana López',
  customerPhone: '951 123 4567',
  paymentMethod: 'efectivo' as const,
  cart: [{ productId: 'p-cafe', quantity: 2 }],
  products: PRODUCTS,
  store: STORE,
  ...patch,
});

describe('carrito de la solicitud pública', () => {
  it('agrega, suma cantidades y quita líneas', () => {
    let cart: CartLine[] = [];
    cart = addToCart(cart, 'p-cafe');
    cart = addToCart(cart, 'p-cafe');
    cart = addToCart(cart, 'p-pan');
    expect(cart).toEqual([
      { productId: 'p-cafe', variantId: null, extraIds: [], quantity: 2 },
      { productId: 'p-pan', variantId: null, extraIds: [], quantity: 1 },
    ]);
    expect(cartCount(cart)).toBe(3);
    cart = setCartQuantity(cart, 'p-cafe', 0);
    expect(cart).toEqual([{ productId: 'p-pan', variantId: null, extraIds: [], quantity: 1 }]);
  });

  it('acota la cantidad a 99 y las líneas a 30, como la RPC', () => {
    expect(setCartQuantity([{ productId: 'p-cafe', quantity: 98 }], 'p-cafe', 500))
      .toEqual([{ productId: 'p-cafe', variantId: null, extraIds: [], quantity: 99 }]);
    let cart: CartLine[] = [];
    for (let i = 0; i < 35; i += 1) cart = addToCart(cart, `p-${i}`);
    expect(cart).toHaveLength(30);
  });

  it('total con precios del catálogo publicado, redondeado a centavos', () => {
    expect(cartTotal(
      [{ productId: 'p-cafe', variantId: null, extraIds: [], quantity: 2 }, { productId: 'p-pan', quantity: 1 }],
      PRODUCTS,
    )).toBe(115.5);
    expect(cartTotal([{ productId: 'desconocido', quantity: 3 }], PRODUCTS)).toBe(0);
  });
});

describe('validación de la solicitud pública', () => {
  it('acepta una solicitud válida y normaliza el teléfono', () => {
    expect(validatePublicRequest(validInput())).toEqual([]);
    expect(normalizePhone10('+52 951 123 4567')).toBe('9511234567');
    expect(normalizePhone10('5219511234567')).toBe('9511234567');
    expect(normalizePhone10('123')).toBe('123');
  });

  it('rechaza tienda cerrada o que no acepta pedidos', () => {
    expect(validatePublicRequest(validInput({
      store: { ...STORE, isOpen: false },
    }))).toContain('La tienda está cerrada en este momento.');
    expect(validatePublicRequest(validInput({
      store: { ...STORE, acceptsPublicRequests: false },
    }))).toContain('Esta tienda aún no acepta pedidos en línea.');
    expect(canRequestFromStore(STORE)).toBe(true);
    expect(canRequestFromStore({ ...STORE, isOpen: false })).toBe(false);
    expect(canRequestFromStore({ ...STORE, acceptsPublicRequests: false }))
      .toBe(false);
  });

  it('rechaza carrito vacío, producto desconocido, nombre y teléfono', () => {
    expect(validatePublicRequest(validInput({ cart: [] })))
      .toContain('Agrega al menos un producto a tu pedido.');
    expect(validatePublicRequest(validInput({
      cart: [{ productId: 'de-otra-tienda', quantity: 1 }],
    }))).toContain('Un producto ya no está en el catálogo. Actualiza tu carrito.');
    expect(validatePublicRequest(validInput({ customerName: 'A' })))
      .toContain('Escribe tu nombre (de 2 a 80 caracteres).');
    expect(validatePublicRequest(validInput({ customerPhone: '951123' })))
      .toContain('Escribe un teléfono válido de 10 dígitos.');
  });

  it('rechaza método no aceptado por la tienda', () => {
    expect(validatePublicRequest(validInput({ paymentMethod: 'tarjeta' })))
      .toContain(
        'La tienda no acepta ese método de pago para pedidos en línea.');
    expect(validatePublicRequest(validInput({ paymentMethod: '' })))
      .toContain('Elige un método de pago.');
  });
});

describe('mapeo y payload de solicitudes públicas', () => {
  it('mapea aceptación y métodos desde la vista; sin columnas no se finge', () => {
    const mapped = mapMarketStore({
      id: '1', slug: 'panorama-cafe', name: 'Panorama Café',
      is_open: true, accepts_public_requests: true,
      public_payment_methods: ['transferencia', 'efectivo', 'efectivo', 'otro'],
    });
    expect(mapped.acceptsPublicRequests).toBe(true);
    expect(mapped.paymentMethods).toEqual(['efectivo', 'transferencia']);

    // Servidor sin la migración 008: columnas ausentes => no acepta.
    const legacy = mapMarketStore({ id: '1', slug: 'x', name: 'X', is_open: true });
    expect(legacy.acceptsPublicRequests).toBe(false);
    expect(legacy.paymentMethods).toEqual(['efectivo']);
    expect(normalizePaymentMethods(null)).toEqual(['efectivo']);
    expect(normalizePaymentMethods(['tarjeta'])).toEqual(['tarjeta']);
  });

  it('el payload de la RPC nunca manda precios', () => {
    const payload = buildPublicRequestPayload({
      storeSlug: 'panorama-cafe',
      customerName: '  Ana   López ',
      customerPhone: '+52 951 123 4567',
      paymentMethod: 'transferencia',
      cart: [{ productId: 'p-cafe', quantity: 2 }],
      idempotencyKey: 'clave-12345678',
    });
    expect(payload).toEqual({
      p_store_slug: 'panorama-cafe',
      p_customer_name: 'Ana López',
      p_customer_phone: '9511234567',
      p_payment_method: 'transferencia',
      p_items: [{ product_id: 'p-cafe', quantity: 2 }],
      p_idempotency_key: 'clave-12345678',
      p_fulfillment_type: 'recoger',
      p_delivery_address: '',
      p_delivery_references: '',
      p_table_label: '',
    });
    expect(JSON.stringify(payload)).not.toContain('price');
  });

  it('mapea resultado y seguimiento sin datos de contacto', () => {
    const result = mapPublicRequestResult({
      folio: 'M-000001', tracking_code: 'abc', total: '90.00',
      status: 'solicitada', payment_status: 'pendiente',
      store_name: 'Panorama Café', created_at: '2026-12-28T12:00:00Z',
      idempotent_replay: false,
    });
    expect(result).toMatchObject({
      folio: 'M-000001', total: 90, status: 'solicitada',
      paymentStatus: 'pendiente', idempotentReplay: false,
    });

    const status = mapPublicRequestStatus({
      folio: 'M-000001', status: 'confirmada', payment_status: 'pendiente',
      total: 90, store_name: 'Panorama Café', store_slug: 'panorama-cafe',
      payment_method: 'transferencia', created_at: '2026-12-28T12:00:00Z',
      // Aunque vinieran, el mapeo no expone contacto.
      customer_phone: '9511234567', customer_name: 'Ana',
    });
    expect(status.paymentMethod).toBe('transferencia');
    expect(status).not.toHaveProperty('customer_phone');
    expect(status).not.toHaveProperty('customer_name');
  });
});
