// Bloque F: alojamiento y eventos (lógica pura + demo + permisos +
// payloads públicos sin precios + alarma + finanzas).
import { describe, expect, it } from 'vitest';
import {
  EVENT_TEMPLATES, LODGING_TEMPLATES, addDaysToKey, balanceDue,
  canRegisterBookingPayment, customerCanCancelBooking, depositDue,
  eventChecklist, eventCustomerLabel, eventOrderTotal, eventRemaining,
  eventSelectionFits, isDateKey, isEventSector, isLodgingSector,
  lodgingAvailableQuantity, lodgingBusinessLabel, lodgingChecklist,
  lodgingOccupancyOn, lodgingOptions, lodgingTotal, nightsBetween,
  nightsList, paymentStatusLabel, ticketCount, validateEventRequest,
  validateEventSettings, validateLodgingRequest,
  validateLodgingSettings, validateLodgingUnitInput,
} from '../src/domain/alojamientoEventos';
import { canTransitionFor } from '../src/domain/operations';
import { profitabilityReport } from '../src/domain/finanzas';
import type {
  EventItem, EventOrder, EventSession, EventTicket, EventTicketType,
  LodgingBlock, LodgingReservation, LodgingUnit,
} from '../src/domain/types';
import {
  buildPublicEventOrderPayload, buildPublicLodgingPayload,
  canBuyTickets, canReserveLodging, demoMarketCatalog,
  mapMarketEvents, mapMarketLodging, mapMarketStore,
} from '../src/infrastructure/marketplace';
import { seedDB } from '../src/infrastructure/seed';
import { normalizeDemoDb } from '../src/infrastructure/repository';
import { can, effectivePermissions } from '../src/security/permissions';
import {
  alarmKind, unacknowledgedOrders,
} from '../src/modules/pedidos/alarm';
import { PANEL_MODULES } from '../src/modules/registry';
import { MODULES, PLANS } from '../src/domain/catalog';

const unit = (patch: Partial<LodgingUnit> = {}): LodgingUnit => ({
  id: 'unit-1', tenantId: 't1', branchId: 'b1', name: 'Cabaña para 2',
  description: '', capacityGuests: 2, nightlyRate: 650, quantity: 1,
  available: true, active: true, sortOrder: 0, ...patch,
});
const reservation = (
  patch: Partial<LodgingReservation> = {},
): LodgingReservation => ({
  id: 'res-1', tenantId: 't1', branchId: 'b1', operationId: 'op-1',
  unitId: 'unit-1', unitName: 'Cabaña para 2',
  checkIn: '2027-02-10', checkOut: '2027-02-12', nights: 2, guests: 2,
  nightlyRate: 650, depositDue: 0, customerNote: '', privateNote: '',
  channel: 'alojamiento_en_linea', createdAt: '2027-02-01T12:00:00Z',
  ...patch,
});
const block = (patch: Partial<LodgingBlock> = {}): LodgingBlock => ({
  id: 'block-1', tenantId: 't1', unitId: 'unit-1',
  startsOn: '2027-02-11', endsOn: '2027-02-11', quantity: 1,
  reason: 'Mantenimiento', ...patch,
});
const ticketType = (
  patch: Partial<EventTicketType> = {},
): EventTicketType => ({
  id: 'tt-1', tenantId: 't1', eventId: 'ev-1', name: 'General',
  price: 100, quotaPerSession: 10, available: true, active: true,
  sortOrder: 0, ...patch,
});
const session: EventSession = {
  id: 'sess-1', tenantId: 't1', eventId: 'ev-1',
  startsAt: '2027-03-01T01:00:00Z', endsAt: '2027-03-01T04:00:00Z',
  capacityTotal: 12, available: true, active: true,
};
const order = (patch: Partial<EventOrder> = {}): EventOrder => ({
  id: 'ord-1', tenantId: 't1', branchId: 'b1', operationId: 'op-b1',
  eventId: 'ev-1', sessionId: 'sess-1', eventName: 'Noche de música',
  venue: 'Patio', sessionStartsAt: session.startsAt,
  sessionEndsAt: session.endsAt, customerNote: '', privateNote: '',
  channel: 'eventos_en_linea', createdAt: '2027-02-01T12:00:00Z',
  ...patch,
});
const ticket = (patch: Partial<EventTicket> = {}): EventTicket => ({
  id: 'tick-1', tenantId: 't1', orderId: 'ord-1', operationId: 'op-b1',
  ticketTypeId: 'tt-1', typeName: 'General', price: 100,
  accessCode: '00000000-0000-4000-8000-000000000001', ...patch,
});

describe('fechas y noches (salida exclusiva)', () => {
  it('valida fechas reales y rechaza inventadas', () => {
    expect(isDateKey('2027-02-28')).toBe(true);
    expect(isDateKey('2027-02-30')).toBe(false);
    expect(isDateKey('10/02/2027')).toBe(false);
    expect(isDateKey('')).toBe(false);
  });
  it('noches = salida − entrada; salida el mismo día no aplica', () => {
    expect(nightsBetween('2027-02-10', '2027-02-12')).toBe(2);
    expect(nightsBetween('2027-02-10', '2027-02-10')).toBeNull();
    expect(nightsBetween('2027-02-12', '2027-02-10')).toBeNull();
    expect(nightsBetween('mal', '2027-02-10')).toBeNull();
  });
  it('la noche de salida no se ocupa', () => {
    expect(nightsList('2027-02-10', '2027-02-12'))
      .toEqual(['2027-02-10', '2027-02-11']);
    expect(addDaysToKey('2027-02-28', 1)).toBe('2027-03-01');
  });
});

describe('total, anticipo y saldo', () => {
  it('total = noches × tarifa', () => {
    expect(lodgingTotal(2, 650)).toBe(1300);
    expect(lodgingTotal(3, 950)).toBe(2850);
  });
  it('anticipo porcentaje, monto (tope total) y ninguno', () => {
    expect(depositDue(1300, { depositType: 'porcentaje', depositValue: 30 }))
      .toBe(390);
    expect(depositDue(1300, { depositType: 'monto', depositValue: 500 }))
      .toBe(500);
    expect(depositDue(300, { depositType: 'monto', depositValue: 500 }))
      .toBe(300);
    expect(depositDue(1300, { depositType: 'ninguno', depositValue: 0 }))
      .toBe(0);
  });
  it('saldo nunca negativo', () => {
    expect(balanceDue(1300, 390)).toBe(910);
    expect(balanceDue(1300, 1300)).toBe(0);
    expect(balanceDue(1300, 2000)).toBe(0);
  });
});

describe('disponibilidad de alojamiento', () => {
  const occupying = new Set(['op-1']);
  it('traslape ocupa; entrada el día de salida de otra es libre', () => {
    const base = {
      unit: unit(), reservations: [reservation()], blocks: [],
      occupyingOperationIds: occupying,
    };
    expect(lodgingAvailableQuantity({
      ...base, checkIn: '2027-02-11', checkOut: '2027-02-13',
    })).toBe(0);
    expect(lodgingAvailableQuantity({
      ...base, checkIn: '2027-02-12', checkOut: '2027-02-14',
    })).toBe(1);
    expect(lodgingAvailableQuantity({
      ...base, checkIn: '2027-02-08', checkOut: '2027-02-10',
    })).toBe(1);
  });
  it('unidades idénticas respetan cantidad', () => {
    const two = [
      reservation(),
      reservation({ id: 'res-2', operationId: 'op-2' }),
    ];
    expect(lodgingAvailableQuantity({
      unit: unit({ quantity: 3 }),
      checkIn: '2027-02-10', checkOut: '2027-02-12',
      reservations: two, blocks: [],
      occupyingOperationIds: new Set(['op-1', 'op-2']),
    })).toBe(1);
  });
  it('bloqueos cuentan contra disponibilidad', () => {
    expect(lodgingAvailableQuantity({
      unit: unit({ quantity: 2 }),
      checkIn: '2027-02-10', checkOut: '2027-02-12',
      reservations: [reservation()], blocks: [block()],
      occupyingOperationIds: occupying,
    })).toBe(0);
  });
  it('estados que no ocupan no apartan (sin id en el set)', () => {
    expect(lodgingAvailableQuantity({
      unit: unit(), checkIn: '2027-02-10', checkOut: '2027-02-12',
      reservations: [reservation()], blocks: [],
      occupyingOperationIds: new Set(),
    })).toBe(1);
  });
  it('opciones: capacidad, tarifa y disponible mandan', () => {
    const options = lodgingOptions({
      units: [
        unit(),
        unit({ id: 'unit-2', name: 'Sin tarifa', nightlyRate: 0 }),
        unit({ id: 'unit-3', name: 'Chica', capacityGuests: 1 }),
        unit({ id: 'unit-4', name: 'Apagada', available: false }),
      ],
      checkIn: '2027-03-01', checkOut: '2027-03-03', guests: 2,
      settings: { depositType: 'porcentaje', depositValue: 30 },
      reservations: [], blocks: [], occupyingOperationIds: new Set(),
    });
    expect(options).toHaveLength(1);
    expect(options[0].total).toBe(1300);
    expect(options[0].deposit).toBe(390);
  });
  it('ocupación por noche para el calendario', () => {
    const rows = lodgingOccupancyOn({
      units: [unit({ quantity: 2 })], dateKey: '2027-02-11',
      reservations: [reservation()], blocks: [block()],
      occupyingOperationIds: occupying,
    });
    expect(rows[0]).toMatchObject({ occupied: 1, blocked: 1, free: 0 });
  });
});

describe('validaciones de alojamiento', () => {
  it('reglas y unidad', () => {
    expect(validateLodgingSettings({
      checkinTime: '15:00', checkoutTime: '12:00', minNights: 1,
      maxNights: 30, minNoticeDays: 0, horizonDays: 180,
      cancelNoticeHours: 48, depositType: 'porcentaje',
      depositValue: 30,
    })).toEqual([]);
    expect(validateLodgingSettings({
      checkinTime: '25:00', checkoutTime: '12:00', minNights: 5,
      maxNights: 2, minNoticeDays: -1, horizonDays: 0,
      cancelNoticeHours: -1, depositType: 'porcentaje',
      depositValue: 150,
    }).length).toBeGreaterThan(3);
    expect(validateLodgingUnitInput({
      name: 'Cabaña', capacityGuests: 2, nightlyRate: 650, quantity: 1,
    })).toEqual([]);
    expect(validateLodgingUnitInput({
      name: '', capacityGuests: 0, nightlyRate: -1, quantity: 0,
    })).toHaveLength(4);
  });
  it('solicitud: noches, huéspedes, nombre, teléfono y método', () => {
    const ok = validateLodgingRequest({
      checkIn: '2027-02-10', checkOut: '2027-02-12', guests: 2,
      settings: { minNights: 1, maxNights: 30 },
      customerName: 'Ana López', customerPhone: '951 000 0001',
      paymentMethod: 'efectivo', paymentMethods: ['efectivo'],
    });
    expect(ok).toEqual([]);
    const bad = validateLodgingRequest({
      checkIn: '2027-02-10', checkOut: '2027-02-11', guests: 0,
      settings: { minNights: 2, maxNights: 30 },
      customerName: 'A', customerPhone: '123',
      paymentMethod: 'tarjeta', paymentMethods: ['efectivo'],
    });
    expect(bad.length).toBeGreaterThanOrEqual(4);
  });
});

describe('eventos: total y cupo', () => {
  it('total por tipo y conteo', () => {
    const types = [ticketType(), ticketType({
      id: 'tt-2', name: 'Niños', price: 50 })];
    const selections = [
      { ticketTypeId: 'tt-1', quantity: 2 },
      { ticketTypeId: 'tt-2', quantity: 1 },
    ];
    expect(eventOrderTotal(selections, types)).toBe(250);
    expect(ticketCount(selections)).toBe(3);
  });
  it('cupo restante total y por tipo con ventas vivas', () => {
    const types = [ticketType(), ticketType({
      id: 'tt-2', name: 'Niños', price: 50, quotaPerSession: 5 })];
    const tickets = [
      ticket(), ticket({ id: 'tick-2' }),
      ticket({ id: 'tick-3', ticketTypeId: 'tt-2', typeName: 'Niños' }),
    ];
    const remaining = eventRemaining({
      session, types, orders: [order()], tickets,
      occupyingOperationIds: new Set(['op-b1']),
    });
    expect(remaining.sessionRemaining).toBe(9);
    expect(remaining.byType.get('tt-1')).toBe(8);
    expect(remaining.byType.get('tt-2')).toBe(4);
    const cancelled = eventRemaining({
      session, types, orders: [order()], tickets,
      occupyingOperationIds: new Set(),
    });
    expect(cancelled.sessionRemaining).toBe(12);
  });
  it('selección cabe o no cabe por total y por tipo', () => {
    const remainingByType = new Map([['tt-1', 2], ['tt-2', 5]]);
    expect(eventSelectionFits({
      selections: [{ ticketTypeId: 'tt-1', quantity: 2 }],
      sessionRemaining: 9, remainingByType,
    })).toBe(true);
    expect(eventSelectionFits({
      selections: [{ ticketTypeId: 'tt-1', quantity: 3 }],
      sessionRemaining: 9, remainingByType,
    })).toBe(false);
    expect(eventSelectionFits({
      selections: [{ ticketTypeId: 'tt-2', quantity: 5 }],
      sessionRemaining: 4, remainingByType,
    })).toBe(false);
    expect(eventSelectionFits({
      selections: [], sessionRemaining: 9, remainingByType,
    })).toBe(false);
  });
  it('validaciones de reglas y compra', () => {
    expect(validateEventSettings({
      minNoticeHours: 0, horizonDays: 180, cancelNoticeHours: 24,
    })).toEqual([]);
    expect(validateEventSettings({
      minNoticeHours: -1, horizonDays: 0, cancelNoticeHours: 99999,
    })).toHaveLength(3);
    expect(validateEventRequest({
      selections: [{ ticketTypeId: 'tt-1', quantity: 2 }],
      customerName: 'Ana López', customerPhone: '9510000001',
      paymentMethod: 'efectivo', paymentMethods: ['efectivo'],
    })).toEqual([]);
    expect(validateEventRequest({
      selections: [{ ticketTypeId: 'tt-1', quantity: 21 }],
      customerName: 'Ana López', customerPhone: '9510000001',
      paymentMethod: 'efectivo', paymentMethods: ['efectivo'],
    }).length).toBeGreaterThan(0);
    expect(validateEventRequest({
      selections: [],
      customerName: 'Ana López', customerPhone: '9510000001',
      paymentMethod: 'efectivo', paymentMethods: ['efectivo'],
    }).length).toBeGreaterThan(0);
  });
});

describe('estados, cancelación y cobro', () => {
  it('etiquetas cliente/negocio y pago parcial', () => {
    expect(lodgingBusinessLabel('en_ejecucion')).toBe('Hospedado');
    expect(eventCustomerLabel('confirmada')).toBe('Boletos aceptados');
    expect(paymentStatusLabel('parcial', 1300, 390))
      .toContain('saldo 910.00');
    expect(paymentStatusLabel('pendiente', 1300, 0))
      .toBe('Pendiente de pago');
  });
  it('cancelación del cliente según regla documentada', () => {
    const startsAtMs = Date.parse('2027-02-10T21:00:00Z');
    const now = new Date('2027-02-01T12:00:00Z');
    expect(customerCanCancelBooking({
      status: 'solicitada', startsAtMs, cancelNoticeHours: 48,
      paid: 0, now,
    })).toBe(true);
    expect(customerCanCancelBooking({
      status: 'confirmada', startsAtMs, cancelNoticeHours: 48,
      paid: 0, now,
    })).toBe(true);
    expect(customerCanCancelBooking({
      status: 'confirmada', startsAtMs, cancelNoticeHours: 48,
      paid: 0, now: new Date('2027-02-10T12:00:00Z'),
    })).toBe(false);
    expect(customerCanCancelBooking({
      status: 'confirmada', startsAtMs, cancelNoticeHours: 48,
      paid: 390, now,
    })).toBe(false);
    expect(customerCanCancelBooking({
      status: 'en_ejecucion', startsAtMs, cancelNoticeHours: 48,
      paid: 0, now,
    })).toBe(false);
  });
  it('cobro parcial solo en estados vivos/finalizada y sin reembolso', () => {
    expect(canRegisterBookingPayment('confirmada', 'pendiente')).toBe(true);
    expect(canRegisterBookingPayment('confirmada', 'parcial')).toBe(true);
    expect(canRegisterBookingPayment('solicitada', 'pendiente')).toBe(false);
    expect(canRegisterBookingPayment('confirmada', 'pagada')).toBe(false);
    expect(canRegisterBookingPayment('cancelada', 'reembolsada'))
      .toBe(false);
  });
  it('transiciones por tipo: sin lista; boleto sí finaliza aceptado', () => {
    expect(canTransitionFor('reservacion', 'confirmada', 'en_ejecucion'))
      .toBe(true);
    expect(canTransitionFor('reservacion', 'confirmada', 'finalizada'))
      .toBe(false);
    expect(canTransitionFor('reservacion', 'en_ejecucion', 'finalizada'))
      .toBe(true);
    expect(canTransitionFor('reservacion', 'confirmada', 'lista'))
      .toBe(false);
    expect(canTransitionFor('boleto', 'confirmada', 'finalizada'))
      .toBe(true);
    expect(canTransitionFor('boleto', 'confirmada', 'no_asistio'))
      .toBe(true);
    expect(canTransitionFor('pedido', 'confirmada', 'no_asistio'))
      .toBe(false);
  });
});

describe('plantillas $0 y checklists', () => {
  it('plantillas de alojamiento sin tarifa inventada', () => {
    expect(LODGING_TEMPLATES.map((t) => t.id))
      .toEqual(['hotel', 'cabanas']);
    for (const template of LODGING_TEMPLATES) {
      expect(template.units.length).toBeGreaterThan(0);
      for (const item of template.units) {
        expect(item).not.toHaveProperty('nightlyRate');
      }
    }
  });
  it('plantilla de eventos sin precio ni sesión', () => {
    expect(EVENT_TEMPLATES).toHaveLength(1);
    expect(EVENT_TEMPLATES[0].ticketTypes.map((t) => t.name))
      .toEqual(['General', 'Preferente', 'Niños']);
    for (const item of EVENT_TEMPLATES[0].ticketTypes) {
      expect(item).not.toHaveProperty('price');
    }
  });
  it('checklist alojamiento bloquea sin tarifa/en línea', () => {
    const blocked = lodgingChecklist({
      tenant: { isPublic: true, publicPaymentMethods: ['efectivo'] },
      settings: null,
      units: [unit({ nightlyRate: 0, available: false })],
    });
    expect(blocked.ready).toBe(false);
    const ready = lodgingChecklist({
      tenant: { isPublic: true, publicPaymentMethods: ['efectivo'] },
      settings: {
        tenantId: 't1', acceptsOnline: true, checkinTime: '15:00',
        checkoutTime: '12:00', minNights: 1, maxNights: 30,
        minNoticeDays: 0, horizonDays: 180, cancelNoticeHours: 48,
        depositType: 'ninguno', depositValue: 0,
      },
      units: [unit()],
    });
    expect(ready.ready).toBe(true);
  });
  it('checklist eventos exige sesión futura y boleto con precio', () => {
    const event: EventItem = {
      id: 'ev-1', tenantId: 't1', branchId: 'b1', name: 'Evento',
      description: '', venue: 'Patio', available: true, active: true,
      sortOrder: 0,
    };
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const ready = eventChecklist({
      tenant: { isPublic: true, publicPaymentMethods: ['efectivo'] },
      settings: {
        tenantId: 't1', acceptsOnline: true, minNoticeHours: 0,
        horizonDays: 180, cancelNoticeHours: 24,
      },
      events: [event],
      sessions: [{ ...session, startsAt: future }],
      ticketTypes: [ticketType()],
    });
    expect(ready.ready).toBe(true);
    const blocked = eventChecklist({
      tenant: { isPublic: true, publicPaymentMethods: ['efectivo'] },
      settings: null, events: [{ ...event, available: false }],
      sessions: [], ticketTypes: [ticketType({
        price: 0, available: false })],
    });
    expect(blocked.ready).toBe(false);
  });
});

describe('giros, módulos, permisos y registro', () => {
  it('giros de alojamiento y eventos', () => {
    expect(isLodgingSector('hotel')).toBe(true);
    expect(isLodgingSector('cabañas')).toBe(true);
    expect(isLodgingSector('cafeteria')).toBe(false);
    expect(isEventSector('entretenimiento')).toBe(true);
    expect(isEventSector('hotel')).toBe(false);
  });
  it('módulos en catálogo y plan Negocio; no en Básico', () => {
    expect(MODULES.map((m) => m.key)).toContain('alojamiento');
    expect(MODULES.map((m) => m.key)).toContain('eventos');
    const negocio = PLANS.find((p) => p.id === 'negocio')!;
    expect(negocio.includedModules).toContain('alojamiento');
    expect(negocio.includedModules).toContain('eventos');
    const basico = PLANS.find((p) => p.id === 'basico')!;
    expect(basico.includedModules).not.toContain('eventos');
  });
  it('permisos: staff opera sin configurar; recepción opera', () => {
    const user = {
      id: 'u1', name: 'Personal', email: 'p@demo.local',
      isSuperAdmin: false, active: true,
    };
    const staff = {
      id: 'm1', userId: 'u1', tenantId: 't1', role: 'staff' as const,
      profiles: [], grants: [], denies: [], active: true,
    };
    expect(effectivePermissions(staff).has('alojamiento.editar'))
      .toBe(true);
    expect(can(user, staff, 'alojamiento.editar')).toBe(true);
    expect(can(user, staff, 'eventos.editar')).toBe(true);
    expect(can(user, staff, 'alojamiento.configurar')).toBe(false);
    expect(can(user, staff, 'eventos.configurar')).toBe(false);
    const recepcion = { ...staff, profiles: ['recepcion'] };
    expect(can(user, recepcion, 'alojamiento.ver')).toBe(true);
    expect(can(user, recepcion, 'eventos.ver')).toBe(true);
    expect(can(user, recepcion, 'clientes.ver')).toBe(true);
    const denied = { ...staff, denies: ['eventos.editar'] };
    expect(can(user, denied, 'eventos.editar')).toBe(false);
  });
  it('registro central: alojamiento y eventos no primarios', () => {
    const alojamiento = PANEL_MODULES.find((m) => m.id === 'alojamiento')!;
    const eventos = PANEL_MODULES.find((m) => m.id === 'eventos')!;
    expect(alojamiento.moduleKey).toBe('alojamiento');
    expect(alojamiento.permission).toBe('alojamiento.ver');
    expect(alojamiento.primary).toBeFalsy();
    expect(eventos.moduleKey).toBe('eventos');
    expect(eventos.permission).toBe('eventos.ver');
    expect(eventos.primary).toBeFalsy();
  });
});

describe('marketplace público Bloque F', () => {
  it('payloads sin precios ni totales del cliente', () => {
    const lodging = buildPublicLodgingPayload({
      storeSlug: 'cabanas', unitId: 'unit-1',
      checkIn: '2027-02-10', checkOut: '2027-02-12', guests: 2,
      customerName: ' Ana  López ', customerPhone: '951 000 0001',
      paymentMethod: 'efectivo', note: ' Llegamos  tarde ',
      idempotencyKey: 'res-1',
    });
    expect(lodging).toEqual({
      p_store_slug: 'cabanas', p_unit_id: 'unit-1',
      p_check_in: '2027-02-10', p_check_out: '2027-02-12', p_guests: 2,
      p_customer_name: 'Ana López', p_customer_phone: '9510000001',
      p_payment_method: 'efectivo', p_note: 'Llegamos tarde',
      p_idempotency_key: 'res-1',
    });
    const events = buildPublicEventOrderPayload({
      storeSlug: 'cabanas', sessionId: 'sess-1',
      selections: [
        { ticketTypeId: 'tt-1', quantity: 2 },
        { ticketTypeId: 'tt-2', quantity: 0 },
      ],
      customerName: 'Ana López', customerPhone: '9510000001',
      paymentMethod: 'tarjeta', idempotencyKey: 'bol-1',
    });
    expect(events.p_selections).toEqual([
      { ticket_type_id: 'tt-1', quantity: 2 }]);
    expect(JSON.stringify(events)).not.toMatch(/price|total/i);
    expect(JSON.stringify(lodging)).not.toMatch(/rate|total|deposit/i);
  });
  it('sin columnas 020 no se finge reservar ni comprar', () => {
    const store = mapMarketStore({
      id: 's1', slug: 'hotel', name: 'Hotel', sector: 'hotel',
      is_open: true,
    });
    expect(canReserveLodging(store)).toBe(false);
    expect(canBuyTickets(store)).toBe(false);
    expect(mapMarketLodging(null).available).toBe(false);
    expect(mapMarketEvents(null).available).toBe(false);
  });
  it('demo etiquetada: Reservar y Comprar boletos sin productos', () => {
    const catalog = demoMarketCatalog('hotel-ejemplo')!;
    expect(canReserveLodging(catalog.store)).toBe(true);
    expect(canBuyTickets(catalog.store)).toBe(true);
    expect(catalog.products).toEqual([]);
    expect(catalog.lodging?.units.length).toBeGreaterThan(0);
    expect(catalog.events?.events.length).toBeGreaterThan(0);
    expect(catalog.events?.sessions[0].remaining).toBeGreaterThan(0);
  });
});

describe('alarma, demo y finanzas', () => {
  it('alarma reconoce reservaciones y boletos en línea', () => {
    expect(alarmKind('alojamiento_en_linea')).toBe('reservacion');
    expect(alarmKind('eventos_en_linea')).toBe('boleto');
    expect(alarmKind('agenda_en_linea')).toBe('cita');
    expect(alarmKind('marketplace')).toBe('pedido');
    const pending = unacknowledgedOrders([
      { id: '1', folio: 'RES-1', customerName: 'Ana', total: 1300,
        channel: 'alojamiento_en_linea', status: 'solicitada',
        createdAt: '2027-02-01T12:00:00Z' },
      { id: '2', folio: 'BOL-1', customerName: 'Ana', total: 250,
        channel: 'eventos_manual', status: 'solicitada',
        createdAt: '2027-02-01T12:00:00Z' },
      { id: '3', folio: 'BOL-2', customerName: 'Ana', total: 250,
        channel: 'eventos_en_linea', status: 'confirmada',
        createdAt: '2027-02-01T12:00:00Z' },
    ]);
    expect(pending.map((o) => o.id)).toEqual(['1']);
  });
  it('demo cabañas/eventos etiquetada con anticipo y saldo', () => {
    const db = seedDB();
    const tenant = db.tenants.find(
      (t) => t.id === 'tenant-cabanas-eventos-demo')!;
    expect(tenant.demo).toBe(true);
    expect(tenant.name).toContain('(demo)');
    const units = (db.lodgingUnits ?? [])
      .filter((u) => u.tenantId === tenant.id);
    expect(units.some((u) => u.available && u.nightlyRate > 0)).toBe(true);
    expect(units.some((u) => !u.available && u.nightlyRate === 0))
      .toBe(true);
    const op = db.operations.find((o) => o.id === 'op-res-demo-2')!;
    expect(op.paymentStatus).toBe('parcial');
    const paid = (db.payments ?? [])
      .filter((p) => p.operationId === op.id
        && p.status === 'completado')
      .reduce((sum, p) => sum + p.amount, 0);
    expect(balanceDue(op.total, paid)).toBe(1995);
    expect((db.eventTickets ?? [])
      .filter((t) => t.tenantId === tenant.id)).toHaveLength(3);
  });
  it('normalización inyecta demo F sin borrar lo capturado', () => {
    const db = seedDB();
    db.tenants = db.tenants.filter(
      (t) => t.id !== 'tenant-cabanas-eventos-demo');
    delete db.lodgingUnits;
    delete db.eventItems;
    const normalized = normalizeDemoDb(db);
    expect(normalized.tenants.some(
      (t) => t.id === 'tenant-cabanas-eventos-demo')).toBe(true);
    expect((normalized.lodgingUnits ?? []).length).toBeGreaterThan(0);
    expect((normalized.eventItems ?? []).length).toBeGreaterThan(0);
  });
  it('finanzas: reservación/boleto finalizados sin costo inventado', () => {
    const db = seedDB();
    const tenantId = 'tenant-cabanas-eventos-demo';
    for (const op of db.operations) {
      if (op.tenantId === tenantId) op.status = 'finalizada';
    }
    const today = new Date().toISOString().slice(0, 10);
    const report = profitabilityReport(
      db, tenantId, '2000-01-01', '2999-12-31', today);
    // 1300 + 2850 + 250 finalizados cuentan como ingreso.
    expect(report.sales).toBeGreaterThanOrEqual(4400);
    // Anticipo completado entra a cobros.
    expect(report.collections).toBeGreaterThanOrEqual(855);
  });
});
