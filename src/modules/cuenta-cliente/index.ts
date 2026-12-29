// Index público del módulo cuenta-cliente: lo único que el marketplace y
// las rutas pueden importar de aquí.
import './cuenta.css';

export { CuentaClientePage } from './CuentaClientePage';
export { FavoriteButton } from './FavoriteButton';
export { useFavorites } from './hooks';
export type { FavoritesState } from './hooks';
export { getMyCustomerProfile } from './services';
