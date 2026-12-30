// Icono discreto por categoría/giro cuando no hay foto (nunca una letra).
// Mapeo por palabras clave del nombre, insensible a acentos; el negocio
// puede subir foto de categoría y esa manda sobre el icono.
const normalize = (value: string): string =>
  value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const RULES: { icon: string; words: string[] }[] = [
  { icon: 'cafe', words: ['cafe', 'bebida caliente', 'caliente', 'te ', 'chocolate', 'capuchino', 'espresso'] },
  { icon: 'bebida', words: ['bebida', 'frappe', 'malteada', 'agua', 'refresco', 'jugo', 'licuado', 'smoothie', 'soda'] },
  { icon: 'taco', words: ['taco', 'antojito', 'tlayuda', 'quesadilla', 'gordita', 'sope', 'tlacoyo', 'memela', 'empanada'] },
  { icon: 'pizza', words: ['pizza'] },
  { icon: 'hamburguesa', words: ['hamburguesa', 'burger', 'hot dog', 'hotdog', 'papas', 'alita', 'tender', 'nugget', 'boneless', 'fast'] },
  { icon: 'helado', words: ['helado', 'nieve', 'paleta'] },
  { icon: 'postre', words: ['postre', 'crepa', 'waffle', 'hot cake', 'pan dulce', 'pastel', 'reposteria', 'dulce'] },
  { icon: 'desayuno', words: ['desayuno', 'huevo', 'chilaquiles', 'omelette'] },
  { icon: 'ensalada', words: ['ensalada', 'saludable', 'sopa', 'caldo'] },
  { icon: 'gastronomia', words: ['torta', 'sandwich', 'comida', 'plato', 'fuerte', 'entrada', 'marisco', 'carne', 'pollo', 'pescado', 'menu', 'cocina'] },
  { icon: 'promocion', words: ['promocion', 'oferta', 'combo', 'paquete'] },
  { icon: 'estrella', words: ['destacado', 'favorito', 'popular', 'recomendado'] },
];

/** Icono para una categoría del menú por su nombre. */
export function iconForCategory(name: string | null | undefined): string {
  const text = ` ${normalize(name ?? '')} `;
  for (const rule of RULES) {
    if (rule.words.some((word) => text.includes(word))) return rule.icon;
  }
  return 'gastronomia';
}

/** Icono para el giro del negocio (portada sin foto, tarjetas). */
export function iconForSector(sector: string | null | undefined): string {
  const text = normalize(sector ?? '');
  if (text.includes('cafeteria') || text.includes('cafe')) return 'cafe';
  if (text.includes('bar')) return 'bebida';
  if (text.includes('restaurante') || text.includes('comida')) return 'gastronomia';
  if (text.includes('papeleria')) return 'productos';
  if (text.includes('abarrotes') || text.includes('tienda')) return 'inventario';
  if (text.includes('hotel') || text.includes('cabana')
      || text.includes('alojamiento')) return 'alojamiento';
  if (text.includes('entretenimiento') || text.includes('evento')) return 'eventos';
  if (text.includes('salon') || text.includes('barberia')) return 'personal';
  if (text.includes('consultorio') || text.includes('odontologia') || text.includes('salud')) return 'ok';
  return 'productos';
}
