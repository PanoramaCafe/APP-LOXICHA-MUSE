// Respaldo/restauración (Bloque H): formato versionado y validación pura.
// El respaldo de establecimiento cubre configuración, sucursales, horario,
// catálogo (categorías, productos, variantes, extras, grupos de elección),
// promociones y mesas. NO incluye ventas, caja, clientes ni contraseñas:
// eso es el respaldo completo de la base (procedimiento en
// docs/RESPALDO_RESTAURACION.md). El de plataforma cubre planes, módulos y
// giros; nunca datos privados de negocios ajenos.
//
// La autoridad es el servidor (RPC export/import con permiso y auditoría,
// migración 022); esta validación local solo evita subir un archivo
// equivocado y explica el error en español antes de tocar la base.

export const STORE_BACKUP_FORMAT = 'app-restaurante-respaldo-establecimiento';
export const PLATFORM_BACKUP_FORMAT = 'app-restaurante-respaldo-plataforma';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_BYTES = 5_000_000;

export interface BackupCheck {
  ok: boolean;
  error: string | null;
  summary: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const count = (value: unknown): number =>
  Array.isArray(value) ? value.length : 0;

export function checkStoreBackup(value: unknown): BackupCheck {
  if (!isRecord(value)) {
    return { ok: false, error: 'El archivo no es un respaldo válido (no es un objeto JSON).', summary: null };
  }
  if (value.format !== STORE_BACKUP_FORMAT) {
    return {
      ok: false, summary: null,
      error: 'Este archivo no es un respaldo de establecimiento de APP RESTAURANTE. '
        + 'Exporta uno desde Configuración → Respaldo.',
    };
  }
  if (value.version !== BACKUP_VERSION) {
    return {
      ok: false, summary: null,
      error: `Versión de respaldo no compatible (${String(value.version)}). `
        + 'Actualiza la app e inténtalo de nuevo.',
    };
  }
  if (!isRecord(value.store) || typeof value.store.name !== 'string'
      || !value.store.name.trim()) {
    return { ok: false, error: 'El respaldo no trae los datos del establecimiento.', summary: null };
  }
  const summary = [
    `«${value.store.name}»`,
    `${count(value.categories)} categorías`,
    `${count(value.products)} productos`,
    `${count(value.branches)} sucursales`,
    `${count(value.promotions)} promociones`,
  ].join(' · ');
  return { ok: true, error: null, summary };
}

export function checkPlatformBackup(value: unknown): BackupCheck {
  if (!isRecord(value)) {
    return { ok: false, error: 'El archivo no es un respaldo válido (no es un objeto JSON).', summary: null };
  }
  if (value.format !== PLATFORM_BACKUP_FORMAT) {
    return {
      ok: false, summary: null,
      error: 'Este archivo no es un respaldo de plataforma de APP RESTAURANTE.',
    };
  }
  if (value.version !== BACKUP_VERSION) {
    return {
      ok: false, summary: null,
      error: `Versión de respaldo no compatible (${String(value.version)}).`,
    };
  }
  const summary = [
    `${count(value.plans)} planes`,
    `${count(value.modules)} módulos`,
    `${count(value.business_sectors)} giros`,
  ].join(' · ');
  return { ok: true, error: null, summary };
}

/** Nombre de archivo con fecha, sin datos sensibles. */
export function backupFileName(kind: 'establecimiento' | 'plataforma',
  slug: string, at: Date = new Date()): string {
  const safeSlug = slug.toLowerCase().replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '') || kind;
  const date = at.toISOString().slice(0, 10);
  return `respaldo-${safeSlug}-${date}.json`;
}
