// Frontera de datos del módulo plataforma: RPC de la migración 016.
// Sin envío de correo: no hay proveedor conectado; el enlace de invitación
// se comparte manualmente (copiar / WhatsApp). La autorización real la
// impone la base (RLS + RPC); ocultar pantallas aquí no protege datos.
import { supabase } from '../../lib/supabase';
import {
  friendlyPlatformError, mapAuditEntry, mapPlatformRequest,
  mapPlatformStore, mapProvisionResult, mapRejected, mapStatusResult,
  mapSubmitted, normalizeEmail, normalizePhoneMx,
  type BusinessRequestInput, type PlatformAuditEntry, type PlatformRequest,
  type PlatformStore, type ProvisionResult, type RegistrationStatus,
  type RegistrationStatusResult, type RejectedResult, type SubmittedRequest,
} from './registro';
import {
  mapBillingOverview, mapModule, mapMySubscription, mapPayment,
  mapPaymentResult, mapPlan, mapStoreSubscription,
  mapSubscriptionRequest,
  type BillingOverview, type MySubscription, type PaymentResult,
  type PlatformModule, type PlatformPlan, type PlanFormInput,
  type StoreSubscription, type SubscriptionPayment,
  type SubscriptionRequest, type SubscriptionRequestKind,
} from './suscripciones';

function requireClient() {
  if (!supabase) {
    throw new Error('Supabase no está configurado en este entorno (modo demostración).');
  }
  return supabase;
}

type Row = Record<string, unknown>;
const asRow = (data: unknown): Row => (data ?? {}) as Row;
const asRows = (data: unknown): Row[] =>
  (Array.isArray(data) ? data : []) as Row[];

function requestParams(input: BusinessRequestInput) {
  return {
    p_business_name: input.businessName.trim(),
    p_sector_key: input.sectorKey,
    p_municipality: input.municipality.trim(),
    p_locality: input.locality.trim() || null,
    p_owner_name: input.ownerName.trim(),
    p_phone: normalizePhoneMx(input.phone),
    p_email: normalizeEmail(input.email),
    p_description: input.description.trim(),
    p_has_menu: input.hasMenu,
    p_has_photos: input.hasPhotos,
  };
}

export async function submitBusinessRequest(
  input: BusinessRequestInput,
  idempotencyKey: string,
  websiteHoneypot: string,
): Promise<SubmittedRequest> {
  const { data, error } = await requireClient().rpc(
    'submit_business_registration',
    {
      ...requestParams(input),
      p_idempotency_key: idempotencyKey,
      p_website: websiteHoneypot,
    },
  );
  if (error) throw new Error(friendlyPlatformError(error));
  return mapSubmitted(asRow(data));
}

export async function fetchRequestStatus(
  folio: string, email: string,
): Promise<RegistrationStatusResult> {
  const { data, error } = await requireClient().rpc(
    'get_business_registration_status',
    { p_folio: folio.trim().toUpperCase(), p_email: normalizeEmail(email) },
  );
  if (error) throw new Error(friendlyPlatformError(error));
  const row = asRow(data);
  // La RPC devuelve found=false (sin error) para que el intento cuente
  // en el límite anti-enumeración de la migración 026.
  if (row.found === false) {
    throw new Error(typeof row.message === 'string' && row.message
      ? row.message
      : 'No encontramos una solicitud con ese folio y correo. Revisa ambos datos.');
  }
  return mapStatusResult(row);
}

export async function listBusinessRequests(
  status: RegistrationStatus | null = null,
): Promise<PlatformRequest[]> {
  const { data, error } = await requireClient().rpc(
    'platform_list_business_requests', { p_status: status },
  );
  if (error) throw new Error(friendlyPlatformError(error));
  return asRows(data).map(mapPlatformRequest);
}

export async function acceptBusinessRequest(input: {
  requestId: string;
  planId: string;
  slug: string | null;
}): Promise<ProvisionResult> {
  const { data, error } = await requireClient().rpc(
    'platform_accept_business_request',
    {
      p_request_id: input.requestId,
      p_plan_id: input.planId,
      p_slug: input.slug?.trim() || null,
    },
  );
  if (error) throw new Error(friendlyPlatformError(error));
  return mapProvisionResult(asRow(data));
}

export async function rejectBusinessRequest(
  requestId: string, reason: string,
): Promise<RejectedResult> {
  const { data, error } = await requireClient().rpc(
    'platform_reject_business_request',
    { p_request_id: requestId, p_reason: reason.trim() },
  );
  if (error) throw new Error(friendlyPlatformError(error));
  return mapRejected(asRow(data));
}

export async function createBusinessDirect(input: {
  request: BusinessRequestInput;
  planId: string;
  slug: string | null;
  idempotencyKey: string;
}): Promise<ProvisionResult> {
  const { data, error } = await requireClient().rpc(
    'platform_create_business',
    {
      ...requestParams(input.request),
      p_plan_id: input.planId,
      p_slug: input.slug?.trim() || null,
      p_idempotency_key: input.idempotencyKey,
    },
  );
  if (error) throw new Error(friendlyPlatformError(error));
  return mapProvisionResult(asRow(data));
}

export async function listPlatformStores(): Promise<PlatformStore[]> {
  const { data, error } = await requireClient().rpc('platform_list_stores');
  if (error) throw new Error(friendlyPlatformError(error));
  return asRows(data).map(mapPlatformStore);
}

export async function setStoreActive(
  storeId: string, isActive: boolean, reason: string,
): Promise<void> {
  const { error } = await requireClient().rpc('platform_set_store_active', {
    p_store_id: storeId, p_is_active: isActive, p_reason: reason,
  });
  if (error) throw new Error(friendlyPlatformError(error));
}

export async function changeStorePlan(
  storeId: string, planId: string, reason: string,
): Promise<void> {
  const { error } = await requireClient().rpc('platform_change_store_plan', {
    p_store_id: storeId, p_plan_id: planId, p_reason: reason,
  });
  if (error) throw new Error(friendlyPlatformError(error));
}

export interface ReissuedOwnerInvitation {
  storeSlug: string;
  storeName: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  ownerMode: 'membresia' | 'invitacion';
  invitationToken: string | null;
  invitationExpiresAt: string | null;
}

export async function reissueOwnerInvitation(
  storeId: string,
): Promise<ReissuedOwnerInvitation> {
  const { data, error } = await requireClient().rpc(
    'platform_reissue_owner_invitation', { p_store_id: storeId },
  );
  if (error) throw new Error(friendlyPlatformError(error));
  const row = asRow(data);
  return {
    storeSlug: String(row.store_slug ?? ''),
    storeName: String(row.store_name ?? ''),
    ownerName: String(row.owner_name ?? ''),
    ownerEmail: String(row.owner_email ?? ''),
    ownerPhone: String(row.owner_phone ?? ''),
    ownerMode: row.owner_mode === 'membresia' ? 'membresia' : 'invitacion',
    invitationToken: typeof row.invitation_token === 'string'
      ? row.invitation_token : null,
    invitationExpiresAt: typeof row.invitation_expires_at === 'string'
      ? row.invitation_expires_at : null,
  };
}

export async function listPlatformAudit(): Promise<PlatformAuditEntry[]> {
  const { data, error } = await requireClient().rpc(
    'platform_list_audit', { p_limit: 50 },
  );
  if (error) throw new Error(friendlyPlatformError(error));
  return asRows(data).map(mapAuditEntry);
}

export interface MyBusinessAccess {
  email: string;
  isPlatformAdmin: boolean;
  memberships: { slug: string; name: string; role: string }[];
}

/** Sesión actual: membresías propias y si es superadministrador. */
export async function fetchMyBusinessAccess(): Promise<MyBusinessAccess | null> {
  const client = requireClient();
  const { data: sessionData } = await client.auth.getSession();
  const user = sessionData.session?.user;
  if (!user) return null;

  const { data, error } = await client
    .from('store_members')
    .select('role, stores!inner (slug, name, is_active)')
    .eq('user_id', user.id)
    .eq('is_active', true);
  if (error) throw new Error(friendlyPlatformError(error));

  const memberships = (data ?? []).flatMap((item) => {
    const store = Array.isArray(item.stores) ? item.stores[0] : item.stores;
    if (!store || store.is_active === false) return [];
    return [{ slug: store.slug, name: store.name, role: item.role }];
  });

  const { data: adminResult, error: adminError } =
    await client.rpc('is_platform_admin');
  if (adminError) throw new Error(friendlyPlatformError(adminError));

  return {
    email: user.email ?? '',
    isPlatformAdmin: adminResult === true,
    memberships,
  };
}

// ---------------------------------------------------------------------------
// Bloque G: planes, límites, módulos adicionales y cobros (migración 021).
// Sin pasarela: el superadministrador registra pagos recibidos fuera de
// la app; el negocio solo lee su suscripción y solicita ampliaciones.
// ---------------------------------------------------------------------------
export async function listPlatformPlans(): Promise<{
  plans: PlatformPlan[]; modules: PlatformModule[];
}> {
  const { data, error } = await requireClient().rpc('platform_list_plans');
  if (error) throw new Error(friendlyPlatformError(error));
  const row = asRow(data);
  return {
    plans: asRows(row.plans).map(mapPlan),
    modules: asRows(row.modules).map(mapModule),
  };
}

export async function savePlatformPlan(input: PlanFormInput): Promise<void> {
  const { error } = await requireClient().rpc('platform_save_plan', {
    p_id: input.id.trim().toLowerCase(),
    p_name: input.name.trim(),
    p_description: input.description.trim(),
    p_price_monthly_mxn: input.priceMonthlyMxn,
    p_limits: input.limits,
    p_trial_days: input.trialDays,
    p_grace_days: input.graceDays,
    p_is_active: input.isActive,
    p_is_provisional: input.isProvisional,
    p_module_keys: input.moduleKeys,
  });
  if (error) throw new Error(friendlyPlatformError(error));
}

export async function saveModuleAddon(input: {
  moduleKey: string;
  addonPriceMonthlyMxn: number;
  isAddon: boolean;
}): Promise<void> {
  const { error } = await requireClient().rpc(
    'platform_save_module_addon', {
      p_module_key: input.moduleKey,
      p_addon_price_monthly_mxn: input.addonPriceMonthlyMxn,
      p_is_addon: input.isAddon,
    });
  if (error) throw new Error(friendlyPlatformError(error));
}

export async function listStoreSubscriptions():
  Promise<StoreSubscription[]> {
  const { data, error } = await requireClient().rpc(
    'platform_list_subscriptions');
  if (error) throw new Error(friendlyPlatformError(error));
  return asRows(data).map(mapStoreSubscription);
}

export async function fetchBillingOverview(): Promise<BillingOverview> {
  const { data, error } = await requireClient().rpc(
    'platform_billing_overview');
  if (error) throw new Error(friendlyPlatformError(error));
  return mapBillingOverview(asRow(data));
}

export async function listSubscriptionPayments(
  storeId: string | null = null, limit = 100,
): Promise<SubscriptionPayment[]> {
  const { data, error } = await requireClient().rpc(
    'platform_list_subscription_payments',
    { p_store_id: storeId, p_limit: limit });
  if (error) throw new Error(friendlyPlatformError(error));
  return asRows(data).map(mapPayment);
}

export async function recordSubscriptionPayment(input: {
  storeId: string;
  amountMxn: number;
  method: string;
  paidAt: string;
  months: number;
  note: string;
  confirmRefresh: boolean;
}): Promise<PaymentResult> {
  const { data, error } = await requireClient().rpc(
    'platform_record_subscription_payment', {
      p_store_id: input.storeId,
      p_amount_mxn: input.amountMxn,
      p_method: input.method,
      p_paid_at: input.paidAt,
      p_months: input.months,
      p_note: input.note.trim(),
      p_confirm_refresh: input.confirmRefresh,
    });
  if (error) throw new Error(friendlyPlatformError(error));
  return mapPaymentResult(asRow(data));
}

export async function setStoreAddon(input: {
  storeId: string;
  moduleKey: string;
  contracted: boolean;
  note: string;
}): Promise<void> {
  const { error } = await requireClient().rpc('platform_set_store_addon', {
    p_store_id: input.storeId,
    p_module_key: input.moduleKey,
    p_contracted: input.contracted,
    p_note: input.note.trim(),
  });
  if (error) throw new Error(friendlyPlatformError(error));
}

export async function adjustSubscriptionEnd(input: {
  storeId: string;
  newEnd: string;
  reason: string;
}): Promise<void> {
  const { error } = await requireClient().rpc(
    'platform_adjust_subscription_end', {
      p_store_id: input.storeId,
      p_new_end: input.newEnd,
      p_reason: input.reason.trim(),
    });
  if (error) throw new Error(friendlyPlatformError(error));
}

export async function listSubscriptionRequests(
  status: 'pendiente' | 'atendida' | 'rechazada' | 'todas' = 'pendiente',
): Promise<SubscriptionRequest[]> {
  const { data, error } = await requireClient().rpc(
    'platform_list_subscription_requests', { p_status: status });
  if (error) throw new Error(friendlyPlatformError(error));
  return asRows(data).map(mapSubscriptionRequest);
}

export async function resolveSubscriptionRequest(input: {
  requestId: string;
  status: 'atendida' | 'rechazada';
  note: string;
}): Promise<void> {
  const { error } = await requireClient().rpc(
    'platform_resolve_subscription_request', {
      p_request_id: input.requestId,
      p_status: input.status,
      p_note: input.note.trim(),
    });
  if (error) throw new Error(friendlyPlatformError(error));
}

/** Suscripción del propio negocio (Planes y módulos del panel). */
export async function fetchMySubscription(storeId: string):
  Promise<MySubscription> {
  const { data, error } = await requireClient().rpc(
    'get_my_subscription', { p_store_id: storeId });
  if (error) throw new Error(friendlyPlatformError(error));
  return mapMySubscription(asRow(data));
}

export async function requestSubscriptionChange(input: {
  storeId: string;
  kind: SubscriptionRequestKind;
  planId: string | null;
  moduleKey: string | null;
  message: string;
}): Promise<void> {
  const { error } = await requireClient().rpc(
    'request_subscription_change', {
      p_store_id: input.storeId,
      p_kind: input.kind,
      p_plan_id: input.planId,
      p_module_key: input.moduleKey,
      p_message: input.message.trim(),
    });
  if (error) throw new Error(friendlyPlatformError(error));
}
