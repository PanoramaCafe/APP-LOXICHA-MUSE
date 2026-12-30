// Ruta /cuenta — cuenta opcional de cliente de plataforma (Bloque B).
// El marketplace funciona sin cuenta; con cuenta hay favoritos, historial
// y seguimiento de los pedidos enviados con sesión. La lealtad de cada
// negocio NO se muestra aquí todavía: vincularla exige una verificación
// aprobada (decisión pendiente), no se finge. En demo todo se etiqueta.
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  signInWithEmail, signOut, signUpWithEmail, useSession,
} from '../../shared/auth';
import { Icon } from '../../shared/icons';
import {
  paymentStatusLabel, requestStatusLabel, validateCustomerProfile,
  type CustomerProfile, type FavoriteStore, type MyRequest,
} from './account';
import {
  cancelMyRequest, ensureMyCustomerProfile, listMyAppointments,
  listMyEventOrders, listMyFavoriteStores, listMyLodgingReservations,
  listMyRequests, loadDemoFavorites,
  saveDemoFavorites, setFavorite, upsertMyCustomerProfile,
  type DemoFavorite, type MyAppointment, type MyEventOrder,
  type MyLodgingReservation,
} from './services';
import {
  customerCanCancel, customerWhatsAppMessage, FULFILLMENT_LABELS,
  isFulfillmentType, telLink, whatsappLink,
} from '../../domain/orderFlow';
import '../../presentation/styles.css';
import { choiceSnapshotLabel } from '../../domain/choiceGroups';
import { appointmentCustomerLabel } from '../../domain/agenda';
import {
  eventCustomerLabel, lodgingCustomerLabel,
} from '../../domain/alojamientoEventos';
import './cuenta.css';

const money = (value: number): string =>
  value.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
const fmtDate = (iso: string): string => (iso
  ? new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })
  : '');

export function CuentaClientePage() {
  const { session, loading, demo } = useSession();
  if (demo) return <DemoAccount />;
  if (loading) {
    return (
      <main className="wrap"><section className="card" aria-busy="true">
        <h1>Mi cuenta</h1>
        <p role="status"><span className="spinner" aria-hidden="true" /> Cargando tu cuenta…</p>
      </section></main>
    );
  }
  return session
    ? <AccountHome userId={session.user.id} email={session.user.email ?? ''}
        metadataName={String(session.user.user_metadata?.display_name ?? '')} />
    : <AccountAuth />;
}

function DemoAccount() {
  const [favorites, setFavorites] = useState<DemoFavorite[]>(
    () => loadDemoFavorites());
  return (
    <main className="wrap">
      <p><Link to="/marketplace"><Icon name="atras" size={18} /> Todas las tiendas</Link></p>
      <section className="card">
        <h1>Mi cuenta <span className="badge">Demostración</span></h1>
        <p className="muted">
          Este entorno no está conectado, así que no hay cuentas
          reales aquí. Tus favoritos de ejemplo se guardan solo en este
          navegador; el historial y el seguimiento reales aparecen cuando la
          app está conectada y envías pedidos con tu sesión iniciada.
        </p>
        <h2>Mis favoritos (ejemplo)</h2>
        {favorites.length === 0 ? (
          <p className="muted">Aún no marcas favoritos. Toca el corazón en una
            tienda del <Link to="/marketplace">marketplace</Link>.</p>
        ) : favorites.map((fav) => (
          <div key={fav.id} className="row spread cuenta-row">
            {fav.slug
              ? <Link to={`/marketplace/${fav.slug}`}><strong>{fav.name}</strong></Link>
              : <strong>{fav.name}</strong>}
            <button type="button" onClick={() => {
              const next = favorites.filter((f) => f.id !== fav.id);
              setFavorites(next);
              saveDemoFavorites(next);
            }}>Quitar</button>
          </div>
        ))}
        <h2>Mis pedidos, citas, reservaciones y boletos</h2>
        <p className="muted">En la demostración no se guarda ningún pedido,
          cita, reservación ni compra real, así que no hay historial que
          mostrar.</p>
      </section>
    </main>
  );
}

function AccountAuth() {
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'login') {
        await signInWithEmail(String(f.get('email') ?? ''), String(f.get('password') ?? ''));
      } else {
        const hasSession = await signUpWithEmail({
          email: String(f.get('email') ?? ''),
          password: String(f.get('password') ?? ''),
          displayName: String(f.get('displayName') ?? ''),
        });
        if (!hasSession) {
          setNotice('Cuenta creada. Revisa tu correo para confirmarla y después inicia sesión aquí.');
          setMode('login');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la acción.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="wrap">
      <p><Link to="/marketplace"><Icon name="atras" size={18} /> Todas las tiendas</Link></p>
      <section className="card">
        <h1>Mi cuenta</h1>
        <p className="muted">
          La cuenta es <strong>opcional</strong>: puedes ver tiendas y enviar
          pedidos sin cuenta. Con cuenta guardas tus tiendas favoritas y
          ves el historial y seguimiento de los pedidos que envíes con
          sesión iniciada. Es una cuenta de cliente: no da acceso al panel de
          ningún negocio.
        </p>
        {error && <p className="notice error" role="alert">{error}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}
        <div className="row" role="tablist" aria-label="Acceso">
          <button type="button" role="tab" aria-selected={mode === 'register'}
            className={mode === 'register' ? 'primary' : ''}
            onClick={() => setMode('register')}>Crear mi cuenta</button>
          <button type="button" role="tab" aria-selected={mode === 'login'}
            className={mode === 'login' ? 'primary' : ''}
            onClick={() => setMode('login')}>Ya tengo cuenta</button>
        </div>
        <form className="form" onSubmit={(e) => void submit(e)}>
          {mode === 'register' && (
            <label>Tu nombre
              <input name="displayName" autoComplete="name" maxLength={120}
                placeholder="Ej. Ana López" />
            </label>
          )}
          <label>Correo
            <input name="email" type="email" required autoComplete="email"
              placeholder="tu@correo.com" />
          </label>
          <label>Contraseña
            <input name="password" type="password" required minLength={mode === 'register' ? 8 : undefined}
              autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
          </label>
          <button className="primary" disabled={busy}>
            {busy ? 'Un momento…'
              : mode === 'register' ? 'Crear mi cuenta' : 'Iniciar sesión'}
          </button>
        </form>
        {mode === 'login' && (
          <p className="muted small">
            <a href={`${import.meta.env.BASE_URL}recuperar`}>
              Olvidé mi contraseña
            </a>
          </p>
        )}
        <p className="muted small">
          ¿Trabajas en un negocio? Tu acceso al panel es con la invitación de
          tu equipo; esta cuenta de cliente es otra cosa.
        </p>
      </section>
    </main>
  );
}

function AccountHome({ userId, email, metadataName }: {
  userId: string; email: string; metadataName: string;
}) {
  const [profile, setProfile] = useState<CustomerProfile | null>(null);
  const [favorites, setFavorites] = useState<FavoriteStore[]>([]);
  const [requests, setRequests] = useState<MyRequest[]>([]);
  const [appointments, setAppointments] = useState<MyAppointment[] | null>([]);
  const [reservations, setReservations] = useState<
    MyLodgingReservation[] | null>([]);
  const [eventOrders, setEventOrders] = useState<
    MyEventOrder[] | null>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [cancellingFolio, setCancellingFolio] = useState<string | null>(null);

  const fetchAll = useCallback(() => Promise.all([
    ensureMyCustomerProfile(userId, metadataName),
    listMyFavoriteStores(),
    listMyRequests(),
    // Sin la migración 019: null y se avisa, sin romper la cuenta.
    listMyAppointments().catch(() => null),
    // Sin la migración 020: null y se avisa, sin romper la cuenta.
    listMyLodgingReservations().catch(() => null),
    listMyEventOrders().catch(() => null),
  ]), [userId, metadataName]);

  useEffect(() => {
    let cancelled = false;
    fetchAll()
      .then(([loadedProfile, loadedFavorites, loadedRequests,
        loadedAppointments, loadedReservations, loadedEventOrders]) => {
        if (cancelled) return;
        setProfile(loadedProfile);
        setFavorites(loadedFavorites);
        setRequests(loadedRequests);
        setAppointments(loadedAppointments);
        setReservations(loadedReservations);
        setEventOrders(loadedEventOrders);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'No se pudo cargar tu cuenta.');
        }
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [fetchAll]);

  // Historial vivo: consulta periódica silenciosa de estados (sin fingir
  // push); si falla, se conserva lo último cargado.
  useEffect(() => {
    const timer = window.setInterval(() => {
      listMyRequests()
        .then((loaded) => setRequests(loaded))
        .catch(() => undefined);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const cancelRequest = async (req: MyRequest) => {
    if (!window.confirm(
      `¿Cancelar tu pedido ${req.folio} de ${req.storeName}? Solo se puede porque el negocio aún no lo acepta.`)) {
      return;
    }
    setCancellingFolio(req.folio);
    setError('');
    try {
      await cancelMyRequest(req.trackingCode);
      setRequests(await listMyRequests());
      setNotice(`Pedido ${req.folio} cancelado.`);
    } catch (err) {
      setError(err instanceof Error
        ? err.message : 'No se pudo cancelar el pedido.');
      listMyRequests().then(setRequests).catch(() => undefined);
    } finally {
      setCancellingFolio(null);
    }
  };

  const load = () => {
    setLoading(true);
    setError('');
    fetchAll()
      .then(([loadedProfile, loadedFavorites, loadedRequests,
        loadedAppointments, loadedReservations, loadedEventOrders]) => {
        setProfile(loadedProfile);
        setFavorites(loadedFavorites);
        setRequests(loadedRequests);
        setAppointments(loadedAppointments);
        setReservations(loadedReservations);
        setEventOrders(loadedEventOrders);
      })
      .catch((err: unknown) =>
        setError(err instanceof Error ? err.message : 'No se pudo cargar tu cuenta.'))
      .finally(() => setLoading(false));
  };

  const saveProfile = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const next = {
      displayName: String(f.get('displayName') ?? ''),
      phone: String(f.get('phone') ?? ''),
    };
    const errors = validateCustomerProfile(next);
    if (errors.length > 0) {
      setError(errors.join(' '));
      return;
    }
    setError('');
    try {
      await upsertMyCustomerProfile(userId, next);
      setProfile(next);
      setNotice('Perfil guardado. Tu nombre y teléfono se usan para llenar tus pedidos más rápido.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar tu perfil.');
    }
  };

  return (
    <main className="wrap">
      <p><Link to="/marketplace"><Icon name="atras" size={18} /> Todas las tiendas</Link></p>
      <section className="card">
        <div className="row spread">
          <h1>Mi cuenta</h1>
          <button type="button" onClick={() => {
            void signOut().catch((err: unknown) =>
              setError(err instanceof Error ? err.message : 'No se pudo cerrar sesión.'));
          }}>Cerrar sesión</button>
        </div>
        <p className="muted">{email}</p>
        {error && <p className="notice error" role="alert">{error}</p>}
        {notice && <p className="notice" role="status">{notice}</p>}
        {loading ? (
          <p role="status"><span className="spinner" aria-hidden="true" /> Cargando…</p>
        ) : (
          <>
            <h2>Mi perfil</h2>
            <form className="form" onSubmit={(e) => void saveProfile(e)}
              key={`${profile?.displayName ?? ''}-${profile?.phone ?? ''}`}>
              <label>Nombre
                <input name="displayName" autoComplete="name" maxLength={120}
                  defaultValue={profile?.displayName ?? ''}
                  placeholder="Ej. Ana López" />
              </label>
              <label>Teléfono (10 dígitos)
                <input name="phone" type="tel" inputMode="tel" autoComplete="tel"
                  defaultValue={profile?.phone ?? ''} placeholder="Ej. 951 123 4567" />
                <small>Solo lo verá el negocio cuando envíes un pedido.</small>
              </label>
              <button className="primary">Guardar perfil</button>
            </form>

            <h2>Mis tiendas favoritas</h2>
            {favorites.length === 0 ? (
              <p className="muted">Aún no tienes favoritos. Toca el corazón en
                una tienda del <Link to="/marketplace">marketplace</Link>.</p>
            ) : favorites.map((fav) => (
              <div key={fav.storeId} className="row spread cuenta-row">
                <span>
                  {fav.slug && fav.name
                    ? <Link to={`/marketplace/${fav.slug}`}><strong>{fav.name}</strong></Link>
                    : <strong>Tienda ya no disponible en el marketplace</strong>}
                  <span className="muted small">
                    {[fav.locality, fav.municipality].filter(Boolean).join(', ')}
                    {fav.isOpen === null ? '' : fav.isOpen ? ' · Abierto' : ' · Cerrado'}
                  </span>
                </span>
                <button type="button" onClick={() => {
                  void setFavorite(userId, fav.storeId, false)
                    .then(() => setFavorites(
                      favorites.filter((f) => f.storeId !== fav.storeId)))
                    .catch((err: unknown) => setError(
                      err instanceof Error ? err.message : 'No se pudo quitar el favorito.'));
                }}>Quitar</button>
              </div>
            ))}

            <div className="row spread">
              <h2>Mis pedidos</h2>
              <button type="button" onClick={load}>Actualizar</button>
            </div>
            {requests.length === 0 ? (
              <p className="muted">
                Aún no hay pedidos en tu cuenta. Los que envíes con sesión
                iniciada aparecerán aquí con su seguimiento en vivo. Los
                enviados sin cuenta se consultan con su código de
                seguimiento en la tienda.
              </p>
            ) : requests.map((req) => (
              <article key={req.folio} className="cuenta-request">
                <div className="row spread">
                  <strong>{req.storeName}</strong>
                  <span className="badge">
                    {requestStatusLabel(req.status, req.fulfillmentType)}
                  </span>
                </div>
                <p className="muted small">
                  Folio {req.folio} · {fmtDate(req.createdAt)}
                  {isFulfillmentType(req.fulfillmentType)
                    ? ` · ${FULFILLMENT_LABELS[req.fulfillmentType]}` : ''}
                  {' '}· Subtotal {money(req.subtotal)}
                  {req.deliveryFee > 0
                    ? ` · Envío ${money(req.deliveryFee)}` : ''}
                  {' '}· Total {money(req.total)}
                  {' '}· {paymentStatusLabel(req.paymentStatus)}
                </p>
                {req.statusReason && (
                  <p className="small">Motivo: <strong>{req.statusReason}</strong></p>
                )}
                {req.items.length > 0 && (
                  <ul className="cuenta-items">
                    {req.items.map((item, i) => (
                      <li key={`${item.name}-${i}`}>
                        {item.quantity} × {item.name}{item.variantName ? ` · ${item.variantName}` : ''}{choiceSnapshotLabel(item.choices) ? ` · ${choiceSnapshotLabel(item.choices)}` : ''}{(item.extras ?? []).length > 0 ? ` + ${(item.extras ?? []).map((e) => e.name).join(', + ')}` : ''}{item.note ? ` (nota: ${item.note})` : ''} — {money(item.quantity * item.unitPrice)}
                      </li>
                    ))}
                  </ul>
                )}
                <p className="small cuenta-request-actions">
                  <Link to={`/marketplace/${req.storeSlug}`}>Ver tienda y seguimiento</Link>
                  {telLink(req.contactPhone) && (
                    <a href={telLink(req.contactPhone) ?? undefined}>
                      Llamar al negocio
                    </a>
                  )}
                  {whatsappLink(req.contactWhatsapp,
                    customerWhatsAppMessage(req.storeName, req.folio)) && (
                    <a target="_blank" rel="noreferrer"
                      href={whatsappLink(req.contactWhatsapp,
                        customerWhatsAppMessage(req.storeName, req.folio))
                        ?? undefined}>
                      WhatsApp al negocio
                    </a>
                  )}
                  {customerCanCancel(req.status) && req.trackingCode && (
                    <button type="button" className="danger"
                      disabled={cancellingFolio === req.folio}
                      onClick={() => void cancelRequest(req)}>
                      {cancellingFolio === req.folio
                        ? 'Cancelando…' : 'Cancelar pedido'}
                    </button>
                  )}
                  {req.trackingCode && (
                    <span className="muted">Código: {req.trackingCode}</span>
                  )}
                </p>
              </article>
            ))}

            <h2>Mis citas</h2>
            {appointments === null ? (
              <p className="muted">
                Las citas en línea aún no están activadas en el servidor
                (falta aplicar la migración 019). Tus citas con código se
                consultan en la tienda del negocio.
              </p>
            ) : appointments.length === 0 ? (
              <p className="muted">
                Aún no hay citas en tu cuenta. Las que agendes con sesión
                iniciada aparecerán aquí; sin cuenta se consultan con su
                código de seguimiento en la tienda.
              </p>
            ) : appointments.map((cita) => (
              <article key={cita.folio} className="cuenta-request">
                <div className="row spread">
                  <strong>{cita.storeName}</strong>
                  <span className="badge">
                    {appointmentCustomerLabel(cita.status)}
                  </span>
                </div>
                <p className="muted small">
                  Folio {cita.folio} · {cita.serviceName}
                  {' con '}{cita.professionalName}
                  {' · '}{fmtDate(cita.startsAt)}
                  {' · '}{money(cita.total)} al atender
                  {' '}· {paymentStatusLabel(cita.paymentStatus)}
                </p>
                <p className="small cuenta-request-actions">
                  <Link to={`/marketplace/${cita.storeSlug}`}>
                    Ver tienda y seguimiento
                  </Link>
                  {cita.trackingCode && (
                    <span className="muted">Código: {cita.trackingCode}</span>
                  )}
                </p>
              </article>
            ))}

            <h2>Mis reservaciones</h2>
            {reservations === null ? (
              <p className="muted">
                Las reservaciones en línea aún no están activadas en el
                servidor (falta aplicar la migración 020). Tus
                reservaciones con código se consultan en la tienda del
                negocio.
              </p>
            ) : reservations.length === 0 ? (
              <p className="muted">
                Aún no hay reservaciones en tu cuenta. Las que hagas con
                sesión iniciada aparecerán aquí; sin cuenta se consultan
                con su código de seguimiento en la tienda.
              </p>
            ) : reservations.map((reserva) => (
              <article key={reserva.folio} className="cuenta-request">
                <div className="row spread">
                  <strong>{reserva.storeName}</strong>
                  <span className="badge">
                    {lodgingCustomerLabel(reserva.status)}
                  </span>
                </div>
                <p className="muted small">
                  Folio {reserva.folio} · {reserva.unitName}
                  {' · '}{reserva.checkIn} → {reserva.checkOut}
                  {' · '}{reserva.nights} noche(s)
                  {' · '}{money(reserva.total)}
                  {' · saldo '}{money(reserva.balanceDue)}
                </p>
                <p className="small cuenta-request-actions">
                  <Link to={`/marketplace/${reserva.storeSlug}`}>
                    Ver tienda y seguimiento
                  </Link>
                  {reserva.trackingCode && (
                    <span className="muted">
                      Código: {reserva.trackingCode}
                    </span>
                  )}
                </p>
              </article>
            ))}

            <h2>Mis boletos</h2>
            {eventOrders === null ? (
              <p className="muted">
                La venta de boletos en línea aún no está activada en el
                servidor (falta aplicar la migración 020). Tus compras
                con código se consultan en la tienda del negocio.
              </p>
            ) : eventOrders.length === 0 ? (
              <p className="muted">
                Aún no hay boletos en tu cuenta. Los que compres con
                sesión iniciada aparecerán aquí; sin cuenta se consultan
                con su código de seguimiento en la tienda.
              </p>
            ) : eventOrders.map((compra) => (
              <article key={compra.folio} className="cuenta-request">
                <div className="row spread">
                  <strong>{compra.storeName}</strong>
                  <span className="badge">
                    {eventCustomerLabel(compra.status)}
                  </span>
                </div>
                <p className="muted small">
                  Folio {compra.folio} · {compra.eventName}
                  {' · '}{fmtDate(compra.sessionStartsAt)}
                  {' · '}{compra.ticketCount} boleto(s)
                  {compra.enteredCount > 0
                    ? ` · ${compra.enteredCount} ya entró` : ''}
                  {' · '}{money(compra.total)}
                  {' · saldo '}{money(compra.balanceDue)}
                </p>
                <p className="small cuenta-request-actions">
                  <Link to={`/marketplace/${compra.storeSlug}`}>
                    Ver tienda y códigos de acceso
                  </Link>
                  {compra.trackingCode && (
                    <span className="muted">
                      Código: {compra.trackingCode}
                    </span>
                  )}
                </p>
              </article>
            ))}

            <h2>Sellos y lealtad</h2>
            <p className="muted">
              <Icon name="lealtad" /> Tus sellos viven en cada negocio y aún no
              se muestran en esta cuenta: vincularlos requiere una verificación
              segura con el negocio, que está pendiente de aprobarse. Pregunta
              en tu tienda por tus sellos mientras tanto.
            </p>
          </>
        )}
      </section>
    </main>
  );
}
