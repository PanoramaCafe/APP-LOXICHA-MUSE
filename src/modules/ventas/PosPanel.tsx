// Módulo «ventas» del panel (extraído de PanelApp.tsx en la
// modularización del Bloque B, sin cambiar comportamiento).
// Solo se importa desde el index público del módulo; ver
// docs/ARQUITECTURA_MODULAR.md.
import type { PanelContext as Ctx } from '../../shared/panel';
import { cancelSale, createSale } from '../../application/services';
import { nowISO, uid, type Sale } from '../../domain/types';
import { scoped } from '../../infrastructure/repository';
import { Icon } from '../../shared/icons';
import { fmtDate, money, moneyShort } from '../../shared/panel';
import { cancelOperationRemote, confirmSale } from './services';
import { useState } from 'react';
import { ChoiceGroupSelector } from '../../shared/ChoiceGroupSelector';
import {
  activeChoiceGroups, buildChoicesPayload, choiceSnapshot,
  choiceSnapshotLabel, choicesPrice, pruneSelectionsForVariant,
  requiredChoicesFromPrice, selectionsKey, validateChoiceSelections,
} from '../../domain/choiceGroups';
import type { ChoiceSelection } from '../../domain/types';
import {
  hasRecipe, ingredientNeeds, shortfallText,
} from '../../domain/recetas';

export function PosPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products).filter((p) => p.active && p.available);
  const customers = scoped(db, user, tenant.id, db.customers).filter((c) => c.active);
  const sales = scoped(db, user, tenant.id, db.sales);
  const [cart, setCart] = useState<{
    productId: string; variantId?: string; extraIds: string[];
    choices: ChoiceSelection[]; quantity: number;
  }[]>([]);
  const [choosing, setChoosing] = useState<string | null>(null); // grupo esperando opción/extras/elecciones
  const [choosingVariant, setChoosingVariant] = useState<string | null>(null);
  const [choosingExtras, setChoosingExtras] = useState<string[]>([]);
  const [choosingChoices, setChoosingChoices] =
    useState<ChoiceSelection[]>([]);
  const [discount, setDiscount] = useState(0);
  const [method, setMethod] = useState<Sale['paymentMethod']>('efectivo');
  const [customerId, setCustomerId] = useState('');
  const [ticket, setTicket] = useState<Sale | null>(null);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const categories = scoped(db, user, tenant.id, db.categories).filter((c) => c.active);
  const visibleProducts = products.filter((x) =>
    (!categoryId || x.categoryId === categoryId)
    && x.name.toLocaleLowerCase('es-MX').includes(search.trim().toLocaleLowerCase('es-MX')));
  const items = cart.map((c) => {
    const p = products.find((x) => x.id === c.productId)!;
    const v = c.variantId ? p.variants.find((x) => x.id === c.variantId) : undefined;
    const extras = c.extraIds
      .map((id) => (p.extras ?? []).find((e) => e.id === id && e.active))
      .filter((e): e is NonNullable<typeof e> => !!e)
      .map((e) => ({ id: e.id, name: e.name, price: e.price }));
    const extrasTotal = extras.reduce((a, e) => a + e.price, 0);
    const groups = activeChoiceGroups(p);
    const choices = choiceSnapshot(groups, c.choices);
    return {
      productId: p.id, name: p.name, quantity: c.quantity,
      unitPrice: Math.round(((v ? v.price : p.price) + extrasTotal
        + choicesPrice(groups, c.choices)) * 100) / 100,
      variantId: v?.id, variantName: v?.name,
      extras, extraIds: c.extraIds, choices, choiceSelections: c.choices,
      label: [p.name, v?.name ?? '', choiceSnapshotLabel(choices),
        extras.length > 0 ? `+ ${extras.map((e) => e.name).join(', + ')}` : '']
        .filter(Boolean).join(' · '),
    };
  });
  const subtotal = items.reduce((a, i) => a + i.quantity * i.unitPrice, 0);
  // Bloque D: aviso claro si faltan insumos de receta (no bloquea por
  // defecto; el faltante queda registrado al cobrar).
  const recipeShortfall = shortfallText(
    ingredientNeeds(db, tenant.id, items));
  const total = Math.max(0, subtotal - discount) * (1 + tenant.taxRate);
  const sameCartLine = (
    x: {
      productId: string; variantId?: string; extraIds: string[];
      choices: ChoiceSelection[];
    },
    id: string, variantId: string | undefined, extraIds: string[],
    choices: ChoiceSelection[] = [],
  ) => x.productId === id && x.variantId === variantId
    && [...x.extraIds].sort().join(',') === [...extraIds].sort().join(',')
    && selectionsKey(x.choices) === selectionsKey(choices);
  const add = (
    id: string, variantId?: string, extraIds: string[] = [],
    choices: ChoiceSelection[] = [],
  ) => setCart((c) => {
    const ex = c.find((x) => sameCartLine(x, id, variantId, extraIds, choices));
    return ex
      ? c.map((x) => (sameCartLine(x, id, variantId, extraIds, choices)
        ? { ...x, quantity: x.quantity + 1 } : x))
      : [...c, {
        productId: id, variantId, extraIds: [...extraIds].sort(),
        choices, quantity: 1,
      }];
  });
  const tapProduct = (id: string) => {
    const p = products.find((x) => x.id === id)!;
    if (p.variants.some((v) => v.active)
        || (p.extras ?? []).some((e) => e.active)
        || activeChoiceGroups(p).length > 0) {
      setChoosing(id);
      setChoosingVariant(null);
      setChoosingExtras([]);
      setChoosingChoices([]);
    } else add(id);
  };
  const choosingProduct = choosing
    ? products.find((x) => x.id === choosing) : undefined;
  const confirm = () => {
    if (ctx.runRemote) {
      const run = ctx.runRemote;
      const cartItems = items;
      void (async () => {
        let result: Awaited<ReturnType<typeof confirmSale>> | null = null;
        const ok = await run(async () => {
          result = await confirmSale({
            storeId: tenant.id, branchId: ctx.branchId,
            items: cartItems.map((i) => ({
              product_id: i.productId, variant_id: i.variantId ?? null,
              extra_ids: i.extraIds,
              choices: buildChoicesPayload(i.choiceSelections),
              quantity: i.quantity,
            })),
            discount, paymentMethod: method,
            idempotencyKey: uid(), customerId: customerId || undefined,
          });
        }, '');
        if (ok && result) {
          const r = result as Awaited<ReturnType<typeof confirmSale>>;
          setTicket({
            id: r.operation_id, tenantId: tenant.id, branchId: ctx.branchId,
            customerId: customerId || undefined, items: cartItems,
            subtotal, discount, tax: Math.max(0, r.total - (subtotal - discount)),
            total: r.total, paymentMethod: method, status: 'confirmada',
            userId: ctx.userId, createdAt: nowISO(), folio: r.folio,
          });
          setCart([]); setDiscount(0);
          ctx.notify(`Venta ${r.folio} confirmada; inventario descontado.`);
        }
      })();
      return;
    }
    let created: Sale | null = null;
    const ok = ctx.mutate((d) => { created = createSale(d, { tenantId: tenant.id, branchId: ctx.branchId, userId: ctx.userId, customerId: customerId || undefined, items, discount, paymentMethod: method, taxRate: tenant.taxRate }); });
    if (ok && created) { setTicket(created); setCart([]); setDiscount(0); ctx.notify(`Venta ${(created as Sale).folio} confirmada; inventario descontado.`); }
  };
  return (
    <section>
      <h1>Ventas / Punto de venta</h1>
      <p className="page-intro">Toca los productos para agregarlos al carrito, elige cómo paga el cliente y confirma la venta.</p>
      <div className="grid2">
        <div className="card">
          <div className="pos-search">
            <span className="search-ico"><Icon name="buscar" size={22} /></span>
            <input type="search" value={search} onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar producto…" aria-label="Buscar producto" />
          </div>
          {categories.length > 1 && (
            <div className="category-chips" role="group" aria-label="Filtrar por categoría">
              <button type="button" className={categoryId === '' ? 'active' : ''} onClick={() => setCategoryId('')}>Todo</button>
              {categories.map((c) => (
                <button key={c.id} type="button" className={categoryId === c.id ? 'active' : ''}
                  onClick={() => setCategoryId(c.id)}>{c.name}</button>
              ))}
            </div>
          )}
          {visibleProducts.length > 0 ? (
            <div className="product-grid">{visibleProducts.map((x) => {
              const inCart = cart.filter((c) => c.productId === x.id)
                .reduce((a, c) => a + c.quantity, 0);
              const variants = x.variants.filter((v) => v.active);
              const groups = activeChoiceGroups(x);
              // «Desde» honesto con elecciones obligatorias (Michelada:
              // $0 + cerveza desde $30 + sabor $20 = desde $50).
              const from = variants.filter((v) => v.available).length > 0
                ? Math.min(...variants.filter((v) => v.available)
                  .map((v) => v.price + requiredChoicesFromPrice(groups, v.id)))
                : x.price + requiredChoicesFromPrice(groups, null);
              const showFrom = variants.length > 0
                || groups.some((g) => g.options.some((o) => o.price > 0));
              return (
                <button key={x.id} type="button" className="product-btn" onClick={() => tapProduct(x.id)}
                  disabled={!ctx.canDo('ventas.crear')}
                  aria-label={variants.length > 0 || groups.length > 0
                    ? `Elegir opciones de ${x.name}, desde ${money(from, tenant.currency)}`
                    : `Agregar ${x.name}, ${money(x.price, tenant.currency)}`}>
                  {inCart > 0 && <span className="p-in-cart" aria-label={`${inCart} en el carrito`}>{inCart}</span>}
                  <span className="p-body">
                    <span className="p-name">{x.name}</span>
                    <span className={`p-stock${x.kind === 'producto' && x.minStock > 0 && x.stock <= x.minStock ? ' low' : ''}`}>
                      {x.kind !== 'producto' ? 'Servicio'
                        : x.trackInventory === false
                          ? (hasRecipe(db, tenant.id, x.id)
                            ? 'Se prepara con ingredientes'
                            : 'Sin control de existencias')
                          : (x.stock <= 0 ? 'Sin existencias' : `Quedan ${x.stock} ${x.unit}`)}
                    </span>
                  </span>
                  <span className="p-price">{showFrom ? `desde ${moneyShort(from)}` : moneyShort(x.price)}</span>
                  <span className="p-add" aria-hidden="true">+</span>
                </button>
              );
            })}</div>
          ) : (
            <div className="empty-state">
              <span className="empty-ico"><Icon name="productos" size={28} /></span>
              <strong>{products.length === 0 ? 'Aún no hay productos para vender' : 'Ningún producto coincide'}</strong>
              <p>{products.length === 0
                ? 'Agrega tu primer producto en Menú / Catálogo y aparecerá aquí para venderlo.'
                : 'Prueba con otro nombre o elige la categoría "Todo".'}</p>
            </div>
          )}
          <div className="menu-edit-hint" style={{ marginTop: 12 }}>
            <p>
              ¿Falta un producto o cambió un precio? Se edita en el
              módulo <strong>Menú</strong> (productos, opciones, extras
              y elecciones).
            </p>
            {ctx.canDo('productos.editar')
              ? (ctx.onNavigate
                ? (
                  <button type="button"
                    onClick={() => ctx.onNavigate?.('productos')}>
                    Editar menú
                  </button>
                ) : <span>Ábrelo desde la navegación principal.</span>)
              : <span>Tu perfil no tiene permiso para editar el menú.</span>}
          </div>
          {choosingProduct && (
            <div className="variant-chooser" role="group"
              aria-label={`Opciones, elecciones y extras de ${choosingProduct.name}`}>
              <strong>{choosingProduct.name} — elige opción
                {activeChoiceGroups(choosingProduct).length > 0
                  ? `, ${activeChoiceGroups(choosingProduct)
                    .map((g) => g.name.toLocaleLowerCase('es-MX')).join(', ')}`
                  : ''}
                {(choosingProduct.extras ?? []).some((e) => e.active)
                  ? ' y extras' : ''}</strong>
              {choosingProduct.variants.some((v) => v.active) && (
                <div className="menu-variant-chips">
                  {choosingProduct.variants.filter((v) => v.active).map((v) => (
                    <button key={v.id} type="button" disabled={!v.available}
                      className={`menu-variant-chip${choosingVariant === v.id ? ' selected' : ''}`}
                      aria-pressed={choosingVariant === v.id}
                      onClick={() => {
                        setChoosingVariant(v.id);
                        setChoosingChoices((current) =>
                          pruneSelectionsForVariant(
                            activeChoiceGroups(choosingProduct), v.id,
                            current));
                      }}>
                      {v.name} · <span className="chip-price">{moneyShort(v.price)}</span>
                      {v.available ? '' : ' · No disponible'}
                    </button>
                  ))}
                </div>
              )}
              <ChoiceGroupSelector
                groups={activeChoiceGroups(choosingProduct)}
                variantId={choosingVariant}
                selections={choosingChoices}
                productName={choosingProduct.name}
                formatPrice={(price) => money(price, tenant.currency)}
                onChange={setChoosingChoices}
              />
              {(choosingProduct.extras ?? []).some((e) => e.active) && (
                <fieldset className="pos-extras">
                  <legend>Extras (precio adicional por unidad)</legend>
                  {(choosingProduct.extras ?? []).filter((e) => e.active).map((e) => (
                    <label key={e.id} className="check">
                      <input
                        type="checkbox"
                        checked={choosingExtras.includes(e.id)}
                        disabled={!e.available}
                        onChange={() => setChoosingExtras((current) =>
                          current.includes(e.id)
                            ? current.filter((id) => id !== e.id)
                            : [...current, e.id])}
                      />
                      {e.name} · +{money(e.price, tenant.currency)}
                      {e.available ? '' : ' · No disponible'}
                    </label>
                  ))}
                </fieldset>
              )}
              {(() => {
                const errors = validateChoiceSelections(
                  choosingProduct.name,
                  activeChoiceGroups(choosingProduct),
                  choosingVariant, choosingChoices);
                const variant = choosingVariant
                  ? choosingProduct.variants
                    .find((v) => v.id === choosingVariant) : undefined;
                const unit = Math.round(((variant
                  ? variant.price : choosingProduct.price)
                  + (choosingProduct.extras ?? [])
                    .filter((e) => choosingExtras.includes(e.id))
                    .reduce((a, e) => a + e.price, 0)
                  + choicesPrice(
                    activeChoiceGroups(choosingProduct), choosingChoices))
                  * 100) / 100;
                return (
                  <>
                    {errors.length > 0
                      && (!choosingProduct.variants.some((v) => v.active)
                        || choosingVariant) && (
                      <p className="notice warn" role="alert">
                        <Icon name="alerta" size={18} />
                        <span>{errors[0]}</span>
                      </p>
                    )}
                    <div className="compact-actions">
                      <button
                        type="button" className="primary"
                        disabled={(choosingProduct.variants
                          .some((v) => v.active) && !choosingVariant)
                          || errors.length > 0}
                        onClick={() => {
                          add(choosingProduct.id,
                            choosingVariant ?? undefined, choosingExtras,
                            choosingChoices);
                          setChoosing(null);
                        }}
                      >
                        Agregar al carrito · {money(unit, tenant.currency)}
                      </button>
                      <button type="button" onClick={() => setChoosing(null)}>
                        Cancelar
                      </button>
                    </div>
                  </>
                );
              })()}
            </div>
          )}
        </div>
        {/* data-trabajo-en-curso: con venta a medias la PWA no se
            actualiza sola, avisa (src/modules/pwa/pwa.ts). */}
        <div className="card cart-card" id="pos-cart"
          data-trabajo-en-curso={items.length > 0 ? 'venta' : undefined}>
          <h3>Carrito {items.length > 0 && <span className="badge ok">{items.reduce((a, i) => a + i.quantity, 0)} artículos</span>}</h3>
          {items.map((i) => (
            <div key={`${i.productId}-${i.variantId ?? ''}-${i.extraIds.join(',')}-${selectionsKey(i.choiceSelections)}`} className="cart-item">
              <div className="ci-info">
                <div className="ci-name">{i.label}</div>
                <div className="ci-unit">{money(i.unitPrice, tenant.currency)} c/u</div>
              </div>
              <span className="qty-control">
                <button type="button" aria-label={`Quitar uno de ${i.label}`}
                  onClick={() => setCart((c) => c.map((x) => sameCartLine(x, i.productId, i.variantId, i.extraIds, i.choiceSelections) ? { ...x, quantity: x.quantity - 1 } : x).filter((x) => x.quantity > 0))}>−</button>
                <span className="qty-value" aria-label={`Cantidad: ${i.quantity}`}>{i.quantity}</span>
                <button type="button" aria-label={`Agregar uno más de ${i.label}`} onClick={() => add(i.productId, i.variantId, i.extraIds, i.choiceSelections)}>+</button>
              </span>
              <span className="ci-total">{money(i.quantity * i.unitPrice, tenant.currency)}</span>
            </div>
          ))}
          {items.length === 0 && (
            <div className="empty-state">
              <span className="empty-ico"><Icon name="ventas" size={28} /></span>
              <strong>El carrito está vacío</strong>
              <p>Toca un producto de la lista para empezar la venta.</p>
            </div>
          )}
          <div className="form" style={{ marginTop: 16 }}>
            <label>Cliente (opcional)
              <select value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                <option value="">Público general</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <span className="field-help">Si eliges un cliente con tarjeta de sellos, la venta suma a su lealtad.</span>
            </label>
            <label>Descuento ({tenant.currency})
              <input type="number" min="0" step="0.01" inputMode="decimal" value={discount}
                onChange={(e) => setDiscount(Number(e.target.value))} />
            </label>
            <div className="field">
              <span>¿Cómo paga el cliente?</span>
              <div className="pay-methods" role="group" aria-label="Método de pago">
                {([['efectivo', 'Efectivo'], ['tarjeta', 'Tarjeta'], ['transferencia', 'Transferencia'], ['otro', 'Otro']] as [Sale['paymentMethod'], string][]).map(([value, label]) => (
                  <button key={value} type="button" className={method === value ? 'active' : ''}
                    aria-pressed={method === value} onClick={() => setMethod(value)}>
                    <Icon name={value} size={22} />{label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <div className="cart-summary">
            <div className="row"><span>Subtotal</span><span>{money(subtotal, tenant.currency)}</span></div>
            {discount > 0 && <div className="row"><span>Descuento</span><span>−{money(discount, tenant.currency)}</span></div>}
            <div className="row"><span>Impuesto ({(tenant.taxRate * 100).toFixed(0)}%)</span><span>{money(Math.max(0, total - (subtotal - discount)), tenant.currency)}</span></div>
          </div>
          {recipeShortfall && (
            <p className="notice warn" role="alert">
              <Icon name="alerta" size={18} />
              <span>
                Faltan insumos para esta venta: {recipeShortfall}.{' '}
                {tenant.recipeStockPolicy === 'bloquear'
                  ? 'Tu negocio está configurado para no vender sin existencias: registra la compra o ajusta el inventario.'
                  : 'Puedes cobrar igual: se descuenta lo que haya y el faltante queda registrado en Inventario.'}
              </span>
            </p>
          )}
          <div className="cart-total"><span>Total a cobrar</span><span className="amount">{money(total, tenant.currency)}</span></div>
          <button type="button" className="primary big" style={{ marginTop: 16 }}
            disabled={items.length === 0 || !ctx.canDo('ventas.crear')} onClick={confirm}>
            <Icon name="ok" size={22} /> Cobrar {items.length > 0 ? money(total, tenant.currency) : ''}
          </button>
          {!ctx.canDo('ventas.crear') && <p className="notice warn"><Icon name="alerta" size={18} /><span>Tu perfil no tiene permiso para registrar ventas.</span></p>}
        </div>
      </div>
      {items.length > 0 && (
        <button type="button" className="cart-bar"
          onClick={() => document.getElementById('pos-cart')?.scrollIntoView({ behavior: 'smooth', block: 'start' })}
          aria-label={`Ver carrito, ${items.reduce((a, i) => a + i.quantity, 0)} artículos, total ${money(total, tenant.currency)}`}>
          <span>Ver carrito <span className="cb-count">{items.reduce((a, i) => a + i.quantity, 0)}</span></span>
          <span>{money(total, tenant.currency)}</span>
        </button>
      )}
      {ticket && (
        <div className="card ticket" id="ticket"><h3>Ticket {ticket.folio} — {tenant.name}</h3>
          <p className="small">{fmtDate(ticket.createdAt)} · Pago: {ticket.paymentMethod}</p>
          {ticket.items.map((i, idx) => <div key={`${i.productId}-${i.variantId ?? ''}-${idx}`} className="row spread"><span>{i.name}{i.variantName ? ` · ${i.variantName}` : ''}{choiceSnapshotLabel(i.choices) ? ` · ${choiceSnapshotLabel(i.choices)}` : ''}{(i.extras ?? []).length > 0 ? ` + ${(i.extras ?? []).map((e) => e.name).join(', + ')}` : ''} × {i.quantity}</span><span>{money(i.quantity * i.unitPrice, tenant.currency)}</span></div>)}
          <p>Subtotal {money(ticket.subtotal, tenant.currency)} · Descuento {money(ticket.discount, tenant.currency)} · Impuesto {money(ticket.tax, tenant.currency)}</p>
          <p><strong>Total {money(ticket.total, tenant.currency)}</strong></p>
          <button onClick={() => window.print()}>Imprimir ticket (navegador)</button>
          <p className="muted small">Si tienes impresora de tickets, por ahora imprime desde el navegador; la conexión directa todavía no está disponible.</p>
        </div>
      )}
      <div className="card table-wrap"><h3>Historial de ventas</h3><table><thead><tr><th>Folio</th><th>Fecha</th><th>Total</th><th>Pago</th><th>Estado</th><th></th></tr></thead>
        <tbody>{sales.slice(0, 30).map((s) => <tr key={s.id}><td>{s.folio}</td><td>{fmtDate(s.createdAt)}</td><td>{money(s.total, tenant.currency)}</td><td>{s.paymentMethod}</td><td><span className={`badge ${s.status === 'confirmada' ? 'ok' : 'bad'}`}>{s.status === 'confirmada' ? 'Confirmada' : 'Cancelada'}</span></td>
          <td className="row"><button onClick={() => setTicket(s)}>Ticket</button>
          {s.status === 'confirmada' && ctx.canDo('ventas.cancelar') && <button className="danger" onClick={() => {
            if (!window.confirm(`¿Cancelar la venta ${s.folio} por ${money(s.total, tenant.currency)}? Se revertirá el inventario y el pago.`)) return;
            if (ctx.runRemote) {
              void ctx.runRemote(() => cancelOperationRemote(s.id, 'Cancelación desde POS'), `Venta ${s.folio} cancelada; se revirtió inventario, pago y caja.`);
            } else if (ctx.mutate((d) => { cancelSale(d, tenant.id, s.id, ctx.userId); })) {
              ctx.notify(`Venta ${s.folio} cancelada; inventario revertido.`);
            }
          }}>Cancelar venta</button>}</td></tr>)}</tbody></table><p className="table-hint">Desliza la tabla hacia los lados para ver todas las columnas.</p>
        {sales.length === 0 && (
          <div className="empty-state">
            <span className="empty-ico"><Icon name="ventas" size={28} /></span>
            <strong>Sin ventas todavía</strong>
            <p>Tu primera venta aparecerá aquí con su folio, total y método de pago.</p>
          </div>
        )}</div>
    </section>
  );
}
