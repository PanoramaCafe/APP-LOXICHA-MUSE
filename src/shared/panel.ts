// Contrato compartido del panel: lo único que los módulos del panel
// conocen del orquestador (PanelApp). Un módulo recibe PanelContext y
// nunca importa internos de otro módulo; ver docs/ARQUITECTURA_MODULAR.md.
import type { ComponentType } from 'react';
import type { DB, Tenant } from '../domain/types';
import type { Permission } from '../security/permissions';
import type { PanelDataSource } from '../infrastructure/panelData';
import type { StorePanelData } from '../infrastructure/supabaseRepository';

export type PanelTabKey =
  | 'dashboard' | 'productos' | 'inventario' | 'ventas' | 'gastronomia' | 'mesas' | 'agenda'
  | 'alojamiento' | 'eventos'
  | 'clientes' | 'lealtad' | 'proveedores' | 'compras' | 'gastos'
  | 'caja' | 'reportes'
  | 'personal' | 'planes' | 'configuracion';

export interface PanelContext {
  db: DB;
  userId: string;
  tenant: Tenant;
  branchId: string;
  /** Escritura en el adaptador local demo; en modo real avisa y no guarda. */
  mutate: (fn: (db: DB) => void) => boolean;
  notify: (msg: string) => void;
  canDo: (p: Permission) => boolean;
  source: PanelDataSource;
  /** Ejecuta una escritura real en Supabase y recarga; null en demo. */
  runRemote: ((fn: () => Promise<unknown>, successMsg: string) => Promise<boolean>) | null;
  /** Filas reales crudas (solo modo Supabase); null en demo. */
  raw: StorePanelData | null;
  /** Cambia de módulo (accesos rápidos del resumen); opcional. */
  onNavigate?: (tab: PanelTabKey) => void;
  /** Recarga silenciosa de datos reales (bandeja de pedidos); null en demo. */
  refreshRemote?: (() => Promise<void>) | null;
  /** Pedido a enfocar en la bandeja (desde la alarma): se resalta y se
   * desplaza hasta él para ver su detalle y botones de estado. */
  focusOperationId?: string | null;
}

/**
 * Definición de un módulo del panel en el registro central
 * (src/modules/registry.ts). Agregar o quitar un módulo del panel es
 * agregar o quitar una entrada ahí; el layout no se toca.
 */
export interface PanelModuleDef {
  /** Clave de pestaña/ruta interna del panel. */
  id: PanelTabKey;
  /** Nombre visible en la navegación. */
  label: string;
  /** Nombre corto para la barra inferior móvil. */
  shortLabel: string;
  /** Nombre según giro de la tienda (Menú/Catálogo); ver catalogLabels. */
  labelForSector?: (sector: string) => string;
  /** Icono (src/shared/icons.tsx). */
  icon: string;
  /**
   * Módulo SaaS que debe estar activado para el establecimiento
   * (domain/catalog + store_modules). null = siempre disponible
   * (configuración, para poder activar módulos).
   */
  moduleKey: string | null;
  /** Permiso de UI requerido para verlo (la BD impone el suyo con RLS). */
  permission: Permission;
  /** true si va en la barra inferior móvil principal. */
  primary?: boolean;
  /** true si en el layout real solo lo ven owner/admin. */
  ownerOnly?: boolean;
  component: ComponentType<{ ctx: PanelContext; resetDemo?: () => void }>;
}

export const money = (n: number, cur = 'MXN'): string =>
  `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;

/**
 * Precio corto para filas/chips compactos del panel: «$100», «$105.50».
 * Sin código de moneda ni centavos en cero para que el texto no se parta
 * en teléfono; el total a cobrar siempre se muestra con money() completo.
 */
export const moneyShort = (n: number): string =>
  `$${n.toLocaleString('es-MX', {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;

export const fmtDate = (iso: string): string =>
  new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });

/** Nombre visible de un módulo para el giro de la tienda. */
export const moduleLabel = (def: PanelModuleDef, sector: string): string =>
  def.labelForSector?.(sector) ?? def.label;
export const moduleShortLabel = (def: PanelModuleDef, sector: string): string =>
  def.labelForSector?.(sector) ?? def.shortLabel;
