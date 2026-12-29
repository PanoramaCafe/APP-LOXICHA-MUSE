// Datos de DEMOSTRACIÓN, claramente etiquetados y borrables (Configuración → datos demo).
// No son datos reales de Panorama Café ni de ningún negocio.
import type { DB, ProductChoiceGroup } from '../domain/types';
import { MODULES } from '../domain/catalog';

const T1 = 'tenant-panorama-demo';
const T2 = 'tenant-papeleria-demo';
const ago = (days: number, h = 12): string => {
  const d = new Date(); d.setDate(d.getDate() - days); d.setHours(h, 0, 0, 0); return d.toISOString();
};

const DEMO_SALSAS = [
  'natural', 'BBQ original', 'BBQ miel', 'BBQ chipotle', 'BBQ picante',
  'Buffalo clásica', 'Buffalo red', 'BBQ habanero', 'Valentina clásica',
  'salsa brava', 'mango habanero dulce', 'extrapicante',
  'tamarindo habanero', 'mango habanero infierno', 'habanero',
];
const demoGroup = (
  tenantId: string, productId: string, groupId: string,
  patch: Partial<ProductChoiceGroup>,
  options: { name: string; price?: number }[],
): ProductChoiceGroup => ({
  id: groupId, tenantId, productId, name: 'Elige tu opción',
  kitchenLabel: '', required: true, minSelections: 1, maxSelections: 1,
  variantMax: {}, active: true, sortOrder: 0, ...patch,
  options: options.map((option, i) => ({
    id: `${groupId}-op-${i}`, tenantId, productId, groupId,
    name: option.name, price: option.price ?? 0,
    available: true, active: true, sortOrder: i,
  })),
});

export function seedDB(): DB {
  const db: DB = {
    tenants: [
      { id: T1, name: 'Panorama Café (demo)', sector: 'Cafetería', municipality: 'San Agustín Loxicha', state: 'Oaxaca',
        currency: 'MXN', timezone: 'America/Mexico_City', taxRate: 0, demo: true, planId: 'negocio',
        schedule: 'Lun–Dom 8:00–20:00', phone: '',
        isPublic: true, isOpen: true, acceptsPublicRequests: true,
        publicPaymentMethods: ['efectivo', 'tarjeta', 'transferencia'],
        offersDelivery: true, deliveryFee: 25, deliveryMinimum: 80,
        deliveryZones: 'San Agustín Loxicha centro (demo)',
        offersPickup: true, offersDineIn: true, prepTimeMinutes: 20,
        contactPhone: '9510000000', contactWhatsapp: '9510000000' },
      { id: T2, name: 'Papelería La Esquina (demo)', sector: 'Papelería', municipality: 'San Agustín Loxicha', state: 'Oaxaca',
        currency: 'MXN', timezone: 'America/Mexico_City', taxRate: 0.16, demo: true, planId: 'basico',
        schedule: 'Lun–Sáb 9:00–19:00', phone: '',
        acceptsPublicRequests: false, publicPaymentMethods: ['efectivo'],
        offersDelivery: false, deliveryFee: 0, deliveryMinimum: 0,
        deliveryZones: '', offersPickup: true, offersDineIn: false,
        prepTimeMinutes: null, contactPhone: '', contactWhatsapp: '' },
    ],
    branches: [
      { id: 'br-1', tenantId: T1, name: 'Matriz', address: 'Centro (demo)', active: true },
      { id: 'br-2', tenantId: T2, name: 'Matriz', address: 'Centro (demo)', active: true },
    ],
    users: [
      { id: 'u-owner', name: 'Propietaria demo', email: 'owner@demo.local', isSuperAdmin: false, active: true },
      { id: 'u-admin', name: 'Administrador demo', email: 'admin@demo.local', isSuperAdmin: false, active: true },
      { id: 'u-staff', name: 'Personal demo', email: 'staff@demo.local', isSuperAdmin: false, active: true },
      { id: 'u-super', name: 'Superadmin plataforma (demo)', email: 'super@demo.local', isSuperAdmin: true, active: true },
    ],
    memberships: [
      { id: 'm-1', userId: 'u-owner', tenantId: T1, role: 'owner', profiles: [], grants: [], denies: [], active: true },
      { id: 'm-2', userId: 'u-admin', tenantId: T1, role: 'admin', profiles: ['reportes'], grants: [], denies: [], active: true },
      { id: 'm-3', userId: 'u-staff', tenantId: T1, role: 'staff', profiles: ['cajero', 'cocina'], grants: [], denies: ['ventas.cancelar'], active: true },
      { id: 'm-4', userId: 'u-owner', tenantId: T2, role: 'owner', profiles: [], grants: [], denies: [], active: true },
    ],
    categories: [
      { id: 'cat-bebidas', tenantId: T1, name: 'Bebidas', active: true },
      { id: 'cat-alimentos', tenantId: T1, name: 'Alimentos', active: true },
      { id: 'cat-papel', tenantId: T2, name: 'Papelería', active: true },
    ],
    products: [
      { id: 'p-cafe', tenantId: T1, categoryId: 'cat-bebidas', name: 'Café americano (demo)', featured: true, description: 'Taza 355 ml', kind: 'producto', sku: 'CAF-001', price: 45, cost: 14, stock: 40, minStock: 10, unit: 'pza', available: true, active: true, variants: [], extras: [] },
      { id: 'p-capuchino', tenantId: T1, categoryId: 'cat-bebidas', name: 'Capuchino (demo)', description: 'Taza 355 ml', kind: 'producto', sku: 'CAF-002', price: 60, cost: 20, stock: 25, minStock: 8, unit: 'pza', available: true, active: true, variants: [], extras: [] },
      { id: 'p-pan', tenantId: T1, categoryId: 'cat-alimentos', name: 'Pan dulce (demo)', description: 'Pieza del día', kind: 'producto', sku: 'ALI-001', price: 25, cost: 10, stock: 6, minStock: 10, unit: 'pza', available: true, active: true, variants: [], extras: [] },
      { id: 'p-tlayuda', tenantId: T1, categoryId: 'cat-alimentos', name: 'Tlayuda (demo)', featured: true, description: 'Preparada al momento', kind: 'producto', sku: 'ALI-002', price: 95, cost: 38, stock: 15, minStock: 5, unit: 'pza', available: true, active: true, variants: [], extras: [] },
      { id: 'p-alitas', tenantId: T1, categoryId: 'cat-alimentos', name: 'Alitas (demo)', featured: true, description: '5 piezas llevan 1 salsa; 7 y 10 piezas, hasta 2 (demo)', kind: 'producto', sku: 'ALI-003', price: 100, cost: 45, stock: 20, minStock: 5, unit: 'orden', available: true, active: true, variants: [
        { id: 'v-alitas-5', tenantId: T1, productId: 'p-alitas', name: '5 piezas', price: 100, available: true, active: true, sortOrder: 0 },
        { id: 'v-alitas-7', tenantId: T1, productId: 'p-alitas', name: '7 piezas', price: 125, available: true, active: true, sortOrder: 1 },
        { id: 'v-alitas-10', tenantId: T1, productId: 'p-alitas', name: '10 piezas', price: 175, available: true, active: true, sortOrder: 2 },
      ], extras: [], choiceGroups: [demoGroup(T1, 'p-alitas', 'g-alitas-salsas', {
        name: 'Elige tu salsa', kitchenLabel: 'Salsas',
        minSelections: 1, maxSelections: 2,
        variantMax: { 'v-alitas-5': 1, 'v-alitas-7': 2, 'v-alitas-10': 2 },
      }, DEMO_SALSAS.map((name) => ({ name })))] },
      { id: 'p-malteadas', tenantId: T1, categoryId: 'cat-bebidas', name: 'Malteadas (demo)', description: 'Elaboradas con helado. Elige tu sabor.', kind: 'producto', sku: 'BEB-003', price: 40, cost: 16, stock: 30, minStock: 5, unit: 'pieza', available: true, active: true, variants: [], extras: [], choiceGroups: [demoGroup(T1, 'p-malteadas', 'g-malteadas-sabor', {
        name: 'Elige tu sabor', minSelections: 1, maxSelections: 1,
      }, [
        { name: 'fresa' }, { name: 'vainilla' }, { name: 'galleta' },
        { name: 'napolitano' }, { name: 'chocolate' },
        { name: 'Gansito', price: 15 }, { name: 'Ferrero', price: 15 },
      ])] },
      { id: 'p-tortas', tenantId: T1, categoryId: 'cat-alimentos', name: 'Tortas (demo)', description: 'Del fogón. Grupo de ejemplo: elige opción y extras.', kind: 'producto', sku: 'ALI-004', price: 40, cost: 18, stock: 30, minStock: 5, unit: 'pieza', available: true, active: true, variants: [
        { id: 'v-torta-jamon', tenantId: T1, productId: 'p-tortas', name: 'jamón', price: 40, available: true, active: true, sortOrder: 0 },
        { id: 'v-torta-jamon-quesillo', tenantId: T1, productId: 'p-tortas', name: 'jamón con quesillo', price: 45, available: true, active: true, sortOrder: 1 },
        { id: 'v-torta-quesillo', tenantId: T1, productId: 'p-tortas', name: 'quesillo', price: 50, available: true, active: true, sortOrder: 2 },
        { id: 'v-torta-chorizo', tenantId: T1, productId: 'p-tortas', name: 'chorizo', price: 50, available: true, active: true, sortOrder: 3 },
        { id: 'v-torta-choriqueso', tenantId: T1, productId: 'p-tortas', name: 'choriqueso', price: 55, available: true, active: true, sortOrder: 4 },
        { id: 'v-torta-tasajo', tenantId: T1, productId: 'p-tortas', name: 'tasajo', price: 50, available: true, active: true, sortOrder: 5 },
        { id: 'v-torta-tasajo-quesillo', tenantId: T1, productId: 'p-tortas', name: 'tasajo con quesillo', price: 55, available: true, active: true, sortOrder: 6 },
      ], extras: [
        { id: 'x-torta-chorizo', tenantId: T1, productId: 'p-tortas', name: 'chorizo extra', price: 15, available: true, active: true, sortOrder: 0 },
        { id: 'x-torta-queso', tenantId: T1, productId: 'p-tortas', name: 'queso extra', price: 10, available: true, active: true, sortOrder: 1 },
      ] },
      { id: 'p-internet', tenantId: T1, categoryId: 'cat-alimentos', name: 'Renta de mesa con internet 1 h (demo)', description: 'Servicio', kind: 'servicio', sku: 'SER-001', price: 30, cost: 0, stock: 0, minStock: 0, unit: 'h', available: true, active: true, variants: [], extras: [] },
      { id: 'p-cuaderno', tenantId: T2, categoryId: 'cat-papel', name: 'Cuaderno cosido 100 hojas (demo)', description: '', kind: 'producto', sku: 'PAP-001', price: 38, cost: 22, stock: 60, minStock: 12, unit: 'pza', available: true, active: true, variants: [{ id: 'v-cuaderno-rayas', tenantId: T2, productId: 'p-cuaderno', name: 'Rayas', price: 38, available: true, active: true, sortOrder: 0 }, { id: 'v-cuaderno-cuadro', tenantId: T2, productId: 'p-cuaderno', name: 'Cuadro', price: 38, available: true, active: true, sortOrder: 1 }], extras: [] },
    ],
    customers: [
      { id: 'c-1', tenantId: T1, name: 'Cliente frecuente (demo)', phone: '', email: '', notes: '', segment: 'frecuente', active: true },
    ],
    suppliers: [
      { id: 's-1', tenantId: T1, name: 'Café de la región (demo)', contact: '', phone: '', email: '', terms: 'Contado', products: 'Café en grano', active: true },
    ],
    movements: [], sales: [], cashSessions: [], cashMovements: [],
    operations: [
      { id: 'op-1', tenantId: T1, branchId: 'br-1', type: 'pedido', channel: 'mesa', tableLabel: 'Mesa 3',
        customerName: 'Cliente (demo)', items: [{ productId: 'p-cafe', name: 'Café americano (demo)', quantity: 2, unitPrice: 45 }],
        total: 90, status: 'confirmada', paymentStatus: 'pendiente', notes: 'Sin azúcar',
        history: [{ status: 'solicitada', at: ago(0, 11), userId: 'u-staff' }, { status: 'confirmada', at: ago(0, 11), userId: 'u-staff' }],
        createdAt: ago(0, 11), folio: 'P-0001' },
      { id: 'op-2', tenantId: T1, branchId: 'br-1', type: 'pedido', channel: 'marketplace', tableLabel: 'Marketplace',
        customerName: 'Cliente marketplace (demo)', customerPhone: '9510000000', requestedPaymentMethod: 'transferencia',
        fulfillmentType: 'domicilio',
        deliveryAddress: 'Calle de ejemplo 123, Centro (demo)',
        deliveryReferences: 'Frente a la cancha (demo)',
        subtotal: 120, deliveryFee: 25,
        items: [{ productId: 'p-tortas', name: 'Tortas (demo)', quantity: 1, unitPrice: 70, variantId: 'v-torta-tasajo-quesillo', variantName: 'tasajo con quesillo', extras: [{ id: 'x-torta-chorizo', name: 'chorizo extra', price: 15 }], note: 'Sin cebolla (demo)' },
          { productId: 'p-pan', name: 'Pan dulce (demo)', quantity: 2, unitPrice: 25 }],
        total: 145, status: 'solicitada', paymentStatus: 'pendiente', notes: '',
        history: [{ status: 'solicitada', at: ago(0, 12), userId: '' }],
        createdAt: ago(0, 12), folio: 'M-0001' },
    ],
    tenantModules: [
      ...MODULES.map((m) => ({ tenantId: T1, moduleKey: m.key, contracted: true,
        activated: ['dashboard', 'productos', 'inventario', 'ventas', 'clientes', 'proveedores', 'caja', 'reportes', 'personal', 'gastronomia'].includes(m.key) })),
      ...MODULES.map((m) => ({ tenantId: T2, moduleKey: m.key, contracted: false,
        activated: ['dashboard', 'productos', 'ventas', 'clientes', 'caja'].includes(m.key) })),
    ],
    audit: [],
    loyaltyCards: [
      { id: 'lc-1', tenantId: T1, customerId: 'c-1', stamps: 4, goal: 10, rewardsRedeemed: 0, active: true },
    ],
  };
  // Ventas demo de días anteriores para dashboard/reportes (etiquetadas demo en el tenant).
  db.sales.push(
    { id: 'sale-demo-1', tenantId: T1, branchId: 'br-1', items: [{ productId: 'p-cafe', name: 'Café americano (demo)', quantity: 3, unitPrice: 45 }],
      subtotal: 135, discount: 0, tax: 0, total: 135, paymentMethod: 'efectivo', status: 'confirmada', userId: 'u-staff', createdAt: ago(1), folio: 'V-0001' },
    { id: 'sale-demo-2', tenantId: T1, branchId: 'br-1', items: [{ productId: 'p-tlayuda', name: 'Tlayuda (demo)', quantity: 2, unitPrice: 95 }],
      subtotal: 190, discount: 10, tax: 0, total: 180, paymentMethod: 'tarjeta', status: 'confirmada', userId: 'u-staff', createdAt: ago(0, 10), folio: 'V-0002' },
  );
  return db;
}
