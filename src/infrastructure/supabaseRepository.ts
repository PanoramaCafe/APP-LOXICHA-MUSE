// Contrato del adaptador Supabase (pendiente de reconciliación de esquema).
//
// Hechos confirmados por la documentación del repo (24-dic-2026) y el código:
// - 20 tablas con RLS: audit_logs, categories, customer_phone_guards, customers,
//   loyalty_ledger, order_items, orders, product_variants, products,
//   promotion_redemptions, promotion_rewards, promotions, punch_cards,
//   store_members, store_secrets, stores, platform_members, permissions,
//   role_permissions, store_member_permissions.
// - Columnas confirmadas SOLO por el código: stores(id, slug, name,
//   accent_color) y store_members(store_id, user_id, role).
// - RPC confirmada por el código: is_platform_admin. Funciones operativas
//   documentadas: create_order_from_cart, get_order_by_tracking_token,
//   cancel_order_with_side_effects, complete_order_and_stamp,
//   confirm_order_and_queue_pos, grant_pos_stamp_and_rollover,
//   issue_reward_and_rollover_card, is_store_member, is_store_owner_or_admin,
//   resolve_store_actor_role.
// - Catálogo de 18 permisos (nombres NO documentados) y excepciones en
//   store_member_permissions.
//
// Como las columnas del resto de tablas no están documentadas, este adaptador
// NO inventa consultas: declara el contrato y su estado. Se implementará
// cuando se recupere el SQL exacto de las migraciones 001-010.
import { isSupabaseConfigured } from '../lib/supabase';

export type SupabaseAdapterStatus =
  | 'sin_configurar' // faltan VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY
  | 'pendiente_reconciliacion_esquema'; // hay variables, falta el esquema exacto

export function supabaseAdapterStatus(): SupabaseAdapterStatus {
  return isSupabaseConfigured ? 'pendiente_reconciliacion_esquema' : 'sin_configurar';
}

/** Mapeo módulo local → tabla(s) reales confirmadas por nombre en la documentación. */
export const MODULE_TABLE_MAP: Record<string, string[]> = {
  productos: ['categories', 'products', 'product_variants'],
  gastronomia: ['orders', 'order_items'],
  clientes: ['customers', 'customer_phone_guards'],
  lealtad: ['punch_cards', 'loyalty_ledger', 'promotions', 'promotion_rewards', 'promotion_redemptions'],
  personal: ['store_members', 'permissions', 'role_permissions', 'store_member_permissions', 'platform_members'],
  configuracion: ['stores', 'store_secrets'],
  auditoria: ['audit_logs'],
  // inventario, ventas/POS, caja, proveedores, planes: sin tabla confirmada en
  // la documentación; requieren decisión de esquema (migración propuesta).
};

export interface SupabasePanelRepository {
  status: SupabaseAdapterStatus;
  /** Cargar el panel de un establecimiento desde Supabase. Aún no implementado. */
  loadStorePanel(storeId: string): Promise<never>;
}

export const supabasePanelRepository: SupabasePanelRepository = {
  status: supabaseAdapterStatus(),
  async loadStorePanel(): Promise<never> {
    throw new Error(
      'Adaptador Supabase pendiente: primero reconciliar el esquema 001-010 ' +
      '(columnas no documentadas). El panel usa el adaptador local de desarrollo.',
    );
  },
};
