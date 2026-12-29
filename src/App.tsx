import {
  BrowserRouter,
  Routes,
  Route,
  Navigate,
  useParams,
} from "react-router-dom";

import { useAuthStore } from "./features/auth/useAuthStore";
import { StoreRouteGuard } from "./features/auth/StoreRouteGuard";
import { DashboardLayout } from "./features/store-tablet/DashboardLayout";
import PanelApp from "./presentation/PanelApp";
import { MarketplacePage, MarketplaceStorePage } from "./modules/marketplace";
import { CuentaClientePage } from "./modules/cuenta-cliente";
import { InvitationAcceptPage } from "./modules/personal";
import { isSupabaseConfigured } from "./lib/supabase";
import { Link } from "react-router-dom";

import "./App.css";
import { Icon } from "./shared/icons";

function HomePage() {
  return (
    <main className="home-page">
      <section className="home-card" aria-labelledby="home-title">
        <div className="home-mark" aria-hidden="true">AR</div>
        <h1 id="home-title">APP RESTAURANTE</h1>
        <p className="home-tagline">
          Administra tu negocio desde el celular: ventas, productos,
          inventario, pedidos y caja en un solo lugar.
        </p>
        <ul className="home-features">
          <li>
            <span className="home-ico"><Icon name="ventas" /></span>
            <span><strong>Vende rápido</strong>Punto de venta pensado para cobrar en segundos, con ticket imprimible.</span>
          </li>
          <li>
            <span className="home-ico"><Icon name="gastronomia" /></span>
            <span><strong>Pedidos y cocina</strong>Comandas por mesa o para llevar, con estados claros para tu equipo.</span>
          </li>
          <li>
            <span className="home-ico"><Icon name="inventario" /></span>
            <span><strong>Control sin complicaciones</strong>Inventario, caja y reportes con números que se entienden de un vistazo.</span>
          </li>
        </ul>
        <div className="home-actions">
          <Link className="home-btn primary" to="/marketplace">
            <Icon name="buscar" /> Ver tiendas abiertas
          </Link>
          <Link className="home-btn secondary" to="/panel/panorama-cafe">
            <Icon name="cafe" /> Entrar al panel de Panorama Café
          </Link>
          <Link className="home-btn secondary" to="/cuenta">
            <Icon name="personal" /> Mi cuenta de cliente (opcional)
          </Link>
          <Link className="home-btn secondary" to="/demo">
            Probar la demostración (datos de ejemplo)
          </Link>
        </div>
        <p className="home-note">
          ¿Tu negocio tiene otra dirección? Entra con el enlace de tu
          establecimiento, por ejemplo <code>/panel/tu-negocio</code>.
          La demostración usa datos locales de ejemplo y no toca tu información real.
        </p>
        {!isSupabaseConfigured && (
          <p className="home-warning" role="note">
            En este entorno no está configurada la conexión con Supabase, así que
            el panel real no cargará datos. Puedes explorar los módulos en la
            demostración con datos locales etiquetados.
          </p>
        )}
      </section>
    </main>
  );
}

function StorePanelPage({
  auth,
  storeSlug,
}: {
  auth: ReturnType<typeof useAuthStore>;
  storeSlug: string;
}) {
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
      accentColor={membership.store.accent_color}
      userId={auth.session?.user.id ?? ""}
      userEmail={auth.session?.user.email ?? ""}
      userRole={membership.role}
      isPlatformAdmin={auth.isPlatformAdmin}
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
      <Route path="/" element={<HomePage />} />

      <Route path="/demo" element={<PanelApp forceDemo />} />
      <Route path="/marketplace" element={<MarketplacePage />} />
      <Route path="/marketplace/:slug" element={<MarketplaceStorePage />} />
      <Route path="/cuenta" element={<CuentaClientePage />} />
      <Route path="/invitacion/:token" element={<InvitationAcceptPage />} />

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
      <AppRoutes />
    </BrowserRouter>
  );
}

export default App;
