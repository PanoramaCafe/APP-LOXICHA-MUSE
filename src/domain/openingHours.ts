// Horario semanal estructurado del establecimiento (Bloque H).
// Lógica pura, sin React ni red: la misma regla vive en SQL
// (store_effectively_open, migración 022) para que la tienda pública y la
// RPC de pedidos coincidan con lo que ve el cliente.
//
// Reglas documentadas (docs/PWA_CONECTIVIDAD.md):
// - Interruptor manual de emergencia (`openOverride`) PREVALECE siempre:
//   'cerrado' cierra aunque el horario diga abierto y 'abierto' abre
//   aunque el horario diga cerrado. Es para imprevistos, no para el día a
//   día: mientras esté activo se avisa en la tienda y en Configuración.
// - 'auto' + horario semanal configurado: manda el horario, calculado en
//   la zona horaria del establecimiento (no la del teléfono del cliente).
// - 'auto' sin horario semanal: manda el interruptor legado `is_open`
//   («Mi tienda está abierta ahora»), como antes del Bloque H. Nadie se
//   cierra de golpe al aplicar la migración.
// - Cierre menor o igual que apertura = cruza medianoche (ej. 18:00–02:00).
//   Apertura igual a cierre sin marcar cerrado = abierto 24 horas ese día.

export type OpenOverride = 'auto' | 'abierto' | 'cerrado';

/** Un día del horario semanal. weekday: 0 = domingo … 6 = sábado. */
export interface DayHours {
  weekday: number;
  closed: boolean;
  /** 'HH:MM' 24 h en la zona horaria del establecimiento. */
  opens: string;
  closes: string;
}

export const WEEKDAY_LABELS = [
  'Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado',
] as const;

/** Orden de captura en Configuración: lunes primero. */
export const WEEKDAY_CAPTURE_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export const isValidTime = (value: unknown): value is string =>
  typeof value === 'string' && TIME_RE.test(value);

const toMinutes = (time: string): number => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** '8:00' a partir de '08:00'; '20:30' se queda igual. */
export const formatTimeLabel = (time: string): string => {
  if (!isValidTime(time)) return time;
  const [h, m] = time.split(':');
  return `${Number(h)}:${m}`;
};

/**
 * Normaliza lo guardado (jsonb de la vista/tienda o demo): solo días
 * válidos, uno por weekday, ordenados domingo→sábado. [] = sin horario.
 */
export function normalizeOpeningHours(value: unknown): DayHours[] {
  if (!Array.isArray(value)) return [];
  const byDay = new Map<number, DayHours>();
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const row = raw as Record<string, unknown>;
    const weekday = Number(row.weekday);
    if (!Number.isInteger(weekday) || weekday < 0 || weekday > 6) continue;
    const closed = row.closed === true;
    const opens = isValidTime(row.opens) ? row.opens : '08:00';
    const closes = isValidTime(row.closes) ? row.closes : '20:00';
    byDay.set(weekday, { weekday, closed, opens, closes });
  }
  return [...byDay.values()].sort((a, b) => a.weekday - b.weekday);
}

/** Horario completo de 7 días para capturar (rellena los que falten). */
export function fullWeekHours(value: unknown): DayHours[] {
  const found = new Map(
    normalizeOpeningHours(value).map((d) => [d.weekday, d]));
  return WEEKDAY_CAPTURE_ORDER.map((weekday) =>
    found.get(weekday) ?? {
      weekday, closed: weekday === 0, opens: '08:00', closes: '20:00',
    });
}

export const normalizeOpenOverride = (value: unknown): OpenOverride =>
  value === 'abierto' || value === 'cerrado' ? value : 'auto';

export interface OpenStatus {
  isOpen: boolean;
  source: 'manual' | 'horario' | 'legado';
  /** «Abierto · Cierra a las 20:00», «Cerrado · Abre mañana a las 8:00»… */
  label: string;
  /** Hora de cierre si está abierto por horario; null en otro caso. */
  closesAt: string | null;
  /** Próxima apertura si está cerrado por horario; null en otro caso. */
  opensAt: { weekday: number; time: string; daysAhead: number } | null;
}

/** Día y minutos locales en una zona horaria IANA (con respaldo seguro). */
export function zonedWeekdayMinutes(
  at: Date, timezone: string,
): { weekday: number; minutes: number } {
  const zone = timezone || 'America/Mexico_City';
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: zone, weekday: 'short', hour: '2-digit',
      minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(at);
    const get = (type: string) =>
      parts.find((p) => p.type === type)?.value ?? '';
    const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
      .indexOf(get('weekday'));
    const hour = Number(get('hour')) % 24;
    const minute = Number(get('minute'));
    if (weekday >= 0 && Number.isFinite(hour) && Number.isFinite(minute)) {
      return { weekday, minutes: hour * 60 + minute };
    }
  } catch {
    // Zona horaria inválida guardada: se cae a la hora local del equipo,
    // nunca se rompe la tienda por un dato de configuración.
  }
  return { weekday: at.getDay(), minutes: at.getHours() * 60 + at.getMinutes() };
}

interface Interval { start: number; end: number; closesLabel: string }

/** Intervalo de un día en minutos desde su medianoche (end puede pasar de 1440). */
function dayInterval(day: DayHours): Interval | null {
  if (day.closed) return null;
  const start = toMinutes(day.opens);
  let end = toMinutes(day.closes);
  if (end <= start) end += 24 * 60; // cruza medianoche; igual = 24 horas
  return { start, end, closesLabel: day.closes };
}

export function evaluateOpening(input: {
  hours?: DayHours[] | null;
  override?: OpenOverride | string | null;
  /** Interruptor legado is_open, solo manda sin horario semanal. */
  legacyOpen?: boolean;
  timezone?: string | null;
  at?: Date;
}): OpenStatus {
  const override = normalizeOpenOverride(input.override);
  if (override === 'cerrado') {
    return {
      isOpen: false, source: 'manual', closesAt: null, opensAt: null,
      label: 'Cerrado por ahora',
    };
  }
  if (override === 'abierto') {
    return {
      isOpen: true, source: 'manual', closesAt: null, opensAt: null,
      label: 'Abierto ahora',
    };
  }
  const hours = normalizeOpeningHours(input.hours ?? []);
  if (hours.length === 0) {
    const isOpen = input.legacyOpen === true;
    return {
      isOpen, source: 'legado', closesAt: null, opensAt: null,
      label: isOpen ? 'Abierto ahora' : 'Cerrado por ahora',
    };
  }
  const at = input.at ?? new Date();
  const { weekday, minutes } = zonedWeekdayMinutes(
    at, input.timezone ?? 'America/Mexico_City');
  const byDay = new Map(hours.map((d) => [d.weekday, d]));

  // ¿Abierto por el tramo de hoy o por el de ayer que cruzó medianoche?
  for (const daysBack of [0, 1]) {
    const day = byDay.get((weekday - daysBack + 7) % 7);
    if (!day) continue;
    const interval = dayInterval(day);
    if (!interval) continue;
    const now = minutes + daysBack * 24 * 60;
    if (now >= interval.start && now < interval.end) {
      return {
        isOpen: true, source: 'horario', opensAt: null,
        closesAt: interval.closesLabel,
        label: `Abierto · Cierra a las ${formatTimeLabel(interval.closesLabel)}`,
      };
    }
  }

  // Cerrado: próxima apertura dentro de los siguientes 7 días.
  for (let daysAhead = 0; daysAhead <= 7; daysAhead += 1) {
    const day = byDay.get((weekday + daysAhead) % 7);
    if (!day || day.closed) continue;
    if (daysAhead === 0 && toMinutes(day.opens) <= minutes) continue;
    const when = daysAhead === 0
      ? `hoy a las ${formatTimeLabel(day.opens)}`
      : daysAhead === 1
        ? `mañana a las ${formatTimeLabel(day.opens)}`
        : `el ${WEEKDAY_LABELS[day.weekday].toLowerCase()} a las ${formatTimeLabel(day.opens)}`;
    return {
      isOpen: false, source: 'horario', closesAt: null,
      opensAt: { weekday: day.weekday, time: day.opens, daysAhead },
      label: `Cerrado · Abre ${when}`,
    };
  }
  return {
    isOpen: false, source: 'horario', closesAt: null, opensAt: null,
    label: 'Cerrado por ahora',
  };
}

/** Resumen legible del horario semanal («Lun a sáb 8:00–20:00 · Dom cerrado»). */
export function openingHoursSummary(hours: DayHours[]): string {
  const normalized = normalizeOpeningHours(hours);
  if (normalized.length === 0) return '';
  const short = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];
  return WEEKDAY_CAPTURE_ORDER
    .map((weekday) => normalized.find((d) => d.weekday === weekday))
    .filter((d): d is DayHours => !!d)
    .map((d) => d.closed
      ? `${short[d.weekday]} cerrado`
      : `${short[d.weekday]} ${formatTimeLabel(d.opens)}–${formatTimeLabel(d.closes)}`)
    .join(' · ');
}
