// Bloque C — casos de uso del adaptador DEMO (local, etiquetado).
// Espejo de las RPC de la migración 017: mismas reglas (recepción alimenta
// inventario con costo promedio ponderado, efectivo exige caja abierta y
// genera salida, crédito deja saldo con abonos, cancelar revierte sin
// borrar historial). En real manda Supabase; esto nunca guarda datos
// reales ni finge conexión.
import type {
  DB, Expense, ExpensePaymentMethod, Purchase, PurchasePaymentMethod,
} from '../domain/types';
import { nowISO, round2, uid } from '../domain/types';
import {
  costAfterPurchaseReversal, weightedAverageCost,
} from '../domain/finanzas';
import { audit } from './services';

const normalize = (name: string): string => name.trim().toLowerCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');

function ensureLists(db: DB): void {
  db.payments ??= [];
  db.purchases ??= [];
  db.purchaseItems ??= [];
  db.purchasePayments ??= [];
  db.expenseCategories ??= [];
  db.expenses ??= [];
  db.recurringExpenses ??= [];
}

function openCashSession(db: DB, tenantId: string, branchId: string) {
  return db.cashSessions.find((c) => c.tenantId === tenantId
    && c.branchId === branchId && c.status === 'abierta');
}

function cashMovement(
  db: DB, tenantId: string, branchId: string, userId: string,
  type: 'entrada' | 'salida', amount: number, reason: string,
  links: { purchaseId?: string; purchasePaymentId?: string;
    expenseId?: string },
): void {
  const open = openCashSession(db, tenantId, branchId);
  if (!open) {
    throw new Error('Abre la caja de esta sucursal antes de registrar un pago en efectivo.');
  }
  db.cashMovements.unshift({
    id: uid(), tenantId, sessionId: open.id, type, amount,
    reason, userId, createdAt: nowISO(), ...links,
  });
}

export interface PurchaseItemInput {
  productId?: string; name?: string; unit?: string;
  isSupply?: boolean; price?: number;
  quantity: number; unitCost: number;
}

export interface RegisterPurchaseInput {
  tenantId: string; branchId: string; userId: string;
  supplierId?: string; supplierName?: string;
  purchaseDate: string; paymentMethod: PurchasePaymentMethod;
  dueDate?: string; invoiceRef?: string; notes?: string;
  items: PurchaseItemInput[];
}

export function registerPurchaseDemo(
  db: DB, input: RegisterPurchaseInput,
): Purchase {
  ensureLists(db);
  if (input.items.length < 1 || input.items.length > 50) {
    throw new Error('Agrega al menos un producto o insumo a la compra (máximo 50).');
  }
  for (const item of input.items) {
    if (!(item.quantity > 0) || item.unitCost < 0) {
      throw new Error('Revisa cantidades y costos: cantidad mayor que cero y costo válido en cada renglón.');
    }
  }
  const total = round2(input.items.reduce(
    (a, i) => a + round2(i.quantity * i.unitCost), 0));
  if (total <= 0) throw new Error('El total de la compra debe ser mayor que cero.');
  if (input.paymentMethod === 'efectivo'
      && !openCashSession(db, input.tenantId, input.branchId)) {
    throw new Error('Abre la caja de esta sucursal antes de registrar un pago en efectivo.');
  }

  let supplier = input.supplierId
    ? db.suppliers.find((s) => s.id === input.supplierId
        && s.tenantId === input.tenantId && s.active)
    : undefined;
  if (input.supplierId && !supplier) {
    throw new Error('El proveedor no pertenece a este establecimiento.');
  }
  if (!supplier) {
    const name = (input.supplierName ?? '').trim();
    if (!name) throw new Error('Escribe el nombre del proveedor.');
    supplier = db.suppliers.find((s) => s.tenantId === input.tenantId
      && s.active && normalize(s.name) === normalize(name));
    if (!supplier) {
      supplier = {
        id: uid(), tenantId: input.tenantId, name, contact: '', phone: '',
        email: '', terms: '', products: '', active: true,
      };
      db.suppliers.push(supplier);
    }
  }

  const folio = `C-${String((db.purchases ?? [])
    .filter((p) => p.tenantId === input.tenantId).length + 1)
    .padStart(6, '0')}`;
  const purchase: Purchase = {
    id: uid(), tenantId: input.tenantId, branchId: input.branchId,
    supplierId: supplier.id, folio, purchaseDate: input.purchaseDate,
    paymentMethod: input.paymentMethod, status: 'registrada', total,
    amountPaid: input.paymentMethod === 'credito' ? 0 : total,
    dueDate: input.paymentMethod === 'credito' ? input.dueDate : undefined,
    invoiceRef: input.invoiceRef ?? '', notes: input.notes ?? '',
    userId: input.userId, createdAt: nowISO(),
  };
  db.purchases!.unshift(purchase);

  for (const item of input.items) {
    let product = item.productId
      ? db.products.find((p) => p.id === item.productId
          && p.tenantId === input.tenantId && p.active)
      : undefined;
    if (item.productId && !product) {
      throw new Error('Un producto de la compra no pertenece a este establecimiento.');
    }
    if (!product) {
      const name = (item.name ?? '').trim();
      if (!name) throw new Error('Escribe el nombre del producto o insumo nuevo.');
      product = db.products.find((p) => p.tenantId === input.tenantId
        && p.active && normalize(p.name) === normalize(name));
      if (!product) {
        const isSupply = item.isSupply ?? true;
        product = {
          id: uid(), tenantId: input.tenantId, categoryId: '', name,
          description: '', kind: 'producto', sku: '',
          price: isSupply ? 0 : Math.max(item.price ?? 0, 0), cost: 0,
          stock: 0, minStock: 0, unit: item.unit?.trim() || 'pieza',
          available: !isSupply && (item.price ?? 0) > 0, active: true,
          isSupply, variants: [], extras: [], choiceGroups: [],
        };
        db.products.push(product);
      }
    }
    if (product.kind !== 'producto') {
      throw new Error(`«${product.name}» es un servicio y no lleva inventario; regístralo como gasto.`);
    }
    db.purchaseItems!.push({
      id: uid(), tenantId: input.tenantId, purchaseId: purchase.id,
      productId: product.id, productName: product.name, unit: product.unit,
      isSupply: product.isSupply === true, quantity: item.quantity,
      unitCost: item.unitCost,
      lineTotal: round2(item.quantity * item.unitCost),
    });
    product.cost = weightedAverageCost(
      product.stock, product.cost, item.quantity, item.unitCost);
    product.stock = round2(product.stock + item.quantity);
    db.movements.unshift({
      id: uid(), tenantId: input.tenantId, productId: product.id,
      type: 'compra', quantity: item.quantity, stockAfter: product.stock,
      reason: `Compra ${folio} · ${supplier.name}`,
      userId: input.userId, createdAt: nowISO(), branchId: input.branchId,
      purchaseId: purchase.id, unitCost: item.unitCost,
    });
  }

  if (input.paymentMethod === 'efectivo') {
    cashMovement(db, input.tenantId, input.branchId, input.userId,
      'salida', total, `Compra ${folio} · ${supplier.name}`,
      { purchaseId: purchase.id });
  }
  audit(db, input.tenantId, input.userId, 'compra.registrar',
    `${folio} por $${total.toFixed(2)} (demo)`);
  return purchase;
}

export function registerPurchasePaymentDemo(
  db: DB, input: {
    tenantId: string; userId: string; purchaseId: string;
    amount: number; method: 'efectivo' | 'transferencia';
    paidOn: string; notes?: string;
  },
): void {
  ensureLists(db);
  const purchase = db.purchases!.find((p) => p.id === input.purchaseId
    && p.tenantId === input.tenantId);
  if (!purchase) throw new Error('La compra no existe.');
  if (purchase.status !== 'registrada') {
    throw new Error('Esta compra está cancelada; no admite abonos.');
  }
  if (purchase.paymentMethod !== 'credito') {
    throw new Error('Esta compra ya se pagó completa; no tiene saldo.');
  }
  const balance = round2(purchase.total - purchase.amountPaid);
  if (!(input.amount > 0)) throw new Error('El abono debe ser mayor que cero.');
  if (round2(input.amount) > balance) {
    throw new Error(`El abono supera el saldo pendiente ($${balance.toFixed(2)}).`);
  }
  if (input.method === 'efectivo'
      && !openCashSession(db, input.tenantId, purchase.branchId)) {
    throw new Error('Abre la caja de esta sucursal antes de registrar un pago en efectivo.');
  }
  const payment = {
    id: uid(), tenantId: input.tenantId, purchaseId: purchase.id,
    amount: round2(input.amount), method: input.method,
    paidOn: input.paidOn, notes: input.notes ?? '',
    status: 'registrado' as const, userId: input.userId,
    createdAt: nowISO(),
  };
  db.purchasePayments!.unshift(payment);
  purchase.amountPaid = round2(purchase.amountPaid + payment.amount);
  if (input.method === 'efectivo') {
    cashMovement(db, input.tenantId, purchase.branchId, input.userId,
      'salida', payment.amount, `Abono compra ${purchase.folio}`,
      { purchaseId: purchase.id, purchasePaymentId: payment.id });
  }
  audit(db, input.tenantId, input.userId, 'compra.abono',
    `${purchase.folio} $${payment.amount.toFixed(2)} (demo)`);
}

export function cancelPurchaseDemo(
  db: DB, tenantId: string, purchaseId: string, userId: string,
  reason: string,
): void {
  ensureLists(db);
  const purchase = db.purchases!.find((p) => p.id === purchaseId
    && p.tenantId === tenantId);
  if (!purchase) throw new Error('La compra no existe.');
  if (purchase.status === 'cancelada') {
    throw new Error('Esta compra ya está cancelada.');
  }
  if (!reason.trim()) {
    throw new Error('Escribe el motivo de la cancelación o devolución.');
  }
  const groups = new Map<string, { qty: number; amount: number }>();
  for (const item of db.purchaseItems!
    .filter((i) => i.purchaseId === purchase.id)) {
    const cur = groups.get(item.productId) ?? { qty: 0, amount: 0 };
    cur.qty = round2(cur.qty + item.quantity);
    cur.amount = round2(cur.amount + item.lineTotal);
    groups.set(item.productId, cur);
  }
  for (const [productId, group] of groups) {
    const product = db.products.find((p) => p.id === productId);
    if (!product || product.stock < group.qty) {
      throw new Error(`No se puede cancelar: de «${product?.name ?? 'un producto'}» quedan ${product?.stock ?? 0} y la compra fue de ${group.qty}. Ajusta primero el inventario con su motivo si ya se vendió o se usó.`);
    }
  }
  const cashPaid = purchase.paymentMethod === 'efectivo'
    ? purchase.total
    : round2(db.purchasePayments!
      .filter((p) => p.purchaseId === purchase.id
        && p.status === 'registrado' && p.method === 'efectivo')
      .reduce((a, p) => a + p.amount, 0));
  if (cashPaid > 0 && !openCashSession(db, tenantId, purchase.branchId)) {
    throw new Error('Abre la caja de esta sucursal antes de registrar un pago en efectivo.');
  }
  for (const [productId, group] of groups) {
    const product = db.products.find((p) => p.id === productId)!;
    product.cost = costAfterPurchaseReversal(
      product.stock, product.cost, group.qty, group.amount);
    product.stock = round2(product.stock - group.qty);
    db.movements.unshift({
      id: uid(), tenantId, productId, type: 'devolucion_compra',
      quantity: -group.qty, stockAfter: product.stock,
      reason: `Cancelación compra ${purchase.folio}: ${reason.trim()}`,
      userId, createdAt: nowISO(), branchId: purchase.branchId,
      purchaseId: purchase.id,
      unitCost: round2(group.amount / group.qty),
    });
  }
  for (const payment of db.purchasePayments!
    .filter((p) => p.purchaseId === purchase.id
      && p.status === 'registrado')) {
    payment.status = 'revertido';
  }
  purchase.status = 'cancelada';
  purchase.amountPaid = 0;
  purchase.cancelledAt = nowISO();
  purchase.cancelReason = reason.trim();
  if (cashPaid > 0) {
    cashMovement(db, tenantId, purchase.branchId, userId, 'entrada',
      cashPaid, `Reversa compra ${purchase.folio}: ${reason.trim()}`,
      { purchaseId: purchase.id });
  }
  audit(db, tenantId, userId, 'compra.cancelar',
    `${purchase.folio}: ${reason.trim()} (demo)`);
}

export interface RegisterExpenseInput {
  tenantId: string; branchId: string; userId: string;
  categoryId?: string; categoryName?: string; concept?: string;
  amount: number; expenseDate: string;
  paymentMethod: ExpensePaymentMethod; notes?: string;
  receiptRef?: string; recurringTemplateId?: string; periodKey?: string;
}

export function registerExpenseDemo(
  db: DB, input: RegisterExpenseInput,
): Expense {
  ensureLists(db);
  if (!(input.amount > 0)) {
    throw new Error('El monto del gasto debe ser mayor que cero.');
  }
  if (input.paymentMethod === 'efectivo'
      && !openCashSession(db, input.tenantId, input.branchId)) {
    throw new Error('Abre la caja de esta sucursal antes de registrar un pago en efectivo.');
  }
  let category = input.categoryId
    ? db.expenseCategories!.find((c) => c.id === input.categoryId
        && c.tenantId === input.tenantId && c.active)
    : undefined;
  if (input.categoryId && !category) {
    throw new Error('La categoría no pertenece a este establecimiento.');
  }
  if (!category) {
    const name = (input.categoryName ?? '').trim();
    if (!name) throw new Error('Elige o escribe la categoría del gasto.');
    category = db.expenseCategories!.find((c) =>
      c.tenantId === input.tenantId
      && normalize(c.name) === normalize(name));
    if (!category) {
      category = {
        id: uid(), tenantId: input.tenantId, name, sortOrder: 99,
        active: true,
      };
      db.expenseCategories!.push(category);
    } else {
      category.active = true;
    }
  }
  const expense: Expense = {
    id: uid(), tenantId: input.tenantId, branchId: input.branchId,
    categoryId: category.id, categoryName: category.name,
    concept: input.concept ?? '', amount: round2(input.amount),
    expenseDate: input.expenseDate, paymentMethod: input.paymentMethod,
    notes: input.notes ?? '', receiptRef: input.receiptRef,
    status: 'registrado', recurringTemplateId: input.recurringTemplateId,
    periodKey: input.periodKey, userId: input.userId, createdAt: nowISO(),
  };
  db.expenses!.unshift(expense);
  if (input.paymentMethod === 'efectivo') {
    cashMovement(db, input.tenantId, input.branchId, input.userId,
      'salida', expense.amount,
      `Gasto ${category.name}${expense.concept ? `: ${expense.concept}` : ''}`,
      { expenseId: expense.id });
  }
  audit(db, input.tenantId, input.userId, 'gasto.registrar',
    `${category.name} $${expense.amount.toFixed(2)} (demo)`);
  return expense;
}

export function cancelExpenseDemo(
  db: DB, tenantId: string, expenseId: string, userId: string,
  reason: string,
): void {
  ensureLists(db);
  const expense = db.expenses!.find((e) => e.id === expenseId
    && e.tenantId === tenantId);
  if (!expense) throw new Error('El gasto no existe.');
  if (expense.status === 'cancelado') {
    throw new Error('Este gasto ya está cancelado.');
  }
  if (!reason.trim()) throw new Error('Escribe el motivo de la cancelación.');
  if (expense.paymentMethod === 'efectivo'
      && !openCashSession(db, tenantId, expense.branchId)) {
    throw new Error('Abre la caja de esta sucursal antes de registrar un pago en efectivo.');
  }
  expense.status = 'cancelado';
  expense.cancelledAt = nowISO();
  expense.cancelReason = reason.trim();
  if (expense.paymentMethod === 'efectivo') {
    cashMovement(db, tenantId, expense.branchId, userId, 'entrada',
      expense.amount,
      `Reversa gasto ${expense.categoryName}: ${reason.trim()}`,
      { expenseId: expense.id });
  }
  audit(db, tenantId, userId, 'gasto.cancelar',
    `${expense.categoryName} $${expense.amount.toFixed(2)} (demo)`);
}

export function registerRecurringExpenseDemo(
  db: DB, tenantId: string, templateId: string, periodKey: string,
  userId: string,
): Expense {
  ensureLists(db);
  const template = db.recurringExpenses!.find((t) => t.id === templateId
    && t.tenantId === tenantId);
  if (!template) {
    throw new Error('La plantilla de gasto recurrente no existe.');
  }
  if (!template.active) throw new Error('Esta plantilla está desactivada.');
  const existing = db.expenses!.find((e) =>
    e.recurringTemplateId === template.id && e.periodKey === periodKey
    && e.status === 'registrado');
  if (existing) return existing;
  return registerExpenseDemo(db, {
    tenantId, branchId: template.branchId, userId,
    categoryId: template.categoryId, categoryName: template.categoryName,
    concept: template.concept, amount: template.amount,
    expenseDate: `${periodKey}-${String(template.dayOfMonth).padStart(2, '0')}`,
    paymentMethod: template.paymentMethod, notes: template.notes,
    recurringTemplateId: template.id, periodKey,
  });
}
