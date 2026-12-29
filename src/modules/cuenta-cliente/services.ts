// Frontera de datos de la cuenta de cliente: perfil y favoritos con RLS
// estricto por auth.uid() + RPC de historial propio (migración 009).
// En demo (sin Supabase) los favoritos viven en localStorage etiquetados
// como demostración; nunca se finge una cuenta real.
import { supabase } from '../../lib/supabase';
import {
  friendlyAccountError, mapFavoriteStore, mapMyRequest, normalizePhone10,
  type CustomerProfile, type FavoriteStore, type MyRequest,
} from './account';

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase no está configurado en este entorno (modo demostración).');
  }
  return supabase;
}

export async function getMyCustomerProfile(
  userId: string,
): Promise<CustomerProfile | null> {
  const { data, error } = await requireClient().from('customer_profiles')
    .select('display_name, phone').eq('user_id', userId).maybeSingle();
  if (error) throw new Error(friendlyAccountError(error));
  if (!data) return null;
  return {
    displayName: data.display_name ?? '',
    phone: data.phone ?? '',
  };
}

export async function upsertMyCustomerProfile(
  userId: string, profile: CustomerProfile,
): Promise<void> {
  const phone = normalizePhone10(profile.phone);
  const { error } = await requireClient().from('customer_profiles').upsert({
    user_id: userId,
    display_name: profile.displayName.trim(),
    phone: phone || null,
  });
  if (error) throw new Error(friendlyAccountError(error));
}

/** Crea el perfil si no existe (al registrarse/entrar por primera vez). */
export async function ensureMyCustomerProfile(
  userId: string, displayName = '',
): Promise<CustomerProfile> {
  const existing = await getMyCustomerProfile(userId);
  if (existing) return existing;
  const profile = { displayName: displayName.trim(), phone: '' };
  await upsertMyCustomerProfile(userId, profile);
  return profile;
}

export async function listMyFavoriteIds(userId: string): Promise<string[]> {
  const { data, error } = await requireClient().from('customer_favorites')
    .select('store_id').eq('user_id', userId);
  if (error) throw new Error(friendlyAccountError(error));
  return (data ?? []).map((row) => row.store_id as string);
}

export async function listMyFavoriteStores(): Promise<FavoriteStore[]> {
  const { data, error } = await requireClient()
    .rpc('list_my_favorite_stores');
  if (error) throw new Error(friendlyAccountError(error));
  return (data ?? []).map((row: Record<string, unknown>) => mapFavoriteStore(row));
}

export async function setFavorite(
  userId: string, storeId: string, favorite: boolean,
): Promise<void> {
  const client = requireClient();
  const { error } = favorite
    ? await client.from('customer_favorites')
      .insert({ user_id: userId, store_id: storeId })
    : await client.from('customer_favorites')
      .delete().eq('user_id', userId).eq('store_id', storeId);
  // Marcar dos veces la misma favorita no es un error para la persona.
  if (error && !/duplicate key|unique/i.test(error.message)) {
    throw new Error(friendlyAccountError(error));
  }
}

export async function listMyRequests(): Promise<MyRequest[]> {
  const { data, error } = await requireClient()
    .rpc('list_my_public_requests', { p_limit: 50 });
  if (error) throw new Error(friendlyAccountError(error));
  return (data ?? []).map((row: Record<string, unknown>) => mapMyRequest(row));
}

/**
 * Cancela un pedido propio por su código; la RPC solo lo permite mientras
 * está en «Orden recibida» (solicitada).
 */
export async function cancelMyRequest(
  trackingCode: string, reason = '',
): Promise<void> {
  const { error } = await requireClient()
    .rpc('cancel_public_request', {
      p_tracking_code: trackingCode,
      p_reason: reason.trim(),
    });
  if (error) {
    const message = error.message;
    throw new Error(/ya fue aceptado|No encontramos|motivo/i.test(message)
      ? message
      : friendlyAccountError(error));
  }
}

// Favoritos de demostración (solo sin Supabase; etiquetados en la UI) ------
const DEMO_FAVORITES_KEY = 'app-restaurante-demo-favoritos-v1';

export interface DemoFavorite { id: string; slug: string; name: string }

export function loadDemoFavorites(): DemoFavorite[] {
  try {
    const raw = localStorage.getItem(DEMO_FAVORITES_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is DemoFavorite =>
        Boolean(item) && typeof item === 'object'
        && typeof (item as DemoFavorite).id === 'string')
      .map((item) => ({
        id: item.id, slug: item.slug ?? '', name: item.name ?? 'Tienda de ejemplo',
      }));
  } catch {
    return [];
  }
}

export function saveDemoFavorites(favorites: DemoFavorite[]): void {
  try {
    localStorage.setItem(DEMO_FAVORITES_KEY, JSON.stringify(favorites));
  } catch {
    // Sin almacenamiento disponible la demo sigue funcionando en memoria.
  }
}

/** Citas propias enviadas con sesión (Bloque E, migración 019). */
export { listMyAppointments, type MyAppointment }
  from '../../infrastructure/marketplace';
/** Reservaciones/boletos propios con sesión (Bloque F, migración 020). */
export {
  listMyEventOrders, listMyLodgingReservations,
  type MyEventOrder, type MyLodgingReservation,
} from '../../infrastructure/marketplace';
