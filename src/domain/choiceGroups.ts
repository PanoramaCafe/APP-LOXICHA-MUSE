// Grupos de elección del cliente (docs/GRUPOS_ELECCION.md): lógica pura
// compartida por tienda pública, POS, pedido interno, editor del panel y
// demo. Sin React ni red; el servidor (migración 013) revalida lo mismo.
//
// Ejemplos: Alitas «Elige tu salsa» requerido, máximo 1 con 5 piezas y 2
// con 7/10 piezas (variantMax); Malteadas «Elige tu sabor» requerido,
// elegir 1, precio adicional $0 (Gansito/Ferrero +$15 según menú real).
import type {
  ChoiceSelection, ChoiceSnapshot, ProductChoiceGroup,
  ProductChoiceOption,
} from './types';
import { round2 } from './types';

export const MAX_CHOICE_GROUPS = 10;
export const MAX_CHOICE_OPTIONS = 50;
export const MAX_SELECTIONS = 20;

const bySort = <T extends { sortOrder: number; name: string }>(a: T, b: T) =>
  a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'es');

/** Grupos activos de un producto, ordenados, con opciones activas. */
export function activeChoiceGroups(
  product: { choiceGroups?: ProductChoiceGroup[] },
): ProductChoiceGroup[] {
  return (product.choiceGroups ?? [])
    .filter((g) => g.active)
    .sort(bySort)
    .map((g) => ({
      ...g,
      options: g.options.filter((o) => o.active).sort(bySort),
    }));
}

export const hasChoiceGroups = (
  product: { choiceGroups?: ProductChoiceGroup[] },
): boolean => (product.choiceGroups ?? []).some((g) => g.active);

/** Máximo de elecciones según la variante elegida (regla alitas). */
export function effectiveMaxSelections(
  group: ProductChoiceGroup, variantId?: string | null,
): number {
  const byVariant = variantId ? group.variantMax?.[variantId] : undefined;
  return Number.isInteger(byVariant)
    ? Math.max(0, byVariant as number)
    : group.maxSelections;
}

export const effectiveMinSelections = (
  group: ProductChoiceGroup, variantId?: string | null,
): number => Math.min(
  group.minSelections, effectiveMaxSelections(group, variantId));

/** Sustantivo para la instrucción: etiqueta de cocina o nombre sin «Elige tu». */
export function choiceNoun(group: ProductChoiceGroup): string {
  const label = (group.kitchenLabel ?? '').trim();
  if (label) return label.toLocaleLowerCase('es-MX');
  const stripped = group.name.trim()
    .replace(/^elige\s+(tu|tus|el|la|los|las|un|una)\s+/i, '')
    .replace(/^elige\s+/i, '');
  return (stripped || group.name).toLocaleLowerCase('es-MX');
}

const singular = (noun: string): string => {
  if (/ores$/.test(noun)) return noun.slice(0, -2); // sabores → sabor
  if (/s$/.test(noun) && noun.length > 2) return noun.slice(0, -1);
  return noun;
};
const plural = (noun: string): string => {
  const one = singular(noun);
  if (one === noun && !/s$/.test(noun)) {
    return /[aeiouáéíóú]$/.test(noun) ? `${noun}s` : `${noun}es`;
  }
  return noun;
};

/**
 * Instrucción clara con contador: «Elige 1 salsa (0 de 1)»,
 * «Elige hasta 2 salsas (1 de 2)», «Elige hasta 2 bases (opcional)».
 */
export function choiceInstruction(
  group: ProductChoiceGroup, variantId: string | null | undefined,
  selectedCount: number,
): string {
  const min = effectiveMinSelections(group, variantId);
  const max = effectiveMaxSelections(group, variantId);
  const noun = choiceNoun(group);
  const counter = `(${selectedCount} de ${max})`;
  if (max === 0) return `${group.name}: no aplica con esta opción`;
  if (min === max) {
    return `Elige ${max} ${max === 1 ? singular(noun) : plural(noun)} ${counter}`;
  }
  if (min === 0) {
    return `Elige hasta ${max} ${plural(noun)} (opcional) ${counter}`;
  }
  if (min === 1) {
    return `Elige hasta ${max} ${plural(noun)} ${counter}`;
  }
  return `Elige de ${min} a ${max} ${plural(noun)} ${counter}`;
}

/** Selecciones normalizadas: sin grupos repetidos ni ids repetidos. */
export function normalizeSelections(
  selections?: ChoiceSelection[] | null,
): ChoiceSelection[] {
  const byGroup = new Map<string, string[]>();
  for (const selection of selections ?? []) {
    if (!selection || typeof selection.groupId !== 'string'
        || !selection.groupId) continue;
    const ids = byGroup.get(selection.groupId) ?? [];
    for (const id of selection.optionIds ?? []) {
      if (typeof id === 'string' && id && !ids.includes(id)) ids.push(id);
    }
    byGroup.set(selection.groupId, ids);
  }
  return [...byGroup.entries()]
    .map(([groupId, optionIds]) => ({ groupId, optionIds }))
    .sort((a, b) => a.groupId.localeCompare(b.groupId));
}

/** Identidad de elecciones para líneas de carrito (orden no importa). */
export const selectionsKey = (
  selections?: ChoiceSelection[] | null,
): string => normalizeSelections(selections)
  .filter((s) => s.optionIds.length > 0)
  .map((s) => `${s.groupId}:${[...s.optionIds].sort().join(',')}`)
  .join(';');

export const selectedOptionIds = (
  selections: ChoiceSelection[] | undefined, groupId: string,
): string[] => normalizeSelections(selections)
  .find((s) => s.groupId === groupId)?.optionIds ?? [];

/**
 * Marca/desmarca una opción sin pasar del máximo de la variante.
 * Con máximo 1, tocar otra opción la cambia (como radio, más rápido);
 * con máximo mayor y ya lleno, no agrega (la UI avisa y deshabilita).
 */
export function toggleChoiceOption(
  group: ProductChoiceGroup, variantId: string | null | undefined,
  selectedIds: string[], optionId: string,
): string[] {
  if (selectedIds.includes(optionId)) {
    return selectedIds.filter((id) => id !== optionId);
  }
  const max = effectiveMaxSelections(group, variantId);
  if (max <= 0) return selectedIds;
  if (max === 1) return [optionId];
  if (selectedIds.length >= max) return selectedIds;
  return [...selectedIds, optionId];
}

/** Aplica un cambio de un grupo sobre el conjunto de selecciones. */
export function setGroupSelection(
  selections: ChoiceSelection[], groupId: string, optionIds: string[],
): ChoiceSelection[] {
  const rest = normalizeSelections(selections)
    .filter((s) => s.groupId !== groupId);
  return optionIds.length > 0
    ? normalizeSelections([...rest, { groupId, optionIds }])
    : rest;
}

/**
 * Al cambiar de variante (7 → 5 piezas) se recortan las elecciones que
 * pasan del nuevo máximo, conservando las primeras que eligió la persona.
 */
export function pruneSelectionsForVariant(
  groups: ProductChoiceGroup[], variantId: string | null | undefined,
  selections: ChoiceSelection[],
): ChoiceSelection[] {
  const normalized = normalizeSelections(selections);
  return groups.flatMap((group) => {
    const ids = selectedOptionIds(normalized, group.id)
      .filter((id) => group.options.some((o) => o.id === id && o.available))
      .slice(0, effectiveMaxSelections(group, variantId));
    return ids.length > 0 ? [{ groupId: group.id, optionIds: ids }] : [];
  });
}

/**
 * Errores en español de las elecciones de una línea ([] = válido).
 * Misma regla que validate_line_choices en la base.
 */
export function validateChoiceSelections(
  productName: string,
  groups: ProductChoiceGroup[],
  variantId: string | null | undefined,
  selections?: ChoiceSelection[] | null,
): string[] {
  const errors: string[] = [];
  const normalized = normalizeSelections(selections);
  for (const selection of normalized) {
    if (!groups.some((g) => g.id === selection.groupId)) {
      errors.push(
        `Una elección de «${productName}» ya no está disponible. Actualiza tu pedido.`);
    }
  }
  for (const group of groups) {
    const ids = selectedOptionIds(normalized, group.id);
    const min = effectiveMinSelections(group, variantId);
    const max = effectiveMaxSelections(group, variantId);
    const unknown = ids.some((id) => {
      const option = group.options.find((o) => o.id === id);
      return !option || !option.available;
    });
    if (unknown) {
      errors.push(
        `Una opción de «${group.name}» en «${productName}» ya no está disponible. Elige otra.`);
      continue;
    }
    if (ids.length < min) {
      errors.push(min === max
        ? `Te falta elegir en «${productName}»: ${choiceInstruction(group, variantId, ids.length).replace(/\s*\(\d+ de \d+\)$/, '')}.`
        : `Te falta elegir en «${productName}»: «${group.name}» pide al menos ${min}.`);
    } else if (ids.length > max) {
      errors.push(
        `En «${productName}», «${group.name}» permite hasta ${max} con la opción elegida.`);
    }
  }
  return errors;
}

/** Precio adicional total de las elecciones (por unidad). */
export function choicesPrice(
  groups: ProductChoiceGroup[], selections?: ChoiceSelection[] | null,
): number {
  const normalized = normalizeSelections(selections);
  let total = 0;
  for (const group of groups) {
    for (const id of selectedOptionIds(normalized, group.id)) {
      const option = group.options.find((o) => o.id === id);
      if (option) total = round2(total + option.price);
    }
  }
  return total;
}

/** Snapshot para cocina/historial, en el orden del menú. */
export function choiceSnapshot(
  groups: ProductChoiceGroup[], selections?: ChoiceSelection[] | null,
): ChoiceSnapshot[] {
  const normalized = normalizeSelections(selections);
  return groups.flatMap((group) => {
    const ids = selectedOptionIds(normalized, group.id);
    const options = group.options
      .filter((o) => ids.includes(o.id))
      .map((o: ProductChoiceOption) => ({
        id: o.id, name: o.name, price: o.price,
      }));
    if (options.length === 0) return [];
    return [{
      groupId: group.id,
      groupName: group.name,
      ...(group.kitchenLabel?.trim()
        ? { label: group.kitchenLabel.trim() } : {}),
      options,
    }];
  });
}

/** «Salsas: BBQ miel, Buffalo clásica» / «Fresa» (sin etiqueta). */
export function choiceSnapshotLabel(
  choices?: ChoiceSnapshot[] | null,
): string {
  return (choices ?? [])
    .filter((c) => c && (c.options ?? []).length > 0)
    .map((c) => {
      const names = c.options.map((o) => o.name).filter(Boolean).join(', ');
      return c.label?.trim() ? `${c.label.trim()}: ${names}` : names;
    })
    .filter(Boolean)
    .join(' · ');
}

/**
 * Costo mínimo obligatorio de elecciones para el precio «desde»: por cada
 * grupo requerido, las opciones disponibles más baratas hasta el mínimo.
 * Sabores incluidos ($0) no mueven el «desde».
 */
export function requiredChoicesFromPrice(
  groups: ProductChoiceGroup[], variantId?: string | null,
): number {
  let total = 0;
  for (const group of groups) {
    const min = effectiveMinSelections(group, variantId);
    if (min <= 0) continue;
    const prices = group.options.filter((o) => o.available)
      .map((o) => o.price).sort((a, b) => a - b).slice(0, min);
    total = round2(total + prices.reduce((a, p) => a + p, 0));
  }
  return total;
}

/** Payload para las RPC: solo ids, nunca precios. */
export const buildChoicesPayload = (
  selections?: ChoiceSelection[] | null,
): { group_id: string; option_ids: string[] }[] =>
  normalizeSelections(selections)
    .filter((s) => s.optionIds.length > 0)
    .map((s) => ({ group_id: s.groupId, option_ids: [...s.optionIds] }));
