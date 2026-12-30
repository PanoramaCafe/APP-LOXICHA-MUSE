// Módulo Menú/Catálogo del panel: lista por categorías con buscador,
// interruptor Disponible/No disponible por producto y por variante, editor
// con variantes de precio final propio e importar/exportar CSV.
// «Menú» para giros de comida y «Catálogo» para otros (shared/catalogLabels).
// Real: Supabase vía services.ts (RLS + RPC); demo: ctx.mutate etiquetada.
import type { PanelContext as Ctx } from '../../shared/panel';
import { audit } from '../../application/services';
import { uid, type Product } from '../../domain/types';
import { scoped } from '../../infrastructure/repository';
import { Icon } from '../../shared/icons';
import { money, moneyShort } from '../../shared/panel';
import { AvailabilitySwitch } from '../../shared/AvailabilitySwitch';
import { catalogItemLabel, catalogLabel, isFoodSector } from '../../shared/catalogLabels';
import {
  activeChoiceGroups, activeExtras, activeVariants, applyImportPlanDemo,
  CSV_TEMPLATE, exportCatalogCsv, fromPrice, hasVariants,
  importSummaryText, normalizeName, parseImportCsv, planImport,
  type ImportPlan, type ParsedImport,
} from './catalogo';
import { ChoiceGroupSelector } from '../../shared/ChoiceGroupSelector';
import {
  choiceInstruction, choiceSnapshot, choiceSnapshotLabel,
} from '../../domain/choiceGroups';
import type {
  ChoiceSelection, ProductChoiceGroup,
} from '../../domain/types';
import {
  adjustInventoryRemote, importCatalog, saveCatalogProduct, upsertCategory,
  upsertProduct, upsertProductExtra, upsertProductVariant,
} from './services';
import { useMemo, useRef, useState } from 'react';
import { MenuArranque } from './MenuArranque';
import {
  CHOICE_PATTERNS, templateToImportPlan, type MenuTemplate,
} from './arranque';
import { ImageUploadField } from '../../shared/ImageUploadField';
import { useResolvedImage } from '../../shared/useResolvedImage';
import { iconForCategory } from '../../shared/categoryIcon';
import { deleteStoreImage } from '../../infrastructure/media';
import { RecetaEditor } from './RecetaEditor';
import './productos.css';

interface VariantRow {
  key: string; id?: string; name: string; price: string; available: boolean;
}
interface ExtraRow { id?: string; name: string; price: string; available: boolean }
interface ChoiceOptionRow {
  key: string; id?: string; name: string; price: string; available: boolean;
}
interface ChoiceGroupRow {
  key: string; id?: string; name: string; kitchenLabel: string;
  required: boolean; min: string; max: string;
  options: ChoiceOptionRow[];
  /** Máximo por opción del producto (clave de variante → texto; vacío = general). */
  variantLimits: Record<string, string>;
  bulk: string;
}

const downloadCsv = (filename: string, content: string) => {
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = filename; a.click();
  URL.revokeObjectURL(url);
};

// Interruptor Disponible/No disponible: compartido con Pedidos/Eventos
// (src/shared/AvailabilitySwitch.tsx); se re-exporta por compatibilidad.
export { AvailabilitySwitch };

export function ProductosPanel({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  // Los insumos no vendibles (Bloque C) no van en el menú/catálogo:
  // viven en Inventario y Compras.
  const products = scoped(db, user, tenant.id, db.products)
    .filter((p) => !p.isSupply);
  const categories = scoped(db, user, tenant.id, db.categories);
  const label = catalogLabel(tenant.sector);
  const food = isFoodSector(tenant.sector);
  const canEdit = ctx.canDo('productos.editar');
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [editing, setEditing] = useState<Product | null>(null);
  const [creating, setCreating] = useState(false);
  const [variantRows, setVariantRows] = useState<VariantRow[]>([]);
  const [extraRows, setExtraRows] = useState<ExtraRow[]>([]);
  const [choiceRows, setChoiceRows] = useState<ChoiceGroupRow[]>([]);
  const [imageValue, setImageValue] = useState('');
  const [featured, setFeatured] = useState(false);
  const [editorName, setEditorName] = useState('');
  const [editorDescription, setEditorDescription] = useState('');
  const [editorPrice, setEditorPrice] = useState('');
  const [previewVariantKey, setPreviewVariantKey] =
    useState<string | null>(null);
  const [previewSelections, setPreviewSelections] =
    useState<ChoiceSelection[]>([]);
  const [importState, setImportState] = useState<{
    fileName: string; parsed: ParsedImport; plan: ImportPlan;
    note?: string; skipped?: string[];
  } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const visible = useMemo(() => {
    const q = normalizeName(search);
    return products.filter((p) =>
      (!categoryId || p.categoryId === categoryId)
      && (!q || normalizeName(`${p.name} ${p.description} ${
        activeVariants(p).map((v) => v.name).join(' ')} ${
        activeExtras(p).map((e) => e.name).join(' ')} ${
        activeChoiceGroups(p).flatMap((g) => [g.name,
          ...g.options.map((o) => o.name)]).join(' ')}`).includes(q)));
  }, [products, search, categoryId]);
  const grouped = useMemo(() => {
    const groups = categories.filter((c) => c.active).map((c) => ({
      category: c,
      items: visible.filter((p) => p.categoryId === c.id),
    })).filter((g) => g.items.length > 0);
    const orphans = visible.filter(
      (p) => !categories.some((c) => c.id === p.categoryId && c.active));
    if (orphans.length > 0) {
      groups.push({
        category: { id: '', tenantId: tenant.id, name: 'Sin categoría', active: true },
        items: orphans,
      });
    }
    return groups;
  }, [visible, categories, tenant.id]);

  const openEditor = (product: Product | null) => {
    setEditing(product);
    setCreating(!product);
    setImageValue(product?.imageUrl ?? '');
    setFeatured(product?.featured ?? false);
    setEditorName(product?.name ?? '');
    setEditorDescription(product?.description ?? '');
    setEditorPrice(product ? String(product.price) : '');
    setVariantRows(product
      ? activeVariants(product).map((v) => ({
        key: v.id, id: v.id, name: v.name, price: String(v.price),
        available: v.available,
      }))
      : []);
    setExtraRows(product
      ? activeExtras(product).map((e) => ({
        id: e.id, name: e.name, price: String(e.price), available: e.available,
      }))
      : []);
    setChoiceRows(product
      ? activeChoiceGroups(product).map((g) => ({
        key: g.id, id: g.id, name: g.name,
        kitchenLabel: g.kitchenLabel ?? '', required: g.required,
        min: String(g.minSelections), max: String(g.maxSelections),
        options: g.options.map((o) => ({
          key: o.id, id: o.id, name: o.name, price: String(o.price),
          available: o.available,
        })),
        variantLimits: Object.fromEntries(
          Object.entries(g.variantMax ?? {})
            .map(([variantId, max]) => [variantId, String(max)])),
        bulk: '',
      }))
      : []);
    setPreviewVariantKey(null);
    setPreviewSelections([]);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const closeEditor = () => {
    setEditing(null); setCreating(false); setVariantRows([]);
    setExtraRows([]); setChoiceRows([]); setPreviewSelections([]);
  };

  const toggleProduct = (p: Product) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => upsertProduct({
          id: p.id, store_id: tenant.id, name: p.name,
          is_available: !p.available,
        }),
        p.available
          ? `«${p.name}» quedó no disponible: ya no se vende ni se pide en línea.`
          : `«${p.name}» quedó disponible.`,
      );
      return;
    }
    if (ctx.mutate((d) => {
      const x = d.products.find((y) => y.id === p.id)!;
      x.available = !x.available;
      audit(d, tenant.id, ctx.userId, 'producto.disponibilidad',
        `${p.name}: ${x.available ? 'disponible' : 'no disponible'} (demo)`);
    })) ctx.notify(`«${p.name}» ${p.available ? 'no disponible' : 'disponible'} (demo).`);
  };

  const toggleVariant = (p: Product, variantId: string) => {
    const variant = p.variants.find((v) => v.id === variantId)!;
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => upsertProductVariant({
          id: variant.id, store_id: tenant.id, product_id: p.id,
          name: variant.name, is_available: !variant.available,
        }),
        variant.available
          ? `«${p.name} · ${variant.name}» quedó no disponible.`
          : `«${p.name} · ${variant.name}» quedó disponible.`,
      );
      return;
    }
    if (ctx.mutate((d) => {
      const x = d.products.find((y) => y.id === p.id)!
        .variants.find((v) => v.id === variantId)!;
      x.available = !x.available;
      audit(d, tenant.id, ctx.userId, 'variante.disponibilidad',
        `${p.name} · ${variant.name} (demo)`);
    })) ctx.notify(`«${p.name} · ${variant.name}» actualizado (demo).`);
  };

  const toggleFeatured = (p: Product) => {
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => upsertProduct({
          id: p.id, store_id: tenant.id, name: p.name,
          is_featured: !p.featured,
        }),
        p.featured
          ? `«${p.name}» ya no es destacado.`
          : `«${p.name}» ahora aparece en «Destacados» del cliente.`,
      );
      return;
    }
    if (ctx.mutate((d) => {
      const x = d.products.find((y) => y.id === p.id)!;
      x.featured = !x.featured;
      audit(d, tenant.id, ctx.userId, 'producto.destacado',
        `${p.name}: ${x.featured ? 'destacado' : 'sin destacar'} (demo)`);
    })) ctx.notify(`«${p.name}» ${p.featured ? 'ya no es' : 'ahora es'} destacado (demo).`);
  };

  const toggleExtra = (p: Product, extraId: string) => {
    const extra = (p.extras ?? []).find((e) => e.id === extraId)!;
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => upsertProductExtra({
          id: extra.id, store_id: tenant.id, product_id: p.id,
          name: extra.name, price: extra.price,
          is_available: !extra.available,
        }),
        extra.available
          ? `Extra «${extra.name}» de «${p.name}» quedó no disponible.`
          : `Extra «${extra.name}» de «${p.name}» quedó disponible.`,
      );
      return;
    }
    if (ctx.mutate((d) => {
      const x = d.products.find((y) => y.id === p.id)!
        .extras.find((e) => e.id === extraId)!;
      x.available = !x.available;
      audit(d, tenant.id, ctx.userId, 'extra.disponibilidad',
        `${p.name} + ${extra.name} (demo)`);
    })) ctx.notify(`Extra «${extra.name}» actualizado (demo).`);
  };

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const variants = variantRows
      .map((v) => ({ ...v, name: v.name.trim(), priceNum: Number(v.price) }))
      .filter((v) => v.name !== '' || v.price !== '');
    if (variants.some((v) => !v.name || !Number.isFinite(v.priceNum) || v.priceNum < 0)) {
      return ctx.notify('Cada variante necesita nombre y precio final válido (ej. «7 piezas», 125).');
    }
    if (new Set(variants.map((v) => normalizeName(v.name))).size !== variants.length) {
      return ctx.notify('Hay opciones con el mismo nombre; déjales nombres distintos.');
    }
    const extras = extraRows
      .map((e) => ({ ...e, name: e.name.trim(), priceNum: Number(e.price) }))
      .filter((e) => e.name !== '' || e.price !== '');
    if (extras.some((e) => !e.name || !Number.isFinite(e.priceNum) || e.priceNum < 0)) {
      return ctx.notify('Cada extra necesita nombre y precio adicional válido (ej. «chorizo extra», 15).');
    }
    if (new Set(extras.map((e) => normalizeName(e.name))).size !== extras.length) {
      return ctx.notify('Hay extras con el mismo nombre; déjales nombres distintos.');
    }
    // Grupos de elección: reglas en lenguaje de negocio, validadas aquí y
    // otra vez en la base (migración 013).
    const choiceGroups = choiceRows
      .filter((g) => g.name.trim() !== '' || g.options.length > 0)
      .map((g) => ({
        ...g,
        name: g.name.trim(),
        kitchenLabel: g.kitchenLabel.trim(),
        minNum: g.required ? Number(g.min || 1) : 0,
        maxNum: Number(g.max || 1),
        options: g.options
          .map((o) => ({ ...o, name: o.name.trim(), priceNum: Number(o.price || 0) }))
          .filter((o) => o.name !== '' || o.price !== ''),
      }));
    for (const g of choiceGroups) {
      if (!g.name) {
        return ctx.notify('Cada grupo de elección necesita nombre, ej. «Elige tu salsa».');
      }
      if (!Number.isInteger(g.minNum) || !Number.isInteger(g.maxNum)
          || g.minNum < 0 || g.maxNum < 1 || g.maxNum > 20
          || g.minNum > g.maxNum) {
        return ctx.notify(`«${g.name}»: revisa cuántas debe elegir como mínimo y cuántas puede elegir como máximo (máximo 20).`);
      }
      if (g.options.length === 0) {
        return ctx.notify(`«${g.name}» necesita al menos una opción para elegir.`);
      }
      if (g.options.some((o) => !o.name
          || !Number.isFinite(o.priceNum) || o.priceNum < 0)) {
        return ctx.notify(`Cada opción de «${g.name}» necesita nombre y precio adicional válido (0 si va incluido).`);
      }
      if (new Set(g.options.map((o) => normalizeName(o.name))).size
          !== g.options.length) {
        return ctx.notify(`Hay opciones repetidas en «${g.name}»; déjales nombres distintos.`);
      }
      if (g.minNum > g.options.filter((o) => o.available).length) {
        return ctx.notify(`«${g.name}» pide elegir al menos ${g.minNum}, pero hay menos opciones disponibles. Agrega opciones o baja el mínimo.`);
      }
      for (const [variantKey, raw] of Object.entries(g.variantLimits)) {
        if (raw.trim() === '') continue;
        const limit = Number(raw);
        const variant = variants.find((v) => v.key === variantKey);
        if (!variant || !Number.isInteger(limit) || limit < g.minNum
            || limit > 20) {
          return ctx.notify(`«${g.name}»: el máximo con «${variant?.name ?? 'esa opción'}» debe ser un entero entre ${g.minNum} y 20, o déjalo vacío para usar el máximo general.`);
        }
      }
    }
    if (new Set(choiceGroups.map((g) => normalizeName(g.name))).size
        !== choiceGroups.length) {
      return ctx.notify('Hay grupos de elección con el mismo nombre; déjales nombres distintos.');
    }
    const data = {
      name: String(f.get('name') ?? '').trim(),
      description: String(f.get('description') ?? '').trim(),
      categoryId: String(f.get('categoryId') ?? ''),
      newCategory: String(f.get('newCategory') ?? '').trim(),
      kind: String(f.get('kind')) as Product['kind'],
      sku: String(f.get('sku') ?? '').trim(),
      price: Number(f.get('price')),
      cost: Number(f.get('cost') || 0),
      stock: Number(f.get('stock') || 0),
      minStock: Number(f.get('minStock') || 0),
      unit: String(f.get('unit') || 'pieza').trim() || 'pieza',
      imageUrl: imageValue.trim(),
      available: f.get('available') === 'on',
      trackInventory: f.get('trackInventory') === 'on',
    };
    if (!data.name || !Number.isFinite(data.price) || data.price < 0) {
      return ctx.notify('Nombre y precio válido son obligatorios.');
    }
    if (ctx.runRemote) {
      const run = ctx.runRemote;
      void run(async () => {
        let categoryId = data.categoryId || null;
        if (data.newCategory) {
          const existing = categories.find((c) => c.active
            && normalizeName(c.name) === normalizeName(data.newCategory));
          categoryId = existing?.id
            ?? (await upsertCategory({ store_id: tenant.id, name: data.newCategory })).id;
        }
        const productId = await saveCatalogProduct({
          storeId: tenant.id,
          product: {
            id: editing?.id ?? null, category_id: categoryId,
            name: data.name, description: data.description, kind: data.kind,
            sku: data.sku || null, price: data.price, cost: data.cost,
            min_stock: data.minStock, unit: data.unit,
            track_inventory: data.kind === 'producto' && data.trackInventory,
            is_available: data.available,
            is_active: editing?.active ?? true,
            image_url: data.imageUrl || null,
            ...(featured || editing?.featured
              ? { is_featured: featured } : {}),
          },
          variants: variants.map((v) => ({
            id: v.id ?? null, name: v.name, price: v.priceNum,
            available: v.available,
          })),
          extras: extras.map((e) => ({
            id: e.id ?? null, name: e.name, price: e.priceNum,
            available: e.available,
          })),
          choiceGroups: choiceGroups.map((g) => ({
            id: g.id ?? null, name: g.name,
            kitchen_label: g.kitchenLabel, required: g.required,
            min: g.minNum, max: g.maxNum,
            options: g.options.map((o) => ({
              id: o.id ?? null, name: o.name, price: o.priceNum,
              available: o.available,
            })),
            variant_limits: Object.entries(g.variantLimits)
              .filter(([, raw]) => raw.trim() !== '')
              .map(([variantKey, raw]) => ({
                variant_name: variants.find((v) => v.key === variantKey)
                  ?.name ?? '',
                max: Number(raw),
              }))
              .filter((l) => l.variant_name !== ''),
          })),
        });
        const delta = data.stock - (editing?.stock ?? 0);
        if (data.kind === 'producto' && delta !== 0) {
          await adjustInventoryRemote({
            storeId: tenant.id, branchId: ctx.branchId, productId,
            quantityDelta: delta,
            reason: editing ? 'Ajuste desde edición' : 'Existencia inicial',
          });
        }
      }, `«${data.name}» guardado en tu ${label.toLowerCase()}.`)
        .then((ok) => {
          if (ok) {
            if (editing?.imageUrl && editing.imageUrl !== data.imageUrl) {
              void deleteStoreImage(editing.imageUrl);
            }
            closeEditor();
          }
        });
      return;
    }
    const ok = ctx.mutate((d) => {
      let categoryId = data.categoryId;
      if (data.newCategory) {
        const existing = d.categories.find((c) => c.tenantId === tenant.id
          && c.active && normalizeName(c.name) === normalizeName(data.newCategory));
        if (existing) categoryId = existing.id;
        else {
          const created = { id: uid(), tenantId: tenant.id, name: data.newCategory, active: true };
          d.categories.push(created); categoryId = created.id;
        }
      }
      const variantList = variants.map((v, i) => ({
        id: v.id ?? uid(), tenantId: tenant.id,
        productId: editing?.id ?? '', name: v.name, price: v.priceNum,
        available: v.available, active: true, sortOrder: i,
      }));
      const extraList = extras.map((e, i) => ({
        id: e.id ?? uid(), tenantId: tenant.id,
        productId: editing?.id ?? '', name: e.name, price: e.priceNum,
        available: e.available, active: true, sortOrder: i,
      }));
      const variantIdByKey = new Map(
        variants.map((v, i) => [v.key, variantList[i].id]));
      const choiceGroupList: ProductChoiceGroup[] = choiceGroups
        .map((g, gi) => {
          const groupId = g.id ?? uid();
          return {
            id: groupId, tenantId: tenant.id,
            productId: editing?.id ?? '', name: g.name,
            kitchenLabel: g.kitchenLabel, required: g.required,
            minSelections: g.minNum, maxSelections: g.maxNum,
            variantMax: Object.fromEntries(
              Object.entries(g.variantLimits)
                .filter(([, raw]) => raw.trim() !== '')
                .flatMap(([variantKey, raw]) => {
                  const variantId = variantIdByKey.get(variantKey);
                  return variantId ? [[variantId, Number(raw)]] : [];
                })),
            options: g.options.map((o, oi) => ({
              id: o.id ?? uid(), tenantId: tenant.id,
              productId: editing?.id ?? '', groupId, name: o.name,
              price: o.priceNum, available: o.available, active: true,
              sortOrder: oi,
            })),
            active: true, sortOrder: gi,
          };
        });
      if (editing) {
        const target = d.products.find((p) => p.id === editing.id)!;
        Object.assign(target, {
          name: data.name, description: data.description, categoryId,
          kind: data.kind, sku: data.sku, price: data.price, cost: data.cost,
          stock: data.stock, minStock: data.minStock, unit: data.unit,
          imageUrl: data.imageUrl || undefined, featured,
          available: data.available,
          variants: variantList.map((v) => ({ ...v, productId: editing.id })),
          extras: extraList.map((e) => ({ ...e, productId: editing.id })),
          choiceGroups: choiceGroupList.map((g) => ({
            ...g, productId: editing.id,
            options: g.options.map((o) => ({ ...o, productId: editing.id })),
          })),
        });
        audit(d, tenant.id, ctx.userId, 'producto.editar', `${data.name} (demo)`);
      } else {
        const id = uid();
        d.products.unshift({
          id, tenantId: tenant.id, categoryId, name: data.name,
          description: data.description, kind: data.kind, sku: data.sku,
          price: data.price, cost: data.cost, stock: data.stock,
          minStock: data.minStock, unit: data.unit,
          imageUrl: data.imageUrl || undefined, available: data.available,
          active: true,
          variants: variantList.map((v) => ({ ...v, productId: id })),
          extras: extraList.map((e) => ({ ...e, productId: id })),
          choiceGroups: choiceGroupList.map((g) => ({
            ...g, productId: id,
            options: g.options.map((o) => ({ ...o, productId: id })),
          })),
        });
        audit(d, tenant.id, ctx.userId, 'producto.crear', `${data.name} (demo)`);
      }
    });
    if (ok) { closeEditor(); ctx.notify(`«${data.name}» guardado (demo).`); }
  };

  const applyTemplate = (
    template: MenuTemplate, categoryNames: string[],
  ) => {
    const { plan, skipped } = templateToImportPlan(
      template, categories, products, categoryNames);
    if (plan.products.length === 0) {
      ctx.notify('Esa plantilla no creó nada nuevo: esos productos ya '
        + 'existen en tu menú y no se tocaron.');
      return;
    }
    setImportState({
      fileName: `Plantilla ${template.label}`,
      parsed: { rows: [], errors: [] },
      plan,
      skipped,
      note: 'Todo nace en $0 y NO disponible. Al confirmar, pon tus '
        + 'precios producto por producto y enciende los que sí vendes.',
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const onImportFile = async (file: File) => {
    const text = await file.text();
    const parsed = parseImportCsv(text);
    setImportState({
      fileName: file.name, parsed,
      plan: planImport(parsed, categories, products),
    });
  };

  const confirmImport = () => {
    if (!importState) return;
    const { plan } = importState;
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => importCatalog({
          storeId: tenant.id,
          products: plan.products.map((entry) => ({
            category_id: entry.categoryId, category_name: entry.category,
            product_id: entry.productId, name: entry.product,
            description: entry.description, price: entry.price,
            available: entry.available,
            variants: entry.variants.map((v) => ({
              id: v.variantId, name: v.name, price: v.price,
              available: v.available,
            })),
            extras: entry.extras.map((e) => ({
              id: e.extraId, name: e.name, price: e.price,
              available: e.available,
            })),
            ...(entry.choiceGroups.length > 0 ? {
              choice_groups: entry.choiceGroups.map((g) => ({
                id: g.groupId, name: g.name,
                kitchen_label: g.kitchenLabel, required: g.required,
                min: g.min, max: g.max,
                options: g.options.map((o) => ({
                  id: o.optionId, name: o.name, price: o.price,
                  available: o.available,
                })),
                variant_limits: g.variantLimits.map((l) => ({
                  variant_name: l.variantName, max: l.max,
                })),
              })),
            } : {}),
          })),
        }),
        `Importación lista: ${importSummaryText(plan.summary)}`,
      ).then((ok) => { if (ok) setImportState(null); });
      return;
    }
    if (ctx.mutate((d) => {
      applyImportPlanDemo(d, tenant.id, plan);
      audit(d, tenant.id, ctx.userId, 'catalogo.importar',
        `${importState.fileName} (demo)`);
    })) {
      ctx.notify(`Importación lista (demo): ${importSummaryText(plan.summary)}`);
      setImportState(null);
    }
  };

  const editorOpen = creating || editing !== null;

  return (
    <section>
      <h1>{label}</h1>
      <p className="page-intro">
        {food
          ? 'Tu menú como lo ven tus clientes: platillos por categoría, precios y disponibilidad al momento. Si algo se acabó, apágalo con su interruptor y deja de venderse y pedirse en línea.'
          : 'Tu catálogo como lo ven tus clientes: productos por categoría, precios y disponibilidad al momento. Si algo se acabó, apágalo con su interruptor y deja de venderse y pedirse en línea.'}
        {ctx.source === 'demo' && ' Estás en la demostración: los cambios se guardan solo en este navegador.'}
      </p>

      <MenuArranque
        tenant={tenant} categories={categories} products={products}
        canEdit={canEdit}
        onCreateProduct={() => openEditor(null)}
        onApplyTemplate={applyTemplate}
        onImportCsv={() => fileRef.current?.click()}
        onNavigateConfig={ctx.onNavigate
          ? () => ctx.onNavigate?.('configuracion') : undefined}
      />

      <div className="card catalog-tools">
        <div className="pos-search">
          <span className="search-ico"><Icon name="buscar" size={22} /></span>
          <input type="search" value={search} onChange={(e) => setSearch(e.target.value)}
            placeholder={`Buscar en tu ${label.toLowerCase()}…`}
            aria-label={`Buscar en tu ${label.toLowerCase()}`} />
        </div>
        {categories.filter((c) => c.active).length > 1 && (
          <div className="category-chips" role="group" aria-label="Filtrar por categoría">
            <button type="button" className={categoryId === '' ? 'active' : ''}
              onClick={() => setCategoryId('')}>Todo</button>
            {categories.filter((c) => c.active).map((c) => (
              <button key={c.id} type="button"
                className={categoryId === c.id ? 'active' : ''}
                onClick={() => setCategoryId(categoryId === c.id ? '' : c.id)}>
                {c.name}
              </button>
            ))}
          </div>
        )}
        <div className="row wrap catalog-actions">
          {canEdit && (
            <button type="button" className="primary" onClick={() => openEditor(null)}>
              + Agregar {catalogItemLabel(tenant.sector)}
            </button>
          )}
          <button type="button" onClick={() => downloadCsv(
            `${label.toLowerCase()}-${tenant.name.toLowerCase().replace(/\s+/g, '-')}.csv`,
            exportCatalogCsv(categories, products))}>
            Exportar CSV
          </button>
          {canEdit && (
            <>
              <button type="button" onClick={() => downloadCsv('plantilla-menu.csv', CSV_TEMPLATE)}>
                Descargar plantilla
              </button>
              <button type="button" onClick={() => fileRef.current?.click()}>
                Importar CSV…
              </button>
              <input ref={fileRef} type="file" accept=".csv,text/csv" hidden
                aria-label="Archivo CSV para importar"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void onImportFile(file);
                  e.target.value = '';
                }} />
            </>
          )}
        </div>
        {!canEdit && (
          <p className="notice warn"><Icon name="alerta" size={18} />
            <span>Tu perfil puede ver el {label.toLowerCase()}, pero no editarlo ni cambiar disponibilidad.</span></p>
        )}
      </div>

      {importState && (
        <div className="card highlight" role="region" aria-label="Vista previa de importación">
          <h3>Importar «{importState.fileName}» — revisa antes de guardar</h3>
          <p><strong>{importSummaryText(importState.plan.summary)}</strong></p>
          {importState.note && (
            <p className="notice warn"><Icon name="alerta" size={18} />
              <span>{importState.note}</span></p>
          )}
          {importState.skipped && importState.skipped.length > 0 && (
            <p className="muted small">
              Ya existían y no se tocaron: {importState.skipped.join(' · ')}.
            </p>
          )}
          <p className="muted small">
            {importState.plan.summary.validRows} filas válidas
            {importState.plan.summary.errorRows > 0
              && ` · ${importState.plan.summary.errorRows} con error (no se importan)`}.
            {' '}Lo que ya tienes y no viene en el archivo se queda como está: importar nunca borra.
          </p>
          {importState.parsed.errors.length > 0 && (
            <ul className="import-errors">
              {importState.parsed.errors.slice(0, 20).map((err) => (
                <li key={`${err.line}-${err.message}`}>Línea {err.line}: {err.message}</li>
              ))}
              {importState.parsed.errors.length > 20 && (
                <li>…y {importState.parsed.errors.length - 20} errores más.</li>
              )}
            </ul>
          )}
          {importState.plan.products.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead><tr><th>Categoría</th><th>Producto/grupo</th><th>Precio</th><th>Opciones</th><th>Extras</th><th>Elecciones del cliente</th><th>Qué pasará</th></tr></thead>
                <tbody>
                  {importState.plan.products.slice(0, 30).map((entry) => (
                    <tr key={`${entry.category}-${entry.product}`}>
                      <td>{entry.category}{entry.categoryId ? '' : ' (nueva)'}</td>
                      <td>{entry.product}</td>
                      <td>{money(entry.price, tenant.currency)}{entry.available ? '' : ' · no disponible'}</td>
                      <td>{entry.variants.map((v) => `${v.name} ${money(v.price, tenant.currency)}`).join(' · ') || '—'}</td>
                      <td>{entry.extras.map((e) => `${e.name} +${money(e.price, tenant.currency)}`).join(' · ') || '—'}</td>
                      <td>{entry.choiceGroups.map((g) => `${g.name} (${g.options.length}: ${g.options.map((o) => o.name).join(', ')})`).join(' · ') || '—'}</td>
                      <td>{entry.productId ? 'Actualizar' : 'Crear'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {importState.plan.products.length > 30 && (
                <p className="table-hint">…y {importState.plan.products.length - 30} productos más.</p>
              )}
            </div>
          )}
          <div className="row wrap" style={{ marginTop: 12 }}>
            <button type="button" className="primary"
              disabled={importState.plan.products.length === 0}
              onClick={confirmImport}>
              Confirmar importación
            </button>
            <button type="button" onClick={() => setImportState(null)}>Cancelar</button>
          </div>
        </div>
      )}

      {editorOpen && canEdit && (
        <form className="card form" onSubmit={submit} key={editing?.id ?? 'nuevo'}>
          <h3>{editing ? `Editar: ${editing.name}` : `Nuevo ${catalogItemLabel(tenant.sector)}`}</h3>
          <label>Nombre
            <input name="name" required maxLength={160} value={editorName}
              onChange={(e) => setEditorName(e.target.value)}
              placeholder={food ? 'Ej. Tortas, Alitas, Hamburguesas…' : 'Ej. Cuaderno cosido 100 hojas…'} />
          </label>
          <label>Descripción corta
            <input name="description" value={editorDescription}
              onChange={(e) => setEditorDescription(e.target.value)}
              placeholder="Lo que verá el cliente (máx. 2 líneas)" />
          </label>
          <label>Categoría
            <select name="categoryId" defaultValue={editing?.categoryId ?? categories.find((c) => c.active)?.id ?? ''}>
              {categories.filter((c) => c.active).map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
          <label>…o crea una categoría nueva
            <input name="newCategory" maxLength={120}
              placeholder="Ej. Hamburguesas (si la escribes, se usa esta)" />
          </label>
          <label>Precio{variantRows.length > 0 ? ' base del grupo (referencia; se vende por opción)' : ''} ({tenant.currency})
            <input name="price" type="number" min="0" step="0.01" inputMode="decimal"
              required value={editorPrice}
              onChange={(e) => setEditorPrice(e.target.value)} />
            {choiceRows.some((g) => g.required) && (
              <span className="field-help">
                Si el precio vive en las elecciones obligatorias (ej.
                michelada: cerveza + sabor), deja este precio en 0: el
                cliente verá «desde» el total mínimo.
              </span>
            )}
          </label>
          <ImageUploadField
            label="Foto del producto (opcional)"
            help="Se comprime sola al subir. Sin foto, el cliente ve el icono de su categoría."
            value={imageValue} onChange={setImageValue}
            storeId={tenant.id} kind="productos"
            demo={ctx.source === 'demo'}
            icon={iconForCategory(
              categories.find((c) => c.id === editing?.categoryId)?.name
              ?? editorName)}
          />
          <label className="check">
            <input type="checkbox" checked={featured}
              onChange={(e) => setFeatured(e.target.checked)} />
            Destacado: aparece en la sección «Destacados» del cliente
          </label>
          <div className="editor-client-preview" aria-label="Vista previa del cliente">
            <strong>Así lo verá el cliente</strong>
            <div className="arranque-preview-row">
              <span className="arranque-preview-text">
                <strong>{editorName.trim() || 'Nombre del producto'}</strong>
                {editorDescription.trim() && (
                  <small>{editorDescription.trim()}</small>
                )}
                <span className="catalog-price">
                  {(() => {
                    const requiredMin = choiceRows
                      .filter((g) => g.required)
                      .reduce((sum, g) => {
                        const prices = g.options
                          .filter((o) => o.name.trim() && o.available)
                          .map((o) => Number(o.price) || 0)
                          .sort((a, b) => a - b)
                          .slice(0, Math.max(1, Number(g.min) || 1));
                        return sum + prices.reduce((a, b) => a + b, 0);
                      }, 0);
                    const named = variantRows.filter((v) => v.name.trim());
                    const from = named.length > 0
                      ? Math.min(...named.map(
                        (v) => (Number(v.price) || 0) + requiredMin))
                      : (Number(editorPrice) || 0) + requiredMin;
                    return named.length > 0 || requiredMin > 0
                      ? `desde ${moneyShort(from)}`
                      : money(Number(editorPrice) || 0, tenant.currency);
                  })()}
                </span>
              </span>
              <EditorPreviewThumb imageValue={imageValue}
                icon={iconForCategory(editorName)} />
            </div>
          </div>
          <label className="check">
            <input name="available" type="checkbox" defaultChecked={editing?.available ?? true} />
            Disponible para venta y pedidos en línea
          </label>

          <fieldset className="variant-editor">
            <legend>Opciones del grupo con precio propio (opcional)</legend>
            <p className="field-help">
              El producto es el grupo que ve el cliente (ej. «Tortas») y cada
              opción lleva su precio final: «quesillo» $50, «tasajo con
              quesillo» $55. El cliente despliega el grupo y elige cantidad
              por opción con − / +. Sin opciones, es un producto simple.
            </p>
            {variantRows.map((row, i) => (
              <div className="variant-row" key={row.id ?? `nueva-${i}`}>
                <label>Opción
                  <input value={row.name} maxLength={120} placeholder="Ej. tasajo con quesillo"
                    onChange={(e) => setVariantRows((rows) => rows.map(
                      (r, j) => (j === i ? { ...r, name: e.target.value } : r)))} />
                </label>
                <label>Precio final
                  <input type="number" min="0" step="0.01" inputMode="decimal"
                    value={row.price} placeholder="125"
                    onChange={(e) => setVariantRows((rows) => rows.map(
                      (r, j) => (j === i ? { ...r, price: e.target.value } : r)))} />
                </label>
                <AvailabilitySwitch available={row.available}
                  label={`Opción ${row.name || i + 1}`}
                  onToggle={() => setVariantRows((rows) => rows.map(
                    (r, j) => (j === i ? { ...r, available: !r.available } : r)))} />
                <button type="button" className="danger"
                  aria-label={`Quitar opción ${row.name || i + 1}`}
                  onClick={() => setVariantRows((rows) => rows.filter((_, j) => j !== i))}>
                  Quitar
                </button>
              </div>
            ))}
            <button type="button"
              onClick={() => setVariantRows((rows) => [...rows, {
                key: uid(), name: '', price: '', available: true,
              }])}>
              + Agregar opción
            </button>
          </fieldset>

          <fieldset className="variant-editor">
            <legend>Extras con precio adicional (opcional)</legend>
            <p className="field-help">
              Ej. «chorizo extra» +$15, «queso extra» +$10. El cliente los
              marca/desmarca y se cobran una vez por cada unidad pedida.
              El precio siempre lo pone esta lista, nunca el cliente.
            </p>
            {extraRows.map((row, i) => (
              <div className="variant-row" key={row.id ?? `extra-nuevo-${i}`}>
                <label>Extra
                  <input value={row.name} maxLength={120} placeholder="Ej. chorizo extra"
                    onChange={(e) => setExtraRows((rows) => rows.map(
                      (r, j) => (j === i ? { ...r, name: e.target.value } : r)))} />
                </label>
                <label>Precio adicional
                  <input type="number" min="0" step="0.01" inputMode="decimal"
                    value={row.price} placeholder="15"
                    onChange={(e) => setExtraRows((rows) => rows.map(
                      (r, j) => (j === i ? { ...r, price: e.target.value } : r)))} />
                </label>
                <AvailabilitySwitch available={row.available}
                  label={`Extra ${row.name || i + 1}`}
                  onToggle={() => setExtraRows((rows) => rows.map(
                    (r, j) => (j === i ? { ...r, available: !r.available } : r)))} />
                <button type="button" className="danger"
                  aria-label={`Quitar extra ${row.name || i + 1}`}
                  onClick={() => setExtraRows((rows) => rows.filter((_, j) => j !== i))}>
                  Quitar
                </button>
              </div>
            ))}
            <button type="button"
              onClick={() => setExtraRows((rows) => [...rows, { name: '', price: '', available: true }])}>
              + Agregar extra
            </button>
          </fieldset>


          <fieldset className="variant-editor">
            <legend>Elecciones del cliente (opcional)</legend>
            <p className="field-help">
              Para lo que el cliente debe elegir al pedir: la salsa de las
              alitas, el sabor de la malteada, la base de la crepa. Tú pones
              el nombre, si es obligatorio, cuántas puede elegir y las
              opciones con su precio adicional (0 = incluido, mismo precio).
              En cocina se verá como «Salsas: BBQ miel» o solo «Fresa».
            </p>
            <div className="choice-patterns">
              <span>Empieza con un ejemplo (editable):</span>
              <span className="row wrap">
                {CHOICE_PATTERNS.map((pattern) => (
                  <button key={pattern.id} type="button"
                    title={pattern.help}
                    onClick={() => {
                      const patternGroups = pattern.groups ?? [{
                        groupName: pattern.groupName,
                        kitchenLabel: pattern.kitchenLabel,
                        required: pattern.required,
                        min: pattern.min, max: pattern.max,
                        options: pattern.options.map((name) => ({
                          name, price: 0,
                        })),
                      }];
                      setChoiceRows((rows) => [...rows,
                        ...patternGroups.map((g) => ({
                          key: uid(), name: g.groupName,
                          kitchenLabel: g.kitchenLabel,
                          required: g.required,
                          min: String(g.min), max: String(g.max),
                          options: g.options.map((o) => ({
                            key: uid(), name: o.name,
                            price: String(o.price), available: true,
                          })),
                          variantLimits: {}, bulk: '',
                        }))]);
                      ctx.notify(`${pattern.label}: ${pattern.help}`
                        + (pattern.variantLimitHint
                          ? ` ${pattern.variantLimitHint}` : ''));
                    }}>
                    {pattern.label}
                  </button>
                ))}
              </span>
            </div>
            {choiceRows.map((group, gi) => (
              <div className="choice-editor-group" key={group.key}>
                <div className="variant-row">
                  <label>Nombre que verá el cliente
                    <input value={group.name} maxLength={120}
                      placeholder="Ej. Elige tu salsa"
                      onChange={(e) => setChoiceRows((rows) => rows.map(
                        (r, j) => (j === gi
                          ? { ...r, name: e.target.value } : r)))} />
                  </label>
                  <label>En cocina se verá como (opcional)
                    <input value={group.kitchenLabel} maxLength={60}
                      placeholder="Ej. Salsas (vacío = solo la elección)"
                      onChange={(e) => setChoiceRows((rows) => rows.map(
                        (r, j) => (j === gi
                          ? { ...r, kitchenLabel: e.target.value } : r)))} />
                  </label>
                  <button type="button" className="danger"
                    aria-label={`Quitar grupo de elección ${group.name || gi + 1}`}
                    onClick={() => setChoiceRows(
                      (rows) => rows.filter((_, j) => j !== gi))}>
                    Quitar grupo
                  </button>
                </div>
                <label className="check">
                  <input type="checkbox" checked={group.required}
                    onChange={(e) => setChoiceRows((rows) => rows.map(
                      (r, j) => (j === gi ? {
                        ...r, required: e.target.checked,
                        min: e.target.checked
                          ? (r.min === '0' ? '1' : r.min) : '0',
                      } : r)))} />
                  El cliente debe elegir (obligatorio para pedir)
                </label>
                <div className="variant-row">
                  {group.required && (
                    <label>Debe elegir al menos
                      <input type="number" min="1" max="20" step="1"
                        inputMode="numeric" value={group.min}
                        onChange={(e) => setChoiceRows((rows) => rows.map(
                          (r, j) => (j === gi
                            ? { ...r, min: e.target.value } : r)))} />
                    </label>
                  )}
                  <label>Puede elegir hasta
                    <input type="number" min="1" max="20" step="1"
                      inputMode="numeric" value={group.max}
                      onChange={(e) => setChoiceRows((rows) => rows.map(
                        (r, j) => (j === gi
                          ? { ...r, max: e.target.value } : r)))} />
                  </label>
                </div>
                {variantRows.filter((v) => v.name.trim() !== '').length > 0 && (
                  <div className="choice-variant-limits">
                    <p className="field-help">
                      ¿El máximo cambia según la opción del producto? Ej.
                      alitas de 5 piezas llevan 1 salsa y las de 7 y 10
                      llevan hasta 2. Déjalo vacío para usar el máximo
                      general ({group.max || '—'}).
                    </p>
                    {variantRows.filter((v) => v.name.trim() !== '')
                      .map((variant) => (
                        <label key={variant.key}
                          className="choice-variant-limit">
                          Con «{variant.name.trim()}» puede elegir hasta
                          <input type="number" min="0" max="20" step="1"
                            inputMode="numeric"
                            placeholder={group.max || 'general'}
                            value={group.variantLimits[variant.key] ?? ''}
                            onChange={(e) => setChoiceRows((rows) =>
                              rows.map((r, j) => (j === gi ? {
                                ...r,
                                variantLimits: {
                                  ...r.variantLimits,
                                  [variant.key]: e.target.value,
                                },
                              } : r)))} />
                        </label>
                      ))}
                  </div>
                )}
                <p className="field-help">
                  Opciones para elegir (precio adicional por unidad;
                  0 = incluido):
                </p>
                {group.options.map((option, oi) => (
                  <div className="variant-row" key={option.key}>
                    <label>Opción
                      <input value={option.name} maxLength={120}
                        placeholder="Ej. BBQ miel"
                        onChange={(e) => setChoiceRows((rows) => rows.map(
                          (r, j) => (j === gi ? {
                            ...r,
                            options: r.options.map((o, k) => (k === oi
                              ? { ...o, name: e.target.value } : o)),
                          } : r)))} />
                    </label>
                    <label>Precio adicional
                      <input type="number" min="0" step="0.01"
                        inputMode="decimal" value={option.price}
                        placeholder="0"
                        onChange={(e) => setChoiceRows((rows) => rows.map(
                          (r, j) => (j === gi ? {
                            ...r,
                            options: r.options.map((o, k) => (k === oi
                              ? { ...o, price: e.target.value } : o)),
                          } : r)))} />
                    </label>
                    <AvailabilitySwitch available={option.available}
                      label={`Elección ${option.name || oi + 1}`}
                      onToggle={() => setChoiceRows((rows) => rows.map(
                        (r, j) => (j === gi ? {
                          ...r,
                          options: r.options.map((o, k) => (k === oi
                            ? { ...o, available: !o.available } : o)),
                        } : r)))} />
                    <button type="button" className="danger"
                      aria-label={`Quitar elección ${option.name || oi + 1}`}
                      onClick={() => setChoiceRows((rows) => rows.map(
                        (r, j) => (j === gi ? {
                          ...r,
                          options: r.options.filter((_, k) => k !== oi),
                        } : r)))}>
                      Quitar
                    </button>
                  </div>
                ))}
                <div className="variant-row">
                  <label>Agregar varias de una vez (separadas por comas)
                    <input value={group.bulk}
                      placeholder="Ej. fresa, vainilla, napolitano"
                      onChange={(e) => setChoiceRows((rows) => rows.map(
                        (r, j) => (j === gi
                          ? { ...r, bulk: e.target.value } : r)))} />
                  </label>
                  <button type="button"
                    onClick={() => setChoiceRows((rows) => rows.map(
                      (r, j) => {
                        if (j !== gi) return r;
                        const names = r.bulk.split(',')
                          .map((n) => n.trim()).filter(Boolean)
                          .filter((n) => !r.options.some(
                            (o) => normalizeName(o.name)
                              === normalizeName(n)));
                        return {
                          ...r, bulk: '',
                          options: [...r.options, ...names.map((name) => ({
                            key: uid(), name, price: '0', available: true,
                          }))],
                        };
                      }))}>
                    Agregar lista
                  </button>
                  <button type="button"
                    onClick={() => setChoiceRows((rows) => rows.map(
                      (r, j) => (j === gi ? {
                        ...r,
                        options: [...r.options, {
                          key: uid(), name: '', price: '0', available: true,
                        }],
                      } : r)))}>
                    + Agregar opción
                  </button>
                </div>
              </div>
            ))}
            <button type="button"
              onClick={() => setChoiceRows((rows) => [...rows, {
                key: uid(), name: '', kitchenLabel: '', required: true,
                min: '1', max: '1', options: [], variantLimits: {},
                bulk: '',
              }])}>
              + Agregar grupo de elección
            </button>
            {choiceRows.some((g) => g.name.trim() !== ''
              && g.options.some((o) => o.name.trim() !== '')) && (() => {
              const previewGroups: ProductChoiceGroup[] = choiceRows
                .filter((g) => g.name.trim() !== '')
                .map((g, gi) => ({
                  id: g.key, tenantId: tenant.id,
                  productId: editing?.id ?? 'vista-previa',
                  name: g.name.trim(),
                  kitchenLabel: g.kitchenLabel.trim(),
                  required: g.required,
                  minSelections: g.required ? Number(g.min || 1) : 0,
                  maxSelections: Number(g.max || 1),
                  variantMax: Object.fromEntries(
                    Object.entries(g.variantLimits)
                      .filter(([, raw]) => raw.trim() !== '')
                      .map(([k, raw]) => [k, Number(raw)])),
                  options: g.options
                    .filter((o) => o.name.trim() !== '')
                    .map((o, oi) => ({
                      id: o.key, tenantId: tenant.id,
                      productId: editing?.id ?? 'vista-previa',
                      groupId: g.key, name: o.name.trim(),
                      price: Number(o.price || 0),
                      available: o.available, active: true, sortOrder: oi,
                    })),
                  active: true, sortOrder: gi,
                }));
              const namedVariants = variantRows
                .filter((v) => v.name.trim() !== '');
              const previewVariant = namedVariants.find(
                (v) => v.key === previewVariantKey) ?? namedVariants[0];
              const snapshotLabel = choiceSnapshotLabel(
                choiceSnapshot(previewGroups, previewSelections));
              return (
                <div className="choice-preview">
                  <strong>Así lo verá el cliente</strong>
                  {namedVariants.length > 0 && (
                    <div className="row wrap">
                      {namedVariants.map((v) => (
                        <button key={v.key} type="button"
                          className={previewVariant?.key === v.key
                            ? 'primary' : ''}
                          aria-pressed={previewVariant?.key === v.key}
                          onClick={() => {
                            setPreviewVariantKey(v.key);
                            setPreviewSelections([]);
                          }}>
                          {v.name.trim()}
                          {v.price ? ` · ${money(Number(v.price) || 0, tenant.currency)}` : ''}
                        </button>
                      ))}
                    </div>
                  )}
                  <ChoiceGroupSelector
                    groups={previewGroups}
                    variantId={previewVariant?.key ?? null}
                    selections={previewSelections}
                    formatPrice={(price) => money(price, tenant.currency)}
                    onChange={setPreviewSelections}
                  />
                  <p className="field-help">
                    {previewGroups.map((g) => choiceInstruction(
                      g, previewVariant?.key ?? null,
                      previewSelections.find((sel) => sel.groupId === g.id)
                        ?.optionIds.length ?? 0)).join(' · ')}
                    {snapshotLabel
                      ? ` En cocina: «${snapshotLabel}».`
                      : ' Toca opciones para probar.'}
                  </p>
                </div>
              );
            })()}
          </fieldset>

          {editing ? (
            <RecetaEditor ctx={ctx} product={editing} />
          ) : (
            <p className="field-help">
              Receta e ingredientes: guarda primero el producto y luego
              ábrelo para decir qué lleva (café, leche, pollo…) y cuánto.
            </p>
          )}

          <details>
            <summary>Datos de inventario y costo</summary>
            <label>Tipo
              <select name="kind" defaultValue={editing?.kind ?? 'producto'}>
                <option value="producto">Producto físico</option>
                <option value="servicio">Servicio</option>
              </select>
            </label>
            <label>Código interno (SKU)<input name="sku" defaultValue={editing?.sku} /></label>
            <label>Costo<input name="cost" type="number" min="0" step="0.01" defaultValue={editing?.cost ?? 0} /></label>
            <label>Existencias actuales
              <input name="stock" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={editing?.stock ?? 0} />
            </label>
            <label>Avisar cuando queden
              <input name="minStock" type="number" min="0" step="0.01" inputMode="decimal" defaultValue={editing?.minStock ?? 0} />
            </label>
            <label>Unidad<input name="unit" defaultValue={editing?.unit ?? 'pieza'} /></label>
            <label className="check">
              <input name="trackInventory" type="checkbox"
                defaultChecked={editing?.trackInventory !== false} />
              Llevar existencias de este producto terminado
            </label>
            <p className="field-help">
              Si tiene receta, normalmente se apaga: no guardas tazas de
              café ya hechas, se descuentan los ingredientes. Déjalo
              encendido para productos que compras ya hechos (pan dulce,
              refresco en lata).
            </p>
          </details>

          <div className="row wrap">
            <button className="primary">{editing ? 'Guardar cambios' : 'Agregar al ' + label.toLowerCase()}</button>
            <button type="button" onClick={closeEditor}>Cancelar</button>
          </div>
        </form>
      )}

      {grouped.map(({ category, items }) => (
        <div className="card" key={category.id || 'sin-categoria'}>
          <h3>{category.name}</h3>
          <div className="catalog-list">
            {items.map((p) => (
              <article key={p.id} className={`catalog-item${p.active ? '' : ' inactive'}${p.available ? '' : ' unavailable'}`}>
                <div className="catalog-item-main">
                  <CatalogThumb product={p} categoryName={category.name} />
                  <div className="catalog-item-body">
                    <strong>{p.name}</strong>
                    {p.description && <small className="muted">{p.description}</small>}
                    <span className="catalog-price">
                      {hasVariants(p) || activeChoiceGroups(p).length > 0
                        ? `desde ${money(fromPrice(p), tenant.currency)}`
                        : money(p.price, tenant.currency)}
                      {p.featured && (
                        <span className="badge featured-badge">
                          <Icon name="estrella" size={12} /> Destacado
                        </span>
                      )}
                      {!p.active && <span className="badge bad"> Desactivado</span>}
                    </span>
                    {p.kind === 'producto' && (
                      <small className="muted">
                        Existencias: {p.stock} {p.unit}
                        {p.minStock > 0 && p.stock <= p.minStock && <span className="alert"> · bajo</span>}
                      </small>
                    )}
                  </div>
                  <div className="catalog-item-actions">
                    <AvailabilitySwitch available={p.available} label={p.name}
                      disabled={!canEdit} onToggle={() => toggleProduct(p)} />
                    {canEdit && (
                      <span className="compact-actions">
                        <button type="button" aria-pressed={!!p.featured}
                          onClick={() => toggleFeatured(p)}>
                          {p.featured ? 'Quitar destacado' : 'Destacar'}
                        </button>
                        <button type="button" onClick={() => openEditor(p)}>Editar</button>
                        <button type="button" onClick={() => ctx.runRemote
                          ? void ctx.runRemote(
                            () => upsertProduct({ id: p.id, store_id: tenant.id, name: p.name, is_active: !p.active }),
                            p.active ? `«${p.name}» desactivado: ya no aparece en tu tienda pública.` : `«${p.name}» activado.`)
                          : ctx.mutate((d) => {
                            const x = d.products.find((y) => y.id === p.id)!;
                            x.active = !x.active;
                            audit(d, tenant.id, ctx.userId, x.active ? 'producto.activar' : 'producto.desactivar', `${p.name} (demo)`);
                          })}>
                          {p.active ? 'Desactivar' : 'Activar'}
                        </button>
                      </span>
                    )}
                  </div>
                </div>
                {activeVariants(p).length > 0 && (
                  <ul className="catalog-variants">
                    {activeVariants(p).map((v) => (
                      <li key={v.id} className={v.available ? '' : 'unavailable'}>
                        <span>{v.name} · <strong>{money(v.price, tenant.currency)}</strong></span>
                        <AvailabilitySwitch available={v.available}
                          label={`${p.name}, ${v.name}`} disabled={!canEdit}
                          onToggle={() => toggleVariant(p, v.id)} />
                      </li>
                    ))}
                  </ul>
                )}
                {activeChoiceGroups(p).length > 0 && (
                  <ul className="catalog-variants catalog-choices">
                    {activeChoiceGroups(p).map((g) => (
                      <li key={g.id}>
                        <span>
                          {g.name}
                          {g.required ? ' · obligatorio' : ' · opcional'}
                          {' · '}elige {g.minSelections === g.maxSelections
                            ? g.maxSelections
                            : `de ${g.minSelections} a ${g.maxSelections}`}
                          {Object.keys(g.variantMax ?? {}).length > 0
                            ? ` (${Object.entries(g.variantMax)
                              .map(([variantId, max]) => `${
                                activeVariants(p)
                                  .find((v) => v.id === variantId)?.name
                                ?? 'opción'}: hasta ${max}`).join(', ')})`
                            : ''}
                          {' · '}{g.options.map((o) => o.price > 0
                            ? `${o.name} +${money(o.price, tenant.currency)}`
                            : o.name).join(', ')}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                {activeExtras(p).length > 0 && (
                  <ul className="catalog-variants catalog-extras">
                    {activeExtras(p).map((e) => (
                      <li key={e.id} className={e.available ? '' : 'unavailable'}>
                        <span>+ {e.name} · <strong>+{money(e.price, tenant.currency)}</strong></span>
                        <AvailabilitySwitch available={e.available}
                          label={`Extra ${e.name} de ${p.name}`} disabled={!canEdit}
                          onToggle={() => toggleExtra(p, e.id)} />
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            ))}
          </div>
        </div>
      ))}

      {visible.length === 0 && (
        <div className="card empty-state">
          <span className="empty-ico"><Icon name="productos" size={36} /></span>
          <strong>{products.length === 0
            ? `Tu ${label.toLowerCase()} está vacío`
            : 'Nada coincide con tu búsqueda'}</strong>
          <p>{products.length === 0
            ? `Agrega tu primer ${catalogItemLabel(tenant.sector)} o importa tu ${label.toLowerCase()} desde un CSV con la plantilla. Después aparecerá en el punto de venta y en tu tienda pública.`
            : 'Prueba con otro nombre o elige la categoría «Todo».'}</p>
        </div>
      )}

      {canEdit && <CategoryForm ctx={ctx} />}
    </section>
  );
}

function CatalogThumb({ product, categoryName }: {
  product: Product; categoryName: string;
}) {
  const image = useResolvedImage(product.imageUrl ?? null);
  return (
    <span className="catalog-thumb" aria-hidden="true">
      {image
        ? <img src={image} alt="" loading="lazy" decoding="async" />
        : <Icon name={iconForCategory(categoryName)} size={24} />}
    </span>
  );
}

function EditorPreviewThumb({ imageValue, icon }: {
  imageValue: string; icon: string;
}) {
  const image = useResolvedImage(imageValue || null);
  return (
    <span className="arranque-preview-thumb" aria-hidden="true">
      {image
        ? <img src={image} alt="" loading="lazy" decoding="async" />
        : <Icon name={icon} size={26} />}
    </span>
  );
}

function CategoryPhoto({ ctx, category }: {
  ctx: Ctx;
  category: { id: string; name: string; imageUrl?: string };
}) {
  const [value, setValue] = useState(category.imageUrl ?? '');
  const save = (next: string) => {
    setValue(next);
    if (ctx.runRemote) {
      void ctx.runRemote(
        () => upsertCategory({
          id: category.id, store_id: ctx.tenant.id, name: category.name,
          image_url: next || null,
        }),
        next
          ? `Foto de «${category.name}» guardada.`
          : `«${category.name}» quedó sin foto: se verá su icono.`,
      ).then((ok) => {
        if (ok && category.imageUrl && category.imageUrl !== next) {
          void deleteStoreImage(category.imageUrl);
        }
        if (!ok) setValue(category.imageUrl ?? '');
      });
      return;
    }
    if (ctx.mutate((d) => {
      const target = d.categories.find((c) => c.id === category.id);
      if (target) target.imageUrl = next || undefined;
    })) ctx.notify(`Foto de «${category.name}» guardada (demo).`);
  };
  return (
    <ImageUploadField
      label={`Foto de ${category.name}`}
      value={value} onChange={save}
      storeId={ctx.tenant.id} kind="categorias"
      demo={ctx.source === 'demo'}
      icon={iconForCategory(category.name)}
    />
  );
}

function CategoryForm({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const categories = scoped(db, user, tenant.id, db.categories)
    .filter((c) => c.active);
  const [newImage, setNewImage] = useState('');
  return (
    <div className="card">
      <h3>Categorías</h3>
      <p className="muted small">
        El cliente las ve como carrusel arriba de tu menú, con su foto o
        con un icono según el nombre.
      </p>
      {categories.length > 0 && (
        <div className="category-photo-list">
          {categories.map((category) => (
            <CategoryPhoto key={category.id} ctx={ctx} category={category} />
          ))}
        </div>
      )}
      <form className="form" onSubmit={(e) => {
        e.preventDefault();
        const name = String(new FormData(e.currentTarget).get('name')).trim();
        if (!name) return;
        if (ctx.runRemote) {
          void ctx.runRemote(
            () => upsertCategory({
              store_id: ctx.tenant.id, name,
              ...(newImage ? { image_url: newImage } : {}),
            }),
            `Categoría «${name}» creada.`,
          ).then((ok) => {
            if (ok) {
              (e.target as HTMLFormElement).reset();
              setNewImage('');
            }
          });
          return;
        }
        if (ctx.mutate((d) => {
          d.categories.push({
            id: uid(), tenantId: ctx.tenant.id, name, active: true,
            imageUrl: newImage || undefined,
          });
        })) {
          (e.target as HTMLFormElement).reset();
          setNewImage('');
          ctx.notify(`Categoría «${name}» creada (demo).`);
        }
      }}>
        <label>Nueva categoría<input name="name" required maxLength={120} /></label>
        <ImageUploadField
          label="Foto de la categoría (opcional)"
          value={newImage} onChange={setNewImage}
          storeId={tenant.id} kind="categorias"
          demo={ctx.source === 'demo'}
        />
        <button className="primary">Crear categoría</button>
      </form>
    </div>
  );
}
