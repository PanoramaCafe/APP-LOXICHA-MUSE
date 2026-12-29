// Bloque D — espejo demo de recetas (etiquetado). En real mandan los
// triggers/RPC de la migración 018; aquí las mismas reglas sobre la DB
// local: descuento trazable al vender en POS y al entregar el pedido,
// faltante registrado sin existencias negativas silenciosas, reversa al
// cancelar y política «avisar» (defecto) o «bloquear» por tienda.
import type {
  DB, RecipeIngredient, RecipeUnit, SaleItem,
} from '../domain/types';
import { nowISO, uid } from '../domain/types';
import {
  convertQuantity, normalizeUnit, productUnitCost,
} from '../domain/recetas';
import { audit } from './services';

export interface RecipeSaveInput {
  tenantId: string; productId: string;
  variantId?: string; extraId?: string; choiceOptionId?: string;
  /** Factor de la receta base (solo cuando el destino es una variante). */
  factor?: number;
  ingredients: {
    ingredientProductId: string; quantity: number; unit: RecipeUnit;
  }[];
}

/**
 * Guarda (reemplaza) la receta de un destino: base, una variante, un
 * extra o una opción de elección. Lista vacía = quitar la receta de ese
 * destino. Valida pertenencia, cantidades y conversión de unidad.
 */
export function saveRecipeDemo(
  db: DB, input: RecipeSaveInput, userId: string,
): void {
  const product = db.products.find(
    (p) => p.id === input.productId && p.tenantId === input.tenantId);
  if (!product) throw new Error('Producto no encontrado en este establecimiento.');
  const targets = [input.variantId, input.extraId, input.choiceOptionId]
    .filter(Boolean);
  if (targets.length > 1) {
    throw new Error('La receta es del producto, de una opción, de un extra o de una elección, no de varios a la vez.');
  }
  if (input.variantId
      && !product.variants.some((v) => v.id === input.variantId)) {
    throw new Error('La opción elegida no pertenece a este producto.');
  }
  if (input.extraId
      && !(product.extras ?? []).some((e) => e.id === input.extraId)) {
    throw new Error('El extra elegido no pertenece a este producto.');
  }
  if (input.choiceOptionId
      && !(product.choiceGroups ?? []).some((g) =>
        g.options.some((o) => o.id === input.choiceOptionId))) {
    throw new Error('La elección elegida no pertenece a este producto.');
  }
  if (input.factor !== undefined
      && (!Number.isFinite(input.factor) || input.factor <= 0
        || input.factor > 100)) {
    throw new Error('El factor debe ser mayor que cero (ej. 1, 1.4 o 2).');
  }
  const seen = new Set<string>();
  for (const row of input.ingredients) {
    if (row.ingredientProductId === input.productId) {
      throw new Error('Un producto no puede ser ingrediente de sí mismo.');
    }
    if (seen.has(row.ingredientProductId)) {
      throw new Error('Hay un ingrediente repetido; junta sus cantidades en un solo renglón.');
    }
    seen.add(row.ingredientProductId);
    const ingredient = db.products.find(
      (p) => p.id === row.ingredientProductId
        && p.tenantId === input.tenantId && p.active);
    if (!ingredient) {
      throw new Error('Un ingrediente no pertenece a este establecimiento.');
    }
    if (!Number.isFinite(row.quantity) || row.quantity <= 0) {
      throw new Error(`Escribe cuánto lleva de ${ingredient.name} (mayor que cero).`);
    }
    const stockUnit = normalizeUnit(ingredient.unit);
    if (!stockUnit
        || convertQuantity(row.quantity, row.unit, stockUnit) === null) {
      throw new Error(
        `La unidad de ${ingredient.name} es «${ingredient.unit}» y no se `
        + 'puede convertir desde la unidad elegida. Elige una unidad de '
        + 'la misma familia (g/kg, ml/L/cucharada o pieza/porción).');
    }
  }
  db.recipeIngredients = (db.recipeIngredients ?? []).filter((r) =>
    !(r.tenantId === input.tenantId && r.productId === input.productId
      && (r.variantId ?? undefined) === (input.variantId ?? undefined)
      && (r.extraId ?? undefined) === (input.extraId ?? undefined)
      && (r.choiceOptionId ?? undefined)
        === (input.choiceOptionId ?? undefined)));
  input.ingredients.forEach((row, i) => {
    db.recipeIngredients!.push({
      id: uid(), tenantId: input.tenantId, productId: input.productId,
      variantId: input.variantId, extraId: input.extraId,
      choiceOptionId: input.choiceOptionId,
      ingredientProductId: row.ingredientProductId,
      quantity: row.quantity, unit: row.unit, sortOrder: i,
    });
  });
  if (input.variantId && input.factor !== undefined) {
    db.variantRecipeFactors = (db.variantRecipeFactors ?? []).filter((f) =>
      !(f.tenantId === input.tenantId && f.variantId === input.variantId));
    if (input.factor !== 1) {
      db.variantRecipeFactors.push({
        id: uid(), tenantId: input.tenantId, productId: input.productId,
        variantId: input.variantId, factor: input.factor,
      });
    }
  }
  audit(db, input.tenantId, userId, 'receta.guardar',
    `${product.name}: ${input.ingredients.length} ingrediente(s) (demo)`);
}

interface PlannedConsumption {
  row: RecipeIngredient;
  source: 'base' | 'variante' | 'extra' | 'eleccion';
  sourceId?: string; sourceName: string;
  needed: number; stockUnit: string;
}

function planLine(
  db: DB, tenantId: string, item: SaleItem,
): PlannedConsumption[] {
  const product = db.products.find(
    (p) => p.id === item.productId && p.tenantId === tenantId);
  if (!product) return [];
  const factor = item.variantId
    ? ((db.variantRecipeFactors ?? []).find((f) =>
      f.tenantId === tenantId && f.productId === product.id
      && f.variantId === item.variantId)?.factor ?? 1)
    : 1;
  const extraIds = (item.extras ?? []).map((e) => e.id ?? '').filter(Boolean);
  const choiceIds = (item.choices ?? [])
    .flatMap((c) => c.options.map((o) => o.id ?? '')).filter(Boolean);
  const planned: PlannedConsumption[] = [];
  for (const row of db.recipeIngredients ?? []) {
    if (row.tenantId !== tenantId || row.productId !== product.id) continue;
    let source: PlannedConsumption['source'] | null = null;
    let sourceId: string | undefined;
    let sourceName = product.name;
    let multiplier = 1;
    if (!row.variantId && !row.extraId && !row.choiceOptionId) {
      source = 'base'; multiplier = factor;
    } else if (row.variantId && row.variantId === item.variantId) {
      source = 'variante'; sourceId = row.variantId;
      sourceName = `${product.name} · ${item.variantName ?? 'opción'}`;
    } else if (row.extraId && extraIds.includes(row.extraId)) {
      source = 'extra'; sourceId = row.extraId;
      sourceName = (product.extras ?? [])
        .find((e) => e.id === row.extraId)?.name ?? 'Extra';
    } else if (row.choiceOptionId && choiceIds.includes(row.choiceOptionId)) {
      source = 'eleccion'; sourceId = row.choiceOptionId;
      sourceName = (product.choiceGroups ?? [])
        .flatMap((g) => g.options)
        .find((o) => o.id === row.choiceOptionId)?.name ?? 'Elección';
    }
    if (!source) continue;
    const ingredient = db.products.find(
      (p) => p.id === row.ingredientProductId && p.tenantId === tenantId);
    if (!ingredient) continue;
    const stockUnit = normalizeUnit(ingredient.unit);
    const converted = stockUnit
      ? convertQuantity(row.quantity * multiplier * item.quantity,
        row.unit, stockUnit)
      : null;
    planned.push({
      row, source, sourceId, sourceName,
      needed: converted ?? 0, stockUnit: ingredient.unit,
    });
  }
  return planned;
}

/**
 * Descuenta ingredientes de unas líneas ya vendidas/entregadas.
 * Idempotente por operación: si ya hay consumos registrados de esa
 * operación no descuenta dos veces. Con política «bloquear» y faltante,
 * lanza antes de tocar nada (la venta/entrega se detiene completa).
 * Devuelve los faltantes registrados para avisar en pantalla.
 */
export function consumeRecipeIngredients(
  db: DB, input: {
    tenantId: string; branchId: string; operationId: string;
    folio: string; items: SaleItem[]; userId: string;
  },
): { name: string; shortfall: number; unit: string }[] {
  db.recipeConsumptions ??= [];
  if (db.recipeConsumptions.some((c) =>
    c.operationId === input.operationId && c.status === 'registrado')) {
    return [];
  }
  const tenant = db.tenants.find((t) => t.id === input.tenantId);
  const planned = input.items.flatMap((item) => planLine(db, input.tenantId, item)
    .map((p) => ({ ...p, item })));
  if (planned.length === 0) return [];
  // Faltante agregado por ingrediente (varias líneas comparten insumo).
  const neededByIngredient = new Map<string, number>();
  for (const p of planned) {
    neededByIngredient.set(p.row.ingredientProductId,
      (neededByIngredient.get(p.row.ingredientProductId) ?? 0) + p.needed);
  }
  const shortages: { name: string; shortfall: number; unit: string }[] = [];
  for (const [ingredientId, needed] of neededByIngredient) {
    const ingredient = db.products.find((p) => p.id === ingredientId)!;
    if (needed > ingredient.stock) {
      shortages.push({
        name: ingredient.name,
        shortfall: Math.round((needed - ingredient.stock) * 1e6) / 1e6,
        unit: ingredient.unit,
      });
    }
  }
  if (shortages.length > 0 && tenant?.recipeStockPolicy === 'bloquear') {
    throw new Error(
      'Faltan insumos y tu negocio está configurado para no vender sin '
      + 'existencias: ' + shortages.map((s) =>
        `${s.name} (faltan ${s.shortfall} ${s.unit})`).join('; ')
      + '. Registra la compra o ajusta el inventario.');
  }
  for (const p of planned) {
    const ingredient = db.products.find(
      (x) => x.id === p.row.ingredientProductId)!;
    const deducted = Math.min(ingredient.stock, p.needed);
    const shortfall = Math.round((p.needed - deducted) * 1e6) / 1e6;
    const consumptionId = uid();
    db.recipeConsumptions.unshift({
      id: consumptionId, tenantId: input.tenantId,
      branchId: input.branchId, operationId: input.operationId,
      productId: p.item.productId,
      ingredientProductId: ingredient.id,
      source: p.source, sourceId: p.sourceId, sourceName: p.sourceName,
      needed: p.needed, deducted, shortfall, unit: p.stockUnit,
      unitCost: productUnitCost(db, input.tenantId, ingredient.id)
        ?? undefined,
      status: 'registrado', createdAt: nowISO(),
    });
    if (deducted > 0) {
      ingredient.stock = Math.round((ingredient.stock - deducted) * 1e6) / 1e6;
      db.movements.unshift({
        id: uid(), tenantId: input.tenantId, productId: ingredient.id,
        type: 'receta', quantity: -deducted, stockAfter: ingredient.stock,
        reason: `Receta de ${p.sourceName} · ${input.folio}`
          + (shortfall > 0
            ? ` (faltaron ${shortfall} ${p.stockUnit}, quedó registrado)`
            : ''),
        userId: input.userId, createdAt: nowISO(),
        branchId: input.branchId, operationId: input.operationId,
        consumptionId,
      });
    }
  }
  if (shortages.length > 0) {
    audit(db, input.tenantId, input.userId, 'receta.faltante',
      `${input.folio}: ` + shortages.map((s) =>
        `${s.name} faltaron ${s.shortfall} ${s.unit}`).join('; '));
  }
  return shortages;
}

/** Revierte los consumos registrados de una operación (cancelación). */
export function reverseRecipeConsumption(
  db: DB, input: {
    tenantId: string; operationId: string; folio: string; userId: string;
  },
): void {
  for (const consumption of db.recipeConsumptions ?? []) {
    if (consumption.operationId !== input.operationId
        || consumption.tenantId !== input.tenantId
        || consumption.status !== 'registrado') continue;
    const ingredient = db.products.find(
      (p) => p.id === consumption.ingredientProductId
        && p.tenantId === input.tenantId);
    if (ingredient && consumption.deducted > 0) {
      ingredient.stock = Math.round(
        (ingredient.stock + consumption.deducted) * 1e6) / 1e6;
      db.movements.unshift({
        id: uid(), tenantId: input.tenantId, productId: ingredient.id,
        type: 'reversa_receta', quantity: consumption.deducted,
        stockAfter: ingredient.stock,
        reason: `Reversa por cancelación · ${input.folio}`,
        userId: input.userId, createdAt: nowISO(),
        branchId: consumption.branchId, operationId: input.operationId,
        consumptionId: consumption.id,
      });
    }
    consumption.status = 'revertido';
    consumption.reversedAt = nowISO();
  }
}
