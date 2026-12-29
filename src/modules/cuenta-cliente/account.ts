// Lógica pura de la cuenta opcional de cliente de plataforma (Bloque B).
// Separada de los clientes privados de cada negocio (public.customers) y
// de las membresías de personal: tener cuenta de cliente no da acceso a
// ningún panel ni a datos internos.

export interface CustomerProfile {
  displayName: string;
  phone: string;
}

export interface FavoriteStore {
  storeId: string;
  /** null si la tienda dejó de ser pública (se puede quitar de favoritos). */
  slug: string | null;
  name: string | null;
  sector: string | null;
  municipality: string | null;
  locality: string | null;
  isOpen: boolean | null;
  favoritedAt: string;
}

export interface MyRequestItem {
  name: string;
  variantName?: string;
  quantity: number;
  unitPrice: number;
}

export interface MyRequest {
  folio: string;
  status: string;
  paymentStatus: string;
  total: number;
  storeName: string;
  storeSlug: string;
  paymentMethod: string | null;
  trackingCode: string;
  createdAt: string;
  items: MyRequestItem[];
}

export const REQUEST_STATUS_LABELS: Record<string, string> = {
  solicitada: 'En espera de confirmación del negocio',
  confirmada: 'Confirmada por el negocio',
  en_ejecucion: 'En preparación',
  finalizada: 'Listo / entregado',
  rechazada: 'Rechazada por el negocio',
  cancelada: 'Cancelada',
  vencida: 'Vencida',
};

export const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pendiente: 'Pago pendiente (se paga en el negocio)',
  pagada: 'Pagado',
  reembolsada: 'Reembolsado',
};

export const requestStatusLabel = (status: string): string =>
  REQUEST_STATUS_LABELS[status] ?? status;

export const paymentStatusLabel = (status: string): string =>
  PAYMENT_STATUS_LABELS[status] ?? status;

/** Teléfono México a 10 dígitos (acepta +52 / 521), igual que la RPC. */
export function normalizePhone10(phone: string): string {
  let digits = phone.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('52')) digits = digits.slice(2);
  if (digits.length === 13 && digits.startsWith('521')) digits = digits.slice(3);
  return digits;
}

export function validateCustomerProfile(input: {
  displayName: string; phone: string;
}): string[] {
  const errors: string[] = [];
  if (input.displayName.trim().length > 120) {
    errors.push('Tu nombre puede tener hasta 120 caracteres.');
  }
  const phone = normalizePhone10(input.phone);
  if (input.phone.trim() && !/^[0-9]{10}$/.test(phone)) {
    errors.push('Escribe un teléfono válido de 10 dígitos o déjalo vacío.');
  }
  return errors;
}

/** Alterna un favorito en una lista de ids (demo y estado optimista). */
export function toggleFavoriteId(ids: string[], storeId: string): string[] {
  return ids.includes(storeId)
    ? ids.filter((id) => id !== storeId)
    : [...ids, storeId];
}

type Row = Record<string, unknown>;
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const strOrNull = (v: unknown): string | null =>
  (typeof v === 'string' && v ? v : null);
const num = (v: unknown): number => {
  const n = typeof v === 'string' ? Number(v) : (v as number);
  return Number.isFinite(n) ? n : 0;
};

export function mapFavoriteStore(row: Row): FavoriteStore {
  return {
    storeId: str(row.store_id),
    slug: strOrNull(row.slug),
    name: strOrNull(row.name),
    sector: strOrNull(row.sector),
    municipality: strOrNull(row.municipality),
    locality: strOrNull(row.locality),
    isOpen: typeof row.is_open === 'boolean' ? row.is_open : null,
    favoritedAt: str(row.favorited_at),
  };
}

export function mapMyRequest(row: Row): MyRequest {
  const items = Array.isArray(row.items) ? row.items : [];
  return {
    folio: str(row.folio),
    status: str(row.status),
    paymentStatus: str(row.payment_status),
    total: num(row.total),
    storeName: str(row.store_name),
    storeSlug: str(row.store_slug),
    paymentMethod: strOrNull(row.payment_method),
    trackingCode: str(row.tracking_code),
    createdAt: str(row.created_at),
    items: items.map((item) => {
      const r = (item ?? {}) as Row;
      return {
        name: str(r.name),
        variantName: str(r.variant_name) || undefined,
        quantity: num(r.quantity),
        unitPrice: num(r.unit_price),
      };
    }),
  };
}

/** Errores del módulo en español accionable. */
export function friendlyAccountError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/customer_profiles|customer_favorites|list_my_|does not exist|schema cache|relation/i.test(message)) {
    return 'La cuenta de cliente aún no está activada en el servidor (falta aplicar la migración 009). Puedes seguir usando el marketplace sin cuenta.';
  }
  if (/row-level security|permission denied/i.test(message)) {
    return 'Sin permiso para esta acción con tu cuenta. Revisa que hayas iniciado sesión.';
  }
  if (/fetch|network|failed/i.test(message)) {
    return 'No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.';
  }
  return 'No se pudo completar la acción. Inténtalo de nuevo.';
}
