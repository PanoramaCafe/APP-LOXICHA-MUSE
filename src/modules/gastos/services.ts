// Frontera de datos del módulo gastos (Bloque C, migración 017).
export {
  cancelExpense, registerExpense, registerRecurringExpense,
  upsertExpenseCategory, upsertRecurringExpense,
} from '../../infrastructure/supabaseRepository';
