// Lógica pura de invitaciones de personal (Bloque B). Espejo en la UI de
// las reglas que impone la base (migración 009): la autoridad final es la
// RPC + RLS; esto solo da errores claros antes de enviar.
import type { Role } from '../../domain/types';

export type InvitationStatus = 'pendiente' | 'aceptada' | 'revocada' | 'expirada';

export interface StoreInvitation {
  id: string;
  email: string;
  role: Role;
  profiles: string[];
  branchId: string | null;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
}

export interface CreatedInvitation extends StoreInvitation {
  /** Token en claro: solo existe en esta respuesta, una vez. No se guarda. */
  token: string;
}

export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Propietario (owner)',
  admin: 'Administrador (admin)',
  staff: 'Personal (staff)',
};

export const normalizeEmail = (email: string): string =>
  email.trim().toLowerCase();

export const isValidEmail = (email: string): boolean =>
  /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalizeEmail(email))
  && normalizeEmail(email).length <= 254;

/**
 * Jerarquía de invitación (igual que la RPC): owner invita cualquier rol,
 * admin solo staff, staff no invita. Nadie se invita a sí mismo.
 */
export function invitableRoles(actorRole: Role | null | undefined): Role[] {
  if (actorRole === 'owner') return ['staff', 'admin', 'owner'];
  if (actorRole === 'admin') return ['staff'];
  return [];
}

export const canInviteRole = (
  actorRole: Role | null | undefined, role: Role,
): boolean => invitableRoles(actorRole).includes(role);

export function validateInvitationInput(input: {
  email: string;
  role: Role;
  actorRole: Role | null | undefined;
  actorEmail: string;
}): string[] {
  const errors: string[] = [];
  if (!isValidEmail(input.email)) {
    errors.push('Escribe un correo electrónico válido para la invitación.');
  } else if (normalizeEmail(input.email) === normalizeEmail(input.actorEmail)) {
    errors.push('No puedes invitarte a ti mismo.');
  }
  if (!canInviteRole(input.actorRole, input.role)) {
    errors.push(input.actorRole === 'admin'
      ? 'Un admin solo puede invitar personal staff.'
      : 'Tu rol no puede invitar personal.');
  }
  return errors;
}

/** Enlace público de aceptación: /invitacion/<token> bajo la base de la app. */
export function buildInvitationLink(
  origin: string, basePath: string, token: string,
): string {
  const base = basePath.endsWith('/') ? basePath : `${basePath}/`;
  return `${origin.replace(/\/$/, '')}${base}invitacion/${token}`;
}

/** Estado visible: una pendiente vencida se muestra vencida aunque la BD
 * aún no la marque (la RPC la marca al intentar aceptarla). */
export function invitationStatusLabel(
  invitation: Pick<StoreInvitation, 'status' | 'expiresAt'>,
  now: Date = new Date(),
): string {
  if (invitation.status === 'pendiente'
      && new Date(invitation.expiresAt) <= now) return 'Vencida';
  return {
    pendiente: 'Pendiente',
    aceptada: 'Aceptada',
    revocada: 'Revocada',
    expirada: 'Vencida',
  }[invitation.status];
}

type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');

export function mapCreatedInvitation(row: Row): CreatedInvitation {
  return {
    id: str(row.id),
    email: str(row.email),
    role: (['owner', 'admin', 'staff'].includes(str(row.role))
      ? str(row.role) : 'staff') as Role,
    profiles: Array.isArray(row.profiles) ? row.profiles.map(String) : [],
    branchId: typeof row.branch_id === 'string' ? row.branch_id : null,
    status: 'pendiente',
    expiresAt: str(row.expires_at),
    createdAt: str(row.created_at),
    token: str(row.token),
  };
}

/** Errores de las RPC de invitaciones: ya vienen en español; se conservan
 * los accionables y el resto se traduce a un mensaje claro. */
export function friendlyInvitationError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/create_store_invitation|accept_store_invitation|revoke_store_invitation|does not exist|schema cache|relation/i.test(message)) {
    return 'Las invitaciones aún no están activadas en el servidor (falta aplicar la migración 009). Inténtalo más tarde.';
  }
  if (/fetch|network|failed/i.test(message)) {
    return 'No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.';
  }
  if (/invit|correo|admin|staff|permiso|miembro|venc|revocad|aceptad|enlace|sesión|sucursal|perfil/i.test(message)) {
    return message;
  }
  return 'No se pudo completar la acción. Inténtalo de nuevo.';
}

/**
 * Adaptador de correo de invitaciones: NO conectado. No hay proveedor de
 * correo con credenciales, así que la app no envía ningún correo; el
 * enlace se comparte manualmente. Para conectarlo hace falta un proveedor
 * transaccional (p. ej. Resend/SES) + dominio verificado + una función de
 * servidor que envíe el enlace sin exponer el token en logs. Ver
 * src/integrations/adapters.ts (correo) y docs/ARQUITECTURA_MODULAR.md.
 */
export const invitationEmailAdapter = {
  status: 'no_conectado' as const,
  requires: 'proveedor de correo transaccional (Resend/SES) + dominio verificado + función de servidor',
};
