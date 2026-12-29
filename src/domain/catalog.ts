// Catálogo de módulos y planes. La multisectorialidad se resuelve con capacidades/módulos
// activables por establecimiento, no con condicionales de giro dispersos en la UI.
import type { ModuleDef, Plan } from './types';

export const MODULES: ModuleDef[] = [
  { key: 'dashboard', name: 'Dashboard', description: 'Indicadores y actividad reciente', sector: 'nucleo' },
  { key: 'productos', name: 'Productos y servicios', description: 'Catálogo, categorías, precios y costos', sector: 'nucleo' },
  { key: 'inventario', name: 'Inventario', description: 'Existencias, movimientos y alertas', sector: 'nucleo' },
  { key: 'ventas', name: 'Ventas y POS', description: 'Punto de venta, tickets e historial', sector: 'nucleo' },
  { key: 'clientes', name: 'Clientes', description: 'Directorio e historial', sector: 'nucleo' },
  { key: 'proveedores', name: 'Proveedores', description: 'Directorio y condiciones', sector: 'nucleo' },
  { key: 'compras', name: 'Compras', description: 'Compras a proveedores, recepción, costos y saldos', sector: 'nucleo' },
  { key: 'gastos', name: 'Gastos', description: 'Gastos del negocio, categorías y recurrentes', sector: 'nucleo' },
  { key: 'caja', name: 'Caja', description: 'Apertura, cierre y cortes', sector: 'nucleo' },
  { key: 'reportes', name: 'Reportes', description: 'Ventas por periodo y exportaciones', sector: 'nucleo' },
  { key: 'personal', name: 'Personal y permisos', description: 'Membresías, perfiles y permisos', sector: 'nucleo' },
  { key: 'gastronomia', name: 'Gastronomía', description: 'Menú, pedidos, comandas/cocina y mesas', sector: 'gastronomia' },
  { key: 'agenda', name: 'Agenda y citas', description: 'Servicios, profesionales, horarios y citas (salud y belleza solo administrativo)', sector: 'servicios' },
  { key: 'alojamiento', name: 'Alojamiento', description: 'Habitaciones, cabañas, tarifas, reservaciones y ocupación', sector: 'alojamiento' },
  { key: 'eventos', name: 'Eventos y entretenimiento', description: 'Eventos, sesiones, boletos, cupo y control de acceso', sector: 'entretenimiento' },
];

export const PLANS: Plan[] = [
  { id: 'basico', name: 'Básico', priceMonthly: 149, includedModules: ['dashboard', 'productos', 'ventas', 'clientes', 'caja', 'compras', 'gastos'], limits: '1 sucursal · 3 usuarios · 200 productos' },
  { id: 'negocio', name: 'Negocio', priceMonthly: 349, includedModules: ['dashboard', 'productos', 'inventario', 'ventas', 'clientes', 'proveedores', 'compras', 'gastos', 'caja', 'reportes', 'personal', 'gastronomia', 'agenda', 'alojamiento', 'eventos'], limits: '3 sucursales · 15 usuarios · productos ilimitados' },
  { id: 'pro', name: 'Pro', priceMonthly: 699, includedModules: MODULES.map((m) => m.key), limits: 'Sucursales y usuarios según contrato' },
];
// Precios de referencia para diseño del catálogo; NO son cobros reales ni oferta comercial vigente.

export type ModuleState = 'no_disponible' | 'disponible' | 'incluido' | 'contratado' | 'activado';
export function moduleState(
  plan: Plan, moduleKey: string, contracted: boolean, activated: boolean,
): ModuleState {
  if (!MODULES.some((m) => m.key === moduleKey)) return 'no_disponible';
  if (activated) return 'activado';
  if (contracted) return 'contratado';
  if (plan.includedModules.includes(moduleKey)) return 'incluido';
  return 'disponible';
}
/** Un módulo es usable si está activado (contratado o incluido y encendido por el establecimiento). */
export const moduleUsable = (activated: boolean): boolean => activated;
