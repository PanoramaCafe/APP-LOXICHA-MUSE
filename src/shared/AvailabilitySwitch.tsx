// Interruptor Disponible/No disponible compartido por Menú, Pedidos y
// Eventos: siempre dice el estado actual con texto (nunca solo color),
// táctil ≥44px y sin partir el texto (CSS .avail-switch en
// presentation/styles.css). Tocar cambia al estado contrario.
export function AvailabilitySwitch({ available, label, disabled, onToggle }: {
  available: boolean; label: string; disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <button type="button" role="switch" aria-checked={available}
      aria-label={`${label}: ${available ? 'disponible' : 'no disponible'}. Toca para cambiar.`}
      className={`avail-switch ${available ? 'on' : 'off'}`}
      disabled={disabled} onClick={onToggle}>
      <span className="avail-track" aria-hidden="true"><span className="avail-thumb" /></span>
      <span className="avail-text">{available ? 'Disponible' : 'No disponible'}</span>
    </button>
  );
}
