import { describe, expect, it } from 'vitest';
import {
  applyImportPlanDemo, parseImportCsv, planImport,
} from '../src/modules/productos/catalogo';
import {
  dedupeMarketProducts,
  type MarketCategory, type MarketProduct,
} from '../src/infrastructure/marketplace';
import type { Category, DB, Product } from '../src/domain/types';
import marketplacePageTsx from '../src/modules/marketplace/Marketplace.tsx?raw';
import marketplaceCardsTsx from '../src/modules/marketplace/cards.tsx?raw';
// Las tarjetas compartidas viven en cards.tsx (rendimiento: la primera
// pantalla no arrastra todo Marketplace.tsx).
const marketplaceTsx = marketplacePageTsx + marketplaceCardsTsx;
import { readFileSync } from 'node:fs';
const marketplaceCss = readFileSync(
  new URL('../src/modules/marketplace/Marketplace.css', import.meta.url),
  'utf8');

const category = (patch: Partial<Category> = {}): Category => ({
  id: 'c1', tenantId: 't1', name: 'Bebidas', active: true, ...patch,
});
const product = (patch: Partial<Product> = {}): Product => ({
  id: 'p1', tenantId: 't1', categoryId: 'c1', name: 'Agua de jamaica',
  description: '', kind: 'producto', sku: '', price: 30, cost: 0,
  stock: 0, minStock: 0, unit: 'pieza', available: true, active: true,
  variants: [], extras: [], choiceGroups: [], ...patch,
});
const marketProduct = (
  patch: Partial<MarketProduct> = {},
): MarketProduct => ({
  id: 'p1', storeId: 's1', categoryId: 'c1', name: 'Agua de jamaica',
  description: '', kind: 'producto', price: 30, unit: 'pieza',
  imageUrl: null, available: true, variants: [], extras: [],
  choiceGroups: [], ...patch,
});

describe('reimportación sin duplicados', () => {
  it('el plan casa por categoría+nombre y elige el duplicado más completo', () => {
    const categories = [
      category({ id: 'c-simple', name: 'Bebidas' }),
      category({ id: 'c-completa', name: 'bebidas' }),
    ];
    const products = [
      product({ id: 'simple', categoryId: 'c-simple' }),
      product({
        id: 'completo', categoryId: 'c-completa', featured: true,
        imageUrl: 'https://example.com/jamaica.webp',
        variants: [{
          id: 'v1', tenantId: 't1', productId: 'completo', name: 'Grande',
          price: 40, available: true, active: true, sortOrder: 0,
        }],
      }),
    ];
    const parsed = parseImportCsv([
      'categoria,producto,descripcion,precio,disponible,variante,precio_variante,disponible_variante',
      'BEBIDAS,AGUA DE JAMAICA,,32,si,grande,42,si',
    ].join('\n'));
    const plan = planImport(parsed, categories, products);
    expect(plan.summary.newProducts).toBe(0);
    expect(plan.summary.updatedProducts).toBe(1);
    expect(plan.products[0].productId).toBe('completo');
    expect(plan.products[0].variants[0].variantId).toBe('v1');
  });

  it('la demo sin id actualiza en vez de crear otro producto', () => {
    const db = {
      categories: [category()],
      products: [product()],
    } as unknown as DB;
    const parsed = parseImportCsv([
      'categoria,producto,descripcion,precio,disponible',
      'bebidas,agua de jamaica,,32,si',
    ].join('\n'));
    const plan = planImport(parsed, [], []);
    plan.products[0].productId = null;
    plan.products[0].categoryId = null;
    applyImportPlanDemo(db, 't1', plan);
    expect(db.categories).toHaveLength(1);
    expect(db.products).toHaveLength(1);
    expect(db.products[0].price).toBe(32);
  });

  it('la vista pública muestra una vez el duplicado más completo', () => {
    const categories: MarketCategory[] = [
      { id: 'c1', storeId: 's1', name: 'Bebidas', sortOrder: 0 },
      { id: 'c2', storeId: 's1', name: 'bebidas', sortOrder: 1 },
    ];
    const result = dedupeMarketProducts([
      marketProduct({ id: 'simple' }),
      marketProduct({
        id: 'completo', categoryId: 'c2', featured: true,
        variants: [{
          id: 'v1', productId: 'completo', storeId: 's1', name: 'Grande',
          price: 40, available: true, sortOrder: 0,
        }],
      }),
      marketProduct({ id: 'unico', name: 'Tenders' }),
    ], categories);
    expect(result.map((p) => p.id)).toEqual(['completo', 'unico']);
  });
});

describe('presentación sin foto', () => {
  it('producto, portada, logo y categoría conservan icono visible', () => {
    expect(marketplaceTsx).toContain('market-thumb');
    expect(marketplaceTsx).toContain('no-photo');
    expect(marketplaceTsx).toContain('market-cover-icon');
    expect(marketplaceTsx).toContain('market-logo');
    expect(marketplaceTsx).toContain('iconForCategory');
    expect(marketplaceTsx).toContain('iconForSector');
  });

  it('el CSS reserva el cuadro derecho y la portada cálida', () => {
    expect(marketplaceCss).toContain('.market-product-side');
    expect(marketplaceCss).toContain('min-width: 88px');
    expect(marketplaceCss).toContain('.market-thumb svg');
    expect(marketplaceCss).toContain('.market-cover-icon');
    expect(marketplaceCss).toContain('background: var(--cafe-100)');
    expect(marketplaceCss).toContain('.market-logo svg');
  });
});
