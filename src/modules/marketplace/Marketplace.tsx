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
  activePromotions, canRequestFromStore, cartConflict,
  cartCount, cartGroupQuantity, cartGroupTotal, cartLineDetails,
  cartLineKey, cartQuantityOf, cartTotal, cartVariantQuantity,
  customerStatusLabel, decrementCartVariant, updateCartLineChoices,
  deliveryFeeFor, normalizeExtraIds, toggleCartLineExtra,
  demoMarketCatalog, DEMO_MARKET_STORES, fetchMarketCatalog,
  fetchMarketStores, filterMarketStores, FULFILLMENT_LABELS,
  FULFILLMENT_SHORT_LABELS, initialCartForProduct, loadStoredCart,
  marketMunicipalities, marketSectors, marketFromPrice,
  offeredFulfillments, PAYMENT_METHOD_DESCRIPTIONS, saveStoredCart,
  sectorGroup, PAYMENT_METHOD_LABELS, sectorLabel, setCartNote,
  setCartQuantity, submitPublicRequest, validatePublicRequest,
  type CartLine, type ChoiceSelection, type FulfillmentType,
  type MarketCatalog, type MarketProduct, type MarketStore,
  type PublicPaymentMethod,
  type PublicRequestResult, type PublicRequestStatus, type StoredCart,
} from './services';
import { OrderStatusCard, OrderTracking } from './OrderTracking';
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
import {
  activeChoiceGroups, choiceInstruction, choicesPrice,
  validateChoiceSelections,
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
 * Hoja inferior para elegir salsas/sabor (y extras/comentario) de UNA
 * unidad, o corregir una línea del carrito. Valida requerido/máximo
 * según variante antes de confirmar; el servidor revalida al enviar.
 */
function ChoiceEditorSheet({
  product, variantId, mode, initialSelections, initialExtraIds,
  initialComment, onCancel, onConfirm,
}: {
  product: MarketProduct;
  variantId: string | null;
  mode: 'add' | 'edit';
  initialSelections: ChoiceSelection[];
  initialExtraIds: string[];
  initialComment: string;
  onCancel: () => void;
  onConfirm: (
    selections: ChoiceSelection[], extraIds: string[], comment: string,
  ) => void;
}) {
  const groups = activeChoiceGroups(product);
  const variant = variantId
    ? product.variants.find((v) => v.id === variantId) : undefined;
  const [selections, setSelections] = useState(initialSelections);
  const [extraIds, setExtraIds] = useState(initialExtraIds);
  const [comment, setComment] = useState(initialComment);
  const [error, setError] = useState<string | null>(null);
  const extrasTotal = product.extras
    .filter((e) => extraIds.includes(e.id))
    .reduce((acc, e) => acc + e.price, 0);
  const unitPrice = Math.round(((variant ? variant.price : product.price)
    + extrasTotal + choicesPrice(groups, selections)) * 100) / 100;
  const title = variant
    ? `${product.name} · ${variant.name}` : product.name;
  const confirm = () => {
    const errors = validateChoiceSelections(
      product.name, groups, variantId, selections);
    if (errors.length > 0) {
      setError(errors[0]);
      return;
    }
    onConfirm(selections, extraIds, comment);
  };
  return (
    <div className="market-choice-overlay" role="presentation"
      onClick={onCancel}>
      <section
        className="market-choice-sheet" role="dialog" aria-modal="true"
        aria-label={`${title}: ${groups.map((g) => g.name).join(', ')}`}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); }}
      >
        <div className="market-choice-head">
          <strong>{title}</strong>
          <span className="market-price">{money(unitPrice)}</span>
        </div>
        <ChoiceGroupSelector
          groups={groups} variantId={variantId} selections={selections}
          productName={product.name}
          formatPrice={(price) => money(price)}
          onChange={(next) => { setSelections(next); setError(null); }}
        />
        {product.extras.length > 0 && (
          <fieldset className="market-extras">
            <legend>Extras (precio adicional por unidad)</legend>
            {product.extras.map((extra) => {
              const checked = extraIds.includes(extra.id);
              return (
                <label key={extra.id}
                  className={`market-extra-row${extra.available ? '' : ' unavailable'}`}>
                  <input
                    type="checkbox" checked={checked}
                    disabled={!extra.available && !checked}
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
        <label className="market-group-comment">
          Comentarios (opcional)
          <input
            type="text" value={comment} maxLength={200}
            placeholder="Ej. sin cebolla, bien dorada…"
            onChange={(e) => setComment(e.target.value)}
          />
        </label>
        {error && (
          <p className="market-form-errors" role="alert">{error}</p>
        )}
        <div className="market-choice-actions">
          <button type="button" className="market-secondary-btn"
            onClick={onCancel}>
            Cancelar
          </button>
          <button type="button" className="market-primary-btn"
            onClick={confirm}>
            {mode === 'add'
              ? `Agregar a mi pedido · ${money(unitPrice)}`
              : `Guardar cambios · ${money(unitPrice)} c/u`}
          </button>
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
  // Selector de elecciones (salsas/sabor) al agregar o corregir una línea.
  const [choiceEditor, setChoiceEditor] = useState<{
    productId: string; variantId: string | null;
    mode: 'add' | 'edit'; lineKey?: string;
    selections: ChoiceSelection[]; extraIds: string[]; comment: string;
  } | null>(null);
  // Grupo desplegado (tarjeta compacta) y selección de extras/comentario
  // por grupo: los extras marcados se aplican a cada unidad que se agrega
  // con +; en la hoja del carrito se pueden cambiar por línea.
  const [expandedProductId, setExpandedProductId] =
    useState<string | null>(requestedProductId);
  const [groupSelection, setGroupSelection] = useState<
    Record<string, { extraIds: string[]; comment: string }>
  >({});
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
        <section className="market-state" aria-busy="true"><p>Cargando tienda…</p></section>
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
  const menuNeedle = menuQuery.trim().toLocaleLowerCase('es-MX');
  const matchesMenu = (p: (typeof catalog.products)[number]) => !menuNeedle
    || p.name.toLocaleLowerCase('es-MX').includes(menuNeedle)
    || (p.description ?? '').toLocaleLowerCase('es-MX').includes(menuNeedle);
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
  const paymentMethod: PublicPaymentMethod = selectedMethod
    && store.paymentMethods.includes(selectedMethod)
    ? selectedMethod
    : store.paymentMethods[0];
  const cartLines = cartLineDetails(cart, catalog.products);
  const selectionOf = (productId: string) =>
    groupSelection[productId] ?? { extraIds: [], comment: '' };
  const setSelection = (
    productId: string,
    patch: Partial<{ extraIds: string[]; comment: string }>,
  ) => setGroupSelection((current) => ({
    ...current,
    [productId]: { ...selectionOf(productId), ...patch },
  }));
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

  const openChoiceEditor = (
    product: MarketProduct, variantId: string | null,
  ) => {
    const selection = selectionOf(product.id);
    setChoiceEditor({
      productId: product.id, variantId, mode: 'add',
      selections: [], extraIds: selection.extraIds,
      comment: selection.comment,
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
        <div className="market-store-top">
          <h1>{store.name}</h1>
          <StoreBadge store={store} />
        </div>
        <p className="market-store-meta">
          {sectorLabel(store.sector)}{place ? ` · ${place}` : ''}
          {store.schedule ? ` · ${store.schedule}` : ''}
        </p>
        {store.description && (
          <p className="market-store-desc">{store.description}</p>
        )}
        {(canOrder || offered.length > 0) && (
          <p className="market-delivery-info">
            {canOrder ? 'Acepta pedidos en línea' : ''}
            {canOrder && offered.length > 0 ? ' · ' : ''}
            {offered.map((f) => FULFILLMENT_SHORT_LABELS[f]).join(' · ')}
            {store.offersDelivery && (
              <> · Envío {money(store.deliveryFee)}
                {store.deliveryMinimum > 0
                  ? ` · Mínimo ${money(store.deliveryMinimum)}` : ''}
                {store.deliveryZones
                  ? ` · Zonas: ${store.deliveryZones}` : ''}</>
            )}
            {store.prepTimeMinutes !== null
              ? ` · Preparación aprox. ${store.prepTimeMinutes} min` : ''}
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

      {!canOrder && (
        <p className="market-closed-note" role="note">
          {!store.isOpen
            ? 'La tienda está cerrada en este momento: puedes ver su catálogo y precios, pero los pedidos se envían cuando abra.'
            : 'Esta tienda aún no acepta pedidos en línea: puedes ver su catálogo y precios, y tu compra se hace directamente en el negocio.'}
        </p>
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

      <div className="market-menu-tools">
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
          <div className="market-tabs" role="group" aria-label="Categorías">
            {groupedProducts.map((group) => (
              <button
                key={group.id} type="button"
                className={activeCategory === group.id ? 'active' : ''}
                aria-current={activeCategory === group.id ? 'true' : undefined}
                onClick={() => {
                  setActiveCategory(group.id);
                  document.getElementById(`categoria-${group.id}`)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
              >
                {group.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {products.length === 0 ? (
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
              const expanded = expandedProductId === product.id;
              const selection = selectionOf(product.id);
              const inCart = cartGroupQuantity(cart, product.id);
              const groupTotal = cartGroupTotal(cart, catalog.products, product.id);
              const options = product.variants.length > 0
                ? product.variants.map((v) => ({
                  id: v.id as string | null, name: v.name,
                  price: v.price, available: v.available,
                }))
                : [{
                  id: null as string | null, name: product.name,
                  price: product.price, available: product.available,
                }];
              const choiceGroups = activeChoiceGroups(product);
              const simple = product.variants.length === 0
                && product.extras.length === 0
                && choiceGroups.length === 0;
              return (
                <article key={product.id} id={`grupo-${product.id}`}
                  className={`market-product-card market-group-card${product.available ? '' : ' unavailable'}${expanded ? ' expanded' : ''}`}>
                  <div className="market-group-head">
                    <button
                      type="button" className="market-group-main"
                      aria-expanded={expanded}
                      aria-controls={`grupo-detalle-${product.id}`}
                      onClick={() => setExpandedProductId(
                        expanded ? null : product.id)}
                    >
                      {product.imageUrl && (
                        <img className="market-product-art" src={product.imageUrl} alt="" loading="lazy" />
                      )}
                      <span className="market-product-body">
                        <span className="market-product-line">
                          <strong>{product.name}</strong>
                          <span className="market-price">
                            {product.variants.length > 0
                              || choiceGroups.length > 0
                              ? `desde ${money(marketFromPrice(product))}`
                              : money(product.price)}
                            {product.variants.length === 0 && product.unit && product.unit !== 'pieza'
                              ? <small> / {product.unit}</small> : null}
                          </span>
                        </span>
                        {(product.description || product.variants.length > 0
                          || product.extras.length > 0
                          || choiceGroups.length > 0
                          || !product.available || inCart > 0) && (
                          <small className="market-product-desc">
                            {product.description}
                            {product.variants.length > 0 && (
                              <span className="market-group-meta">
                                {product.description ? ' · ' : ''}
                                {product.variants.length} opciones
                              </span>
                            )}
                            {product.extras.length > 0 && (
                              <span className="market-group-meta">
                                {(product.description || product.variants.length > 0) ? ' · ' : ''}
                                extras desde +{money(Math.min(...product.extras.map((e) => e.price)))}
                              </span>
                            )}
                            {choiceGroups.length > 0 && (
                              <span className="market-group-meta">
                                {(product.description || product.variants.length > 0 || product.extras.length > 0) ? ' · ' : ''}
                                {choiceGroups.map((g) => g.name).join(' · ')}
                              </span>
                            )}
                            {!product.available && (
                              <span className="market-unavailable-badge">
                                {(product.description || product.variants.length > 0 || product.extras.length > 0) ? ' · ' : ''}
                                No disponible
                              </span>
                            )}
                            {inCart > 0 && (
                              <span className="market-in-cart-badge">
                                {(product.description || product.variants.length > 0 || product.extras.length > 0 || !product.available) ? ' · ' : ''}
                                {inCart} en tu pedido · {money(groupTotal)}
                              </span>
                            )}
                          </small>
                        )}
                      </span>
                    </button>
                    <button
                      type="button" className="market-add-btn"
                      aria-expanded={simple && canOrder ? undefined : expanded}
                      aria-controls={simple && canOrder ? undefined : `grupo-detalle-${product.id}`}
                      aria-label={simple && canOrder && product.available
                        ? `Agregar ${product.name} a tu pedido`
                        : product.variants.length === 0
                            && choiceGroups.length > 0 && canOrder
                          ? `Agregar ${product.name}: ${choiceGroups.map((g) => g.name.toLocaleLowerCase('es-MX')).join(', ')}`
                          : `Ver opciones de ${product.name}`}
                      disabled={!product.available && simple}
                      onClick={() => {
                        if (simple && canOrder && product.available) {
                          changeQuantity(
                            product.id, null,
                            cartQuantityOf(cart, product.id, null, []) + 1,
                            product.name);
                        } else if (product.variants.length === 0
                            && choiceGroups.length > 0 && canOrder
                            && product.available) {
                          openChoiceEditor(product, null);
                        } else {
                          setExpandedProductId(expanded ? null : product.id);
                        }
                      }}
                    >
                      <span aria-hidden="true">+</span>
                      {inCart > 0 && (
                        <span className="market-add-count" aria-hidden="true">{inCart}</span>
                      )}
                    </button>
                  </div>
                {expanded && (
                  <div className="market-group-detail"
                    id={`grupo-detalle-${product.id}`}>
                    {!canOrder && (
                      <p className="market-closed-note">
                        Puedes ver opciones y precios; los pedidos se envían
                        cuando la tienda acepte pedidos en línea.
                      </p>
                    )}
                    <ul className="market-option-list">
                      {options.map((option) => {
                        const qty = choiceGroups.length > 0
                          ? cartVariantQuantity(cart, product.id, option.id)
                          : cartQuantityOf(
                            cart, product.id, option.id, selection.extraIds);
                        const label = product.variants.length > 0
                          ? `${product.name} · ${option.name}` : product.name;
                        return (
                          <li key={option.id ?? 'simple'}
                            className={`market-option-row${option.available ? '' : ' unavailable'}`}>
                            <span className="market-option-info">
                              <span>{option.name}</span>
                              <strong>{money(option.price)}</strong>
                              {!option.available && <small>No disponible</small>}
                              {choiceGroups.map((g) => (
                                <small key={g.id} className="market-choice-hint">
                                  {choiceInstruction(g, option.id, 0)
                                    .replace(/\s*\(0 de \d+\)$/, '')}
                                </small>
                              ))}
                            </span>
                            {canOrder && (
                              <QuantityStepper
                                label={choiceGroups.length > 0
                                  ? `${label} (${choiceGroups.map((g) => g.name.toLocaleLowerCase('es-MX')).join(', ')})`
                                  : label}
                                quantity={qty}
                                disabled={!product.available || !option.available}
                                onChange={(next) => {
                                  if (choiceGroups.length === 0) {
                                    changeQuantity(
                                      product.id, option.id, next, label,
                                      selection.extraIds, selection.comment);
                                  } else if (next > qty) {
                                    openChoiceEditor(product, option.id);
                                  } else if (next < qty) {
                                    setCart((current) =>
                                      decrementCartVariant(
                                        current, product.id, option.id));
                                  }
                                }}
                              />
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {choiceGroups.length > 0 && canOrder && (
                      <p className="market-extras-help">
                        Toca + en la opción y elige en la ventana que se abre;
                        en tu carrito puedes corregir tu elección.
                      </p>
                    )}
                    {product.extras.length > 0 && choiceGroups.length === 0 && (
                      <fieldset className="market-extras">
                        <legend>Extras (precio adicional por unidad)</legend>
                        <p className="market-extras-help">
                          Marca los extras y luego toca + en la opción: se
                          aplican a cada unidad que agregues. En tu carrito
                          puedes cambiarlos por línea.
                        </p>
                        {product.extras.map((extra) => {
                          const checked = selection.extraIds.includes(extra.id);
                          return (
                            <label key={extra.id}
                              className={`market-extra-row${extra.available ? '' : ' unavailable'}`}>
                              <input
                                type="checkbox" checked={checked}
                                disabled={!canOrder || !extra.available}
                                onChange={() => setSelection(product.id, {
                                  extraIds: normalizeExtraIds(checked
                                    ? selection.extraIds.filter(
                                      (id) => id !== extra.id)
                                    : [...selection.extraIds, extra.id]),
                                })}
                              />
                              <span>{extra.name}</span>
                              <strong>+{money(extra.price)}</strong>
                              {!extra.available && <small>No disponible</small>}
                            </label>
                          );
                        })}
                      </fieldset>
                    )}
                    {canOrder && product.available
                      && choiceGroups.length === 0 && (
                      <label className="market-group-comment">
                        Comentarios para {product.name} (opcional)
                        <input
                          type="text" value={selection.comment} maxLength={200}
                          placeholder="Ej. sin cebolla, bien dorada…"
                          onChange={(e) => setSelection(product.id, {
                            comment: e.target.value,
                          })}
                        />
                      </label>
                    )}
                    {inCart > 0 && (
                      <p className="market-group-total" role="status">
                        En tu pedido: {inCart}{' '}
                        {inCart === 1 ? 'unidad' : 'unidades'} de{' '}
                        {product.name} · {money(groupTotal)}
                      </p>
                    )}
                  </div>
                )}
                </article>
              );
            })}
          </div>
        </section>
      ))}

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

      {canOrder && !confirmation && (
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
                            onClick={() => setChoiceEditor({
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

      {choiceEditor && (() => {
        const product = catalog.products
          .find((p) => p.id === choiceEditor.productId);
        if (!product) return null;
        return (
          <ChoiceEditorSheet
            key={`${choiceEditor.productId}-${choiceEditor.variantId ?? ''}-${choiceEditor.mode}-${choiceEditor.lineKey ?? ''}`}
            product={product}
            variantId={choiceEditor.variantId}
            mode={choiceEditor.mode}
            initialSelections={choiceEditor.selections}
            initialExtraIds={choiceEditor.extraIds}
            initialComment={choiceEditor.comment}
            onCancel={() => setChoiceEditor(null)}
            onConfirm={(selections, extraIds, comment) => {
              if (choiceEditor.mode === 'edit' && choiceEditor.lineKey) {
                setCart((current) => updateCartLineChoices(
                  current, choiceEditor.lineKey as string,
                  { choices: selections, extraIds, note: comment }));
              } else {
                const label = choiceEditor.variantId
                  ? `${product.name} · ${product.variants.find(
                    (v) => v.id === choiceEditor.variantId)?.name ?? ''}`
                  : product.name;
                changeQuantity(
                  product.id, choiceEditor.variantId,
                  cartQuantityOf(cart, product.id, choiceEditor.variantId,
                    extraIds, selections) + 1,
                  label, extraIds, comment, selections);
                setSelection(product.id, { extraIds, comment });
              }
              setChoiceEditor(null);
            }}
          />
        );
      })()}

      <section className="market-tracking" aria-label="Seguimiento de pedido">
        <h2 className="market-section-title">¿Ya enviaste un pedido?</h2>
        <p>
          Sigue su estado en vivo con tu código de seguimiento. Puedes
          cancelarlo mientras esté en «Orden recibida».
        </p>
        <OrderTracking demo={demo} />
      </section>

      {canOrder && !confirmation && cartCount(cart) > 0 && (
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
              <span>
                {cartOpen ? 'Minimizar carrito' : 'Ver carrito'} ·{' '}
                {cartCount(cart)}{' '}
                {cartCount(cart) === 1 ? 'producto' : 'productos'}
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
                              onClick={() => setChoiceEditor({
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
