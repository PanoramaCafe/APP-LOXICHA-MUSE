// Frontera de datos del módulo agenda (Bloque E): configuración y citas
// por RPC validadas de la migración 019; estados/cobro por el motor de
// operaciones existente (sin duplicar cobros ni caja).
export {
  acknowledgePublicRequest as acknowledgeAppointment,
  applyAgendaTemplate,
  cancelOperation as cancelOperationRemote,
  createManualAppointment,
  deleteProfessionalBlock,
  payOperationRemote,
  rescheduleAppointment,
  saveAgendaSettings,
  saveAppointmentService,
  saveProfessional,
  saveProfessionalBlock,
  saveProfessionalSchedule,
  transitionOperation as transitionOperationRemote,
  updateAppointmentPrivateNote,
  updateStore,
} from '../../infrastructure/supabaseRepository';
