// Selector visual de grupos de elección, compartido por la tienda
// pública, POS, pedido interno y la vista previa del editor del panel.
// Chips grandes tocables (≥48px), contador claro («Elige hasta 2 salsas
// (1 de 2)»), no deja pasar del máximo de la variante y el precio solo se
// muestra cuando suma (+$X); incluido no hace ruido. Sin degradados.
import {
  choiceInstruction, effectiveMaxSelections, selectedOptionIds,
  setGroupSelection, toggleChoiceOption,
} from '../domain/choiceGroups';
import type { ChoiceSelection, ProductChoiceGroup } from '../domain/types';
import './choiceGroups.css';

export function ChoiceGroupSelector({
  groups, variantId, selections, onChange, formatPrice,
  disabled = false, productName,
}: {
  groups: ProductChoiceGroup[];
  variantId?: string | null;
  selections: ChoiceSelection[];
  onChange: (selections: ChoiceSelection[]) => void;
  formatPrice: (price: number) => string;
  disabled?: boolean;
  productName?: string;
}) {
  if (groups.length === 0) return null;
  return (
    <div className="choice-groups">
      {groups.map((group) => {
        const selected = selectedOptionIds(selections, group.id);
        const max = effectiveMaxSelections(group, variantId);
        const full = max > 1 && selected.length >= max;
        const missing = selected.length
          < Math.min(group.minSelections, max);
        return (
          <fieldset key={group.id} className="choice-group"
            aria-label={productName
              ? `${group.name} de ${productName}` : group.name}>
            <legend>
              <span className="choice-group-name">{group.name}</span>
              {group.required && (
                <span className="choice-required">Obligatorio</span>
              )}
            </legend>
            <p className={`choice-instruction${missing ? ' missing' : ''}`}
              role="status">
              {choiceInstruction(group, variantId, selected.length)}
              {missing && selected.length === 0 ? ' · toca una opción' : ''}
            </p>
            <div className="choice-chips">
              {group.options.map((option) => {
                const isSelected = selected.includes(option.id);
                const blocked = !isSelected && (max === 0
                  || (max > 1 && selected.length >= max));
                return (
                  <button
                    key={option.id} type="button"
                    className={`choice-chip${isSelected ? ' selected' : ''}`}
                    aria-pressed={isSelected}
                    disabled={disabled || !option.available || blocked}
                    onClick={() => onChange(setGroupSelection(
                      selections, group.id,
                      toggleChoiceOption(
                        group, variantId, selected, option.id)))}
                  >
                    <span className="choice-chip-name">
                      {isSelected && (
                        <span className="choice-check" aria-hidden="true">✓</span>
                      )}
                      {option.name}
                    </span>
                    {option.price > 0 && (
                      <span className="choice-chip-price">
                        +{formatPrice(option.price)}
                      </span>
                    )}
                    {!option.available && (
                      <span className="choice-chip-off">No disponible</span>
                    )}
                  </button>
                );
              })}
            </div>
            {full && (
              <p className="choice-full-note">
                Ya elegiste el máximo ({max}). Toca una elegida para cambiarla.
              </p>
            )}
            {group.options.every((o) => !o.available) && (
              <p className="choice-full-note" role="alert">
                No hay opciones disponibles en este momento.
              </p>
            )}
          </fieldset>
        );
      })}
    </div>
  );
}
