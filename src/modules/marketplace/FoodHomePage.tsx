// Primera pantalla (/): propuesta visual aprobada por Jordy el
// 30-dic-2026 (docs/REDISENO_CLIENTE.md). Arriba la zona real de los
// negocios publicados y Entrar / Soy negocio a la derecha; modos por
// giro (Comida activo aquí, Servicios/Alojamiento/Eventos filtran el
// marketplace); categorías reales grandes; filtros en píldoras con
// hechos reales; «Negocios de tu comunidad» con todos los giros (las
// tiendas ya llegan completas en fetchFoodMarketplace, solo el
// catálogo se acota a comida: sin descarga extra); promociones y
// destacados solo reales; «Comida para ti»; buscar flotante abajo con
// carrito flotante. Sin inventar calificaciones, tiempos ni fotos.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  businessAccessLink, canRequestFromStore, cartCount,
  demoFoodMarketplace, fetchFoodMarketplace, filterHomeFoodProducts,
  filterHomeStores, foodCategories, HOME_FILTERS, HOME_MODES,
  isFoodSector, loadStoredCart, marketFromPrice, predominantZone,
  type FoodMarketplaceData, type HomeFilterId, type MarketFoodProduct,
  type StoredCart,
} from './services';
import { Icon } from '../../shared/icons';
import { useSession } from '../../shared/auth';
import { useFavorites } from '../cuenta-cliente/hooks';
import {
  CommunityStoreCard, MarketSkeleton, ProductThumb, PromoCarousel,
} from './cards';
import { iconForCategory } from '../../shared/categoryIcon';
import { activeChoiceGroups } from '../../domain/choiceGroups';
import { friendlyError, money } from './format';
import './Marketplace.css';

export interface FoodHomePageProps {
  /** Sesión/membresías de negocio (las resuelve App con el login existente). */
  businessHasSession: boolean;
  businessMembershipSlugs: string[];
}

function FoodProductCard({ item }: { item: MarketFoodProduct }) {
  const { product, store, categoryName } = item;
  const place = [store.locality, store.municipality].filter(Boolean).join(', ');
  const canOrder = canRequestFromStore(store);
  return (
    <article className="food-product-card">
      <Link
        className="food-product-main"
        to={`/marketplace/${store.slug}?producto=${encodeURIComponent(product.id)}`}
        aria-label={`Ver ${product.name} en ${store.name}`}
      >
        <span className="food-product-body">
          <strong className="market-product-name">
            {product.name}
            {product.featured && (
              <span className="market-featured-inline">
                <Icon name="estrella" size={13} /> Destacado
              </span>
            )}
          </strong>
          {product.description && (
            <small className="market-product-desc">{product.description}</small>
          )}
          <span className="market-store-meta">
            {store.name}
            {place ? ` · ${place}` : ''}
            {categoryName ? ` · ${categoryName}` : ''}
            {' · '}{store.openLabel ?? (store.isOpen ? 'Abierto' : 'Cerrado')}
            {store.isOpen && store.prepTimeMinutes !== null
              ? ` · aprox. ${store.prepTimeMinutes} min` : ''}
          </span>
          <span className="market-price">
            {product.variants.length > 0
              || activeChoiceGroups(product).length > 0
              ? `desde ${money(marketFromPrice(product))}`
              : money(product.price)}
            {product.variants.length === 0 && product.unit && product.unit !== 'pieza'
              ? <small> / {product.unit}</small> : null}
          </span>
        </span>
      </Link>
      <span className="market-product-side">
        <ProductThumb product={product} categoryName={categoryName} />
        <Link
          className="market-add-btn"
          to={`/marketplace/${store.slug}?producto=${encodeURIComponent(product.id)}`}
          aria-label={canOrder
            ? `Ver opciones y agregar ${product.name} en ${store.name}`
            : `Ver ${product.name} en ${store.name}`}
        >
          <span aria-hidden="true">+</span>
        </Link>
      </span>
    </article>
  );
}

/** Título de sección con «Ver todo» y flecha a la derecha. */
function SectionHead({ title, href, linkLabel }: {
  title: string;
  href: string;
  linkLabel: string;
}) {
  return (
    <div className="home-section-head">
      <h2 className="market-section-title">{title}</h2>
      <Link className="home-see-all" to={href} aria-label={linkLabel}>
        Ver todo <Icon name="flecha" size={18} />
      </Link>
    </div>
  );
}

export function FoodHomePage({
  businessHasSession, businessMembershipSlugs,
}: FoodHomePageProps) {
  const demo = !isSupabaseConfigured;
  const favorites = useFavorites();
  const navigate = useNavigate();
  const { session } = useSession();
  const [result, setResult] = useState<{
    attempt: number; data: FoodMarketplaceData | null; error: string | null;
  }>({ attempt: -1, data: demo ? demoFoodMarketplace() : null, error: null });
  const [attempt, setAttempt] = useState(0);
  const data = demo ? demoFoodMarketplace()
    : (result.attempt === attempt ? result.data : null);
  const error = demo || result.attempt !== attempt ? null : result.error;
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const [homeFilters, setHomeFilters] = useState<HomeFilterId[]>([]);
  // Carrito flotante: el pedido guardado de una tienda (si hay) lleva
  // de vuelta a esa tienda; sin pedido, el botón baja a la comida.
  const [storedCart, setStoredCart] = useState<StoredCart | null>(
    () => loadStoredCart());
  useEffect(() => {
    const refresh = () => setStoredCart(loadStoredCart());
    window.addEventListener('storage', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  useEffect(() => {
    if (demo) return;
    let cancelled = false;
    fetchFoodMarketplace()
      .then((found) => { if (!cancelled) setResult({ attempt, data: found, error: null }); })
      .catch((err) => { if (!cancelled) setResult({ attempt, data: null, error: friendlyError(err) }); });
    return () => { cancelled = true; };
  }, [demo, attempt]);

  const business = businessAccessLink({
    hasSession: businessHasSession,
    membershipSlugs: businessMembershipSlugs,
  });

  const zone = useMemo(
    () => (data ? predominantZone(data.stores) : null),
    [data],
  );
  const categories = useMemo(
    () => (data ? foodCategories(data.foodProducts) : []),
    [data],
  );
  const communityStores = useMemo(
    () => (data ? filterHomeStores(data.stores, { query, homeFilters }) : []),
    [data, query, homeFilters],
  );
  const visibleProducts = useMemo(
    () => (data
      ? filterHomeFoodProducts(data.foodProducts, { query, category, homeFilters })
      : []),
    [data, query, category, homeFilters],
  );
  const searching = query.trim().length > 0;
  const filtering = searching || category !== null || homeFilters.length > 0;
  const clearFilters = () => {
    setQuery('');
    setCategory(null);
    setHomeFilters([]);
  };
  const toggleFilter = (id: HomeFilterId) => setHomeFilters(
    homeFilters.includes(id)
      ? homeFilters.filter((f) => f !== id)
      : [...homeFilters, id]);
  const cartItems = storedCart ? cartCount(storedCart.lines) : 0;

  return (
    <main className="market-page food-home">
      <h1 className="sr-only">¿Qué se te antoja hoy?</h1>
      <header className="food-topbar">
        <span className="food-zone">
          <Icon name="ubicacion" size={20} />
          <span className="food-zone-text">
            <small>Estás viendo</small>
            <strong>{zone ?? 'Tu zona'}</strong>
          </span>
        </span>
        <nav className="food-access" aria-label="Iniciar sesión">
          <Link className="food-access-btn primary" to="/cuenta">
            <Icon name="personal" size={18} />
            {session ? 'Mi cuenta' : 'Entrar'}
          </Link>
          <Link className="food-access-btn" to={business.href}>
            <Icon name="cafe" size={18} />
            {business.label}
          </Link>
        </nav>
      </header>

      <nav className="home-modes" aria-label="Modos por giro">
        {HOME_MODES.map((mode) => (
          <Link
            key={mode.id}
            className={`home-mode${mode.id === 'comida' ? ' active' : ''}`}
            to={mode.href}
            aria-current={mode.id === 'comida' ? 'page' : undefined}
          >
            <Icon name={mode.icon} size={24} />
            <span>{mode.label}</span>
          </Link>
        ))}
      </nav>
      {demo && (
        <p className="food-demo-row">
          <span className="market-demo-badge">
            Demostración · negocios y comida de ejemplo
          </span>
        </p>
      )}

      {/* Esqueleto inmediato (30-dic-2026): zona, modos, categorías y
          filtros pintan sin esperar datos; las categorías reales
          sustituyen estos bloques al llegar, sin inventar nombres. */}
      {!error && data === null && (
        <div
          className="market-category-carousel home-categories"
          aria-hidden="true"
        >
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span key={i} className="market-category-chip skeleton-chip">
              <span className="market-category-art skeleton-block" />
              <span className="skeleton-block skeleton-chip-label" />
            </span>
          ))}
        </div>
      )}

      {!error && data !== null && categories.length > 0 && (
        <div
          className="market-category-carousel home-categories"
          role="group" aria-label="Categorías de comida"
        >
          <button
            type="button"
            className={`market-category-chip${!category ? ' active' : ''}`}
            aria-current={!category ? 'true' : undefined}
            onClick={() => setCategory(null)}
          >
            <span className="market-category-art no-photo" aria-hidden="true">
              <Icon name="gastronomia" size={34} />
            </span>
            <span>Todo</span>
          </button>
          {categories.map((name) => (
            <button
              key={name} type="button"
              className={`market-category-chip${category === name ? ' active' : ''}`}
              aria-current={category === name ? 'true' : undefined}
              onClick={() => setCategory(category === name ? null : name)}
            >
              <span className="market-category-art no-photo" aria-hidden="true">
                <Icon name={iconForCategory(name)} size={34} />
              </span>
              <span>{name}</span>
            </button>
          ))}
        </div>
      )}

      {!error && (data === null || data.stores.length > 0) && (
        <div className="home-filters" role="group" aria-label="Filtros">
          {HOME_FILTERS.map((filter) => (
            <button
              key={filter.id} type="button"
              className={`home-filter-pill${homeFilters.includes(filter.id) ? ' active' : ''}`}
              aria-pressed={homeFilters.includes(filter.id)}
              onClick={() => toggleFilter(filter.id)}
            >
              <Icon name={filter.icon} size={18} />
              {filter.label}
            </button>
          ))}
        </div>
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

      {!error && data === null && (
        <MarketSkeleton label="Cargando los negocios de tu zona…" />
      )}

      {!error && data !== null && (
        <>
          <section aria-label="Negocios de tu comunidad">
            <SectionHead
              title="Negocios de tu comunidad"
              href="/marketplace"
              linkLabel="Ver todos los negocios de todos los giros"
            />
            {communityStores.length > 0 ? (
              <div className="community-carousel">
                {communityStores.map((store) => (
                  <CommunityStoreCard
                    key={store.id} store={store} favorites={favorites}
                    onNeedsLogin={() => navigate('/cuenta')}
                  />
                ))}
              </div>
            ) : (
              <section className="market-state">
                <h2>
                  {filtering
                    ? 'Ningún negocio coincide con eso'
                    : 'Aún no hay negocios en tu zona'}
                </h2>
                <p>
                  {filtering
                    ? 'Prueba quitando un filtro o buscando otra cosa.'
                    : 'Cuando un negocio active su tienda pública, aparecerá aquí.'}
                </p>
                {filtering && (
                  <button
                    type="button" className="market-primary-btn"
                    onClick={clearFilters}
                  >
                    Ver todos los negocios
                  </button>
                )}
              </section>
            )}
          </section>

          {!filtering && (
            <PromoCarousel items={data.promotions.map((promo) => ({
              id: promo.id,
              title: promo.discountType === 'porcentaje'
                ? `${promo.discountValue}% de descuento`
                : `${money(promo.discountValue)} de descuento`,
              detail: `${promo.storeName} · ${promo.name}`,
              href: `/marketplace/${promo.storeSlug}`,
            }))} />
          )}

          {!filtering
            && data.foodProducts.some((i) => i.product.featured) && (
            <section aria-label="Destacados">
              <h2 className="market-section-title">Destacados</h2>
              <div className="market-featured-carousel">
                {data.foodProducts
                  .filter((i) => i.product.featured)
                  .slice(0, 10)
                  .map((item) => (
                    <article key={item.product.id}
                      className="market-featured-card">
                      <Link className="market-featured-main"
                        to={`/marketplace/${item.store.slug}?producto=${encodeURIComponent(item.product.id)}`}
                        aria-label={`Ver ${item.product.name} en ${item.store.name}`}>
                        <ProductThumb product={item.product}
                          categoryName={item.categoryName} large />
                        <span className="market-featured-body">
                          <strong>{item.product.name}</strong>
                          <small>{item.store.name}</small>
                          <span className="market-price">
                            {item.product.variants.length > 0
                              || activeChoiceGroups(item.product).length > 0
                              ? `desde ${money(marketFromPrice(item.product))}`
                              : money(item.product.price)}
                          </span>
                        </span>
                      </Link>
                      <Link className="market-add-btn featured"
                        to={`/marketplace/${item.store.slug}?producto=${encodeURIComponent(item.product.id)}`}
                        aria-label={`Agregar ${item.product.name} en ${item.store.name}`}>
                        <span aria-hidden="true">+</span>
                      </Link>
                    </article>
                  ))}
              </div>
            </section>
          )}

          <section aria-label="Comida para ti" id="comida-para-ti">
            <SectionHead
              title="Comida para ti"
              href="/marketplace?grupo=comida"
              linkLabel="Ver todos los establecimientos de comida"
            />
            {visibleProducts.length > 0 ? (
              <div className="food-products">
                {visibleProducts.map((item) => (
                  <FoodProductCard key={item.product.id} item={item} />
                ))}
              </div>
            ) : (
              <section className="market-state">
                <h2>
                  {filtering
                    ? 'Nada coincide con tu antojo'
                    : 'Aún no hay comida publicada'}
                </h2>
                <p>
                  {filtering
                    ? 'Prueba con otro platillo, quita un filtro o revisa los negocios de tu comunidad de arriba.'
                    : 'Los establecimientos de comida de tu zona todavía no publican su menú aquí. En cuanto lo carguen, sus platillos aparecerán en esta pantalla.'}
                </p>
                {filtering && (
                  <button
                    type="button" className="market-primary-btn"
                    onClick={clearFilters}
                  >
                    Ver toda la comida
                  </button>
                )}
              </section>
            )}
            {!demo && data.foodProducts.length === 0
              && data.stores.some((s) => isFoodSector(s.sector)) && (
              <p className="market-note" role="note">
                ¿Eres el dueño de uno de estos establecimientos? Entra con
                «Soy negocio», carga tu menú en Menú y tus platillos se
                verán aquí para que los clientes decidan rápido.
              </p>
            )}
          </section>
        </>
      )}

      <footer className="market-footer">
        <p>
          ¿Tienes un negocio?{' '}
          <Link to="/registra-tu-negocio">Regístralo aquí</Link>
          {' '}o <Link to={business.href}>entra a tu panel</Link>
          {' '}y activa tu tienda pública desde Configuración.
        </p>
        <p>
          <Link to="/demo">Probar la demostración (datos de ejemplo)</Link>
        </p>
      </footer>

      {/* Buscar flotante abajo + carrito flotante; el espaciador y el
          padding inferior de .food-home evitan tapar el contenido. */}
      <div className="home-floating-spacer" aria-hidden="true" />
      <div className="home-floating">
        {searching && (
          <p className="food-search-all home-search-all">
            ¿Buscas otra cosa, como un dentista u hotel?{' '}
            <Link to={`/marketplace?q=${encodeURIComponent(query.trim())}`}>
              Buscar «{query.trim()}» en todos los giros
            </Link>
          </p>
        )}
        <div className="home-floating-row">
          <label className="market-search home-floating-search">
            <Icon name="buscar" size={20} />
            <span className="sr-only">Buscar comida o establecimientos</span>
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="¿Qué se te antoja hoy?"
            />
          </label>
          {storedCart && cartItems > 0 ? (
            <Link
              className="home-floating-cart"
              to={`/marketplace/${storedCart.storeSlug}`}
              aria-label={`Ver tu pedido en ${storedCart.storeName}, ${cartItems} ${cartItems === 1 ? 'producto' : 'productos'}`}
            >
              <Icon name="carrito" size={24} />
              <span className="home-cart-count" aria-hidden="true">
                {cartItems}
              </span>
            </Link>
          ) : (
            <a
              className="home-floating-cart"
              href="#comida-para-ti"
              aria-label="Carrito vacío: ver la comida para ti"
            >
              <Icon name="carrito" size={24} />
            </a>
          )}
        </div>
      </div>
    </main>
  );
}
