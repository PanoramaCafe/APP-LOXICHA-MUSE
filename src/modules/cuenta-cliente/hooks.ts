// Hook de favoritos de la cuenta de cliente (ver FavoriteButton).
import { useCallback, useEffect, useState } from 'react';
import { useSession } from '../../shared/auth';
import { toggleFavoriteId } from './account';
import {
  listMyFavoriteIds, loadDemoFavorites, saveDemoFavorites, setFavorite,
} from './services';

export interface FavoritesState {
  demo: boolean;
  hasSession: boolean;
  favoriteIds: string[];
  isFavorite: (storeId: string) => boolean;
  /**
   * Alterna el favorito. Devuelve 'login' si hace falta cuenta (modo real
   * sin sesión) para que la UI enlace a /cuenta; 'ok' si se guardó.
   */
  toggle: (storeId: string, meta?: { slug: string; name: string }) => Promise<'ok' | 'login'>;
}

export function useFavorites(): FavoritesState {
  const { session, demo } = useSession();
  const userId = session?.user.id ?? null;
  const [favoriteIds, setFavoriteIds] = useState<string[]>(
    () => (demo ? loadDemoFavorites().map((f) => f.id) : []),
  );

  useEffect(() => {
    if (demo || !userId) return;
    let cancelled = false;
    listMyFavoriteIds(userId)
      .then((ids) => { if (!cancelled) setFavoriteIds(ids); })
      .catch(() => { if (!cancelled) setFavoriteIds([]); });
    return () => { cancelled = true; };
  }, [demo, userId]);

  const toggle = useCallback(async (
    storeId: string, meta?: { slug: string; name: string },
  ): Promise<'ok' | 'login'> => {
    if (demo) {
      setFavoriteIds((current) => {
        const next = toggleFavoriteId(current, storeId);
        const stored = loadDemoFavorites()
          .filter((f) => next.includes(f.id));
        if (next.includes(storeId) && meta
            && !stored.some((f) => f.id === storeId)) {
          stored.push({ id: storeId, slug: meta.slug, name: meta.name });
        }
        saveDemoFavorites(stored);
        return next;
      });
      return 'ok';
    }
    if (!userId) return 'login';
    const next = toggleFavoriteId(favoriteIds, storeId);
    setFavoriteIds(next); // optimista; si la BD rechaza, se revierte
    try {
      await setFavorite(userId, storeId, next.includes(storeId));
    } catch (error) {
      setFavoriteIds(favoriteIds);
      throw error;
    }
    return 'ok';
  }, [demo, userId, favoriteIds]);

  return {
    demo,
    hasSession: Boolean(session),
    favoriteIds: demo || userId ? favoriteIds : [],
    isFavorite: (storeId) => Boolean(demo || userId)
      && favoriteIds.includes(storeId),
    toggle,
  };
}

