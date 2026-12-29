// Bloque C: compras, gastos y rentabilidad (lógica pura + demo + permisos).
import { describe, expect, it } from 'vitest';
import {
  costAfterPurchaseReversal, dueRecurringExpenses, expensesCsv,
  profitabilityReport, purchaseBalance, purchasesCsv, reportCsv,
  supplierBalances, weightedAverageCost,
} from '../src/domain/finanzas';
import {
  cancelExpenseDemo, cancelPurchaseDemo, registerExpenseDemo,
  registerPurchaseDemo, registerPurchasePaymentDemo,
  registerRecurringExpenseDemo,
} from '../src/application/finanzas';
import { seedDB } from '../src/infrastructure/seed';
import { normalizeDemoDb } from '../src/infrastructure/repository';
import { can, effectivePermissions } from '../src/security/permissions';
import { PANEL_MODULES } from '../src/modules/registry';
import { DB_TO_UI_PERMISSION } from '../src/infrastructure/panelData';
import type { DB } from '../src/domain/types';

const T1 = 'tenant-panorama-demo';

function freshDb(): DB {
  const db = seedDB();
  // Caja abierta demo para pagos en efectivo.
  db.cashSessions.unshift({
    id: 'cash-demo', tenantId: T1, branchId: 'br-1',
    openedBy: 'u-owner', openedAt: new Date().toISOString(),
    openingAmount: 1000, status: 'abierta',
  });
  return db;
}
const today = new Date().toLocaleDateString('en-CA');

describe('costo promedio ponderado', () => {
  it('promedia existencia anterior con la compra', () => {
    // 10 kg a $100 + 10 kg a $140 → $120
    expect(weightedAverageCost(10, 100, 10, 140)).toBe(120);
    // 40 pza a $14 + 20 a $20 → 16
    expect(weightedAverageCost(40, 14, 20, 20)).toBe(16);
  });
  it('sin costo registrado o sin existencia queda el costo de compra', () => {
    expect(weightedAverageCost(10, 0, 5, 80)).toBe(80);
    expect(weightedAverageCost(0, 100, 5, 80)).toBe(80);
  });
  it('la reversa recalcula sin la compra cancelada', () => {
    // Quedan 20 a promedio 120; se devuelven 10 que costaron 140 c/u.
    expect(costAfterPurchaseReversal(20, 120, 10, 1400)).toBe(100);
    expect(costAfterPurchaseReversal(10, 120, 10, 1200)).toBe(120);
  });
});

describe('compra demo: recepción, inventario y caja', () => {
  it('efectivo alimenta inventario, actualiza costo y sale de caja', () => {
    const db = freshDb();
    const cafe = db.products.find((p) => p.id === 'p-cafe')!;
    cafe.stock = 40; // existencia previa para el promedio (costo 14)
    const stockBefore = cafe.stock;
    const purchase = registerPurchaseDemo(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-owner',
      supplierId: 's-1', purchaseDate: today, paymentMethod: 'efectivo',
      items: [{ productId: 'p-cafe', quantity: 20, unitCost: 20 }],
    });
    expect(purchase.total).toBe(400);
    expect(purchase.amountPaid).toBe(400);
    expect(cafe.stock).toBe(stockBefore + 20);
    expect(cafe.cost).toBe(16);
    const movement = db.movements.find((m) => m.purchaseId === purchase.id);
    expect(movement?.type).toBe('compra');
    expect(movement?.unitCost).toBe(20);
    const cash = db.cashMovements.find((m) => m.purchaseId === purchase.id);
    expect(cash?.type).toBe('salida');
    expect(cash?.amount).toBe(400);
  });

  it('efectivo sin caja abierta se rechaza sin guardar nada', () => {
    const db = seedDB();
    const before = (db.purchases ?? []).length;
    expect(() => registerPurchaseDemo(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-owner',
      supplierId: 's-1', purchaseDate: today, paymentMethod: 'efectivo',
      items: [{ productId: 'p-cafe', quantity: 1, unitCost: 10 }],
    })).toThrow(/caja/);
    expect((db.purchases ?? []).length).toBe(before);
  });

  it('insumo nuevo no vendible y proveedor nuevo al vuelo', () => {
    const db = freshDb();
    const purchase = registerPurchaseDemo(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-owner',
      supplierName: 'Tortillería La Esperanza (demo)',
      purchaseDate: today, paymentMethod: 'transferencia',
      items: [{
        name: 'Tortilla de maíz (demo)', unit: 'kg', isSupply: true,
        quantity: 10, unitCost: 22,
      }],
    });
    const supply = db.products.find((p) => p.name.includes('Tortilla'));
    expect(supply?.isSupply).toBe(true);
    expect(supply?.available).toBe(false);
    expect(supply?.price).toBe(0);
    expect(supply?.stock).toBe(10);
    expect(supply?.cost).toBe(22);
    expect(db.suppliers.some((s) => s.name.includes('Tortillería')))
      .toBe(true);
    // Transferencia no mueve caja.
    expect(db.cashMovements.some((m) => m.purchaseId === purchase.id))
      .toBe(false);
  });

  it('reutiliza producto existente con el mismo nombre normalizado', () => {
    const db = freshDb();
    const count = db.products.length;
    registerPurchaseDemo(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-owner',
      supplierId: 's-1', purchaseDate: today,
      paymentMethod: 'transferencia',
      items: [{ name: 'cafe americano (demo)', quantity: 5, unitCost: 15 }],
    });
    expect(db.products.length).toBe(count);
  });
});

describe('crédito, abonos y saldos', () => {
  it('crédito deja saldo; abonos lo bajan; sobrepago se rechaza', () => {
    const db = freshDb();
    const purchase = registerPurchaseDemo(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-owner',
      supplierId: 's-2', purchaseDate: today, paymentMethod: 'credito',
      dueDate: '2999-01-01',
      items: [{ productId: 'p-pan', quantity: 10, unitCost: 10 }],
    });
    expect(purchaseBalance(purchase)).toBe(100);
    registerPurchasePaymentDemo(db, {
      tenantId: T1, userId: 'u-owner', purchaseId: purchase.id,
      amount: 40, method: 'efectivo', paidOn: today,
    });
    expect(purchaseBalance(purchase)).toBe(60);
    expect(db.cashMovements.some((m) =>
      m.purchaseId === purchase.id && m.type === 'salida'
      && m.amount === 40)).toBe(true);
    expect(() => registerPurchasePaymentDemo(db, {
      tenantId: T1, userId: 'u-owner', purchaseId: purchase.id,
      amount: 61, method: 'transferencia', paidOn: today,
    })).toThrow(/saldo/);
    const balances = supplierBalances(db, T1, today);
    const abarrotes = balances.find((b) => b.supplierId === 's-2');
    // 400 del ejemplo demo + 60 de esta compra.
    expect(abarrotes?.balance).toBe(460);
  });

  it('saldo vencido se distingue del vigente', () => {
    const db = freshDb();
    registerPurchaseDemo(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-owner',
      supplierId: 's-1', purchaseDate: '2026-01-01',
      paymentMethod: 'credito', dueDate: '2026-01-15',
      items: [{ productId: 'p-pan', quantity: 5, unitCost: 10 }],
    });
    const balances = supplierBalances(db, T1, '2026-02-01');
    const cafe = balances.find((b) => b.supplierId === 's-1');
    expect(cafe?.overdue).toBe(50);
    expect(cafe?.nextDueDate).toBe('2026-01-15');
  });
});

describe('cancelación de compra', () => {
  it('revierte inventario, saldo, abonos y caja sin borrar historial', () => {
    const db = freshDb();
    const pan = db.products.find((p) => p.id === 'p-pan')!;
    const stockBefore = pan.stock;
    const purchase = registerPurchaseDemo(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-owner',
      supplierId: 's-2', purchaseDate: today, paymentMethod: 'credito',
      items: [{ productId: 'p-pan', quantity: 10, unitCost: 10 }],
    });
    registerPurchasePaymentDemo(db, {
      tenantId: T1, userId: 'u-owner', purchaseId: purchase.id,
      amount: 30, method: 'efectivo', paidOn: today,
    });
    cancelPurchaseDemo(db, T1, purchase.id, 'u-owner', 'Llegó dañado');
    expect(purchase.status).toBe('cancelada');
    expect(purchaseBalance(purchase)).toBe(0);
    expect(pan.stock).toBe(stockBefore);
    expect((db.purchasePayments ?? [])
      .filter((p) => p.purchaseId === purchase.id)
      .every((p) => p.status === 'revertido')).toBe(true);
    expect(db.movements.some((m) => m.purchaseId === purchase.id
      && m.type === 'devolucion_compra')).toBe(true);
    expect(db.cashMovements.some((m) => m.purchaseId === purchase.id
      && m.type === 'entrada' && m.amount === 30)).toBe(true);
    // Historial conservado.
    expect((db.purchases ?? []).some((p) => p.id === purchase.id))
      .toBe(true);
  });

  it('no cancela si la mercancía ya se vendió o se usó', () => {
    const db = freshDb();
    const purchase = registerPurchaseDemo(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-owner',
      supplierId: 's-1', purchaseDate: today,
      paymentMethod: 'transferencia',
      items: [{ productId: 'p-pan', quantity: 10, unitCost: 10 }],
    });
    db.products.find((p) => p.id === 'p-pan')!.stock = 3;
    expect(() => cancelPurchaseDemo(
      db, T1, purchase.id, 'u-owner', 'Error')).toThrow(/quedan/);
    expect(purchase.status).toBe('registrada');
  });
});

describe('gastos demo', () => {
  it('efectivo sale de caja; transferencia no; cancelar revierte', () => {
    const db = freshDb();
    const expense = registerExpenseDemo(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-owner',
      categoryName: 'Gas', concept: 'Tanque', amount: 450,
      expenseDate: today, paymentMethod: 'efectivo',
    });
    expect(db.cashMovements.some((m) => m.expenseId === expense.id
      && m.type === 'salida' && m.amount === 450)).toBe(true);
    cancelExpenseDemo(db, T1, expense.id, 'u-owner', 'Error de captura');
    expect(expense.status).toBe('cancelado');
    expect(db.cashMovements.some((m) => m.expenseId === expense.id
      && m.type === 'entrada' && m.amount === 450)).toBe(true);

    const other = registerExpenseDemo(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-owner',
      categoryName: 'Internet (demo)', amount: 299,
      expenseDate: today, paymentMethod: 'transferencia',
    });
    expect(db.cashMovements.some((m) => m.expenseId === other.id))
      .toBe(false);
    expect((db.expenseCategories ?? [])
      .some((c) => c.name === 'Internet (demo)')).toBe(true);
  });

  it('recurrente: recordatorio y registro idempotente del periodo', () => {
    const db = freshDb();
    const template = (db.recurringExpenses ?? [])[0];
    const period = today.slice(0, 7);
    const due = dueRecurringExpenses(db, T1, today);
    // La plantilla demo vence el día 1: toca este mes o el pasado.
    expect(due.some((d) => d.templateId === template.id)).toBe(true);
    const first = registerRecurringExpenseDemo(
      db, T1, template.id, period, 'u-owner');
    const second = registerRecurringExpenseDemo(
      db, T1, template.id, period, 'u-owner');
    expect(second.id).toBe(first.id);
    expect((db.expenses ?? []).filter((e) =>
      e.recurringTemplateId === template.id
      && e.periodKey === period
      && e.status === 'registrado')).toHaveLength(1);
  });
});

describe('rentabilidad', () => {
  function scenario(): DB {
    const db = freshDb();
    // Escenario limpio: fuera ventas/gastos/compras de ejemplo de hoy.
    db.sales = []; db.payments = []; db.expenses = [];
    db.purchases = []; db.purchasePayments = []; db.operations = [];
    // Venta POS: 10 cafés a $45 (costo $14) = $450, cobrada en efectivo.
    db.sales.unshift({
      id: 'sale-x', tenantId: T1, branchId: 'br-1',
      items: [{ productId: 'p-cafe', name: 'Café americano (demo)',
        quantity: 10, unitPrice: 45 }],
      subtotal: 450, discount: 0, tax: 0, total: 450,
      paymentMethod: 'efectivo', status: 'confirmada',
      userId: 'u-owner', createdAt: `${today}T12:00:00.000Z`,
      folio: 'V-9000',
    });
    (db.payments ??= []).unshift({
      id: 'pay-x', tenantId: T1, operationId: 'sale-x',
      method: 'efectivo', amount: 450, status: 'completado',
      createdAt: `${today}T12:00:00.000Z`,
    });
    registerExpenseDemo(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-owner',
      categoryName: 'Luz', amount: 100, expenseDate: today,
      paymentMethod: 'transferencia',
    });
    return db;
  }

  it('distingue ventas, cobros, costo, gastos y utilidad estimada', () => {
    const db = scenario();
    const r = profitabilityReport(db, T1, today, today, today);
    expect(r.sales).toBe(450);
    expect(r.collections).toBe(450);
    // Bloque D: manda la receta demo (18 g grano $180/kg + 10 g azúcar
    // $24/kg = $3.48 por taza × 10), no el costo directo de $14.
    expect(r.costOfGoods).toBe(34.8);
    expect(r.grossMargin).toBe(415.2);
    expect(r.expenses).toBe(100);
    expect(r.estimatedProfit).toBe(315.2);
    expect(r.profitIsComplete).toBe(true);
    expect(r.topProducts[0].margin).toBe(415.2);
    expect(r.topProducts[0].marginPct).toBe(92.27);
    // Flujo: cobros 450 − gastos 100 (sin compras pagadas hoy).
    expect(r.netFlow).toBe(350);
  });

  it('producto vendido sin costo: se dice y la utilidad es incompleta', () => {
    const db = scenario();
    // Sin costo en los ingredientes de la receta: no se inventa margen.
    db.products.find((p) => p.id === 'p-cafe-grano')!.cost = 0;
    db.products.find((p) => p.id === 'p-azucar')!.cost = 0;
    const r = profitabilityReport(db, T1, today, today, today);
    expect(r.costOfGoods).toBe(0);
    expect(r.profitIsComplete).toBe(false);
    expect(r.missingCost[0].name).toContain('Café');
    expect(r.topProducts[0].margin).toBeNull();
    expect(reportCsv(r)).toContain('sin costo registrado');
    expect(reportCsv(r)).toContain('incompleta');
  });

  it('pedido finalizado cuenta como venta; en curso no; cobro aparte', () => {
    const db = freshDb();
    db.sales = []; db.payments = []; db.operations = [];
    db.operations.unshift({
      id: 'op-x', tenantId: T1, branchId: 'br-1', type: 'pedido',
      channel: 'marketplace', tableLabel: 'Marketplace',
      customerName: 'Cliente', total: 90, status: 'finalizada',
      paymentStatus: 'pagada', notes: '', history: [],
      createdAt: `${today}T10:00:00.000Z`, folio: 'M-9000',
      items: [{ productId: 'p-cafe', name: 'Café americano (demo)',
        quantity: 2, unitPrice: 45 }],
    });
    const r = profitabilityReport(db, T1, today, today, today);
    expect(r.orderSales).toBe(90);
    expect(r.costOfGoods).toBe(6.96); // 2 tazas × receta demo $3.48
    // Sin payment registrado no hay cobro aunque la venta exista.
    expect(r.collections).toBe(0);
  });

  it('compras no se restan en la utilidad pero sí en el flujo', () => {
    const db = scenario();
    registerPurchaseDemo(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-owner',
      supplierId: 's-1', purchaseDate: today,
      paymentMethod: 'transferencia',
      items: [{ productId: 'p-cafe-grano', quantity: 1, unitCost: 180 }],
    });
    const r = profitabilityReport(db, T1, today, today, today);
    expect(r.purchases).toBe(180);
    expect(r.estimatedProfit).toBe(315.2); // sin doble conteo
    expect(r.purchaseOutflows).toBe(180);
    expect(r.netFlow).toBe(450 - 100 - 180);
    expect(purchasesCsv(db, T1, today, today)).toContain('Café en grano');
    expect(expensesCsv(db, T1, today, today)).toContain('Luz');
  });

  it('aislamiento: otro negocio no entra en el reporte', () => {
    const db = scenario();
    const r = profitabilityReport(
      db, 'tenant-papeleria-demo', today, today, today);
    expect(r.sales).toBe(0);
    expect(r.expenses).toBe(0);
    expect(r.payableBalance).toBe(0);
  });
});

describe('permisos y registro de módulos', () => {
  it('owner/admin todo; staff no; perfiles inventario/reportes acotados', () => {
    const db = seedDB();
    const owner = db.users.find((u) => u.id === 'u-owner')!;
    const staff = db.users.find((u) => u.id === 'u-staff')!;
    const ownerM = db.memberships.find((m) => m.userId === 'u-owner'
      && m.tenantId === T1)!;
    const staffM = db.memberships.find((m) => m.userId === 'u-staff')!;
    expect(can(owner, ownerM, 'compras.cancelar')).toBe(true);
    expect(can(owner, ownerM, 'gastos.editar')).toBe(true);
    expect(can(staff, staffM, 'compras.ver')).toBe(false);
    expect(can(staff, staffM, 'gastos.ver')).toBe(false);
    const inventario = effectivePermissions(
      { ...staffM, profiles: ['inventario'] });
    expect(inventario.has('compras.editar')).toBe(true);
    expect(inventario.has('compras.cancelar')).toBe(false);
    expect(inventario.has('gastos.editar')).toBe(false);
    const reportes = effectivePermissions(
      { ...staffM, profiles: ['reportes'] });
    expect(reportes.has('compras.ver')).toBe(true);
    expect(reportes.has('gastos.ver')).toBe(true);
    expect(reportes.has('gastos.editar')).toBe(false);
    // Denegación explícita prevalece.
    const denied = effectivePermissions(
      { ...staffM, profiles: ['inventario'], denies: ['compras.editar'] });
    expect(denied.has('compras.editar')).toBe(false);
  });

  it('módulos compras/gastos en el registro con permiso propio', () => {
    const compras = PANEL_MODULES.find((m) => m.id === 'compras');
    const gastos = PANEL_MODULES.find((m) => m.id === 'gastos');
    expect(compras?.moduleKey).toBe('compras');
    expect(compras?.permission).toBe('compras.ver');
    expect(gastos?.moduleKey).toBe('gastos');
    expect(gastos?.permission).toBe('gastos.ver');
    expect(DB_TO_UI_PERMISSION['purchases.write']).toBe('compras.editar');
    expect(DB_TO_UI_PERMISSION['expenses.cancel']).toBe('gastos.cancelar');
  });

  it('demo antigua se normaliza sin perder datos', () => {
    const db = seedDB();
    delete db.purchases;
    delete db.expenses;
    delete db.expenseCategories;
    db.tenantModules = db.tenantModules.filter((m) =>
      m.moduleKey !== 'compras' && m.moduleKey !== 'gastos');
    const normalized = normalizeDemoDb(db);
    expect(normalized.purchases).toEqual([]);
    expect(normalized.tenantModules.some((m) =>
      m.tenantId === T1 && m.moduleKey === 'compras' && m.activated))
      .toBe(true);
    expect((normalized.expenseCategories ?? [])
      .filter((c) => c.tenantId === T1)).toHaveLength(8);
  });
});
