// PWA (Bloque H): registro del service worker, instalación y
// actualización segura. Si la publicación es solo el HTML único (sin
// sw.js/manifest junto a index.html), todo degrada con honestidad: la
// app funciona igual, sin caché ni instalación directa, y el botón
// «Instalar app» muestra las instrucciones del navegador.
import {
  installPlatform, isStandaloneDisplay, type InstallPlatform,
} from '../../domain/pwaPolicy';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export interface PwaState {
  online: boolean;
  /** El navegador ofreció instalar directo (beforeinstallprompt). */
  canInstallDirect: boolean;
  installed: boolean;
  standalone: boolean;
  platform: InstallPlatform;
  /** Hay service worker nuevo esperando confirmación. */
  updateAvailable: boolean;
  /** El service worker quedó registrado (archivos PWA publicados). */
  serviceWorkerReady: boolean;
}

const DISMISS_KEY = 'app-restaurante-instalar-oculto-hasta';
const DISMISS_DAYS = 30;

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let registration: ServiceWorkerRegistration | null = null;
let reloadingForUpdate = false;
const listeners = new Set<(state: PwaState) => void>();

const standaloneNow = (): boolean => isStandaloneDisplay(
  window.matchMedia?.('(display-mode: standalone)').matches ?? false,
  (window.navigator as Navigator & { standalone?: boolean }).standalone === true,
);

let state: PwaState = {
  online: typeof navigator === 'undefined' ? true : navigator.onLine,
  canInstallDirect: false,
  installed: false,
  standalone: false,
  platform: 'desconocido',
  updateAvailable: false,
  serviceWorkerReady: false,
};

function emit(patch: Partial<PwaState>): void {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener(state));
}

export const pwaState = (): PwaState => state;

export function subscribePwa(
  listener: (state: PwaState) => void,
): () => void {
  listeners.add(listener);
  listener(state);
  return () => { listeners.delete(listener); };
}

export function installDismissed(): boolean {
  try {
    const until = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    return Number.isFinite(until) && Date.now() < until;
  } catch {
    return false;
  }
}

export function dismissInstall(): void {
  try {
    localStorage.setItem(
      DISMISS_KEY, String(Date.now() + DISMISS_DAYS * 24 * 60 * 60 * 1000));
  } catch { /* sin almacenamiento, solo se oculta esta vez */ }
}

/** Lanza el diálogo nativo de instalación si el navegador lo ofreció. */
export async function promptInstall(): Promise<'accepted' | 'dismissed' | 'no-disponible'> {
  if (!deferredPrompt) return 'no-disponible';
  const prompt = deferredPrompt;
  deferredPrompt = null;
  emit({ canInstallDirect: false });
  await prompt.prompt();
  const choice = await prompt.userChoice.catch(
    () => ({ outcome: 'dismissed' as const }));
  if (choice.outcome === 'accepted') emit({ installed: true });
  else dismissInstall();
  return choice.outcome;
}

/**
 * Aplica la versión nueva: el service worker en espera toma el control y
 * la página recarga UNA vez. Sesión (Supabase) y carrito viven en
 * localStorage, así que no se pierden al actualizar.
 */
export function applyUpdate(): void {
  const waiting = registration?.waiting;
  if (!waiting) {
    window.location.reload();
    return;
  }
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

let initialized = false;

export function initPwa(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  emit({
    online: navigator.onLine,
    standalone: standaloneNow(),
    platform: installPlatform(navigator.userAgent),
  });

  window.addEventListener('online', () => emit({ online: true }));
  window.addEventListener('offline', () => emit({ online: false }));

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    emit({ canInstallDirect: true });
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    emit({ installed: true, canInstallDirect: false, standalone: true });
  });

  if (!('serviceWorker' in navigator)) return;
  // En desarrollo no se registra: la caché estorba al probar cambios.
  if (import.meta.env.DEV) return;

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloadingForUpdate) return;
    // Solo recargar si había una versión anterior controlando (update),
    // no en la primera instalación.
    if (!state.updateAvailable) return;
    reloadingForUpdate = true;
    window.location.reload();
  });

  const base = import.meta.env.BASE_URL || '/';
  navigator.serviceWorker.register(`${base}sw.js`, { scope: base })
    .then((reg) => {
      registration = reg;
      emit({ serviceWorkerReady: true });
      if (reg.waiting && navigator.serviceWorker.controller) {
        emit({ updateAvailable: true });
      }
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed'
              && navigator.serviceWorker.controller) {
            emit({ updateAvailable: true });
          }
        });
      });
      // Revisar si hay versión nueva al volver a la app (sin forzar).
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          void reg.update().catch(() => undefined);
        }
      });
    })
    .catch(() => {
      // Publicación sin sw.js (HTML único) o navegador sin soporte:
      // la app sigue funcionando; no se finge PWA.
      emit({ serviceWorkerReady: false });
    });
}

export const serviceWorkerRegistration =
  (): ServiceWorkerRegistration | null => registration;
