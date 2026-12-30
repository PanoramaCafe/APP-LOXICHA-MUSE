// Corazón de favorito de la cuenta de cliente. El marketplace lo consume
// solo por el index público de este módulo. Sin cuenta (modo real) invita
// a crearla; en demo guarda favoritos locales etiquetados.
import { useState } from 'react';
import type { FavoritesState } from './hooks';
import './cuenta.css';

export function FavoriteButton({ storeId, storeName, storeSlug, favorites, onNeedsLogin }: {
  storeId: string;
  storeName: string;
  storeSlug?: string;
  favorites: FavoritesState;
  onNeedsLogin: () => void;
}) {
  const active = favorites.isFavorite(storeId);
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={`favorite-btn${active ? ' active' : ''}`}
      aria-pressed={active}
      aria-label={active
        ? `Quitar ${storeName} de favoritos`
        : `Guardar ${storeName} en favoritos`}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        favorites.toggle(storeId, { slug: storeSlug ?? '', name: storeName })
          .then((result) => { if (result === 'login') onNeedsLogin(); })
          .catch(() => undefined)
          .finally(() => setBusy(false));
      }}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"
        fill={active ? 'currentColor' : 'none'} stroke="currentColor"
        strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 20.5 4.8 13a4.6 4.6 0 0 1 6.5-6.5l.7.7.7-.7a4.6 4.6 0 0 1 6.5 6.5z" />
      </svg>
    </button>
  );
}
