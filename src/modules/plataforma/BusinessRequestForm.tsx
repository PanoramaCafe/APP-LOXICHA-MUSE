// Campos sencillos para registrar un negocio: los usa el formulario
// público «Registra tu negocio» y el alta manual del superadministrador.
import {
  BUSINESS_SECTORS, type BusinessRequestInput,
} from './registro';

interface Props {
  value: BusinessRequestInput;
  onChange: (next: BusinessRequestInput) => void;
  disabled?: boolean;
  /** Campo trampa anti-robot (solo formulario público). */
  honeypot?: string;
  onHoneypotChange?: (value: string) => void;
}

export function BusinessRequestForm({
  value, onChange, disabled = false, honeypot, onHoneypotChange,
}: Props) {
  const set = <K extends keyof BusinessRequestInput>(
    key: K, next: BusinessRequestInput[K],
  ) => onChange({ ...value, [key]: next });

  const groups = [...new Set(BUSINESS_SECTORS.map((s) => s.group))];

  return (
    <div className="form">
      <label>Nombre del negocio *
        <input
          value={value.businessName} disabled={disabled} maxLength={120}
          autoComplete="organization" placeholder="Ej. Tacos La Esquina"
          onChange={(e) => set('businessName', e.target.value)}
        />
      </label>
      <label>Giro del negocio *
        <select
          value={value.sectorKey} disabled={disabled}
          onChange={(e) => set('sectorKey', e.target.value)}
        >
          <option value="">Elige el giro…</option>
          {groups.map((group) => (
            <optgroup key={group} label={group}>
              {BUSINESS_SECTORS.filter((s) => s.group === group).map((s) => (
                <option key={s.key} value={s.key}>{s.label}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <div className="form-grid plataforma-two">
        <label>Municipio *
          <input
            value={value.municipality} disabled={disabled} maxLength={120}
            placeholder="Ej. San Agustín Loxicha"
            onChange={(e) => set('municipality', e.target.value)}
          />
        </label>
        <label>Localidad o colonia (opcional)
          <input
            value={value.locality} disabled={disabled} maxLength={120}
            placeholder="Ej. Centro"
            onChange={(e) => set('locality', e.target.value)}
          />
        </label>
      </div>
      <label>Nombre de la persona responsable *
        <input
          value={value.ownerName} disabled={disabled} maxLength={120}
          autoComplete="name" placeholder="Ej. María López"
          onChange={(e) => set('ownerName', e.target.value)}
        />
      </label>
      <div className="form-grid plataforma-two">
        <label>Teléfono / WhatsApp (10 dígitos) *
          <input
            value={value.phone} disabled={disabled} inputMode="tel"
            autoComplete="tel" placeholder="951 111 2233"
            onChange={(e) => set('phone', e.target.value)}
          />
        </label>
        <label>Correo electrónico *
          <input
            value={value.email} disabled={disabled} type="email"
            inputMode="email" autoComplete="email"
            placeholder="tu@correo.com"
            onChange={(e) => set('email', e.target.value)}
          />
        </label>
      </div>
      <label>Cuéntanos breve qué vende tu negocio (opcional)
        <textarea
          value={value.description} disabled={disabled} maxLength={500}
          rows={3} placeholder="Ej. Tacos y tlayudas por las tardes, de lunes a sábado."
          onChange={(e) => set('description', e.target.value)}
        />
      </label>
      <fieldset className="plataforma-checks">
        <legend>Para ayudarte a empezar (opcional)</legend>
        <label>
          <input
            type="checkbox" checked={value.hasMenu} disabled={disabled}
            onChange={(e) => set('hasMenu', e.target.checked)}
          />
          Ya tengo menú o lista de productos/precios
        </label>
        <label>
          <input
            type="checkbox" checked={value.hasPhotos} disabled={disabled}
            onChange={(e) => set('hasPhotos', e.target.checked)}
          />
          Ya tengo fotos de mi negocio o productos
        </label>
        <p className="muted small">
          No subas archivos aquí: si tu negocio es aceptado, te guiamos para
          cargar tu menú y tus fotos desde tu panel.
        </p>
      </fieldset>
      {onHoneypotChange && (
        <label className="plataforma-honeypot" aria-hidden="true">
          Sitio web
          <input
            value={honeypot ?? ''} tabIndex={-1} autoComplete="off"
            onChange={(e) => onHoneypotChange(e.target.value)}
          />
        </label>
      )}
    </div>
  );
}
