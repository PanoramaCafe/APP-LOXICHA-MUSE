/* APP RESTAURANTE — service worker (Bloque H, docs/PWA_CONECTIVIDAD.md).
 *
 * Caché controlada: guarda solo el cascarón (HTML/JS/CSS/iconos) para
 * abrir rápido y sin conexión. NUNCA cachea datos: pedidos, precios,
 * disponibilidad, citas y reservaciones siempre vienen de la red, y sin
 * conexión la app lo dice en vez de fingir envíos o mostrar datos viejos
 * como actuales. La política espejo probada vive en
 * src/domain/pwaPolicy.ts (tests/pwaHorariosBusqueda.test.ts).
 *
 * Publicación: este archivo debe subirse JUNTO a index.html/404.html en
 * la raíz del sitio (GitHub Pages). Un service worker no puede vivir
 * dentro del HTML único ni en un blob: el navegador exige un archivo
 * propio del mismo origen. Si falta, la app funciona igual sin PWA.
 *
 * Actualización segura: la versión nueva espera; la app avisa «Hay una
 * versión nueva» y solo al tocar «Actualizar» se manda SKIP_WAITING y se
 * recarga una vez. Sesión y carrito viven en localStorage: no se pierden.
 */
'use strict';

// Subir la versión en cada publicación que cambie el cascarón.
var CACHE_VERSION = 'v2';
var SHELL_CACHE = 'app-restaurante-cascaron-' + CACHE_VERSION;
var ASSET_CACHE = 'app-restaurante-archivos-' + CACHE_VERSION;

// Rutas relativas al alcance del service worker: funcionan igual en la
// raíz (/) y en GitHub Pages (/APP-LOXICHA-MUSE/).
var SHELL_FILES = [
  './',
  './index.html',
  './offline.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(SHELL_CACHE).then(function (cache) {
      // Cada archivo por separado: si falta uno (publicación parcial),
      // el resto sí queda guardado y la instalación no se cae.
      var shell = Promise.all(SHELL_FILES.map(function (file) {
        return cache.add(file).catch(function () { /* opcional */ });
      }));
      // Cascarón completo: los JS/CSS con huella que referencia el index
      // (carga inicial dividida) también se guardan al instalar. Sin esto,
      // abrir sin conexión tras la primera visita podía quedarse sin
      // código que ejecutar, porque esa primera carga aún no pasaba por
      // el service worker. Los módulos diferidos se guardan al abrirlos.
      var assets = fetch('./index.html', { cache: 'no-cache' })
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
              return assetCache.add(file).catch(function () { /* opcional */ });
            }));
          });
        })
        .catch(function () { /* sin red al instalar: se guarda al navegar */ });
      return Promise.all([shell, assets]);
    })
  );
  // Sin skipWaiting automático: la actualización la confirma la persona.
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
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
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
    // Navegación red primero: con conexión siempre la versión vigente.
    // Sin conexión: cascarón guardado (la app avisa que está sin
    // conexión y bloquea envíos) o la pantalla offline en español.
    event.respondWith(
      fetch(request).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          caches.open(SHELL_CACHE).then(function (cache) {
            cache.put('./index.html', copy);
          });
        }
        return response;
      }).catch(function () {
        return caches.match('./index.html', { ignoreSearch: true })
          .then(function (cached) {
            return cached || caches.match('./offline.html');
          });
      })
    );
    return;
  }

  if (isStaticAsset(url, request)) {
    // Archivos con huella/iconos: caché primero y refresco en segundo
    // plano. Si no está y no hay red, falla honesto (sin inventar).
    event.respondWith(
      caches.match(request).then(function (cached) {
        var network = fetch(request).then(function (response) {
          if (response && response.ok) {
            var copy = response.clone();
            caches.open(ASSET_CACHE).then(function (cache) {
              cache.put(request, copy);
            });
          }
          return response;
        }).catch(function () { return cached; });
        return cached || network;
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
