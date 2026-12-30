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
  gastronomia: ['operations', 'operation_items', 'restaurant_tables',
    'recipe_ingredients', 'variant_recipe_factors', 'recipe_consumptions'],
  clientes: ['customers', 'loyalty_cards', 'loyalty_ledger'],
  proveedores: ['suppliers'],
  compras: ['purchases', 'purchase_items', 'purchase_payments'],
  gastos: ['expenses', 'expense_categories', 'recurring_expenses'],
  caja: ['cash_sessions', 'cash_movements'],
  personal: ['store_members', 'permissions', 'role_permissions',
    'profile_permissions', 'store_member_permissions', 'platform_admins',
    'store_invitations', 'user_profiles'],
  configuracion: ['stores', 'branches', 'store_modules', 'store_integrations'],
  planes: ['plans', 'plan_modules', 'store_subscriptions', 'store_modules'],
  agenda: ['appointment_services', 'appointment_professionals',
    'appointment_schedules', 'appointment_blocks', 'agenda_settings',
    'appointments'],
  alojamiento: ['lodging_units', 'lodging_settings', 'lodging_blocks',
    'lodging_reservations'],
  eventos: ['events', 'event_sessions', 'event_ticket_types',
    'event_settings', 'event_orders', 'event_tickets'],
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
  /** Capacidades extra de negocio mixto (migración 024). */
  extra_capabilities?: string[];
  prep_time_minutes?: number | null;
  contact_phone?: string | null; contact_whatsapp?: string | null;
  /** Portada/logo vista cliente (migración 014). */
  cover_image_url?: string | null; logo_image_url?: string | null;
  /** Política de faltante de receta (migración 018). */
  recipe_stock_policy?: 'avisar' | 'bloquear';
  /** Horario semanal e interruptor de emergencia (migración 022). */
  opening_hours?: unknown;
  open_override?: string;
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
  /** Insumo no vendible (migración 017); ausente antes de aplicarla. */
  is_supply?: boolean;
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
  /** Compra origen y costo unitario (migración 017). */
  purchase_id?: string | null; unit_cost?: number | null;
  /** Consumo de receta origen (migración 018). */
  recipe_consumption_id?: string | null;
}
export interface CashMovementRow {
  id: string; store_id: string; session_id: string;
  operation_id: string | null; movement_type: string; amount: number;
  reason: string; created_by: string | null; created_at: string;
  /** Origen financiero (migración 017). */
  purchase_id?: string | null; purchase_payment_id?: string | null;
  expense_id?: string | null;
}
/** Compra a proveedor (migración 017, Bloque C). */
export interface PurchaseRow {
  id: string; store_id: string; branch_id: string; supplier_id: string;
  folio: string; purchase_date: string;
  payment_method: 'efectivo' | 'transferencia' | 'credito';
  status: 'registrada' | 'cancelada';
  total: number; amount_paid: number; due_date: string | null;
  invoice_ref: string; notes: string;
  cancelled_at: string | null; cancel_reason: string;
  created_by: string | null; created_at: string;
}
export interface PurchaseItemRow {
  id: string; store_id: string; purchase_id: string; product_id: string;
  product_name: string; unit: string; is_supply: boolean;
  quantity: number; unit_cost: number; line_total: number;
}
export interface PurchasePaymentRow {
  id: string; store_id: string; purchase_id: string; amount: number;
  method: 'efectivo' | 'transferencia'; paid_on: string; notes: string;
  status: 'registrado' | 'revertido';
  created_by: string | null; created_at: string;
}
export interface ExpenseCategoryRow {
  id: string; store_id: string; name: string; sort_order: number;
  is_active: boolean;
}
export interface ExpenseRow {
  id: string; store_id: string; branch_id: string;
  category_id: string | null; category_name: string; concept: string;
  amount: number; expense_date: string;
  payment_method: 'efectivo' | 'transferencia' | 'tarjeta' | 'otro';
  notes: string; receipt_ref: string | null;
  status: 'registrado' | 'cancelado';
  recurring_template_id: string | null; period_key: string | null;
  cancelled_at: string | null; cancel_reason: string;
  created_by: string | null; created_at: string;
}
export interface RecurringExpenseRow {
  id: string; store_id: string; branch_id: string;
  category_id: string | null; category_name: string; concept: string;
  amount: number;
  payment_method: 'efectivo' | 'transferencia' | 'tarjeta' | 'otro';
  day_of_month: number; notes: string; is_active: boolean;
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
  /** Orden en la vista de mesas (migración 018). */
  sort_order?: number;
}
/** Ingrediente de receta (migración 018, Bloque D). */
export interface RecipeIngredientRow {
  id: string; store_id: string; product_id: string;
  variant_id: string | null; extra_id: string | null;
  choice_option_id: string | null;
  ingredient_product_id: string; quantity: number; unit: string;
  sort_order: number;
}
export interface VariantRecipeFactorRow {
  id: string; store_id: string; product_id: string;
  variant_id: string; factor: number;
}
export interface RecipeConsumptionRow {
  id: string; store_id: string; branch_id: string; operation_id: string;
  operation_item_id: string | null; product_id: string | null;
  ingredient_product_id: string;
  source: 'base' | 'variante' | 'extra' | 'eleccion';
  source_id: string | null; source_name: string;
  needed_quantity: number; deducted_quantity: number;
  shortfall_quantity: number; stock_unit: string;
  unit_cost: number | null; status: 'registrado' | 'revertido';
  created_at: string; reversed_at: string | null;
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
        .in('operation_type', ['pedido', 'cita', 'reservacion', 'boleto'])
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
 * Pedidos y citas en línea sin atender para la alarma del panel
 * (consulta periódica; RLS limita a la tienda del usuario: pedidos con
 * operations.read, citas con agenda.read desde la 019).
 */
export async function listUnacknowledgedOrders(
  storeId: string,
): Promise<OperationRow[]> {
  return unwrap(await client().from('operations').select('*')
    .eq('store_id', storeId)
    .in('channel', ['marketplace', 'agenda_en_linea',
      'alojamiento_en_linea', 'eventos_en_linea'])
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


// Bloque E: agenda y citas (migración 019) ---------------------------------
export interface AppointmentServiceRow {
  id: string; store_id: string; name: string; description: string;
  duration_minutes: number; price: number; image_ref: string | null;
  is_available: boolean; is_active: boolean; sort_order: number;
  created_at: string; updated_at: string;
}
export interface ProfessionalRow {
  id: string; store_id: string; branch_id: string; name: string;
  is_active: boolean; sort_order: number;
  created_at: string; updated_at: string;
}
export interface ProfessionalServiceRow {
  store_id: string; professional_id: string; service_id: string;
}
export interface ProfessionalScheduleRow {
  id: string; store_id: string; professional_id: string;
  weekday: number; start_time: string; end_time: string;
}
export interface ProfessionalBlockRow {
  id: string; store_id: string; professional_id: string;
  starts_at: string; ends_at: string; reason: string;
}
export interface AgendaSettingsRow {
  store_id: string; accepts_online_appointments: boolean;
  min_notice_minutes: number; horizon_days: number;
  cancel_notice_minutes: number; updated_at: string;
}
export interface AppointmentRow {
  id: string; store_id: string; branch_id: string; operation_id: string;
  service_id: string | null; professional_id: string;
  service_name: string; professional_name: string;
  duration_minutes: number; starts_at: string; ends_at: string;
  customer_note: string; private_note: string;
  channel: 'agenda_en_linea' | 'agenda_manual';
  created_at: string; updated_at: string;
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
  /** Bloque C (migración 017). Si aún no está aplicada,
   * finanzasAvailable=false y el panel avisa sin sustituir por demo. */
  purchases?: PurchaseRow[];
  purchaseItems?: PurchaseItemRow[];
  purchasePayments?: PurchasePaymentRow[];
  expenseCategories?: ExpenseCategoryRow[];
  expenses?: ExpenseRow[];
  recurringExpenses?: RecurringExpenseRow[];
  finanzasAvailable?: boolean;
  /** Bloque D (migración 018). Sin aplicarla, gastronomiaAvanzadaAvailable
   * =false: recetas/mesas avisan en español y nada se sustituye por demo.
   * Las mesas (restaurant_tables) existen desde la 002 y sí se leen. */
  recipeIngredients?: RecipeIngredientRow[];
  variantRecipeFactors?: VariantRecipeFactorRow[];
  recipeConsumptions?: RecipeConsumptionRow[];
  gastronomiaAvanzadaAvailable?: boolean;
  /** Bloque E (migración 019). Sin aplicarla, agendaAvailable=false:
   * la Agenda avisa en español y nada se sustituye por demo. */
  appointmentServices?: AppointmentServiceRow[];
  professionals?: ProfessionalRow[];
  professionalServices?: ProfessionalServiceRow[];
  professionalSchedules?: ProfessionalScheduleRow[];
  professionalBlocks?: ProfessionalBlockRow[];
  agendaSettings?: AgendaSettingsRow | null;
  appointments?: AppointmentRow[];
  agendaAvailable?: boolean;
  /** Bloque F (migración 020). Sin aplicarla,
   * alojamientoEventosAvailable=false: los paneles avisan en español. */
  lodgingUnits?: LodgingUnitRow[];
  lodgingSettings?: LodgingSettingsRow | null;
  lodgingBlocks?: LodgingBlockRow[];
  lodgingReservations?: LodgingReservationRow[];
  eventItems?: EventRow[];
  eventSessions?: EventSessionRow[];
  eventTicketTypes?: EventTicketTypeRow[];
  eventSettings?: EventSettingsRow | null;
  eventOrders?: EventOrderRow[];
  eventTickets?: EventTicketRow[];
  alojamientoEventosAvailable?: boolean;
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
    // Rendimiento móvil: TODAS las consultas salen en paralelo (antes eran
    // ~8 oleadas secuenciales por bloque y en datos móviles cada oleada es
    // un viaje de ida y vuelta). Los bloques opcionales conservan su
    // semántica: sin su migración llegan vacíos con su bandera en false y
    // el panel avisa en español; nunca se sustituyen por datos demo.
    // Ojo: sin permiso de lectura RLS devuelve [] (no error), así que un
    // staff sin compras.ver ve listas vacías, no un falso «falta migración».
    const optional = async <T,>(
      load: () => Promise<T>, fallback: T,
    ): Promise<{ value: T; available: boolean }> => {
      try {
        return { value: await load(), available: true };
      } catch {
        return { value: fallback, available: false };
      }
    };
    const operationsPromise = listPanelOperations(storeId);
    const [
      store, branches, categories, products, inventory, customers,
      suppliers, cashSessions, members, modules,
      payments, inventoryMovements, cashMovements, loyaltyCards, auditLog,
      memberPermissions, restaurantTables, subscription,
      variantsBlock, extrasBlock, choicesBlock, personasBlock,
      finanzasBlock, recetasBlock, agendaBlock, alojamientoBlock,
    ] = await Promise.all([
      getStore(storeId), listBranches(storeId), listCategories(storeId),
      listProducts(storeId), listInventory(storeId), listCustomers(storeId),
      listSuppliers(storeId),
      listCashSessions(storeId), listMembers(storeId),
      listStoreModules(storeId),
      listPayments(storeId), listInventoryMovements(storeId),
      listCashMovements(storeId), listLoyaltyCards(storeId),
      listAuditLog(storeId), listMemberPermissions(storeId),
      listRestaurantTables(storeId), listSubscription(storeId),
      // Bloque menú opcional (010/012/013): sin migración, sin inventar.
      optional(() => listProductVariants(storeId), [] as ProductVariantRow[]),
      optional(() => listProductExtras(storeId), [] as ProductExtraRow[]),
      optional(async () => {
        const [groups, options, limits] = await Promise.all([
          listProductChoiceGroups(storeId),
          listProductChoiceOptions(storeId),
          listProductChoiceVariantLimits(storeId),
        ]);
        return { groups, options, limits };
      }, {
        groups: [] as ProductChoiceGroupRow[],
        options: [] as ProductChoiceOptionRow[],
        limits: [] as ProductChoiceVariantLimitRow[],
      }),
      // Bloque B opcional (009 Personas).
      optional(async () => {
        const [invitations, memberDirectory] = await Promise.all([
          listInvitations(storeId), listMemberDirectory(storeId),
        ]);
        return { invitations, memberDirectory };
      }, {
        invitations: [] as InvitationRow[],
        memberDirectory: [] as MemberDirectoryRow[],
      }),
      // Bloque C opcional (017 compras/gastos).
      optional(async () => {
        const [purchases, purchaseItems, purchasePayments, expenseCategories,
          expenses, recurringExpenses] = await Promise.all([
          listPurchases(storeId), listPurchaseItems(storeId),
          listPurchasePayments(storeId), listExpenseCategories(storeId),
          listExpenses(storeId), listRecurringExpenses(storeId),
        ]);
        return {
          purchases, purchaseItems, purchasePayments, expenseCategories,
          expenses, recurringExpenses,
        };
      }, {
        purchases: [] as PurchaseRow[],
        purchaseItems: [] as PurchaseItemRow[],
        purchasePayments: [] as PurchasePaymentRow[],
        expenseCategories: [] as ExpenseCategoryRow[],
        expenses: [] as ExpenseRow[],
        recurringExpenses: [] as RecurringExpenseRow[],
      }),
      // Bloque D opcional (018 recetas/mesas).
      optional(async () => {
        const [recipeIngredients, variantRecipeFactors, recipeConsumptions] =
          await Promise.all([
            listRecipeIngredients(storeId),
            listVariantRecipeFactors(storeId),
            listRecipeConsumptions(storeId),
          ]);
        return { recipeIngredients, variantRecipeFactors, recipeConsumptions };
      }, {
        recipeIngredients: [] as RecipeIngredientRow[],
        variantRecipeFactors: [] as VariantRecipeFactorRow[],
        recipeConsumptions: [] as RecipeConsumptionRow[],
      }),
      // Bloque E opcional (019 agenda).
      optional(async () => {
        const [appointmentServices, professionals, professionalServices,
          professionalSchedules, professionalBlocks, appointments,
          agendaSettings] = await Promise.all([
          listAppointmentServices(storeId),
          listProfessionals(storeId),
          listProfessionalServices(storeId),
          listProfessionalSchedules(storeId),
          listProfessionalBlocks(storeId),
          listAppointments(storeId),
          getAgendaSettings(storeId),
        ]);
        return {
          appointmentServices, professionals, professionalServices,
          professionalSchedules, professionalBlocks, appointments,
          agendaSettings,
        };
      }, {
        appointmentServices: [] as AppointmentServiceRow[],
        professionals: [] as ProfessionalRow[],
        professionalServices: [] as ProfessionalServiceRow[],
        professionalSchedules: [] as ProfessionalScheduleRow[],
        professionalBlocks: [] as ProfessionalBlockRow[],
        appointments: [] as AppointmentRow[],
        agendaSettings: null as AgendaSettingsRow | null,
      }),
      // Bloque F opcional (020 alojamiento/eventos).
      optional(async () => {
        const [lodgingUnits, lodgingBlocks, lodgingReservations, eventItems,
          eventSessions, eventTicketTypes, eventOrders, eventTickets,
          lodgingSettings, eventSettings] = await Promise.all([
          listLodgingUnits(storeId),
          listLodgingBlocks(storeId),
          listLodgingReservations(storeId),
          listEvents(storeId),
          listEventSessions(storeId),
          listEventTicketTypes(storeId),
          listEventOrders(storeId),
          listEventTickets(storeId),
          getLodgingSettings(storeId),
          getEventSettings(storeId),
        ]);
        return {
          lodgingUnits, lodgingBlocks, lodgingReservations, eventItems,
          eventSessions, eventTicketTypes, eventOrders, eventTickets,
          lodgingSettings, eventSettings,
        };
      }, {
        lodgingUnits: [] as LodgingUnitRow[],
        lodgingBlocks: [] as LodgingBlockRow[],
        lodgingReservations: [] as LodgingReservationRow[],
        eventItems: [] as EventRow[],
        eventSessions: [] as EventSessionRow[],
        eventTicketTypes: [] as EventTicketTypeRow[],
        eventOrders: [] as EventOrderRow[],
        eventTickets: [] as EventTicketRow[],
        lodgingSettings: null as LodgingSettingsRow | null,
        eventSettings: null as EventSettingsRow | null,
      }),
    ]);
    const operations = await operationsPromise;
    const operationItems = await listOperationItemsFor(
      storeId, operations.map((o) => o.id));
    return { store, branches, categories, products, inventory, customers,
      suppliers, operations, cashSessions, members, modules, operationItems,
      payments, inventoryMovements, cashMovements, loyaltyCards, auditLog,
      memberPermissions, restaurantTables, subscription,
      productVariants: variantsBlock.value,
      productExtras: extrasBlock.value,
      productChoiceGroups: choicesBlock.value.groups,
      productChoiceOptions: choicesBlock.value.options,
      productChoiceVariantLimits: choicesBlock.value.limits,
      invitations: personasBlock.value.invitations,
      memberDirectory: personasBlock.value.memberDirectory,
      personasAvailable: personasBlock.available,
      purchases: finanzasBlock.value.purchases,
      purchaseItems: finanzasBlock.value.purchaseItems,
      purchasePayments: finanzasBlock.value.purchasePayments,
      expenseCategories: finanzasBlock.value.expenseCategories,
      expenses: finanzasBlock.value.expenses,
      recurringExpenses: finanzasBlock.value.recurringExpenses,
      finanzasAvailable: finanzasBlock.available,
      recipeIngredients: recetasBlock.value.recipeIngredients,
      variantRecipeFactors: recetasBlock.value.variantRecipeFactors,
      recipeConsumptions: recetasBlock.value.recipeConsumptions,
      gastronomiaAvanzadaAvailable: recetasBlock.available,
      appointmentServices: agendaBlock.value.appointmentServices,
      professionals: agendaBlock.value.professionals,
      professionalServices: agendaBlock.value.professionalServices,
      professionalSchedules: agendaBlock.value.professionalSchedules,
      professionalBlocks: agendaBlock.value.professionalBlocks,
      agendaSettings: agendaBlock.value.agendaSettings,
      appointments: agendaBlock.value.appointments,
      agendaAvailable: agendaBlock.available,
      lodgingUnits: alojamientoBlock.value.lodgingUnits,
      lodgingSettings: alojamientoBlock.value.lodgingSettings,
      lodgingBlocks: alojamientoBlock.value.lodgingBlocks,
      lodgingReservations: alojamientoBlock.value.lodgingReservations,
      eventItems: alojamientoBlock.value.eventItems,
      eventSessions: alojamientoBlock.value.eventSessions,
      eventTicketTypes: alojamientoBlock.value.eventTicketTypes,
      eventSettings: alojamientoBlock.value.eventSettings,
      eventOrders: alojamientoBlock.value.eventOrders,
      eventTickets: alojamientoBlock.value.eventTickets,
      alojamientoEventosAvailable: alojamientoBlock.available };
  },
};

// Bloque C: compras, gastos y rentabilidad (migración 017) -------------------
export async function listPurchases(
  storeId: string,
): Promise<PurchaseRow[]> {
  return unwrap(await client().from('purchases').select('*')
    .eq('store_id', storeId).order('purchase_date', { ascending: false })
    .limit(1000));
}
export async function listPurchaseItems(
  storeId: string,
): Promise<PurchaseItemRow[]> {
  return unwrap(await client().from('purchase_items').select('*')
    .eq('store_id', storeId).limit(5000));
}
export async function listPurchasePayments(
  storeId: string,
): Promise<PurchasePaymentRow[]> {
  return unwrap(await client().from('purchase_payments').select('*')
    .eq('store_id', storeId).order('paid_on', { ascending: false })
    .limit(1000));
}
export async function listExpenseCategories(
  storeId: string,
): Promise<ExpenseCategoryRow[]> {
  return unwrap(await client().from('expense_categories').select('*')
    .eq('store_id', storeId).order('sort_order').order('name'));
}
export async function listExpenses(storeId: string): Promise<ExpenseRow[]> {
  return unwrap(await client().from('expenses').select('*')
    .eq('store_id', storeId).order('expense_date', { ascending: false })
    .limit(1000));
}
export async function listRecurringExpenses(
  storeId: string,
): Promise<RecurringExpenseRow[]> {
  return unwrap(await client().from('recurring_expenses').select('*')
    .eq('store_id', storeId).order('concept'));
}

export interface PurchaseItemRpcInput {
  product_id?: string | null; name?: string; unit?: string;
  is_supply?: boolean; price?: number;
  quantity: number; unit_cost: number;
}

/** Compra con recepción inmediata (RPC atómica e idempotente, 017). */
export async function registerPurchase(input: {
  storeId: string; branchId: string;
  supplierId?: string | null; supplierName?: string;
  purchaseDate: string;
  paymentMethod: 'efectivo' | 'transferencia' | 'credito';
  dueDate?: string | null; invoiceRef?: string; notes?: string;
  items: PurchaseItemRpcInput[]; idempotencyKey: string;
}): Promise<{
  purchase_id: string; folio: string; total: number; balance: number;
  supplier_id: string; cash_movement: boolean;
  idempotent_replay: boolean;
}> {
  return unwrap(await client().rpc('register_purchase', {
    p_store_id: input.storeId,
    p_branch_id: input.branchId,
    p_supplier_id: input.supplierId ?? null,
    p_supplier_name: input.supplierName ?? null,
    p_purchase_date: input.purchaseDate,
    p_payment_method: input.paymentMethod,
    p_due_date: input.dueDate ?? null,
    p_invoice_ref: input.invoiceRef ?? '',
    p_notes: input.notes ?? '',
    p_items: input.items,
    p_idempotency_key: input.idempotencyKey,
  }));
}

export async function registerPurchasePayment(input: {
  purchaseId: string; amount: number;
  method: 'efectivo' | 'transferencia'; paidOn: string;
  notes?: string; idempotencyKey: string;
}): Promise<{
  payment_id: string; purchase_id: string; amount: number;
  balance: number; idempotent_replay: boolean;
}> {
  return unwrap(await client().rpc('register_purchase_payment', {
    p_purchase_id: input.purchaseId,
    p_amount: input.amount,
    p_method: input.method,
    p_paid_on: input.paidOn,
    p_notes: input.notes ?? '',
    p_idempotency_key: input.idempotencyKey,
  }));
}

export async function cancelPurchase(
  purchaseId: string, reason: string,
): Promise<{ purchase_id: string; folio: string; status: string;
  cash_reversed: number }> {
  return unwrap(await client().rpc('cancel_purchase', {
    p_purchase_id: purchaseId, p_reason: reason,
  }));
}

export async function registerExpense(input: {
  storeId: string; branchId: string;
  categoryId?: string | null; categoryName?: string; concept?: string;
  amount: number; expenseDate: string;
  paymentMethod: 'efectivo' | 'transferencia' | 'tarjeta' | 'otro';
  notes?: string; receiptRef?: string | null; idempotencyKey: string;
}): Promise<{ expense_id: string; amount: number;
  idempotent_replay: boolean }> {
  return unwrap(await client().rpc('register_expense', {
    p_store_id: input.storeId,
    p_branch_id: input.branchId,
    p_category_id: input.categoryId ?? null,
    p_category_name: input.categoryName ?? null,
    p_concept: input.concept ?? '',
    p_amount: input.amount,
    p_expense_date: input.expenseDate,
    p_payment_method: input.paymentMethod,
    p_notes: input.notes ?? '',
    p_receipt_ref: input.receiptRef ?? null,
    p_idempotency_key: input.idempotencyKey,
  }));
}

export async function cancelExpense(
  expenseId: string, reason: string,
): Promise<{ expense_id: string; status: string;
  cash_reversed: number }> {
  return unwrap(await client().rpc('cancel_expense', {
    p_expense_id: expenseId, p_reason: reason,
  }));
}

export async function registerRecurringExpense(
  templateId: string, periodKey: string,
): Promise<{ expense_id: string; amount: number; period_key: string;
  idempotent_replay: boolean }> {
  return unwrap(await client().rpc('register_recurring_expense', {
    p_template_id: templateId, p_period_key: periodKey,
  }));
}

/** Categoría de gasto: crear/renombrar/desactivar (RLS expenses.write). */
export async function upsertExpenseCategory(input: {
  id?: string; storeId: string; name: string;
  sortOrder?: number; isActive?: boolean;
}): Promise<ExpenseCategoryRow> {
  const row: Record<string, unknown> = {
    store_id: input.storeId, name: input.name,
    sort_order: input.sortOrder ?? 99,
    is_active: input.isActive ?? true,
  };
  if (input.id) row.id = input.id;
  return unwrap(await client().from('expense_categories')
    .upsert(row).select('*').single());
}

/** Plantilla recurrente: crear/editar/desactivar (RLS expenses.write). */
export async function upsertRecurringExpense(input: {
  id?: string; storeId: string; branchId: string;
  categoryId?: string | null; categoryName: string; concept: string;
  amount: number;
  paymentMethod: 'efectivo' | 'transferencia' | 'tarjeta' | 'otro';
  dayOfMonth: number; notes?: string; isActive?: boolean;
  createdBy?: string;
}): Promise<RecurringExpenseRow> {
  const row: Record<string, unknown> = {
    store_id: input.storeId, branch_id: input.branchId,
    category_id: input.categoryId ?? null,
    category_name: input.categoryName, concept: input.concept,
    amount: input.amount, payment_method: input.paymentMethod,
    day_of_month: input.dayOfMonth, notes: input.notes ?? '',
    is_active: input.isActive ?? true,
  };
  if (input.id) row.id = input.id;
  else if (input.createdBy) row.created_by = input.createdBy;
  return unwrap(await client().from('recurring_expenses')
    .upsert(row).select('*').single());
}

// Bloque D: recetas, descuento de insumos y mesas (migración 018) -----------
export async function listRecipeIngredients(
  storeId: string,
): Promise<RecipeIngredientRow[]> {
  return unwrap(await client().from('recipe_ingredients').select('*')
    .eq('store_id', storeId).order('sort_order').limit(5000));
}
export async function listVariantRecipeFactors(
  storeId: string,
): Promise<VariantRecipeFactorRow[]> {
  return unwrap(await client().from('variant_recipe_factors').select('*')
    .eq('store_id', storeId).limit(2000));
}
export async function listRecipeConsumptions(
  storeId: string,
): Promise<RecipeConsumptionRow[]> {
  return unwrap(await client().from('recipe_consumptions').select('*')
    .eq('store_id', storeId).order('created_at', { ascending: false })
    .limit(1000));
}

/**
 * Guarda (reemplaza) la receta de un destino por RPC atómica (018):
 * base, una variante (+ factor), un extra o una opción de elección.
 * Lista vacía quita la receta de ese destino. Permiso en BD:
 * products.write. Sin la migración, error claro en español.
 */
export async function saveRecipe(input: {
  storeId: string; productId: string;
  variantId?: string | null; extraId?: string | null;
  choiceOptionId?: string | null; factor?: number | null;
  ingredients: {
    ingredient_product_id: string; quantity: number; unit: string;
  }[];
}): Promise<{ product_id: string; ingredients: number }> {
  const result = await client().rpc('save_recipe', {
    p_store_id: input.storeId,
    p_product_id: input.productId,
    p_variant_id: input.variantId ?? null,
    p_extra_id: input.extraId ?? null,
    p_choice_option_id: input.choiceOptionId ?? null,
    p_factor: input.factor ?? null,
    p_ingredients: input.ingredients,
  });
  if (result.error) {
    if (/does not exist|schema cache|could not find/i
      .test(result.error.message)) {
      throw new Error('Las recetas aún no están activadas en el servidor '
        + '(falta aplicar la migración 018). No se guardó nada.');
    }
    throw new Error(friendlySupabaseError(result.error.message));
  }
  return result.data as { product_id: string; ingredients: number };
}

/** Mesa del salón: crear/editar/desactivar (RLS settings.write, 002/018). */
export async function upsertRestaurantTable(input: {
  id?: string; storeId: string; branchId: string; name: string;
  capacity?: number; isActive?: boolean; sortOrder?: number;
}): Promise<RestaurantTableRow> {
  const row: Record<string, unknown> = {
    store_id: input.storeId, branch_id: input.branchId, name: input.name,
    capacity: input.capacity ?? 2, is_active: input.isActive ?? true,
  };
  if (input.sortOrder !== undefined) row.sort_order = input.sortOrder;
  if (input.id) row.id = input.id;
  const result = await client().from('restaurant_tables')
    .upsert(row).select('*').single();
  if (result.error && input.sortOrder !== undefined
      && /sort_order|schema cache/i.test(result.error.message)) {
    // Sin la 018 la mesa se guarda sin orden; la vista ordena por nombre.
    delete row.sort_order;
    return unwrap(await client().from('restaurant_tables')
      .upsert(row).select('*').single());
  }
  return unwrap(result);
}

/** Política de faltante de insumos (stores.recipe_stock_policy, 018). */
export async function setRecipeStockPolicy(
  storeId: string, policy: 'avisar' | 'bloquear',
): Promise<void> {
  const result = await client().from('stores')
    .update({ recipe_stock_policy: policy }).eq('id', storeId)
    .select('id').single();
  if (result.error) {
    if (/recipe_stock_policy|schema cache|does not exist/i
      .test(result.error.message)) {
      throw new Error('Esta opción aún no está activada en el servidor '
        + '(falta aplicar la migración 018). No se guardó nada.');
    }
    throw new Error(friendlySupabaseError(result.error.message));
  }
}

// Bloque E: agenda y citas (migración 019) -----------------------------------
// Configuración y citas se escriben SOLO por RPC validadas (RLS de lectura
// con agenda.read; sin escritura directa). Sin la 019, error claro en
// español y no se finge guardar nada.
export const AGENDA_MISSING_MESSAGE =
  'La agenda aún no está activada en el servidor (falta aplicar la '
  + 'migración 019). No se guardó nada.';

function agendaRpcError(error: { message: string }): Error {
  if (/does not exist|schema cache|could not find/i.test(error.message)) {
    return new Error(AGENDA_MISSING_MESSAGE);
  }
  return new Error(friendlySupabaseError(error.message));
}

async function agendaRpc<T>(
  name: string, args: Record<string, unknown>,
): Promise<T> {
  const result = await client().rpc(name, args);
  if (result.error) throw agendaRpcError(result.error);
  return result.data as T;
}

export async function listAppointmentServices(
  storeId: string,
): Promise<AppointmentServiceRow[]> {
  return unwrap(await client().from('appointment_services').select('*')
    .eq('store_id', storeId).order('sort_order').order('name').limit(500));
}
export async function listProfessionals(
  storeId: string,
): Promise<ProfessionalRow[]> {
  return unwrap(await client().from('appointment_professionals').select('*')
    .eq('store_id', storeId).order('sort_order').order('name').limit(500));
}
export async function listProfessionalServices(
  storeId: string,
): Promise<ProfessionalServiceRow[]> {
  return unwrap(await client().from('appointment_professional_services')
    .select('*').eq('store_id', storeId).limit(5000));
}
export async function listProfessionalSchedules(
  storeId: string,
): Promise<ProfessionalScheduleRow[]> {
  return unwrap(await client().from('appointment_schedules').select('*')
    .eq('store_id', storeId).order('weekday').order('start_time')
    .limit(2000));
}
export async function listProfessionalBlocks(
  storeId: string,
): Promise<ProfessionalBlockRow[]> {
  return unwrap(await client().from('appointment_blocks').select('*')
    .eq('store_id', storeId).order('starts_at').limit(2000));
}
export async function getAgendaSettings(
  storeId: string,
): Promise<AgendaSettingsRow | null> {
  const rows = unwrap(await client().from('agenda_settings').select('*')
    .eq('store_id', storeId).limit(1));
  return rows[0] ?? null;
}
export async function listAppointments(
  storeId: string,
): Promise<AppointmentRow[]> {
  return unwrap(await client().from('appointments').select('*')
    .eq('store_id', storeId).order('starts_at', { ascending: false })
    .limit(1000));
}

export interface SaveAppointmentServiceResult {
  service_id: string; name: string; is_available: boolean;
}
export async function saveAppointmentService(input: {
  storeId: string; serviceId?: string | null; name: string;
  description?: string; durationMinutes: number; price: number;
  imageRef?: string | null; available: boolean; active?: boolean;
  sortOrder?: number;
}): Promise<SaveAppointmentServiceResult> {
  return agendaRpc('save_appointment_service', {
    p_store_id: input.storeId,
    p_service_id: input.serviceId ?? null,
    p_name: input.name,
    p_description: input.description ?? '',
    p_duration_minutes: input.durationMinutes,
    p_price: input.price,
    p_image_ref: input.imageRef ?? null,
    p_is_available: input.available,
    p_is_active: input.active ?? true,
    p_sort_order: input.sortOrder ?? 99,
  });
}

export async function saveProfessional(input: {
  storeId: string; branchId: string; professionalId?: string | null;
  name: string; serviceIds: string[]; active?: boolean; sortOrder?: number;
}): Promise<{ professional_id: string; name: string }> {
  return agendaRpc('save_appointment_professional', {
    p_store_id: input.storeId,
    p_branch_id: input.branchId,
    p_professional_id: input.professionalId ?? null,
    p_name: input.name,
    p_service_ids: input.serviceIds,
    p_is_active: input.active ?? true,
    p_sort_order: input.sortOrder ?? 99,
  });
}

/** Reemplaza el horario semanal completo del profesional (RPC atómica). */
export async function saveProfessionalSchedule(input: {
  storeId: string; professionalId: string;
  ranges: { weekday: number; start_time: string; end_time: string }[];
}): Promise<{ professional_id: string; ranges: number }> {
  return agendaRpc('save_appointment_schedule', {
    p_store_id: input.storeId,
    p_professional_id: input.professionalId,
    p_ranges: input.ranges,
  });
}

export async function saveProfessionalBlock(input: {
  storeId: string; professionalId: string; blockId?: string | null;
  startsAt: string; endsAt: string; reason?: string;
}): Promise<{ block_id: string }> {
  return agendaRpc('save_appointment_block', {
    p_store_id: input.storeId,
    p_professional_id: input.professionalId,
    p_block_id: input.blockId ?? null,
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_reason: input.reason ?? '',
  });
}

export async function deleteProfessionalBlock(input: {
  storeId: string; blockId: string;
}): Promise<{ block_id: string; deleted: boolean }> {
  return agendaRpc('delete_appointment_block', {
    p_store_id: input.storeId, p_block_id: input.blockId,
  });
}

export async function saveAgendaSettings(input: {
  storeId: string; acceptsOnlineAppointments: boolean;
  minNoticeMinutes: number; horizonDays: number; cancelNoticeMinutes: number;
}): Promise<AgendaSettingsRow> {
  return agendaRpc('save_agenda_settings', {
    p_store_id: input.storeId,
    p_accepts_online_appointments: input.acceptsOnlineAppointments,
    p_min_notice_minutes: input.minNoticeMinutes,
    p_horizon_days: input.horizonDays,
    p_cancel_notice_minutes: input.cancelNoticeMinutes,
  });
}

/** Plantilla de arranque: servicios $0/no disponibles (nada como real). */
export async function applyAgendaTemplate(input: {
  storeId: string; templateId: string;
}): Promise<{ template: string; services_created: number;
  services: { id: string; name: string }[] }> {
  return agendaRpc('apply_agenda_template', {
    p_store_id: input.storeId, p_template_id: input.templateId,
  });
}

export interface ManualAppointmentResult {
  appointment_id: string; operation_id: string; folio: string;
  tracking_code: string; status: string; service_name: string;
  professional_id: string; professional_name: string;
  starts_at: string; ends_at: string; total: number;
  idempotent_replay: boolean;
}
/** Cita manual (teléfono/presencial): nace aceptada, valida choque. */
export async function createManualAppointment(input: {
  storeId: string; branchId: string; serviceId: string;
  professionalId?: string | null; startsAt: string;
  customerName: string; customerPhone: string;
  paymentMethod: string; note?: string; idempotencyKey: string;
}): Promise<ManualAppointmentResult> {
  return agendaRpc('create_manual_appointment', {
    p_store_id: input.storeId,
    p_branch_id: input.branchId,
    p_service_id: input.serviceId,
    p_professional_id: input.professionalId ?? null,
    p_starts_at: input.startsAt,
    p_customer_name: input.customerName,
    p_customer_phone: input.customerPhone,
    p_payment_method: input.paymentMethod,
    p_note: input.note ?? '',
    p_idempotency_key: input.idempotencyKey,
  });
}

export async function rescheduleAppointment(input: {
  appointmentId: string; startsAt: string;
  professionalId?: string | null;
}): Promise<{ appointment_id: string; operation_id: string;
  starts_at: string; ends_at: string; professional_name: string }> {
  return agendaRpc('reschedule_appointment', {
    p_appointment_id: input.appointmentId,
    p_starts_at: input.startsAt,
    p_professional_id: input.professionalId ?? null,
  });
}

/** Nota privada mínima del negocio (nunca visible al cliente). */
export async function updateAppointmentPrivateNote(input: {
  appointmentId: string; privateNote: string;
}): Promise<{ appointment_id: string; saved: boolean }> {
  return agendaRpc('update_appointment_private_note', {
    p_appointment_id: input.appointmentId,
    p_private_note: input.privateNote,
  });
}

// Bloque F: alojamiento y eventos (migración 020) ----------------------------
// Configuración, reservaciones y boletos se escriben SOLO por RPC validadas
// (RLS de lectura con lodging.read/events.read; sin escritura directa).
// Sin la 020, error claro en español y no se finge guardar nada.
export const ALOJAMIENTO_EVENTOS_MISSING_MESSAGE =
  'Alojamiento y eventos aún no están activados en el servidor (falta '
  + 'aplicar la migración 020). No se guardó nada.';

function bookingRpcError(error: { message: string }): Error {
  if (/does not exist|schema cache|could not find/i.test(error.message)) {
    return new Error(ALOJAMIENTO_EVENTOS_MISSING_MESSAGE);
  }
  return new Error(friendlySupabaseError(error.message));
}

async function bookingRpc<T>(
  name: string, args: Record<string, unknown>,
): Promise<T> {
  const result = await client().rpc(name, args);
  if (result.error) throw bookingRpcError(result.error);
  return result.data as T;
}

export interface LodgingUnitRow {
  id: string; store_id: string; branch_id: string; name: string;
  description: string; capacity_guests: number; nightly_rate: number;
  quantity: number; image_ref: string | null; is_available: boolean;
  is_active: boolean; sort_order: number;
  created_at: string; updated_at: string;
}
export interface LodgingSettingsRow {
  store_id: string; accepts_online: boolean;
  checkin_time: string; checkout_time: string;
  min_nights: number; max_nights: number; min_notice_days: number;
  horizon_days: number; cancel_notice_hours: number;
  deposit_type: 'ninguno' | 'porcentaje' | 'monto';
  deposit_value: number; updated_at: string;
}
export interface LodgingBlockRow {
  id: string; store_id: string; unit_id: string;
  starts_on: string; ends_on: string; quantity: number; reason: string;
}
export interface LodgingReservationRow {
  id: string; store_id: string; branch_id: string; operation_id: string;
  unit_id: string | null; unit_name: string;
  check_in: string; check_out: string; nights: number; guests: number;
  nightly_rate: number; deposit_due: number;
  customer_note: string; private_note: string;
  channel: 'alojamiento_en_linea' | 'alojamiento_manual';
  created_at: string; updated_at: string;
}
export interface EventRow {
  id: string; store_id: string; branch_id: string; name: string;
  description: string; venue: string; image_ref: string | null;
  is_available: boolean; is_active: boolean; sort_order: number;
  created_at: string; updated_at: string;
}
export interface EventSessionRow {
  id: string; store_id: string; event_id: string;
  starts_at: string; ends_at: string; capacity_total: number;
  is_available: boolean; is_active: boolean;
}
export interface EventTicketTypeRow {
  id: string; store_id: string; event_id: string; name: string;
  price: number; quota_per_session: number; is_available: boolean;
  is_active: boolean; sort_order: number;
}
export interface EventSettingsRow {
  store_id: string; accepts_online: boolean;
  min_notice_hours: number; horizon_days: number;
  cancel_notice_hours: number; updated_at: string;
}
export interface EventOrderRow {
  id: string; store_id: string; branch_id: string; operation_id: string;
  event_id: string | null; session_id: string | null;
  event_name: string; venue: string;
  session_starts_at: string; session_ends_at: string;
  customer_note: string; private_note: string;
  channel: 'eventos_en_linea' | 'eventos_manual';
  created_at: string; updated_at: string;
}
export interface EventTicketRow {
  id: string; store_id: string; order_id: string; operation_id: string;
  ticket_type_id: string | null; type_name: string; price: number;
  access_code: string; entered_at: string | null;
  entered_by: string | null; created_at: string;
}

export async function listLodgingUnits(
  storeId: string,
): Promise<LodgingUnitRow[]> {
  return unwrap(await client().from('lodging_units').select('*')
    .eq('store_id', storeId).order('sort_order').order('name').limit(500));
}
export async function getLodgingSettings(
  storeId: string,
): Promise<LodgingSettingsRow | null> {
  const rows = unwrap(await client().from('lodging_settings').select('*')
    .eq('store_id', storeId).limit(1));
  return rows[0] ?? null;
}
export async function listLodgingBlocks(
  storeId: string,
): Promise<LodgingBlockRow[]> {
  return unwrap(await client().from('lodging_blocks').select('*')
    .eq('store_id', storeId).order('starts_on').limit(2000));
}
export async function listLodgingReservations(
  storeId: string,
): Promise<LodgingReservationRow[]> {
  return unwrap(await client().from('lodging_reservations').select('*')
    .eq('store_id', storeId).order('check_in', { ascending: false })
    .limit(1000));
}
export async function listEvents(storeId: string): Promise<EventRow[]> {
  return unwrap(await client().from('events').select('*')
    .eq('store_id', storeId).order('sort_order').order('name').limit(500));
}
export async function listEventSessions(
  storeId: string,
): Promise<EventSessionRow[]> {
  return unwrap(await client().from('event_sessions').select('*')
    .eq('store_id', storeId).order('starts_at').limit(2000));
}
export async function listEventTicketTypes(
  storeId: string,
): Promise<EventTicketTypeRow[]> {
  return unwrap(await client().from('event_ticket_types').select('*')
    .eq('store_id', storeId).order('sort_order').order('name')
    .limit(2000));
}
export async function getEventSettings(
  storeId: string,
): Promise<EventSettingsRow | null> {
  const rows = unwrap(await client().from('event_settings').select('*')
    .eq('store_id', storeId).limit(1));
  return rows[0] ?? null;
}
export async function listEventOrders(
  storeId: string,
): Promise<EventOrderRow[]> {
  return unwrap(await client().from('event_orders').select('*')
    .eq('store_id', storeId)
    .order('session_starts_at', { ascending: false }).limit(1000));
}
export async function listEventTickets(
  storeId: string,
): Promise<EventTicketRow[]> {
  return unwrap(await client().from('event_tickets').select('*')
    .eq('store_id', storeId).order('created_at').limit(5000));
}

export async function saveLodgingUnit(input: {
  storeId: string; branchId: string; unitId?: string | null;
  name: string; description?: string; capacityGuests: number;
  nightlyRate: number; quantity: number; imageRef?: string | null;
  available: boolean; active?: boolean; sortOrder?: number;
}): Promise<{ unit_id: string; name: string; is_available: boolean }> {
  return bookingRpc('save_lodging_unit', {
    p_store_id: input.storeId,
    p_branch_id: input.branchId,
    p_unit_id: input.unitId ?? null,
    p_name: input.name,
    p_description: input.description ?? '',
    p_capacity_guests: input.capacityGuests,
    p_nightly_rate: input.nightlyRate,
    p_quantity: input.quantity,
    p_image_ref: input.imageRef ?? null,
    p_is_available: input.available,
    p_is_active: input.active ?? true,
    p_sort_order: input.sortOrder ?? 99,
  });
}

export async function saveLodgingSettings(input: {
  storeId: string; acceptsOnline: boolean;
  checkinTime: string; checkoutTime: string;
  minNights: number; maxNights: number; minNoticeDays: number;
  horizonDays: number; cancelNoticeHours: number;
  depositType: 'ninguno' | 'porcentaje' | 'monto'; depositValue: number;
}): Promise<LodgingSettingsRow> {
  return bookingRpc('save_lodging_settings', {
    p_store_id: input.storeId,
    p_accepts_online: input.acceptsOnline,
    p_checkin_time: input.checkinTime,
    p_checkout_time: input.checkoutTime,
    p_min_nights: input.minNights,
    p_max_nights: input.maxNights,
    p_min_notice_days: input.minNoticeDays,
    p_horizon_days: input.horizonDays,
    p_cancel_notice_hours: input.cancelNoticeHours,
    p_deposit_type: input.depositType,
    p_deposit_value: input.depositValue,
  });
}

export async function saveLodgingBlock(input: {
  storeId: string; unitId: string; blockId?: string | null;
  startsOn: string; endsOn: string; quantity: number; reason?: string;
}): Promise<{ block_id: string }> {
  return bookingRpc('save_lodging_block', {
    p_store_id: input.storeId,
    p_unit_id: input.unitId,
    p_block_id: input.blockId ?? null,
    p_starts_on: input.startsOn,
    p_ends_on: input.endsOn,
    p_quantity: input.quantity,
    p_reason: input.reason ?? '',
  });
}

export async function deleteLodgingBlock(input: {
  storeId: string; blockId: string;
}): Promise<{ block_id: string; deleted: boolean }> {
  return bookingRpc('delete_lodging_block', {
    p_store_id: input.storeId, p_block_id: input.blockId,
  });
}

/** Plantilla de arranque: unidades $0/no disponibles (nada como real). */
export async function applyLodgingTemplate(input: {
  storeId: string; branchId: string; templateId: string;
}): Promise<{ template: string; units_created: number;
  units: { id: string; name: string }[] }> {
  return bookingRpc('apply_lodging_template', {
    p_store_id: input.storeId, p_branch_id: input.branchId,
    p_template_id: input.templateId,
  });
}

export interface ManualLodgingResult {
  reservation_id: string; operation_id: string; folio: string;
  tracking_code: string; status: string; unit_name: string;
  check_in: string; check_out: string; nights: number; guests: number;
  total: number; deposit_due: number; balance_due: number;
  idempotent_replay: boolean;
}
/** Reservación manual (teléfono/presencial): nace aceptada. */
export async function createManualLodgingReservation(input: {
  storeId: string; branchId: string; unitId: string;
  checkIn: string; checkOut: string; guests: number;
  customerName: string; customerPhone: string;
  paymentMethod: string; note?: string; idempotencyKey: string;
}): Promise<ManualLodgingResult> {
  return bookingRpc('create_manual_lodging_reservation', {
    p_store_id: input.storeId,
    p_branch_id: input.branchId,
    p_unit_id: input.unitId,
    p_check_in: input.checkIn,
    p_check_out: input.checkOut,
    p_guests: input.guests,
    p_customer_name: input.customerName,
    p_customer_phone: input.customerPhone,
    p_payment_method: input.paymentMethod,
    p_note: input.note ?? '',
    p_idempotency_key: input.idempotencyKey,
  });
}

export async function updateLodgingPrivateNote(input: {
  reservationId: string; privateNote: string;
}): Promise<{ reservation_id: string; saved: boolean }> {
  return bookingRpc('update_lodging_private_note', {
    p_reservation_id: input.reservationId,
    p_private_note: input.privateNote,
  });
}

export async function saveEvent(input: {
  storeId: string; branchId: string; eventId?: string | null;
  name: string; description?: string; venue?: string;
  imageRef?: string | null; available: boolean; active?: boolean;
  sortOrder?: number;
}): Promise<{ event_id: string; name: string; is_available: boolean }> {
  return bookingRpc('save_event', {
    p_store_id: input.storeId,
    p_branch_id: input.branchId,
    p_event_id: input.eventId ?? null,
    p_name: input.name,
    p_description: input.description ?? '',
    p_venue: input.venue ?? '',
    p_image_ref: input.imageRef ?? null,
    p_is_available: input.available,
    p_is_active: input.active ?? true,
    p_sort_order: input.sortOrder ?? 99,
  });
}

export async function saveEventSession(input: {
  storeId: string; eventId: string; sessionId?: string | null;
  startsAt: string; endsAt: string; capacityTotal: number;
  available: boolean; active?: boolean;
}): Promise<{ session_id: string; starts_at: string }> {
  return bookingRpc('save_event_session', {
    p_store_id: input.storeId,
    p_event_id: input.eventId,
    p_session_id: input.sessionId ?? null,
    p_starts_at: input.startsAt,
    p_ends_at: input.endsAt,
    p_capacity_total: input.capacityTotal,
    p_is_available: input.available,
    p_is_active: input.active ?? true,
  });
}

export async function saveEventTicketType(input: {
  storeId: string; eventId: string; ticketTypeId?: string | null;
  name: string; price: number; quotaPerSession: number;
  available: boolean; active?: boolean; sortOrder?: number;
}): Promise<{ ticket_type_id: string; name: string;
  is_available: boolean }> {
  return bookingRpc('save_event_ticket_type', {
    p_store_id: input.storeId,
    p_event_id: input.eventId,
    p_ticket_type_id: input.ticketTypeId ?? null,
    p_name: input.name,
    p_price: input.price,
    p_quota_per_session: input.quotaPerSession,
    p_is_available: input.available,
    p_is_active: input.active ?? true,
    p_sort_order: input.sortOrder ?? 99,
  });
}

export async function saveEventSettings(input: {
  storeId: string; acceptsOnline: boolean;
  minNoticeHours: number; horizonDays: number; cancelNoticeHours: number;
}): Promise<EventSettingsRow> {
  return bookingRpc('save_event_settings', {
    p_store_id: input.storeId,
    p_accepts_online: input.acceptsOnline,
    p_min_notice_hours: input.minNoticeHours,
    p_horizon_days: input.horizonDays,
    p_cancel_notice_hours: input.cancelNoticeHours,
  });
}

/** Plantilla de arranque: evento/boletos $0/no disponibles, sin sesión. */
export async function applyEventTemplate(input: {
  storeId: string; branchId: string; templateId: string;
}): Promise<{ template: string; event_id: string; created: number }> {
  return bookingRpc('apply_event_template', {
    p_store_id: input.storeId, p_branch_id: input.branchId,
    p_template_id: input.templateId,
  });
}

export interface ManualEventOrderResult {
  order_id: string; operation_id: string; folio: string;
  tracking_code: string; status: string; event_name: string;
  session_starts_at: string; total: number; balance_due: number;
  tickets: { ticket_id: string; type_name: string; price: number;
    access_code: string; entered_at: string | null }[];
  idempotent_replay: boolean;
}
/** Venta manual en taquilla: nace aceptada, valida cupo igual. */
export async function createManualEventOrder(input: {
  storeId: string; branchId: string; sessionId: string;
  selections: { ticket_type_id: string; quantity: number }[];
  customerName: string; customerPhone: string;
  paymentMethod: string; note?: string; idempotencyKey: string;
}): Promise<ManualEventOrderResult> {
  return bookingRpc('create_manual_event_order', {
    p_store_id: input.storeId,
    p_branch_id: input.branchId,
    p_session_id: input.sessionId,
    p_selections: input.selections,
    p_customer_name: input.customerName,
    p_customer_phone: input.customerPhone,
    p_payment_method: input.paymentMethod,
    p_note: input.note ?? '',
    p_idempotency_key: input.idempotencyKey,
  });
}

export async function updateEventPrivateNote(input: {
  orderId: string; privateNote: string;
}): Promise<{ order_id: string; saved: boolean }> {
  return bookingRpc('update_event_private_note', {
    p_order_id: input.orderId,
    p_private_note: input.privateNote,
  });
}

export interface ValidateEventAccessResult {
  order_id: string; operation_id: string; folio: string;
  event_name: string; customer_name: string;
  entered_count: number; already_entered_count: number;
  already_entered: boolean; total_tickets: number; status: string;
}
/** Validar acceso por código/folio: entrada una sola vez, sin duplicar. */
export async function validateEventAccess(input: {
  storeId: string; code: string;
}): Promise<ValidateEventAccessResult> {
  return bookingRpc('validate_event_access', {
    p_store_id: input.storeId, p_code: input.code,
  });
}

export interface PartialPaymentResult {
  operation_id: string; folio: string; payment_id: string;
  payment_status: string; total: number; amount: number;
  paid: number; balance_due: number; method: string; kind: string;
  cash_movement: boolean; idempotent_replay: boolean;
}
/**
 * Anticipo/cobro/saldo administrativo (sin pasarela): efectivo exige caja
 * abierta y genera movimiento; idempotente por clave de envío.
 */
export async function registerPartialPayment(input: {
  operationId: string;
  method: 'efectivo' | 'tarjeta' | 'transferencia' | 'otro';
  amount: number; idempotencyKey: string;
  kind: 'anticipo' | 'cobro' | 'saldo';
}): Promise<PartialPaymentResult> {
  return bookingRpc('register_operation_partial_payment', {
    p_operation_id: input.operationId,
    p_method: input.method,
    p_amount: input.amount,
    p_idempotency_key: input.idempotencyKey,
    p_kind: input.kind,
  });
}
