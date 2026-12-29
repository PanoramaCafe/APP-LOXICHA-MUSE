// Módulo «productos» del panel (extraído de PanelApp.tsx en la
// modularización del Bloque B, sin cambiar comportamiento).
// Solo se importa desde el index público del módulo; ver
// docs/ARQUITECTURA_MODULAR.md.
import type { PanelContext as Ctx } from '../../shared/panel';
import { adjustInventory } from '../../application/services';
import { scoped } from '../../infrastructure/repository';
import { Icon } from '../../shared/icons';
import { fmtDate, money } from '../../shared/panel';
import { adjustInventoryRemote } from './services';

export function InventarioPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products).filter((p) => p.kind === 'producto');
  const movements = scoped(db, user, tenant.id, db.movements);
  return (
    <section><h1>Inventario</h1>
      {ctx.canDo('inventario.ajustar') && (
        <form className="card form" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          const type = String(f.get('type')) as 'entrada' | 'salida' | 'ajuste' | 'transferencia';
          const qty = Math.abs(Number(f.get('quantity')));
          const delta = type === 'salida' ? -qty : qty;
          if (ctx.runRemote) {
            void ctx.runRemote(() => adjustInventoryRemote({
              storeId: tenant.id, branchId: ctx.branchId,
              productId: String(f.get('productId')), quantityDelta: delta,
              reason: `${type}: ${String(f.get('reason') || type)}`,
            }), 'Movimiento registrado en Supabase (RPC adjust_inventory).')
              .then((ok) => { if (ok) (e.target as HTMLFormElement).reset(); });
            return;
          }
          if (ctx.mutate((d) => adjustInventory(d, tenant.id, String(f.get('productId')), delta, type, String(f.get('reason') || type), ctx.userId))) {
            (e.target as HTMLFormElement).reset(); ctx.notify('Movimiento registrado.');
          }
        }}>
          <h3>Registrar movimiento</h3>
          <label>Producto<select name="productId">{products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.stock} {p.unit})</option>)}</select></label>
          <label>Tipo<select name="type"><option value="entrada">Entrada (sin compra: para compras usa el módulo Compras)</option><option value="salida">Salida</option><option value="ajuste">Ajuste (+)</option><option value="transferencia">Transferencia entre sucursales (entrada)</option></select></label>
          <label>Cantidad<input name="quantity" type="number" min="0.01" step="0.01" required /></label>
          <label>Motivo<input name="reason" placeholder="Compra a proveedor, merma, conteo…" /></label>
          <button className="primary">Registrar</button>
        </form>
      )}
      <div className="card"><h3>Existencias y alertas</h3>
        {products.map((p) => <p key={p.id}>{p.name}{p.isSupply ? ' (insumo)' : ''}: <strong>{p.stock} {p.unit}</strong>{p.cost > 0 ? ` · costo promedio ${money(p.cost, tenant.currency)}` : ' · sin costo registrado'} {p.minStock > 0 && p.stock <= p.minStock && <span className="alert">por debajo del mínimo ({p.minStock})</span>}</p>)}
        {products.length > 0 && <p className="muted small">Valor del inventario a costo promedio: {money(products.reduce((a, p) => a + p.stock * p.cost, 0), tenant.currency)}. El costo promedio se actualiza con cada compra registrada.</p>}
        {products.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="inventario" size={28} /></span>
            <strong>Sin productos con inventario</strong>
            <p>Agrega productos físicos en el módulo Productos y aquí controlarás sus existencias y movimientos.</p>
          </div>
        )}
      </div>
      <div className="card table-wrap"><h3>Movimientos trazables</h3><table><thead><tr><th>Fecha</th><th>Producto</th><th>Tipo</th><th>Cantidad</th><th>Existencia después</th><th>Motivo</th></tr></thead>
        <tbody>{movements.slice(0, 50).map((m) => <tr key={m.id}><td>{fmtDate(m.createdAt)}</td><td>{db.products.find((p) => p.id === m.productId)?.name ?? m.productId}</td><td>{m.type}</td><td>{m.quantity}</td><td>{m.stockAfter}</td><td>{m.reason}</td></tr>)}</tbody></table><p className="table-hint">Desliza la tabla hacia los lados para ver todas las columnas.</p>
        {movements.length === 0 && <p className="muted">Sin movimientos todavía.</p>}</div>
    </section>
  );
}
