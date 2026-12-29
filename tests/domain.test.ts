import { describe, expect, it } from 'vitest';
import { seedDB } from '../src/infrastructure/seed';
import { accessibleTenants, membershipOf, scoped } from '../src/infrastructure/repository';
import { can, canManageMembership, effectivePermissions } from '../src/security/permissions';
import { payOperation, transitionOperation } from '../src/domain/operations';
import { adjustInventory, cancelSale, cashExpected, closeCash, createSale, openCash, salesReport } from '../src/application/services';
import { PLANS, moduleState } from '../src/domain/catalog';

const T1 = 'tenant-panorama-demo';
const T2 = 'tenant-papeleria-demo';

describe('aislamiento multi-tenant', () => {
  it('staff solo accede a su tenant; leer otro tenant lanza', () => {
    const db = seedDB();
    const staff = db.users.find((u) => u.id === 'u-staff')!;
    expect(accessibleTenants(db, staff).map((t) => t.id).sort()).toEqual([T1, 'tenant-barberia-demo', 'tenant-cabanas-eventos-demo'].sort());
    expect(scoped(db, staff, T1, db.products).every((p) => p.tenantId === T1)).toBe(true);
    expect(() => scoped(db, staff, T2, db.products)).toThrow(/Acceso denegado/);
  });
  it('owner con cuatro membresías (barbería y cabañas demo) puede cambiar de establecimiento', () => {
    const db = seedDB();
    const owner = db.users.find((u) => u.id === 'u-owner')!;
    expect(accessibleTenants(db, owner).map((t) => t.id).sort()).toEqual([T1, T2, 'tenant-barberia-demo', 'tenant-cabanas-eventos-demo'].sort());
  });
  it('una venta no puede usar productos de otro tenant', () => {
    const db = seedDB();
    expect(() => createSale(db, { tenantId: T1, branchId: 'br-1', userId: 'u-staff', discount: 0,
      paymentMethod: 'efectivo', taxRate: 0,
      items: [{ productId: 'p-cuaderno', name: 'Cuaderno', quantity: 1, unitPrice: 38 }] })).toThrow();
  });
});

describe('RBAC + ABAC', () => {
  it('denegación explícita prevalece sobre perfil cajero', () => {
    const db = seedDB();
    const staff = db.users.find((u) => u.id === 'u-staff')!;
    const m = membershipOf(db, staff.id, T1);
    expect(can(staff, m, 'caja.operar')).toBe(true);        // perfil cajero
    expect(can(staff, m, 'ventas.cancelar')).toBe(false);   // denegado explícito
    expect(can(staff, m, 'reportes.ver')).toBe(false);      // denegación por defecto
  });
  it('permisos individuales se suman; sin membresía no hay permisos', () => {
    const db = seedDB();
    const m = membershipOf(db, 'u-staff', T1)!;
    m.grants.push('reportes.ver');
    expect(effectivePermissions(m).has('reportes.ver')).toBe(true);
    expect(effectivePermissions(null).size).toBe(0);
  });
  it('nadie eleva sus propios privilegios', () => {
    const db = seedDB();
    const admin = db.users.find((u) => u.id === 'u-admin')!;
    const m = membershipOf(db, admin.id, T1);
    expect(canManageMembership(admin, m, admin.id, 'admin', 'owner').ok).toBe(false);
  });
  it('admin no nombra admins ni modifica owners; owner sí gestiona', () => {
    const db = seedDB();
    const admin = db.users.find((u) => u.id === 'u-admin')!;
    const owner = db.users.find((u) => u.id === 'u-owner')!;
    const am = membershipOf(db, admin.id, T1);
    const om = membershipOf(db, owner.id, T1);
    expect(canManageMembership(admin, am, 'nuevo', null, 'admin').ok).toBe(false);
    expect(canManageMembership(admin, am, 'u-owner', 'owner', 'staff').ok).toBe(false);
    expect(canManageMembership(admin, am, 'nuevo', null, 'staff').ok).toBe(true);
    expect(canManageMembership(owner, om, 'nuevo', null, 'admin').ok).toBe(true);
  });
});

describe('ventas, inventario y caja', () => {
  it('confirmar venta descuenta inventario y deja movimiento; cancelar revierte', () => {
    const db = seedDB();
    // Bloque D: el café demo lleva receta y no existencias de tazas;
    // se descuentan grano (18 g × 2) y azúcar (10 g × 2).
    const granoBefore = db.products.find((p) => p.id === 'p-cafe-grano')!.stock;
    const sale = createSale(db, { tenantId: T1, branchId: 'br-1', userId: 'u-staff', discount: 5,
      paymentMethod: 'efectivo', taxRate: 0,
      items: [{ productId: 'p-cafe', name: 'Café', quantity: 2, unitPrice: 45 }] });
    expect(sale.total).toBe(85);
    expect(db.products.find((p) => p.id === 'p-cafe-grano')!.stock)
      .toBeCloseTo(granoBefore - 0.036, 6);
    expect(db.movements.some((m) => m.type === 'receta'
      && m.productId === 'p-cafe-grano')).toBe(true);
    cancelSale(db, T1, sale.id, 'u-owner');
    expect(db.products.find((p) => p.id === 'p-cafe-grano')!.stock)
      .toBeCloseTo(granoBefore, 6);
    expect(() => cancelSale(db, T1, sale.id, 'u-owner')).toThrow(/ya está cancelada/);
  });
  it('venta sin existencias se rechaza sin tocar inventario', () => {
    const db = seedDB();
    const before = db.products.find((p) => p.id === 'p-pan')!.stock;
    expect(() => createSale(db, { tenantId: T1, branchId: 'br-1', userId: 'u-staff', discount: 0,
      paymentMethod: 'efectivo', taxRate: 0,
      items: [{ productId: 'p-pan', name: 'Pan', quantity: 999, unitPrice: 25 }] })).toThrow(/insuficientes/);
    expect(db.products.find((p) => p.id === 'p-pan')!.stock).toBe(before);
  });
  it('ajuste de inventario no deja negativos y queda trazado', () => {
    const db = seedDB();
    adjustInventory(db, T1, 'p-pan', 10, 'entrada', 'Compra demo', 'u-owner');
    expect(db.products.find((p) => p.id === 'p-pan')!.stock).toBe(16);
    expect(() => adjustInventory(db, T1, 'p-pan', -100, 'salida', 'Merma', 'u-owner')).toThrow(/negativas/);
  });
  it('caja: apertura, venta en efectivo, cierre con diferencia', () => {
    const db = seedDB();
    openCash(db, T1, 'br-1', 'u-staff', 500);
    createSale(db, { tenantId: T1, branchId: 'br-1', userId: 'u-staff', discount: 0,
      paymentMethod: 'efectivo', taxRate: 0,
      items: [{ productId: 'p-cafe', name: 'Café', quantity: 1, unitPrice: 45 }] });
    const session = db.cashSessions.find((c) => c.status === 'abierta')!;
    expect(cashExpected(db, session.id)).toBe(545);
    closeCash(db, T1, session.id, 'u-staff', 540);
    expect(session.difference).toBe(-5);
    expect(() => openCash(db, T2, 'br-2', 'u-owner', 100)).not.toThrow();
  });
  it('reporte por periodo suma ingresos brutos y excluye canceladas', () => {
    const db = seedDB();
    const r = salesReport(db, T1, '2000-01-01', '2999-01-01');
    expect(r.salesCount).toBe(2);
    expect(r.grossIncome).toBe(315);
    expect(r.byPayment.efectivo).toBe(135);
  });
});

describe('motor de operaciones', () => {
  it('transiciones válidas e inválidas; finalizar no implica pagada', () => {
    const db = seedDB();
    let op = db.operations[0]; // confirmada, pago pendiente
    expect(() => transitionOperation(op, 'finalizada', 'u-staff')).toThrow(/inválida/);
    op = transitionOperation(op, 'en_ejecucion', 'u-staff');
    // Estado «lista» (migración 011): no se salta directo a entregado.
    expect(() => transitionOperation(op, 'finalizada', 'u-staff')).toThrow(/inválida/);
    op = transitionOperation(op, 'lista', 'u-staff');
    op = transitionOperation(op, 'finalizada', 'u-staff');
    expect(op.paymentStatus).toBe('pendiente');
    op = payOperation(op, 'u-staff');
    expect(op.paymentStatus).toBe('pagada');
    expect(() => transitionOperation(op, 'cancelada', 'u-staff')).toThrow(/inválida/);
  });
  it('no se cobra una operación solicitada ni cancelada', () => {
    const db = seedDB();
    const op = { ...db.operations[0], status: 'solicitada' as const };
    expect(() => payOperation(op, 'u-staff')).toThrow();
    const cancelled = transitionOperation(op, 'cancelada', 'u-staff');
    expect(() => payOperation(cancelled, 'u-staff')).toThrow();
  });
});

describe('catálogo SaaS', () => {
  it('estados de módulo separados: disponible/incluido/contratado/activado', () => {
    const basico = PLANS.find((p) => p.id === 'basico')!;
    expect(moduleState(basico, 'ventas', false, false)).toBe('incluido');
    expect(moduleState(basico, 'gastronomia', false, false)).toBe('disponible');
    expect(moduleState(basico, 'gastronomia', true, false)).toBe('contratado');
    expect(moduleState(basico, 'gastronomia', true, true)).toBe('activado');
    expect(moduleState(basico, 'inexistente', false, false)).toBe('no_disponible');
  });
});

describe('lealtad (sellos)', () => {
  it('la tarjeta demo existe y está aislada por tenant', () => {
    const db = seedDB();
    const staff = db.users.find((u) => u.id === 'u-staff')!;
    const cards = scoped(db, staff, T1, db.loyaltyCards);
    expect(cards).toHaveLength(1);
    expect(cards[0].stamps).toBe(4);
    expect(() => scoped(db, staff, T2, db.loyaltyCards)).toThrow(/Acceso denegado/);
  });
});
