// Módulo «configuracion» del panel (extraído de PanelApp.tsx en la
// modularización del Bloque B, sin cambiar comportamiento).
// Solo se importa desde el index público del módulo; ver
// docs/ARQUITECTURA_MODULAR.md.
import type { PanelContext as Ctx } from '../../shared/panel';
import { audit } from '../../application/services';
import { MODULES, PLANS, moduleState } from '../../domain/catalog';
import { uid } from '../../domain/types';
import { INTEGRATIONS } from '../../integrations/adapters';
import { fmtDate } from '../../shared/panel';
import { setModuleActivated, updateStore, upsertBranch } from './services';

export function ConfiguracionPanel({ ctx, resetDemo }: { ctx: Ctx; resetDemo?: () => void }) {
  const { db, tenant } = ctx;
  const plan = PLANS.find((p) => p.id === tenant.planId) ?? PLANS[0];
  const branches = db.branches.filter((b) => b.tenantId === tenant.id);
  const canConfig = ctx.canDo('configuracion.editar');
  const canModules = ctx.canDo('modulos.editar');
  return (
    <section><h1>Configuración — {tenant.name}</h1>
      {canConfig ? (
        <form className="card form" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          const paymentMethods = (['efectivo', 'tarjeta', 'transferencia'] as const)
            .filter((m) => f.get(`pay_${m}`) === 'on');
          if (f.get('acceptsPublicRequests') === 'on' && paymentMethods.length === 0) {
            ctx.notify('Elige al menos un método de pago para aceptar solicitudes en línea.');
            return;
          }
          if (ctx.runRemote) {
            void ctx.runRemote(() => updateStore(tenant.id, {
              name: String(f.get('name')), sector: String(f.get('sector')),
              municipality: String(f.get('municipality')) || null,
              state: String(f.get('state')) || null,
              currency: String(f.get('currency')),
              timezone: String(f.get('timezone')),
              tax_rate: Number(f.get('taxRate')) / 100,
              schedule: String(f.get('schedule')) || null,
              phone: String(f.get('phone')) || null,
              public_description: String(f.get('publicDescription') ?? ''),
              locality: String(f.get('locality') ?? '') || null,
              is_public: f.get('isPublic') === 'on',
              is_open: f.get('isOpen') === 'on',
              accepts_public_requests: f.get('acceptsPublicRequests') === 'on',
              public_payment_methods: paymentMethods.length > 0
                ? [...paymentMethods] : ['efectivo'],
            }), 'Configuración guardada en Supabase solo para este establecimiento.');
            return;
          }
          if (ctx.mutate((d) => {
            Object.assign(d.tenants.find((t) => t.id === tenant.id)!, {
              name: String(f.get('name')), sector: String(f.get('sector')), municipality: String(f.get('municipality')),
              state: String(f.get('state')), currency: String(f.get('currency')), timezone: String(f.get('timezone')),
              taxRate: Number(f.get('taxRate')) / 100, schedule: String(f.get('schedule')), phone: String(f.get('phone')),
              publicDescription: String(f.get('publicDescription') ?? ''), locality: String(f.get('locality') ?? ''),
              isPublic: f.get('isPublic') === 'on', isOpen: f.get('isOpen') === 'on',
              acceptsPublicRequests: f.get('acceptsPublicRequests') === 'on',
              publicPaymentMethods: paymentMethods.length > 0
                ? [...paymentMethods] : ['efectivo'],
            });
            audit(d, tenant.id, ctx.userId, 'configuracion.editar', tenant.name);
          })) ctx.notify('Configuración guardada solo para este establecimiento.');
        }} key={tenant.id}>
          <h3>Datos del establecimiento</h3>
          <label>Nombre<input name="name" required defaultValue={tenant.name} /></label>
          <label>Giro / sector<input name="sector" defaultValue={tenant.sector} /></label>
          <label>Municipio<input name="municipality" defaultValue={tenant.municipality} /></label>
          <label>Estado<input name="state" defaultValue={tenant.state} /></label>
          <label>Moneda<input name="currency" defaultValue={tenant.currency} /></label>
          <label>Zona horaria<input name="timezone" defaultValue={tenant.timezone} /></label>
          <label>Impuesto sobre ventas (%)<input name="taxRate" type="number" min="0" max="100" step="0.01" defaultValue={tenant.taxRate * 100} /></label>
          <label>Horario<input name="schedule" defaultValue={tenant.schedule} /></label>
          <label>Teléfono<input name="phone" defaultValue={tenant.phone} /></label>
          <h3>Tienda pública (marketplace)</h3>
          <p className="muted small">Si activas la visibilidad, los clientes verán tu negocio, tu catálogo disponible y tus promociones vigentes en «Ver tiendas abiertas», sin necesidad de cuenta. Nunca se muestran costos, inventario, ventas ni clientes.</p>
          <label className="check"><input type="checkbox" name="isPublic" defaultChecked={!!tenant.isPublic} /> Mostrar mi tienda en el marketplace</label>
          <label className="check"><input type="checkbox" name="isOpen" defaultChecked={!!tenant.isOpen} /> Mi tienda está abierta ahora</label>
          <label>Descripción pública<textarea name="publicDescription" maxLength={280} rows={2} defaultValue={tenant.publicDescription ?? ''} placeholder="Ej. Café de especialidad y antojitos en el centro." /></label>
          <label>Localidad<input name="locality" defaultValue={tenant.locality ?? ''} placeholder="Ej. Centro" /></label>
          <h3>Solicitudes en línea (marketplace)</h3>
          <p className="muted small">Si las aceptas, los clientes arman su carrito desde tu tienda pública y la solicitud llega a Pedidos para que la confirmes o rechaces. En la app no se cobra nada: el cliente paga en tu negocio y tú registras el pago al cobrar. Para recibir solicitudes tu tienda también debe estar visible y abierta.</p>
          <label className="check"><input type="checkbox" name="acceptsPublicRequests" defaultChecked={!!tenant.acceptsPublicRequests} /> Aceptar solicitudes públicas desde el marketplace</label>
          <p className="muted small">Métodos de pago que aceptas para estas solicitudes:</p>
          <label className="check"><input type="checkbox" name="pay_efectivo" defaultChecked={(tenant.publicPaymentMethods ?? ['efectivo']).includes('efectivo')} /> Efectivo en el negocio</label>
          <label className="check"><input type="checkbox" name="pay_tarjeta" defaultChecked={(tenant.publicPaymentMethods ?? []).includes('tarjeta')} /> Tarjeta en la terminal de mi negocio</label>
          <label className="check"><input type="checkbox" name="pay_transferencia" defaultChecked={(tenant.publicPaymentMethods ?? []).includes('transferencia')} /> Transferencia directa a mi negocio (yo la verifico)</label>
          <button className="primary">Guardar</button>
        </form>
      ) : <p className="card muted">Sin permiso configuracion.editar.</p>}

      <div className="card"><h3>Sucursales</h3>
        {branches.map((b) => <p key={b.id}>{b.name} — {b.address} {b.active ? '' : '(inactiva)'}</p>)}
        {canConfig && <form className="form inline" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          if (ctx.runRemote) {
            void ctx.runRemote(() => upsertBranch({
              store_id: tenant.id, name: String(f.get('name')),
              address: String(f.get('address') ?? '') || null, is_active: true,
            }), 'Sucursal creada en Supabase.')
              .then((ok) => { if (ok) (e.target as HTMLFormElement).reset(); });
            return;
          }
          if (ctx.mutate((d) => { d.branches.push({ id: uid(), tenantId: tenant.id, name: String(f.get('name')), address: String(f.get('address') ?? ''), active: true }); audit(d, tenant.id, ctx.userId, 'sucursal.crear', String(f.get('name'))); })) {
            (e.target as HTMLFormElement).reset(); ctx.notify('Sucursal creada.');
          }
        }}><label>Nombre<input name="name" required /></label><label>Dirección<input name="address" /></label><button className="primary">Agregar sucursal</button></form>}
      </div>

      <div className="card"><h3>Módulos del establecimiento</h3>
        <p className="muted small">Contratado y activado son estados distintos; el permiso del usuario es otra capa. Solo el owner (modulos.editar) cambia esto.{ctx.source === 'supabase' ? ' En Supabase, contratar es acción comercial de plataforma; aquí solo activas/desactivas.' : ''}</p>
        {MODULES.map((m) => {
          const tm = db.tenantModules.find((x) => x.tenantId === tenant.id && x.moduleKey === m.key);
          const state = moduleState(plan, m.key, !!tm?.contracted, !!tm?.activated);
          return (
            <div key={m.key} className="row spread"><span>{m.name} <span className="badge">{state}</span></span>
              <span className="row">
                <label className="check"><input type="checkbox" disabled={!canModules || ctx.source === 'supabase'} checked={!!tm?.contracted} onChange={(e) => ctx.mutate((d) => {
                  let x = d.tenantModules.find((y) => y.tenantId === tenant.id && y.moduleKey === m.key);
                  if (!x) { x = { tenantId: tenant.id, moduleKey: m.key, contracted: false, activated: false }; d.tenantModules.push(x); }
                  x.contracted = e.target.checked; if (!e.target.checked && !plan.includedModules.includes(m.key)) x.activated = false;
                })} /> contratado</label>
                <label className="check"><input type="checkbox" disabled={!canModules} checked={!!tm?.activated} onChange={(e) => {
                  if (e.target.checked && !tm?.contracted && !plan.includedModules.includes(m.key))
                    return ctx.notify('Primero contrata el módulo o cambia a un plan que lo incluya.');
                  if (ctx.runRemote) {
                    void ctx.runRemote(
                      () => setModuleActivated(tenant.id, m.key, e.target.checked),
                      e.target.checked ? `Módulo ${m.name} activado en Supabase.` : `Módulo ${m.name} desactivado en Supabase.`,
                    );
                    return;
                  }
                  ctx.mutate((d) => {
                    let x = d.tenantModules.find((y) => y.tenantId === tenant.id && y.moduleKey === m.key);
                    if (!x) { x = { tenantId: tenant.id, moduleKey: m.key, contracted: false, activated: false }; d.tenantModules.push(x); }
                    x.activated = e.target.checked;
                    audit(d, tenant.id, ctx.userId, e.target.checked ? 'modulo.activar' : 'modulo.desactivar', m.key);
                  });
                }} /> activado</label>
              </span></div>
          );
        })}
      </div>

      <div className="card"><h3>Integraciones</h3>
        {INTEGRATIONS.map((i) => <p key={i.key}><strong>{i.name}</strong> — <span className="badge">{i.status.replace('_', ' ')}</span><br /><span className="muted small">Requiere: {i.requires}</span></p>)}
      </div>

      {ctx.source === 'demo' && <div className="card"><h3>Datos de demostración</h3>
        <p className="muted">Este staging usa un adaptador local (localStorage) con datos demo etiquetados. No son datos reales y se pueden restablecer o borrar del navegador.</p>
        <div className="row wrap"><button onClick={() => { if (window.confirm('¿Restablecer los datos de demostración? Se perderán los cambios hechos en la demo.')) resetDemo?.(); }}>Restablecer datos demo</button>
          <button className="danger" onClick={() => { if (window.confirm('¿Borrar los datos locales de la demostración de este navegador?')) { localStorage.removeItem('app-restaurante-staging-db-v1'); ctx.notify('Datos locales borrados; recarga la página para regenerar la demo.'); } }}>Borrar datos locales</button></div>
      </div>}

      <div className="card"><h3>Auditoría reciente</h3>
        {db.audit.filter((a) => a.tenantId === tenant.id).slice(0, 15).map((a) => <p key={a.id} className="small">{fmtDate(a.createdAt)} · {a.action} · {a.detail}</p>)}
        {db.audit.length === 0 && <p className="muted">{ctx.source === 'supabase' ? 'Sin auditoría visible (solo owner/admin la leen) o aún sin actividad.' : 'Sin actividad registrada.'}</p>}
      </div>
    </section>
  );
}
