// Arranque de menú desde cero (docs/MENU_DESDE_CERO.md): plantillas por
// giro, patrones de elección reutilizables y checklist de publicación.
// Lógica pura (sin React ni red) probada en tests/menuArranque.test.ts.
//
// Reglas honestas:
// - Las plantillas NO traen precios del negocio: todo nace en $0 y NO
//   disponible, para que nadie venda/pida a $0 por accidente. El dueño
//   pone sus precios, edita nombres o quita lo que no vende, y enciende
//   cada producto cuando esté listo.
// - Aplicar una plantilla nunca pisa un producto existente con el mismo
//   nombre en la misma categoría: se salta y se reporta.
// - Nada se inventa: la checklist solo lee datos reales del negocio.
import type { Category, Product, Tenant } from '../../domain/types';
import {
  activeChoiceGroups, activeExtras, activeVariants, normalizeName,
  type ImportPlan, type ImportPlanProduct,
} from './catalogo';
import { requiredChoicesFromPrice } from '../../domain/choiceGroups';

// ------------------------------------------------------------ patrones ----

/** Grupo de elección listo para insertar en el editor (precios en $0). */
export interface ChoicePattern {
  id: string;
  /** Nombre corto del ejemplo en el editor. */
  label: string;
  /** Explicación en español sencillo de cuándo sirve. */
  help: string;
  groupName: string;
  kitchenLabel: string;
  required: boolean;
  min: number;
  max: number;
  /** Opciones de ejemplo editables (precio adicional 0 = incluido). */
  options: string[];
  /** Pista de límites por variante (ej. salsas según tamaño). */
  variantLimitHint?: string;
  /**
   * Patrón de varios grupos a la vez (ej. bebida con base + sabor): al
   * insertarlo se agregan TODOS estos grupos. Los campos de arriba
   * describen el primer grupo (compatibilidad y resumen).
   */
  groups?: ChoicePatternGroup[];
}

export interface ChoicePatternGroup {
  groupName: string;
  kitchenLabel: string;
  required: boolean;
  min: number;
  max: number;
  /** Opciones de ejemplo editables con su precio adicional. */
  options: { name: string; price: number }[];
}

/**
 * Patrones de elección documentados (pedido de Jordy): salsas según
 * tamaño, salsa para dippear, base de crepas/waffles/hot cakes y sabor
 * al mismo precio. Son ejemplos editables: el dueño cambia nombres,
 * reglas y precios antes de guardar. No cargan datos de ningún negocio.
 */
export const CHOICE_PATTERNS: ChoicePattern[] = [
  {
    id: 'salsas-segun-tamano',
    label: 'Salsas según el tamaño (alitas)',
    help: 'El cliente elige salsa y el máximo cambia según la opción: '
      + 'ej. 5 piezas llevan 1 salsa y 7 o 10 piezas hasta 2. '
      + 'Ajusta el máximo por opción en «Con “5 piezas” puede elegir hasta».',
    groupName: 'Elige tu salsa',
    kitchenLabel: 'Salsas',
    required: true, min: 1, max: 2,
    options: ['BBQ original', 'BBQ miel', 'Buffalo clásica', 'mango habanero'],
    variantLimitHint: 'Pon el máximo de cada tamaño (ej. 5 piezas → 1; 7 y 10 piezas → 2).',
  },
  {
    id: 'salsa-dippear',
    label: 'Salsa para dippear (tenders)',
    help: 'Para tenders, nuggets o papas: el cliente elige 1 salsa para '
      + 'dippear (o las que tú permitas). Sube el máximo si incluyes más.',
    groupName: 'Elige tu salsa para dippear',
    kitchenLabel: 'Salsa',
    required: true, min: 1, max: 1,
    options: ['BBQ', 'ranch', 'queso', 'chipotle'],
  },
  {
    id: 'base-crepa-waffle',
    label: 'Base de crepa / waffle / hot cakes',
    help: 'La base que lleva encima: el cliente elige hasta 2, incluidas '
      + 'en el precio. La fruta o el helado extra van como extras con +$.',
    groupName: 'Elige tu base',
    kitchenLabel: 'Base',
    required: true, min: 1, max: 2,
    options: [
      'lechera', 'Nutella', 'cajeta', 'Hershey’s', 'maple',
      'mermelada', 'Philadelphia',
    ],
  },
  {
    id: 'sabor-mismo-precio',
    label: 'Sabor al mismo precio (helado / malteada)',
    help: 'Un solo precio y el cliente elige 1 sabor incluido. Si un '
      + 'sabor cuesta más, ponle precio adicional solo a ese (ej. +$15).',
    groupName: 'Elige tu sabor',
    kitchenLabel: '',
    required: true, min: 1, max: 1,
    options: ['fresa', 'vainilla', 'chocolate', 'galleta', 'napolitano'],
  },
  {
    id: 'bebida-base-sabor',
    label: 'Bebida con base + sabor (michelada)',
    help: 'Dos elecciones obligatorias: primero la base con su precio '
      + '(ej. la cerveza: Corona $30, Modelo $40) y luego el sabor con '
      + 'su precio adicional (ej. +$20 la base michelada escarchada). '
      + 'Pon el precio del producto en $0: el total es base + sabor y '
      + 'el cliente lo ve «desde» el mínimo. Edita nombres y precios '
      + 'con los de tu negocio antes de guardar.',
    groupName: 'Elige tu cerveza',
    kitchenLabel: 'Cerveza',
    required: true, min: 1, max: 1,
    options: ['Corona', 'Victoria', 'Modelo Negra', 'Modelo Clara'],
    groups: [
      {
        groupName: 'Elige tu cerveza', kitchenLabel: 'Cerveza',
        required: true, min: 1, max: 1,
        options: [
          { name: 'Corona', price: 30 },
          { name: 'Victoria', price: 30 },
          { name: 'Modelo Negra', price: 40 },
          { name: 'Modelo Clara', price: 40 },
        ],
      },
      {
        groupName: 'Elige tu sabor', kitchenLabel: 'Sabor',
        required: true, min: 1, max: 1,
        options: [
          { name: 'clásica', price: 20 },
          { name: 'tamarindo', price: 20 },
          { name: 'mango', price: 20 },
          { name: 'piña', price: 20 },
        ],
      },
    ],
  },
];

// ----------------------------------------------------------- plantillas ----

export interface TemplateChoiceGroup {
  name: string; kitchenLabel: string;
  required: boolean; min: number; max: number;
  options: string[];
  /** Máximo por nombre de variante (ej. { '5 piezas': 1 }). */
  variantLimits?: Record<string, number>;
}

export interface TemplateProduct {
  name: string;
  description: string;
  /** Opciones con precio propio (nombres; precio nace en $0). */
  variants?: string[];
  /** Extras con precio adicional (nombres; precio nace en $0). */
  extras?: string[];
  choiceGroups?: TemplateChoiceGroup[];
}

export interface TemplateCategory {
  name: string;
  products: TemplateProduct[];
}

export interface MenuTemplate {
  id: string;
  label: string;
  description: string;
  /** Giro sugerido (solo orienta; no cambia el giro del negocio). */
  sectorHint: string;
  categories: TemplateCategory[];
}

const salsasAlitas: TemplateChoiceGroup = {
  name: 'Elige tu salsa', kitchenLabel: 'Salsas',
  required: true, min: 1, max: 2,
  options: ['BBQ original', 'BBQ miel', 'Buffalo clásica', 'mango habanero'],
  variantLimits: { '5 piezas': 1, '7 piezas': 2, '10 piezas': 2 },
};
const salsaDippear: TemplateChoiceGroup = {
  name: 'Elige tu salsa para dippear', kitchenLabel: 'Salsa',
  required: true, min: 1, max: 1,
  options: ['BBQ', 'ranch', 'queso', 'chipotle'],
};
const baseDulce: TemplateChoiceGroup = {
  name: 'Elige tu base', kitchenLabel: 'Base',
  required: true, min: 1, max: 2,
  options: ['lechera', 'Nutella', 'cajeta', 'maple', 'mermelada', 'Philadelphia'],
};
const sabor: TemplateChoiceGroup = {
  name: 'Elige tu sabor', kitchenLabel: '',
  required: true, min: 1, max: 1,
  options: ['fresa', 'vainilla', 'chocolate', 'galleta', 'napolitano'],
};

/**
 * Plantillas de arranque por giro. Solo estructura (categorías, grupos,
 * opciones, extras y elecciones de ejemplo): sin precios, porque los
 * precios son de cada negocio. Todo nace en $0 y no disponible.
 */
export const MENU_TEMPLATES: MenuTemplate[] = [
  {
    id: 'cafeteria',
    label: 'Cafetería',
    description: 'Bebidas calientes y frías, antojitos y postres con base a elegir.',
    sectorHint: 'cafeteria',
    categories: [
      {
        name: 'Bebidas calientes',
        products: [
          { name: 'Café americano', description: 'Taza de café de la casa.' },
          { name: 'Capuchino', description: 'Espresso con leche espumada.' },
          { name: 'Chocolate caliente', description: 'Chocolate de mesa con leche.' },
        ],
      },
      {
        name: 'Bebidas frías',
        products: [
          {
            name: 'Malteadas', description: 'Elige tu sabor, mismo precio.',
            choiceGroups: [sabor],
          },
          {
            name: 'Agua fresca', description: 'Sabor del día.',
            variants: ['chica', 'grande'],
          },
        ],
      },
      {
        name: 'Antojitos',
        products: [
          {
            name: 'Tortas', description: 'Elige tu opción y agrega extras.',
            variants: ['jamón', 'quesillo', 'chorizo', 'tasajo con quesillo'],
            extras: ['chorizo extra', 'queso extra'],
          },
          { name: 'Tlayuda', description: 'Preparada al momento.' },
          {
            name: 'Alitas', description: 'Elige tus salsas según el tamaño.',
            variants: ['5 piezas', '7 piezas', '10 piezas'],
            choiceGroups: [salsasAlitas],
          },
          {
            name: 'Tenders', description: 'Con salsa para dippear.',
            choiceGroups: [salsaDippear],
          },
        ],
      },
      {
        name: 'Postres',
        products: [
          {
            name: 'Crepa dulce', description: 'Elige tu base (hasta 2).',
            choiceGroups: [baseDulce],
            extras: ['fruta extra', 'helado extra'],
          },
          {
            name: 'Waffle', description: 'Elige tu base (hasta 2).',
            choiceGroups: [baseDulce],
            extras: ['fruta extra', 'helado extra'],
          },
          {
            name: 'Hot cakes', description: 'Elige tu base (hasta 2).',
            variants: ['1 pieza', '2 piezas'],
            choiceGroups: [baseDulce],
          },
          {
            name: 'Helado', description: 'Elige tu sabor.',
            choiceGroups: [sabor],
            extras: ['topping extra'],
          },
        ],
      },
    ],
  },
  {
    id: 'restaurante',
    label: 'Restaurante',
    description: 'Entradas, platos fuertes, bebidas y postres.',
    sectorHint: 'restaurante',
    categories: [
      {
        name: 'Entradas',
        products: [
          { name: 'Sopa del día', description: 'Pregunta por la de hoy.' },
          { name: 'Ensalada de la casa', description: 'Verduras frescas.' },
        ],
      },
      {
        name: 'Platos fuertes',
        products: [
          {
            name: 'Pollo a la plancha', description: 'Con guarnición.',
            extras: ['guarnición extra', 'tortillas extra'],
          },
          {
            name: 'Carne asada', description: 'Al término que pidas.',
            variants: ['sencilla', 'con quesillo'],
            extras: ['queso extra'],
          },
        ],
      },
      {
        name: 'Bebidas',
        products: [
          {
            name: 'Agua fresca', description: 'Sabor del día.',
            variants: ['chica', 'grande'],
          },
          { name: 'Refresco', description: 'De lata o botella.' },
          { name: 'Café', description: 'De olla o americano.' },
        ],
      },
      {
        name: 'Postres',
        products: [
          { name: 'Flan', description: 'Casero.' },
          {
            name: 'Helado', description: 'Elige tu sabor.',
            choiceGroups: [sabor],
          },
        ],
      },
    ],
  },
  {
    id: 'taqueria',
    label: 'Taquería',
    description: 'Tacos y quesadillas por tipo de carne, tortas y aguas.',
    sectorHint: 'restaurante',
    categories: [
      {
        name: 'Tacos',
        products: [
          {
            name: 'Tacos', description: 'Precio por taco; elige la carne.',
            variants: ['pastor', 'bistec', 'chorizo', 'suadero'],
            extras: ['queso extra', 'piña extra'],
          },
          {
            name: 'Quesadillas', description: 'Elige el relleno.',
            variants: ['quesillo', 'chorizo', 'champiñones'],
          },
        ],
      },
      {
        name: 'Tortas',
        products: [
          {
            name: 'Tortas', description: 'Elige tu opción y agrega extras.',
            variants: ['jamón', 'quesillo', 'chorizo', 'tasajo con quesillo'],
            extras: ['chorizo extra', 'queso extra'],
          },
        ],
      },
      {
        name: 'Bebidas',
        products: [
          {
            name: 'Agua fresca', description: 'Elige el sabor.',
            choiceGroups: [{
              name: 'Elige tu sabor', kitchenLabel: '',
              required: true, min: 1, max: 1,
              options: ['jamaica', 'horchata', 'tamarindo', 'limón'],
            }],
          },
          { name: 'Refresco', description: 'De lata o botella.' },
        ],
      },
    ],
  },
  {
    id: 'fast-food',
    label: 'Comida rápida',
    description: 'Hamburguesas, alitas, tenders, papas y malteadas.',
    sectorHint: 'restaurante',
    categories: [
      {
        name: 'Hamburguesas',
        products: [
          {
            name: 'Hamburguesas', description: 'Elige tu opción y agrega extras.',
            variants: ['sencilla', 'con queso', 'doble'],
            extras: ['queso extra', 'tocino extra', 'papas extra'],
          },
          {
            name: 'Hot dogs', description: 'Elige tu opción.',
            variants: ['sencillo', 'con tocino'],
          },
        ],
      },
      {
        name: 'Para compartir',
        products: [
          {
            name: 'Alitas', description: 'Elige tus salsas según el tamaño.',
            variants: ['5 piezas', '7 piezas', '10 piezas'],
            choiceGroups: [salsasAlitas],
          },
          {
            name: 'Tenders', description: 'Con salsa para dippear.',
            choiceGroups: [salsaDippear],
            extras: ['salsa extra'],
          },
          {
            name: 'Papas', description: 'Elige el tamaño.',
            variants: ['chicas', 'grandes'],
            extras: ['queso extra'],
          },
        ],
      },
      {
        name: 'Bebidas y postres',
        products: [
          {
            name: 'Malteadas', description: 'Elige tu sabor, mismo precio.',
            choiceGroups: [sabor],
          },
          { name: 'Refresco', description: 'De lata o botella.' },
          {
            name: 'Helado', description: 'Elige tu sabor.',
            choiceGroups: [sabor],
          },
        ],
      },
    ],
  },
  {
    id: 'pizza',
    label: 'Pizzería',
    description: 'Pizzas por tamaño, entradas, bebidas y postres.',
    sectorHint: 'restaurante',
    categories: [
      {
        name: 'Pizzas',
        products: [
          {
            name: 'Pizza de pepperoni', description: 'Elige el tamaño.',
            variants: ['chica', 'mediana', 'grande'],
            extras: ['queso extra', 'ingrediente extra'],
          },
          {
            name: 'Pizza hawaiana', description: 'Jamón y piña. Elige el tamaño.',
            variants: ['chica', 'mediana', 'grande'],
            extras: ['queso extra', 'ingrediente extra'],
          },
          {
            name: 'Pizza vegetariana', description: 'Verduras de temporada.',
            variants: ['chica', 'mediana', 'grande'],
            extras: ['queso extra'],
          },
        ],
      },
      {
        name: 'Entradas',
        products: [
          {
            name: 'Alitas', description: 'Elige tus salsas según el tamaño.',
            variants: ['5 piezas', '7 piezas', '10 piezas'],
            choiceGroups: [salsasAlitas],
          },
          { name: 'Pan de ajo', description: 'Recién horneado.' },
        ],
      },
      {
        name: 'Bebidas y postres',
        products: [
          {
            name: 'Refresco', description: 'Elige el tamaño.',
            variants: ['chico', 'grande'],
          },
          {
            name: 'Helado', description: 'Elige tu sabor.',
            choiceGroups: [sabor],
          },
        ],
      },
    ],
  },
];

export const templateById = (id: string): MenuTemplate | undefined =>
  MENU_TEMPLATES.find((t) => t.id === id);

export interface TemplatePlanResult {
  plan: ImportPlan;
  /** Productos que ya existían y se saltaron (nunca se pisan). */
  skipped: string[];
}

/**
 * Convierte una plantilla (o las categorías elegidas de ella) en un plan
 * de importación: precios en $0, todo NO disponible, y saltando cualquier
 * producto que ya exista con ese nombre en esa categoría. El plan se
 * revisa en la vista previa de importación existente antes de guardar.
 */
export function templateToImportPlan(
  template: MenuTemplate,
  categories: Category[],
  products: Product[],
  onlyCategories?: string[],
): TemplatePlanResult {
  const chosen = onlyCategories
    ? template.categories.filter((c) => onlyCategories.includes(c.name))
    : template.categories;
  const catByName = new Map(categories.filter((c) => c.active)
    .map((c) => [normalizeName(c.name), c]));
  const entries: ImportPlanProduct[] = [];
  const skipped: string[] = [];
  let newCategories = 0;
  for (const category of chosen) {
    const existingCategory = catByName.get(normalizeName(category.name));
    if (!existingCategory) newCategories += 1;
    for (const product of category.products) {
      const exists = existingCategory
        ? products.some((p) => p.categoryId === existingCategory.id
          && normalizeName(p.name) === normalizeName(product.name))
        : false;
      if (exists) {
        skipped.push(`${category.name} · ${product.name}`);
        continue;
      }
      entries.push({
        category: existingCategory?.name ?? category.name,
        categoryId: existingCategory?.id ?? null,
        product: product.name,
        productId: null,
        description: product.description,
        price: 0,
        available: false,
        variants: (product.variants ?? []).map((name) => ({
          name, variantId: null, price: 0, available: false,
        })),
        extras: (product.extras ?? []).map((name) => ({
          name, extraId: null, price: 0, available: true,
        })),
        choiceGroups: (product.choiceGroups ?? []).map((group) => ({
          name: group.name,
          groupId: null,
          kitchenLabel: group.kitchenLabel,
          required: group.required,
          min: group.min,
          max: group.max,
          options: group.options.map((name) => ({
            name, optionId: null, price: 0, available: true,
          })),
          variantLimits: Object.entries(group.variantLimits ?? {})
            .map(([variantName, max]) => ({ variantName, max })),
        })),
      });
    }
  }
  const count = (pick: (e: ImportPlanProduct) => number) =>
    entries.reduce((acc, e) => acc + pick(e), 0);
  return {
    skipped,
    plan: {
      products: entries,
      summary: {
        newProducts: entries.length,
        updatedProducts: 0,
        newVariants: count((e) => e.variants.length),
        updatedVariants: 0,
        newCategories,
        newExtras: count((e) => e.extras.length),
        updatedExtras: 0,
        newChoiceGroups: count((e) => e.choiceGroups.length),
        updatedChoiceGroups: 0,
        newChoiceOptions: count((e) => e.choiceGroups
          .reduce((acc, g) => acc + g.options.length, 0)),
        updatedChoiceOptions: 0,
        validRows: entries.length,
        errorRows: 0,
      },
    },
  };
}

// ------------------------------------------------- pasos y checklist -----

export interface SetupStep {
  id: string;
  title: string;
  help: string;
  done: boolean;
}

/** Pasos del arranque en orden, con su estado real según los datos. */
export function menuSetupSteps(
  tenant: Tenant, categories: Category[], products: Product[],
): SetupStep[] {
  const active = products.filter((p) => p.active);
  const sellable = active.filter((p) => p.available);
  const withChoices = active.some((p) => activeChoiceGroups(p).length > 0
    || activeExtras(p).length > 0 || activeVariants(p).length > 0);
  return [
    {
      id: 'categorias', title: 'Crea tus categorías',
      help: 'Agrupa tu menú: Bebidas, Antojitos, Postres… El cliente las ve como carrusel arriba.',
      done: categories.some((c) => c.active),
    },
    {
      id: 'productos', title: 'Agrega tus productos o grupos',
      help: 'Un grupo junta opciones con precio propio (Tortas: quesillo, tasajo…). Sin opciones es un producto simple.',
      done: active.length > 0,
    },
    {
      id: 'precios', title: 'Pon tus precios',
      help: 'Cada producto u opción lleva su precio final. Lo que nazca de plantilla trae $0: cámbialo antes de encenderlo.',
      done: sellable.length > 0 && sellable.every((p) => productHasPrice(p)),
    },
    {
      id: 'extras-elecciones', title: 'Extras y elecciones del cliente',
      help: 'Extras con +$ (queso extra) y elecciones con reglas: salsas según tamaño, base máximo 2, sabor mismo precio.',
      done: withChoices,
    },
    {
      id: 'disponibilidad', title: 'Enciende lo que sí vendes hoy',
      help: 'Disponible = se vende y se pide en línea. Apaga lo que se acabó; el cliente lo ve como «No disponible».',
      done: sellable.length > 0,
    },
    {
      id: 'vista-cliente', title: 'Revisa cómo lo verá el cliente',
      help: 'Portada, categorías, destacados y cada producto con su foto o icono, igual que en su teléfono.',
      done: sellable.length > 0,
    },
    {
      id: 'publicar', title: 'Publica y abre tu tienda',
      help: 'En Configuración: tienda visible, abierta, pedidos en línea, entregas, pagos y contacto.',
      done: !!(tenant.isPublic && tenant.isOpen && tenant.acceptsPublicRequests),
    },
  ];
}

/** ¿El producto tiene precio real puesto (no el $0 de plantilla)? */
export function productHasPrice(product: Product): boolean {
  const groups = activeChoiceGroups(product);
  const variants = activeVariants(product).filter((v) => v.available);
  if (variants.length > 0) {
    return variants.every(
      (v) => v.price + requiredChoicesFromPrice(groups, v.id) > 0);
  }
  // Producto en $0 cuyo precio vive en elecciones obligatorias (ej.
  // Michelada: cerveza + sabor) sí tiene precio real.
  return product.price + requiredChoicesFromPrice(groups, null) > 0;
}

export type ChecklistStatus = 'listo' | 'pendiente' | 'opcional';

export interface ChecklistItem {
  id: string;
  label: string;
  detail: string;
  status: ChecklistStatus;
  /** Dónde se arregla: el menú o configuración. */
  where: 'menu' | 'configuracion';
}

export interface PublicationChecklist {
  items: ChecklistItem[];
  /** Pendientes que bloquean publicar/abrir bien. */
  blocking: ChecklistItem[];
  ready: boolean;
}

/**
 * Checklist de publicación con datos reales: menú, precios, entregas,
 * pagos, contacto y abierto. Fotos y contacto son opcionales (si faltan
 * se ocultan en la vista cliente, no se inventan).
 */
export function publicationChecklist(
  tenant: Tenant, categories: Category[], products: Product[],
): PublicationChecklist {
  const active = products.filter((p) => p.active);
  const sellable = active.filter((p) => p.available);
  const withoutPrice = sellable.filter((p) => !productHasPrice(p));
  const deliveries = [
    tenant.offersDelivery ? 'domicilio' : '',
    tenant.offersPickup !== false ? 'pick up' : '',
    tenant.offersDineIn ? 'comer dentro' : '',
  ].filter(Boolean);
  const payments = tenant.publicPaymentMethods ?? [];
  const hasContact = !!(tenant.contactPhone?.trim()
    || tenant.contactWhatsapp?.trim());
  const hasPhotos = !!(tenant.coverImageUrl || tenant.logoImageUrl
    || active.some((p) => p.imageUrl));
  const items: ChecklistItem[] = [
    {
      id: 'categorias', label: 'Categorías creadas',
      detail: categories.some((c) => c.active)
        ? `${categories.filter((c) => c.active).length} categorías en tu menú.`
        : 'Crea al menos una categoría (ej. Bebidas) o usa una plantilla.',
      status: categories.some((c) => c.active) ? 'listo' : 'pendiente',
      where: 'menu',
    },
    {
      id: 'menu', label: 'Menú con productos disponibles',
      detail: sellable.length > 0
        ? `${sellable.length} productos disponibles para pedir.`
        : active.length > 0
          ? 'Tienes productos pero ninguno disponible: enciende los que sí vendes.'
          : 'Tu menú está vacío: agrega tu primer producto o usa una plantilla.',
      status: sellable.length > 0 ? 'listo' : 'pendiente',
      where: 'menu',
    },
    {
      id: 'precios', label: 'Precios puestos',
      detail: withoutPrice.length === 0 && sellable.length > 0
        ? 'Todo lo disponible tiene precio.'
        : withoutPrice.length > 0
          ? `Falta precio en: ${withoutPrice.map((p) => p.name).join(', ')}. Ponlo o apaga el producto.`
          : 'Pon precio a tus productos antes de encenderlos.',
      status: sellable.length > 0 && withoutPrice.length === 0
        ? 'listo' : 'pendiente',
      where: 'menu',
    },
    {
      id: 'fotos', label: 'Fotos de portada, logo o productos',
      detail: hasPhotos
        ? 'Tu tienda ya muestra fotos reales.'
        : 'Sin fotos se muestra el icono de cada categoría. Sube fotos cuando puedas: se ve mucho mejor.',
      status: hasPhotos ? 'listo' : 'opcional',
      where: 'menu',
    },
    {
      id: 'entregas', label: 'Formas de entrega',
      detail: deliveries.length > 0
        ? `Ofreces: ${deliveries.join(', ')}.`
        : 'Activa al menos una: domicilio, pick up o comer dentro.',
      status: deliveries.length > 0 ? 'listo' : 'pendiente',
      where: 'configuracion',
    },
    {
      id: 'pagos', label: 'Métodos de pago al recibir',
      detail: payments.length > 0
        ? 'El cliente elige cómo pagará al recibir (en la app no se cobra).'
        : 'Elige al menos un método: efectivo, tarjeta en tu terminal o transferencia.',
      status: payments.length > 0 ? 'listo' : 'pendiente',
      where: 'configuracion',
    },
    {
      id: 'contacto', label: 'Teléfono o WhatsApp de contacto',
      detail: hasContact
        ? 'El cliente puede llamarte o escribirte desde tu tienda.'
        : 'Sin contacto no se muestran botones de llamada. Agrega uno si quieres que te contacten.',
      status: hasContact ? 'listo' : 'opcional',
      where: 'configuracion',
    },
    {
      id: 'visible', label: 'Tienda visible en el marketplace',
      detail: tenant.isPublic
        ? 'Los clientes ya pueden encontrar tu tienda.'
        : 'Activa «Mostrar mi tienda en el marketplace».',
      status: tenant.isPublic ? 'listo' : 'pendiente',
      where: 'configuracion',
    },
    {
      id: 'abierto', label: 'Tienda abierta y aceptando pedidos',
      detail: tenant.isOpen && tenant.acceptsPublicRequests
        ? 'Abierta: ya puedes recibir pedidos en línea.'
        : !tenant.isOpen
          ? 'Tu tienda está cerrada: el cliente ve el menú pero no puede pedir.'
          : 'Activa «Aceptar pedidos en línea».',
      status: tenant.isOpen && tenant.acceptsPublicRequests
        ? 'listo' : 'pendiente',
      where: 'configuracion',
    },
  ];
  const blocking = items.filter((i) => i.status === 'pendiente');
  return { items, blocking, ready: blocking.length === 0 };
}
