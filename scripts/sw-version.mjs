// Versión automática del service worker (30-dic-2026).
//
// Problema que corrige: public/sw.js era idéntico entre publicaciones
// (CACHE_VERSION manual 'v2' sin subir), así que el navegador nunca
// detectaba versión nueva y el teléfono seguía con el cascarón viejo.
//
// Ahora cada build genera dist/sw.js con una versión derivada del
// CONTENIDO real de la publicación (index.html, assets con huella,
// manifest, offline, iconos y la propia plantilla del SW): si algo de
// la app cambia, sw.js cambia byte a byte y el navegador sí detecta la
// actualización; si el build es idéntico, la versión es la misma y no
// se molesta a nadie con una «actualización» vacía. Sin paso manual.
import { createHash } from 'node:crypto';

export const BUILD_VERSION_PLACEHOLDER = '__APP_BUILD_VERSION__';

/**
 * Huella corta y estable de la publicación.
 * @param {{ name: string, content: string | Buffer | Uint8Array }[]} files
 * @returns {string} versión tipo «b1a2b3c4d5e6f» (13 caracteres)
 */
export function computeBuildVersion(files) {
  const hash = createHash('sha256');
  const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name));
  for (const file of sorted) {
    hash.update(file.name);
    hash.update('\0');
    hash.update(file.content);
    hash.update('\0');
  }
  return `b${hash.digest('hex').slice(0, 12)}`;
}

/**
 * Sustituye el marcador de la plantilla por la versión del build.
 * Falla en voz alta si el marcador no está: publicar un sw.js sin
 * versión única es exactamente el bug que esto corrige.
 */
export function renderServiceWorker(template, version) {
  if (!template.includes(BUILD_VERSION_PLACEHOLDER)) {
    throw new Error(
      'public/sw.js no contiene el marcador '
      + `${BUILD_VERSION_PLACEHOLDER}: sin él, dist/sw.js saldría `
      + 'idéntico entre publicaciones y la actualización no llegaría.',
    );
  }
  const rendered = template.split(BUILD_VERSION_PLACEHOLDER).join(version);
  if (rendered.includes(BUILD_VERSION_PLACEHOLDER)) {
    throw new Error('Quedó el marcador de versión sin sustituir en sw.js.');
  }
  return rendered;
}
