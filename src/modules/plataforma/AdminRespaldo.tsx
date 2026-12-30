// Respaldo de plataforma (Bloque H): planes, módulos y giros. Nunca
// incluye ventas, clientes ni caja de los negocios; restaurar solo
// actualiza catálogos de plataforma, no establecimientos ni cobros.
import { useRef, useState } from 'react';
import {
  backupFileName, checkPlatformBackup, MAX_BACKUP_BYTES,
} from '../../domain/backup';
import {
  exportPlatformBackup, importPlatformBackup,
} from '../../infrastructure/backup';

export function AdminRespaldo({ demo }: { demo: boolean }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, setPending] = useState<{
    data: unknown; summary: string;
  } | null>(null);

  const download = async () => {
    if (demo) {
      setMessage('Demostración: el respaldo real se descarga con tu cuenta '
        + 'de superadministrador.');
      return;
    }
    setBusy(true);
    try {
      const data = await exportPlatformBackup();
      const blob = new Blob([JSON.stringify(data, null, 2)],
        { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = backupFileName('plataforma', 'plataforma');
      link.click();
      URL.revokeObjectURL(url);
      setMessage('Respaldo de plataforma descargado (planes, módulos y giros).');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'No se pudo exportar.');
    } finally {
      setBusy(false);
    }
  };

  const readFile = async (file: File) => {
    if (file.size > MAX_BACKUP_BYTES) {
      setMessage('El archivo es demasiado grande (máx. 5 MB).');
      return;
    }
    try {
      const data: unknown = JSON.parse(await file.text());
      const check = checkPlatformBackup(data);
      if (!check.ok) {
        setMessage(check.error);
        return;
      }
      setPending({ data, summary: check.summary ?? '' });
    } catch {
      setMessage('No se pudo leer el archivo JSON.');
    }
  };

  const apply = async () => {
    if (!pending || demo) return;
    setBusy(true);
    try {
      await importPlatformBackup(pending.data);
      setMessage('Respaldo de plataforma restaurado: planes, módulos y '
        + 'giros actualizados. No se tocaron establecimientos ni cobros.');
      setPending(null);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'No se pudo restaurar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="card" aria-labelledby="super-respaldo">
      <h2 id="super-respaldo">Respaldo de la plataforma</h2>
      <p className="muted">
        Descarga planes, precios, módulos y giros en un archivo. No incluye
        datos privados de los negocios. El respaldo completo de la base de
        datos (con ventas y clientes) se hace desde Supabase siguiendo{' '}
        <code>docs/RESPALDO_RESTAURACION.md</code>.
      </p>
      {message && <p className="notice" role="status">{message}</p>}
      <div className="row wrap">
        <button type="button" className="primary" disabled={busy}
          onClick={() => void download()}>
          {busy ? 'Preparando…' : 'Descargar respaldo de plataforma'}
        </button>
        <button type="button" disabled={busy || demo}
          onClick={() => fileRef.current?.click()}>
          Restaurar desde archivo…
        </button>
        <input ref={fileRef} type="file" accept="application/json,.json"
          className="sr-only" aria-label="Archivo de respaldo de plataforma"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void readFile(file);
          }} />
      </div>
      {pending && (
        <div role="alertdialog" aria-label="Confirmar restauración de plataforma">
          <p>
            Archivo listo: <strong>{pending.summary}</strong>. Se
            actualizarán planes, módulos y giros; no se tocan
            establecimientos, suscripciones ni cobros.
          </p>
          <div className="row wrap">
            <button type="button" className="primary" disabled={busy}
              onClick={() => void apply()}>
              Sí, restaurar
            </button>
            <button type="button" disabled={busy}
              onClick={() => setPending(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
