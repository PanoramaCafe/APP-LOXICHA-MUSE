// Campo de foto reutilizable (producto, categoría, portada y logo):
// subir desde el teléfono/galería con compresión, vista previa, quitar
// o pegar una URL. En real sube al bucket privado y guarda la referencia
// storage://…; en demo guarda un data URL local etiquetado. Sin foto, la
// vista cliente muestra el icono de la categoría (nunca una letra).
import { useRef, useState } from 'react';
import {
  imageFileToDataUrl, isStorageRef,
  uploadStoreImage, validateImageMeta, type MediaKind,
} from '../infrastructure/media';
import { useResolvedImage } from './useResolvedImage';
import { Icon } from './icons';
import './imageUpload.css';

export function ImageUploadField({
  label, help, value, onChange, storeId, kind, demo, icon = 'foto',
  wide = false, allowUrl = true,
}: {
  label: string;
  help?: string;
  /** Referencia storage://…, URL https, data URL demo o '' sin foto. */
  value: string;
  onChange: (value: string) => void;
  storeId: string;
  kind: MediaKind;
  demo: boolean;
  /** Icono a mostrar sin foto. */
  icon?: string;
  /** Portada: vista previa ancha. */
  wide?: boolean;
  /** false para comprobantes privados: solo subida, sin URL pública. */
  allowUrl?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const preview = useResolvedImage(value || null);

  const onFile = async (file: File) => {
    const invalid = validateImageMeta(file);
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const next = demo
        ? await imageFileToDataUrl(file, kind)
        : await uploadStoreImage({ storeId, kind, file });
      onChange(next);
    } catch (err) {
      setError(err instanceof Error ? err.message
        : 'No se pudo subir la foto. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="image-upload">
      <span className="image-upload-label">{label}</span>
      <div className={`image-upload-row${wide ? ' wide' : ''}`}>
        <span className="image-upload-preview" aria-hidden="true">
          {preview
            ? <img src={preview} alt="" loading="lazy" decoding="async" />
            : <Icon name={icon} size={wide ? 40 : 28} />}
        </span>
        <span className="image-upload-actions">
          <button type="button" disabled={busy}
            onClick={() => fileRef.current?.click()}>
            <Icon name="foto" size={18} />
            {busy ? 'Subiendo…' : value ? 'Cambiar foto' : 'Subir foto'}
          </button>
          {value && (
            <button type="button" disabled={busy}
              onClick={() => { onChange(''); setError(null); }}>
              Quitar
            </button>
          )}
          <input
            ref={fileRef} type="file" hidden
            accept="image/jpeg,image/png,image/webp"
            aria-label={`Archivo de foto: ${label}`}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void onFile(file);
              e.target.value = '';
            }}
          />
        </span>
      </div>
      {help && <small className="image-upload-help">{help}</small>}
      {demo && (
        <small className="image-upload-help">
          Demostración: la foto se guarda solo en este navegador.
        </small>
      )}
      {allowUrl && (
      <details className="image-upload-url">
        <summary>o pega la dirección (URL) de una foto</summary>
        <input
          key={value}
          type="url"
          defaultValue={isStorageRef(value) || value.startsWith('data:')
            ? '' : value}
          placeholder="https://…"
          aria-label={`URL de foto: ${label}`}
          onBlur={(e) => {
            const next = e.target.value.trim();
            if (next !== value) onChange(next);
          }}
        />
      </details>
      )}
      {error && (
        <p className="image-upload-error" role="alert">{error}</p>
      )}
    </div>
  );
}
