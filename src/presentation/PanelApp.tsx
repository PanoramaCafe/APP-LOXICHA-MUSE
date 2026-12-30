// Orquestador del panel empresarial (delgado tras la modularización del
// Bloque B): carga la fuente de datos excluyente (Supabase real o demo
// local etiquetada), arma el PanelContext y renderiza el módulo activo
// desde el registro central (src/modules/registry.ts). Las pantallas viven
// en src/modules/<modulo>/; aquí no va lógica de ningún módulo.
// Ver docs/ARQUITECTURA_MODULAR.md.
import { useEffect, useMemo, useState } from 'react';
import type { DB } from '../domain/types';
import { LocalStorageRepository, accessibleTenants, membershipOf } from '../infrastructure/repository';
import { can } from '../security/permissions';
import type { Permission } from '../security/permissions';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  mapStorePanelToDb, selectPanelDataSource,
} from '../infrastructure/panelData';
import {
  supabasePanelRepository, type StorePanelData,
} from '../infrastructure/supabaseRepository';
import { PANEL_MODULES, panelModuleById } from '../modules/registry';
import { SubscriptionBanner } from '../modules/configuracion/SubscriptionBanner';
import { PedidosAlarm } from '../modules/pedidos/PedidosAlarm';
import { lazyScreen } from '../shared/lazy';

// Solo se descarga si el establecimiento aún no tiene sucursal.
const ConfiguracionPanel = lazyScreen(
  () => import('../modules/configuracion/ConfiguracionPanel')
    .then((m) => ({ default: m.ConfiguracionPanel })),
  'Cargando configuración…');
import { nowISO, uid } from '../domain/types';
import { moduleLabel, moduleShortLabel, type PanelContext, type PanelModuleDef, type PanelTabKey } from '../shared/panel';
import { Icon } from '../shared/icons';
import { friendlyError } from '../shared/friendlyError';
import {
  panelTabRelevant, primaryPanelTabs,
} from '../domain/sectorProfile';
import './styles.css';

export type { PanelTabKey };

const repo = new LocalStorageRepository();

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
  /** Pedido a enfocar en Pedidos y cocina (desde la alarma). */
  focusOperationId?: string | null;
  /** Navegación del layout que lo embebe (panel real): accesos del resumen. */
  onNavigateTab?: (tab: PanelTabKey) => void;
  /**
   * Pestaña controlada por el layout real. Antes el layout remontaba todo
   * el panel en cada cambio de pestaña (key con la pestaña), lo que
   * recargaba TODOS los datos del negocio en datos móviles. Ahora cambiar
   * de módulo no recarga datos; solo `reloadSignal` fuerza recarga.
   */
  activeTab?: PanelTabKey;
  /** Al aumentar, recarga los datos reales sin remontar (alarma). */
  reloadSignal?: number;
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
  forceDemo = false, hideNav = false, focusOperationId = null,
  onNavigateTab, activeTab: controlledTab, reloadSignal = 0,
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
  const [ownTab, setOwnTab] = useState<PanelTabKey>(initialTab);
  const tab = controlledTab ?? ownTab;
  const setTab = (next: PanelTabKey) => {
    setOwnTab(next);
    onNavigateTab?.(next);
  };
  const [toast, setToast] = useState('');
  const [moreOpen, setMoreOpen] = useState(false);
  const [demoFocusOperationId, setDemoFocusOperationId] =
    useState<string | null>(null);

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
      setLoadError(friendlyError(e, 'No se pudieron cargar los datos de tu negocio. Revisa tu conexión e inténtalo de nuevo.'));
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
          setLoadError(friendlyError(e, 'No se pudieron cargar los datos de tu negocio. Revisa tu conexión e inténtalo de nuevo.'));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [isRemote, storeId]);

  // Recarga pedida por el layout (p. ej. al abrir un pedido desde la
  // alarma) sin remontar el panel ni perder la pestaña actual.
  useEffect(() => {
    if (!reloadSignal || !isRemote || !storeId) return;
    // Señal externa del layout (alarma): sincronizar datos es el efecto.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadSignal]);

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
      notify(friendlyError(e, 'No se pudo guardar. Revisa tu conexión e inténtalo de nuevo; no se guardó nada a medias.'));
      return false;
    }
  };

  if (isRemote && loading && !raw) {
    return <main className="wrap" aria-busy="true">
      <h1>{storeName ?? 'Tu establecimiento'}</h1>
      <p role="status"><span className="spinner" aria-hidden="true" /> Cargando tu negocio…</p>
      <div className="skeleton" aria-hidden="true">
        <div className="skeleton-block" style={{ height: 72 }} />
        <div className="skeleton-block" style={{ height: 120 }} />
        <div className="skeleton-block" style={{ height: 96 }} />
      </div></main>;
  }
  if (isRemote && loadError && !raw) {
    return <main className="wrap"><h1>APP RESTAURANTE</h1>
      <section className="card"><h2>No se pudieron cargar los datos</h2>
        <div className="notice error" role="alert"><Icon name="alerta" /><span>{loadError}</span></div>
        <p className="muted">No se mostraron datos de ejemplo en su lugar. Revisa tu conexión e inténtalo de nuevo.</p>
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
      // Salvaguarda: ninguna escritura local debe fingir guardar.
      notify('Esta acción todavía no está disponible para tu negocio; no se guardó nada.');
      return false;
    }
    try {
      const draft = structuredClone(demoDb);
      fn(draft);
      repo.save(draft); setDemoDb(draft); return true;
    } catch (e) { notify(friendlyError(e)); return false; }
  };
  const canDo = (p: Permission) => (tenant ? can(user, membership, p) : false);
  const moduleOn = (key: string) => !!db.tenantModules.find((m) => m.tenantId === tenant?.id && m.moduleKey === key && m.activated);

  if (!tenant) return <main className="wrap"><h1>APP RESTAURANTE</h1><p>Este usuario no tiene establecimientos asignados.</p></main>;
  if (!branch) return (
    <main className="wrap"><h1>{tenant.name}</h1>
      <section className="card"><h2>Sin sucursal activa</h2>
        <p>Este establecimiento aún no tiene sucursales. Crea la primera desde Configuración.</p>
        <ConfiguracionPanel ctx={{
          db, userId: user.id, tenant, branchId: '', mutate, notify, canDo,
          source, runRemote: isRemote ? runRemote : null, raw,
          refreshRemote: isRemote ? reload : null,
        }} resetDemo={() => undefined} />
      </section></main>
  );

  const ctx: PanelContext = {
    db, userId: user.id, tenant, branchId: branch.id, mutate, notify, canDo,
    source, runRemote: isRemote ? runRemote : null, raw,
    refreshRemote: isRemote ? reload : null,
    focusOperationId: focusOperationId ?? demoFocusOperationId,
    onNavigate: onNavigateTab ?? (hideNav ? undefined
      : (key) => { setTab(key); setMoreOpen(false); window.scrollTo({ top: 0 }); }),
  };

  // Navegación y guardas salen del registro central de módulos: un módulo
  // es visible si está activado para la tienda (o no requiere activación),
  // el usuario tiene el permiso Y es relevante para el giro (perfil por
  // giro: un consultorio no ve Pedidos/Mesas/Alojamiento/Eventos; una
  // cafetería no ve Agenda salvo que la active como módulo extra).
  // Configuración no requiere activación: desde ahí se activa lo extra.
  const capCtx = {
    sector: tenant.sector,
    extraCapabilities: tenant.extraCapabilities ?? [],
    agendaEnabled: moduleOn('agenda'),
    lodgingEnabled: moduleOn('alojamiento'),
    eventsEnabled: moduleOn('eventos'),
  };
  const visible = PANEL_MODULES.filter((def) =>
    (def.moduleKey === null || moduleOn(def.moduleKey))
    && canDo(def.permission)
    && panelTabRelevant(def.id, capCtx));
  // Sin caída silenciosa a otro módulo: si la persona pidió Pedidos y el
  // módulo no está activado o falta permiso, se muestra ESA explicación
  // (antes caía a Resumen y el pedido de la alarma «no se veía»).
  const activeDef: PanelModuleDef =
    visible.find((def) => def.id === tab)
    ?? panelModuleById(tab)
    ?? visible[0]
    ?? (panelModuleById('configuracion') as PanelModuleDef);
  const activeTab = activeDef.id;
  const primaryNav = primaryPanelTabs(capCtx)
    .map((id) => visible.find((def) => def.id === id))
    .filter((def): def is PanelModuleDef => def !== undefined);
  const goTab = (key: PanelTabKey) => { setTab(key); setMoreOpen(false); window.scrollTo({ top: 0 }); };
  const ActiveModule = activeDef.component;

  return (
    <div className="shell">
      {!embedded && (
        <header className="topbar">
          <div className="topbar-main">
            <div className="topbar-brand">
              <div>
                <div className="topbar-title">{tenant.name}</div>
                {!isRemote && (
                  <div className="topbar-subtitle">
                    Demostración: datos de ejemplo, se guardan solo en este navegador.
                  </div>
                )}
              </div>
              {!isRemote && (
                <span className="source-badge demo">
                  Demostración · datos de ejemplo
                </span>
              )}
            </div>
            {!isRemote && (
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
          </div>
        </header>
      )}
      {isRemote && (db.branches.length > 1 || (loadError && raw)) && (
        <div className="panel-toolbar">
          {db.branches.length > 1 && (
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
          {loadError && raw && (
            <p className="notice error" role="alert">La última actualización falló: {loadError}</p>
          )}
        </div>
      )}
      {!hideNav && (
        <>
          <nav className="nav" aria-label="Módulos">
            {visible.map((def) => (
              <button key={def.id} type="button" className={activeTab === def.id ? 'active' : ''}
                aria-current={activeTab === def.id ? 'page' : undefined}
                onClick={() => goTab(def.id)}>
                <span className="nav-ico"><Icon name={def.icon} size={18} /></span>{moduleLabel(def, tenant.sector)}
              </button>
            ))}
          </nav>
          <nav className="bottom-nav" aria-label="Módulos principales">
            {primaryNav.map((def) => (
              <button key={def.id} type="button" className={activeTab === def.id ? 'active' : ''}
                aria-current={activeTab === def.id ? 'page' : undefined}
                onClick={() => goTab(def.id)}>
                <Icon name={def.icon} size={22} />
                {moduleShortLabel(def, tenant.sector)}
                <span className="sr-only">{moduleLabel(def, tenant.sector)}</span>
              </button>
            ))}
            <button type="button"
              className={!activeDef.primary ? 'active' : ''}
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
                {!isRemote && <p className="muted small">{tenant.name} · Demostración</p>}
                <div className="more-grid">
                  {visible.map((def) => (
                    <button key={def.id} type="button" className={activeTab === def.id ? 'active' : ''}
                      aria-current={activeTab === def.id ? 'page' : undefined}
                      onClick={() => goTab(def.id)}>
                      <Icon name={def.icon} size={20} />{moduleLabel(def, tenant.sector)}
                    </button>
                  ))}
                </div>
                <button type="button" style={{ width: '100%', marginTop: 12 }} onClick={() => setMoreOpen(false)}>Cerrar</button>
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
      {!isRemote && (
        <div className="wrap" style={{ paddingBottom: 0 }}>
          <PedidosAlarm
            mode="demo"
            demoOrders={db.operations
              .filter((o) => o.tenantId === tenant.id)
              .map((o) => ({
                id: o.id, folio: o.folio, customerName: o.customerName,
                total: o.total, fulfillmentType: o.fulfillmentType ?? null,
                channel: o.channel, status: o.status,
                acknowledgedAt: o.acknowledgedAt ?? null,
                createdAt: o.createdAt,
              }))}
            onAcknowledgeDemo={(operationId) => {
              if (mutate((d) => {
                const op = d.operations.find((o) => o.id === operationId);
                if (op && !op.acknowledgedAt) {
                  op.acknowledgedAt = nowISO();
                  op.acknowledgedBy = user.id;
                }
              })) notify('Atendido (demostración): quedó registrado quién y cuándo.');
            }}
            onSimulateDemo={() => {
              const product = db.products.find(
                (x) => x.tenantId === tenant.id && x.active && x.available);
              if (!product) {
                notify('Demostración: no hay productos demo para simular un pedido.');
                return;
              }
              const fee = tenant.offersDelivery ? (tenant.deliveryFee ?? 0) : 0;
              if (mutate((d) => {
                d.operations.unshift({
                  id: uid(), tenantId: tenant.id, branchId: branch.id,
                  type: 'pedido', channel: 'marketplace',
                  tableLabel: 'Marketplace',
                  customerName: 'Cliente simulado (demo)',
                  customerPhone: '9510000000',
                  requestedPaymentMethod: 'efectivo',
                  fulfillmentType: tenant.offersDelivery
                    ? 'domicilio' : 'recoger',
                  deliveryAddress: tenant.offersDelivery
                    ? 'Calle de ejemplo 123, Centro (demo)' : undefined,
                  subtotal: product.price, deliveryFee: fee,
                  items: [{
                    productId: product.id, name: product.name,
                    quantity: 1, unitPrice: product.price,
                    note: 'Nota de demostración',
                  }],
                  total: product.price + fee, status: 'solicitada',
                  paymentStatus: 'pendiente', notes: '',
                  history: [{ status: 'solicitada', at: nowISO(), userId: '' }],
                  createdAt: nowISO(),
                  folio: `DEMO-${Math.floor(1000 + Math.random() * 9000)}`,
                });
              })) notify('Pedido nuevo simulado (demostración): la alarma debe sonar si activaste el sonido.');
            }}
            onOpenOrders={(operationId, kind) => {
              setDemoFocusOperationId(operationId);
              goTab(kind === 'cita' ? 'agenda'
                : kind === 'reservacion' ? 'alojamiento'
                : kind === 'boleto' ? 'eventos'
                : 'gastronomia');
            }}
          />
        </div>
      )}
      <main className="wrap">
        {isRemote && activeTab !== 'planes' && (
          <SubscriptionBanner storeId={tenant.id}
            onOpenPlanes={() => goTab('planes')} />
        )}
        <ModuleGuard def={activeDef} moduleOn={moduleOn} canDo={canDo}>
          <ActiveModule
            ctx={ctx}
            resetDemo={() => { setDemoDb(repo.resetDemo()); notify('Datos demo restablecidos.'); }}
          />
        </ModuleGuard>
      </main>
    </div>
  );
}

/** Guarda de módulo/permiso según el registro (antes: Guard por pestaña). */
function ModuleGuard({ def, moduleOn, canDo, children }: {
  def: PanelModuleDef;
  moduleOn: (key: string) => boolean;
  canDo: (p: Permission) => boolean;
  children: React.ReactNode;
}) {
  // Configuración se renderiza siempre (desde ahí se activan módulos y se
  // explica la falta de permiso dentro), igual que antes de modularizar.
  if (def.moduleKey === null) return <>{children}</>;
  if (!moduleOn(def.moduleKey)) return (
    <section className="card" role="alert">
      <h2>{def.label}: módulo no activado</h2>
      {def.id === 'gastronomia' ? (
        <p>
          Tus pedidos de clientes sí están llegando (por eso suena la
          alarma), pero el módulo <strong>Pedidos y cocina</strong> no está
          activado para este establecimiento, así que aquí no se puede ver
          el detalle ni cambiar estados. Actívalo en{' '}
          <strong>Configuración → Módulos → Gastronomía</strong> y vuelve a
          esta pestaña: el pedido aparecerá con su detalle, llamada/
          WhatsApp y botones de estado. Ningún pedido se perdió.
        </p>
      ) : (
        <p>Actívalo en Configuración → Módulos (si tu plan y permisos lo permiten).</p>
      )}
    </section>
  );
  if (!canDo(def.permission)) return (
    <section className="card" role="alert">
      <h2>{def.label}: sin permiso</h2>
      <p>
        Tu cuenta no tiene acceso a esta parte del negocio. Si lo
        necesitas para tu trabajo, pide a la persona propietaria que
        revise tus permisos en Personal.
      </p>
    </section>
  );
  return <>{children}</>;
}
