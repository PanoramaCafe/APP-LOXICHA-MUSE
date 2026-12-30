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
import { FoodHomePage } from "./modules/marketplace/FoodHomePage";
import { PwaBanner } from "./modules/pwa";
import { lazyScreen } from "./shared/lazy";
import "./App.css";

// Rendimiento móvil: la primera pantalla (comida) carga de inmediato;
// tienda, cuenta, registro, superadministrador y panel se descargan al
// abrirlos (archivos con huella junto al HTML, guardados por la PWA).
// Ver docs/PUBLICACION_Y_RENDIMIENTO.md.
const MarketplacePage = lazyScreen(
  () => import("./modules/marketplace/Marketplace")
    .then((m) => ({ default: m.MarketplacePage })),
  "Cargando tiendas…",
);
const MarketplaceStorePage = lazyScreen(
  () => import("./modules/marketplace/Marketplace")
    .then((m) => ({ default: m.MarketplaceStorePage })),
  "Cargando tienda…",
);
const CuentaClientePage = lazyScreen(
  () => import("./modules/cuenta-cliente/CuentaClientePage")
    .then((m) => ({ default: m.CuentaClientePage })),
  "Cargando tu cuenta…",
);
const InvitationAcceptPage = lazyScreen(
  () => import("./modules/personal/InvitationAcceptPage")
    .then((m) => ({ default: m.InvitationAcceptPage })),
  "Cargando invitación…",
);
const PasswordRecoveryPage = lazyScreen(
  () => import("./features/auth/PasswordRecoveryPage")
    .then((m) => ({ default: m.PasswordRecoveryPage })),
  "Cargando recuperación…",
);
const RegistroNegocioPage = lazyScreen(
  () => import("./modules/plataforma/RegistroNegocioPage")
    .then((m) => ({ default: m.RegistroNegocioPage })),
  "Cargando registro…",
);
const SoyNegocioPage = lazyScreen(
  () => import("./modules/plataforma/SoyNegocioPage")
    .then((m) => ({ default: m.SoyNegocioPage })),
  "Cargando acceso de negocio…",
);
const SuperadminPage = lazyScreen(
  () => import("./modules/plataforma/SuperadminPage")
    .then((m) => ({ default: m.SuperadminPage })),
  "Cargando administración…",
);
const DashboardLayout = lazyScreen(
  () => import("./features/store-tablet/DashboardLayout")
    .then((m) => ({ default: m.DashboardLayout })),
  "Cargando tu negocio…",
);
const PanelAppDemo = lazyScreen(
  () => import("./presentation/PanelApp")
    .then((m) => ({ default: m.default })),
  "Cargando demostración…",
);

const PANEL_TABS = [
  "dashboard", "productos", "inventario", "ventas", "gastronomia", "mesas",
  "agenda", "alojamiento", "eventos", "clientes", "lealtad", "proveedores",
  "compras", "gastos",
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

      <Route path="/demo" element={<PanelAppDemo forceDemo />} />
      <Route path="/marketplace" element={<MarketplacePage />} />
      <Route path="/marketplace/:slug" element={<MarketplaceStorePage />} />
      <Route path="/cuenta" element={<CuentaClientePage />} />
      <Route path="/recuperar" element={<PasswordRecoveryPage />} />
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
