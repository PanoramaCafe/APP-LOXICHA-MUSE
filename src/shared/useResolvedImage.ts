// Resuelve una referencia storage://… a URL firmada para mostrar en
// <img>. URLs https/data pasan tal cual; sin firma devuelve null y la
// UI muestra el icono de la categoría.
import { useEffect, useState } from 'react';
import { isStorageRef, resolveImageValue } from '../infrastructure/media';

export function useResolvedImage(
  value: string | null | undefined,
): string | null {
  const [signed, setSigned] = useState<{
    value: string; url: string | null;
  } | null>(null);
  useEffect(() => {
    if (!value || !isStorageRef(value)) return undefined;
    let cancelled = false;
    resolveImageValue(value)
      .then((url) => { if (!cancelled) setSigned({ value, url }); })
      .catch(() => { if (!cancelled) setSigned({ value, url: null }); });
    return () => { cancelled = true; };
  }, [value]);
  if (!value) return null;
  if (!isStorageRef(value)) return value;
  return signed?.value === value ? signed.url : null;
}
