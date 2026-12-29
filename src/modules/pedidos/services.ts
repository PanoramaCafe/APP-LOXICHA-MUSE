// Frontera de datos del módulo pedidos/cocina (operaciones del motor
// transversal; incluye solicitudes públicas del marketplace ya creadas).
export {
  cancelOperation as cancelOperationRemote,
  createOperation,
  payOperationRemote,
  refundOperationRemote,
  transitionOperation as transitionOperationRemote,
  upsertProduct,
} from '../../infrastructure/supabaseRepository';
