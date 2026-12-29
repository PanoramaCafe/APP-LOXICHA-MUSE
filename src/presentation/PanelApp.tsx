import { useEffect, useMemo, useState } from 'react';
import type { DB, OperationStatus, Product, Sale, Tenant } from '../domain/types';
import { nowISO, uid } from '../domain/types';
import { MODULES, PLANS, moduleState } from '../domain/catalog';
import { LocalStorageRepository, accessibleTenants, membershipOf, scoped } from '../infrastructure/repository';
import { can, canManageMembership, effectivePermissions, PERMISSIONS, PROFILE_NAMES } from '../security/permissions';
import type { Permission } from '../security/permissions';
import { adjustInventory, audit, cancelSale, cashExpected, closeCash, createSale, openCash, salesReport } from '../application/services';
import { payOperation, refundOperation, transitionOperation, TRANSITIONS } from '../domain/operations';
import { INTEGRATIONS } from '../integrations/adapters';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  mapStorePanelToDb, selectPanelDataSource, toDbPermission,
  type PanelDataSource,
} from '../infrastructure/panelData';
import {
  adjustInventory as adjustInventoryRemote,
  cancelOperation as cancelOperationRemote,
  closeCashSession, confirmSale, createOperation, insertCashMovement,
  openCashSession, payOperationRemote, refundOperationRemote,
  replaceMemberPermissions, setModuleActivated, supabasePanelRepository,
  transitionOperation as transitionOperationRemote, updateMember,
  updateStore, upsertBranch, upsertCategory, upsertCustomer,
  upsertLoyaltyCard, upsertProduct, upsertSupplier,
  type StorePanelData,
} from '../infrastructure/supabaseRepository';
import './styles.css';
import { Icon } from './icons';

const repo = new LocalStorageRepository();
const money = (n: number, cur = 'MXN') => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;
const fmtDate = (iso: string) => new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });

interface Ctx {
  db: DB; userId: string; tenant: Tenant; branchId: string;
  mutate: (fn: (db: DB) => void) => boolean;
  notify: (msg: string) => void;
  canDo: (p: Permission) => boolean;
  source: PanelDataSource;
  /** Ejecuta una escritura real en Supabase y recarga; null en demo. */
  runRemote: ((fn: () => Promise<unknown>, successMsg: string) => Promise<boolean>) | null;
  raw: StorePanelData | null;
  /** Cambia de módulo (accesos rápidos del resumen); opcional en contextos parciales. */
  onNavigate?: (tab: PanelTabKey) => void;
}

export type PanelTabKey = 'dashboard' | 'productos' | 'inventario' | 'ventas' | 'gastronomia' | 'clientes' | 'lealtad' | 'proveedores' | 'caja' | 'reportes' | 'personal' | 'planes' | 'configuracion';

interface PanelAppProps {
  /** Pestaña inicial (p. ej. desde DashboardLayout del panel real). */
  initialTab?: PanelTabKey;
  /** true cuando va embebido en el panel real /panel/:slug: oculta selectores demo. */
  embedded?: boolean;
  storeName?: string;
  userRole?: 'owner' | 'admin' | 'staff';
  /** Tienda real (membresía verificada por la ruta). Sin esto: demo local. */
  storeId?: string;
  userId?: string;
  userEmail?: string;
  isPlatformAdmin?: boolean;
  /** /demo fuerza el adaptador local aunque haya sesión. */
  forceDemo?: boolean;
  hideNav?: boolean;
}

/**
 * Panel empresarial modular con dos fuentes excluyentes:
 * - Supabase real: configurado + sesión + membresía de tienda (ruta /panel).
 * - Demo local etiquetada: /demo o sin configuración/sesión/membresía.
 * Nunca se mezclan datos demo con datos reales. La autoridad de seguridad es
 * RLS + RPC en la base; ocultar botones aquí no es la medida de seguridad.
 */
export default function PanelApp({
  initialTab = 'dashboard', embedded = false, storeName, userRole,
  storeId, userId: remoteUserId, userEmail = '', isPlatformAdmin = false,
  forceDemo = false, hideNav = false,
}: PanelAppProps) {
  const source = selectPanelDataSource({
    supabaseConfigured: isSupabaseConfigured,
    hasSession: Boolean(remoteUserId),
    hasMembership: Boolean(storeId),
    forceDemo,
  });
  const isRemote = source === 'supabase';
  const [demoDb, setDemoDb] = useState<DB>(() => repo.load());
  const [raw, setRaw] = useState<StorePanelData | null>(null);
  const [loading, setLoading] = useState(isRemote);
  const [loadError, setLoadError] = useState('');
  const [demoUserId, setDemoUserId] = useState(userRole === 'staff' ? 'u-staff' : userRole === 'admin' ? 'u-admin' : 'u-owner');
  const [tenantId, setTenantId] = useState('tenant-panorama-demo');
  const [branchId, setBranchId] = useState('');
  const [tab, setTab] = useState<PanelTabKey>(initialTab);
  const [toast, setToast] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(''), 6000);
  };

  const reload = async () => {
    if (!isRemote || !storeId) return;
    try {
      const data = await supabasePanelRepository.loadStorePanel(storeId);
      setRaw(data);
      setLoadError('');
      setBranchId((current) =>
        data.branches.some((b) => b.id === current)
          ? current
          : (data.branches.find((b) => b.is_active)?.id ?? data.branches[0]?.id ?? ''));
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'No se pudieron cargar los datos de Supabase.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isRemote || !storeId) return;
    let cancelled = false;
    void (async () => {
      try {
        const data = await supabasePanelRepository.loadStorePanel(storeId);
        if (cancelled) return;
        setRaw(data);
        setLoadError('');
        setBranchId(data.branches.find((b) => b.is_active)?.id
          ?? data.branches[0]?.id ?? '');
      } catch (e) {
        if (!cancelled) {
          setLoadError(e instanceof Error ? e.message : 'No se pudieron cargar los datos de Supabase.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [isRemote, storeId]);

  const db = useMemo<DB | null>(() => {
    if (!isRemote) return demoDb;
    if (!raw || !remoteUserId) return null;
    return mapStorePanelToDb(raw, {
      userId: remoteUserId, userEmail, isPlatformAdmin,
    }, branchId || undefined);
  }, [isRemote, demoDb, raw, remoteUserId, userEmail, isPlatformAdmin, branchId]);

  const runRemote = async (
    fn: () => Promise<unknown>, successMsg: string,
  ): Promise<boolean> => {
    try {
      await fn();
      await reload();
      if (successMsg) notify(successMsg);
      return true;
    } catch (e) {
      notify(e instanceof Error ? e.message : 'La operación fue rechazada por la base de datos.');
      return false;
    }
  };

  if (isRemote && loading && !raw) {
    return <main className="wrap" aria-busy="true">
      <h1>{storeName ?? 'Tu establecimiento'}</h1>
      <p role="status"><span className="spinner" aria-hidden="true" /> Cargando datos reales desde Supabase…</p>
      <div className="skeleton" aria-hidden="true">
        <div className="skeleton-block" style={{ height: 120 }} />
        <div className="skeleton-block" style={{ height: 220 }} />
        <div className="skeleton-block" style={{ height: 160 }} />
      </div></main>;
  }
  if (isRemote && loadError && !raw) {
    return <main className="wrap"><h1>APP RESTAURANTE</h1>
      <section className="card"><h2>No se pudieron cargar los datos</h2>
        <div className="notice error" role="alert"><Icon name="alerta" /><span>{loadError}</span></div>
        <p className="muted">No se mostraron datos de demostración en su lugar: tus datos reales y la demo nunca se mezclan. Revisa tu conexión e inténtalo de nuevo.</p>
        <button className="primary" onClick={() => { setLoading(true); void reload(); }}>Reintentar</button>
      </section></main>;
  }
  if (!db) {
    return <main className="wrap"><h1>APP RESTAURANTE</h1><p>Sin datos para mostrar.</p></main>;
  }

  const userId = isRemote ? (remoteUserId as string) : demoUserId;
  const user = db.users.find((u) => u.id === userId) ?? db.users[0];
  const tenants = accessibleTenants(db, user);
  const tenant = isRemote
    ? tenants[0]
    : (tenants.find((t) => t.id === tenantId) ?? tenants[0]);
  const membership = tenant ? membershipOf(db, user.id, tenant.id) : null;
  const branch = tenant
    ? (db.branches.find((b) => b.id === branchId && b.tenantId === tenant.id)
      ?? db.branches.find((b) => b.tenantId === tenant.id && b.active)
      ?? db.branches.find((b) => b.tenantId === tenant.id))
    : undefined;

  const mutate = (fn: (draft: DB) => void): boolean => {
    if (isRemote) {
      // Salvaguarda: ninguna escritura local debe fingir guardar en Supabase.
      notify('Esta acción aún no está cableada a Supabase; no se guardó nada.');
      return false;
    }
    try {
      const draft = structuredClone(demoDb);
      fn(draft);
      repo.save(draft); setDemoDb(draft); return true;
    } catch (e) { notify(e instanceof Error ? e.message : 'Error inesperado.'); return false; }
  };
  const canDo = (p: Permission) => (tenant ? can(user, membership, p) : false);
  const moduleOn = (key: string) => !!db.tenantModules.find((m) => m.tenantId === tenant?.id && m.moduleKey === key && m.activated);

  if (!tenant) return <main className="wrap"><h1>APP RESTAURANTE</h1><p>Este usuario no tiene establecimientos asignados.</p></main>;
  if (!branch) return (
    <main className="wrap"><h1>{tenant.name}</h1>
      <section className="card"><h2>Sin sucursal activa</h2>
        <p>Este establecimiento aún no tiene sucursales en Supabase. Crea la primera desde Configuración.</p>
        <Settings ctx={{
          db, userId: user.id, tenant, branchId: '', mutate, notify, canDo,
          source, runRemote: isRemote ? runRemote : null, raw,
        }} resetDemo={() => undefined} />
      </section></main>
  );

  const ctx: Ctx = {
    db, userId: user.id, tenant, branchId: branch.id, mutate, notify, canDo,
    source, runRemote: isRemote ? runRemote : null, raw,
    onNavigate: hideNav ? undefined : (key) => { setTab(key); setMoreOpen(false); window.scrollTo({ top: 0 }); },
  };
  const nav: [PanelTabKey, string, string, Permission][] = [
    ['dashboard', 'Dashboard', 'dashboard', 'dashboard.ver'], ['productos', 'Productos', 'productos', 'productos.ver'],
    ['inventario', 'Inventario', 'inventario', 'inventario.ver'], ['ventas', 'Ventas / POS', 'ventas', 'ventas.ver'],
    ['gastronomia', 'Pedidos y cocina', 'gastronomia', 'operaciones.ver'], ['clientes', 'Clientes', 'clientes', 'clientes.ver'],
    ['lealtad', 'Lealtad / Sellos', 'clientes', 'clientes.ver'],
    ['proveedores', 'Proveedores', 'proveedores', 'proveedores.ver'], ['caja', 'Caja', 'caja', 'caja.ver'],
    ['reportes', 'Reportes', 'reportes', 'reportes.ver'], ['personal', 'Personal', 'personal', 'personal.ver'],
    ['planes', 'Planes y módulos', 'dashboard', 'planes.ver'], ['configuracion', 'Configuración', 'dashboard', 'dashboard.ver'],
  ];
  const visible = nav.filter(([key, , mod, perm]) =>
    key === 'configuracion' ? canDo(perm) : (moduleOn(mod) && canDo(perm)));
  const activeTab = visible.some(([k]) => k === tab) ? tab : (visible[0]?.[0] ?? 'configuracion');

  const primaryKeys: PanelTabKey[] = ['dashboard', 'ventas', 'gastronomia', 'caja'];
  const primaryNav = visible.filter(([k]) => primaryKeys.includes(k));
  const roleLabel = user.isSuperAdmin ? 'Admin de plataforma'
    : membership?.role === 'owner' ? 'Propietario'
    : membership?.role === 'admin' ? 'Administrador'
    : membership?.role === 'staff' ? 'Personal' : 'Sin membresía';
  const goTab = (key: PanelTabKey) => { setTab(key); setMoreOpen(false); window.scrollTo({ top: 0 }); };

  return (
    <div className="shell">
      <header className="topbar">
        <div className="topbar-main">
          <div className="topbar-brand">
            <span className="topbar-mark" aria-hidden="true">AR</span>
            <div>
              <div className="topbar-title">Hola, {tenant.name}</div>
              <div className="topbar-subtitle">
                {tenant.sector} · {tenant.municipality}, {tenant.state} · {roleLabel}
              </div>
            </div>
            <span className={`source-badge ${isRemote ? 'real' : 'demo'}`}>
              {isRemote ? 'Datos reales · Supabase' : 'Demostración · datos de ejemplo'}
            </span>
          </div>
          {!embedded && !isRemote && (
            <div className="top-controls">
              <label>Ver como (demo, sin cuenta real)
                <select value={user.id} onChange={(e) => setDemoUserId(e.target.value)}>
                  {db.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </label>
              <label>Establecimiento
                <select value={tenant.id} onChange={(e) => setTenantId(e.target.value)}>
                  {tenants.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </label>
            </div>
          )}
          {isRemote && db.branches.length > 1 && (
            <div className="top-controls">
              <label>Sucursal activa
                <select value={branch.id} onChange={(e) => setBranchId(e.target.value)}>
                  {db.branches.filter((b) => b.active).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </label>
              <button type="button" onClick={() => { setLoading(true); void reload(); }} disabled={loading}>
                {loading ? 'Actualizando…' : 'Actualizar datos'}
              </button>
            </div>
          )}
        </div>
        <p className="topbar-meta">
          {isRemote
            ? 'Estás trabajando con la información real de tu negocio. La seguridad la impone la base de datos (RLS + funciones protegidas).'
            : 'Modo demostración: todo se guarda solo en este navegador y son datos de ejemplo, no de tu negocio.'}
          {loadError && raw ? ` La última actualización falló: ${loadError}` : ''}
        </p>
      </header>
      {!hideNav && (
        <>
          <nav className="nav" aria-label="Módulos">
            {visible.map(([key, label]) => (
              <button key={key} type="button" className={activeTab === key ? 'active' : ''}
                aria-current={activeTab === key ? 'page' : undefined}
                onClick={() => goTab(key)}>
                <span className="nav-ico"><Icon name={key} size={18} /></span>{label}
              </button>
            ))}
          </nav>
          <nav className="bottom-nav" aria-label="Módulos principales">
            {primaryNav.map(([key, label]) => (
              <button key={key} type="button" className={activeTab === key ? 'active' : ''}
                aria-current={activeTab === key ? 'page' : undefined}
                onClick={() => goTab(key)}>
                <Icon name={key} size={22} />
                {key === 'dashboard' ? 'Resumen' : key === 'ventas' ? 'Vender' : key === 'gastronomia' ? 'Pedidos' : 'Caja'}
                <span className="sr-only">{label}</span>
              </button>
            ))}
            <button type="button"
              className={!primaryKeys.includes(activeTab) ? 'active' : ''}
              aria-haspopup="dialog" aria-expanded={moreOpen}
              onClick={() => setMoreOpen(true)}>
              <Icon name="mas" size={22} />Más
            </button>
          </nav>
          {moreOpen && (
            <div className="more-sheet" role="dialog" aria-modal="true" aria-label="Todos los módulos"
              onClick={() => setMoreOpen(false)}>
              <div className="more-panel" onClick={(e) => e.stopPropagation()}>
                <h2>Todos los módulos</h2>
                <p className="muted small">{tenant.name} · {isRemote ? 'Datos reales' : 'Demostración'}</p>
                <div className="more-grid">
                  {visible.map(([key, label]) => (
                    <button key={key} type="button" className={activeTab === key ? 'active' : ''}
                      aria-current={activeTab === key ? 'page' : undefined}
                      onClick={() => goTab(key)}>
                      <Icon name={key} size={20} />{label}
                    </button>
                  ))}
                </div>
                <button type="button" style={{ width: '100%', marginTop: 16 }} onClick={() => setMoreOpen(false)}>Cerrar</button>
              </div>
            </div>
          )}
        </>
      )}
      {toast && (
        <div className="toast" role="status">
          <Icon name="ok" size={20} />
          <span>{toast}</span>
          <button type="button" onClick={() => setToast('')} aria-label="Cerrar aviso">Cerrar</button>
        </div>
      )}
      <main className="wrap">
        {activeTab === 'dashboard' && <Guard ctx={ctx} module="dashboard" perm="dashboard.ver"><Dashboard ctx={ctx} /></Guard>}
        {activeTab === 'productos' && <Guard ctx={ctx} module="productos" perm="productos.ver"><Products ctx={ctx} /></Guard>}
        {activeTab === 'inventario' && <Guard ctx={ctx} module="inventario" perm="inventario.ver"><Inventory ctx={ctx} /></Guard>}
        {activeTab === 'ventas' && <Guard ctx={ctx} module="ventas" perm="ventas.ver"><Pos ctx={ctx} /></Guard>}
        {activeTab === 'gastronomia' && <Guard ctx={ctx} module="gastronomia" perm="operaciones.ver"><Gastro ctx={ctx} /></Guard>}
        {activeTab === 'clientes' && <Guard ctx={ctx} module="clientes" perm="clientes.ver"><People ctx={ctx} kind="customers" /></Guard>}
        {activeTab === 'lealtad' && <Guard ctx={ctx} module="clientes" perm="clientes.ver"><Loyalty ctx={ctx} /></Guard>}
        {activeTab === 'proveedores' && <Guard ctx={ctx} module="proveedores" perm="proveedores.ver"><People ctx={ctx} kind="suppliers" /></Guard>}
        {activeTab === 'caja' && <Guard ctx={ctx} module="caja" perm="caja.ver"><Cash ctx={ctx} /></Guard>}
        {activeTab === 'reportes' && <Guard ctx={ctx} module="reportes" perm="reportes.ver"><Reports ctx={ctx} /></Guard>}
        {activeTab === 'personal' && <Guard ctx={ctx} module="personal" perm="personal.ver"><Staff ctx={ctx} /></Guard>}
        {activeTab === 'planes' && <Guard ctx={ctx} module="dashboard" perm="planes.ver"><Plans ctx={ctx} /></Guard>}
        {activeTab === 'configuracion' && <Settings ctx={ctx} resetDemo={() => { setDemoDb(repo.resetDemo()); notify('Datos demo restablecidos.'); }} />}
      </main>
      <footer className="wrap muted small">Plataforma SaaS multisectorial en construcción por etapas. Sin cobros reales ni integraciones conectadas en este bloque.</footer>
    </div>
  );
}

function Guard({ ctx, module, perm, children }: { ctx: Ctx; module: string; perm: Permission; children: React.ReactNode }) {
  const on = ctx.db.tenantModules.find((m) => m.tenantId === ctx.tenant.id && m.moduleKey === module && m.activated);
  if (!on) return <section className="card"><h2>Módulo no activado</h2><p>Actívalo en Configuración → Módulos (si tu plan y permisos lo permiten).</p></section>;
  if (!ctx.canDo(perm)) return <section className="card"><h2>Sin permiso</h2><p>Tu rol/perfil no incluye <code>{perm}</code>. Denegación por defecto.</p></section>;
  return <>{children}</>;
}

function Dashboard({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const sales = scoped(db, user, tenant.id, db.sales).filter((s) => s.status === 'confirmada');
  const today = new Date().toDateString();
  const todaySales = sales.filter((s) => new Date(s.createdAt).toDateString() === today);
  const low = scoped(db, user, tenant.id, db.products).filter((p) => p.active && p.kind === 'producto' && p.stock <= p.minStock);
  const pendingOps = scoped(db, user, tenant.id, db.operations).filter((o) => ['solicitada', 'confirmada', 'en_ejecucion'].includes(o.status));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    const total = sales.filter((s) => new Date(s.createdAt).toDateString() === d.toDateString()).reduce((a, s) => a + s.total, 0);
    return { label: d.toLocaleDateString('es-MX', { weekday: 'short' }), total };
  });
  const max = Math.max(...days.map((d) => d.total), 1);
  const hasSales = sales.length > 0;
  return (
    <section>
      <h1>Hola, {tenant.name}</h1>
      <p className="page-intro">Así va tu negocio hoy. ¿Qué quieres hacer?</p>
      {ctx.onNavigate && (
        <div className="quick-grid" role="group" aria-label="Accesos rápidos">
          {([['ventas', 'Vender'], ['gastronomia', 'Pedidos'], ['productos', 'Productos'], ['caja', 'Caja']] as [PanelTabKey, string][]).map(([key, label]) => (
            <button key={key} type="button" className="quick-action" onClick={() => ctx.onNavigate?.(key)}>
              <span className="qa-ico"><Icon name={key} size={26} /></span>
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="grid">
        <div className="card kpi-card verde">
          <p className="kpi-label"><Icon name="ventas" size={18} /> Ventas de hoy</p>
          <p className="kpi">{money(todaySales.reduce((a, s) => a + s.total, 0), tenant.currency)}</p>
          <p className="muted small">{todaySales.length === 1 ? '1 venta registrada hoy' : `${todaySales.length} ventas registradas hoy`}</p>
        </div>
        <div className="card kpi-card">
          <p className="kpi-label"><Icon name="reportes" size={18} /> Ingresos brutos</p>
          <p className="kpi">{money(sales.reduce((a, s) => a + s.total, 0), tenant.currency)}</p>
          <p className="muted small">Total vendido histórico. Son ingresos, no utilidades.</p>
        </div>
        <div className="card kpi-card ambar">
          <p className="kpi-label"><Icon name="gastronomia" size={18} /> Pedidos en curso</p>
          <p className="kpi">{pendingOps.length}</p>
          <p className="muted small">{pendingOps.length > 0 ? 'Revísalos en Pedidos y cocina.' : 'No hay pedidos pendientes.'}</p>
        </div>
        <div className="card kpi-card ambar">
          <p className="kpi-label"><Icon name="inventario" size={18} /> Stock por acabarse</p>
          <p className="kpi">{low.length}</p>
          {low.length === 0
            ? <p className="muted small">Todo tu inventario está por encima del mínimo.</p>
            : low.slice(0, 4).map((x) => <p key={x.id} className="small"><span className="alert">{x.name}</span>: quedan {x.stock} {x.unit} (mínimo {x.minStock})</p>)}
          {low.length > 4 && <p className="muted small">y {low.length - 4} más en Inventario.</p>}
        </div>
      </div>
      <div className="card">
        <h3>Ventas de los últimos 7 días</h3>
        {hasSales ? (
          <div className="chart" role="img" aria-label={`Gráfica de ventas: ${days.map((d) => `${d.label} ${money(d.total, tenant.currency)}`).join(', ')}`}>
            {days.map((d, i) => (
              <div key={d.label + i} className="bar-wrap">
                <span className="bar-value">{d.total > 0 ? money(d.total, tenant.currency) : ''}</span>
                <div className={`bar${i === days.length - 1 ? ' today' : ''}`} style={{ height: `${Math.max(3, (d.total / max) * 72)}%` }} />
                <span className="bar-day">{i === days.length - 1 ? 'hoy' : d.label}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="ventas" size={36} /></span>
            <strong>Aún no hay ventas registradas</strong>
            <p>Cuando hagas tu primera venta en Ventas / POS, aquí verás cómo va tu semana.</p>
          </div>
        )}
      </div>
      <div className="card"><h3>Actividad reciente</h3>
        {scoped(db, user, tenant.id, db.audit).slice(0, 8).map((a) => <p key={a.id} className="small">{fmtDate(a.createdAt)} · {a.action} · {a.detail}</p>)}
        {db.audit.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="ok" size={32} /></span>
            <strong>Sin actividad todavía</strong>
            <p>Empieza agregando tus productos y haciendo tu primera venta; cada movimiento quedará registrado aquí.</p>
          </div>
        )}
      </div>
    </section>
  );
}

function Products({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products);
  const categories = scoped(db, user, tenant.id, db.categories);
  const [editing, setEditing] = useState<Product | null>(null);
  const canEdit = ctx.canDo('productos.editar');
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const data = {
      name: String(f.get('name')), description: String(f.get('description') ?? ''),
      categoryId: String(f.get('categoryId')), kind: String(f.get('kind')) as Product['kind'],
      sku: String(f.get('sku') ?? ''), price: Number(f.get('price')), cost: Number(f.get('cost') || 0),
      stock: Number(f.get('stock') || 0), minStock: Number(f.get('minStock') || 0),
      unit: String(f.get('unit') || 'pza'), variants: String(f.get('variants') ?? ''),
      available: f.get('available') === 'on',
    };
    if (!data.name || data.price < 0) return ctx.notify('Nombre y precio válido son obligatorios.');
    if (ctx.runRemote) {
      const run = ctx.runRemote;
      void run(async () => {
        const saved = await upsertProduct({
          ...(editing ? { id: editing.id } : {}),
          store_id: tenant.id, category_id: data.categoryId || null,
          name: data.name, description: data.description, kind: data.kind,
          sku: data.sku || null, price: data.price, cost: data.cost,
          min_stock: data.minStock, unit: data.unit,
          track_inventory: data.kind === 'producto',
          is_available: data.available, is_active: editing?.active ?? true,
        });
        const delta = data.stock - (editing?.stock ?? 0);
        if (data.kind === 'producto' && delta !== 0) {
          await adjustInventoryRemote({
            storeId: tenant.id, branchId: ctx.branchId, productId: saved.id,
            quantityDelta: delta,
            reason: editing ? 'Ajuste desde edición de producto' : 'Existencia inicial',
          });
        }
      }, 'Producto guardado en Supabase.').then((ok) => {
        if (ok) { setEditing(null); (e.target as HTMLFormElement).reset(); }
      });
      return;
    }
    const ok = ctx.mutate((d) => {
      if (editing) { Object.assign(d.products.find((p) => p.id === editing.id)!, data); audit(d, tenant.id, ctx.userId, 'producto.editar', data.name); }
      else { d.products.unshift({ id: uid(), tenantId: tenant.id, active: true, ...data }); audit(d, tenant.id, ctx.userId, 'producto.crear', data.name); }
    });
    if (ok) { setEditing(null); (e.target as HTMLFormElement).reset(); ctx.notify('Producto guardado.'); }
  };
  return (
    <section><h1>Productos y servicios</h1>
      {canEdit && (
        <form className="card form" onSubmit={submit} key={editing?.id ?? 'nuevo'}>
          <h3>{editing ? `Editar: ${editing.name}` : 'Nuevo producto o servicio'}</h3>
          <label>Nombre del producto o servicio<input name="name" required defaultValue={editing?.name} placeholder="Ej. Café americano, corte de cabello…" /></label>
          <label>Descripción<input name="description" defaultValue={editing?.description} /></label>
          <label>Categoría<select name="categoryId" defaultValue={editing?.categoryId}>{categories.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Tipo<select name="kind" defaultValue={editing?.kind ?? 'producto'}><option value="producto">Producto físico</option><option value="servicio">Servicio</option></select></label>
          <label>Código interno<input name="sku" defaultValue={editing?.sku} /></label>
          <label>Precio de venta<input name="price" type="number" min="0" step="0.01" inputMode="decimal" required defaultValue={editing?.price} /><span className="field-help">Lo que paga el cliente, en {tenant.currency}.</span></label>
          <label>Costo<input name="cost" type="number" min="0" step="0.01" defaultValue={editing?.cost ?? 0} /></label>
          <label>Existencias actuales<input name="stock" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={editing?.stock ?? 0} /></label>
          <label>Avisar cuando queden<input name="minStock" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={editing?.minStock ?? 0} /><span className="field-help">Stock mínimo: te avisaremos en el resumen cuando baje de esta cantidad.</span></label>
          <label>Unidad<input name="unit" defaultValue={editing?.unit ?? 'pza'} /></label>
          <label>Variantes (tallas/colores/presentación)<input name="variants" defaultValue={editing?.variants} /></label>
          <label className="check"><input name="available" type="checkbox" defaultChecked={editing?.available ?? true} /> Disponible para venta/menú</label>
          <div className="row"><button className="primary">{editing ? 'Guardar cambios' : 'Agregar'}</button>
          {editing && <button type="button" onClick={() => setEditing(null)}>Cancelar edición</button>}</div>
        </form>
      )}
      {canEdit && <CategoryForm ctx={ctx} />}
      <div className="card table-wrap"><table><thead><tr><th>Nombre</th><th>Tipo</th><th>Precio</th><th>Costo</th><th>Existencias</th><th>Disponible</th><th></th></tr></thead>
        <tbody>{products.map((p) => (
          <tr key={p.id} className={p.active ? '' : 'inactive'}>
            <td>{p.name}<br /><small className="muted">{p.sku} {p.variants}</small></td><td>{p.kind}</td>
            <td>{money(p.price, tenant.currency)}</td><td>{money(p.cost, tenant.currency)}</td>
            <td>{p.kind === 'producto' ? `${p.stock} ${p.unit}` : '—'}{p.kind === 'producto' && p.stock <= p.minStock && <span className="alert"> bajo</span>}</td>
            <td>{p.available ? 'Sí' : 'No'}</td>
            <td className="row">{canEdit && <><button onClick={() => setEditing(p)}>Editar</button>
              <button onClick={() => ctx.runRemote
                ? void ctx.runRemote(() => upsertProduct({ id: p.id, store_id: tenant.id, name: p.name, is_active: !p.active }), p.active ? 'Producto desactivado en Supabase.' : 'Producto activado en Supabase.')
                : ctx.mutate((d) => { const x = d.products.find((y) => y.id === p.id)!; x.active = !x.active; audit(d, tenant.id, ctx.userId, x.active ? 'producto.activar' : 'producto.desactivar', p.name); })}>{p.active ? 'Desactivar' : 'Activar'}</button></>}</td>
          </tr>))}</tbody></table><p className="table-hint">Desliza la tabla hacia los lados para ver todas las columnas.</p>
        {products.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="productos" size={36} /></span>
            <strong>Aún no hay productos</strong>
            <p>Agrega el primero con el formulario de arriba: nombre, precio y existencias. Después aparecerá en el punto de venta y en el menú.</p>
          </div>
        )}</div>
    </section>
  );
}

function CategoryForm({ ctx }: { ctx: Ctx }) {
  return (
    <form className="card form inline" onSubmit={(e) => {
      e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name'));
      if (ctx.runRemote) {
        void ctx.runRemote(() => upsertCategory({ store_id: ctx.tenant.id, name }), 'Categoría creada en Supabase.')
          .then((ok) => { if (ok) (e.target as HTMLFormElement).reset(); });
        return;
      }
      if (ctx.mutate((d) => { d.categories.unshift({ id: uid(), tenantId: ctx.tenant.id, name, active: true }); })) {
        (e.target as HTMLFormElement).reset(); ctx.notify('Categoría creada.');
      }
    }}>
      <label>Nueva categoría<input name="name" required /></label><button className="primary">Crear categoría</button>
    </form>
  );
}

function Inventory({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products).filter((p) => p.kind === 'producto');
  const movements = scoped(db, user, tenant.id, db.movements);
  return (
    <section><h1>Inventario</h1>
      {ctx.canDo('inventario.ajustar') && (
        <form className="card form" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          const type = String(f.get('type')) as 'entrada' | 'salida' | 'ajuste' | 'transferencia';
          const qty = Math.abs(Number(f.get('quantity')));
          const delta = type === 'salida' ? -qty : qty;
          if (ctx.runRemote) {
            void ctx.runRemote(() => adjustInventoryRemote({
              storeId: tenant.id, branchId: ctx.branchId,
              productId: String(f.get('productId')), quantityDelta: delta,
              reason: `${type}: ${String(f.get('reason') || type)}`,
            }), 'Movimiento registrado en Supabase (RPC adjust_inventory).')
              .then((ok) => { if (ok) (e.target as HTMLFormElement).reset(); });
            return;
          }
          if (ctx.mutate((d) => adjustInventory(d, tenant.id, String(f.get('productId')), delta, type, String(f.get('reason') || type), ctx.userId))) {
            (e.target as HTMLFormElement).reset(); ctx.notify('Movimiento registrado.');
          }
        }}>
          <h3>Registrar movimiento</h3>
          <label>Producto<select name="productId">{products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.stock} {p.unit})</option>)}</select></label>
          <label>Tipo<select name="type"><option value="entrada">Entrada / compra</option><option value="salida">Salida</option><option value="ajuste">Ajuste (+)</option><option value="transferencia">Transferencia entre sucursales (entrada)</option></select></label>
          <label>Cantidad<input name="quantity" type="number" min="0.01" step="0.01" required /></label>
          <label>Motivo<input name="reason" placeholder="Compra a proveedor, merma, conteo…" /></label>
          <button className="primary">Registrar</button>
        </form>
      )}
      <div className="card"><h3>Existencias y alertas</h3>
        {products.map((p) => <p key={p.id}>{p.name}: <strong>{p.stock} {p.unit}</strong> {p.stock <= p.minStock && <span className="alert">⚠ stock mínimo ({p.minStock})</span>}</p>)}
        {products.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="inventario" size={36} /></span>
            <strong>Sin productos con inventario</strong>
            <p>Agrega productos físicos en el módulo Productos y aquí controlarás sus existencias y movimientos.</p>
          </div>
        )}
      </div>
      <div className="card table-wrap"><h3>Movimientos trazables</h3><table><thead><tr><th>Fecha</th><th>Producto</th><th>Tipo</th><th>Cantidad</th><th>Existencia después</th><th>Motivo</th></tr></thead>
        <tbody>{movements.slice(0, 50).map((m) => <tr key={m.id}><td>{fmtDate(m.createdAt)}</td><td>{db.products.find((p) => p.id === m.productId)?.name ?? m.productId}</td><td>{m.type}</td><td>{m.quantity}</td><td>{m.stockAfter}</td><td>{m.reason}</td></tr>)}</tbody></table><p className="table-hint">Desliza la tabla hacia los lados para ver todas las columnas.</p>
        {movements.length === 0 && <p className="muted">Sin movimientos todavía.</p>}</div>
    </section>
  );
}

function Pos({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products).filter((p) => p.active && p.available);
  const customers = scoped(db, user, tenant.id, db.customers).filter((c) => c.active);
  const sales = scoped(db, user, tenant.id, db.sales);
  const [cart, setCart] = useState<{ productId: string; quantity: number }[]>([]);
  const [discount, setDiscount] = useState(0);
  const [method, setMethod] = useState<Sale['paymentMethod']>('efectivo');
  const [customerId, setCustomerId] = useState('');
  const [ticket, setTicket] = useState<Sale | null>(null);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const categories = scoped(db, user, tenant.id, db.categories).filter((c) => c.active);
  const visibleProducts = products.filter((x) =>
    (!categoryId || x.categoryId === categoryId)
    && x.name.toLocaleLowerCase('es-MX').includes(search.trim().toLocaleLowerCase('es-MX')));
  const items = cart.map((c) => { const p = products.find((x) => x.id === c.productId)!; return { productId: p.id, name: p.name, quantity: c.quantity, unitPrice: p.price }; });
  const subtotal = items.reduce((a, i) => a + i.quantity * i.unitPrice, 0);
  const total = Math.max(0, subtotal - discount) * (1 + tenant.taxRate);
  const add = (id: string) => setCart((c) => { const ex = c.find((x) => x.productId === id); return ex ? c.map((x) => x.productId === id ? { ...x, quantity: x.quantity + 1 } : x) : [...c, { productId: id, quantity: 1 }]; });
  const confirm = () => {
    if (ctx.runRemote) {
      const run = ctx.runRemote;
      const cartItems = items;
      void (async () => {
        let result: Awaited<ReturnType<typeof confirmSale>> | null = null;
        const ok = await run(async () => {
          result = await confirmSale({
            storeId: tenant.id, branchId: ctx.branchId,
            items: cartItems.map((i) => ({ product_id: i.productId, quantity: i.quantity })),
            discount, paymentMethod: method,
            idempotencyKey: uid(), customerId: customerId || undefined,
          });
        }, '');
        if (ok && result) {
          const r = result as Awaited<ReturnType<typeof confirmSale>>;
          setTicket({
            id: r.operation_id, tenantId: tenant.id, branchId: ctx.branchId,
            customerId: customerId || undefined, items: cartItems,
            subtotal, discount, tax: Math.max(0, r.total - (subtotal - discount)),
            total: r.total, paymentMethod: method, status: 'confirmada',
            userId: ctx.userId, createdAt: nowISO(), folio: r.folio,
          });
          setCart([]); setDiscount(0);
          ctx.notify(`Venta ${r.folio} confirmada en Supabase (RPC confirm_sale); inventario descontado por la base.`);
        }
      })();
      return;
    }
    let created: Sale | null = null;
    const ok = ctx.mutate((d) => { created = createSale(d, { tenantId: tenant.id, branchId: ctx.branchId, userId: ctx.userId, customerId: customerId || undefined, items, discount, paymentMethod: method, taxRate: tenant.taxRate }); });
    if (ok && created) { setTicket(created); setCart([]); setDiscount(0); ctx.notify(`Venta ${(created as Sale).folio} confirmada; inventario descontado.`); }
  };
  return (
    <section>
      <h1>Ventas / Punto de venta</h1>
      <p className="page-intro">Toca los productos para agregarlos al carrito, elige cómo paga el cliente y confirma la venta.</p>
      <div className="grid2">
        <div className="card">
          <div className="pos-search">
            <span className="search-ico"><Icon name="buscar" size={22} /></span>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar producto…" aria-label="Buscar producto" />
          </div>
          {categories.length > 1 && (
            <div className="category-chips" role="group" aria-label="Filtrar por categoría">
              <button type="button" className={categoryId === '' ? 'active' : ''} onClick={() => setCategoryId('')}>Todo</button>
              {categories.map((c) => (
                <button key={c.id} type="button" className={categoryId === c.id ? 'active' : ''}
                  onClick={() => setCategoryId(c.id)}>{c.name}</button>
              ))}
            </div>
          )}
          {visibleProducts.length > 0 ? (
            <div className="product-grid">{visibleProducts.map((x) => {
              const inCart = cart.find((c) => c.productId === x.id)?.quantity ?? 0;
              return (
                <button key={x.id} type="button" className="product-btn" onClick={() => add(x.id)}
                  disabled={!ctx.canDo('ventas.crear')}
                  aria-label={`Agregar ${x.name}, ${money(x.price, tenant.currency)}`}>
                  {inCart > 0 && <span className="p-in-cart" aria-label={`${inCart} en el carrito`}>{inCart}</span>}
                  <span className="p-visual" aria-hidden="true">{x.name.trim().charAt(0).toLocaleUpperCase('es-MX')}</span>
                  <span className="p-body">
                    <span className="p-name">{x.name}</span>
                    <span className={`p-stock${x.kind === 'producto' && x.stock <= x.minStock ? ' low' : ''}`}>
                      {x.kind === 'producto' ? (x.stock <= 0 ? 'Sin existencias' : `Quedan ${x.stock} ${x.unit}`) : 'Servicio'}
                    </span>
                    <span className="p-price">{money(x.price, tenant.currency)}</span>
                  </span>
                  <span className="p-add" aria-hidden="true">+</span>
                </button>
              );
            })}</div>
          ) : (
            <div className="empty-state">
              <span className="empty-ico"><Icon name="productos" size={36} /></span>
              <strong>{products.length === 0 ? 'Aún no hay productos para vender' : 'Ningún producto coincide'}</strong>
              <p>{products.length === 0
                ? 'Agrega tu primer producto en el módulo Productos y aparecerá aquí para venderlo.'
                : 'Prueba con otro nombre o elige la categoría "Todo".'}</p>
            </div>
          )}
        </div>
        <div className="card cart-card" id="pos-cart">
          <h3>Carrito {items.length > 0 && <span className="badge ok">{items.reduce((a, i) => a + i.quantity, 0)} artículos</span>}</h3>
          {items.map((i) => (
            <div key={i.productId} className="cart-item">
              <div className="ci-info">
                <div className="ci-name">{i.name}</div>
                <div className="ci-unit">{money(i.unitPrice, tenant.currency)} c/u</div>
              </div>
              <span className="qty-control">
                <button type="button" aria-label={`Quitar uno de ${i.name}`}
                  onClick={() => setCart((c) => c.map((x) => x.productId === i.productId ? { ...x, quantity: x.quantity - 1 } : x).filter((x) => x.quantity > 0))}>−</button>
                <span className="qty-value" aria-label={`Cantidad: ${i.quantity}`}>{i.quantity}</span>
                <button type="button" aria-label={`Agregar uno más de ${i.name}`} onClick={() => add(i.productId)}>+</button>
              </span>
              <span className="ci-total">{money(i.quantity * i.unitPrice, tenant.currency)}</span>
            </div>
          ))}
          {items.length === 0 && (
            <div className="empty-state">
              <span className="empty-ico"><Icon name="ventas" size={32} /></span>
              <strong>El carrito está vacío</strong>
              <p>Toca un producto de la lista para empezar la venta.</p>
            </div>
          )}
          <div className="form" style={{ marginTop: 16 }}>
            <label>Cliente (opcional)
              <select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">Público general</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <span className="field-help">Si eliges un cliente con tarjeta de sellos, la venta suma a su lealtad.</span>
            </label>
            <label>Descuento ({tenant.currency})
              <input type="number" min="0" step="0.01" inputMode="decimal" value={discount}
                onChange={(e) => setDiscount(Number(e.target.value))} />
            </label>
            <div className="field">
              <span>¿Cómo paga el cliente?</span>
              <div className="pay-methods" role="group" aria-label="Método de pago">
                {([['efectivo', 'Efectivo'], ['tarjeta', 'Tarjeta'], ['transferencia', 'Transferencia'], ['otro', 'Otro']] as [Sale['paymentMethod'], string][]).map(([value, label]) => (
                  <button key={value} type="button" className={method === value ? 'active' : ''}
                    aria-pressed={method === value} onClick={() => setMethod(value)}>
                    <Icon name={value} size={22} />{label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="cart-summary">
            <div className="row"><span>Subtotal</span><span>{money(subtotal, tenant.currency)}</span></div>
            {discount > 0 && <div className="row"><span>Descuento</span><span>−{money(discount, tenant.currency)}</span></div>}
            <div className="row"><span>Impuesto ({(tenant.taxRate * 100).toFixed(0)}%)</span><span>{money(Math.max(0, total - (subtotal - discount)), tenant.currency)}</span></div>
          </div>
          <div className="cart-total"><span>Total a cobrar</span><span className="amount">{money(total, tenant.currency)}</span></div>
          <button type="button" className="primary big" style={{ marginTop: 16 }}
            disabled={items.length === 0 || !ctx.canDo('ventas.crear')} onClick={confirm}>
            <Icon name="ok" size={22} /> Cobrar {items.length > 0 ? money(total, tenant.currency) : ''}
          </button>
          {!ctx.canDo('ventas.crear') && <p className="notice warn"><Icon name="alerta" size={18} /><span>Tu perfil no tiene permiso para registrar ventas.</span></p>}
        </div>
      </div>
      {items.length > 0 && (
        <button type="button" className="cart-bar"
          onClick={() => document.getElementById('pos-cart')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          aria-label={`Ver carrito, ${items.reduce((a, i) => a + i.quantity, 0)} artículos, total ${money(total, tenant.currency)}`}>
          <span>Ver carrito <span className="cb-count">{items.reduce((a, i) => a + i.quantity, 0)}</span></span>
          <span>{money(total, tenant.currency)}</span>
        </button>
      )}
      {ticket && (
        <div className="card ticket" id="ticket"><h3>Ticket {ticket.folio} — {tenant.name}</h3>
          <p className="small">{fmtDate(ticket.createdAt)} · Pago: {ticket.paymentMethod}</p>
          {ticket.items.map((i) => <div key={i.productId} className="row spread"><span>{i.name} × {i.quantity}</span><span>{money(i.quantity * i.unitPrice, tenant.currency)}</span></div>)}
          <p>Subtotal {money(ticket.subtotal, tenant.currency)} · Descuento {money(ticket.discount, tenant.currency)} · Impuesto {money(ticket.tax, tenant.currency)}</p>
          <p><strong>Total {money(ticket.total, tenant.currency)}</strong></p>
          <button onClick={() => window.print()}>Imprimir ticket (navegador)</button>
          <p className="muted small">Impresora térmica ESC/POS: adaptador no conectado (ver Configuración).</p>
        </div>
      )}
      <div className="card table-wrap"><h3>Historial de ventas</h3><table><thead><tr><th>Folio</th><th>Fecha</th><th>Total</th><th>Pago</th><th>Estado</th><th></th></tr></thead>
        <tbody>{sales.slice(0, 30).map((s) => <tr key={s.id}><td>{s.folio}</td><td>{fmtDate(s.createdAt)}</td><td>{money(s.total, tenant.currency)}</td><td>{s.paymentMethod}</td><td><span className={`badge ${s.status === 'confirmada' ? 'ok' : 'bad'}`}>{s.status === 'confirmada' ? 'Confirmada' : 'Cancelada'}</span></td>
          <td className="row"><button onClick={() => setTicket(s)}>Ticket</button>
          {s.status === 'confirmada' && ctx.canDo('ventas.cancelar') && <button className="danger" onClick={() => {
            if (!window.confirm(`¿Cancelar la venta ${s.folio} por ${money(s.total, tenant.currency)}? Se revertirá el inventario y el pago.`)) return;
            if (ctx.runRemote) {
              void ctx.runRemote(() => cancelOperationRemote(s.id, 'Cancelación desde POS'), `Venta ${s.folio} cancelada en Supabase; la base revirtió inventario, pago y caja.`);
            } else if (ctx.mutate((d) => { cancelSale(d, tenant.id, s.id, ctx.userId); })) {
              ctx.notify(`Venta ${s.folio} cancelada; inventario revertido.`);
            }
          }}>Cancelar venta</button>}</td></tr>)}</tbody></table><p className="table-hint">Desliza la tabla hacia los lados para ver todas las columnas.</p>
        {sales.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="ventas" size={32} /></span>
            <strong>Sin ventas todavía</strong>
            <p>Tu primera venta aparecerá aquí con su folio, total y método de pago.</p>
          </div>
        )}</div>
    </section>
  );
}

function Gastro({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products).filter((p) => p.active);
  const categories = scoped(db, user, tenant.id, db.categories);
  const ops = scoped(db, user, tenant.id, db.operations);
  // Las solicitudes nuevas (marketplace o internas) se atienden primero.
  const sortedOps = [...ops].sort((a, b) =>
    (a.status === 'solicitada' ? 0 : 1) - (b.status === 'solicitada' ? 0 : 1));
  const payMethodLabel: Record<string, string> = {
    efectivo: 'Efectivo en el negocio',
    tarjeta: 'Tarjeta en terminal del negocio',
    transferencia: 'Transferencia directa (verificar)',
  };
  const [cart, setCart] = useState<{ productId: string; quantity: number }[]>([]);
  const [channel, setChannel] = useState('mesa');
  const [table, setTable] = useState('Mesa 1');
  const [customer, setCustomer] = useState('');
  const [nowMs] = useState(() => Date.now());
  const add = (id: string) => setCart((c) => { const ex = c.find((x) => x.productId === id); return ex ? c.map((x) => x.productId === id ? { ...x, quantity: x.quantity + 1 } : x) : [...c, { productId: id, quantity: 1 }]; });
  const create = () => {
    const items = cart.map((c) => { const p = products.find((x) => x.id === c.productId)!; return { productId: p.id, name: p.name, quantity: c.quantity, unitPrice: p.price }; });
    if (ctx.runRemote) {
      const tableRow = ctx.raw?.restaurantTables.find(
        (t) => t.branch_id === ctx.branchId && t.name === table && t.is_active);
      void ctx.runRemote(() => createOperation({
        storeId: tenant.id, branchId: ctx.branchId, channel,
        customerName: customer || 'Cliente', tableId: tableRow?.id,
        userId: ctx.userId,
        items: items.map((i) => ({
          product_id: i.productId, product_name: i.name,
          quantity: i.quantity, unit_price: i.unitPrice,
        })),
      }), 'Pedido creado en Supabase (solicitado). Confírmalo para enviarlo a cocina.')
        .then((ok) => { if (ok) setCart([]); });
      return;
    }
    const ok = ctx.mutate((d) => {
      d.operations.unshift({ id: uid(), tenantId: tenant.id, branchId: ctx.branchId, type: 'pedido', channel,
        tableLabel: channel === 'mesa' ? table : 'Para llevar', customerName: customer || 'Cliente', items,
        total: items.reduce((a, i) => a + i.quantity * i.unitPrice, 0), status: 'solicitada', paymentStatus: 'pendiente',
        notes: '', history: [{ status: 'solicitada', at: nowISO(), userId: ctx.userId }], createdAt: nowISO(),
        folio: `P-${String(d.operations.filter((o) => o.tenantId === tenant.id).length + 1).padStart(4, '0')}` });
      audit(d, tenant.id, ctx.userId, 'pedido.crear', `${channel} ${channel === 'mesa' ? table : ''}`);
    });
    if (ok) { setCart([]); ctx.notify('Pedido creado (solicitado). Confírmalo para enviarlo a cocina.'); }
  };
  const act = (_opId: string, fn: (d: DB) => void, msg: string) => { if (ctx.mutate(fn)) ctx.notify(msg); };
  const actRemote = (opId: string, to: OperationStatus) => {
    if (!ctx.runRemote) return;
    void ctx.runRemote(
      () => to === 'cancelada'
        ? cancelOperationRemote(opId, 'Cancelación desde pedidos')
        : transitionOperationRemote(opId, to),
      to === 'cancelada'
        ? 'Operación cancelada en Supabase; efectos revertidos por la base.'
        : 'Estado actualizado en Supabase (RPC transition_operation).',
    );
  };
  const statusLabel: Record<string, string> = { solicitada: 'Nuevo', confirmada: 'Confirmado', en_ejecucion: 'En preparación', finalizada: 'Listo / entregado', rechazada: 'Rechazado', cancelada: 'Cancelado', vencida: 'Vencido' };
  const actionLabel: Record<string, string> = { confirmada: 'Confirmar pedido', en_ejecucion: 'Empezar preparación', finalizada: 'Marcar listo', rechazada: 'Rechazar', cancelada: 'Cancelar pedido', vencida: 'Marcar vencido' };
  const ago = (iso: string) => {
    const mins = Math.max(0, Math.round((nowMs - new Date(iso).getTime()) / 60000));
    if (mins < 1) return 'recién creado';
    if (mins < 60) return `hace ${mins} min`;
    const hrs = Math.floor(mins / 60);
    return hrs < 24 ? `hace ${hrs} h ${mins % 60} min` : fmtDate(iso);
  };
  return (
    <section><h1>Pedidos y cocina</h1>
      <p className="page-intro">Sigue cada pedido como en una app de delivery: nuevo, confirmado, en preparación y listo. El pago se controla por separado.</p>
      <div className="card"><h3>Menú digital (disponibilidad)</h3>
        {categories.map((cat) => (
          <div key={cat.id}><h4>{cat.name}</h4>
            {products.filter((p) => p.categoryId === cat.id).map((p) => (
              <div key={p.id} className="row spread"><span>{p.name} — {money(p.price, tenant.currency)} {p.available ? '' : '(no disponible)'}</span>
                <span className="row">
                  {ctx.canDo('productos.editar') && <button onClick={() => ctx.runRemote
                    ? void ctx.runRemote(() => upsertProduct({ id: p.id, store_id: tenant.id, name: p.name, is_available: !p.available }), 'Disponibilidad actualizada en Supabase.')
                    : ctx.mutate((d) => { const x = d.products.find((y) => y.id === p.id)!; x.available = !x.available; })}>{p.available ? 'Marcar no disponible' : 'Marcar disponible'}</button>}
                  <button disabled={!p.available || !ctx.canDo('operaciones.editar')} onClick={() => add(p.id)}>Agregar al pedido</button>
                </span></div>
            ))}</div>
        ))}
      </div>
      <div className="card form"><h3>Nuevo pedido</h3>
        <label>Canal<select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="mesa">Mesa / en establecimiento</option><option value="para_llevar">Para llevar</option><option value="mostrador">Mostrador</option></select></label>
        {channel === 'mesa' && <label>Mesa<select value={table} onChange={(e) => setTable(e.target.value)}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n}>Mesa {n}</option>)}</select></label>}
        <label>Cliente<input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Nombre (opcional)" /></label>
        {cart.map((c) => <p key={c.productId}>{products.find((p) => p.id === c.productId)?.name} × {c.quantity}</p>)}
        <button className="primary" disabled={cart.length === 0} onClick={create}>Crear pedido</button>
      </div>
      <div className="card"><h3>Comandas / cocina y pedidos</h3>
        {sortedOps.map((op) => (
          <article key={op.id} className="op">
            <div className="op-head"><strong>{op.folio} · {op.tableLabel} · {op.customerName}</strong><span className="kpi" style={{ fontSize: '1.15rem', margin: 0 }}>{money(op.total, tenant.currency)}</span></div>
            <p className="small">{op.items.map((i) => `${i.name} × ${i.quantity}`).join(' · ') || 'Sin artículos'}</p>
            {op.channel === 'marketplace' && (
              <p className="small">
                <span className="badge">Solicitud marketplace</span>{' '}
                {op.customerName}
                {op.customerPhone && (
                  <> · <a href={`tel:+52${op.customerPhone}`}>{op.customerPhone}</a></>
                )}
                {op.requestedPaymentMethod && (
                  <> · Pagará: <strong>{payMethodLabel[op.requestedPaymentMethod]}</strong></>
                )}
                <br />
                <span className="muted">
                  Sin cobro en la app: confirma o rechaza la solicitud; el
                  pago se registra aquí cuando cobres en el negocio.
                </span>
              </p>
            )}
            <p className="muted small">Pedido {ago(op.createdAt)} · {fmtDate(op.createdAt)}</p>
            <p className="row wrap" style={{ margin: '8px 0' }}>
              <span className={`status-pill ${op.status}`}>{statusLabel[op.status]}</span>
              <span className={`pay-pill ${op.paymentStatus}`}>{op.paymentStatus === 'pagada' ? 'Pagado' : op.paymentStatus === 'reembolsada' ? 'Reembolsado' : 'Pago pendiente'}</span>
            </p>
            <div className="row wrap">
              {TRANSITIONS[op.status].map((to) => (
                <button key={to} className={to === 'cancelada' || to === 'rechazada' ? 'danger' : ''} disabled={!ctx.canDo('operaciones.editar')} onClick={() => {
                  if ((to === 'cancelada' || to === 'rechazada') && !window.confirm(`¿${to === 'cancelada' ? 'Cancelar' : 'Rechazar'} el pedido ${op.folio}? Esta acción no se puede deshacer.`)) return;
                  if (ctx.runRemote) {
                    actRemote(op.id, to as OperationStatus);
                  } else {
                    act(op.id, (d) => {
                      const i = d.operations.findIndex((o) => o.id === op.id);
                      d.operations[i] = transitionOperation(d.operations[i], to as OperationStatus, ctx.userId);
                      audit(d, tenant.id, ctx.userId, 'operacion.transicion', `${op.folio}: ${op.status} → ${to}`);
                    }, `${op.folio}: ${statusLabel[to]}`);
                  }
                }}>{actionLabel[to] ?? statusLabel[to]}</button>
              ))}
              {op.paymentStatus === 'pendiente' && ['confirmada', 'en_ejecucion', 'finalizada'].includes(op.status) && (
                <button className="primary" disabled={!ctx.canDo('operaciones.editar')} onClick={() => ctx.runRemote
                  ? void ctx.runRemote(() => payOperationRemote({
                      storeId: tenant.id, operationId: op.id, amount: op.total,
                      userId: ctx.userId,
                      // Método que eligió el cliente, preseleccionado.
                      method: op.requestedPaymentMethod ?? 'efectivo',
                    }), `${op.folio} marcado pagado en Supabase.`)
                  : act(op.id, (d) => {
                  const i = d.operations.findIndex((o) => o.id === op.id);
                  d.operations[i] = payOperation(d.operations[i], ctx.userId);
                  audit(d, tenant.id, ctx.userId, 'operacion.pago', op.folio);
                }, `${op.folio} marcado pagado.`)}>Registrar pago{op.requestedPaymentMethod ? ` (${payMethodLabel[op.requestedPaymentMethod]})` : ''}</button>
              )}
              {op.paymentStatus === 'pagada' && (
                <button disabled={!ctx.canDo('operaciones.editar')} onClick={() => ctx.runRemote
                  ? void ctx.runRemote(() => refundOperationRemote(op.id), `${op.folio} marcado reembolsado en Supabase.`)
                  : act(op.id, (d) => {
                  const i = d.operations.findIndex((o) => o.id === op.id);
                  d.operations[i] = refundOperation(d.operations[i], ctx.userId);
                }, `${op.folio} reembolsado.`)}>Reembolsar</button>
              )}
            </div>
            <p className="muted small">Historial: {op.history.map((h) => `${h.status} ${fmtDate(h.at)}`).join(' → ')}</p>
          </article>
        ))}
        {ops.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="gastronomia" size={36} /></span>
            <strong>Sin pedidos en curso</strong>
            <p>Crea un pedido desde el menú de arriba: elige los platillos, la mesa o para llevar, y confírmalo para enviarlo a cocina.</p>
          </div>
        )}
      </div>
    </section>
  );
}

function People({ ctx, kind }: { ctx: Ctx; kind: 'customers' | 'suppliers' }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const isCustomers = kind === 'customers';
  const rows = isCustomers ? scoped(db, user, tenant.id, db.customers) : scoped(db, user, tenant.id, db.suppliers);
  const sales = scoped(db, user, tenant.id, db.sales);
  const canEdit = ctx.canDo(isCustomers ? 'clientes.editar' : 'proveedores.editar');
  return (
    <section><h1>{isCustomers ? 'Clientes' : 'Proveedores'}</h1>
      {canEdit && (
        <form className="card form" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          const paymentMethods = (['efectivo', 'tarjeta', 'transferencia'] as const)
            .filter((m) => f.get(`pay_${m}`) === 'on');
          if (f.get('acceptsPublicRequests') === 'on' && paymentMethods.length === 0) {
            ctx.notify('Elige al menos un método de pago para aceptar solicitudes en línea.');
            return;
          }
          if (ctx.runRemote) {
            void ctx.runRemote(() => isCustomers
              ? upsertCustomer({
                  store_id: tenant.id, name: String(f.get('name')),
                  phone: String(f.get('phone') ?? '') || null,
                  email: String(f.get('email') ?? '') || null,
                  notes: String(f.get('notes') ?? ''),
                  segment: String(f.get('segment') ?? 'general'),
                })
              : upsertSupplier({
                  store_id: tenant.id, name: String(f.get('name')),
                  contact_name: String(f.get('contact') ?? '') || null,
                  phone: String(f.get('phone') ?? '') || null,
                  email: String(f.get('email') ?? '') || null,
                  terms: String(f.get('terms') ?? ''),
                  products_summary: String(f.get('products') ?? ''),
                }), 'Registro guardado en Supabase.')
              .then((ok) => { if (ok) (e.target as HTMLFormElement).reset(); });
            return;
          }
          const ok = ctx.mutate((d) => {
            if (isCustomers) d.customers.unshift({ id: uid(), tenantId: tenant.id, name: String(f.get('name')), phone: String(f.get('phone') ?? ''), email: String(f.get('email') ?? ''), notes: String(f.get('notes') ?? ''), segment: String(f.get('segment') ?? 'general'), active: true });
            else d.suppliers.unshift({ id: uid(), tenantId: tenant.id, name: String(f.get('name')), contact: String(f.get('contact') ?? ''), phone: String(f.get('phone') ?? ''), email: String(f.get('email') ?? ''), terms: String(f.get('terms') ?? ''), products: String(f.get('products') ?? ''), active: true });
            audit(d, tenant.id, ctx.userId, isCustomers ? 'cliente.crear' : 'proveedor.crear', String(f.get('name')));
          });
          if (ok) { (e.target as HTMLFormElement).reset(); ctx.notify('Registro guardado.'); }
        }}>
          <h3>Nuevo registro</h3>
          <label>Nombre<input name="name" required /></label>
          {!isCustomers && <label>Contacto<input name="contact" /></label>}
          <label>Teléfono<input name="phone" /></label>
          <label>Correo<input name="email" type="email" /></label>
          {isCustomers ? <><label>Segmento<input name="segment" placeholder="frecuente, general…" /></label><label>Preferencias / notas<input name="notes" /></label></>
            : <><label>Productos suministrados<input name="products" /></label><label>Condiciones<input name="terms" placeholder="Contado, crédito 15 días…" /></label></>}
          <button className="primary">Guardar</button>
        </form>
      )}
      <div className="card">
        {rows.map((r) => (
          <div key={r.id} className="row spread">
            <span><strong>{r.name}</strong> <span className="muted small">{r.phone} {r.email}
              {isCustomers && ` · compras: ${sales.filter((s) => s.customerId === r.id && s.status === 'confirmada').length}`}
              {!isCustomers && 'products' in r && ` · ${(r as { products: string }).products} · ${(r as { terms: string }).terms}`}</span>
              {!r.active && ' (inactivo)'}</span>
            {canEdit && <button onClick={() => ctx.runRemote
              ? void ctx.runRemote(() => isCustomers
                  ? upsertCustomer({ id: r.id, store_id: tenant.id, name: r.name, is_active: !r.active })
                  : upsertSupplier({ id: r.id, store_id: tenant.id, name: r.name, is_active: !r.active }),
                  r.active ? 'Registro desactivado en Supabase.' : 'Registro activado en Supabase.')
              : ctx.mutate((d) => {
                  const list = (isCustomers ? d.customers : d.suppliers) as { id: string; active: boolean }[];
                  const x = list.find((y) => y.id === r.id)!; x.active = !x.active;
                })}>{r.active ? 'Desactivar' : 'Activar'}</button>}
          </div>
        ))}
        {rows.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name={isCustomers ? 'clientes' : 'proveedores'} size={36} /></span>
            <strong>{isCustomers ? 'Aún no hay clientes registrados' : 'Aún no hay proveedores registrados'}</strong>
            <p>{isCustomers
              ? 'Agrega a tu primer cliente para identificar sus compras y darle sellos de lealtad.'
              : 'Agrega a tu primer proveedor para tener a la mano sus datos y condiciones de compra.'}</p>
          </div>
        )}
      </div>
    </section>
  );
}

function Cash({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const sessions = scoped(db, user, tenant.id, db.cashSessions);
  const open = sessions.find((s) => s.status === 'abierta');
  const movs = open ? db.cashMovements.filter((m) => m.sessionId === open.id) : [];
  const canOperate = ctx.canDo('caja.operar');
  return (
    <section><h1>Caja</h1>
      {!open && canOperate && (
        <form className="card form" onSubmit={(e) => {
          e.preventDefault(); const amt = Number(new FormData(e.currentTarget).get('amount'));
          if (ctx.runRemote) {
            void ctx.runRemote(() => openCashSession({
              storeId: tenant.id, branchId: ctx.branchId,
              openedBy: ctx.userId, openingAmount: amt,
            }), 'Caja abierta en Supabase.');
            return;
          }
          if (ctx.mutate((d) => openCash(d, tenant.id, ctx.branchId, ctx.userId, amt))) ctx.notify('Caja abierta.');
        }}><h3>Apertura de caja</h3><p className="muted small">Cuenta el efectivo con el que empiezas el día. Al cerrar, compararemos contra lo esperado.</p><label>Fondo inicial<input name="amount" type="number" min="0" step="0.01" inputMode="decimal" required /></label>
          <button className="primary">Abrir caja</button></form>
      )}
      {!open && <p className="card muted">No hay caja abierta.{!canOperate && ' Tu perfil no incluye caja.operar.'}</p>}
      {open && (
        <div className="card"><h3>Caja abierta desde {fmtDate(open.openedAt)}</h3>
          <p>Fondo inicial {money(open.openingAmount, tenant.currency)} · Esperado ahora <strong>{money(cashExpected(db, open.id), tenant.currency)}</strong></p>
          {movs.map((m) => <p key={m.id} className="small">{fmtDate(m.createdAt)} · {m.type} · {money(m.amount, tenant.currency)} · {m.reason}</p>)}
          {canOperate && <>
            <form className="form inline" onSubmit={(e) => {
              e.preventDefault(); const f = new FormData(e.currentTarget);
              if (ctx.runRemote) {
                void ctx.runRemote(() => insertCashMovement({
                  storeId: tenant.id, sessionId: open.id,
                  type: String(f.get('type')) as 'entrada' | 'salida' | 'retiro',
                  amount: Number(f.get('amount')),
                  reason: String(f.get('reason') ?? ''), userId: ctx.userId,
                }), 'Movimiento de caja registrado en Supabase.')
                  .then((ok) => { if (ok) (e.target as HTMLFormElement).reset(); });
                return;
              }
              if (ctx.mutate((d) => { d.cashMovements.unshift({ id: uid(), tenantId: tenant.id, sessionId: open.id, type: String(f.get('type')) as 'entrada' | 'salida' | 'retiro', amount: Math.abs(Number(f.get('amount'))), reason: String(f.get('reason') ?? ''), userId: ctx.userId, createdAt: nowISO() }); audit(d, tenant.id, ctx.userId, 'caja.movimiento', String(f.get('type'))); })) { (e.target as HTMLFormElement).reset(); ctx.notify('Movimiento de caja registrado.'); }
            }}>
              <label>Tipo<select name="type"><option value="entrada">Entrada</option><option value="salida">Salida</option><option value="retiro">Retiro</option></select></label>
              <label>Monto<input name="amount" type="number" min="0.01" step="0.01" required /></label>
              <label>Motivo<input name="reason" /></label><button className="primary">Registrar</button>
            </form>
            <form className="form inline" onSubmit={(e) => {
              e.preventDefault(); const counted = Number(new FormData(e.currentTarget).get('counted'));
              if (!window.confirm(`¿Cerrar la caja con ${money(counted, tenant.currency)} contados? Se registrará la diferencia contra lo esperado.`)) return;
              if (ctx.runRemote) {
                void ctx.runRemote(() => closeCashSession(open.id, counted),
                  'Caja cerrada en Supabase (RPC close_cash_session); revisa la diferencia en el historial.');
                return;
              }
              if (ctx.mutate((d) => closeCash(d, tenant.id, open.id, ctx.userId, counted))) ctx.notify('Caja cerrada; revisa la diferencia en el historial.');
            }}><label>Efectivo contado al cierre<input name="counted" type="number" min="0" step="0.01" required /></label>
              <button className="primary">Cerrar caja (corte)</button></form>
          </>}
        </div>
      )}
      <div className="card table-wrap"><h3>Historial de cortes</h3><table><thead><tr><th>Apertura</th><th>Cierre</th><th>Esperado</th><th>Contado</th><th>Diferencia</th><th>Estado</th></tr></thead>
        <tbody>{sessions.map((s) => <tr key={s.id}><td>{fmtDate(s.openedAt)}</td><td>{s.closedAt ? fmtDate(s.closedAt) : '—'}</td>
          <td>{s.expectedAmount !== undefined ? money(s.expectedAmount, tenant.currency) : '—'}</td>
          <td>{s.countedAmount !== undefined ? money(s.countedAmount, tenant.currency) : '—'}</td>
          <td>{s.difference !== undefined ? money(s.difference, tenant.currency) : '—'}</td><td>{s.status}</td></tr>)}</tbody></table><p className="table-hint">Desliza la tabla hacia los lados para ver todas las columnas.</p></div>
    </section>
  );
}

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

function Reports({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const [from, setFrom] = useState(() => new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const report = useMemo(() => salesReport(db, tenant.id, `${from}T00:00:00`, `${to}T23:59:59`), [db, tenant.id, from, to]);
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products);
  const customers = scoped(db, user, tenant.id, db.customers);
  const csv = () => {
    const lines = ['folio,fecha,total,pago,estado', ...scoped(db, user, tenant.id, db.sales)
      .filter((s) => s.createdAt >= `${from}T00:00:00` && s.createdAt <= `${to}T23:59:59`)
      .map((s) => [s.folio, s.createdAt, s.total, s.paymentMethod, s.status].join(','))];
    download(`ventas-${tenant.id}-${from}-a-${to}.csv`, lines.join('\n'), 'text/csv');
  };
  return (
    <section><h1>Reportes</h1>
      <div className="card form inline">
        <label>Desde<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>Hasta<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <button onClick={csv}>Exportar ventas CSV</button>
        <button onClick={() => download(`reporte-${from}-a-${to}.json`, JSON.stringify(report, null, 2), 'application/json')}>Exportar reporte JSON</button>
      </div>
      <div className="grid">
        <div className="card kpi-card verde"><p className="kpi-label"><Icon name="ventas" size={18} /> Ventas confirmadas</p><p className="kpi">{report.salesCount}</p><p className="muted">Canceladas: {report.cancelledCount}</p></div>
        <div className="card kpi-card"><p className="kpi-label"><Icon name="reportes" size={18} /> Ingresos brutos</p><p className="kpi">{money(report.grossIncome, tenant.currency)}</p><p className="muted">No son utilidades: no se restan costos ni gastos.</p></div>
        <div className="card kpi-card ambar"><p className="kpi-label"><Icon name="caja" size={18} /> Descuentos</p><p className="kpi">{money(report.discounts, tenant.currency)}</p><p className="muted">Impuesto incluido/cobrado: {money(report.tax, tenant.currency)}</p></div>
        <div className="card"><h3>Por método de pago</h3>{Object.entries(report.byPayment).map(([k, v]) => <p key={k}>{k}: {money(v, tenant.currency)}</p>)}</div>
      </div>
      <div className="card"><h3>Productos más vendidos (periodo)</h3>
        {report.topProducts.map((p) => <p key={p.name}>{p.name}: {p.quantity} · {money(p.amount, tenant.currency)}</p>)}
        {report.topProducts.length === 0 && <p className="muted">Sin ventas en el periodo.</p>}</div>
      <div className="card"><h3>Inventario y clientes (actual)</h3>
        <p>Productos activos: {products.filter((p) => p.active).length} · Con stock bajo: {products.filter((p) => p.kind === 'producto' && p.stock <= p.minStock).length} · Clientes registrados: {customers.length}</p></div>
    </section>
  );
}

function Staff({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const actor = db.users.find((u) => u.id === ctx.userId)!;
  const actorMembership = membershipOf(db, actor.id, tenant.id);
  const memberships = db.memberships.filter((m) => m.tenantId === tenant.id);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = memberships.find((m) => m.id === editingId);
  const canEdit = ctx.canDo('personal.editar');

  const saveMembership = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const role = String(f.get('role')) as 'owner' | 'admin' | 'staff';
    const profiles = f.getAll('profiles').map(String);
    const grants = String(f.get('grants') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const denies = String(f.get('denies') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const invalid = [...grants, ...denies].filter((p) => !(PERMISSIONS as readonly string[]).includes(p));
    if (invalid.length) return ctx.notify(`Permisos no reconocidos: ${invalid.join(', ')}`);
    if (editing) {
      const check = canManageMembership(actor, actorMembership, editing.userId, editing.role, role);
      if (!check.ok) return ctx.notify(check.reason ?? 'No permitido.');
      if (ctx.runRemote) {
        void ctx.runRemote(async () => {
          await updateMember({ memberId: editing.id, role, profiles });
          await replaceMemberPermissions({
            storeId: tenant.id, userId: editing.userId,
            grants: grants.map(toDbPermission),
            denies: denies.map(toDbPermission),
            createdBy: ctx.userId,
          });
        }, 'Membresía y permisos actualizados en Supabase (las guardas de la BD también validan).')
          .then((ok) => { if (ok) setEditingId(null); });
        return;
      }
      if (ctx.mutate((d) => { Object.assign(d.memberships.find((m) => m.id === editing.id)!, { role, profiles, grants, denies }); audit(d, tenant.id, ctx.userId, 'personal.editar', `${editing.userId} → ${role}`); })) {
        setEditingId(null); ctx.notify('Membresía actualizada.');
      }
    } else {
      const name = String(f.get('name')); const email = String(f.get('email'));
      const newId = uid();
      const check = canManageMembership(actor, actorMembership, newId, null, role);
      if (!check.ok) return ctx.notify(check.reason ?? 'No permitido.');
      if (ctx.mutate((d) => {
        d.users.push({ id: newId, name, email, isSuperAdmin: false, active: true });
        d.memberships.push({ id: uid(), userId: newId, tenantId: tenant.id, role, profiles, grants, denies, active: true });
        audit(d, tenant.id, ctx.userId, 'personal.invitar', `${name} (${role}) — invitación local demo, sin correo enviado`);
      })) { (e.target as HTMLFormElement).reset(); ctx.notify('Miembro agregado. Nota: en este staging no se envía correo de invitación (integración no conectada).'); }
    }
  };

  return (
    <section><h1>Personal y permisos</h1>
      <p className="muted">RBAC + ABAC: rol + perfiles combinables + permisos individuales; las denegaciones explícitas prevalecen. Nadie eleva sus propios privilegios; un admin no nombra admins ni modifica owners.</p>
      <div className="card">
        {memberships.map((m) => {
          const u = db.users.find((x) => x.id === m.userId);
          return (
            <div key={m.id} className="op">
              <div className="row spread"><strong>{u?.name} <span className="muted small">{u?.email}</span></strong><span>{m.role}{m.active ? '' : ' · inactivo'}</span></div>
              <p className="small">Perfiles: {m.profiles.join(', ') || '—'} · Extras: {m.grants.join(', ') || '—'} · Denegados: {m.denies.join(', ') || '—'}</p>
              <p className="muted small">Permisos efectivos: {[...effectivePermissions(m)].join(', ') || 'ninguno'}</p>
              {canEdit && <div className="row">
                <button onClick={() => setEditingId(editingId === m.id ? null : m.id)}>Editar</button>
                <button onClick={() => {
                  const check = canManageMembership(actor, actorMembership, m.userId, m.role, m.role);
                  if (!check.ok) return ctx.notify(check.reason ?? 'No permitido.');
                  if (ctx.runRemote) {
                    void ctx.runRemote(
                      () => updateMember({ memberId: m.id, isActive: !m.active }),
                      m.active ? 'Miembro desactivado en Supabase.' : 'Miembro activado en Supabase.',
                    );
                    return;
                  }
                  ctx.mutate((d) => { const x = d.memberships.find((y) => y.id === m.id)!; x.active = !x.active; audit(d, tenant.id, ctx.userId, x.active ? 'personal.activar' : 'personal.desactivar', u?.name ?? m.userId); });
                }}>{m.active ? 'Desactivar' : 'Activar'}</button>
              </div>}
            </div>
          );
        })}
      </div>
      {canEdit && ctx.source === 'supabase' && !editing && (
        <section className="card"><h3>Invitar miembros</h3>
          <p className="muted">La invitación real requiere que la persona cree su cuenta en Supabase Auth y un flujo de invitación por correo, aún no conectado. No se simula: por ahora edita rol, perfiles y permisos de los miembros existentes; la base impone las guardas anti-escalada.</p>
        </section>
      )}
      {canEdit && (ctx.source !== 'supabase' || editing) && (
        <form className="card form" onSubmit={saveMembership} key={editing?.id ?? 'nuevo'}>
          <h3>{editing ? 'Editar membresía' : 'Invitar / agregar miembro (local demo)'}</h3>
          {!editing && <><label>Nombre<input name="name" required /></label><label>Correo<input name="email" type="email" required /></label></>}
          <label>Rol<select name="role" defaultValue={editing?.role ?? 'staff'}><option value="staff">Staff</option><option value="admin">Admin</option><option value="owner">Owner</option></select></label>
          <fieldset><legend>Perfiles combinables</legend>
            {PROFILE_NAMES.map((p) => <label key={p} className="check"><input type="checkbox" name="profiles" value={p} defaultChecked={editing?.profiles.includes(p)} /> {p}</label>)}
          </fieldset>
          <label>Permisos individuales extra (separados por coma)<input name="grants" defaultValue={editing?.grants.join(', ')} placeholder="reportes.ver, caja.operar" /></label>
          <label>Denegaciones explícitas (prevalecen)<input name="denies" defaultValue={editing?.denies.join(', ')} placeholder="ventas.cancelar" /></label>
          <p className="muted small">Permisos válidos: {PERMISSIONS.join(', ')}</p>
          <div className="row"><button className="primary">{editing ? 'Guardar' : 'Agregar miembro'}</button>
          {editing && <button type="button" onClick={() => setEditingId(null)}>Cancelar</button>}</div>
        </form>
      )}
    </section>
  );
}

function Plans({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const plan = PLANS.find((p) => p.id === tenant.planId) ?? PLANS[0];
  const isOwner = ctx.canDo('modulos.editar');
  return (
    <section><h1>Planes y módulos SaaS</h1>
      <p className="muted">Catálogo de diseño. Precios de referencia; no hay cobros reales ni pasarela conectada. Se separan: módulo disponible / incluido en plan / contratado / activado / permiso del usuario.</p>
      <div className="grid">
        {PLANS.map((p) => (
          <div key={p.id} className={`card ${p.id === plan.id ? 'highlight' : ''}`}>
            <h3>{p.name} {p.id === plan.id && '(actual)'}</h3>
            <p className="kpi">{money(p.priceMonthly, 'MXN')}<small>/mes ref.</small></p>
            <p className="small">{p.limits}</p>
            <p className="small">Incluye: {p.includedModules.map((k) => MODULES.find((m) => m.key === k)?.name ?? k).join(', ')}</p>
            {p.id !== plan.id && ctx.source === 'supabase' && (
              <p className="muted small">Cambio de plan: acción comercial de plataforma (sin pasarela conectada); no se simula el cobro.</p>
            )}
            {p.id !== plan.id && ctx.source !== 'supabase' && <button disabled={!isOwner} onClick={() => {
              if (ctx.mutate((d) => { d.tenants.find((t) => t.id === tenant.id)!.planId = p.id; audit(d, tenant.id, ctx.userId, 'plan.cambiar', p.name); }))
                ctx.notify(`Plan cambiado a ${p.name} (sin cobro: pasarela no conectada). Revisa módulos en Configuración.`);
            }}>Cambiar a este plan</button>}
          </div>
        ))}
      </div>
      <div className="card table-wrap"><h3>Estado de módulos en {tenant.name}</h3>
        <table><thead><tr><th>Módulo</th><th>Sector</th><th>Estado</th></tr></thead><tbody>
          {MODULES.map((m) => {
            const tm = db.tenantModules.find((x) => x.tenantId === tenant.id && x.moduleKey === m.key);
            return <tr key={m.key}><td>{m.name}<br /><small className="muted">{m.description}</small></td><td>{m.sector}</td>
              <td>{moduleState(plan, m.key, !!tm?.contracted, !!tm?.activated)}</td></tr>;
          })}
        </tbody></table><p className="table-hint">Desliza la tabla hacia los lados para ver todas las columnas.</p></div>
    </section>
  );
}

function Settings({ ctx, resetDemo }: { ctx: Ctx; resetDemo: () => void }) {
  const { db, tenant } = ctx;
  const plan = PLANS.find((p) => p.id === tenant.planId) ?? PLANS[0];
  const branches = db.branches.filter((b) => b.tenantId === tenant.id);
  const canConfig = ctx.canDo('configuracion.editar');
  const canModules = ctx.canDo('modulos.editar');
  return (
    <section><h1>Configuración — {tenant.name}</h1>
      {canConfig ? (
        <form className="card form" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          const paymentMethods = (['efectivo', 'tarjeta', 'transferencia'] as const)
            .filter((m) => f.get(`pay_${m}`) === 'on');
          if (f.get('acceptsPublicRequests') === 'on' && paymentMethods.length === 0) {
            ctx.notify('Elige al menos un método de pago para aceptar solicitudes en línea.');
            return;
          }
          if (ctx.runRemote) {
            void ctx.runRemote(() => updateStore(tenant.id, {
              name: String(f.get('name')), sector: String(f.get('sector')),
              municipality: String(f.get('municipality')) || null,
              state: String(f.get('state')) || null,
              currency: String(f.get('currency')),
              timezone: String(f.get('timezone')),
              tax_rate: Number(f.get('taxRate')) / 100,
              schedule: String(f.get('schedule')) || null,
              phone: String(f.get('phone')) || null,
              public_description: String(f.get('publicDescription') ?? ''),
              locality: String(f.get('locality') ?? '') || null,
              is_public: f.get('isPublic') === 'on',
              is_open: f.get('isOpen') === 'on',
              accepts_public_requests: f.get('acceptsPublicRequests') === 'on',
              public_payment_methods: paymentMethods.length > 0
                ? [...paymentMethods] : ['efectivo'],
            }), 'Configuración guardada en Supabase solo para este establecimiento.');
            return;
          }
          if (ctx.mutate((d) => {
            Object.assign(d.tenants.find((t) => t.id === tenant.id)!, {
              name: String(f.get('name')), sector: String(f.get('sector')), municipality: String(f.get('municipality')),
              state: String(f.get('state')), currency: String(f.get('currency')), timezone: String(f.get('timezone')),
              taxRate: Number(f.get('taxRate')) / 100, schedule: String(f.get('schedule')), phone: String(f.get('phone')),
              publicDescription: String(f.get('publicDescription') ?? ''), locality: String(f.get('locality') ?? ''),
              isPublic: f.get('isPublic') === 'on', isOpen: f.get('isOpen') === 'on',
              acceptsPublicRequests: f.get('acceptsPublicRequests') === 'on',
              publicPaymentMethods: paymentMethods.length > 0
                ? [...paymentMethods] : ['efectivo'],
            });
            audit(d, tenant.id, ctx.userId, 'configuracion.editar', tenant.name);
          })) ctx.notify('Configuración guardada solo para este establecimiento.');
        }} key={tenant.id}>
          <h3>Datos del establecimiento</h3>
          <label>Nombre<input name="name" required defaultValue={tenant.name} /></label>
          <label>Giro / sector<input name="sector" defaultValue={tenant.sector} /></label>
          <label>Municipio<input name="municipality" defaultValue={tenant.municipality} /></label>
          <label>Estado<input name="state" defaultValue={tenant.state} /></label>
          <label>Moneda<input name="currency" defaultValue={tenant.currency} /></label>
          <label>Zona horaria<input name="timezone" defaultValue={tenant.timezone} /></label>
          <label>Impuesto sobre ventas (%)<input name="taxRate" type="number" min="0" max="100" step="0.01" defaultValue={tenant.taxRate * 100} /></label>
          <label>Horario<input name="schedule" defaultValue={tenant.schedule} /></label>
          <label>Teléfono<input name="phone" defaultValue={tenant.phone} /></label>
          <h3>Tienda pública (marketplace)</h3>
          <p className="muted small">Si activas la visibilidad, los clientes verán tu negocio, tu catálogo disponible y tus promociones vigentes en «Ver tiendas abiertas», sin necesidad de cuenta. Nunca se muestran costos, inventario, ventas ni clientes.</p>
          <label className="check"><input type="checkbox" name="isPublic" defaultChecked={!!tenant.isPublic} /> Mostrar mi tienda en el marketplace</label>
          <label className="check"><input type="checkbox" name="isOpen" defaultChecked={!!tenant.isOpen} /> Mi tienda está abierta ahora</label>
          <label>Descripción pública<textarea name="publicDescription" maxLength={280} rows={2} defaultValue={tenant.publicDescription ?? ''} placeholder="Ej. Café de especialidad y antojitos en el centro." /></label>
          <label>Localidad<input name="locality" defaultValue={tenant.locality ?? ''} placeholder="Ej. Centro" /></label>
          <h3>Solicitudes en línea (marketplace)</h3>
          <p className="muted small">Si las aceptas, los clientes arman su carrito desde tu tienda pública y la solicitud llega a Pedidos para que la confirmes o rechaces. En la app no se cobra nada: el cliente paga en tu negocio y tú registras el pago al cobrar. Para recibir solicitudes tu tienda también debe estar visible y abierta.</p>
          <label className="check"><input type="checkbox" name="acceptsPublicRequests" defaultChecked={!!tenant.acceptsPublicRequests} /> Aceptar solicitudes públicas desde el marketplace</label>
          <p className="muted small">Métodos de pago que aceptas para estas solicitudes:</p>
          <label className="check"><input type="checkbox" name="pay_efectivo" defaultChecked={(tenant.publicPaymentMethods ?? ['efectivo']).includes('efectivo')} /> Efectivo en el negocio</label>
          <label className="check"><input type="checkbox" name="pay_tarjeta" defaultChecked={(tenant.publicPaymentMethods ?? []).includes('tarjeta')} /> Tarjeta en la terminal de mi negocio</label>
          <label className="check"><input type="checkbox" name="pay_transferencia" defaultChecked={(tenant.publicPaymentMethods ?? []).includes('transferencia')} /> Transferencia directa a mi negocio (yo la verifico)</label>
          <button className="primary">Guardar</button>
        </form>
      ) : <p className="card muted">Sin permiso configuracion.editar.</p>}

      <div className="card"><h3>Sucursales</h3>
        {branches.map((b) => <p key={b.id}>{b.name} — {b.address} {b.active ? '' : '(inactiva)'}</p>)}
        {canConfig && <form className="form inline" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          if (ctx.runRemote) {
            void ctx.runRemote(() => upsertBranch({
              store_id: tenant.id, name: String(f.get('name')),
              address: String(f.get('address') ?? '') || null, is_active: true,
            }), 'Sucursal creada en Supabase.')
              .then((ok) => { if (ok) (e.target as HTMLFormElement).reset(); });
            return;
          }
          if (ctx.mutate((d) => { d.branches.push({ id: uid(), tenantId: tenant.id, name: String(f.get('name')), address: String(f.get('address') ?? ''), active: true }); audit(d, tenant.id, ctx.userId, 'sucursal.crear', String(f.get('name'))); })) {
            (e.target as HTMLFormElement).reset(); ctx.notify('Sucursal creada.');
          }
        }}><label>Nombre<input name="name" required /></label><label>Dirección<input name="address" /></label><button className="primary">Agregar sucursal</button></form>}
      </div>

      <div className="card"><h3>Módulos del establecimiento</h3>
        <p className="muted small">Contratado y activado son estados distintos; el permiso del usuario es otra capa. Solo el owner (modulos.editar) cambia esto.{ctx.source === 'supabase' ? ' En Supabase, contratar es acción comercial de plataforma; aquí solo activas/desactivas.' : ''}</p>
        {MODULES.map((m) => {
          const tm = db.tenantModules.find((x) => x.tenantId === tenant.id && x.moduleKey === m.key);
          const state = moduleState(plan, m.key, !!tm?.contracted, !!tm?.activated);
          return (
            <div key={m.key} className="row spread"><span>{m.name} <span className="badge">{state}</span></span>
              <span className="row">
                <label className="check"><input type="checkbox" disabled={!canModules || ctx.source === 'supabase'} checked={!!tm?.contracted} onChange={(e) => ctx.mutate((d) => {
                  let x = d.tenantModules.find((y) => y.tenantId === tenant.id && y.moduleKey === m.key);
                  if (!x) { x = { tenantId: tenant.id, moduleKey: m.key, contracted: false, activated: false }; d.tenantModules.push(x); }
                  x.contracted = e.target.checked; if (!e.target.checked && !plan.includedModules.includes(m.key)) x.activated = false;
                })} /> contratado</label>
                <label className="check"><input type="checkbox" disabled={!canModules} checked={!!tm?.activated} onChange={(e) => {
                  if (e.target.checked && !tm?.contracted && !plan.includedModules.includes(m.key))
                    return ctx.notify('Primero contrata el módulo o cambia a un plan que lo incluya.');
                  if (ctx.runRemote) {
                    void ctx.runRemote(
                      () => setModuleActivated(tenant.id, m.key, e.target.checked),
                      e.target.checked ? `Módulo ${m.name} activado en Supabase.` : `Módulo ${m.name} desactivado en Supabase.`,
                    );
                    return;
                  }
                  ctx.mutate((d) => {
                    let x = d.tenantModules.find((y) => y.tenantId === tenant.id && y.moduleKey === m.key);
                    if (!x) { x = { tenantId: tenant.id, moduleKey: m.key, contracted: false, activated: false }; d.tenantModules.push(x); }
                    x.activated = e.target.checked;
                    audit(d, tenant.id, ctx.userId, e.target.checked ? 'modulo.activar' : 'modulo.desactivar', m.key);
                  });
                }} /> activado</label>
              </span></div>
          );
        })}
      </div>

      <div className="card"><h3>Integraciones</h3>
        {INTEGRATIONS.map((i) => <p key={i.key}><strong>{i.name}</strong> — <span className="badge">{i.status.replace('_', ' ')}</span><br /><span className="muted small">Requiere: {i.requires}</span></p>)}
      </div>

      {ctx.source === 'demo' && <div className="card"><h3>Datos de demostración</h3>
        <p className="muted">Este staging usa un adaptador local (localStorage) con datos demo etiquetados. No son datos reales y se pueden restablecer o borrar del navegador.</p>
        <div className="row wrap"><button onClick={() => { if (window.confirm('¿Restablecer los datos de demostración? Se perderán los cambios hechos en la demo.')) resetDemo(); }}>Restablecer datos demo</button>
          <button className="danger" onClick={() => { if (window.confirm('¿Borrar los datos locales de la demostración de este navegador?')) { localStorage.removeItem('app-restaurante-staging-db-v1'); ctx.notify('Datos locales borrados; recarga la página para regenerar la demo.'); } }}>Borrar datos locales</button></div>
      </div>}

      <div className="card"><h3>Auditoría reciente</h3>
        {db.audit.filter((a) => a.tenantId === tenant.id).slice(0, 15).map((a) => <p key={a.id} className="small">{fmtDate(a.createdAt)} · {a.action} · {a.detail}</p>)}
        {db.audit.length === 0 && <p className="muted">{ctx.source === 'supabase' ? 'Sin auditoría visible (solo owner/admin la leen) o aún sin actividad.' : 'Sin actividad registrada.'}</p>}
      </div>
    </section>
  );
}

function Loyalty({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const customers = scoped(db, user, tenant.id, db.customers).filter((c) => c.active);
  const cards = scoped(db, user, tenant.id, db.loyaltyCards ?? []);
  const canEdit = ctx.canDo('clientes.editar');
  return (
    <section><h1>Lealtad / Sellos</h1>
      <p className="muted">{ctx.source === 'supabase'
        ? 'Tarjetas de sellos reales en Supabase (loyalty_cards). Las ventas POS también suman sellos por RPC cuando el cliente está identificado.'
        : 'Tarjetas de sellos locales de demostración.'}</p>
      {canEdit && (
        <form className="card form inline" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          const customerId = String(f.get('customerId'));
          if (cards.some((c) => c.customerId === customerId && c.active)) return ctx.notify('Ese cliente ya tiene tarjeta activa.');
          if (ctx.runRemote) {
            void ctx.runRemote(() => upsertLoyaltyCard({
              store_id: tenant.id, customer_id: customerId, stamps: 0,
              goal: Number(f.get('goal') || 10), rewards_redeemed: 0, is_active: true,
            }), 'Tarjeta creada en Supabase.');
            return;
          }
          if (ctx.mutate((d) => { d.loyaltyCards.unshift({ id: uid(), tenantId: tenant.id, customerId, stamps: 0, goal: Number(f.get('goal') || 10), rewardsRedeemed: 0, active: true }); audit(d, tenant.id, ctx.userId, 'lealtad.tarjeta_crear', customerId); }))
            ctx.notify('Tarjeta creada.');
        }}>
          <label>Cliente<select name="customerId">{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Sellos para recompensa<input name="goal" type="number" min="1" defaultValue="10" /></label>
          <button className="primary">Crear tarjeta</button>
        </form>
      )}
      <div className="card">
        {cards.map((card) => {
          const customer = customers.find((c) => c.id === card.customerId);
          const complete = card.stamps >= card.goal;
          return (
            <div key={card.id} className="row spread">
              <span><strong>{customer?.name ?? card.customerId}</strong> — {card.stamps} de {card.goal} sellos · recompensas canjeadas: {card.rewardsRedeemed}{complete ? ' · ¡tarjeta completa!' : ''}
                <span className="stamps" role="img" aria-label={`${card.stamps} de ${card.goal} sellos`}>
                  {Array.from({ length: card.goal }, (_, i) => (
                    <span key={i} className={`stamp${i < card.stamps ? ' filled' : ''}`}>{i < card.stamps ? '✓' : i + 1}</span>
                  ))}
                </span></span>
              {canEdit && <span className="row">
                <button disabled={complete} onClick={() => ctx.runRemote
                  ? void ctx.runRemote(() => upsertLoyaltyCard({
                      id: card.id, store_id: tenant.id, customer_id: card.customerId,
                      stamps: card.stamps + 1, goal: card.goal,
                      rewards_redeemed: card.rewardsRedeemed, is_active: true,
                    }), 'Sello agregado en Supabase.')
                  : ctx.mutate((d) => { const x = d.loyaltyCards.find((y) => y.id === card.id)!; x.stamps += 1; audit(d, tenant.id, ctx.userId, 'lealtad.sello', customer?.name ?? card.customerId); })}>Agregar sello</button>
                <button disabled={!complete} onClick={() => ctx.runRemote
                  ? void ctx.runRemote(() => upsertLoyaltyCard({
                      id: card.id, store_id: tenant.id, customer_id: card.customerId,
                      stamps: 0, goal: card.goal,
                      rewards_redeemed: card.rewardsRedeemed + 1, is_active: true,
                    }), 'Recompensa canjeada en Supabase; tarjeta reiniciada.')
                  : (ctx.mutate((d) => { const x = d.loyaltyCards.find((y) => y.id === card.id)!; x.stamps = 0; x.rewardsRedeemed += 1; audit(d, tenant.id, ctx.userId, 'lealtad.canje', customer?.name ?? card.customerId); }) && ctx.notify('Recompensa canjeada; tarjeta reiniciada.'))}>Canjear recompensa</button>
              </span>}
            </div>
          );
        })}
        {cards.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="lealtad" size={36} /></span>
            <strong>Sin tarjetas de sellos</strong>
            <p>{customers.length === 0
              ? 'Primero registra un cliente en el módulo Clientes y luego crea su tarjeta aquí.'
              : 'Crea la primera tarjeta eligiendo un cliente arriba; cada compra le sumará sellos.'}</p>
          </div>
        )}
      </div>
    </section>
  );
}
