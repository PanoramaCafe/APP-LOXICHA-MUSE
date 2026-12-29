import "./DashboardLayout.css";
import { useState } from "react";
import PanelApp, { type PanelTabKey } from "../../presentation/PanelApp";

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
  ownerOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Resumen" },
  { id: "gastronomia", label: "Pedidos y cocina" },
  { id: "productos", label: "Productos" },
  { id: "inventario", label: "Inventario" },
  { id: "ventas", label: "Ventas / POS" },
  { id: "clientes", label: "Clientes" },
  { id: "lealtad", label: "Lealtad / Sellos" },
  { id: "proveedores", label: "Proveedores", ownerOnly: true },
  { id: "caja", label: "Caja" },
  { id: "reportes", label: "Reportes", ownerOnly: true },
  { id: "personal", label: "Personal", ownerOnly: true },
  { id: "planes", label: "Planes y módulos", ownerOnly: true },
  { id: "configuracion", label: "Configuración", ownerOnly: true },
];

export function DashboardLayout({
  storeId,
  storeName,
  accentColor = "#172554",
  userId,
  userEmail,
  userRole,
  isPlatformAdmin = false,
  onSignOut,
}: DashboardLayoutProps) {
  const [activeTab, setActiveTab] = useState<PanelTab>("dashboard");
  const [signingOut, setSigningOut] = useState(false);

  const isOwnerOrAdmin =
    userRole === "owner" || userRole === "admin";

  const visibleItems = NAV_ITEMS.filter(
    (item) => !item.ownerOnly || isOwnerOrAdmin
  );

  const activeItem = visibleItems.find(
    (item) => item.id === activeTab
  );

  async function handleSignOut() {
    try {
      setSigningOut(true);
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="dashboard-shell" style={{ "--dashboard-accent": accentColor ?? "#172554" } as React.CSSProperties}>
      <aside className="dashboard-sidebar">
        <div className="dashboard-brand">
          <div className="dashboard-brand-mark">AR</div>
          <div>
            <strong>APP RESTAURANTE</strong>
            <span>Panel de gestión</span>
          </div>
        </div>

        <div className="dashboard-store">
          <span className="dashboard-section-label">RESTAURANTE</span>
          <strong>{storeName}</strong>
          <span className="dashboard-role">
            Propietario: {userRole}
          </span>
        </div>

        <nav className="dashboard-navigation">
          <span className="dashboard-section-label">MENÚ PRINCIPAL</span>

          {visibleItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={
                activeTab === item.id
                  ? "dashboard-nav-item active"
                  : "dashboard-nav-item"
              }
              onClick={() => setActiveTab(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="dashboard-sidebar-footer">
          <span>Restaurante activo</span>
          <small>ID: {storeId.slice(0, 8)}</small>
        </div>
      </aside>

      <div className="dashboard-main">
        <header className="dashboard-header">
          <div>
            <span className="dashboard-header-caption">
              {storeName}
            </span>
            <h1>{activeItem?.label ?? "Panel"}</h1>
          </div>

          <div className="dashboard-account">
            <div className="dashboard-account-info">
              <strong>{userEmail}</strong>
              <span>{userRole}</span>
            </div>

            <button
              type="button"
              className="dashboard-logout"
              onClick={() => void handleSignOut()}
              disabled={signingOut}
            >
              {signingOut ? "Saliendo..." : "Cerrar sesión"}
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
    </div>
  );
}


