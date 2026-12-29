import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { LoginPage } from "./LoginPage";
import type {
  StoreRole,
  StoreMembership,
} from "./useAuthStore";

interface AuthState {
  session: {
    user: {
      id: string;
    };
  } | null;
  memberships: StoreMembership[];
  isPlatformAdmin: boolean;
  loading: boolean;
  error: string | null;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

interface StoreRouteGuardProps {
  children: ReactNode;
  storeSlug: string;
  auth: AuthState;
  allowedRoles?: StoreRole[];
}

export function StoreRouteGuard({
  children,
  storeSlug,
  auth,
  allowedRoles,
}: StoreRouteGuardProps) {
  const {
    session,
    memberships,
    isPlatformAdmin,
    loading,
    error,
    signIn,
    signOut,
  } = auth;

  if (loading) {
    return <main style={{ padding: 32 }}>Comprobando acceso...</main>;
  }

  if (!session) {
    return <LoginPage onSignIn={signIn} error={error} />;
  }

  if (memberships.length === 0) {
    return (
      <main style={{ padding: 32 }}>
        <h2>Cuenta sin negocio asignado</h2>
        <p>
          Tu sesión se inició correctamente, pero tu usuario
          no tiene una membresía registrada en ningún establecimiento.
        </p>
        <p>
          Si te aprobaron tu negocio o te invitaron a un equipo, abre el
          enlace que te compartieron con este correo. Si aún no registras
          tu negocio, hazlo desde «Soy negocio».
        </p>
        <p><Link to="/soy-negocio">Ir a «Soy negocio»</Link></p>
        <button onClick={() => void signOut()}>
          Cerrar sesión
        </button>
      </main>
    );
  }

  const requestedMembership = memberships.find(
    (membership) => membership.store.slug === storeSlug
  );

  if (!requestedMembership) {
    return (
      <main style={{ padding: 32 }}>
        <h2>Acceso no autorizado</h2>
        <p>No tienes acceso al restaurante solicitado.</p>
        <button onClick={() => void signOut()}>
          Cerrar sesión
        </button>
      </main>
    );
  }

  // Ser superadministrador no da rol dentro de un negocio ajeno: manda la
  // membresía. El panel de plataforma vive en /superadmin.
  void isPlatformAdmin;
  if (
    allowedRoles &&
    !allowedRoles.includes(requestedMembership.role)
  ) {
    return (
      <main style={{ padding: 32 }}>
        <h2>Permisos insuficientes</h2>
        <p>Tu rol no permite acceder a este módulo.</p>
      </main>
    );
  }

  return <>{children}</>;
}
