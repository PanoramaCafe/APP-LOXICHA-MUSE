// Errores en español accionable para toda la app.
//
// Las RPC de la base ya lanzan mensajes en español pensados para la
// persona («Ya enviaste varios pedidos recientes…»): esos se conservan.
// Lo que NUNCA debe verse es el error crudo de red/Auth/PostgREST en
// inglés o con nombres internos («Failed to fetch», «JWT expired»,
// «duplicate key value violates unique constraint…»). Aquí se traduce a
// qué pasó y qué hacer, sin inventar que algo se guardó.

const TECHNICAL = new RegExp([
  'failed to fetch', 'networkerror', 'load failed', 'fetch failed',
  'jwt', 'token.*expired', 'session.*expired', 'invalid.*token',
  'duplicate key', 'unique constraint', 'foreign key', 'violates',
  'permission denied', 'row-level security', 'rls', 'policy',
  'does not exist', 'schema cache', 'relation .* does not',
  'function .* does not', 'syntax error', 'invalid input syntax',
  'null value in column', 'check constraint', 'postgrest', 'pgrst',
  'supabase', 'undefined', 'cannot read propert', 'typeerror',
  'internal server error', 'bad gateway', 'service unavailable',
].join('|'), 'i');

/** ¿El mensaje ya viene en español para la persona (RPC de la base)? */
export function looksLikeSpanishUserMessage(message: string): boolean {
  if (!message || message.length > 400) return false;
  if (TECHNICAL.test(message)) return false;
  // Señales de español: acentos/ñ/¿/¡ o palabras funcionales frecuentes.
  return /[áéíóúñ¿¡]/i.test(message)
    || /\b(no|tu|tus|el|la|los|las|de|del|para|con|sin|ya|este|esta|vuelve|revisa|inténtalo|intenta|espera|agrega|elige|escribe|selecciona)\b/i
      .test(message);
}

export function friendlyError(
  error: unknown,
  fallback = 'No se pudo completar la acción. Inténtalo de nuevo.',
): string {
  const message = error instanceof Error ? error.message : String(error ?? '');
  const m = message.toLowerCase();

  if (/failed to fetch|networkerror|load failed|fetch failed|network request failed/.test(m)
    || (typeof navigator !== 'undefined' && !navigator.onLine
      && /fetch|network/.test(m))) {
    return 'No se pudo conectar. Revisa tu conexión e inténtalo de nuevo; '
      + 'si estabas enviando algo, no se duplicará al reintentar.';
  }
  if (/jwt|token.*expired|session.*expired|invalid.*token|refresh token/.test(m)) {
    return 'Tu sesión venció. Vuelve a iniciar sesión para continuar; '
      + 'tus datos guardados no se perdieron.';
  }
  if (/duplicate key|unique constraint|already exists/.test(m)) {
    return 'Eso ya existe con esos datos. Revisa si ya lo habías guardado '
      + 'antes de volver a intentarlo.';
  }
  if (/permission denied|row-level security|not authorized|unauthorized|forbidden/.test(m)) {
    return 'Tu cuenta no tiene permiso para hacer eso en este '
      + 'establecimiento. Pide a la persona propietaria que revise tu acceso.';
  }
  if (/does not exist|schema cache|relation .* does not|function .* does not/.test(m)) {
    return 'Esa parte aún no está activada en el servidor. Inténtalo más '
      + 'tarde; el resto de la app sigue funcionando.';
  }
  if (/rate limit|too many requests|429/.test(m)) {
    return 'Demasiados intentos en poco tiempo. Espera unos minutos e '
      + 'inténtalo de nuevo.';
  }
  if (looksLikeSpanishUserMessage(message)) return message;
  return fallback;
}

/** Mensaje específico para cuando la sesión ya no es válida. */
export const SESSION_EXPIRED_MESSAGE =
  'Tu sesión venció o se cerró en otro dispositivo. Vuelve a iniciar '
  + 'sesión para continuar; tus datos guardados no se perdieron.';
