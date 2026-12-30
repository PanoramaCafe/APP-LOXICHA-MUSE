// Agenda y citas (Bloque E): lógica pura compartida por el panel del
// negocio, la tienda pública y la demo. Sin React ni red: se prueba sola
// en tests/agenda.test.ts. El servidor (migración 019) revalida todo con
// las mismas reglas; esto solo evita errores antes de enviar.
//
// Alcance administrativo: servicios, profesionales, horarios y citas.
// SIN expediente clínico, diagnósticos ni datos sensibles de salud: la
// nota del cliente y la nota privada son administrativas y cortas.
import { isAppointmentGroup } from './sectorProfile';
import type {
  AgendaSettings, Appointment, AppointmentService, Professional,
  ProfessionalBlock, ProfessionalSchedule, PublicPaymentMethod, Tenant,
} from './types';

/** Giros que nacen con agenda (perfil por giro, sectorProfile.ts).
 * Entretenimiento NO va aquí: su acción principal es boletos. */
export const AGENDA_SECTORS: ReadonlySet<string> = new Set([
  'servicios', 'odontologia', 'consultorio', 'barberia', 'salon',
]);

export const isAgendaSector = (sector: string): boolean =>
  isAppointmentGroup(sector);

export const WEEKDAY_LABELS: Record<number, string> = {
  1: 'Lunes', 2: 'Martes', 3: 'Miércoles', 4: 'Jueves',
  5: 'Viernes', 6: 'Sábado', 7: 'Domingo',
};
export const WEEKDAY_SHORT: Record<number, string> = {
  1: 'lun', 2: 'mar', 3: 'mié', 4: 'jue', 5: 'vie', 6: 'sáb', 7: 'dom',
};

/** Día ISO (1 lunes … 7 domingo) de una fecha local. */
export const isoWeekday = (date: Date): number =>
  ((date.getDay() + 6) % 7) + 1;

/** "09:30" → minutos desde medianoche; null si no es hora válida. */
export function timeToMinutes(value: string): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec((value ?? '').trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export const minutesToTime = (minutes: number): string =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:`
  + `${String(minutes % 60).padStart(2, '0')}`;

/** Fecha local AAAA-MM-DD (sin depender de la zona UTC). */
export function localDateKey(date: Date): string {
  return `${date.getFullYear()}-`
    + `${String(date.getMonth() + 1).padStart(2, '0')}-`
    + `${String(date.getDate()).padStart(2, '0')}`;
}

export function addDaysKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, m - 1, d + days);
  return localDateKey(date);
}

/** Fecha local desde AAAA-MM-DD + minutos; null si la fecha no existe. */
export function dateAtMinutes(dateKey: string, minutes: number): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey ?? '');
  if (!match) return null;
  const date = new Date(
    Number(match[1]), Number(match[2]) - 1, Number(match[3]),
    Math.floor(minutes / 60), minutes % 60, 0, 0);
  if (localDateKey(date) !== dateKey) return null;
  return date;
}

/** ¿Se cruzan dos intervalos [inicio, fin)? Tocarse en la orilla no choca. */
export const rangesOverlap = (
  aStart: number, aEnd: number, bStart: number, bEnd: number,
): boolean => aStart < bEnd && bStart < aEnd;

/**
 * Paso entre horas ofrecidas: servicios cortos cada 15 min, el resto cada
 * 30. Es una regla fija y sencilla (sin otra configuración que entender);
 * la duración real siempre manda para el choque.
 */
export const slotStepMinutes = (durationMinutes: number): number =>
  (durationMinutes < 30 ? 15 : 30);

export interface BusyRange { startsAt: string; endsAt: string }

export interface AppointmentSlot {
  /** Hora local "09:30". */
  time: string;
  startsAt: string;
  endsAt: string;
  professionalId: string;
  professionalName: string;
}

/**
 * Horas reales disponibles de UN profesional en un día: horario semanal
 * menos bloqueos, citas que ocupan y anticipación mínima. `busy` son los
 * intervalos ocupados (citas vivas) ya filtrados por profesional.
 */
export function professionalSlots(input: {
  dateKey: string;
  durationMinutes: number;
  schedules: ProfessionalSchedule[];
  blocks: BusyRange[];
  busy: BusyRange[];
  minNoticeMinutes: number;
  now: Date;
}): { time: string; startsAt: string; endsAt: string }[] {
  const duration = input.durationMinutes;
  if (!Number.isInteger(duration) || duration < 5 || duration > 480) {
    return [];
  }
  const dayStart = dateAtMinutes(input.dateKey, 0);
  if (!dayStart) return [];
  const weekday = isoWeekday(dayStart);
  const earliest = input.now.getTime()
    + Math.max(0, input.minNoticeMinutes) * 60_000;
  const occupied = [...input.blocks, ...input.busy]
    .map((r) => ({
      start: new Date(r.startsAt).getTime(),
      end: new Date(r.endsAt).getTime(),
    }))
    .filter((r) => Number.isFinite(r.start) && Number.isFinite(r.end)
      && r.end > r.start);
  const step = slotStepMinutes(duration);
  const slots: { time: string; startsAt: string; endsAt: string }[] = [];
  const seen = new Set<string>();
  for (const schedule of input.schedules) {
    if (schedule.weekday !== weekday) continue;
    const startMin = timeToMinutes(schedule.startTime);
    const endMin = timeToMinutes(schedule.endTime);
    if (startMin === null || endMin === null || endMin <= startMin) continue;
    for (let minute = startMin; minute + duration <= endMin; minute += step) {
      const start = dateAtMinutes(input.dateKey, minute);
      if (!start) continue;
      const startMs = start.getTime();
      const endMs = startMs + duration * 60_000;
      if (startMs < earliest) continue;
      if (occupied.some((r) => rangesOverlap(startMs, endMs, r.start, r.end))) {
        continue;
      }
      const time = minutesToTime(minute);
      if (seen.has(time)) continue;
      seen.add(time);
      slots.push({
        time,
        startsAt: start.toISOString(),
        endsAt: new Date(endMs).toISOString(),
      });
    }
  }
  return slots.sort((a, b) => a.time.localeCompare(b.time));
}

/** ¿Este profesional realiza el servicio y está activo? */
export const professionalCanDo = (
  professional: Professional, serviceId: string,
): boolean => professional.active
  && professional.serviceIds.includes(serviceId);

/**
 * Disponibilidad combinada para la tienda pública y la cita manual:
 * con profesional elegido, sus horas; con «cualquiera», la unión de horas
 * y el primer profesional libre (orden del negocio) en cada hora.
 */
export function availableSlots(input: {
  dateKey: string;
  service: Pick<AppointmentService, 'id' | 'durationMinutes'>;
  professionals: Professional[];
  schedules: ProfessionalSchedule[];
  blocks: ProfessionalBlock[];
  appointments: Appointment[];
  /** Estados que ocupan horario (operaciones vivas). */
  occupyingOperationIds: ReadonlySet<string>;
  professionalId?: string | null;
  minNoticeMinutes: number;
  now: Date;
  /** Al reprogramar, la propia cita no se bloquea a sí misma. */
  excludeOperationId?: string;
}): AppointmentSlot[] {
  const candidates = input.professionals
    .filter((p) => professionalCanDo(p, input.service.id))
    .filter((p) => !input.professionalId || p.id === input.professionalId)
    .sort((a, b) => a.sortOrder - b.sortOrder
      || a.name.localeCompare(b.name, 'es'));
  const byTime = new Map<string, AppointmentSlot>();
  for (const professional of candidates) {
    const busy = input.appointments
      .filter((a) => a.professionalId === professional.id
        && input.occupyingOperationIds.has(a.operationId)
        && a.operationId !== input.excludeOperationId)
      .map((a) => ({ startsAt: a.startsAt, endsAt: a.endsAt }));
    const blocks = input.blocks
      .filter((b) => b.professionalId === professional.id)
      .map((b) => ({ startsAt: b.startsAt, endsAt: b.endsAt }));
    const slots = professionalSlots({
      dateKey: input.dateKey,
      durationMinutes: input.service.durationMinutes,
      schedules: input.schedules.filter(
        (s) => s.professionalId === professional.id),
      blocks, busy,
      minNoticeMinutes: input.minNoticeMinutes,
      now: input.now,
    });
    for (const slot of slots) {
      if (!byTime.has(slot.time)) {
        byTime.set(slot.time, {
          ...slot,
          professionalId: professional.id,
          professionalName: professional.name,
        });
      }
    }
  }
  return [...byTime.values()]
    .sort((a, b) => a.time.localeCompare(b.time));
}

/** Estados de operación que ocupan el horario de una cita. */
export const OCCUPYING_STATUSES: ReadonlySet<string> = new Set([
  'solicitada', 'confirmada', 'en_ejecucion',
]);

// ------------------------------------------------------------ estados ----

/** Lo que ve el cliente en su seguimiento. */
export function appointmentCustomerLabel(status: string): string {
  switch (status) {
    case 'solicitada': return 'Cita solicitada';
    case 'confirmada': return 'Cita aceptada';
    case 'en_ejecucion': return 'En curso';
    case 'finalizada': return 'Terminada';
    case 'rechazada': return 'No pudimos aceptar tu cita';
    case 'cancelada': return 'Cita cancelada';
    case 'no_asistio': return 'No asistió';
    case 'vencida': return 'Cita vencida';
    default: return status;
  }
}

/** Lo que ve el negocio en su agenda. */
export function appointmentBusinessLabel(status: string): string {
  switch (status) {
    case 'solicitada': return 'Nueva · por aceptar';
    case 'confirmada': return 'Aceptada';
    case 'en_ejecucion': return 'En curso';
    case 'finalizada': return 'Terminada';
    case 'rechazada': return 'Rechazada';
    case 'cancelada': return 'Cancelada';
    case 'no_asistio': return 'No asistió';
    case 'vencida': return 'Vencida';
    default: return status;
  }
}

/** Clase de color de la insignia de estado (tokens del sistema visual). */
export function appointmentStatusBadge(status: string): string {
  switch (status) {
    case 'solicitada': return 'warn';
    case 'confirmada': return 'info';
    case 'en_ejecucion': return 'warn';
    case 'finalizada': return 'ok';
    case 'rechazada': case 'cancelada': case 'no_asistio': return 'bad';
    default: return '';
  }
}

export const APPOINTMENT_TERMINAL: ReadonlySet<string> = new Set([
  'finalizada', 'rechazada', 'cancelada', 'no_asistio', 'vencida',
]);

/** Siguiente paso principal del negocio según estado. */
export function nextAppointmentAction(
  status: string,
): { to: string; label: string } | null {
  switch (status) {
    case 'solicitada': return { to: 'confirmada', label: 'Aceptar cita' };
    case 'confirmada': return { to: 'en_ejecucion', label: 'Empezar' };
    case 'en_ejecucion': return { to: 'finalizada', label: 'Terminar' };
    default: return null;
  }
}

/**
 * Cancelación del cliente en línea (regla documentada): mientras la cita
 * está solicitada siempre puede; ya aceptada, solo si falta al menos la
 * anticipación configurada por el negocio. En curso o terminada, no:
 * debe contactar al negocio. El servidor aplica la misma regla.
 */
export function customerCanCancelAppointment(input: {
  status: string;
  startsAt: string;
  cancelNoticeMinutes: number;
  now: Date;
}): boolean {
  if (input.status === 'solicitada') return true;
  if (input.status !== 'confirmada') return false;
  const startMs = new Date(input.startsAt).getTime();
  if (!Number.isFinite(startMs)) return false;
  return startMs - input.now.getTime()
    >= Math.max(0, input.cancelNoticeMinutes) * 60_000;
}

/** ¿Se puede registrar el cobro de la cita en este estado? */
export const canRegisterAppointmentPayment = (
  status: string, paymentStatus: string,
): boolean => paymentStatus === 'pendiente'
  && ['confirmada', 'en_ejecucion', 'finalizada'].includes(status);

// --------------------------------------------------------- validación ----

export const DEFAULT_AGENDA_SETTINGS: Omit<AgendaSettings, 'tenantId'> = {
  acceptsOnlineAppointments: false,
  minNoticeMinutes: 60,
  horizonDays: 30,
  cancelNoticeMinutes: 120,
};

export function validateAgendaSettings(input: {
  minNoticeMinutes: number;
  horizonDays: number;
  cancelNoticeMinutes: number;
}): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(input.minNoticeMinutes)
      || input.minNoticeMinutes < 0 || input.minNoticeMinutes > 10080) {
    errors.push('La anticipación mínima debe ser de 0 a 10,080 minutos (7 días).');
  }
  if (!Number.isInteger(input.horizonDays)
      || input.horizonDays < 1 || input.horizonDays > 180) {
    errors.push('Los días para agendar deben ser de 1 a 180.');
  }
  if (!Number.isInteger(input.cancelNoticeMinutes)
      || input.cancelNoticeMinutes < 0 || input.cancelNoticeMinutes > 10080) {
    errors.push('La anticipación para cancelar debe ser de 0 a 10,080 minutos (7 días).');
  }
  return errors;
}

export function validateServiceInput(input: {
  name: string; durationMinutes: number; price: number;
  description?: string;
}): string[] {
  const errors: string[] = [];
  const name = input.name.trim().replace(/\s+/g, ' ');
  if (name.length < 1 || name.length > 120) {
    errors.push('Escribe el nombre del servicio (hasta 120 caracteres).');
  }
  if (!Number.isInteger(input.durationMinutes)
      || input.durationMinutes < 5 || input.durationMinutes > 480) {
    errors.push('La duración debe ser de 5 a 480 minutos.');
  }
  if (!Number.isFinite(input.price) || input.price < 0
      || input.price > 50000) {
    errors.push('El precio debe ser de $0 a $50,000.00.');
  }
  if ((input.description ?? '').length > 500) {
    errors.push('La descripción puede tener hasta 500 caracteres.');
  }
  return errors;
}

export function validateScheduleInput(input: {
  weekday: number; startTime: string; endTime: string;
}): string[] {
  const errors: string[] = [];
  if (!Number.isInteger(input.weekday)
      || input.weekday < 1 || input.weekday > 7) {
    errors.push('Elige un día de la semana válido.');
  }
  const start = timeToMinutes(input.startTime);
  const end = timeToMinutes(input.endTime);
  if (start === null || end === null) {
    errors.push('Escribe las horas en formato 24 h (ej. 09:00 a 18:00).');
  } else if (end <= start) {
    errors.push('La hora de término debe ser después de la hora de inicio.');
  }
  return errors;
}

/** Teléfono México a 10 dígitos (acepta +52 / 521), igual que la RPC. */
export function normalizePhone10(phone: string): string {
  let digits = (phone ?? '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('52')) digits = digits.slice(2);
  if (digits.length === 13 && digits.startsWith('521')) digits = digits.slice(3);
  return digits;
}

export function validateAppointmentRequest(input: {
  customerName: string;
  customerPhone: string;
  paymentMethod: PublicPaymentMethod | '';
  paymentMethods: PublicPaymentMethod[];
  note?: string;
}): string[] {
  const errors: string[] = [];
  const name = input.customerName.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 80) {
    errors.push('Escribe tu nombre (de 2 a 80 caracteres).');
  }
  if (!/^[0-9]{10}$/.test(normalizePhone10(input.customerPhone))) {
    errors.push('Escribe un teléfono válido de 10 dígitos.');
  }
  if (!input.paymentMethod
      || !input.paymentMethods.includes(input.paymentMethod)) {
    errors.push('Elige un método de pago de los que acepta el negocio.');
  }
  if ((input.note ?? '').length > 300) {
    errors.push('La nota puede tener hasta 300 caracteres.');
  }
  return errors;
}

// ---------------------------------------------------------- plantillas ----

export interface AgendaTemplateService {
  name: string;
  description: string;
  durationMinutes: number;
}

export interface AgendaTemplate {
  id: string;
  label: string;
  description: string;
  sectorHint: string;
  /** Sinónimos con los que el dueño busca («odontología», «dentista»). */
  keywords: string[];
  services: AgendaTemplateService[];
}

/**
 * Plantillas de arranque (análogas al menú desde cero): solo estructura
 * de ejemplo. Todo nace en $0 y NO disponible hasta que el dueño ponga
 * su precio y lo encienda; nada se presenta como precio real.
 */
export const AGENDA_TEMPLATES: AgendaTemplate[] = [
  {
    id: 'odontologia',
    label: 'Odontología / dentista',
    description: 'Citas dentales administrativas de ejemplo. Sin expediente clínico.',
    sectorHint: 'odontologia',
    keywords: ['odontologia', 'dentista', 'dental', 'dientes',
      'consultorio dental', 'limpieza dental'],
    services: [
      { name: 'Consulta / valoración dental', description: 'Primera valoración administrativa.', durationMinutes: 30 },
      { name: 'Limpieza dental', description: 'Cita de limpieza programada.', durationMinutes: 45 },
      { name: 'Revisión / valoración de seguimiento', description: 'Cita de revisión programada.', durationMinutes: 30 },
      { name: 'Tratamiento programado', description: 'Cita de tratamiento ya acordado con el negocio.', durationMinutes: 60 },
      { name: 'Urgencia (valoración)', description: 'Valoración el mismo día según disponibilidad.', durationMinutes: 30 },
    ],
  },
  {
    id: 'consultorio-general',
    label: 'Consultorio general / médico',
    description: 'Citas administrativas de ejemplo. Sin expediente clínico.',
    sectorHint: 'odontologia',
    keywords: ['consultorio', 'medico', 'doctor', 'consulta general', 'salud'],
    services: [
      { name: 'Consulta general', description: 'Cita de consulta programada.', durationMinutes: 30 },
      { name: 'Revisión de seguimiento', description: 'Cita de revisión programada.', durationMinutes: 20 },
      { name: 'Valoración', description: 'Primera valoración administrativa.', durationMinutes: 30 },
      { name: 'Urgencia (valoración)', description: 'Valoración el mismo día según disponibilidad.', durationMinutes: 30 },
    ],
  },
  {
    id: 'barberia',
    label: 'Barbería',
    description: 'Cortes, barba y combos con duraciones típicas de ejemplo.',
    sectorHint: 'barberia',
    keywords: ['barberia', 'barbero', 'corte', 'peluqueria', 'barba'],
    services: [
      { name: 'Corte de cabello', description: 'Corte clásico o degradado.', durationMinutes: 30 },
      { name: 'Arreglo de barba', description: 'Perfilado y arreglo de barba.', durationMinutes: 20 },
      { name: 'Corte + barba', description: 'Servicio completo de corte y barba.', durationMinutes: 45 },
      { name: 'Corte infantil', description: 'Corte para niñas y niños.', durationMinutes: 30 },
    ],
  },
  {
    id: 'salon',
    label: 'Salón de belleza',
    description: 'Corte, color, uñas y tratamientos de ejemplo.',
    sectorHint: 'salon',
    keywords: ['salon', 'belleza', 'estetica', 'peluqueria', 'unas', 'tinte', 'peinado'],
    services: [
      { name: 'Corte de cabello', description: 'Corte y peinado sencillo.', durationMinutes: 45 },
      { name: 'Tinte / color', description: 'Aplicación de color.', durationMinutes: 90 },
      { name: 'Manicura', description: 'Arreglo y esmaltado de uñas.', durationMinutes: 45 },
      { name: 'Pedicura', description: 'Arreglo de pies y uñas.', durationMinutes: 60 },
      { name: 'Peinado para evento', description: 'Peinado para ocasión especial.', durationMinutes: 60 },
    ],
  },
  {
    id: 'taller',
    label: 'Taller / servicios',
    description: 'Diagnóstico y servicios por cita de ejemplo.',
    sectorHint: 'servicios',
    keywords: ['taller', 'mecanico', 'reparacion', 'diagnostico', 'servicios'],
    services: [
      { name: 'Diagnóstico / revisión', description: 'Revisión y presupuesto.', durationMinutes: 60 },
      { name: 'Servicio menor', description: 'Trabajo sencillo programado.', durationMinutes: 60 },
      { name: 'Servicio mayor', description: 'Trabajo programado de mayor duración.', durationMinutes: 180 },
      { name: 'Entrega / recogida', description: 'Cita para entregar o recoger.', durationMinutes: 15 },
    ],
  },
  {
    id: 'veterinaria',
    label: 'Veterinaria',
    description: 'Citas administrativas de ejemplo para mascotas y animales.',
    sectorHint: 'servicios',
    keywords: ['veterinaria', 'veterinario', 'mascotas', 'animales'],
    services: [
      { name: 'Consulta veterinaria', description: 'Cita de consulta programada.', durationMinutes: 30 },
      { name: 'Vacunación programada', description: 'Cita de vacunación acordada con el negocio.', durationMinutes: 20 },
      { name: 'Revisión de seguimiento', description: 'Cita de revisión programada.', durationMinutes: 20 },
      { name: 'Baño / estética', description: 'Cita de baño o estética programada.', durationMinutes: 60 },
    ],
  },
  {
    id: 'asesoria',
    label: 'Asesoría / servicios profesionales',
    description: 'Sesiones de asesoría por cita de ejemplo.',
    sectorHint: 'servicios',
    keywords: ['asesoria', 'consultoria', 'profesional', 'tramites', 'despacho'],
    services: [
      { name: 'Primera asesoría', description: 'Sesión inicial de asesoría.', durationMinutes: 60 },
      { name: 'Sesión de seguimiento', description: 'Sesión de seguimiento programada.', durationMinutes: 45 },
      { name: 'Revisión de documentos', description: 'Cita para revisar documentos.', durationMinutes: 45 },
      { name: 'Entrega / firma', description: 'Cita breve de entrega o firma.', durationMinutes: 20 },
    ],
  },
];

export const agendaTemplateById = (id: string): AgendaTemplate | undefined =>
  AGENDA_TEMPLATES.find((t) => t.id === id)
  // Alias histórico: la plantilla dental se llamaba «consultorio».
  ?? (id === 'consultorio'
    ? AGENDA_TEMPLATES.find((t) => t.id === 'odontologia')
    : undefined);

const normalizeSearch = (value: string): string =>
  value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

/**
 * Busca plantillas como las nombra el dueño («odontología», «dentista»,
 * «peluquería»…), sin acentos, en nombre, sinónimos y servicios.
 */
export function searchAgendaTemplates(query: string): AgendaTemplate[] {
  const needle = normalizeSearch(query.trim());
  if (!needle) return AGENDA_TEMPLATES;
  return AGENDA_TEMPLATES.filter((template) => normalizeSearch([
    template.label, template.description, template.sectorHint,
    ...template.keywords,
    ...template.services.map((s) => s.name),
  ].join(' ')).includes(needle));
}

/**
 * Plantillas recomendadas para el giro del negocio, primero en el
 * arranque. Un «consultorio» a secas ve odontología y consultorio
 * general arriba (Integra+ no encontró la suya).
 */
export function recommendedAgendaTemplates(
  sector: string,
): AgendaTemplate[] {
  const key = normalizeSearch(sector.trim()).replace(/[\s-]+/g, '_');
  const score = (t: AgendaTemplate): number => {
    if (t.sectorHint === key) return 0;
    if (key === 'consultorio'
        && (t.id === 'odontologia' || t.id === 'consultorio-general')) {
      return 1;
    }
    if (key === 'odontologia' && t.id === 'consultorio-general') return 2;
    return 3;
  };
  return [...AGENDA_TEMPLATES].sort((a, b) => score(a) - score(b));
}

// ------------------------------------------------------------ checklist ----

export type AgendaChecklistTarget =
  | 'servicios' | 'profesionales' | 'reglas' | 'configuracion';

export interface AgendaChecklistItem {
  id: string;
  label: string;
  help: string;
  status: 'listo' | 'pendiente' | 'opcional';
  /** Sección del panel donde se resuelve este paso. */
  target: AgendaChecklistTarget;
  /** Texto del botón directo a ese paso. */
  actionLabel: string;
}

export interface AgendaChecklist {
  items: AgendaChecklistItem[];
  blocking: AgendaChecklistItem[];
  ready: boolean;
  /**
   * Todo listo salvo encender las citas en línea: el panel ofrece
   * activarlo en un toque (nunca se enciende solo sin el dueño).
   */
  canActivateOnline: boolean;
}

/**
 * Checklist de publicación de la agenda con datos reales: servicios con
 * precio y disponibles, profesional con horario que los realice, reglas,
 * tienda pública y citas en línea. Solo lee; nada se inventa.
 */
export function agendaChecklist(input: {
  tenant: Pick<Tenant, 'isPublic' | 'publicPaymentMethods'>;
  settings: AgendaSettings | null;
  services: AppointmentService[];
  professionals: Professional[];
  schedules: ProfessionalSchedule[];
}): AgendaChecklist {
  const activeServices = input.services.filter((s) => s.active);
  const readyServices = activeServices.filter(
    (s) => s.available && s.price > 0);
  const pricedOff = activeServices.filter(
    (s) => s.price > 0 && !s.available);
  const zeroPrice = activeServices.filter((s) => s.price <= 0);
  const activeProfessionals = input.professionals.filter((p) => p.active);
  const withSchedule = activeProfessionals.filter((p) => input.schedules
    .some((s) => s.professionalId === p.id));
  const bookable = readyServices.some((service) => withSchedule
    .some((p) => p.serviceIds.includes(service.id)));
  const settings = input.settings;
  const items: AgendaChecklistItem[] = [
    {
      id: 'servicios',
      label: 'Servicios con precio y disponibles',
      help: readyServices.length > 0
        ? `${readyServices.length} servicio(s) listo(s) para agendar.`
        : zeroPrice.length > 0
          ? 'Tus servicios de ejemplo están en $0: pon tu precio y enciende «Disponible».'
          : pricedOff.length > 0
            ? 'Ya tienen precio: enciende «Disponible» en al menos uno.'
            : 'Crea tu primer servicio o usa una plantilla de arranque '
              + '(ej. Odontología / dentista).',
      status: readyServices.length > 0 ? 'listo' : 'pendiente',
      target: 'servicios', actionLabel: 'Ir a Servicios',
    },
    {
      id: 'profesionales',
      label: 'Profesional que atiende',
      help: activeProfessionals.length > 0
        ? `${activeProfessionals.length} profesional(es) activo(s).`
        : 'Agrega quién atiende (puedes ser tú); no necesita cuenta.',
      status: activeProfessionals.length > 0 ? 'listo' : 'pendiente',
      target: 'profesionales', actionLabel: 'Ir a Profesionales',
    },
    {
      id: 'horario',
      label: 'Horario semanal del profesional',
      help: withSchedule.length > 0
        ? `${withSchedule.length} profesional(es) con horario semanal.`
        : 'Enciende los días que trabaja y pon sus horas: sin horario '
          + 'no hay horas que ofrecer al cliente.',
      status: withSchedule.length > 0 ? 'listo' : 'pendiente',
      target: 'profesionales', actionLabel: 'Poner horario',
    },
    {
      id: 'asignacion',
      label: 'Profesional que realiza el servicio',
      help: bookable
        ? 'Al menos un servicio se puede agendar con un profesional.'
        : 'Marca qué servicios realiza cada profesional.',
      status: bookable ? 'listo' : 'pendiente',
      target: 'profesionales', actionLabel: 'Marcar servicios',
    },
    {
      id: 'reglas',
      label: 'Reglas y métodos de pago',
      help: settings
        ? `Anticipación ${settings.minNoticeMinutes} min · hasta `
          + `${settings.horizonDays} días · pago al atender.`
        : 'Se usarán reglas sencillas (anticipación 60 min, hasta 30 '
          + 'días, pago al atender); puedes cambiarlas cuando quieras.',
      // Las reglas tienen valores sencillos por defecto: no bloquean.
      status: 'listo',
      target: 'reglas', actionLabel: 'Revisar reglas',
    },
    {
      id: 'publica',
      label: 'Tienda visible en el marketplace',
      help: input.tenant.isPublic
        ? 'Tu tienda se ve en el marketplace.'
        : 'Activa «Mostrar mi tienda» en Configuración.',
      status: input.tenant.isPublic ? 'listo' : 'pendiente',
      target: 'configuracion', actionLabel: 'Publicar mi tienda',
    },
    {
      id: 'en-linea',
      label: 'Citas en línea activadas',
      help: settings?.acceptsOnlineAppointments
        ? 'Los clientes pueden agendar desde tu tienda pública.'
        : 'Activa «Aceptar citas en línea» cuando estés listo; '
          + 'mientras tanto agendas tú por teléfono o en persona.',
      status: settings?.acceptsOnlineAppointments ? 'listo' : 'pendiente',
      target: 'reglas', actionLabel: 'Activar citas en línea',
    },
  ];
  const blocking = items.filter((i) => i.status === 'pendiente');
  return {
    items, blocking, ready: blocking.length === 0,
    canActivateOnline: blocking.length > 0
      && blocking.every((i) => i.id === 'en-linea' || i.id === 'publica')
      && blocking.some((i) => i.id === 'en-linea'),
  };
}
