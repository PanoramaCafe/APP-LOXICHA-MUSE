// Módulo «caja» del panel (extraído de PanelApp.tsx en la
// modularización del Bloque B, sin cambiar comportamiento).
// Solo se importa desde el index público del módulo; ver
// docs/ARQUITECTURA_MODULAR.md.
import type { PanelContext as Ctx } from '../../shared/panel';
import { audit, cashExpected, closeCash, openCash } from '../../application/services';
import { nowISO, uid } from '../../domain/types';
import { scoped } from '../../infrastructure/repository';
import { fmtDate, money } from '../../shared/panel';
import { closeCashSession, insertCashMovement, openCashSession } from './services';

export function CajaPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const sessions = scoped(db, user, tenant.id, db.cashSessions);
  const open = sessions.find((s) => s.status === 'abierta');
  const movs = open ? db.cashMovements.filter((m) => m.sessionId === open.id) : [];
  const canOperate = ctx.canDo('caja.operar');
  return (
    <section><h1>Caja</h1>
      {!open && canOperate && (
        <form className="card form" onSubmit={(e) => {
          e.preventDefault(); const amt = Number(new FormData(e.currentTarget).get('amount'));
          if (ctx.runRemote) {
            void ctx.runRemote(() => openCashSession({
              storeId: tenant.id, branchId: ctx.branchId,
              openedBy: ctx.userId, openingAmount: amt,
            }), 'Caja abierta en Supabase.');
            return;
          }
          if (ctx.mutate((d) => openCash(d, tenant.id, ctx.branchId, ctx.userId, amt))) ctx.notify('Caja abierta.');
        }}><h3>Apertura de caja</h3><p className="muted small">Cuenta el efectivo con el que empiezas el día. Al cerrar, compararemos contra lo esperado.</p><label>Fondo inicial<input name="amount" type="number" min="0" step="0.01" inputMode="decimal" required /></label>
          <button className="primary">Abrir caja</button></form>
      )}
      {!open && <p className="card muted">No hay caja abierta.{!canOperate && ' Tu perfil no incluye caja.operar.'}</p>}
      {open && (
        <div className="card"><h3>Caja abierta desde {fmtDate(open.openedAt)}</h3>
          <p>Fondo inicial {money(open.openingAmount, tenant.currency)} · Esperado ahora <strong>{money(cashExpected(db, open.id), tenant.currency)}</strong></p>
          {movs.map((m) => <p key={m.id} className="small">{fmtDate(m.createdAt)} · {m.type} · {money(m.amount, tenant.currency)} · {m.reason}</p>)}
          {canOperate && <>
            <form className="form inline" onSubmit={(e) => {
              e.preventDefault(); const f = new FormData(e.currentTarget);
              if (ctx.runRemote) {
                void ctx.runRemote(() => insertCashMovement({
                  storeId: tenant.id, sessionId: open.id,
                  type: String(f.get('type')) as 'entrada' | 'salida' | 'retiro',
                  amount: Number(f.get('amount')),
                  reason: String(f.get('reason') ?? ''), userId: ctx.userId,
                }), 'Movimiento de caja registrado en Supabase.')
                  .then((ok) => { if (ok) (e.target as HTMLFormElement).reset(); });
                return;
              }
              if (ctx.mutate((d) => { d.cashMovements.unshift({ id: uid(), tenantId: tenant.id, sessionId: open.id, type: String(f.get('type')) as 'entrada' | 'salida' | 'retiro', amount: Math.abs(Number(f.get('amount'))), reason: String(f.get('reason') ?? ''), userId: ctx.userId, createdAt: nowISO() }); audit(d, tenant.id, ctx.userId, 'caja.movimiento', String(f.get('type'))); })) { (e.target as HTMLFormElement).reset(); ctx.notify('Movimiento de caja registrado.'); }
            }}>
              <label>Tipo<select name="type"><option value="entrada">Entrada</option><option value="salida">Salida</option><option value="retiro">Retiro</option></select></label>
              <label>Monto<input name="amount" type="number" min="0.01" step="0.01" required /></label>
              <label>Motivo<input name="reason" /></label><button className="primary">Registrar</button>
            </form>
            <form className="form inline" onSubmit={(e) => {
              e.preventDefault(); const counted = Number(new FormData(e.currentTarget).get('counted'));
              if (!window.confirm(`¿Cerrar la caja con ${money(counted, tenant.currency)} contados? Se registrará la diferencia contra lo esperado.`)) return;
              if (ctx.runRemote) {
                void ctx.runRemote(() => closeCashSession(open.id, counted),
                  'Caja cerrada en Supabase (RPC close_cash_session); revisa la diferencia en el historial.');
                return;
              }
              if (ctx.mutate((d) => closeCash(d, tenant.id, open.id, ctx.userId, counted))) ctx.notify('Caja cerrada; revisa la diferencia en el historial.');
            }}><label>Efectivo contado al cierre<input name="counted" type="number" min="0" step="0.01" required /></label>
              <button className="primary">Cerrar caja (corte)</button></form>
          </>}
        </div>
      )}
      <div className="card table-wrap"><h3>Historial de cortes</h3><table><thead><tr><th>Apertura</th><th>Cierre</th><th>Esperado</th><th>Contado</th><th>Diferencia</th><th>Estado</th></tr></thead>
        <tbody>{sessions.map((s) => <tr key={s.id}><td>{fmtDate(s.openedAt)}</td><td>{s.closedAt ? fmtDate(s.closedAt) : '—'}</td>
          <td>{s.expectedAmount !== undefined ? money(s.expectedAmount, tenant.currency) : '—'}</td>
          <td>{s.countedAmount !== undefined ? money(s.countedAmount, tenant.currency) : '—'}</td>
          <td>{s.difference !== undefined ? money(s.difference, tenant.currency) : '—'}</td><td>{s.status}</td></tr>)}</tbody></table><p className="table-hint">Desliza la tabla hacia los lados para ver todas las columnas.</p></div>
    </section>
  );
}
