import { createClient } from "@supabase/supabase-js";

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;
const supabaseKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

/**
 * Supabase es opcional en tiempo de arranque: sin variables la app entra en
 * modo demo local explícito (adaptador local, datos demo etiquetados) y NO
 * simula estar conectada. Con variables, el flujo real de Auth se conserva.
 */
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseKey);

export const supabase =
  supabaseUrl && supabaseKey ? createClient(supabaseUrl, supabaseKey) : null;

export function normalizePhone10(phone: string): string {
  return phone.replace(/\D/g, "").slice(-10);
}
