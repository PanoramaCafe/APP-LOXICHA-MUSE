// Bloque D — recetas, descuento de insumos, mesas y rentabilidad con
// receta. Demo etiquetada (seed) + lógica pura; el SQL se prueba en
// supabase/tests/recetas_mesas_tests.sql.
import { describe, expect, it } from 'vitest';
import { seedDB } from '../src/infrastructure/seed';
import { normalizeDemoDb } from '../src/infrastructure/repository';
import {
  convertQuantity, ingredientNeeds, marginFor, normalizeUnit,
  recipeCostFor, shortfallText, soldLineUnitCost, unitsForStockUnit,
} from '../src/domain/recetas';
import { profitabilityReport } from '../src/domain/finanzas';
import {
  consumeRecipeIngredients, reverseRecipeConsumption, saveRecipeDemo,
} from '../src/application/recetas';
import { cancelSale, createSale } from '../src/application/services';
import { tableState } from '../src/domain/mesas';
import { PANEL_MODULES } from '../src/modules/registry';
import { can } from '../src/security/permissions';

const T1 = 'tenant-panorama-demo';
const today = new Date().toISOString().slice(0, 10);
const product = (db: ReturnType<typeof seedDB>, id: string) =>
  db.products.find((p) => p.id === id)!;

describe('unidades y conversión', () => {
  it('g↔kg y ml↔L convierten por 1000', () => {
    expect(convertQuantity(18, 'g', 'kg')).toBe(0.018);
    expect(convertQuantity(1.5, 'kg', 'g')).toBe(1500);
    expect(convertQuantity(150, 'ml', 'L')).toBe(0.15);
    expect(convertQuantity(2, 'L', 'ml')).toBe(2000);
  });
  it('cucharada = 15 ml y porción = 1 pieza', () => {
    expect(convertQuantity(2, 'cucharada', 'ml')).toBe(30);
    expect(convertQuantity(1, 'cucharada', 'L')).toBe(0.015);
    expect(convertQuantity(3, 'porcion', 'pieza')).toBe(3);
  });
  it('entre familias no se inventa conversión', () => {
    expect(convertQuantity(1, 'pieza', 'g')).toBeNull();
    expect(convertQuantity(100, 'g', 'ml')).toBeNull();
    expect(convertQuantity(1, 'L', 'kg')).toBeNull();
  });
  it('normaliza la unidad libre del insumo', () => {
    expect(normalizeUnit('pza')).toBe('pieza');
    expect(normalizeUnit('KG')).toBe('kg');
    expect(normalizeUnit('litros')).toBe('L');
    expect(normalizeUnit('orden')).toBe('pieza');
    expect(normalizeUnit('caja')).toBeNull();
    expect(unitsForStockUnit('kg')).toEqual(['g', 'kg']);
    expect(unitsForStockUnit('L')).toEqual(['ml', 'L', 'cucharada']);
  });
});

describe('costo de receta y margen', () => {
  it('café demo: 18 g de grano + 10 g de azúcar = $3.48, margen y %', () => {
    const db = seedDB();
    const cost = recipeCostFor(db, T1, 'p-cafe');
    expect(cost.totalCost).toBe(3.48);
    expect(cost.missingCost).toEqual([]);
    const margin = marginFor(45, cost.totalCost);
    expect(margin.margin).toBe(41.52);
    expect(margin.costPct).toBe(7.73);
    expect(margin.marginPct).toBe(92.27);
  });
  it('factor por variante: alitas 5/7/10 piezas', () => {
    const db = seedDB();
    // Base 400 g de pollo a $95/kg = $38 (orden de 5).
    expect(recipeCostFor(db, T1, 'p-alitas',
      { variantId: 'v-alitas-5' }).totalCost).toBe(38);
    expect(recipeCostFor(db, T1, 'p-alitas',
      { variantId: 'v-alitas-7' }).totalCost).toBe(53.2);
    expect(recipeCostFor(db, T1, 'p-alitas',
      { variantId: 'v-alitas-10' }).totalCost).toBe(76);
  });
  it('extra con ingrediente suma solo cuando se elige', () => {
    const db = seedDB();
    const sinExtra = soldLineUnitCost(db, T1, {
      productId: 'p-tortas', name: 'Tortas', quantity: 1, unitPrice: 55,
      variantId: 'v-torta-tasajo-quesillo',
    });
    // Sin receta base: costo directo del producto.
    expect(sinExtra).toBe(18);
    const conExtra = soldLineUnitCost(db, T1, {
      productId: 'p-tortas', name: 'Tortas', quantity: 1, unitPrice: 70,
      variantId: 'v-torta-tasajo-quesillo',
      extras: [{ id: 'x-torta-chorizo', name: 'chorizo extra', price: 15 }],
    });
    // 30 g de chorizo a $140/kg = $4.20 sobre el costo directo ($18):
    // sin receta base, el extra suma su ingrediente al costo directo.
    expect(conExtra).toBe(22.2);
  });
  it('ingrediente sin costo: «sin costo», no se inventa', () => {
    const db = seedDB();
    product(db, 'p-cafe-grano').cost = 0;
    const cost = recipeCostFor(db, T1, 'p-cafe');
    expect(cost.totalCost).toBeNull();
    expect(cost.knownCost).toBe(0.24); // solo el azúcar
    expect(cost.missingCost[0]).toContain('Café en grano');
    expect(marginFor(45, cost.totalCost).margin).toBeNull();
  });
  it('sin receta manda el costo directo; sin costo, null', () => {
    const db = seedDB();
    expect(soldLineUnitCost(db, T1, {
      productId: 'p-pan', name: 'Pan', quantity: 1, unitPrice: 25,
    })).toBe(10);
    product(db, 'p-pan').cost = 0;
    expect(soldLineUnitCost(db, T1, {
      productId: 'p-pan', name: 'Pan', quantity: 1, unitPrice: 25,
    })).toBeNull();
  });
});

describe('guardar receta (demo)', () => {
  it('reemplaza el destino y valida unidad convertible', () => {
    const db = seedDB();
    saveRecipeDemo(db, {
      tenantId: T1, productId: 'p-pan',
      ingredients: [{ ingredientProductId: 'p-azucar', quantity: 5, unit: 'g' }],
    }, 'u-owner');
    expect(recipeCostFor(db, T1, 'p-pan').totalCost).toBe(0.12);
    expect(() => saveRecipeDemo(db, {
      tenantId: T1, productId: 'p-pan',
      ingredients: [{ ingredientProductId: 'p-azucar', quantity: 1, unit: 'pieza' }],
    }, 'u-owner')).toThrow(/no se puede convertir/);
    expect(() => saveRecipeDemo(db, {
      tenantId: T1, productId: 'p-pan',
      ingredients: [{ ingredientProductId: 'p-pan', quantity: 1, unit: 'pieza' }],
    }, 'u-owner')).toThrow(/sí mismo/);
    // Lista vacía quita la receta.
    saveRecipeDemo(db, {
      tenantId: T1, productId: 'p-pan', ingredients: [],
    }, 'u-owner');
    expect(recipeCostFor(db, T1, 'p-pan').lines).toHaveLength(0);
  });
  it('factor de variante se guarda y 1 lo limpia', () => {
    const db = seedDB();
    saveRecipeDemo(db, {
      tenantId: T1, productId: 'p-alitas', variantId: 'v-alitas-7',
      factor: 1.5, ingredients: [],
    }, 'u-owner');
    expect(recipeCostFor(db, T1, 'p-alitas',
      { variantId: 'v-alitas-7' }).totalCost).toBe(57);
    saveRecipeDemo(db, {
      tenantId: T1, productId: 'p-alitas', variantId: 'v-alitas-7',
      factor: 1, ingredients: [],
    }, 'u-owner');
    expect(recipeCostFor(db, T1, 'p-alitas',
      { variantId: 'v-alitas-7' }).totalCost).toBe(38);
  });
});

describe('descuento de insumos', () => {
  it('POS descuenta ingredientes con movimiento trazable', () => {
    const db = seedDB();
    const grano = product(db, 'p-cafe-grano');
    const before = grano.stock;
    createSale(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-staff', discount: 0,
      paymentMethod: 'tarjeta', taxRate: 0,
      items: [{ productId: 'p-capuchino', name: 'Capuchino', quantity: 2, unitPrice: 60 }],
    });
    expect(grano.stock).toBeCloseTo(before - 0.036, 6);
    expect(product(db, 'p-leche').stock).toBeCloseTo(12 - 0.3, 6);
    const consumptions = db.recipeConsumptions ?? [];
    expect(consumptions).toHaveLength(2);
    expect(consumptions.every((c) => c.shortfall === 0)).toBe(true);
    expect(db.movements.filter((m) => m.type === 'receta')).toHaveLength(2);
  });
  it('faltante: descuenta lo que haya, registra y no deja negativos', () => {
    const db = seedDB();
    product(db, 'p-cafe-grano').stock = 0.01; // 10 g; se necesitan 36 g
    const sale = createSale(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-staff', discount: 0,
      paymentMethod: 'tarjeta', taxRate: 0,
      items: [{ productId: 'p-cafe', name: 'Café', quantity: 2, unitPrice: 45 }],
    });
    expect(sale.status).toBe('confirmada'); // no bloquea por defecto
    expect(product(db, 'p-cafe-grano').stock).toBe(0);
    const consumption = (db.recipeConsumptions ?? [])
      .find((c) => c.ingredientProductId === 'p-cafe-grano')!;
    expect(consumption.needed).toBeCloseTo(0.036, 6);
    expect(consumption.deducted).toBeCloseTo(0.01, 6);
    expect(consumption.shortfall).toBeCloseTo(0.026, 6);
    expect(db.audit.some((a) => a.action === 'receta.faltante')).toBe(true);
  });
  it('política bloquear detiene la venta sin tocar nada', () => {
    const db = seedDB();
    db.tenants.find((t) => t.id === T1)!.recipeStockPolicy = 'bloquear';
    product(db, 'p-cafe-grano').stock = 0;
    const salesBefore = db.sales.length;
    expect(() => createSale(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-staff', discount: 0,
      paymentMethod: 'tarjeta', taxRate: 0,
      items: [{ productId: 'p-cafe', name: 'Café', quantity: 1, unitPrice: 45 }],
    })).toThrow(/Faltan insumos/);
    // En la app el borrador se descarta; aquí la venta ya se había
    // agregado al arreglo antes del descuento, pero sin consumos.
    expect(db.sales.length).toBe(salesBefore + 1);
    expect(db.recipeConsumptions ?? []).toHaveLength(0);
  });
  it('cancelar la venta revierte el descuento con historial', () => {
    const db = seedDB();
    const before = product(db, 'p-pollo').stock;
    const sale = createSale(db, {
      tenantId: T1, branchId: 'br-1', userId: 'u-staff', discount: 0,
      paymentMethod: 'tarjeta', taxRate: 0,
      items: [{
        productId: 'p-alitas', name: 'Alitas', quantity: 1, unitPrice: 175,
        variantId: 'v-alitas-10', variantName: '10 piezas',
        choices: [{
          groupId: 'g-alitas-salsas', groupName: 'Elige tu salsa',
          label: 'Salsas',
          options: [{ id: 'g-alitas-salsas-op-1', name: 'BBQ original', price: 0 }],
        }],
      }],
    });
    expect(product(db, 'p-pollo').stock).toBeCloseTo(before - 0.8, 6);
    cancelSale(db, T1, sale.id, 'u-owner');
    expect(product(db, 'p-pollo').stock).toBeCloseTo(before, 6);
    expect((db.recipeConsumptions ?? [])[0].status).toBe('revertido');
    expect(db.movements.some((m) => m.type === 'reversa_receta')).toBe(true);
  });
  it('entregar pedido descuenta; cancelar antes no descuenta', () => {
    const db = seedDB();
    const before = product(db, 'p-cafe-grano').stock;
    const items = [{ productId: 'p-cafe', name: 'Café', quantity: 2, unitPrice: 45 }];
    consumeRecipeIngredients(db, {
      tenantId: T1, branchId: 'br-1', operationId: 'op-demo-x',
      folio: 'P-9000', items, userId: 'u-staff',
    });
    expect(product(db, 'p-cafe-grano').stock)
      .toBeCloseTo(before - 0.036, 6);
    // Idempotente: entregar dos veces no descuenta dos veces.
    consumeRecipeIngredients(db, {
      tenantId: T1, branchId: 'br-1', operationId: 'op-demo-x',
      folio: 'P-9000', items, userId: 'u-staff',
    });
    expect(product(db, 'p-cafe-grano').stock)
      .toBeCloseTo(before - 0.036, 6);
    reverseRecipeConsumption(db, {
      tenantId: T1, operationId: 'op-demo-x', folio: 'P-9000',
      userId: 'u-owner',
    });
    expect(product(db, 'p-cafe-grano').stock).toBeCloseTo(before, 6);
  });
  it('aviso previo de faltante para POS/pedidos', () => {
    const db = seedDB();
    product(db, 'p-leche').stock = 0.1;
    const needs = ingredientNeeds(db, T1, [{
      productId: 'p-capuchino', name: 'Capuchino', quantity: 2, unitPrice: 60,
    }]);
    expect(shortfallText(needs)).toContain('Leche');
    expect(shortfallText(needs)).toContain('se necesitan 0.3 L');
  });
});

describe('rentabilidad con receta', () => {
  it('usa costo de receta y marca incompleta si falta costo', () => {
    const db = seedDB();
    db.sales = [{
      id: 'sale-r', tenantId: T1, branchId: 'br-1',
      items: [{ productId: 'p-cafe', name: 'Café', quantity: 10, unitPrice: 45 }],
      subtotal: 450, discount: 0, tax: 0, total: 450,
      paymentMethod: 'tarjeta', status: 'confirmada', userId: 'u-staff',
      createdAt: `${today}T12:00:00.000Z`, folio: 'V-9000',
    }];
    db.operations = []; db.payments = []; db.expenses = [];
    const r = profitabilityReport(db, T1, today, today, today);
    expect(r.costOfGoods).toBe(34.8);
    expect(r.profitIsComplete).toBe(true);
    product(db, 'p-azucar').cost = 0;
    const r2 = profitabilityReport(db, T1, today, today, today);
    expect(r2.profitIsComplete).toBe(false);
    expect(r2.missingCost[0].name).toContain('Café');
  });
});

describe('mesas visuales', () => {
  it('libre, ocupada y pedido en curso según el pedido de la mesa', () => {
    const db = seedDB();
    const tables = db.restaurantTables ?? [];
    expect(tables).toHaveLength(6);
    const mesa3 = tables.find((t) => t.name === 'Mesa 3')!;
    const mesa1 = tables.find((t) => t.name === 'Mesa 1')!;
    // op-1 demo: Mesa 3 confirmada.
    expect(tableState(mesa3, db.operations).state).toBe('ocupada');
    expect(tableState(mesa1, db.operations).state).toBe('libre');
    const solicitada = [{
      ...db.operations[0], id: 'op-m1', status: 'solicitada' as const,
      tableId: mesa1.id, tableLabel: 'Mesa 1',
    }];
    expect(tableState(mesa1, solicitada).state).toBe('en_curso');
    const finalizada = [{ ...solicitada[0], status: 'finalizada' as const }];
    expect(tableState(mesa1, finalizada).state).toBe('libre');
  });
  it('módulo Mesas en el registro con permiso de operaciones', () => {
    const mesas = PANEL_MODULES.find((m) => m.id === 'mesas');
    expect(mesas?.moduleKey).toBe('gastronomia');
    expect(mesas?.permission).toBe('operaciones.ver');
  });
  it('demo antigua se normaliza con listas del Bloque D', () => {
    const db = seedDB();
    delete db.recipeIngredients;
    delete db.restaurantTables;
    normalizeDemoDb(db);
    expect(db.recipeIngredients).toEqual([]);
    expect(db.restaurantTables).toEqual([]);
  });
});

describe('permisos reutilizados (documentado)', () => {
  it('recetas: productos.editar; mesas: operaciones + configuración', () => {
    const db = seedDB();
    const owner = db.users.find((u) => u.id === 'u-owner')!;
    const staff = db.users.find((u) => u.id === 'u-staff')!;
    const ownerM = db.memberships.find((m) => m.userId === 'u-owner'
      && m.tenantId === T1);
    const staffM = db.memberships.find((m) => m.userId === 'u-staff');
    expect(can(owner, ownerM, 'productos.editar')).toBe(true);
    expect(can(owner, ownerM, 'configuracion.editar')).toBe(true);
    expect(can(staff, staffM, 'productos.editar')).toBe(false);
    expect(can(staff, staffM, 'operaciones.ver')).toBe(true);
    expect(can(staff, staffM, 'configuracion.editar')).toBe(false);
  });
});
