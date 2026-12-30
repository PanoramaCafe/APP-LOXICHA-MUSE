// Actualización que sí llega + carga móvil (30-dic-2026).
// Causa raíz del reporte de Jordy («tarda mucho en cargar y no aparece
// la actualización»): public/sw.js salía idéntico entre publicaciones
// (CACHE_VERSION manual 'v2' sin subir), el navegador nunca detectaba
// versión nueva y la navegación red-primero sin timeout se colgaba en
// datos móviles hasta servir el cascarón viejo sin avisar.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  computeBuildVersion, renderServiceWorker,
} from '../scripts/sw-version.mjs';
import {
  cacheStrategyFor, decideUpdateAction, hasRescueParam,
  isGeneratedBuildVersion, NAVIGATION_TIMEOUT_MS, shouldCheckForUpdate,
  shouldReloadForUpdate, stripRescueParam, UPDATE_CHECK_MIN_INTERVAL_MS,
  type WorkInProgressSignals,
} from '../src/domain/pwaPolicy';

const swTemplate = readFileSync(
  new URL('../public/sw.js', import.meta.url), 'utf8');

describe('versión automática del service worker', () => {
  const baseFiles = [
    { name: 'index.html', content: '<script src="/assets/index-aaa.js">' },
    { name: 'assets/index-aaa.js', content: 'console.log(1)' },
    { name: 'manifest.webmanifest', content: '{}' },
  ];

  it('misma publicación = misma versión (no molestar con update vacío)', () => {
    expect(computeBuildVersion(baseFiles))
      .toBe(computeBuildVersion([...baseFiles].reverse()));
  });

  it('cualquier cambio de la app cambia la versión de sw.js', () => {
    const before = computeBuildVersion(baseFiles);
    const changedAsset = computeBuildVersion([
      baseFiles[0],
      { name: 'assets/index-bbb.js', content: 'console.log(2)' },
      baseFiles[2],
    ]);
    const changedHtml = computeBuildVersion([
      { name: 'index.html', content: '<script src="/assets/index-ccc.js">' },
      baseFiles[1],
      baseFiles[2],
    ]);
    expect(changedAsset).not.toBe(before);
    expect(changedHtml).not.toBe(before);
    expect(isGeneratedBuildVersion(before)).toBe(true);
  });

  it('renderiza la plantilla y falla si falta el marcador', () => {
    const version = computeBuildVersion(baseFiles);
    const rendered = renderServiceWorker(swTemplate, version);
    expect(rendered).toContain(`var CACHE_VERSION = '${version}';`);
    expect(rendered).not.toContain('__APP_BUILD_VERSION__');
    // Sin marcador, el build debe tronar en vez de publicar un sw.js
    // idéntico entre publicaciones (el bug original).
    expect(() => renderServiceWorker("var CACHE_VERSION = 'v2';", version))
      .toThrow(/marcador/);
  });

  it('la plantilla ya no depende de subir CACHE_VERSION a mano', () => {
    expect(swTemplate).toContain("var CACHE_VERSION = '__APP_BUILD_VERSION__';");
    expect(swTemplate).not.toMatch(/CACHE_VERSION = 'v\d+'/);
  });
});

describe('estrategia de navegación y caché (espejo de public/sw.js)', () => {
  it('timeout de navegación corto y espejado en la plantilla', () => {
    expect(NAVIGATION_TIMEOUT_MS).toBeGreaterThan(0);
    expect(NAVIGATION_TIMEOUT_MS).toBeLessThanOrEqual(5000);
    expect(swTemplate).toContain(
      `var NAVIGATION_TIMEOUT_MS = ${NAVIGATION_TIMEOUT_MS};`);
    // Red primero revalidando + cascarón si tarda/falla la red.
    expect(swTemplate).toContain("cache: 'no-cache'");
    expect(swTemplate).toContain('Promise.race([network, timeout])');
  });

  it('assets con huella: caché primero sin refresco en segundo plano', () => {
    expect(cacheStrategyFor({
      url: 'https://iordivalencia-lab.github.io/APP-LOXICHA-MUSE/assets/index-aaa.js',
      method: 'GET', destination: 'script',
      appOrigin: 'https://iordivalencia-lab.github.io',
    })).toBe('cache-primero');
    // El SW ya no descarga de fondo cada archivo en cada apertura.
    expect(swTemplate).toContain('if (cached) return cached;');
  });

  it('datos y otros orígenes jamás se cachean', () => {
    const origin = 'https://iordivalencia-lab.github.io';
    expect(cacheStrategyFor({
      url: 'https://dgqghpudosrnvamvwets.supabase.co/rest/v1/marketplace_stores',
      method: 'GET', appOrigin: origin,
    })).toBe('sin-interceptar');
    expect(cacheStrategyFor({
      url: `${origin}/APP-LOXICHA-MUSE/`, method: 'GET',
      mode: 'navigate', appOrigin: origin,
    })).toBe('red-primero');
    expect(cacheStrategyFor({
      url: `${origin}/APP-LOXICHA-MUSE/assets/index-aaa.js`,
      method: 'POST', appOrigin: origin,
    })).toBe('solo-red');
  });

  it('precaché al instalar sin iconos grandes ni duplicar la raíz', () => {
    expect(swTemplate).not.toContain("'./icons/icon-512.png'");
    expect(swTemplate).not.toContain("'./icons/maskable-512.png'");
    expect(swTemplate).toContain("'./icons/icon-192.png'");
    // El cascarón precacheado se pide fresco, no de la caché HTTP vieja.
    expect(swTemplate).toContain("cache: 'reload'");
    // Al actualizar, los assets con huella ya guardados se copian de la
    // caché anterior sin red (no se re-descargan React/Supabase).
    expect(swTemplate).toContain('caches.match(file)');
  });
});

describe('detección y anti-bucle de actualización', () => {
  it('comprueba al abrir y al volver, sin ráfagas', () => {
    expect(shouldCheckForUpdate(0, 1000)).toBe(true);
    expect(shouldCheckForUpdate(1000, 1000 + UPDATE_CHECK_MIN_INTERVAL_MS - 1))
      .toBe(false);
    expect(shouldCheckForUpdate(1000, 1000 + UPDATE_CHECK_MIN_INTERVAL_MS))
      .toBe(true);
  });

  it('recarga una vez por versión, nunca en bucle', () => {
    expect(shouldReloadForUpdate('b1234567890ab', null)).toBe(true);
    expect(shouldReloadForUpdate('b1234567890ab', 'b1234567890ab')).toBe(false);
    expect(shouldReloadForUpdate('b1234567890ac', 'b1234567890ab')).toBe(true);
    expect(shouldReloadForUpdate(null, 'b1234567890ab')).toBe(true);
  });

  it('reconoce versiones generadas y rechaza el marcador sin compilar', () => {
    expect(isGeneratedBuildVersion('b1234567890ab')).toBe(true);
    expect(isGeneratedBuildVersion('__APP_BUILD_VERSION__')).toBe(false);
    expect(isGeneratedBuildVersion('v2')).toBe(false);
    expect(isGeneratedBuildVersion(null)).toBe(false);
  });

  it('el registro pide sw.js siempre a la red y avisa al volver', () => {
    const pwa = readFileSync(
      new URL('../src/modules/pwa/pwa.ts', import.meta.url), 'utf8');
    expect(pwa).toContain("updateViaCache: 'none'");
    expect(pwa).toContain('visibilitychange');
    expect(pwa).toContain('checkForUpdate(true)');
    // Nada se recarga solo: controllerchange exige tocar «Actualizar».
    expect(pwa).toContain('state.updateApplying');
  });
});


describe('actualización automática segura (30-dic-2026, iPhone atascado)', () => {
  const idle: WorkInProgressSignals = {
    cartLines: 0, formTouched: false, fieldFocused: false,
    sheetOpen: false, panelWork: false,
  };

  it('sin nada en curso se aplica sola al abrir/volver', () => {
    expect(decideUpdateAction(idle)).toBe('automatica');
  });

  it('con carrito, formulario, hoja o trabajo del panel solo avisa', () => {
    expect(decideUpdateAction({ ...idle, cartLines: 2 })).toBe('avisar');
    expect(decideUpdateAction({ ...idle, formTouched: true })).toBe('avisar');
    expect(decideUpdateAction({ ...idle, fieldFocused: true })).toBe('avisar');
    expect(decideUpdateAction({ ...idle, sheetOpen: true })).toBe('avisar');
    expect(decideUpdateAction({ ...idle, panelWork: true })).toBe('avisar');
  });

  it('ante la duda (carrito ilegible) avisa, nunca recarga sola', () => {
    expect(decideUpdateAction({ ...idle, cartLines: null })).toBe('avisar');
  });

  it('la página decide con señales reales y reevalúa al volver', () => {
    const pwa = readFileSync(
      new URL('../src/modules/pwa/pwa.ts', import.meta.url), 'utf8');
    expect(pwa).toContain('decideUpdateAction(workInProgress())');
    expect(pwa).toContain('app-restaurante-carrito-v1');
    expect(pwa).toContain('[data-trabajo-en-curso]');
    expect(pwa).toContain('[aria-modal="true"]');
    // La comprobación periódica en pleno uso nunca recarga sola.
    expect(pwa).toContain("checkForUpdate(false, 'en-uso')");
    // Anti-bucle: la automática respeta una recarga por versión.
    expect(pwa).toContain('applyUpdate(false)');
  });

  it('rescate ?actualizar=1: se detecta y se limpia sin bucle', () => {
    expect(hasRescueParam('?actualizar=1')).toBe(true);
    expect(hasRescueParam('?actualizar=0')).toBe(false);
    expect(hasRescueParam('')).toBe(false);
    expect(stripRescueParam(
      'https://iordivalencia-lab.github.io/APP-LOXICHA-MUSE/?actualizar=1&grupo=comida#/x'))
      .toBe('https://iordivalencia-lab.github.io/APP-LOXICHA-MUSE/?grupo=comida#/x');
    const pwa = readFileSync(
      new URL('../src/modules/pwa/pwa.ts', import.meta.url), 'utf8');
    // Solo SW de este alcance y solo cachés de la app: el origen de
    // GitHub Pages se comparte con otros proyectos.
    expect(pwa).toContain('reg.scope.startsWith(scopePrefix)');
    expect(pwa).toContain('key.startsWith(APP_CACHE_PREFIX)');
    expect(pwa).toContain('reg.unregister()');
    // El SW nuevo atiende el rescate con red fresca, sin cascarón.
    expect(swTemplate).toContain("url.searchParams.get('actualizar') === '1'");
    expect(swTemplate).toContain("cache: 'reload'");
  });
});
