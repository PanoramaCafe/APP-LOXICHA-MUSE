// Frontera de datos del módulo personal: membresías existentes por el
// repositorio Supabase e invitaciones por RPC (migración 009). Sin envío
// de correo: no hay proveedor conectado (ver invitations.ts).
import { supabase } from '../../lib/supabase';
import type { Role } from '../../domain/types';
import {
  friendlyInvitationError, mapCreatedInvitation, normalizeEmail,
  type CreatedInvitation,
} from './invitations';

export {
  replaceMemberPermissions,
  updateMember,
} from '../../infrastructure/supabaseRepository';

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase no está configurado en este entorno (modo demostración).');
  }
  return supabase;
}

export async function createInvitation(input: {
  storeId: string;
  email: string;
  role: Role;
  profiles: string[];
  branchId: string | null;
}): Promise<CreatedInvitation> {
  const { data, error } = await requireClient().rpc('create_store_invitation', {
    p_store_id: input.storeId,
    p_email: normalizeEmail(input.email),
    p_role: input.role,
    p_profiles: input.profiles,
    p_branch_id: input.branchId,
    p_expires_in_days: 7,
  });
  if (error) throw new Error(friendlyInvitationError(error));
  return mapCreatedInvitation((data ?? {}) as Record<string, unknown>);
}

export async function revokeInvitation(invitationId: string): Promise<void> {
  const { error } = await requireClient()
    .rpc('revoke_store_invitation', { p_invitation_id: invitationId });
  if (error) throw new Error(friendlyInvitationError(error));
}

export interface AcceptedInvitation {
  storeId: string;
  storeSlug: string;
  storeName: string;
  role: Role;
}

export async function acceptInvitation(token: string): Promise<AcceptedInvitation> {
  const { data, error } = await requireClient()
    .rpc('accept_store_invitation', { p_token: token.trim() });
  if (error) throw new Error(friendlyInvitationError(error));
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    storeId: String(row.store_id ?? ''),
    storeSlug: String(row.store_slug ?? ''),
    storeName: String(row.store_name ?? ''),
    role: (['owner', 'admin', 'staff'].includes(String(row.role))
      ? String(row.role) : 'staff') as Role,
  };
}

/** Nombre visible propio (user_profiles): lo ven los compañeros de tienda. */
export async function upsertMyDisplayName(
  userId: string, displayName: string,
): Promise<void> {
  const { error } = await requireClient().from('user_profiles')
    .upsert({ user_id: userId, display_name: displayName.trim() });
  if (error) throw new Error(friendlyInvitationError(error));
}
