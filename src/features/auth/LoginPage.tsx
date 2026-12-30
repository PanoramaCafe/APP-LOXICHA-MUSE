import { useState, type FormEvent } from "react";
import "./LoginPage.css";

interface LoginPageProps {
  onSignIn: (email: string, password: string) => Promise<void>;
  error?: string | null;
  loading?: boolean;
}

export function LoginPage({
  onSignIn,
  error,
  loading = false,
}: LoginPageProps) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLocalError(null);

    if (!email.trim() || !password) {
      setLocalError("Escribe tu correo y contraseña.");
      return;
    }

    try {
      setSubmitting(true);
      await onSignIn(email.trim(), password);
    } catch {
      setLocalError("No fue posible iniciar sesión. Verifica tus datos.");
    } finally {
      setSubmitting(false);
    }
  }

  const busy = submitting || loading;

  return (
    <main className="login-page">
      <section className="login-card" aria-labelledby="login-title">
        <div className="login-brand">
          <span className="login-symbol" aria-hidden="true">AR</span>
          <h1 id="login-title">APP RESTAURANTE</h1>
          <p>Inicia sesión para administrar tu negocio</p>
        </div>

        <form onSubmit={handleSubmit} className="login-form">
          <label htmlFor="email">Correo electrónico</label>
          <input
            id="email"
            type="email"
            autoComplete="username"
            inputMode="email"
            placeholder="tu@correo.com"
            aria-describedby={(localError || error) ? "login-error" : undefined}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={busy}
            required
          />

          <label htmlFor="password">Contraseña</label>
          <input
            id="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            placeholder="Tu contraseña"
            aria-describedby={(localError || error) ? "login-error" : undefined}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={busy}
            required
          />

          <button
            type="button"
            onClick={() => setShowPassword((v) => !v)}
            aria-pressed={showPassword}
            style={{ alignSelf: "flex-start", minHeight: 44, padding: "6px 4px", border: 0, background: "transparent", color: "var(--cafe-700)", font: "inherit", fontSize: "0.875rem", fontWeight: 700, cursor: "pointer" }}
          >
            {showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
          </button>

          {(localError || error) && (
            <p className="login-error" id="login-error" role="alert">
              {localError || error}
            </p>
          )}

          <button type="submit" disabled={busy}>
            {busy ? "Iniciando sesión..." : "Iniciar sesión"}
          </button>
        </form>

        <p className="login-footer">
          <a href={`${import.meta.env.BASE_URL}recuperar`}>
            Olvidé mi contraseña
          </a>
        </p>
        <p className="login-footer">
          Acceso exclusivo para personal autorizado de tu establecimiento.
        </p>
      </section>
    </main>
  );
}
