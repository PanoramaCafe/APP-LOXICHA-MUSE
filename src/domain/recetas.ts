// Bloque D — recetas e ingredientes: lógica pura (sin React ni red).
// La usan el editor del producto, POS, pedidos/mesas, inventario,
// rentabilidad (domain/finanzas) y las pruebas. Las reglas de escritura
// viven en la migración 018 (real) y application/recetas.ts (demo).
//
// Unidades sencillas y conversión (documentada, sin inventar):
// * Masa: g ↔ kg (1 kg = 1000 g). Volumen: ml ↔ L (1 L = 1000 ml).
// * Cucharada = 15 ml (cucharada sopera); convierte a ml/L.
// * Porción = 1 pieza del insumo (una porción de queso = 1 pieza
//   registrada); convierte a pieza y viceversa.
// * Pieza no convierte a gramos ni mililitros: si el insumo se lleva en
//   kg, la receta se escribe en g/kg. La unidad del insumo (products.unit)
//   manda: la cantidad de receta se convierte a esa unidad para costear
//   (costo de compra por unidad de existencia) y para descontar.
// * Si no hay conversión posible, el costo se marca «sin costo» y el
//   guardado se rechaza en español; nunca se inventa una equivalencia.
import type {
  DB, Product, RecipeIngredient, RecipeUnit, SaleItem,
} from './types';
import { round2 } from './types';

export const RECIPE_UNITS: { key: RecipeUnit; label: string }[] = [
  { key: 'pieza', label: 'pieza' },
  { key: 'g', label: 'gramos (g)' },
  { key: 'kg', label: 'kilos (kg)' },
  { key: 'ml', label: 'mililitros (ml)' },
  { key: 'L', label: 'litros (L)' },
  { key: 'cucharada', label: 'cucharada (15 ml)' },
  { key: 'porcion', label: 'porción' },
];

type Family = 'masa' | 'volumen' | 'conteo';
/** Factor a la unidad base de la familia (g, ml, pieza). */
const UNIT_BASE: Record<RecipeUnit, { family: Family; factor: number }> = {
  g: { family: 'masa', factor: 1 },
  kg: { family: 'masa', factor: 1000 },
  ml: { family: 'volumen', factor: 1 },
  L: { family: 'volumen', factor: 1000 },
  cucharada: { family: 'volumen', factor: 15 },
  pieza: { family: 'conteo', factor: 1 },
  porcion: { family: 'conteo', factor: 1 },
};

/** Normaliza la unidad libre del insumo («pza», «gr», «litro»…) a receta. */
export function normalizeUnit(raw: string | null | undefined): RecipeUnit | null {
  const u = (raw ?? '').trim().toLocaleLowerCase('es-MX')
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
  if (['pieza', 'piezas', 'pza', 'pzas', 'pz', 'unidad', 'unidades', 'orden',
    'porcion', 'porciones'].includes(u)) return 'pieza';
  if (['g', 'gr', 'grs', 'gramo', 'gramos'].includes(u)) return 'g';
  if (['kg', 'kgs', 'kilo', 'kilos', 'kilogramo', 'kilogramos'].includes(u)) {
    return 'kg';
  }
  if (['ml', 'mililitro', 'mililitros'].includes(u)) return 'ml';
  if (['l', 'lt', 'lts', 'litro', 'litros'].includes(u)) return 'L';
  if (['cucharada', 'cucharadas', 'cda', 'cdas'].includes(u)) {
    return 'cucharada';
  }
  return null;
}

/**
 * Convierte una cantidad entre unidades de receta. null = no hay
 * conversión honesta entre esas unidades (ej. pieza → gramos).
 */
export function convertQuantity(
  quantity: number, from: RecipeUnit, to: RecipeUnit,
): number | null {
  const a = UNIT_BASE[from];
  const b = UNIT_BASE[to];
  if (!a || !b || a.family !== b.family) return null;
  return Math.round(((quantity * a.factor) / b.factor) * 1e6) / 1e6;
}

/** Unidades ofrecidas en el editor según la unidad de existencia. */
export function unitsForStockUnit(stockUnit: string): RecipeUnit[] {
  const normalized = normalizeUnit(stockUnit);
  if (!normalized) return RECIPE_UNITS.map((u) => u.key);
  const family = UNIT_BASE[normalized].family;
  return RECIPE_UNITS.filter((u) => UNIT_BASE[u.key].family === family)
    .map((u) => u.key);
}

export interface RecipeLineCost {
  ingredient: RecipeIngredient;
  ingredientName: string;
  /** Cantidad ya convertida a la unidad de existencia del ingrediente. */
  stockQuantity: number | null;
  stockUnit: string;
  /** null = sin costo registrado (costo 0 o unidad no convertible). */
  cost: number | null;
}

export interface RecipeCost {
  lines: RecipeLineCost[];
  /** Suma de lo que sí tiene costo; incompleta si falta alguno. */
  knownCost: number;
  /** Ingredientes sin costo (nombres); vacío = costo completo. */
  missingCost: string[];
  /** Costo total solo si está completo; si no, null («sin costo»). */
  totalCost: number | null;
}

const ingredientsOf = (db: DB, tenantId: string): RecipeIngredient[] =>
  (db.recipeIngredients ?? []).filter((r) => r.tenantId === tenantId);

/**
 * Costo unitario vigente de un producto para costear: si tiene receta
 * base/variante completa manda la receta; si no, su costo de compra
 * directo. null = sin costo registrado. `seen` corta ciclos (A usa B,
 * B usa A) y la profundidad: un ciclo se marca sin costo, no se inventa.
 */
export function productUnitCost(
  db: DB, tenantId: string, productId: string,
  variantId?: string, seen: Set<string> = new Set(),
): number | null {
  const product = db.products.find(
    (p) => p.id === productId && p.tenantId === tenantId);
  if (!product) return null;
  const key = `${productId}|${variantId ?? ''}`;
  if (seen.has(key) || seen.size > 8) return null;
  const recipe = recipeCostFor(db, tenantId, productId, {
    variantId, seen: new Set([...seen, key]),
  });
  if (recipe.lines.length > 0) return recipe.totalCost;
  return product.cost > 0 ? product.cost : null;
}

/**
 * Costo de la receta que aplica a una unidad vendida: base × factor de
 * variante + ingredientes de la variante + extras/elecciones elegidos.
 * Sin extraIds/choiceOptionIds solo base(+variante): es el costo que
 * muestra el editor del producto.
 */
export function recipeCostFor(
  db: DB, tenantId: string, productId: string,
  opts: {
    variantId?: string; extraIds?: string[]; choiceOptionIds?: string[];
    seen?: Set<string>;
  } = {},
): RecipeCost {
  const all = ingredientsOf(db, tenantId)
    .filter((r) => r.productId === productId);
  const factor = opts.variantId
    ? ((db.variantRecipeFactors ?? []).find((f) =>
      f.tenantId === tenantId && f.productId === productId
      && f.variantId === opts.variantId)?.factor ?? 1)
    : 1;
  const applicable: { row: RecipeIngredient; multiplier: number }[] = [];
  for (const row of all) {
    if (!row.variantId && !row.extraId && !row.choiceOptionId) {
      applicable.push({ row, multiplier: factor });
    } else if (row.variantId && row.variantId === opts.variantId) {
      applicable.push({ row, multiplier: 1 });
    } else if (row.extraId && (opts.extraIds ?? []).includes(row.extraId)) {
      applicable.push({ row, multiplier: 1 });
    } else if (row.choiceOptionId
        && (opts.choiceOptionIds ?? []).includes(row.choiceOptionId)) {
      applicable.push({ row, multiplier: 1 });
    }
  }
  const lines: RecipeLineCost[] = applicable
    .sort((a, b) => a.row.sortOrder - b.row.sortOrder)
    .map(({ row, multiplier }) => {
      const ingredient = db.products.find(
        (p) => p.id === row.ingredientProductId
          && p.tenantId === tenantId);
      const stockUnit = ingredient?.unit ?? 'pieza';
      const stockNormalized = normalizeUnit(stockUnit);
      const converted = stockNormalized
        ? convertQuantity(row.quantity * multiplier, row.unit,
          stockNormalized)
        : null;
      const unitCost = ingredient
        ? productUnitCost(db, tenantId, ingredient.id, undefined,
          opts.seen ?? new Set())
        : null;
      return {
        ingredient: row,
        ingredientName: ingredient?.name ?? 'Ingrediente',
        stockQuantity: converted,
        stockUnit,
        cost: converted !== null && unitCost !== null
          ? Math.round(converted * unitCost * 10000) / 10000
          : null,
      };
    });
  const missingCost = lines.filter((l) => l.cost === null)
    .map((l) => l.ingredientName);
  const knownCost = round2(lines.reduce((a, l) => a + (l.cost ?? 0), 0));
  return {
    lines, knownCost, missingCost,
    totalCost: lines.length > 0 && missingCost.length === 0
      ? knownCost : null,
  };
}

/** ¿El producto tiene alguna receta (base, variante, extra o elección)? */
export const hasRecipe = (db: DB, tenantId: string, productId: string): boolean =>
  ingredientsOf(db, tenantId).some((r) => r.productId === productId);

/**
 * Costo de una línea vendida (por unidad): receta si existe; si no,
 * costo directo del producto; si falta, null («sin costo registrado»).
 * Los extras/elecciones sin receta no agregan costo (no se inventa).
 */
export function soldLineUnitCost(
  db: DB, tenantId: string, item: SaleItem,
): number | null {
  const product = db.products.find(
    (p) => p.id === item.productId && p.tenantId === tenantId);
  if (!product) return null;
  if (hasRecipe(db, tenantId, product.id)) {
    const extraIds = (item.extras ?? []).map((e) => e.id ?? '')
      .filter(Boolean);
    const choiceOptionIds = (item.choices ?? [])
      .flatMap((c) => c.options.map((o) => o.id ?? '')).filter(Boolean);
    const recipe = recipeCostFor(db, tenantId, product.id, {
      variantId: item.variantId, extraIds, choiceOptionIds,
    });
    const hasBaseLines = recipe.lines.some((l) =>
      !l.ingredient.extraId && !l.ingredient.choiceOptionId);
    if (hasBaseLines) return recipe.totalCost;
    // Solo extras/elecciones con receta: suman sobre el costo directo
    // del producto (sin extra elegido, es el costo directo de siempre).
    if (recipe.lines.length === 0) {
      return product.cost > 0 ? product.cost : null;
    }
    if (recipe.totalCost === null || product.cost <= 0) return null;
    return Math.round((product.cost + recipe.totalCost) * 100) / 100;
  }
  return product.cost > 0 ? product.cost : null;
}

export interface MarginInfo {
  price: number;
  /** null = sin costo completo. */
  cost: number | null;
  margin: number | null;
  /** % del precio que es costo (food cost). */
  costPct: number | null;
  marginPct: number | null;
}

export function marginFor(price: number, cost: number | null): MarginInfo {
  if (cost === null) {
    return { price, cost: null, margin: null, costPct: null, marginPct: null };
  }
  const margin = round2(price - cost);
  return {
    price, cost: round2(cost), margin,
    costPct: price > 0 ? round2((cost / price) * 100) : null,
    marginPct: price > 0 ? round2((margin / price) * 100) : null,
  };
}

export interface IngredientNeed {
  ingredientProductId: string;
  ingredientName: string;
  /** Cantidad necesaria en la unidad de existencia del ingrediente. */
  needed: number;
  stockUnit: string;
  available: number;
  shortfall: number;
}

/**
 * Insumos que consumirían unas líneas (carrito POS o pedido por
 * entregar), agregados por ingrediente, contra existencias actuales.
 * Para el aviso claro antes de vender/entregar; no descuenta nada.
 */
export function ingredientNeeds(
  db: DB, tenantId: string, items: SaleItem[],
): IngredientNeed[] {
  const byIngredient = new Map<string, IngredientNeed>();
  for (const item of items) {
    const extraIds = (item.extras ?? []).map((e) => e.id ?? '')
      .filter(Boolean);
    const choiceOptionIds = (item.choices ?? [])
      .flatMap((c) => c.options.map((o) => o.id ?? '')).filter(Boolean);
    const recipe = recipeCostFor(db, tenantId, item.productId, {
      variantId: item.variantId, extraIds, choiceOptionIds,
    });
    for (const line of recipe.lines) {
      if (line.stockQuantity === null) continue;
      const ingredient = db.products.find(
        (p) => p.id === line.ingredient.ingredientProductId
          && p.tenantId === tenantId);
      const needed = Math.round(
        line.stockQuantity * item.quantity * 1e6) / 1e6;
      const cur = byIngredient.get(line.ingredient.ingredientProductId) ?? {
        ingredientProductId: line.ingredient.ingredientProductId,
        ingredientName: line.ingredientName,
        needed: 0, stockUnit: line.stockUnit,
        available: ingredient?.stock ?? 0, shortfall: 0,
      };
      cur.needed = Math.round((cur.needed + needed) * 1e6) / 1e6;
      cur.shortfall = Math.max(
        0, Math.round((cur.needed - cur.available) * 1e6) / 1e6);
      byIngredient.set(line.ingredient.ingredientProductId, cur);
    }
  }
  return [...byIngredient.values()]
    .sort((a, b) => a.ingredientName.localeCompare(b.ingredientName, 'es'));
}

export const shortfallNeeds = (needs: IngredientNeed[]): IngredientNeed[] =>
  needs.filter((n) => n.shortfall > 0);

/** Texto corto del aviso de faltante (POS/pedidos), en español sencillo. */
export function shortfallText(needs: IngredientNeed[]): string {
  return shortfallNeeds(needs).map((n) =>
    `${n.ingredientName}: hay ${n.available} ${n.stockUnit} y se `
    + `necesitan ${n.needed} ${n.stockUnit}`).join('; ');
}

/** Plantillas rápidas de receta (opcionales, editables, sin cantidades
 * inventadas para un negocio real: solo sugieren ingredientes típicos
 * que el dueño busca en su inventario y ajusta). */
export const RECIPE_TEMPLATES: {
  id: string; label: string; hint: string; ingredientHints: string[];
}[] = [
  {
    id: 'cafe', label: 'Bebida de café',
    hint: 'Busca tu café, leche y azúcar en la lista y pon tus cantidades.',
    ingredientHints: ['café', 'leche', 'azúcar'],
  },
  {
    id: 'alitas', label: 'Alitas por orden',
    hint: 'Receta base para la orden chica y factor por tamaño: 5 piezas = 1, 7 = 1.4, 10 = 2.',
    ingredientHints: ['pollo', 'salsa', 'aceite'],
  },
  {
    id: 'torta', label: 'Torta / sándwich',
    hint: 'Pan, relleno y verdura; los extras llevan su propio ingrediente.',
    ingredientHints: ['pan', 'queso', 'jitomate'],
  },
  {
    id: 'licuado', label: 'Licuado / malteada',
    hint: 'Leche, fruta o helado y azúcar, con tus cantidades.',
    ingredientHints: ['leche', 'fruta', 'azúcar'],
  },
];

/** Productos que pueden ser ingrediente: activos, de la tienda, físicos. */
export function ingredientCandidates(
  db: DB, tenantId: string, productId: string,
): Product[] {
  return db.products
    .filter((p) => p.tenantId === tenantId && p.active
      && p.kind === 'producto' && p.id !== productId)
    .sort((a, b) => Number(b.isSupply ?? false) - Number(a.isSupply ?? false)
      || a.name.localeCompare(b.name, 'es'));
}
