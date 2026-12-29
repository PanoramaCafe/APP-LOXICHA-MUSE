import { describe, expect, it } from 'vitest';
import {
  mapStorePanelToDb, selectPanelDataSource, toDbPermission, toUiPermission,
} from '../src/infrastructure/panelData';
import { friendlySupabaseError } from '../src/infrastructure/supabaseRepository';
import type { StorePanelData } from '../src/infrastructure/supabaseRepository';
import { can } from '../src/security/permissions';

const STORE = '11111111-1111-1111-1111-111111111111';
const BRANCH = '22222222-2222-2222-2222-222222222222';
const BRANCH2 = '33333333-3333-3333-3333-333333333333';
const OWNER = '44444444-4444-4444-4444-444444444444';
const STAFF = '55555555-5555-5555-5555-555555555555';
const PRODUCT = '66666666-6666-6666-6666-666666666666';
const SALE = '77777777-7777-7777-7777-777777777777';
const ORDER = '88888888-8888-8888-8888-888888888888';

function fixture(): StorePanelData {
  return {
    store: {
      id: STORE, slug: 'panorama-cafe', name: 'Panorama Café',
      accent_color: null, sector: 'cafeteria', municipality: 'San Agustín Loxicha',
      state: 'Oaxaca', currency: 'MXN', timezone: 'America/Mexico_City',
      tax_rate: 0, is_active: true, phone: null, schedule: null,
      is_public: true, is_open: true, accepts_public_requests: true,
      public_payment_methods: ['transferencia', 'efectivo', 'inventado'],
    },
    branches: [
      { id: BRANCH, store_id: STORE, name: 'Principal', address: null, is_active: true },
      { id: BRANCH2, store_id: STORE, name: 'Sucursal 2', address: null, is_active: true },
    ],
    categories: [{ id: 'cat-1', store_id: STORE, name: 'Bebidas', sort_order: 0, is_active: true }],
    products: [{
      id: PRODUCT, store_id: STORE, category_id: 'cat-1', name: 'Café',
      description: '', kind: 'producto', sku: 'CAF-1',
      // PostgREST puede devolver numeric como string.
      price: '45.00' as unknown as number, cost: 14, unit: 'pza',
      min_stock: 5, track_inventory: true, is_available: true, is_active: true,
    }],
    inventory: [
      { store_id: STORE, branch_id: BRANCH, product_id: PRODUCT, quantity: 12 },
      { store_id: STORE, branch_id: BRANCH2, product_id: PRODUCT, quantity: 99 },
    ],
    customers: [], suppliers: [],
    operations: [
      {
        id: SALE, store_id: STORE, branch_id: BRANCH, customer_id: null,
        operation_type: 'venta', channel: 'mostrador', status: 'finalizada',
        payment_status: 'pagada', subtotal: 90, discount: 0, tax: 0,
        total: 90, folio: 'V-000001', created_by: STAFF,
        created_at: '2026-12-28T12:00:00Z',
      },
      {
        id: ORDER, store_id: STORE, branch_id: BRANCH, customer_id: null,
        operation_type: 'pedido', channel: 'mesa', customer_name: 'Ana',
        status: 'confirmada', payment_status: 'pendiente', subtotal: 45,
        discount: 0, tax: 0, total: 45, folio: null, created_by: STAFF,
        created_at: '2026-12-28T12:05:00Z',
      },
      {
        id: '99999999-9999-4999-8999-999999999999', store_id: STORE,
        branch_id: BRANCH, customer_id: null,
        operation_type: 'pedido', channel: 'marketplace',
        customer_name: 'Luis', customer_phone: '9511234567',
        requested_payment_method: 'transferencia',
        public_tracking_code: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        status: 'solicitada', payment_status: 'pendiente', subtotal: 90,
        discount: 0, tax: 0, total: 90, folio: 'M-000001',
        created_by: null, created_at: '2026-12-28T12:10:00Z',
      },
    ],
    cashSessions: [],
    members: [
      { id: 'm-1', store_id: STORE, user_id: OWNER, role: 'owner', profiles: [], is_active: true },
      { id: 'm-2', store_id: STORE, user_id: STAFF, role: 'staff', profiles: ['cajero'], is_active: true },
    ],
    modules: [
      { store_id: STORE, module_key: 'ventas', contracted: false, activated: true },
      { store_id: STORE, module_key: 'reportes', contracted: false, activated: false },
    ],
    operationItems: [
      { id: 'i-1', store_id: STORE, operation_id: SALE, product_id: PRODUCT, product_name: 'Café', quantity: 2, unit_price: 45, line_total: 90 },
      { id: 'i-2', store_id: STORE, operation_id: ORDER, product_id: PRODUCT, product_name: 'Café', quantity: 1, unit_price: 45, line_total: 45 },
    ],
    payments: [{
      id: 'pay-1', store_id: STORE, operation_id: SALE, method: 'efectivo',
      amount: 90, status: 'completado', created_at: '2026-12-28T12:00:00Z',
    }],
    inventoryMovements: [], cashMovements: [], loyaltyCards: [],
    auditLog: [],
    memberPermissions: [
      { store_id: STORE, user_id: STAFF, permission_key: 'sales.cancel', effect: 'deny' },
      { store_id: STORE, user_id: STAFF, permission_key: 'reports.read', effect: 'grant' },
    ],
    restaurantTables: [],
    subscription: { id: 'sub-1', store_id: STORE, plan_id: 'negocio', status: 'trial' },
  };
}

describe('selección de fuente de datos', () => {
  it('Supabase solo con configuración, sesión y membresía, fuera de /demo', () => {
    expect(selectPanelDataSource({
      supabaseConfigured: true, hasSession: true, hasMembership: true,
    })).toBe('supabase');
    expect(selectPanelDataSource({
      supabaseConfigured: true, hasSession: true, hasMembership: true,
      forceDemo: true,
    })).toBe('demo');
    expect(selectPanelDataSource({
      supabaseConfigured: false, hasSession: true, hasMembership: true,
    })).toBe('demo');
    expect(selectPanelDataSource({
      supabaseConfigured: true, hasSession: false, hasMembership: true,
    })).toBe('demo');
    expect(selectPanelDataSource({
      supabaseConfigured: true, hasSession: true, hasMembership: false,
    })).toBe('demo');
  });
});

describe('mapeo Supabase → panel', () => {
  it('tenant real (no demo), plan de la suscripción y módulos tal cual', () => {
    const db = mapStorePanelToDb(fixture(), {
      userId: OWNER, userEmail: 'owner@ejemplo.mx', isPlatformAdmin: false,
    });
    expect(db.tenants[0]).toMatchObject({
      id: STORE, name: 'Panorama Café', demo: false, planId: 'negocio',
    });
    expect(db.tenantModules.find((m) => m.moduleKey === 'ventas')?.activated).toBe(true);
    expect(db.tenantModules.find((m) => m.moduleKey === 'reportes')?.activated).toBe(false);
  });

  it('stock es el de la sucursal activa y numeric string se normaliza', () => {
    const db = mapStorePanelToDb(fixture(), {
      userId: OWNER, userEmail: '', isPlatformAdmin: false,
    }, BRANCH);
    expect(db.products[0].stock).toBe(12);
    expect(db.products[0].price).toBe(45);
    const db2 = mapStorePanelToDb(fixture(), {
      userId: OWNER, userEmail: '', isPlatformAdmin: false,
    }, BRANCH2);
    expect(db2.products[0].stock).toBe(99);
  });

  it('ventas y pedidos se separan; pago y artículos se unen', () => {
    const db = mapStorePanelToDb(fixture(), {
      userId: OWNER, userEmail: '', isPlatformAdmin: false,
    });
    expect(db.sales).toHaveLength(1);
    expect(db.sales[0]).toMatchObject({
      folio: 'V-000001', total: 90, paymentMethod: 'efectivo',
      status: 'confirmada',
    });
    expect(db.sales[0].items[0]).toMatchObject({ name: 'Café', quantity: 2 });
    expect(db.operations).toHaveLength(2);
    expect(db.operations[0]).toMatchObject({
      type: 'pedido', status: 'confirmada', paymentStatus: 'pendiente',
      customerName: 'Ana',
    });
    // Solicitud marketplace: origen, contacto y método elegido para Pedidos.
    expect(db.operations[1]).toMatchObject({
      type: 'pedido', channel: 'marketplace', tableLabel: 'Marketplace',
      status: 'solicitada', paymentStatus: 'pendiente',
      customerName: 'Luis', customerPhone: '9511234567',
      requestedPaymentMethod: 'transferencia', folio: 'M-000001', total: 90,
    });
    // Configuración de solicitudes públicas de la tienda.
    expect(db.tenants[0].acceptsPublicRequests).toBe(true);
    expect(db.tenants[0].publicPaymentMethods)
      .toEqual(['efectivo', 'transferencia']);
  });

  it('permisos reales: grant suma y deny explícito prevalece en la UI', () => {
    const db = mapStorePanelToDb(fixture(), {
      userId: STAFF, userEmail: 'staff@ejemplo.mx', isPlatformAdmin: false,
    });
    const staff = db.users.find((u) => u.id === STAFF)!;
    const membership = db.memberships.find((m) => m.userId === STAFF)!;
    expect(membership.grants).toContain('reportes.ver');
    expect(membership.denies).toContain('ventas.cancelar');
    // Perfil cajero daría ventas.cancelar, pero el deny de la BD prevalece.
    expect(can(staff, membership, 'ventas.cancelar')).toBe(false);
    expect(can(staff, membership, 'reportes.ver')).toBe(true);
    expect(can(staff, membership, 'caja.operar')).toBe(true);
    expect(can(staff, membership, 'personal.editar')).toBe(false);
  });

  it('traducción de claves de permiso ida y vuelta', () => {
    expect(toUiPermission('sales.write')).toBe('ventas.crear');
    expect(toDbPermission('ventas.crear')).toBe('sales.write');
    expect(toUiPermission('desconocido.x')).toBe('desconocido.x');
  });
});

describe('errores de Supabase en español', () => {
  it('RLS, duplicados, red y sesión expirada', () => {
    expect(friendlySupabaseError('new row violates row-level security policy'))
      .toMatch(/Sin permiso/);
    expect(friendlySupabaseError('duplicate key value violates unique constraint'))
      .toMatch(/Ya existe/);
    expect(friendlySupabaseError('Failed to fetch')).toMatch(/conexión/);
    expect(friendlySupabaseError('JWT expired')).toMatch(/sesión expiró/);
    // Los errores claros de las RPC se conservan tal cual.
    expect(friendlySupabaseError('Abre la caja de esta sucursal antes de cobrar en efectivo.'))
      .toBe('Abre la caja de esta sucursal antes de cobrar en efectivo.');
  });
});
