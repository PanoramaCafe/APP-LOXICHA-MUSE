// Bloque D — editor sencillo de receta dentro del panel del producto.
// Destino: receta base, una opción (variante) con su factor, un extra o
// una opción de elección. Costo en vivo desde el costo de compra del
// insumo; margen y % de costo sobre el precio; «sin costo» si falta el
// costo de algún ingrediente (nunca se inventa). Se guarda aparte del
// formulario del producto (botón propio), por RPC atómica o demo.
import type { PanelContext as Ctx } from '../../shared/panel';
import { money } from '../../shared/panel';
import type { Product, RecipeUnit } from '../../domain/types';
import {
  RECIPE_TEMPLATES, RECIPE_UNITS, ingredientCandidates, marginFor,
  recipeCostFor, unitsForStockUnit,
} from '../../domain/recetas';
import { saveRecipeDemo } from '../../application/recetas';
import { saveRecipe } from './services';
import { useState } from 'react';

interface Row { ingredientProductId: string; quantity: string; unit: RecipeUnit }

type Target =
  | { kind: 'base' }
  | { kind: 'variant'; id: string; name: string; price: number }
  | { kind: 'extra'; id: string; name: string; price: number }
  | { kind: 'choice'; id: string; name: string; price: number };

const targetKey = (t: Target): string =>
  t.kind === 'base' ? 'base' : `${t.kind}:${t.id}`;

export function RecetaEditor({ ctx, product }: { ctx: Ctx; product: Product }) {
  const { db, tenant } = ctx;
  const targets: Target[] = [
    { kind: 'base' },
    ...product.variants.filter((v) => v.active).map((v): Target => ({
      kind: 'variant', id: v.id, name: v.name, price: v.price,
    })),
    ...(product.extras ?? []).filter((e) => e.active).map((e): Target => ({
      kind: 'extra', id: e.id, name: e.name, price: e.price,
    })),
    ...(product.choiceGroups ?? []).filter((g) => g.active)
      .flatMap((g) => g.options.filter((o) => o.active)
        .map((o): Target => ({
          kind: 'choice', id: o.id,
          name: `${g.name}: ${o.name}`, price: o.price,
        }))),
  ];
  const [key, setKey] = useState('base');
  const target = targets.find((t) => targetKey(t) === key) ?? targets[0];
  const savedRows = (t: Target): Row[] => (db.recipeIngredients ?? [])
    .filter((r) => r.tenantId === tenant.id && r.productId === product.id
      && (t.kind === 'base'
        ? !r.variantId && !r.extraId && !r.choiceOptionId
        : t.kind === 'variant' ? r.variantId === t.id
        : t.kind === 'extra' ? r.extraId === t.id
        : r.choiceOptionId === t.id))
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((r) => ({
      ingredientProductId: r.ingredientProductId,
      quantity: String(r.quantity), unit: r.unit,
    }));
  const savedFactor = (t: Target): string => t.kind === 'variant'
    ? String((db.variantRecipeFactors ?? []).find((f) =>
      f.tenantId === tenant.id && f.variantId === t.id)?.factor ?? 1)
    : '1';
  const [rows, setRows] = useState<Row[]>(() => savedRows({ kind: 'base' }));
  const [factor, setFactor] = useState('1');
  const [templateHint, setTemplateHint] = useState('');
  const candidates = ingredientCandidates(db, tenant.id, product.id);
  const unavailable = ctx.source === 'supabase'
    && ctx.raw?.gastronomiaAvanzadaAvailable === false;

  const pickTarget = (nextKey: string) => {
    const next = targets.find((t) => targetKey(t) === nextKey) ?? targets[0];
    setKey(nextKey);
    setRows(savedRows(next));
    setFactor(savedFactor(next));
  };

  // Costo en vivo con el borrador (sin guardar): se arma una vista de la
  // DB con la receta del destino reemplazada por lo que se está editando.
  const live = (() => {
    const draftIngredients = (db.recipeIngredients ?? []).filter((r) =>
      !(r.tenantId === tenant.id && r.productId === product.id
        && (target.kind === 'base'
          ? !r.variantId && !r.extraId && !r.choiceOptionId
          : target.kind === 'variant' ? r.variantId === target.id
          : target.kind === 'extra' ? r.extraId === target.id
          : r.choiceOptionId === target.id)));
    rows.filter((r) => r.ingredientProductId && Number(r.quantity) > 0)
      .forEach((r, i) => draftIngredients.push({
        id: `borrador-${i}`, tenantId: tenant.id, productId: product.id,
        variantId: target.kind === 'variant' ? target.id : undefined,
        extraId: target.kind === 'extra' ? target.id : undefined,
        choiceOptionId: target.kind === 'choice' ? target.id : undefined,
        ingredientProductId: r.ingredientProductId,
        quantity: Number(r.quantity), unit: r.unit, sortOrder: i,
      }));
    const draftFactors = (db.variantRecipeFactors ?? []).filter((f) =>
      !(target.kind === 'variant' && f.variantId === target.id));
    if (target.kind === 'variant' && Number(factor) > 0) {
      draftFactors.push({
        id: 'borrador-factor', tenantId: tenant.id, productId: product.id,
        variantId: target.id, factor: Number(factor),
      });
    }
    const draftDb = {
      ...db, recipeIngredients: draftIngredients,
      variantRecipeFactors: draftFactors,
    };
    const cost = recipeCostFor(draftDb, tenant.id, product.id, {
      variantId: target.kind === 'variant' ? target.id : undefined,
      extraIds: target.kind === 'extra' ? [target.id] : [],
      choiceOptionIds: target.kind === 'choice' ? [target.id] : [],
    });
    // Para extra/elección el costo comparable es solo el de su receta:
    // se resta la base sin ese extra/elección.
    if (target.kind === 'extra' || target.kind === 'choice') {
      const base = recipeCostFor(draftDb, tenant.id, product.id, {});
      const only = cost.totalCost !== null && base.totalCost !== null
        ? Math.round((cost.totalCost - base.totalCost) * 100) / 100
        : (cost.lines.length > base.lines.length
          && cost.missingCost.length === 0 ? cost.knownCost : null);
      return { cost, comparable: only };
    }
    return { cost, comparable: cost.totalCost };
  })();

  const price = target.kind === 'base' ? product.price : target.price;
  const margin = marginFor(price, live.comparable);
  const hasAnyRecipe = (db.recipeIngredients ?? []).some(
    (r) => r.tenantId === tenant.id && r.productId === product.id);

  const save = () => {
    const ingredients = rows
      .filter((r) => r.ingredientProductId || r.quantity.trim() !== '')
      .map((r) => ({
        ingredientProductId: r.ingredientProductId,
        quantity: Number(r.quantity), unit: r.unit,
      }));
    if (ingredients.some((r) => !r.ingredientProductId)) {
      ctx.notify('Elige el ingrediente de cada renglón o quita el renglón vacío.');
      return;
    }
    const input = {
      tenantId: tenant.id, productId: product.id,
      variantId: target.kind === 'variant' ? target.id : undefined,
      extraId: target.kind === 'extra' ? target.id : undefined,
      choiceOptionId: target.kind === 'choice' ? target.id : undefined,
      factor: target.kind === 'variant' ? Number(factor) : undefined,
      ingredients,
    };
    if (ctx.runRemote) {
      void ctx.runRemote(() => saveRecipe({
        storeId: tenant.id, productId: product.id,
        variantId: input.variantId ?? null,
        extraId: input.extraId ?? null,
        choiceOptionId: input.choiceOptionId ?? null,
        factor: input.factor ?? null,
        ingredients: ingredients.map((r) => ({
          ingredient_product_id: r.ingredientProductId,
          quantity: r.quantity, unit: r.unit,
        })),
      }), ingredients.length === 0
        ? 'Receta quitada de este destino.'
        : `Receta de «${product.name}» guardada. Al vender o entregar se descontarán los ingredientes.`);
      return;
    }
    if (ctx.mutate((d) => saveRecipeDemo(d, input, ctx.userId))) {
      ctx.notify(ingredients.length === 0
        ? 'Receta quitada de este destino (demostración).'
        : `Receta de «${product.name}» guardada (demostración).`);
    }
  };

  return (
    <fieldset className="variant-editor recipe-editor">
      <legend>Receta e ingredientes (opcional)</legend>
      <p className="field-help">
        Di qué lleva este producto y cuánto: al venderlo en el POS o
        entregar el pedido se descuentan los ingredientes de tu
        inventario, con registro. El costo sale de lo que pagaste por
        cada insumo en Compras. {hasAnyRecipe
          ? 'Ya tiene receta guardada.'
          : 'Todavía no tiene receta: su costo es el capturado arriba.'}
      </p>
      {unavailable && (
        <p className="notice warn" role="status">
          Las recetas aún no están activadas en el servidor (falta aplicar
          la migración 018). Puedes ver el editor, pero no se guardará
          nada hasta que se active.
        </p>
      )}
      <div className="choice-patterns">
        <span>Plantillas rápidas (opcionales):</span>
        <span className="row wrap">
          {RECIPE_TEMPLATES.map((t) => (
            <button key={t.id} type="button" title={t.hint}
              onClick={() => setTemplateHint(
                `${t.label}: ${t.hint} Ingredientes típicos: `
                + `${t.ingredientHints.join(', ')}.`)}>{t.label}</button>
          ))}
        </span>
        {templateHint && <p className="field-help">{templateHint}</p>}
      </div>
      {targets.length > 1 && (
        <label>Receta para
          <select value={key} onChange={(e) => pickTarget(e.target.value)}>
            {targets.map((t) => (
              <option key={targetKey(t)} value={targetKey(t)}>
                {t.kind === 'base'
                  ? `${product.name} (receta base)`
                  : t.kind === 'variant' ? `Opción: ${t.name}`
                  : t.kind === 'extra' ? `Extra: ${t.name}`
                  : `Elección: ${t.name}`}
              </option>
            ))}
          </select>
        </label>
      )}
      {target.kind === 'variant' && (
        <label>Factor de la receta base para «{target.name}»
          <input type="number" min="0.01" step="0.1" inputMode="decimal"
            value={factor} onChange={(e) => setFactor(e.target.value)} />
          <span className="field-help">
            Ej. alitas: la base es para 5 piezas (factor 1); 7 piezas =
            1.4 y 10 piezas = 2. Los ingredientes que agregues aquí se
            suman a la base ya multiplicada.
          </span>
        </label>
      )}
      {rows.map((row, i) => {
        const ingredient = candidates.find(
          (c) => c.id === row.ingredientProductId);
        const allowedUnits = ingredient
          ? unitsForStockUnit(ingredient.unit)
          : RECIPE_UNITS.map((u) => u.key);
        const line = live.cost.lines.find(
          (l) => l.ingredient.ingredientProductId
            === row.ingredientProductId
            && ((target.kind === 'base' && !l.ingredient.variantId
              && !l.ingredient.extraId && !l.ingredient.choiceOptionId)
              || (target.kind === 'variant'
                && l.ingredient.variantId === target.id)
              || (target.kind === 'extra'
                && l.ingredient.extraId === target.id)
              || (target.kind === 'choice'
                && l.ingredient.choiceOptionId === target.id)));
        return (
          <div className="variant-row recipe-row" key={i}>
            <label>Ingrediente
              <select value={row.ingredientProductId}
                onChange={(e) => {
                  const next = candidates.find(
                    (c) => c.id === e.target.value);
                  const units = next ? unitsForStockUnit(next.unit) : [];
                  setRows((rs) => rs.map((r, j) => (j === i ? {
                    ...r, ingredientProductId: e.target.value,
                    unit: units.includes(r.unit) ? r.unit
                      : (units[0] ?? r.unit),
                  } : r)));
                }}>
                <option value="">Elige un insumo o producto…</option>
                {candidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}{c.isSupply ? ' (insumo)' : ''}
                    {c.cost > 0
                      ? ` · costo ${money(c.cost, tenant.currency)}/${c.unit}`
                      : ' · sin costo'}
                    {` · quedan ${c.stock} ${c.unit}`}
                  </option>
                ))}
              </select>
            </label>
            <label>Cuánto lleva
              <input type="number" min="0" step="any" inputMode="decimal"
                value={row.quantity} placeholder="Ej. 18"
                onChange={(e) => setRows((rs) => rs.map(
                  (r, j) => (j === i
                    ? { ...r, quantity: e.target.value } : r)))} />
            </label>
            <label>Unidad
              <select value={row.unit}
                onChange={(e) => setRows((rs) => rs.map(
                  (r, j) => (j === i
                    ? { ...r, unit: e.target.value as RecipeUnit } : r)))}>
                {RECIPE_UNITS.filter((u) => allowedUnits.includes(u.key))
                  .map((u) => (
                    <option key={u.key} value={u.key}>{u.label}</option>
                  ))}
              </select>
            </label>
            <span className="recipe-line-cost" aria-live="polite">
              {ingredient && line
                ? line.cost !== null
                  ? money(line.cost, tenant.currency)
                  : 'sin costo'
                : ''}
            </span>
            <button type="button" className="danger"
              aria-label={`Quitar ingrediente ${i + 1}`}
              onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
              Quitar
            </button>
          </div>
        );
      })}
      <button type="button" disabled={candidates.length === 0}
        onClick={() => setRows((rs) => [...rs, {
          ingredientProductId: '', quantity: '', unit: 'g',
        }])}>
        + Agregar ingrediente
      </button>
      {candidates.length === 0 && (
        <p className="field-help">
          Primero registra tus insumos en Compras (ej. café en grano,
          leche, tortillas): nacen como insumo no vendible con su costo y
          aquí los eliges.
        </p>
      )}
      <div className="recipe-summary" aria-live="polite">
        {live.cost.lines.length === 0 ? (
          <span>Sin ingredientes en este destino.</span>
        ) : live.comparable === null ? (
          <span>
            Costo conocido {money(live.cost.knownCost, tenant.currency)},
            pero falta el costo de{' '}
            {live.cost.missingCost.join(', ') || 'un ingrediente'}:
            el costo total queda <strong>sin costo</strong> hasta que
            registres su compra. No se inventa.
          </span>
        ) : (
          <span>
            Costo de receta{' '}
            <strong>{money(live.comparable, tenant.currency)}</strong>
            {' '}sobre precio {money(price, tenant.currency)}
            {margin.costPct !== null
              && <> · costo {margin.costPct}% del precio</>}
            {margin.margin !== null
              && <> · margen {money(margin.margin, tenant.currency)}
                {margin.marginPct !== null && ` (${margin.marginPct}%)`}</>}
          </span>
        )}
        {target.kind === 'base' && product.variants.some((v) => v.active)
          && live.cost.totalCost !== null && (
          <span className="field-help">
            {' '}Por opción: {product.variants.filter((v) => v.active)
              .map((v) => {
                const f = (db.variantRecipeFactors ?? []).find((x) =>
                  x.tenantId === tenant.id && x.variantId === v.id)
                  ?.factor ?? 1;
                const c = Math.round(live.cost.totalCost! * f * 100) / 100;
                const m = marginFor(v.price, c);
                return `${v.name}: costo ${money(c, tenant.currency)}`
                  + (m.costPct !== null ? ` (${m.costPct}%)` : '');
              }).join(' · ')} (sin contar ingredientes propios de la opción).
          </span>
        )}
      </div>
      <p className="field-help">
        Conversión sencilla: 1 kg = 1000 g, 1 L = 1000 ml, 1 cucharada =
        15 ml y 1 porción = 1 pieza del insumo. Si faltan existencias al
        vender, no se bloquea por defecto: se descuenta lo que haya y el
        faltante queda registrado en Inventario (puedes cambiarlo a
        bloquear ahí mismo).
      </p>
      <button type="button" className="primary" onClick={save}>
        Guardar receta
      </button>
    </fieldset>
  );
}
