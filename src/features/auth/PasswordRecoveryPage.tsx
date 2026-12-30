// Recuperación de contraseña (auditoría 30-dic-2026: no existía).
// Dos momentos en la misma ruta /recuperar:
//  1) Sin sesión: pedir el enlace por correo. El mensaje es neutro:
//     no revela si el correo tiene cuenta.
//  2) Con la sesión temporal del enlace (Supabase la crea al abrirlo):
//     elegir la contraseña nueva.
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  requestPasswordReset, updatePassword, useSession,
} from '../../shared/auth';
import './LoginPage.css';

export function PasswordRecoveryPage() {
  const { session, loading, demo } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  async function submitRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await requestPasswordReset(email);
    } catch (err) {
      // Solo se muestra el límite de intentos; cualquier otro fallo se
      // responde igual de neutro para no revelar si el correo existe.
      const text = err instanceof Error ? err.message : '';
      if (!text.includes('Demasiados intentos')) {
        setMessage('Si existe una cuenta con ese correo, te enviamos '
          + 'un enlace para elegir una contraseña nueva. Revisa tu '
          + 'bandeja de entrada y también el correo no deseado.');
        setBusy(false);
        return;
      }
      setError(text);
      setBusy(false);
      return;
    }
    setMessage('Si existe una cuenta con ese correo, te enviamos un '
      + 'enlace para elegir una contraseña nueva. Revisa tu bandeja '
      + 'de entrada y también el correo no deseado.');
    setBusy(false);
  }

  async function submitNewPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await updatePassword(password);
      setDone(true);
    } catch (err) {
      setError(err instanceof Error
        ? err.message
        : 'No se pudo cambiar la contraseña. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="recovery-title">
        <div className="login-brand">
          <span className="login-symbol" aria-hidden="true">AR</span>
          <h1 id="recovery-title">Recuperar contraseña</h1>
          <p>APP RESTAURANTE</p>
        </div>

        {demo ? (
          <p className="login-footer">
            La recuperación de contraseña necesita el servidor activado;
            en la demostración local no hay cuentas reales.
          </p>
        ) : loading ? (
          <p className="login-footer">Cargando…</p>
        ) : done ? (
          <>
            <p role="status">
              Tu contraseña quedó actualizada. Ya puedes entrar con ella.
            </p>
            <p className="login-footer">
              <Link to="/">Volver al inicio</Link>
            </p>
          </>
        ) : session ? (
          <form onSubmit={submitNewPassword} className="login-form">
            <p>
              Elige tu contraseña nueva para{' '}
              <strong>{session.user.email}</strong> (mínimo 8 caracteres).
            </p>
            <label htmlFor="new-password">Contraseña nueva</label>
            <input
              id="new-password"
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={busy}
            />
            {error && (
              <p className="login-error" role="alert">{error}</p>
            )}
            <button type="submit" disabled={busy}>
              {busy ? 'Guardando…' : 'Guardar contraseña nueva'}
            </button>
          </form>
        ) : (
          <form onSubmit={submitRequest} className="login-form">
            <p>
              Escribe el correo de tu cuenta y te enviamos un enlace
              para elegir una contraseña nueva.
            </p>
            <label htmlFor="recovery-email">Correo electrónico</label>
            <input
              id="recovery-email"
              type="email"
              autoComplete="username"
              inputMode="email"
              placeholder="tu@correo.com"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={busy}
            />
            {error && (
              <p className="login-error" role="alert">{error}</p>
            )}
            {message && <p role="status">{message}</p>}
            <button type="submit" disabled={busy}>
              {busy ? 'Enviando…' : 'Enviarme el enlace'}
            </button>
          </form>
        )}

        <p className="login-footer">
          <Link to="/">Volver al inicio</Link>
        </p>
      </section>
    </main>
  );
}
