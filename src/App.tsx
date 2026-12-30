import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useParams,
  useSearchParams,
} from "react-router-dom";

import { useAuthStore } from "./features/auth/useAuthStore";
import { StoreRouteGuard } from "./features/auth/StoreRouteGuard";
import { DashboardLayout } from "./features/store-tablet/DashboardLayout";
import PanelApp from "./presentation/PanelApp";
import { FoodHomePage, MarketplacePage, MarketplaceStorePage } from "./modules/marketplace";
import { CuentaClientePage } from "./modules/cuenta-cliente";
import { InvitationAcceptPage } from "./modules/personal";
import {
  RegistroNegocioPage, SoyNegocioPage, SuperadminPage,
} from "./modules/plataforma";
import { PwaBanner } from "./modules/pwa";
import "./App.css";

const PANEL_TABS = [
  "dashboard", "productos", "inventario", "ventas", "gastronomia", "mesas",
  "agenda", "clientes", "lealtad", "proveedores", "compras", "gastos",
  "caja", "reportes", "personal",
  "planes", "configuracion",
] as const;

function StorePanelPage({
  auth,
  storeSlug,
}: {
  auth: ReturnType<typeof useAuthStore>;
  storeSlug: string;
}) {
  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const initialTab = (PANEL_TABS as readonly string[]).includes(requestedTab ?? "")
    ? requestedTab as typeof PANEL_TABS[number]
    : undefined;
  const membership = auth.memberships.find(
    (item) => item.store.slug === storeSlug
  );

  if (!membership) {
    return null;
  }

  return (
    <DashboardLayout
      storeId={membership.store_id}
      storeName={membership.store.name}
      storeSector={membership.store.sector ?? ""}
      accentColor={membership.store.accent_color}
      userId={auth.session?.user.id ?? ""}
      userEmail={auth.session?.user.email ?? ""}
      userRole={membership.role}
      isPlatformAdmin={auth.isPlatformAdmin}
      initialTab={initialTab}
      onSignOut={auth.signOut}
    />
  );
}

function PanelRoute({
  auth,
}: {
  auth: ReturnType<typeof useAuthStore>;
}) {
  const { slug = "" } = useParams<{ slug: string }>();

  return (
    <StoreRouteGuard storeSlug={slug} auth={auth}>
      <StorePanelPage auth={auth} storeSlug={slug} />
    </StoreRouteGuard>
  );
}

function AppRoutes() {
  const auth = useAuthStore();

  return (
    <Routes>
      <Route
        path="/"
        element={(
          <FoodHomePage
            businessHasSession={Boolean(auth.session)}
            businessMembershipSlugs={auth.memberships.map((m) => m.store.slug)}
          />
        )}
      />

      <Route path="/demo" element={<PanelApp forceDemo />} />
      <Route path="/marketplace" element={<MarketplacePage />} />
      <Route path="/marketplace/:slug" element={<MarketplaceStorePage />} />
      <Route path="/cuenta" element={<CuentaClientePage />} />
      <Route path="/invitacion/:token" element={<InvitationAcceptPage />} />
      <Route path="/registra-tu-negocio" element={<RegistroNegocioPage />} />
      <Route path="/soy-negocio" element={<SoyNegocioPage />} />
      <Route path="/superadmin" element={<SuperadminPage />} />

      <Route
        path="/panel/:slug"
        element={<PanelRoute auth={auth} />}
      />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

function App() {
  return (
    <BrowserRouter basename={import.meta.env.BASE_URL}>
      <PwaBanner />
      <AppRoutes />
    </BrowserRouter>
  );
}

export default App;
