// Orden visual de la barra lateral del panel real (ventas y pedidos
// primero, como en una app de delivery). Debe cubrir TODOS los módulos
// del registro (src/modules/registry.ts): si falta uno aquí, ese módulo
// queda inalcanzable en el panel real aunque exista (pasó con
// alojamiento/eventos). Hay prueba de regresión en
// tests/produccion.test.ts.
import type { PanelTabKey } from '../../shared/panel';

export const NAV_ORDER: PanelTabKey[] = [
  'dashboard', 'ventas', 'gastronomia', 'mesas', 'agenda', 'alojamiento',
  'eventos', 'productos', 'inventario', 'compras', 'gastos', 'clientes',
  'lealtad', 'proveedores', 'caja', 'reportes', 'personal', 'planes',
  'configuracion',
];
