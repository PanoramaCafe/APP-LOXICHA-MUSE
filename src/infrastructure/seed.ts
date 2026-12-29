// Datos de DEMOSTRACIÓN, claramente etiquetados y borrables (Configuración → datos demo).
// No son datos reales de Panorama Café ni de ningún negocio.
import type { DB, ProductChoiceGroup } from '../domain/types';
import { MODULES } from '../domain/catalog';

const T1 = 'tenant-panorama-demo';
const T2 = 'tenant-papeleria-demo';
const T3 = 'tenant-barberia-demo';
const ago = (days: number, h = 12): string => {
  const d = new Date(); d.setDate(d.getDate() - days); d.setHours(h, 0, 0, 0); return d.toISOString();
};
/** Fecha demo futura a hora fija (citas de ejemplo siempre por venir). */
const inDays = (days: number, h: number, min = 0): string => {
  const d = new Date(); d.setDate(d.getDate() + days);
  d.setHours(h, min, 0, 0); return d.toISOString();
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
      // Bloque E: barbería de DEMOSTRACIÓN con agenda (servicios,
      // profesionales y citas de ejemplo; nada es un negocio real).
      { id: T3, name: 'Barbería Ejemplo (demo)', sector: 'barberia',
        municipality: 'San Agustín Loxicha', state: 'Oaxaca',
        currency: 'MXN', timezone: 'America/Mexico_City', taxRate: 0,
        demo: true, planId: 'negocio',
        schedule: 'Lun–Sáb 9:00–19:00 (demo)', phone: '',
        isPublic: true, isOpen: true, acceptsPublicRequests: false,
        publicPaymentMethods: ['efectivo', 'tarjeta', 'transferencia'],
        offersDelivery: false, deliveryFee: 0, deliveryMinimum: 0,
        deliveryZones: '', offersPickup: false, offersDineIn: false,
        prepTimeMinutes: null,
        contactPhone: '9510000000', contactWhatsapp: '9510000000' },
    ],
    branches: [
      { id: 'br-1', tenantId: T1, name: 'Matriz', address: 'Centro (demo)', active: true },
      { id: 'br-2', tenantId: T2, name: 'Matriz', address: 'Centro (demo)', active: true },
      { id: 'br-3', tenantId: T3, name: 'Matriz', address: 'Centro (demo)', active: true },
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
      { id: 'm-5', userId: 'u-owner', tenantId: T3, role: 'owner', profiles: [], grants: [], denies: [], active: true },
      { id: 'm-6', userId: 'u-staff', tenantId: T3, role: 'staff', profiles: ['recepcion'], grants: [], denies: [], active: true },
    ],
    categories: [
      { id: 'cat-bebidas', tenantId: T1, name: 'Bebidas', active: true },
      { id: 'cat-alimentos', tenantId: T1, name: 'Alimentos', active: true },
      { id: 'cat-papel', tenantId: T2, name: 'Papelería', active: true },
    ],
    products: [
      { id: 'p-cafe', tenantId: T1, categoryId: 'cat-bebidas', name: 'Café americano (demo)', featured: true, description: 'Taza 355 ml', kind: 'producto', sku: 'CAF-001', price: 45, cost: 14, stock: 0, minStock: 0, unit: 'pza', available: true, active: true, trackInventory: false, variants: [], extras: [] },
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
      { id: 'p-cafe-grano', tenantId: T1, categoryId: '', name: 'Café en grano (insumo demo)', description: 'Insumo no vendible de ejemplo', kind: 'producto', sku: 'INS-001', price: 0, cost: 180, stock: 8, minStock: 2, unit: 'kg', available: false, active: true, isSupply: true, variants: [], extras: [] },
      { id: 'p-leche', tenantId: T1, categoryId: '', name: 'Leche (insumo demo)', description: 'Insumo no vendible de ejemplo', kind: 'producto', sku: 'INS-002', price: 0, cost: 28, stock: 12, minStock: 3, unit: 'L', available: false, active: true, isSupply: true, variants: [], extras: [] },
      { id: 'p-azucar', tenantId: T1, categoryId: '', name: 'Azúcar (insumo demo)', description: 'Insumo no vendible de ejemplo', kind: 'producto', sku: 'INS-003', price: 0, cost: 24, stock: 5, minStock: 1, unit: 'kg', available: false, active: true, isSupply: true, variants: [], extras: [] },
      { id: 'p-pollo', tenantId: T1, categoryId: '', name: 'Pollo para alitas (insumo demo)', description: 'Insumo no vendible de ejemplo', kind: 'producto', sku: 'INS-004', price: 0, cost: 95, stock: 10, minStock: 2, unit: 'kg', available: false, active: true, isSupply: true, variants: [], extras: [] },
      { id: 'p-chorizo', tenantId: T1, categoryId: '', name: 'Chorizo (insumo demo)', description: 'Insumo no vendible de ejemplo', kind: 'producto', sku: 'INS-005', price: 0, cost: 140, stock: 3, minStock: 1, unit: 'kg', available: false, active: true, isSupply: true, variants: [], extras: [] },
      { id: 'p-internet', tenantId: T1, categoryId: 'cat-alimentos', name: 'Renta de mesa con internet 1 h (demo)', description: 'Servicio', kind: 'servicio', sku: 'SER-001', price: 30, cost: 0, stock: 0, minStock: 0, unit: 'h', available: true, active: true, variants: [], extras: [] },
      { id: 'p-cuaderno', tenantId: T2, categoryId: 'cat-papel', name: 'Cuaderno cosido 100 hojas (demo)', description: '', kind: 'producto', sku: 'PAP-001', price: 38, cost: 22, stock: 60, minStock: 12, unit: 'pza', available: true, active: true, variants: [{ id: 'v-cuaderno-rayas', tenantId: T2, productId: 'p-cuaderno', name: 'Rayas', price: 38, available: true, active: true, sortOrder: 0 }, { id: 'v-cuaderno-cuadro', tenantId: T2, productId: 'p-cuaderno', name: 'Cuadro', price: 38, available: true, active: true, sortOrder: 1 }], extras: [] },
    ],
    customers: [
      { id: 'c-1', tenantId: T1, name: 'Cliente frecuente (demo)', phone: '', email: '', notes: '', segment: 'frecuente', active: true },
      { id: 'c-barberia-1', tenantId: T3, name: 'Cliente de ejemplo (demo)', phone: '9510000001', email: '', notes: '', segment: 'nuevo', active: true },
    ],
    suppliers: [
      { id: 's-1', tenantId: T1, name: 'Café de la región (demo)', contact: '', phone: '', email: '', terms: 'Contado', products: 'Café en grano', active: true },
      { id: 's-2', tenantId: T1, name: 'Abarrotes del centro (demo)', contact: '', phone: '', email: '', terms: 'Crédito 15 días (demo)', products: 'Insumos (demo)', active: true },
    ],
    movements: [], sales: [], cashSessions: [], cashMovements: [],
    operations: [
      { id: 'op-1', tenantId: T1, branchId: 'br-1', type: 'pedido', channel: 'mesa', tableLabel: 'Mesa 3', tableId: 'mesa-demo-3',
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
      // Citas demo de la barbería (motor de operaciones, tipo cita).
      { id: 'op-cita-demo-1', tenantId: T3, branchId: 'br-3', type: 'cita',
        channel: 'agenda_en_linea', tableLabel: 'Agenda',
        customerId: 'c-barberia-1',
        customerName: 'Cliente de ejemplo (demo)',
        customerPhone: '9510000001', requestedPaymentMethod: 'efectivo',
        items: [{ productId: '', name: 'Corte de cabello (demo)',
          quantity: 1, unitPrice: 120 }],
        total: 120, status: 'solicitada', paymentStatus: 'pendiente',
        notes: '',
        history: [{ status: 'solicitada', at: ago(0, 9), userId: '' }],
        createdAt: ago(0, 9), folio: 'CITA-000001' },
      { id: 'op-cita-demo-2', tenantId: T3, branchId: 'br-3', type: 'cita',
        channel: 'agenda_manual', tableLabel: 'Agenda',
        customerName: 'Cliente por teléfono (demo)',
        customerPhone: '9510000002', requestedPaymentMethod: 'tarjeta',
        items: [{ productId: '', name: 'Corte + barba (demo)',
          quantity: 1, unitPrice: 180 }],
        total: 180, status: 'confirmada', paymentStatus: 'pendiente',
        notes: '',
        history: [{ status: 'confirmada', at: ago(0, 10), userId: 'u-owner' }],
        createdAt: ago(0, 10), folio: 'CITA-000002',
        acknowledgedAt: ago(0, 10), acknowledgedBy: 'u-owner' },
    ],
    tenantModules: [
      ...MODULES.map((m) => ({ tenantId: T1, moduleKey: m.key, contracted: true,
        activated: ['dashboard', 'productos', 'inventario', 'ventas', 'clientes', 'proveedores', 'compras', 'gastos', 'caja', 'reportes', 'personal', 'gastronomia'].includes(m.key) })),
      ...MODULES.map((m) => ({ tenantId: T2, moduleKey: m.key, contracted: false,
        activated: ['dashboard', 'productos', 'ventas', 'clientes', 'caja', 'compras', 'gastos'].includes(m.key) })),
      ...MODULES.map((m) => ({ tenantId: T3, moduleKey: m.key, contracted: true,
        activated: ['dashboard', 'agenda', 'clientes', 'caja', 'ventas',
          'reportes', 'personal', 'gastos'].includes(m.key) })),
    ],
    audit: [],
    // Bloque C (demo etiquetada): compra pagada, compra a crédito con
    // abono, gastos y plantilla recurrente de ejemplo.
    payments: [],
    purchases: [
      { id: 'pur-demo-1', tenantId: T1, branchId: 'br-1', supplierId: 's-1', folio: 'C-000001', purchaseDate: ago(6).slice(0, 10), paymentMethod: 'transferencia', status: 'registrada', total: 1440, amountPaid: 1440, invoiceRef: '', notes: 'Ejemplo demo', userId: 'u-owner', createdAt: ago(6) },
      { id: 'pur-demo-2', tenantId: T1, branchId: 'br-1', supplierId: 's-2', folio: 'C-000002', purchaseDate: ago(3).slice(0, 10), paymentMethod: 'credito', status: 'registrada', total: 600, amountPaid: 200, dueDate: ago(-12).slice(0, 10), invoiceRef: '', notes: 'Ejemplo demo a crédito', userId: 'u-owner', createdAt: ago(3) },
    ],
    purchaseItems: [
      { id: 'puri-demo-1', tenantId: T1, purchaseId: 'pur-demo-1', productId: 'p-cafe-grano', productName: 'Café en grano (insumo demo)', unit: 'kg', isSupply: true, quantity: 8, unitCost: 180, lineTotal: 1440 },
      { id: 'puri-demo-2', tenantId: T1, purchaseId: 'pur-demo-2', productId: 'p-pan', productName: 'Pan dulce (demo)', unit: 'pza', isSupply: false, quantity: 60, unitCost: 10, lineTotal: 600 },
    ],
    purchasePayments: [
      { id: 'purp-demo-1', tenantId: T1, purchaseId: 'pur-demo-2', amount: 200, method: 'transferencia', paidOn: ago(1).slice(0, 10), notes: 'Abono demo', status: 'registrado', userId: 'u-owner', createdAt: ago(1) },
    ],
    expenseCategories: ['Renta', 'Luz', 'Agua', 'Gas', 'Nómina', 'Transporte', 'Mantenimiento', 'Otros']
      .map((name, i) => ({ id: `expcat-demo-${i}`, tenantId: T1, name, sortOrder: i, active: true })),
    expenses: [
      { id: 'exp-demo-1', tenantId: T1, branchId: 'br-1', categoryId: 'expcat-demo-3', categoryName: 'Gas', concept: 'Tanque (demo)', amount: 450, expenseDate: ago(2).slice(0, 10), paymentMethod: 'transferencia', notes: 'Ejemplo demo', status: 'registrado', userId: 'u-owner', createdAt: ago(2) },
      { id: 'exp-demo-2', tenantId: T1, branchId: 'br-1', categoryId: 'expcat-demo-1', categoryName: 'Luz', concept: 'Recibo (demo)', amount: 380, expenseDate: ago(5).slice(0, 10), paymentMethod: 'transferencia', notes: 'Ejemplo demo', status: 'registrado', userId: 'u-owner', createdAt: ago(5) },
    ],
    recurringExpenses: [
      { id: 'recexp-demo-1', tenantId: T1, branchId: 'br-1', categoryId: 'expcat-demo-0', categoryName: 'Renta', concept: 'Renta del local (demo)', amount: 3500, paymentMethod: 'transferencia', dayOfMonth: 1, notes: 'Ejemplo demo', active: true },
    ],
    // Bloque D (demo etiquetada): receta del café, alitas con factor por
    // tamaño, extra con ingrediente y mesas del salón de ejemplo.
    recipeIngredients: [
      { id: 'rec-demo-1', tenantId: T1, productId: 'p-cafe', ingredientProductId: 'p-cafe-grano', quantity: 18, unit: 'g', sortOrder: 0 },
      { id: 'rec-demo-2', tenantId: T1, productId: 'p-cafe', ingredientProductId: 'p-azucar', quantity: 10, unit: 'g', sortOrder: 1 },
      { id: 'rec-demo-3', tenantId: T1, productId: 'p-capuchino', ingredientProductId: 'p-cafe-grano', quantity: 18, unit: 'g', sortOrder: 0 },
      { id: 'rec-demo-4', tenantId: T1, productId: 'p-capuchino', ingredientProductId: 'p-leche', quantity: 150, unit: 'ml', sortOrder: 1 },
      { id: 'rec-demo-5', tenantId: T1, productId: 'p-alitas', ingredientProductId: 'p-pollo', quantity: 400, unit: 'g', sortOrder: 0 },
      { id: 'rec-demo-6', tenantId: T1, productId: 'p-tortas', extraId: 'x-torta-chorizo', ingredientProductId: 'p-chorizo', quantity: 30, unit: 'g', sortOrder: 0 },
    ],
    variantRecipeFactors: [
      { id: 'factor-demo-7', tenantId: T1, productId: 'p-alitas', variantId: 'v-alitas-7', factor: 1.4 },
      { id: 'factor-demo-10', tenantId: T1, productId: 'p-alitas', variantId: 'v-alitas-10', factor: 2 },
    ],
    recipeConsumptions: [],
    restaurantTables: [1, 2, 3, 4, 5, 6].map((n) => ({
      id: `mesa-demo-${n}`, tenantId: T1, branchId: 'br-1',
      name: `Mesa ${n}`, capacity: n <= 2 ? 2 : 4, active: true,
      sortOrder: n,
    })),
    // Bloque E (demo etiquetada): agenda de la barbería de ejemplo.
    appointmentServices: [
      { id: 'svc-demo-corte', tenantId: T3, name: 'Corte de cabello (demo)',
        description: 'Corte clásico o degradado (ejemplo).',
        durationMinutes: 30, price: 120, available: true, active: true,
        sortOrder: 0 },
      { id: 'svc-demo-barba', tenantId: T3, name: 'Arreglo de barba (demo)',
        description: 'Perfilado y arreglo (ejemplo).',
        durationMinutes: 20, price: 80, available: true, active: true,
        sortOrder: 1 },
      { id: 'svc-demo-combo', tenantId: T3, name: 'Corte + barba (demo)',
        description: 'Servicio completo (ejemplo).',
        durationMinutes: 45, price: 180, available: true, active: true,
        sortOrder: 2 },
      { id: 'svc-demo-plantilla', tenantId: T3,
        name: 'Corte infantil (ejemplo sin precio)',
        description: 'Servicio de plantilla: pon tu precio y actívalo.',
        durationMinutes: 30, price: 0, available: false, active: true,
        sortOrder: 3 },
    ],
    professionals: [
      { id: 'pro-demo-1', tenantId: T3, branchId: 'br-3',
        name: 'Profesional de ejemplo 1 (demo)',
        serviceIds: ['svc-demo-corte', 'svc-demo-barba', 'svc-demo-combo'],
        active: true, sortOrder: 0 },
      { id: 'pro-demo-2', tenantId: T3, branchId: 'br-3',
        name: 'Profesional de ejemplo 2 (demo)',
        serviceIds: ['svc-demo-corte', 'svc-demo-combo'],
        active: true, sortOrder: 1 },
    ],
    professionalSchedules: [1, 2, 3, 4, 5, 6].flatMap((weekday) => [
      { id: `sch-demo-1-${weekday}`, tenantId: T3,
        professionalId: 'pro-demo-1', weekday,
        startTime: '09:00', endTime: '14:00' },
      { id: `sch-demo-1b-${weekday}`, tenantId: T3,
        professionalId: 'pro-demo-1', weekday,
        startTime: '16:00', endTime: '19:00' },
      { id: `sch-demo-2-${weekday}`, tenantId: T3,
        professionalId: 'pro-demo-2', weekday,
        startTime: '10:00', endTime: '18:00' },
    ]),
    professionalBlocks: [
      { id: 'block-demo-1', tenantId: T3, professionalId: 'pro-demo-2',
        startsAt: inDays(3, 0), endsAt: inDays(4, 0),
        reason: 'Día no laborable (demo)' },
    ],
    agendaSettings: [
      { tenantId: T3, acceptsOnlineAppointments: true,
        minNoticeMinutes: 60, horizonDays: 30, cancelNoticeMinutes: 120 },
    ],
    appointments: [
      { id: 'cita-demo-1', tenantId: T3, branchId: 'br-3',
        operationId: 'op-cita-demo-1', serviceId: 'svc-demo-corte',
        serviceName: 'Corte de cabello (demo)', durationMinutes: 30,
        professionalId: 'pro-demo-1',
        professionalName: 'Profesional de ejemplo 1 (demo)',
        startsAt: inDays(1, 10), endsAt: inDays(1, 10, 30),
        customerNote: 'Nota administrativa de ejemplo (demo).',
        privateNote: '', channel: 'agenda_en_linea',
        createdAt: ago(0, 9) },
      { id: 'cita-demo-2', tenantId: T3, branchId: 'br-3',
        operationId: 'op-cita-demo-2', serviceId: 'svc-demo-combo',
        serviceName: 'Corte + barba (demo)', durationMinutes: 45,
        professionalId: 'pro-demo-2',
        professionalName: 'Profesional de ejemplo 2 (demo)',
        startsAt: inDays(0, 17), endsAt: inDays(0, 17, 45),
        customerNote: '', privateNote: 'Nota privada de ejemplo (demo).',
        channel: 'agenda_manual', createdAt: ago(0, 10) },
    ],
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
  db.payments = [
    { id: 'pay-demo-1', tenantId: T1, operationId: 'sale-demo-1', method: 'efectivo', amount: 135, status: 'completado', createdAt: ago(1) },
    { id: 'pay-demo-2', tenantId: T1, operationId: 'sale-demo-2', method: 'tarjeta', amount: 180, status: 'completado', createdAt: ago(0, 10) },
  ];
  return db;
}
