// Capa de aplicación: casos de uso transaccionales sobre la DB en memoria del adaptador.
// En producción estos casos de uso se ejecutan como RPC protegidas en Supabase (ver migraciones).
import type { DB, Sale, SaleItem } from '../domain/types';
import { nowISO, round2, uid } from '../domain/types';
import {
  activeChoiceGroups, choiceSnapshot, choicesPrice,
  validateChoiceSelections,
} from '../domain/choiceGroups';
import {
  consumeRecipeIngredients, reverseRecipeConsumption,
} from './recetas';

export function audit(db: DB, tenantId: string, userId: string, action: string, detail: string): void {
  db.audit.unshift({ id: uid(), tenantId, userId, action, detail, createdAt: nowISO() });
}

export interface CreateSaleInput {
  tenantId: string; branchId: string; userId: string; customerId?: string;
  items: SaleItem[]; discount: number; paymentMethod: Sale['paymentMethod']; taxRate: number;
}

/** Venta confirmada: valida stock, descuenta inventario y deja movimientos trazables. Todo o nada. */
export function createSale(db: DB, input: CreateSaleInput): Sale {
  if (input.items.length === 0) throw new Error('La venta no tiene productos.');
  for (const item of input.items) {
    const p = db.products.find((x) => x.id === item.productId && x.tenantId === input.tenantId);
    if (!p || !p.active) throw new Error(`Producto no disponible: ${item.name}`);
    if (!p.available) throw new Error(`Producto marcado no disponible: ${p.name}`);
    const variants = p.variants.filter((v) => v.active);
    if (variants.length > 0) {
      const variant = item.variantId
        ? variants.find((v) => v.id === item.variantId) : undefined;
      if (!variant) throw new Error(`Elige una variante de ${p.name}.`);
      if (!variant.available)
        throw new Error(`Variante no disponible: ${p.name} · ${variant.name}`);
    } else if (item.variantId) {
      throw new Error(`La variante no pertenece a ${p.name}.`);
    }
    // Extras: solo los de ese producto, disponibles, precio de la lista.
    const extras = item.extras ?? [];
    const extraIds = extras.map((e) => e.id);
    if (new Set(extraIds).size !== extraIds.length) {
      throw new Error(`Extras duplicados en ${p.name}.`);
    }
    let extrasTotal = 0;
    for (const extra of extras) {
      const found = (p.extras ?? []).find((e) => e.id === extra.id && e.active);
      if (!found) throw new Error(`El extra «${extra.name}» no pertenece a ${p.name}.`);
      if (!found.available) throw new Error(`Extra no disponible: ${p.name} + ${found.name}`);
      if (round2(extra.price) !== round2(found.price)) {
        throw new Error(`Precio de extra incorrecto: ${p.name} + ${found.name}`);
      }
      extrasTotal = round2(extrasTotal + found.price);
    }
    // Elecciones: mismas reglas que el servidor (requerido, máximo según
    // variante, disponibilidad); el snapshot debe coincidir con la lista.
    const groups = activeChoiceGroups(p);
    const selections = groups.map((g) => ({
      groupId: g.id,
      optionIds: ((item.choices ?? [])
        .find((c) => c.groupId === g.id)?.options ?? [])
        .map((o) => o.id ?? ''),
    })).filter((sel) => sel.optionIds.length > 0);
    const choiceErrors = validateChoiceSelections(
      p.name, groups, item.variantId ?? null, selections);
    if (choiceErrors.length > 0) throw new Error(choiceErrors[0]);
    const expectedSnapshot = choiceSnapshot(groups, selections);
    if (JSON.stringify(expectedSnapshot)
        !== JSON.stringify(item.choices ?? [])) {
      throw new Error(`Elecciones incorrectas: ${p.name}`);
    }
    const optionPrice = variants.length > 0
      ? variants.find((v) => v.id === item.variantId)!.price : p.price;
    if (round2(item.unitPrice) !== round2(
      optionPrice + extrasTotal + choicesPrice(groups, selections))) {
      throw new Error(`Precio incorrecto: ${p.name}`);
    }
    if (p.kind === 'producto' && p.trackInventory !== false) {
      const needed = input.items
        .filter((i) => i.productId === p.id)
        .reduce((a, i) => a + i.quantity, 0);
      if (p.stock < needed)
        throw new Error(`Existencias insuficientes de ${p.name}: ${p.stock} ${p.unit}.`);
    }
    if (item.quantity <= 0) throw new Error('Cantidad inválida.');
  }
  const subtotal = round2(input.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0));
  const discount = Math.min(Math.max(input.discount, 0), subtotal);
  const tax = round2((subtotal - discount) * input.taxRate);
  const total = round2(subtotal - discount + tax);
  const sale: Sale = {
    id: uid(), tenantId: input.tenantId, branchId: input.branchId, customerId: input.customerId,
    items: input.items, subtotal, discount: round2(discount), tax, total,
    paymentMethod: input.paymentMethod, status: 'confirmada', userId: input.userId,
    createdAt: nowISO(), folio: `V-${String(db.sales.filter((s) => s.tenantId === input.tenantId).length + 1).padStart(4, '0')}`,
  };
  for (const item of input.items) {
    const p = db.products.find((x) => x.id === item.productId)!;
    if (p.kind === 'producto' && p.trackInventory !== false) {
      p.stock = round2(p.stock - item.quantity);
      db.movements.unshift({ id: uid(), tenantId: input.tenantId, productId: p.id, type: 'venta',
        quantity: -item.quantity, stockAfter: p.stock, reason: `Venta ${sale.folio}`,
        userId: input.userId, createdAt: nowISO(), branchId: input.branchId });
    }
  }
  db.sales.unshift(sale);
  // Bloque D: ingredientes de receta (faltante registrado; con política
  // «bloquear» lanza y la venta completa se detiene en el borrador demo).
  consumeRecipeIngredients(db, {
    tenantId: input.tenantId, branchId: input.branchId,
    operationId: sale.id, folio: sale.folio, items: input.items,
    userId: input.userId,
  });
  // Cobro registrado (Bloque C): cobros ≠ ventas en el reporte.
  (db.payments ??= []).unshift({
    id: uid(), tenantId: input.tenantId, operationId: sale.id,
    method: input.paymentMethod, amount: total, status: 'completado',
    createdAt: nowISO(),
  });
  const open = db.cashSessions.find((c) => c.tenantId === input.tenantId && c.status === 'abierta');
  if (open && input.paymentMethod === 'efectivo')
    db.cashMovements.unshift({ id: uid(), tenantId: input.tenantId, sessionId: open.id,
      type: 'venta_efectivo', amount: total, reason: `Venta ${sale.folio}`, userId: input.userId, createdAt: nowISO() });
  audit(db, input.tenantId, input.userId, 'venta.crear', `${sale.folio} por $${total.toFixed(2)}`);
  return sale;
}

/** Cancelación autorizada: revierte inventario con movimientos de cancelación. */
export function cancelSale(db: DB, tenantId: string, saleId: string, userId: string): Sale {
  const sale = db.sales.find((s) => s.id === saleId && s.tenantId === tenantId);
  if (!sale) throw new Error('Venta no encontrada en este establecimiento.');
  if (sale.status === 'cancelada') throw new Error('La venta ya está cancelada.');
  for (const item of sale.items) {
    const p = db.products.find((x) => x.id === item.productId && x.tenantId === tenantId);
    if (p && p.kind === 'producto' && p.trackInventory !== false) {
      p.stock = round2(p.stock + item.quantity);
      db.movements.unshift({ id: uid(), tenantId, productId: p.id, type: 'cancelacion_venta',
        quantity: item.quantity, stockAfter: p.stock, reason: `Cancelación ${sale.folio}`,
        userId, createdAt: nowISO(), branchId: sale.branchId });
    }
  }
  // Bloque D: los ingredientes descontados regresan con su movimiento.
  reverseRecipeConsumption(db, {
    tenantId, operationId: sale.id, folio: sale.folio, userId,
  });
  sale.status = 'cancelada';
  audit(db, tenantId, userId, 'venta.cancelar', sale.folio);
  return sale;
}

export function adjustInventory(db: DB, tenantId: string, productId: string, delta: number,
  type: 'entrada' | 'salida' | 'ajuste' | 'transferencia', reason: string, userId: string): void {
  const p = db.products.find((x) => x.id === productId && x.tenantId === tenantId);
  if (!p) throw new Error('Producto no encontrado en este establecimiento.');
  if (p.kind !== 'producto') throw new Error('Los servicios no llevan inventario.');
  const next = round2(p.stock + delta);
  if (next < 0) throw new Error('El ajuste dejaría existencias negativas.');
  p.stock = next;
  db.movements.unshift({ id: uid(), tenantId, productId, type, quantity: delta, stockAfter: next,
    reason, userId, createdAt: nowISO() });
  audit(db, tenantId, userId, 'inventario.ajuste', `${p.name}: ${delta > 0 ? '+' : ''}${delta} (${reason})`);
}

export function openCash(db: DB, tenantId: string, branchId: string, userId: string, openingAmount: number): void {
  if (db.cashSessions.some((c) => c.tenantId === tenantId && c.status === 'abierta'))
    throw new Error('Ya hay una caja abierta en este establecimiento.');
  db.cashSessions.unshift({ id: uid(), tenantId, branchId, openedBy: userId, openedAt: nowISO(),
    openingAmount, status: 'abierta' });
  audit(db, tenantId, userId, 'caja.abrir', `Fondo inicial $${openingAmount.toFixed(2)}`);
}

export function cashExpected(db: DB, sessionId: string): number {
  const s = db.cashSessions.find((c) => c.id === sessionId);
  if (!s) return 0;
  const movs = db.cashMovements.filter((m) => m.sessionId === sessionId)
    .reduce((sum, m) => sum + (m.type === 'salida' || m.type === 'retiro' ? -m.amount : m.amount), 0);
  return round2(s.openingAmount + movs);
}

export function closeCash(db: DB, tenantId: string, sessionId: string, userId: string, counted: number): void {
  const s = db.cashSessions.find((c) => c.id === sessionId && c.tenantId === tenantId);
  if (!s || s.status !== 'abierta') throw new Error('Sesión de caja no abierta.');
  s.expectedAmount = cashExpected(db, sessionId);
  s.countedAmount = counted;
  s.difference = round2(counted - s.expectedAmount);
  s.closedBy = userId; s.closedAt = nowISO(); s.status = 'cerrada';
  audit(db, tenantId, userId, 'caja.cerrar', `Esperado $${s.expectedAmount} · contado $${counted} · diferencia $${s.difference}`);
}

export interface ReportResult {
  from: string; to: string; salesCount: number; cancelledCount: number;
  grossIncome: number; discounts: number; tax: number; byPayment: Record<string, number>;
  topProducts: { name: string; quantity: number; amount: number }[];
}
/** Reporte por periodo. Ingresos brutos ≠ utilidades: no se restan costos ni gastos. */
export function salesReport(db: DB, tenantId: string, fromISO: string, toISO: string): ReportResult {
  const inRange = db.sales.filter((s) => s.tenantId === tenantId && s.createdAt >= fromISO && s.createdAt <= toISO);
  const ok = inRange.filter((s) => s.status === 'confirmada');
  const byPayment: Record<string, number> = {};
  const prod = new Map<string, { name: string; quantity: number; amount: number }>();
  for (const s of ok) {
    byPayment[s.paymentMethod] = round2((byPayment[s.paymentMethod] ?? 0) + s.total);
    for (const i of s.items) {
      const cur = prod.get(i.productId) ?? { name: i.name, quantity: 0, amount: 0 };
      cur.quantity += i.quantity; cur.amount = round2(cur.amount + i.quantity * i.unitPrice);
      prod.set(i.productId, cur);
    }
  }
  return {
    from: fromISO, to: toISO, salesCount: ok.length,
    cancelledCount: inRange.length - ok.length,
    grossIncome: round2(ok.reduce((s, x) => s + x.total, 0)),
    discounts: round2(ok.reduce((s, x) => s + x.discount, 0)),
    tax: round2(ok.reduce((s, x) => s + x.tax, 0)),
    byPayment, topProducts: [...prod.values()].sort((a, b) => b.amount - a.amount).slice(0, 10),
  };
}
