// Adaptador Supabase real contra el esquema desde cero de
// supabase/migrations/ (proyecto nuevo y vacío; ver supabase/README.md).
// Sin variables de entorno la app sigue en modo demo local explícito y este
// adaptador reporta 'sin_configurar' sin simular conexión alguna.
// La autoridad de seguridad es RLS + RPC en la base; este cliente solo usa la
// clave anon pública y la sesión del usuario.
import { isSupabaseConfigured, supabase } from '../lib/supabase';

export type SupabaseAdapterStatus = 'sin_configurar' | 'listo';

export function supabaseAdapterStatus(): SupabaseAdapterStatus {
  return isSupabaseConfigured ? 'listo' : 'sin_configurar';
}

/** Mapeo módulo del panel → tablas del esquema nuevo. */
export const MODULE_TABLE_MAP: Record<string, string[]> = {
  productos: ['categories', 'products', 'product_variants', 'product_extras',
    'product_choice_groups', 'product_choice_options',
    'product_choice_variant_limits'],
  inventario: ['inventory_stock', 'inventory_movements'],
  ventas: ['operations', 'operation_items', 'payments'],
  gastronomia: ['operations', 'operation_items', 'restaurant_tables'],
  clientes: ['customers', 'loyalty_cards', 'loyalty_ledger'],
  proveedores: ['suppliers'],
  caja: ['cash_sessions', 'cash_movements'],
  personal: ['store_members', 'permissions', 'role_permissions',
    'profile_permissions', 'store_member_permissions', 'platform_admins',
    'store_invitations', 'user_profiles'],
  configuracion: ['stores', 'branches', 'store_modules', 'store_integrations'],
  planes: ['plans', 'plan_modules', 'store_subscriptions', 'store_modules'],
  auditoria: ['audit_log'],
};

// Tipos de fila (columnas que usa el panel) -----------------------------------
export interface StoreRow {
  id: string; slug: string; name: string; accent_color: string | null;
  sector: string; municipality: string | null; state: string | null;
  currency: string; timezone: string; tax_rate: number; is_active: boolean;
  phone?: string | null; schedule?: string | null;
  public_description?: string; locality?: string | null;
  is_public?: boolean; is_open?: boolean;
  accepts_public_requests?: boolean; public_payment_methods?: string[];
  /** Entrega de pedidos de clientes (migración 011). */
  offers_delivery?: boolean; delivery_fee?: number;
  delivery_minimum?: number; delivery_zones?: string;
  offers_pickup?: boolean; offers_dine_in?: boolean;
  prep_time_minutes?: number | null;
  contact_phone?: string | null; contact_whatsapp?: string | null;
  /** Portada/logo vista cliente (migración 014). */
  cover_image_url?: string | null; logo_image_url?: string | null;
}
export interface BranchRow {
  id: string; store_id: string; name: string; address: string | null;
  phone?: string | null; is_active: boolean;
}
export interface CategoryRow {
  id: string; store_id: string; name: string; sort_order: number;
  is_active: boolean;
  /** Foto de categoría (migración 014). */
  image_url?: string | null;
}
export interface ProductRow {
  id: string; store_id: string; category_id: string | null; name: string;
  description: string; kind: 'producto' | 'servicio'; sku: string | null;
  price: number; cost: number; unit: string; min_stock: number;
  track_inventory: boolean; is_available: boolean; is_active: boolean;
  image_url?: string | null;
  /** Destacado del negocio (migración 014). */
  is_featured?: boolean;
}
export interface ProductVariantRow {
  id: string; store_id: string; product_id: string; name: string;
  sku?: string | null; price_delta: number; is_active: boolean;
  /** Migración 010; ausentes antes de aplicarla (se asumen disponible/0). */
  is_available?: boolean; sort_order?: number;
}
export interface ProductExtraRow {
  id: string; store_id: string; product_id: string; name: string;
  price: number; is_active: boolean;
  /** Migración 012; ausentes antes de aplicarla. */
  is_available?: boolean; sort_order?: number;
}
export interface ProductChoiceGroupRow {
  id: string; store_id: string; product_id: string; name: string;
  kitchen_label: string; is_required: boolean;
  min_selections: number; max_selections: number;
  is_active: boolean; sort_order: number;
}
export interface ProductChoiceOptionRow {
  id: string; store_id: string; product_id: string; group_id: string;
  name: string; price: number; is_available: boolean;
  is_active: boolean; sort_order: number;
}
export interface ProductChoiceVariantLimitRow {
  store_id: string; product_id: string; group_id: string;
  variant_id: string; max_selections: number;
}
export interface InventoryStockRow {
  store_id: string; branch_id: string; product_id: string; quantity: number;
}
export interface CustomerRow {
  id: string; store_id: string; name: string; phone: string | null;
  email: string | null; notes: string; segment: string; is_active: boolean;
}
export interface SupplierRow {
  id: string; store_id: string; name: string; contact_name: string | null;
  phone: string | null; email: string | null; terms: string;
  products_summary: string; is_active: boolean;
}
export interface CashSessionRow {
  id: string; store_id: string; branch_id: string; opened_by: string;
  opened_at: string; opening_amount: number; status: 'abierta' | 'cerrada';
  counted_amount: number | null; expected_amount: number | null;
  difference: number | null;
}
export interface OperationRow {
  id: string; store_id: string; branch_id: string;
  customer_id: string | null; table_id?: string | null;
  operation_type: string; channel: string; customer_name?: string;
  customer_phone?: string | null; requested_payment_method?: string | null;
  public_tracking_code?: string | null;
  /** Flujo del pedido del cliente (migración 011). */
  fulfillment_type?: string | null;
  delivery_address?: string | null; delivery_references?: string | null;
  delivery_fee?: number; table_label?: string | null;
  acknowledged_at?: string | null; acknowledged_by?: string | null;
  status_reason?: string;
  status: string; payment_status: string; subtotal: number; discount: number;
  tax: number; total: number; folio: string | null; notes?: string;
  created_by?: string | null; created_at: string;
}
export interface OperationItemRow {
  id: string; store_id: string; operation_id: string;
  product_id: string | null; product_name: string; quantity: number;
  unit_price: number; line_total: number;
  /** Migración 010: variante vendida (id + nombre snapshot). */
  variant_id?: string | null; variant_name?: string | null;
  /** Nota del cliente por línea (migración 011). */
  notes?: string;
  /** Snapshot de extras (migración 012): [{id, name, price}] por unidad. */
  extras?: { id?: string; name: string; price: number }[] | null;
  /** Snapshot de elecciones (migración 013). */
  choices?: {
    group_id?: string; group_name: string; label?: string;
    options: { id?: string; name: string; price: number }[];
  }[] | null;
}
export interface PaymentRow {
  id: string; store_id: string; operation_id: string; method: string;
  amount: number; status: string; created_at: string;
}
export interface InventoryMovementRow {
  id: string; store_id: string; branch_id: string; product_id: string;
  operation_id: string | null; movement_type: string; quantity_delta: number;
  stock_after: number; reason: string; created_by: string | null;
  created_at: string;
}
export interface CashMovementRow {
  id: string; store_id: string; session_id: string;
  operation_id: string | null; movement_type: string; amount: number;
  reason: string; created_by: string | null; created_at: string;
}
export interface LoyaltyCardRow {
  id: string; store_id: string; customer_id: string; stamps: number;
  goal: number; rewards_redeemed: number; is_active: boolean;
}
export interface AuditRow {
  id: string; store_id: string | null; actor_user_id: string | null;
  action: string; entity_type: string; entity_id: string | null;
  detail: Record<string, unknown>; created_at: string;
}
export interface MemberPermissionRow {
  store_id: string; user_id: string; permission_key: string;
  effect: 'grant' | 'deny';
}
export interface RestaurantTableRow {
  id: string; store_id: string; branch_id: string; name: string;
  capacity: number; is_active: boolean;
}
export interface SubscriptionRow {
  id: string; store_id: string; plan_id: string; status: string;
}
export interface MemberRow {
  id: string; store_id: string; user_id: string;
  role: 'owner' | 'admin' | 'staff'; profiles: string[]; is_active: boolean;
  /** Sucursal asignada (migración 009); ausente antes de aplicarla. */
  branch_id?: string | null;
}
/** Invitación de personal (migración 009; nunca trae el token). */
export interface InvitationRow {
  id: string; store_id: string; email: string;
  role: 'owner' | 'admin' | 'staff'; profiles: string[];
  branch_id: string | null;
  status: 'pendiente' | 'aceptada' | 'revocada' | 'expirada';
  expires_at: string; created_at: string;
  invited_by: string | null; accepted_at: string | null;
}
/** Directorio de miembros con nombre real (RPC migración 009). */
export interface MemberDirectoryRow {
  user_id: string; display_name: string; email: string | null;
  role: 'owner' | 'admin' | 'staff'; branch_id: string | null;
  is_active: boolean;
}
export interface StoreModuleRow {
  store_id: string; module_key: string; contracted: boolean;
  activated: boolean;
}

export interface ConfirmSaleResult {
  operation_id: string; folio: string; total: number;
  idempotent_replay: boolean;
}
export interface SaleItemInput {
  product_id: string; quantity: number; variant_id?: string | null;
  /** Solo ids: el precio adicional lo pone la base (migración 012). */
  extra_ids?: string[];
  /** Solo ids de elecciones: reglas y precios los pone la base (013). */
  choices?: { group_id: string; option_ids: string[] }[];
  note?: string;
}

function client() {
  if (!supabase) {
    throw new Error(
      'Supabase no está configurado (faltan VITE_SUPABASE_URL / ' +
      'VITE_SUPABASE_ANON_KEY). La app está en modo demo local.',
    );
  }
  return supabase;
}

/** Traduce errores de PostgREST/RLS a mensajes accionables en español. */
export function friendlySupabaseError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('row-level security') || m.includes('permission denied')
      || m.includes('sin permiso'))
    return 'Sin permiso para esta acción en este establecimiento (la base de datos lo rechazó). Revisa tu rol o pide acceso al propietario.';
  if (m.includes('duplicate key') || m.includes('unique constraint')
      || m.includes('ya está en uso') || m.includes('already exists'))
    return 'Ya existe un registro con ese identificador único (código, teléfono o nombre). Revisa el dato e inténtalo de nuevo.';
  if (m.includes('foreign key') || m.includes('violates foreign'))
    return 'El registro está relacionado con datos de otro establecimiento o ya no existe. Recarga el panel e inténtalo de nuevo.';
  if (m.includes('failed to fetch') || m.includes('network'))
    return 'No se pudo conectar con Supabase. Revisa tu conexión e inténtalo de nuevo.';
  if (m.includes('does not exist') || m.includes('schema cache')
      || m.includes('could not find the function'))
    return 'Esta función aún no está activada en el servidor (falta aplicar la migración correspondiente). No se guardó nada.';
  if (m.includes('jwt') || m.includes('session') || m.includes('not authenticated'))
    return 'Tu sesión expiró. Vuelve a iniciar sesión.';
  return message;
}

function unwrap<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(friendlySupabaseError(result.error.message));
  return result.data as T;
}

// Consultas y operaciones ------------------------------------------------------
export async function listMyStores(): Promise<StoreRow[]> {
  return unwrap(await client().from('stores').select('*').order('name'));
}

export async function createStore(input: {
  name: string; slug: string; sector?: string; accentColor?: string;
  municipality?: string; state?: string;
}): Promise<string> {
  return unwrap(await client().rpc('create_store_with_owner', {
    p_name: input.name,
    p_slug: input.slug,
    p_sector: input.sector ?? 'restaurante',
    p_accent_color: input.accentColor ?? null,
    p_municipality: input.municipality ?? null,
    p_state: input.state ?? null,
  }));
}

export async function listBranches(storeId: string): Promise<BranchRow[]> {
  return unwrap(await client().from('branches').select('*')
    .eq('store_id', storeId).order('name'));
}

export async function listCategories(storeId: string): Promise<CategoryRow[]> {
  return unwrap(await client().from('categories').select('*')
    .eq('store_id', storeId).order('sort_order'));
}

export async function listProducts(storeId: string): Promise<ProductRow[]> {
  return unwrap(await client().from('products').select('*')
    .eq('store_id', storeId).order('name'));
}

export async function upsertProduct(
  product: Partial<ProductRow> & { store_id: string; name: string },
): Promise<ProductRow> {
  return unwrap(await client().from('products')
    .upsert(product).select('*').single());
}

export async function listProductVariants(storeId: string): Promise<ProductVariantRow[]> {
  return unwrap(await client().from('product_variants').select('*')
    .eq('store_id', storeId).order('name'));
}

export async function listProductExtras(storeId: string): Promise<ProductExtraRow[]> {
  return unwrap(await client().from('product_extras').select('*')
    .eq('store_id', storeId).order('sort_order').order('name'));
}

export async function upsertProductExtra(
  extra: Partial<ProductExtraRow> & {
    store_id: string; product_id: string; name: string;
  },
): Promise<ProductExtraRow> {
  return unwrap(await client().from('product_extras')
    .upsert(extra).select('*').single());
}

export async function listProductChoiceGroups(
  storeId: string,
): Promise<ProductChoiceGroupRow[]> {
  return unwrap(await client().from('product_choice_groups').select('*')
    .eq('store_id', storeId).order('sort_order').order('name'));
}

export async function listProductChoiceOptions(
  storeId: string,
): Promise<ProductChoiceOptionRow[]> {
  return unwrap(await client().from('product_choice_options').select('*')
    .eq('store_id', storeId).order('sort_order').order('name'));
}

export async function listProductChoiceVariantLimits(
  storeId: string,
): Promise<ProductChoiceVariantLimitRow[]> {
  return unwrap(await client()
    .from('product_choice_variant_limits').select('*')
    .eq('store_id', storeId));
}

export async function upsertProductVariant(
  variant: Partial<ProductVariantRow> & {
    store_id: string; product_id: string; name: string;
  },
): Promise<ProductVariantRow> {
  return unwrap(await client().from('product_variants')
    .upsert(variant).select('*').single());
}

/**
 * Guarda producto + variantes en una transacción (RPC migración 010):
 * la UI manda precios FINALES de variante; la base guarda el delta y
 * desactiva las variantes que ya no vienen. Permiso products.write en BD.
 */
export interface ChoiceGroupInput {
  id?: string | null; name: string; kitchen_label: string;
  required: boolean; min: number; max: number;
  options: {
    id?: string | null; name: string; price: number; available: boolean;
  }[];
  variant_limits: { variant_name: string; max: number }[];
}

export async function saveCatalogProduct(input: {
  storeId: string;
  product: Record<string, unknown>;
  variants: { id?: string | null; name: string; price: number; available: boolean }[];
  extras?: { id?: string | null; name: string; price: number; available: boolean }[];
  choiceGroups?: ChoiceGroupInput[];
}): Promise<string> {
  const extras = input.extras ?? [];
  const choiceGroups = input.choiceGroups ?? [];
  // Sin la migración 014 la RPC anterior ignoraría is_featured en
  // silencio: se verifica la columna antes de guardar un destacado.
  if ('is_featured' in input.product) {
    const probe = await client().from('products')
      .select('is_featured').limit(1);
    if (probe.error) {
      throw new Error('Los destacados aún no están activados en el '
        + 'servidor (falta aplicar la migración 014). No se guardó nada.');
    }
  }
  const result = await client().rpc('save_catalog_product', {
    p_store_id: input.storeId,
    p_product: input.product,
    p_variants: input.variants,
    p_extras: extras,
    p_choice_groups: choiceGroups,
  });
  if (!result.error) return result.data as string;
  // Servidor sin migración 013/012: sin elecciones ni extras se guarda con
  // la RPC anterior; con elecciones/extras se explica en vez de perderlos.
  const missing = /does not exist|schema cache|could not find/i
    .test(result.error.message);
  if (missing && choiceGroups.length === 0) {
    const legacy = await client().rpc('save_catalog_product', {
      p_store_id: input.storeId,
      p_product: input.product,
      p_variants: input.variants,
      p_extras: extras,
    });
    if (!legacy.error) return legacy.data as string;
    const legacyMissing = /does not exist|schema cache|could not find/i
      .test(legacy.error.message);
    if (legacyMissing && extras.length === 0) {
      return unwrap(await client().rpc('save_catalog_product', {
        p_store_id: input.storeId,
        p_product: input.product,
        p_variants: input.variants,
      }));
    }
    if (legacyMissing) {
      throw new Error('Los extras aún no están activados en el servidor '
        + '(falta aplicar la migración 012). No se guardó nada.');
    }
    throw new Error(friendlySupabaseError(legacy.error.message));
  }
  if (missing) {
    throw new Error('Los grupos de elección aún no están activados en el '
      + 'servidor (falta aplicar la migración 013). No se guardó nada.');
  }
  throw new Error(friendlySupabaseError(result.error.message));
}

/**
 * Importación de catálogo atómica (RPC migración 010). El plan ya resolvió
 * qué existe (ids) contra el catálogo actual; la base revalida permiso,
 * pertenencia a la tienda y precios. Nunca borra nada ausente del archivo.
 */
export async function importCatalog(input: {
  storeId: string;
  products: Record<string, unknown>[];
}): Promise<Record<string, number>> {
  // Sin migración 013 la RPC anterior ignoraría las elecciones en
  // silencio: se verifica la tabla antes de importar con elecciones.
  const hasChoices = input.products.some((entry) =>
    Array.isArray(entry.choice_groups) && entry.choice_groups.length > 0);
  if (hasChoices) {
    const probe = await client().from('product_choice_groups')
      .select('id').limit(1);
    if (probe.error) {
      throw new Error('Los grupos de elección aún no están activados en el '
        + 'servidor (falta aplicar la migración 013). No se importó nada.');
    }
  }
  return unwrap(await client().rpc('import_catalog', {
    p_store_id: input.storeId,
    p_products: input.products,
  }));
}

export async function listInventory(storeId: string): Promise<InventoryStockRow[]> {
  return unwrap(await client().from('inventory_stock').select('*')
    .eq('store_id', storeId));
}

export async function adjustInventory(input: {
  storeId: string; branchId: string; productId: string;
  quantityDelta: number; reason?: string;
}): Promise<number> {
  return unwrap(await client().rpc('adjust_inventory', {
    p_store_id: input.storeId,
    p_branch_id: input.branchId,
    p_product_id: input.productId,
    p_quantity_delta: input.quantityDelta,
    p_reason: input.reason ?? '',
  }));
}

export async function listCustomers(storeId: string): Promise<CustomerRow[]> {
  return unwrap(await client().from('customers').select('*')
    .eq('store_id', storeId).order('name'));
}

export async function upsertCustomer(
  customer: Partial<CustomerRow> & { store_id: string; name: string },
): Promise<CustomerRow> {
  return unwrap(await client().from('customers')
    .upsert(customer).select('*').single());
}

export async function listSuppliers(storeId: string): Promise<SupplierRow[]> {
  return unwrap(await client().from('suppliers').select('*')
    .eq('store_id', storeId).order('name'));
}

export async function listOperations(
  storeId: string, limit = 200,
): Promise<OperationRow[]> {
  return unwrap(await client().from('operations').select('*')
    .eq('store_id', storeId).order('created_at', { ascending: false })
    .limit(limit));
}

/**
 * Operaciones del panel con garantía de cocina: además de las recientes,
 * TODOS los pedidos en curso (solicitada→lista) y los sin atender entran
 * aunque haya muchas ventas POS recientes. Antes, con el límite de 100
 * operaciones mezcladas (ventas incluidas), un pedido nuevo podía quedar
 * fuera de la bandeja mientras la alarma (consulta aparte) sí lo veía.
 */
export async function listPanelOperations(
  storeId: string,
): Promise<OperationRow[]> {
  const [recent, active, unacknowledged] = await Promise.all([
    listOperations(storeId, 200),
    (async (): Promise<OperationRow[]> => unwrap(
      await client().from('operations').select('*')
        .eq('store_id', storeId)
        .eq('operation_type', 'pedido')
        .in('status', ['solicitada', 'confirmada', 'en_ejecucion', 'lista'])
        .order('created_at', { ascending: true })
        .limit(200)))(),
    listUnacknowledgedOrders(storeId).catch(() => [] as OperationRow[]),
  ]);
  const byId = new Map<string, OperationRow>();
  for (const op of [...active, ...unacknowledged, ...recent]) {
    if (!byId.has(op.id)) byId.set(op.id, op);
  }
  return [...byId.values()]
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** Venta POS atómica e idempotente (RPC confirm_sale). */
export async function confirmSale(input: {
  storeId: string; branchId: string; items: SaleItemInput[];
  discount?: number; paymentMethod?: 'efectivo' | 'tarjeta' | 'transferencia' | 'otro';
  idempotencyKey?: string; customerId?: string;
}): Promise<ConfirmSaleResult> {
  return unwrap(await client().rpc('confirm_sale', {
    p_store_id: input.storeId,
    p_branch_id: input.branchId,
    p_items: input.items,
    p_discount: input.discount ?? 0,
    p_payment_method: input.paymentMethod ?? 'efectivo',
    p_idempotency_key: input.idempotencyKey ?? null,
    p_customer_id: input.customerId ?? null,
  }));
}

export async function cancelOperation(
  operationId: string, reason = '',
): Promise<{ operation_id: string; status: string; idempotent_replay: boolean }> {
  return unwrap(await client().rpc('cancel_operation', {
    p_operation_id: operationId, p_reason: reason,
  }));
}

export async function transitionOperation(
  operationId: string, newStatus: string, note = '',
): Promise<{ operation_id: string; status: string }> {
  return unwrap(await client().rpc('transition_operation', {
    p_operation_id: operationId, p_new_status: newStatus, p_note: note,
  }));
}

export async function listCashSessions(storeId: string): Promise<CashSessionRow[]> {
  return unwrap(await client().from('cash_sessions').select('*')
    .eq('store_id', storeId).order('opened_at', { ascending: false }));
}

export async function openCashSession(input: {
  storeId: string; branchId: string; openedBy: string; openingAmount: number;
}): Promise<CashSessionRow> {
  return unwrap(await client().from('cash_sessions').insert({
    store_id: input.storeId,
    branch_id: input.branchId,
    opened_by: input.openedBy,
    opening_amount: input.openingAmount,
  }).select('*').single());
}

export async function closeCashSession(
  sessionId: string, countedAmount: number,
): Promise<{ session_id: string; expected_amount: number;
            counted_amount: number; difference: number }> {
  return unwrap(await client().rpc('close_cash_session', {
    p_session_id: sessionId, p_counted_amount: countedAmount,
  }));
}

export async function listMembers(storeId: string): Promise<MemberRow[]> {
  return unwrap(await client().from('store_members').select('*')
    .eq('store_id', storeId));
}

export async function listStoreModules(storeId: string): Promise<StoreModuleRow[]> {
  return unwrap(await client().from('store_modules').select('*')
    .eq('store_id', storeId));
}

/** Activar/desactivar es del owner; contratar es comercial (lo impone la BD). */
export async function setModuleActivated(
  storeId: string, moduleKey: string, activated: boolean,
): Promise<StoreModuleRow> {
  return unwrap(await client().from('store_modules')
    .upsert({ store_id: storeId, module_key: moduleKey, activated })
    .select('*').single());
}


// Cableado del panel: lecturas completas y escrituras por módulo --------------
export async function getStore(storeId: string): Promise<StoreRow> {
  return unwrap(await client().from('stores').select('*')
    .eq('id', storeId).single());
}

export async function updateStore(
  storeId: string, patch: Partial<StoreRow>,
): Promise<StoreRow> {
  const rest = { ...patch };
  delete rest.id;
  return unwrap(await client().from('stores').update(rest)
    .eq('id', storeId).select('*').single());
}

export async function upsertBranch(
  branch: Partial<BranchRow> & { store_id: string; name: string },
): Promise<BranchRow> {
  return unwrap(await client().from('branches')
    .upsert(branch).select('*').single());
}

export async function upsertCategory(
  category: Partial<CategoryRow> & { store_id: string; name: string },
): Promise<CategoryRow> {
  return unwrap(await client().from('categories')
    .upsert(category).select('*').single());
}

export async function upsertSupplier(
  supplier: Partial<SupplierRow> & { store_id: string; name: string },
): Promise<SupplierRow> {
  return unwrap(await client().from('suppliers')
    .upsert(supplier).select('*').single());
}

export async function listOperationItems(storeId: string): Promise<OperationItemRow[]> {
  return unwrap(await client().from('operation_items').select('*')
    .eq('store_id', storeId));
}

/**
 * Artículos SOLO de las operaciones cargadas (en bloques): antes se pedía
 * toda la tabla sin orden ni límite y PostgREST cortaba en 1000 filas, así
 * que un pedido nuevo podía verse «Sin artículos» en cocina.
 */
export async function listOperationItemsFor(
  storeId: string, operationIds: string[],
): Promise<OperationItemRow[]> {
  const rows: OperationItemRow[] = [];
  for (let i = 0; i < operationIds.length; i += 100) {
    const chunk = operationIds.slice(i, i + 100);
    const part = unwrap(await client().from('operation_items').select('*')
      .eq('store_id', storeId).in('operation_id', chunk)
      .order('created_at')) as OperationItemRow[];
    rows.push(...part);
  }
  return rows;
}

export async function listPayments(storeId: string): Promise<PaymentRow[]> {
  return unwrap(await client().from('payments').select('*')
    .eq('store_id', storeId).order('created_at', { ascending: false }));
}

export async function listInventoryMovements(storeId: string): Promise<InventoryMovementRow[]> {
  return unwrap(await client().from('inventory_movements').select('*')
    .eq('store_id', storeId).order('created_at', { ascending: false }).limit(200));
}

export async function listCashMovements(storeId: string): Promise<CashMovementRow[]> {
  return unwrap(await client().from('cash_movements').select('*')
    .eq('store_id', storeId).order('created_at', { ascending: false }));
}

export async function insertCashMovement(input: {
  storeId: string; sessionId: string; type: 'entrada' | 'salida' | 'retiro';
  amount: number; reason?: string; userId: string;
}): Promise<CashMovementRow> {
  return unwrap(await client().from('cash_movements').insert({
    store_id: input.storeId, session_id: input.sessionId,
    movement_type: input.type, amount: Math.abs(input.amount),
    reason: input.reason ?? '', created_by: input.userId,
  }).select('*').single());
}

export async function listLoyaltyCards(storeId: string): Promise<LoyaltyCardRow[]> {
  return unwrap(await client().from('loyalty_cards').select('*')
    .eq('store_id', storeId));
}

export async function upsertLoyaltyCard(
  card: Partial<LoyaltyCardRow> & { store_id: string; customer_id: string },
): Promise<LoyaltyCardRow> {
  return unwrap(await client().from('loyalty_cards')
    .upsert(card).select('*').single());
}

export async function listAuditLog(storeId: string): Promise<AuditRow[]> {
  // Solo owner/admin (o plataforma) leen auditoría; para staff RLS devuelve [].
  return unwrap(await client().from('audit_log').select('*')
    .eq('store_id', storeId).order('created_at', { ascending: false }).limit(50));
}

export async function listMemberPermissions(storeId: string): Promise<MemberPermissionRow[]> {
  return unwrap(await client().from('store_member_permissions').select('*')
    .eq('store_id', storeId));
}

export async function listRestaurantTables(storeId: string): Promise<RestaurantTableRow[]> {
  return unwrap(await client().from('restaurant_tables').select('*')
    .eq('store_id', storeId).order('name'));
}

export async function listSubscription(storeId: string): Promise<SubscriptionRow | null> {
  const rows = unwrap(await client().from('store_subscriptions').select('*')
    .eq('store_id', storeId)
    .in('status', ['trial', 'active', 'past_due'])) as SubscriptionRow[];
  return rows[0] ?? null;
}

/**
 * Pedido interno de gastronomía. Con la migración 012 va por la RPC
 * create_internal_operation: precios de opción/extras desde la base
 * (el cliente solo manda ids y cantidades). Sin 012 y sin extras se
 * conserva la inserción anterior por RLS; con extras se explica.
 */
export async function createOperation(input: {
  storeId: string; branchId: string; channel: string; customerName: string;
  customerId?: string; tableId?: string; userId: string;
  items: { product_id: string; product_name: string; quantity: number; unit_price: number; variant_id?: string | null; variant_name?: string | null; extra_ids?: string[]; choices?: { group_id: string; option_ids: string[] }[]; note?: string }[];
}): Promise<OperationRow> {
  const rpc = await client().rpc('create_internal_operation', {
    p_store_id: input.storeId,
    p_branch_id: input.branchId,
    p_channel: input.channel,
    p_customer_name: input.customerName,
    p_table_id: input.tableId ?? null,
    p_items: input.items.map((i) => ({
      product_id: i.product_id,
      variant_id: i.variant_id ?? null,
      extra_ids: i.extra_ids ?? [],
      choices: i.choices ?? [],
      quantity: i.quantity,
      note: i.note ?? '',
    })),
  });
  if (!rpc.error) return rpc.data as OperationRow;
  const missing = /does not exist|schema cache|could not find/i
    .test(rpc.error.message);
  if (!missing) throw new Error(friendlySupabaseError(rpc.error.message));
  if (input.items.some((i) => (i.choices ?? []).length > 0)) {
    throw new Error('Los grupos de elección aún no están activados en el '
      + 'servidor (falta aplicar la migración 013). No se creó el pedido.');
  }
  if (input.items.some((i) => (i.extra_ids ?? []).length > 0)) {
    throw new Error('Los extras aún no están activados en el servidor '
      + '(falta aplicar la migración 012). No se creó el pedido.');
  }
  const subtotal = Math.round(input.items
    .reduce((a, i) => a + i.quantity * i.unit_price, 0) * 100) / 100;
  const op = unwrap(await client().from('operations').insert({
    store_id: input.storeId, branch_id: input.branchId,
    customer_id: input.customerId ?? null, table_id: input.tableId ?? null,
    operation_type: 'pedido', channel: input.channel,
    customer_name: input.customerName, status: 'solicitada',
    payment_status: 'pendiente', subtotal, discount: 0, tax: 0,
    total: subtotal, created_by: input.userId,
  }).select('*').single()) as OperationRow;
  unwrap(await client().from('operation_items').insert(input.items.map((i) => ({
    store_id: input.storeId, operation_id: op.id, product_id: i.product_id,
    product_name: i.product_name, quantity: i.quantity,
    variant_id: i.variant_id ?? null, variant_name: i.variant_name ?? null,
    unit_price: i.unit_price,
    line_total: Math.round(i.quantity * i.unit_price * 100) / 100,
  }))).select('*'));
  return op;
}

/**
 * Cobro registrado de un pedido (RPC migración 011): payments append-only
 * + eje de pago; efectivo exige caja abierta y genera movimiento de caja
 * (consistente con confirm_sale del POS). El monto lo pone la base desde
 * el total de la operación; amount/userId se conservan por compatibilidad.
 */
export async function payOperationRemote(input: {
  storeId: string; operationId: string; amount: number; userId: string;
  method?: 'efectivo' | 'tarjeta' | 'transferencia' | 'otro';
}): Promise<{
  operation_id: string; folio: string; payment_status: string;
  total: number; cash_movement: boolean; idempotent_replay: boolean;
}> {
  return unwrap(await client().rpc('register_operation_payment', {
    p_operation_id: input.operationId,
    p_method: input.method ?? 'efectivo',
  }));
}

/** «Ya lo estoy atendiendo»: registra quién/cuándo y detiene la alarma. */
export async function acknowledgePublicRequest(
  operationId: string,
): Promise<{
  operation_id: string; folio: string;
  acknowledged_at: string; acknowledged_by: string;
  idempotent_replay: boolean;
}> {
  return unwrap(await client().rpc('acknowledge_public_request', {
    p_operation_id: operationId,
  }));
}

/**
 * Pedidos de clientes sin atender para la alarma del panel (consulta
 * periódica; RLS operations.read limita a la tienda del usuario).
 */
export async function listUnacknowledgedOrders(
  storeId: string,
): Promise<OperationRow[]> {
  return unwrap(await client().from('operations').select('*')
    .eq('store_id', storeId)
    .eq('channel', 'marketplace')
    .eq('status', 'solicitada')
    .is('acknowledged_at', null)
    .order('created_at', { ascending: true })
    .limit(50));
}

export async function refundOperationRemote(operationId: string): Promise<void> {
  // Los pagos son append-only; el reembolso completo con reversa de
  // inventario/caja es cancel_operation. Aquí solo se marca el eje de pago.
  unwrap(await client().from('operations')
    .update({ payment_status: 'reembolsada' }).eq('id', operationId)
    .select('*').single());
}

export async function updateMember(input: {
  memberId: string; role?: 'owner' | 'admin' | 'staff';
  profiles?: string[]; isActive?: boolean;
  /** Sucursal asignada; null = sin sucursal. Omitir = no tocar. */
  branchId?: string | null;
}): Promise<MemberRow> {
  const patch: Record<string, unknown> = {};
  if (input.role) patch.role = input.role;
  if (input.profiles) patch.profiles = input.profiles;
  if (input.isActive !== undefined) patch.is_active = input.isActive;
  if (input.branchId !== undefined) patch.branch_id = input.branchId;
  return unwrap(await client().from('store_members').update(patch)
    .eq('id', input.memberId).select('*').single());
}

/** Reemplaza excepciones grant/deny de un miembro (guardas en la BD). */
export async function replaceMemberPermissions(input: {
  storeId: string; userId: string;
  grants: string[]; denies: string[]; createdBy: string;
}): Promise<void> {
  unwrap(await client().from('store_member_permissions').delete()
    .eq('store_id', input.storeId).eq('user_id', input.userId).select('*'));
  const rows = [
    ...input.grants.map((k) => ({ permission_key: k, effect: 'grant' })),
    ...input.denies.map((k) => ({ permission_key: k, effect: 'deny' })),
  ].map((r) => ({
    store_id: input.storeId, user_id: input.userId,
    created_by: input.createdBy, ...r,
  }));
  if (rows.length > 0) {
    unwrap(await client().from('store_member_permissions')
      .insert(rows).select('*'));
  }
}

export interface StorePanelData {
  store: StoreRow;
  branches: BranchRow[];
  categories: CategoryRow[];
  products: ProductRow[];
  inventory: InventoryStockRow[];
  customers: CustomerRow[];
  suppliers: SupplierRow[];
  operations: OperationRow[];
  cashSessions: CashSessionRow[];
  members: MemberRow[];
  modules: StoreModuleRow[];
  operationItems: OperationItemRow[];
  payments: PaymentRow[];
  inventoryMovements: InventoryMovementRow[];
  cashMovements: CashMovementRow[];
  loyaltyCards: LoyaltyCardRow[];
  auditLog: AuditRow[];
  memberPermissions: MemberPermissionRow[];
  restaurantTables: RestaurantTableRow[];
  subscription: SubscriptionRow | null;
  /** Bloque B (migración 009). Opcionales: si la migración aún no está
   * aplicada, personasAvailable=false y el panel lo explica sin fingir. */
  /** Variantes del catálogo (migración 010); [] si no se pudieron leer. */
  productVariants?: ProductVariantRow[];
  /** Extras del catálogo (migración 012); [] si no se pudieron leer. */
  productExtras?: ProductExtraRow[];
  /** Grupos de elección (migración 013); [] si no se pudieron leer. */
  productChoiceGroups?: ProductChoiceGroupRow[];
  productChoiceOptions?: ProductChoiceOptionRow[];
  productChoiceVariantLimits?: ProductChoiceVariantLimitRow[];
  invitations?: InvitationRow[];
  memberDirectory?: MemberDirectoryRow[];
  personasAvailable?: boolean;
}

/** Invitaciones de la tienda (RLS: solo staff.write). Sin token: solo hash en BD. */
export async function listInvitations(storeId: string): Promise<InvitationRow[]> {
  return unwrap(await client().from('store_invitations')
    .select('id, store_id, email, role, profiles, branch_id, status, expires_at, created_at, invited_by, accepted_at')
    .eq('store_id', storeId).order('created_at', { ascending: false }));
}

/** Nombres reales del personal; correo solo si la RPC lo permite. */
export async function listMemberDirectory(
  storeId: string,
): Promise<MemberDirectoryRow[]> {
  return unwrap(await client()
    .rpc('list_store_member_directory', { p_store_id: storeId }));
}

export interface SupabasePanelRepository {
  status: SupabaseAdapterStatus;
  loadStorePanel(storeId: string): Promise<StorePanelData>;
}

export const supabasePanelRepository: SupabasePanelRepository = {
  status: supabaseAdapterStatus(),
  async loadStorePanel(storeId: string): Promise<StorePanelData> {
    client(); // error claro si no está configurado
    const operations = await listPanelOperations(storeId);
    const [store, branches, categories, products, inventory, customers,
      suppliers, cashSessions, members, modules, operationItems,
      payments, inventoryMovements, cashMovements, loyaltyCards, auditLog,
      memberPermissions, restaurantTables, subscription] = await Promise.all([
      getStore(storeId), listBranches(storeId), listCategories(storeId),
      listProducts(storeId), listInventory(storeId), listCustomers(storeId),
      listSuppliers(storeId),
      listCashSessions(storeId), listMembers(storeId),
      listStoreModules(storeId),
      listOperationItemsFor(storeId, operations.map((o) => o.id)),
      listPayments(storeId), listInventoryMovements(storeId),
      listCashMovements(storeId), listLoyaltyCards(storeId),
      listAuditLog(storeId), listMemberPermissions(storeId),
      listRestaurantTables(storeId), listSubscription(storeId),
    ]);
    // Bloque B opcional: si la migración 009 aún no está aplicada en el
    // proyecto, el panel sigue funcionando y Personal lo explica; nunca se
    // sustituye por datos demo.
    let productVariants: ProductVariantRow[];
    try {
      productVariants = await listProductVariants(storeId);
    } catch {
      productVariants = []; // sin variantes legibles: no se inventan
    }
    let productExtras: ProductExtraRow[];
    try {
      productExtras = await listProductExtras(storeId);
    } catch {
      productExtras = []; // sin migración 012: sin extras, nada se inventa
    }
    let productChoiceGroups: ProductChoiceGroupRow[] = [];
    let productChoiceOptions: ProductChoiceOptionRow[] = [];
    let productChoiceVariantLimits: ProductChoiceVariantLimitRow[] = [];
    try {
      [productChoiceGroups, productChoiceOptions,
        productChoiceVariantLimits] = await Promise.all([
        listProductChoiceGroups(storeId),
        listProductChoiceOptions(storeId),
        listProductChoiceVariantLimits(storeId),
      ]);
    } catch {
      // sin migración 013: sin elecciones, nada se inventa
    }
    let invitations: InvitationRow[] = [];
    let memberDirectory: MemberDirectoryRow[] = [];
    let personasAvailable = true;
    try {
      [invitations, memberDirectory] = await Promise.all([
        listInvitations(storeId), listMemberDirectory(storeId),
      ]);
    } catch {
      personasAvailable = false;
    }
    return { store, branches, categories, products, inventory, customers,
      suppliers, operations, cashSessions, members, modules, operationItems,
      payments, inventoryMovements, cashMovements, loyaltyCards, auditLog,
      memberPermissions, restaurantTables, subscription,
      productVariants, productExtras, productChoiceGroups,
      productChoiceOptions, productChoiceVariantLimits,
      invitations, memberDirectory,
      personasAvailable };
  },
};
