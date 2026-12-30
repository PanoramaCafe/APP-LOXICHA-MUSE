// Lógica pura del Bloque G: planes, límites, módulos adicionales y cobros
// de suscripción. Espejo en la UI de las reglas que impone la base
// (migración 021): la autoridad final es RLS + RPC + triggers; esto da
// textos claros, clasifica vencimientos y arma recordatorios manuales de
// WhatsApp. Sin pasarela: nadie paga en línea en la app.
import { whatsappLink } from './registro';

export type SubscriptionState =
  | 'prueba' | 'vigente' | 'gracia' | 'suspendida'
  | 'cancelada' | 'sin_suscripcion';

export const STATE_LABELS: Record<SubscriptionState, string> = {
  prueba: 'En prueba',
  vigente: 'Vigente',
  gracia: 'Venció · en gracia',
  suspendida: 'Suspendida por falta de pago',
  cancelada: 'Cancelada',
  sin_suscripcion: 'Sin suscripción registrada',
};

export const LIMIT_KEYS = [
  'branches', 'users', 'products', 'operations_monthly',
] as const;
export type LimitKey = (typeof LIMIT_KEYS)[number];

export const LIMIT_LABELS: Record<LimitKey, string> = {
  branches: 'Sucursales activas',
  users: 'Usuarios del equipo',
  products: 'Productos o servicios activos',
  operations_monthly: 'Operaciones este mes',
};

export type PlanLimits = Partial<Record<LimitKey, number | null>>;

export interface PlatformPlan {
  id: string;
  name: string;
  description: string;
  priceMonthlyMxn: number;
  limits: PlanLimits;
  trialDays: number;
  graceDays: number;
  isActive: boolean;
  isProvisional: boolean;
  moduleKeys: string[];
  subscriberCount: number;
}

export interface PlatformModule {
  key: string;
  name: string;
  description: string;
  sector: string;
  isAddon: boolean;
  addonPriceMonthlyMxn: number;
  contractedCount: number;
}

export interface StoreUsage {
  branches: number;
  users: number;
  pendingInvitations: number;
  products: number;
  operationsMonthly: number;
}

export interface ContractedAddon {
  moduleKey: string;
  name: string;
  priceMonthlyMxn: number;
  activated: boolean;
}

export interface StoreSubscription {
  storeId: string;
  storeSlug: string;
  storeName: string;
  sector: string;
  municipality: string | null;
  storeIsActive: boolean;
  subscriptionId: string | null;
  planId: string | null;
  planName: string | null;
  subscriptionStatus: string | null;
  state: SubscriptionState;
  periodStart: string | null;
  periodEnd: string | null;
  graceEnd: string | null;
  priceMonthlyMxn: number;
  addonsMonthlyMxn: number;
  monthlyTotalMxn: number;
  addons: ContractedAddon[];
  limits: PlanLimits;
  usage: StoreUsage;
  ownerEmail: string | null;
  ownerName: string;
  ownerPhone: string | null;
  pendingRequests: number;
  lastPaidAt: string | null;
}

export interface SubscriptionPayment {
  id: string;
  storeId: string;
  storeName: string;
  storeSlug: string;
  folio: string;
  amountMxn: number;
  method: 'efectivo' | 'transferencia' | 'otro';
  paidAt: string;
  months: number;
  periodStart: string;
  periodEnd: string;
  note: string;
  createdAt: string;
}

export const METHOD_LABELS: Record<SubscriptionPayment['method'], string> = {
  efectivo: 'Efectivo',
  transferencia: 'Transferencia',
  otro: 'Otro',
};

export interface BillingOverview {
  incomeByMonth: { month: string; totalMxn: number; payments: number }[];
  dueNext7Days: number;
  inGrace: number;
  suspended: number;
  pendingRequests: number;
}

export type SubscriptionRequestKind =
  | 'cambio_plan' | 'modulo_adicional' | 'ampliacion_limite' | 'otro';

export const REQUEST_KIND_LABELS: Record<SubscriptionRequestKind, string> = {
  cambio_plan: 'Cambio de plan',
  modulo_adicional: 'Módulo adicional',
  ampliacion_limite: 'Ampliar un límite',
  otro: 'Otra solicitud',
};

export interface SubscriptionRequest {
  id: string;
  storeId: string;
  storeName: string;
  storeSlug: string;
  kind: SubscriptionRequestKind;
  planId: string | null;
  planName: string | null;
  moduleKey: string | null;
  moduleName: string | null;
  message: string;
  status: 'pendiente' | 'atendida' | 'rechazada';
  resolutionNote: string;
  createdAt: string;
  ownerPhone: string | null;
  ownerEmail: string | null;
  ownerName: string;
}

export interface MyModuleState {
  key: string;
  name: string;
  description: string;
  sector: string;
  isAddon: boolean;
  addonPriceMonthlyMxn: number;
  included: boolean;
  contracted: boolean;
  contractedPriceMonthlyMxn: number | null;
  activated: boolean;
}

/** Estado visible de un módulo: capas distintas, sin confundirlas. */
export function moduleStateLabel(m: MyModuleState): string {
  if (m.included && m.activated) return 'Incluido en tu plan · activado';
  if (m.included) return 'Incluido en tu plan · sin activar';
  if (m.contracted && m.activated) return 'Adicional contratado · activado';
  if (m.contracted) return 'Adicional contratado · sin activar';
  if (m.isAddon) return 'Disponible como adicional';
  return 'Viene con un plan mayor';
}

export interface MySubscription {
  storeId: string;
  state: SubscriptionState;
  subscription: {
    id: string;
    planId: string;
    planName: string;
    status: string;
    priceMonthlyMxn: number;
    limits: PlanLimits;
    periodStart: string | null;
    periodEnd: string | null;
    graceDays: number;
    graceEnd: string | null;
  } | null;
  usage: StoreUsage;
  modules: MyModuleState[];
  monthlyTotalMxn: number;
  payments: Omit<SubscriptionPayment, 'storeId' | 'storeName' | 'storeSlug'
    | 'createdAt'>[];
  requests: {
    id: string; kind: SubscriptionRequestKind; planId: string | null;
    moduleKey: string | null; message: string;
    status: 'pendiente' | 'atendida' | 'rechazada';
    resolutionNote: string; createdAt: string;
  }[];
  availablePlans: PlatformPlan[];
}

export interface PaymentResult {
  folio: string;
  storeName: string;
  amountMxn: number;
  method: string;
  months: number;
  periodStart: string;
  periodEnd: string;
  state: SubscriptionState;
  refreshedConditions: boolean;
  expectedAmountMxn: number;
  amountMatchesExpected: boolean;
  warnings: string[];
}

// Fechas y clasificación -----------------------------------------------------

export function formatMoneyMxn(amount: number): string {
  return amount.toLocaleString('es-MX', {
    style: 'currency', currency: 'MXN',
    minimumFractionDigits: amount % 1 === 0 ? 0 : 2,
  });
}

export function formatLimit(value: number | null | undefined): string {
  return value === null || value === undefined ? 'Sin límite' : String(value);
}

export function limitsSummary(limits: PlanLimits): string {
  return LIMIT_KEYS
    .map((k) => `${LIMIT_LABELS[k]}: ${formatLimit(limits[k])}`)
    .join(' · ');
}

/** Días completos desde hoy hasta la fecha (negativo si ya pasó). */
export function daysUntil(iso: string | null, now = new Date()): number | null {
  if (!iso) return null;
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return null;
  const startOf = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round(
    (startOf(target).getTime() - startOf(now).getTime()) / 86_400_000);
}

export type DueBucket =
  | 'suspendida' | 'gracia' | 'vence_7' | 'vence_30' | 'al_dia'
  | 'sin_suscripcion';

export function dueBucket(
  sub: Pick<StoreSubscription, 'state' | 'periodEnd'>,
  now = new Date(),
): DueBucket {
  if (sub.state === 'suspendida' || sub.state === 'cancelada') {
    return 'suspendida';
  }
  if (sub.state === 'gracia') return 'gracia';
  if (sub.state === 'sin_suscripcion') return 'sin_suscripcion';
  const days = daysUntil(sub.periodEnd, now);
  if (days === null) return 'al_dia';
  if (days <= 7) return 'vence_7';
  if (days <= 30) return 'vence_30';
  return 'al_dia';
}

export const DUE_BUCKET_LABELS: Record<DueBucket, string> = {
  suspendida: 'Suspendidas',
  gracia: 'En gracia (ya vencieron)',
  vence_7: 'Vencen en 7 días o menos',
  vence_30: 'Vencen este mes',
  al_dia: 'Al día',
  sin_suscripcion: 'Sin suscripción',
};

/** Uso contra límite: fracción 0..1 (null si no hay límite). */
export function usageFraction(used: number, limit: number | null | undefined):
  number | null {
  if (limit === null || limit === undefined) return null;
  if (limit <= 0) return used > 0 ? 1 : 0;
  return Math.min(used / limit, 1);
}

export function usageForKey(usage: StoreUsage, key: LimitKey): number {
  switch (key) {
    case 'branches': return usage.branches;
    case 'users': return usage.users;
    case 'products': return usage.products;
    case 'operations_monthly': return usage.operationsMonthly;
  }
}

// Validaciones de formularios (espejo de las RPC) ----------------------------

export interface PlanFormInput {
  id: string;
  name: string;
  description: string;
  priceMonthlyMxn: number;
  limits: PlanLimits;
  trialDays: number;
  graceDays: number;
  isActive: boolean;
  isProvisional: boolean;
  moduleKeys: string[];
}

export function validatePlanForm(input: PlanFormInput): string[] {
  const errors: string[] = [];
  if (!/^[a-z0-9][a-z0-9_-]{2,39}$/.test(input.id.trim().toLowerCase())) {
    errors.push('El identificador solo puede llevar letras minúsculas, números, guiones y guion bajo (de 3 a 40 caracteres).');
  }
  if (input.name.trim().length < 2 || input.name.trim().length > 80) {
    errors.push('Escribe el nombre del plan.');
  }
  if (!Number.isFinite(input.priceMonthlyMxn)
      || input.priceMonthlyMxn < 0 || input.priceMonthlyMxn > 100000) {
    errors.push('Escribe un precio mensual válido.');
  }
  if (!Number.isInteger(input.trialDays)
      || input.trialDays < 0 || input.trialDays > 365) {
    errors.push('Los días de prueba deben estar entre 0 y 365.');
  }
  if (!Number.isInteger(input.graceDays)
      || input.graceDays < 0 || input.graceDays > 90) {
    errors.push('Los días de gracia deben estar entre 0 y 90.');
  }
  for (const key of LIMIT_KEYS) {
    const value = input.limits[key];
    if (value === null || value === undefined) continue;
    if (!Number.isInteger(value) || value < 0) {
      errors.push(`El límite de ${LIMIT_LABELS[key].toLowerCase()} debe ser un número entero o quedar sin límite.`);
    }
    if ((key === 'branches' || key === 'users') && value < 1) {
      errors.push('El plan debe permitir al menos 1 sucursal y 1 usuario.');
      break;
    }
  }
  return errors;
}

export interface PaymentFormInput {
  amountMxn: number;
  method: string;
  paidAt: string; // YYYY-MM-DD
  months: number;
  note: string;
}

export function validatePaymentForm(
  input: PaymentFormInput, today = new Date(),
): string[] {
  const errors: string[] = [];
  if (!Number.isFinite(input.amountMxn)
      || input.amountMxn < 0 || input.amountMxn > 1000000) {
    errors.push('Escribe el monto recibido (puede ser $0 si es cortesía).');
  }
  if (!['efectivo', 'transferencia', 'otro'].includes(input.method)) {
    errors.push('Elige cómo te pagaron: efectivo, transferencia u otro.');
  }
  const paid = new Date(`${input.paidAt}T12:00:00`);
  if (!input.paidAt || Number.isNaN(paid.getTime())) {
    errors.push('Escribe la fecha en que recibiste el pago.');
  } else if (daysUntil(input.paidAt, today) !== null
             && (daysUntil(input.paidAt, today) ?? 0) > 1) {
    errors.push('La fecha del pago no puede ser futura.');
  }
  if (!Number.isInteger(input.months)
      || input.months < 1 || input.months > 24) {
    errors.push('El pago debe cubrir entre 1 y 24 meses.');
  }
  if (input.note.length > 500) {
    errors.push('La nota puede tener hasta 500 caracteres.');
  }
  return errors;
}

// Recordatorio manual por WhatsApp (sin fingir envío automático) -------------

export function paymentReminderMessage(input: {
  ownerName: string;
  storeName: string;
  planName: string | null;
  monthlyTotalMxn: number;
  periodEnd: string | null;
  state: SubscriptionState;
}): string {
  const hello = input.ownerName
    ? `Hola ${input.ownerName}, te escribo de APP RESTAURANTE sobre «${input.storeName}».`
    : `Hola, te escribo de APP RESTAURANTE sobre «${input.storeName}».`;
  const amount = formatMoneyMxn(input.monthlyTotalMxn);
  const plan = input.planName ? ` del plan ${input.planName}` : '';
  const date = input.periodEnd
    ? new Date(input.periodEnd).toLocaleDateString('es-MX', {
        day: 'numeric', month: 'long', year: 'numeric',
      })
    : null;
  if (input.state === 'suspendida') {
    return `${hello} Tu suscripción${plan} venció${date ? ` el ${date}` : ''} y tu tienda está en pausa (tu información está guardada). La mensualidad es de ${amount}. En cuanto registremos tu pago se reactiva todo. ¿Te ayudo a regularizarla?`;
  }
  if (input.state === 'gracia') {
    return `${hello} Tu suscripción${plan} venció${date ? ` el ${date}` : ''} y estás en días de gracia: tu tienda sigue funcionando por ahora. La mensualidad es de ${amount}. ¿Cuándo puedes hacer tu pago para que no se pause?`;
  }
  return `${hello} Tu suscripción${plan} vence${date ? ` el ${date}` : ' pronto'}. La mensualidad es de ${amount}. Puedes pagar en efectivo o por transferencia y te registro el recibo al momento. ¡Gracias!`;
}

export function paymentReminderLink(
  phone: string | null, message: string,
): string | null {
  return phone ? whatsappLink(phone, message) : null;
}

// Mapeo de respuestas de la base ---------------------------------------------

type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null =>
  (typeof v === 'string' && v !== '' ? v : null);
const num = (v: unknown): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
};
const bool = (v: unknown): boolean => v === true;
const rows = (v: unknown): Row[] => (Array.isArray(v) ? v : []) as Row[];
const stateOf = (v: unknown): SubscriptionState => {
  const s = str(v);
  return (['prueba', 'vigente', 'gracia', 'suspendida', 'cancelada',
    'sin_suscripcion'] as string[]).includes(s)
    ? s as SubscriptionState : 'sin_suscripcion';
};

export function mapLimits(v: unknown): PlanLimits {
  const raw = (v && typeof v === 'object' ? v : {}) as Row;
  const limits: PlanLimits = {};
  for (const key of LIMIT_KEYS) {
    if (!(key in raw)) continue;
    limits[key] = raw[key] === null ? null : num(raw[key]);
  }
  return limits;
}

export function mapUsage(v: unknown): StoreUsage {
  const raw = (v && typeof v === 'object' ? v : {}) as Row;
  return {
    branches: num(raw.branches),
    users: num(raw.users),
    pendingInvitations: num(raw.pending_invitations),
    products: num(raw.products),
    operationsMonthly: num(raw.operations_monthly),
  };
}

export function mapPlan(row: Row): PlatformPlan {
  return {
    id: str(row.id),
    name: str(row.name),
    description: str(row.description),
    priceMonthlyMxn: num(row.price_monthly_mxn),
    limits: mapLimits(row.limits),
    trialDays: num(row.trial_days),
    graceDays: num(row.grace_days),
    isActive: row.is_active !== false,
    isProvisional: bool(row.is_provisional),
    moduleKeys: Array.isArray(row.module_keys)
      ? row.module_keys.filter((k): k is string => typeof k === 'string')
      : [],
    subscriberCount: num(row.subscriber_count),
  };
}

export function mapModule(row: Row): PlatformModule {
  return {
    key: str(row.key),
    name: str(row.name),
    description: str(row.description),
    sector: str(row.sector),
    isAddon: bool(row.is_addon),
    addonPriceMonthlyMxn: num(row.addon_price_monthly_mxn),
    contractedCount: num(row.contracted_count),
  };
}

export function mapStoreSubscription(row: Row): StoreSubscription {
  return {
    storeId: str(row.store_id),
    storeSlug: str(row.store_slug),
    storeName: str(row.store_name),
    sector: str(row.sector),
    municipality: strOrNull(row.municipality),
    storeIsActive: row.store_is_active !== false,
    subscriptionId: strOrNull(row.subscription_id),
    planId: strOrNull(row.plan_id),
    planName: strOrNull(row.plan_name),
    subscriptionStatus: strOrNull(row.subscription_status),
    state: stateOf(row.state),
    periodStart: strOrNull(row.current_period_start),
    periodEnd: strOrNull(row.current_period_end),
    graceEnd: strOrNull(row.grace_end),
    priceMonthlyMxn: num(row.price_monthly_mxn),
    addonsMonthlyMxn: num(row.addons_monthly_mxn),
    monthlyTotalMxn: num(row.monthly_total_mxn),
    addons: rows(row.addons).map((a) => ({
      moduleKey: str(a.module_key),
      name: str(a.name),
      priceMonthlyMxn: num(a.price_monthly_mxn),
      activated: bool(a.activated),
    })),
    limits: mapLimits(row.limits),
    usage: mapUsage(row.usage),
    ownerEmail: strOrNull(row.owner_email),
    ownerName: str(row.owner_name),
    ownerPhone: strOrNull(row.owner_phone),
    pendingRequests: num(row.pending_requests),
    lastPaidAt: strOrNull(row.last_paid_at),
  };
}

export function mapPayment(row: Row): SubscriptionPayment {
  const method = str(row.method);
  return {
    id: str(row.id),
    storeId: str(row.store_id),
    storeName: str(row.store_name),
    storeSlug: str(row.store_slug),
    folio: str(row.folio),
    amountMxn: num(row.amount_mxn),
    method: method === 'transferencia' || method === 'otro'
      ? method : 'efectivo',
    paidAt: str(row.paid_at),
    months: num(row.months),
    periodStart: str(row.period_start),
    periodEnd: str(row.period_end),
    note: str(row.note),
    createdAt: str(row.created_at),
  };
}

export function mapBillingOverview(row: Row): BillingOverview {
  return {
    incomeByMonth: rows(row.income_by_month).map((m) => ({
      month: str(m.month),
      totalMxn: num(m.total_mxn),
      payments: num(m.payments),
    })),
    dueNext7Days: num(row.due_next_7_days),
    inGrace: num(row.in_grace),
    suspended: num(row.suspended),
    pendingRequests: num(row.pending_requests),
  };
}

export function mapSubscriptionRequest(row: Row): SubscriptionRequest {
  const kind = str(row.kind);
  const status = str(row.status);
  return {
    id: str(row.id),
    storeId: str(row.store_id),
    storeName: str(row.store_name),
    storeSlug: str(row.store_slug),
    kind: (['cambio_plan', 'modulo_adicional', 'ampliacion_limite',
      'otro'] as string[]).includes(kind)
      ? kind as SubscriptionRequestKind : 'otro',
    planId: strOrNull(row.plan_id),
    planName: strOrNull(row.plan_name),
    moduleKey: strOrNull(row.module_key),
    moduleName: strOrNull(row.module_name),
    message: str(row.message),
    status: status === 'atendida' || status === 'rechazada'
      ? status : 'pendiente',
    resolutionNote: str(row.resolution_note),
    createdAt: str(row.created_at),
    ownerPhone: strOrNull(row.owner_phone),
    ownerEmail: strOrNull(row.owner_email),
    ownerName: str(row.owner_name),
  };
}

export function mapMySubscription(row: Row): MySubscription {
  const sub = row.subscription && typeof row.subscription === 'object'
    ? row.subscription as Row : null;
  return {
    storeId: str(row.store_id),
    state: stateOf(row.state),
    subscription: sub ? {
      id: str(sub.id),
      planId: str(sub.plan_id),
      planName: str(sub.plan_name),
      status: str(sub.status),
      priceMonthlyMxn: num(sub.price_monthly_mxn),
      limits: mapLimits(sub.limits),
      periodStart: strOrNull(sub.current_period_start),
      periodEnd: strOrNull(sub.current_period_end),
      graceDays: num(sub.grace_days),
      graceEnd: strOrNull(sub.grace_end),
    } : null,
    usage: mapUsage(row.usage),
    modules: rows(row.modules).map((m) => ({
      key: str(m.key),
      name: str(m.name),
      description: str(m.description),
      sector: str(m.sector),
      isAddon: bool(m.is_addon),
      addonPriceMonthlyMxn: num(m.addon_price_monthly_mxn),
      included: bool(m.included),
      contracted: bool(m.contracted),
      contractedPriceMonthlyMxn: m.contracted_price_monthly_mxn === null
        || m.contracted_price_monthly_mxn === undefined
        ? null : num(m.contracted_price_monthly_mxn),
      activated: bool(m.activated),
    })),
    monthlyTotalMxn: num(row.monthly_total_mxn),
    payments: rows(row.payments).map((p) => {
      const payment = mapPayment(p);
      return {
        id: payment.id, folio: payment.folio,
        amountMxn: payment.amountMxn, method: payment.method,
        paidAt: payment.paidAt, months: payment.months,
        periodStart: payment.periodStart, periodEnd: payment.periodEnd,
        note: payment.note,
      };
    }),
    requests: rows(row.requests).map((r) => {
      const request = mapSubscriptionRequest(r);
      return {
        id: request.id, kind: request.kind, planId: request.planId,
        moduleKey: request.moduleKey, message: request.message,
        status: request.status, resolutionNote: request.resolutionNote,
        createdAt: request.createdAt,
      };
    }),
    availablePlans: rows(row.available_plans).map(mapPlan),
  };
}

export function mapPaymentResult(row: Row): PaymentResult {
  return {
    folio: str(row.folio),
    storeName: str(row.store_name),
    amountMxn: num(row.amount_mxn),
    method: str(row.method),
    months: num(row.months),
    periodStart: str(row.period_start),
    periodEnd: str(row.period_end),
    state: stateOf(row.state),
    refreshedConditions: bool(row.refreshed_conditions),
    expectedAmountMxn: num(row.expected_amount_mxn),
    amountMatchesExpected: bool(row.amount_matches_expected),
    warnings: Array.isArray(row.warnings)
      ? row.warnings.filter((w): w is string => typeof w === 'string')
      : [],
  };
}

// Datos de demostración (etiquetados; nunca se mezclan con datos reales) ----

export const DEMO_PLANS: PlatformPlan[] = [
  {
    id: 'basico', name: 'Básico', description: 'Para empezar (ejemplo).',
    priceMonthlyMxn: 149,
    limits: { branches: 1, users: 3, products: 200, operations_monthly: 300 },
    trialDays: 30, graceDays: 7, isActive: true, isProvisional: true,
    moduleKeys: ['dashboard', 'productos', 'ventas', 'clientes', 'caja',
      'compras', 'gastos'],
    subscriberCount: 1,
  },
  {
    id: 'negocio', name: 'Negocio', description: 'Con equipo (ejemplo).',
    priceMonthlyMxn: 349,
    limits: { branches: 3, users: 15, products: null, operations_monthly: 2000 },
    trialDays: 30, graceDays: 7, isActive: true, isProvisional: true,
    moduleKeys: ['dashboard', 'productos', 'inventario', 'ventas', 'clientes',
      'proveedores', 'compras', 'gastos', 'caja', 'reportes', 'personal',
      'gastronomia'],
    subscriberCount: 0,
  },
];

export const DEMO_MODULES: PlatformModule[] = [
  {
    key: 'agenda', name: 'Agenda y citas', description: 'Servicios y citas',
    sector: 'servicios', isAddon: true, addonPriceMonthlyMxn: 149,
    contractedCount: 0,
  },
  {
    key: 'reportes', name: 'Reportes', description: 'Ventas por periodo',
    sector: 'nucleo', isAddon: true, addonPriceMonthlyMxn: 99,
    contractedCount: 0,
  },
];

export const DEMO_SUBSCRIPTIONS: StoreSubscription[] = [
  {
    storeId: 'demo-store-1', storeSlug: 'panorama-cafe',
    storeName: 'Panorama Café (ejemplo)', sector: 'cafeteria',
    municipality: 'San Agustín Loxicha', storeIsActive: true,
    subscriptionId: 'demo-sub-1', planId: 'basico', planName: 'Básico',
    subscriptionStatus: 'trial', state: 'prueba',
    periodStart: '2026-12-28T15:00:00.000Z',
    periodEnd: '2027-01-27T15:00:00.000Z',
    graceEnd: '2027-02-03T15:00:00.000Z',
    priceMonthlyMxn: 149, addonsMonthlyMxn: 0, monthlyTotalMxn: 149,
    addons: [], limits: DEMO_PLANS[0].limits,
    usage: {
      branches: 1, users: 1, pendingInvitations: 0, products: 53,
      operationsMonthly: 12,
    },
    ownerEmail: 'propietario@ejemplo.local',
    ownerName: 'Propietario (ejemplo)', ownerPhone: '9511112233',
    pendingRequests: 0, lastPaidAt: null,
  },
];
