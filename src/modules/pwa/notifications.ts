// Notificaciones del navegador (Bloque H): pedido/cita/reservación nueva
// con el panel abierto o en segundo plano, con permiso de la persona.
// Complementan la alarma sonora; no la sustituyen.
//
// Push con la app CERRADA es otra cosa: requiere servidor de envío con
// claves VAPID (GitHub Pages no puede enviarlo). Aquí queda preparada la
// suscripción: si VITE_VAPID_PUBLIC_KEY está configurada y la migración
// 022 aplicada, el navegador se suscribe y la suscripción se registra en
// push_subscriptions (RLS: cada quien solo la suya). Sin clave/servidor
// se dice claramente y no se finge que el aviso llega con la app cerrada.
import { supabase } from '../../lib/supabase';
import { serviceWorkerRegistration } from './pwa';

export type NotificationPermissionState =
  | 'granted' | 'denied' | 'default' | 'no-soportado';

export function notificationPermission(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'no-soportado';
  }
  return Notification.permission;
}

export async function requestNotificationPermission(
): Promise<NotificationPermissionState> {
  if (!('Notification' in window)) return 'no-soportado';
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export interface NewRequestNotice {
  /** Id único de la solicitud: evita notificar dos veces la misma. */
  id: string;
  title: string;
  body: string;
  /** Ruta interna a abrir al tocar la notificación. */
  url: string;
}

/**
 * Muestra la notificación del sistema. Devuelve false sin permiso o sin
 * soporte (la alarma y la tarjeta urgente siguen siendo el aviso base).
 */
/**
 * Ruta interna segura para abrir desde una notificación (auditoría
 * 30-dic-2026): nunca una URL externa ni un esquema peligroso, venga
 * de donde venga el aviso.
 */
export function safeInternalUrl(url: string): string {
  const base = import.meta.env.BASE_URL || '/';
  if (url.startsWith(base) && !url.startsWith('//')) return url;
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  return base;
}

export async function notifyNewRequest(
  notice: NewRequestNotice,
): Promise<boolean> {
  if (notificationPermission() !== 'granted') return false;
  notice = { ...notice, url: safeInternalUrl(notice.url) };
  const options: NotificationOptions = {
    body: notice.body,
    icon: `${import.meta.env.BASE_URL || '/'}icons/icon-192.png`,
    tag: `solicitud-${notice.id}`,
    data: { url: notice.url },
  };
  try {
    const registration = serviceWorkerRegistration()
      ?? await navigator.serviceWorker?.ready.catch(() => null);
    if (registration) {
      await registration.showNotification(notice.title, options);
      return true;
    }
  } catch { /* cae a Notification directa */ }
  try {
    const notification = new Notification(notice.title, options);
    notification.onclick = () => {
      window.focus();
      window.location.assign(notice.url);
      notification.close();
    };
    return true;
  } catch {
    return false;
  }
}

// --- Push real (preparado; falta servidor de envío con VAPID) -------------

export const vapidPublicKey = (): string =>
  (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() ?? '';

export const pushPrepared = (): boolean => vapidPublicKey().length > 0;

function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (char) => char.charCodeAt(0));
}

export interface PushSubscribeResult {
  ok: boolean;
  /** Mensaje en español listo para mostrar. */
  message: string;
}

/**
 * Suscribe este navegador a push y registra la suscripción en Supabase
 * (RPC register_push_subscription, migración 022). Sin clave VAPID no se
 * intenta nada: el envío con la app cerrada aún no existe.
 */
export async function subscribeToPush(
  storeId: string | null,
): Promise<PushSubscribeResult> {
  if (!pushPrepared()) {
    return {
      ok: false,
      message: 'Los avisos con la app cerrada aún no están activados: '
        + 'falta el servidor de envío (claves VAPID). Con el panel abierto '
        + 'o en segundo plano, la alarma y las notificaciones sí avisan.',
    };
  }
  if (!supabase) {
    return { ok: false, message: 'Sin conexión al servidor no se puede registrar el aviso push.' };
  }
  const permission = await requestNotificationPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      message: 'Activa el permiso de notificaciones del navegador para recibir avisos.',
    };
  }
  try {
    const registration = serviceWorkerRegistration()
      ?? await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidPublicKey())
        .buffer as ArrayBuffer,
    });
    const json = subscription.toJSON();
    const { error } = await supabase.rpc('register_push_subscription', {
      p_store_id: storeId,
      p_endpoint: subscription.endpoint,
      p_keys: json.keys ?? {},
      p_user_agent: navigator.userAgent.slice(0, 300),
    });
    if (error) throw error;
    return {
      ok: true,
      message: 'Avisos push activados en este teléfono/navegador.',
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : '';
    return {
      ok: false,
      message: /register_push_subscription|does not exist|schema cache/i.test(detail)
        ? 'Falta aplicar la migración 022 en el servidor para registrar avisos push.'
        : 'No se pudo activar el aviso push en este navegador.',
    };
  }
}
