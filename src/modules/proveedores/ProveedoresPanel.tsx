// Módulo proveedores: directorio de proveedores del negocio.
import type { PanelContext } from '../../shared/panel';
import { PeopleList } from '../../shared/PeopleList';

export function ProveedoresPanel({ ctx }: { ctx: PanelContext }) {
  return <PeopleList ctx={ctx} kind="suppliers" />;
}
