// Frontera de datos del módulo clientes/lealtad del negocio (clientes
// privados de la tienda; no confundir con la cuenta de cliente de
// plataforma de src/modules/cuenta-cliente).
export {
  upsertCustomer,
  upsertLoyaltyCard,
} from '../../infrastructure/supabaseRepository';
