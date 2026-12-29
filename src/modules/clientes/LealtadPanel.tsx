// Módulo «clientes» del panel (extraído de PanelApp.tsx en la
// modularización del Bloque B, sin cambiar comportamiento).
// Solo se importa desde el index público del módulo; ver
// docs/ARQUITECTURA_MODULAR.md.
import type { PanelContext as Ctx } from '../../shared/panel';
import { audit } from '../../application/services';
import { uid } from '../../domain/types';
import { scoped } from '../../infrastructure/repository';
import { Icon } from '../../shared/icons';
import { upsertLoyaltyCard } from './services';

export function LealtadPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const customers = scoped(db, user, tenant.id, db.customers).filter((c) => c.active);
  const cards = scoped(db, user, tenant.id, db.loyaltyCards ?? []);
  const canEdit = ctx.canDo('clientes.editar');
  return (
    <section><h1>Lealtad / Sellos</h1>
      <p className="muted">{ctx.source === 'supabase'
        ? 'Tarjetas de sellos reales en Supabase (loyalty_cards). Las ventas POS también suman sellos por RPC cuando el cliente está identificado.'
        : 'Tarjetas de sellos locales de demostración.'}</p>
      {canEdit && (
        <form className="card form inline" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          const customerId = String(f.get('customerId'));
          if (cards.some((c) => c.customerId === customerId && c.active)) return ctx.notify('Ese cliente ya tiene tarjeta activa.');
          if (ctx.runRemote) {
            void ctx.runRemote(() => upsertLoyaltyCard({
              store_id: tenant.id, customer_id: customerId, stamps: 0,
              goal: Number(f.get('goal') || 10), rewards_redeemed: 0, is_active: true,
            }), 'Tarjeta creada en Supabase.');
            return;
          }
          if (ctx.mutate((d) => { d.loyaltyCards.unshift({ id: uid(), tenantId: tenant.id, customerId, stamps: 0, goal: Number(f.get('goal') || 10), rewardsRedeemed: 0, active: true }); audit(d, tenant.id, ctx.userId, 'lealtad.tarjeta_crear', customerId); }))
            ctx.notify('Tarjeta creada.');
        }}>
          <label>Cliente<select name="customerId">{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Sellos para recompensa<input name="goal" type="number" min="1" defaultValue="10" /></label>
          <button className="primary">Crear tarjeta</button>
        </form>
      )}
      <div className="card">
        {cards.map((card) => {
          const customer = customers.find((c) => c.id === card.customerId);
          const complete = card.stamps >= card.goal;
          return (
            <div key={card.id} className="row spread">
              <span><strong>{customer?.name ?? card.customerId}</strong> — {card.stamps} de {card.goal} sellos · recompensas canjeadas: {card.rewardsRedeemed}{complete ? ' · ¡tarjeta completa!' : ''}
                <span className="stamps" role="img" aria-label={`${card.stamps} de ${card.goal} sellos`}>
                  {Array.from({ length: card.goal }, (_, i) => (
                    <span key={i} className={`stamp${i < card.stamps ? ' filled' : ''}`}>{i < card.stamps ? '✓' : i + 1}</span>
                  ))}
                </span></span>
              {canEdit && <span className="row">
                <button disabled={complete} onClick={() => ctx.runRemote
                  ? void ctx.runRemote(() => upsertLoyaltyCard({
                      id: card.id, store_id: tenant.id, customer_id: card.customerId,
                      stamps: card.stamps + 1, goal: card.goal,
                      rewards_redeemed: card.rewardsRedeemed, is_active: true,
                    }), 'Sello agregado en Supabase.')
                  : ctx.mutate((d) => { const x = d.loyaltyCards.find((y) => y.id === card.id)!; x.stamps += 1; audit(d, tenant.id, ctx.userId, 'lealtad.sello', customer?.name ?? card.customerId); })}>Agregar sello</button>
                <button disabled={!complete} onClick={() => ctx.runRemote
                  ? void ctx.runRemote(() => upsertLoyaltyCard({
                      id: card.id, store_id: tenant.id, customer_id: card.customerId,
                      stamps: 0, goal: card.goal,
                      rewards_redeemed: card.rewardsRedeemed + 1, is_active: true,
                    }), 'Recompensa canjeada en Supabase; tarjeta reiniciada.')
                  : (ctx.mutate((d) => { const x = d.loyaltyCards.find((y) => y.id === card.id)!; x.stamps = 0; x.rewardsRedeemed += 1; audit(d, tenant.id, ctx.userId, 'lealtad.canje', customer?.name ?? card.customerId); }) && ctx.notify('Recompensa canjeada; tarjeta reiniciada.'))}>Canjear recompensa</button>
              </span>}
            </div>
          );
        })}
        {cards.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="lealtad" size={36} /></span>
            <strong>Sin tarjetas de sellos</strong>
            <p>{customers.length === 0
              ? 'Primero registra un cliente en el módulo Clientes y luego crea su tarjeta aquí.'
              : 'Crea la primera tarjeta eligiendo un cliente arriba; cada compra le sumará sellos.'}</p>
          </div>
        )}
      </div>
    </section>
  );
}
