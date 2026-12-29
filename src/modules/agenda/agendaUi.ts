// Ayudas de presentación de la agenda (panel y tienda pública comparten
// etiquetas del dominio; aquí solo formato de fecha/hora en español).
import { localDateKey } from '../../domain/agenda';

export const fmtAppointmentDay = (dateKey: string): string => {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('es-MX', {
    weekday: 'long', day: 'numeric', month: 'long',
  });
};

export const fmtAppointmentWhen = (iso: string): string =>
  new Date(iso).toLocaleString('es-MX', {
    weekday: 'short', day: 'numeric', month: 'short',
    hour: 'numeric', minute: '2-digit',
  });

export const fmtTime = (iso: string): string =>
  new Date(iso).toLocaleTimeString('es-MX', {
    hour: 'numeric', minute: '2-digit',
  });

export const dateKeyOfIso = (iso: string): string =>
  localDateKey(new Date(iso));

export const PAY_METHOD_LABEL: Record<string, string> = {
  efectivo: 'Efectivo al atender',
  tarjeta: 'Tarjeta en terminal del negocio',
  transferencia: 'Transferencia directa (verificar)',
  otro: 'Otro',
};

export const newIdempotencyKey = (prefix: string): string =>
  `${prefix}-${globalThis.crypto?.randomUUID
    ? globalThis.crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`}`;
