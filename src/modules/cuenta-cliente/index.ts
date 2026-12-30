// Index público del módulo cuenta-cliente. Ojo rendimiento: este index NO
// re-exporta CuentaClientePage, porque quien importa el botón de favorito
// en la primera pantalla arrastraría la página completa de la cuenta al
// chunk inicial. La ruta /cuenta importa el archivo directo (diferido).
export { FavoriteButton } from './FavoriteButton';
export { useFavorites } from './hooks';
export type { FavoritesState } from './hooks';
export { getMyCustomerProfile } from './services';
