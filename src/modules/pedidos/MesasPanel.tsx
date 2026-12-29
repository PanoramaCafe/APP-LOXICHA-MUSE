// Bloque D — mesas visuales del salón. Vive dentro del módulo pedidos:
// abrir un pedido en mesa usa el mismo formulario/carrito de Pedidos y
// la cuenta es el pedido en curso de esa mesa (sin lógica duplicada).
// Estado: libre / ocupada (pedido aceptado o en cocina) / pedido en
// curso (recién solicitado). Crear/editar mesas exige configuración
// (RLS settings.write en real); verlas y abrir pedidos, operaciones.
import type { PanelContext as Ctx } from '../../shared/panel';
import { money } from '../../shared/panel';
import { Icon } from '../../shared/icons';
import type { Operation, RestaurantTable } from '../../domain/types';
import { uid } from '../../domain/types';
import { businessStatusLabel, orderLineLabel } from '../../domain/orderFlow';
import { upsertRestaurantTable } from './services';
import { tableState } from '../../domain/mesas';
import { useState } from 'react';


const STATE_LABEL = {
  libre: 'Libre', ocupada: 'Ocupada', en_curso: 'Pedido en curso',
} as const;

export function MesasPanel({ ctx, ops, onOpenOrder, onViewOrder }: {
  ctx: Ctx;
  ops: Operation[];
  onOpenOrder: (table: RestaurantTable) => void;
  onViewOrder: (op: Operation) => void;
}) {
  const { db, tenant } = ctx;
  const tables = (db.restaurantTables ?? [])
    .filter((t) => t.tenantId === tenant.id
      && t.branchId === ctx.branchId && t.active)
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
      || a.name.localeCompare(b.name, 'es', { numeric: true }));
  const canEditTables = ctx.canDo('configuracion.editar');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const saveTable = (table?: RestaurantTable) => {
    const cleanName = (table ? name : name).trim();
    const cap = Math.max(1, Math.min(50, Number(capacity) || 2));
    if (!cleanName) {
      ctx.notify('Escribe el nombre de la mesa (ej. Mesa 7 o Terraza 1).');
      return;
    }
    if (tables.some((t) => t.id !== table?.id
        && t.name.toLocaleLowerCase('es-MX')
          === cleanName.toLocaleLowerCase('es-MX'))) {
      ctx.notify(`Ya existe una mesa llamada «${cleanName}» en esta sucursal.`);
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(() => upsertRestaurantTable({
        id: table?.id, storeId: tenant.id, branchId: ctx.branchId,
        name: cleanName, capacity: cap, isActive: true,
        sortOrder: table?.sortOrder ?? tables.length + 1,
      }), table ? `Mesa «${cleanName}» guardada.` : `Mesa «${cleanName}» creada.`)
        .then((ok) => { if (ok) { setEditingId(null); setName(''); } });
      return;
    }
    const ok = ctx.mutate((d) => {
      d.restaurantTables ??= [];
      if (table) {
        const target = d.restaurantTables.find((t) => t.id === table.id)!;
        target.name = cleanName; target.capacity = cap;
      } else {
        d.restaurantTables.push({
          id: uid(), tenantId: tenant.id, branchId: ctx.branchId,
          name: cleanName, capacity: cap, active: true,
          sortOrder: tables.length + 1,
        });
      }
    });
    if (ok) {
      setEditingId(null); setName('');
      ctx.notify(table
        ? `Mesa «${cleanName}» guardada (demostración).`
        : `Mesa «${cleanName}» creada (demostración).`);
    }
  };

  const createDefaultTables = () => {
    if (ctx.runRemote) {
      void ctx.runRemote(async () => {
        for (let n = 1; n <= 6; n += 1) {
          await upsertRestaurantTable({
            storeId: tenant.id, branchId: ctx.branchId,
            name: `Mesa ${n}`, capacity: 4, isActive: true, sortOrder: n,
          });
        }
      }, 'Mesas 1 a 6 creadas. Puedes renombrarlas o agregar más.');
      return;
    }
    if (ctx.mutate((d) => {
      d.restaurantTables ??= [];
      for (let n = 1; n <= 6; n += 1) {
        d.restaurantTables.push({
          id: uid(), tenantId: tenant.id, branchId: ctx.branchId,
          name: `Mesa ${n}`, capacity: 4, active: true, sortOrder: n,
        });
      }
    })) ctx.notify('Mesas 1 a 6 creadas (demostración).');
  };

  const deactivate = (table: RestaurantTable) => {
    if (!window.confirm(
      `¿Quitar «${table.name}» de la vista? No se borra su historial.`)) {
      return;
    }
    if (ctx.runRemote) {
      void ctx.runRemote(() => upsertRestaurantTable({
        id: table.id, storeId: tenant.id, branchId: table.branchId,
        name: table.name, capacity: table.capacity, isActive: false,
        sortOrder: table.sortOrder,
      }), `«${table.name}» ya no aparece en el salón.`);
      return;
    }
    if (ctx.mutate((d) => {
      const target = (d.restaurantTables ?? [])
        .find((t) => t.id === table.id);
      if (target) target.active = false;
    })) ctx.notify(`«${table.name}» ya no aparece en el salón (demostración).`);
  };

  return (
    <div className="card">
      <h3>Mesas del salón</h3>
      <p className="field-help">
        Toca una mesa libre para abrir su pedido. En una ocupada ves su
        cuenta y entras al pedido para cobrar o entregarlo.
        {ctx.source === 'demo' ? ' Demostración: mesas de ejemplo.' : ''}
      </p>
      {tables.length === 0 && (
        <div className="empty-state">
          <span className="empty-ico"><Icon name="mesas" size={36} /></span>
          <strong>Todavía no hay mesas dadas de alta</strong>
          <p>
            {canEditTables
              ? 'Crea las mesas de tu salón para verlas aquí con su estado y su cuenta.'
              : 'Pide a la persona dueña o administradora que dé de alta las mesas del salón.'}
          </p>
          {canEditTables && (
            <button type="button" className="primary"
              onClick={createDefaultTables}>
              Crear Mesa 1 a Mesa 6
            </button>
          )}
        </div>
      )}
      <div className="mesas-grid">
        {tables.map((table) => {
          const { state, op } = tableState(table, ops);
          const expanded = expandedId === table.id;
          return (
            <article key={table.id}
              className={`mesa-card mesa-${state}`}>
              <button type="button" className="mesa-main"
                aria-expanded={op ? expanded : undefined}
                onClick={() => {
                  if (!op) onOpenOrder(table);
                  else setExpandedId(expanded ? null : table.id);
                }}>
                <span className="mesa-name">{table.name}</span>
                <span className="mesa-meta">
                  {table.capacity} personas
                </span>
                <span className={`badge ${state === 'libre' ? 'ok'
                  : state === 'ocupada' ? 'bad' : 'warn'}`}>
                  {STATE_LABEL[state]}
                </span>
                {op && (
                  <span className="mesa-total">
                    {money(op.total, tenant.currency)}
                    {' · '}
                    {op.paymentStatus === 'pagada'
                      ? 'pagada' : 'por cobrar'}
                  </span>
                )}
                {!op && <span className="mesa-action">Abrir pedido</span>}
              </button>
              {op && expanded && (
                <div className="mesa-cuenta">
                  <p className="muted small">
                    {op.folio} · {businessStatusLabel(
                      op.status, op.fulfillmentType)}
                    {op.customerName ? ` · ${op.customerName}` : ''}
                  </p>
                  {op.items.map((item, i) => (
                    <div className="row spread" key={i}>
                      <span>{orderLineLabel(item)} × {item.quantity}</span>
                      <span>{money(item.quantity * item.unitPrice,
                        tenant.currency)}</span>
                    </div>
                  ))}
                  <div className="row spread">
                    <strong>Cuenta</strong>
                    <strong>{money(op.total, tenant.currency)}</strong>
                  </div>
                  <button type="button" className="primary"
                    onClick={() => onViewOrder(op)}>
                    Ver pedido y cobrar
                  </button>
                </div>
              )}
              {canEditTables && editingId !== table.id && (
                <div className="row wrap mesa-tools">
                  <button type="button" onClick={() => {
                    setEditingId(table.id);
                    setName(table.name);
                    setCapacity(String(table.capacity));
                  }}>Editar</button>
                  <button type="button" className="danger"
                    onClick={() => deactivate(table)}>Quitar</button>
                </div>
              )}
              {canEditTables && editingId === table.id && (
                <div className="form mesa-edit">
                  <label>Nombre
                    <input value={name} maxLength={60}
                      onChange={(e) => setName(e.target.value)} />
                  </label>
                  <label>Personas
                    <input type="number" min="1" max="50" inputMode="numeric"
                      value={capacity}
                      onChange={(e) => setCapacity(e.target.value)} />
                  </label>
                  <div className="row wrap">
                    <button type="button" className="primary"
                      onClick={() => saveTable(table)}>Guardar</button>
                    <button type="button"
                      onClick={() => setEditingId(null)}>Cancelar</button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </div>
      {canEditTables && tables.length > 0 && editingId === null && (
        <form className="form mesa-new" onSubmit={(e) => {
          e.preventDefault(); saveTable();
        }}>
          <h4>Agregar mesa</h4>
          <label>Nombre
            <input value={name} maxLength={60}
              placeholder="Ej. Mesa 7 o Terraza 1"
              onChange={(e) => setName(e.target.value)} />
          </label>
          <label>Personas
            <input type="number" min="1" max="50" inputMode="numeric"
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)} />
          </label>
          <button type="submit" className="primary">Agregar mesa</button>
        </form>
      )}
    </div>
  );
}
