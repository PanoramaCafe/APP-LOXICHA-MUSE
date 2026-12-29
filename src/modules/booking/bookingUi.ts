// Ayudas compartidas de alojamiento y eventos (Bloque F): formato en
// español, saldo y acciones demo etiquetadas que espejan el servidor
// (transiciones, anticipo/saldo, reversa de caja por lo cobrado).
import { audit } from '../../application/services';
import { balanceDue } from '../../domain/alojamientoEventos';
import { normalizePhone10 } from '../../domain/agenda';
import { transitionOperation } from '../../domain/operations';
import {
  nowISO, uid, type DB, type Operation, type OperationStatus,
  type PublicPaymentMethod,
} from '../../domain/types';

export { PAY_METHOD_LABEL, newIdempotencyKey, fmtAppointmentWhen,
  fmtTime } from '../agenda/agendaUi';

export const fmtDateKey = (dateKey: string): string => {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(y, m - 1, d).toLocaleDateString('es-MX', {
    weekday: 'short', day: 'numeric', month: 'short',
  });
};

export const fmtDateKeyLong = (dateKey: string): string => {
  const [y, m, d] = dateKey.split('-').map(Number);
  if (!y || !m || !d) return dateKey;
  return new Date(y, m - 1, d).toLocaleDateString('es-MX', {
    weekday: 'long', day: 'numeric', month: 'long',
  });
};

/** Cobrado real (pagos completados) de una operación en la demo/panel. */
export const paidAmountOf = (db: DB, operationId: string): number =>
  Math.round((db.payments ?? [])
    .filter((p) => p.operationId === operationId
      && p.status === 'completado')
    .reduce((sum, p) => sum + p.amount, 0) * 100) / 100;

export const balanceOf = (db: DB, op: Operation): number =>
  balanceDue(op.total, paidAmountOf(db, op.id));

/**
 * Transición demo de reservación/boleto: espeja al servidor (aceptar
 * vincula cliente por teléfono; cancelar con cobro revierte pagos y
 * caja por el monto realmente cobrado en efectivo).
 */
export function demoBookingTransition(
  d: DB, tenantId: string, userId: string, opId: string,
  to: OperationStatus, note: string, auditAction: string,
): void {
  const i = d.operations.findIndex((o) => o.id === opId);
  const current = d.operations[i];
  if (!current) throw new Error('No se encontró la operación (demo).');
  if (to === 'cancelada'
      && (current.paymentStatus === 'pagada'
        || current.paymentStatus === 'parcial')) {
    const cashPaid = (d.payments ?? [])
      .filter((p) => p.operationId === current.id
        && p.status === 'completado' && p.method === 'efectivo')
      .reduce((sum, p) => sum + p.amount, 0);
    const session = d.cashSessions.find((s) =>
      s.tenantId === tenantId && s.branchId === current.branchId
      && s.status === 'abierta');
    if (cashPaid > 0 && !session) {
      throw new Error('Abre la caja de esta sucursal para registrar la reversa en efectivo antes de cancelar. (Demostración)');
    }
    if (cashPaid > 0 && session) {
      d.cashMovements.unshift({
        id: uid(), tenantId, sessionId: session.id, type: 'salida',
        amount: Math.round(cashPaid * 100) / 100,
        reason: `Reversa por cancelación ${current.folio} (demo)`,
        userId, createdAt: nowISO(), operationId: current.id,
      });
    }
    for (const payment of d.payments ?? []) {
      if (payment.operationId === current.id
          && payment.status === 'completado') {
        payment.status = 'reembolsado';
      }
    }
    current.paymentStatus = 'reembolsada';
  }
  const next = transitionOperation(current, to, userId);
  if ((to === 'rechazada' || to === 'cancelada') && note) {
    next.statusReason = note;
  }
  if (current.status === 'solicitada'
      && (current.channel === 'alojamiento_en_linea'
        || current.channel === 'eventos_en_linea')
      && !next.acknowledgedAt) {
    next.acknowledgedAt = nowISO();
    next.acknowledgedBy = userId;
  }
  if (to === 'confirmada' && current.customerPhone && !next.customerId) {
    const phone = normalizePhone10(current.customerPhone);
    let linked = d.customers.find((c) =>
      c.tenantId === tenantId && c.active
      && normalizePhone10(c.phone) === phone);
    if (!linked) {
      linked = {
        id: uid(), tenantId, name: current.customerName || 'Cliente',
        phone, email: '', notes: '', segment: '', active: true,
      };
      d.customers.push(linked);
    }
    next.customerId = linked.id;
  }
  d.operations[i] = next;
  audit(d, tenantId, userId, auditAction,
    `${current.folio}: ${current.status} → ${to}${note ? ` (${note})` : ''} (demo)`);
}

/**
 * Anticipo/cobro/saldo demo: efectivo exige caja abierta y genera
 * movimiento por el monto; tarjeta/transferencia sin caja. Actualiza
 * pendiente → parcial → pagada según el saldo real.
 */
export function demoBookingPayment(
  d: DB, tenantId: string, userId: string, opId: string,
  method: PublicPaymentMethod | 'otro', amount: number, kind: string,
  auditAction: string,
): void {
  const i = d.operations.findIndex((o) => o.id === opId);
  const current = d.operations[i];
  if (!current) throw new Error('No se encontró la operación (demo).');
  const paid = paidAmountOf(d, opId);
  const balance = balanceDue(current.total, paid);
  if (amount <= 0) throw new Error('El monto debe ser mayor a $0. (Demostración)');
  if (amount > balance) {
    throw new Error(`El monto supera el saldo pendiente. (Demostración)`);
  }
  const session = d.cashSessions.find((s) =>
    s.tenantId === tenantId && s.branchId === current.branchId
    && s.status === 'abierta');
  if (method === 'efectivo' && !session) {
    throw new Error('Abre la caja de esta sucursal antes de cobrar en efectivo. (Demostración)');
  }
  (d.payments ??= []).unshift({
    id: uid(), tenantId, operationId: opId, method, amount,
    status: 'completado', createdAt: nowISO(),
  });
  if (method === 'efectivo' && session) {
    d.cashMovements.unshift({
      id: uid(), tenantId, sessionId: session.id,
      type: 'venta_efectivo', amount,
      reason: `${kind === 'anticipo' ? 'Anticipo' : 'Cobro'} en efectivo de ${current.folio} (demo)`,
      userId, createdAt: nowISO(), operationId: opId,
    });
  }
  const newPaid = Math.round((paid + amount) * 100) / 100;
  current.paymentStatus = newPaid >= current.total ? 'pagada' : 'parcial';
  audit(d, tenantId, userId, auditAction,
    `${current.folio} ${kind} ${method} $${amount} (demo)`);
}
