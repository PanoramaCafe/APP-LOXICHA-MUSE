// Búsqueda tolerante en español (Bloque H): acentos, mayúsculas, errores
// comunes de escritura y sinónimos de giro. Lógica pura y probada; la usan
// la primera pantalla de comida, el marketplace entre establecimientos y
// el buscador dentro de cada tienda. Sin servidor de búsqueda: el
// catálogo público municipal es chico y se filtra en el teléfono.

/** Minúsculas sin acentos ni signos, espacios colapsados. */
export function normalizeSearchText(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ñ/g, 'n')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const searchTokens = (value: string): string[] =>
  normalizeSearchText(value).split(' ').filter(Boolean);

/**
 * Errores y formas comunes → forma del catálogo. Solo equivalencias
 * seguras en México; no inventa productos, solo acerca la escritura.
 */
const COMMON_FIXES: Record<string, string> = {
  hamburgesa: 'hamburguesa', hamburgesas: 'hamburguesas',
  quesadila: 'quesadilla', quesadillas: 'quesadilla',
  tlayudas: 'tlayuda', tacos: 'taco', tortas: 'torta',
  cafe: 'cafe', capuchino: 'capuchino', capuccino: 'capuchino',
  expreso: 'espresso', espreso: 'espresso',
  pozoles: 'pozole', tamales: 'tamal', atoles: 'atole',
  jugos: 'jugo', licuados: 'licuado', aguas: 'agua',
  cervezas: 'cerveza', mescal: 'mezcal', mezcales: 'mezcal',
  piza: 'pizza', pizzas: 'pizza', espagueti: 'spaghetti',
  hotdog: 'hot dog', hotdogs: 'hot dog',
  dentista: 'odontologia', dentistas: 'odontologia',
  dental: 'odontologia', doctor: 'consultorio',
  medico: 'consultorio', peluqueria: 'barberia', estetica: 'salon',
  hotel: 'hospedaje', hoteles: 'hospedaje', cabana: 'cabanas',
  cabanas: 'cabanas', cuarto: 'habitacion', cuartos: 'habitacion',
  papeleria: 'papeleria', copias: 'copia', impresiones: 'impresion',
  abarrotes: 'abarrotes', despensa: 'abarrotes',
  boleto: 'boletos', entradas: 'boletos', entrada: 'boletos',
  cita: 'citas', servicio: 'servicios',
};

const fixToken = (token: string): string => COMMON_FIXES[token] ?? token;

/** Distancia de edición acotada (para «hamburgesa» ≈ «hamburguesa»). */
export function editDistance(a: string, b: string, max = 2): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        prev[j] + 1,
        current[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      rowMin = Math.min(rowMin, current[j]);
    }
    if (rowMin > max) return max + 1;
    prev = current;
  }
  return prev[b.length];
}

const allowedDistance = (token: string): number =>
  token.length >= 8 ? 2 : token.length >= 5 ? 1 : 0;

/**
 * Puntaje de un texto contra la consulta: 0 = no coincide.
 * Nombre exacto > empieza con > palabra exacta > contiene > parecido.
 * Todas las palabras de la consulta deben coincidir (AND), como antes.
 */
export function searchScore(query: string, fields: {
  name: string;
  extra?: string;
}): number {
  const queryTokens = searchTokens(query).map(fixToken);
  if (queryTokens.length === 0) return 1;
  const nameTokens = searchTokens(fields.name).map(fixToken);
  const extraTokens = searchTokens(fields.extra ?? '').map(fixToken);
  const allTokens = [...nameTokens, ...extraTokens];
  const nameText = nameTokens.join(' ');
  const queryText = queryTokens.join(' ');

  let score = 0;
  if (nameText === queryText) score += 100;
  else if (nameText.startsWith(queryText)) score += 60;
  else if (nameText.includes(queryText)) score += 40;

  for (const token of queryTokens) {
    let best = 0;
    for (const candidate of allTokens) {
      const inName = nameTokens.includes(candidate);
      if (candidate === token) best = Math.max(best, inName ? 30 : 18);
      else if (candidate.startsWith(token) && token.length >= 3) {
        best = Math.max(best, inName ? 22 : 12);
      } else if (token.startsWith(candidate) && candidate.length >= 4) {
        best = Math.max(best, 10);
      } else {
        const max = allowedDistance(token);
        if (max > 0 && editDistance(token, candidate, max) <= max) {
          best = Math.max(best, inName ? 14 : 8);
        }
      }
      if (best >= 30) break;
    }
    if (best === 0) return 0;
    score += best;
  }
  return score;
}

export const matchesSearch = (
  query: string, fields: { name: string; extra?: string },
): boolean => searchScore(query, fields) > 0;

/** Ordena por puntaje; el desempate lo decide quien llama (abierto, nombre). */
export function rankBySearch<T>(
  items: T[], query: string,
  fieldsOf: (item: T) => { name: string; extra?: string },
  tiebreak?: (a: T, b: T) => number,
): T[] {
  if (!query.trim()) return [...items];
  return items
    .map((item) => ({ item, score: searchScore(query, fieldsOf(item)) }))
    .filter((row) => row.score > 0)
    .sort((a, b) => b.score - a.score
      || (tiebreak ? tiebreak(a.item, b.item) : 0))
    .map((row) => row.item);
}
