// Capa de dominio — tipos centrales. Sin dependencias de UI ni de infraestructura.
export type Role = 'owner' | 'admin' | 'staff';
/** Métodos que el cliente puede elegir en el marketplace. Sin cobro en la app:
 * efectivo en el negocio, tarjeta en su terminal, transferencia directa. */
export type PublicPaymentMethod = 'efectivo' | 'tarjeta' | 'transferencia';
export type ID = string;

export interface Tenant {
  id: ID; name: string; sector: string; municipality: string; state: string;
  currency: string; timezone: string; taxRate: number; demo: boolean; planId: ID;
  schedule: string; phone: string;
  publicDescription?: string; locality?: string; isPublic?: boolean; isOpen?: boolean;
  acceptsPublicRequests?: boolean; publicPaymentMethods?: PublicPaymentMethod[];
}
export interface Branch { id: ID; tenantId: ID; name: string; address: string; active: boolean }
export interface User { id: ID; name: string; email: string; isSuperAdmin: boolean; active: boolean }
export interface Membership {
  id: ID; userId: ID; tenantId: ID; role: Role;
  profiles: string[]; grants: string[]; denies: string[]; active: boolean;
  /** Sucursal asignada (Bloque B); sin asignar = toda la tienda. */
  branchId?: ID;
}
export interface Category { id: ID; tenantId: ID; name: string; active: boolean }
/**
 * Variante vendible de un producto (ej. Alitas «7 piezas» $125, cuaderno
 * «Cuadro»). `price` es el PRECIO FINAL que paga el cliente; en Supabase se
 * guarda como delta sobre el precio base (price_delta = price - base) y la
 * conversión vive en src/modules/productos/catalogo.ts. Un producto con
 * variantes activas se vende/pide siempre eligiendo una variante.
 */
export interface ProductVariant {
  id: ID; tenantId: ID; productId: ID; name: string;
  price: number; available: boolean; active: boolean; sortOrder: number;
}
export interface Product {
  id: ID; tenantId: ID; categoryId: ID; name: string; description: string;
  kind: 'producto' | 'servicio'; sku: string; price: number; cost: number;
  stock: number; minStock: number; unit: string; available: boolean; active: boolean;
  imageUrl?: string;
  variants: ProductVariant[];
}
export interface Customer { id: ID; tenantId: ID; name: string; phone: string; email: string; notes: string; segment: string; active: boolean }
export interface Supplier { id: ID; tenantId: ID; name: string; contact: string; phone: string; email: string; terms: string; products: string; active: boolean }
export interface InventoryMovement {
  id: ID; tenantId: ID; productId: ID; type: 'entrada' | 'salida' | 'ajuste' | 'venta' | 'cancelacion_venta' | 'transferencia';
  quantity: number; stockAfter: number; reason: string; userId: ID; createdAt: string; branchId?: ID;
}
export interface SaleItem {
  productId: ID; name: string; quantity: number; unitPrice: number;
  /** Variante elegida (snapshot del nombre para historial/cocina). */
  variantId?: ID; variantName?: string;
}
export interface Sale {
  id: ID; tenantId: ID; branchId: ID; customerId?: ID; items: SaleItem[];
  subtotal: number; discount: number; tax: number; total: number;
  paymentMethod: 'efectivo' | 'tarjeta' | 'transferencia' | 'otro';
  status: 'confirmada' | 'cancelada'; userId: ID; createdAt: string; folio: string;
}
export interface CashSession {
  id: ID; tenantId: ID; branchId: ID; openedBy: ID; openedAt: string; openingAmount: number;
  closedBy?: ID; closedAt?: string; countedAmount?: number; expectedAmount?: number; difference?: number;
  status: 'abierta' | 'cerrada';
}
export interface CashMovement {
  id: ID; tenantId: ID; sessionId: ID; type: 'entrada' | 'salida' | 'retiro' | 'venta_efectivo';
  amount: number; reason: string; userId: ID; createdAt: string;
}
export type OperationType = 'pedido' | 'reservacion' | 'cita' | 'compra';
export type OperationStatus = 'solicitada' | 'confirmada' | 'en_ejecucion' | 'finalizada' | 'rechazada' | 'cancelada' | 'vencida';
export type PaymentStatus = 'pendiente' | 'pagada' | 'reembolsada';
export interface Operation {
  id: ID; tenantId: ID; branchId: ID; type: OperationType; channel: string; // mesa | para_llevar | mostrador | domicilio...
  tableLabel: string; customerName: string; items: SaleItem[]; total: number;
  /** Solo solicitudes marketplace: contacto y método elegido por el cliente. */
  customerPhone?: string; requestedPaymentMethod?: PublicPaymentMethod;
  status: OperationStatus; paymentStatus: PaymentStatus; notes: string;
  history: { status: string; at: string; userId: ID }[]; createdAt: string; folio: string;
}
export interface Plan { id: ID; name: string; priceMonthly: number; includedModules: string[]; limits: string }
export interface ModuleDef { key: string; name: string; description: string; sector: string }
// Estados separados: disponible (catálogo) / incluido (plan) / contratado / activado. El permiso del usuario es otra capa.
export interface TenantModule { tenantId: ID; moduleKey: string; contracted: boolean; activated: boolean }
export interface LoyaltyCard { id: ID; tenantId: ID; customerId: ID; stamps: number; goal: number; rewardsRedeemed: number; active: boolean }
export interface AuditEntry { id: ID; tenantId: ID; userId: ID; action: string; detail: string; createdAt: string }

export interface DB {
  tenants: Tenant[]; branches: Branch[]; users: User[]; memberships: Membership[];
  categories: Category[]; products: Product[]; customers: Customer[]; suppliers: Supplier[];
  movements: InventoryMovement[]; sales: Sale[]; cashSessions: CashSession[];
  cashMovements: CashMovement[]; operations: Operation[]; tenantModules: TenantModule[];
  audit: AuditEntry[]; loyaltyCards: LoyaltyCard[];
}

export const uid = (): ID =>
  (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`);
export const nowISO = (): string => new Date().toISOString();
export const round2 = (n: number): number => Math.round(n * 100) / 100;
