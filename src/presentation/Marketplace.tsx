// Marketplace público: descubrimiento de tiendas abiertas sin login.
// Estilo app de delivery; catálogo de solo lectura (pedidos en línea aún
// no activos, se dice de forma honesta; no hay carrito ni cobro simulado).
import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { isSupabaseConfigured } from '../lib/supabase';
import {
  activePromotions, demoMarketCatalog, DEMO_MARKET_STORES, fetchMarketCatalog,
  fetchMarketStores, filterMarketStores, marketMunicipalities, marketSectors,
  sectorLabel, type MarketCatalog, type MarketStore,
} from '../infrastructure/marketplace';
import { Icon } from './icons';
import './Marketplace.css';

const money = (value: number): string =>
  value.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });

function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/marketplace_|relation|does not exist|schema cache/i.test(message)) {
    return 'El marketplace aún no está activado en el servidor. Inténtalo más tarde.';
  }
  if (/fetch|network|failed/i.test(message)) {
    return 'No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.';
  }
  return 'No se pudieron cargar las tiendas. Inténtalo de nuevo.';
}

function StoreBadge({ store }: { store: MarketStore }) {
  return (
    <span className={`market-open-badge ${store.isOpen ? 'open' : 'closed'}`}>
      <span aria-hidden="true" className="market-dot" />
      {store.isOpen ? 'Abierto' : 'Cerrado'}
    </span>
  );
}

function StoreCard({ store }: { store: MarketStore }) {
  const place = [store.locality, store.municipality].filter(Boolean).join(', ');
  return (
    <Link className="market-store-card" to={`/marketplace/${store.slug}`}>
      <span
        className="market-store-art"
        style={store.accentColor ? { background: store.accentColor } : undefined}
        aria-hidden="true"
      >
        {store.name.trim().charAt(0).toUpperCase()}
      </span>
      <span className="market-store-body">
        <span className="market-store-top">
          <strong>{store.name}</strong>
          <StoreBadge store={store} />
        </span>
        <span className="market-store-meta">
          {sectorLabel(store.sector)}{place ? ` · ${place}` : ''}
        </span>
        {store.description && <span className="market-store-desc">{store.description}</span>}
        {store.schedule && <span className="market-store-schedule">{store.schedule}</span>}
      </span>
    </Link>
  );
}

export function MarketplacePage() {
  const demo = !isSupabaseConfigured;
  const [result, setResult] = useState<{ attempt: number; stores: MarketStore[] | null; error: string | null }>(
    { attempt: -1, stores: demo ? DEMO_MARKET_STORES : null, error: null },
  );
  const [attempt, setAttempt] = useState(0);
  const stores = demo ? DEMO_MARKET_STORES : (result.attempt === attempt ? result.stores : null);
  const error = demo || result.attempt !== attempt ? null : result.error;
  const [query, setQuery] = useState('');
  const [sector, setSector] = useState<string | null>(null);
  const [municipality, setMunicipality] = useState<string | null>(null);
  const [onlyOpen, setOnlyOpen] = useState(false);

  useEffect(() => {
    if (demo) return;
    let cancelled = false;
    fetchMarketStores()
      .then((rows) => { if (!cancelled) setResult({ attempt, stores: rows, error: null }); })
      .catch((err) => { if (!cancelled) setResult({ attempt, stores: null, error: friendlyError(err) }); });
    return () => { cancelled = true; };
  }, [demo, attempt]);

  const visible = useMemo(
    () => (stores ? filterMarketStores(stores, { query, sector, municipality, onlyOpen }) : []),
    [stores, query, sector, municipality, onlyOpen],
  );
  const openCount = stores?.filter((s) => s.isOpen).length ?? 0;

  return (
    <main className="market-page">
      <header className="market-header">
        <div className="market-header-row">
          <Link className="market-back" to="/">← Inicio</Link>
          {demo && <span className="market-demo-badge">Demostración · tiendas de ejemplo</span>}
        </div>
        <h1>Tiendas cerca de ti</h1>
        <p className="market-subtitle">
          {stores
            ? openCount > 0
              ? `${openCount} ${openCount === 1 ? 'tienda abierta' : 'tiendas abiertas'} en tu zona`
              : 'Descubre los negocios de tu comunidad'
            : 'Descubre los negocios de tu comunidad'}
        </p>
        <label className="market-search">
          <Icon name="buscar" />
          <span className="sr-only">Buscar tiendas</span>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Busca café, papelería, abarrotes…"
          />
        </label>
      </header>

      {stores && stores.length > 0 && (
        <>
          <div className="market-chips" role="group" aria-label="Filtrar por giro">
            <button type="button" className={!sector ? 'active' : ''} onClick={() => setSector(null)}>
              Todos
            </button>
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
        <section className="market-state" aria-busy="true">
          <p>Cargando tiendas…</p>
        </section>
      )}

      {!error && stores !== null && visible.length === 0 && (
        <section className="market-state">
          <h2>Aún no hay tiendas abiertas en tu zona</h2>
          <p>
            {stores.length === 0
              ? 'Todavía ningún negocio activó su tienda pública. Vuelve pronto: cada negocio decide cuándo aparecer aquí.'
              : 'Ninguna tienda coincide con tu búsqueda. Prueba con otro giro o municipio.'}
          </p>
          {stores.length > 0 && (
            <button
              type="button" className="market-primary-btn"
              onClick={() => { setQuery(''); setSector(null); setMunicipality(null); setOnlyOpen(false); }}
            >
              Ver todas las tiendas
            </button>
          )}
        </section>
      )}

      <section className="market-grid" aria-label="Tiendas">
        {visible.map((store) => <StoreCard key={store.id} store={store} />)}
      </section>

      <footer className="market-footer">
        <p>¿Tienes un negocio? Activa tu tienda pública desde Configuración en tu panel.</p>
        <Link to="/">Ir al panel de tu negocio</Link>
      </footer>
    </main>
  );
}

export function MarketplaceStorePage() {
  const { slug = '' } = useParams<{ slug: string }>();
  const demo = !isSupabaseConfigured;
  const [result, setResult] = useState<{
    key: string; catalog: MarketCatalog | null | undefined; error: string | null;
  }>({ key: '', catalog: undefined, error: null });
  const [attempt, setAttempt] = useState(0);
  const key = `${slug}:${attempt}`;
  const catalog = demo ? demoMarketCatalog(slug)
    : (result.key === key ? result.catalog : undefined);
  const error = demo || result.key !== key ? null : result.error;
  const [category, setCategory] = useState<string | null>(null);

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
        <Link className="market-back" to="/marketplace">← Todas las tiendas</Link>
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
        <Link className="market-back" to="/marketplace">← Todas las tiendas</Link>
        <section className="market-state" aria-busy="true"><p>Cargando tienda…</p></section>
      </main>
    );
  }

  if (catalog === null) {
    return (
      <main className="market-page">
        <Link className="market-back" to="/marketplace">← Todas las tiendas</Link>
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
  const products = category
    ? catalog.products.filter((p) => p.categoryId === category)
    : catalog.products;

  return (
    <main className="market-page">
      <Link className="market-back" to="/marketplace">← Todas las tiendas</Link>

      <header className="market-store-hero">
        <span
          className="market-store-art large"
          style={store.accentColor ? { background: store.accentColor } : undefined}
          aria-hidden="true"
        >
          {store.name.trim().charAt(0).toUpperCase()}
        </span>
        <div>
          <div className="market-store-top">
            <h1>{store.name}</h1>
            <StoreBadge store={store} />
          </div>
          <p className="market-store-meta">{sectorLabel(store.sector)}{place ? ` · ${place}` : ''}</p>
          {store.description && <p>{store.description}</p>}
          {store.schedule && <p className="market-store-schedule">Horario: {store.schedule}</p>}
          {demo && <span className="market-demo-badge">Demostración · tienda de ejemplo</span>}
        </div>
      </header>

      {catalog.branches.length > 0 && (
        <section className="market-branches" aria-label="Sucursales">
          {catalog.branches.map((branch) => (
            <p key={branch.id}>
              <strong>{branch.name}</strong>{branch.address ? ` — ${branch.address}` : ''}
            </p>
          ))}
        </section>
      )}

      {promotions.length > 0 && (
        <section aria-label="Promociones vigentes">
          <h2 className="market-section-title">Promociones</h2>
          <div className="market-promos">
            {promotions.map((promo) => (
              <article key={promo.id} className="market-promo-card">
                <strong>
                  {promo.discountType === 'porcentaje'
                    ? `${promo.discountValue}% de descuento`
                    : `${money(promo.discountValue)} de descuento`}
                </strong>
                <span>{promo.name}</span>
                {promo.description && <small>{promo.description}</small>}
              </article>
            ))}
          </div>
        </section>
      )}

      <h2 className="market-section-title">Catálogo</h2>
      {catalog.categories.length > 0 && (
        <div className="market-chips" role="group" aria-label="Filtrar por categoría">
          <button type="button" className={!category ? 'active' : ''} onClick={() => setCategory(null)}>
            Todo
          </button>
          {catalog.categories.map((cat) => (
            <button
              key={cat.id} type="button"
              className={category === cat.id ? 'active' : ''}
              onClick={() => setCategory(category === cat.id ? null : cat.id)}
            >
              {cat.name}
            </button>
          ))}
        </div>
      )}

      {products.length === 0 ? (
        <section className="market-state">
          <h2>Aún no hay productos publicados</h2>
          <p>Esta tienda todavía no publica su catálogo. Visítala en su local para conocer sus productos.</p>
        </section>
      ) : (
        <section className="market-products" aria-label="Productos">
          {products.map((product) => (
            <article key={product.id} className="market-product-card">
              {product.imageUrl ? (
                <img className="market-product-art" src={product.imageUrl} alt="" loading="lazy" />
              ) : (
                <span className="market-product-art initial" aria-hidden="true">
                  {product.name.trim().charAt(0).toUpperCase()}
                </span>
              )}
              <span className="market-product-body">
                <strong>{product.name}</strong>
                {product.description && <small>{product.description}</small>}
                <span className="market-price">
                  {money(product.price)}
                  {product.unit && product.unit !== 'pieza' ? <small> / {product.unit}</small> : null}
                </span>
              </span>
            </article>
          ))}
        </section>
      )}

      <p className="market-note">
        Los pedidos en línea aún no están activos: por ahora el catálogo es para
        conocer la tienda y sus precios. Tu compra se hace directamente en el negocio.
      </p>
    </main>
  );
}
