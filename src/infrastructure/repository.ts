// Capa de infraestructura.
// Interfaz de repositorio lista para un adaptador Supabase. El adaptador local de abajo es
// SOLO de desarrollo/demostración (localStorage): no es seguridad real ni sustituye RLS.
// Aun así aplica aislamiento por tenant en cada lectura/escritura para que la UI y el
// dominio se comporten igual que con el backend real.
import type { DB, Membership, User } from '../domain/types';
import { seedDB } from './seed';

export interface Repository {
  load(): DB;
  save(db: DB): void;
  resetDemo(): DB;
  clearAll(): void;
}

const KEY = 'app-restaurante-staging-db-v1';

export class LocalStorageRepository implements Repository {
  load(): DB {
    try {
      const raw = localStorage.getItem(KEY);
      if (raw) return JSON.parse(raw) as DB;
    } catch { /* datos corruptos: se regenera la demo */ }
    const db = seedDB();
    this.save(db);
    return db;
  }
  save(db: DB): void { localStorage.setItem(KEY, JSON.stringify(db)); }
  resetDemo(): DB { const db = seedDB(); this.save(db); return db; }
  clearAll(): void { localStorage.removeItem(KEY); }
}

/** Membresía activa del usuario en un tenant, o null. Base del aislamiento multi-tenant. */
export function membershipOf(db: DB, userId: string, tenantId: string): Membership | null {
  return db.memberships.find((m) => m.userId === userId && m.tenantId === tenantId && m.active) ?? null;
}

/** Tenants a los que el usuario puede entrar (superadmin: todos, ámbito plataforma). */
export function accessibleTenants(db: DB, user: User) {
  if (user.isSuperAdmin) return db.tenants;
  const ids = new Set(db.memberships.filter((m) => m.userId === user.id && m.active).map((m) => m.tenantId));
  return db.tenants.filter((t) => ids.has(t.id));
}

/**
 * Lectura tenant-scoped con verificación de membresía.
 * Lanza si el usuario no pertenece al tenant: así ninguna pantalla puede leer datos ajenos
 * aunque reciba un tenantId manipulado.
 */
export function scoped<T extends { tenantId: string }>(
  db: DB, user: User, tenantId: string, rows: T[],
): T[] {
  if (!user.isSuperAdmin && !membershipOf(db, user.id, tenantId))
    throw new Error('Acceso denegado: sin membresía en este establecimiento.');
  return rows.filter((r) => r.tenantId === tenantId);
}
