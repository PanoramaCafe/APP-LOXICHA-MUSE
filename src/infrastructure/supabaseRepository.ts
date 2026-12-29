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
  productos: ['categories', 'products', 'product_variants'],
  inventario: ['inventory_stock', 'inventory_movements'],
  ventas: ['operations', 'operation_items', 'payments'],
  gastronomia: ['operations', 'operation_items', 'restaurant_tables'],
  clientes: ['customers', 'loyalty_cards', 'loyalty_ledger'],
  proveedores: ['suppliers'],
  caja: ['cash_sessions', 'cash_movements'],
  personal: ['store_members', 'permissions', 'role_permissions',
    'profile_permissions', 'store_member_permissions', 'platform_admins'],
  configuracion: ['stores', 'branches', 'store_modules', 'store_integrations'],
  planes: ['plans', 'plan_modules', 'store_subscriptions', 'store_modules'],
  auditoria: ['audit_log'],
};

// Tipos de fila (columnas que usa el panel) -----------------------------------
export interface StoreRow {
  id: string; slug: string; name: string; accent_color: string | null;
  sector: string; municipality: string | null; state: string | null;
  currency: string; timezone: string; tax_rate: number; is_active: boolean;
}
export interface BranchRow {
  id: string; store_id: string; name: string; address: string | null;
  is_active: boolean;
}
export interface CategoryRow {
  id: string; store_id: string; name: string; sort_order: number;
  is_active: boolean;
}
export interface ProductRow {
  id: string; store_id: string; category_id: string | null; name: string;
  description: string; kind: 'producto' | 'servicio'; sku: string | null;
  price: number; cost: number; unit: string; min_stock: number;
  track_inventory: boolean; is_available: boolean; is_active: boolean;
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
  customer_id: string | null; operation_type: string; channel: string;
  status: string; payment_status: string; subtotal: number; discount: number;
  tax: number; total: number; folio: string | null; created_at: string;
}
export interface MemberRow {
  id: string; store_id: string; user_id: string;
  role: 'owner' | 'admin' | 'staff'; profiles: string[]; is_active: boolean;
}
export interface StoreModuleRow {
  store_id: string; module_key: string; contracted: boolean;
  activated: boolean;
}

export interface ConfirmSaleResult {
  operation_id: string; folio: string; total: number;
  idempotent_replay: boolean;
}
export interface SaleItemInput { product_id: string; quantity: number }

function client() {
  if (!supabase) {
    throw new Error(
      'Supabase no está configurado (faltan VITE_SUPABASE_URL / ' +
      'VITE_SUPABASE_ANON_KEY). La app está en modo demo local.',
    );
  }
  return supabase;
}

function unwrap<T>(result: { data: T | null; error: { message: string } | null }): T {
  if (result.error) throw new Error(result.error.message);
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
  storeId: string, limit = 100,
): Promise<OperationRow[]> {
  return unwrap(await client().from('operations').select('*')
    .eq('store_id', storeId).order('created_at', { ascending: false })
    .limit(limit));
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

export interface StorePanelData {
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
}

export interface SupabasePanelRepository {
  status: SupabaseAdapterStatus;
  loadStorePanel(storeId: string): Promise<StorePanelData>;
}

export const supabasePanelRepository: SupabasePanelRepository = {
  status: supabaseAdapterStatus(),
  async loadStorePanel(storeId: string): Promise<StorePanelData> {
    client(); // error claro si no está configurado
    const [branches, categories, products, inventory, customers, suppliers,
      operations, cashSessions, members, modules] = await Promise.all([
      listBranches(storeId), listCategories(storeId), listProducts(storeId),
      listInventory(storeId), listCustomers(storeId), listSuppliers(storeId),
      listOperations(storeId), listCashSessions(storeId),
      listMembers(storeId), listStoreModules(storeId),
    ]);
    return { branches, categories, products, inventory, customers, suppliers,
      operations, cashSessions, members, modules };
  },
};
