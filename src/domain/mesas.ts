// Bloque D — estado de una mesa del salón derivado de su pedido en
// curso (sin estado guardado que se desincronice).
import type { Operation, RestaurantTable } from './types';

const OPEN_STATUSES = ['solicitada', 'confirmada', 'en_ejecucion', 'lista'];

export function tableState(
  table: RestaurantTable, ops: Operation[],
): { state: 'libre' | 'ocupada' | 'en_curso'; op?: Operation } {
  const op = ops
    .filter((o) => o.type === 'pedido' && OPEN_STATUSES.includes(o.status)
      && (o.tableId === table.id
        || ((o.channel === 'mesa' || o.fulfillmentType === 'comer_dentro')
          && o.tableLabel.trim().toLocaleLowerCase('es-MX')
            === table.name.trim().toLocaleLowerCase('es-MX'))))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  if (!op) return { state: 'libre' };
  return {
    state: op.status === 'solicitada' ? 'en_curso' : 'ocupada', op,
  };
}
