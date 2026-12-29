import { describe, expect, it } from 'vitest';
import {
  CHOICE_PATTERNS, MENU_TEMPLATES, menuSetupSteps,
  productHasPrice, publicationChecklist, templateById,
  templateToImportPlan,
} from '../src/modules/productos/arranque';
import { applyImportPlanDemo } from '../src/modules/productos/catalogo';
import {
  featuredProducts, mapMarketProduct, mapMarketStore, storePromotions,
  type MarketProduct, type MarketPromotion, type MarketStore,
} from '../src/infrastructure/marketplace';
import {
  buildMediaPath, parseStorageRef, scaledDimensions, storageRef,
  validateImageMeta,
} from '../src/infrastructure/media';
import { iconForCategory, iconForSector } from '../src/shared/categoryIcon';
import type { Category, DB, Product, Tenant } from '../src/domain/types';

const tenant = (patch: Partial<Tenant> = {}): Tenant => ({
  id: 't1', name: 'Negocio nuevo', sector: 'cafeteria',
  municipality: 'San Agustín Loxicha', state: 'Oaxaca', currency: 'MXN',
  timezone: 'America/Mexico_City', taxRate: 0, demo: false,
  planId: 'basico', schedule: '', phone: '',
  isPublic: false, isOpen: false, acceptsPublicRequests: false,
  publicPaymentMethods: [], offersDelivery: false, offersPickup: false,
  offersDineIn: false, prepTimeMinutes: null,
  contactPhone: '', contactWhatsapp: '',
  ...patch,
});

const product = (patch: Partial<Product> = {}): Product => ({
  id: 'p1', tenantId: 't1', categoryId: 'c1', name: 'Café',
  description: '', kind: 'producto', sku: '', price: 35, cost: 0,
  stock: 0, minStock: 0, unit: 'pieza', available: true, active: true,
  variants: [], extras: [], choiceGroups: [],
  ...patch,
});

const category = (patch: Partial<Category> = {}): Category => ({
  id: 'c1', tenantId: 't1', name: 'Bebidas', active: true, ...patch,
});

describe('plantillas de arranque por giro', () => {
  it('hay cafetería, restaurante, taquería, comida rápida y pizzería', () => {
    expect(MENU_TEMPLATES.map((t) => t.id)).toEqual([
      'cafeteria', 'restaurante', 'taqueria', 'fast-food', 'pizza',
    ]);
  });

  it('todo nace en $0 y no disponible (nadie vende a $0 por accidente)', () => {
    for (const template of MENU_TEMPLATES) {
      const { plan } = templateToImportPlan(template, [], []);
      expect(plan.products.length).toBeGreaterThan(0);
      for (const entry of plan.products) {
        expect(entry.price).toBe(0);
        expect(entry.available).toBe(false);
        expect(entry.productId).toBeNull();
        for (const variant of entry.variants) {
          expect(variant.price).toBe(0);
          expect(variant.available).toBe(false);
        }
        for (const extra of entry.extras) expect(extra.price).toBe(0);
        for (const group of entry.choiceGroups) {
          for (const option of group.options) expect(option.price).toBe(0);
        }
      }
    }
  });

  it('cafetería trae los patrones: salsas según tamaño, dippear, base y sabor', () => {
    const { plan } = templateToImportPlan(
      templateById('cafeteria')!, [], []);
    const byName = new Map(plan.products.map((p) => [p.product, p]));
    const alitas = byName.get('Alitas')!;
    expect(alitas.variants.map((v) => v.name))
      .toEqual(['5 piezas', '7 piezas', '10 piezas']);
    expect(alitas.choiceGroups[0].variantLimits).toEqual([
      { variantName: '5 piezas', max: 1 },
      { variantName: '7 piezas', max: 2 },
      { variantName: '10 piezas', max: 2 },
    ]);
    expect(byName.get('Tenders')!.choiceGroups[0].name)
      .toContain('dippear');
    for (const name of ['Crepa dulce', 'Waffle', 'Hot cakes']) {
      const group = byName.get(name)!.choiceGroups[0];
      expect(group.name).toBe('Elige tu base');
      expect(group.max).toBe(2);
      expect(group.required).toBe(true);
    }
    for (const name of ['Helado', 'Malteadas']) {
      const group = byName.get(name)!.choiceGroups[0];
      expect(group.name).toBe('Elige tu sabor');
      expect(group.min).toBe(1);
      expect(group.max).toBe(1);
    }
    // Extras con +$ nacen en $0 para que el dueño ponga su precio.
    expect(byName.get('Tortas')!.extras.map((e) => e.name))
      .toEqual(['chorizo extra', 'queso extra']);
  });

  it('respeta las categorías elegidas y salta productos existentes', () => {
    const existing = [category({ name: 'Bebidas calientes' })];
    const products = [product({ name: 'Café americano' })];
    const { plan, skipped } = templateToImportPlan(
      templateById('cafeteria')!, existing, products,
      ['Bebidas calientes', 'Postres']);
    expect(plan.products.every((p) => ['Bebidas calientes', 'Postres']
      .includes(p.category))).toBe(true);
    expect(skipped).toEqual(['Bebidas calientes · Café americano']);
    expect(plan.products.some((p) => p.product === 'Café americano'))
      .toBe(false);
    // La categoría existente se reutiliza; la nueva se crea.
    expect(plan.products.find((p) => p.category === 'Bebidas calientes')
      ?.categoryId).toBe('c1');
    expect(plan.summary.newCategories).toBe(1);
  });

  it('aplicar la plantilla en demo crea el menú apagado y editable', () => {
    const db = {
      categories: [], products: [],
    } as unknown as DB;
    const { plan } = templateToImportPlan(
      templateById('taqueria')!, [], []);
    applyImportPlanDemo(db, 't1', plan);
    expect(db.categories.map((c) => c.name))
      .toEqual(['Tacos', 'Tortas', 'Bebidas']);
    const tacos = db.products.find((p) => p.name === 'Tacos')!;
    expect(tacos.available).toBe(false);
    expect(tacos.price).toBe(0);
    expect(tacos.variants.map((v) => v.name))
      .toEqual(['pastor', 'bistec', 'chorizo', 'suadero']);
    const agua = db.products.find((p) => p.name === 'Agua fresca')!;
    expect(agua.choiceGroups?.[0].options.map((o) => o.name))
      .toContain('jamaica');
  });
});

describe('patrones de elección documentados', () => {
  it('salsas según tamaño, dippear, base máximo 2 y sabor mismo precio', () => {
    const byId = new Map(CHOICE_PATTERNS.map((p) => [p.id, p]));
    expect(byId.get('salsas-segun-tamano')?.max).toBe(2);
    expect(byId.get('salsas-segun-tamano')?.variantLimitHint)
      .toContain('5 piezas');
    expect(byId.get('salsa-dippear')?.groupName).toContain('dippear');
    expect(byId.get('base-crepa-waffle')?.max).toBe(2);
    expect(byId.get('base-crepa-waffle')?.options).toContain('Nutella');
    expect(byId.get('sabor-mismo-precio')?.max).toBe(1);
    for (const pattern of CHOICE_PATTERNS) {
      expect(pattern.required).toBe(true);
      expect(pattern.options.length).toBeGreaterThan(1);
    }
  });
});

describe('pasos y checklist de publicación', () => {
  it('negocio en blanco: ningún paso listo y checklist bloquea', () => {
    const steps = menuSetupSteps(tenant(), [], []);
    expect(steps.map((s) => s.title)).toEqual([
      'Crea tus categorías',
      'Agrega tus productos o grupos',
      'Pon tus precios',
      'Extras y elecciones del cliente',
      'Enciende lo que sí vendes hoy',
      'Revisa cómo lo verá el cliente',
      'Publica y abre tu tienda',
    ]);
    expect(steps.every((s) => !s.done)).toBe(true);
    const checklist = publicationChecklist(tenant(), [], []);
    expect(checklist.ready).toBe(false);
    expect(checklist.blocking.map((i) => i.id)).toContain('menu');
    expect(checklist.blocking.map((i) => i.id)).toContain('abierto');
    // Fotos y contacto no bloquean: se ocultan si faltan.
    expect(checklist.items.find((i) => i.id === 'fotos')?.status)
      .toBe('opcional');
    expect(checklist.items.find((i) => i.id === 'contacto')?.status)
      .toBe('opcional');
  });

  it('producto disponible en $0 bloquea por precios y lo nombra', () => {
    const checklist = publicationChecklist(
      tenant({
        isPublic: true, isOpen: true, acceptsPublicRequests: true,
        publicPaymentMethods: ['efectivo'], offersPickup: true,
      }),
      [category()],
      [product({ name: 'Tortas', price: 0 })],
    );
    const precios = checklist.items.find((i) => i.id === 'precios')!;
    expect(precios.status).toBe('pendiente');
    expect(precios.detail).toContain('Tortas');
    expect(checklist.ready).toBe(false);
  });

  it('negocio listo: checklist en verde con datos reales', () => {
    const checklist = publicationChecklist(
      tenant({
        isPublic: true, isOpen: true, acceptsPublicRequests: true,
        publicPaymentMethods: ['efectivo', 'tarjeta'],
        offersDelivery: true, offersPickup: true,
        contactWhatsapp: '9511234567',
        coverImageUrl: 'storage://store-media/t1/portada/x.webp',
      }),
      [category()],
      [product()],
    );
    expect(checklist.ready).toBe(true);
    expect(checklist.blocking).toEqual([]);
    expect(menuSetupSteps(
      tenant({ isPublic: true, isOpen: true, acceptsPublicRequests: true }),
      [category()], [product()],
    ).filter((s) => s.done).length).toBeGreaterThanOrEqual(5);
  });

  it('productHasPrice mira variantes disponibles', () => {
    expect(productHasPrice(product({ price: 0 }))).toBe(false);
    expect(productHasPrice(product())).toBe(true);
    expect(productHasPrice(product({
      price: 0,
      variants: [{
        id: 'v1', tenantId: 't1', productId: 'p1', name: 'grande',
        price: 60, available: true, active: true, sortOrder: 0,
      }],
    }))).toBe(true);
  });
});

const marketProduct = (patch: Partial<MarketProduct>): MarketProduct => ({
  id: 'p', storeId: 's', categoryId: null, name: 'Platillo',
  description: '', kind: 'producto', price: 50, unit: 'pieza',
  imageUrl: null, available: true, variants: [], extras: [],
  ...patch,
});

describe('destacados y promociones del cliente', () => {
  it('destacados: solo marcados por el negocio y disponibles', () => {
    const items = featuredProducts([
      marketProduct({ id: 'a', featured: true }),
      marketProduct({ id: 'b', featured: true, available: false }),
      marketProduct({ id: 'c' }),
      marketProduct({ id: 'd', featured: false }),
    ]);
    expect(items.map((p) => p.id)).toEqual(['a']);
    expect(featuredProducts([marketProduct({})])).toEqual([]);
  });

  it('promociones de inicio: solo vigentes y de comida', () => {
    const store = (patch: Partial<MarketStore>): MarketStore => ({
      id: 's1', slug: 'cafe', name: 'Café', accentColor: null,
      sector: 'cafeteria', municipality: null, locality: null,
      state: null, description: '', schedule: null, isOpen: true,
      acceptsPublicRequests: true, paymentMethods: ['efectivo'],
      offersDelivery: false, deliveryFee: 0, deliveryMinimum: 0,
      deliveryZones: '', offersPickup: true, offersDineIn: false,
      prepTimeMinutes: null, contactPhone: null, contactWhatsapp: null,
      ...patch,
    });
    const promo = (patch: Partial<MarketPromotion>): MarketPromotion => ({
      id: 'pr1', storeId: 's1', name: 'Promo', description: '',
      discountType: 'porcentaje', discountValue: 10,
      startsAt: null, endsAt: null, ...patch,
    });
    const result = storePromotions(
      [store({}), store({ id: 's2', slug: 'papel', sector: 'papeleria' })],
      [
        promo({}),
        promo({ id: 'pr2', storeId: 's2' }),
        promo({ id: 'pr3', endsAt: '2020-01-01T00:00:00Z' }),
      ],
      new Date('2026-12-29T12:00:00Z'),
    );
    expect(result.map((p) => p.id)).toEqual(['pr1']);
    expect(result[0].storeName).toBe('Café');
  });

  it('mapea portada/logo/destacado y tolera filas sin migración 014', () => {
    const withMedia = mapMarketStore({
      id: 's', slug: 'cafe', name: 'Café',
      cover_image_url: 'storage://store-media/s/portada/x.webp',
      logo_image_url: 'https://ejemplo.mx/logo.png',
    });
    expect(withMedia.coverImageUrl).toContain('storage://');
    expect(withMedia.logoImageUrl).toContain('https://');
    const without = mapMarketStore({ id: 's', slug: 'cafe', name: 'Café' });
    expect(without.coverImageUrl).toBeNull();
    expect(mapMarketProduct({ id: 'p', is_featured: true }).featured)
      .toBe(true);
    expect(mapMarketProduct({ id: 'p' }).featured).toBe(false);
  });
});

describe('fotos: referencias, validación y compresión', () => {
  it('referencia interna ida y vuelta; URL externa no es referencia', () => {
    const path = buildMediaPath('tienda-1', 'productos', 'webp', 'abc');
    expect(path).toBe('tienda-1/productos/abc.webp');
    expect(parseStorageRef(storageRef(path))).toBe(path);
    expect(parseStorageRef('https://ejemplo.mx/foto.jpg')).toBeNull();
    expect(parseStorageRef('storage://otro-bucket/x.webp')).toBeNull();
    expect(parseStorageRef('storage://store-media/../secreto')).toBeNull();
    expect(parseStorageRef(null)).toBeNull();
  });

  it('valida tipo y tamaño con mensajes en español', () => {
    expect(validateImageMeta({ type: 'image/jpeg', size: 1000 }))
      .toBeNull();
    expect(validateImageMeta({ type: 'image/gif', size: 1000 }))
      .toContain('JPG, PNG o WebP');
    expect(validateImageMeta({ type: 'image/png', size: 9 * 1024 * 1024 }))
      .toContain('8 MB');
    expect(validateImageMeta({ type: 'image/png', size: 0 }))
      .toContain('vacía');
  });

  it('redimensiona conservando proporción y sin agrandar', () => {
    expect(scaledDimensions(2000, 1000, 1000))
      .toEqual({ width: 1000, height: 500 });
    expect(scaledDimensions(400, 300, 1000))
      .toEqual({ width: 400, height: 300 });
    expect(scaledDimensions(0, 0, 1000)).toEqual({ width: 0, height: 0 });
  });

  it('sin foto: icono de categoría, nunca una letra', () => {
    expect(iconForCategory('Bebidas calientes')).toBe('cafe');
    expect(iconForCategory('Tacos')).toBe('taco');
    expect(iconForCategory('Pizzas')).toBe('pizza');
    expect(iconForCategory('Hamburguesas')).toBe('hamburguesa');
    expect(iconForCategory('Postres')).toBe('postre');
    expect(iconForCategory('Helados')).toBe('helado');
    expect(iconForCategory('Categoría rara')).toBe('gastronomia');
    expect(iconForSector('cafeteria')).toBe('cafe');
  });
});
