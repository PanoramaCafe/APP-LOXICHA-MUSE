// Lógica pura del módulo Menú/Catálogo: variantes (precio final ↔ delta),
// «desde $X», exportar/importar CSV con vista previa. Sin React ni red:
// lo prueban tests/menuCatalogo.test.ts y lo usan el panel y la demo.
//
// Reglas del producto:
// - La UI captura y muestra el PRECIO FINAL de cada variante (ej. Alitas
//   7 piezas $125). En Supabase se guarda price_delta = precio final −
//   precio base; el precio cobrado siempre se recalcula en la base.
// - Un producto con variantes activas se vende/pide eligiendo variante.
// - Importar NUNCA borra productos ni variantes ausentes del archivo:
//   crea y actualiza por categoría+nombre (sin importar mayúsculas ni
//   acentos). Las filas con error se reportan y no se importan; las
//   válidas se importan en una sola operación (RPC atómica en real).

import type { Category, DB, Product, ProductExtra, ProductVariant } from '../../domain/types';
import { round2, uid } from '../../domain/types';
import {
  activeChoiceGroups, requiredChoicesFromPrice,
} from '../../domain/choiceGroups';

export { activeChoiceGroups };

export const activeVariants = (p: Product): ProductVariant[] =>
  p.variants.filter((v) => v.active)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es'));

/** Precio final de una variante a partir del delta guardado en BD. */
export const variantFinalPrice = (basePrice: number, priceDelta: number): number =>
  round2(basePrice + priceDelta);

/** Delta a guardar en BD a partir del precio final capturado en la UI. */
export const variantPriceDelta = (basePrice: number, finalPrice: number): number =>
  round2(finalPrice - basePrice);

/**
 * Precio «desde» para listados: con variantes disponibles, el menor precio
 * final entre ellas; sin variantes (o ninguna disponible), el precio base.
 */
export function fromPrice(
  p: Pick<Product, 'price' | 'variants' | 'choiceGroups'>,
): number {
  const groups = activeChoiceGroups(p);
  const available = p.variants.filter((v) => v.active && v.available);
  if (available.length === 0) {
    return round2(p.price + requiredChoicesFromPrice(groups, null));
  }
  return Math.min(...available.map(
    (v) => round2(v.price + requiredChoicesFromPrice(groups, v.id))));
}

export const hasVariants = (p: Pick<Product, 'variants'>): boolean =>
  p.variants.some((v) => v.active);

export const activeExtras = (p: Product): ProductExtra[] =>
  (p.extras ?? []).filter((e) => e.active)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es'));

export const hasExtras = (p: Pick<Product, 'extras'>): boolean =>
  (p.extras ?? []).some((e) => e.active);

export const hasChoiceGroups = (
  p: Pick<Product, 'choiceGroups'>,
): boolean => (p.choiceGroups ?? []).some((g) => g.active);

/** Comparación de nombres insensible a mayúsculas, acentos y espacios. */
export const normalizeName = (name: string): string =>
  name.trim().toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');

// ---------------------------------------------------------------- CSV ----
export const CSV_COLUMNS = [
  'categoria', 'producto', 'descripcion', 'precio', 'disponible',
  'variante', 'precio_variante', 'disponible_variante',
  'extra', 'precio_extra', 'disponible_extra',
  // Grupos de elección (migración 013): una fila por opción de elección.
  // limite_por_variante: «5 piezas=1;7 piezas=2» (máximo según variante).
  'eleccion', 'etiqueta_cocina', 'eleccion_requerida', 'eleccion_min',
  'eleccion_max', 'opcion_eleccion', 'precio_opcion_eleccion',
  'disponible_opcion_eleccion', 'limite_por_variante',
] as const;

const csvEscape = (value: string): string =>
  /[",\n\r;]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

const fmtPrice = (n: number): string =>
  Number.isInteger(n) ? String(n) : n.toFixed(2);

/**
 * Exporta el catálogo: una fila por opción (variante) y una por extra;
 * producto sin opciones ni extras, una fila con ambas vacías. Solo
 * productos activos (lo desactivado no viaja). El CSV anterior (8
 * columnas) sigue importando: las columnas de extra son opcionales.
 */
export function exportCatalogCsv(
  categories: Category[], products: Product[],
): string {
  const catName = new Map(categories.map((c) => [c.id, c.name]));
  const lines = [CSV_COLUMNS.join(',')];
  const sorted = products.filter((p) => p.active).sort((a, b) =>
    (catName.get(a.categoryId) ?? '').localeCompare(catName.get(b.categoryId) ?? '', 'es')
    || a.name.localeCompare(b.name, 'es'));
  for (const p of sorted) {
    const base = [
      catName.get(p.categoryId) ?? 'Sin categoría', p.name, p.description,
      fmtPrice(p.price), p.available ? 'si' : 'no',
    ];
    const variants = activeVariants(p);
    const extras = activeExtras(p);
    const choiceGroups = activeChoiceGroups(p);
    const emptyChoice = ['', '', '', '', '', '', '', '', ''];
    if (variants.length === 0 && extras.length === 0
        && choiceGroups.length === 0) {
      lines.push([...base, '', '', '', '', '', '', ...emptyChoice]
        .map(csvEscape).join(','));
    }
    for (const v of variants) {
      lines.push([...base, v.name, fmtPrice(v.price),
        v.available ? 'si' : 'no', '', '', '', ...emptyChoice]
        .map(csvEscape).join(','));
    }
    for (const e of extras) {
      lines.push([...base, '', '', '', e.name, fmtPrice(e.price),
        e.available ? 'si' : 'no', ...emptyChoice].map(csvEscape).join(','));
    }
    for (const g of choiceGroups) {
      const variantName = new Map(variants.map((v) => [v.id, v.name]));
      const limits = Object.entries(g.variantMax ?? {})
        .filter(([variantId]) => variantName.has(variantId))
        .map(([variantId, max]) => `${variantName.get(variantId)}=${max}`)
        .join(';');
      for (const o of g.options) {
        lines.push([...base, '', '', '', '', '', '',
          g.name, g.kitchenLabel ?? '', g.required ? 'si' : 'no',
          String(g.minSelections), String(g.maxSelections),
          o.name, fmtPrice(o.price), o.available ? 'si' : 'no', limits,
        ].map(csvEscape).join(','));
      }
    }
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Plantilla descargable con ejemplos de comida (editables/borrables). */
export const CSV_TEMPLATE = [
  CSV_COLUMNS.join(','),
  'Hamburguesas,Hamburguesas,Elige tu hamburguesa,100,si,Clásica,105,si,,,',
  'Hamburguesas,Hamburguesas,Elige tu hamburguesa,100,si,Hawaiana,115,si,,,',
  'Hamburguesas,Hamburguesas,Elige tu hamburguesa,100,si,,,,queso extra,15,si',
  'Hamburguesas,Hamburguesas,Elige tu hamburguesa,100,si,,,,aros de cebolla,15,si',
  'Tortas,Tortas,Del fogón,40,si,jamón,40,si,,,',
  'Tortas,Tortas,Del fogón,40,si,quesillo,50,si,,,',
  'Tortas,Tortas,Del fogón,40,si,tasajo con quesillo,55,si,,,',
  'Tortas,Tortas,Del fogón,40,si,,,,chorizo extra,15,si',
  'Tortas,Tortas,Del fogón,40,si,,,,queso extra,10,si',
  'Bebidas,Café americano,,35,si,,,,,,',
  // Grupos de elección: alitas (salsa según tamaño) y malteadas (sabor).
  'Alitas,Alitas,Con papitas,100,si,5 piezas,100,si,,,,,,,,,,,',
  'Alitas,Alitas,Con papitas,100,si,7 piezas,125,si,,,,,,,,,,,',
  'Alitas,Alitas,Con papitas,100,si,10 piezas,175,si,,,,,,,,,,,',
  'Alitas,Alitas,Con papitas,100,si,,,,,,,Elige tu salsa,Salsas,si,1,2,BBQ miel,0,si,"5 piezas=1;7 piezas=2;10 piezas=2"',
  'Alitas,Alitas,Con papitas,100,si,,,,,,,Elige tu salsa,Salsas,si,1,2,Buffalo clásica,0,si,"5 piezas=1;7 piezas=2;10 piezas=2"',
  'Malteadas,Malteadas,Elaboradas con helado,40,si,,,,,,,Elige tu sabor,,si,1,1,fresa,0,si,',
  'Malteadas,Malteadas,Elaboradas con helado,40,si,,,,,,,Elige tu sabor,,si,1,1,vainilla,0,si,',
  'Malteadas,Malteadas,Elaboradas con helado,40,si,,,,,,,Elige tu sabor,,si,1,1,Gansito,15,si,',
  '',
].join('\r\n');

/** Parser CSV: comillas, comas/saltos dentro de comillas, CRLF, BOM, ; o , */
export function parseCsvRows(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const firstLine = clean.split(/\r\n|\n|\r/, 1)[0] ?? '';
  const delimiter = firstLine.includes(';') && !firstLine.includes(',')
    ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') { field += '"'; i += 1; } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"' && field === '') {
      inQuotes = true;
    } else if (ch === delimiter) {
      row.push(field); field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += ch;
  }
  if (field !== '' || row.length > 0) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export interface ImportRow {
  line: number; // línea en el archivo (1 = encabezado)
  category: string; product: string; description: string;
  price: number; available: boolean;
  variant: string; variantPrice: number | null; variantAvailable: boolean;
  extra: string; extraPrice: number | null; extraAvailable: boolean;
  /** Grupo de elección de la fila (vacío = fila sin elección). */
  choiceGroup: string; kitchenLabel: string;
  choiceRequired: boolean; choiceMin: number; choiceMax: number;
  choiceOption: string; choiceOptionPrice: number | null;
  choiceOptionAvailable: boolean;
  variantLimits: { variantName: string; max: number }[];
}
export interface ImportError { line: number; message: string }
export interface ParsedImport { rows: ImportRow[]; errors: ImportError[] }

const parsePrice = (raw: string): number | null => {
  const clean = raw.trim().replace(/^\$/, '').replace(/\s/g, '');
  if (!clean) return null;
  // Acepta 125, 125.50 y 125,50 (cuando el separador del archivo es ;).
  const normalized = /^\d+,\d{1,2}$/.test(clean)
    ? clean.replace(',', '.') : clean.replace(/,/g, '');
  const n = Number(normalized);
  return Number.isFinite(n) && n >= 0 ? round2(n) : null;
};

const parseAvailable = (raw: string): boolean | null => {
  const v = normalizeName(raw);
  if (v === '' || v === 'si' || v === 'sí' || v === 'true' || v === '1') return true;
  if (v === 'no' || v === 'false' || v === '0') return false;
  return null;
};

/** Lee y valida el CSV; errores por fila en español, sin guardar nada. */
export function parseImportCsv(text: string): ParsedImport {
  const table = parseCsvRows(text);
  const errors: ImportError[] = [];
  const rows: ImportRow[] = [];
  if (table.length === 0) {
    return { rows, errors: [{ line: 1, message: 'El archivo está vacío.' }] };
  }
  const header = table[0].map((h) => normalizeName(h).replace(/\s+/g, '_'));
  const idx = (col: string) => header.indexOf(col);
  if (idx('producto') < 0 || idx('precio') < 0) {
    return {
      rows,
      errors: [{
        line: 1,
        message: 'Faltan columnas obligatorias. El encabezado debe incluir '
          + 'al menos: categoria, producto, descripcion, precio, disponible, '
          + 'variante, precio_variante, disponible_variante (y opcionalmente '
          + 'extra, precio_extra, disponible_extra y las columnas eleccion…). '
          + 'Descarga la plantilla.',
      }],
    };
  }
  const cell = (r: string[], col: string): string => {
    const i = idx(col);
    return i >= 0 ? (r[i] ?? '').trim() : '';
  };
  const seen = new Set<string>();
  const productData = new Map<string, string>();
  const choiceGroupData = new Map<string, string>();
  table.slice(1).forEach((r, i) => {
    const line = i + 2;
    const product = cell(r, 'producto');
    const category = cell(r, 'categoria') || 'Sin categoría';
    const variant = cell(r, 'variante');
    const extra = cell(r, 'extra');
    const choiceGroup = cell(r, 'eleccion');
    const choiceOption = cell(r, 'opcion_eleccion');
    if (!product) {
      errors.push({ line, message: 'El nombre del producto está vacío.' });
      return;
    }
    if (product.length > 160 || category.length > 120 || variant.length > 120
        || extra.length > 120 || choiceGroup.length > 120
        || choiceOption.length > 120
        || cell(r, 'etiqueta_cocina').length > 60) {
      errors.push({ line, message: 'Un nombre es demasiado largo (producto máx. 160, categoría, variante, extra y elección máx. 120, etiqueta de cocina máx. 60 caracteres).' });
      return;
    }
    const price = parsePrice(cell(r, 'precio'));
    if (price === null) {
      errors.push({ line, message: `Precio inválido para «${product}»: escribe un número como 105 o 105.50.` });
      return;
    }
    const available = parseAvailable(cell(r, 'disponible'));
    if (available === null) {
      errors.push({ line, message: `Disponible inválido para «${product}»: escribe si o no.` });
      return;
    }
    let variantPrice: number | null = null;
    let variantAvailable = true;
    if (variant) {
      variantPrice = parsePrice(cell(r, 'precio_variante'));
      if (variantPrice === null) {
        errors.push({ line, message: `Precio de variante inválido para «${product} · ${variant}»: escribe su precio final, ej. 125.` });
        return;
      }
      const va = parseAvailable(cell(r, 'disponible_variante'));
      if (va === null) {
        errors.push({ line, message: `Disponible de variante inválido para «${product} · ${variant}»: escribe si o no.` });
        return;
      }
      variantAvailable = va;
    } else if (cell(r, 'precio_variante')) {
      errors.push({ line, message: `«${product}» trae precio_variante sin nombre de variante.` });
      return;
    }
    let extraPrice: number | null = null;
    let extraAvailable = true;
    if (extra) {
      extraPrice = parsePrice(cell(r, 'precio_extra'));
      if (extraPrice === null) {
        errors.push({ line, message: `Precio de extra inválido para «${product} + ${extra}»: escribe su precio adicional, ej. 15.` });
        return;
      }
      const ea = parseAvailable(cell(r, 'disponible_extra'));
      if (ea === null) {
        errors.push({ line, message: `Disponible de extra inválido para «${product} + ${extra}»: escribe si o no.` });
        return;
      }
      extraAvailable = ea;
    } else if (cell(r, 'precio_extra')) {
      errors.push({ line, message: `«${product}» trae precio_extra sin nombre de extra.` });
      return;
    }
    let choiceRequired = false;
    let choiceMin = 0;
    let choiceMax = 1;
    let choiceOptionPrice: number | null = null;
    let choiceOptionAvailable = true;
    const variantLimits: { variantName: string; max: number }[] = [];
    if (choiceGroup || choiceOption) {
      if (!choiceGroup || !choiceOption) {
        errors.push({ line, message: `«${product}»: la elección necesita grupo (eleccion) y opción (opcion_eleccion), ej. «Elige tu salsa» / «BBQ miel».` });
        return;
      }
      if (variant || extra) {
        errors.push({ line, message: `«${product}»: una fila de elección no lleva variante ni extra; déjalos en filas aparte.` });
        return;
      }
      const required = parseAvailable(cell(r, 'eleccion_requerida'));
      const minRaw = cell(r, 'eleccion_min');
      const maxRaw = cell(r, 'eleccion_max');
      choiceMin = minRaw === '' ? (required ? 1 : 0) : Number(minRaw);
      choiceMax = maxRaw === '' ? Math.max(choiceMin, 1) : Number(maxRaw);
      if (required === null || !Number.isInteger(choiceMin)
          || !Number.isInteger(choiceMax) || choiceMin < 0
          || choiceMax < 1 || choiceMax > 20 || choiceMin > choiceMax) {
        errors.push({ line, message: `«${product} · ${choiceGroup}»: revisa eleccion_requerida (si/no), eleccion_min y eleccion_max (enteros, mínimo ≤ máximo ≤ 20).` });
        return;
      }
      choiceRequired = choiceMin > 0;
      if (required !== choiceRequired) {
        errors.push({ line, message: `«${product} · ${choiceGroup}»: si es requerida el mínimo debe ser al menos 1; si es opcional, el mínimo es 0.` });
        return;
      }
      choiceOptionPrice = parsePrice(cell(r, 'precio_opcion_eleccion') || '0');
      if (choiceOptionPrice === null) {
        errors.push({ line, message: `Precio de opción de elección inválido para «${product} · ${choiceOption}»: escribe su precio adicional, 0 si va incluido.` });
        return;
      }
      const oa = parseAvailable(cell(r, 'disponible_opcion_eleccion'));
      if (oa === null) {
        errors.push({ line, message: `Disponible de opción de elección inválido para «${product} · ${choiceOption}»: escribe si o no.` });
        return;
      }
      choiceOptionAvailable = oa;
      const limitsRaw = cell(r, 'limite_por_variante');
      if (limitsRaw) {
        for (const part of limitsRaw.split(';').map((x) => x.trim()).filter(Boolean)) {
          const match = /^(.+)=(\d+)$/.exec(part);
          if (!match || Number(match[2]) > 20
              || Number(match[2]) < choiceMin) {
            errors.push({ line, message: `«${product} · ${choiceGroup}»: limite_por_variante debe verse como «5 piezas=1;7 piezas=2» y no puede ser menor que el mínimo.` });
            return;
          }
          variantLimits.push({
            variantName: match[1].trim(), max: Number(match[2]),
          });
        }
      }
    } else if (cell(r, 'precio_opcion_eleccion')
        || cell(r, 'limite_por_variante')) {
      errors.push({ line, message: `«${product}» trae datos de elección sin grupo ni opción.` });
      return;
    }
    const key = `${normalizeName(category)}|${normalizeName(product)}|${normalizeName(variant)}|${normalizeName(extra)}|${normalizeName(choiceGroup)}|${normalizeName(choiceOption)}`;
    if (seen.has(key)) {
      errors.push({ line, message: `Duplicado en el archivo: «${product}${variant ? ` · ${variant}` : ''}${extra ? ` + ${extra}` : ''}${choiceOption ? ` · ${choiceGroup}: ${choiceOption}` : ''}» ya aparece antes.` });
      return;
    }
    seen.add(key);
    // Las filas de variantes repiten los datos del producto: deben coincidir.
    const pKey = `${normalizeName(category)}|${normalizeName(product)}`;
    const fingerprint = `${price}|${available}|${cell(r, 'descripcion')}`;
    if (productData.has(pKey) && productData.get(pKey) !== fingerprint) {
      errors.push({ line, message: `«${product}» aparece con precio, descripción o disponibilidad distintos en otra fila; déjalos iguales en todas sus filas.` });
      return;
    }
    productData.set(pKey, fingerprint);
    if (choiceGroup) {
      const gKey = `${pKey}|${normalizeName(choiceGroup)}`;
      const gFingerprint = [
        cell(r, 'etiqueta_cocina'), choiceRequired, choiceMin, choiceMax,
        variantLimits.map((l) => `${normalizeName(l.variantName)}=${l.max}`)
          .sort().join(';'),
      ].join('|');
      if (choiceGroupData.has(gKey)
          && choiceGroupData.get(gKey) !== gFingerprint) {
        errors.push({ line, message: `«${product} · ${choiceGroup}» aparece con reglas distintas en otra fila; déjalas iguales en todas sus filas.` });
        return;
      }
      choiceGroupData.set(gKey, gFingerprint);
    }
    rows.push({
      line, category, product, description: cell(r, 'descripcion'),
      price, available, variant, variantPrice, variantAvailable,
      extra, extraPrice, extraAvailable,
      choiceGroup, kitchenLabel: cell(r, 'etiqueta_cocina'),
      choiceRequired, choiceMin, choiceMax, choiceOption,
      choiceOptionPrice, choiceOptionAvailable, variantLimits,
    });
  });
  return { rows, errors };
}

// ------------------------------------------------------- plan de import ----
export interface ImportPlanProduct {
  category: string; categoryId: string | null; // null = crear categoría
  product: string; productId: string | null; // null = crear producto
  description: string; price: number; available: boolean;
  variants: {
    name: string; variantId: string | null; price: number; available: boolean;
  }[];
  extras: {
    name: string; extraId: string | null; price: number; available: boolean;
  }[];
  choiceGroups: {
    name: string; groupId: string | null; kitchenLabel: string;
    required: boolean; min: number; max: number;
    options: {
      name: string; optionId: string | null; price: number;
      available: boolean;
    }[];
    variantLimits: { variantName: string; max: number }[];
  }[];
}
export interface ImportSummary {
  newProducts: number; updatedProducts: number;
  newVariants: number; updatedVariants: number; newCategories: number;
  newExtras: number; updatedExtras: number;
  newChoiceGroups: number; updatedChoiceGroups: number;
  newChoiceOptions: number; updatedChoiceOptions: number;
  validRows: number; errorRows: number;
}
export interface ImportPlan { products: ImportPlanProduct[]; summary: ImportSummary }

/**
 * Cruza las filas válidas con el catálogo actual (por categoría+producto,
 * insensible a acentos/mayúsculas) y resume qué se creará/actualizará.
 * Nada ausente del archivo se borra ni se desactiva.
 */
export function planImport(
  parsed: ParsedImport, categories: Category[], products: Product[],
): ImportPlan {
  // Si ya hubiera categorías duplicadas por acentos/mayúsculas, se
  // prefiere la activa y con foto; el servidor hace el mismo casado.
  const catByName = new Map<string, Category>();
  for (const category of categories) {
    const key = normalizeName(category.name);
    const current = catByName.get(key);
    const score = (c: Category) => (c.active ? 2 : 0) + (c.imageUrl ? 1 : 0);
    if (!current || score(category) > score(current)) {
      catByName.set(key, category);
    }
  }
  const categoryNameById = new Map(
    categories.map((c) => [c.id, normalizeName(c.name)]));
  const completeness = (p: Product): number =>
    p.variants.filter((v) => v.active).length * 1000
    + (p.extras ?? []).filter((e) => e.active).length * 100
    + (p.choiceGroups ?? []).filter((g) => g.active).length * 10
    + (p.choiceGroups ?? []).reduce(
      (total, g) => total + g.options.filter((o) => o.active).length, 0)
    + (p.imageUrl ? 5 : 0) + (p.featured ? 3 : 0)
    + (p.active ? 1 : 0);
  const byKey = new Map<string, ImportPlanProduct>();
  const summary: ImportSummary = {
    newProducts: 0, updatedProducts: 0, newVariants: 0,
    updatedVariants: 0, newCategories: 0, newExtras: 0, updatedExtras: 0,
    newChoiceGroups: 0, updatedChoiceGroups: 0,
    newChoiceOptions: 0, updatedChoiceOptions: 0,
    validRows: parsed.rows.length, errorRows: parsed.errors.length,
  };
  const newCategoryNames = new Set<string>();
  for (const row of parsed.rows) {
    const key = `${normalizeName(row.category)}|${normalizeName(row.product)}`;
    let entry = byKey.get(key);
    if (!entry) {
      const category = catByName.get(normalizeName(row.category));
      if (!category) newCategoryNames.add(normalizeName(row.category));
      // También casa con un producto desactivado: importar lo reactiva
      // (RPC/demo) en vez de crear un duplicado. Si ya hay duplicados,
      // se actualiza el más completo, igual que en el servidor.
      const existing = products
        .filter((p) => normalizeName(p.name) === normalizeName(row.product)
          && categoryNameById.get(p.categoryId)
            === normalizeName(row.category))
        .sort((a, b) => completeness(b) - completeness(a))[0];
      entry = {
        category: category?.name ?? row.category,
        categoryId: category?.id ?? null,
        product: existing?.name ?? row.product,
        productId: existing?.id ?? null,
        description: row.description, price: row.price,
        available: row.available, variants: [], extras: [],
        choiceGroups: [],
      };
      byKey.set(key, entry);
      if (existing) summary.updatedProducts += 1;
      else summary.newProducts += 1;
    }
    if (row.variant) {
      const existingProduct = entry.productId
        ? products.find((p) => p.id === entry.productId) : undefined;
      const existingVariant = existingProduct?.variants.find((v) => v.active
        && normalizeName(v.name) === normalizeName(row.variant));
      entry.variants.push({
        name: existingVariant?.name ?? row.variant,
        variantId: existingVariant?.id ?? null,
        price: row.variantPrice ?? row.price,
        available: row.variantAvailable,
      });
      if (existingVariant) summary.updatedVariants += 1;
      else summary.newVariants += 1;
    }
    if (row.extra) {
      const existingProduct = entry.productId
        ? products.find((p) => p.id === entry.productId) : undefined;
      const existingExtra = existingProduct?.extras?.find((e) => e.active
        && normalizeName(e.name) === normalizeName(row.extra));
      entry.extras.push({
        name: existingExtra?.name ?? row.extra,
        extraId: existingExtra?.id ?? null,
        price: row.extraPrice ?? 0,
        available: row.extraAvailable,
      });
      if (existingExtra) summary.updatedExtras += 1;
      else summary.newExtras += 1;
    }
    if (row.choiceGroup) {
      const existingProduct = entry.productId
        ? products.find((p) => p.id === entry.productId) : undefined;
      let group = entry.choiceGroups.find(
        (g) => normalizeName(g.name) === normalizeName(row.choiceGroup));
      if (!group) {
        const existingGroup = (existingProduct?.choiceGroups ?? []).find(
          (g) => g.active
            && normalizeName(g.name) === normalizeName(row.choiceGroup));
        group = {
          name: existingGroup?.name ?? row.choiceGroup,
          groupId: existingGroup?.id ?? null,
          kitchenLabel: row.kitchenLabel,
          required: row.choiceRequired,
          min: row.choiceMin, max: row.choiceMax,
          options: [], variantLimits: row.variantLimits,
        };
        entry.choiceGroups.push(group);
        if (existingGroup) summary.updatedChoiceGroups += 1;
        else summary.newChoiceGroups += 1;
      }
      const existingGroup = group.groupId
        ? (existingProduct?.choiceGroups ?? [])
          .find((g) => g.id === group.groupId) : undefined;
      const existingOption = existingGroup?.options.find((o) => o.active
        && normalizeName(o.name) === normalizeName(row.choiceOption));
      group.options.push({
        name: existingOption?.name ?? row.choiceOption,
        optionId: existingOption?.id ?? null,
        price: row.choiceOptionPrice ?? 0,
        available: row.choiceOptionAvailable,
      });
      if (existingOption) summary.updatedChoiceOptions += 1;
      else summary.newChoiceOptions += 1;
    }
  }
  summary.newCategories = newCategoryNames.size;
  return { products: [...byKey.values()], summary };
}

export const importSummaryText = (s: ImportSummary): string =>
  `Se crearán ${s.newProducts} productos/grupos, ${s.newVariants} opciones, `
  + `${s.newExtras} extras, ${s.newChoiceGroups} grupos de elección `
  + `(${s.newChoiceOptions} elecciones) y ${s.newCategories} categorías; `
  + `se actualizarán ${s.updatedProducts} productos, `
  + `${s.updatedVariants} opciones, ${s.updatedExtras} extras y `
  + `${s.updatedChoiceGroups} grupos de elección `
  + `(${s.updatedChoiceOptions} elecciones). Nada se borra.`;


/**
 * Aplica el plan en la demo local (la real usa la RPC import_catalog).
 * Actualiza nombre/descripción/precio/disponibilidad y variantes; conserva
 * costo, existencias, SKU y foto de lo existente. Nunca borra nada.
 */
export function applyImportPlanDemo(db: DB, tenantId: string, plan: ImportPlan): void {
  for (const entry of plan.products) {
    let categoryId = entry.categoryId;
    if (!categoryId) {
      // Reutilizar la categoría creada en este mismo plan (plantilla/CSV
      // con varios productos por categoría nueva): no duplicarla.
      const existing = db.categories.find((c) => c.tenantId === tenantId
        && normalizeName(c.name) === normalizeName(entry.category));
      if (existing) {
        existing.active = true;
        categoryId = existing.id;
      } else {
        const created: Category = {
          id: uid(), tenantId, name: entry.category, active: true,
        };
        db.categories.push(created);
        categoryId = created.id;
      }
    }
    let product = entry.productId
      ? db.products.find((p) => p.id === entry.productId) : undefined;
    if (!product) {
      // Sin id también casa por categoría+nombre normalizados.
      const categoryNames = new Map(db.categories
        .filter((c) => c.tenantId === tenantId)
        .map((c) => [c.id, normalizeName(c.name)]));
      product = db.products.find((p) => p.tenantId === tenantId
        && normalizeName(p.name) === normalizeName(entry.product)
        && categoryNames.get(p.categoryId)
          === normalizeName(entry.category));
    }
    if (!product) {
      product = {
        id: uid(), tenantId, categoryId, name: entry.product,
        description: entry.description, kind: 'producto', sku: '',
        price: entry.price, cost: 0, stock: 0, minStock: 0, unit: 'pieza',
        available: entry.available, active: true, variants: [], extras: [],
        choiceGroups: [],
      };
      db.products.push(product);
    } else {
      product.name = entry.product;
      product.description = entry.description;
      product.price = entry.price;
      product.available = entry.available;
      product.categoryId = categoryId;
      product.active = true;
    }
    const target: Product = product;
    if (!target.extras) target.extras = [];
    entry.extras.forEach((x, i) => {
      const existing = (x.extraId
        ? target.extras.find((e) => e.id === x.extraId) : undefined)
        ?? target.extras.find(
          (e) => normalizeName(e.name) === normalizeName(x.name));
      if (existing) {
        existing.name = x.name; existing.price = x.price;
        existing.available = x.available; existing.active = true;
        existing.sortOrder = i;
      } else {
        target.extras.push({
          id: uid(), tenantId, productId: target.id, name: x.name,
          price: x.price, available: x.available, active: true, sortOrder: i,
        });
      }
    });
    entry.variants.forEach((v, i) => {
      const existing = (v.variantId
        ? target.variants.find((x) => x.id === v.variantId) : undefined)
        ?? target.variants.find(
          (x) => normalizeName(x.name) === normalizeName(v.name));
      if (existing) {
        existing.name = v.name; existing.price = v.price;
        existing.available = v.available; existing.active = true;
        existing.sortOrder = i;
      } else {
        target.variants.push({
          id: uid(), tenantId, productId: target.id, name: v.name,
          price: v.price, available: v.available, active: true, sortOrder: i,
        });
      }
    });
    if (!target.choiceGroups) target.choiceGroups = [];
    entry.choiceGroups.forEach((g, gi) => {
      let group = (g.groupId
        ? target.choiceGroups!.find((x) => x.id === g.groupId) : undefined)
        ?? target.choiceGroups!.find(
          (x) => normalizeName(x.name) === normalizeName(g.name));
      if (!group) {
        group = {
          id: uid(), tenantId, productId: target.id, name: g.name,
          kitchenLabel: g.kitchenLabel, required: g.required,
          minSelections: g.min, maxSelections: g.max,
          variantMax: {}, options: [], active: true, sortOrder: gi,
        };
        target.choiceGroups!.push(group);
      } else {
        group.name = g.name; group.kitchenLabel = g.kitchenLabel;
        group.required = g.required; group.minSelections = g.min;
        group.maxSelections = g.max; group.active = true;
        group.sortOrder = gi;
      }
      const targetGroup = group;
      g.options.forEach((o, oi) => {
        const existing = (o.optionId
          ? targetGroup.options.find((x) => x.id === o.optionId)
          : undefined)
          ?? targetGroup.options.find(
            (x) => normalizeName(x.name) === normalizeName(o.name));
        if (existing) {
          existing.name = o.name; existing.price = o.price;
          existing.available = o.available; existing.active = true;
          existing.sortOrder = oi;
        } else {
          targetGroup.options.push({
            id: uid(), tenantId, productId: target.id,
            groupId: targetGroup.id, name: o.name, price: o.price,
            available: o.available, active: true, sortOrder: oi,
          });
        }
      });
      targetGroup.variantMax = {};
      for (const limit of g.variantLimits) {
        const variant = target.variants.find((v) => v.active
          && normalizeName(v.name) === normalizeName(limit.variantName));
        if (variant) targetGroup.variantMax[variant.id] = limit.max;
      }
    });
  }
}
