// Perfil por giro: FUENTE ÚNICA DE VERDAD de capacidades y valores por
// defecto según el giro/sector del establecimiento (30-dic-2026, reporte
// real de Integra+: un consultorio nació mostrando «Acepta pedidos en
// línea / Pick up / Comer dentro» y sin poder agendar).
//
// Reglas:
// - Cada giro nace solo con SU capacidad principal: comida y comercio
//   pedidos/catálogo; servicios, salud y belleza citas; alojamiento
//   reservaciones; entretenimiento boletos. Nada de pick up ni comer
//   dentro en un dentista; nada de citas en una cafetería.
// - Un negocio MIXTO activa otra capacidad de forma explícita y
//   consciente: queda registrada en `extraCapabilities` de la tienda
//   (columna stores.extra_capabilities, migración 024) o, para
//   citas/alojamiento/eventos, activando su módulo en Configuración.
//   Sin esa activación explícita, la tienda pública y el panel no
//   muestran la capacidad aunque queden banderas viejas encendidas
//   (defensa de presentación; el servidor también lo rechaza).
// - Publicar, abrir y aceptar en línea siguen siendo opt-in del dueño:
//   ningún giro nace visible ni aceptando nada.
// El espejo en servidor vive en la migración 024
// (public.sector_profile_defaults / public.store_has_capability y
// business_sectors.module_keys); si cambias un giro aquí, cámbialo ahí.
import { normalizeSector } from '../shared/catalogLabels';

export type SectorGroup =
  | 'comida' | 'comercio' | 'citas' | 'alojamiento'
  | 'entretenimiento' | 'otro';

export type Capability =
  | 'pedidos' | 'citas' | 'reservaciones' | 'boletos' | 'catalogo';

export interface SectorOption {
  key: string;
  label: string;
  group: string;
}

/** Catálogo de giros del registro (espejo de public.business_sectors). */
export const SECTOR_OPTIONS: SectorOption[] = [
  { key: 'cafeteria', label: 'Cafetería', group: 'Comida' },
  { key: 'restaurante', label: 'Restaurante', group: 'Comida' },
  { key: 'comida', label: 'Comida / antojitos', group: 'Comida' },
  { key: 'bar', label: 'Bar', group: 'Comida' },
  { key: 'abarrotes', label: 'Abarrotes', group: 'Tiendas y comercio' },
  { key: 'tienda', label: 'Tienda / comercio', group: 'Tiendas y comercio' },
  { key: 'papeleria', label: 'Papelería', group: 'Tiendas y comercio' },
  { key: 'ropa', label: 'Ropa', group: 'Tiendas y comercio' },
  { key: 'servicios', label: 'Servicios / taller', group: 'Servicios' },
  { key: 'odontologia', label: 'Odontología / dentista', group: 'Salud y belleza' },
  { key: 'consultorio', label: 'Consultorio general / médico', group: 'Salud y belleza' },
  { key: 'barberia', label: 'Barbería', group: 'Salud y belleza' },
  { key: 'salon', label: 'Salón de belleza', group: 'Salud y belleza' },
  { key: 'hotel', label: 'Hotel / hospedaje', group: 'Alojamiento' },
  { key: 'cabanas', label: 'Cabañas', group: 'Alojamiento' },
  { key: 'entretenimiento', label: 'Entretenimiento / eventos', group: 'Entretenimiento' },
  { key: 'otro', label: 'Otro giro', group: 'Otro' },
];

const GROUP_BY_SECTOR: Record<string, SectorGroup> = {
  cafeteria: 'comida', restaurante: 'comida', comida: 'comida',
  bar: 'comida',
  abarrotes: 'comercio', tienda: 'comercio', papeleria: 'comercio',
  ropa: 'comercio',
  servicios: 'citas', odontologia: 'citas', consultorio: 'citas',
  barberia: 'citas', salon: 'citas',
  hotel: 'alojamiento', cabanas: 'alojamiento',
  entretenimiento: 'entretenimiento',
  otro: 'otro',
};

export interface SectorProfile {
  group: SectorGroup;
  /** Nombre del grupo en español sencillo. */
  label: string;
  /** Capacidad principal del giro (acción principal de su tienda). */
  primaryCapability: Capability;
  /** Texto de la acción principal («Agendar cita», «Reservar»…). */
  primaryActionLabel: string;
  /** Capacidades que el giro trae de nacimiento, sin activar nada. */
  capabilities: Capability[];
  /** Módulos SaaS que nacen activados por el giro (además del plan). */
  sectorModuleKeys: string[];
  /**
   * Valores de nacimiento de la tienda. Publicar/abrir/aceptar en línea
   * siempre nacen apagados (opt-in del dueño); lo que cambia por giro es
   * qué formas de entrega existen siquiera como opción.
   */
  defaults: {
    acceptsPublicRequests: boolean;
    offersDelivery: boolean;
    offersPickup: boolean;
    offersDineIn: boolean;
  };
  /** Formas de entrega que este giro puede ofrecer sin ser mixto. */
  fulfillmentOptions: ('domicilio' | 'recoger' | 'comer_dentro')[];
  /** Pestaña del panel donde arranca este giro. */
  startTab: string;
}

const PROFILES: Record<SectorGroup, SectorProfile> = {
  comida: {
    group: 'comida', label: 'Comida',
    primaryCapability: 'pedidos', primaryActionLabel: 'Pedir en línea',
    capabilities: ['pedidos', 'catalogo'],
    sectorModuleKeys: ['gastronomia'],
    defaults: {
      acceptsPublicRequests: false, offersDelivery: false,
      offersPickup: true, offersDineIn: false,
    },
    fulfillmentOptions: ['domicilio', 'recoger', 'comer_dentro'],
    startTab: 'productos',
  },
  comercio: {
    group: 'comercio', label: 'Tiendas y comercio',
    primaryCapability: 'pedidos', primaryActionLabel: 'Pedir en línea',
    capabilities: ['pedidos', 'catalogo'],
    // gastronomia = bandeja de Pedidos (sin mesas: eso es solo comida).
    sectorModuleKeys: ['gastronomia', 'inventario', 'proveedores'],
    defaults: {
      acceptsPublicRequests: false, offersDelivery: false,
      offersPickup: true, offersDineIn: false,
    },
    // Comercio: recoger o envío; nunca «comer dentro».
    fulfillmentOptions: ['recoger', 'domicilio'],
    startTab: 'productos',
  },
  citas: {
    group: 'citas', label: 'Servicios, salud y belleza',
    primaryCapability: 'citas', primaryActionLabel: 'Agendar cita',
    capabilities: ['citas'],
    sectorModuleKeys: ['agenda'],
    defaults: {
      acceptsPublicRequests: false, offersDelivery: false,
      offersPickup: false, offersDineIn: false,
    },
    fulfillmentOptions: [],
    startTab: 'agenda',
  },
  alojamiento: {
    group: 'alojamiento', label: 'Alojamiento',
    primaryCapability: 'reservaciones', primaryActionLabel: 'Reservar',
    capabilities: ['reservaciones'],
    sectorModuleKeys: ['alojamiento'],
    defaults: {
      acceptsPublicRequests: false, offersDelivery: false,
      offersPickup: false, offersDineIn: false,
    },
    fulfillmentOptions: [],
    startTab: 'alojamiento',
  },
  entretenimiento: {
    group: 'entretenimiento', label: 'Entretenimiento y eventos',
    primaryCapability: 'boletos', primaryActionLabel: 'Comprar boletos',
    capabilities: ['boletos'],
    sectorModuleKeys: ['eventos'],
    defaults: {
      acceptsPublicRequests: false, offersDelivery: false,
      offersPickup: false, offersDineIn: false,
    },
    fulfillmentOptions: [],
    startTab: 'eventos',
  },
  otro: {
    group: 'otro', label: 'Otro giro',
    primaryCapability: 'catalogo', primaryActionLabel: 'Ver catálogo',
    capabilities: ['catalogo'],
    sectorModuleKeys: [],
    defaults: {
      acceptsPublicRequests: false, offersDelivery: false,
      offersPickup: false, offersDineIn: false,
    },
    fulfillmentOptions: [],
    startTab: 'productos',
  },
};

/** Grupo del giro guardado (acepta claves y nombres con acentos). */
export const sectorGroupOf = (sector: string): SectorGroup =>
  GROUP_BY_SECTOR[normalizeSector(sector ?? '')] ?? 'otro';

/** Perfil completo del giro: capacidades y valores de nacimiento. */
export const sectorProfile = (sector: string): SectorProfile =>
  PROFILES[sectorGroupOf(sector)];

export const isFoodGroup = (sector: string): boolean =>
  sectorGroupOf(sector) === 'comida';
export const isCommerceGroup = (sector: string): boolean =>
  sectorGroupOf(sector) === 'comercio';
/** Giros cuya acción principal es agendar citas. */
export const isAppointmentGroup = (sector: string): boolean =>
  sectorGroupOf(sector) === 'citas';
export const isLodgingGroup = (sector: string): boolean =>
  sectorGroupOf(sector) === 'alojamiento';
export const isEventGroup = (sector: string): boolean =>
  sectorGroupOf(sector) === 'entretenimiento';
/** Giros que nacen aceptando pedidos/catálogo (comida y comercio). */
export const isOrderGroup = (sector: string): boolean =>
  sectorProfile(sector).capabilities.includes('pedidos');

/** Normaliza la lista de capacidades extra guardada (sin inventar). */
export function normalizeExtraCapabilities(
  value: unknown,
): Capability[] {
  const list = Array.isArray(value) ? value : [];
  const valid: Capability[] = [
    'pedidos', 'citas', 'reservaciones', 'boletos', 'catalogo',
  ];
  return valid.filter((cap) => list.includes(cap));
}

export interface CapabilityContext {
  sector: string;
  /** Capacidades extra activadas conscientemente (negocio mixto). */
  extraCapabilities?: readonly string[] | null;
  /** Módulos especializados activados (agenda/alojamiento/eventos). */
  agendaEnabled?: boolean;
  lodgingEnabled?: boolean;
  eventsEnabled?: boolean;
}

/**
 * Capacidades efectivas de una tienda: las de su giro, más las extra que
 * el dueño activó conscientemente (lista guardada o módulo encendido).
 * Una bandera vieja de pedidos encendida en un consultorio NO crea la
 * capacidad: sin activación explícita no se muestra ni se acepta.
 */
export function effectiveCapabilities(
  ctx: CapabilityContext,
): Capability[] {
  const caps = new Set<Capability>(sectorProfile(ctx.sector).capabilities);
  for (const cap of normalizeExtraCapabilities(ctx.extraCapabilities)) {
    caps.add(cap);
  }
  if (ctx.agendaEnabled) caps.add('citas');
  if (ctx.lodgingEnabled) caps.add('reservaciones');
  if (ctx.eventsEnabled) caps.add('boletos');
  return [...caps];
}

export const hasCapability = (
  ctx: CapabilityContext, capability: Capability,
): boolean => effectiveCapabilities(ctx).includes(capability);

/**
 * Formas de entrega mostrables: las del giro (o recoger/envío si activó
 * pedidos como mixto), intersectadas con lo que el dueño encendió.
 * «Comer dentro» solo existe en comida, aunque la bandera vieja diga sí.
 */
export function visibleFulfillments(ctx: CapabilityContext & {
  offersDelivery?: boolean;
  offersPickup?: boolean;
  offersDineIn?: boolean;
}): ('domicilio' | 'recoger' | 'comer_dentro')[] {
  if (!hasCapability(ctx, 'pedidos')) return [];
  const profile = sectorProfile(ctx.sector);
  const allowed = profile.fulfillmentOptions.length > 0
    ? profile.fulfillmentOptions
    : (['recoger', 'domicilio'] as const);
  const on = {
    domicilio: ctx.offersDelivery === true,
    recoger: ctx.offersPickup === true,
    comer_dentro: ctx.offersDineIn === true,
  };
  return allowed.filter((f) => on[f]);
}

// ------------------------------------------------------------- panel ----

/** Pestañas especializadas: solo se ven si el giro o un extra las pide. */
const SPECIALTY_TABS: Record<string, Capability | 'mesas'> = {
  gastronomia: 'pedidos',
  mesas: 'mesas',
  recetas: 'mesas', // recetas: solo comida, como mesas
  agenda: 'citas',
  alojamiento: 'reservaciones',
  eventos: 'boletos',
  productos: 'catalogo',
  inventario: 'catalogo',
};

/**
 * ¿Esta pestaña del panel es relevante para el giro? El núcleo
 * empresarial (resumen, ventas, clientes, caja, compras, gastos,
 * reportes, personal, planes, configuración…) siempre se ve; lo
 * especializado solo con su capacidad (de nacimiento o mixta activada).
 * Así un consultorio no ve Pedidos/Mesas/Alojamiento/Eventos y una
 * cafetería no ve Agenda salvo que la active como módulo extra.
 */
export function panelTabRelevant(
  tabId: string, ctx: CapabilityContext,
): boolean {
  const specialty = SPECIALTY_TABS[tabId];
  if (!specialty) return true;
  if (specialty === 'mesas') return isFoodGroup(ctx.sector);
  // Catálogo/inventario: comida, comercio y otro nacen con catálogo;
  // citas/alojamiento/eventos solo si activaron pedidos como mixtos
  // (sus servicios/unidades/boletos viven en su propio módulo).
  if (specialty === 'catalogo') {
    return hasCapability(ctx, 'catalogo')
      || hasCapability(ctx, 'pedidos');
  }
  return hasCapability(ctx, specialty);
}

/**
 * Barra inferior móvil según giro: resumen, acción principal del giro,
 * vender y caja. Un consultorio lleva Agenda ahí, no Pedidos.
 */
export function primaryPanelTabs(ctx: CapabilityContext): string[] {
  const profile = sectorProfile(ctx.sector);
  const specialtyTab = profile.group === 'citas' ? 'agenda'
    : profile.group === 'alojamiento' ? 'alojamiento'
      : profile.group === 'entretenimiento' ? 'eventos'
        : profile.group === 'otro' ? 'productos'
          : 'gastronomia';
  return ['dashboard', specialtyTab, 'ventas', 'caja']
    .filter((tab, i, all) => all.indexOf(tab) === i
      && panelTabRelevant(tab, ctx));
}
