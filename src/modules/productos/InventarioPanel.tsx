// Módulo «productos» del panel (extraído de PanelApp.tsx en la
// modularización del Bloque B, sin cambiar comportamiento).
// Solo se importa desde el index público del módulo; ver
// docs/ARQUITECTURA_MODULAR.md.
import type { PanelContext as Ctx } from '../../shared/panel';
import { adjustInventory } from '../../application/services';
import { scoped } from '../../infrastructure/repository';
import { Icon } from '../../shared/icons';
import { fmtDate, money } from '../../shared/panel';
import { adjustInventoryRemote, setRecipeStockPolicy } from './services';

const MOVEMENT_LABEL: Record<string, string> = {
  entrada: 'Entrada', salida: 'Salida', ajuste: 'Ajuste', venta: 'Venta',
  cancelacion_venta: 'Cancelación de venta', transferencia: 'Transferencia',
  compra: 'Compra', devolucion_compra: 'Devolución de compra',
  receta: 'Receta (ingrediente)', reversa_receta: 'Reversa de receta',
};

export function InventarioPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products).filter((p) => p.kind === 'producto');
  const movements = scoped(db, user, tenant.id, db.movements);
  // Bloque D: faltantes de receta registrados (nunca negativos silenciosos).
  const shortfalls = (db.recipeConsumptions ?? [])
    .filter((c) => c.tenantId === tenant.id && c.status === 'registrado'
      && c.shortfall > 0);
  const recipeUnavailable = ctx.source === 'supabase'
    && ctx.raw?.gastronomiaAvanzadaAvailable === false;
  const policy = tenant.recipeStockPolicy ?? 'avisar';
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
      <div className="card">
        <h3>Insumos por receta</h3>
        {recipeUnavailable ? (
          <p className="notice warn" role="status">
            Las recetas aún no están activadas en el servidor (falta
            aplicar la migración 018). Tu inventario sigue como hoy.
          </p>
        ) : (
          <>
            <p className="field-help">
              Al vender en el POS o entregar un pedido se descuentan los
              ingredientes de la receta. Si no alcanza, se descuenta lo
              que haya y el faltante queda registrado aquí abajo.
            </p>
            {ctx.canDo('configuracion.editar') ? (
              <label>Si faltan insumos al vender o entregar
                <select value={policy} onChange={(e) => {
                  const next = e.target.value as 'avisar' | 'bloquear';
                  if (ctx.runRemote) {
                    void ctx.runRemote(
                      () => setRecipeStockPolicy(tenant.id, next),
                      next === 'bloquear'
                        ? 'Listo: sin existencias suficientes la venta o entrega se detendrá.'
                        : 'Listo: se avisa y el faltante queda registrado, sin bloquear la venta.');
                  } else if (ctx.mutate((d) => {
                    const t = d.tenants.find((x) => x.id === tenant.id)!;
                    t.recipeStockPolicy = next;
                  })) {
                    ctx.notify(next === 'bloquear'
                      ? 'Sin existencias la venta se detendrá (demostración).'
                      : 'Se avisa sin bloquear la venta (demostración).');
                  }
                }}>
                  <option value="avisar">
                    Avisar y registrar el faltante (no bloquear la venta)
                  </option>
                  <option value="bloquear">
                    Bloquear la venta o entrega hasta tener existencias
                  </option>
                </select>
              </label>
            ) : (
              <p className="field-help">
                Política actual: {policy === 'bloquear'
                  ? 'bloquear sin existencias suficientes'
                  : 'avisar y registrar el faltante'}.
              </p>
            )}
            {shortfalls.length > 0 ? (
              <>
                <h4>Faltantes registrados</h4>
                {shortfalls.slice(0, 20).map((c) => (
                  <p key={c.id}>
                    <span className="alert">Faltaron {c.shortfall} {c.unit}</span>
                    {' '}de {db.products.find(
                      (p) => p.id === c.ingredientProductId)?.name
                      ?? 'insumo'} para {c.sourceName}
                    {' '}({fmtDate(c.createdAt)}). Registra la compra o
                    ajusta el inventario para que cuadre.
                  </p>
                ))}
              </>
            ) : (
              <p className="muted">Sin faltantes de receta registrados.</p>
            )}
          </>
        )}
      </div>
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
        <tbody>{movements.slice(0, 50).map((m) => <tr key={m.id}><td>{fmtDate(m.createdAt)}</td><td>{db.products.find((p) => p.id === m.productId)?.name ?? m.productId}</td><td>{MOVEMENT_LABEL[m.type] ?? m.type}</td><td>{m.quantity}</td><td>{m.stockAfter}</td><td>{m.reason}</td></tr>)}</tbody></table><p className="table-hint">Desliza la tabla hacia los lados para ver todas las columnas.</p>
        {movements.length === 0 && <p className="muted">Sin movimientos todavía.</p>}</div>
    </section>
  );
}
