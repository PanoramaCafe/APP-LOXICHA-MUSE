// Módulo «resumen» del panel (extraído de PanelApp.tsx en la
// modularización del Bloque B, sin cambiar comportamiento).
// Solo se importa desde el index público del módulo; ver
// docs/ARQUITECTURA_MODULAR.md.
import type { PanelContext as Ctx, PanelTabKey } from '../../shared/panel';
import { scoped } from '../../infrastructure/repository';
import { Icon } from '../../shared/icons';
import { fmtDate, money } from '../../shared/panel';
import { profitabilityReport } from '../../domain/finanzas';
import {
  hasCapability, panelTabRelevant, sectorProfile,
} from '../../domain/sectorProfile';
import { agendaChecklist } from '../../domain/agenda';
import '../../shared/finanzas.css';

export function DashboardPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const sales = scoped(db, user, tenant.id, db.sales).filter((s) => s.status === 'confirmada');
  const today = new Date().toDateString();
  const todaySales = sales.filter((s) => new Date(s.createdAt).toDateString() === today);
  // Solo alerta quien configuró un mínimo (> 0): mínimo 0 es «sin
  // configurar», no «por acabarse».
  const low = scoped(db, user, tenant.id, db.products).filter(
    (p) => p.active && p.kind === 'producto' && p.minStock > 0 && p.stock <= p.minStock);
  const pendingOps = scoped(db, user, tenant.id, db.operations).filter((o) => o.type === 'pedido' && ['solicitada', 'confirmada', 'en_ejecucion', 'lista'].includes(o.status));
  // Bloque E: recordatorio de citas de hoy (solo si la agenda está activa).
  const agendaOn = db.tenantModules.some((m) => m.tenantId === tenant.id
    && m.moduleKey === 'agenda' && m.activated);
  const opById = new Map(scoped(db, user, tenant.id, db.operations)
    .map((o) => [o.id, o]));
  const todayAppointments = agendaOn
    ? scoped(db, user, tenant.id, db.appointments ?? [])
      .filter((a) => new Date(a.startsAt).toDateString() === today
        && ['solicitada', 'confirmada', 'en_ejecucion']
          .includes(opById.get(a.operationId)?.status ?? ''))
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    : [];
  const newAppointmentRequests = todayAppointments.filter((a) => {
    const op = opById.get(a.operationId);
    return op?.status === 'solicitada' && !op.acknowledgedAt;
  }).length;
  // Bloque F: llegadas/hospedados y eventos de hoy (solo módulos activos).
  const moduleOn = (key: string) => db.tenantModules.some(
    (m) => m.tenantId === tenant.id && m.moduleKey === key && m.activated);
  const lodgingOn = moduleOn('alojamiento');
  const eventsOn = moduleOn('eventos');
  const todayKey = new Date().toLocaleDateString('en-CA');
  const todayReservations = lodgingOn
    ? scoped(db, user, tenant.id, db.lodgingReservations ?? [])
      .filter((r) => (r.checkIn === todayKey
          && ['solicitada', 'confirmada'].includes(
            opById.get(r.operationId)?.status ?? ''))
        || opById.get(r.operationId)?.status === 'en_ejecucion')
      .sort((a, b) => a.checkIn.localeCompare(b.checkIn))
    : [];
  const arrivalsToday = todayReservations.filter(
    (r) => r.checkIn === todayKey
      && opById.get(r.operationId)?.status !== 'en_ejecucion').length;
  const hostedNow = todayReservations.filter(
    (r) => opById.get(r.operationId)?.status === 'en_ejecucion').length;
  const newReservationRequests = todayReservations.filter((r) => {
    const op = opById.get(r.operationId);
    return op?.status === 'solicitada' && !op.acknowledgedAt;
  }).length;
  const todayEventSessions = eventsOn
    ? scoped(db, user, tenant.id, db.eventSessions ?? [])
      .filter((x) => x.active
        && new Date(x.startsAt).toDateString() === today)
      .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    : [];
  const todayEventOrders = eventsOn
    ? scoped(db, user, tenant.id, db.eventOrders ?? [])
      .filter((o) => new Date(o.sessionStartsAt).toDateString() === today
        && ['solicitada', 'confirmada', 'en_ejecucion'].includes(
          opById.get(o.operationId)?.status ?? ''))
    : [];
  const newEventRequests = todayEventOrders.filter((o) => {
    const op = opById.get(o.operationId);
    return op?.status === 'solicitada' && !op.acknowledgedAt;
  }).length;
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    const total = sales.filter((s) => new Date(s.createdAt).toDateString() === d.toDateString()).reduce((a, s) => a + s.total, 0);
    return { label: d.toLocaleDateString('es-MX', { weekday: 'short' }), total };
  });
  const max = Math.max(...days.map((d) => d.total), 1);
  // Bloque C: tira compacta del mes (solo con permiso financiero).
  const todayLocal = new Date().toLocaleDateString('en-CA');
  const month = profitabilityReport(
    db, tenant.id, `${todayLocal.slice(0, 7)}-01`, todayLocal, todayLocal);
  const canFinance = ctx.canDo('reportes.ver')
    || ctx.canDo('compras.ver') || ctx.canDo('gastos.ver');
  const finanzasOff = ctx.source === 'supabase'
    && ctx.raw?.finanzasAvailable === false;
  const hasSales = sales.length > 0;
  // Perfil por giro: accesos y tarjetas según la capacidad principal.
  const profile = sectorProfile(tenant.sector);
  const capCtx = {
    sector: tenant.sector,
    extraCapabilities: tenant.extraCapabilities ?? [],
    agendaEnabled: agendaOn,
    lodgingEnabled: lodgingOn,
    eventsEnabled: eventsOn,
  };
  const ordersCapable = hasCapability(capCtx, 'pedidos');
  const catalogCapable = hasCapability(capCtx, 'catalogo')
    || ordersCapable;
  const primaryTab = (profile.group === 'citas' ? 'agenda'
    : profile.group === 'alojamiento' ? 'alojamiento'
      : profile.group === 'entretenimiento' ? 'eventos'
        : profile.group === 'otro' ? 'productos'
          : 'gastronomia') as PanelTabKey;
  const quickActions = ([
    [primaryTab, profile.primaryActionLabel.replace(' en línea', '')],
    ['ventas', 'Vender'],
    [catalogCapable ? 'productos' : 'clientes',
      catalogCapable
        ? (profile.group === 'comida' ? 'Menú' : 'Catálogo')
        : 'Clientes'],
    ['caja', 'Caja'],
  ] as [PanelTabKey, string][])
    .filter(([key], i, all) => all.findIndex(([k]) => k === key) === i
      && panelTabRelevant(key, capCtx));
  const agendaSetup = (profile.group === 'citas' || agendaOn)
    ? agendaChecklist({
      tenant,
      settings: (db.agendaSettings ?? [])
        .find((x) => x.tenantId === tenant.id) ?? null,
      services: scoped(db, user, tenant.id, db.appointmentServices ?? []),
      professionals: scoped(db, user, tenant.id, db.professionals ?? []),
      schedules: scoped(
        db, user, tenant.id, db.professionalSchedules ?? []),
    })
    : null;
  const sellableProducts = scoped(db, user, tenant.id, db.products)
    .filter((x) => x.active && !x.isSupply && x.price > 0).length;
  return (
    <section>
      <h1>Resumen</h1>
      {ctx.onNavigate && (
        <div className="quick-grid" role="group" aria-label="Accesos rápidos">
          {quickActions.map(([key, label]) => (
            <button key={key} type="button" className="quick-action" onClick={() => ctx.onNavigate?.(key)}>
              <span className="qa-ico"><Icon name={key} size={20} /></span>
              {label}
            </button>
          ))}
        </div>
      )}
      <div className="grid kpi-grid">
        <div className="card kpi-card verde">
          <p className="kpi-label"><Icon name="ventas" size={18} /> Ventas de hoy</p>
          <p className="kpi">{money(todaySales.reduce((a, s) => a + s.total, 0), tenant.currency)}</p>
          <p className="muted small">{todaySales.length === 1 ? '1 venta hoy' : `${todaySales.length} ventas hoy`}</p>
        </div>
        <div className="card kpi-card">
          <p className="kpi-label"><Icon name="reportes" size={18} /> Ingresos brutos</p>
          <p className="kpi">{money(sales.reduce((a, s) => a + s.total, 0), tenant.currency)}</p>
          <p className="muted small">Histórico; no son utilidades.</p>
        </div>
        {ordersCapable && (
        <div className="card kpi-card ambar">
          <p className="kpi-label"><Icon name="gastronomia" size={18} /> Pedidos en curso</p>
          <p className="kpi">{pendingOps.length}</p>
          <p className="muted small">{pendingOps.length > 0 ? 'Revísalos en Pedidos.' : 'Sin pedidos pendientes.'}</p>
        </div>
        )}
        {catalogCapable && (
        <div className="card kpi-card ambar">
          <p className="kpi-label"><Icon name="inventario" size={18} /> Stock por acabarse</p>
          <p className="kpi">{low.length}</p>
          {low.length === 0
            ? <p className="muted small">Nada por debajo del mínimo.</p>
            : <p className="muted small">Por debajo del mínimo configurado.</p>}
          {ctx.onNavigate && (
            <button type="button" className="kpi-link"
              onClick={() => ctx.onNavigate?.('inventario')}>
              Ver inventario
            </button>
          )}
        </div>
        )}
      </div>
      {agendaSetup && !agendaSetup.ready && ctx.onNavigate && (
        <div className="card" aria-label="Arranque de agenda">
          <h3><Icon name="agenda" size={18} /> Para recibir citas en línea</h3>
          <p className="muted small">
            {tenant.isPublic
              ? 'Tu tienda ya se ve, pero todavía no se puede agendar. '
              : 'Todavía no se puede agendar en línea. '}
            Siguiente paso: {agendaSetup.blocking[0]?.label.toLowerCase()}
            {' — '}{agendaSetup.blocking[0]?.help}
          </p>
          <button type="button" className="primary"
            onClick={() => ctx.onNavigate?.('agenda')}>
            Completar mi agenda paso a paso
          </button>
        </div>
      )}
      {catalogCapable && sellableProducts === 0 && ctx.onNavigate && (
        <div className="card" aria-label="Arranque de catálogo">
          <h3>
            {profile.group === 'comida'
              ? 'Crea tu menú paso a paso' : 'Crea tu catálogo paso a paso'}
          </h3>
          <p className="muted small">
            Aún no tienes productos con precio. Empieza con una plantilla
            de tu giro o agrega el primero; nada se publica hasta que tú
            lo enciendas.
          </p>
          <button type="button" className="primary"
            onClick={() => ctx.onNavigate?.('productos')}>
            Empezar ahora
          </button>
        </div>
      )}
      {agendaOn && (
        <div className="card" aria-label="Citas de hoy">
          <h3><Icon name="agenda" size={18} /> Citas de hoy</h3>
          {todayAppointments.length === 0 ? (
            <p className="muted small">Sin citas por atender hoy.</p>
          ) : (
            <>
              <p>
                Tienes {todayAppointments.length} cita(s) hoy
                {newAppointmentRequests > 0
                  ? `, ${newAppointmentRequests} nueva(s) por aceptar` : ''}.
                La próxima: {new Date(todayAppointments[0].startsAt)
                  .toLocaleTimeString('es-MX', {
                    hour: 'numeric', minute: '2-digit' })}
                {' · '}{todayAppointments[0].serviceName}
                {' con '}{todayAppointments[0].professionalName}.
              </p>
              {ctx.onNavigate && (
                <button type="button" className="primary"
                  onClick={() => ctx.onNavigate?.('agenda')}>
                  Ver agenda de hoy
                </button>
              )}
            </>
          )}
        </div>
      )}
      {lodgingOn && (
        <div className="card" aria-label="Alojamiento de hoy">
          <h3><Icon name="alojamiento" size={18} /> Alojamiento hoy</h3>
          {todayReservations.length === 0 ? (
            <p className="muted small">
              Sin llegadas ni hospedados hoy.
            </p>
          ) : (
            <>
              <p>
                {arrivalsToday} llegada(s) hoy · {hostedNow} hospedado(s)
                {newReservationRequests > 0
                  ? ` · ${newReservationRequests} reservación(es) nueva(s) por aceptar`
                  : ''}.
              </p>
              {ctx.onNavigate && (
                <button type="button" className="primary"
                  onClick={() => ctx.onNavigate?.('alojamiento')}>
                  Ver alojamiento
                </button>
              )}
            </>
          )}
        </div>
      )}
      {eventsOn && (
        <div className="card" aria-label="Eventos de hoy">
          <h3><Icon name="eventos" size={18} /> Eventos hoy</h3>
          {todayEventSessions.length === 0 ? (
            <p className="muted small">Sin sesiones hoy.</p>
          ) : (
            <>
              <p>
                {todayEventSessions.length} sesión(es) hoy ·{' '}
                {todayEventOrders.length} compra(s) de boletos
                {newEventRequests > 0
                  ? ` · ${newEventRequests} nueva(s) por aceptar` : ''}.
                La próxima: {new Date(todayEventSessions[0].startsAt)
                  .toLocaleTimeString('es-MX', {
                    hour: 'numeric', minute: '2-digit' })}.
              </p>
              {ctx.onNavigate && (
                <button type="button" className="primary"
                  onClick={() => ctx.onNavigate?.('eventos')}>
                  Ver eventos y acceso
                </button>
              )}
            </>
          )}
        </div>
      )}
      {canFinance && finanzasOff && (
        <p className="notice warn" role="status">
          <Icon name="alerta" size={18} />
          <span>
            Compras y gastos aún no están activados en el servidor (falta
            aplicar la migración 017). Cuando se activen, aquí verás
            gastos y utilidad estimada del mes.
          </span>
        </p>
      )}
      {canFinance && !finanzasOff && (
        <div className="card finanzas-strip" aria-label="Resumen del mes">
          <span className="dato">
            <span>Ventas del mes</span>
            <strong>{money(month.sales, tenant.currency)}</strong>
          </span>
          <span className="dato">
            <span>Gastos del mes</span>
            <strong>{money(month.expenses, tenant.currency)}</strong>
          </span>
          <span className="dato">
            <span>Utilidad estimada</span>
            <strong className={month.estimatedProfit < 0
              ? 'negativo' : ''}>
              {money(month.estimatedProfit, tenant.currency)}
            </strong>
          </span>
          {month.payableBalance > 0 && (
            <span className="dato">
              <span>Por pagar a proveedores</span>
              <strong>{money(month.payableBalance, tenant.currency)}</strong>
            </span>
          )}
          {ctx.onNavigate && (
            <button type="button" className="kpi-link"
              onClick={() => ctx.onNavigate?.('reportes')}>
              Ver reporte
            </button>
          )}
        </div>
      )}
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
            <span className="empty-ico"><Icon name="ventas" size={28} /></span>
            <strong>Aún no hay ventas registradas</strong>
            <p>Cuando hagas tu primera venta en Ventas / POS, aquí verás cómo va tu semana.</p>
          </div>
        )}
      </div>
      <div className="card"><h3>Actividad reciente</h3>
        {scoped(db, user, tenant.id, db.audit).slice(0, 8).map((a) => <p key={a.id} className="small">{fmtDate(a.createdAt)} · {a.action} · {a.detail}</p>)}
        {db.audit.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="ok" size={28} /></span>
            <strong>Sin actividad todavía</strong>
            <p>Empieza agregando tus productos y haciendo tu primera venta; cada movimiento quedará registrado aquí.</p>
          </div>
        )}
      </div>
    </section>
  );
}
