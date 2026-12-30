// Política de caché y conectividad de la PWA (Bloque H). Lógica pura que
// espeja public/sw.js y se prueba en tests/pwaHorariosBusqueda.test.ts y
// tests/pwaActualizacion.test.ts: si cambia una, cambia la otra.
//
// Principio: la caché guarda el CASCARÓN (HTML/JS/CSS/iconos) para abrir
// rápido y sin conexión, NUNCA datos del negocio. Pedidos, precios,
// disponibilidad, citas y reservaciones siempre vienen de la red; sin
// conexión la app lo dice y no finge envíos ni sirve datos viejos como
// actuales.

export type CacheStrategy =
  // Navegación: red primero con timeout corto; si tarda o no hay red,
  // cascarón guardado (y la app avisa si hay versión nueva).
  | 'red-primero'
  // Archivos con huella (assets) e iconos: caché primero SIN refresco en
  // segundo plano (la huella ya garantiza contenido inmutable; refrescar
  // en cada apertura competía por los datos móviles de la primera pantalla).
  | 'cache-primero'
  | 'solo-red'           // datos/API/escrituras: jamás caché
  | 'sin-interceptar';   // otros orígenes (fotos firmadas, etc.)

/**
 * Espera máxima de la red al navegar antes de abrir el cascarón guardado.
 * Espejo del mismo valor en public/sw.js (NAVIGATION_TIMEOUT_MS).
 */
export const NAVIGATION_TIMEOUT_MS = 3500;

/**
 * Mínimo entre comprobaciones de versión nueva al volver a la app
 * (visibilitychange/focus/online): suficiente para que una publicación
 * se detecte al reabrir, sin pedir sw.js en ráfaga.
 */
export const UPDATE_CHECK_MIN_INTERVAL_MS = 20_000;

/** ¿Toca comprobar si hay versión nueva? La primera vez, siempre. */
export function shouldCheckForUpdate(
  lastCheckAt: number, now: number,
  minIntervalMs: number = UPDATE_CHECK_MIN_INTERVAL_MS,
): boolean {
  return lastCheckAt <= 0 || now - lastCheckAt >= minIntervalMs;
}

/**
 * Versión generada por el build: «b» + 12 hex de la huella del contenido
 * publicado (scripts/sw-version.mjs). La plantilla sin compilar trae el
 * marcador, que NO es una versión válida.
 */
export const isGeneratedBuildVersion = (version: unknown): boolean =>
  typeof version === 'string' && /^b[0-9a-f]{12}$/.test(version);

/**
 * Anti-bucle de actualización: recargar como máximo UNA vez por versión.
 * Si ya se recargó para esa versión (sessionStorage), no otra vez; una
 * versión distinta sí puede recargar. Sin versión conocida se usa la
 * marca de tiempo de la ventana corta que guarda el llamador.
 */
export function shouldReloadForUpdate(
  version: string | null, lastReloadedVersion: string | null,
): boolean {
  if (!version) return true;
  return version !== lastReloadedVersion;
}

/**
 * Actualización automática segura (30-dic-2026, reporte de Jordy: el
 * iPhone seguía con la primera pantalla vieja ~35 min tras publicar y
 * nunca apareció el aviso). La versión nueva se aplica SOLA al abrir o
 * al volver a la app cuando no hay nada en curso; si hay algo en curso
 * se avisa con botón y decide la persona. Señales reales existentes
 * (las recoge src/modules/pwa/pwa.ts, sin inventar estado nuevo):
 *
 * - `cartLines`: líneas del carrito del cliente guardado en
 *   localStorage (`app-restaurante-carrito-v1`). `null` = no se pudo
 *   leer (almacenamiento bloqueado o contenido ilegible): ante la duda,
 *   aviso, nunca recarga automática.
 * - `formTouched`: la persona escribió o cambió algún campo en esta
 *   pantalla durante la sesión (eventos input/change reales; cubre el
 *   checkout nombre/teléfono, formularios del panel y buscadores).
 * - `fieldFocused`: un campo está enfocado ahora mismo (está a punto
 *   de escribir o escribiendo).
 * - `sheetOpen`: una hoja/diálogo modal está abierto (ficha de
 *   producto con opciones, menú del panel…).
 * - `panelWork`: carrito de caja o pedido manual del panel con
 *   artículos (marcado con data-trabajo-en-curso en esas pantallas;
 *   ese carrito vive solo en memoria y se perdería al recargar).
 *
 * Sesión y carrito del cliente viven en localStorage y sobreviven a la
 * recarga en ambos caminos; lo que se protege es el trabajo a medias
 * que solo existe en pantalla.
 */
export interface WorkInProgressSignals {
  cartLines: number | null;
  formTouched: boolean;
  fieldFocused: boolean;
  sheetOpen: boolean;
  panelWork: boolean;
}

export type UpdateDecision = 'automatica' | 'avisar';

export function decideUpdateAction(
  signals: WorkInProgressSignals,
): UpdateDecision {
  if (signals.cartLines === null || signals.cartLines > 0) return 'avisar';
  if (signals.formTouched || signals.fieldFocused) return 'avisar';
  if (signals.sheetOpen || signals.panelWork) return 'avisar';
  return 'automatica';
}

/**
 * Ruta de rescate `?actualizar=1` (30-dic-2026): la app NUEVA que la
 * recibe desregistra los service workers de su alcance, borra las
 * cachés de la app y recarga limpia una vez, sin el parámetro (para no
 * entrar en bucle). Ojo honesto: un cascarón VIEJO no conoce esta ruta
 * y la ignora, así que no rescata por sí sola un teléfono atascado en
 * la versión anterior; sirve de esta versión en adelante y, esta vez,
 * abriéndola en Safari (que descarga el cascarón nuevo de la red).
 */
export const RESCUE_PARAM = 'actualizar';

export const hasRescueParam = (search: string): boolean =>
  new URLSearchParams(search).get(RESCUE_PARAM) === '1';

/** URL limpia tras el rescate: quita solo `actualizar`, conserva el resto. */
export function stripRescueParam(url: string): string {
  const parsed = new URL(url);
  parsed.searchParams.delete(RESCUE_PARAM);
  return parsed.toString();
}

/** Prefijo de las cachés propias (espejo de public/sw.js): el rescate
 * borra solo estas, nunca cachés de otros sitios del mismo origen. */
export const APP_CACHE_PREFIX = 'app-restaurante-';

export interface CacheRequestInfo {
  url: string;
  method: string;
  mode?: string;
  destination?: string;
  /** Origen de la propia app, ej. https://iordivalencia-lab.github.io */
  appOrigin: string;
}

const DATA_PATH = /\/(rest|auth|storage|functions|realtime)\/v1\//;

export function cacheStrategyFor(request: CacheRequestInfo): CacheStrategy {
  let url: URL;
  try {
    url = new URL(request.url);
  } catch {
    return 'sin-interceptar';
  }
  if (request.method.toUpperCase() !== 'GET') return 'solo-red';
  if (url.origin !== request.appOrigin) {
    // Supabase y cualquier otro origen: datos o fotos firmadas que vencen.
    return 'sin-interceptar';
  }
  if (DATA_PATH.test(url.pathname)) return 'solo-red';
  if (request.mode === 'navigate' || request.destination === 'document') {
    return 'red-primero';
  }
  if (/\.(?:js|css|svg|png|jpg|jpeg|webp|ico|woff2?)$/i.test(url.pathname)
      || url.pathname.includes('/assets/')
      || url.pathname.includes('/icons/')
      || url.pathname.endsWith('manifest.webmanifest')) {
    return 'cache-primero';
  }
  return 'red-primero';
}

/** ¿Se puede enviar un pedido/cita/reservación ahora? Sin red: no, y se dice. */
export function offlineSubmitError(online: boolean): string | null {
  return online
    ? null
    : 'Sin conexión: tu solicitud NO se envió. Revisa tu internet y '
      + 'vuelve a intentarlo; tu carrito y tus datos se conservaron.';
}

export type InstallPlatform = 'ios' | 'android' | 'escritorio' | 'desconocido';

export function installPlatform(userAgent: string): InstallPlatform {
  const ua = userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  if (/android/.test(ua)) return 'android';
  if (/windows|macintosh|linux|cros/.test(ua)) return 'escritorio';
  return 'desconocido';
}

/** Instrucciones honestas cuando el navegador no ofrece instalar directo. */
export function installInstructions(platform: InstallPlatform): string[] {
  switch (platform) {
    case 'ios':
      return [
        'Abre esta página en Safari.',
        'Toca el botón Compartir (el cuadro con la flecha hacia arriba).',
        'Elige «Agregar a pantalla de inicio» y confirma con «Agregar».',
      ];
    case 'android':
      return [
        'Abre el menú ⋮ de Chrome.',
        'Elige «Instalar app» o «Agregar a pantalla de inicio».',
        'Confirma con «Instalar» o «Agregar».',
      ];
    case 'escritorio':
      return [
        'Busca el icono de instalar en la barra de direcciones de Chrome o Edge.',
        'O abre el menú del navegador y elige «Instalar APP RESTAURANTE».',
      ];
    default:
      return [
        'Abre el menú de tu navegador.',
        'Elige «Instalar app» o «Agregar a pantalla de inicio» si aparece.',
      ];
  }
}

/** Ya instalada (standalone) no se vuelve a ofrecer instalar. */
export const isStandaloneDisplay = (
  displayModeStandalone: boolean, iosStandalone: boolean,
): boolean => displayModeStandalone || iosStandalone;
