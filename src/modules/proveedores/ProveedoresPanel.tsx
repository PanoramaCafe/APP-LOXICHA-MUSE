// Módulo proveedores: directorio + saldo por pagar (Bloque C).
import type { PanelContext } from '../../shared/panel';
import { money } from '../../shared/panel';
import { PeopleList } from '../../shared/PeopleList';
import { supplierBalances } from '../../domain/finanzas';
import '../../shared/finanzas.css';

export function ProveedoresPanel({ ctx }: { ctx: PanelContext }) {
  const balances = ctx.canDo('compras.ver')
    ? supplierBalances(ctx.db, ctx.tenant.id,
      new Date().toLocaleDateString('en-CA'))
    : [];
  return (
    <>
      {balances.length > 0 && (
        <div className="card">
          <h3>Saldo por pagar</h3>
          <div className="lista-finanzas">
            {balances.map((b) => (
              <div className="fila-finanzas" key={b.supplierId}>
                <div className="principal">
                  <strong>{b.supplierName}</strong>
                  <div className="muted small">
                    {b.purchases} compra{b.purchases === 1 ? '' : 's'} a crédito
                    {b.overdue > 0
                      && ` · vencido ${money(b.overdue, ctx.tenant.currency)}`}
                  </div>
                </div>
                <span className="monto">
                  {money(b.balance, ctx.tenant.currency)}
                </span>
                {ctx.onNavigate && (
                  <span className="acciones">
                    <button type="button"
                      onClick={() => ctx.onNavigate?.('compras')}>
                      Abonar en Compras
                    </button>
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      <PeopleList ctx={ctx} kind="suppliers" />
    </>
  );
}
