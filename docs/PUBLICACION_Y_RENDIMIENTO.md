# Publicación y rendimiento móvil (puesta en producción, 29-dic-2026)

## Qué cambió y por qué

La carga en datos móviles era un problema real: la app era **un solo
JS de 1.32 MB** (todo el panel, superadministrador, reservas y la
primera pantalla juntos). Ahora el código va **dividido por ruta y por
módulo**: la primera pantalla descarga solo lo suyo; tienda, cuenta,
registro, superadministrador y cada módulo del panel se descargan al
abrirlos por primera vez y quedan en la caché de la PWA. Las librerías
(React, Supabase, router) van en archivos propios con huella: una
publicación nueva no obliga a volver a descargarlas.

### Números medidos (build `VITE_BASE_PATH=/APP-LOXICHA-MUSE/`)

| | Antes | Después |
|---|---|---|
| Primera pantalla JS+CSS+HTML (sin comprimir) | 1,421,559 B | 648,298 B (**−54 %**) |
| Primera pantalla (gzip nivel 9) | 360,974 B | ≈184,000 B (**−49 %**) |
| De eso, librerías con caché estable entre publicaciones | 0 B | 475,244 B (React 217,545 + Supabase 218,680 + router 39,019) |
| Código propio de la primera pantalla | todo junto | 110,310 B JS + 44,487 B CSS |
| Archivos en `dist/assets/` | 2 | 67 (con huella, caché-primero en el SW) |

Además, sin medir en bytes pero con efecto directo en datos móviles:

- Cambiar de pestaña en el panel **ya no recarga todos los datos** del
  negocio (antes remontaba el panel completo en cada cambio).
- La carga del panel pasó de ~8 oleadas secuenciales de consultas a
  **una sola oleada en paralelo**.
- La primera pantalla solo descarga el catálogo de **tiendas de
  comida**, no el de todos los giros; y las vistas públicas se leen
  **paginadas** (PostgREST corta en 1000 filas sin avisar: productos
  que desaparecían en silencio al crecer).
- Fotos con carga diferida en todas las pantallas.
- El service worker (v2) precachea al instalar los JS/CSS con huella
  que referencia el index: abrir sin conexión tras la primera visita
  ya no puede quedarse sin código.

## Procedimiento exacto de publicación (CAMBIÓ: ya no es HTML único)

Publicar **todo el contenido de `dist/`** tal cual, conservando
carpetas, en la raíz del repo `iordivalencia-lab/APP-LOXICHA-MUSE`:

```
index.html                  ← raíz
404.html                    ← copia de index.html (rutas SPA en Pages)
manifest.webmanifest        ← raíz
sw.js                       ← raíz (CACHE_VERSION v2 en esta versión)
offline.html                ← raíz
favicon.svg                 ← raíz
icons.svg                   ← raíz
icons/apple-touch-icon.png
icons/icon-192.png
icons/icon-512.png
icons/maskable-512.png
assets/…                    ← TODOS los archivos de dist/assets/
                              (JS/CSS con huella; no renombrar ninguno)
```

Reglas que no se pueden romper:

1. **Nunca subir solo `index.html`.** Sin `assets/` la app no arranca
   (pantalla de carga eterna). Si una publicación queda a medias, la
   app avisa en español y recarga una vez al detectar la versión
   nueva; no queda en blanco.
2. **No borrar `assets/` viejos en la misma publicación** si se puede
   evitar: quien tenga la app abierta con la versión anterior puede
   pedir un módulo diferido viejo; si ya no existe, la app recarga una
   vez y toma la versión nueva (sesión y carrito se conservan). Borrar
   huellas de hace varias versiones sí es seguro.
3. **`404.html` = copia exacta del `index.html` nuevo** en cada
   publicación (GitHub Pages lo sirve en rutas como `/panel/…`).
4. Subir también el **`sw.js` nuevo** siempre que cambie el cascarón
   y subir `CACHE_VERSION` en `public/sw.js` antes de compilar: es lo
   que hace aparecer el aviso «Hay una versión nueva».
5. Compilar con la base del sitio:
   `VITE_BASE_PATH=/APP-LOXICHA-MUSE/ npm run build`
   y verificar antes: `npm test`, `npm run lint` (0 errores) y, si hay
   migración, `scripts/test-sql.py` + `--install-sql`.
6. La migración de esta puesta en producción es
   `20261229002300_puesta_en_produccion.sql` (después de la 022; no
   toca datos). `supabase/install.sql` ya va regenerado hasta la 023.

## Si algo sale mal al publicar

- Pantalla de carga que no avanza en un teléfono: casi seguro faltó
  `assets/` o el `404.html` quedó viejo. Re-subir `dist/` completo.
- «Hay una versión nueva» que no se va: tocar **Actualizar**; si
  persiste, cerrar la app instalada y reabrirla (la caché vieja se
  limpia sola al activarse el SW nuevo).
- Sin conexión y pantalla que no se había abierto nunca en ese
  teléfono: es honesto, la app lo dice y conserva el carrito; ese
  módulo se descarga la primera vez que se abre con conexión.
