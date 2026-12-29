// Frontera de datos del módulo productos/inventario: las escrituras reales
// pasan por el repositorio Supabase existente (sin duplicar lógica) y las
// de demo por ctx.mutate. Si cambia una tabla/RPC, se ajusta aquí.
export {
  adjustInventory as adjustInventoryRemote,
  upsertCategory,
  upsertProduct,
} from '../../infrastructure/supabaseRepository';
