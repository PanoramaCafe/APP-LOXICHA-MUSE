// Tarjetas compartidas del marketplace público (tienda, producto,
// promociones y esqueleto de carga). Viven fuera de Marketplace.tsx para
// que la primera pantalla de comida no arrastre todo el módulo de tienda
// (carrito, checkout y reservas) en la carga inicial móvil.
import { Link } from 'react-router-dom';
import {
  canBookAppointments, canBuyTickets, canReserveLodging,
  FULFILLMENT_SHORT_LABELS, hasCapability, offeredFulfillments,
  sectorLabel, storeActionChips,
  type MarketProduct, type MarketStore,
} from './services';
import { FavoriteButton } from '../cuenta-cliente/FavoriteButton';
import type { FavoritesState } from '../cuenta-cliente/hooks';
import { Icon } from '../../shared/icons';
import { iconForCategory, iconForSector } from '../../shared/categoryIcon';
import { money } from './format';
import './Marketplace.css';

export function StoreBadge({ store }: { store: MarketStore }) {
  return (
    <span className={`market-open-badge ${store.isOpen ? 'open' : 'closed'}`}>
      <span aria-hidden="true" className="market-dot" />
      {store.isOpen ? 'Abierto' : 'Cerrado'}
    </span>
  );
}

export function StoreCard({ store, favorites, onNeedsLogin }: {
  store: MarketStore;
  favorites: FavoritesState;
  onNeedsLogin: () => void;
}) {
  const place = [store.locality, store.municipality].filter(Boolean).join(', ');
  return (
    <article className="market-store-card-wrap">
      <Link className="market-store-card" to={`/marketplace/${store.slug}`}>
        <span className={`market-store-art${store.coverImageUrl || store.logoImageUrl ? ' has-photo' : ' no-photo'}`} aria-hidden="true">
          <Icon name={iconForSector(store.sector)} size={34} />
          {(store.coverImageUrl || store.logoImageUrl) && (
            <img src={store.coverImageUrl ?? store.logoImageUrl ?? ''}
              alt="" loading="lazy" decoding="async" />
          )}
        </span>
        <span className="market-store-body">
          <span className="market-store-top">
            <strong>{store.name}</strong>
            <StoreBadge store={store} />
          </span>
          <span className="market-store-meta">
            {sectorLabel(store.sector)}{place ? ` · ${place}` : ''}
            {store.isOpen && hasCapability(store, 'pedidos')
              && store.prepTimeMinutes !== null
              ? ` · Preparación aprox. ${store.prepTimeMinutes} min` : ''}
          </span>
          {store.description && <span className="market-store-desc">{store.description}</span>}
          {(store.openLabel || store.schedule) && (
            <span className="market-store-schedule">
              {store.openLabel ?? store.schedule}
              {store.openLabel && store.schedule ? ` · ${store.schedule}` : ''}
            </span>
          )}
          {canBookAppointments(store) && (
            <span className="market-requests-badge">
              Agendar cita en línea
            </span>
          )}
          {canReserveLodging(store) && (
            <span className="market-requests-badge">
              Reservar en línea
            </span>
          )}
          {canBuyTickets(store) && (
            <span className="market-requests-badge">
              Comprar boletos en línea
            </span>
          )}
          {store.isOpen && hasCapability(store, 'pedidos')
            && store.acceptsPublicRequests && (
            <span className="market-requests-badge">
              Acepta pedidos en línea
              {offeredFulfillments(store).length > 0
                ? ` · ${offeredFulfillments(store)
                  .map((f) => FULFILLMENT_SHORT_LABELS[f]).join(' · ')}`
                : ''}
              {store.offersDelivery
                ? ` · Envío ${money(store.deliveryFee)}` : ''}
            </span>
          )}
        </span>
      </Link>
      <span className="market-favorite-slot">
        <FavoriteButton
          storeId={store.id} storeName={store.name} storeSlug={store.slug}
          favorites={favorites} onNeedsLogin={onNeedsLogin}
        />
      </span>
    </article>
  );
}

/**
 * Tarjeta horizontal de «Negocios de tu comunidad» (primera pantalla
 * aprobada 30-dic-2026): portada real o bloque cálido con icono del
 * giro, insignia Abierto/Cerrado real, nombre, giro/localidad y chip
 * de acción real según perfil por giro. Sin foto no se finge foto;
 * sin acción en línea no hay chip.
 */
export function CommunityStoreCard({ store, favorites, onNeedsLogin }: {
  store: MarketStore;
  favorites: FavoritesState;
  onNeedsLogin: () => void;
}) {
  const place = [store.locality, store.municipality].filter(Boolean).join(', ');
  const chips = storeActionChips(store);
  const photo = store.coverImageUrl ?? store.logoImageUrl;
  return (
    <article className="community-card">
      <Link className="community-main" to={`/marketplace/${store.slug}`}>
        <span
          className={`community-cover${photo ? ' has-photo' : ' no-photo'}`}
          aria-hidden="true"
        >
          <span className="community-cover-icon">
            <Icon name={iconForSector(store.sector)} size={40} />
          </span>
          {photo && (
            <img src={photo} alt="" loading="lazy" decoding="async" />
          )}
        </span>
        <span className="community-badge">
          <StoreBadge store={store} />
        </span>
        <span className="community-body">
          <strong className="community-name">{store.name}</strong>
          <span className="market-store-meta">
            {sectorLabel(store.sector)}{place ? ` · ${place}` : ''}
          </span>
          {store.openLabel && (
            <span className="market-store-schedule">{store.openLabel}</span>
          )}
          {chips.length > 0 && (
            <span className="community-chips">
              {chips.map((chip) => (
                <span key={chip} className="market-requests-badge">
                  {chip}
                </span>
              ))}
            </span>
          )}
        </span>
      </Link>
      <span className="community-favorite-slot">
        <FavoriteButton
          storeId={store.id} storeName={store.name} storeSlug={store.slug}
          favorites={favorites} onNeedsLogin={onNeedsLogin}
        />
      </span>
    </article>
  );
}

/** Esqueletos de carga (sin inventar datos mientras llega el catálogo). */
export function MarketSkeleton({ label }: { label: string }) {
  return (
    <section className="market-skeleton" aria-busy="true" aria-label={label}>
      <span className="sr-only">{label}</span>
      <div className="skeleton-block skeleton-cover" aria-hidden="true" />
      <div className="skeleton-block skeleton-search" aria-hidden="true" />
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="skeleton-row" aria-hidden="true">
          <span className="skeleton-lines">
            <span className="skeleton-block skeleton-line wide" />
            <span className="skeleton-block skeleton-line" />
            <span className="skeleton-block skeleton-line short" />
          </span>
          <span className="skeleton-block skeleton-thumb" />
        </div>
      ))}
    </section>
  );
}

/** Foto cuadrada del producto o icono discreto de su categoría. */
export function ProductThumb({ product, categoryName, large = false }: {
  product: MarketProduct;
  categoryName?: string | null;
  large?: boolean;
}) {
  return (
    <span
      className={`market-thumb${large ? ' large' : ''}${product.imageUrl ? ' has-photo' : ' no-photo'}`}
      aria-hidden="true"
    >
      <Icon name={iconForCategory(categoryName ?? product.name)}
        size={large ? 64 : 36} />
      {product.imageUrl && (
        <img src={product.imageUrl} alt="" loading="lazy" decoding="async" />
      )}
    </span>
  );
}

/** Carrusel de promociones: solo promociones reales vigentes. */
export function PromoCarousel({ items }: {
  items: {
    id: string; title: string; detail: string; href?: string;
  }[];
}) {
  if (items.length === 0) return null;
  return (
    <section aria-label="Promociones vigentes">
      <h2 className="market-section-title">Promociones</h2>
      <div className="market-promo-carousel">
        {items.map((item) => {
          const body = (
            <>
              <span className="market-promo-ico" aria-hidden="true">
                <Icon name="promocion" size={22} />
              </span>
              <span className="market-promo-text">
                <strong>{item.title}</strong>
                <small>{item.detail}</small>
              </span>
            </>
          );
          return item.href
            ? (
              <Link key={item.id} className="market-promo-card" to={item.href}>
                {body}
              </Link>
            )
            : (
              <article key={item.id} className="market-promo-card">{body}</article>
            );
        })}
      </div>
    </section>
  );
}
