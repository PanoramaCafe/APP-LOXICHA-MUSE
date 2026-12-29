// Módulo «productos» del panel (extraído de PanelApp.tsx en la
// modularización del Bloque B, sin cambiar comportamiento).
// Solo se importa desde el index público del módulo; ver
// docs/ARQUITECTURA_MODULAR.md.
import type { PanelContext as Ctx } from '../../shared/panel';
import { audit } from '../../application/services';
import { uid, type Product } from '../../domain/types';
import { scoped } from '../../infrastructure/repository';
import { Icon } from '../../shared/icons';
import { money } from '../../shared/panel';
import { adjustInventoryRemote, upsertCategory, upsertProduct } from './services';
import { useState } from 'react';

export function ProductosPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products);
  const categories = scoped(db, user, tenant.id, db.categories);
  const [editing, setEditing] = useState<Product | null>(null);
  const canEdit = ctx.canDo('productos.editar');
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const data = {
      name: String(f.get('name')), description: String(f.get('description') ?? ''),
      categoryId: String(f.get('categoryId')), kind: String(f.get('kind')) as Product['kind'],
      sku: String(f.get('sku') ?? ''), price: Number(f.get('price')), cost: Number(f.get('cost') || 0),
      stock: Number(f.get('stock') || 0), minStock: Number(f.get('minStock') || 0),
      unit: String(f.get('unit') || 'pza'), variants: String(f.get('variants') ?? ''),
      available: f.get('available') === 'on',
    };
    if (!data.name || data.price < 0) return ctx.notify('Nombre y precio válido son obligatorios.');
    if (ctx.runRemote) {
      const run = ctx.runRemote;
      void run(async () => {
        const saved = await upsertProduct({
          ...(editing ? { id: editing.id } : {}),
          store_id: tenant.id, category_id: data.categoryId || null,
          name: data.name, description: data.description, kind: data.kind,
          sku: data.sku || null, price: data.price, cost: data.cost,
          min_stock: data.minStock, unit: data.unit,
          track_inventory: data.kind === 'producto',
          is_available: data.available, is_active: editing?.active ?? true,
        });
        const delta = data.stock - (editing?.stock ?? 0);
        if (data.kind === 'producto' && delta !== 0) {
          await adjustInventoryRemote({
            storeId: tenant.id, branchId: ctx.branchId, productId: saved.id,
            quantityDelta: delta,
            reason: editing ? 'Ajuste desde edición de producto' : 'Existencia inicial',
          });
        }
      }, 'Producto guardado en Supabase.').then((ok) => {
        if (ok) { setEditing(null); (e.target as HTMLFormElement).reset(); }
      });
      return;
    }
    const ok = ctx.mutate((d) => {
      if (editing) { Object.assign(d.products.find((p) => p.id === editing.id)!, data); audit(d, tenant.id, ctx.userId, 'producto.editar', data.name); }
      else { d.products.unshift({ id: uid(), tenantId: tenant.id, active: true, ...data }); audit(d, tenant.id, ctx.userId, 'producto.crear', data.name); }
    });
    if (ok) { setEditing(null); (e.target as HTMLFormElement).reset(); ctx.notify('Producto guardado.'); }
  };
  return (
    <section><h1>Productos y servicios</h1>
      {canEdit && (
        <form className="card form" onSubmit={submit} key={editing?.id ?? 'nuevo'}>
          <h3>{editing ? `Editar: ${editing.name}` : 'Nuevo producto o servicio'}</h3>
          <label>Nombre del producto o servicio<input name="name" required defaultValue={editing?.name} placeholder="Ej. Café americano, corte de cabello…" /></label>
          <label>Descripción<input name="description" defaultValue={editing?.description} /></label>
          <label>Categoría<select name="categoryId" defaultValue={editing?.categoryId}>{categories.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Tipo<select name="kind" defaultValue={editing?.kind ?? 'producto'}><option value="producto">Producto físico</option><option value="servicio">Servicio</option></select></label>
          <label>Código interno<input name="sku" defaultValue={editing?.sku} /></label>
          <label>Precio de venta<input name="price" type="number" min="0" step="0.01" inputMode="decimal" required defaultValue={editing?.price} /><span className="field-help">Lo que paga el cliente, en {tenant.currency}.</span></label>
          <label>Costo<input name="cost" type="number" min="0" step="0.01" defaultValue={editing?.cost ?? 0} /></label>
          <label>Existencias actuales<input name="stock" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={editing?.stock ?? 0} /></label>
          <label>Avisar cuando queden<input name="minStock" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={editing?.minStock ?? 0} /><span className="field-help">Stock mínimo: te avisaremos en el resumen cuando baje de esta cantidad.</span></label>
          <label>Unidad<input name="unit" defaultValue={editing?.unit ?? 'pza'} /></label>
          <label>Variantes (tallas/colores/presentación)<input name="variants" defaultValue={editing?.variants} /></label>
          <label className="check"><input name="available" type="checkbox" defaultChecked={editing?.available ?? true} /> Disponible para venta/menú</label>
          <div className="row"><button className="primary">{editing ? 'Guardar cambios' : 'Agregar'}</button>
          {editing && <button type="button" onClick={() => setEditing(null)}>Cancelar edición</button>}</div>
        </form>
      )}
      {canEdit && <CategoryForm ctx={ctx} />}
      <div className="card table-wrap"><table><thead><tr><th>Nombre</th><th>Tipo</th><th>Precio</th><th>Costo</th><th>Existencias</th><th>Disponible</th><th></th></tr></thead>
        <tbody>{products.map((p) => (
          <tr key={p.id} className={p.active ? '' : 'inactive'}>
            <td>{p.name}<br /><small className="muted">{p.sku} {p.variants}</small></td><td>{p.kind}</td>
            <td>{money(p.price, tenant.currency)}</td><td>{money(p.cost, tenant.currency)}</td>
            <td>{p.kind === 'producto' ? `${p.stock} ${p.unit}` : '—'}{p.kind === 'producto' && p.stock <= p.minStock && <span className="alert"> bajo</span>}</td>
            <td>{p.available ? 'Sí' : 'No'}</td>
            <td className="row">{canEdit && <><button onClick={() => setEditing(p)}>Editar</button>
              <button onClick={() => ctx.runRemote
                ? void ctx.runRemote(() => upsertProduct({ id: p.id, store_id: tenant.id, name: p.name, is_active: !p.active }), p.active ? 'Producto desactivado en Supabase.' : 'Producto activado en Supabase.')
                : ctx.mutate((d) => { const x = d.products.find((y) => y.id === p.id)!; x.active = !x.active; audit(d, tenant.id, ctx.userId, x.active ? 'producto.activar' : 'producto.desactivar', p.name); })}>{p.active ? 'Desactivar' : 'Activar'}</button></>}</td>
          </tr>))}</tbody></table><p className="table-hint">Desliza la tabla hacia los lados para ver todas las columnas.</p>
        {products.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="productos" size={36} /></span>
            <strong>Aún no hay productos</strong>
            <p>Agrega el primero con el formulario de arriba: nombre, precio y existencias. Después aparecerá en el punto de venta y en el menú.</p>
          </div>
        )}</div>
    </section>
  );
}

function CategoryForm({ ctx }: { ctx: Ctx }) {
  return (
    <form className="card form inline" onSubmit={(e) => {
      e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name'));
      if (ctx.runRemote) {
        void ctx.runRemote(() => upsertCategory({ store_id: ctx.tenant.id, name }), 'Categoría creada en Supabase.')
          .then((ok) => { if (ok) (e.target as HTMLFormElement).reset(); });
        return;
      }
      if (ctx.mutate((d) => { d.categories.unshift({ id: uid(), tenantId: ctx.tenant.id, name, active: true }); })) {
        (e.target as HTMLFormElement).reset(); ctx.notify('Categoría creada.');
      }
    }}>
      <label>Nueva categoría<input name="name" required /></label><button className="primary">Crear categoría</button>
    </form>
  );
}
