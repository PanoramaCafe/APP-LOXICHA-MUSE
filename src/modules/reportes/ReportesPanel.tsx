// Módulo «reportes» del panel (extraído de PanelApp.tsx en la
// modularización del Bloque B, sin cambiar comportamiento).
// Solo se importa desde el index público del módulo; ver
// docs/ARQUITECTURA_MODULAR.md.
import type { PanelContext as Ctx } from '../../shared/panel';
import { salesReport } from '../../application/services';
import { scoped } from '../../infrastructure/repository';
import { Icon } from '../../shared/icons';
import { money } from '../../shared/panel';
import { useMemo, useState } from 'react';

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

export function ReportesPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const [from, setFrom] = useState(() => new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const report = useMemo(() => salesReport(db, tenant.id, `${from}T00:00:00`, `${to}T23:59:59`), [db, tenant.id, from, to]);
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products);
  const customers = scoped(db, user, tenant.id, db.customers);
  const csv = () => {
    const lines = ['folio,fecha,total,pago,estado', ...scoped(db, user, tenant.id, db.sales)
      .filter((s) => s.createdAt >= `${from}T00:00:00` && s.createdAt <= `${to}T23:59:59`)
      .map((s) => [s.folio, s.createdAt, s.total, s.paymentMethod, s.status].join(','))];
    download(`ventas-${tenant.id}-${from}-a-${to}.csv`, lines.join('\n'), 'text/csv');
  };
  return (
    <section><h1>Reportes</h1>
      <div className="card form inline">
        <label>Desde<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>Hasta<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <button onClick={csv}>Exportar ventas CSV</button>
        <button onClick={() => download(`reporte-${from}-a-${to}.json`, JSON.stringify(report, null, 2), 'application/json')}>Exportar reporte JSON</button>
      </div>
      <div className="grid kpi-grid">
        <div className="card kpi-card verde"><p className="kpi-label"><Icon name="ventas" size={18} /> Ventas confirmadas</p><p className="kpi">{report.salesCount}</p><p className="muted">Canceladas: {report.cancelledCount}</p></div>
        <div className="card kpi-card"><p className="kpi-label"><Icon name="reportes" size={18} /> Ingresos brutos</p><p className="kpi">{money(report.grossIncome, tenant.currency)}</p><p className="muted">No son utilidades: no se restan costos ni gastos.</p></div>
        <div className="card kpi-card ambar"><p className="kpi-label"><Icon name="caja" size={18} /> Descuentos</p><p className="kpi">{money(report.discounts, tenant.currency)}</p><p className="muted">Impuesto incluido/cobrado: {money(report.tax, tenant.currency)}</p></div>
        <div className="card"><h3>Por método de pago</h3>{Object.entries(report.byPayment).map(([k, v]) => <p key={k}>{k}: {money(v, tenant.currency)}</p>)}</div>
      </div>
      <div className="card"><h3>Productos más vendidos (periodo)</h3>
        {report.topProducts.map((p) => <p key={p.name}>{p.name}: {p.quantity} · {money(p.amount, tenant.currency)}</p>)}
        {report.topProducts.length === 0 && <p className="muted">Sin ventas en el periodo.</p>}</div>
      <div className="card"><h3>Inventario y clientes (actual)</h3>
        <p>Productos activos: {products.filter((p) => p.active).length} · Con stock bajo: {products.filter((p) => p.kind === 'producto' && p.minStock > 0 && p.stock <= p.minStock).length} · Clientes registrados: {customers.length}</p></div>
    </section>
  );
}
