// Frontera de datos del módulo Menú/Catálogo e inventario: las escrituras
// reales pasan por el repositorio Supabase existente (RLS products.write) y
// las RPC save_catalog_product / import_catalog (migración 010); la demo
// escribe con ctx.mutate, siempre etiquetada. Si cambia una tabla/RPC, se
// ajusta aquí.
export {
  adjustInventory as adjustInventoryRemote,
  importCatalog,
  saveRecipe,
  setRecipeStockPolicy,
  saveCatalogProduct,
  upsertCategory,
  upsertProduct,
  upsertProductExtra,
  upsertProductVariant,
} from '../../infrastructure/supabaseRepository';
