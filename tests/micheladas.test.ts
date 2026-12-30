// Micheladas Panorama Café (30-dic-2026): dos grupos obligatorios con
// precio (cerveza + sabor), Base michelada con sabor incluido, Cervezas
// sola con variantes, patrón reutilizable «Bebida con base + sabor»,
// filas compactas del panel y script SQL idempotente. Precios/sabores
// reales del menú agrupado; nada inventado.
import { describe, expect, it } from 'vitest';
import {
  buildChoicesPayload, choiceSnapshot, choiceSnapshotLabel,
  choicesPrice, requiredChoicesFromPrice, validateChoiceSelections,
} from '../src/domain/choiceGroups';
import type { Product, ProductChoiceGroup } from '../src/domain/types';
import { orderLineLabel } from '../src/domain/orderFlow';
import {
  parseImportCsv, planImport,
} from '../src/modules/productos/catalogo';
import {
  CHOICE_PATTERNS, productHasPrice,
} from '../src/modules/productos/arranque';
import { moneyShort } from '../src/shared/panel';
import panoramaAgrupadoCsv
  from '../docs/menus/panorama-cafe-2026-agrupado.csv?raw';
import micheladasSql
  from '../docs/menus/panorama-cafe-micheladas.sql?raw';
import pedidosPanel
  from '../src/modules/pedidos/PedidosPanel.tsx?raw';
import posPanel from '../src/modules/ventas/PosPanel.tsx?raw';
import { readFileSync } from 'node:fs';
const panelStyles = readFileSync(
  new URL('../src/presentation/styles.css', import.meta.url), 'utf8');

const CERVEZAS: [string, number][] = [
  ['Corona', 30], ['Victoria', 30], ['Modelo Negra', 40],
  ['Modelo Clara', 40], ['Pacífico', 35], ['Ultra', 35],
];
const SABORES = [
  'clásica', 'tamarindo', 'tamarindo chamoy', 'mango', 'mango chamoy',
  'piña', 'piña chamoy', 'frutos rojos', 'manzana verde', 'maracuyá',
];

const opt = (
  id: string, productId: string, groupId: string, name: string,
  price: number, sortOrder: number,
) => ({
  id, tenantId: 's1', productId, groupId, name, price,
  available: true, active: true, sortOrder,
});

const grupoCerveza: ProductChoiceGroup = {
  id: 'g-cerveza', tenantId: 's1', productId: 'p-michelada',
  name: 'Elige tu cerveza', kitchenLabel: 'Cerveza', required: true,
  minSelections: 1, maxSelections: 1, variantMax: {},
  options: CERVEZAS.map(([name, price], i) =>
    opt(`o-c-${i}`, 'p-michelada', 'g-cerveza', name, price, i)),
  active: true, sortOrder: 0,
};
const grupoSabor = (productId: string, price: number): ProductChoiceGroup => ({
  id: `g-sabor-${productId}`, tenantId: 's1', productId,
  name: 'Elige tu sabor', kitchenLabel: 'Sabor', required: true,
  minSelections: 1, maxSelections: 1, variantMax: {},
  options: SABORES.map((name, i) =>
    opt(`o-s-${productId}-${i}`, productId, `g-sabor-${productId}`,
      name, price, i)),
  active: true, sortOrder: 1,
});
const MICHELADA_GROUPS = [grupoCerveza, grupoSabor('p-michelada', 20)];

describe('Michelada: cerveza obligatoria + sabor obligatorio', () => {
  it('total = cerveza + $20 (desde $50, Modelo $60) y payload solo ids', () => {
    const coronaMango = [
      { groupId: 'g-cerveza', optionIds: ['o-c-0'] },
      { groupId: 'g-sabor-p-michelada', optionIds: ['o-s-p-michelada-4'] },
    ];
    expect(choicesPrice(MICHELADA_GROUPS, coronaMango)).toBe(50);
    expect(requiredChoicesFromPrice(MICHELADA_GROUPS, null)).toBe(50);
    const modelo = [
      { groupId: 'g-cerveza', optionIds: ['o-c-2'] },
      { groupId: 'g-sabor-p-michelada', optionIds: ['o-s-p-michelada-0'] },
    ];
    expect(choicesPrice(MICHELADA_GROUPS, modelo)).toBe(60);
    expect(JSON.stringify(buildChoicesPayload(coronaMango)))
      .not.toContain('price');
  });

  it('sin cerveza o sin sabor no se puede pedir; cocina ve ambas', () => {
    expect(validateChoiceSelections(
      'Michelada', MICHELADA_GROUPS, null, [])).toHaveLength(2);
    expect(validateChoiceSelections('Michelada', MICHELADA_GROUPS, null, [
      { groupId: 'g-cerveza', optionIds: ['o-c-0'] },
    ])[0]).toContain('sabor');
    const snapshot = choiceSnapshot(MICHELADA_GROUPS, [
      { groupId: 'g-cerveza', optionIds: ['o-c-0'] },
      { groupId: 'g-sabor-p-michelada', optionIds: ['o-s-p-michelada-4'] },
    ]);
    expect(choiceSnapshotLabel(snapshot))
      .toBe('Cerveza: Corona · Sabor: mango chamoy');
    expect(orderLineLabel({ name: 'Michelada', choices: snapshot }))
      .toBe('Michelada · Cerveza: Corona · Sabor: mango chamoy');
  });

  it('Base michelada $20 con sabor incluido ($0) y precio real en $0', () => {
    const baseGroups = [grupoSabor('p-base', 0)];
    expect(requiredChoicesFromPrice(baseGroups, null)).toBe(0);
    expect(choicesPrice(baseGroups, [
      { groupId: 'g-sabor-p-base', optionIds: ['o-s-p-base-1'] },
    ])).toBe(0);
    const michelada: Product = {
      id: 'p-michelada', tenantId: 's1', categoryId: 'c1',
      name: 'Michelada', description: '', kind: 'producto', sku: '',
      price: 0, cost: 0, stock: 0, minStock: 0, unit: 'pieza',
      available: true, active: true, variants: [], extras: [],
      choiceGroups: MICHELADA_GROUPS,
    };
    // Precio base $0 pero elecciones obligatorias con precio: la
    // checklist no debe marcarla «sin precio».
    expect(productHasPrice(michelada)).toBe(true);
    expect(productHasPrice({ ...michelada, choiceGroups: [] })).toBe(false);
  });
});

describe('CSV agrupado: Michelada, Base y Cervezas reales', () => {
  const plan = planImport(parseImportCsv(panoramaAgrupadoCsv), [], []);

  it('Michelada $0 con 2 grupos obligatorios y precios reales', () => {
    const michelada = plan.products.find((p) => p.product === 'Michelada');
    expect(michelada?.price).toBe(0);
    expect(michelada?.variants).toEqual([]);
    expect(michelada?.choiceGroups.map((g) => g.name))
      .toEqual(['Elige tu cerveza', 'Elige tu sabor']);
    const [cerveza, sabor] = michelada!.choiceGroups;
    expect(cerveza.required && cerveza.min === 1 && cerveza.max === 1)
      .toBe(true);
    expect(cerveza.options.map((o) => [o.name, o.price])).toEqual(CERVEZAS);
    expect(sabor.options.map((o) => o.name)).toEqual(SABORES);
    expect(sabor.options.every((o) => o.price === 20)).toBe(true);
  });

  it('Base michelada $20 sabor incluido; Cervezas variantes como hoy', () => {
    const base = plan.products.find((p) => p.product === 'Base michelada');
    expect(base?.price).toBe(20);
    expect(base?.choiceGroups).toHaveLength(1);
    expect(base?.choiceGroups[0].options.map((o) => o.name)).toEqual(SABORES);
    expect(base?.choiceGroups[0].options.every((o) => o.price === 0))
      .toBe(true);
    const cervezas = plan.products.find((p) => p.product === 'Cervezas');
    expect(cervezas?.variants.map((v) => [v.name, v.price])).toEqual(CERVEZAS);
    expect(cervezas?.choiceGroups).toEqual([]);
  });
});

describe('patrón reutilizable y filas compactas', () => {
  it('«Bebida con base + sabor» trae 2 grupos obligatorios con precio', () => {
    const pattern = CHOICE_PATTERNS.find((p) => p.id === 'bebida-base-sabor');
    expect(pattern?.label).toContain('base + sabor');
    expect(pattern?.groups).toHaveLength(2);
    expect(pattern?.groups?.every((g) => g.required && g.min === 1))
      .toBe(true);
    expect(pattern?.groups?.[0].options.map((o) => o.price))
      .toContain(30);
    expect(pattern?.groups?.[1].options.every((o) => o.price === 20))
      .toBe(true);
    expect(pattern?.help).toContain('$0');
  });

  it('precio corto sin partir texto y botones cortos en Pedidos/POS', () => {
    expect(moneyShort(100)).toBe('$100');
    expect(moneyShort(105.5)).toBe('$105.50');
    expect(pedidosPanel).not.toContain('Marcar no disponible');
    expect(pedidosPanel).toContain('+ Agregar');
    expect(pedidosPanel).toContain('Editar menú');
    expect(pedidosPanel).toContain("ctx.onNavigate?.('productos')");
    expect(pedidosPanel).toContain("ctx.canDo('productos.editar')");
    expect(posPanel).toContain('Editar menú');
    expect(panelStyles).toContain('.menu-row-actions');
    expect(panelStyles).toContain('white-space: nowrap');
    expect(panelStyles).toContain('min-height: var(--toque)');
  });

  it('script SQL: solo Panorama, idempotente, sin borrar historial', () => {
    expect(micheladasSql).toContain("'panorama-cafe'");
    expect(micheladasSql).toContain('on conflict (product_id, name)');
    expect(micheladasSql).toContain('on conflict (group_id, name)');
    expect(micheladasSql).not.toMatch(/\bdelete\s+from\b/i);
    expect(micheladasSql).not.toMatch(/\bdrop\s+table\b/i);
    for (const [name] of CERVEZAS) expect(micheladasSql).toContain(name);
    for (const sabor of SABORES) expect(micheladasSql).toContain(sabor);
  });
});
