// Motor transversal de operaciones: máquina de estados validada.
// El pago es un eje separado: finalizar NO implica pagada.
import type { Operation, OperationStatus } from './types';
import { nowISO } from './types';

export const TRANSITIONS: Record<OperationStatus, OperationStatus[]> = {
  solicitada: ['confirmada', 'rechazada', 'cancelada', 'vencida'],
  confirmada: ['en_ejecucion', 'cancelada', 'vencida'],
  // «lista» (migración 011): listo según entrega, antes de entregar.
  en_ejecucion: ['lista', 'cancelada'],
  lista: ['finalizada', 'cancelada'],
  finalizada: [],
  rechazada: [],
  cancelada: [],
  vencida: [],
};

export function canTransition(from: OperationStatus, to: OperationStatus): boolean {
  return TRANSITIONS[from].includes(to);
}

export function transitionOperation(op: Operation, to: OperationStatus, userId: string): Operation {
  if (!canTransition(op.status, to))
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
