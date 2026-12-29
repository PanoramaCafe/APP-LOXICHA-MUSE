// Frontera de datos del módulo pedidos/cocina (operaciones del motor
// transversal; incluye pedidos de clientes del marketplace ya creados,
// atención de la alarma y cobro registrado conectado a caja).
export {
  acknowledgePublicRequest as acknowledgeOrder,
  cancelOperation as cancelOperationRemote,
  createOperation,
  listUnacknowledgedOrders,
  payOperationRemote,
  refundOperationRemote,
  transitionOperation as transitionOperationRemote,
  upsertProduct,
  upsertRestaurantTable,
} from '../../infrastructure/supabaseRepository';
