// Módulo clientes: directorio privado de clientes del negocio.
// La lista genérica vive en src/shared/PeopleList (la comparte proveedores).
// Bloque E: historial administrativo de citas (solo con permiso de
// agenda; sin datos clínicos). Bloque F: historial de reservaciones y
// compras de boletos (solo con el permiso de cada módulo).
import type { PanelContext } from '../../shared/panel';
import { PeopleList } from '../../shared/PeopleList';
import { scoped } from '../../infrastructure/repository';
import { appointmentBusinessLabel } from '../../domain/agenda';
import {
  eventBusinessLabel, lodgingBusinessLabel,
} from '../../domain/alojamientoEventos';

export function ClientesPanel({ ctx }: { ctx: PanelContext }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const showAgenda = ctx.canDo('agenda.ver')
    && (db.appointments ?? []).some((a) => a.tenantId === tenant.id);
  const appointments = showAgenda
    ? scoped(db, user, tenant.id, db.appointments ?? [])
      .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
    : [];
  const showLodging = ctx.canDo('alojamiento.ver')
    && (db.lodgingReservations ?? []).some((r) => r.tenantId === tenant.id);
  const reservations = showLodging
    ? scoped(db, user, tenant.id, db.lodgingReservations ?? [])
      .sort((a, b) => b.checkIn.localeCompare(a.checkIn))
    : [];
  const showEvents = ctx.canDo('eventos.ver')
    && (db.eventOrders ?? []).some((o) => o.tenantId === tenant.id);
  const eventOrders = showEvents
    ? scoped(db, user, tenant.id, db.eventOrders ?? [])
      .sort((a, b) => b.sessionStartsAt.localeCompare(a.sessionStartsAt))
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
      {showLodging && (
        <section className="card"
          aria-label="Historial de reservaciones por cliente">
          <h3>Historial de reservaciones</h3>
          <p className="page-intro">
            Reservaciones recientes de tus huéspedes.
          </p>
          {reservations.slice(0, 20).map((reservation) => {
            const op = opById.get(reservation.operationId);
            if (!op) return null;
            return (
              <p key={reservation.id} className="small">
                <strong>{op.customerName || 'Huésped'}</strong>
                {' · '}{reservation.checkIn} → {reservation.checkOut}
                {' · '}{reservation.unitName}
                {' · '}{lodgingBusinessLabel(op.status)}
              </p>
            );
          })}
          {ctx.onNavigate && (
            <button type="button"
              onClick={() => ctx.onNavigate?.('alojamiento')}>
              Abrir alojamiento
            </button>
          )}
        </section>
      )}
      {showEvents && (
        <section className="card"
          aria-label="Historial de boletos por cliente">
          <h3>Historial de compras de boletos</h3>
          <p className="page-intro">
            Compras recientes de tus asistentes.
          </p>
          {eventOrders.slice(0, 20).map((order) => {
            const op = opById.get(order.operationId);
            if (!op) return null;
            return (
              <p key={order.id} className="small">
                <strong>{op.customerName || 'Cliente'}</strong>
                {' · '}{new Date(order.sessionStartsAt).toLocaleString(
                  'es-MX', { dateStyle: 'medium', timeStyle: 'short' })}
                {' · '}{order.eventName}
                {' · '}{eventBusinessLabel(op.status)}
              </p>
            );
          })}
          {ctx.onNavigate && (
            <button type="button"
              onClick={() => ctx.onNavigate?.('eventos')}>
              Abrir eventos
            </button>
          )}
        </section>
      )}
    </>
  );
}
