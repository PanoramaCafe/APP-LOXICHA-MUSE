// Módulo marketplace (público, sin login): descubrimiento, carrito de una
// sola tienda, checkout con forma de entrega y seguimiento del pedido
// (docs/FLUJO_PEDIDO_CLIENTE.md). Estilo app de delivery, mobile-first.
// En la app NO se cobra nada: el negocio acepta el pedido y el pago se hace
// al recibirlo (efectivo, terminal del negocio o transferencia directa
// verificada por el negocio). En demo el envío es simulado y etiquetado.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  activePromotions, canBookAppointments, canBuyTickets,
  canRequestFromStore, canReserveLodging, cartConflict,
  cartCount, cartGroupQuantity, cartGroupTotal, cartLineDetails,
  cartLineKey, cartQuantityOf, cartTotal,
  customerStatusLabel, updateCartLineChoices,
  deliveryFeeFor, normalizeExtraIds, toggleCartLineExtra,
  demoMarketCatalog, demoMarketSearchItems, DEMO_MARKET_STORES,
  fetchMarketCatalog, fetchMarketSearchItems,
  fetchMarketStores, filterMarketStores, FULFILLMENT_LABELS,
  FULFILLMENT_SHORT_LABELS, initialCartForProduct, loadStoredCart,
  marketMunicipalities, marketSectors, marketFromPrice,
  featuredProducts, offeredFulfillments,
  PAYMENT_METHOD_DESCRIPTIONS, saveStoredCart,
  searchMarketItems, searchScore,
  MARKET_SEARCH_KIND_LABEL,
  sectorGroup, PAYMENT_METHOD_LABELS, sectorLabel, setCartNote,
  setCartQuantity, submitPublicRequest, validatePublicRequest,
  type CartLine, type ChoiceSelection, type FulfillmentType,
  type MarketCatalog, type MarketProduct, type MarketSearchItem,
  type MarketStore,
  type PublicPaymentMethod,
  type PublicRequestResult, type PublicRequestStatus, type StoredCart,
} from './services';
import { OrderStatusCard, OrderTracking } from './OrderTracking';
import {
  AppointmentBooking, AppointmentTracking,
} from './AppointmentBooking';
import { LodgingBooking, LodgingTracking } from './LodgingBooking';
import { EventBooking, EventTracking } from './EventBooking';
import { isAgendaSector } from '../../domain/agenda';
import {
  isEventSector, isLodgingSector,
} from '../../domain/alojamientoEventos';
import { telLink, whatsappLink } from '../../domain/orderFlow';
import { Icon } from '../../shared/icons';
import { useSession } from '../../shared/auth';
import {
  FavoriteButton, getMyCustomerProfile, useFavorites,
  type FavoritesState,
} from '../cuenta-cliente';
import { friendlyError, money } from './format';
import { catalogLabel } from '../../shared/catalogLabels';
import { ChoiceGroupSelector } from '../../shared/ChoiceGroupSelector';
import { iconForCategory, iconForSector } from '../../shared/categoryIcon';
import {
  activeChoiceGroups, choicesPrice, validateChoiceSelections,
} from '../../domain/choiceGroups';
import './Marketplace.css';

/** Errores de la RPC: ya vienen en español y accionables; se conservan. */
function friendlyRequestError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/create_public_request|get_public_request_status|does not exist|schema cache/i.test(message)) {
    return 'Los pedidos en línea aún no están activados en el servidor. Inténtalo más tarde o visita el negocio.';
  }
  if (/fetch|network|failed/i.test(message)) {
    return 'No se pudo conectar. Revisa tu conexión y vuelve a intentarlo: si el pedido sí llegó, el reintento no lo duplica.';
  }
  if (/cerrada|no acepta|ya no está disponible|teléfono|nombre|método|cantidad|máximo|varios pedidos|muchos pedidos|variante|opción|extra|elección|elegir|salsa|sabor|Agrega|total del pedido|clave de envío|no está disponible|sucursal|entrega|dirección|mínimo|nota|mesa|referencias/i.test(message)) {
    return message;
  }
  return 'No se pudo enviar el pedido. Inténtalo de nuevo; tu carrito se conservó.';
}

function newIdempotencyKey(): string {
  return globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `req-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}
const demoFolio = (): string =>
  `DEMO-${Math.floor(1000 + Math.random() * 9000)}`;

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
              alt="" loading="lazy" />
          )}
        </span>
        <span className="market-store-body">
          <span className="market-store-top">
            <strong>{store.name}</strong>
            <StoreBadge store={store} />
          </span>
          <span className="market-store-meta">
            {sectorLabel(store.sector)}{place ? ` · ${place}` : ''}
            {store.isOpen && store.prepTimeMinutes !== null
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
          {store.isOpen && store.acceptsPublicRequests && (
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
        <img src={product.imageUrl} alt="" loading="lazy" />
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

export function MarketplacePage() {
  const [searchParams] = useSearchParams();
  // key por parámetros: llegar desde un bloque de giro o una búsqueda de
  // la primera pantalla reinicia los filtros con esos valores.
  return (
    <MarketplaceInner
      key={searchParams.toString()}
      paramQuery={searchParams.get('q') ?? ''}
      paramGroup={searchParams.get('grupo')}
    />
  );
}

function MarketplaceInner({ paramQuery, paramGroup }: {
  paramQuery: string;
  paramGroup: string | null;
}) {
  const demo = !isSupabaseConfigured;
  const favorites = useFavorites();
  const navigate = useNavigate();
  const [result, setResult] = useState<{ attempt: number; stores: MarketStore[] | null; error: string | null }>(
    { attempt: -1, stores: demo ? DEMO_MARKET_STORES : null, error: null },
  );
  const [attempt, setAttempt] = useState(0);
  const stores = demo ? DEMO_MARKET_STORES : (result.attempt === attempt ? result.stores : null);
  const error = demo || result.attempt !== attempt ? null : result.error;
  const [query, setQuery] = useState(paramQuery);
  const [group, setGroup] = useState<string | null>(
    sectorGroup(paramGroup) ? paramGroup : null);
  const [sector, setSector] = useState<string | null>(null);
  const [municipality, setMunicipality] = useState<string | null>(null);
  const [onlyOpen, setOnlyOpen] = useState(false);
  // Búsqueda entre establecimientos (Bloque H): se carga una sola vez al
  // empezar a buscar; en demo son datos de ejemplo etiquetados.
  const [searchItems, setSearchItems] = useState<MarketSearchItem[] | null>(
    demo ? demoMarketSearchItems() : null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const searchingItems = query.trim().length >= 2;
  useEffect(() => {
    if (demo || !searchingItems || searchItems !== null) return;
    let cancelled = false;
    fetchMarketSearchItems(stores ?? undefined)
      .then((items) => { if (!cancelled) setSearchItems(items); })
      .catch(() => {
        if (!cancelled) {
          setSearchError('No se pudo buscar entre establecimientos; '
            + 'la búsqueda de tiendas sigue disponible.');
          setSearchItems([]);
        }
      });
    return () => { cancelled = true; };
  }, [demo, searchingItems, searchItems, stores]);
  const itemResults = useMemo(
    () => (searchingItems && searchItems
      ? searchMarketItems(searchItems, query, { municipality })
      : []),
    [searchingItems, searchItems, query, municipality],
  );

  useEffect(() => {
    if (demo) return;
    let cancelled = false;
    fetchMarketStores()
      .then((rows) => { if (!cancelled) setResult({ attempt, stores: rows, error: null }); })
      .catch((err) => { if (!cancelled) setResult({ attempt, stores: null, error: friendlyError(err) }); });
    return () => { cancelled = true; };
  }, [demo, attempt]);

  const visible = useMemo(
    () => (stores
      ? filterMarketStores(stores, { query, sector, group, municipality, onlyOpen })
      : []),
    [stores, query, sector, group, municipality, onlyOpen],
  );
  const activeGroup = sectorGroup(group);
  const openCount = stores?.filter((s) => s.isOpen).length ?? 0;

  return (
    <main className="market-page">
      <header className="market-header">
        <div className="market-header-row">
          <Link className="market-back" to="/"><Icon name="atras" size={18} /> Comida</Link>
          {demo && <span className="market-demo-badge">Demostración · tiendas de ejemplo</span>}
          <Link className="market-account-link" to="/cuenta">
            <Icon name="personal" size={18} /> Mi cuenta
          </Link>
        </div>
        <h1>{activeGroup ? activeGroup.label : 'Tiendas cerca de ti'}</h1>
        <p className="market-subtitle">
          {stores
            ? openCount > 0
              ? `${openCount} ${openCount === 1 ? 'tienda abierta' : 'tiendas abiertas'} en tu zona`
              : 'Descubre los negocios de tu comunidad'
            : 'Descubre los negocios de tu comunidad'}
        </p>
        <label className="market-search">
          <Icon name="buscar" />
          <span className="sr-only">Buscar productos, servicios y tiendas</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Busca tacos, dentista, hotel, papelería…"
          />
        </label>
      </header>

      {stores && stores.length > 0 && (
        <>
          <div className="market-chips" role="group" aria-label="Filtrar por giro">
            <button
              type="button" className={!sector && !group ? 'active' : ''}
              onClick={() => { setSector(null); setGroup(null); }}
            >
              Todos
            </button>
            {activeGroup && (
              <button type="button" className="active" onClick={() => setGroup(null)}>
                {activeGroup.label} ×
              </button>
            )}
            {marketSectors(stores).map((value) => (
              <button
                key={value} type="button"
                className={sector === value ? 'active' : ''}
                onClick={() => setSector(sector === value ? null : value)}
              >
                {sectorLabel(value)}
              </button>
            ))}
            <button
              type="button" className={onlyOpen ? 'active' : ''}
              aria-pressed={onlyOpen}
              onClick={() => setOnlyOpen(!onlyOpen)}
            >
              Solo abiertas
            </button>
          </div>
          {marketMunicipalities(stores).length > 1 && (
            <div className="market-chips" role="group" aria-label="Filtrar por municipio">
              <button
                type="button" className={!municipality ? 'active' : ''}
                onClick={() => setMunicipality(null)}
              >
                Todos los municipios
              </button>
              {marketMunicipalities(stores).map((value) => (
                <button
                  key={value} type="button"
                  className={municipality === value ? 'active' : ''}
                  onClick={() => setMunicipality(municipality === value ? null : value)}
                >
                  {value}
                </button>
              ))}
            </div>
          )}
        </>
      )}

      {error && (
        <section className="market-state" role="alert">
          <h2>Algo salió mal</h2>
          <p>{error}</p>
          <button type="button" className="market-primary-btn" onClick={() => setAttempt(attempt + 1)}>
            Reintentar
          </button>
        </section>
      )}

      {!error && stores === null && (
        <MarketSkeleton label="Cargando tiendas…" />
      )}

      {!error && stores !== null && visible.length === 0 && (
        <section className="market-state">
          <h2>Aún no hay tiendas abiertas en tu zona</h2>
          <p>
            {stores.length === 0
              ? 'Todavía ningún negocio activó su tienda pública. Vuelve pronto: cada negocio decide cuándo aparecer aquí.'
              : activeGroup
                ? `Aún no hay negocios de ${activeGroup.label.toLowerCase()} en tu zona. Prueba con otro giro o vuelve pronto.`
                : 'Ninguna tienda coincide con tu búsqueda. Prueba con otro giro o municipio.'}
          </p>
          {stores.length > 0 && (
            <button
              type="button" className="market-primary-btn"
              onClick={() => { setQuery(''); setSector(null); setGroup(null); setMunicipality(null); setOnlyOpen(false); }}
            >
              Ver todas las tiendas
            </button>
          )}
        </section>
      )}

      {searchingItems && (
        <section aria-label="Resultados entre establecimientos">
          <h2 className="market-section-title">
            Productos y servicios cerca de ti
          </h2>
          {searchError && (
            <p className="market-note" role="note">{searchError}</p>
          )}
          {!searchError && searchItems === null && (
            <p className="market-note" role="status">
              Buscando entre establecimientos…
            </p>
          )}
          {!searchError && searchItems !== null && itemResults.length === 0 && (
            <p className="market-note" role="note">
              Ningún producto o servicio coincide con «{query.trim()}»
              {municipality ? ` en ${municipality}` : ''}. Prueba con otra
              palabra o revisa las tiendas de abajo.
            </p>
          )}
          <div className="food-products">
            {itemResults.map((item) => {
              const place = [item.store.locality, item.store.municipality]
                .filter(Boolean).join(', ');
              return (
                <article key={item.id} className="food-product-card">
                  <Link className="food-product-main" to={item.href}
                    aria-label={`Ver ${item.name} en ${item.store.name}`}>
                    <span className="food-product-body">
                      <strong className="market-product-name">{item.name}</strong>
                      {item.description && (
                        <small className="market-product-desc">
                          {item.description}
                        </small>
                      )}
                      <span className="market-store-meta">
                        {MARKET_SEARCH_KIND_LABEL[item.kind]}
                        {' · '}{item.store.name}
                        {place ? ` · ${place}` : ''}
                        {item.categoryName ? ` · ${item.categoryName}` : ''}
                        {' · '}{item.store.openLabel
                          ?? (item.store.isOpen ? 'Abierto' : 'Cerrado')}
                        {!item.available ? ' · No disponible' : ''}
                      </span>
                      {item.price !== null && (
                        <span className="market-price">
                          {item.priceSuffix === 'desde' ? 'desde ' : ''}
                          {money(item.price)}
                          {item.priceSuffix === 'por noche'
                            ? <small> / noche</small> : null}
                        </span>
                      )}
                    </span>
                  </Link>
                </article>
              );
            })}
          </div>
        </section>
      )}

      <section className="market-grid" aria-label="Tiendas">
        {visible.map((store) => (
          <StoreCard key={store.id} store={store} favorites={favorites}
            onNeedsLogin={() => navigate('/cuenta')} />
        ))}
      </section>

      <footer className="market-footer">
        <p>¿Tienes un negocio? Activa tu tienda pública desde Configuración en tu panel.</p>
        <Link to="/panel/panorama-cafe">Ir al panel de tu negocio</Link>
      </footer>
    </main>
  );
}

export function MarketplaceStorePage() {
  const { slug = '' } = useParams<{ slug: string }>();
  // key por tienda: el carrito y la confirmación no se arrastran entre tiendas.
  return <MarketplaceStoreInner key={slug} slug={slug} />;
}

/** Stepper «− 0 +» de una opción: al picar + se acumula en el carrito. */
function QuantityStepper({
  label, quantity, onChange, disabled = false,
}: {
  label: string;
  quantity: number;
  onChange: (quantity: number) => void;
  disabled?: boolean;
}) {
  return (
    <span className="market-stepper" role="group" aria-label={`Cantidad de ${label}`}>
      <button
        type="button" onClick={() => onChange(quantity - 1)}
        disabled={disabled || quantity <= 0}
        aria-label={`Quitar uno de ${label}`}
      >
        −
      </button>
      <strong aria-live="polite" aria-label={`${quantity} de ${label}`}>
        {quantity}
      </strong>
      <button
        type="button" onClick={() => onChange(quantity + 1)}
        disabled={disabled || quantity >= 99}
        aria-label={`Agregar uno de ${label}`}
      >
        +
      </button>
    </span>
  );
}

/**
 * Panel de producto desde abajo (vista cliente): foto grande o icono,
 * opciones con precio, extras, elecciones con reglas, notas, cantidad y
 * botón «Agregar · $total». También corrige una línea del carrito
 * (mode='edit', variante fija). Sin tienda abierta/aceptando pedidos se
 * ve la información pero no se agrega; precios siempre del catálogo.
 */
function ProductSheet({
  product, categoryName, canOrder, closedReason, mode,
  initialVariantId, initialSelections, initialExtraIds, initialComment,
  onCancel, onConfirm,
}: {
  product: MarketProduct;
  categoryName?: string | null;
  canOrder: boolean;
  closedReason: string;
  mode: 'add' | 'edit';
  initialVariantId: string | null;
  initialSelections: ChoiceSelection[];
  initialExtraIds: string[];
  initialComment: string;
  onCancel: () => void;
  onConfirm: (input: {
    variantId: string | null; selections: ChoiceSelection[];
    extraIds: string[]; comment: string; quantity: number;
  }) => void;
}) {
  const groups = activeChoiceGroups(product);
  const firstAvailable = product.variants.find((v) => v.available)
    ?? product.variants[0];
  const [variantId, setVariantId] = useState<string | null>(
    initialVariantId ?? firstAvailable?.id ?? null);
  const [selections, setSelections] = useState(initialSelections);
  const [extraIds, setExtraIds] = useState(initialExtraIds);
  const [comment, setComment] = useState(initialComment);
  const [quantity, setQuantity] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const variant = variantId
    ? product.variants.find((v) => v.id === variantId) : undefined;
  const extrasTotal = product.extras
    .filter((e) => extraIds.includes(e.id))
    .reduce((acc, e) => acc + e.price, 0);
  const unitPrice = Math.round(((variant ? variant.price : product.price)
    + extrasTotal + choicesPrice(groups, selections)) * 100) / 100;
  const total = Math.round(unitPrice * quantity * 100) / 100;
  const orderable = canOrder && product.available
    && (product.variants.length === 0 || !!variant?.available);
  const confirm = () => {
    const errors = validateChoiceSelections(
      product.name, groups, variantId, selections);
    if (errors.length > 0) {
      setError(errors[0]);
      return;
    }
    onConfirm({ variantId, selections, extraIds, comment, quantity });
  };
  return (
    <div className="market-choice-overlay" role="presentation"
      onClick={onCancel}>
      <section
        className="market-choice-sheet market-product-sheet"
        role="dialog" aria-modal="true"
        aria-label={variant
          ? `${product.name} · ${variant.name}` : product.name}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); }}
      >
        <div className="market-sheet-art">
          <ProductThumb product={product} categoryName={categoryName} large />
          <button type="button" className="market-sheet-close"
            aria-label="Cerrar" onClick={onCancel}>
            ×
          </button>
          {product.featured && (
            <span className="market-featured-badge">
              <Icon name="estrella" size={14} /> Destacado
            </span>
          )}
        </div>
        <div className="market-sheet-body">
          <div className="market-choice-head">
            <strong>{product.name}</strong>
            <span className="market-price">
              {product.variants.length > 0 || groups.length > 0
                ? `desde ${money(marketFromPrice(product))}`
                : money(product.price)}
            </span>
          </div>
          {product.description && (
            <p className="market-sheet-desc">{product.description}</p>
          )}
          {!product.available && (
            <p className="market-closed-note" role="note">
              Este producto no está disponible en este momento.
            </p>
          )}
          {product.available && !canOrder && (
            <p className="market-closed-note" role="note">{closedReason}</p>
          )}

          {product.variants.length > 0 && (
            <fieldset className="market-extras market-variant-picker">
              <legend>Elige tu opción</legend>
              {product.variants.map((option) => (
                <label key={option.id}
                  className={`market-extra-row${option.available ? '' : ' unavailable'}${variantId === option.id ? ' selected' : ''}`}>
                  <input
                    type="radio" name={`variante-${product.id}`}
                    checked={variantId === option.id}
                    disabled={!option.available || mode === 'edit'}
                    onChange={() => {
                      setVariantId(option.id);
                      setError(null);
                    }}
                  />
                  <span>{option.name}</span>
                  <strong>{money(option.price)}</strong>
                  {!option.available && <small>No disponible</small>}
                </label>
              ))}
              {mode === 'edit' && (
                <p className="market-extras-help">
                  Para cambiar de opción, quita esta línea del carrito y
                  agrega la otra desde el menú.
                </p>
              )}
            </fieldset>
          )}

          <ChoiceGroupSelector
            groups={groups} variantId={variantId} selections={selections}
            productName={product.name}
            formatPrice={(price) => money(price)}
            disabled={!orderable}
            onChange={(next) => { setSelections(next); setError(null); }}
          />

          {product.extras.length > 0 && (
            <fieldset className="market-extras">
              <legend>Extras (precio adicional por unidad)</legend>
              {product.extras.map((extra) => {
                const checked = extraIds.includes(extra.id);
                return (
                  <label key={extra.id}
                    className={`market-extra-row${extra.available ? '' : ' unavailable'}${checked ? ' selected' : ''}`}>
                    <input
                      type="checkbox" checked={checked}
                      disabled={!orderable || (!extra.available && !checked)}
                      onChange={() => setExtraIds(normalizeExtraIds(checked
                        ? extraIds.filter((id) => id !== extra.id)
                        : [...extraIds, extra.id]))}
                    />
                    <span>{extra.name}</span>
                    <strong>+{money(extra.price)}</strong>
                    {!extra.available && <small>No disponible</small>}
                  </label>
                );
              })}
            </fieldset>
          )}

          {orderable && (
            <label className="market-group-comment">
              Notas para el negocio (opcional)
              <input
                type="text" value={comment} maxLength={200}
                placeholder="Ej. sin cebolla, bien dorada…"
                onChange={(e) => setComment(e.target.value)}
              />
            </label>
          )}

          {error && (
            <p className="market-form-errors" role="alert">{error}</p>
          )}

          <div className="market-choice-actions">
            {orderable && mode === 'add' && (
              <QuantityStepper
                label={product.name} quantity={quantity}
                onChange={(next) => setQuantity(
                  Math.min(99, Math.max(1, next)))}
              />
            )}
            {orderable ? (
              <button type="button" className="market-primary-btn"
                onClick={confirm}>
                {mode === 'add'
                  ? `Agregar${quantity > 1 ? ` ${quantity}` : ''} · ${money(total)}`
                  : `Guardar cambios · ${money(unitPrice)} c/u`}
              </button>
            ) : (
              <button type="button" className="market-secondary-btn"
                onClick={onCancel}>
                Cerrar
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}

function MarketplaceStoreInner({ slug }: { slug: string }) {
  const [searchParams] = useSearchParams();
  const requestedProductId = searchParams.get('producto');
  const demo = !isSupabaseConfigured;
  const favorites = useFavorites();
  const navigate = useNavigate();
  const { session } = useSession();
  const [result, setResult] = useState<{
    key: string; catalog: MarketCatalog | null | undefined; error: string | null;
  }>({ key: '', catalog: undefined, error: null });
  const [attempt, setAttempt] = useState(0);
  const key = `${slug}:${attempt}`;
  const catalog = demo ? demoMarketCatalog(slug)
    : (result.key === key ? result.catalog : undefined);
  const error = demo || result.key !== key ? null : result.error;
  const [menuQuery, setMenuQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string | null>(null);

  // Carrito de UNA sola tienda, persistido: si hay productos de otra
  // tienda, agregar aquí pide confirmar vaciar ese carrito (nunca mezcla).
  const [initialStoredCart] = useState<StoredCart | null>(
    () => loadStoredCart());
  const [otherCart, setOtherCart] = useState<StoredCart | null>(
    () => cartConflict(initialStoredCart, slug));
  const [cartState, setCartState] = useState<CartLine[] | null>(
    () => (initialStoredCart?.storeSlug === slug
      ? initialStoredCart.lines : null));
  const [pendingAdd, setPendingAdd] = useState<{
    productId: string; variantId?: string | null; quantity: number;
    label: string; extraIds?: string[]; note?: string;
    choices?: ChoiceSelection[];
  } | null>(null);
  // Panel de producto desde abajo: al tocar un producto, al agregar uno
  // con opciones/extras/elecciones o al corregir una línea del carrito.
  // Llegar con ?producto= lo abre directo (además del carrito sembrado
  // si es simple, como antes).
  const [productSheet, setProductSheet] = useState<{
    productId: string; variantId: string | null;
    mode: 'add' | 'edit'; lineKey?: string;
    selections: ChoiceSelection[]; extraIds: string[]; comment: string;
  } | null>(requestedProductId ? {
    productId: requestedProductId, variantId: null, mode: 'add',
    selections: [], extraIds: [], comment: '',
  } : null);
  // Último producto agregado con «+» directo: animación corta del contador.
  const [lastAddedId, setLastAddedId] = useState<string | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [selectedMethod, setSelectedMethod] = useState<PublicPaymentMethod | ''>('');
  const [selectedFulfillment, setSelectedFulfillment] =
    useState<FulfillmentType | ''>('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [deliveryReferences, setDeliveryReferences] = useState('');
  const [tableLabel, setTableLabel] = useState('');
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<
    (PublicRequestResult & {
      demoSimulated: boolean;
      demoStatus?: PublicRequestStatus;
    }) | null
  >(null);
  // Clave de idempotencia ligada al contenido: reintentar lo mismo no
  // duplica; cambiar el carrito/datos genera una clave nueva.
  const idempotencyRef = useRef<{ key: string; fingerprint: string } | null>(null);

  // Llegada desde la primera pantalla (?producto=): el producto queda
  // agregado si la tienda acepta pedidos y no hay carrito de otra tienda;
  // si lo hay, se pide confirmación antes de vaciarlo (ver pendingAdd).
  const seededCart = catalog && !otherCart
    ? initialCartForProduct(catalog, requestedProductId)
    : [];
  const cart = cartState ?? seededCart;
  const setCart = (
    next: CartLine[] | ((current: CartLine[]) => CartLine[]),
  ) => {
    setCartState((current) => (typeof next === 'function'
      ? next(current ?? seededCart)
      : next));
  };

  // Persistencia del carrito de esta tienda (sin pisar el de otra).
  const cartStoreName = catalog?.store.name ?? slug;
  useEffect(() => {
    if (cart.length > 0) {
      saveStoredCart({ storeSlug: slug, storeName: cartStoreName, lines: cart });
    } else if (!otherCart) {
      saveStoredCart(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, slug, cartStoreName]);

  const sessionUserId = session?.user.id ?? null;
  useEffect(() => {
    if (demo || !sessionUserId) return;
    let cancelled = false;
    getMyCustomerProfile(sessionUserId)
      .then((profile) => {
        if (cancelled || !profile) return;
        setCustomerName((current) => current || profile.displayName);
        setCustomerPhone((current) => current || profile.phone);
      })
      .catch(() => undefined); // sin perfil aún: se llena a mano, sin fingir
    return () => { cancelled = true; };
  }, [demo, sessionUserId]);

  // Carrusel de categorías: marca la sección visible al desplazarse.
  const catalogReady = !!catalog;
  useEffect(() => {
    if (!catalogReady || typeof IntersectionObserver === 'undefined') {
      return undefined;
    }
    const sections = document.querySelectorAll(
      '.market-category[id^="categoria-"]');
    if (sections.length === 0) return undefined;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          setActiveCategory(entry.target.id.replace('categoria-', ''));
        }
      }
    }, { rootMargin: '-140px 0px -65% 0px' });
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [catalogReady, menuQuery]);

  useEffect(() => {
    if (demo) return;
    let cancelled = false;
    fetchMarketCatalog(slug)
      .then((found) => { if (!cancelled) setResult({ key, catalog: found, error: null }); })
      .catch((err) => { if (!cancelled) setResult({ key, catalog: undefined, error: friendlyError(err) }); });
    return () => { cancelled = true; };
  }, [demo, slug, key]);

  if (error) {
    return (
      <main className="market-page">
        <Link className="market-back" to="/marketplace"><Icon name="atras" size={18} /> Todas las tiendas</Link>
        <section className="market-state" role="alert">
          <h2>Algo salió mal</h2>
          <p>{error}</p>
          <button type="button" className="market-primary-btn" onClick={() => setAttempt(attempt + 1)}>
            Reintentar
          </button>
        </section>
      </main>
    );
  }

  if (catalog === undefined) {
    return (
      <main className="market-page">
        <Link className="market-back" to="/marketplace"><Icon name="atras" size={18} /> Todas las tiendas</Link>
        <MarketSkeleton label="Cargando tienda…" />
      </main>
    );
  }

  if (catalog === null) {
    return (
      <main className="market-page">
        <Link className="market-back" to="/marketplace"><Icon name="atras" size={18} /> Todas las tiendas</Link>
        <section className="market-state">
          <h2>Esta tienda no está disponible</h2>
          <p>Puede que aún no active su tienda pública o que la dirección haya cambiado.</p>
          <Link className="market-primary-btn" to="/marketplace">Ver tiendas abiertas</Link>
        </section>
      </main>
    );
  }

  const { store } = catalog;
  const place = [store.locality, store.municipality, store.state].filter(Boolean).join(', ');
  const promotions = activePromotions(catalog.promotions);
  const menuNeedle = menuQuery.trim();
  const matchesMenu = (p: (typeof catalog.products)[number]) => !menuNeedle
    || searchScore(menuNeedle, {
      name: p.name,
      extra: [p.description ?? '',
        ...p.variants.map((v) => v.name)].join(' '),
    }) > 0;
  const groupedProducts = [
    ...catalog.categories.map((cat) => ({
      id: cat.id, name: cat.name,
      items: catalog.products.filter(
        (p) => p.categoryId === cat.id && matchesMenu(p)),
    })),
    {
      id: 'sin-categoria', name: 'Otros',
      items: catalog.products.filter((p) => matchesMenu(p)
        && !catalog.categories.some((c) => c.id === p.categoryId)),
    },
  ].filter((group) => group.items.length > 0);
  const products = groupedProducts.flatMap((group) => group.items);
  const canOrder = canRequestFromStore(store);
  // Bloque E: giro de agenda = «Agendar cita» en vez de carrito; otro
  // giro con agenda activada conserva su catálogo y suma la sección.
  const agenda = catalog.agenda
    ?? { available: false, services: [], professionals: [] };
  const bookable = canBookAppointments(store);
  const agendaSector = isAgendaSector(store.sector);
  // Bloque F: giro de alojamiento/eventos = «Reservar»/«Comprar
  // boletos» en vez de carrito; otro giro con el módulo conserva su
  // catálogo/carrito y suma la sección nueva.
  const lodging = catalog.lodging ?? { available: false, units: [] };
  const marketEvents = catalog.events ?? {
    available: false, events: [], sessions: [], ticketTypes: [],
    sessionTickets: [],
  };
  const reservable = canReserveLodging(store);
  const ticketable = canBuyTickets(store);
  const lodgingSector = isLodgingSector(store.sector);
  const eventSector = isEventSector(store.sector);
  const bookingSector = agendaSector || lodgingSector || eventSector;
  const showCatalog = !bookingSector || catalog.products.length > 0;
  const paymentMethod: PublicPaymentMethod = selectedMethod
    && store.paymentMethods.includes(selectedMethod)
    ? selectedMethod
    : store.paymentMethods[0];
  const cartLines = cartLineDetails(cart, catalog.products);
  const categoryNameOf = (product: MarketProduct) =>
    catalog.categories.find((c) => c.id === product.categoryId)?.name
    ?? null;
  const featured = featuredProducts(catalog.products);
  const offered = offeredFulfillments(store);
  const fulfillment: FulfillmentType = selectedFulfillment
    && offered.includes(selectedFulfillment)
    ? selectedFulfillment
    : (offered.includes('recoger') ? 'recoger' : (offered[0] ?? 'recoger'));
  const subtotal = cartTotal(cart, catalog.products);
  const fee = deliveryFeeFor(store, fulfillment);
  const total = Math.round((subtotal + fee) * 100) / 100;
  const requestedProduct = requestedProductId
    ? catalog.products.find((p) => p.id === requestedProductId) : undefined;

  const changeQuantity = (
    productId: string, variantId: string | null | undefined,
    quantity: number, label: string,
    extraIds: string[] = [], note = '',
    choices: ChoiceSelection[] = [],
  ) => {
    if (otherCart && cart.length === 0 && quantity > 0) {
      setPendingAdd({
        productId, variantId, quantity, label, extraIds, note, choices,
      });
      return;
    }
    setCart((current) => setCartQuantity(
      current, productId, quantity, variantId, extraIds, note, choices));
  };

  const openProductSheet = (
    product: MarketProduct, variantId: string | null = null,
  ) => {
    setProductSheet({
      productId: product.id, variantId, mode: 'add',
      selections: [], extraIds: [], comment: '',
    });
  };

  const confirmReplaceCart = () => {
    if (!pendingAdd) return;
    setOtherCart(null);
    setCartState(setCartQuantity(
      [], pendingAdd.productId, pendingAdd.quantity, pendingAdd.variantId,
      pendingAdd.extraIds ?? [], pendingAdd.note ?? '',
      pendingAdd.choices ?? []));
    setPendingAdd(null);
  };

  const submit = async () => {
    const errors = validatePublicRequest({
      customerName, customerPhone, paymentMethod, cart,
      products: catalog.products, store,
      fulfillmentType: fulfillment, deliveryAddress,
      deliveryReferences, tableLabel,
    });
    setFormErrors(errors);
    setSubmitError(null);
    if (errors.length > 0) return;

    if (demo) {
      // Envío simulado y etiquetado: no se guarda nada real en ningún lado.
      const folio = demoFolio();
      const demoStatus: PublicRequestStatus = {
        folio, status: 'solicitada', statusReason: '',
        paymentStatus: 'pendiente', subtotal, deliveryFee: fee, total,
        storeName: store.name, storeSlug: store.slug,
        paymentMethod, fulfillmentType: fulfillment,
        deliveryAddress: fulfillment === 'domicilio' ? deliveryAddress : null,
        deliveryReferences: fulfillment === 'domicilio'
          ? (deliveryReferences || null) : null,
        tableLabel: fulfillment === 'comer_dentro'
          ? (tableLabel || null) : null,
        prepTimeMinutes: store.prepTimeMinutes,
        contactPhone: store.contactPhone,
        contactWhatsapp: store.contactWhatsapp,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        items: cartLines.map((detail) => ({
          name: detail.product.name,
          variantName: detail.variant?.name,
          extras: detail.extras.map((e) => ({ name: e.name, price: e.price })),
          choices: detail.choices,
          note: detail.line.note || undefined,
          quantity: detail.line.quantity,
          unitPrice: detail.unitPrice,
          lineTotal: detail.lineTotal,
        })),
      };
      setConfirmation({
        folio,
        trackingCode: 'codigo-de-demostracion',
        subtotal, deliveryFee: fee, total,
        fulfillmentType: fulfillment,
        status: 'solicitada',
        paymentStatus: 'pendiente',
        storeName: store.name,
        createdAt: demoStatus.createdAt,
        idempotentReplay: false,
        demoSimulated: true,
        demoStatus,
      });
      setCart([]);
      idempotencyRef.current = null;
      return;
    }

    const fingerprint = JSON.stringify({
      slug, cart, customerName: customerName.trim(),
      customerPhone, paymentMethod, fulfillment,
      deliveryAddress, deliveryReferences, tableLabel,
    });
    if (!idempotencyRef.current
        || idempotencyRef.current.fingerprint !== fingerprint) {
      idempotencyRef.current = {
        key: newIdempotencyKey(),
        fingerprint,
      };
    }
    setSubmitting(true);
    try {
      const sent = await submitPublicRequest({
        storeSlug: slug,
        customerName,
        customerPhone,
        paymentMethod,
        cart,
        idempotencyKey: idempotencyRef.current.key,
        fulfillmentType: fulfillment,
        deliveryAddress,
        deliveryReferences,
        tableLabel,
      });
      setConfirmation({ ...sent, demoSimulated: false });
      setCart([]);
      idempotencyRef.current = null;
    } catch (err) {
      // Se conserva carrito y clave: reintentar el mismo envío no duplica.
      setSubmitError(friendlyRequestError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="market-page">
      <div className="market-header-row">
        <Link className="market-back" to="/marketplace"><Icon name="atras" size={18} /> Todas las tiendas</Link>
        <span className="market-header-actions">
          <FavoriteButton
            storeId={store.id} storeName={store.name} storeSlug={store.slug}
            favorites={favorites} onNeedsLogin={() => navigate('/cuenta')}
          />
          <Link className="market-account-link" to="/cuenta">
            <Icon name="personal" size={18} /> Mi cuenta
          </Link>
        </span>
      </div>

      <header className="market-store-head">
        <div className={`market-cover${store.coverImageUrl ? ' has-photo' : ' no-photo'}`} aria-hidden="true">
          <span className="market-cover-icon">
            <Icon name={iconForSector(store.sector)} size={72} />
          </span>
          {store.coverImageUrl && (
            <img src={store.coverImageUrl} alt="" />
          )}
        </div>
        <div className="market-store-identity">
          <span className={`market-logo${store.logoImageUrl ? ' has-photo' : ' no-photo'}`} aria-hidden="true">
            <Icon name={iconForSector(store.sector)} size={34} />
            {store.logoImageUrl && (
              <img src={store.logoImageUrl} alt="" />
            )}
          </span>
          <div className="market-store-title">
            <div className="market-store-top">
              <h1>{store.name}</h1>
              <StoreBadge store={store} />
            </div>
            <p className="market-store-meta">
              {sectorLabel(store.sector)}{place ? ` · ${place}` : ''}
              {store.openLabel ? ` · ${store.openLabel}` : ''}
              {store.schedule ? ` · ${store.schedule}` : ''}
            </p>
            <p className="market-store-chips">
              {store.isOpen && store.prepTimeMinutes !== null && (
                <span className="market-chip">
                  <Icon name="reloj" size={15} />
                  Preparación aprox. {store.prepTimeMinutes} min
                </span>
              )}
              {canOrder && (
                <span className="market-chip">Acepta pedidos en línea</span>
              )}
              {bookable && (
                <span className="market-chip">Agendar cita en línea</span>
              )}
              {offered.map((f) => (
                <span key={f} className="market-chip">
                  {FULFILLMENT_SHORT_LABELS[f]}
                </span>
              ))}
              {store.offersDelivery && (
                <span className="market-chip">
                  Envío {money(store.deliveryFee)}
                  {store.deliveryMinimum > 0
                    ? ` · Mínimo ${money(store.deliveryMinimum)}` : ''}
                </span>
              )}
            </p>
          </div>
        </div>
        {store.description && (
          <p className="market-store-desc">{store.description}</p>
        )}
        {store.offersDelivery && store.deliveryZones && (
          <p className="market-delivery-info">
            Zonas de reparto: {store.deliveryZones}
          </p>
        )}
        {(telLink(store.contactPhone)
          || whatsappLink(store.contactWhatsapp, '')) && (
          <p className="market-contact-actions">
            {telLink(store.contactPhone) && (
              <a className="market-secondary-btn"
                href={telLink(store.contactPhone) ?? undefined}>
                Llamar al negocio
              </a>
            )}
            {whatsappLink(
              store.contactWhatsapp,
              `Hola ${store.name}, tengo una duda.`) && (
              <a className="market-secondary-btn" target="_blank"
                rel="noreferrer"
                href={whatsappLink(
                  store.contactWhatsapp,
                  `Hola ${store.name}, tengo una duda.`) ?? undefined}>
                WhatsApp
              </a>
            )}
          </p>
        )}
        {demo && <span className="market-demo-badge">Demostración · tienda de ejemplo</span>}
      </header>

      {!canOrder && showCatalog
        && !(agendaSector && bookable)
        && !(lodgingSector && reservable)
        && !(eventSector && ticketable) && (
        <p className="market-closed-note" role="note">
          {!store.isOpen
            ? 'La tienda está cerrada en este momento: puedes ver su catálogo y precios, pero los pedidos se envían cuando abra.'
            : 'Esta tienda aún no acepta pedidos en línea: puedes ver su catálogo y precios, y tu compra se hace directamente en el negocio.'}
        </p>
      )}

      {bookable && (
        <AppointmentBooking
          store={store} agenda={agenda} demo={demo}
          initialName={customerName} initialPhone={customerPhone} />
      )}
      {reservable && (
        <section className="market-checkout" id="reservar"
          aria-label="Reservar alojamiento">
          <h2 className="market-section-title">Reservar</h2>
          <LodgingBooking store={store} lodging={lodging} demo={demo} />
        </section>
      )}
      {lodgingSector && !reservable && (
        <section className="market-checkout" id="reservar"
          aria-label="Reservar alojamiento">
          <h2 className="market-section-title">Reservar</h2>
          <p className="market-closed-note" role="note">
            {!lodging.available
              ? 'Las reservaciones en línea aún no están activadas en el servidor (falta aplicar la migración 020). Contacta directamente al negocio para reservar; no se muestra disponibilidad inventada.'
              : 'Este negocio aún no acepta reservaciones en línea. Contáctalo directamente para reservar.'}
          </p>
        </section>
      )}
      {ticketable && (
        <section className="market-checkout" id="boletos"
          aria-label="Comprar boletos">
          <h2 className="market-section-title">Comprar boletos</h2>
          <EventBooking store={store} events={marketEvents} demo={demo} />
        </section>
      )}
      {eventSector && !ticketable && (
        <section className="market-checkout" id="boletos"
          aria-label="Comprar boletos">
          <h2 className="market-section-title">Comprar boletos</h2>
          <p className="market-closed-note" role="note">
            {!marketEvents.available
              ? 'La venta de boletos en línea aún no está activada en el servidor (falta aplicar la migración 020). Contacta directamente al negocio; no se muestra cupo inventado.'
              : 'Este negocio aún no vende boletos en línea. Contáctalo directamente para comprar.'}
          </p>
        </section>
      )}
      {agendaSector && !bookable && (
        <section className="market-checkout" id="agendar"
          aria-label="Agendar cita">
          <h2 className="market-section-title">Agendar cita</h2>
          <p className="market-closed-note" role="note">
            {!agenda.available
              ? 'Las citas en línea aún no están activadas en el servidor (falta aplicar la migración 019). Contacta directamente al negocio para agendar; no se muestra disponibilidad inventada.'
              : 'Este negocio aún no acepta citas en línea. Contáctalo directamente para agendar tu cita.'}
          </p>
        </section>
      )}

      {otherCart && (
        <section className="market-cart-conflict" role="alertdialog"
          aria-label="Carrito de otra tienda">
          <strong>Tu carrito es de {otherCart.storeName}</strong>
          <p>
            Tienes {cartCount(otherCart.lines)}{' '}
            {cartCount(otherCart.lines) === 1 ? 'producto' : 'productos'} de
            esa tienda. Un pedido es de una sola tienda: para pedir aquí
            hay que vaciar ese carrito primero.
            {pendingAdd
              ? ` ¿Vaciarlo y agregar ${pendingAdd.label} de ${store.name}?`
              : requestedProduct && canOrder
                && requestedProduct.available
                && requestedProduct.variants.length === 0
                ? ` ¿Vaciarlo y agregar ${requestedProduct.name} de ${store.name}?`
                : ''}
          </p>
          <div className="market-contact-actions">
            {(pendingAdd || (requestedProduct && canOrder
              && requestedProduct.available
              && requestedProduct.variants.length === 0
              && requestedProduct.extras.length === 0)) && (
              <button type="button" className="market-primary-btn"
                onClick={() => {
                  if (pendingAdd) { confirmReplaceCart(); return; }
                  if (requestedProduct) {
                    setOtherCart(null);
                    setCartState([{
                      productId: requestedProduct.id,
                      variantId: null, extraIds: [], quantity: 1,
                    }]);
                  }
                }}>
                Vaciar ese carrito y agregar aquí
              </button>
            )}
            <Link className="market-secondary-btn"
              to={`/marketplace/${otherCart.storeSlug}`}>
              Conservar mi carrito de {otherCart.storeName}
            </Link>
            {pendingAdd && (
              <button type="button" className="market-secondary-btn"
                onClick={() => setPendingAdd(null)}>
                Cancelar
              </button>
            )}
          </div>
        </section>
      )}

      {showCatalog && <PromoCarousel items={promotions.map((promo) => ({
        id: promo.id,
        title: promo.discountType === 'porcentaje'
          ? `${promo.discountValue}% de descuento`
          : `${money(promo.discountValue)} de descuento`,
        detail: promo.description
          ? `${promo.name} · ${promo.description}` : promo.name,
      }))} />}

      {showCatalog && featured.length > 0 && !menuNeedle && (
        <section aria-label="Destacados">
          <h2 className="market-section-title">Destacados</h2>
          <div className="market-featured-carousel">
            {featured.map((product) => (
              <article key={product.id} className="market-featured-card">
                <button type="button" className="market-featured-main"
                  aria-label={`Ver ${product.name}`}
                  onClick={() => openProductSheet(product)}>
                  <ProductThumb product={product}
                    categoryName={categoryNameOf(product)} large />
                  <span className="market-featured-body">
                    <strong>{product.name}</strong>
                    {product.description && (
                      <small>{product.description}</small>
                    )}
                    <span className="market-price">
                      {product.variants.length > 0
                        || activeChoiceGroups(product).length > 0
                        ? `desde ${money(marketFromPrice(product))}`
                        : money(product.price)}
                    </span>
                  </span>
                </button>
                <button type="button" className="market-add-btn featured"
                  aria-label={canOrder
                    ? `Agregar ${product.name} a tu pedido`
                    : `Ver opciones de ${product.name}`}
                  onClick={() => {
                    const simple = product.variants.length === 0
                      && product.extras.length === 0
                      && activeChoiceGroups(product).length === 0;
                    if (simple && canOrder && product.available) {
                      changeQuantity(
                        product.id, null,
                        cartQuantityOf(cart, product.id, null, []) + 1,
                        product.name);
                      setLastAddedId(product.id);
                    } else {
                      openProductSheet(product);
                    }
                  }}>
                  <span aria-hidden="true">+</span>
                </button>
              </article>
            ))}
          </div>
        </section>
      )}

      {showCatalog && (<div className="market-menu-tools">
        <label className="market-search">
          <Icon name="buscar" size={20} />
          <span className="sr-only">
            Buscar en {catalogLabel(store.sector).toLowerCase()} de {store.name}
          </span>
          <input
            type="search" value={menuQuery}
            onChange={(e) => setMenuQuery(e.target.value)}
            placeholder={`Buscar en ${catalogLabel(store.sector).toLowerCase()}…`}
          />
        </label>
        {groupedProducts.length > 1 && (
          <div className="market-category-carousel" role="group"
            aria-label="Categorías">
            {groupedProducts.map((group) => {
              const category = catalog.categories
                .find((c) => c.id === group.id);
              const active = (activeCategory ?? groupedProducts[0].id)
                === group.id;
              return (
                <button
                  key={group.id} type="button"
                  className={`market-category-chip${active ? ' active' : ''}`}
                  aria-current={active ? 'true' : undefined}
                  onClick={() => {
                    setActiveCategory(group.id);
                    document.getElementById(`categoria-${group.id}`)
                      ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                  }}
                >
                  <span className={`market-category-art${category?.imageUrl ? ' has-photo' : ' no-photo'}`} aria-hidden="true">
                    <Icon name={iconForCategory(group.name)} size={28} />
                    {category?.imageUrl && (
                      <img src={category.imageUrl} alt="" loading="lazy" />
                    )}
                  </span>
                  <span>{group.name}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>)}

      {showCatalog && (products.length === 0 ? (
        <section className="market-state">
          <h2>{menuNeedle ? 'Nada coincide con tu búsqueda' : 'Aún no hay productos publicados'}</h2>
          <p>{menuNeedle
            ? 'Prueba con otro nombre o borra la búsqueda para ver todo.'
            : `Esta tienda todavía no publica su ${catalogLabel(store.sector).toLowerCase()}. Visítala en su local para conocer sus productos.`}</p>
          {menuNeedle && (
            <button type="button" className="market-primary-btn"
              onClick={() => setMenuQuery('')}>
              Ver todo
            </button>
          )}
        </section>
      ) : groupedProducts.map((group) => (
        <section
          key={group.id} id={`categoria-${group.id}`}
          className="market-category" aria-label={group.name}
        >
          <h2 className="market-category-title">{group.name}</h2>
          <div className="market-products">
            {group.items.map((product) => {
              const inCart = cartGroupQuantity(cart, product.id);
              const groupTotal = cartGroupTotal(
                cart, catalog.products, product.id);
              const choiceGroups = activeChoiceGroups(product);
              const simple = product.variants.length === 0
                && product.extras.length === 0
                && choiceGroups.length === 0;
              const meta = [
                product.variants.length > 0
                  ? `${product.variants.length} opciones` : '',
                product.extras.length > 0
                  ? `extras desde +${money(Math.min(
                    ...product.extras.map((e) => e.price)))}` : '',
                ...choiceGroups.map((g) => g.name),
              ].filter(Boolean).join(' · ');
              return (
                <article key={product.id} id={`grupo-${product.id}`}
                  className={`market-product-card${product.available ? '' : ' unavailable'}`}>
                  <button
                    type="button" className="market-product-main"
                    aria-label={`Ver ${product.name}`}
                    onClick={() => openProductSheet(product)}
                  >
                    <span className="market-product-body">
                      <strong className="market-product-name">
                        {product.name}
                        {product.featured && (
                          <span className="market-featured-inline">
                            <Icon name="estrella" size={13} /> Destacado
                          </span>
                        )}
                      </strong>
                      {product.description && (
                        <small className="market-product-desc">
                          {product.description}
                        </small>
                      )}
                      {meta && (
                        <small className="market-group-meta">{meta}</small>
                      )}
                      <span className="market-product-price-row">
                        <span className="market-price">
                          {product.variants.length > 0
                            || choiceGroups.length > 0
                            ? `desde ${money(marketFromPrice(product))}`
                            : money(product.price)}
                          {product.variants.length === 0 && product.unit
                            && product.unit !== 'pieza'
                            ? <small> / {product.unit}</small> : null}
                        </span>
                        {!product.available && (
                          <span className="market-unavailable-badge">
                            No disponible
                          </span>
                        )}
                        {inCart > 0 && (
                          <span className="market-in-cart-badge">
                            {inCart} en tu pedido · {money(groupTotal)}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                  <span className="market-product-side">
                    <ProductThumb product={product}
                      categoryName={group.name} />
                    <button
                      type="button" className="market-add-btn"
                      aria-label={simple && canOrder && product.available
                        ? `Agregar ${product.name} a tu pedido`
                        : `Ver opciones de ${product.name}`}
                      disabled={!product.available && simple}
                      onClick={() => {
                        if (simple && canOrder && product.available) {
                          changeQuantity(
                            product.id, null,
                            cartQuantityOf(cart, product.id, null, []) + 1,
                            product.name);
                          setLastAddedId(product.id);
                        } else {
                          openProductSheet(product);
                        }
                      }}
                    >
                      <span aria-hidden="true">+</span>
                      {inCart > 0 && (
                        <span
                          key={inCart}
                          className={`market-add-count${lastAddedId === product.id ? ' pop' : ''}`}
                          aria-hidden="true"
                        >
                          {inCart}
                        </span>
                      )}
                    </button>
                  </span>
                </article>
              );
            })}
          </div>
        </section>
      )))}

      {catalog.branches.length > 0 && (
        <section className="market-branches" aria-label="Sucursales">
          {catalog.branches.map((branch) => (
            <p key={branch.id}>
              <strong>{branch.name}</strong>{branch.address ? ` — ${branch.address}` : ''}
            </p>
          ))}
        </section>
      )}

      {showCatalog && canOrder && !confirmation && (
        <section className="market-checkout" id="pedido" aria-label="Tu pedido">
          <h2 className="market-section-title">Tu pedido</h2>
          {demo && (
            <p className="market-note">
              Demostración: puedes armar el carrito de ejemplo, pero el envío
              es simulado y no se guarda nada real.
            </p>
          )}
          {cartLines.length === 0 ? (
            <p className="market-checkout-empty">
              Tu carrito está vacío. Agrega productos del catálogo para
              enviar tu pedido al negocio.
            </p>
          ) : (
            <>
              <ul className="market-cart-lines">
                {cartLines.map((detail) => {
                  const { line, product } = detail;
                  return (
                    <li key={cartLineKey(line)}>
                      <span className="market-cart-line-body">
                        <strong>{detail.label}</strong>
                        <small>
                          {money(detail.optionPrice)}
                          {detail.choicesPrice > 0
                            ? ` + elecciones ${money(detail.choicesPrice)}` : ''}
                          {detail.extrasPrice > 0
                            ? ` + extras ${money(detail.extrasPrice)}` : ''}
                          {' = '}{money(detail.unitPrice)} c/u
                        </small>
                        {product.extras.length > 0 && (
                          <span className="market-line-extras">
                            {product.extras.map((extra) => (
                              <label key={extra.id}>
                                <input
                                  type="checkbox"
                                  checked={normalizeExtraIds(line.extraIds)
                                    .includes(extra.id)}
                                  disabled={!extra.available
                                    && !normalizeExtraIds(line.extraIds)
                                      .includes(extra.id)}
                                  onChange={() => setCart((current) =>
                                    toggleCartLineExtra(
                                      current, cartLineKey(line), extra.id))}
                                />
                                {extra.name} +{money(extra.price)}
                                {!extra.available ? ' (no disponible)' : ''}
                              </label>
                            ))}
                          </span>
                        )}
                        {activeChoiceGroups(product).length > 0 && (
                          <button
                            type="button" className="market-edit-choices"
                            onClick={() => setProductSheet({
                              productId: product.id,
                              variantId: line.variantId ?? null,
                              mode: 'edit', lineKey: cartLineKey(line),
                              selections: line.choices ?? [],
                              extraIds: line.extraIds ?? [],
                              comment: line.note ?? '',
                            })}
                          >
                            Corregir elecciones
                          </button>
                        )}
                        <label className="market-line-note">
                          <span className="sr-only">
                            Comentario para {detail.label}
                          </span>
                          <input
                            type="text" value={line.note ?? ''}
                            maxLength={200}
                            placeholder="Comentario: sin cebolla, término medio…"
                            onChange={(e) => setCart((current) =>
                              setCartNote(current, product.id,
                                e.target.value, line.variantId,
                                line.extraIds ?? [], line.choices))}
                          />
                        </label>
                      </span>
                      <QuantityStepper
                        label={detail.label}
                        quantity={line.quantity}
                        onChange={(qty) => setCart((current) =>
                          setCartQuantity(current, product.id, qty,
                            line.variantId, line.extraIds ?? [],
                            undefined, line.choices))}
                      />
                      <strong>{money(detail.lineTotal)}</strong>
                    </li>
                  );
                })}
              </ul>

              <fieldset className="market-payment-methods">
                <legend>¿Cómo quieres recibir tu pedido?</legend>
                {offered.map((option) => (
                  <label key={option} className="market-payment-option">
                    <input
                      type="radio" name="fulfillment" value={option}
                      checked={fulfillment === option}
                      onChange={() => setSelectedFulfillment(option)}
                    />
                    <span>
                      <strong>{FULFILLMENT_LABELS[option]}</strong>
                      <small>
                        {option === 'domicilio' && (
                          <>Envío {money(store.deliveryFee)}
                            {store.deliveryMinimum > 0
                              ? ` · pedido mínimo ${money(store.deliveryMinimum)} en productos`
                              : ''}
                            {store.deliveryZones
                              ? ` · Zonas: ${store.deliveryZones}` : ''}</>
                        )}
                        {option === 'recoger' && (
                          store.prepTimeMinutes !== null
                            ? `Listo aprox. en ${store.prepTimeMinutes} min; el negocio confirma al aceptar.`
                            : 'El negocio te avisa cuando esté listo para recoger.'
                        )}
                        {option === 'comer_dentro' && (
                          'Pides desde tu mesa o al llegar; el negocio asigna mesa al aceptar.'
                        )}
                      </small>
                    </span>
                  </label>
                ))}
                {fulfillment === 'domicilio' && (
                  <div className="market-form">
                    <label>
                      Dirección de entrega
                      <input
                        type="text" value={deliveryAddress} maxLength={300}
                        autoComplete="street-address"
                        placeholder="Calle, número y colonia"
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                      />
                    </label>
                    <label>
                      Referencias (opcional)
                      <input
                        type="text" value={deliveryReferences} maxLength={300}
                        placeholder="Ej. Casa azul frente a la cancha"
                        onChange={(e) => setDeliveryReferences(e.target.value)}
                      />
                      <small>Solo el negocio verá tu dirección y referencias.</small>
                    </label>
                  </div>
                )}
                {fulfillment === 'comer_dentro' && (
                  <div className="market-form">
                    <label>
                      Mesa (si ya estás en el negocio, opcional)
                      <input
                        type="text" value={tableLabel} maxLength={60}
                        placeholder="Ej. Mesa 4"
                        onChange={(e) => setTableLabel(e.target.value)}
                      />
                    </label>
                  </div>
                )}
              </fieldset>

              <div className="market-form">
                <label>
                  Tu nombre
                  <input
                    type="text" value={customerName} maxLength={80}
                    autoComplete="name" placeholder="Ej. Ana López"
                    onChange={(e) => setCustomerName(e.target.value)}
                  />
                </label>
                <label>
                  Tu teléfono (10 dígitos)
                  <input
                    type="tel" value={customerPhone} inputMode="tel"
                    autoComplete="tel" placeholder="Ej. 951 123 4567"
                    onChange={(e) => setCustomerPhone(e.target.value)}
                  />
                  <small>
                    Obligatorio: el negocio te confirma por llamada o WhatsApp.
                    Solo lo verá el negocio.
                  </small>
                </label>
              </div>

              <fieldset className="market-payment-methods">
                <legend>¿Cómo vas a pagar?</legend>
                <p className="market-payment-note">
                  En esta app no se cobra nada y no hay pasarela de pago:
                  eliges cómo pagarás al recibir tu pedido y el pago queda
                  pendiente hasta que el negocio lo registre como cobrado.
                </p>
                {store.paymentMethods.map((method) => (
                  <label key={method} className="market-payment-option">
                    <input
                      type="radio" name="paymentMethod" value={method}
                      checked={paymentMethod === method}
                      onChange={() => setSelectedMethod(method)}
                    />
                    <span>
                      <strong>{PAYMENT_METHOD_LABELS[method]}</strong>
                      <small>{PAYMENT_METHOD_DESCRIPTIONS[method]}</small>
                    </span>
                  </label>
                ))}
              </fieldset>

              <dl className="market-confirmation-data market-order-summary">
                <div><dt>Subtotal</dt><dd>{money(subtotal)}</dd></div>
                <div>
                  <dt>Envío a domicilio</dt>
                  <dd>{fulfillment === 'domicilio' ? money(fee) : 'Sin costo'}</dd>
                </div>
                <div className="market-summary-total">
                  <dt>Total a pagar al recibir</dt><dd>{money(total)}</dd>
                </div>
              </dl>

              {formErrors.length > 0 && (
                <div className="market-form-errors" role="alert">
                  {formErrors.map((message) => <p key={message}>{message}</p>)}
                </div>
              )}
              {submitError && (
                <div className="market-form-errors" role="alert">
                  <p>{submitError}</p>
                </div>
              )}

              <button
                type="button" className="market-submit-btn"
                disabled={submitting}
                onClick={() => void submit()}
              >
                {submitting
                  ? 'Enviando pedido…'
                  : demo
                    ? `Enviar pedido de demostración · ${money(total)}`
                    : `Enviar pedido al negocio · ${money(total)}`}
              </button>
              <p className="market-checkout-hint">
                Al enviar, el negocio recibe tu pedido como «Orden recibida»
                y debe aceptarlo. El pago se hace al recibirlo, no en esta app.
                {!demo && (session
                  ? ' Como tienes sesión iniciada, este pedido quedará en el historial de Mi cuenta.'
                  : ' Sin cuenta también puedes enviarlo; guarda tu código de seguimiento. Con cuenta queda en tu historial.')}
              </p>
            </>
          )}
        </section>
      )}

      {confirmation && (
        <section className="market-confirmation" role="status" aria-label="Pedido enviado">
          <h2>
            {confirmation.demoSimulated
              ? 'Pedido de demostración (simulado)'
              : '¡Pedido enviado!'}
          </h2>
          {confirmation.demoSimulated ? (
            <p>
              Esto fue una demostración: no se envió ni se guardó nada real,
              y ningún negocio recibió tu pedido.
            </p>
          ) : (
            <p>
              {confirmation.storeName} recibió tu pedido (
              {customerStatusLabel(
                confirmation.status, confirmation.fulfillmentType)})
              y debe aceptarlo. Te pueden contactar al teléfono que dejaste.
            </p>
          )}
          <dl className="market-confirmation-data">
            <div><dt>Folio</dt><dd>{confirmation.folio}</dd></div>
            {confirmation.fulfillmentType && (
              <div>
                <dt>Entrega</dt>
                <dd>{FULFILLMENT_LABELS[confirmation.fulfillmentType]}</dd>
              </div>
            )}
            <div><dt>Subtotal</dt><dd>{money(confirmation.subtotal)}</dd></div>
            {confirmation.deliveryFee > 0 && (
              <div>
                <dt>Envío a domicilio</dt>
                <dd>{money(confirmation.deliveryFee)}</dd>
              </div>
            )}
            <div>
              <dt>Total a pagar al recibir</dt>
              <dd>{money(confirmation.total)}</dd>
            </div>
            {!confirmation.demoSimulated && (
              <div>
                <dt>Código de seguimiento</dt>
                <dd className="market-tracking-code">{confirmation.trackingCode}</dd>
              </div>
            )}
          </dl>
          {confirmation.demoSimulated && confirmation.demoStatus && (
            <OrderStatusCard
              tracking={confirmation.demoStatus}
              demo
              onCancel={() => setConfirmation((current) => (current
                && current.demoStatus ? {
                  ...current,
                  status: 'cancelada',
                  demoStatus: {
                    ...current.demoStatus,
                    status: 'cancelada',
                    statusReason: 'Cancelado por el cliente (demostración).',
                  },
                } : current))}
            />
          )}
          {!confirmation.demoSimulated && (
            <>
              <p className="market-checkout-hint">
                Guarda tu código de seguimiento: con él sigues tu pedido sin
                cuenta. Esta vista se actualiza sola.
              </p>
              <OrderTracking
                key={confirmation.trackingCode}
                initialCode={confirmation.trackingCode}
              />
            </>
          )}
          <div className="market-confirmation-actions">
            <button
              type="button" className="market-secondary-btn"
              onClick={() => setConfirmation(null)}
            >
              Hacer otro pedido
            </button>
          </div>
        </section>
      )}

      {productSheet && (() => {
        const product = catalog.products
          .find((p) => p.id === productSheet.productId);
        if (!product) return null;
        return (
          <ProductSheet
            key={`${productSheet.productId}-${productSheet.variantId ?? ''}-${productSheet.mode}-${productSheet.lineKey ?? ''}`}
            product={product}
            categoryName={categoryNameOf(product)}
            canOrder={canOrder}
            closedReason={!store.isOpen
              ? 'La tienda está cerrada: puedes ver opciones y precios; los pedidos se envían cuando abra.'
              : 'Esta tienda aún no acepta pedidos en línea: tu compra se hace directamente en el negocio.'}
            mode={productSheet.mode}
            initialVariantId={productSheet.variantId}
            initialSelections={productSheet.selections}
            initialExtraIds={productSheet.extraIds}
            initialComment={productSheet.comment}
            onCancel={() => setProductSheet(null)}
            onConfirm={({ variantId, selections, extraIds, comment, quantity }) => {
              if (productSheet.mode === 'edit' && productSheet.lineKey) {
                setCart((current) => updateCartLineChoices(
                  current, productSheet.lineKey as string,
                  { choices: selections, extraIds, note: comment }));
              } else {
                const label = variantId
                  ? `${product.name} · ${product.variants.find(
                    (v) => v.id === variantId)?.name ?? ''}`
                  : product.name;
                changeQuantity(
                  product.id, variantId,
                  cartQuantityOf(cart, product.id, variantId,
                    extraIds, selections) + quantity,
                  label, extraIds, comment, selections);
                setLastAddedId(product.id);
              }
              setProductSheet(null);
            }}
          />
        );
      })()}

      {showCatalog && (
        <section className="market-tracking" aria-label="Seguimiento de pedido">
          <h2 className="market-section-title">¿Ya enviaste un pedido?</h2>
          <p>
            Sigue su estado en vivo con tu código de seguimiento. Puedes
            cancelarlo mientras esté en «Orden recibida».
          </p>
          <OrderTracking demo={demo} />
        </section>
      )}
      {(reservable || lodgingSector) && (
        <section className="market-tracking"
          aria-label="Seguimiento de reservación">
          <h2 className="market-section-title">¿Ya reservaste?</h2>
          <p>
            Sigue tu reservación con tu código de seguimiento. Puedes
            cancelarla mientras esté solicitada; ya aceptada, con la
            anticipación que fijó el negocio y si no hay cobro.
          </p>
          <LodgingTracking demo={demo} />
        </section>
      )}
      {(ticketable || eventSector) && (
        <section className="market-tracking"
          aria-label="Seguimiento de boletos">
          <h2 className="market-section-title">¿Ya compraste boletos?</h2>
          <p>
            Ve tus códigos de acceso con tu código de seguimiento.
            Puedes cancelar mientras esté solicitada; ya aceptada, con
            la anticipación que fijó el negocio y si no hay cobro.
          </p>
          <EventTracking demo={demo} />
        </section>
      )}
      {(bookable || agendaSector) && (
        <section className="market-tracking" aria-label="Seguimiento de cita">
          <h2 className="market-section-title">¿Ya agendaste una cita?</h2>
          <p>
            Sigue su estado con tu código de seguimiento. Puedes cancelarla
            mientras esté solicitada; ya aceptada, con la anticipación que
            fijó el negocio.
          </p>
          <AppointmentTracking demo={demo} />
        </section>
      )}

      {showCatalog && canOrder && !confirmation && cartCount(cart) > 0 && (
        <>
          <div className="market-cart-spacer" aria-hidden="true" />
          <section
            className={`market-cart-sheet${cartOpen ? ' open' : ''}`}
            aria-label="Carrito de tu pedido"
            onKeyDown={(e) => { if (e.key === 'Escape') setCartOpen(false); }}
          >
            <button
              type="button" className="market-cart-bar"
              aria-expanded={cartOpen}
              aria-controls="market-cart-sheet-body"
              onClick={() => setCartOpen(!cartOpen)}
            >
              <span className="market-cart-bar-count" aria-hidden="true">
                {cartCount(cart)}
              </span>
              <span className="market-cart-bar-label">
                {cartOpen ? 'Minimizar pedido' : 'Ver pedido'}
                <small>
                  {cartCount(cart)}{' '}
                  {cartCount(cart) === 1 ? 'producto' : 'productos'}
                </small>
              </span>
              <strong>{money(subtotal)}</strong>
              <span className={cartOpen ? 'market-chevron open' : 'market-chevron'} aria-hidden="true"><Icon name="chevron" size={20} /></span>
            </button>
            {cartOpen && (
              <div className="market-cart-sheet-body"
                id="market-cart-sheet-body">
                <ul className="market-cart-lines">
                  {cartLines.map((detail) => {
                    const { line, product } = detail;
                    return (
                      <li key={cartLineKey(line)}>
                        <span className="market-cart-line-body">
                          <strong>{detail.label}</strong>
                          <small>{money(detail.unitPrice)} c/u</small>
                          {line.note?.trim() && (
                            <small>Comentario: {line.note}</small>
                          )}
                          {activeChoiceGroups(product).length > 0 && (
                            <button
                              type="button" className="market-edit-choices"
                              onClick={() => setProductSheet({
                                productId: product.id,
                                variantId: line.variantId ?? null,
                                mode: 'edit', lineKey: cartLineKey(line),
                                selections: line.choices ?? [],
                                extraIds: line.extraIds ?? [],
                                comment: line.note ?? '',
                              })}
                            >
                              Corregir elecciones
                            </button>
                          )}
                        </span>
                        <QuantityStepper
                          label={detail.label}
                          quantity={line.quantity}
                          onChange={(qty) => setCart((current) =>
                            setCartQuantity(current, product.id, qty,
                              line.variantId, line.extraIds ?? [],
                              undefined, line.choices))}
                        />
                        <strong>{money(detail.lineTotal)}</strong>
                        <button
                          type="button" className="market-remove-line"
                          aria-label={`Quitar ${detail.label} del carrito`}
                          onClick={() => setCart((current) =>
                            setCartQuantity(current, product.id, 0,
                              line.variantId, line.extraIds ?? [],
                              undefined, line.choices))}
                        >
                          Quitar
                        </button>
                      </li>
                    );
                  })}
                </ul>
                <dl className="market-confirmation-data market-order-summary">
                  <div>
                    <dt>Subtotal</dt><dd>{money(subtotal)}</dd>
                  </div>
                  <div>
                    <dt>Envío</dt>
                    <dd>{fulfillment === 'domicilio'
                      ? money(fee) : 'Sin costo / por elegir'}</dd>
                  </div>
                  <div className="market-summary-total">
                    <dt>Total</dt><dd>{money(total)}</dd>
                  </div>
                </dl>
                <div className="market-cart-sheet-actions">
                  <button
                    type="button" className="market-secondary-btn"
                    onClick={() => setCartOpen(false)}
                  >
                    Seguir viendo el menú
                  </button>
                  <a
                    className="market-primary-btn" href="#pedido"
                    onClick={() => setCartOpen(false)}
                  >
                    Terminar pedido · {money(total)}
                  </a>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </main>
  );
}
