// Capa de dominio — tipos centrales. Sin dependencias de UI ni de infraestructura.
export type Role = 'owner' | 'admin' | 'staff';
/** Métodos que el cliente puede elegir en el marketplace. Sin cobro en la app:
 * efectivo en el negocio, tarjeta en su terminal, transferencia directa. */
export type PublicPaymentMethod = 'efectivo' | 'tarjeta' | 'transferencia';
export type { FulfillmentType } from './orderFlow';
import type { DayHours, OpenOverride } from './openingHours';
export type { DayHours, OpenOverride };
import type { FulfillmentType } from './orderFlow';
export type ID = string;

export interface Tenant {
  id: ID; name: string; sector: string; municipality: string; state: string;
  currency: string; timezone: string; taxRate: number; demo: boolean; planId: ID;
  schedule: string; phone: string;
  publicDescription?: string; locality?: string; isPublic?: boolean; isOpen?: boolean;
  acceptsPublicRequests?: boolean; publicPaymentMethods?: PublicPaymentMethod[];
  /** Entrega de pedidos de clientes (migración 011, docs/FLUJO_PEDIDO_CLIENTE.md). */
  offersDelivery?: boolean; deliveryFee?: number; deliveryMinimum?: number;
  deliveryZones?: string; offersPickup?: boolean; offersDineIn?: boolean;
  /** Capacidades extra activadas conscientemente por un negocio mixto
   * (ej. un consultorio que también vende productos: ['pedidos']).
   * undefined = migración 024 sin aplicar; [] = solo su giro.
   * Ver src/domain/sectorProfile.ts. */
  extraCapabilities?: string[];
  prepTimeMinutes?: number | null;
  contactPhone?: string; contactWhatsapp?: string;
  /** Fotos de la vista cliente (migración 014): URL https o referencia
   * interna `storage://store-media/<tienda>/portada/…` (bucket privado,
   * se resuelve a URL firmada solo para mostrar; nunca se guarda firmada). */
  coverImageUrl?: string;
  logoImageUrl?: string;
  /** Si faltan insumos de una receta al vender/entregar (Bloque D):
   * 'avisar' (defecto) no bloquea y registra el faltante; 'bloquear'
   * detiene la venta/entrega hasta registrar la compra o ajustar. */
  recipeStockPolicy?: 'avisar' | 'bloquear';
  /** Horario semanal + interruptor de emergencia (migración 022).
   * undefined = migración sin aplicar (solo legado isOpen);
   * null/[] = sin horario semanal, manda isOpen. */
  openingHours?: DayHours[] | null;
  openOverride?: OpenOverride;
}
export interface Branch { id: ID; tenantId: ID; name: string; address: string; active: boolean }
export interface User { id: ID; name: string; email: string; isSuperAdmin: boolean; active: boolean }
export interface Membership {
  id: ID; userId: ID; tenantId: ID; role: Role;
  profiles: string[]; grants: string[]; denies: string[]; active: boolean;
  /** Sucursal asignada (Bloque B); sin asignar = toda la tienda. */
  branchId?: ID;
}
export interface Category {
  id: ID; tenantId: ID; name: string; active: boolean;
  /** Foto de la categoría en el carrusel del cliente (migración 014). */
  imageUrl?: string;
}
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
/**
 * Extra/modificador de un producto-grupo (ej. Tortas: «chorizo extra»
 * +$15, «queso extra» +$10). `price` es el precio ADICIONAL por unidad;
 * se marca/desmarca una vez por unidad vendida/pedida (cada unidad de la
 * línea lleva los extras elegidos). El servidor siempre cobra el precio
 * guardado en la base; el cliente solo manda ids.
 */
export interface ProductExtra {
  id: ID; tenantId: ID; productId: ID; name: string;
  price: number; available: boolean; active: boolean; sortOrder: number;
}
/** Opción de un grupo de elección («BBQ miel», «fresa»). `price` es el
 * precio ADICIONAL por unidad: 0 = incluido (sabores al mismo precio). */
export interface ProductChoiceOption {
  id: ID; tenantId: ID; productId: ID; groupId: ID; name: string;
  price: number; available: boolean; active: boolean; sortOrder: number;
}
/**
 * Grupo de elección del cliente (migración 013, docs/GRUPOS_ELECCION.md):
 * «Elige tu salsa» en Alitas, «Elige tu sabor» en Malteadas. Reglas:
 * requerido = minSelections > 0; máximo general `maxSelections`, que puede
 * cambiar según la variante elegida con `variantMax` (variante → máximo:
 * alitas 5 piezas → 1 salsa; 7/10 piezas → 2). `kitchenLabel` es cómo se
 * lee en cocina («Salsas: BBQ miel»); vacío = solo la elección («Fresa»).
 * El servidor revalida pertenencia, disponibilidad, mínimo/máximo según
 * variante y cobra el precio guardado; el cliente solo manda ids.
 */
export interface ProductChoiceGroup {
  id: ID; tenantId: ID; productId: ID; name: string; kitchenLabel: string;
  required: boolean; minSelections: number; maxSelections: number;
  /** Máximo por variante (id de variante → máximo); ausente = máximo general. */
  variantMax: Record<ID, number>;
  options: ProductChoiceOption[];
  active: boolean; sortOrder: number;
}
/** Elección del cliente en una línea: grupo + ids de opciones elegidas. */
export interface ChoiceSelection { groupId: ID; optionIds: ID[] }
/** Snapshot de elecciones guardado en la línea del pedido/venta. */
export interface ChoiceSnapshot {
  groupId?: ID; groupName: string; label?: string;
  options: { id?: ID; name: string; price: number }[];
}
/**
 * Producto = grupo del menú cuando tiene variantes («Tortas» con opciones
 * quesillo/tasajo con quesillo…); sin variantes es un producto simple.
 * Las opciones son `variants` (precio final propio) y los extras
 * marcables son `extras` (precio adicional por unidad).
 */
export interface Product {
  id: ID; tenantId: ID; categoryId: ID; name: string; description: string;
  kind: 'producto' | 'servicio'; sku: string; price: number; cost: number;
  stock: number; minStock: number; unit: string; available: boolean; active: boolean;
  imageUrl?: string;
  /** Destacado elegido por el negocio (migración 014): único criterio de
   * la sección «Destacados» del cliente; sin ventas ni calificaciones. */
  featured?: boolean;
  /** Insumo no vendible (Bloque C): inventario y costo, no se vende ni
   * se publica. Ausente en datos anteriores = producto vendible. */
  isSupply?: boolean;
  /** Existencias del producto terminado (Bloque D). Ausente = sí lleva
   * (comportamiento anterior). Un platillo con receta suele apagarlo:
   * se descuentan los ingredientes, no el platillo. */
  trackInventory?: boolean;
  variants: ProductVariant[];
  extras: ProductExtra[];
  /** Grupos de elección (salsas, sabores…). Opcional por compatibilidad
   * con datos demo guardados antes de la migración 013. */
  choiceGroups?: ProductChoiceGroup[];
}
export interface Customer { id: ID; tenantId: ID; name: string; phone: string; email: string; notes: string; segment: string; active: boolean }
export interface Supplier { id: ID; tenantId: ID; name: string; contact: string; phone: string; email: string; terms: string; products: string; active: boolean }
export interface InventoryMovement {
  id: ID; tenantId: ID; productId: ID;
  type: 'entrada' | 'salida' | 'ajuste' | 'venta' | 'cancelacion_venta'
    | 'transferencia' | 'compra' | 'devolucion_compra'
    | 'receta' | 'reversa_receta';
  quantity: number; stockAfter: number; reason: string; userId: ID;
  createdAt: string; branchId?: ID;
  /** Compra que originó el movimiento y su costo unitario (Bloque C). */
  purchaseId?: ID; unitCost?: number;
  /** Venta/pedido y consumo de receta que originó el movimiento (D). */
  operationId?: ID; consumptionId?: ID;
}
export interface SaleItem {
  productId: ID; name: string; quantity: number; unitPrice: number;
  /** Variante elegida (snapshot del nombre para historial/cocina). */
  variantId?: ID; variantName?: string;
  /** Extras elegidos (snapshot nombre + precio adicional por unidad).
   * `unitPrice` YA incluye la suma de extras. */
  extras?: { id?: ID; name: string; price: number }[];
  /** Elecciones del cliente (snapshot grupo + opciones). `unitPrice` YA
   * incluye su precio adicional. */
  choices?: ChoiceSnapshot[];
  /** Nota del cliente para esta línea («sin cebolla»). */
  note?: string;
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
  operationId?: ID;
  /** Origen financiero (Bloque C): compra, abono o gasto en efectivo. */
  purchaseId?: ID; purchasePaymentId?: ID; expenseId?: ID;
}
/** Cobro registrado de una venta/pedido (payments). Cobro ≠ venta. */
export interface Payment {
  id: ID; tenantId: ID; operationId: ID;
  method: 'efectivo' | 'tarjeta' | 'transferencia' | 'otro';
  amount: number; status: 'completado' | 'reembolsado' | 'cancelado';
  createdAt: string;
}
/** Compra a proveedor con recepción inmediata (Bloque C). */
export type PurchasePaymentMethod = 'efectivo' | 'transferencia' | 'credito';
export interface Purchase {
  id: ID; tenantId: ID; branchId: ID; supplierId: ID; folio: string;
  /** Fecha de compra AAAA-MM-DD (la que captura el dueño). */
  purchaseDate: string;
  paymentMethod: PurchasePaymentMethod;
  status: 'registrada' | 'cancelada';
  total: number;
  /** Efectivo/transferencia: total. Crédito: suma de abonos registrados. */
  amountPaid: number;
  dueDate?: string; invoiceRef: string; notes: string;
  cancelledAt?: string; cancelReason?: string;
  userId: ID; createdAt: string;
}
export interface PurchaseItem {
  id: ID; tenantId: ID; purchaseId: ID; productId: ID;
  productName: string; unit: string; isSupply: boolean;
  quantity: number; unitCost: number; lineTotal: number;
}
/** Abono a una compra a crédito (registro administrativo). */
export interface PurchasePayment {
  id: ID; tenantId: ID; purchaseId: ID; amount: number;
  method: 'efectivo' | 'transferencia';
  paidOn: string; notes: string;
  status: 'registrado' | 'revertido';
  userId: ID; createdAt: string;
}
export interface ExpenseCategory {
  id: ID; tenantId: ID; name: string; sortOrder: number; active: boolean;
}
export type ExpensePaymentMethod =
  'efectivo' | 'transferencia' | 'tarjeta' | 'otro';
export interface Expense {
  id: ID; tenantId: ID; branchId: ID; categoryId?: ID;
  /** Nombre de categoría al registrar (snapshot). */
  categoryName: string; concept: string; amount: number;
  expenseDate: string; paymentMethod: ExpensePaymentMethod;
  notes: string;
  /** Comprobante privado: referencia storage://… o data URL solo demo. */
  receiptRef?: string;
  status: 'registrado' | 'cancelado';
  recurringTemplateId?: ID; periodKey?: string;
  cancelledAt?: string; cancelReason?: string;
  userId: ID; createdAt: string;
}
/** Plantilla de gasto mensual: recordatorio, registro manual del periodo. */
export interface RecurringExpense {
  id: ID; tenantId: ID; branchId: ID; categoryId?: ID;
  categoryName: string; concept: string; amount: number;
  paymentMethod: ExpensePaymentMethod; dayOfMonth: number;
  notes: string; active: boolean;
}
export type OperationType = 'pedido' | 'reservacion' | 'cita' | 'compra' | 'boleto';
export type OperationStatus = 'solicitada' | 'confirmada' | 'en_ejecucion' | 'lista' | 'finalizada' | 'rechazada' | 'cancelada' | 'vencida' | 'no_asistio';
export type PaymentStatus = 'pendiente' | 'parcial' | 'pagada' | 'reembolsada';
export interface Operation {
  id: ID; tenantId: ID; branchId: ID; type: OperationType; channel: string; // mesa | para_llevar | mostrador | domicilio...
  tableLabel: string; customerName: string; items: SaleItem[]; total: number;
  /** Solo solicitudes marketplace: contacto y método elegido por el cliente. */
  customerPhone?: string; requestedPaymentMethod?: PublicPaymentMethod;
  /** Entrega elegida por el cliente y datos de domicilio (migración 011). */
  fulfillmentType?: FulfillmentType;
  deliveryAddress?: string; deliveryReferences?: string;
  /** Subtotal de productos y costo de envío cobrado (desde la base). */
  subtotal?: number; deliveryFee?: number;
  /** Alarma atendida: quién y cuándo (acknowledged_at/by). */
  acknowledgedAt?: string; acknowledgedBy?: ID;
  /** Motivo de rechazo/cancelación visible para el cliente. */
  statusReason?: string;
  customerId?: ID;
  /** Mesa del salón cuando el pedido es en mesa (Bloque D). */
  tableId?: ID;
  status: OperationStatus; paymentStatus: PaymentStatus; notes: string;
  history: { status: string; at: string; userId: ID }[]; createdAt: string; folio: string;
}
/** Unidades sencillas de receta (Bloque D). Conversión documentada en
 * domain/recetas.ts: g↔kg (×1000), ml↔L (×1000), cucharada = 15 ml,
 * porción = 1 pieza del insumo. */
export type RecipeUnit =
  'pieza' | 'g' | 'kg' | 'ml' | 'L' | 'cucharada' | 'porcion';
/**
 * Ingrediente de receta: cuelga del producto vendible y, opcionalmente,
 * de UNA variante, UN extra o UNA opción de elección (nunca varios).
 * Sin variante/extra/elección = receta base del producto; la base se
 * multiplica por el factor de la variante elegida y los ingredientes de
 * variante/extra/elección se SUMAN. El ingrediente es otro producto
 * (insumo no vendible o producto) de la misma tienda.
 */
export interface RecipeIngredient {
  id: ID; tenantId: ID; productId: ID;
  variantId?: ID; extraId?: ID; choiceOptionId?: ID;
  ingredientProductId: ID;
  quantity: number; unit: RecipeUnit; sortOrder: number;
}
/** Factor de la receta base por variante (alitas 5 pzas = 1; 10 = 2). */
export interface VariantRecipeFactor {
  id: ID; tenantId: ID; productId: ID; variantId: ID; factor: number;
}
/**
 * Descuento trazable de un ingrediente por una línea vendida/entregada.
 * `needed`/`deducted`/`shortfall` van en la unidad de existencias del
 * ingrediente; si faltó, shortfall > 0 y nunca queda negativo silencioso.
 */
export interface RecipeConsumption {
  id: ID; tenantId: ID; branchId: ID; operationId: ID;
  operationItemId?: ID; productId: ID; ingredientProductId: ID;
  source: 'base' | 'variante' | 'extra' | 'eleccion';
  sourceId?: ID; sourceName: string;
  needed: number; deducted: number; shortfall: number; unit: string;
  unitCost?: number; status: 'registrado' | 'revertido';
  createdAt: string; reversedAt?: string;
}
/** Mesa del salón (restaurant_tables; vista visual en Bloque D). */
export interface RestaurantTable {
  id: ID; tenantId: ID; branchId: ID; name: string;
  capacity: number; active: boolean; sortOrder?: number;
}

/** Servicio agendable (Bloque E). Modelo propio, separado del catálogo de
 * productos: un servicio nunca entra al carrito ni se vende como comida.
 * Solo administrativo: sin expediente clínico ni datos de salud. */
export interface AppointmentService {
  id: ID; tenantId: ID; name: string; description: string;
  durationMinutes: number; price: number;
  /** Disponible para agendar (el dueño lo enciende tras poner precio). */
  available: boolean; active: boolean; sortOrder: number;
  imageUrl?: string;
}
/** Profesional que atiende citas (no necesariamente usuario del panel). */
export interface Professional {
  id: ID; tenantId: ID; branchId: ID; name: string;
  /** Servicios que realiza (ids de AppointmentService). */
  serviceIds: ID[]; active: boolean; sortOrder: number;
}
/** Horario semanal sencillo: un tramo por día (varios tramos = varias filas). */
export interface ProfessionalSchedule {
  id: ID; tenantId: ID; professionalId: ID;
  /** 1 = lunes … 7 = domingo (ISO). */
  weekday: number;
  /** "09:00" hora local del negocio. */
  startTime: string; endTime: string;
}
/** Bloqueo / día no laborable de un profesional. */
export interface ProfessionalBlock {
  id: ID; tenantId: ID; professionalId: ID;
  startsAt: string; endsAt: string; reason: string;
}
/** Reglas de agenda del negocio (una por tienda). */
export interface AgendaSettings {
  tenantId: ID;
  acceptsOnlineAppointments: boolean;
  minNoticeMinutes: number;
  horizonDays: number;
  /** Anticipación para que el cliente cancele en línea una cita aceptada. */
  cancelNoticeMinutes: number;
}
/**
 * Cita (Bloque E): detalle de agenda de una operación tipo 'cita' del motor
 * transversal (folio, estados, pago/caja, historial y alarma viven ahí).
 * Aquí solo va lo propio de la cita: servicio/profesional snapshot, horario
 * y notas administrativas. Sin datos clínicos.
 */
export interface Appointment {
  id: ID; tenantId: ID; branchId: ID; operationId: ID;
  serviceId?: ID; serviceName: string; durationMinutes: number;
  professionalId: ID; professionalName: string;
  startsAt: string; endsAt: string;
  /** Nota administrativa que escribió el cliente (opcional). */
  customerNote: string;
  /** Nota privada mínima del negocio (nunca se muestra al cliente). */
  privateNote: string;
  channel: 'agenda_en_linea' | 'agenda_manual';
  createdAt: string;
}


/** Unidad de alojamiento (Bloque F): habitación/cabaña; `quantity` = cuántas
 * idénticas hay. Disponible exige tarifa > 0 (plantilla $0 nunca se publica). */
export interface LodgingUnit {
  id: ID; tenantId: ID; branchId: ID; name: string; description: string;
  capacityGuests: number; nightlyRate: number; quantity: number;
  available: boolean; active: boolean; sortOrder: number; imageUrl?: string;
}
/** Reglas de alojamiento del negocio (una por tienda). Anticipo solo
 * administrativo (sin pasarela): porcentaje o monto, saldo visible. */
export interface LodgingSettings {
  tenantId: ID; acceptsOnline: boolean;
  checkinTime: string; checkoutTime: string;
  minNights: number; maxNights: number;
  minNoticeDays: number; horizonDays: number; cancelNoticeHours: number;
  depositType: 'ninguno' | 'porcentaje' | 'monto'; depositValue: number;
}
/** Bloqueo/mantenimiento de una unidad: fechas inclusivas, `quantity`
 * unidades idénticas bloqueadas. Cuenta contra la disponibilidad. */
export interface LodgingBlock {
  id: ID; tenantId: ID; unitId: ID;
  startsOn: string; endsOn: string; quantity: number; reason: string;
}
/** Reservación (Bloque F): detalle de una operación tipo 'reservacion'.
 * Fechas AAAA-MM-DD, salida exclusiva: noches = salida − entrada. */
export interface LodgingReservation {
  id: ID; tenantId: ID; branchId: ID; operationId: ID;
  unitId?: ID; unitName: string;
  checkIn: string; checkOut: string; nights: number; guests: number;
  nightlyRate: number; depositDue: number;
  customerNote: string; privateNote: string;
  channel: 'alojamiento_en_linea' | 'alojamiento_manual';
  createdAt: string;
}
/** Evento (Bloque F): sesiones con capacidad y tipos de boleto. */
export interface EventItem {
  id: ID; tenantId: ID; branchId: ID; name: string; description: string;
  venue: string; available: boolean; active: boolean; sortOrder: number;
  imageUrl?: string;
}
export interface EventSession {
  id: ID; tenantId: ID; eventId: ID;
  startsAt: string; endsAt: string; capacityTotal: number;
  available: boolean; active: boolean;
}
/** Tipo de boleto del evento; `quotaPerSession` = cupo por sesión. */
export interface EventTicketType {
  id: ID; tenantId: ID; eventId: ID; name: string; price: number;
  quotaPerSession: number; available: boolean; active: boolean;
  sortOrder: number;
}
export interface EventSettings {
  tenantId: ID; acceptsOnline: boolean;
  minNoticeHours: number; horizonDays: number; cancelNoticeHours: number;
}
/** Compra de boletos: detalle de una operación tipo 'boleto'. */
export interface EventOrder {
  id: ID; tenantId: ID; branchId: ID; operationId: ID;
  eventId?: ID; sessionId?: ID;
  eventName: string; venue: string;
  sessionStartsAt: string; sessionEndsAt: string;
  customerNote: string; privateNote: string;
  channel: 'eventos_en_linea' | 'eventos_manual';
  createdAt: string;
}
/** Boleto individual con código de acceso propio; entrada sin duplicar. */
export interface EventTicket {
  id: ID; tenantId: ID; orderId: ID; operationId: ID;
  ticketTypeId?: ID; typeName: string; price: number;
  accessCode: string; enteredAt?: string;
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
  /** Bloque C. Opcionales en datos demo guardados antes de la migración
   * 017: la carga local los normaliza a listas vacías. */
  payments?: Payment[];
  purchases?: Purchase[]; purchaseItems?: PurchaseItem[];
  purchasePayments?: PurchasePayment[];
  expenseCategories?: ExpenseCategory[]; expenses?: Expense[];
  recurringExpenses?: RecurringExpense[];
  /** Bloque D. Opcionales en datos demo anteriores: se normalizan. */
  recipeIngredients?: RecipeIngredient[];
  variantRecipeFactors?: VariantRecipeFactor[];
  recipeConsumptions?: RecipeConsumption[];
  restaurantTables?: RestaurantTable[];
  /** Bloque E. Opcionales en datos demo anteriores: se normalizan. */
  appointmentServices?: AppointmentService[];
  professionals?: Professional[];
  professionalSchedules?: ProfessionalSchedule[];
  professionalBlocks?: ProfessionalBlock[];
  agendaSettings?: AgendaSettings[];
  appointments?: Appointment[];
  /** Bloque F. Opcionales en datos demo anteriores: se normalizan. */
  lodgingUnits?: LodgingUnit[];
  lodgingSettings?: LodgingSettings[];
  lodgingBlocks?: LodgingBlock[];
  lodgingReservations?: LodgingReservation[];
  eventItems?: EventItem[];
  eventSessions?: EventSession[];
  eventTicketTypes?: EventTicketType[];
  eventSettings?: EventSettings[];
  eventOrders?: EventOrder[];
  eventTickets?: EventTicket[];
}

export const uid = (): ID =>
  (globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`);
export const nowISO = (): string => new Date().toISOString();
export const round2 = (n: number): number => Math.round(n * 100) / 100;
