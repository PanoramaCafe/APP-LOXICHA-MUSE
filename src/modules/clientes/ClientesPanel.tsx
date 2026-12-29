// Módulo clientes: directorio privado de clientes del negocio.
// La lista genérica vive en src/shared/PeopleList (la comparte proveedores).
// Bloque E: debajo, historial administrativo de citas por cliente (solo
// con permiso de agenda; sin datos clínicos).
import type { PanelContext } from '../../shared/panel';
import { PeopleList } from '../../shared/PeopleList';
import { scoped } from '../../infrastructure/repository';
import { appointmentBusinessLabel } from '../../domain/agenda';

export function ClientesPanel({ ctx }: { ctx: PanelContext }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const showAgenda = ctx.canDo('agenda.ver')
    && (db.appointments ?? []).some((a) => a.tenantId === tenant.id);
  const appointments = showAgenda
    ? scoped(db, user, tenant.id, db.appointments ?? [])
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
    : [];
  const opById = new Map(
    scoped(db, user, tenant.id, db.operations).map((o) => [o.id, o]));
  return (
    <>
      <PeopleList ctx={ctx} kind="customers" />
      {showAgenda && (
        <section className="card" aria-label="Historial de citas por cliente">
          <h3>Historial de citas (administrativo)</h3>
          <p className="page-intro">
            Citas recientes de tus clientes. Sin expediente clínico ni datos
            de salud.
          </p>
          {appointments.slice(0, 20).map((appointment) => {
            const op = opById.get(appointment.operationId);
            if (!op) return null;
            return (
              <p key={appointment.id} className="small">
                <strong>{op.customerName || 'Cliente'}</strong>
                {' · '}{new Date(appointment.startsAt).toLocaleString(
                  'es-MX', { dateStyle: 'medium', timeStyle: 'short' })}
                {' · '}{appointment.serviceName}
                {' con '}{appointment.professionalName}
                {' · '}{appointmentBusinessLabel(op.status)}
              </p>
            );
          })}
          {ctx.onNavigate && (
            <button type="button"
              onClick={() => ctx.onNavigate?.('agenda')}>
              Abrir agenda
            </button>
          )}
        </section>
      )}
    </>
  );
}
