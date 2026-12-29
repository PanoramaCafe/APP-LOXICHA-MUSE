// Formato y errores compartidos dentro del módulo marketplace.
export const money = (value: number): string =>
  value.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });

export function friendlyError(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  if (/marketplace_|create_public_request|get_public_request_status|relation|does not exist|schema cache/i.test(message)) {
    return 'El marketplace aún no está activado en el servidor. Inténtalo más tarde.';
  }
  if (/fetch|network|failed/i.test(message)) {
    return 'No se pudo conectar. Revisa tu conexión e inténtalo de nuevo.';
  }
  return 'No se pudieron cargar las tiendas. Inténtalo de nuevo.';
}
