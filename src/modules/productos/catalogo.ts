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
export function fromPrice(p: Pick<Product, 'price' | 'variants'>): number {
  const available = p.variants.filter((v) => v.active && v.available);
  if (available.length === 0) return p.price;
  return Math.min(...available.map((v) => v.price));
}

export const hasVariants = (p: Pick<Product, 'variants'>): boolean =>
  p.variants.some((v) => v.active);

export const activeExtras = (p: Product): ProductExtra[] =>
  (p.extras ?? []).filter((e) => e.active)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es'));

export const hasExtras = (p: Pick<Product, 'extras'>): boolean =>
  (p.extras ?? []).some((e) => e.active);

/** Comparación de nombres insensible a mayúsculas, acentos y espacios. */
export const normalizeName = (name: string): string =>
  name.trim().toLowerCase().normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');

// ---------------------------------------------------------------- CSV ----
export const CSV_COLUMNS = [
  'categoria', 'producto', 'descripcion', 'precio', 'disponible',
  'variante', 'precio_variante', 'disponible_variante',
  'extra', 'precio_extra', 'disponible_extra',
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
    if (variants.length === 0 && extras.length === 0) {
      lines.push([...base, '', '', '', '', '', ''].map(csvEscape).join(','));
    }
    for (const v of variants) {
      lines.push([...base, v.name, fmtPrice(v.price),
        v.available ? 'si' : 'no', '', '', ''].map(csvEscape).join(','));
    }
    for (const e of extras) {
      lines.push([...base, '', '', '', e.name, fmtPrice(e.price),
        e.available ? 'si' : 'no'].map(csvEscape).join(','));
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
  'Alitas,Alitas,Con la salsa de tu preferencia,100,si,5 piezas,100,si,,,',
  'Alitas,Alitas,Con la salsa de tu preferencia,100,si,7 piezas,125,si,,,',
  'Alitas,Alitas,Con la salsa de tu preferencia,100,si,10 piezas,175,no,,,',
  'Bebidas,Café americano,,35,si,,,,,,',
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
          + 'extra, precio_extra, disponible_extra). Descarga la plantilla.',
      }],
    };
  }
  const cell = (r: string[], col: string): string => {
    const i = idx(col);
    return i >= 0 ? (r[i] ?? '').trim() : '';
  };
  const seen = new Set<string>();
  const productData = new Map<string, string>();
  table.slice(1).forEach((r, i) => {
    const line = i + 2;
    const product = cell(r, 'producto');
    const category = cell(r, 'categoria') || 'Sin categoría';
    const variant = cell(r, 'variante');
    const extra = cell(r, 'extra');
    if (!product) {
      errors.push({ line, message: 'El nombre del producto está vacío.' });
      return;
    }
    if (product.length > 160 || category.length > 120 || variant.length > 120
        || extra.length > 120) {
      errors.push({ line, message: 'Un nombre es demasiado largo (producto máx. 160, categoría, variante y extra máx. 120 caracteres).' });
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
    const key = `${normalizeName(category)}|${normalizeName(product)}|${normalizeName(variant)}|${normalizeName(extra)}`;
    if (seen.has(key)) {
      errors.push({ line, message: `Duplicado en el archivo: «${product}${variant ? ` · ${variant}` : ''}${extra ? ` + ${extra}` : ''}» ya aparece antes.` });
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
    rows.push({
      line, category, product, description: cell(r, 'descripcion'),
      price, available, variant, variantPrice, variantAvailable,
      extra, extraPrice, extraAvailable,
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
}
export interface ImportSummary {
  newProducts: number; updatedProducts: number;
  newVariants: number; updatedVariants: number; newCategories: number;
  newExtras: number; updatedExtras: number;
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
  const catByName = new Map(categories.filter((c) => c.active)
    .map((c) => [normalizeName(c.name), c]));
  const byKey = new Map<string, ImportPlanProduct>();
  const summary: ImportSummary = {
    newProducts: 0, updatedProducts: 0, newVariants: 0,
    updatedVariants: 0, newCategories: 0, newExtras: 0, updatedExtras: 0,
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
      // (RPC/demo) en vez de crear un duplicado.
      const existing = category
        ? products.find((p) => p.categoryId === category.id
            && normalizeName(p.name) === normalizeName(row.product))
        : undefined;
      entry = {
        category: category?.name ?? row.category,
        categoryId: category?.id ?? null,
        product: existing?.name ?? row.product,
        productId: existing?.id ?? null,
        description: row.description, price: row.price,
        available: row.available, variants: [], extras: [],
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
  }
  summary.newCategories = newCategoryNames.size;
  return { products: [...byKey.values()], summary };
}

export const importSummaryText = (s: ImportSummary): string =>
  `Se crearán ${s.newProducts} productos/grupos, ${s.newVariants} opciones, `
  + `${s.newExtras} extras y ${s.newCategories} categorías; se actualizarán `
  + `${s.updatedProducts} productos, ${s.updatedVariants} opciones y `
  + `${s.updatedExtras} extras. Nada se borra.`;


/**
 * Aplica el plan en la demo local (la real usa la RPC import_catalog).
 * Actualiza nombre/descripción/precio/disponibilidad y variantes; conserva
 * costo, existencias, SKU y foto de lo existente. Nunca borra nada.
 */
export function applyImportPlanDemo(db: DB, tenantId: string, plan: ImportPlan): void {
  for (const entry of plan.products) {
    let categoryId = entry.categoryId;
    if (!categoryId) {
      const created: Category = {
        id: uid(), tenantId, name: entry.category, active: true,
      };
      db.categories.push(created);
      categoryId = created.id;
    }
    let product = entry.productId
      ? db.products.find((p) => p.id === entry.productId) : undefined;
    if (!product) {
      product = {
        id: uid(), tenantId, categoryId, name: entry.product,
        description: entry.description, kind: 'producto', sku: '',
        price: entry.price, cost: 0, stock: 0, minStock: 0, unit: 'pieza',
        available: entry.available, active: true, variants: [], extras: [],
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
      const existing = x.extraId
        ? target.extras.find((e) => e.id === x.extraId) : undefined;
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
      const existing = v.variantId
        ? target.variants.find((x) => x.id === v.variantId) : undefined;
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
  }
}
