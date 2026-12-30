// Módulo «configuracion»: vista del negocio de su plan, módulos, límites
// y uso, vencimiento e historial de pagos (Bloque G, migración 021).
// El pago se hace directamente con la plataforma (efectivo o
// transferencia); en la app no se paga en línea ni se finge un cobro:
// aquí se solicita la ampliación y la plataforma la activa al registrar
// el pago. Sin la migración 021, la app no se rompe: avisa en español y
// muestra el catálogo de referencia.
import { useCallback, useEffect, useState } from 'react';
import type { PanelContext as Ctx } from '../../shared/panel';
import { audit } from '../../application/services';
import { MODULES, PLANS, moduleState } from '../../domain/catalog';
import { money } from '../../shared/panel';
import { formatDate } from '../plataforma/registro';
import {
  fetchMySubscription, requestSubscriptionChange,
} from '../plataforma/services';
import {
  LIMIT_KEYS, LIMIT_LABELS, METHOD_LABELS, REQUEST_KIND_LABELS,
  STATE_LABELS, daysUntil, formatLimit, formatMoneyMxn, limitsSummary,
  moduleStateLabel, usageForKey, usageFraction,
  type MySubscription, type SubscriptionRequestKind,
} from '../plataforma/suscripciones';

function stateExplanation(mine: MySubscription): string {
  const end = mine.subscription?.periodEnd
    ? formatDate(mine.subscription.periodEnd) : null;
  const graceEnd = mine.subscription?.graceEnd
    ? formatDate(mine.subscription.graceEnd) : null;
  switch (mine.state) {
    case 'prueba':
      return `Estás en periodo de prueba${end ? ` hasta el ${end}` : ''}. `
        + 'Para seguir operando, paga tu primera mensualidad directamente '
        + 'con la plataforma antes de que termine.';
    case 'vigente':
      return `Tu suscripción está al día${end ? ` hasta el ${end}` : ''}.`;
    case 'gracia':
      return `Tu suscripción venció${end ? ` el ${end}` : ''} y estás en `
        + `días de gracia${graceEnd ? ` hasta el ${graceEnd}` : ''}: tu `
        + 'tienda sigue funcionando por ahora. Paga cuanto antes para que '
        + 'no se pause.';
    case 'suspendida':
      return 'Tu suscripción venció y tu panel está en solo lectura: '
        + 'puedes ver tu información, pero no crear ni cambiar registros, '
        + 'y tu tienda no se muestra en la app. Nada se borró. En cuanto '
        + 'la plataforma registre tu pago, todo se reactiva.';
    case 'cancelada':
      return 'Tu suscripción está cancelada. Tu información está guardada; '
        + 'contacta a la plataforma para reactivarla.';
    default:
      return 'Aún no tienes una suscripción registrada. Contacta a la '
        + 'plataforma para asignarte un plan.';
  }
}

function UsageList({ mine }: { mine: MySubscription }) {
  const limits = mine.subscription?.limits ?? {};
  return (
    <div className="usage-list">
      {LIMIT_KEYS.map((key) => {
        const used = usageForKey(mine.usage, key);
        const limit = limits[key];
        const fraction = usageFraction(used, limit);
        return (
          <div key={key} className="usage-row">
            <span>{LIMIT_LABELS[key]}</span>
            <span>
              {used} / {formatLimit(limit)}
              {key === 'users' && mine.usage.pendingInvitations > 0
                ? ` (+${mine.usage.pendingInvitations} invitaciones pendientes)`
                : ''}
            </span>
            {fraction !== null && (
              <span className="usage-bar" aria-hidden="true">
                <span style={{ width: `${Math.round(fraction * 100)}%` }}
                  className={fraction >= 1 ? 'full' : ''} />
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

function RemotePlanes({ ctx }: { ctx: Ctx }) {
  const [mine, setMine] = useState<MySubscription | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<SubscriptionRequestKind>('cambio_plan');
  const [planId, setPlanId] = useState('');
  const [moduleKey, setModuleKey] = useState('');
  const [message, setMessage] = useState('');

  const reload = useCallback(async () => {
    setMine(await fetchMySubscription(ctx.tenant.id));
  }, [ctx.tenant.id]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const found = await fetchMySubscription(ctx.tenant.id);
        if (!cancelled) setMine(found);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message
            : 'No se pudo cargar tu suscripción.');
        }
      }
    })();
    return () => { cancelled = true; };
  }, [ctx.tenant.id]);

  if (error && !mine) {
    return (
      <section>
        <h1>Planes y módulos</h1>
        <p className="notice warn" role="alert">{error}</p>
        <p className="muted">
          Mientras tanto, tu negocio sigue operando con su plan actual.
          Cuando la plataforma active esta función verás aquí tu
          vencimiento, tus límites y tus recibos.
        </p>
      </section>
    );
  }
  if (!mine) {
    return (
      <section>
        <h1>Planes y módulos</h1>
        <p role="status">Cargando tu suscripción…</p>
      </section>
    );
  }

  const days = daysUntil(mine.subscription?.periodEnd ?? null);
  const submitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (kind === 'cambio_plan' && !planId) {
      setError('Elige el plan que quieres contratar.');
      return;
    }
    if (kind === 'modulo_adicional' && !moduleKey) {
      setError('Elige el módulo adicional que quieres contratar.');
      return;
    }
    setBusy(true);
    try {
      await requestSubscriptionChange({
        storeId: ctx.tenant.id, kind,
        planId: kind === 'cambio_plan' ? planId : null,
        moduleKey: kind === 'modulo_adicional' ? moduleKey : null,
        message,
      });
      setMessage('');
      await reload();
      setNotice(
        'Solicitud enviada a la plataforma. Te contactarán para acordar '
        + 'el pago (efectivo o transferencia); al registrarlo se activa '
        + 'tu cambio. No se hizo ningún cargo en línea.');
    } catch (err) {
      setError(err instanceof Error ? err.message
        : 'No se pudo enviar tu solicitud.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h1>Planes y módulos — {ctx.tenant.name}</h1>
      {error && <p className="notice error" role="alert">{error}</p>}
      {notice && <p className="notice ok" role="status">{notice}</p>}

      <div className={`card ${mine.state === 'suspendida'
        || mine.state === 'gracia' ? 'highlight' : ''}`}>
        <h2 style={{ marginTop: 0 }}>
          {mine.subscription
            ? `Plan ${mine.subscription.planName}`
            : 'Sin plan asignado'}{' '}
          <span className="badge">{STATE_LABELS[mine.state]}</span>
        </h2>
        <p>{stateExplanation(mine)}</p>
        {mine.subscription && (
          <p className="muted">
            Mensualidad: {formatMoneyMxn(mine.monthlyTotalMxn)}
            {mine.monthlyTotalMxn !== mine.subscription.priceMonthlyMxn
              ? ` (plan ${formatMoneyMxn(mine.subscription.priceMonthlyMxn)}`
                + ' + módulos adicionales)'
              : ''}
            {days !== null && days >= 0
              ? ` · vence en ${days} ${days === 1 ? 'día' : 'días'}`
              : ''}
          </p>
        )}
        <p className="muted small">
          El pago se hace directamente con la plataforma, en efectivo o por
          transferencia. En la app no se paga en línea: al registrar tu
          pago, tu vencimiento se extiende y tu recibo aparece abajo.
        </p>
        <h3>Tus límites y tu uso actual</h3>
        <UsageList mine={mine} />
        <p className="muted small">
          Si llegas a un límite, la app te avisa y no se borra nada: pide
          una ampliación con el formulario de abajo.
        </p>
      </div>

      <div className="card table-wrap">
        <h3>Tus módulos</h3>
        <table>
          <thead>
            <tr><th>Módulo</th><th>Estado</th><th>Precio adicional</th></tr>
          </thead>
          <tbody>
            {mine.modules.map((m) => (
              <tr key={m.key}>
                <td>{m.name}<br />
                  <small className="muted">{m.description}</small></td>
                <td>{moduleStateLabel(m)}</td>
                <td>
                  {m.contracted
                    ? `${formatMoneyMxn(m.contractedPriceMonthlyMxn ?? 0)}/mes contratado`
                    : m.included
                      ? 'Incluido'
                      : m.isAddon
                        ? `${formatMoneyMxn(m.addonPriceMonthlyMxn)}/mes`
                        : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="table-hint">
          Desliza la tabla hacia los lados para ver todas las columnas.
          Activar o desactivar un módulo incluido o contratado se hace en
          Configuración; contratar uno nuevo se solicita abajo.
        </p>
      </div>

      <h2>Planes disponibles</h2>
      <div className="grid">
        {mine.availablePlans.map((p) => {
          const current = mine.subscription?.planId === p.id;
          return (
            <div key={p.id} className={`card ${current ? 'highlight' : ''}`}>
              <h3>{p.name} {current && '(tu plan)'}</h3>
              <p className="kpi">
                {formatMoneyMxn(p.priceMonthlyMxn)}<small>/mes</small>
              </p>
              {p.isProvisional && (
                <p className="muted small">Precio provisional de arranque.</p>
              )}
              <p className="small">{p.description}</p>
              <p className="small">{limitsSummary(p.limits)}</p>
              <p className="small">
                Incluye: {p.moduleKeys
                  .map((k) => mine.modules.find((m) => m.key === k)?.name ?? k)
                  .join(', ')}
              </p>
              {!current && (
                <button type="button" disabled={busy}
                  onClick={() => {
                    setKind('cambio_plan');
                    setPlanId(p.id);
                    document.getElementById('solicitar-ampliacion')
                      ?.scrollIntoView({ behavior: 'smooth' });
                  }}>
                  Solicitar este plan
                </button>
              )}
            </div>
          );
        })}
      </div>

      <form id="solicitar-ampliacion" className="card form"
        onSubmit={(e) => void submitRequest(e)}>
        <h2 style={{ marginTop: 0 }}>Solicitar ampliación o cambio</h2>
        <p className="muted">
          Cuéntanos qué necesitas y la plataforma te contacta para acordar
          el pago. No se hace ningún cargo en línea.
        </p>
        <label>Qué quieres
          <select value={kind} disabled={busy}
            onChange={(e) => setKind(
              e.target.value as SubscriptionRequestKind)}>
            <option value="cambio_plan">Cambiar de plan</option>
            <option value="modulo_adicional">
              Contratar un módulo adicional
            </option>
            <option value="ampliacion_limite">Ampliar un límite</option>
            <option value="otro">Otra cosa</option>
          </select>
        </label>
        {kind === 'cambio_plan' && (
          <label>Plan que quieres
            <select value={planId} disabled={busy} required
              onChange={(e) => setPlanId(e.target.value)}>
              <option value="">Elige un plan…</option>
              {mine.availablePlans
                .filter((p) => p.id !== mine.subscription?.planId)
                .map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {formatMoneyMxn(p.priceMonthlyMxn)}/mes
                  </option>
                ))}
            </select>
          </label>
        )}
        {kind === 'modulo_adicional' && (
          <label>Módulo que quieres
            <select value={moduleKey} disabled={busy} required
              onChange={(e) => setModuleKey(e.target.value)}>
              <option value="">Elige un módulo…</option>
              {mine.modules
                .filter((m) => m.isAddon && !m.included && !m.contracted)
                .map((m) => (
                  <option key={m.key} value={m.key}>
                    {m.name} · {formatMoneyMxn(m.addonPriceMonthlyMxn)}/mes
                  </option>
                ))}
            </select>
          </label>
        )}
        <label>Mensaje para la plataforma (opcional)
          <textarea value={message} disabled={busy} rows={2} maxLength={500}
            placeholder="Ej. Necesito una segunda sucursal el próximo mes."
            onChange={(e) => setMessage(e.target.value)} />
        </label>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Enviando…' : 'Enviar solicitud'}
        </button>
        {mine.requests.length > 0 && (
          <>
            <h3>Tus solicitudes</h3>
            <ul>
              {mine.requests.map((r) => (
                <li key={r.id}>
                  {REQUEST_KIND_LABELS[r.kind]} · {formatDate(r.createdAt)}
                  {' · '}
                  {r.status === 'pendiente'
                    ? 'en revisión'
                    : r.status === 'atendida' ? 'atendida' : 'no aceptada'}
                  {r.resolutionNote ? ` · ${r.resolutionNote}` : ''}
                </li>
              ))}
            </ul>
          </>
        )}
      </form>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Historial de pagos</h2>
        {mine.payments.length === 0 ? (
          <p className="muted">
            Aún no hay pagos registrados. Cuando pagues tu primera
            mensualidad, tu recibo con folio aparecerá aquí.
          </p>
        ) : (
          <ul>
            {mine.payments.map((p) => (
              <li key={p.id}>
                <strong>{p.folio}</strong> · {formatMoneyMxn(p.amountMxn)}
                {' · '}{METHOD_LABELS[p.method]} · {formatDate(p.paidAt)}
                {' · '}cubre {p.months} {p.months === 1 ? 'mes' : 'meses'}
                {' '}hasta el {formatDate(p.periodEnd)}
                {p.note ? ` · ${p.note}` : ''}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function DemoPlanes({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const plan = PLANS.find((p) => p.id === tenant.planId) ?? PLANS[0];
  const isOwner = ctx.canDo('modulos.editar');
  return (
    <section><h1>Planes y módulos</h1>
      <p className="notice warn" role="note">
        Demostración con datos de ejemplo etiquetados. En la app real aquí
        ves tu plan contratado, tus límites y uso, tu vencimiento y tus
        recibos de pago. Precios de referencia; no hay cobros reales ni
        pasarela conectada.
      </p>
      <div className="grid">
        {PLANS.map((p) => (
          <div key={p.id} className={`card ${p.id === plan.id ? 'highlight' : ''}`}>
            <h3>{p.name} {p.id === plan.id && '(actual)'}</h3>
            <p className="kpi">{money(p.priceMonthly, 'MXN')}<small>/mes ref.</small></p>
            <p className="small">{p.limits}</p>
            <p className="small">Incluye: {p.includedModules.map((k) => MODULES.find((m) => m.key === k)?.name ?? k).join(', ')}</p>
            {p.id !== plan.id && <button disabled={!isOwner} onClick={() => {
              if (ctx.mutate((d) => { d.tenants.find((t) => t.id === tenant.id)!.planId = p.id; audit(d, tenant.id, ctx.userId, 'plan.cambiar', p.name); }))
                ctx.notify(`Plan cambiado a ${p.name} (demostración, sin cobro). Revisa módulos en Configuración.`);
            }}>Cambiar a este plan</button>}
          </div>
        ))}
      </div>
      <div className="card table-wrap"><h3>Estado de módulos en {tenant.name}</h3>
        <table><thead><tr><th>Módulo</th><th>Sector</th><th>Estado</th></tr></thead><tbody>
          {MODULES.map((m) => {
            const tm = db.tenantModules.find((x) => x.tenantId === tenant.id && x.moduleKey === m.key);
            return <tr key={m.key}><td>{m.name}<br /><small className="muted">{m.description}</small></td><td>{m.sector}</td>
              <td>{moduleState(plan, m.key, !!tm?.contracted, !!tm?.activated)}</td></tr>;
          })}
        </tbody></table><p className="table-hint">Desliza la tabla hacia los lados para ver todas las columnas.</p></div>
    </section>
  );
}

export function PlanesPanel({ ctx }: { ctx: Ctx }) {
  return ctx.source === 'supabase'
    ? <RemotePlanes ctx={ctx} />
    : <DemoPlanes ctx={ctx} />;
}
