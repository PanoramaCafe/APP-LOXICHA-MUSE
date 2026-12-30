// Lógica pura del registro de negocios y la administración global
// (superadministrador). Espejo en la UI de las reglas que impone la base
// (migración 016): la autoridad final es RLS + RPC; esto da errores claros
// antes de enviar y arma los mensajes de WhatsApp (manuales, sin fingir
// envío de correo: no hay proveedor conectado).

export interface BusinessSector {
  key: string;
  label: string;
  group: string;
}

/** Catálogo de giros (espejo de public.business_sectors, migración 016). */
export const BUSINESS_SECTORS: BusinessSector[] = [
  { key: 'cafeteria', label: 'Cafetería', group: 'Comida' },
  { key: 'restaurante', label: 'Restaurante', group: 'Comida' },
  { key: 'comida', label: 'Comida / antojitos', group: 'Comida' },
  { key: 'bar', label: 'Bar', group: 'Comida' },
  { key: 'abarrotes', label: 'Abarrotes', group: 'Tiendas y comercio' },
  { key: 'tienda', label: 'Tienda / comercio', group: 'Tiendas y comercio' },
  { key: 'papeleria', label: 'Papelería', group: 'Tiendas y comercio' },
  { key: 'ropa', label: 'Ropa', group: 'Tiendas y comercio' },
  { key: 'servicios', label: 'Servicios / taller', group: 'Servicios' },
  { key: 'consultorio', label: 'Consultorio / dentista', group: 'Salud y belleza' },
  { key: 'barberia', label: 'Barbería', group: 'Salud y belleza' },
  { key: 'salon', label: 'Salón de belleza', group: 'Salud y belleza' },
  { key: 'hotel', label: 'Hotel / hospedaje', group: 'Alojamiento' },
  { key: 'cabanas', label: 'Cabañas', group: 'Alojamiento' },
  { key: 'entretenimiento', label: 'Entretenimiento / eventos', group: 'Entretenimiento' },
  { key: 'otro', label: 'Otro giro', group: 'Otro' },
];

export const sectorLabel = (key: string): string =>
  BUSINESS_SECTORS.find((s) => s.key === key)?.label ?? key;

/** Planes iniciales (catálogo existente; precios de referencia, sin cobro). */
export const PLATFORM_PLANS = [
  { id: 'basico', label: 'Básico (prueba inicial)' },
  { id: 'negocio', label: 'Negocio' },
  { id: 'pro', label: 'Pro' },
] as const;

export type RegistrationStatus = 'pendiente' | 'aceptada' | 'rechazada';

export const STATUS_LABELS: Record<RegistrationStatus, string> = {
  pendiente: 'En revisión',
  aceptada: 'Aceptada',
  rechazada: 'No aceptada',
};

export interface BusinessRequestInput {
  businessName: string;
  sectorKey: string;
  municipality: string;
  locality: string;
  ownerName: string;
  phone: string;
  email: string;
  description: string;
  hasMenu: boolean;
  hasPhotos: boolean;
}

export const EMPTY_REQUEST: BusinessRequestInput = {
  businessName: '', sectorKey: '', municipality: '', locality: '',
  ownerName: '', phone: '', email: '', description: '',
  hasMenu: false, hasPhotos: false,
};

export const normalizeEmail = (email: string): string =>
  email.trim().toLowerCase();

export const isValidEmail = (email: string): boolean =>
  /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(normalizeEmail(email))
  && normalizeEmail(email).length <= 254;

/** Teléfono México a 10 dígitos: acepta +52 / 521 y separadores. */
export function normalizePhoneMx(phone: string): string {
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('52')) digits = digits.slice(2);
  if (digits.length === 13 && digits.startsWith('521')) digits = digits.slice(3);
  return digits;
}

export const isValidPhoneMx = (phone: string): boolean =>
  /^[0-9]{10}$/.test(normalizePhoneMx(phone));

/** Validación del formulario en español sencillo (espejo de la RPC). */
export function validateBusinessRequest(input: BusinessRequestInput): string[] {
  const errors: string[] = [];
  if (input.businessName.trim().length < 2 || input.businessName.trim().length > 120) {
    errors.push('Escribe el nombre de tu negocio.');
  }
  if (!BUSINESS_SECTORS.some((s) => s.key === input.sectorKey)) {
    errors.push('Elige el giro de tu negocio de la lista.');
  }
  if (input.municipality.trim().length < 2 || input.municipality.trim().length > 120) {
    errors.push('Escribe el municipio donde está tu negocio.');
  }
  if (input.locality.trim().length > 120) {
    errors.push('La localidad o colonia es demasiado larga.');
  }
  if (input.ownerName.trim().length < 2 || input.ownerName.trim().length > 120) {
    errors.push('Escribe el nombre de la persona responsable del negocio.');
  }
  if (!isValidPhoneMx(input.phone)) {
    errors.push('Escribe un teléfono o WhatsApp válido de 10 dígitos.');
  }
  if (!isValidEmail(input.email)) {
    errors.push('Escribe un correo electrónico válido.');
  }
  if (input.description.trim().length > 500) {
    errors.push('La descripción breve puede tener hasta 500 caracteres.');
  }
  return errors;
}

/** Identificador sugerido desde el nombre (espejo del slug de la RPC). */
export function slugifyBusinessName(name: string): string {
  const base = name
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '').slice(0, 48).replace(/-+$/g, '');
  return base.length >= 3 ? base : `negocio-${base}`.replace(/-+$/g, '');
}

export const isValidSlug = (slug: string): boolean =>
  /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length >= 3 && slug.length <= 60;

/** Enlace wa.me con mensaje prellenado; null si el teléfono no es válido. */
export function whatsappLink(phone: string, message: string): string | null {
  if (!isValidPhoneMx(phone)) return null;
  return `https://wa.me/52${normalizePhoneMx(phone)}?text=${encodeURIComponent(message)}`;
}

export function acceptedWhatsAppMessage(input: {
  ownerName: string;
  storeName: string;
  invitationLink: string | null;
}): string {
  const hello = `Hola ${input.ownerName}, tu negocio «${input.storeName}» ya quedó registrado en APP RESTAURANTE.`;
  if (input.invitationLink) {
    return `${hello} Para entrar como propietario, crea tu cuenta con tu correo desde este enlace de un solo uso: ${input.invitationLink} Al entrar te guiamos para crear tu menú o catálogo paso a paso.`;
  }
  return `${hello} Ya puedes entrar con tu correo de siempre desde «Soy negocio» en la app; te guiamos para crear tu menú o catálogo paso a paso.`;
}

export function rejectedWhatsAppMessage(input: {
  ownerName: string;
  businessName: string;
  reason: string;
}): string {
  return `Hola ${input.ownerName}, gracias por tu interés en registrar «${input.businessName}» en APP RESTAURANTE. Por ahora no pudimos aceptarlo: ${input.reason} Si cambia tu situación, puedes volver a enviar la solicitud.`;
}

// Tipos que devuelve la base -------------------------------------------------

export interface SubmittedRequest {
  folio: string;
  status: RegistrationStatus;
  businessName: string;
  createdAt: string;
  idempotentReplay: boolean;
}

export interface RegistrationStatusResult {
  folio: string;
  status: RegistrationStatus;
  businessName: string;
  createdAt: string;
  reviewedAt: string | null;
  rejectionReason: string | null;
  storeName: string | null;
  storeSlug: string | null;
}

export interface PlatformRequest {
  id: string;
  folio: string;
  businessName: string;
  sectorKey: string;
  sectorLabel: string;
  municipality: string;
  locality: string | null;
  ownerName: string;
  phone: string;
  email: string;
  description: string;
  hasMenu: boolean;
  hasPhotos: boolean;
  status: RegistrationStatus;
  source: 'publico' | 'manual_superadmin';
  rejectionReason: string | null;
  reviewedAt: string | null;
  createdAt: string;
  storeSlug: string | null;
  storeName: string | null;
  ownerHasAccount: boolean;
}

export type OwnerMode = 'membresia' | 'invitacion' | 'invitacion_sin_token';

export interface ProvisionResult {
  requestId: string;
  folio: string;
  status: RegistrationStatus;
  storeId: string;
  storeSlug: string;
  storeName: string;
  planId: string;
  ownerMode: OwnerMode;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  invitationToken: string | null;
  invitationExpiresAt: string | null;
  idempotentReplay: boolean;
}

export interface RejectedResult {
  requestId: string;
  folio: string;
  businessName: string;
  ownerName: string;
  ownerEmail: string;
  ownerPhone: string;
  rejectionReason: string;
}

export interface PlatformStore {
  id: string;
  slug: string;
  name: string;
  sector: string;
  sectorLabel: string;
  municipality: string | null;
  locality: string | null;
  isActive: boolean;
  isPublic: boolean;
  createdAt: string;
  planId: string | null;
  planName: string | null;
  subscriptionStatus: string | null;
  subscriptionState: string | null;
  periodEnd: string | null;
  ownerPhone: string | null;
  ownerEmail: string | null;
  ownerName: string;
  hasOwner: boolean;
  pendingOwnerEmail: string | null;
  hasPendingOwnerInvitation: boolean;
  memberCount: number;
}

export interface PlatformAuditEntry {
  id: string;
  action: string;
  detail: Record<string, unknown>;
  createdAt: string;
  storeSlug: string | null;
  storeName: string | null;
  actorEmail: string | null;
}

export const AUDIT_LABELS: Record<string, string> = {
  business_registration_submit: 'Solicitud recibida',
  business_registration_accept: 'Solicitud aceptada',
  business_registration_reject: 'Solicitud no aceptada',
  platform_create_business: 'Establecimiento creado por el superadministrador',
  platform_store_activate: 'Establecimiento activado',
  platform_store_suspend: 'Establecimiento suspendido',
  platform_store_plan_change: 'Plan cambiado',
  platform_owner_invitation_reissue: 'Nuevo enlace de propietario',
  platform_plan_create: 'Plan creado',
  platform_plan_update: 'Plan o precio editado',
  platform_module_addon_update: 'Precio de módulo adicional editado',
  platform_subscription_payment: 'Pago de suscripción registrado',
  platform_addon_contract: 'Módulo adicional contratado',
  platform_addon_remove: 'Módulo adicional retirado',
  platform_subscription_adjust_end: 'Vencimiento ajustado',
  subscription_request_create: 'Solicitud de ampliación recibida',
  platform_subscription_request_resolve: 'Solicitud de ampliación atendida',
  subscription_grandfathering: 'Suscripción protegida al activar planes',
};

type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null =>
  (typeof v === 'string' && v !== '' ? v : null);
const bool = (v: unknown): boolean => v === true;
const statusOf = (v: unknown): RegistrationStatus =>
  (v === 'aceptada' || v === 'rechazada' ? v : 'pendiente');

export function mapSubmitted(row: Row): SubmittedRequest {
  return {
    folio: str(row.folio),
    status: statusOf(row.status),
    businessName: str(row.business_name),
    createdAt: str(row.created_at),
    idempotentReplay: bool(row.idempotent_replay),
  };
}

export function mapStatusResult(row: Row): RegistrationStatusResult {
  return {
    folio: str(row.folio),
    status: statusOf(row.status),
    businessName: str(row.business_name),
    createdAt: str(row.created_at),
    reviewedAt: strOrNull(row.reviewed_at),
    rejectionReason: strOrNull(row.rejection_reason),
    storeName: strOrNull(row.store_name),
    storeSlug: strOrNull(row.store_slug),
  };
}

export function mapPlatformRequest(row: Row): PlatformRequest {
  return {
    id: str(row.id),
    folio: str(row.folio),
    businessName: str(row.business_name),
    sectorKey: str(row.sector_key),
    sectorLabel: str(row.sector_label) || sectorLabel(str(row.sector_key)),
    municipality: str(row.municipality),
    locality: strOrNull(row.locality),
    ownerName: str(row.owner_name),
    phone: str(row.phone),
    email: str(row.email),
    description: str(row.description),
    hasMenu: bool(row.has_menu),
    hasPhotos: bool(row.has_photos),
    status: statusOf(row.status),
    source: row.source === 'manual_superadmin' ? 'manual_superadmin' : 'publico',
    rejectionReason: strOrNull(row.rejection_reason),
    reviewedAt: strOrNull(row.reviewed_at),
    createdAt: str(row.created_at),
    storeSlug: strOrNull(row.store_slug),
    storeName: strOrNull(row.store_name),
    ownerHasAccount: bool(row.owner_has_account),
  };
}

export function mapProvisionResult(row: Row): ProvisionResult {
  const mode = str(row.owner_mode);
  return {
    requestId: str(row.request_id),
    folio: str(row.folio),
    status: statusOf(row.status),
    storeId: str(row.store_id),
    storeSlug: str(row.store_slug),
    storeName: str(row.store_name),
    planId: str(row.plan_id),
    ownerMode: mode === 'membresia' || mode === 'invitacion_sin_token'
      ? mode : 'invitacion',
    ownerName: str(row.owner_name),
    ownerEmail: str(row.owner_email),
    ownerPhone: str(row.owner_phone),
    invitationToken: strOrNull(row.invitation_token),
    invitationExpiresAt: strOrNull(row.invitation_expires_at),
    idempotentReplay: bool(row.idempotent_replay),
  };
}

export function mapRejected(row: Row): RejectedResult {
  return {
    requestId: str(row.request_id),
    folio: str(row.folio),
    businessName: str(row.business_name),
    ownerName: str(row.owner_name),
    ownerEmail: str(row.owner_email),
    ownerPhone: str(row.owner_phone),
    rejectionReason: str(row.rejection_reason),
  };
}

export function mapPlatformStore(row: Row): PlatformStore {
  return {
    id: str(row.id),
    slug: str(row.slug),
    name: str(row.name),
    sector: str(row.sector),
    sectorLabel: str(row.sector_label) || sectorLabel(str(row.sector)),
    municipality: strOrNull(row.municipality),
    locality: strOrNull(row.locality),
    isActive: bool(row.is_active),
    isPublic: bool(row.is_public),
    createdAt: str(row.created_at),
    planId: strOrNull(row.plan_id),
    planName: strOrNull(row.plan_name),
    subscriptionStatus: strOrNull(row.subscription_status),
    subscriptionState: strOrNull(row.subscription_state),
    periodEnd: strOrNull(row.current_period_end),
    ownerPhone: strOrNull(row.owner_phone),
    ownerEmail: strOrNull(row.owner_email),
    ownerName: str(row.owner_name),
    hasOwner: bool(row.has_owner),
    pendingOwnerEmail: strOrNull(row.pending_owner_email),
    hasPendingOwnerInvitation: bool(row.has_pending_owner_invitation),
    memberCount: typeof row.member_count === 'number' ? row.member_count : 0,
  };
}

export function mapAuditEntry(row: Row): PlatformAuditEntry {
  return {
    id: str(row.id),
    action: str(row.action),
    detail: (row.detail && typeof row.detail === 'object'
      ? row.detail : {}) as Record<string, unknown>,
    createdAt: str(row.created_at),
    storeSlug: strOrNull(row.store_slug),
    storeName: strOrNull(row.store_name),
    actorEmail: strOrNull(row.actor_email),
  };
}

/** Errores de las RPC: ya vienen en español; se conservan los accionables. */
export function friendlyPlatformError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  // Bloque G (migración 021): planes, límites y cobros.
  if (/platform_list_plans|platform_save_plan|platform_save_module_addon|platform_list_subscriptions|platform_billing_overview|platform_list_subscription|platform_record_subscription|platform_set_store_addon|platform_adjust_subscription|platform_resolve_subscription|get_my_subscription|request_subscription_change|subscription_payments|subscription_requests/i.test(message)
      && /does not exist|schema cache|relation|function/i.test(message)) {
    return 'Planes y cobros aún no están activados en el servidor (falta aplicar la migración 021). No se guardó nada; inténtalo más tarde.';
  }
  if (/submit_business_registration|platform_|get_business_registration|does not exist|schema cache|relation|business_registration_requests|business_sectors/i.test(message)) {
    return 'Esta función aún no está activada en el servidor (falta aplicar la migración 016). No se guardó nada; inténtalo más tarde.';
  }
  if (/fetch|network|failed/i.test(message)) {
    return 'No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.';
  }
  if (/solicitud|negocio|correo|teléfono|giro|folio|superadministrador|plan|identificador|motivo|propietario|establecimiento|clave de envío|sesión|suscripción|módulo|límite|pago|venc/i.test(message)) {
    return message;
  }
  return 'No se pudo completar la acción. Inténtalo de nuevo.';
}

export function formatDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleDateString('es-MX', {
    day: 'numeric', month: 'short', year: 'numeric',
  });
}

// Datos de demostración (etiquetados; nunca se mezclan con datos reales) ----

export const DEMO_REQUESTS: PlatformRequest[] = [
  {
    id: 'demo-1', folio: 'NEG-DEMO0001', businessName: 'Tacos La Esquina (ejemplo)',
    sectorKey: 'restaurante', sectorLabel: 'Restaurante',
    municipality: 'San Agustín Loxicha', locality: 'Centro',
    ownerName: 'María López (ejemplo)', phone: '9511112233',
    email: 'maria@ejemplo.local', description: 'Tacos y tlayudas por las tardes.',
    hasMenu: true, hasPhotos: false, status: 'pendiente', source: 'publico',
    rejectionReason: null, reviewedAt: null,
    createdAt: '2026-12-29T15:00:00.000Z', storeSlug: null, storeName: null,
    ownerHasAccount: false,
  },
  {
    id: 'demo-2', folio: 'NEG-DEMO0002', businessName: 'Papelería Sol (ejemplo)',
    sectorKey: 'papeleria', sectorLabel: 'Papelería',
    municipality: 'San Agustín Loxicha', locality: null,
    ownerName: 'Sol Pérez (ejemplo)', phone: '9514445566',
    email: 'sol@ejemplo.local', description: '',
    hasMenu: false, hasPhotos: true, status: 'aceptada', source: 'manual_superadmin',
    rejectionReason: null, reviewedAt: '2026-12-29T16:00:00.000Z',
    createdAt: '2026-12-29T14:00:00.000Z', storeSlug: 'papeleria-sol',
    storeName: 'Papelería Sol (ejemplo)', ownerHasAccount: false,
  },
];

export const DEMO_STORES: PlatformStore[] = [
  {
    id: 'demo-store-1', slug: 'panorama-cafe', name: 'Panorama Café (ejemplo)',
    sector: 'cafeteria', sectorLabel: 'Cafetería',
    municipality: 'San Agustín Loxicha', locality: null,
    isActive: true, isPublic: true, createdAt: '2026-12-28T15:00:00.000Z',
    planId: 'basico', planName: 'Básico', subscriptionStatus: 'trial',
    subscriptionState: 'prueba', periodEnd: '2027-01-27T15:00:00.000Z',
    ownerPhone: '9511112233',
    ownerEmail: 'propietario@ejemplo.local', ownerName: 'Propietario (ejemplo)',
    hasOwner: true, pendingOwnerEmail: null,
    hasPendingOwnerInvitation: false, memberCount: 1,
  },
];
