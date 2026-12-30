// Fotos del negocio y del menú (migración 014, docs/MENU_DESDE_CERO.md).
//
// Modelo: en la base se guarda una REFERENCIA, nunca una URL firmada:
//   storage://store-media/<store_id>/<tipo>/<uuid>.webp   (bucket privado)
// o una URL https externa que el dueño pegó a mano, o (solo demo) un
// data URL local. Para mostrar, la referencia se resuelve a URL firmada
// temporal; la política de Storage solo deja leer en público las fotos
// referenciadas por productos/negocios públicos, y subir/borrar solo a
// miembros con permiso de esa tienda (products.write / settings.write).
// Los comprobantes de gasto (Bloque C) viven en <tienda>/comprobantes/…:
// solo expenses.write sube y solo expenses.read lee; nunca son públicos.
//
// Sin dependencias: la compresión/redimensión usa canvas del navegador.
import { supabase } from '../lib/supabase';

export const MEDIA_BUCKET = 'store-media';
export type MediaKind =
  'productos' | 'categorias' | 'portada' | 'logo' | 'comprobantes'
  | 'servicios' | 'alojamiento' | 'eventos';
export const MEDIA_KINDS: MediaKind[] = [
  'productos', 'categorias', 'portada', 'logo', 'comprobantes', 'servicios',
  'alojamiento', 'eventos',
];

export const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // antes de comprimir
export const ACCEPTED_IMAGE_TYPES = [
  'image/jpeg', 'image/png', 'image/webp',
] as const;

/** Referencia interna guardada en image_url / cover_image_url / logo. */
export const storageRef = (path: string): string =>
  `storage://${MEDIA_BUCKET}/${path}`;

/** Ruta dentro del bucket si el valor es referencia interna; si no, null. */
export function parseStorageRef(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  const prefix = `storage://${MEDIA_BUCKET}/`;
  if (!value.startsWith(prefix)) return null;
  const path = value.slice(prefix.length);
  return path && !path.includes('..') ? path : null;
}

export const isStorageRef = (value: string | null | undefined): boolean =>
  parseStorageRef(value) !== null;

/**
 * URL de imagen segura para pintar (auditoría 30-dic-2026): solo https
 * o data:image. javascript:, data:text/html, http: y demás esquemas
 * guardados en la base (o pegados a mano) nunca llegan a un <img> ni a
 * un enlace de comprobante en la sesión de otra persona.
 */
export function safeImageUrl(
  value: string | null | undefined,
): string | null {
  if (!value) return null;
  if (/^https:\/\/[^\s]+$/.test(value)) return value;
  if (/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(value)) {
    return value;
  }
  return null;
}

/** Ruta nueva para una foto: siempre dentro de la carpeta de la tienda. */
export function buildMediaPath(
  storeId: string, kind: MediaKind, extension: string,
  id: string = globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `foto-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
): string {
  const ext = extension.replace(/^\./, '').toLowerCase();
  return `${storeId}/${kind}/${id}.${ext}`;
}

/** Validación previa en cliente (el bucket también limita tipo/tamaño). */
export function validateImageMeta(meta: {
  type: string; size: number;
}): string | null {
  if (!(ACCEPTED_IMAGE_TYPES as readonly string[]).includes(meta.type)) {
    return 'Esa imagen no es válida: usa una foto JPG, PNG o WebP.';
  }
  if (!Number.isFinite(meta.size) || meta.size <= 0) {
    return 'Esa imagen está vacía o dañada. Prueba con otra foto.';
  }
  if (meta.size > MAX_IMAGE_BYTES) {
    return 'La foto pesa más de 8 MB. Prueba con una más ligera o recórtala.';
  }
  return null;
}

/** Dimensiones destino conservando proporción (sin agrandar). */
export function scaledDimensions(
  width: number, height: number, maxSide: number,
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

const MAX_SIDE: Record<MediaKind, number> = {
  productos: 1000, categorias: 600, portada: 1400, logo: 600,
  comprobantes: 1400,
  servicios: 1000,
  alojamiento: 1200,
  eventos: 1200,
};

/**
 * Redimensiona y comprime en el navegador (WebP si se puede, si no JPEG).
 * Si el navegador no puede procesarla, devuelve el archivo original ya
 * validado: la subida sigue siendo posible.
 */
export async function compressImage(
  file: File, kind: MediaKind,
): Promise<{ blob: Blob; extension: string; contentType: string }> {
  const fallback = {
    blob: file as Blob,
    extension: file.type === 'image/png' ? 'png'
      : file.type === 'image/webp' ? 'webp' : 'jpg',
    contentType: file.type,
  };
  try {
    const bitmap = await createImageBitmap(file);
    const { width, height } = scaledDimensions(
      bitmap.width, bitmap.height, MAX_SIDE[kind]);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return fallback;
    context.drawImage(bitmap, 0, 0, width, height);
    bitmap.close();
    const webp = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/webp', 0.82));
    if (webp && webp.type === 'image/webp') {
      return { blob: webp, extension: 'webp', contentType: 'image/webp' };
    }
    const jpeg = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.85));
    if (jpeg) {
      return { blob: jpeg, extension: 'jpg', contentType: 'image/jpeg' };
    }
    return fallback;
  } catch {
    return fallback;
  }
}

/** Foto demo: data URL comprimido que vive solo en el navegador. */
export async function imageFileToDataUrl(
  file: File, kind: MediaKind,
): Promise<string> {
  const { blob } = await compressImage(file, kind);
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(
      'No se pudo leer la foto. Prueba con otra imagen.'));
    reader.readAsDataURL(blob);
  });
}

function friendlyMediaError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('bucket not found') || m.includes('not found')
      || m.includes('does not exist')) {
    return 'La subida de fotos aún no está activada en el servidor '
      + '(falta aplicar la migración 014). Puedes pegar una URL o seguir sin foto.';
  }
  if (m.includes('row-level security') || m.includes('unauthorized')
      || m.includes('permission') || m.includes('policy')) {
    return 'Sin permiso para subir fotos de este establecimiento. '
      + 'Revisa tu rol o pide acceso al propietario.';
  }
  if (m.includes('payload too large') || m.includes('exceeded')
      || m.includes('file size')) {
    return 'La foto es demasiado grande para el servidor. Prueba con una más ligera.';
  }
  if (m.includes('mime') || m.includes('invalid') && m.includes('type')) {
    return 'Ese tipo de imagen no se acepta: usa JPG, PNG o WebP.';
  }
  if (m.includes('failed to fetch') || m.includes('network')) {
    return 'No se pudo conectar para subir la foto. Revisa tu conexión e inténtalo de nuevo.';
  }
  return 'No se pudo subir la foto. Inténtalo de nuevo; no se guardó nada.';
}

/**
 * Sube una foto real al bucket privado y devuelve la referencia a guardar
 * en la base. La foto se comprime antes de subir.
 */
export async function uploadStoreImage(input: {
  storeId: string; kind: MediaKind; file: File;
}): Promise<string> {
  const invalid = validateImageMeta(input.file);
  if (invalid) throw new Error(invalid);
  if (!supabase) {
    throw new Error('La subida de fotos necesita Supabase configurado.');
  }
  const { blob, extension, contentType } = await compressImage(
    input.file, input.kind);
  const path = buildMediaPath(input.storeId, input.kind, extension);
  const { error } = await supabase.storage.from(MEDIA_BUCKET)
    .upload(path, blob, { contentType, upsert: false });
  if (error) throw new Error(friendlyMediaError(error.message));
  return storageRef(path);
}

/** Borra el objeto de una referencia (best effort: nunca rompe el guardado). */
export async function deleteStoreImage(
  value: string | null | undefined,
): Promise<void> {
  const path = parseStorageRef(value);
  if (!path || !supabase) return;
  try {
    await supabase.storage.from(MEDIA_BUCKET).remove([path]);
  } catch {
    // Huérfano sin referencia: no es legible en público; no bloquea.
  }
}

const SIGNED_URL_SECONDS = 60 * 60 * 12;

/**
 * Resuelve referencias internas a URLs firmadas para mostrar (en lote).
 * URLs https/data:image pasan por la lista blanca de safeImageUrl; lo
 * que no se pueda firmar (foto de
 * tienda no pública, migración sin aplicar) devuelve null y la UI
 * muestra el icono de categoría, sin romper la pantalla.
 */
export async function resolveImageValues(
  values: (string | null | undefined)[],
): Promise<Map<string, string | null>> {
  const resolved = new Map<string, string | null>();
  const paths: string[] = [];
  for (const value of values) {
    if (!value || resolved.has(value)) continue;
    const path = parseStorageRef(value);
    if (path) {
      paths.push(path);
      resolved.set(value, null);
    } else {
      resolved.set(value, safeImageUrl(value));
    }
  }
  if (paths.length === 0 || !supabase) return resolved;
  try {
    const { data, error } = await supabase.storage.from(MEDIA_BUCKET)
      .createSignedUrls(paths, SIGNED_URL_SECONDS);
    if (error || !data) return resolved;
    for (const entry of data) {
      if (entry.path && entry.signedUrl && !entry.error) {
        resolved.set(storageRef(entry.path), entry.signedUrl);
      }
    }
  } catch {
    // Sin firma se muestra icono; el catálogo nunca se cae por una foto.
  }
  return resolved;
}

/** Una sola imagen para mostrar (panel): referencia → URL firmada o null. */
export async function resolveImageValue(
  value: string | null | undefined,
): Promise<string | null> {
  if (!value) return null;
  if (!isStorageRef(value)) return safeImageUrl(value);
  const resolved = await resolveImageValues([value]);
  return resolved.get(value) ?? null;
}
