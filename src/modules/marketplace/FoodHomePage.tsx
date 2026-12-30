// Primera pantalla (/): marketplace de comida. Lo primero que ve el
// cliente son productos de establecimientos de comida para decidir rápido;
// los demás giros van en bloques más abajo (búsqueda más específica).
// Arriba a la izquierda: acceso de cliente y de dueño/administrador.
// Sin Supabase: comida de ejemplo etiquetada. Error real: reintento en
// español, nunca se sustituye por demo.
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  businessAccessLink, canRequestFromStore, demoFoodMarketplace,
  fetchFoodMarketplace, filterFoodProducts, filterMarketStores,
  foodCategories, isFoodSector, marketFromPrice, SECTOR_GROUPS,
  sortMarketStores, storesInGroup,
  type FoodMarketplaceData, type MarketFoodProduct,
} from './services';
import { Icon } from '../../shared/icons';
import { useSession } from '../../shared/auth';
import { useFavorites } from '../cuenta-cliente';
import {
  MarketSkeleton, ProductThumb, PromoCarousel, StoreCard,
} from './Marketplace';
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

  const foodStores = useMemo(
    () => (data ? sortMarketStores(data.stores.filter((s) => isFoodSector(s.sector))) : []),
    [data],
  );
  const visibleFoodStores = useMemo(
    () => filterMarketStores(foodStores, { query }),
    [foodStores, query],
  );
  const categories = useMemo(
    () => (data ? foodCategories(data.foodProducts) : []),
    [data],
  );
  const visibleProducts = useMemo(
    () => (data ? filterFoodProducts(data.foodProducts, { query, category }) : []),
    [data, query, category],
  );
  const otherGroups = SECTOR_GROUPS.filter((g) => g.id !== 'comida');
  const searching = query.trim().length > 0;

  return (
    <main className="market-page food-home">
      <header className="food-topbar">
        <span className="food-brand">APP RESTAURANTE</span>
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

      <section className="food-hero" aria-labelledby="food-title">
        <div className="food-title-row">
          <h1 id="food-title">¿Qué se te antoja hoy?</h1>
          {demo && (
            <span className="market-demo-badge">Demostración · comida de ejemplo</span>
          )}
        </div>
      </section>
      <div className="market-menu-tools">
        <label className="market-search">
          <Icon name="buscar" size={20} />
          <span className="sr-only">Buscar comida o establecimientos de comida</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Busca tacos, café, tlayudas…"
          />
        </label>
        {!error && data !== null && categories.length > 0 && (
          <div className="market-category-carousel" role="group"
            aria-label="Categorías de comida">
            <button
              type="button"
              className={`market-category-chip${!category ? ' active' : ''}`}
              aria-current={!category ? 'true' : undefined}
              onClick={() => setCategory(null)}
            >
              <span className="market-category-art no-photo" aria-hidden="true">
                <Icon name="gastronomia" size={28} />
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
                  <Icon name={iconForCategory(name)} size={28} />
                </span>
                <span>{name}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      {searching && (
        <p className="food-search-all">
          ¿Buscas otra cosa, como un dentista u hotel?{' '}
          <Link to={`/marketplace?q=${encodeURIComponent(query.trim())}`}>
            Buscar «{query.trim()}» en todos los giros
          </Link>
        </p>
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
        <MarketSkeleton label="Cargando la comida de tu zona…" />
      )}

      {!error && data !== null && (
        <>
          {!searching && !category && (
            <PromoCarousel items={data.promotions.map((promo) => ({
              id: promo.id,
              title: promo.discountType === 'porcentaje'
                ? `${promo.discountValue}% de descuento`
                : `${money(promo.discountValue)} de descuento`,
              detail: `${promo.storeName} · ${promo.name}`,
              href: `/marketplace/${promo.storeSlug}`,
            }))} />
          )}

          {!searching && !category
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

          <section aria-label="Comida para ti">
            <h2 className="market-section-title">Comida para ti</h2>
            {visibleProducts.length > 0 ? (
              <div className="food-products">
                {visibleProducts.map((item) => (
                  <FoodProductCard key={item.product.id} item={item} />
                ))}
              </div>
            ) : (
              <section className="market-state">
                <h2>
                  {searching || category
                    ? 'Nada coincide con tu antojo'
                    : 'Aún no hay comida publicada'}
                </h2>
                <p>
                  {searching || category
                    ? 'Prueba con otro platillo o revisa los establecimientos de comida de abajo.'
                    : 'Los establecimientos de comida de tu zona todavía no publican su menú aquí. En cuanto lo carguen, sus platillos aparecerán en esta pantalla.'}
                </p>
                {(searching || category) && (
                  <button
                    type="button" className="market-primary-btn"
                    onClick={() => { setQuery(''); setCategory(null); }}
                  >
                    Ver toda la comida
                  </button>
                )}
              </section>
            )}
          </section>

          <section aria-label="Establecimientos de comida">
            <h2 className="market-section-title">Establecimientos de comida</h2>
            {visibleFoodStores.length > 0 ? (
              <div className="market-grid">
                {visibleFoodStores.map((store) => (
                  <StoreCard
                    key={store.id} store={store} favorites={favorites}
                    onNeedsLogin={() => navigate('/cuenta')}
                  />
                ))}
              </div>
            ) : (
              <section className="market-state">
                <h2>Aún no hay establecimientos de comida en tu zona</h2>
                <p>
                  Cuando un restaurante o cafetería active su tienda pública,
                  aparecerá aquí. Mientras tanto explora los demás giros.
                </p>
              </section>
            )}
            {!demo && data.foodProducts.length === 0 && foodStores.length > 0 && (
              <p className="market-note" role="note">
                ¿Eres el dueño de uno de estos establecimientos? Entra con
                «Soy negocio», carga tu menú en Menú y tus platillos se
                verán aquí para que los clientes decidan rápido.
              </p>
            )}
          </section>

          <section aria-label="Otros giros">
            <h2 className="market-section-title">¿Buscas otra cosa?</h2>
            <p className="market-subtitle">
              Los demás giros están a unos pasos: elige el bloque o busca
              directo, por ejemplo «dentista» u «hotel».
            </p>
            <div className="sector-blocks">
              {otherGroups.map((group) => {
                const count = storesInGroup(data.stores, group.id).length;
                return (
                  <Link
                    key={group.id}
                    className="sector-block"
                    to={`/marketplace?grupo=${group.id}`}
                  >
                    <strong>{group.label}</strong>
                    <span>{group.description}</span>
                    <small>
                      {count > 0
                        ? `${count} ${count === 1 ? 'negocio' : 'negocios'} en tu zona`
                        : 'Próximamente en tu zona'}
                    </small>
                  </Link>
                );
              })}
            </div>
            <p className="food-all-stores">
              <Link to="/marketplace">Ver todas las tiendas de todos los giros</Link>
            </p>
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
    </main>
  );
}
