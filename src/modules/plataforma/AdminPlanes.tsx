// Pestaña «Planes y precios» del superadministrador (Bloque G).
// Crear/editar planes y precios de módulos adicionales. Cambiar un precio
// NO cambia las suscripciones existentes: cada negocio conserva sus
// condiciones contratadas hasta cambiar de plan o renovar (migración 021).
import { useCallback, useEffect, useState } from 'react';

import {
  listPlatformPlans, saveModuleAddon, savePlatformPlan,
} from './services';
import {
  DEMO_MODULES, DEMO_PLANS, LIMIT_KEYS, LIMIT_LABELS, formatLimit,
  formatMoneyMxn, limitsSummary, validatePlanForm,
  type PlanFormInput, type PlatformModule, type PlatformPlan,
} from './suscripciones';

const EMPTY_PLAN: PlanFormInput = {
  id: '', name: '', description: '', priceMonthlyMxn: 0,
  limits: { branches: 1, users: 3, products: 200, operations_monthly: 300 },
  trialDays: 30, graceDays: 7, isActive: true, isProvisional: true,
  moduleKeys: ['dashboard', 'productos', 'ventas', 'clientes', 'caja'],
};

function planToForm(plan: PlatformPlan): PlanFormInput {
  return {
    id: plan.id, name: plan.name, description: plan.description,
    priceMonthlyMxn: plan.priceMonthlyMxn, limits: { ...plan.limits },
    trialDays: plan.trialDays, graceDays: plan.graceDays,
    isActive: plan.isActive, isProvisional: plan.isProvisional,
    moduleKeys: [...plan.moduleKeys],
  };
}

export function AdminPlanes({ demo }: { demo: boolean }) {
  const [plans, setPlans] = useState<PlatformPlan[]>(demo ? DEMO_PLANS : []);
  const [modules, setModules] = useState<PlatformModule[]>(
    demo ? DEMO_MODULES : []);
  const [form, setForm] = useState<PlanFormInput | null>(null);
  const [editingExisting, setEditingExisting] = useState(false);
  const [addonDraft, setAddonDraft] = useState<Record<string, {
    price: string; isAddon: boolean;
  }>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const reload = useCallback(async () => {
    if (demo) return;
    const data = await listPlatformPlans();
    setPlans(data.plans);
    setModules(data.modules);
  }, [demo]);

  useEffect(() => {
    if (demo) return;
    let cancelled = false;
    void (async () => {
      try {
        const data = await listPlatformPlans();
        if (!cancelled) {
          setPlans(data.plans);
          setModules(data.modules);
        }
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message
            : 'No se pudieron cargar los planes.');
        }
      }
    })();
    return () => { cancelled = true; };
  }, [demo]);

  const moduleName = (key: string) =>
    modules.find((m) => m.key === key)?.name ?? key;

  const savePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setError('');
    setNotice('');
    const errors = validatePlanForm(form);
    if (errors.length > 0) {
      setError(errors.join(' '));
      return;
    }
    if (demo) {
      setError('Demostración: aquí no se guarda ningún plan real.');
      return;
    }
    setBusy(true);
    try {
      await savePlatformPlan(form);
      await reload();
      setForm(null);
      setNotice(
        `Plan «${form.name}» guardado. Los negocios que ya lo tienen `
        + 'conservan su precio y límites contratados hasta cambiar de '
        + 'plan o renovar; el precio nuevo aplica a altas nuevas y '
        + 'renovaciones.');
    } catch (err) {
      setError(err instanceof Error ? err.message
        : 'No se pudo guardar el plan.');
    } finally {
      setBusy(false);
    }
  };

  const saveAddon = async (module: PlatformModule) => {
    const draft = addonDraft[module.key] ?? {
      price: String(module.addonPriceMonthlyMxn), isAddon: module.isAddon,
    };
    const price = Number(draft.price);
    setError('');
    setNotice('');
    if (!Number.isFinite(price) || price < 0) {
      setError(`Escribe un precio válido para «${module.name}».`);
      return;
    }
    if (demo) {
      setError('Demostración: aquí no se guarda ningún precio real.');
      return;
    }
    setBusy(true);
    try {
      await saveModuleAddon({
        moduleKey: module.key, addonPriceMonthlyMxn: price,
        isAddon: draft.isAddon,
      });
      await reload();
      setNotice(
        `Precio de «${module.name}» guardado: ${formatMoneyMxn(price)}/mes `
        + 'como adicional. Quien ya lo contrató conserva su precio hasta '
        + 'renovar.');
    } catch (err) {
      setError(err instanceof Error ? err.message
        : 'No se pudo guardar el precio del módulo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section aria-label="Planes y precios">
      <p className="plataforma-intro">
        Aquí pones los precios de la plataforma. Los precios marcados como
        provisionales son de arranque: edítalos cuando decidas tu oferta.
        Cambiar un precio no le cambia la mensualidad a quien ya contrató;
        le aplica al renovar o al cambiar de plan.
      </p>
      {error && <p className="notice error" role="alert">{error}</p>}
      {notice && <p className="notice ok" role="status">{notice}</p>}

      <div className="plataforma-actions" style={{ marginBottom: 12 }}>
        <button type="button" className="primary" disabled={busy}
          onClick={() => {
            setForm({ ...EMPTY_PLAN, limits: { ...EMPTY_PLAN.limits } });
            setEditingExisting(false);
          }}>
          Crear plan nuevo
        </button>
      </div>

      {form && (
        <form className="card form" onSubmit={(e) => void savePlan(e)}>
          <h2>{editingExisting ? `Editar plan: ${form.name}` : 'Plan nuevo'}</h2>
          <label>Identificador (no se puede cambiar después)
            <input value={form.id} disabled={editingExisting || busy}
              placeholder="ej. inicial" autoCapitalize="none"
              onChange={(e) => setForm({ ...form, id: e.target.value })} />
          </label>
          <label>Nombre que ve el negocio
            <input value={form.name} disabled={busy} required
              placeholder="ej. Básico"
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label>Descripción breve
            <textarea value={form.description} disabled={busy} rows={2}
              maxLength={300}
              placeholder="Para quién es este plan, en una frase."
              onChange={(e) => setForm({
                ...form, description: e.target.value,
              })} />
          </label>
          <label>Precio mensual (MXN)
            <input type="number" min="0" step="1" inputMode="decimal"
              value={form.priceMonthlyMxn} disabled={busy} required
              onChange={(e) => setForm({
                ...form, priceMonthlyMxn: Number(e.target.value),
              })} />
          </label>
          <div className="plataforma-two">
            <label>Días de prueba al registrarse
              <input type="number" min="0" max="365" step="1"
                value={form.trialDays} disabled={busy}
                onChange={(e) => setForm({
                  ...form, trialDays: Number(e.target.value),
                })} />
            </label>
            <label>Días de gracia si no paga a tiempo
              <input type="number" min="0" max="90" step="1"
                value={form.graceDays} disabled={busy}
                onChange={(e) => setForm({
                  ...form, graceDays: Number(e.target.value),
                })} />
            </label>
          </div>
          <fieldset className="plataforma-checks">
            <legend>Límites (deja vacío para «sin límite»)</legend>
            {LIMIT_KEYS.map((key) => (
              <label key={key}>{LIMIT_LABELS[key]}
                <input type="number" min="0" step="1" inputMode="numeric"
                  disabled={busy}
                  value={form.limits[key] ?? ''}
                  placeholder="Sin límite"
                  onChange={(e) => setForm({
                    ...form,
                    limits: {
                      ...form.limits,
                      [key]: e.target.value === ''
                        ? null : Number(e.target.value),
                    },
                  })} />
              </label>
            ))}
          </fieldset>
          <fieldset className="plataforma-checks">
            <legend>Módulos incluidos en el plan</legend>
            {modules.map((m) => (
              <label key={m.key}>
                <input type="checkbox" disabled={busy}
                  checked={form.moduleKeys.includes(m.key)}
                  onChange={(e) => setForm({
                    ...form,
                    moduleKeys: e.target.checked
                      ? [...form.moduleKeys, m.key]
                      : form.moduleKeys.filter((k) => k !== m.key),
                  })} />
                <span>{m.name}</span>
              </label>
            ))}
          </fieldset>
          <label className="check">
            <input type="checkbox" disabled={busy} checked={form.isActive}
              onChange={(e) => setForm({
                ...form, isActive: e.target.checked,
              })} />
            Plan disponible para contratar (si lo apagas, quien ya lo tiene
            lo conserva)
          </label>
          <label className="check">
            <input type="checkbox" disabled={busy}
              checked={form.isProvisional}
              onChange={(e) => setForm({
                ...form, isProvisional: e.target.checked,
              })} />
            Precio provisional (aún sin confirmar; se avisa en la app)
          </label>
          <div className="row wrap">
            <button type="submit" className="primary" disabled={busy}>
              {busy ? 'Guardando…' : 'Guardar plan'}
            </button>
            <button type="button" disabled={busy}
              onClick={() => setForm(null)}>
              Cancelar
            </button>
          </div>
        </form>
      )}

      {plans.map((plan) => (
        <article key={plan.id} className="card plataforma-card">
          <div className="plataforma-card-head">
            <div>
              <h3 style={{ margin: 0 }}>
                {plan.name}{' '}
                <span className="plataforma-meta">
                  {formatMoneyMxn(plan.priceMonthlyMxn)}/mes
                </span>
              </h3>
              <p className="plataforma-meta">
                {plan.description || 'Sin descripción.'}
                {' · '}{plan.subscriberCount}{' '}
                {plan.subscriberCount === 1
                  ? 'establecimiento' : 'establecimientos'}
                {' · '}prueba {plan.trialDays} días · gracia{' '}
                {plan.graceDays} días
              </p>
            </div>
            <span className={`plataforma-badge ${plan.isActive ? 'activa' : 'suspendida'}`}>
              {plan.isActive ? 'Disponible' : 'No disponible'}
              {plan.isProvisional ? ' · provisional' : ''}
            </span>
          </div>
          <p className="plataforma-meta">{limitsSummary(plan.limits)}</p>
          <p className="plataforma-meta">
            Incluye: {plan.moduleKeys.map(moduleName).join(', ')
              || 'ningún módulo'}
          </p>
          <div className="plataforma-actions">
            <button type="button" disabled={busy}
              onClick={() => {
                setForm(planToForm(plan));
                setEditingExisting(true);
                window.scrollTo({ top: 0 });
              }}>
              Editar plan y precio
            </button>
          </div>
        </article>
      ))}

      <section className="card" aria-label="Módulos adicionales">
        <h2>Módulos adicionales</h2>
        <p className="muted">
          Lo que no incluye el plan se puede contratar aparte por
          establecimiento, con su precio mensual. Se contrata desde la
          pestaña Cobros, en cada negocio, y se suma a su mensualidad.
        </p>
        {modules.map((m) => {
          const draft = addonDraft[m.key] ?? {
            price: String(m.addonPriceMonthlyMxn), isAddon: m.isAddon,
          };
          return (
            <div key={m.key} className="plataforma-addon-row">
              <div>
                <strong>{m.name}</strong>
                <p className="plataforma-meta">
                  {m.description}
                  {m.contractedCount > 0
                    ? ` · contratado por ${m.contractedCount}` : ''}
                </p>
              </div>
              <label>Precio/mes
                <input type="number" min="0" step="1" inputMode="decimal"
                  disabled={busy} value={draft.price}
                  onChange={(e) => setAddonDraft({
                    ...addonDraft,
                    [m.key]: { ...draft, price: e.target.value },
                  })} />
              </label>
              <label className="check">
                <input type="checkbox" disabled={busy}
                  checked={draft.isAddon}
                  onChange={(e) => setAddonDraft({
                    ...addonDraft,
                    [m.key]: { ...draft, isAddon: e.target.checked },
                  })} />
                Vendible como adicional
              </label>
              <button type="button" disabled={busy}
                onClick={() => void saveAddon(m)}>
                Guardar
              </button>
            </div>
          );
        })}
        <p className="plataforma-meta">
          Límites actuales de referencia: sucursales, usuarios, productos o
          servicios y operaciones por mes. «Sin límite» se escribe dejando
          el campo vacío al editar el plan. Ejemplo: productos{' '}
          {formatLimit(200)} en el plan básico provisional.
        </p>
      </section>
    </section>
  );
}
