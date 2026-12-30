// Flujo del pedido del cliente (docs/FLUJO_PEDIDO_CLIENTE.md): etiquetas
// por entrega, línea de estados, carrito de una sola tienda con notas,
// checkout con domicilio/mínimo/envío y lógica de la alarma persistente.
import { describe, expect, it } from 'vitest';
import {
  businessStatusLabel, customerCanCancel, customerStatusLabel,
  customerWhatsAppMessage, isTerminalStatus, orderTimeline, readyLabel,
  telLink, whatsappLink,
} from '../src/domain/orderFlow';
import {
  buildPublicRequestPayload, cartConflict, cartTotal, deliveryFeeFor,
  mapMarketStore, mapPublicRequestStatus, offeredFulfillments,
  parseStoredCart, setCartNote, validatePublicRequest,
  type MarketProduct, type MarketStore,
} from '../src/infrastructure/marketplace';
import {
  isAlarmPaused, pauseUntil, shouldRing, unacknowledgedOrders,
  waitingMinutes, type AlarmOrder,
} from '../src/modules/pedidos/alarm';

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
    description: '', kind: 'producto', price: 45, unit: 'pieza',
    imageUrl: null, available: true, variants: [], extras: [],
  },
  {
    id: 'p-tlayuda', storeId: 'store-1', categoryId: null, name: 'Tlayuda',
    description: '', kind: 'producto', price: 95, unit: 'pieza',
    imageUrl: null, available: true, variants: [], extras: [],
  },
];

describe('etiquetas y estados según entrega', () => {
  it('listo cambia según domicilio, recoger y comer dentro', () => {
    expect(readyLabel('domicilio')).toBe('Listo, sale a domicilio');
    expect(readyLabel('recoger')).toBe('Listo para recoger');
    expect(readyLabel('comer_dentro')).toBe('Listo en mesa');
    expect(customerStatusLabel('lista', 'domicilio'))
      .toBe('Listo, sale a domicilio');
    expect(customerStatusLabel('solicitada')).toBe('Orden recibida');
    expect(customerStatusLabel('confirmada')).toBe('Orden aceptada');
    expect(customerStatusLabel('rechazada'))
      .toBe('No pudimos aceptar tu pedido');
    expect(businessStatusLabel('solicitada')).toContain('por atender');
    expect(businessStatusLabel('lista', 'comer_dentro')).toBe('Listo en mesa');
  });

  it('línea de estados marca hecho/actual/pendiente y cierres', () => {
    const timeline = orderTimeline('en_ejecucion', 'domicilio');
    expect(timeline.map((s) => s.state)).toEqual(
      ['done', 'done', 'current', 'pending', 'pending']);
    expect(timeline[3].label).toBe('Listo, sale a domicilio');
    const cancelled = orderTimeline('cancelada', 'recoger');
    expect(cancelled).toHaveLength(2);
    expect(cancelled[1].label).toBe('Pedido cancelado');
    expect(isTerminalStatus('finalizada')).toBe(true);
    expect(isTerminalStatus('lista')).toBe(false);
  });

  it('cancelación del cliente solo en Orden recibida', () => {
    expect(customerCanCancel('solicitada')).toBe(true);
    expect(customerCanCancel('confirmada')).toBe(false);
    expect(customerCanCancel('lista')).toBe(false);
  });

  it('enlaces de llamada y WhatsApp con folio, sin inventar números', () => {
    expect(telLink('951 000 0000')).toBe('tel:+529510000000');
    expect(telLink('123')).toBeNull();
    expect(telLink(null)).toBeNull();
    const link = whatsappLink(
      '9510000000', customerWhatsAppMessage('Panorama Café', 'M-000001'));
    expect(link).toContain('https://wa.me/529510000000?text=');
    expect(decodeURIComponent(link ?? '')).toContain('M-000001');
    expect(whatsappLink('', 'hola')).toBeNull();
  });
});

describe('carrito de una sola tienda con notas', () => {
  it('detecta conflicto con carrito de otra tienda', () => {
    const stored = parseStoredCart(JSON.stringify({
      storeSlug: 'otra-tienda', storeName: 'Otra',
      lines: [{ productId: 'p1', quantity: 2, note: 'sin cebolla' }],
    }));
    expect(stored?.lines[0].note).toBe('sin cebolla');
    expect(cartConflict(stored, 'panorama-cafe')?.storeName).toBe('Otra');
    expect(cartConflict(stored, 'otra-tienda')).toBeNull();
    expect(parseStoredCart('no-json')).toBeNull();
    expect(parseStoredCart(JSON.stringify({
      storeSlug: 'x', lines: [],
    }))).toBeNull();
  });

  it('nota por producto recortada a 200 y viaja en el payload sin precios', () => {
    const cart = setCartNote(
      [{ productId: 'p-cafe', variantId: null, quantity: 1 }],
      'p-cafe', 'x'.repeat(250));
    expect(cart[0].note).toHaveLength(200);
    const payload = buildPublicRequestPayload({
      storeSlug: 'panorama-cafe', customerName: 'Ana López',
      customerPhone: '9511234567', paymentMethod: 'efectivo',
      cart: [{ productId: 'p-cafe', quantity: 1, note: ' sin  azúcar ' }],
      idempotencyKey: 'clave-12345678',
      fulfillmentType: 'domicilio',
      deliveryAddress: 'Calle Hidalgo 12, Centro',
      deliveryReferences: 'Casa azul',
    });
    expect(payload.p_items).toEqual([{
      product_id: 'p-cafe', quantity: 1, note: 'sin azúcar',
    }]);
    expect(payload.p_fulfillment_type).toBe('domicilio');
    expect(payload.p_delivery_address).toBe('Calle Hidalgo 12, Centro');
    expect(JSON.stringify(payload)).not.toContain('price');
    expect(JSON.stringify(payload)).not.toContain('delivery_fee');
  });
});

describe('checkout: entrega ofrecida, domicilio, mínimo y envío', () => {
  const base = {
    customerName: 'Ana López', customerPhone: '9511234567',
    paymentMethod: 'efectivo' as const,
    cart: [{ productId: 'p-tlayuda', quantity: 1 }],
    products: PRODUCTS, store: STORE,
  };

  it('solo ofrece las entregas activadas y el envío solo a domicilio', () => {
    expect(offeredFulfillments(STORE))
      .toEqual(['domicilio', 'recoger', 'comer_dentro']);
    expect(offeredFulfillments({ ...STORE, offersDelivery: false }))
      .toEqual(['recoger', 'comer_dentro']);
    expect(deliveryFeeFor(STORE, 'domicilio')).toBe(25);
    expect(deliveryFeeFor(STORE, 'recoger')).toBe(0);
    expect(cartTotal(base.cart, PRODUCTS)).toBe(95);
  });

  it('domicilio válido con dirección y mínimo alcanzado', () => {
    expect(validatePublicRequest({
      ...base, fulfillmentType: 'domicilio',
      deliveryAddress: 'Calle Hidalgo 12, Centro',
    })).toEqual([]);
  });

  it('domicilio sin dirección o bajo el mínimo se rechaza en español', () => {
    expect(validatePublicRequest({
      ...base, fulfillmentType: 'domicilio', deliveryAddress: '',
    })).toContain(
      'Escribe la dirección de entrega completa (calle, número y colonia).');
    expect(validatePublicRequest({
      ...base, cart: [{ productId: 'p-cafe', quantity: 1 }],
      fulfillmentType: 'domicilio',
      deliveryAddress: 'Calle Hidalgo 12, Centro',
    }).join(' ')).toContain('pedido mínimo para envío a domicilio es de $80.00');
  });

  it('entrega no ofrecida y teléfono inválido se rechazan', () => {
    expect(validatePublicRequest({
      ...base, store: { ...STORE, offersDelivery: false },
      fulfillmentType: 'domicilio',
      deliveryAddress: 'Calle Hidalgo 12, Centro',
    })).toContain(
      'Esta tienda no ofrece esa forma de entrega. Elige otra de las opciones disponibles.');
    expect(validatePublicRequest({
      ...base, customerPhone: '123', fulfillmentType: 'recoger',
    })).toContain('Escribe un teléfono válido de 10 dígitos.');
  });

  it('mapea entrega/contacto; sin columnas, default según giro', () => {
    const mapped = mapMarketStore({
      id: '1', slug: 'panorama-cafe', name: 'Panorama Café',
      is_open: true, accepts_public_requests: true,
      public_payment_methods: ['efectivo'],
      offers_delivery: true, delivery_fee: '25.00', delivery_minimum: 80,
      delivery_zones: 'Centro', offers_pickup: true, offers_dine_in: false,
      prep_time_minutes: 20, contact_phone: '9510000000',
      contact_whatsapp: '9510000000',
    });
    expect(mapped.offersDelivery).toBe(true);
    expect(mapped.deliveryFee).toBe(25);
    expect(mapped.contactWhatsapp).toBe('9510000000');
    // Vista vieja sin columnas de entrega: comida nace con pick up;
    // un giro de citas (o desconocido) ya NO hereda pick up de comida.
    const legacy = mapMarketStore({
      id: '1', slug: 'x', name: 'X', sector: 'cafeteria', is_open: true,
      accepts_public_requests: true,
    });
    expect(legacy.offersDelivery).toBe(false);
    expect(legacy.offersPickup).toBe(true);
    expect(legacy.contactPhone).toBeNull();
    const legacyDental = mapMarketStore({
      id: '2', slug: 'integra', name: 'Integra+', sector: 'consultorio',
      is_open: true, accepts_public_requests: true,
    });
    expect(legacyDental.offersPickup).toBe(false);
    expect(legacyDental.offersDineIn).toBe(false);
  });

  it('seguimiento mapea productos/notas/entrega sin contacto del cliente', () => {
    const status = mapPublicRequestStatus({
      folio: 'M-000001', status: 'lista', payment_status: 'pendiente',
      subtotal: 95, delivery_fee: 25, total: 120,
      store_name: 'Panorama Café', store_slug: 'panorama-cafe',
      payment_method: 'efectivo', fulfillment_type: 'domicilio',
      delivery_address: 'Calle Hidalgo 12, Centro',
      contact_phone: '9510000000', contact_whatsapp: '9510000000',
      created_at: '2026-12-29T12:00:00Z',
      items: [{
        name: 'Tlayuda', variant_name: null, note: 'sin cebolla',
        quantity: 1, unit_price: 95, line_total: 95,
      }],
      customer_phone: '9511234567', customer_name: 'Ana',
    });
    expect(status.fulfillmentType).toBe('domicilio');
    expect(status.items[0].note).toBe('sin cebolla');
    expect(status).not.toHaveProperty('customer_phone');
    expect(status).not.toHaveProperty('customer_name');
  });
});

describe('alarma persistente: lógica', () => {
  const order = (patch: Partial<AlarmOrder>): AlarmOrder => ({
    id: 'op-1', folio: 'M-000001', customerName: 'Ana', total: 120,
    fulfillmentType: 'domicilio', channel: 'marketplace',
    status: 'solicitada', acknowledgedAt: null,
    createdAt: '2026-12-29T12:00:00Z', ...patch,
  });

  it('solo cuentan pedidos de clientes sin atender, en orden de llegada', () => {
    const orders = unacknowledgedOrders([
      order({ id: 'b', createdAt: '2026-12-29T12:05:00Z' }),
      order({ id: 'a', createdAt: '2026-12-29T12:00:00Z' }),
      order({ id: 'c', acknowledgedAt: '2026-12-29T12:06:00Z' }),
      order({ id: 'd', status: 'confirmada' }),
      order({ id: 'e', channel: 'mesa' }),
    ]);
    expect(orders.map((o) => o.id)).toEqual(['a', 'b']);
  });

  it('suena con pendientes y sonido activado; la pausa reanuda sola', () => {
    const now = 1_000_000;
    expect(shouldRing({
      pendingCount: 1, soundEnabled: true, pausedUntil: null, now,
    })).toBe(true);
    expect(shouldRing({
      pendingCount: 0, soundEnabled: true, pausedUntil: null, now,
    })).toBe(false);
    expect(shouldRing({
      pendingCount: 1, soundEnabled: false, pausedUntil: null, now,
    })).toBe(false);
    const paused = pauseUntil(now, 5);
    expect(isAlarmPaused(paused, now)).toBe(true);
    expect(shouldRing({
      pendingCount: 1, soundEnabled: true, pausedUntil: paused, now,
    })).toBe(false);
    // Pasada la pausa, si sigue sin atenderse vuelve a sonar.
    expect(shouldRing({
      pendingCount: 1, soundEnabled: true, pausedUntil: paused,
      now: paused + 1,
    })).toBe(true);
  });

  it('minutos de espera para la tarjeta urgente', () => {
    const created = '2026-12-29T12:00:00Z';
    const now = new Date('2026-12-29T12:07:30Z').getTime();
    expect(waitingMinutes(created, now)).toBe(7);
    expect(waitingMinutes('no-fecha', now)).toBe(0);
  });
});
