/* eslint-disable react-refresh/only-export-components -- módulo utilitario de carga diferida: exporta la fábrica lazyScreen junto a sus componentes de carga/error, no es una pantalla. */
// Carga diferida por ruta/módulo (rendimiento móvil): la primera pantalla
// solo descarga lo que necesita; panel, superadmin, reservas y demás
// módulos llegan al abrirlos. Con archivos con huella + PWA, cada pedazo
// se guarda en caché y la siguiente visita no lo vuelve a bajar.
//
// Si el pedazo no carga (sin conexión o versión nueva publicada mientras
// la app estaba abierta), nunca queda pantalla en blanco: con conexión se
// recarga UNA vez para tomar la versión vigente; si no, se muestra un
// aviso en español con botón de reintento. Sesión y carrito viven en
// localStorage y no se pierden al recargar.
import React, {
  Component, Suspense, lazy,
  type ComponentType, type ReactNode,
} from 'react';

const RELOAD_KEY = 'app-restaurante-recarga-por-version';
const RELOAD_GUARD_MS = 30_000;

/** ¿Este error es de un pedazo de código que no se pudo descargar? */
export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /dynamically imported module|loading chunk|chunkloaderror|failed to fetch.*\.js|importing a module script failed/i
    .test(message);
}

/**
 * Decide si recargar para tomar la versión nueva: solo con conexión y
 * como máximo una vez por ventana corta (sin bucles de recarga).
 */
export function shouldReloadForChunk(
  online: boolean, lastReloadAt: number, now: number,
): boolean {
  return online && now - lastReloadAt > RELOAD_GUARD_MS;
}

function lastReloadAt(): number {
  try {
    return Number(sessionStorage.getItem(RELOAD_KEY) ?? 0) || 0;
  } catch {
    return 0;
  }
}

function markReload(): void {
  try {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch { /* sin almacenamiento: la guarda es solo anti-bucle */ }
}

export function CargandoPantalla({ label = 'Cargando…' }: { label?: string }) {
  return (
    <main aria-busy="true" style={{ padding: 24, maxWidth: 640, margin: '0 auto', fontFamily: 'system-ui, sans-serif' }}>
      <p role="status">
        <span className="spinner" aria-hidden="true" /> {label}
      </p>
    </main>
  );
}

interface BoundaryState { failed: boolean }

class ChunkErrorBoundary extends Component<
  { children: ReactNode; label: string }, BoundaryState
> {
  state: BoundaryState = { failed: false };

  static getDerivedStateFromError(): BoundaryState {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const online = typeof navigator === 'undefined' || navigator.onLine;
    return (
      <main style={{ padding: 24, maxWidth: 640, margin: '0 auto', fontFamily: 'system-ui, sans-serif' }}>
        <section role="alert" style={{ border: '1px solid #e7dccd', borderRadius: 12, padding: 20, background: '#fff' }}>
          <h2>No se pudo cargar esta pantalla</h2>
          <p>
            {online
              ? 'Puede que haya una versión nueva de la app. Vuelve a intentarlo; tu sesión y tu carrito se conservan.'
              : 'Estás sin conexión y esta pantalla aún no se había descargado en tu teléfono. Revisa tu internet y vuelve a intentarlo; tu carrito se conservó.'}
          </p>
          <button
            type="button"
            style={{ minHeight: 44, padding: '10px 20px', borderRadius: 8, border: 0, background: '#b23a1f', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
            onClick={() => window.location.reload()}
          >
            Reintentar
          </button>
        </section>
      </main>
    );
  }
}

/**
 * Componente diferido con reintento honesto. `factory` es el import()
 * dinámico del módulo; `label` es el texto de carga en español.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- fábrica genérica de componentes con cualquier props
export function lazyScreen<C extends ComponentType<any>>(
  factory: () => Promise<{ default: C }>,
  label = 'Cargando…',
): C {
  const Lazy = lazy(async () => {
    try {
      return await factory();
    } catch (error) {
      if (isChunkLoadError(error)
        && shouldReloadForChunk(navigator.onLine, lastReloadAt(), Date.now())) {
        markReload();
        window.location.reload();
        // La recarga ya va en camino; no renderizar nada roto mientras tanto.
        return { default: (() => null) as unknown as C };
      }
      throw error;
    }
  });
  return function LazyScreen(props: React.ComponentProps<C>) {
    return (
      <ChunkErrorBoundary label={label}>
        <Suspense fallback={<CargandoPantalla label={label} />}>
          <Lazy {...props} />
        </Suspense>
      </ChunkErrorBoundary>
    );
  } as unknown as C;
}
