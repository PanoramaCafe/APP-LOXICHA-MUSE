// Bloque E: agenda y citas (lógica pura + demo + permisos + payload).
import { describe, expect, it } from 'vitest';
import {
  AGENDA_TEMPLATES, agendaChecklist, agendaTemplateById,
  availableSlots, customerCanCancelAppointment, dateAtMinutes,
  isAgendaSector, nextAppointmentAction, normalizePhone10,
  professionalSlots, rangesOverlap,
  recommendedAgendaTemplates, searchAgendaTemplates,
  slotStepMinutes, validateAppointmentRequest, validateServiceInput,
} from '../src/domain/agenda';
import { canTransitionFor } from '../src/domain/operations';
import type {
  Appointment, AppointmentService, Professional, ProfessionalBlock,
  ProfessionalSchedule,
} from '../src/domain/types';
import {
  buildPublicAppointmentPayload, canBookAppointments,
  demoMarketCatalog,
} from '../src/infrastructure/marketplace';
import { seedDB } from '../src/infrastructure/seed';
import { normalizeDemoDb } from '../src/infrastructure/repository';
import { can, effectivePermissions } from '../src/security/permissions';
import { alarmKind, unacknowledgedOrders } from '../src/modules/pedidos/alarm';
import { PANEL_MODULES } from '../src/modules/registry';

const DATE = '2027-01-04'; // lunes
const NOW = dateAtMinutes('2027-01-01', 8 * 60)!;

const service: AppointmentService = {
  id: 'svc-1', tenantId: 't1', name: 'Corte', description: '',
  durationMinutes: 30, price: 120, available: true, active: true,
  sortOrder: 0,
};
const pro = (id: string, name: string, sortOrder: number): Professional => ({
  id, tenantId: 't1', branchId: 'b1', name, serviceIds: ['svc-1'],
  active: true, sortOrder,
});
const schedule = (
  professionalId: string, startTime = '09:00', endTime = '12:00',
): ProfessionalSchedule => ({
  id: `sch-${professionalId}-${startTime}`, tenantId: 't1',
  professionalId, weekday: 1, startTime, endTime,
});
const iso = (minutes: number) => dateAtMinutes(DATE, minutes)!.toISOString();
const appt = (
  operationId: string, professionalId: string,
  startMin: number, endMin: number,
): Appointment => ({
  id: `appt-${operationId}`, tenantId: 't1', branchId: 'b1',
  operationId, serviceId: 'svc-1', serviceName: 'Corte',
  durationMinutes: 30, professionalId, professionalName: 'Pro',
  startsAt: iso(startMin), endsAt: iso(endMin),
  customerNote: '', privateNote: '', channel: 'agenda_en_linea',
  createdAt: NOW.toISOString(),
});

describe('disponibilidad y choques', () => {
  it('genera horas según horario y duración, sin pasarse del cierre', () => {
    const slots = professionalSlots({
      dateKey: DATE, durationMinutes: 30,
      schedules: [schedule('p1')], blocks: [], busy: [],
      minNoticeMinutes: 0, now: NOW,
    });
    expect(slots.map((s) => s.time)).toEqual(
      ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30']);
  });

  it('duración corta usa paso de 15 minutos', () => {
    expect(slotStepMinutes(15)).toBe(15);
    expect(slotStepMinutes(30)).toBe(30);
    const slots = professionalSlots({
      dateKey: DATE, durationMinutes: 15,
      schedules: [schedule('p1', '09:00', '10:00')],
      blocks: [], busy: [], minNoticeMinutes: 0, now: NOW,
    });
    expect(slots.map((s) => s.time)).toEqual(
      ['09:00', '09:15', '09:30', '09:45']);
  });

  it('cita viva y bloqueo quitan las horas traslapadas', () => {
    const slots = availableSlots({
      dateKey: DATE, service,
      professionals: [pro('p1', 'Uno', 0)],
      schedules: [schedule('p1')],
      blocks: [{
        id: 'blk', tenantId: 't1', professionalId: 'p1',
        startsAt: iso(11 * 60), endsAt: iso(12 * 60), reason: 'Comida',
      } satisfies ProfessionalBlock],
      appointments: [appt('op1', 'p1', 10 * 60, 10 * 60 + 30)],
      occupyingOperationIds: new Set(['op1']),
      minNoticeMinutes: 0, now: NOW,
    });
    expect(slots.map((s) => s.time)).toEqual(['09:00', '09:30', '10:30']);
  });

  it('cita cancelada (no ocupa) no bloquea; reprogramar se excluye', () => {
    const base = {
      dateKey: DATE, service,
      professionals: [pro('p1', 'Uno', 0)],
      schedules: [schedule('p1')],
      blocks: [],
      appointments: [appt('op1', 'p1', 10 * 60, 10 * 60 + 30)],
      minNoticeMinutes: 0, now: NOW,
    };
    expect(availableSlots({
      ...base, occupyingOperationIds: new Set<string>(),
    }).map((s) => s.time)).toContain('10:00');
    expect(availableSlots({
      ...base, occupyingOperationIds: new Set(['op1']),
      excludeOperationId: 'op1',
    }).map((s) => s.time)).toContain('10:00');
  });

  it('«cualquiera» asigna el primer profesional libre por orden', () => {
    const slots = availableSlots({
      dateKey: DATE, service,
      professionals: [pro('p2', 'Dos', 1), pro('p1', 'Uno', 0)],
      schedules: [schedule('p1'), schedule('p2')],
      blocks: [],
      appointments: [appt('op1', 'p1', 10 * 60, 10 * 60 + 30)],
      occupyingOperationIds: new Set(['op1']),
      minNoticeMinutes: 0, now: NOW,
    });
    expect(slots.find((s) => s.time === '09:00')?.professionalId).toBe('p1');
    expect(slots.find((s) => s.time === '10:00')?.professionalId).toBe('p2');
  });

  it('anticipación mínima quita horas demasiado cercanas', () => {
    const slots = professionalSlots({
      dateKey: DATE, durationMinutes: 30,
      schedules: [schedule('p1')], blocks: [], busy: [],
      minNoticeMinutes: 60, now: dateAtMinutes(DATE, 9 * 60 + 30)!,
    });
    expect(slots[0]?.time).toBe('10:30');
  });

  it('traslape: bordes que se tocan no chocan', () => {
    expect(rangesOverlap(0, 30, 30, 60)).toBe(false);
    expect(rangesOverlap(0, 31, 30, 60)).toBe(true);
  });
});

describe('estados y cancelación del cliente', () => {
  it('cita no usa lista; pedido no usa no_asistio ni salta lista', () => {
    expect(canTransitionFor('cita', 'en_ejecucion', 'finalizada')).toBe(true);
    expect(canTransitionFor('cita', 'en_ejecucion', 'lista')).toBe(false);
    expect(canTransitionFor('cita', 'confirmada', 'no_asistio')).toBe(true);
    expect(canTransitionFor('pedido', 'confirmada', 'no_asistio')).toBe(false);
    expect(canTransitionFor('pedido', 'en_ejecucion', 'finalizada')).toBe(false);
    expect(canTransitionFor('pedido', 'en_ejecucion', 'lista')).toBe(true);
  });

  it('siguiente acción del negocio', () => {
    expect(nextAppointmentAction('solicitada')?.to).toBe('confirmada');
    expect(nextAppointmentAction('confirmada')?.to).toBe('en_ejecucion');
    expect(nextAppointmentAction('en_ejecucion')?.to).toBe('finalizada');
    expect(nextAppointmentAction('finalizada')).toBeNull();
  });

  it('cliente cancela solicitada siempre; aceptada solo con anticipación', () => {
    const startsAt = iso(12 * 60);
    const now = dateAtMinutes(DATE, 9 * 60)!;
    expect(customerCanCancelAppointment({
      status: 'solicitada', startsAt, cancelNoticeMinutes: 120, now,
    })).toBe(true);
    expect(customerCanCancelAppointment({
      status: 'confirmada', startsAt, cancelNoticeMinutes: 120, now,
    })).toBe(true);
    expect(customerCanCancelAppointment({
      status: 'confirmada', startsAt, cancelNoticeMinutes: 120,
      now: dateAtMinutes(DATE, 11 * 60)!,
    })).toBe(false);
    expect(customerCanCancelAppointment({
      status: 'en_ejecucion', startsAt, cancelNoticeMinutes: 0, now,
    })).toBe(false);
  });
});

describe('validación y plantillas', () => {
  it('teléfono MX con +52 y validación de solicitud', () => {
    expect(normalizePhone10('+52 951 111 1111')).toBe('9511111111');
    expect(validateAppointmentRequest({
      customerName: 'Ana', customerPhone: '9511111111',
      paymentMethod: 'efectivo', paymentMethods: ['efectivo'],
    })).toEqual([]);
    expect(validateAppointmentRequest({
      customerName: '', customerPhone: '123',
      paymentMethod: '', paymentMethods: ['efectivo'],
    }).length).toBeGreaterThanOrEqual(3);
  });

  it('servicio: duración y precio dentro de rango', () => {
    expect(validateServiceInput({
      name: 'Corte', durationMinutes: 30, price: 120,
    })).toEqual([]);
    expect(validateServiceInput({
      name: 'Corte', durationMinutes: 3, price: -1,
    }).length).toBe(2);
  });

  it('plantillas buscables con odontología explícita, sin precios', () => {
    expect(AGENDA_TEMPLATES.map((t) => t.id)).toEqual([
      'odontologia', 'consultorio-general', 'barberia', 'salon',
      'taller', 'veterinaria', 'asesoria',
    ]);
    const odonto = agendaTemplateById('odontologia');
    expect(odonto?.label).toContain('Odontología');
    expect(odonto?.services.map((x) => x.name)).toContain(
      'Limpieza dental');
    // Alias histórico de la plantilla dental.
    expect(agendaTemplateById('consultorio')?.id).toBe('odontologia');
    for (const query of ['odontología', 'odontologia', 'dentista',
      'dental']) {
      expect(searchAgendaTemplates(query).map((t) => t.id),
        query).toContain('odontologia');
    }
    expect(searchAgendaTemplates('peluquería').map((t) => t.id))
      .toContain('salon');
    // Para un consultorio, odontología y consultorio general van arriba.
    expect(recommendedAgendaTemplates('consultorio')
      .slice(0, 2).map((t) => t.id))
      .toEqual(['odontologia', 'consultorio-general']);
    expect(recommendedAgendaTemplates('odontologia')[0].id)
      .toBe('odontologia');
    expect(isAgendaSector('odontologia')).toBe(true);
    expect(isAgendaSector('entretenimiento')).toBe(false);
    for (const template of AGENDA_TEMPLATES) {
      expect(template.services.length).toBeGreaterThan(0);
      for (const s of template.services) {
        expect(s).not.toHaveProperty('price');
        expect(s.durationMinutes).toBeGreaterThanOrEqual(5);
      }
    }
    expect(isAgendaSector('barberia')).toBe(true);
    expect(isAgendaSector('cafeteria')).toBe(false);
  });

  it('checklist exige datos reales para publicar', () => {
    const empty = agendaChecklist({
      tenant: { isPublic: false, publicPaymentMethods: ['efectivo'] },
      services: [], professionals: [], schedules: [],
      settings: null,
    });
    expect(empty.ready).toBe(false);
    expect(empty.canActivateOnline).toBe(false);
    // Cada paso pendiente trae botón directo a su sección.
    for (const item of empty.items) {
      expect(item.actionLabel.length).toBeGreaterThan(0);
      expect(item.target.length).toBeGreaterThan(0);
    }
    expect(empty.items.map((i) => i.id)).toContain('horario');
    // Completo salvo encender en línea (y publicar): un toque claro.
    const casi = agendaChecklist({
      tenant: { isPublic: false, publicPaymentMethods: ['efectivo'] },
      services: [service],
      professionals: [pro('p1', 'Uno', 0)],
      schedules: [schedule('p1')],
      settings: null,
    });
    expect(casi.ready).toBe(false);
    expect(casi.canActivateOnline).toBe(true);
    expect(casi.blocking.map((i) => i.id).sort())
      .toEqual(['en-linea', 'publica']);
    // Sin horario no hay activación de un toque.
    const sinHorario = agendaChecklist({
      tenant: { isPublic: true, publicPaymentMethods: ['efectivo'] },
      services: [service],
      professionals: [pro('p1', 'Uno', 0)],
      schedules: [],
      settings: null,
    });
    expect(sinHorario.canActivateOnline).toBe(false);
    const ready = agendaChecklist({
      tenant: { isPublic: true, publicPaymentMethods: ['efectivo'] },
      services: [service],
      professionals: [pro('p1', 'Uno', 0)],
      schedules: [schedule('p1')],
      settings: {
        tenantId: 't1', acceptsOnlineAppointments: true,
        minNoticeMinutes: 60, horizonDays: 30, cancelNoticeMinutes: 120,
      },
    });
    expect(ready.ready).toBe(true);
    expect(ready.canActivateOnline).toBe(false);
  });
});

describe('marketplace, payload y demo etiquetada', () => {
  it('payload público nunca lleva precio', () => {
    const payload = buildPublicAppointmentPayload({
      storeSlug: 'barberia', serviceId: 'svc-1', professionalId: null,
      startsAt: iso(600), customerName: ' Ana  Prueba ',
      customerPhone: '+52 9511111111', paymentMethod: 'efectivo',
      note: ' nota ', idempotencyKey: 'clave-123456',
    });
    expect(Object.keys(payload).some((k) => k.includes('price'))).toBe(false);
    expect(payload.p_customer_phone).toBe('9511111111');
    expect(payload.p_customer_name).toBe('Ana Prueba');
  });

  it('barbería demo etiquetada con agenda; comida sin agenda', async () => {
    const catalog = await demoMarketCatalog('barberia-ejemplo');
    expect(catalog?.store.name).toContain('ejemplo');
    expect(canBookAppointments(catalog!.store)).toBe(true);
    expect(catalog?.agenda?.available).toBe(true);
    expect(catalog?.agenda?.services.length).toBeGreaterThan(0);
    expect(catalog?.products).toEqual([]);
  });

  it('demo del panel: barbería ejemplo con citas enlazadas a operaciones', () => {
    const db = seedDB();
    const tenant = db.tenants.find((t) => t.id === 'tenant-barberia-demo');
    expect(tenant?.name).toContain('(demo)');
    const appointments = db.appointments ?? [];
    expect(appointments.length).toBeGreaterThan(0);
    for (const appointment of appointments) {
      const op = db.operations.find(
        (o) => o.id === appointment.operationId);
      expect(op?.type).toBe('cita');
    }
    // Servicio de plantilla demo en $0 y no disponible.
    expect((db.appointmentServices ?? []).some(
      (s) => s.price === 0 && !s.available)).toBe(true);
  });

  it('normalizeDemoDb inyecta la barbería en datos viejos sin borrar', () => {
    const old = seedDB();
    const stripped = {
      ...old,
      tenants: old.tenants.filter((t) => t.id !== 'tenant-barberia-demo'),
      appointments: [], appointmentServices: [],
    };
    const normalized = normalizeDemoDb(stripped as typeof old);
    expect(normalized.tenants.some(
      (t) => t.id === 'tenant-barberia-demo')).toBe(true);
    expect((normalized.appointments ?? []).length).toBeGreaterThan(0);
  });
});

describe('permisos, registro y alarma', () => {
  it('recepción opera agenda sin configurar; staff no configura', () => {
    const recepcion = {
      id: 'm1', tenantId: 't1', userId: 'u1', role: 'staff',
      profiles: ['recepcion'], grants: [], denies: [], active: true,
    } as never;
    const perms = effectivePermissions(recepcion);
    expect(perms.has('agenda.ver')).toBe(true);
    expect(perms.has('agenda.editar')).toBe(true);
    expect(perms.has('agenda.configurar')).toBe(false);
    expect(can({ id: 'u1', active: true } as never, recepcion, 'agenda.editar')).toBe(true);
  });

  it('módulo Agenda registrado con permiso agenda.ver', () => {
    const agenda = PANEL_MODULES.find((m) => m.id === 'agenda');
    expect(agenda?.moduleKey).toBe('agenda');
    expect(agenda?.permission).toBe('agenda.ver');
  });

  it('alarma distingue cita de pedido y no rompe pedidos', () => {
    expect(alarmKind('agenda_en_linea')).toBe('cita');
    expect(alarmKind('marketplace')).toBe('pedido');
    const pending = unacknowledgedOrders([
      { id: '1', channel: 'marketplace', status: 'solicitada',
        acknowledgedAt: null, createdAt: NOW.toISOString() },
      { id: '2', channel: 'agenda_en_linea', status: 'solicitada',
        acknowledgedAt: null, createdAt: NOW.toISOString() },
      { id: '3', channel: 'agenda_en_linea', status: 'confirmada',
        acknowledgedAt: NOW.toISOString(), createdAt: NOW.toISOString() },
    ] as never);
    expect(pending.map((p: { id: string }) => p.id)).toEqual(['1', '2']);
  });
});
