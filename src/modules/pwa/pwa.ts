// PWA (Bloque H): registro del service worker, instalación y
// actualización segura. Si la publicación es solo el HTML único (sin
// sw.js/manifest junto a index.html), todo degrada con honestidad: la
// app funciona igual, sin caché ni instalación directa, y el botón
// «Instalar app» muestra las instrucciones del navegador.
//
// Actualización que sí llega (30-dic-2026): cada build genera un sw.js
// con versión única (huella del contenido, ver scripts/sw-version.mjs),
// el registro usa updateViaCache:'none' para que sw.js nunca salga de
// la caché HTTP, y se comprueba si hay versión nueva al abrir, al volver
// a la app (visible/foco/online) y periódicamente mientras está abierta.
// Al detectarla se avisa «Hay una versión nueva» y solo al tocar
// «Actualizar» se recarga, UNA vez por versión (anti-bucle). Sesión y
// carrito viven en localStorage: no se pierden.
import {
  installPlatform, isGeneratedBuildVersion, isStandaloneDisplay,
  shouldCheckForUpdate, shouldReloadForUpdate, type InstallPlatform,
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
  /** La persona tocó «Actualizar» y la recarga va en camino. */
  updateApplying: boolean;
  /** El service worker quedó registrado (archivos PWA publicados). */
  serviceWorkerReady: boolean;
}

const DISMISS_KEY = 'app-restaurante-instalar-oculto-hasta';
const DISMISS_DAYS = 30;
/** Última versión para la que ya se recargó (anti-bucle, por pestaña). */
const RELOADED_VERSION_KEY = 'app-restaurante-actualizado-a';
/** Comprobación periódica mientras la app queda abierta. */
const UPDATE_INTERVAL_MS = 15 * 60 * 1000;
/** Si SKIP_WAITING no produce controllerchange, recargar igual una vez. */
const APPLY_FALLBACK_MS = 4000;

let deferredPrompt: BeforeInstallPromptEvent | null = null;
let registration: ServiceWorkerRegistration | null = null;
let reloadingForUpdate = false;
let waitingVersion: string | null = null;
let lastUpdateCheckAt = 0;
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
  updateApplying: false,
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

function lastReloadedVersion(): string | null {
  try {
    return sessionStorage.getItem(RELOADED_VERSION_KEY);
  } catch {
    return null;
  }
}

/** Recarga una sola vez por versión; devuelve si recargó. */
function reloadOnceForUpdate(): boolean {
  if (reloadingForUpdate) return false;
  if (!shouldReloadForUpdate(waitingVersion, lastReloadedVersion())) {
    return false;
  }
  reloadingForUpdate = true;
  try {
    if (waitingVersion) {
      sessionStorage.setItem(RELOADED_VERSION_KEY, waitingVersion);
    }
  } catch { /* sin almacenamiento, manda la guarda en memoria */ }
  window.location.reload();
  return true;
}

/** Pregunta su versión al SW en espera (para el anti-bucle por versión). */
function askWorkerVersion(worker: ServiceWorker): void {
  try {
    const channel = new MessageChannel();
    const timer = window.setTimeout(() => {
      channel.port1.onmessage = null;
    }, 1000);
    channel.port1.onmessage = (event: MessageEvent) => {
      window.clearTimeout(timer);
      const version = (event.data as { version?: unknown } | null)?.version;
      if (isGeneratedBuildVersion(version)) {
        waitingVersion = version as string;
      }
    };
    worker.postMessage({ type: 'GET_VERSION' }, [channel.port2]);
  } catch { /* sin MessageChannel: el anti-bucle usa la guarda en memoria */ }
}

/** Marca que hay versión nueva esperando (con su versión si se puede). */
function noteUpdateWaiting(worker: ServiceWorker | null): void {
  if (worker) askWorkerVersion(worker);
  if (!state.updateAvailable) emit({ updateAvailable: true });
}

/**
 * Aplica la versión nueva: el service worker en espera toma el control y
 * la página recarga UNA vez por versión. Sesión (Supabase) y carrito
 * viven en localStorage, así que no se pierden al actualizar.
 */
export function applyUpdate(): void {
  if (state.updateApplying) return;
  emit({ updateApplying: true });
  const waiting = registration?.waiting;
  if (!waiting) {
    // Aviso viejo sin SW en espera (ya se activó o se cerró): recargar
    // trae la versión vigente por red (navegación red-primero).
    window.location.reload();
    return;
  }
  askWorkerVersion(waiting);
  waiting.postMessage({ type: 'SKIP_WAITING' });
  // Respaldo: si controllerchange no llega (navegador quisquilloso) o la
  // guarda anti-bucle ya había recargado para esta versión, recargar
  // igual: fue la persona quien tocó «Actualizar», no un bucle automático.
  window.setTimeout(() => {
    if (!reloadOnceForUpdate() && !reloadingForUpdate) {
      window.location.reload();
    }
  }, APPLY_FALLBACK_MS);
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

  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    emit({ canInstallDirect: true });
  });
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    emit({ installed: true, canInstallDirect: false, standalone: true });
  });

  if (!('serviceWorker' in navigator)) {
    window.addEventListener('online', () => emit({ online: true }));
    window.addEventListener('offline', () => emit({ online: false }));
    return;
  }
  // En desarrollo no se registra: la caché estorba al probar cambios.
  if (import.meta.env.DEV) {
    window.addEventListener('online', () => emit({ online: true }));
    window.addEventListener('offline', () => emit({ online: false }));
    return;
  }

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // Solo recargar si había una versión anterior controlando (update
    // confirmado por la persona), no en la primera instalación.
    if (!state.updateAvailable || !state.updateApplying) return;
    reloadOnceForUpdate();
  });

  const base = import.meta.env.BASE_URL || '/';
  // updateViaCache:'none': sw.js se pide siempre a la red al comprobar
  // actualizaciones; la caché HTTP de GitHub Pages no puede esconder la
  // versión nueva (era parte de por qué no llegaba).
  navigator.serviceWorker.register(`${base}sw.js`, {
    scope: base,
    updateViaCache: 'none',
  })
    .then((reg) => {
      registration = reg;
      emit({ serviceWorkerReady: true });

      const checkForUpdate = (force = false) => {
        const now = Date.now();
        if (!force && !shouldCheckForUpdate(lastUpdateCheckAt, now)) return;
        lastUpdateCheckAt = now;
        if (reg.waiting && navigator.serviceWorker.controller) {
          noteUpdateWaiting(reg.waiting);
        }
        void reg.update()
          .then(() => {
            if (reg.waiting && navigator.serviceWorker.controller) {
              noteUpdateWaiting(reg.waiting);
            }
          })
          .catch(() => undefined);
      };

      if (reg.waiting && navigator.serviceWorker.controller) {
        noteUpdateWaiting(reg.waiting);
      }
      if (reg.installing) {
        const installing = reg.installing;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed'
              && navigator.serviceWorker.controller) {
            noteUpdateWaiting(installing);
          }
        });
      }
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed'
              && navigator.serviceWorker.controller) {
            noteUpdateWaiting(installing);
          }
        });
      });

      // Comprobar al abrir y cada vez que la persona vuelve a la app:
      // una pestaña/PWA que quedó abierta o suspendida (el caso de
      // Jordy: seguía viendo la pantalla anterior) se entera sola.
      checkForUpdate(true);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkForUpdate();
      });
      window.addEventListener('focus', () => checkForUpdate());
      window.addEventListener('online', () => {
        emit({ online: true });
        checkForUpdate();
      });
      window.addEventListener('offline', () => emit({ online: false }));
      window.setInterval(() => checkForUpdate(), UPDATE_INTERVAL_MS);
    })
    .catch(() => {
      // Publicación sin sw.js (HTML único) o navegador sin soporte:
      // la app sigue funcionando; no se finge PWA.
      emit({ serviceWorkerReady: false });
      window.addEventListener('online', () => emit({ online: true }));
      window.addEventListener('offline', () => emit({ online: false }));
    });
}

export const serviceWorkerRegistration =
  (): ServiceWorkerRegistration | null => registration;
