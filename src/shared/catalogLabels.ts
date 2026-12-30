// Etiquetas del catálogo según giro (capacidades y valores por giro:
// src/domain/sectorProfile.ts, fuente única). Aquí solo se decide si la tienda
// habla de «Menú» (comida) o de «Catálogo» (otros giros). Lo usan el
// registro del panel, el módulo productos y el marketplace; ningún otro
// archivo debe dispersar condicionales de giro para esto.

/** Sectores de comida (claves normalizadas, sin acentos). */
export const FOOD_SECTORS: ReadonlySet<string> = new Set([
  'cafeteria', 'restaurante', 'comida', 'bar',
]);

/** Normaliza el sector guardado: minúsculas, sin acentos, guiones→espacio. */
export const normalizeSector = (sector: string): string =>
  sector.trim().toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[\s-]+/g, '_');

export const isFoodSector = (sector: string): boolean =>
  FOOD_SECTORS.has(normalizeSector(sector));

/** Mapa giro→etiqueta del módulo de productos. */
export const CATALOG_LABELS = { comida: 'Menú', otros: 'Catálogo' } as const;

export const catalogLabel = (sector: string): string =>
  isFoodSector(sector) ? CATALOG_LABELS.comida : CATALOG_LABELS.otros;

/** Cómo se nombra un artículo del catálogo según giro. */
export const catalogItemLabel = (sector: string): string =>
  isFoodSector(sector) ? 'platillo o bebida' : 'producto o servicio';
