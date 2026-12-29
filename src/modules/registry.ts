// Registro central de módulos del panel.
//
// Para agregar un módulo nuevo al panel:
//   1. Crea src/modules/<modulo>/ con su componente, services.ts e index.ts
//      (ver docs/ARQUITECTURA_MODULAR.md).
//   2. Agrega UNA entrada a PANEL_MODULES con id, nombre, icono, módulo
//      SaaS requerido, permiso y componente.
// El layout (PanelApp/DashboardLayout) lee este registro: no hay que tocar
// navegación, guardas ni rutas internas para agregar o quitar un módulo.
// Quitar un módulo = quitar su entrada (y su carpeta cuando ya no se use).
//
// Ojo: esto es navegación/visibilidad en la UI. La seguridad real la
// imponen RLS + RPC en Supabase; ocultar un módulo no protege datos.
import type { PanelModuleDef } from '../shared/panel';
import { catalogLabel } from '../shared/catalogLabels';
import { DashboardPanel } from './resumen';
import { InventarioPanel, ProductosPanel } from './productos';
import { PosPanel } from './ventas';
import { MesasView, PedidosPanel } from './pedidos';
import { AgendaPanel } from './agenda';
import { AlojamientoPanel } from './alojamiento';
import { EventosPanel } from './eventos';
import { ClientesPanel, LealtadPanel } from './clientes';
import { ProveedoresPanel } from './proveedores';
import { ComprasPanel } from './compras';
import { GastosPanel } from './gastos';
import { CajaPanel } from './caja';
import { ReportesPanel } from './reportes';
import { PersonalPanel } from './personal';
import { ConfiguracionPanel, PlanesPanel } from './configuracion';

export const PANEL_MODULES: PanelModuleDef[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Resumen', icon: 'dashboard', moduleKey: 'dashboard', permission: 'dashboard.ver', primary: true, component: DashboardPanel },
  { id: 'productos', label: 'Menú / Catálogo', shortLabel: 'Menú', labelForSector: catalogLabel, icon: 'productos', moduleKey: 'productos', permission: 'productos.ver', component: ProductosPanel },
  { id: 'inventario', label: 'Inventario', shortLabel: 'Inventario', icon: 'inventario', moduleKey: 'inventario', permission: 'inventario.ver', component: InventarioPanel },
  { id: 'ventas', label: 'Ventas / POS', shortLabel: 'Vender', icon: 'ventas', moduleKey: 'ventas', permission: 'ventas.ver', primary: true, component: PosPanel },
  { id: 'gastronomia', label: 'Pedidos y cocina', shortLabel: 'Pedidos', icon: 'gastronomia', moduleKey: 'gastronomia', permission: 'operaciones.ver', primary: true, component: PedidosPanel },
  // Bloque D: mesas del salón (misma bandeja de pedidos, vista visual).
  { id: 'mesas', label: 'Mesas', shortLabel: 'Mesas', icon: 'mesas', moduleKey: 'gastronomia', permission: 'operaciones.ver', component: MesasView },
  // Bloque E: agenda y citas (servicios, salud y belleza administrativo).
  // No es primaria en barra inferior: no desplaza Pedidos/Caja de comida.
  { id: 'agenda', label: 'Agenda y citas', shortLabel: 'Agenda', icon: 'agenda', moduleKey: 'agenda', permission: 'agenda.ver', component: AgendaPanel },
  // Bloque F: alojamiento y eventos (reservaciones, boletos, acceso).
  // No primarias en barra inferior: no desplazan Pedidos/Caja de comida.
  { id: 'alojamiento', label: 'Alojamiento', shortLabel: 'Reservas', icon: 'alojamiento', moduleKey: 'alojamiento', permission: 'alojamiento.ver', component: AlojamientoPanel },
  { id: 'eventos', label: 'Eventos', shortLabel: 'Eventos', icon: 'eventos', moduleKey: 'eventos', permission: 'eventos.ver', component: EventosPanel },
  { id: 'clientes', label: 'Clientes', shortLabel: 'Clientes', icon: 'clientes', moduleKey: 'clientes', permission: 'clientes.ver', component: ClientesPanel },
  { id: 'lealtad', label: 'Lealtad / Sellos', shortLabel: 'Sellos', icon: 'lealtad', moduleKey: 'clientes', permission: 'clientes.ver', component: LealtadPanel },
  { id: 'proveedores', label: 'Proveedores', shortLabel: 'Proveedores', icon: 'proveedores', moduleKey: 'proveedores', permission: 'proveedores.ver', ownerOnly: true, component: ProveedoresPanel },
  // Bloque C: sin ownerOnly — un empleado con permiso (perfil inventario
  // o concesión) también registra compras; la BD impone el permiso real.
  { id: 'compras', label: 'Compras', shortLabel: 'Compras', icon: 'compras', moduleKey: 'compras', permission: 'compras.ver', component: ComprasPanel },
  { id: 'gastos', label: 'Gastos', shortLabel: 'Gastos', icon: 'gastos', moduleKey: 'gastos', permission: 'gastos.ver', component: GastosPanel },
  { id: 'caja', label: 'Caja', shortLabel: 'Caja', icon: 'caja', moduleKey: 'caja', permission: 'caja.ver', primary: true, component: CajaPanel },
  { id: 'reportes', label: 'Reportes', shortLabel: 'Reportes', icon: 'reportes', moduleKey: 'reportes', permission: 'reportes.ver', ownerOnly: true, component: ReportesPanel },
  { id: 'personal', label: 'Personal', shortLabel: 'Personal', icon: 'personal', moduleKey: 'personal', permission: 'personal.ver', ownerOnly: true, component: PersonalPanel },
  { id: 'planes', label: 'Planes y módulos', shortLabel: 'Planes', icon: 'planes', moduleKey: 'dashboard', permission: 'planes.ver', ownerOnly: true, component: PlanesPanel },
  // Configuración siempre accesible (moduleKey null): desde ahí se activan
  // los demás módulos. Su permiso de visibilidad es dashboard.ver, como
  // antes de la modularización; editar exige configuracion.editar dentro.
  { id: 'configuracion', label: 'Configuración', shortLabel: 'Ajustes', icon: 'configuracion', moduleKey: null, permission: 'dashboard.ver', ownerOnly: true, component: ConfiguracionPanel },
];

export const panelModuleById = (id: string): PanelModuleDef | undefined =>
  PANEL_MODULES.find((m) => m.id === id);
