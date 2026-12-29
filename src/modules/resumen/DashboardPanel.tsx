// Módulo «resumen» del panel (extraído de PanelApp.tsx en la
// modularización del Bloque B, sin cambiar comportamiento).
// Solo se importa desde el index público del módulo; ver
// docs/ARQUITECTURA_MODULAR.md.
import type { PanelContext as Ctx, PanelTabKey } from '../../shared/panel';
import { scoped } from '../../infrastructure/repository';
import { Icon } from '../../shared/icons';
import { fmtDate, money } from '../../shared/panel';

export function DashboardPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const sales = scoped(db, user, tenant.id, db.sales).filter((s) => s.status === 'confirmada');
  const today = new Date().toDateString();
  const todaySales = sales.filter((s) => new Date(s.createdAt).toDateString() === today);
  const low = scoped(db, user, tenant.id, db.products).filter((p) => p.active && p.kind === 'producto' && p.stock <= p.minStock);
  const pendingOps = scoped(db, user, tenant.id, db.operations).filter((o) => ['solicitada', 'confirmada', 'en_ejecucion', 'lista'].includes(o.status));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    const total = sales.filter((s) => new Date(s.createdAt).toDateString() === d.toDateString()).reduce((a, s) => a + s.total, 0);
    return { label: d.toLocaleDateString('es-MX', { weekday: 'short' }), total };
  });
  const max = Math.max(...days.map((d) => d.total), 1);
  const hasSales = sales.length > 0;
  return (
    <section>
      <h1>Hola, {tenant.name}</h1>
      <p className="page-intro">Así va tu negocio hoy. ¿Qué quieres hacer?</p>
      {ctx.onNavigate && (
        <div className="quick-grid" role="group" aria-label="Accesos rápidos">
          {([['ventas', 'Vender'], ['gastronomia', 'Pedidos'], ['productos', 'Productos'], ['caja', 'Caja']] as [PanelTabKey, string][]).map(([key, label]) => (
            <button key={key} type="button" className="quick-action" onClick={() => ctx.onNavigate?.(key)}>
              <span className="qa-ico"><Icon name={key} size={26} /></span>
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="grid">
        <div className="card kpi-card verde">
          <p className="kpi-label"><Icon name="ventas" size={18} /> Ventas de hoy</p>
          <p className="kpi">{money(todaySales.reduce((a, s) => a + s.total, 0), tenant.currency)}</p>
          <p className="muted small">{todaySales.length === 1 ? '1 venta registrada hoy' : `${todaySales.length} ventas registradas hoy`}</p>
        </div>
        <div className="card kpi-card">
          <p className="kpi-label"><Icon name="reportes" size={18} /> Ingresos brutos</p>
          <p className="kpi">{money(sales.reduce((a, s) => a + s.total, 0), tenant.currency)}</p>
          <p className="muted small">Total vendido histórico. Son ingresos, no utilidades.</p>
        </div>
        <div className="card kpi-card ambar">
          <p className="kpi-label"><Icon name="gastronomia" size={18} /> Pedidos en curso</p>
          <p className="kpi">{pendingOps.length}</p>
          <p className="muted small">{pendingOps.length > 0 ? 'Revísalos en Pedidos y cocina.' : 'No hay pedidos pendientes.'}</p>
        </div>
        <div className="card kpi-card ambar">
          <p className="kpi-label"><Icon name="inventario" size={18} /> Stock por acabarse</p>
          <p className="kpi">{low.length}</p>
          {low.length === 0
            ? <p className="muted small">Todo tu inventario está por encima del mínimo.</p>
            : low.slice(0, 4).map((x) => <p key={x.id} className="small"><span className="alert">{x.name}</span>: quedan {x.stock} {x.unit} (mínimo {x.minStock})</p>)}
          {low.length > 4 && <p className="muted small">y {low.length - 4} más en Inventario.</p>}
        </div>
      </div>
      <div className="card">
        <h3>Ventas de los últimos 7 días</h3>
        {hasSales ? (
          <div className="chart" role="img" aria-label={`Gráfica de ventas: ${days.map((d) => `${d.label} ${money(d.total, tenant.currency)}`).join(', ')}`}>
            {days.map((d, i) => (
              <div key={d.label + i} className="bar-wrap">
                <span className="bar-value">{d.total > 0 ? money(d.total, tenant.currency) : ''}</span>
                <div className={`bar${i === days.length - 1 ? ' today' : ''}`} style={{ height: `${Math.max(3, (d.total / max) * 72)}%` }} />
                <span className="bar-day">{i === days.length - 1 ? 'hoy' : d.label}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="ventas" size={36} /></span>
            <strong>Aún no hay ventas registradas</strong>
            <p>Cuando hagas tu primera venta en Ventas / POS, aquí verás cómo va tu semana.</p>
          </div>
        )}
      </div>
      <div className="card"><h3>Actividad reciente</h3>
        {scoped(db, user, tenant.id, db.audit).slice(0, 8).map((a) => <p key={a.id} className="small">{fmtDate(a.createdAt)} · {a.action} · {a.detail}</p>)}
        {db.audit.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="ok" size={32} /></span>
            <strong>Sin actividad todavía</strong>
            <p>Empieza agregando tus productos y haciendo tu primera venta; cada movimiento quedará registrado aquí.</p>
          </div>
        )}
      </div>
    </section>
  );
}
