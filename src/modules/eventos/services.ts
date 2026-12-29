// Frontera de datos de eventos (Bloque F): configuración, venta en
// taquilla, validación de acceso y cobro por RPC validadas de la
// migración 020; estados/cancelación por el motor de operaciones.
export {
  acknowledgePublicRequest as acknowledgeBooking,
  applyEventTemplate,
  cancelOperation as cancelOperationRemote,
  createManualEventOrder,
  payOperationRemote,
  registerPartialPayment,
  saveEvent,
  saveEventSession,
  saveEventSettings,
  saveEventTicketType,
  transitionOperation as transitionOperationRemote,
  updateEventPrivateNote,
  updateStore,
  validateEventAccess,
} from '../../infrastructure/supabaseRepository';
