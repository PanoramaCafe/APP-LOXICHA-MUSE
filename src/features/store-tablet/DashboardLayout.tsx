import "./DashboardLayout.css";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import PanelApp, { type PanelTabKey } from "../../presentation/PanelApp";
import { Icon } from "../../shared/icons";
import { panelModuleById } from "../../modules/registry";
import { moduleLabel, moduleShortLabel, type PanelModuleDef } from "../../shared/panel";
import { PedidosAlarm } from "../../modules/pedidos/PedidosAlarm";
import { NAV_ORDER } from "./navOrder";
import {
  panelTabRelevant, primaryPanelTabs, type CapabilityContext,
} from "../../domain/sectorProfile";
import { supabase } from "../../lib/supabase";

export type PanelTab = PanelTabKey;

interface DashboardLayoutProps {
  storeId: string;
  storeName: string;
  /** Giro de la tienda: decide «Menú» vs «Catálogo» en la navegación. */
  storeSector?: string;
  accentColor?: string | null;
  userId: string;
  userEmail: string;
  userRole: "owner" | "staff" | "admin";
  isPlatformAdmin?: boolean;
  /** Pestaña inicial (p. ej. ?tab=productos al llegar como propietario nuevo). */
  initialTab?: PanelTab;
  onSignOut: () => Promise<void> | void;
}

// La navegación sale del registro central de módulos
// (src/modules/registry.ts): agregar/quitar un módulo no toca este layout.
// Solo se fija aquí el orden visual de la barra lateral (ventas y pedidos
// primero, como en una app de delivery).

const NAV_ITEMS: PanelModuleDef[] = NAV_ORDER
  .map((id) => panelModuleById(id))
  .filter((def): def is PanelModuleDef => def !== undefined);

const ROLE_LABEL: Record<DashboardLayoutProps["userRole"], string> = {
  owner: "Propietario",
  admin: "Administrador",
  staff: "Personal",
};

export function DashboardLayout({
  storeId,
  storeName,
  storeSector = "",
  accentColor,
  userId,
  userEmail,
  userRole,
  isPlatformAdmin = false,
  initialTab,
  onSignOut,
}: DashboardLayoutProps) {
  const [activeTab, setActiveTab] = useState<PanelTab>(initialTab ?? "dashboard");
  const [signingOut, setSigningOut] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [panelReload, setPanelReload] = useState(0);
  const [focusOperationId, setFocusOperationId] = useState<string | null>(null);

  const isOwnerOrAdmin = userRole === "owner" || userRole === "admin";
  // Perfil por giro: la navegación solo muestra lo relevante para este
  // negocio (un consultorio no ve Pedidos/Mesas/Alojamiento/Eventos).
  // Lo extra de un negocio mixto aparece cuando su capacidad/módulo está
  // activado de verdad; se lee en una consulta chica y, si aún no está
  // la migración 024, manda solo el giro (sin romper el panel).
  const [fetchedCap, setFetchedCap] = useState<{
    storeId: string; ctx: Omit<CapabilityContext, 'sector'>;
  } | null>(null);
  const capCtx: CapabilityContext = {
    sector: storeSector,
    ...(fetchedCap?.storeId === storeId
      ? fetchedCap.ctx : { extraCapabilities: [] }),
  };
  useEffect(() => {
    if (!supabase) return;
    let cancelled = false;
    void (async () => {
      const [modulesRes, storeRes] = await Promise.all([
        supabase.from("store_modules")
          .select("module_key, activated").eq("store_id", storeId),
        supabase.from("stores")
          .select("extra_capabilities").eq("id", storeId).maybeSingle(),
      ]);
      if (cancelled) return;
      const on = (key: string) => (modulesRes.data ?? []).some(
        (m) => m.module_key === key && m.activated);
      setFetchedCap({
        storeId,
        ctx: {
          extraCapabilities: Array.isArray(storeRes.data?.extra_capabilities)
            ? storeRes.data.extra_capabilities : [],
          agendaEnabled: on("agenda"),
          lodgingEnabled: on("alojamiento"),
          eventsEnabled: on("eventos"),
        },
      });
    })();
    return () => { cancelled = true; };
  }, [storeId, storeSector]);
  const visibleItems = NAV_ITEMS.filter(
    (item) => (!item.ownerOnly || isOwnerOrAdmin)
      && panelTabRelevant(item.id, capCtx)
  );
  const primaryItems = primaryPanelTabs(capCtx)
    .map((id) => visibleItems.find((item) => item.id === id))
    .filter((item): item is PanelModuleDef => item !== undefined);
  const moreItems = visibleItems.filter((item) => !item.primary);
  const activeInMore = moreItems.some((item) => item.id === activeTab);

  async function handleSignOut() {
    try {
      setSigningOut(true);
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  }

  function goTo(id: PanelTab) {
    setActiveTab(id);
    setMoreOpen(false);
    window.scrollTo({ top: 0 });
  }

  return (
    <div
      className="dashboard-shell"
      style={accentColor ? ({ "--dashboard-accent": accentColor } as React.CSSProperties) : undefined}
    >
      <aside className="dashboard-sidebar">
        <nav className="dashboard-navigation" aria-label="Módulos del panel">
          {visibleItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={activeTab === item.id ? "dashboard-nav-item active" : "dashboard-nav-item"}
              aria-current={activeTab === item.id ? "page" : undefined}
              onClick={() => goTo(item.id)}
            >
              <span className="nav-ico"><Icon name={item.icon} size={20} /></span>
              {moduleLabel(item, storeSector)}
            </button>
          ))}
        </nav>
      </aside>

      <div className="dashboard-main">
        <header className="dashboard-header">
          <strong className="dashboard-store-name">{storeName}</strong>
          <details className="dashboard-user-menu">
            <summary aria-label="Menú de usuario">
              <Icon name="personal" size={20} />
              <span className="dashboard-user-label">{userEmail}</span>
            </summary>
            <div className="dashboard-user-panel">
              <span className="dashboard-user-email">{userEmail}</span>
              <span className="dashboard-user-role">
                {ROLE_LABEL[userRole]}{isPlatformAdmin ? " · Superadministrador" : ""}
              </span>
              {isPlatformAdmin && (
                <Link className="dashboard-logout" to="/superadmin"
                  style={{ display: "block", textDecoration: "none" }}>
                  Panel del superadministrador
                </Link>
              )}
              <button
                type="button"
                className="dashboard-logout"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
              >
                {signingOut ? "Saliendo…" : "Cerrar sesión"}
              </button>
            </div>
          </details>
        </header>

        <main className="dashboard-content">
          <PedidosAlarm
            mode="real"
            storeId={storeId}
            onOpenOrders={(operationId, kind) => {
              setFocusOperationId(operationId);
              goTo(kind === "cita" ? "agenda"
                : kind === "reservacion" ? "alojamiento"
                : kind === "boleto" ? "eventos"
                : "gastronomia");
              setPanelReload((n) => n + 1);
            }}
          />
          <PanelApp
            key={storeId}
            embedded
            hideNav
            activeTab={activeTab}
            reloadSignal={panelReload}
            storeId={storeId}
            storeName={storeName}
            userId={userId}
            userEmail={userEmail}
            userRole={userRole}
            isPlatformAdmin={isPlatformAdmin}
            initialTab={activeTab}
            focusOperationId={focusOperationId}
            onNavigateTab={goTo}
          />
        </main>
      </div>

      <nav className="dashboard-bottom-nav" aria-label="Módulos principales">
        {primaryItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className={activeTab === item.id ? "active" : ""}
            aria-current={activeTab === item.id ? "page" : undefined}
            onClick={() => goTo(item.id)}
          >
            <Icon name={item.icon} size={22} />
            {moduleShortLabel(item, storeSector)}
          </button>
        ))}
        <button
          type="button"
          className={activeInMore ? "active" : ""}
          aria-haspopup="dialog"
          aria-expanded={moreOpen}
          onClick={() => setMoreOpen(true)}
        >
          <Icon name="mas" size={22} />
          Más
        </button>
      </nav>

      {moreOpen && (
        <div
          className="dashboard-more-sheet"
          role="dialog"
          aria-modal="true"
          aria-label="Todos los módulos"
          onClick={() => setMoreOpen(false)}
        >
          <div className="dashboard-more-panel" onClick={(e) => e.stopPropagation()}>
            <h2>Todos los módulos</h2>
            <div className="dashboard-more-grid">
              {visibleItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={activeTab === item.id ? "active" : ""}
                  aria-current={activeTab === item.id ? "page" : undefined}
                  onClick={() => goTo(item.id)}
                >
                  <Icon name={item.icon} size={20} />
                  {moduleLabel(item, storeSector)}
                </button>
              ))}
            </div>
            <div className="dashboard-more-account">
              <span>{userEmail}</span>
              <button
                type="button"
                className="dashboard-logout"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
              >
                {signingOut ? "Saliendo…" : "Cerrar sesión"}
              </button>
            </div>
            <button
              type="button"
              className="dashboard-logout"
              style={{ width: "100%", marginTop: 12 }}
              onClick={() => setMoreOpen(false)}
            >
              Cerrar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
