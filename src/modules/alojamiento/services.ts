// Frontera de datos de alojamiento (Bloque F): configuración,
// reservaciones y anticipo/saldo por RPC validadas de la migración 020;
// estados/cancelación por el motor de operaciones existente.
export {
  acknowledgePublicRequest as acknowledgeBooking,
  applyLodgingTemplate,
  cancelOperation as cancelOperationRemote,
  createManualLodgingReservation,
  deleteLodgingBlock,
  payOperationRemote,
  registerPartialPayment,
  saveLodgingBlock,
  saveLodgingSettings,
  saveLodgingUnit,
  transitionOperation as transitionOperationRemote,
  updateLodgingPrivateNote,
  updateStore,
} from '../../infrastructure/supabaseRepository';
