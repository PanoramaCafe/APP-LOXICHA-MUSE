// Ruta pública /registra-tu-negocio — formulario «Registra tu negocio».
// Enviar NO crea cuenta ni tienda: la plataforma revisa la solicitud y se
// pone en contacto. Sin promesas de tiempos. La solicitud es privada.
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { isSupabaseConfigured } from '../../lib/supabase';
import { Icon } from '../../shared/icons';
import { BusinessRequestForm } from './BusinessRequestForm';
import { fetchRequestStatus, submitBusinessRequest } from './services';
import {
  EMPTY_REQUEST, STATUS_LABELS, validateBusinessRequest,
  type BusinessRequestInput, type RegistrationStatusResult,
  type SubmittedRequest,
} from './registro';
import '../../presentation/styles.css';
import './plataforma.css';

function newIdempotencyKey(): string {
  return globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `registro-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function RegistroNegocioPage() {
  const demo = !isSupabaseConfigured;
  const [input, setInput] = useState<BusinessRequestInput>(EMPTY_REQUEST);
  const [honeypot, setHoneypot] = useState('');
  const [idempotencyKey] = useState(newIdempotencyKey);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState<SubmittedRequest | null>(null);

  const [statusFolio, setStatusFolio] = useState('');
  const [statusEmail, setStatusEmail] = useState('');
  const [statusBusy, setStatusBusy] = useState(false);
  const [statusError, setStatusError] = useState('');
  const [status, setStatus] = useState<RegistrationStatusResult | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const validation = validateBusinessRequest(input);
    setErrors(validation);
    if (validation.length > 0) return;
    if (demo) {
      setError('Demostración: este entorno no está conectado, así que la solicitud no se envió. En la app real aquí recibirías tu folio.');
      return;
    }
    setBusy(true);
    try {
      const result = await submitBusinessRequest(input, idempotencyKey, honeypot);
      setSubmitted(result);
      setStatusFolio(result.folio);
      setStatusEmail(input.email);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar la solicitud.');
    } finally {
      setBusy(false);
    }
  };

  const checkStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusError('');
    setStatus(null);
    if (!statusFolio.trim() || !statusEmail.trim()) {
      setStatusError('Escribe tu folio y el correo que pusiste en la solicitud.');
      return;
    }
    if (demo) {
      setStatusError('Demostración: aquí no se puede consultar ninguna solicitud real.');
      return;
    }
    setStatusBusy(true);
    try {
      setStatus(await fetchRequestStatus(statusFolio, statusEmail));
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'No se pudo consultar.');
    } finally {
      setStatusBusy(false);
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

      {submitted ? (
        <section className="card" aria-labelledby="registro-ok">
          <h1 id="registro-ok">
            <Icon name="ok" /> ¡Recibimos tu solicitud!
          </h1>
          <p>
            Tu negocio <strong>{submitted.businessName}</strong> quedó en
            revisión. Guarda tu folio:
          </p>
          <p className="plataforma-folio">{submitted.folio}</p>
          <p>
            La plataforma revisará tu solicitud y se pondrá en contacto
            contigo por teléfono o WhatsApp. Todavía no se creó ninguna
            cuenta ni tienda: eso pasa solo si tu negocio es aceptado, y
            entonces te compartimos el enlace para entrar como propietario
            y crear tu menú o catálogo paso a paso.
          </p>
          <p className="muted">
            Puedes consultar el estado de tu solicitud abajo con tu folio
            y tu correo. Tu solicitud es privada: nadie más la puede ver.
          </p>
          <p><Link to="/">Volver al inicio</Link></p>
        </section>
      ) : (
        <section className="card" aria-labelledby="registro-title">
          <h1 id="registro-title">Registra tu negocio</h1>
          <p className="plataforma-intro">
            Cuéntanos de tu negocio en un minuto. Revisamos tu solicitud y
            nos ponemos en contacto contigo; si es aceptada, te ayudamos a
            entrar y crear tu menú o catálogo paso a paso, desde tu teléfono.
          </p>
          {demo && (
            <p className="notice warn" role="note">
              <Icon name="alerta" /> Demostración: este entorno no está
              conectado, así que el formulario no envía solicitudes reales.
            </p>
          )}
          {errors.length > 0 && (
            <div className="notice error" role="alert">
              <p><strong>Revisa estos datos:</strong></p>
              <ul>{errors.map((e) => <li key={e}>{e}</li>)}</ul>
            </div>
          )}
          {error && <p className="notice error" role="alert">{error}</p>}
          <form onSubmit={(e) => void submit(e)} noValidate>
            <BusinessRequestForm
              value={input} onChange={setInput} disabled={busy}
              honeypot={honeypot} onHoneypotChange={setHoneypot}
            />
            <button type="submit" className="primary" disabled={busy}
              style={{ marginTop: 16, width: '100%' }}>
              {busy ? 'Enviando…' : 'Enviar solicitud'}
            </button>
          </form>
          <p className="muted small" style={{ marginTop: 12 }}>
            Tus datos solo se usan para revisar tu solicitud y contactarte.
            No se publican ni los ven otros negocios.
          </p>
          <p>
            ¿Ya tienes cuenta de tu negocio?{' '}
            <Link to="/soy-negocio">Entra aquí</Link>
          </p>
        </section>
      )}

      <section className="card" aria-labelledby="registro-estado">
        <h2 id="registro-estado">¿Ya enviaste tu solicitud?</h2>
        <p className="muted">
          Consulta su estado con tu folio y el correo que pusiste.
        </p>
        {statusError && <p className="notice error" role="alert">{statusError}</p>}
        {status && (
          <div className="notice info" role="status">
            <p>
              <strong>{status.businessName}</strong> ({status.folio}):{' '}
              <strong>{STATUS_LABELS[status.status]}</strong>
            </p>
            {status.status === 'pendiente' && (
              <p>Seguimos revisándola. Te contactaremos por teléfono o WhatsApp.</p>
            )}
            {status.status === 'aceptada' && (
              <p>
                Tu negocio ya quedó registrado
                {status.storeName ? <> como <strong>{status.storeName}</strong></> : ''}.
                Si aún no entras, busca el enlace que te compartimos o entra
                desde <Link to="/soy-negocio">«Soy negocio»</Link> con tu correo.
              </p>
            )}
            {status.status === 'rechazada' && status.rejectionReason && (
              <p>Motivo: {status.rejectionReason}</p>
            )}
          </div>
        )}
        <form className="form" onSubmit={(e) => void checkStatus(e)}>
          <div className="form-grid plataforma-two">
            <label>Folio
              <input
                value={statusFolio} placeholder="NEG-XXXXXXXXXXXX"
                autoComplete="off"
                onChange={(e) => setStatusFolio(e.target.value)}
              />
            </label>
            <label>Correo de la solicitud
              <input
                value={statusEmail} type="email" inputMode="email"
                placeholder="tu@correo.com"
                onChange={(e) => setStatusEmail(e.target.value)}
              />
            </label>
          </div>
          <button type="submit" disabled={statusBusy}>
            {statusBusy ? 'Consultando…' : 'Consultar estado'}
          </button>
        </form>
      </section>
    </main>
  );
}
