// Ruta /soy-negocio — puerta de entrada de los negocios desde la primera
// pantalla: registrar un negocio nuevo o entrar con una cuenta existente
// (propietario/personal de un establecimiento, o superadministrador).
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { signInWithEmail, signOut, useSession } from '../../shared/auth';
import { Icon } from '../../shared/icons';
import {
  fetchMyBusinessAccess, type MyBusinessAccess,
} from './services';
import '../../presentation/styles.css';
import './plataforma.css';

const ROLE_LABEL: Record<string, string> = {
  owner: 'Propietario', admin: 'Administrador', staff: 'Personal',
};

export function SoyNegocioPage() {
  const { session, loading, demo } = useSession();
  const navigate = useNavigate();
  const [access, setAccess] = useState<MyBusinessAccess | null>(null);
  const [accessError, setAccessError] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (demo || !session) return;
    let cancelled = false;
    fetchMyBusinessAccess()
      .then((found) => { if (!cancelled) setAccess(found); })
      .catch((err) => {
        if (!cancelled) {
          setAccessError(err instanceof Error ? err.message : 'No se pudo cargar tu acceso.');
        }
      });
    return () => { cancelled = true; };
  }, [demo, session, reload]);

  const login = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await signInWithEmail(
        String(form.get('email') ?? ''), String(form.get('password') ?? ''),
      );
      const found = await fetchMyBusinessAccess();
      setAccess(found);
      // Un solo negocio: directo a su panel. Superadmin sin negocio: a su panel.
      if (found && found.memberships.length === 1 && !found.isPlatformAdmin) {
        navigate(`/panel/${found.memberships[0].slug}`);
      } else if (found && found.memberships.length === 0 && found.isPlatformAdmin) {
        navigate('/superadmin');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No fue posible iniciar sesión.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="plataforma-page">
      <div className="plataforma-top">
        <Link className="plataforma-back" to="/">
          <Icon name="atras" size={18} /> Inicio
        </Link>
        <span className="plataforma-brand">APP RESTAURANTE</span>
      </div>

      <h1>Soy negocio</h1>
      <p className="plataforma-intro">
        Registra tu establecimiento para vender y administrarlo desde tu
        teléfono, o entra si ya tienes cuenta.
      </p>

      <div className="plataforma-choices">
        <Link className="plataforma-choice primary" to="/registra-tu-negocio">
          <strong>Registrar mi negocio</strong>
          <span>
            Llena el formulario y te contactamos. Sin conocimientos
            técnicos: te guiamos paso a paso.
          </span>
        </Link>
        <a className="plataforma-choice" href="#ya-tengo-cuenta">
          <strong>Ya tengo cuenta</strong>
          <span>Entra al panel de tu establecimiento con tu correo.</span>
        </a>
      </div>

      <section className="card" id="ya-tengo-cuenta" aria-labelledby="soy-entrar">
        <h2 id="soy-entrar">Ya tengo cuenta</h2>
        {demo ? (
          <>
            <p className="notice warn" role="note">
              <Icon name="alerta" /> Demostración: este entorno no está
              conectado. Puedes probar el panel con datos de ejemplo.
            </p>
            <p><Link to="/demo">Probar la demostración</Link></p>
          </>
        ) : loading ? (
          <p role="status">Cargando…</p>
        ) : !session ? (
          <>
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
                {busy ? 'Entrando…' : 'Entrar a mi negocio'}
              </button>
            </form>
            <p className="muted small">
              ¿Te invitaron a un equipo o te aprobaron tu negocio? Abre el
              enlace que te compartieron para crear tu cuenta con ese correo.
            </p>
          </>
        ) : (
          <>
            <p>Sesión iniciada como <strong>{session.user.email}</strong>.</p>
            {accessError && <p className="notice error" role="alert">{accessError}</p>}
            {access === null && !accessError && <p role="status">Cargando tus negocios…</p>}
            {access && access.memberships.length > 0 && (
              <div className="form">
                {access.memberships.map((m) => (
                  <Link key={m.slug} className="plataforma-choice"
                    to={`/panel/${m.slug}`}>
                    <strong>{m.name}</strong>
                    <span>{ROLE_LABEL[m.role] ?? m.role} · Entrar al panel</span>
                  </Link>
                ))}
              </div>
            )}
            {access && access.isPlatformAdmin && (
              <p style={{ marginTop: 12 }}>
                <Link className="primary-link" to="/superadmin">
                  Panel del superadministrador
                </Link>
              </p>
            )}
            {access && access.memberships.length === 0 && !access.isPlatformAdmin && (
              <p className="notice info" role="note">
                Tu cuenta todavía no tiene un negocio asignado. Si ya
                enviaste tu solicitud, espera a que te contactemos; si te
                compartieron un enlace de invitación, ábrelo con este correo.
                ¿Aún no registras tu negocio?{' '}
                <Link to="/registra-tu-negocio">Regístralo aquí</Link>.
              </p>
            )}
            <div className="row wrap" style={{ marginTop: 12 }}>
              <button type="button" onClick={() => setReload(reload + 1)}>
                Actualizar
              </button>
              <button type="button" onClick={() => {
                void signOut().then(() => setAccess(null)).catch((err: unknown) =>
                  setError(err instanceof Error ? err.message : 'No se pudo cerrar sesión.'));
              }}>
                Cerrar sesión
              </button>
            </div>
            {error && <p className="notice error" role="alert">{error}</p>}
          </>
        )}
      </section>
    </main>
  );
}
