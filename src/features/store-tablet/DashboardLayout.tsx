import "./DashboardLayout.css";
import { useState } from "react";
import PanelApp, { type PanelTabKey } from "../../presentation/PanelApp";
import { Icon } from "../../presentation/icons";

export type PanelTab = PanelTabKey;

interface DashboardLayoutProps {
  storeId: string;
  storeName: string;
  accentColor?: string | null;
  userId: string;
  userEmail: string;
  userRole: "owner" | "staff" | "admin";
  isPlatformAdmin?: boolean;
  onSignOut: () => Promise<void> | void;
}

interface NavItem {
  id: PanelTab;
  label: string;
  shortLabel: string;
  ownerOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Resumen", shortLabel: "Resumen" },
  { id: "ventas", label: "Ventas / POS", shortLabel: "Vender" },
  { id: "gastronomia", label: "Pedidos y cocina", shortLabel: "Pedidos" },
  { id: "productos", label: "Productos", shortLabel: "Productos" },
  { id: "inventario", label: "Inventario", shortLabel: "Inventario" },
  { id: "clientes", label: "Clientes", shortLabel: "Clientes" },
  { id: "lealtad", label: "Lealtad / Sellos", shortLabel: "Sellos" },
  { id: "proveedores", label: "Proveedores", shortLabel: "Proveedores", ownerOnly: true },
  { id: "caja", label: "Caja", shortLabel: "Caja" },
  { id: "reportes", label: "Reportes", shortLabel: "Reportes", ownerOnly: true },
  { id: "personal", label: "Personal", shortLabel: "Personal", ownerOnly: true },
  { id: "planes", label: "Planes y módulos", shortLabel: "Planes", ownerOnly: true },
  { id: "configuracion", label: "Configuración", shortLabel: "Ajustes", ownerOnly: true },
];

/** Módulos principales en la barra inferior móvil; el resto va en "Más". */
const PRIMARY_IDS: PanelTab[] = ["dashboard", "ventas", "gastronomia", "caja"];

const ROLE_LABEL: Record<DashboardLayoutProps["userRole"], string> = {
  owner: "Propietario",
  admin: "Administrador",
  staff: "Personal",
};

export function DashboardLayout({
  storeId,
  storeName,
  accentColor,
  userId,
  userEmail,
  userRole,
  isPlatformAdmin = false,
  onSignOut,
}: DashboardLayoutProps) {
  const [activeTab, setActiveTab] = useState<PanelTab>("dashboard");
  const [signingOut, setSigningOut] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const isOwnerOrAdmin = userRole === "owner" || userRole === "admin";
  const visibleItems = NAV_ITEMS.filter(
    (item) => !item.ownerOnly || isOwnerOrAdmin
  );
  const primaryItems = visibleItems.filter((item) => PRIMARY_IDS.includes(item.id));
  const moreItems = visibleItems.filter((item) => !PRIMARY_IDS.includes(item.id));
  const activeItem = visibleItems.find((item) => item.id === activeTab);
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
        <div className="dashboard-brand">
          <div className="dashboard-brand-mark" aria-hidden="true">AR</div>
          <div>
            <strong>APP RESTAURANTE</strong>
            <span>Panel de gestión</span>
          </div>
        </div>

        <div className="dashboard-store">
          <span className="dashboard-section-label">Tu negocio</span>
          <strong>{storeName}</strong>
          <span className="dashboard-role">
            {ROLE_LABEL[userRole]}{isPlatformAdmin ? " · Admin de plataforma" : ""}
          </span>
          <span className="source-badge real" style={{ alignSelf: "flex-start" }}>
            Datos reales · Supabase
          </span>
        </div>

        <nav className="dashboard-navigation" aria-label="Módulos del panel">
          <span className="dashboard-section-label">Menú principal</span>
          {visibleItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={activeTab === item.id ? "dashboard-nav-item active" : "dashboard-nav-item"}
              aria-current={activeTab === item.id ? "page" : undefined}
              onClick={() => goTo(item.id)}
            >
              <span className="nav-ico"><Icon name={item.id} size={20} /></span>
              {item.label}
            </button>
          ))}
        </nav>

        <div className="dashboard-sidebar-footer">
          <span>{userEmail}</span>
          <span>Establecimiento activo · ID {storeId.slice(0, 8)}</span>
        </div>
      </aside>

      <div className="dashboard-main">
        <header className="dashboard-header">
          <div>
            <span className="dashboard-header-caption">{storeName}</span>
            <h1>{activeItem?.label ?? "Panel"}</h1>
          </div>
          <div className="dashboard-account">
            <div className="dashboard-account-info">
              <strong>{userEmail}</strong>
              <span>{ROLE_LABEL[userRole]} · Datos reales</span>
            </div>
            <button
              type="button"
              className="dashboard-logout"
              onClick={() => void handleSignOut()}
              disabled={signingOut}
            >
              {signingOut ? "Saliendo…" : "Cerrar sesión"}
            </button>
          </div>
        </header>

        <main className="dashboard-content">
          <PanelApp
            key={`${storeId}-${activeTab}`}
            embedded
            hideNav
            storeId={storeId}
            storeName={storeName}
            userId={userId}
            userEmail={userEmail}
            userRole={userRole}
            isPlatformAdmin={isPlatformAdmin}
            initialTab={activeTab}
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
            <Icon name={item.id} size={22} />
            {item.shortLabel}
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
            <p className="more-store">{storeName} · {ROLE_LABEL[userRole]} · Datos reales</p>
            <div className="dashboard-more-grid">
              {visibleItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={activeTab === item.id ? "active" : ""}
                  aria-current={activeTab === item.id ? "page" : undefined}
                  onClick={() => goTo(item.id)}
                >
                  <Icon name={item.id} size={20} />
                  {item.label}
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
              style={{ width: "100%", marginTop: 16 }}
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
