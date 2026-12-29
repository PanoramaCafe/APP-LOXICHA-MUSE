// Módulo «shared» del panel (extraído de PanelApp.tsx en la
// modularización del Bloque B, sin cambiar comportamiento).
// Solo se importa desde el index público del módulo; ver
// docs/ARQUITECTURA_MODULAR.md.
import type { PanelContext as Ctx } from './panel';
import { audit } from '../application/services';
import { uid } from '../domain/types';
import { scoped } from '../infrastructure/repository';
import { upsertCustomer, upsertSupplier } from '../infrastructure/supabaseRepository';
import { Icon } from './icons';

export function PeopleList({ ctx, kind }: { ctx: Ctx; kind: 'customers' | 'suppliers' }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const isCustomers = kind === 'customers';
  const rows = isCustomers ? scoped(db, user, tenant.id, db.customers) : scoped(db, user, tenant.id, db.suppliers);
  const sales = scoped(db, user, tenant.id, db.sales);
  const canEdit = ctx.canDo(isCustomers ? 'clientes.editar' : 'proveedores.editar');
  return (
    <section><h1>{isCustomers ? 'Clientes' : 'Proveedores'}</h1>
      {canEdit && (
        <form className="card form" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          const paymentMethods = (['efectivo', 'tarjeta', 'transferencia'] as const)
            .filter((m) => f.get(`pay_${m}`) === 'on');
          if (f.get('acceptsPublicRequests') === 'on' && paymentMethods.length === 0) {
            ctx.notify('Elige al menos un método de pago para aceptar solicitudes en línea.');
            return;
          }
          if (ctx.runRemote) {
            void ctx.runRemote(() => isCustomers
              ? upsertCustomer({
                  store_id: tenant.id, name: String(f.get('name')),
                  phone: String(f.get('phone') ?? '') || null,
                  email: String(f.get('email') ?? '') || null,
                  notes: String(f.get('notes') ?? ''),
                  segment: String(f.get('segment') ?? 'general'),
                })
              : upsertSupplier({
                  store_id: tenant.id, name: String(f.get('name')),
                  contact_name: String(f.get('contact') ?? '') || null,
                  phone: String(f.get('phone') ?? '') || null,
                  email: String(f.get('email') ?? '') || null,
                  terms: String(f.get('terms') ?? ''),
                  products_summary: String(f.get('products') ?? ''),
                }), 'Registro guardado en Supabase.')
              .then((ok) => { if (ok) (e.target as HTMLFormElement).reset(); });
            return;
          }
          const ok = ctx.mutate((d) => {
            if (isCustomers) d.customers.unshift({ id: uid(), tenantId: tenant.id, name: String(f.get('name')), phone: String(f.get('phone') ?? ''), email: String(f.get('email') ?? ''), notes: String(f.get('notes') ?? ''), segment: String(f.get('segment') ?? 'general'), active: true });
            else d.suppliers.unshift({ id: uid(), tenantId: tenant.id, name: String(f.get('name')), contact: String(f.get('contact') ?? ''), phone: String(f.get('phone') ?? ''), email: String(f.get('email') ?? ''), terms: String(f.get('terms') ?? ''), products: String(f.get('products') ?? ''), active: true });
            audit(d, tenant.id, ctx.userId, isCustomers ? 'cliente.crear' : 'proveedor.crear', String(f.get('name')));
          });
          if (ok) { (e.target as HTMLFormElement).reset(); ctx.notify('Registro guardado.'); }
        }}>
          <h3>Nuevo registro</h3>
          <label>Nombre<input name="name" required /></label>
          {!isCustomers && <label>Contacto<input name="contact" /></label>}
          <label>Teléfono<input name="phone" /></label>
          <label>Correo<input name="email" type="email" /></label>
          {isCustomers ? <><label>Segmento<input name="segment" placeholder="frecuente, general…" /></label><label>Preferencias / notas<input name="notes" /></label></>
            : <><label>Productos suministrados<input name="products" /></label><label>Condiciones<input name="terms" placeholder="Contado, crédito 15 días…" /></label></>}
          <button className="primary">Guardar</button>
        </form>
      )}
      <div className="card">
        {rows.map((r) => (
          <div key={r.id} className="row spread">
            <span><strong>{r.name}</strong> <span className="muted small">{r.phone} {r.email}
              {isCustomers && ` · compras: ${sales.filter((s) => s.customerId === r.id && s.status === 'confirmada').length}`}
              {!isCustomers && 'products' in r && ` · ${(r as { products: string }).products} · ${(r as { terms: string }).terms}`}</span>
              {!r.active && ' (inactivo)'}</span>
            {canEdit && <button onClick={() => ctx.runRemote
              ? void ctx.runRemote(() => isCustomers
                  ? upsertCustomer({ id: r.id, store_id: tenant.id, name: r.name, is_active: !r.active })
                  : upsertSupplier({ id: r.id, store_id: tenant.id, name: r.name, is_active: !r.active }),
                  r.active ? 'Registro desactivado en Supabase.' : 'Registro activado en Supabase.')
              : ctx.mutate((d) => {
                  const list = (isCustomers ? d.customers : d.suppliers) as { id: string; active: boolean }[];
                  const x = list.find((y) => y.id === r.id)!; x.active = !x.active;
                })}>{r.active ? 'Desactivar' : 'Activar'}</button>}
          </div>
        ))}
        {rows.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name={isCustomers ? 'clientes' : 'proveedores'} size={36} /></span>
            <strong>{isCustomers ? 'Aún no hay clientes registrados' : 'Aún no hay proveedores registrados'}</strong>
            <p>{isCustomers
              ? 'Agrega a tu primer cliente para identificar sus compras y darle sellos de lealtad.'
              : 'Agrega a tu primer proveedor para tener a la mano sus datos y condiciones de compra.'}</p>
          </div>
        )}
      </div>
    </section>
  );
}
