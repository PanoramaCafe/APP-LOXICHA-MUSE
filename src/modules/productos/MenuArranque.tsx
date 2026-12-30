// Asistente de arranque de menú desde cero + checklist de publicación
// (docs/MENU_DESDE_CERO.md). Se muestra completo cuando el negocio aún
// no tiene productos; después queda la checklist compacta hasta que
// todo esté listo. Las plantillas nacen en $0 y no disponibles: el
// dueño pone sus precios y enciende cada producto.
import { useMemo, useState } from 'react';
import type { Category, Product, Tenant } from '../../domain/types';
import { Icon } from '../../shared/icons';
import { iconForCategory, iconForSector } from '../../shared/categoryIcon';
import { useResolvedImage } from '../../shared/useResolvedImage';
import { money } from '../../shared/panel';
import {
  CHOICE_PATTERNS, MENU_TEMPLATES, menuSetupSteps,
  publicationChecklist, templateById, type MenuTemplate,
} from './arranque';
import { activeVariants, fromPrice } from './catalogo';

function PreviewRow({ product, categoryName }: {
  product: Product; categoryName: string;
}) {
  const image = useResolvedImage(product.imageUrl ?? null);
  return (
    <li className="arranque-preview-row">
      <span className="arranque-preview-text">
        <strong>{product.name}</strong>
        {product.description && <small>{product.description}</small>}
        <span className="catalog-price">
          {activeVariants(product).length > 0
            ? `desde ${money(fromPrice(product))}` : money(product.price)}
        </span>
      </span>
      <span className="arranque-preview-thumb" aria-hidden="true">
        {image
          ? <img src={image} alt="" loading="lazy" decoding="async" />
          : <Icon name={iconForCategory(categoryName)} size={26} />}
      </span>
    </li>
  );
}

export function MenuArranque({
  tenant, categories, products, canEdit, onCreateProduct,
  onApplyTemplate, onImportCsv, onNavigateConfig,
}: {
  tenant: Tenant;
  categories: Category[];
  products: Product[];
  canEdit: boolean;
  onCreateProduct: () => void;
  onApplyTemplate: (template: MenuTemplate, categoryNames: string[]) => void;
  onImportCsv: () => void;
  onNavigateConfig?: () => void;
}) {
  const active = products.filter((p) => p.active);
  const empty = active.length === 0;
  const steps = useMemo(
    () => menuSetupSteps(tenant, categories, products),
    [tenant, categories, products]);
  const checklist = useMemo(
    () => publicationChecklist(tenant, categories, products),
    [tenant, categories, products]);
  const [templateId, setTemplateId] = useState<string | null>(null);
  const [excluded, setExcluded] = useState<string[]>([]);
  const template = templateId ? templateById(templateId) : undefined;
  const cover = useResolvedImage(tenant.coverImageUrl ?? null);
  const logo = useResolvedImage(tenant.logoImageUrl ?? null);
  const sellable = active.filter((p) => p.available).slice(0, 5);
  const categoryName = (product: Product) =>
    categories.find((c) => c.id === product.categoryId)?.name ?? '';

  if (!empty && checklist.ready) return null;

  return (
    <div className="arranque">
      {empty && (
        <section className="card arranque-hero"
          aria-label="Crea tu menú paso a paso">
          <h2>Crea tu menú paso a paso</h2>
          <p>
            No necesitas conocimientos técnicos. Sigue los pasos en orden
            o empieza con una plantilla de tu giro y ajústala: las
            plantillas traen la estructura (categorías, grupos, opciones,
            extras y elecciones) <strong>sin precios</strong> — todo nace
            en $0 y apagado hasta que pongas tus precios y lo enciendas.
          </p>
          <ol className="arranque-steps">
            {steps.map((step, i) => (
              <li key={step.id} className={step.done ? 'done' : ''}>
                <span className="arranque-step-num" aria-hidden="true">
                  {step.done ? '✓' : i + 1}
                </span>
                <span>
                  <strong>{step.title}</strong>
                  <small>{step.help}</small>
                </span>
              </li>
            ))}
          </ol>

          {canEdit && !template && (
            <>
              <h3>Empieza con una plantilla (puedes editarla o ignorarla)</h3>
              <div className="arranque-templates">
                {MENU_TEMPLATES.map((item) => (
                  <button key={item.id} type="button"
                    className="arranque-template"
                    onClick={() => { setTemplateId(item.id); setExcluded([]); }}>
                    <Icon name={iconForSector(item.sectorHint)} size={26} />
                    <strong>{item.label}</strong>
                    <small>{item.description}</small>
                    <small className="arranque-template-meta">
                      {item.categories.length} categorías ·{' '}
                      {item.categories.reduce(
                        (acc, c) => acc + c.products.length, 0)} productos
                    </small>
                  </button>
                ))}
              </div>
              <div className="row wrap arranque-actions">
                <button type="button" className="primary"
                  onClick={onCreateProduct}>
                  Empezar desde cero, producto por producto
                </button>
                <button type="button" onClick={onImportCsv}>
                  Importar mi menú desde CSV…
                </button>
              </div>
            </>
          )}

          {canEdit && template && (
            <div className="arranque-template-detail">
              <h3>Plantilla: {template.label}</h3>
              <p>
                Elige qué categorías quieres crear. Todo nace en{' '}
                <strong>$0 y no disponible</strong>: después pones tus
                precios, cambias nombres, quitas lo que no vendes y
                enciendes cada producto. Si ya tienes un producto con el
                mismo nombre, se salta y no se toca.
              </p>
              {template.categories.map((category) => {
                const included = !excluded.includes(category.name);
                return (
                  <label key={category.name}
                    className="arranque-template-category">
                    <input type="checkbox" checked={included}
                      onChange={() => setExcluded((current) => included
                        ? [...current, category.name]
                        : current.filter((n) => n !== category.name))} />
                    <span>
                      <strong>{category.name}</strong>
                      <small>
                        {category.products.map((p) => p.name).join(' · ')}
                      </small>
                    </span>
                  </label>
                );
              })}
              <div className="row wrap arranque-actions">
                <button type="button" className="primary"
                  disabled={excluded.length === template.categories.length}
                  onClick={() => onApplyTemplate(
                    template,
                    template.categories.map((c) => c.name)
                      .filter((n) => !excluded.includes(n)))}>
                  Revisar y crear en mi menú
                </button>
                <button type="button" onClick={() => setTemplateId(null)}>
                  Volver a las plantillas
                </button>
              </div>
            </div>
          )}

          <details className="arranque-patterns">
            <summary>Ejemplos de elecciones con reglas</summary>
            <ul>
              {CHOICE_PATTERNS.map((pattern) => (
                <li key={pattern.id}>
                  <strong>{pattern.label}:</strong> {pattern.help}
                </li>
              ))}
              <li>
                <strong>Extras con +$:</strong> lo que suma por unidad,
                como «queso extra +$10». El cliente lo marca y se cobra
                en cada unidad pedida.
              </li>
            </ul>
            <p>
              Al editar un producto puedes insertar estos ejemplos con un
              toque en «Elecciones del cliente» y ajustarlos.
            </p>
          </details>
        </section>
      )}

      <section className="card arranque-checklist"
        aria-label="Checklist para publicar tu tienda">
        <h3>
          {checklist.ready
            ? 'Tu tienda está lista para recibir pedidos'
            : `Para publicar y abrir: te falta ${checklist.blocking.length} ${checklist.blocking.length === 1 ? 'paso' : 'pasos'}`}
        </h3>
        <ul>
          {checklist.items.map((item) => (
            <li key={item.id} className={item.status}>
              <span className="arranque-check-ico" aria-hidden="true">
                <Icon
                  name={item.status === 'listo' ? 'ok' : 'alerta'}
                  size={20} />
              </span>
              <span className="arranque-check-text">
                <strong>
                  {item.label}
                  {item.status === 'opcional' && (
                    <span className="badge"> opcional</span>
                  )}
                </strong>
                <small>{item.detail}</small>
              </span>
              {item.status !== 'listo'
                && item.where === 'configuracion' && onNavigateConfig && (
                <button type="button" onClick={onNavigateConfig}>
                  Ir a Configuración
                </button>
              )}
              {item.status !== 'listo' && item.where === 'menu'
                && canEdit && empty && (
                <button type="button" onClick={onCreateProduct}>
                  Agregar producto
                </button>
              )}
            </li>
          ))}
        </ul>
      </section>

      <section className="card arranque-preview"
        aria-label="Así lo verá el cliente">
        <h3>Así lo verá el cliente</h3>
        <div className="arranque-phone">
          <div className="arranque-preview-cover" aria-hidden="true">
            {cover
              ? <img src={cover} alt="" loading="lazy" decoding="async" />
              : <Icon name={iconForSector(tenant.sector)} size={44} />}
          </div>
          <div className="arranque-preview-identity">
            <span className="arranque-preview-logo" aria-hidden="true">
              {logo
                ? <img src={logo} alt="" loading="lazy" decoding="async" />
                : <Icon name={iconForSector(tenant.sector)} size={22} />}
            </span>
            <span>
              <strong>{tenant.name}</strong>
              <small>
                {tenant.isOpen ? 'Abierto' : 'Cerrado'}
                {tenant.isOpen && tenant.prepTimeMinutes
                  ? ` · Preparación aprox. ${tenant.prepTimeMinutes} min`
                  : ''}
              </small>
            </span>
          </div>
          {sellable.length > 0 ? (
            <ul className="arranque-preview-list">
              {sellable.map((product) => (
                <PreviewRow key={product.id} product={product}
                  categoryName={categoryName(product)} />
              ))}
            </ul>
          ) : (
            <p className="muted small">
              Cuando enciendas productos con precio, aquí verás tu menú
              igual que en el teléfono del cliente: portada, logo,
              categorías y cada producto con su foto o icono.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}
