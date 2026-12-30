import { useCallback, useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../../lib/supabase";
import { friendlyAuthError, loadInitialSessionOnce } from "../../shared/auth";
import { friendlyError, SESSION_EXPIRED_MESSAGE } from "../../shared/friendlyError";

export type StoreRole = "owner" | "staff" | "admin";

export interface StoreMembership {
  store_id: string;
  role: StoreRole;
  store: {
    id: string;
    slug: string;
    name: string;
    accent_color: string | null;
    sector: string;
  };
}

interface UseAuthStoreReturn {
  session: Session | null;
  memberships: StoreMembership[];
  activeStoreId: string | null;
  isPlatformAdmin: boolean;
  loading: boolean;
  error: string | null;
  hasStoreAccess: (storeId: string) => boolean;
  setActiveStoreId: (storeId: string) => void;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

export function useAuthStore(): UseAuthStoreReturn {
  const [session, setSession] = useState<Session | null>(null);
  const [memberships, setMemberships] = useState<StoreMembership[]>([]);
  const [activeStoreId, setActiveStoreIdState] = useState<string | null>(null);
  const [isPlatformAdmin, setIsPlatformAdmin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const intentionalSignOut = useRef(false);

  useEffect(() => {
    let mounted = true;

    async function initialize() {
      if (!supabase) { setLoading(false); return; }
      // Compartida con useSession: una sola resolución de sesión inicial
      // para toda la primera pantalla.
      const { session: initialSession, error } =
        await loadInitialSessionOnce();

      if (!mounted) return;

      if (error) setError(friendlyError(error, SESSION_EXPIRED_MESSAGE));
      setSession(initialSession);
      setLoading(false);
    }

    void initialize();

    if (!supabase) return () => { mounted = false; };

    const { data: { subscription } } =
      supabase.auth.onAuthStateChange((event, newSession) => {
        if (!mounted) return;
        // Sesión vencida/cerrada: se explica en español en el login, en
        // vez de regresar a la pantalla de acceso sin decir por qué.
        if (event === "SIGNED_OUT") {
          setSession((current) => {
            if (current && !intentionalSignOut.current) {
              setError(SESSION_EXPIRED_MESSAGE);
            }
            intentionalSignOut.current = false;
            return null;
          });
          return;
        }
        setSession(newSession);
      });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadMemberships() {
      setMemberships([]);
      setIsPlatformAdmin(false);
      setActiveStoreIdState(null);
      setError(null);

      const userId = session?.user?.id;
      if (!userId || !supabase) return;

      setLoading(true);

      // Membresías y rol de plataforma en paralelo (antes secuenciales:
      // una oleada extra en cada apertura con sesión).
      const [membershipResult, adminResult] = await Promise.all([
        supabase
          .from("store_members")
          .select(`
            store_id,
            role,
            stores!inner (
              id,
              slug,
              name,
              accent_color,
              sector
            )
          `)
          .eq("user_id", userId),
        supabase.rpc("is_platform_admin"),
      ]);
      const { data, error: membershipError } = membershipResult;

      if (cancelled) return;

      if (membershipError) {
        setError(friendlyError(membershipError, 'No se pudo comprobar tu acceso al negocio. Revisa tu conexión e inténtalo de nuevo.'));
        setLoading(false);
        return;
      }

      const normalized = (data ?? [])
        .map((item) => {
          const store = Array.isArray(item.stores)
            ? item.stores[0]
            : item.stores;

          if (!store) return null;

          return {
            store_id: item.store_id,
            role: item.role as StoreRole,
            store,
          };
        })
        .filter((item): item is StoreMembership => item !== null);

      setMemberships(normalized);

      if (adminResult.error) {
        setError(friendlyError(adminResult.error, 'No se pudo comprobar tu acceso. Inténtalo de nuevo.'));
      } else {
        setIsPlatformAdmin(adminResult.data === true);
      }

      setActiveStoreIdState(normalized[0]?.store_id ?? null);
      setLoading(false);
    }

    void loadMemberships();

    return () => {
      cancelled = true;
    };
  }, [session?.user?.id]);

  const setActiveStoreId = useCallback((storeId: string) => {
    setActiveStoreIdState((current) =>
      memberships.some((item) => item.store_id === storeId)
        ? storeId
        : current
    );
  }, [memberships]);

  const hasStoreAccess = useCallback((storeId: string) => {
    return memberships.some((item) => item.store_id === storeId);
  }, [memberships]);

  const signIn = useCallback(async (email: string, password: string) => {
    setError(null);
    if (!supabase) {
      const msg = "El acceso de negocios aún no está activado en este entorno. Puedes ver la demostración local.";
      setError(msg);
      throw new Error(msg);
    }

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    if (error) {
      const friendly = friendlyAuthError(error);
      setError(friendly);
      throw new Error(friendly);
    }
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    intentionalSignOut.current = true;
    const { error } = await supabase.auth.signOut();

    if (error) {
      const friendly = friendlyAuthError(error);
      setError(friendly);
      throw new Error(friendly);
    }
  }, []);

  return {
    session,
    memberships,
    activeStoreId,
    isPlatformAdmin,
    loading,
    error,
    hasStoreAccess,
    setActiveStoreId,
    signIn,
    signOut,
  };
}
