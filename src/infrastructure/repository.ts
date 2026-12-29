// Capa de infraestructura.
// Interfaz de repositorio lista para un adaptador Supabase. El adaptador local de abajo es
// SOLO de desarrollo/demostración (localStorage): no es seguridad real ni sustituye RLS.
// Aun así aplica aislamiento por tenant en cada lectura/escritura para que la UI y el
// dominio se comporten igual que con el backend real.
import type { DB, Membership, User } from '../domain/types';
import { DEFAULT_EXPENSE_CATEGORIES } from '../domain/finanzas';
import { seedDB } from './seed';

/**
 * Demo guardada antes del Bloque C: completa listas nuevas y activa los
 * módulos compras/gastos sin borrar lo que la persona ya capturó.
 */
export function normalizeDemoDb(db: DB): DB {
  db.payments ??= [];
  db.purchases ??= [];
  db.purchaseItems ??= [];
  db.purchasePayments ??= [];
  db.expenseCategories ??= [];
  db.expenses ??= [];
  db.recurringExpenses ??= [];
  db.recipeIngredients ??= [];
  db.variantRecipeFactors ??= [];
  db.recipeConsumptions ??= [];
  db.restaurantTables ??= [];
  // Bloque E: listas de agenda y barbería demo en datos guardados antes
  // de la agenda, sin borrar lo capturado.
  db.appointmentServices ??= [];
  db.professionals ??= [];
  db.professionalSchedules ??= [];
  db.professionalBlocks ??= [];
  db.agendaSettings ??= [];
  db.appointments ??= [];
  const barberId = 'tenant-barberia-demo';
  if (!db.tenants.some((tenant) => tenant.id === barberId)) {
    const fresh = seedDB();
    const ofBarber = <T extends { tenantId: string }>(rows?: T[]): T[] =>
      (rows ?? []).filter((r) => r.tenantId === barberId);
    db.tenants.push(...fresh.tenants.filter((x) => x.id === barberId));
    db.branches.push(...ofBarber(fresh.branches));
    db.memberships.push(...ofBarber(fresh.memberships));
    db.customers.push(...ofBarber(fresh.customers));
    db.operations.push(...ofBarber(fresh.operations));
    db.tenantModules.push(...ofBarber(fresh.tenantModules));
    db.appointmentServices.push(...ofBarber(fresh.appointmentServices));
    db.professionals.push(...ofBarber(fresh.professionals));
    db.professionalSchedules.push(...ofBarber(fresh.professionalSchedules));
    db.professionalBlocks.push(...ofBarber(fresh.professionalBlocks));
    db.agendaSettings.push(...ofBarber(fresh.agendaSettings));
    db.appointments.push(...ofBarber(fresh.appointments));
  }
  // Bloque F: listas de alojamiento/eventos y tenant demo en datos
  // guardados antes, sin borrar lo capturado.
  db.lodgingUnits ??= [];
  db.lodgingSettings ??= [];
  db.lodgingBlocks ??= [];
  db.lodgingReservations ??= [];
  db.eventItems ??= [];
  db.eventSessions ??= [];
  db.eventTicketTypes ??= [];
  db.eventSettings ??= [];
  db.eventOrders ??= [];
  db.eventTickets ??= [];
  const cabinsId = 'tenant-cabanas-eventos-demo';
  if (!db.tenants.some((tenant) => tenant.id === cabinsId)) {
    const fresh = seedDB();
    const ofCabins = <T extends { tenantId: string }>(rows?: T[]): T[] =>
      (rows ?? []).filter((r) => r.tenantId === cabinsId);
    db.tenants.push(...fresh.tenants.filter((x) => x.id === cabinsId));
    db.branches.push(...ofCabins(fresh.branches));
    db.memberships.push(...ofCabins(fresh.memberships));
    db.customers.push(...ofCabins(fresh.customers));
    db.operations.push(...ofCabins(fresh.operations));
    db.payments.push(...ofCabins(fresh.payments));
    db.tenantModules.push(...ofCabins(fresh.tenantModules));
    db.lodgingUnits.push(...ofCabins(fresh.lodgingUnits));
    db.lodgingSettings.push(...ofCabins(fresh.lodgingSettings));
    db.lodgingBlocks.push(...ofCabins(fresh.lodgingBlocks));
    db.lodgingReservations.push(...ofCabins(fresh.lodgingReservations));
    db.eventItems.push(...ofCabins(fresh.eventItems));
    db.eventSessions.push(...ofCabins(fresh.eventSessions));
    db.eventTicketTypes.push(...ofCabins(fresh.eventTicketTypes));
    db.eventSettings.push(...ofCabins(fresh.eventSettings));
    db.eventOrders.push(...ofCabins(fresh.eventOrders));
    db.eventTickets.push(...ofCabins(fresh.eventTickets));
  }
  for (const tenant of db.tenants) {
    for (const moduleKey of ['compras', 'gastos']) {
      if (!db.tenantModules.some((m) => m.tenantId === tenant.id
          && m.moduleKey === moduleKey)) {
        db.tenantModules.push({
          tenantId: tenant.id, moduleKey, contracted: false,
          activated: true,
        });
      }
    }
    if (!db.expenseCategories.some((c) => c.tenantId === tenant.id)) {
      DEFAULT_EXPENSE_CATEGORIES.forEach((name, i) => {
        db.expenseCategories!.push({
          id: `expcat-${tenant.id}-${i}`, tenantId: tenant.id, name,
          sortOrder: i, active: true,
        });
      });
    }
  }
  return db;
}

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
      if (raw) return normalizeDemoDb(JSON.parse(raw) as DB);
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

/** Tenants a los que el usuario puede entrar: solo donde es miembro.
 * Ser superadministrador no abre paneles ajenos (su ámbito es /superadmin). */
export function accessibleTenants(db: DB, user: User) {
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
  if (!membershipOf(db, user.id, tenantId))
    throw new Error('Acceso denegado: sin membresía en este establecimiento.');
  return rows.filter((r) => r.tenantId === tenantId);
}
