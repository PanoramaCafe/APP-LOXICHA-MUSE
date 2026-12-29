// Módulo «reportes»: rentabilidad por periodo (Bloque C).
// Distingue sin confundir: ventas, cobros, costo de lo vendido, gastos y
// utilidad ESTIMADA. Nunca presenta ingresos como utilidad; si falta el
// costo de algún producto vendido se dice («sin costo registrado») y la
// utilidad se marca incompleta. Cálculos puros en domain/finanzas.ts.
import { useMemo, useState } from 'react';
import type { PanelContext as Ctx } from '../../shared/panel';
import { money } from '../../shared/panel';
import { Icon } from '../../shared/icons';
import { scoped } from '../../infrastructure/repository';
import {
  expensesCsv, profitabilityReport, purchasesCsv, reportCsv,
} from '../../domain/finanzas';
import '../../shared/finanzas.css';

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

const todayLocal = (): string =>
  new Date().toLocaleDateString('en-CA');
const monthStart = (): string => `${todayLocal().slice(0, 7)}-01`;

const METHOD_LABEL: Record<string, string> = {
  efectivo: 'Efectivo', tarjeta: 'Tarjeta',
  transferencia: 'Transferencia', otro: 'Otro',
};

export function ReportesPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayLocal());
  const report = useMemo(
    () => profitabilityReport(db, tenant.id, from, to, todayLocal()),
    [db, tenant.id, from, to]);
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products);
  const finanzasOff = ctx.source === 'supabase'
    && ctx.raw?.finanzasAvailable === false;
  const cur = tenant.currency;
  const preset = (days: number) => {
    const start = new Date();
    start.setDate(start.getDate() - (days - 1));
    setFrom(start.toLocaleDateString('en-CA'));
    setTo(todayLocal());
  };

  return (
    <section>
      <h1>Reportes</h1>
      <p className="page-intro">
        Cuánto vendiste, cuánto cobraste, cuánto te costó lo vendido y
        cuánto gastaste. La utilidad es <strong>estimada</strong>: si el
        producto tiene receta usa el costo de sus ingredientes; si no, el
        costo promedio vigente del producto.
        {ctx.source === 'demo'
          && ' Estás en la demostración con datos de ejemplo.'}
      </p>

      {finanzasOff && (
        <p className="notice warn" role="alert">
          <Icon name="alerta" size={18} />
          <span>
            Compras y gastos aún no están activados en el servidor (falta
            aplicar la migración 017): este reporte muestra ventas y cobros,
            pero todavía no costos de compra ni gastos reales.
          </span>
        </p>
      )}

      <div className="card form">
        <div className="row wrap">
          <button type="button" onClick={() => {
            setFrom(monthStart()); setTo(todayLocal());
          }}>Este mes</button>
          <button type="button" onClick={() => preset(7)}>
            Últimos 7 días
          </button>
          <button type="button" onClick={() => preset(30)}>
            Últimos 30 días
          </button>
        </div>
        <div className="form-grid">
          <label>Desde
            <input type="date" value={from}
              onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label>Hasta
            <input type="date" value={to}
              onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <div className="row wrap">
          <button type="button" onClick={() => download(
            `rentabilidad-${from}-a-${to}.csv`, reportCsv(report),
            'text/csv;charset=utf-8')}>
            Exportar reporte CSV
          </button>
          <button type="button" onClick={() => download(
            `compras-${from}-a-${to}.csv`,
            purchasesCsv(db, tenant.id, from, to),
            'text/csv;charset=utf-8')}>
            Exportar compras CSV
          </button>
          <button type="button" onClick={() => download(
            `gastos-${from}-a-${to}.csv`,
            expensesCsv(db, tenant.id, from, to),
            'text/csv;charset=utf-8')}>
            Exportar gastos CSV
          </button>
        </div>
      </div>

      <div className="grid kpi-grid">
        <div className="card kpi-card verde">
          <p className="kpi-label">
            <Icon name="ventas" size={18} /> Ventas del periodo
          </p>
          <p className="kpi">{money(report.sales, cur)}</p>
          <p className="muted small">
            POS {money(report.posSales, cur)} · pedidos entregados{' '}
            {money(report.orderSales, cur)} · {report.salesCount} ventas
            {report.cancelledCount > 0
              && ` · ${report.cancelledCount} canceladas`}
          </p>
        </div>
        <div className="card kpi-card">
          <p className="kpi-label">
            <Icon name="caja" size={18} /> Cobros del periodo
          </p>
          <p className="kpi">{money(report.collections, cur)}</p>
          <p className="muted small">
            {Object.entries(report.collectionsByMethod)
              .map(([k, v]) => `${METHOD_LABEL[k] ?? k} ${money(v, cur)}`)
              .join(' · ') || 'Sin cobros registrados.'}
          </p>
        </div>
        <div className="card kpi-card ambar">
          <p className="kpi-label">
            <Icon name="gastos" size={18} /> Gastos del periodo
          </p>
          <p className="kpi">{money(report.expenses, cur)}</p>
          <p className="muted small">
            {Object.entries(report.expensesByCategory)
              .sort((a, b) => b[1] - a[1])
              .map(([k, v]) => `${k} ${money(v, cur)}`)
              .join(' · ') || 'Sin gastos registrados.'}
          </p>
        </div>
        <div className="card kpi-card">
          <p className="kpi-label">
            <Icon name="reportes" size={18} /> Utilidad estimada
          </p>
          <p className="kpi">{money(report.estimatedProfit, cur)}</p>
          <p className="muted small">
            Ventas − costo de lo vendido − gastos.
            {!report.profitIsComplete
              && ' Incompleta: falta costo de productos vendidos; la real es menor.'}
          </p>
        </div>
      </div>

      {report.missingCost.length > 0 && (
        <div className="saldo-alerta" role="status">
          <Icon name="alerta" size={18} />
          <span>
            <strong>Sin costo registrado:</strong>{' '}
            {report.missingCost.map((m) =>
              `${m.name} (${m.quantity} vendidos por ${money(m.sold, cur)})`)
              .join(' · ')}.
            Registra su compra o captura su costo en el producto para que
            la utilidad sea más cercana a la real.
          </span>
        </div>
      )}

      <div className="card">
        <h3>Cómo se llega a la utilidad</h3>
        <div className="lista-finanzas">
          <Row label="Ventas (lo vendido, no lo cobrado)"
            value={money(report.sales, cur)} />
          <Row label="− Costo de lo vendido (estimado, costo promedio)"
            value={money(report.costOfGoods, cur)} />
          <Row label="= Margen bruto estimado"
            value={money(report.grossMargin, cur)} strong />
          <Row label="− Gastos del periodo"
            value={money(report.expenses, cur)} />
          <Row label={`= Utilidad estimada${report.profitIsComplete ? '' : ' (incompleta)'}`}
            value={money(report.estimatedProfit, cur)} strong />
          <Row label="Compras del periodo (no se restan: ya va el costo de lo vendido)"
            value={money(report.purchases, cur)} />
          <Row label="Saldo por pagar a proveedores (hoy)"
            value={money(report.payableBalance, cur)} />
          {report.overdueBalance > 0 && (
            <Row label="…del cual vencido"
              value={money(report.overdueBalance, cur)} />
          )}
        </div>
        <p className="muted small">
          Límites: el costo usa el promedio vigente de cada insumo o
          producto (cambia con cada compra) y la receta capturada hoy,
          no la histórica de cada venta. Extras y elecciones solo suman
          costo si tienen su propio ingrediente en la receta. Los pedidos
          cuentan como venta al entregarse; el cobro puede ser antes o
          después.
        </p>
      </div>

      <div className="card">
        <h3>Flujo de dinero registrado</h3>
        <div className="lista-finanzas">
          <Row label="Entradas: cobros del periodo"
            value={money(report.collections, cur)} />
          <Row label="Salidas: compras pagadas y abonos"
            value={money(report.purchaseOutflows, cur)} />
          <Row label="Salidas: gastos"
            value={money(report.expenses, cur)} />
          <Row label="Flujo simple (entradas − salidas)"
            value={money(report.netFlow, cur)} strong />
          <Row label="Movimiento neto de caja (solo efectivo registrado)"
            value={money(report.cashNet, cur)} />
        </div>
        <p className="muted small">
          El flujo simple mezcla efectivo, tarjeta y transferencia
          registrados. La caja solo refleja el efectivo que entró y salió
          de la caja abierta.
        </p>
      </div>

      <div className="card table-wrap">
        <h3>Productos más vendidos y su margen</h3>
        {report.topProducts.length === 0
          ? <p className="muted">Sin ventas en el periodo.</p>
          : (
            <table>
              <thead>
                <tr>
                  <th>Producto</th><th className="num">Cantidad</th>
                  <th className="num">Vendido</th>
                  <th className="num">Costo</th>
                  <th className="num">Margen</th>
                </tr>
              </thead>
              <tbody>
                {report.topProducts.slice(0, 20).map((p) => (
                  <tr key={p.productId || p.name}>
                    <td>{p.name}
                      <div className="muted small">{p.categoryName}</div>
                    </td>
                    <td className="num">{p.quantity}</td>
                    <td className="num">{money(p.sold, cur)}</td>
                    <td className="num">
                      {p.cost === null
                        ? 'sin costo registrado'
                        : money(p.cost, cur)}
                    </td>
                    <td className="num">
                      {p.margin === null
                        ? '—'
                        : `${money(p.margin, cur)}${p.marginPct !== null ? ` (${p.marginPct}%)` : ''}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        <p className="table-hint">
          Desliza la tabla hacia los lados para ver todas las columnas.
        </p>
      </div>

      {report.marginByCategory.length > 0 && (
        <div className="card">
          <h3>Margen por categoría</h3>
          <div className="lista-finanzas">
            {report.marginByCategory.map((c) => (
              <div className="fila-finanzas" key={c.categoryName}>
                <div className="principal">
                  <strong>{c.categoryName}</strong>
                  <div className="muted small">
                    Vendido {money(c.sold, cur)}
                    {c.cost === null
                      ? ' · sin costo completo'
                      : ` · costo ${money(c.cost, cur)}`}
                  </div>
                </div>
                <span className="monto">
                  {c.margin === null ? '—' : money(c.margin, cur)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {Object.keys(report.purchasesBySupplier).length > 0 && (
        <div className="card">
          <h3>Compras por proveedor (periodo)</h3>
          <div className="lista-finanzas">
            {Object.entries(report.purchasesBySupplier)
              .sort((a, b) => b[1] - a[1])
              .map(([name, value]) => (
                <Row key={name} label={name} value={money(value, cur)} />
              ))}
          </div>
        </div>
      )}

      <div className="card">
        <h3>Inventario (actual)</h3>
        <p>
          Productos activos: {products.filter((p) => p.active && !p.isSupply).length}
          {' '}· insumos: {products.filter((p) => p.active && p.isSupply).length}
          {' '}· con stock bajo: {products.filter((p) =>
            p.kind === 'producto' && p.minStock > 0
            && p.stock <= p.minStock).length}
          {' '}· valor a costo promedio:{' '}
          {money(products.filter((p) => p.active)
            .reduce((a, p) => a + p.stock * p.cost, 0), cur)}
        </p>
      </div>
    </section>
  );
}

function Row({ label, value, strong = false }: {
  label: string; value: string; strong?: boolean;
}) {
  return (
    <div className="fila-finanzas">
      <div className="principal">
        {strong ? <strong>{label}</strong> : label}
      </div>
      <span className="monto">{value}</span>
    </div>
  );
}
