// Avisos globales PWA (Bloque H): sin conexión, versión nueva e
// instalar app. Barra compacta arriba del contenido (empuja, no tapa el
// carrito ni botones), cerrable y accesible.
import { useEffect, useState } from 'react';
import { installInstructions } from '../../domain/pwaPolicy';
import {
  applyUpdate, dismissInstall, installDismissed, promptInstall,
  subscribePwa, type PwaState,
} from './pwa';
import './pwa.css';

export function PwaBanner() {
  const [pwa, setPwa] = useState<PwaState | null>(null);
  const [showInstructions, setShowInstructions] = useState(false);
  const [installHidden, setInstallHidden] = useState(installDismissed);

  useEffect(() => subscribePwa(setPwa), []);

  if (!pwa) return null;

  const showInstall = !pwa.standalone && !pwa.installed && !installHidden
    && (pwa.canInstallDirect
      || pwa.platform === 'ios' || pwa.platform === 'android');

  const autoUpdating = pwa.updateApplying && !pwa.updateAvailable;
  if (pwa.online && !pwa.updateAvailable && !autoUpdating
      && !showInstall) return null;

  return (
    <div className="pwa-banners">
      {!pwa.online && (
        <p className="pwa-banner offline" role="alert">
          <strong>Sin conexión.</strong>{' '}
          Puedes ver lo que ya cargó, pero pedidos, citas y reservaciones
          no se enviarán hasta que vuelva tu internet. Nada se finge enviado.
        </p>
      )}
      {autoUpdating && (
        <p className="pwa-banner update" role="status">
          <span>
            <strong>Actualizando a la versión nueva…</strong> Tu sesión
            y tu carrito se conservan.
          </span>
        </p>
      )}
      {pwa.updateAvailable && (
        <p className="pwa-banner update" role="status">
          <span>
            <strong>Hay una versión nueva</strong> de la app. Como tienes
            algo en curso no se aplicó sola: actualiza cuando termines.
            Tu sesión y tu carrito se conservan.
          </span>
          <button type="button" className="pwa-banner-btn"
            onClick={() => applyUpdate()} disabled={pwa.updateApplying}>
            {pwa.updateApplying ? 'Actualizando…' : 'Actualizar'}
          </button>
        </p>
      )}
      {showInstall && (
        <div className="pwa-banner install">
          <p>
            <strong>Instala la app</strong> en tu teléfono para entrar más
            rápido, como una aplicación.
          </p>
          <span className="pwa-banner-actions">
            <button type="button" className="pwa-banner-btn"
              onClick={() => {
                if (pwa.canInstallDirect) void promptInstall();
                else setShowInstructions((value) => !value);
              }}
              aria-expanded={pwa.canInstallDirect ? undefined : showInstructions}>
              Instalar app
            </button>
            <button type="button" className="pwa-banner-btn ghost"
              onClick={() => { dismissInstall(); setInstallHidden(true); }}>
              Ahora no
            </button>
          </span>
          {showInstructions && !pwa.canInstallDirect && (
            <ol className="pwa-install-steps">
              {installInstructions(pwa.platform).map((step) => (
                <li key={step}>{step}</li>
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
