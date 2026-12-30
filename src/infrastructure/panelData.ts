// Selección de fuente de datos y mapeo Supabase → modelo del panel.
// Regla honesta: datos reales SOLO con Supabase configurado + sesión +
// membresía de la tienda y fuera de /demo. En cualquier otro caso, adaptador
// local etiquetado como demo. Nunca se mezclan ambas fuentes.
import type {
  CashMovement, DB, FulfillmentType, InventoryMovement, Operation,
  PublicPaymentMethod, Sale,
} from '../domain/types';
import type { StorePanelData } from './supabaseRepository';
import {
  normalizeOpeningHours, normalizeOpenOverride,
} from '../domain/openingHours';
import {
  normalizeExtraCapabilities, sectorProfile,
} from '../domain/sectorProfile';

export type PanelDataSource = 'supabase' | 'demo';

export function selectPanelDataSource(input: {
  supabaseConfigured: boolean;
  hasSession: boolean;
  hasMembership: boolean;
  forceDemo?: boolean;
}): PanelDataSource {
  if (input.forceDemo) return 'demo';
  return input.supabaseConfigured && input.hasSession && input.hasMembership
    ? 'supabase'
    : 'demo';
}

/** Permisos de la BD (inglés) → permisos de la UI de dominio (español). */
export const DB_TO_UI_PERMISSION: Record<string, string> = {
  'dashboard.read': 'dashboard.ver',
  'products.read': 'productos.ver',
  'products.write': 'productos.editar',
  'inventory.read': 'inventario.ver',
  'inventory.adjust': 'inventario.ajustar',
  'sales.read': 'ventas.ver',
  'sales.write': 'ventas.crear',
  'sales.cancel': 'ventas.cancelar',
  'customers.read': 'clientes.ver',
  'customers.write': 'clientes.editar',
  'suppliers.read': 'proveedores.ver',
  'suppliers.write': 'proveedores.editar',
  'cash.read': 'caja.ver',
  'cash.write': 'caja.operar',
  'reports.read': 'reportes.ver',
  'staff.read': 'personal.ver',
  'staff.write': 'personal.editar',
  'settings.write': 'configuracion.editar',
  'modules.write': 'modulos.editar',
  'purchases.read': 'compras.ver',
  'purchases.write': 'compras.editar',
  'purchases.cancel': 'compras.cancelar',
  'expenses.read': 'gastos.ver',
  'expenses.write': 'gastos.editar',
  'expenses.cancel': 'gastos.cancelar',
  'operations.read': 'operaciones.ver',
  'operations.write': 'operaciones.editar',
  'kitchen.read': 'cocina.ver',
  'plans.read': 'planes.ver',
  'agenda.read': 'agenda.ver',
  'agenda.write': 'agenda.editar',
  'agenda.config': 'agenda.configurar',
  'lodging.read': 'alojamiento.ver',
  'lodging.write': 'alojamiento.editar',
  'lodging.config': 'alojamiento.configurar',
  'events.read': 'eventos.ver',
  'events.write': 'eventos.editar',
  'events.config': 'eventos.configurar',
};
export const UI_TO_DB_PERMISSION: Record<string, string> = Object.fromEntries(
  Object.entries(DB_TO_UI_PERMISSION).map(([db, ui]) => [ui, db]),
);
export const toUiPermission = (dbKey: string): string =>
  DB_TO_UI_PERMISSION[dbKey] ?? dbKey;
export const toDbPermission = (uiKey: string): string =>
  UI_TO_DB_PERMISSION[uiKey] ?? uiKey;

// PostgREST devuelve numeric como string en algunos casos: normalizar.
const num = (v: unknown): number => {
  const n = typeof v === 'string' ? Number(v) : (v as number);
  return Number.isFinite(n) ? n : 0;
};

export interface RemoteIdentity {
  userId: string;
  userEmail: string;
  isPlatformAdmin: boolean;
}

/**
 * Convierte las filas reales de una tienda al modelo DB que ya usa el panel.
 * El stock mostrado es el de la sucursal activa; ventas = operaciones tipo
 * 'venta', pedidos = el resto del motor transversal.
 */
export function mapStorePanelToDb(
  data: StorePanelData,
  identity: RemoteIdentity,
  activeBranchId?: string,
): DB {
  const store = data.store;
  const branchId = activeBranchId
    ?? data.branches.find((b) => b.is_active)?.id
    ?? data.branches[0]?.id
    ?? '';
  const stockByProduct = new Map<string, number>();
  for (const row of data.inventory) {
    if (row.branch_id === branchId) {
      stockByProduct.set(row.product_id, num(row.quantity));
    }
  }
  const itemsByOperation = new Map<string, typeof data.operationItems>();
  for (const item of data.operationItems) {
    const list = itemsByOperation.get(item.operation_id) ?? [];
    list.push(item);
    itemsByOperation.set(item.operation_id, list);
  }
  const paymentByOperation = new Map<string, (typeof data.payments)[number]>();
  for (const payment of data.payments) {
    if (!paymentByOperation.has(payment.operation_id)) {
      paymentByOperation.set(payment.operation_id, payment);
    }
  }
  const tableName = new Map(data.restaurantTables.map((t) => [t.id, t.name]));
  const toItems = (operationId: string) =>
    (itemsByOperation.get(operationId) ?? []).map((i) => ({
      productId: i.product_id ?? '',
      name: i.product_name,
      quantity: num(i.quantity),
      unitPrice: num(i.unit_price),
      variantId: i.variant_id ?? undefined,
      variantName: i.variant_name ?? undefined,
      extras: Array.isArray(i.extras)
        ? i.extras.filter((e) => e && e.name)
          .map((e) => ({ id: e.id, name: e.name, price: num(e.price) }))
        : undefined,
      choices: Array.isArray(i.choices)
        ? i.choices.filter((c) => c && (c.options ?? []).length > 0)
          .map((c) => ({
            groupId: c.group_id, groupName: c.group_name,
            label: c.label || undefined,
            options: (c.options ?? []).filter((o) => o && o.name)
              .map((o) => ({ id: o.id, name: o.name, price: num(o.price) })),
          }))
        : undefined,
      note: i.notes || undefined,
    }));

  const sales: Sale[] = data.operations
    .filter((op) => op.operation_type === 'venta')
    .map((op) => ({
      id: op.id,
      tenantId: store.id,
      branchId: op.branch_id,
      customerId: op.customer_id ?? undefined,
      tableId: op.table_id ?? undefined,
      items: toItems(op.id),
      subtotal: num(op.subtotal),
      discount: num(op.discount),
      tax: num(op.tax),
      total: num(op.total),
      paymentMethod: (paymentByOperation.get(op.id)?.method
        ?? 'otro') as Sale['paymentMethod'],
      status: op.status === 'cancelada' ? 'cancelada' : 'confirmada',
      userId: op.created_by ?? '',
      createdAt: op.created_at,
      folio: op.folio ?? op.id.slice(0, 8),
    }));

  const operations: Operation[] = data.operations
    .filter((op) => op.operation_type !== 'venta')
    .map((op) => ({
      id: op.id,
      tenantId: store.id,
      branchId: op.branch_id,
      type: (['pedido', 'reservacion', 'cita', 'compra'].includes(op.operation_type)
        ? op.operation_type
        : 'pedido') as Operation['type'],
      channel: op.channel,
      customerName: op.customer_name ?? '',
      customerPhone: op.customer_phone ?? undefined,
      requestedPaymentMethod: (['efectivo', 'tarjeta', 'transferencia']
        .includes(op.requested_payment_method ?? '')
        ? op.requested_payment_method
        : undefined) as PublicPaymentMethod | undefined,
      fulfillmentType: (['domicilio', 'recoger', 'comer_dentro']
        .includes(op.fulfillment_type ?? '')
        ? op.fulfillment_type : undefined) as FulfillmentType | undefined,
      deliveryAddress: op.delivery_address ?? undefined,
      deliveryReferences: op.delivery_references ?? undefined,
      tableLabel: op.table_label ?? ((op.table_id && tableName.get(op.table_id))
        ?? (op.channel === 'mesa' ? 'Mesa'
          : op.channel === 'marketplace' ? 'Marketplace' : op.channel)),
      subtotal: num(op.subtotal),
      deliveryFee: num(op.delivery_fee),
      acknowledgedAt: op.acknowledged_at ?? undefined,
      acknowledgedBy: op.acknowledged_by ?? undefined,
      statusReason: op.status_reason || undefined,
      customerId: op.customer_id ?? undefined,
      tableId: op.table_id ?? undefined,
      items: toItems(op.id),
      total: num(op.total),
      status: op.status as Operation['status'],
      paymentStatus: op.payment_status as Operation['paymentStatus'],
      notes: op.notes ?? '',
      history: [{ status: op.status, at: op.created_at, userId: op.created_by ?? '' }],
      createdAt: op.created_at,
      folio: op.folio ?? op.id.slice(0, 8),
    }));

  const overridesFor = (userId: string, effect: 'grant' | 'deny') =>
    data.memberPermissions
      .filter((p) => p.user_id === userId && p.effect === effect)
      .map((p) => toUiPermission(p.permission_key));

  const memberUserIds = [...new Set(data.members.map((m) => m.user_id))];
  if (!memberUserIds.includes(identity.userId)) memberUserIds.push(identity.userId);

  return {
    tenants: [{
      id: store.id,
      name: store.name,
      sector: store.sector,
      municipality: store.municipality ?? '',
      state: store.state ?? '',
      currency: store.currency,
      timezone: store.timezone,
      taxRate: num(store.tax_rate),
      demo: false,
      planId: data.subscription?.plan_id ?? 'basico',
      schedule: store.schedule ?? '',
      phone: store.phone ?? '',
      publicDescription: store.public_description ?? '',
      locality: store.locality ?? '',
      isPublic: store.is_public ?? false,
      isOpen: store.is_open ?? false,
      acceptsPublicRequests: store.accepts_public_requests ?? false,
      publicPaymentMethods: (['efectivo', 'tarjeta', 'transferencia']
        .filter((m) => (store.public_payment_methods ?? ['efectivo'])
          .includes(m)) as PublicPaymentMethod[]),
      offersDelivery: store.offers_delivery ?? false,
      deliveryFee: num(store.delivery_fee),
      deliveryMinimum: num(store.delivery_minimum),
      deliveryZones: store.delivery_zones ?? '',
      // Sin columna: defecto de su giro (pick up solo comida/comercio).
      offersPickup: store.offers_pickup
        ?? sectorProfile(store.sector).defaults.offersPickup,
      // undefined = migración 024 sin aplicar (no se manda al guardar).
      extraCapabilities: store.extra_capabilities === undefined
        ? undefined
        : normalizeExtraCapabilities(store.extra_capabilities),
      offersDineIn: store.offers_dine_in ?? false,
      prepTimeMinutes: store.prep_time_minutes ?? null,
      contactPhone: store.contact_phone ?? '',
      contactWhatsapp: store.contact_whatsapp ?? '',
      coverImageUrl: store.cover_image_url ?? undefined,
      logoImageUrl: store.logo_image_url ?? undefined,
      recipeStockPolicy: store.recipe_stock_policy === 'bloquear'
        ? 'bloquear' : 'avisar',
      // Sin migración 022 las columnas no vienen: undefined = legado.
      openingHours: store.opening_hours === undefined
        ? undefined : normalizeOpeningHours(store.opening_hours),
      openOverride: store.open_override === undefined
        ? undefined : normalizeOpenOverride(store.open_override),
    }],
    branches: data.branches.map((b) => ({
      id: b.id, tenantId: store.id, name: b.name,
      address: b.address ?? '', active: b.is_active,
    })),
    // Nombre real desde user_profiles vía directorio (migración 009); el
    // correo de otros solo viene si la RPC lo permite (staff.write). Sin
    // directorio (migración sin aplicar) se conserva el identificador corto.
    users: memberUserIds.map((id) => {
      const directory = (data.memberDirectory ?? [])
        .find((d) => d.user_id === id);
      const displayName = directory?.display_name?.trim();
      return {
        id,
        name: displayName
          || (id === identity.userId
            ? (identity.userEmail || 'Mi usuario')
            : `Miembro ${id.slice(0, 8)}`),
        email: id === identity.userId
          ? identity.userEmail
          : (directory?.email ?? ''),
        isSuperAdmin: id === identity.userId && identity.isPlatformAdmin,
        active: true,
      };
    }),
    memberships: data.members.map((m) => ({
      id: m.id,
      userId: m.user_id,
      tenantId: store.id,
      role: m.role,
      profiles: m.profiles ?? [],
      grants: overridesFor(m.user_id, 'grant'),
      denies: overridesFor(m.user_id, 'deny'),
      active: m.is_active,
      branchId: m.branch_id ?? undefined,
    })),
    categories: data.categories.map((c) => ({
      id: c.id, tenantId: store.id, name: c.name, active: c.is_active,
      imageUrl: c.image_url ?? undefined,
    })),
    products: data.products.map((p) => ({
      id: p.id,
      tenantId: store.id,
      categoryId: p.category_id ?? '',
      name: p.name,
      description: p.description ?? '',
      kind: p.kind,
      sku: p.sku ?? '',
      price: num(p.price),
      cost: num(p.cost),
      stock: stockByProduct.get(p.id) ?? 0,
      minStock: num(p.min_stock),
      unit: p.unit,
      available: p.is_available,
      active: p.is_active,
      imageUrl: p.image_url ?? undefined,
      featured: p.is_featured === true,
      isSupply: p.is_supply === true,
      trackInventory: p.track_inventory !== false,
      // Precio final = base + delta guardado (la UI nunca ve el delta).
      variants: (data.productVariants ?? [])
        .filter((v) => v.product_id === p.id)
        .map((v) => ({
          id: v.id, tenantId: store.id, productId: p.id, name: v.name,
          price: Math.round((num(p.price) + num(v.price_delta)) * 100) / 100,
          available: v.is_available ?? true, active: v.is_active,
          sortOrder: v.sort_order ?? 0,
        }))
        .sort((a, b) => a.sortOrder - b.sortOrder
          || a.name.localeCompare(b.name, 'es')),
      extras: (data.productExtras ?? [])
        .filter((e) => e.product_id === p.id)
        .map((e) => ({
          id: e.id, tenantId: store.id, productId: p.id, name: e.name,
          price: num(e.price),
          available: e.is_available ?? true, active: e.is_active,
          sortOrder: e.sort_order ?? 0,
        }))
        .sort((a, b) => a.sortOrder - b.sortOrder
          || a.name.localeCompare(b.name, 'es')),
      choiceGroups: (data.productChoiceGroups ?? [])
        .filter((g) => g.product_id === p.id)
        .map((g) => ({
          id: g.id, tenantId: store.id, productId: p.id, name: g.name,
          kitchenLabel: g.kitchen_label ?? '',
          required: g.is_required === true,
          minSelections: num(g.min_selections),
          maxSelections: num(g.max_selections),
          variantMax: Object.fromEntries(
            (data.productChoiceVariantLimits ?? [])
              .filter((l) => l.group_id === g.id)
              .map((l) => [l.variant_id, num(l.max_selections)])),
          options: (data.productChoiceOptions ?? [])
            .filter((o) => o.group_id === g.id)
            .map((o) => ({
              id: o.id, tenantId: store.id, productId: p.id, groupId: g.id,
              name: o.name, price: num(o.price),
              available: o.is_available ?? true, active: o.is_active,
              sortOrder: o.sort_order ?? 0,
            }))
            .sort((a, b) => a.sortOrder - b.sortOrder
              || a.name.localeCompare(b.name, 'es')),
          active: g.is_active, sortOrder: g.sort_order ?? 0,
        }))
        .sort((a, b) => a.sortOrder - b.sortOrder
          || a.name.localeCompare(b.name, 'es')),
    })),
    customers: data.customers.map((c) => ({
      id: c.id, tenantId: store.id, name: c.name, phone: c.phone ?? '',
      email: c.email ?? '', notes: c.notes ?? '', segment: c.segment ?? '',
      active: c.is_active,
    })),
    suppliers: data.suppliers.map((s) => ({
      id: s.id, tenantId: store.id, name: s.name,
      contact: s.contact_name ?? '', phone: s.phone ?? '',
      email: s.email ?? '', terms: s.terms ?? '',
      products: s.products_summary ?? '', active: s.is_active,
    })),
    movements: data.inventoryMovements.map((m): InventoryMovement => ({
      id: m.id,
      tenantId: store.id,
      productId: m.product_id,
      type: m.movement_type as InventoryMovement['type'],
      quantity: num(m.quantity_delta),
      stockAfter: num(m.stock_after),
      reason: m.reason ?? '',
      userId: m.created_by ?? '',
      createdAt: m.created_at,
      branchId: m.branch_id,
      purchaseId: m.purchase_id ?? undefined,
      unitCost: m.unit_cost === null || m.unit_cost === undefined
        ? undefined : num(m.unit_cost),
      operationId: m.operation_id ?? undefined,
      consumptionId: m.recipe_consumption_id ?? undefined,
    })),
    sales,
    cashSessions: data.cashSessions.map((s) => ({
      id: s.id,
      tenantId: store.id,
      branchId: s.branch_id,
      openedBy: s.opened_by,
      openedAt: s.opened_at,
      openingAmount: num(s.opening_amount),
      countedAmount: s.counted_amount === null ? undefined : num(s.counted_amount),
      expectedAmount: s.expected_amount === null ? undefined : num(s.expected_amount),
      difference: s.difference === null ? undefined : num(s.difference),
      status: s.status,
    })),
    cashMovements: data.cashMovements.map((m): CashMovement => ({
      id: m.id,
      tenantId: store.id,
      sessionId: m.session_id,
      type: (m.movement_type === 'reembolso'
        ? 'salida'
        : m.movement_type) as CashMovement['type'],
      amount: num(m.amount),
      reason: m.reason ?? '',
      userId: m.created_by ?? '',
      createdAt: m.created_at,
      operationId: m.operation_id ?? undefined,
      purchaseId: m.purchase_id ?? undefined,
      purchasePaymentId: m.purchase_payment_id ?? undefined,
      expenseId: m.expense_id ?? undefined,
    })),
    operations,
    tenantModules: data.modules.map((m) => ({
      tenantId: store.id,
      moduleKey: m.module_key,
      contracted: m.contracted,
      activated: m.activated,
    })),
    audit: data.auditLog.map((a) => ({
      id: a.id,
      tenantId: a.store_id ?? store.id,
      userId: a.actor_user_id ?? '',
      action: `${a.action} ${a.entity_type}`.trim(),
      detail: a.entity_id ? a.entity_id.slice(0, 8) : '',
      createdAt: a.created_at,
    })),
    loyaltyCards: data.loyaltyCards.map((c) => ({
      id: c.id,
      tenantId: store.id,
      customerId: c.customer_id,
      stamps: c.stamps,
      goal: c.goal,
      rewardsRedeemed: c.rewards_redeemed,
      active: c.is_active,
    })),
    // Bloque C: cobros y finanzas reales ([] si falta la migración 017;
    // el aviso lo pone la UI con raw.finanzasAvailable).
    payments: data.payments.map((pay) => ({
      id: pay.id,
      tenantId: store.id,
      operationId: pay.operation_id,
      method: (['efectivo', 'tarjeta', 'transferencia'].includes(pay.method)
        ? pay.method : 'otro') as 'efectivo' | 'tarjeta'
        | 'transferencia' | 'otro',
      amount: num(pay.amount),
      status: (['completado', 'reembolsado', 'cancelado']
        .includes(pay.status) ? pay.status : 'completado') as
        'completado' | 'reembolsado' | 'cancelado',
      createdAt: pay.created_at,
    })),
    purchases: (data.purchases ?? []).map((p) => ({
      id: p.id, tenantId: store.id, branchId: p.branch_id,
      supplierId: p.supplier_id, folio: p.folio,
      purchaseDate: p.purchase_date, paymentMethod: p.payment_method,
      status: p.status, total: num(p.total),
      amountPaid: num(p.amount_paid),
      dueDate: p.due_date ?? undefined, invoiceRef: p.invoice_ref ?? '',
      notes: p.notes ?? '',
      cancelledAt: p.cancelled_at ?? undefined,
      cancelReason: p.cancel_reason || undefined,
      userId: p.created_by ?? '', createdAt: p.created_at,
    })),
    purchaseItems: (data.purchaseItems ?? []).map((i) => ({
      id: i.id, tenantId: store.id, purchaseId: i.purchase_id,
      productId: i.product_id, productName: i.product_name,
      unit: i.unit, isSupply: i.is_supply === true,
      quantity: num(i.quantity), unitCost: num(i.unit_cost),
      lineTotal: num(i.line_total),
    })),
    purchasePayments: (data.purchasePayments ?? []).map((pay) => ({
      id: pay.id, tenantId: store.id, purchaseId: pay.purchase_id,
      amount: num(pay.amount), method: pay.method, paidOn: pay.paid_on,
      notes: pay.notes ?? '', status: pay.status,
      userId: pay.created_by ?? '', createdAt: pay.created_at,
    })),
    expenseCategories: (data.expenseCategories ?? []).map((c) => ({
      id: c.id, tenantId: store.id, name: c.name,
      sortOrder: c.sort_order, active: c.is_active,
    })),
    expenses: (data.expenses ?? []).map((e) => ({
      id: e.id, tenantId: store.id, branchId: e.branch_id,
      categoryId: e.category_id ?? undefined,
      categoryName: e.category_name, concept: e.concept ?? '',
      amount: num(e.amount), expenseDate: e.expense_date,
      paymentMethod: e.payment_method, notes: e.notes ?? '',
      receiptRef: e.receipt_ref ?? undefined, status: e.status,
      recurringTemplateId: e.recurring_template_id ?? undefined,
      periodKey: e.period_key ?? undefined,
      cancelledAt: e.cancelled_at ?? undefined,
      cancelReason: e.cancel_reason || undefined,
      userId: e.created_by ?? '', createdAt: e.created_at,
    })),
    // Bloque D: recetas y mesas reales ([] si falta la migración 018;
    // las mesas existen desde la 002 y se mapean siempre).
    recipeIngredients: (data.recipeIngredients ?? []).map((r) => ({
      id: r.id, tenantId: store.id, productId: r.product_id,
      variantId: r.variant_id ?? undefined,
      extraId: r.extra_id ?? undefined,
      choiceOptionId: r.choice_option_id ?? undefined,
      ingredientProductId: r.ingredient_product_id,
      quantity: num(r.quantity),
      unit: (['pieza', 'g', 'kg', 'ml', 'L', 'cucharada', 'porcion']
        .includes(r.unit) ? r.unit : 'pieza') as
        'pieza' | 'g' | 'kg' | 'ml' | 'L' | 'cucharada' | 'porcion',
      sortOrder: r.sort_order ?? 0,
    })),
    variantRecipeFactors: (data.variantRecipeFactors ?? []).map((f) => ({
      id: f.id, tenantId: store.id, productId: f.product_id,
      variantId: f.variant_id, factor: num(f.factor) || 1,
    })),
    recipeConsumptions: (data.recipeConsumptions ?? []).map((c) => ({
      id: c.id, tenantId: store.id, branchId: c.branch_id,
      operationId: c.operation_id,
      operationItemId: c.operation_item_id ?? undefined,
      productId: c.product_id ?? '',
      ingredientProductId: c.ingredient_product_id,
      source: c.source, sourceId: c.source_id ?? undefined,
      sourceName: c.source_name,
      needed: num(c.needed_quantity), deducted: num(c.deducted_quantity),
      shortfall: num(c.shortfall_quantity), unit: c.stock_unit,
      unitCost: c.unit_cost === null || c.unit_cost === undefined
        ? undefined : num(c.unit_cost),
      status: c.status, createdAt: c.created_at,
      reversedAt: c.reversed_at ?? undefined,
    })),
    restaurantTables: (data.restaurantTables ?? []).map((t) => ({
      id: t.id, tenantId: store.id, branchId: t.branch_id, name: t.name,
      capacity: t.capacity, active: t.is_active,
      sortOrder: t.sort_order ?? 0,
    })),
    recurringExpenses: (data.recurringExpenses ?? []).map((t) => ({
      id: t.id, tenantId: store.id, branchId: t.branch_id,
      categoryId: t.category_id ?? undefined,
      categoryName: t.category_name, concept: t.concept,
      amount: num(t.amount), paymentMethod: t.payment_method,
      dayOfMonth: t.day_of_month, notes: t.notes ?? '',
      active: t.is_active,
    })),
    // Bloque E: agenda real ([] si falta la migración 019; el aviso lo
    // pone la UI con raw.agendaAvailable, sin sustituir por demo).
    appointmentServices: (data.appointmentServices ?? []).map((s) => ({
      id: s.id, tenantId: store.id, name: s.name,
      description: s.description ?? '',
      durationMinutes: s.duration_minutes, price: num(s.price),
      available: s.is_available, active: s.is_active,
      sortOrder: s.sort_order ?? 99,
      imageUrl: s.image_ref ?? undefined,
    })),
    professionals: (data.professionals ?? []).map((pro) => ({
      id: pro.id, tenantId: store.id, branchId: pro.branch_id,
      name: pro.name, active: pro.is_active,
      sortOrder: pro.sort_order ?? 99,
      serviceIds: (data.professionalServices ?? [])
        .filter((rel) => rel.professional_id === pro.id)
        .map((rel) => rel.service_id),
    })),
    professionalSchedules: (data.professionalSchedules ?? []).map((s) => ({
      id: s.id, tenantId: store.id, professionalId: s.professional_id,
      weekday: s.weekday,
      startTime: String(s.start_time).slice(0, 5),
      endTime: String(s.end_time).slice(0, 5),
    })),
    professionalBlocks: (data.professionalBlocks ?? []).map((b) => ({
      id: b.id, tenantId: store.id, professionalId: b.professional_id,
      startsAt: b.starts_at, endsAt: b.ends_at, reason: b.reason ?? '',
    })),
    agendaSettings: data.agendaSettings ? [{
      tenantId: store.id,
      acceptsOnlineAppointments:
        data.agendaSettings.accepts_online_appointments,
      minNoticeMinutes: data.agendaSettings.min_notice_minutes,
      horizonDays: data.agendaSettings.horizon_days,
      cancelNoticeMinutes: data.agendaSettings.cancel_notice_minutes,
    }] : [],
    appointments: (data.appointments ?? []).map((a) => ({
      id: a.id, tenantId: store.id, branchId: a.branch_id,
      operationId: a.operation_id,
      serviceId: a.service_id ?? undefined,
      serviceName: a.service_name,
      durationMinutes: a.duration_minutes,
      professionalId: a.professional_id,
      professionalName: a.professional_name,
      startsAt: a.starts_at, endsAt: a.ends_at,
      customerNote: a.customer_note ?? '',
      privateNote: a.private_note ?? '',
      channel: a.channel, createdAt: a.created_at,
    })),
    lodgingUnits: (data.lodgingUnits ?? []).map((u) => ({
      id: u.id, tenantId: store.id, branchId: u.branch_id,
      name: u.name, description: u.description ?? '',
      capacityGuests: u.capacity_guests,
      nightlyRate: Number(u.nightly_rate), quantity: u.quantity,
      imageUrl: u.image_ref ?? undefined,
      available: u.is_available, active: u.is_active,
      sortOrder: u.sort_order,
    })),
    lodgingSettings: data.lodgingSettings ? [{
      tenantId: store.id,
      acceptsOnline: data.lodgingSettings.accepts_online,
      checkinTime: (data.lodgingSettings.checkin_time ?? '15:00')
        .slice(0, 5),
      checkoutTime: (data.lodgingSettings.checkout_time ?? '12:00')
        .slice(0, 5),
      minNights: data.lodgingSettings.min_nights,
      maxNights: data.lodgingSettings.max_nights,
      minNoticeDays: data.lodgingSettings.min_notice_days,
      horizonDays: data.lodgingSettings.horizon_days,
      cancelNoticeHours: data.lodgingSettings.cancel_notice_hours,
      depositType: data.lodgingSettings.deposit_type,
      depositValue: Number(data.lodgingSettings.deposit_value),
    }] : [],
    lodgingBlocks: (data.lodgingBlocks ?? []).map((b) => ({
      id: b.id, tenantId: store.id, unitId: b.unit_id,
      startsOn: b.starts_on, endsOn: b.ends_on,
      quantity: b.quantity, reason: b.reason ?? '',
    })),
    lodgingReservations: (data.lodgingReservations ?? []).map((r) => ({
      id: r.id, tenantId: store.id, branchId: r.branch_id,
      operationId: r.operation_id,
      unitId: r.unit_id ?? undefined, unitName: r.unit_name,
      checkIn: r.check_in, checkOut: r.check_out, nights: r.nights,
      guests: r.guests, nightlyRate: Number(r.nightly_rate),
      depositDue: Number(r.deposit_due),
      customerNote: r.customer_note ?? '',
      privateNote: r.private_note ?? '',
      channel: r.channel, createdAt: r.created_at,
    })),
    eventItems: (data.eventItems ?? []).map((e) => ({
      id: e.id, tenantId: store.id, branchId: e.branch_id,
      name: e.name, description: e.description ?? '',
      venue: e.venue ?? '', imageUrl: e.image_ref ?? undefined,
      available: e.is_available, active: e.is_active,
      sortOrder: e.sort_order,
    })),
    eventSessions: (data.eventSessions ?? []).map((x) => ({
      id: x.id, tenantId: store.id, eventId: x.event_id,
      startsAt: x.starts_at, endsAt: x.ends_at,
      capacityTotal: x.capacity_total,
      available: x.is_available, active: x.is_active,
    })),
    eventTicketTypes: (data.eventTicketTypes ?? []).map((t) => ({
      id: t.id, tenantId: store.id, eventId: t.event_id,
      name: t.name, price: Number(t.price),
      quotaPerSession: t.quota_per_session,
      available: t.is_available, active: t.is_active,
      sortOrder: t.sort_order,
    })),
    eventSettings: data.eventSettings ? [{
      tenantId: store.id,
      acceptsOnline: data.eventSettings.accepts_online,
      minNoticeHours: data.eventSettings.min_notice_hours,
      horizonDays: data.eventSettings.horizon_days,
      cancelNoticeHours: data.eventSettings.cancel_notice_hours,
    }] : [],
    eventOrders: (data.eventOrders ?? []).map((o) => ({
      id: o.id, tenantId: store.id, branchId: o.branch_id,
      operationId: o.operation_id,
      eventId: o.event_id ?? undefined,
      sessionId: o.session_id ?? undefined,
      eventName: o.event_name, venue: o.venue ?? '',
      sessionStartsAt: o.session_starts_at,
      sessionEndsAt: o.session_ends_at,
      customerNote: o.customer_note ?? '',
      privateNote: o.private_note ?? '',
      channel: o.channel, createdAt: o.created_at,
    })),
    eventTickets: (data.eventTickets ?? []).map((t) => ({
      id: t.id, tenantId: store.id, orderId: t.order_id,
      operationId: t.operation_id,
      ticketTypeId: t.ticket_type_id ?? undefined,
      typeName: t.type_name, price: Number(t.price),
      accessCode: t.access_code,
      enteredAt: t.entered_at ?? undefined,
    })),
  };
}
