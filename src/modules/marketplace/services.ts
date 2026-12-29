// Frontera de datos del módulo marketplace: vistas públicas marketplace_*
// y RPC de solicitudes (Bloque A) del adaptador existente. La cuenta de
// cliente (favoritos/historial) vive en src/modules/cuenta-cliente y se
// consume solo por su index.
export * from '../../infrastructure/marketplace';
