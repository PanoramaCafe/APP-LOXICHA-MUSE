// Módulo «configuracion» del panel (extraído de PanelApp.tsx en la
// modularización del Bloque B, sin cambiar comportamiento).
// Solo se importa desde el index público del módulo; ver
// docs/ARQUITECTURA_MODULAR.md.
import type { PanelContext as Ctx } from '../../shared/panel';
import { audit } from '../../application/services';
import { MODULES, PLANS, moduleState } from '../../domain/catalog';
import { money } from '../../shared/panel';

export function PlanesPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const plan = PLANS.find((p) => p.id === tenant.planId) ?? PLANS[0];
  const isOwner = ctx.canDo('modulos.editar');
  return (
    <section><h1>Planes y módulos SaaS</h1>
      <p className="muted">Catálogo de diseño. Precios de referencia; no hay cobros reales ni pasarela conectada. Se separan: módulo disponible / incluido en plan / contratado / activado / permiso del usuario.</p>
      <div className="grid">
        {PLANS.map((p) => (
          <div key={p.id} className={`card ${p.id === plan.id ? 'highlight' : ''}`}>
            <h3>{p.name} {p.id === plan.id && '(actual)'}</h3>
            <p className="kpi">{money(p.priceMonthly, 'MXN')}<small>/mes ref.</small></p>
            <p className="small">{p.limits}</p>
            <p className="small">Incluye: {p.includedModules.map((k) => MODULES.find((m) => m.key === k)?.name ?? k).join(', ')}</p>
            {p.id !== plan.id && ctx.source === 'supabase' && (
              <p className="muted small">Cambio de plan: acción comercial de plataforma (sin pasarela conectada); no se simula el cobro.</p>
            )}
            {p.id !== plan.id && ctx.source !== 'supabase' && <button disabled={!isOwner} onClick={() => {
              if (ctx.mutate((d) => { d.tenants.find((t) => t.id === tenant.id)!.planId = p.id; audit(d, tenant.id, ctx.userId, 'plan.cambiar', p.name); }))
                ctx.notify(`Plan cambiado a ${p.name} (sin cobro: pasarela no conectada). Revisa módulos en Configuración.`);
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
