// Módulo marketplace (público, sin login): descubrimiento de tiendas abiertas sin login y
// solicitudes públicas (Bloque A). Estilo app de delivery, mobile-first.
// La solicitud NO cobra nada en la app: el negocio debe confirmarla y el
// pago se hace en el negocio (efectivo, su terminal o transferencia
// directa verificada por el negocio). En demo el envío es simulado y se
// etiqueta como demostración que no guarda nada real.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { isSupabaseConfigured } from '../../lib/supabase';
import {
  activePromotions, addToCart, canRequestFromStore, cartCount, cartTotal,
  demoMarketCatalog, DEMO_MARKET_STORES, fetchMarketCatalog,
  fetchMarketStores, fetchPublicRequestStatus, filterMarketStores,
  initialCartForProduct, marketMunicipalities, marketSectors,
  marketFromPrice, PAYMENT_METHOD_DESCRIPTIONS, sectorGroup,
  PAYMENT_METHOD_LABELS, sectorLabel, setCartQuantity, submitPublicRequest,
  validatePublicRequest, type CartLine, type MarketCatalog,
  type MarketProduct, type MarketStore, type PublicPaymentMethod,
  type PublicRequestResult, type PublicRequestStatus,
} from './services';
import { Icon } from '../../shared/icons';
import { useSession } from '../../shared/auth';
import {
  FavoriteButton, getMyCustomerProfile, useFavorites,
  type FavoritesState,
} from '../cuenta-cliente';
import { friendlyError, money } from './format';
import { catalogLabel } from '../../shared/catalogLabels';
import './Marketplace.css';

/** Errores de la RPC: ya vienen en español y accionables; se conservan. */
function friendlyRequestError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/create_public_request|get_public_request_status|does not exist|schema cache/i.test(message)) {
    return 'Las solicitudes en línea aún no están activadas en el servidor. Inténtalo más tarde o visita el negocio.';
  }
  if (/fetch|network|failed/i.test(message)) {
    return 'No se pudo conectar. Revisa tu conexión y vuelve a intentarlo: si la solicitud sí llegó, el reintento no la duplica.';
  }
  if (/cerrada|no acepta|ya no está disponible|teléfono|nombre|método|cantidad|máximo|varias solicitudes|muchas solicitudes|variantes|Agrega|total de la solicitud|clave de envío|no está disponible|sucursal/i.test(message)) {
    return message;
  }
  return 'No se pudo enviar la solicitud. Inténtalo de nuevo.';
}

const REQUEST_STATUS_LABELS: Record<string, string> = {
  solicitada: 'En espera de confirmación del negocio',
  confirmada: 'Confirmada por el negocio',
  en_ejecucion: 'En preparación',
  finalizada: 'Listo / entregado',
  rechazada: 'Rechazada por el negocio',
  cancelada: 'Cancelada',
  vencida: 'Vencida',
};
function newIdempotencyKey(): string {
  return globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `req-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}
const demoFolio = (): string =>
  `DEMO-${Math.floor(1000 + Math.random() * 9000)}`;

const PAYMENT_STATUS_LABELS: Record<string, string> = {
  pendiente: 'Pago pendiente (se paga en el negocio)',
  pagada: 'Pagado',
  reembolsada: 'Reembolsado',
};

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
          {store.isOpen && store.acceptsPublicRequests && (
            <span className="market-requests-badge">Acepta solicitudes en línea</span>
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
          <Link className="market-back" to="/">← Comida</Link>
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

function QuantityStepper({
  label, quantity, onChange,
}: {
  label: string;
  quantity: number;
  onChange: (quantity: number) => void;
}) {
  if (quantity === 0) {
    return (
      <button
        type="button" className="market-add-btn"
        onClick={() => onChange(1)}
        aria-label={`Agregar ${label} a la solicitud`}
      >
        Agregar
      </button>
    );
  }
  return (
    <span className="market-stepper" role="group" aria-label={`Cantidad de ${label}`}>
      <button
        type="button" onClick={() => onChange(quantity - 1)}
        aria-label={`Quitar uno de ${label}`}
      >
        −
      </button>
      <strong aria-live="polite">{quantity}</strong>
      <button
        type="button" onClick={() => onChange(quantity + 1)}
        disabled={quantity >= 99}
        aria-label={`Agregar uno más de ${label}`}
      >
        +
      </button>
    </span>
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
  const [category, setCategory] = useState<string | null>(null);

  const [cartState, setCartState] = useState<CartLine[] | null>(null);
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [selectedMethod, setSelectedMethod] = useState<PublicPaymentMethod | ''>('');
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmation, setConfirmation] = useState<
    (PublicRequestResult & { demoSimulated: boolean }) | null
  >(null);
  const [trackingInput, setTrackingInput] = useState('');
  const [tracking, setTracking] = useState<PublicRequestStatus | null>(null);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [trackingBusy, setTrackingBusy] = useState(false);
  // Clave de idempotencia ligada al contenido: reintentar lo mismo no
  // duplica; cambiar el carrito/datos genera una clave nueva.
  const idempotencyRef = useRef<{ key: string; fingerprint: string } | null>(null);

  // Llegada desde la primera pantalla (?producto=): el producto queda
  // agregado si la tienda acepta solicitudes; si no, solo se ve el
  // catálogo (nada se finge). Es el valor inicial derivado del carrito:
  // en cuanto la persona lo toca, manda su carrito (cartState).
  const seededCart = catalog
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
  const canOrder = canRequestFromStore(store);
  const paymentMethod: PublicPaymentMethod = selectedMethod
    && store.paymentMethods.includes(selectedMethod)
    ? selectedMethod
    : store.paymentMethods[0];
  const quantityOf = (productId: string, variantId?: string | null): number =>
    cart.find((l) => l.productId === productId
      && (l.variantId ?? null) === (variantId ?? null))?.quantity ?? 0;
  const cartLines = cart
    .map((line) => {
      const product = catalog.products.find((p) => p.id === line.productId);
      const variant = product && line.variantId
        ? product.variants.find((v) => v.id === line.variantId) : undefined;
      return { line, product, variant };
    })
    .filter((x): x is {
      line: CartLine; product: MarketProduct;
      variant: MarketProduct['variants'][number] | undefined;
    } => !!x.product);
  const total = cartTotal(cart, catalog.products);

  const checkTracking = async (code: string) => {
    const trimmed = code.trim();
    if (!trimmed) {
      setTrackingError('Escribe tu código de seguimiento.');
      return;
    }
    if (demo) {
      setTracking(null);
      setTrackingError('Demostración: el seguimiento real funciona cuando la tienda está conectada; aquí no se guardó ninguna solicitud.');
      return;
    }
    setTrackingBusy(true);
    setTrackingError(null);
    try {
      const found = await fetchPublicRequestStatus(trimmed);
      if (!found) {
        setTracking(null);
        setTrackingError('No encontramos una solicitud con ese código. Revisa que esté completo.');
      } else {
        setTracking(found);
      }
    } catch (err) {
      setTracking(null);
      setTrackingError(friendlyRequestError(err));
    } finally {
      setTrackingBusy(false);
    }
  };

  const submit = async () => {
    const errors = validatePublicRequest({
      customerName, customerPhone, paymentMethod, cart,
      products: catalog.products, store,
    });
    setFormErrors(errors);
    setSubmitError(null);
    if (errors.length > 0) return;

    if (demo) {
      // Envío simulado y etiquetado: no se guarda nada real en ningún lado.
      setConfirmation({
        folio: demoFolio(),
        trackingCode: 'codigo-de-demostracion',
        total,
        status: 'solicitada',
        paymentStatus: 'pendiente',
        storeName: store.name,
        createdAt: '',
        idempotentReplay: false,
        demoSimulated: true,
      });
      setCart([]);
      idempotencyRef.current = null;
      return;
    }

    const fingerprint = JSON.stringify({
      slug, cart, customerName: customerName.trim(),
      customerPhone, paymentMethod,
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
      });
      setConfirmation({ ...sent, demoSimulated: false });
      setTrackingInput(sent.trackingCode);
      setCart([]);
      idempotencyRef.current = null;
    } catch (err) {
      // Se conserva la clave: reintentar el mismo envío no duplica.
      setSubmitError(friendlyRequestError(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="market-page">
      <div className="market-header-row">
        <Link className="market-back" to="/marketplace">← Todas las tiendas</Link>
        <Link className="market-account-link" to="/cuenta">
          <Icon name="personal" size={18} /> Mi cuenta
        </Link>
      </div>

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
          {canOrder && (
            <span className="market-requests-badge">Acepta solicitudes en línea</span>
          )}
          {demo && <span className="market-demo-badge">Demostración · tienda de ejemplo</span>}
        </div>
        <FavoriteButton
          storeId={store.id} storeName={store.name} storeSlug={store.slug}
          favorites={favorites} onNeedsLogin={() => navigate('/cuenta')}
        />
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

      {!canOrder && (
        <p className="market-note" role="note">
          {!store.isOpen
            ? 'La tienda está cerrada en este momento: puedes ver su catálogo y precios, pero las solicitudes se envían cuando abra.'
            : 'Esta tienda aún no acepta solicitudes en línea: puedes ver su catálogo y precios, y tu compra se hace directamente en el negocio.'}
        </p>
      )}

      <h2 className="market-section-title">{catalogLabel(store.sector)}</h2>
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
          <p>Esta tienda todavía no publica su {catalogLabel(store.sector).toLowerCase()}. Visítala en su local para conocer sus productos.</p>
        </section>
      ) : (
        <section className="market-products" aria-label="Productos">
          {products.map((product) => (
            <article key={product.id}
              className={`market-product-card${product.available ? '' : ' unavailable'}`}>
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
                  {product.variants.length > 0
                    ? `desde ${money(marketFromPrice(product))}`
                    : money(product.price)}
                  {product.variants.length === 0 && product.unit && product.unit !== 'pieza'
                    ? <small> / {product.unit}</small> : null}
                </span>
                {!product.available && (
                  <span className="market-unavailable-badge">No disponible</span>
                )}
                {product.available && product.variants.length > 0 && (
                  <span className="market-variants">
                    {product.variants.map((variant) => (
                      <span key={variant.id}
                        className={`market-variant-row${variant.available ? '' : ' unavailable'}`}>
                        <span className="market-variant-info">
                          {variant.name} · <strong>{money(variant.price)}</strong>
                          {!variant.available && <small> No disponible</small>}
                        </span>
                        {canOrder && variant.available && (
                          <QuantityStepper
                            label={`${product.name}, ${variant.name}`}
                            quantity={quantityOf(product.id, variant.id)}
                            onChange={(qty) => setCart((current) => (qty === 1
                              && quantityOf(product.id, variant.id) === 0
                              ? addToCart(current, product.id, variant.id)
                              : setCartQuantity(current, product.id, qty, variant.id)))}
                          />
                        )}
                      </span>
                    ))}
                  </span>
                )}
                {canOrder && product.available && product.variants.length === 0 && (
                  <QuantityStepper
                    label={product.name}
                    quantity={quantityOf(product.id)}
                    onChange={(qty) => setCart((current) => (qty === 1
                      && quantityOf(product.id) === 0
                      ? addToCart(current, product.id)
                      : setCartQuantity(current, product.id, qty)))}
                  />
                )}
              </span>
            </article>
          ))}
        </section>
      )}

      {canOrder && !confirmation && (
        <section className="market-checkout" id="solicitud" aria-label="Tu solicitud">
          <h2 className="market-section-title">Tu solicitud</h2>
          {demo && (
            <p className="market-note">
              Demostración: puedes armar el carrito de ejemplo, pero el envío
              es simulado y no se guarda nada real.
            </p>
          )}
          {cartLines.length === 0 ? (
            <p className="market-checkout-empty">
              Tu carrito está vacío. Agrega productos del catálogo para
              enviar tu solicitud al negocio.
            </p>
          ) : (
            <>
              <ul className="market-cart-lines">
                {cartLines.map(({ line, product, variant }) => {
                  const unitPrice = variant ? variant.price : product.price;
                  const lineLabel = variant
                    ? `${product.name} · ${variant.name}` : product.name;
                  return (
                    <li key={`${line.productId}-${line.variantId ?? ''}`}>
                      <span className="market-cart-line-body">
                        <strong>{lineLabel}</strong>
                        <small>{money(unitPrice)} c/u</small>
                      </span>
                      <QuantityStepper
                        label={lineLabel}
                        quantity={line.quantity}
                        onChange={(qty) => setCart((current) =>
                          setCartQuantity(current, product.id, qty, line.variantId))}
                      />
                      <strong>{money(unitPrice * line.quantity)}</strong>
                    </li>
                  );
                })}
              </ul>
              <p className="market-cart-total">
                <span>Total a pagar en el negocio</span>
                <strong>{money(total)}</strong>
              </p>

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
                  <small>Solo lo verá el negocio para confirmar tu solicitud.</small>
                </label>
              </div>

              <fieldset className="market-payment-methods">
                <legend>¿Cómo vas a pagar?</legend>
                <p className="market-payment-note">
                  En esta app no se cobra nada: eliges cómo pagarás
                  directamente en el negocio.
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
                  ? 'Enviando solicitud…'
                  : demo
                    ? `Enviar solicitud de demostración · ${money(total)}`
                    : `Enviar solicitud al negocio · ${money(total)}`}
              </button>
              <p className="market-checkout-hint">
                Al enviar, el negocio recibe tu solicitud y debe confirmarla.
                El pago se hace en el negocio, no en esta app.
                {!demo && (session
                  ? ' Como tienes sesión iniciada, esta solicitud quedará en el historial de Mi cuenta.'
                  : ' Sin cuenta también puedes enviarla; guarda tu código de seguimiento. Con cuenta queda en tu historial.')}
              </p>
            </>
          )}
        </section>
      )}

      {confirmation && (
        <section className="market-confirmation" role="status" aria-label="Solicitud enviada">
          <h2>
            {confirmation.demoSimulated
              ? 'Solicitud de demostración (simulada)'
              : '¡Solicitud enviada!'}
          </h2>
          {confirmation.demoSimulated ? (
            <p>
              Esto fue una demostración: no se envió ni se guardó nada real,
              y ningún negocio recibió tu solicitud.
            </p>
          ) : (
            <p>
              {confirmation.storeName} recibió tu solicitud y debe
              confirmarla. Te pueden contactar al teléfono que dejaste.
            </p>
          )}
          <dl className="market-confirmation-data">
            <div><dt>Folio</dt><dd>{confirmation.folio}</dd></div>
            <div><dt>Total a pagar en el negocio</dt><dd>{money(confirmation.total)}</dd></div>
            <div>
              <dt>Estado</dt>
              <dd>{REQUEST_STATUS_LABELS[confirmation.status] ?? confirmation.status}</dd>
            </div>
            <div>
              <dt>Pago</dt>
              <dd>{PAYMENT_STATUS_LABELS[confirmation.paymentStatus] ?? confirmation.paymentStatus}</dd>
            </div>
            {!confirmation.demoSimulated && (
              <div>
                <dt>Código de seguimiento</dt>
                <dd className="market-tracking-code">{confirmation.trackingCode}</dd>
              </div>
            )}
          </dl>
          {!confirmation.demoSimulated && (
            <p className="market-checkout-hint">
              Guarda tu código de seguimiento: con él puedes consultar el
              estado de tu solicitud aquí abajo.
            </p>
          )}
          <div className="market-confirmation-actions">
            {!confirmation.demoSimulated && (
              <button
                type="button" className="market-primary-btn"
                disabled={trackingBusy}
                onClick={() => void checkTracking(confirmation.trackingCode)}
              >
                {trackingBusy ? 'Consultando…' : 'Consultar estado'}
              </button>
            )}
            <button
              type="button" className="market-secondary-btn"
              onClick={() => { setConfirmation(null); setTracking(null); }}
            >
              Hacer otra solicitud
            </button>
          </div>
        </section>
      )}

      <section className="market-tracking" aria-label="Seguimiento de solicitud">
        <h2 className="market-section-title">¿Ya enviaste una solicitud?</h2>
        <p>Consulta su estado con tu código de seguimiento.</p>
        <div className="market-tracking-form">
          <label className="sr-only" htmlFor="tracking-code">
            Código de seguimiento
          </label>
          <input
            id="tracking-code" type="text" value={trackingInput}
            placeholder="Pega tu código de seguimiento"
            onChange={(e) => setTrackingInput(e.target.value)}
          />
          <button
            type="button" className="market-secondary-btn"
            disabled={trackingBusy}
            onClick={() => void checkTracking(trackingInput)}
          >
            {trackingBusy ? 'Consultando…' : 'Consultar'}
          </button>
        </div>
        {trackingError && (
          <p className="market-form-errors" role="alert">{trackingError}</p>
        )}
        {tracking && (
          <dl className="market-confirmation-data" role="status">
            <div><dt>Tienda</dt><dd>{tracking.storeName}</dd></div>
            <div><dt>Folio</dt><dd>{tracking.folio}</dd></div>
            <div>
              <dt>Estado</dt>
              <dd>{REQUEST_STATUS_LABELS[tracking.status] ?? tracking.status}</dd>
            </div>
            <div>
              <dt>Pago</dt>
              <dd>{PAYMENT_STATUS_LABELS[tracking.paymentStatus] ?? tracking.paymentStatus}</dd>
            </div>
            <div><dt>Total</dt><dd>{money(tracking.total)}</dd></div>
            {tracking.paymentMethod && (
              <div>
                <dt>Método elegido</dt>
                <dd>{PAYMENT_METHOD_LABELS[tracking.paymentMethod]}</dd>
              </div>
            )}
          </dl>
        )}
      </section>

      {canOrder && !confirmation && cartCount(cart) > 0 && (
        <a className="market-cart-bar" href="#solicitud">
          <span>{cartCount(cart)} {cartCount(cart) === 1 ? 'producto' : 'productos'}</span>
          <strong>Ver solicitud · {money(total)}</strong>
        </a>
      )}
    </main>
  );
}
