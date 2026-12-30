// Ruta /superadmin — panel del superadministrador de la plataforma.
// Solo platform_admins (la base lo impone en cada RPC; un dueño o
// administrador de negocio no ve este panel ni datos de otros
// establecimientos). Aquí se aceptan/rechazan solicitudes, se crean
// establecimientos a mano y se administran tiendas y planes, sin ver
// ventas, clientes ni caja de ningún negocio.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { signInWithEmail, signOut, useSession } from '../../shared/auth';
import { Icon } from '../../shared/icons';
import { buildInvitationLink } from '../personal';
import { BusinessRequestForm } from './BusinessRequestForm';
import {
  acceptBusinessRequest, changeStorePlan, createBusinessDirect,
  fetchMyBusinessAccess, listBusinessRequests, listPlatformAudit,
  listPlatformPlans, listPlatformStores, reissueOwnerInvitation,
  rejectBusinessRequest, setStoreActive,
} from './services';
import { AdminCobros } from './AdminCobros';
import { AdminPlanes } from './AdminPlanes';
import { AdminRespaldo } from './AdminRespaldo';
import {
  STATE_LABELS, formatMoneyMxn, type PlatformPlan,
  type SubscriptionState,
} from './suscripciones';
import {
  AUDIT_LABELS, DEMO_REQUESTS, DEMO_STORES, EMPTY_REQUEST, PLATFORM_PLANS,
  STATUS_LABELS, acceptedWhatsAppMessage, formatDate,
  isValidSlug, rejectedWhatsAppMessage, slugifyBusinessName,
  validateBusinessRequest, whatsappLink,
  type BusinessRequestInput, type PlatformAuditEntry,
  type PlatformRequest, type PlatformStore, type ProvisionResult,
  type RegistrationStatus, type RejectedResult,
} from './registro';
import '../../presentation/styles.css';
import './plataforma.css';

type Tab = 'solicitudes' | 'establecimientos' | 'crear' | 'planes' | 'cobros' | 'respaldo' | 'actividad';
type PlanOption = { id: string; label: string };
type StatusFilter = RegistrationStatus | 'todas';

interface ActionResult {
  title: string;
  detail: string;
  invitationLink: string | null;
  whatsapp: string | null;
}

function invitationUrl(token: string | null): string | null {
  if (!token) return null;
  return buildInvitationLink(
    window.location.origin, import.meta.env.BASE_URL, token,
  );
}

function provisionResultBox(result: ProvisionResult): ActionResult {
  const link = invitationUrl(result.invitationToken);
  const detail = result.ownerMode === 'membresia'
    ? `${result.ownerName} ya tenía cuenta con ${result.ownerEmail}: quedó como propietario de «${result.storeName}» y puede entrar desde «Soy negocio».`
    : result.ownerMode === 'invitacion_sin_token'
      ? `«${result.storeName}» ya existía de un envío anterior. El enlace de propietario no se puede volver a mostrar; si se perdió, genera uno nuevo en Establecimientos.`
      : `«${result.storeName}» quedó creado. Comparte este enlace de un solo uso con ${result.ownerName} (${result.ownerEmail}) para que cree su cuenta y entre como propietario. Vence en 14 días y no se vuelve a mostrar. No se envió ningún correo.`;
  return {
    title: `Establecimiento listo: ${result.storeName}`,
    detail,
    invitationLink: link,
    whatsapp: whatsappLink(result.ownerPhone, acceptedWhatsAppMessage({
      ownerName: result.ownerName, storeName: result.storeName,
      invitationLink: link,
    })),
  };
}

function ResultBox({ result, onClose }: {
  result: ActionResult; onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <section className="card highlight" role="status" aria-label={result.title}>
      <h2><Icon name="ok" /> {result.title}</h2>
      <p>{result.detail}</p>
      {result.invitationLink && (
        <div className="plataforma-link-box">
          <label>Enlace de propietario (un solo uso)
            <input readOnly value={result.invitationLink}
              onFocus={(e) => e.currentTarget.select()} />
          </label>
          <div className="row wrap">
            <button type="button" onClick={() => {
              void navigator.clipboard?.writeText(result.invitationLink ?? '')
                .then(() => setCopied(true))
                .catch(() => setCopied(false));
            }}>
              {copied ? 'Enlace copiado' : 'Copiar enlace'}
            </button>
            {result.whatsapp && (
              <a className="primary-link" href={result.whatsapp}
                target="_blank" rel="noreferrer">
                Enviar por WhatsApp
              </a>
            )}
          </div>
        </div>
      )}
      {!result.invitationLink && result.whatsapp && (
        <p>
          <a className="primary-link" href={result.whatsapp}
            target="_blank" rel="noreferrer">
            Avisar por WhatsApp
          </a>
        </p>
      )}
      <p><button type="button" onClick={onClose}>Cerrar aviso</button></p>
    </section>
  );
}

function RequestCard({ request, demo, plans, onDone }: {
  request: PlatformRequest;
  demo: boolean;
  plans: PlanOption[];
  onDone: (result: ActionResult) => Promise<void>;
}) {
  const [open, setOpen] = useState(request.status === 'pendiente');
  const [planId, setPlanId] = useState('basico');
  const [slug, setSlug] = useState(slugifyBusinessName(request.businessName));
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (action: () => Promise<ActionResult>) => {
    setBusy(true);
    setError('');
    try {
      await onDone(await action());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la acción.');
    } finally {
      setBusy(false);
    }
  };

  const accept = () => {
    if (slug.trim() && !isValidSlug(slug.trim())) {
      setError('El identificador solo puede llevar letras minúsculas, números y guiones (de 3 a 60 caracteres).');
      return;
    }
    if (!window.confirm(
      `¿Aceptar «${request.businessName}»? Se crea su establecimiento con el plan elegido y ${request.ownerName} queda como propietario.`,
    )) return;
    void run(async () => provisionResultBox(await acceptBusinessRequest({
      requestId: request.id, planId, slug: slug.trim() || null,
    })));
  };

  const reject = () => {
    if (reason.trim().length < 5) {
      setError('Escribe el motivo para poder explicárselo a la persona.');
      return;
    }
    if (!window.confirm(
      `¿No aceptar «${request.businessName}»? El motivo queda registrado y podrás avisarle por WhatsApp.`,
    )) return;
    void run(async () => {
      const rejected: RejectedResult = await rejectBusinessRequest(
        request.id, reason,
      );
      return {
        title: `Solicitud no aceptada: ${rejected.businessName}`,
        detail: `Motivo registrado: ${rejected.rejectionReason} No se creó ninguna tienda ni cuenta. Avísale a ${rejected.ownerName} por WhatsApp cuando puedas.`,
        invitationLink: null,
        whatsapp: whatsappLink(rejected.ownerPhone, rejectedWhatsAppMessage({
          ownerName: rejected.ownerName,
          businessName: rejected.businessName,
          reason: rejected.rejectionReason,
        })),
      };
    });
  };

  return (
    <article className="card plataforma-card">
      <div className="plataforma-card-head">
        <div>
          <h3 style={{ margin: 0 }}>{request.businessName}</h3>
          <p className="plataforma-meta">
            {request.sectorLabel} · {request.municipality}
            {request.locality ? `, ${request.locality}` : ''}
            {' · '}{request.folio} · {formatDate(request.createdAt)}
            {request.source === 'manual_superadmin' ? ' · Alta manual' : ''}
          </p>
        </div>
        <span className={`plataforma-badge ${request.status}`}>
          {STATUS_LABELS[request.status]}
        </span>
      </div>
      <p className="plataforma-meta">
        Responsable: {request.ownerName} · {request.phone} · {request.email}
        {request.ownerHasAccount ? ' · Ya tiene cuenta con ese correo' : ''}
      </p>
      <button type="button" aria-expanded={open}
        onClick={() => setOpen(!open)}>
        {open ? 'Ocultar detalle' : 'Ver detalle completo'}
      </button>
      {open && (
        <>
          <dl className="plataforma-detail">
            <dt>Descripción</dt>
            <dd>{request.description || 'Sin descripción.'}</dd>
            <dt>Menú / fotos</dt>
            <dd>
              {request.hasMenu ? 'Ya tiene menú o lista de precios. ' : 'Sin menú todavía. '}
              {request.hasPhotos ? 'Ya tiene fotos.' : 'Sin fotos todavía.'}
            </dd>
            {request.storeSlug && (
              <>
                <dt>Establecimiento</dt>
                <dd>{request.storeName} ({request.storeSlug})</dd>
              </>
            )}
            {request.rejectionReason && (
              <>
                <dt>Motivo del rechazo</dt>
                <dd>{request.rejectionReason}</dd>
              </>
            )}
          </dl>
          {error && <p className="notice error" role="alert">{error}</p>}
          {request.status === 'pendiente' && (
            demo ? (
              <p className="notice warn" role="note">
                Demostración: en la app real aquí aceptas o no aceptas la
                solicitud. Nada de esto se guarda.
              </p>
            ) : (
              <>
                <div className="plataforma-actions">
                  <label>Plan inicial
                    <select value={planId} disabled={busy}
                      onChange={(e) => setPlanId(e.target.value)}>
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                      ))}
                    </select>
                  </label>
                  <label>Identificador del negocio
                    <input value={slug} disabled={busy}
                      onChange={(e) => setSlug(e.target.value)} />
                  </label>
                  <button type="button" className="primary" disabled={busy}
                    onClick={accept}>
                    {busy ? 'Un momento…' : 'Aceptar y crear establecimiento'}
                  </button>
                </div>
                <div className="form" style={{ marginTop: 16 }}>
                  <label>Motivo si no se acepta
                    <textarea value={reason} disabled={busy} rows={2}
                      maxLength={500}
                      placeholder="Ej. Por ahora solo registramos negocios de la zona."
                      onChange={(e) => setReason(e.target.value)} />
                  </label>
                  <div>
                    <button type="button" className="danger" disabled={busy}
                      onClick={reject}>
                      No aceptar
                    </button>
                  </div>
                </div>
              </>
            )
          )}
        </>
      )}
    </article>
  );
}

function StoreCard({ store, demo, plans, onDone }: {
  store: PlatformStore;
  demo: boolean;
  plans: PlanOption[];
  onDone: (result: ActionResult | null) => Promise<void>;
}) {
  const [planId, setPlanId] = useState(store.planId ?? 'basico');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = async (action: () => Promise<ActionResult | null>) => {
    setBusy(true);
    setError('');
    try {
      await onDone(await action());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la acción.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="card plataforma-card">
      <div className="plataforma-card-head">
        <div>
          <h3 style={{ margin: 0 }}>{store.name}</h3>
          <p className="plataforma-meta">
            {store.sectorLabel}
            {store.municipality ? ` · ${store.municipality}` : ''}
            {store.locality ? `, ${store.locality}` : ''}
            {' · '}desde el {formatDate(store.createdAt)}
            {' · '}{store.isPublic ? 'Visible en la app' : 'Aún no visible en la app'}
          </p>
        </div>
        <span className={`plataforma-badge ${store.isActive ? 'activa' : 'suspendida'}`}>
          {store.isActive ? 'Activo' : 'Suspendido'}
        </span>
      </div>
      <p className="plataforma-meta">
        Plan: {store.planName ?? 'Sin plan'}
        {store.subscriptionState
          ? ` (${STATE_LABELS[store.subscriptionState as SubscriptionState]
              ?? store.subscriptionState}`
            + `${store.periodEnd ? `, vence el ${formatDate(store.periodEnd)}` : ''})`
          : ''}
        {' · '}Propietario:{' '}
        {store.hasOwner
          ? `${store.ownerName || store.ownerEmail} (${store.ownerEmail})`
          : store.hasPendingOwnerInvitation
            ? `invitación pendiente para ${store.pendingOwnerEmail}`
            : 'sin propietario activo'}
        {' · '}{store.memberCount} {store.memberCount === 1 ? 'miembro' : 'miembros'}
      </p>
      {error && <p className="notice error" role="alert">{error}</p>}
      {demo ? (
        <p className="notice warn" role="note">
          Demostración: las acciones administrativas se hacen en la app real.
        </p>
      ) : (
        <div className="plataforma-actions">
          <label>Plan
            <select value={planId} disabled={busy}
              onChange={(e) => setPlanId(e.target.value)}>
              {plans.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </label>
          <button type="button" disabled={busy || planId === store.planId}
            onClick={() => {
              if (!window.confirm(`¿Cambiar el plan de «${store.name}»? Queda registrado en la actividad.`)) return;
              void run(async () => {
                await changeStorePlan(store.id, planId, '');
                return {
                  title: `Plan cambiado: ${store.name}`,
                  detail: 'El nuevo plan quedó aplicado y registrado. No se hizo ningún cobro.',
                  invitationLink: null, whatsapp: null,
                };
              });
            }}>
            Cambiar plan
          </button>
          {!store.hasOwner && (
            <button type="button" disabled={busy}
              onClick={() => {
                if (!window.confirm(`¿Generar un nuevo enlace de propietario para «${store.name}»? El enlace anterior deja de funcionar.`)) return;
                void run(async () => {
                  const reissued = await reissueOwnerInvitation(store.id);
                  const link = invitationUrl(reissued.invitationToken);
                  return {
                    title: reissued.ownerMode === 'membresia'
                      ? `Propietario activado: ${reissued.storeName}`
                      : `Nuevo enlace de propietario: ${reissued.storeName}`,
                    detail: reissued.ownerMode === 'membresia'
                      ? `${reissued.ownerName || reissued.ownerEmail} ya tenía cuenta: quedó como propietario y puede entrar desde «Soy negocio».`
                      : `Comparte este enlace de un solo uso con ${reissued.ownerName || reissued.ownerEmail}. Vence en 14 días; el anterior ya no funciona.`,
                    invitationLink: link,
                    whatsapp: whatsappLink(reissued.ownerPhone, acceptedWhatsAppMessage({
                      ownerName: reissued.ownerName || 'hola',
                      storeName: reissued.storeName,
                      invitationLink: link,
                    })),
                  };
                });
              }}>
              Nuevo enlace de propietario
            </button>
          )}
          {store.isActive ? (
            <button type="button" className="danger" disabled={busy}
              onClick={() => {
                if (!window.confirm(`¿Suspender «${store.name}»? Su equipo no podrá entrar al panel y dejará de verse en la app hasta reactivarlo. No se borra ningún dato.`)) return;
                void run(async () => {
                  await setStoreActive(store.id, false, '');
                  return {
                    title: `Establecimiento suspendido: ${store.name}`,
                    detail: 'Quedó registrado en la actividad. Puedes reactivarlo cuando quieras; no se borró ningún dato.',
                    invitationLink: null, whatsapp: null,
                  };
                });
              }}>
              Suspender
            </button>
          ) : (
            <button type="button" className="primary" disabled={busy}
              onClick={() => void run(async () => {
                await setStoreActive(store.id, true, '');
                return {
                  title: `Establecimiento activado: ${store.name}`,
                  detail: 'Su equipo ya puede entrar de nuevo a su panel.',
                  invitationLink: null, whatsapp: null,
                };
              })}>
              Activar
            </button>
          )}
        </div>
      )}
    </article>
  );
}

export function SuperadminPage() {
  const { session, loading, demo } = useSession();
  const [tab, setTab] = useState<Tab>('solicitudes');
  const [filter, setFilter] = useState<StatusFilter>('pendiente');
  const [isAdmin, setIsAdmin] = useState<boolean | null>(demo ? true : null);
  const [requests, setRequests] = useState<PlatformRequest[]>(
    demo ? DEMO_REQUESTS : [],
  );
  const [stores, setStores] = useState<PlatformStore[]>(
    demo ? DEMO_STORES : [],
  );
  const [audit, setAudit] = useState<PlatformAuditEntry[]>([]);
  const [livePlans, setLivePlans] = useState<PlatformPlan[]>([]);
  const [loadError, setLoadError] = useState('');
  const [result, setResult] = useState<ActionResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const [createInput, setCreateInput] = useState<BusinessRequestInput>(EMPTY_REQUEST);
  const [createPlan, setCreatePlan] = useState('basico');
  const [createSlug, setCreateSlug] = useState('');
  const [createKey, setCreateKey] = useState(() =>
    (globalThis.crypto?.randomUUID
      ? globalThis.crypto.randomUUID()
      : `manual-${Date.now()}`));

  const reload = useCallback(async () => {
    if (demo) return;
    const [foundRequests, foundStores, foundAudit] = await Promise.all([
      listBusinessRequests(null), listPlatformStores(), listPlatformAudit(),
    ]);
    setRequests(foundRequests);
    setStores(foundStores);
    setAudit(foundAudit);
    // Planes reales para los selectores; si falta la migración 021 se
    // conserva el catálogo de referencia y la pestaña Planes avisa.
    try {
      const found = await listPlatformPlans();
      setLivePlans(found.plans);
    } catch {
      setLivePlans([]);
    }
  }, [demo]);

  useEffect(() => {
    if (demo || !session) return;
    let cancelled = false;
    fetchMyBusinessAccess()
      .then(async (access) => {
        if (cancelled) return;
        setIsAdmin(Boolean(access?.isPlatformAdmin));
        if (access?.isPlatformAdmin) await reload();
      })
      .catch((err) => {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : 'No se pudo cargar el panel.');
        }
      });
    return () => { cancelled = true; };
  }, [demo, session, reload]);

  const counts = useMemo(() => ({
    pendiente: requests.filter((r) => r.status === 'pendiente').length,
    aceptada: requests.filter((r) => r.status === 'aceptada').length,
    rechazada: requests.filter((r) => r.status === 'rechazada').length,
    todas: requests.length,
  }), [requests]);

  const planOptions: PlanOption[] = livePlans.length > 0
    ? livePlans.filter((p) => p.isActive).map((p) => ({
        id: p.id,
        label: `${p.name} · ${formatMoneyMxn(p.priceMonthlyMxn)}/mes`
          + (p.isProvisional ? ' (provisional)' : ''),
      }))
    : PLATFORM_PLANS.map((p) => ({ id: p.id, label: p.label }));
  const visibleRequests = filter === 'todas'
    ? requests : requests.filter((r) => r.status === filter);

  const afterAction = async (actionResult: ActionResult | null) => {
    if (actionResult) setResult(actionResult);
    await reload();
    window.scrollTo({ top: 0 });
  };

  const login = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await signInWithEmail(
        String(form.get('email') ?? ''), String(form.get('password') ?? ''),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible iniciar sesión.');
    } finally {
      setBusy(false);
    }
  };

  const createDirect = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const validation = validateBusinessRequest(createInput);
    if (validation.length > 0) {
      setError(validation.join(' '));
      return;
    }
    if (createSlug.trim() && !isValidSlug(createSlug.trim())) {
      setError('El identificador solo puede llevar letras minúsculas, números y guiones (de 3 a 60 caracteres).');
      return;
    }
    if (demo) {
      setError('Demostración: aquí no se crea ningún establecimiento real.');
      return;
    }
    if (!window.confirm(
      `¿Crear «${createInput.businessName}» ahora? ${createInput.ownerName} quedará como propietario.`,
    )) return;
    setBusy(true);
    try {
      const created = await createBusinessDirect({
        request: createInput, planId: createPlan,
        slug: createSlug.trim() || null, idempotencyKey: createKey,
      });
      setCreateInput(EMPTY_REQUEST);
      setCreateSlug('');
      setCreateKey(globalThis.crypto?.randomUUID
        ? globalThis.crypto.randomUUID() : `manual-${Date.now()}`);
      await afterAction(provisionResultBox(created));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo crear el establecimiento.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="plataforma-page wide">
      <div className="plataforma-top">
        <Link className="plataforma-back" to="/">
          <Icon name="atras" size={18} /> Inicio
        </Link>
        <span className="plataforma-brand">APP RESTAURANTE · PLATAFORMA</span>
      </div>

      <h1>Panel del superadministrador</h1>
      <p className="plataforma-intro">
        Aquí aceptas o no aceptas los negocios que quieren registrarse,
        creas establecimientos, pones los precios de los planes y
        registras los cobros de suscripción. No ves ventas, clientes ni
        caja de ningún negocio: cada establecimiento es privado.
      </p>
      {demo && (
        <p className="notice warn" role="note">
          <Icon name="alerta" /> Demostración con datos de ejemplo
          etiquetados. Las acciones reales se hacen en la app conectada con
          tu cuenta de superadministrador.
        </p>
      )}

      {!demo && loading && <p role="status">Cargando…</p>}

      {!demo && !loading && !session && (
        <section className="card" aria-labelledby="super-login">
          <h2 id="super-login">Inicia sesión</h2>
          <p className="muted">
            Entra con la cuenta del superadministrador de la plataforma.
          </p>
          {error && <p className="notice error" role="alert">{error}</p>}
          <form className="form" onSubmit={(e) => void login(e)}>
            <label>Correo electrónico
              <input name="email" type="email" required autoComplete="username"
                inputMode="email" placeholder="tu@correo.com" />
            </label>
            <label>Contraseña
              <input name="password" type="password" required
                autoComplete="current-password" placeholder="Tu contraseña" />
            </label>
            <button type="submit" className="primary" disabled={busy}>
              {busy ? 'Entrando…' : 'Entrar'}
            </button>
          </form>
        </section>
      )}

      {!demo && session && isAdmin === false && (
        <section className="card" role="alert">
          <h2>Esta cuenta no es superadministrador</h2>
          <p>
            Sesión iniciada como <strong>{session.user.email}</strong>. Solo
            el superadministrador de la plataforma puede ver solicitudes y
            establecimientos. Si tienes un negocio, entra desde{' '}
            <Link to="/soy-negocio">«Soy negocio»</Link>.
          </p>
          <button type="button" onClick={() => {
            void signOut().then(() => setIsAdmin(null));
          }}>
            Cerrar sesión
          </button>
        </section>
      )}

      {(demo || (session && isAdmin)) && (
        <>
          {loadError && <p className="notice error" role="alert">{loadError}</p>}
          {result && (
            <ResultBox result={result} onClose={() => setResult(null)} />
          )}
          <nav className="plataforma-tabs" aria-label="Secciones del panel">
            {([
              ['solicitudes', `Solicitudes (${counts.pendiente} en revisión)`],
              ['establecimientos', `Establecimientos (${stores.length})`],
              ['crear', 'Crear establecimiento'],
              ['planes', 'Planes y precios'],
              ['cobros', 'Cobros'],
              ['respaldo', 'Respaldo'],
              ['actividad', 'Actividad'],
            ] as [Tab, string][]).map(([id, label]) => (
              <button key={id} type="button"
                className={tab === id ? 'primary' : ''}
                aria-current={tab === id ? 'page' : undefined}
                onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
            {!demo && session && (
              <button type="button" onClick={() => {
                void signOut().then(() => setIsAdmin(null));
              }}>
                Cerrar sesión ({session.user.email})
              </button>
            )}
          </nav>

          {tab === 'solicitudes' && (
            <section aria-label="Solicitudes de registro">
              <div className="plataforma-chips" role="group"
                aria-label="Filtrar solicitudes por estado">
                {([
                  ['pendiente', `En revisión (${counts.pendiente})`],
                  ['aceptada', `Aceptadas (${counts.aceptada})`],
                  ['rechazada', `No aceptadas (${counts.rechazada})`],
                  ['todas', `Todas (${counts.todas})`],
                ] as [StatusFilter, string][]).map(([id, label]) => (
                  <button key={id} type="button"
                    className={filter === id ? 'primary' : ''}
                    aria-current={filter === id ? 'true' : undefined}
                    onClick={() => setFilter(id)}>
                    {label}
                  </button>
                ))}
              </div>
              {visibleRequests.length === 0 ? (
                <section className="card">
                  <h2>Sin solicitudes aquí</h2>
                  <p className="muted">
                    {filter === 'pendiente'
                      ? 'No hay negocios esperando revisión. Comparte el enlace de «Registra tu negocio» para recibir solicitudes.'
                      : 'Todavía no hay solicitudes en este estado.'}
                  </p>
                  <p><Link to="/registra-tu-negocio">Ver el formulario público</Link></p>
                </section>
              ) : visibleRequests.map((request) => (
                <RequestCard key={request.id} request={request} demo={demo} plans={planOptions}
                  onDone={afterAction} />
              ))}
            </section>
          )}

          {tab === 'establecimientos' && (
            <section aria-label="Establecimientos de la plataforma">
              {stores.length === 0 ? (
                <section className="card">
                  <h2>Aún no hay establecimientos</h2>
                  <p className="muted">
                    Acepta una solicitud o crea el primero desde «Crear
                    establecimiento».
                  </p>
                </section>
              ) : stores.map((store) => (
                <StoreCard key={store.id} store={store} demo={demo} plans={planOptions}
                  onDone={afterAction} />
              ))}
            </section>
          )}

          {tab === 'crear' && (
            <section className="card" aria-labelledby="super-crear">
              <h2 id="super-crear">Crear establecimiento directamente</h2>
              <p className="muted">
                Para cuando tú mismo das de alta un negocio. Queda creado al
                momento y la persona responsable queda como propietario
                (enlace de un solo uso si aún no tiene cuenta).
              </p>
              {error && <p className="notice error" role="alert">{error}</p>}
              <form onSubmit={(e) => void createDirect(e)} noValidate>
                <BusinessRequestForm value={createInput}
                  onChange={setCreateInput} disabled={busy} />
                <div className="plataforma-actions">
                  <label>Plan inicial
                    <select value={createPlan} disabled={busy}
                      onChange={(e) => setCreatePlan(e.target.value)}>
                      {planOptions.map((p) => (
                        <option key={p.id} value={p.id}>{p.label}</option>
                      ))}
                    </select>
                  </label>
                  <label>Identificador (opcional)
                    <input value={createSlug} disabled={busy}
                      placeholder={createInput.businessName
                        ? slugifyBusinessName(createInput.businessName)
                        : 'se genera del nombre'}
                      onChange={(e) => setCreateSlug(e.target.value)} />
                  </label>
                  <button type="submit" className="primary" disabled={busy}>
                    {busy ? 'Creando…' : 'Crear establecimiento'}
                  </button>
                </div>
              </form>
            </section>
          )}

          {tab === 'planes' && <AdminPlanes demo={demo} />}

          {tab === 'cobros' && <AdminCobros demo={demo} />}

          {tab === 'respaldo' && <AdminRespaldo demo={demo} />}

          {tab === 'actividad' && (
            <section className="card plataforma-audit" aria-label="Actividad de la plataforma">
              <h2>Actividad reciente</h2>
              <p className="muted">
                Cada decisión queda registrada: quién la hizo, cuándo y sobre
                qué negocio.
              </p>
              {demo || audit.length === 0 ? (
                <p className="muted">
                  {demo
                    ? 'Demostración: aquí verías el historial real de decisiones.'
                    : 'Todavía no hay actividad registrada.'}
                </p>
              ) : (
                <ul>
                  {audit.map((entry) => (
                    <li key={entry.id}>
                      <strong>{AUDIT_LABELS[entry.action] ?? entry.action}</strong>
                      {entry.storeName ? ` · ${entry.storeName}` : ''}
                      {typeof entry.detail.folio === 'string'
                        ? ` · ${entry.detail.folio}` : ''}
                      <br />
                      <span className="muted">
                        {formatDate(entry.createdAt)}
                        {entry.actorEmail ? ` · ${entry.actorEmail}` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}
