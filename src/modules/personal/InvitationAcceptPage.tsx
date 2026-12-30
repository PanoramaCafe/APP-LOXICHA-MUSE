// Ruta pública /invitacion/:token — aceptación de invitación de personal.
// Exige cuenta con el correo invitado (la RPC lo verifica); sin sesión se
// ofrece iniciar sesión o registrarse aquí mismo. En demo se explica que
// las invitaciones reales requieren Supabase; no se finge aceptación.
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  signInWithEmail, signOut, signUpWithEmail, useSession,
} from '../../shared/auth';
import { Icon } from '../../shared/icons';
import { acceptInvitation, type AcceptedInvitation } from './services';
import { ROLE_LABELS } from './invitations';
import '../../presentation/styles.css';
import './personal.css';

export function InvitationAcceptPage() {
  const { token = '' } = useParams<{ token: string }>();
  const { session, loading, demo } = useSession();
  const [mode, setMode] = useState<'login' | 'register'>('register');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [accepted, setAccepted] = useState<AcceptedInvitation | null>(null);

  const submitAuth = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email') ?? '');
    const password = String(f.get('password') ?? '');
    const displayName = String(f.get('displayName') ?? '');
    setBusy(true);
    setError('');
    setNotice('');
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password);
        setNotice('Sesión iniciada. Ahora acepta la invitación abajo.');
      } else {
        const hasSession = await signUpWithEmail({ email, password, displayName });
        setNotice(hasSession
          ? 'Cuenta creada. Ahora acepta la invitación abajo.'
          : 'Cuenta creada. Revisa tu correo para confirmarla y después vuelve a abrir este enlace de invitación para aceptarla.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo completar la acción.');
    } finally {
      setBusy(false);
    }
  };

  const accept = async () => {
    setBusy(true);
    setError('');
    try {
      setAccepted(await acceptInvitation(token));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo aceptar la invitación.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="wrap">
      <section className="card" aria-labelledby="invitation-title">
        <h1 id="invitation-title">Invitación a un equipo</h1>
        {demo ? (
          <>
            <p className="notice" role="note">
              <Icon name="alerta" /> Demostración: este entorno no está
              conectado, así que aquí no se puede aceptar ninguna
              invitación real. Abre el enlace en la app conectada de tu negocio.
            </p>
            <p><Link to="/marketplace">Ver tiendas abiertas</Link></p>
          </>
        ) : accepted ? (
          <>
            <p role="status">
              <Icon name="ok" /> ¡Ya eres parte de <strong>{accepted.storeName}</strong>
              {' '}como {ROLE_LABELS[accepted.role]}!
            </p>
            {accepted.role === 'owner' ? (
              <>
                <p>
                  Como propietario, en tu resumen te guiamos paso a paso
                  según tu giro: menú o catálogo, servicios y citas,
                  reservaciones o boletos.
                </p>
                <p>
                  <Link className="primary-link"
                    to={`/panel/${accepted.storeSlug}?tab=dashboard`}>
                    Entrar y configurar mi negocio
                  </Link>
                </p>
              </>
            ) : (
              <p>
                <Link className="primary-link" to={`/panel/${accepted.storeSlug}`}>
                  Entrar al panel de {accepted.storeName}
                </Link>
              </p>
            )}
          </>
        ) : loading ? (
          <p role="status"><span className="spinner" aria-hidden="true" /> Cargando…</p>
        ) : (
          <>
            <p className="muted">
              Un negocio te invitó a su equipo. Para aceptar necesitas una
              cuenta con <strong>el mismo correo al que llegó la invitación</strong>;
              el enlace es de un solo uso y tiene fecha de vencimiento.
            </p>
            {error && <p className="notice error" role="alert">{error}</p>}
            {notice && <p className="notice" role="status">{notice}</p>}

            {!session ? (
              <>
                <div className="row" role="tablist" aria-label="Acceso">
                  <button type="button" role="tab" aria-selected={mode === 'register'}
                    className={mode === 'register' ? 'primary' : ''}
                    onClick={() => setMode('register')}>
                    Crear mi cuenta
                  </button>
                  <button type="button" role="tab" aria-selected={mode === 'login'}
                    className={mode === 'login' ? 'primary' : ''}
                    onClick={() => setMode('login')}>
                    Ya tengo cuenta
                  </button>
                </div>
                <form className="form" onSubmit={(e) => void submitAuth(e)}>
                  {mode === 'register' && (
                    <label>Tu nombre
                      <input name="displayName" autoComplete="name"
                        placeholder="Ej. Ana López" maxLength={120} />
                    </label>
                  )}
                  <label>Correo invitado
                    <input name="email" type="email" required
                      autoComplete="email" placeholder="tu@correo.com" />
                  </label>
                  <label>Contraseña
                    <input name="password" type="password" required minLength={mode === 'register' ? 8 : undefined}
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
                  </label>
                  <button className="primary" disabled={busy}>
                    {busy ? 'Un momento…'
                      : mode === 'register' ? 'Crear cuenta' : 'Iniciar sesión'}
                  </button>
                </form>
              </>
            ) : (
              <>
                <p>
                  Sesión iniciada como <strong>{session.user.email}</strong>.
                  Si la invitación era para otro correo, cierra sesión y entra
                  con ese correo.
                </p>
                <div className="row wrap">
                  <button type="button" className="primary" disabled={busy}
                    onClick={() => void accept()}>
                    {busy ? 'Aceptando…' : 'Aceptar invitación'}
                  </button>
                  <button type="button" disabled={busy} onClick={() => {
                    void signOut().catch((err: unknown) =>
                      setError(err instanceof Error ? err.message : 'No se pudo cerrar sesión.'));
                  }}>
                    Usar otra cuenta
                  </button>
                </div>
              </>
            )}
          </>
        )}
      </section>
    </main>
  );
}
