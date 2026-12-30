/* APP RESTAURANTE — service worker (Bloque H, docs/PWA_CONECTIVIDAD.md).
 *
 * Caché controlada: guarda solo el cascarón (HTML/JS/CSS/iconos) para
 * abrir rápido y sin conexión. NUNCA cachea datos: pedidos, precios,
 * disponibilidad, citas y reservaciones siempre vienen de la red, y sin
 * conexión la app lo dice en vez de fingir envíos o mostrar datos viejos
 * como actuales. La política espejo probada vive en
 * src/domain/pwaPolicy.ts (tests/pwaHorariosBusqueda.test.ts y
 * tests/pwaActualizacion.test.ts).
 *
 * VERSIÓN AUTOMÁTICA (30-dic-2026): este archivo es una PLANTILLA. Cada
 * build genera dist/sw.js sustituyendo el marcador de abajo por una
 * huella del contenido publicado (scripts/sw-version.mjs +
 * vite.config.ts). Así, cualquier cambio de la app cambia sw.js y el
 * navegador SÍ detecta la versión nueva. Antes la versión era manual
 * ('v2') y al no subirse, sw.js salía idéntico entre publicaciones: el
 * teléfono nunca se enteraba y seguía con la pantalla anterior.
 * NO subir CACHE_VERSION a mano ni publicar este archivo tal cual:
 * se publica el dist/sw.js generado, junto a todo dist/.
 *
 * Actualización automática segura (30-dic-2026): la versión nueva
 * espera (sin skipWaiting al instalar) y la PÁGINA decide: al abrir o
 * volver, si no hay carrito/formulario/trabajo en curso manda
 * SKIP_WAITING y recarga sola una vez por versión; si hay algo en
 * curso avisa «Hay una versión nueva» con botón. Sesión y carrito
 * viven en localStorage: no se pierden. Ruta de rescate
 * ?actualizar=1: esta versión la atiende en la navegación (red fresca,
 * sin cascarón guardado) y la página desregistra SW viejos de su
 * alcance, limpia las cachés de la app y recarga limpia una vez. Un
 * cascarón viejo no conoce la ruta: no rescata solo un teléfono
 * atascado en la versión anterior (esta vez puede necesitar Safari).
 */
'use strict';

// Sustituido en cada build por la huella de la publicación.
var CACHE_VERSION = '__APP_BUILD_VERSION__';
var SHELL_CACHE = 'app-restaurante-cascaron-' + CACHE_VERSION;
var ASSET_CACHE = 'app-restaurante-archivos-' + CACHE_VERSION;

// Espera máxima de la red al navegar antes de servir el cascarón
// guardado (espejo: NAVIGATION_TIMEOUT_MS en src/domain/pwaPolicy.ts).
// Sin esto, en datos móviles lentos la navegación se quedaba colgada
// esperando la red y al final servía la versión vieja sin avisar.
var NAVIGATION_TIMEOUT_MS = 3500;

// Rutas relativas al alcance del service worker: funcionan igual en la
// raíz (/) y en GitHub Pages (/APP-LOXICHA-MUSE/). Solo lo imprescindible:
// los iconos grandes (512/maskable) los pide el navegador al instalar,
// no hace falta descargarlos en cada actualización con datos móviles.
var SHELL_FILES = [
  './index.html',
  './offline.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/apple-touch-icon.png',
];

function fetchFresh(url) {
  // 'reload' salta la caché HTTP: el cascarón precacheado al instalar
  // debe ser el de ESTA versión, no el index viejo que GitHub Pages
  // pudo dejar en caché HTTP (max-age=600).
  return fetch(url, { cache: 'reload' });
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      // Cada archivo por separado: si falta uno (publicación parcial),
      // el resto sí queda guardado y la instalación no se cae.
      var shell = Promise.all(SHELL_FILES.map(function (file) {
        return fetchFresh(file).then(function (response) {
          if (response && response.ok) return cache.put(file, response);
          return undefined;
        }).catch(function () { /* opcional */ });
      }));
      // Cascarón completo: los JS/CSS con huella que referencia el index
      // (carga inicial dividida) también se guardan al instalar. Sin esto,
      // abrir sin conexión tras la primera visita podía quedarse sin
      // código que ejecutar, porque esa primera carga aún no pasaba por
      // el service worker. Los módulos diferidos se guardan al abrirlos.
      var assets = fetchFresh('./index.html')
        .then(function (response) { return response.text(); })
        .then(function (html) {
          var found = {};
          var pattern = /(?:src|href)="([^"]*\/assets\/[^"]+\.(?:js|css))"/g;
          var match;
          while ((match = pattern.exec(html)) !== null) {
            found[match[1]] = true;
          }
          return caches.open(ASSET_CACHE).then(function (assetCache) {
            return Promise.all(Object.keys(found).map(function (file) {
              // Con huella = inmutable: si ya está en la caché de la
              // versión anterior (React/Supabase/router no cambian entre
              // publicaciones), se copia localmente SIN red. Solo lo
              // nuevo se descarga. Actualizar deja de re-bajar las
              // librerías completas con datos móviles.
              return caches.match(file).then(function (cached) {
                if (cached) return assetCache.put(file, cached.clone());
                return assetCache.add(file);
              }).catch(function () { /* opcional */ });
            }));
          });
        })
        .catch(function () { /* sin red al instalar: se guarda al navegar */ });
      return Promise.all([shell, assets]);
    })
  );
  // Sin skipWaiting al instalar: la página decide cuándo aplicar la
  // versión nueva (sola si no hay nada en curso, con botón si lo hay).
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        if (key !== SHELL_CACHE && key !== ASSET_CACHE) {
          return caches.delete(key);
        }
        return Promise.resolve(false);
      }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('message', function (event) {
  if (!event.data) return;
  if (event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
  if (event.data.type === 'GET_VERSION' && event.ports && event.ports[0]) {
    // La app pregunta la versión en espera para recargar UNA vez por
    // versión (protección anti-bucle en src/modules/pwa/pwa.ts).
    event.ports[0].postMessage({ type: 'VERSION', version: CACHE_VERSION });
  }
});

var DATA_PATH = /\/(rest|auth|storage|functions|realtime)\/v1\//;
var STATIC_FILE = /\.(?:js|css|svg|png|jpg|jpeg|webp|ico|woff2?)$/i;

function isStaticAsset(url, request) {
  return STATIC_FILE.test(url.pathname)
    || url.pathname.indexOf('/assets/') !== -1
    || url.pathname.indexOf('/icons/') !== -1
    || url.pathname.slice(-21) === 'manifest.webmanifest'
    || request.destination === 'script'
    || request.destination === 'style'
    || request.destination === 'font';
}

self.addEventListener('fetch', function (event) {
  var request = event.request;
  var url;
  try {
    url = new URL(request.url);
  } catch (e) {
    return;
  }
  // Escrituras y datos: solo red, jamás caché ni respuestas fingidas.
  if (request.method !== 'GET') return;
  // Otro origen (Supabase, fotos firmadas que vencen): no interceptar.
  if (url.origin !== self.location.origin) return;
  if (DATA_PATH.test(url.pathname)) return;

  if (request.mode === 'navigate' || request.destination === 'document') {
    // Rescate ?actualizar=1: red fresca siempre, jamás el cascarón
    // guardado; la página nueva limpia SW/cachés y recarga sin el
    // parámetro. Sin conexión falla honesto (no se finge rescate).
    if (url.searchParams.get('actualizar') === '1') {
      event.respondWith(fetch(request.url, {
        cache: 'reload',
        credentials: 'same-origin',
        headers: { accept: 'text/html' },
      }));
      return;
    }
    // Navegación red primero CON timeout corto: con conexión siempre la
    // versión vigente (revalidando, sin servir el HTML viejo de la caché
    // HTTP de Pages); si la red tarda más que el timeout y hay cascarón
    // guardado, se abre ese de inmediato y la app avisa si hay versión
    // nueva (la comprobación de sw.js no pasa por esta ruta). Sin
    // cascarón guardado se espera a la red: nunca se finge offline por
    // lentitud. Sin conexión: cascarón o pantalla offline en español.
    var network = fetch(request.url, {
      cache: 'no-cache',
      credentials: 'same-origin',
      headers: { accept: 'text/html' },
    }).then(function (response) {
      if (response && response.ok) {
        var copy = response.clone();
        caches.open(SHELL_CACHE).then(function (cache) {
          cache.put('./index.html', copy);
        });
      }
      return response;
    });
    // Que el SW siga vivo para guardar el cascarón nuevo aunque el
    // timeout ya haya servido el guardado.
    event.waitUntil(network.catch(function () { return undefined; }));
    event.respondWith(
      caches.match('./index.html', { ignoreSearch: true }).then(function (cached) {
        if (!cached) {
          return network.catch(function () {
            return caches.match('./offline.html');
          });
        }
        var timeout = new Promise(function (resolve) {
          setTimeout(function () { resolve(cached); }, NAVIGATION_TIMEOUT_MS);
        });
        return Promise.race([network, timeout]).catch(function () {
          return cached;
        });
      })
    );
    return;
  }

  if (isStaticAsset(url, request)) {
    // Archivos con huella/iconos: caché primero y SOLO red si falta.
    // Antes además se refrescaba cada archivo en segundo plano en cada
    // apertura: en datos móviles eso competía con las consultas de la
    // primera pantalla sin aportar nada (la huella ya garantiza que el
    // contenido no cambia; la versión nueva trae huellas nuevas y su
    // propia caché). Si no está y no hay red, falla honesto.
    event.respondWith(
      caches.match(request).then(function (cached) {
        if (cached) return cached;
        return fetch(request).then(function (response) {
          if (response && response.ok) {
            var copy = response.clone();
            caches.open(ASSET_CACHE).then(function (cache) {
              cache.put(request, copy);
            });
          }
          return response;
        });
      })
    );
  }
  // Resto mismo origen: red primero sin guardar (datos no se cachean).
});

/* Notificaciones push (preparado, Bloque H): el manejador existe para
 * cuando haya servidor de envío con claves VAPID; GitHub Pages no puede
 * enviar push por sí solo. Sin ese servidor nadie manda estos mensajes
 * y la app no finge que llegan con la app cerrada. Ver
 * docs/PWA_CONECTIVIDAD.md §Notificaciones. */
self.addEventListener('push', function (event) {
  var data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { title: 'APP RESTAURANTE', body: event.data ? event.data.text() : '' };
  }
  var title = data.title || 'APP RESTAURANTE';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || 'Tienes una solicitud nueva por atender.',
    icon: './icons/icon-192.png',
    badge: './icons/icon-192.png',
    tag: data.tag || 'solicitud-nueva',
    data: { url: data.url || './' },
  }));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  var target = (event.notification.data && event.notification.data.url) || './';
  // Seguridad: solo rutas del propio origen (nunca URL externa).
  try {
    var parsed = new URL(target, self.location.href);
    target = parsed.origin === self.location.origin
      ? parsed.href : self.registration.scope;
  } catch (e) {
    target = self.registration.scope;
  }
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      .then(function (clients) {
        for (var i = 0; i < clients.length; i += 1) {
          if ('focus' in clients[i]) {
            if ('navigate' in clients[i]) clients[i].navigate(target);
            return clients[i].focus();
          }
        }
        return self.clients.openWindow(target);
      })
  );
});
