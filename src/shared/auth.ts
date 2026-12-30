// Sesión de Supabase Auth compartida por los módulos públicos
// (cuenta-cliente, aceptación de invitación de personal, marketplace).
// Es la MISMA cuenta de Auth para todo: ser cliente de plataforma no da
// membresía de ningún negocio, y ser personal no crea cuenta de cliente.
// La autorización real la impone RLS/RPC en la base, no este helper.
import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured, supabase } from '../lib/supabase';

export { isSupabaseConfigured };

export interface SessionState {
  session: Session | null;
  /** true mientras se resuelve la sesión inicial. */
  loading: boolean;
  /** true si no hay Supabase configurado: modo demo etiquetado. */
  demo: boolean;
}

export interface InitialSession {
  session: Session | null;
  error: unknown;
}

// La sesión inicial se resuelve UNA vez y se comparte: la primera
// pantalla la piden App (negocio), FoodHomePage (Entrar/Mi cuenta) y
// favoritos; antes cada uno llamaba getSession() por su lado. Los
// cambios posteriores (entrar/salir/refresco) actualizan la copia vía
// onAuthStateChange, así que nunca se sirve una sesión vieja como actual.
let initialSessionPromise: Promise<InitialSession> | null = null;

export function loadInitialSessionOnce(): Promise<InitialSession> {
  if (!supabase) return Promise.resolve({ session: null, error: null });
  initialSessionPromise ??= supabase.auth.getSession()
    .then(({ data, error }) => ({ session: data.session, error }))
    .catch((error: unknown) => ({ session: null, error }));
  return initialSessionPromise;
}

function noteSessionChanged(session: Session | null): void {
  initialSessionPromise = Promise.resolve({ session, error: null });
}

export function useSession(): SessionState {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(isSupabaseConfigured);

  useEffect(() => {
    if (!supabase) return;
    let mounted = true;
    void loadInitialSessionOnce().then(({ session: initial }) => {
      if (mounted) {
        setSession(initial);
        setLoading(false);
      }
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (_event, newSession) => {
        noteSessionChanged(newSession);
        if (mounted) setSession(newSession);
      },
    );
    return () => { mounted = false; subscription.unsubscribe(); };
  }, []);

  return { session, loading, demo: !isSupabaseConfigured };
}

/** Errores de Auth en español accionable (sin filtrar detalles internos). */
export function friendlyAuthError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials'))
    return 'Correo o contraseña incorrectos. Revisa tus datos e inténtalo de nuevo.';
  if (m.includes('email not confirmed'))
    return 'Tu correo aún no está confirmado. Revisa tu bandeja de entrada y confirma tu cuenta; después vuelve a este enlace.';
  if (m.includes('user already registered') || m.includes('already been registered'))
    // Neutro a propósito (auditoría 30-dic-2026): no confirmar si el
    // correo ya tiene cuenta (enumeración de correos registrados).
    return 'Si ya tienes cuenta con ese correo, inicia sesión; si acabas de registrarte, revisa tu bandeja para confirmar tu correo.';
  if (m.includes('password') && (m.includes('6') || m.includes('8') || m.includes('short') || m.includes('weak')))
    return 'La contraseña debe tener al menos 8 caracteres.';
  if (m.includes('invalid email') || m.includes('unable to validate email'))
    return 'Escribe un correo electrónico válido.';
  if (m.includes('rate limit') || m.includes('too many'))
    return 'Demasiados intentos en poco tiempo. Espera unos minutos e inténtalo de nuevo.';
  if (m.includes('fetch') || m.includes('network'))
    return 'No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.';
  return 'No se pudo completar la acción. Inténtalo de nuevo.';
}

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase no está configurado en este entorno (modo demostración).');
  }
  return supabase;
}

export async function signInWithEmail(email: string, password: string): Promise<void> {
  const { error } = await requireClient().auth.signInWithPassword({
    email: email.trim().toLowerCase(), password,
  });
  if (error) throw new Error(friendlyAuthError(error));
}

/**
 * Registro con correo/contraseña. Devuelve true si quedó sesión activa;
 * false si el proyecto exige confirmar el correo antes de entrar (no se
 * finge la sesión: la persona confirma y vuelve).
 */
export const MIN_PASSWORD_LENGTH = 8;

export async function signUpWithEmail(input: {
  email: string; password: string; displayName?: string;
}): Promise<boolean> {
  if (input.password.length < MIN_PASSWORD_LENGTH) {
    throw new Error('La contraseña debe tener al menos 8 caracteres.');
  }
  const { data, error } = await requireClient().auth.signUp({
    email: input.email.trim().toLowerCase(),
    password: input.password,
    options: input.displayName?.trim()
      ? { data: { display_name: input.displayName.trim() } }
      : undefined,
  });
  if (error) throw new Error(friendlyAuthError(error));
  return Boolean(data.session);
}

export async function signOut(): Promise<void> {
  const { error } = await requireClient().auth.signOut();
  if (error) throw new Error(friendlyAuthError(error));
}

/**
 * Recuperación de contraseña (auditoría 30-dic-2026: no existía y un
 * dueño que la olvidara quedaba fuera). El mensaje de la UI es neutro:
 * no revela si el correo tiene cuenta. El enlace llega a /recuperar,
 * que debe estar en la lista de redirecciones permitidas de Supabase
 * Auth (Authentication → URL Configuration); ver
 * docs/AUDITORIA_SEGURIDAD_2026-12-30.md.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const base = import.meta.env.BASE_URL || '/';
  const { error } = await requireClient().auth.resetPasswordForEmail(
    email.trim().toLowerCase(),
    { redirectTo: `${window.location.origin}${base}recuperar` },
  );
  if (error) throw new Error(friendlyAuthError(error));
}

/** Nueva contraseña con la sesión temporal del enlace de recuperación. */
export async function updatePassword(password: string): Promise<void> {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new Error('La contraseña debe tener al menos 8 caracteres.');
  }
  const { error } = await requireClient().auth.updateUser({ password });
  if (error) throw new Error(friendlyAuthError(error));
}
