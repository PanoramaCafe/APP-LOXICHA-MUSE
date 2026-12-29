// Lógica pura de la alarma de pedidos y citas nuevos
// (docs/FLUJO_PEDIDO_CLIENTE.md §4 y docs/AGENDA_CITAS.md): suena repetida
// mientras haya pedidos o citas en línea de clientes sin atender, se
// puede pausar unos minutos y vuelve a sonar si siguen sin atenderse.
// Silenciar sin atender no es opción. Sin React ni audio: se prueba sola.
import type { FulfillmentType } from '../../domain/orderFlow';

export interface AlarmOrder {
  id: string;
  folio: string;
  customerName: string;
  total: number;
  fulfillmentType?: FulfillmentType | null;
  channel: string;
  status: string;
  acknowledgedAt?: string | null;
  createdAt: string;
}

/** Pedidos/citas de clientes esperando atención (solicitada, sin atender). */
export const alarmKind = (channel: string): 'pedido' | 'cita' =>
  channel === 'agenda_en_linea' ? 'cita' : 'pedido';
export function unacknowledgedOrders<T extends AlarmOrder>(
  orders: T[],
): T[] {
  return orders
    .filter((o) => (o.channel === 'marketplace'
        || o.channel === 'agenda_en_linea')
      && o.status === 'solicitada' && !o.acknowledgedAt)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export const ALARM_PAUSE_MINUTES = 5;
export const ALARM_POLL_MS = 15_000;
export const ALARM_BEEP_EVERY_MS = 2_800;

/** Hasta cuándo dura la pausa temporal del sonido. */
export const pauseUntil = (
  now: number, minutes: number = ALARM_PAUSE_MINUTES,
): number => now + minutes * 60_000;

export const isAlarmPaused = (
  pausedUntil: number | null, now: number,
): boolean => pausedUntil !== null && now < pausedUntil;

/**
 * ¿Debe sonar ahora? Solo con pedidos sin atender, sonido activado por la
 * persona (autoplay del navegador) y fuera de la pausa temporal. Al
 * terminar la pausa vuelve a sonar si el pedido sigue sin atenderse.
 */
export function shouldRing(input: {
  pendingCount: number;
  soundEnabled: boolean;
  pausedUntil: number | null;
  now: number;
}): boolean {
  return input.pendingCount > 0
    && input.soundEnabled
    && !isAlarmPaused(input.pausedUntil, input.now);
}

/** Minutos esperando, para la tarjeta urgente. */
export function waitingMinutes(createdAt: string, now: number): number {
  const created = new Date(createdAt).getTime();
  if (!Number.isFinite(created)) return 0;
  return Math.max(0, Math.floor((now - created) / 60_000));
}
