// Respaldo/restauración del establecimiento (Bloque H).
// Exporta configuración + catálogo en JSON; importar fusiona por nombre
// sin borrar lo que no venga en el archivo. Ventas, caja y clientes no
// viajan en este archivo (respaldo completo: docs/RESPALDO_RESTAURACION.md).
import { useRef, useState } from 'react';
import type { PanelContext as Ctx } from '../../shared/panel';
import {
  backupFileName, checkStoreBackup, MAX_BACKUP_BYTES,
} from '../../domain/backup';
import {
  applyDemoStoreBackup, buildDemoStoreBackup, exportStoreBackup,
  importStoreBackup,
} from '../../infrastructure/backup';

function downloadJson(fileName: string, data: unknown): void {
  const blob = new Blob([JSON.stringify(data, null, 2)],
    { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.click();
  URL.revokeObjectURL(url);
}

export function RespaldoPanel({ ctx }: { ctx: Ctx }) {
  const { tenant } = ctx;
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{
    data: unknown; summary: string;
  } | null>(null);
  const canConfig = ctx.canDo('configuracion.editar');

  const exportBackup = async () => {
    setBusy(true);
    try {
      const data = ctx.source === 'supabase'
        ? await exportStoreBackup(tenant.id)
        : buildDemoStoreBackup(ctx.db, tenant.id);
      downloadJson(
        backupFileName('establecimiento', tenant.name), data);
      ctx.notify(ctx.source === 'supabase'
        ? 'Respaldo descargado: configuración y catálogo de tu establecimiento.'
        : 'Respaldo de demostración descargado (datos de ejemplo).');
    } catch (err) {
      ctx.notify(err instanceof Error ? err.message : 'No se pudo exportar.');
    } finally {
      setBusy(false);
    }
  };

  const readFile = async (file: File) => {
    if (file.size > MAX_BACKUP_BYTES) {
      ctx.notify('El archivo es demasiado grande para ser un respaldo (máx. 5 MB).');
      return;
    }
    try {
      const data: unknown = JSON.parse(await file.text());
      const check = checkStoreBackup(data);
      if (!check.ok) {
        ctx.notify(check.error ?? 'Archivo no válido.');
        return;
      }
      setPending({ data, summary: check.summary ?? '' });
    } catch {
      ctx.notify('No se pudo leer el archivo: debe ser el JSON exportado desde Respaldo.');
    }
  };

  const applyPending = async () => {
    if (!pending) return;
    setBusy(true);
    try {
      if (ctx.source === 'supabase' && ctx.runRemote) {
        const data = pending.data;
        const ok = await ctx.runRemote(
          () => importStoreBackup(tenant.id, data),
          'Respaldo restaurado: se fusionó por nombre sin borrar lo demás.',
        );
        if (ok) setPending(null);
      } else {
        const data = pending.data;
        if (ctx.mutate((db) => {
          applyDemoStoreBackup(db, tenant.id, data);
        })) {
          ctx.notify('Respaldo de demostración aplicado (fusión por nombre).');
          setPending(null);
        }
      }
    } catch (err) {
      ctx.notify(err instanceof Error ? err.message : 'No se pudo restaurar.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <h3>Respaldo de tu establecimiento</h3>
      <p className="muted small">
        Descarga un archivo con tu configuración, horario, sucursales,
        catálogo, promociones y mesas. Guárdalo en un lugar seguro: si
        algo se borra por error, desde aquí lo restauras (se fusiona por
        nombre, no borra lo que no venga en el archivo). Ventas, caja y
        clientes no van en este archivo.
        {ctx.source === 'demo' ? ' En demostración son datos de ejemplo.' : ''}
      </p>
      <div className="row wrap">
        <button type="button" className="primary" disabled={busy}
          onClick={() => void exportBackup()}>
          {busy ? 'Preparando…' : 'Descargar respaldo'}
        </button>
        {canConfig && (
          <>
            <button type="button" disabled={busy}
              onClick={() => fileRef.current?.click()}>
              Restaurar desde archivo…
            </button>
            <input ref={fileRef} type="file" accept="application/json,.json"
              className="sr-only" aria-label="Archivo de respaldo"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                if (file) void readFile(file);
              }} />
          </>
        )}
      </div>
      {pending && (
        <div role="alertdialog" aria-label="Confirmar restauración">
          <p>
            Archivo listo: <strong>{pending.summary}</strong>. Al restaurar
            se actualizan configuración y catálogo de{' '}
            <strong>{tenant.name}</strong> fusionando por nombre.
          </p>
          <div className="row wrap">
            <button type="button" className="primary" disabled={busy}
              onClick={() => void applyPending()}>
              {busy ? 'Restaurando…' : 'Sí, restaurar'}
            </button>
            <button type="button" disabled={busy}
              onClick={() => setPending(null)}>
              Cancelar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
