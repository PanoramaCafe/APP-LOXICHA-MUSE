// Bloque C — cálculos puros de compras, gastos y rentabilidad.
// Sin React ni red: lo usan Compras, Gastos, Reportes, Resumen y las
// pruebas unitarias. Las reglas de escritura viven en las RPC de la
// migración 017 (real) y en application/finanzas.ts (demo etiquetada).
//
// Definiciones (no confundir):
// * Ventas del periodo: ventas POS confirmadas + pedidos finalizados
//   (entregados), por fecha de la operación. Es lo vendido, no lo cobrado.
// * Cobros del periodo: pagos registrados (payments) en el periodo, por
//   fecha de cobro y método. Un pedido puede cobrarse antes de entregarse.
// * Costo de lo vendido: cantidad vendida × costo por unidad. Con receta
//   (Bloque D) manda el costo de la receta (ingredientes × costo de
//   compra vigente, factor de variante y extras/elecciones con receta);
//   sin receta, el costo promedio ponderado VIGENTE del producto
//   (products.cost). Es estimado: el promedio cambia con cada compra.
// * Gastos: gastos registrados (no cancelados) por fecha del gasto.
// * Utilidad estimada = ventas − costo de lo vendido conocido − gastos.
//   Si algún producto vendido no tiene costo registrado, la utilidad real
//   es MENOR que la mostrada y se dice («sin costo registrado»).
// * Compras del periodo NO se restan en la utilidad (sería doble conteo:
//   ya se resta el costo de lo vendido); se muestran aparte y en el flujo.
// * Flujo simple: cobros − salidas registradas (compras pagadas + abonos
//   + gastos). El movimiento neto de caja es solo el efectivo registrado
//   en caja (cash_movements), otra cifra distinta.
import type {
  DB, Expense, Operation, Product, Purchase, Sale, SaleItem,
} from './types';
import { round2 } from './types';
import { soldLineUnitCost } from './recetas';

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Renta', 'Luz', 'Agua', 'Gas', 'Nómina', 'Transporte',
  'Mantenimiento', 'Otros',
] as const;

export const purchaseBalance = (p: Purchase): number =>
  p.status === 'registrada' ? round2(p.total - p.amountPaid) : 0;

/**
 * Costo promedio ponderado al recibir una compra. Si no había costo
 * registrado (0 = «sin costo») o no había existencias, queda el costo de
 * esta compra (promediar contra un costo desconocido inventaría margen).
 */
export function weightedAverageCost(
  stockBefore: number, costBefore: number,
  quantity: number, unitCost: number,
): number {
  if (costBefore <= 0 || stockBefore <= 0) return unitCost;
  return Math.round(
    ((stockBefore * costBefore + quantity * unitCost)
      / (stockBefore + quantity)) * 10000) / 10000;
}

/** Promedio al revertir una compra (cancelación/devolución). */
export function costAfterPurchaseReversal(
  totalStock: number, currentCost: number,
  quantity: number, purchaseAmount: number,
): number {
  const remaining = totalStock - quantity;
  if (remaining <= 0) return currentCost;
  return Math.round(
    (Math.max(totalStock * currentCost - purchaseAmount, 0) / remaining)
    * 10000) / 10000;
}

export interface SupplierBalance {
  supplierId: string; supplierName: string;
  balance: number; purchases: number;
  /** Vencimiento más próximo entre compras con saldo (AAAA-MM-DD). */
  nextDueDate?: string; overdue: number;
}

/** Saldos por pagar a proveedores (solo crédito registrado con saldo). */
export function supplierBalances(
  db: DB, tenantId: string, today: string,
): SupplierBalance[] {
  const bySupplier = new Map<string, SupplierBalance>();
  for (const p of db.purchases ?? []) {
    if (p.tenantId !== tenantId) continue;
    const balance = purchaseBalance(p);
    if (balance <= 0) continue;
    const name = db.suppliers.find((s) => s.id === p.supplierId)?.name
      ?? 'Proveedor';
    const cur = bySupplier.get(p.supplierId) ?? {
      supplierId: p.supplierId, supplierName: name,
      balance: 0, purchases: 0, overdue: 0,
    };
    cur.balance = round2(cur.balance + balance);
    cur.purchases += 1;
    if (p.dueDate) {
      if (!cur.nextDueDate || p.dueDate < cur.nextDueDate) {
        cur.nextDueDate = p.dueDate;
      }
      if (p.dueDate < today) cur.overdue = round2(cur.overdue + balance);
    }
    bySupplier.set(p.supplierId, cur);
  }
  return [...bySupplier.values()]
    .sort((a, b) => b.balance - a.balance);
}

export interface ProductMargin {
  productId: string; name: string; categoryName: string;
  quantity: number; sold: number;
  /** null = sin costo registrado (no se inventa margen). */
  cost: number | null; margin: number | null; marginPct: number | null;
}

export interface ProfitabilityReport {
  from: string; to: string;
  salesCount: number; cancelledCount: number;
  /** Ventas POS + pedidos finalizados del periodo. */
  sales: number; posSales: number; orderSales: number;
  /** Cobros registrados en el periodo (payments), por método. */
  collections: number; collectionsByMethod: Record<string, number>;
  /** Costo de lo vendido con costo conocido (estimado, promedio vigente). */
  costOfGoods: number;
  /** Productos vendidos sin costo registrado: la utilidad real es menor. */
  missingCost: { name: string; quantity: number; sold: number }[];
  grossMargin: number;
  expenses: number; expensesByCategory: Record<string, number>;
  /** ventas − costo conocido − gastos. Siempre estimada. */
  estimatedProfit: number;
  profitIsComplete: boolean;
  purchases: number; purchasesBySupplier: Record<string, number>;
  /** Salidas registradas: compras pagadas + abonos + gastos del periodo. */
  outflows: number; purchaseOutflows: number;
  /** Cobros − salidas registradas. */
  netFlow: number;
  /** Neto de movimientos de caja en efectivo del periodo. */
  cashNet: number;
  payableBalance: number; overdueBalance: number;
  topProducts: ProductMargin[];
  marginByCategory: {
    categoryName: string; sold: number;
    cost: number | null; margin: number | null;
  }[];
}

const dateOf = (iso: string): string => iso.slice(0, 10);
const inPeriod = (date: string, from: string, to: string): boolean =>
  date >= from && date <= to;

interface SoldLine {
  productId: string; name: string; quantity: number; amount: number;
  item: SaleItem;
}

/**
 * Reporte de rentabilidad por periodo (fechas AAAA-MM-DD inclusive).
 * `today` solo se usa para saldos vencidos.
 */
export function profitabilityReport(
  db: DB, tenantId: string, from: string, to: string,
  today: string = new Date().toISOString().slice(0, 10),
): ProfitabilityReport {
  const productById = new Map<string, Product>(
    db.products.filter((p) => p.tenantId === tenantId)
      .map((p) => [p.id, p]));
  const categoryName = (product?: Product): string =>
    (product
      ? db.categories.find((c) => c.id === product.categoryId)?.name
      : undefined) ?? 'Sin categoría';

  const posSalesList: Sale[] = db.sales.filter((s) =>
    s.tenantId === tenantId && inPeriod(dateOf(s.createdAt), from, to));
  // Pedidos, citas (E), reservaciones y boletos (F) finalizados cuentan
  // como ingreso; sus líneas sin producto quedan «sin costo registrado»,
  // nunca con costo inventado. Los anticipos/cobros parciales ya entran
  // por payments completados de operaciones no canceladas.
  const ordersList: Operation[] = db.operations.filter((o) =>
    o.tenantId === tenantId
    && (o.type === 'pedido' || o.type === 'cita'
      || o.type === 'reservacion' || o.type === 'boleto')
    && inPeriod(dateOf(o.createdAt), from, to));
  const posOk = posSalesList.filter((s) => s.status === 'confirmada');
  const ordersOk = ordersList.filter((o) => o.status === 'finalizada');
  const cancelledCount = posSalesList.filter((s) => s.status === 'cancelada')
    .length
    + ordersList.filter((o) => o.status === 'cancelada'
      || o.status === 'rechazada' || o.status === 'no_asistio').length;

  const posSales = round2(posOk.reduce((a, s) => a + s.total, 0));
  const orderSales = round2(ordersOk.reduce((a, o) => a + o.total, 0));
  const sales = round2(posSales + orderSales);

  // Cobros: payments completados del periodo cuya operación no se canceló.
  const cancelledOps = new Set<string>([
    ...db.sales.filter((s) => s.tenantId === tenantId
      && s.status === 'cancelada').map((s) => s.id),
    ...db.operations.filter((o) => o.tenantId === tenantId
      && (o.status === 'cancelada' || o.status === 'rechazada'
        || o.paymentStatus === 'reembolsada')).map((o) => o.id),
  ]);
  const collectionsByMethod: Record<string, number> = {};
  let collections = 0;
  for (const pay of db.payments ?? []) {
    if (pay.tenantId !== tenantId || pay.status !== 'completado') continue;
    if (cancelledOps.has(pay.operationId)) continue;
    if (!inPeriod(dateOf(pay.createdAt), from, to)) continue;
    collections = round2(collections + pay.amount);
    collectionsByMethod[pay.method] = round2(
      (collectionsByMethod[pay.method] ?? 0) + pay.amount);
  }

  // Líneas vendidas (POS + pedidos finalizados) para costo y márgenes.
  const lines: SoldLine[] = [];
  for (const s of posOk) {
    for (const i of s.items) {
      lines.push({
        productId: i.productId, name: i.name, quantity: i.quantity,
        amount: round2(i.quantity * i.unitPrice), item: i,
      });
    }
  }
  for (const o of ordersOk) {
    for (const i of o.items) {
      lines.push({
        productId: i.productId, name: i.name, quantity: i.quantity,
        amount: round2(i.quantity * i.unitPrice), item: i,
      });
    }
  }

  const byProduct = new Map<string, ProductMargin & { hasCost: boolean }>();
  let costOfGoods = 0;
  for (const line of lines) {
    const product = productById.get(line.productId);
    // Bloque D: receta cuando existe; si no, costo directo; si falta
    // algún costo, la línea queda «sin costo registrado» (no se inventa).
    const unitCost = product
      ? soldLineUnitCost(db, tenantId, line.item) : null;
    const hasCost = unitCost !== null;
    const lineCost = hasCost
      ? round2(line.quantity * (unitCost ?? 0)) : 0;
    costOfGoods = round2(costOfGoods + lineCost);
    const key = line.productId || line.name;
    const cur = byProduct.get(key) ?? {
      productId: line.productId, name: product?.name ?? line.name,
      categoryName: categoryName(product),
      quantity: 0, sold: 0, cost: 0, margin: 0, marginPct: null,
      hasCost: true,
    };
    cur.quantity = round2(cur.quantity + line.quantity);
    cur.sold = round2(cur.sold + line.amount);
    cur.cost = round2((cur.cost ?? 0) + lineCost);
    if (!hasCost) cur.hasCost = false;
    byProduct.set(key, cur);
  }
  const topProducts: ProductMargin[] = [...byProduct.values()]
    .map((p) => {
      if (!p.hasCost) {
        return { ...p, cost: null, margin: null, marginPct: null };
      }
      const margin = round2(p.sold - (p.cost ?? 0));
      return {
        ...p, margin,
        marginPct: p.sold > 0 ? round2((margin / p.sold) * 100) : null,
      };
    })
    .sort((a, b) => b.sold - a.sold);
  const missingCost = topProducts
    .filter((p) => p.cost === null)
    .map((p) => ({ name: p.name, quantity: p.quantity, sold: p.sold }));

  const byCategory = new Map<string, {
    categoryName: string; sold: number;
    cost: number | null; margin: number | null;
  }>();
  for (const p of topProducts) {
    const cur = byCategory.get(p.categoryName) ?? {
      categoryName: p.categoryName, sold: 0, cost: 0, margin: 0,
    };
    cur.sold = round2(cur.sold + p.sold);
    if (p.cost === null) {
      cur.cost = null; cur.margin = null;
    } else if (cur.cost !== null) {
      cur.cost = round2(cur.cost + p.cost);
      cur.margin = round2(cur.sold - cur.cost);
    }
    byCategory.set(p.categoryName, cur);
  }

  const expensesList: Expense[] = (db.expenses ?? []).filter((e) =>
    e.tenantId === tenantId && e.status === 'registrado'
    && inPeriod(e.expenseDate, from, to));
  const expenses = round2(expensesList.reduce((a, e) => a + e.amount, 0));
  const expensesByCategory: Record<string, number> = {};
  for (const e of expensesList) {
    expensesByCategory[e.categoryName] = round2(
      (expensesByCategory[e.categoryName] ?? 0) + e.amount);
  }

  const purchasesList = (db.purchases ?? []).filter((p) =>
    p.tenantId === tenantId && p.status === 'registrada'
    && inPeriod(p.purchaseDate, from, to));
  const purchases = round2(purchasesList.reduce((a, p) => a + p.total, 0));
  const purchasesBySupplier: Record<string, number> = {};
  for (const p of purchasesList) {
    const name = db.suppliers.find((s) => s.id === p.supplierId)?.name
      ?? 'Proveedor';
    purchasesBySupplier[name] = round2(
      (purchasesBySupplier[name] ?? 0) + p.total);
  }

  // Salidas por compras: pagadas al comprar (efectivo/transferencia, por
  // fecha de compra) + abonos registrados (por fecha de abono).
  let purchaseOutflows = 0;
  for (const p of db.purchases ?? []) {
    if (p.tenantId !== tenantId || p.status !== 'registrada') continue;
    if (p.paymentMethod !== 'credito'
        && inPeriod(p.purchaseDate, from, to)) {
      purchaseOutflows = round2(purchaseOutflows + p.total);
    }
  }
  const cancelledPurchaseIds = new Set((db.purchases ?? [])
    .filter((p) => p.status === 'cancelada').map((p) => p.id));
  for (const pay of db.purchasePayments ?? []) {
    if (pay.tenantId !== tenantId || pay.status !== 'registrado') continue;
    if (cancelledPurchaseIds.has(pay.purchaseId)) continue;
    if (inPeriod(pay.paidOn, from, to)) {
      purchaseOutflows = round2(purchaseOutflows + pay.amount);
    }
  }
  const outflows = round2(purchaseOutflows + expenses);

  let cashNet = 0;
  for (const m of db.cashMovements) {
    if (m.tenantId !== tenantId) continue;
    if (!inPeriod(dateOf(m.createdAt), from, to)) continue;
    cashNet = round2(cashNet
      + (m.type === 'salida' || m.type === 'retiro' ? -m.amount : m.amount));
  }

  const balances = supplierBalances(db, tenantId, today);
  const payableBalance = round2(
    balances.reduce((a, b) => a + b.balance, 0));
  const overdueBalance = round2(
    balances.reduce((a, b) => a + b.overdue, 0));

  const grossMargin = round2(sales - costOfGoods);
  return {
    from, to,
    salesCount: posOk.length + ordersOk.length,
    cancelledCount,
    sales, posSales, orderSales,
    collections, collectionsByMethod,
    costOfGoods, missingCost, grossMargin,
    expenses, expensesByCategory,
    estimatedProfit: round2(sales - costOfGoods - expenses),
    profitIsComplete: missingCost.length === 0,
    purchases, purchasesBySupplier,
    outflows, purchaseOutflows,
    netFlow: round2(collections - outflows),
    cashNet, payableBalance, overdueBalance,
    topProducts,
    marginByCategory: [...byCategory.values()]
      .sort((a, b) => b.sold - a.sold),
  };
}

/** Periodo AAAA-MM de una fecha AAAA-MM-DD. */
export const periodKeyOf = (date: string): string => date.slice(0, 7);

/**
 * Plantillas recurrentes que «tocan» registrar: activas, con fecha del
 * periodo actual ya llegada (o periodo anterior sin registrar desde el
 * mes pasado) y sin gasto registrado de ese periodo. Solo recordatorio.
 */
export function dueRecurringExpenses(
  db: DB, tenantId: string, today: string,
): { templateId: string; periodKey: string; dueDate: string }[] {
  const registered = new Set((db.expenses ?? [])
    .filter((e) => e.tenantId === tenantId && e.status === 'registrado'
      && e.recurringTemplateId && e.periodKey)
    .map((e) => `${e.recurringTemplateId}|${e.periodKey}`));
  const due: { templateId: string; periodKey: string; dueDate: string }[] = [];
  const [year, month] = today.split('-').map(Number);
  for (const t of db.recurringExpenses ?? []) {
    if (t.tenantId !== tenantId || !t.active) continue;
    // Revisa el mes actual y el anterior (por si se pasó).
    for (const back of [1, 0]) {
      const d = new Date(Date.UTC(year, month - 1 - back, 1));
      const period = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const dueDate = `${period}-${String(t.dayOfMonth).padStart(2, '0')}`;
      if (dueDate <= today
          && !registered.has(`${t.id}|${period}`)) {
        due.push({ templateId: t.id, periodKey: period, dueDate });
        break; // solo el periodo pendiente más antiguo por plantilla
      }
    }
  }
  return due;
}

// CSV -----------------------------------------------------------------------
const csvCell = (value: string | number): string => {
  const text = String(value);
  return /[",\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
export const toCsv = (rows: (string | number)[][]): string =>
  rows.map((r) => r.map(csvCell).join(',')).join('\n');

export function reportCsv(r: ProfitabilityReport): string {
  const rows: (string | number)[][] = [
    ['concepto', 'monto'],
    ['Periodo', `${r.from} a ${r.to}`],
    ['Ventas (POS + pedidos entregados)', r.sales.toFixed(2)],
    ['Cobros registrados', r.collections.toFixed(2)],
    ['Costo de lo vendido (estimado, costo promedio vigente)',
      r.costOfGoods.toFixed(2)],
    ['Margen bruto estimado', r.grossMargin.toFixed(2)],
    ['Gastos', r.expenses.toFixed(2)],
    [r.profitIsComplete
      ? 'Utilidad estimada'
      : 'Utilidad estimada (incompleta: falta costo de productos vendidos)',
    r.estimatedProfit.toFixed(2)],
    ['Compras del periodo (no se restan en la utilidad)',
      r.purchases.toFixed(2)],
    ['Salidas registradas (compras pagadas + abonos + gastos)',
      r.outflows.toFixed(2)],
    ['Flujo simple (cobros - salidas)', r.netFlow.toFixed(2)],
    ['Movimiento neto de caja (efectivo registrado)', r.cashNet.toFixed(2)],
    ['Saldo por pagar a proveedores', r.payableBalance.toFixed(2)],
  ];
  for (const m of r.missingCost) {
    rows.push([`Sin costo registrado: ${m.name} (vendido)`,
      m.sold.toFixed(2)]);
  }
  rows.push([], ['producto', 'cantidad', 'vendido', 'costo', 'margen']);
  for (const p of r.topProducts) {
    rows.push([p.name, p.quantity, p.sold.toFixed(2),
      p.cost === null ? 'sin costo registrado' : p.cost.toFixed(2),
      p.margin === null ? '' : p.margin.toFixed(2)]);
  }
  return toCsv(rows);
}

export function purchasesCsv(db: DB, tenantId: string,
  from: string, to: string): string {
  const rows: (string | number)[][] = [[
    'folio', 'fecha', 'proveedor', 'producto', 'cantidad', 'unidad',
    'costo_unitario', 'total_renglon', 'forma_pago', 'total_compra',
    'pagado', 'saldo', 'vencimiento', 'factura', 'estado',
  ]];
  const purchases = (db.purchases ?? [])
    .filter((p) => p.tenantId === tenantId
      && inPeriod(p.purchaseDate, from, to))
    .sort((a, b) => a.purchaseDate.localeCompare(b.purchaseDate));
  for (const p of purchases) {
    const supplier = db.suppliers.find((s) => s.id === p.supplierId)?.name
      ?? '';
    const items = (db.purchaseItems ?? [])
      .filter((i) => i.purchaseId === p.id);
    for (const i of items) {
      rows.push([
        p.folio, p.purchaseDate, supplier, i.productName, i.quantity,
        i.unit, i.unitCost.toFixed(2), i.lineTotal.toFixed(2),
        p.paymentMethod, p.total.toFixed(2), p.amountPaid.toFixed(2),
        purchaseBalance(p).toFixed(2), p.dueDate ?? '', p.invoiceRef,
        p.status,
      ]);
    }
  }
  return toCsv(rows);
}

export function expensesCsv(db: DB, tenantId: string,
  from: string, to: string): string {
  const rows: (string | number)[][] = [[
    'fecha', 'categoria', 'concepto', 'monto', 'forma_pago', 'nota',
    'estado',
  ]];
  for (const e of (db.expenses ?? [])
    .filter((x) => x.tenantId === tenantId
      && inPeriod(x.expenseDate, from, to))
    .sort((a, b) => a.expenseDate.localeCompare(b.expenseDate))) {
    rows.push([e.expenseDate, e.categoryName, e.concept,
      e.amount.toFixed(2), e.paymentMethod, e.notes, e.status]);
  }
  return toCsv(rows);
}
