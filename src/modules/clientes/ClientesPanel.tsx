// Módulo clientes: directorio privado de clientes del negocio.
// La lista genérica vive en src/shared/PeopleList (la comparte proveedores).
import type { PanelContext } from '../../shared/panel';
import { PeopleList } from '../../shared/PeopleList';

export function ClientesPanel({ ctx }: { ctx: PanelContext }) {
  return <PeopleList ctx={ctx} kind="customers" />;
}
