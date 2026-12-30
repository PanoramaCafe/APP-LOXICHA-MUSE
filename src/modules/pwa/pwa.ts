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
//
// Actualización automática segura (30-dic-2026, segundo reporte: el
// iPhone seguía ~35 min con la pantalla vieja y el aviso nunca
// apareció; esperar a que la persona toque un botón no basta si el
// aviso no se ve). Ahora la versión nueva se aplica SOLA al abrir o al
// volver a la app cuando no hay nada en curso (decideUpdateAction en
// src/domain/pwaPolicy.ts); si hay carrito, formulario a medias, hoja
// abierta o trabajo del panel, se avisa con botón como antes. Una
// recarga por versión, sin bucles. Y ruta de rescate ?actualizar=1:
// esta versión desregistra SW viejos de su alcance, limpia las cachés
// de la app y recarga limpia una vez (el cascarón viejo no la conoce:
// esta vez puede necesitar abrirse en Safari, ver pwaPolicy).
import {
  APP_CACHE_PREFIX, decideUpdateAction, hasRescueParam, installPlatform,
  isGeneratedBuildVersion, isStandaloneDisplay, shouldCheckForUpdate,
  shouldReloadForUpdate, stripRescueParam, type InstallPlatform,
  type WorkInProgressSignals,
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
  /** Hay versión nueva esperando y algo en curso: se avisa con botón. */
  updateAvailable: boolean;
  /** La actualización va en camino (automática o tocó «Actualizar»). */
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
function askWorkerVersion(worker: ServiceWorker): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const channel = new MessageChannel();
      const timer = window.setTimeout(() => {
        channel.port1.onmessage = null;
        resolve(waitingVersion);
      }, 800);
      channel.port1.onmessage = (event: MessageEvent) => {
        window.clearTimeout(timer);
        const version = (event.data as { version?: unknown } | null)?.version;
        if (isGeneratedBuildVersion(version)) {
          waitingVersion = version as string;
        }
        resolve(waitingVersion);
      };
      worker.postMessage({ type: 'GET_VERSION' }, [channel.port2]);
    } catch {
      // Sin MessageChannel: el anti-bucle usa la guarda en memoria.
      resolve(waitingVersion);
    }
  });
}

// Trabajo en curso (señales reales, ver decideUpdateAction) ---------------

/** Espejo de CART_STORAGE_KEY en src/infrastructure/marketplace.ts. */
const CART_KEY = 'app-restaurante-carrito-v1';

/** Pantalla donde se tocó un campo; al cambiar de pantalla deja de contar. */
let formTouchedPath: string | null = null;

function trackFormTouched(): void {
  const mark = (event: Event) => {
    const target = event.target as HTMLElement | null;
    if (!target || typeof target.tagName !== 'string') return;
    const tag = target.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select'
        || target.isContentEditable) {
      formTouchedPath = window.location.pathname;
    }
  };
  document.addEventListener('input', mark, true);
  document.addEventListener('change', mark, true);
}

function storedCartLines(): number | null {
  try {
    const raw = localStorage.getItem(CART_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as { lines?: unknown };
    // Forma inesperada = duda: se avisa, no se recarga solo.
    return Array.isArray(parsed?.lines) ? parsed.lines.length : null;
  } catch {
    return null;
  }
}

function workInProgress(): WorkInProgressSignals {
  const active = document.activeElement as HTMLElement | null;
  const activeTag = active?.tagName?.toLowerCase() ?? '';
  return {
    cartLines: storedCartLines(),
    formTouched: formTouchedPath !== null
      && formTouchedPath === window.location.pathname,
    fieldFocused: activeTag === 'input' || activeTag === 'textarea'
      || activeTag === 'select' || active?.isContentEditable === true,
    sheetOpen: document.querySelector('[aria-modal="true"]') !== null,
    panelWork: document.querySelector('[data-trabajo-en-curso]') !== null,
  };
}

/**
 * Aplica la versión nueva: el service worker en espera toma el control y
 * la página recarga UNA vez por versión. Sesión (Supabase) y carrito
 * viven en localStorage, así que no se pierden al actualizar.
 * `manual` = la persona tocó «Actualizar»: si el anti-bucle ya había
 * recargado para esta versión, recargar igual (fue su decisión). En
 * automática manda el anti-bucle: nunca dos recargas por versión.
 */
export function applyUpdate(manual = true): void {
  if (state.updateApplying) return;
  emit({ updateApplying: true });
  const waiting = registration?.waiting;
  if (!waiting) {
    // Aviso viejo sin SW en espera (ya se activó o se cerró): recargar
    // trae la versión vigente por red (navegación red-primero).
    window.location.reload();
    return;
  }
  void askWorkerVersion(waiting).then(() => {
    waiting.postMessage({ type: 'SKIP_WAITING' });
    // Respaldo: si controllerchange no llega (navegador quisquilloso),
    // recargar una vez pasado el plazo.
    window.setTimeout(() => {
      if (!reloadOnceForUpdate() && !reloadingForUpdate && manual) {
        window.location.reload();
      }
    }, APPLY_FALLBACK_MS);
  });
}

/**
 * Hay una versión nueva en espera. Al abrir o al volver a la app se
 * aplica sola si no hay nada en curso; con algo en curso (o si se
 * detectó en la comprobación periódica, en pleno uso) se avisa con
 * botón. Reevaluar al volver cubre «terminé mi pedido y regresé»: si
 * ya no hay nada en curso, se actualiza sola en ese momento.
 */
function noteUpdateWaiting(
  worker: ServiceWorker | null,
  momento: 'abrir-o-volver' | 'en-uso',
): void {
  if (state.updateApplying) return;
  if (worker) void askWorkerVersion(worker);
  if (momento === 'abrir-o-volver'
      && decideUpdateAction(workInProgress()) === 'automatica') {
    applyUpdate(false);
    return;
  }
  if (!state.updateAvailable) emit({ updateAvailable: true });
}

/**
 * Rescate ?actualizar=1: desregistra los service workers de ESTE
 * alcance (en GitHub Pages el origen se comparte con otros proyectos:
 * no se tocan los ajenos), borra solo las cachés de la app y recarga
 * limpia una vez sin el parámetro. Sesión y carrito (localStorage) no
 * se tocan. Devuelve true si la recarga va en camino.
 */
async function runRescue(base: string): Promise<boolean> {
  if (!hasRescueParam(window.location.search)) return false;
  const scopePrefix = `${window.location.origin}${base}`;
  try {
    if ('serviceWorker' in navigator) {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(registrations
        .filter((reg) => reg.scope.startsWith(scopePrefix))
        .map((reg) => reg.unregister().catch(() => false)));
    }
  } catch { /* seguir con las cachés y la recarga limpia */ }
  try {
    if ('caches' in window) {
      const keys = await caches.keys();
      await Promise.all(keys
        .filter((key) => key.startsWith(APP_CACHE_PREFIX))
        .map((key) => caches.delete(key).catch(() => false)));
    }
  } catch { /* la recarga limpia igual ayuda */ }
  window.location.replace(stripRescueParam(window.location.href));
  return true;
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
  trackFormTouched();

  const base = import.meta.env.BASE_URL || '/';
  // Rescate ?actualizar=1 antes de registrar nada: limpia SW/cachés de
  // la app y recarga sin el parámetro (una sola vez, sin bucle).
  if (hasRescueParam(window.location.search)) {
    void runRescue(base);
    return;
  }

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
    // Solo recargar cuando la actualización se está aplicando (sola al
    // abrir/volver sin nada en curso, o con el botón), no en la primera
    // instalación ni por un cambio de control ajeno.
    if (!state.updateApplying) return;
    reloadOnceForUpdate();
  });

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

      // Momento de la última comprobación: una versión que termina de
      // instalar tras abrir/volver puede aplicarse sola; una detectada
      // en la comprobación periódica, en pleno uso, solo avisa.
      let momento: 'abrir-o-volver' | 'en-uso' = 'abrir-o-volver';
      const checkForUpdate = (
        force = false,
        cuando: 'abrir-o-volver' | 'en-uso' = 'abrir-o-volver',
      ) => {
        const now = Date.now();
        momento = cuando;
        // Reevaluar una versión ya en espera es local y gratis: si al
        // volver ya no hay nada en curso se aplica sola aunque la
        // comprobación de red siga en su pausa anti-ráfaga.
        if (reg.waiting && navigator.serviceWorker.controller) {
          noteUpdateWaiting(reg.waiting, cuando);
        }
        if (!force && !shouldCheckForUpdate(lastUpdateCheckAt, now)) return;
        lastUpdateCheckAt = now;
        void reg.update()
          .then(() => {
            if (reg.waiting && navigator.serviceWorker.controller) {
              noteUpdateWaiting(reg.waiting, cuando);
            }
          })
          .catch(() => undefined);
      };

      if (reg.waiting && navigator.serviceWorker.controller) {
        noteUpdateWaiting(reg.waiting, 'abrir-o-volver');
      }
      if (reg.installing) {
        const installing = reg.installing;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed'
              && navigator.serviceWorker.controller) {
            noteUpdateWaiting(installing, momento);
          }
        });
      }
      reg.addEventListener('updatefound', () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (installing.state === 'installed'
              && navigator.serviceWorker.controller) {
            noteUpdateWaiting(installing, momento);
          }
        });
      });

      // Comprobar al abrir y cada vez que la persona vuelve a la app:
      // una pestaña/PWA que quedó abierta o suspendida (el caso de
      // Jordy: seguía viendo la pantalla anterior) se actualiza sola
      // si no hay nada en curso, o avisa si lo hay. La comprobación
      // periódica en pleno uso nunca recarga sola: solo avisa.
      checkForUpdate(true);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') checkForUpdate();
      });
      window.addEventListener('focus', () => checkForUpdate());
      window.addEventListener('pageshow', () => checkForUpdate());
      window.addEventListener('online', () => {
        emit({ online: true });
        checkForUpdate();
      });
      window.addEventListener('offline', () => emit({ online: false }));
      window.setInterval(
        () => checkForUpdate(false, 'en-uso'), UPDATE_INTERVAL_MS);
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
