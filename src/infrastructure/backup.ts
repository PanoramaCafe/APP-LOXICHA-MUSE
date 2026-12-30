// Respaldo/restauración (Bloque H, docs/RESPALDO_RESTAURACION.md).
// Real: RPC con permiso + auditoría (migración 022); el servidor decide
// qué entra y nunca expone datos de otro establecimiento. Demo: mismo
// formato JSON construido/aplicado sobre el adaptador local etiquetado,
// solo con datos del establecimiento elegido.
import { supabase } from '../lib/supabase';
import {
  BACKUP_VERSION, checkPlatformBackup, checkStoreBackup,
  PLATFORM_BACKUP_FORMAT, STORE_BACKUP_FORMAT,
} from '../domain/backup';
import type { DB } from '../domain/types';
import { uid } from '../domain/types';

function client() {
  if (!supabase) throw new Error('Supabase no está configurado en este entorno.');
  return supabase;
}

const friendlyBackupError = (error: unknown): Error => {
  const message = error instanceof Error ? error.message : String(error);
  if (/export_store_backup|import_store_backup|export_platform_backup|import_platform_backup|does not exist|schema cache/i.test(message)) {
    return new Error(
      'El respaldo aún no está activado en el servidor (falta aplicar la '
      + 'migración 022). No se exportó ni se importó nada.');
  }
  return error instanceof Error ? error : new Error(message);
};

export async function exportStoreBackup(storeId: string): Promise<unknown> {
  const { data, error } = await client()
    .rpc('export_store_backup', { p_store_id: storeId });
  if (error) throw friendlyBackupError(error);
  return data;
}

export async function importStoreBackup(
  storeId: string, backup: unknown,
): Promise<Record<string, unknown>> {
  const check = checkStoreBackup(backup);
  if (!check.ok) throw new Error(check.error ?? 'Respaldo no válido.');
  const { data, error } = await client().rpc('import_store_backup', {
    p_store_id: storeId, p_backup: backup,
  });
  if (error) throw friendlyBackupError(error);
  return (data ?? {}) as Record<string, unknown>;
}

export async function exportPlatformBackup(): Promise<unknown> {
  const { data, error } = await client().rpc('export_platform_backup');
  if (error) throw friendlyBackupError(error);
  return data;
}

export async function importPlatformBackup(
  backup: unknown,
): Promise<Record<string, unknown>> {
  const check = checkPlatformBackup(backup);
  if (!check.ok) throw new Error(check.error ?? 'Respaldo no válido.');
  const { data, error } = await client().rpc('import_platform_backup', {
    p_backup: backup,
  });
  if (error) throw friendlyBackupError(error);
  return (data ?? {}) as Record<string, unknown>;
}

// --- Demo local (mismo formato, solo el establecimiento elegido) ----------

export function buildDemoStoreBackup(db: DB, tenantId: string): unknown {
  const tenant = db.tenants.find((t) => t.id === tenantId);
  if (!tenant) throw new Error('Establecimiento no encontrado en la demo.');
  const categories = db.categories.filter((c) => c.tenantId === tenantId);
  const categoryName = new Map(categories.map((c) => [c.id, c.name]));
  return {
    format: STORE_BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exported_at: new Date().toISOString(),
    demo: true,
    store: {
      name: tenant.name, sector: tenant.sector,
      municipality: tenant.municipality, state: tenant.state,
      locality: tenant.locality ?? null, timezone: tenant.timezone,
      currency: tenant.currency, schedule: tenant.schedule,
      public_description: tenant.publicDescription ?? '',
      opening_hours: tenant.openingHours ?? null,
      open_override: tenant.openOverride ?? 'auto',
    },
    branches: db.branches.filter((b) => b.tenantId === tenantId)
      .map((b) => ({ name: b.name, address: b.address, is_active: b.active })),
    categories: categories.map((c) => ({ name: c.name, is_active: c.active })),
    products: db.products
      .filter((p) => p.tenantId === tenantId && !p.isSupply)
      .map((p) => ({
        name: p.name, description: p.description, kind: p.kind,
        category_name: categoryName.get(p.categoryId) ?? null,
        price: p.price, unit: p.unit, is_available: p.available,
        is_active: p.active, is_featured: p.featured === true,
        variants: p.variants.map((v) => ({
          name: v.name, price: v.price, is_available: v.available,
          is_active: v.active, sort_order: v.sortOrder,
        })),
        extras: p.extras.map((e) => ({
          name: e.name, price: e.price, is_available: e.available,
          is_active: e.active, sort_order: e.sortOrder,
        })),
      })),
    promotions: [],
    restaurant_tables: (db.restaurantTables ?? [])
      .filter((t) => t.tenantId === tenantId)
      .map((t) => ({ name: t.name, capacity: t.capacity, is_active: t.active })),
  };
}

interface BackupProduct {
  name: string; description?: string; category_name?: string | null;
  price?: number; unit?: string; is_available?: boolean;
  is_active?: boolean; is_featured?: boolean;
  variants?: { name: string; price: number; is_available?: boolean }[];
  extras?: { name: string; price: number; is_available?: boolean }[];
}

/**
 * Aplica el respaldo en la demo fusionando por nombre (no borra nada que
 * no venga en el archivo). Devuelve conteos para avisar qué pasó.
 */
export function applyDemoStoreBackup(
  db: DB, tenantId: string, backup: unknown,
): { categories: number; products: number } {
  const check = checkStoreBackup(backup);
  if (!check.ok) throw new Error(check.error ?? 'Respaldo no válido.');
  const data = backup as {
    categories?: { name: string }[];
    products?: BackupProduct[];
  };
  const categoryIdByName = new Map(
    db.categories.filter((c) => c.tenantId === tenantId)
      .map((c) => [c.name.toLowerCase(), c.id]));
  let categories = 0;
  for (const category of data.categories ?? []) {
    const key = category.name.trim().toLowerCase();
    if (!key || categoryIdByName.has(key)) continue;
    const id = uid();
    db.categories.push({
      id, tenantId, name: category.name.trim(), active: true,
    });
    categoryIdByName.set(key, id);
    categories += 1;
  }
  let products = 0;
  for (const item of data.products ?? []) {
    const name = item.name?.trim();
    if (!name) continue;
    const categoryId = item.category_name
      ? categoryIdByName.get(item.category_name.trim().toLowerCase()) ?? ''
      : '';
    const existing = db.products.find((p) => p.tenantId === tenantId
      && p.name.toLowerCase() === name.toLowerCase()
      && (p.categoryId ?? '') === categoryId);
    const variants = (item.variants ?? []).map((v, index) => ({
      id: uid(), tenantId, productId: existing?.id ?? '',
      name: v.name, price: Number(v.price) || 0,
      available: v.is_available !== false, active: true, sortOrder: index,
    }));
    const extras = (item.extras ?? []).map((e, index) => ({
      id: uid(), tenantId, productId: existing?.id ?? '',
      name: e.name, price: Number(e.price) || 0,
      available: e.is_available !== false, active: true, sortOrder: index,
    }));
    if (existing) {
      existing.description = item.description ?? existing.description;
      existing.price = Number(item.price) || existing.price;
      existing.available = item.is_available !== false;
      if (variants.length > 0) {
        existing.variants = variants.map((v) => ({ ...v, productId: existing.id }));
      }
      if (extras.length > 0) {
        existing.extras = extras.map((e) => ({ ...e, productId: existing.id }));
      }
    } else {
      const id = uid();
      db.products.push({
        id, tenantId, categoryId, name,
        description: item.description ?? '', kind: 'producto', sku: '',
        price: Number(item.price) || 0, cost: 0, stock: 0, minStock: 0,
        unit: item.unit ?? 'pieza', available: item.is_available !== false,
        active: item.is_active !== false, featured: item.is_featured === true,
        variants: variants.map((v) => ({ ...v, productId: id })),
        extras: extras.map((e) => ({ ...e, productId: id })),
        choiceGroups: [],
      });
    }
    products += 1;
  }
  return { categories, products };
}

export { PLATFORM_BACKUP_FORMAT };
