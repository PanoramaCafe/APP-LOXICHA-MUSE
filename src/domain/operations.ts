// Motor transversal de operaciones: máquina de estados validada.
// El pago es un eje separado: finalizar NO implica pagada.
import type { Operation, OperationStatus } from './types';
import { nowISO } from './types';

export const TRANSITIONS: Record<OperationStatus, OperationStatus[]> = {
  solicitada: ['confirmada', 'rechazada', 'cancelada', 'vencida'],
  // Citas (Bloque E): confirmada también puede cerrar como no_asistio.
  confirmada: ['en_ejecucion', 'cancelada', 'vencida', 'no_asistio'],
  // «lista» (migración 011): listo según entrega, antes de entregar.
  // Pedidos pasan por «lista»; citas terminan directo en finalizada.
  en_ejecucion: ['lista', 'finalizada', 'cancelada'],
  lista: ['finalizada', 'cancelada'],
  finalizada: [],
  rechazada: [],
  cancelada: [],
  vencida: [],
  no_asistio: [],
};

export function canTransition(from: OperationStatus, to: OperationStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

/** Transición según tipo: pedidos pasan por «lista» y nunca no_asistio;
 * citas terminan directo desde en_ejecucion y sí pueden no_asistio. */
export function canTransitionFor(
  type: Operation['type'], from: OperationStatus, to: OperationStatus,
): boolean {
  if (!canTransition(from, to)) return false;
  if (type === 'cita') return to !== 'lista';
  return to !== 'no_asistio'
    && !(from === 'en_ejecucion' && to === 'finalizada');
}

export function transitionOperation(op: Operation, to: OperationStatus, userId: string): Operation {
  if (!canTransitionFor(op.type, op.status, to))
    throw new Error(`Transición inválida: ${op.status} → ${to}`);
  return { ...op, status: to, history: [...op.history, { status: to, at: nowISO(), userId }] };
}

/** Registrar pago: solo en operaciones vivas o finalizadas, nunca rechazadas/canceladas/vencidas. */
export function payOperation(op: Operation, userId: string): Operation {
  if (!['confirmada', 'en_ejecucion', 'lista', 'finalizada'].includes(op.status))
    throw new Error(`No se puede cobrar una operación en estado ${op.status}.`);
  if (op.paymentStatus === 'pagada') throw new Error('La operación ya está pagada.');
  return { ...op, paymentStatus: 'pagada', history: [...op.history, { status: 'pago', at: nowISO(), userId }] };
}

export function refundOperation(op: Operation, userId: string): Operation {
  if (op.paymentStatus !== 'pagada') throw new Error('Solo se reembolsa una operación pagada.');
  return { ...op, paymentStatus: 'reembolsada', history: [...op.history, { status: 'reembolso', at: nowISO(), userId }] };
}
