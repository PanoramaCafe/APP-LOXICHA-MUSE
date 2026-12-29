// Frontera de datos del módulo ventas/POS (RPC confirm_sale/cancel_operation
// del repositorio existente; demo por ctx.mutate).
export {
  cancelOperation as cancelOperationRemote,
  confirmSale,
} from '../../infrastructure/supabaseRepository';
