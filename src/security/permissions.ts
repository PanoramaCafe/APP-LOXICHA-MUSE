// Seguridad de dominio: RBAC + ABAC.
// Reglas: denegación por defecto; denegaciones explícitas prevalecen sobre todo;
// nadie eleva sus propios privilegios; admin no nombra admins ni modifica owners.
// NOTA: esto es la capa de dominio. En producción la autoridad final es RLS + RPC en Supabase;
// ocultar algo en React nunca es una medida de seguridad.
import type { Membership, Role, User } from '../domain/types';

export const PERMISSIONS = [
  'dashboard.ver', 'productos.ver', 'productos.editar', 'inventario.ver', 'inventario.ajustar',
  'ventas.ver', 'ventas.crear', 'ventas.cancelar', 'clientes.ver', 'clientes.editar',
  'proveedores.ver', 'proveedores.editar', 'caja.ver', 'caja.operar', 'reportes.ver',
  'compras.ver', 'compras.editar', 'compras.cancelar',
  'gastos.ver', 'gastos.editar', 'gastos.cancelar',
  'personal.ver', 'personal.editar', 'configuracion.editar', 'modulos.editar',
  'operaciones.ver', 'operaciones.editar', 'cocina.ver', 'planes.ver',
  'agenda.ver', 'agenda.editar', 'agenda.configurar',
  'alojamiento.ver', 'alojamiento.editar', 'alojamiento.configurar',
  'eventos.ver', 'eventos.editar', 'eventos.configurar',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const ALL = [...PERMISSIONS];
export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  owner: ALL,
  admin: ALL.filter((p) => p !== 'modulos.editar'),
  staff: ['dashboard.ver', 'productos.ver', 'inventario.ver', 'ventas.ver', 'ventas.crear',
    'clientes.ver', 'clientes.editar', 'caja.ver', 'operaciones.ver', 'operaciones.editar', 'cocina.ver',
    // Recepción diaria de citas; configurar servicios/horarios es de
    // owner/admin o concesión individual agenda.configurar (Bloque E).
    'agenda.ver', 'agenda.editar',
    // Recepción diaria de reservaciones y taquilla; configurar unidades,
    // eventos y reglas es owner/admin o concesión individual (Bloque F).
    'alojamiento.ver', 'alojamiento.editar',
    'eventos.ver', 'eventos.editar'],
};
// Perfiles combinables (se suman al rol).
export const PROFILE_PERMISSIONS: Record<string, Permission[]> = {
  cajero: ['caja.operar', 'ventas.cancelar'],
  cocina: ['cocina.ver', 'operaciones.editar'],
  // Inventario recibe mercancía (compras) y puede dar de alta proveedores;
  // reportes solo lee compras/gastos para la rentabilidad. Cancelar compras
  // o gastos queda en owner/admin o concesión individual (Bloque C).
  inventario: ['inventario.ajustar', 'productos.editar', 'proveedores.ver',
    'proveedores.editar', 'compras.ver', 'compras.editar'],
  reportes: ['reportes.ver', 'compras.ver', 'gastos.ver'],
  // Recepción: agenda y clientes, sin configurar servicios ni horarios.
  recepcion: ['agenda.ver', 'agenda.editar', 'clientes.ver', 'clientes.editar',
    'alojamiento.ver', 'alojamiento.editar', 'eventos.ver', 'eventos.editar'],
};
export const PROFILE_NAMES = Object.keys(PROFILE_PERMISSIONS);

export function effectivePermissions(m: Membership | null | undefined): Set<string> {
  if (!m || !m.active) return new Set();
  const set = new Set<string>(ROLE_PERMISSIONS[m.role]);
  for (const profile of m.profiles) for (const p of PROFILE_PERMISSIONS[profile] ?? []) set.add(p);
  for (const g of m.grants) set.add(g);
  for (const d of m.denies) set.delete(d); // la denegación explícita prevalece
  return set;
}

export function can(user: User, m: Membership | null | undefined, permission: Permission): boolean {
  if (!user.active) return false;
  // Ser superadministrador NO da permisos dentro de un establecimiento:
  // ahí manda la membresía y su rol, como para cualquier persona.
  if (!m || m.userId !== user.id) return false;
  return effectivePermissions(m).has(permission);
}

export function assertCan(user: User, m: Membership | null | undefined, permission: Permission): void {
  if (!can(user, m, permission)) throw new Error(`Sin permiso: ${permission}`);
}

/** ¿Puede `actor` crear/modificar una membresía con rol `newRole` sobre `targetUserId`? */
export function canManageMembership(
  actor: User, actorMembership: Membership | null | undefined,
  targetUserId: string, targetCurrentRole: Role | null, newRole: Role,
): { ok: boolean; reason?: string } {
  if (!actorMembership || !actorMembership.active) return { ok: false, reason: 'Sin membresía activa en el establecimiento.' };
  if (!can(actor, actorMembership, 'personal.editar')) return { ok: false, reason: 'Sin permiso personal.editar.' };
  // Nadie eleva sus propios privilegios.
  if (targetUserId === actor.id && newRole !== actorMembership.role)
    return { ok: false, reason: 'Nadie puede cambiar su propio rol.' };
  if (actorMembership.role === 'admin') {
    if (newRole === 'admin' || newRole === 'owner')
      return { ok: false, reason: 'Un admin no puede nombrar admins ni owners.' };
    if (targetCurrentRole === 'owner' || targetCurrentRole === 'admin')
      return { ok: false, reason: 'Un admin no puede modificar a owners ni a otros admins.' };
  }
  if (actorMembership.role === 'staff') return { ok: false, reason: 'Staff no gestiona personal.' };
  return { ok: true };
}
