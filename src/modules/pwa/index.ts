// Módulo PWA/conectividad (Bloque H): instalación, actualización segura,
// aviso sin conexión y notificaciones del navegador + push preparado.
export { PwaBanner } from './PwaBanner';
export {
  applyUpdate, dismissInstall, initPwa, installDismissed, promptInstall,
  pwaState, subscribePwa, type PwaState,
} from './pwa';
export {
  notificationPermission, notifyNewRequest, pushPrepared,
  requestNotificationPermission, subscribeToPush,
  type NotificationPermissionState, type PushSubscribeResult,
} from './notifications';
