// Pestaña «Cobros» del superadministrador (Bloque G): suscripciones por
// vencer/vencidas, registro administrativo de pagos recibidos fuera de la
// app (sin pasarela), ingresos por mes, historial, módulos adicionales
// por establecimiento, ajuste de vencimiento, solicitudes de ampliación
// y recordatorio manual por WhatsApp con mensaje prellenado.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatDate } from './registro';
import {
  adjustSubscriptionEnd, fetchBillingOverview, listPlatformPlans,
  listStoreSubscriptions, listSubscriptionPayments,
  listSubscriptionRequests, recordSubscriptionPayment,
  resolveSubscriptionRequest, setStoreAddon,
} from './services';
import {
  DEMO_MODULES, DEMO_SUBSCRIPTIONS, DUE_BUCKET_LABELS, LIMIT_KEYS,
  LIMIT_LABELS, METHOD_LABELS, REQUEST_KIND_LABELS, STATE_LABELS,
  daysUntil, dueBucket, formatLimit, formatMoneyMxn,
  paymentReminderLink, paymentReminderMessage, usageForKey,
  usageFraction, validatePaymentForm,
  type BillingOverview, type DueBucket, type PlatformModule,
  type StoreSubscription, type SubscriptionPayment,
  type SubscriptionRequest,
} from './suscripciones';

const todayInput = () => new Date().toLocaleDateString('en-CA');

type Panel = 'pago' | 'historial' | 'adicionales' | 'ajuste' | null;

function UsageBars({ sub }: { sub: StoreSubscription }) {
  return (
    <div className="plataforma-usage">
      {LIMIT_KEYS.map((key) => {
        const used = usageForKey(sub.usage, key);
        const limit = sub.limits[key];
        const fraction = usageFraction(used, limit);
        return (
          <div key={key} className="plataforma-usage-row">
            <span>{LIMIT_LABELS[key]}</span>
            <span>
              {used} / {formatLimit(limit)}
              {key === 'users' && sub.usage.pendingInvitations > 0
                ? ` (+${sub.usage.pendingInvitations} invitaciones)`
                : ''}
            </span>
            {fraction !== null && (
              <span className="plataforma-usage-bar" aria-hidden="true">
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

export function AdminCobros({ demo }: { demo: boolean }) {
  const [subs, setSubs] = useState<StoreSubscription[]>(
    demo ? DEMO_SUBSCRIPTIONS : []);
  const [overview, setOverview] = useState<BillingOverview | null>(null);
  const [modules, setModules] = useState<PlatformModule[]>(
    demo ? DEMO_MODULES : []);
  const [requests, setRequests] = useState<SubscriptionRequest[]>([]);
  const [payments, setPayments] = useState<SubscriptionPayment[]>([]);
  const [bucket, setBucket] = useState<DueBucket | 'todas'>('todas');
  const [openStore, setOpenStore] = useState<string | null>(null);
  const [panel, setPanel] = useState<Panel>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState('efectivo');
  const [payDate, setPayDate] = useState(todayInput());
  const [payMonths, setPayMonths] = useState('1');
  const [payNote, setPayNote] = useState('');
  const [addonKey, setAddonKey] = useState('');
  const [adjustDate, setAdjustDate] = useState('');
  const [adjustReason, setAdjustReason] = useState('');
  const [resolveNote, setResolveNote] = useState<Record<string, string>>({});

  const reload = useCallback(async () => {
    if (demo) return;
    const [foundSubs, foundOverview, foundPlans, foundRequests,
      foundPayments] = await Promise.all([
      listStoreSubscriptions(), fetchBillingOverview(), listPlatformPlans(),
      listSubscriptionRequests('pendiente'),
      listSubscriptionPayments(null, 50),
    ]);
    setSubs(foundSubs);
    setOverview(foundOverview);
    setModules(foundPlans.modules);
    setRequests(foundRequests);
    setPayments(foundPayments);
  }, [demo]);

  useEffect(() => {
    if (demo) return;
    let cancelled = false;
    void (async () => {
      try {
        const [foundSubs, foundOverview, foundPlans, foundRequests,
          foundPayments] = await Promise.all([
          listStoreSubscriptions(), fetchBillingOverview(),
          listPlatformPlans(), listSubscriptionRequests('pendiente'),
          listSubscriptionPayments(null, 50),
        ]);
        if (!cancelled) {
          setSubs(foundSubs);
          setOverview(foundOverview);
          setModules(foundPlans.modules);
          setRequests(foundRequests);
          setPayments(foundPayments);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message
            : 'No se pudieron cargar los cobros.');
        }
      }
    })();
    return () => { cancelled = true; };
  }, [demo]);

  const counts = useMemo(() => {
    const result: Record<string, number> = { todas: subs.length };
    for (const sub of subs) {
      const b = dueBucket(sub);
      result[b] = (result[b] ?? 0) + 1;
    }
    return result;
  }, [subs]);

  const visible = bucket === 'todas'
    ? subs : subs.filter((s) => dueBucket(s) === bucket);
  const currentMonth = overview?.incomeByMonth[
    overview.incomeByMonth.length - 1];
  const maxIncome = Math.max(
    1, ...(overview?.incomeByMonth.map((m) => m.totalMxn) ?? [1]));

  const toggle = (storeId: string, next: Panel, sub: StoreSubscription) => {
    if (openStore === storeId && panel === next) {
      setPanel(null);
      return;
    }
    setOpenStore(storeId);
    setPanel(next);
    setError('');
    if (next === 'pago') {
      setPayAmount(String(sub.monthlyTotalMxn || ''));
      setPayDate(todayInput());
      setPayMonths('1');
      setPayNote('');
    }
  };

  const submitPayment = async (
    sub: StoreSubscription, confirmRefresh: boolean,
  ) => {
    const input = {
      amountMxn: Number(payAmount), method: payMethod, paidAt: payDate,
      months: Number(payMonths), note: payNote,
    };
    const errors = validatePaymentForm(input);
    if (errors.length > 0) {
      setError(errors.join(' '));
      return;
    }
    if (demo) {
      setError('Demostración: aquí no se registra ningún pago real.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      const result = await recordSubscriptionPayment({
        storeId: sub.storeId, ...input, confirmRefresh,
      });
      await reload();
      setPanel(null);
      setNotice(
        `Pago registrado para «${result.storeName}»: folio ${result.folio}, `
        + `${formatMoneyMxn(result.amountMxn)} por `
        + `${METHOD_LABELS[result.method as keyof typeof METHOD_LABELS]
          ?? result.method}, cubre ${result.months} `
        + `${result.months === 1 ? 'mes' : 'meses'} hasta el `
        + `${formatDate(result.periodEnd)}.`
        + (result.amountMatchesExpected
          ? ''
          : ` Ojo: lo esperado era ${formatMoneyMxn(result.expectedAmountMxn)}; quedó registrado lo que recibiste.`)
        + (result.warnings.length > 0
          ? ` ${result.warnings.join(' ')}` : ''));
    } catch (err) {
      const message = err instanceof Error ? err.message
        : 'No se pudo registrar el pago.';
      if (!confirmRefresh
          && message.includes('dejarían de estar incluidos')
          && window.confirm(`${message}\n\n¿Registrar el pago de todos modos?`)) {
        setBusy(false);
        await submitPayment(sub, true);
        return;
      }
      setError(message);
    } finally {
      setBusy(false);
    }
  };

  const changeAddon = async (
    sub: StoreSubscription, moduleKey: string, contracted: boolean,
  ) => {
    if (demo) {
      setError('Demostración: aquí no se contrata nada real.');
      return;
    }
    const module = modules.find((m) => m.key === moduleKey);
    if (!window.confirm(contracted
      ? `¿Contratar «${module?.name ?? moduleKey}» para «${sub.storeName}» por ${formatMoneyMxn(module?.addonPriceMonthlyMxn ?? 0)}/mes adicionales? Se suma a su mensualidad desde hoy.`
      : `¿Retirar «${module?.name ?? moduleKey}» de «${sub.storeName}»? Dejará de poder usarlo y ya no se le cobrará como adicional.`)) {
      return;
    }
    setBusy(true);
    setError('');
    try {
      await setStoreAddon({
        storeId: sub.storeId, moduleKey, contracted, note: '',
      });
      await reload();
      setNotice(contracted
        ? `Módulo contratado para «${sub.storeName}». Su mensualidad nueva ya incluye el adicional.`
        : `Módulo retirado de «${sub.storeName}».`);
    } catch (err) {
      setError(err instanceof Error ? err.message
        : 'No se pudo cambiar el módulo adicional.');
    } finally {
      setBusy(false);
    }
  };

  const submitAdjust = async (sub: StoreSubscription) => {
    if (!adjustDate || adjustReason.trim().length < 5) {
      setError('Escribe la nueva fecha de vencimiento y el motivo.');
      return;
    }
    if (demo) {
      setError('Demostración: aquí no se ajusta nada real.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await adjustSubscriptionEnd({
        storeId: sub.storeId, newEnd: adjustDate, reason: adjustReason,
      });
      await reload();
      setPanel(null);
      setNotice(`Vencimiento de «${sub.storeName}» ajustado. Quedó registrado en la actividad.`);
    } catch (err) {
      setError(err instanceof Error ? err.message
        : 'No se pudo ajustar el vencimiento.');
    } finally {
      setBusy(false);
    }
  };

  const resolve = async (
    request: SubscriptionRequest, status: 'atendida' | 'rechazada',
  ) => {
    if (demo) {
      setError('Demostración: aquí no se atiende nada real.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await resolveSubscriptionRequest({
        requestId: request.id, status,
        note: resolveNote[request.id] ?? '',
      });
      await reload();
      setNotice(status === 'atendida'
        ? `Solicitud de «${request.storeName}» marcada como atendida. Recuerda aplicar el cambio (plan, adicional o cobro) si aún no lo haces.`
        : `Solicitud de «${request.storeName}» rechazada.`);
    } catch (err) {
      setError(err instanceof Error ? err.message
        : 'No se pudo atender la solicitud.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Cobros de suscripción">
      <p className="plataforma-intro">
        Sin pasarela: cobras en efectivo o por transferencia fuera de la
        app y aquí registras el pago recibido. Al registrarlo se genera el
        folio de recibo y se extiende el vencimiento. Si un negocio no
        paga, entra en días de gracia y después su panel queda en solo
        lectura y su tienda deja de verse, sin borrar nada.
      </p>
      {error && <p className="notice error" role="alert">{error}</p>}
      {notice && <p className="notice ok" role="status">{notice}</p>}

      {overview && (
        <div className="plataforma-kpis" aria-label="Resumen de cobros">
          <div className="card">
            <span>Ingresos de este mes</span>
            <strong>{formatMoneyMxn(currentMonth?.totalMxn ?? 0)}</strong>
            <small>{currentMonth?.payments ?? 0} pagos registrados</small>
          </div>
          <div className="card">
            <span>Vencen en 7 días</span>
            <strong>{overview.dueNext7Days}</strong>
            <small>establecimientos por cobrar</small>
          </div>
          <div className="card">
            <span>En gracia</span>
            <strong>{overview.inGrace}</strong>
            <small>ya vencieron, aún operan</small>
          </div>
          <div className="card">
            <span>Suspendidas</span>
            <strong>{overview.suspended}</strong>
            <small>por falta de pago</small>
          </div>
        </div>
      )}

      {requests.length > 0 && (
        <section className="card" aria-label="Solicitudes de ampliación">
          <h2>Solicitudes de los negocios ({requests.length})</h2>
          {requests.map((request) => {
            const link = paymentReminderLink(
              request.ownerPhone,
              `Hola ${request.ownerName || ''}, te escribo de APP RESTAURANTE sobre tu solicitud para «${request.storeName}».`);
            return (
              <article key={request.id} className="plataforma-request">
                <p style={{ margin: '0 0 4px' }}>
                  <strong>{request.storeName}</strong> ·{' '}
                  {REQUEST_KIND_LABELS[request.kind]}
                  {request.planName ? `: ${request.planName}` : ''}
                  {request.moduleName ? `: ${request.moduleName}` : ''}
                </p>
                <p className="plataforma-meta">
                  {formatDate(request.createdAt)}
                  {request.message ? ` · «${request.message}»` : ''}
                  {request.ownerEmail ? ` · ${request.ownerEmail}` : ''}
                </p>
                <div className="plataforma-actions">
                  <label>Nota de respuesta (opcional)
                    <input value={resolveNote[request.id] ?? ''}
                      disabled={busy}
                      onChange={(e) => setResolveNote({
                        ...resolveNote, [request.id]: e.target.value,
                      })} />
                  </label>
                  <button type="button" className="primary" disabled={busy}
                    onClick={() => void resolve(request, 'atendida')}>
                    Marcar atendida
                  </button>
                  <button type="button" className="danger" disabled={busy}
                    onClick={() => void resolve(request, 'rechazada')}>
                    Rechazar
                  </button>
                  {link && (
                    <a className="primary-link" href={link} target="_blank"
                      rel="noreferrer">
                      WhatsApp
                    </a>
                  )}
                </div>
              </article>
            );
          })}
          <p className="plataforma-meta">
            Marcar atendida no cobra ni cambia el plan por sí solo: aplica
            el cambio en el negocio (plan en Establecimientos, adicional o
            pago aquí) y luego marca la solicitud.
          </p>
        </section>
      )}

      <div className="plataforma-chips" role="group"
        aria-label="Filtrar por vencimiento">
        {(['todas', 'suspendida', 'gracia', 'vence_7', 'vence_30', 'al_dia',
          'sin_suscripcion'] as const).map((b) => (
          <button key={b} type="button"
            className={bucket === b ? 'primary' : ''}
            aria-current={bucket === b ? 'true' : undefined}
            onClick={() => setBucket(b)}>
            {b === 'todas' ? 'Todas' : DUE_BUCKET_LABELS[b]} ({counts[b] ?? 0})
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <section className="card">
          <h2>Sin establecimientos aquí</h2>
          <p className="muted">
            No hay suscripciones en este grupo. Acepta un negocio en
            Solicitudes para empezar a cobrarle su plan.
          </p>
        </section>
      ) : visible.map((sub) => {
        const days = daysUntil(sub.periodEnd);
        const reminder = paymentReminderLink(
          sub.ownerPhone, paymentReminderMessage({
            ownerName: sub.ownerName, storeName: sub.storeName,
            planName: sub.planName, monthlyTotalMxn: sub.monthlyTotalMxn,
            periodEnd: sub.periodEnd, state: sub.state,
          }));
        const storePayments = payments.filter(
          (p) => p.storeId === sub.storeId);
        const availableAddons = modules.filter((m) => m.isAddon
          && !sub.addons.some((a) => a.moduleKey === m.key));
        const open = openStore === sub.storeId;
        return (
          <article key={sub.storeId} className="card plataforma-card">
            <div className="plataforma-card-head">
              <div>
                <h3 style={{ margin: 0 }}>{sub.storeName}</h3>
                <p className="plataforma-meta">
                  Plan {sub.planName ?? 'sin plan'} ·{' '}
                  {formatMoneyMxn(sub.monthlyTotalMxn)}/mes
                  {sub.addonsMonthlyMxn > 0
                    ? ` (plan ${formatMoneyMxn(sub.priceMonthlyMxn)} + adicionales ${formatMoneyMxn(sub.addonsMonthlyMxn)})`
                    : ''}
                  {sub.periodEnd
                    ? ` · vence el ${formatDate(sub.periodEnd)}`
                      + (days !== null
                        ? days >= 0
                          ? ` (en ${days} ${days === 1 ? 'día' : 'días'})`
                          : ` (hace ${-days} ${days === -1 ? 'día' : 'días'})`
                        : '')
                    : ''}
                  {sub.state === 'gracia' && sub.graceEnd
                    ? ` · gracia hasta el ${formatDate(sub.graceEnd)}` : ''}
                </p>
                <p className="plataforma-meta">
                  {sub.ownerName || sub.ownerEmail || 'Sin propietario activo'}
                  {sub.ownerPhone ? ` · ${sub.ownerPhone}` : ' · sin teléfono registrado'}
                  {sub.lastPaidAt
                    ? ` · último pago ${formatDate(sub.lastPaidAt)}`
                    : ' · aún sin pagos registrados'}
                  {sub.pendingRequests > 0
                    ? ` · ${sub.pendingRequests} solicitud(es) pendiente(s)`
                    : ''}
                </p>
              </div>
              <span className={`plataforma-badge estado-${sub.state}`}>
                {STATE_LABELS[sub.state]}
              </span>
            </div>

            <UsageBars sub={sub} />
            {sub.addons.length > 0 && (
              <p className="plataforma-meta">
                Adicionales: {sub.addons.map((a) =>
                  `${a.name} ${formatMoneyMxn(a.priceMonthlyMxn)}/mes`)
                  .join(' · ')}
              </p>
            )}

            <div className="plataforma-actions">
              <button type="button" className="primary" disabled={busy}
                onClick={() => toggle(sub.storeId, 'pago', sub)}>
                Registrar pago
              </button>
              {reminder && sub.state !== 'sin_suscripcion' && (
                <a className="primary-link" href={reminder} target="_blank"
                  rel="noreferrer">
                  Recordatorio por WhatsApp
                </a>
              )}
              <button type="button" disabled={busy}
                onClick={() => toggle(sub.storeId, 'historial', sub)}>
                Historial de pagos
              </button>
              <button type="button" disabled={busy}
                onClick={() => toggle(sub.storeId, 'adicionales', sub)}>
                Módulos adicionales
              </button>
              <button type="button" disabled={busy}
                onClick={() => toggle(sub.storeId, 'ajuste', sub)}>
                Ajustar vencimiento
              </button>
            </div>

            {open && panel === 'pago' && (
              <form className="form" style={{ marginTop: 12 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitPayment(sub, false);
                }}>
                <h4 style={{ margin: 0 }}>
                  Registrar pago de «{sub.storeName}»
                </h4>
                <p className="plataforma-meta">
                  Mensualidad esperada: {formatMoneyMxn(sub.monthlyTotalMxn)}.
                  Registra lo que realmente recibiste; si es cortesía,
                  escribe $0 y explícalo en la nota.
                  {sub.state === 'prueba'
                    ? ' Está en prueba: el mes pagado empieza cuando termine la prueba, sin perder días, y aplican las condiciones actuales del plan.'
                    : sub.state === 'gracia' || sub.state === 'suspendida'
                      ? ' Al registrar el pago se reactiva de inmediato y aplican las condiciones actuales del plan.'
                      : ' Pagar por adelantado extiende el vencimiento y conserva su precio contratado.'}
                </p>
                <label>Monto recibido (MXN)
                  <input type="number" min="0" step="0.01"
                    inputMode="decimal" required value={payAmount}
                    disabled={busy}
                    onChange={(e) => setPayAmount(e.target.value)} />
                </label>
                <label>Cómo te pagaron
                  <select value={payMethod} disabled={busy}
                    onChange={(e) => setPayMethod(e.target.value)}>
                    <option value="efectivo">Efectivo</option>
                    <option value="transferencia">Transferencia</option>
                    <option value="otro">Otro</option>
                  </select>
                </label>
                <label>Fecha en que recibiste el pago
                  <input type="date" required value={payDate} disabled={busy}
                    onChange={(e) => setPayDate(e.target.value)} />
                </label>
                <label>Meses que cubre
                  <input type="number" min="1" max="24" step="1" required
                    value={payMonths} disabled={busy}
                    onChange={(e) => setPayMonths(e.target.value)} />
                </label>
                <label>Nota (opcional)
                  <input value={payNote} disabled={busy} maxLength={500}
                    placeholder="Ej. Pagó en el local, primer mes."
                    onChange={(e) => setPayNote(e.target.value)} />
                </label>
                <div className="row wrap">
                  <button type="submit" className="primary" disabled={busy}>
                    {busy ? 'Registrando…' : 'Registrar pago y extender'}
                  </button>
                  <button type="button" disabled={busy}
                    onClick={() => setPanel(null)}>
                    Cancelar
                  </button>
                </div>
              </form>
            )}

            {open && panel === 'historial' && (
              <div style={{ marginTop: 12 }}>
                <h4 style={{ margin: '0 0 8px' }}>Pagos de «{sub.storeName}»</h4>
                {storePayments.length === 0 ? (
                  <p className="muted">Aún no hay pagos registrados.</p>
                ) : (
                  <ul className="plataforma-payments">
                    {storePayments.map((p) => (
                      <li key={p.id}>
                        <strong>{p.folio}</strong> ·{' '}
                        {formatMoneyMxn(p.amountMxn)} ·{' '}
                        {METHOD_LABELS[p.method]} ·{' '}
                        {formatDate(p.paidAt)} · cubre {p.months}{' '}
                        {p.months === 1 ? 'mes' : 'meses'} hasta el{' '}
                        {formatDate(p.periodEnd)}
                        {p.note ? ` · ${p.note}` : ''}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {open && panel === 'adicionales' && (
              <div style={{ marginTop: 12 }}>
                <h4 style={{ margin: '0 0 8px' }}>
                  Módulos adicionales de «{sub.storeName}»
                </h4>
                {sub.addons.length === 0 ? (
                  <p className="muted">Sin adicionales contratados.</p>
                ) : sub.addons.map((a) => (
                  <p key={a.moduleKey} className="plataforma-meta">
                    {a.name}: {formatMoneyMxn(a.priceMonthlyMxn)}/mes{' '}
                    <button type="button" className="danger" disabled={busy}
                      onClick={() => void changeAddon(
                        sub, a.moduleKey, false)}>
                      Retirar
                    </button>
                  </p>
                ))}
                <div className="plataforma-actions">
                  <label>Contratar adicional
                    <select value={addonKey} disabled={busy}
                      onChange={(e) => setAddonKey(e.target.value)}>
                      <option value="">Elige un módulo…</option>
                      {availableAddons.map((m) => (
                        <option key={m.key} value={m.key}>
                          {m.name} · {formatMoneyMxn(m.addonPriceMonthlyMxn)}/mes
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="button" className="primary"
                    disabled={busy || !addonKey}
                    onClick={() => void changeAddon(sub, addonKey, true)}>
                    Contratar
                  </button>
                </div>
                <p className="plataforma-meta">
                  Si el módulo ya viene incluido en su plan, el servidor lo
                  rechaza para no cobrarlo dos veces.
                </p>
              </div>
            )}

            {open && panel === 'ajuste' && (
              <form className="form" style={{ marginTop: 12 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  void submitAdjust(sub);
                }}>
                <h4 style={{ margin: 0 }}>
                  Ajustar vencimiento de «{sub.storeName}»
                </h4>
                <p className="plataforma-meta">
                  Para extender la prueba, dar una cortesía o corregir una
                  fecha. No registra pago; queda en la actividad con tu
                  motivo.
                </p>
                <label>Nueva fecha de vencimiento
                  <input type="date" required value={adjustDate}
                    disabled={busy}
                    onChange={(e) => setAdjustDate(e.target.value)} />
                </label>
                <label>Motivo
                  <input required value={adjustReason} disabled={busy}
                    maxLength={500}
                    placeholder="Ej. Una semana más de prueba para cargar su menú."
                    onChange={(e) => setAdjustReason(e.target.value)} />
                </label>
                <div className="row wrap">
                  <button type="submit" className="primary" disabled={busy}>
                    Guardar ajuste
                  </button>
                  <button type="button" disabled={busy}
                    onClick={() => setPanel(null)}>
                    Cancelar
                  </button>
                </div>
              </form>
            )}
          </article>
        );
      })}

      {overview && (
        <section className="card" aria-label="Ingresos por mes">
          <h2>Ingresos de suscripción por mes</h2>
          <ul className="plataforma-income">
            {overview.incomeByMonth.map((m) => (
              <li key={m.month}>
                <span>
                  {new Date(`${m.month}-15T12:00:00`).toLocaleDateString(
                    'es-MX', { month: 'short', year: 'numeric' })}
                </span>
                <span className="plataforma-usage-bar" aria-hidden="true">
                  <span style={{
                    width: `${Math.round((m.totalMxn / maxIncome) * 100)}%`,
                  }} />
                </span>
                <strong>{formatMoneyMxn(m.totalMxn)}</strong>
                <small>{m.payments} pagos</small>
              </li>
            ))}
          </ul>
          <p className="plataforma-meta">
            Solo pagos de suscripción registrados aquí; no incluye las
            ventas de los negocios.
          </p>
        </section>
      )}

      {payments.length > 0 && (
        <section className="card" aria-label="Pagos recientes">
          <h2>Pagos recientes</h2>
          <ul className="plataforma-payments">
            {payments.slice(0, 15).map((p) => (
              <li key={p.id}>
                <strong>{p.folio}</strong> · {p.storeName} ·{' '}
                {formatMoneyMxn(p.amountMxn)} · {METHOD_LABELS[p.method]} ·{' '}
                {formatDate(p.paidAt)}
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  );
}
