import { useMemo, useState } from 'react';
import type { DB, OperationStatus, Product, Sale, Tenant } from '../domain/types';
import { nowISO, uid } from '../domain/types';
import { MODULES, PLANS, moduleState } from '../domain/catalog';
import { LocalStorageRepository, accessibleTenants, membershipOf, scoped } from '../infrastructure/repository';
import { can, canManageMembership, effectivePermissions, PERMISSIONS, PROFILE_NAMES } from '../security/permissions';
import type { Permission } from '../security/permissions';
import { adjustInventory, audit, cancelSale, cashExpected, closeCash, createSale, openCash, salesReport } from '../application/services';
import { payOperation, refundOperation, transitionOperation, TRANSITIONS } from '../domain/operations';
import { INTEGRATIONS } from '../integrations/adapters';
import './styles.css';

const repo = new LocalStorageRepository();
const money = (n: number, cur = 'MXN') => `$${n.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur}`;
const fmtDate = (iso: string) => new Date(iso).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' });

interface Ctx {
  db: DB; userId: string; tenant: Tenant; branchId: string;
  mutate: (fn: (db: DB) => void) => boolean;
  notify: (msg: string) => void;
  canDo: (p: Permission) => boolean;
}

export type PanelTabKey = 'dashboard' | 'productos' | 'inventario' | 'ventas' | 'gastronomia' | 'clientes' | 'lealtad' | 'proveedores' | 'caja' | 'reportes' | 'personal' | 'planes' | 'configuracion';

interface PanelAppProps {
  /** Pestaña inicial (p. ej. desde DashboardLayout del panel real). */
  initialTab?: PanelTabKey;
  /** true cuando va embebido en el panel real /panel/:slug: oculta selectores demo. */
  embedded?: boolean;
  storeName?: string;
  userRole?: 'owner' | 'admin' | 'staff';
}

/**
 * Panel empresarial modular sobre el adaptador local de desarrollo/demo.
 * Honestidad de estado: estos módulos aún NO leen/escriben en Supabase; la
 * sincronización con las tablas reales (products, orders, customers, etc.)
 * está pendiente de reconciliar el esquema 001-010 (columnas no documentadas).
 */
export default function PanelApp({ initialTab = 'dashboard', embedded = false, storeName, userRole }: PanelAppProps) {
  const [db, setDb] = useState<DB>(() => repo.load());
  const [userId, setUserId] = useState(userRole === 'staff' ? 'u-staff' : userRole === 'admin' ? 'u-admin' : 'u-owner');
  const [tenantId, setTenantId] = useState('tenant-panorama-demo');
  const [tab, setTab] = useState<PanelTabKey>(initialTab);
  const [toast, setToast] = useState('');

  const user = db.users.find((u) => u.id === userId) ?? db.users[0];
  const tenants = accessibleTenants(db, user);
  const tenant = tenants.find((t) => t.id === tenantId) ?? tenants[0];
  const membership = tenant ? membershipOf(db, user.id, tenant.id) : null;
  const branch = tenant ? db.branches.find((b) => b.tenantId === tenant.id && b.active) : undefined;

  const notify = (msg: string) => { setToast(msg); window.setTimeout(() => setToast(''), 4500); };
  const mutate = (fn: (draft: DB) => void): boolean => {
    try {
      const draft = structuredClone(db);
      fn(draft);
      repo.save(draft); setDb(draft); return true;
    } catch (e) { notify(e instanceof Error ? e.message : 'Error inesperado.'); return false; }
  };
  const canDo = (p: Permission) => (tenant ? can(user, membership, p) : false);
  const moduleOn = (key: string) => !!db.tenantModules.find((m) => m.tenantId === tenant?.id && m.moduleKey === key && m.activated);

  if (!tenant || !branch) return <main className="wrap"><h1>APP RESTAURANTE</h1><p>Este usuario no tiene establecimientos asignados.</p></main>;

  const ctx: Ctx = { db, userId: user.id, tenant, branchId: branch.id, mutate, notify, canDo };
  const nav: [PanelTabKey, string, string, Permission][] = [
    ['dashboard', 'Dashboard', 'dashboard', 'dashboard.ver'], ['productos', 'Productos', 'productos', 'productos.ver'],
    ['inventario', 'Inventario', 'inventario', 'inventario.ver'], ['ventas', 'Ventas / POS', 'ventas', 'ventas.ver'],
    ['gastronomia', 'Pedidos y cocina', 'gastronomia', 'operaciones.ver'], ['clientes', 'Clientes', 'clientes', 'clientes.ver'],
    ['lealtad', 'Lealtad / Sellos', 'clientes', 'clientes.ver'],
    ['proveedores', 'Proveedores', 'proveedores', 'proveedores.ver'], ['caja', 'Caja', 'caja', 'caja.ver'],
    ['reportes', 'Reportes', 'reportes', 'reportes.ver'], ['personal', 'Personal', 'personal', 'personal.ver'],
    ['planes', 'Planes y módulos', 'dashboard', 'planes.ver'], ['configuracion', 'Configuración', 'dashboard', 'dashboard.ver'],
  ];
  const visible = nav.filter(([, , mod, perm]) => moduleOn(mod) && canDo(perm));
  const activeTab = visible.some(([k]) => k === tab) ? tab : 'dashboard';

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <strong>APP RESTAURANTE{embedded && storeName ? ` — ${storeName}` : ''}</strong>
          <span className="badge">adaptador local de desarrollo · datos demo</span>
        </div>
        {!embedded && (
          <div className="top-controls">
            <label>Usuario (demo, sin Auth real)
              <select value={user.id} onChange={(e) => setUserId(e.target.value)}>
                {db.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
              </select>
            </label>
            <label>Establecimiento
              <select value={tenant.id} onChange={(e) => setTenantId(e.target.value)}>
                {tenants.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </label>
          </div>
        )}
        <p className="muted small">
          {tenant.sector} · {tenant.municipality}, {tenant.state} · Rol local: {user.isSuperAdmin ? 'superadmin de plataforma' : membership?.role ?? 'sin membresía'}
          {' '}· Estos módulos guardan en el navegador (localStorage), aún no en Supabase. Los datos demo no son reales.
        </p>
      </header>
      <nav className="nav" aria-label="Módulos">
        {visible.map(([key, label]) => (
          <button key={key} type="button" className={activeTab === key ? 'active' : ''} onClick={() => setTab(key)}>{label}</button>
        ))}
      </nav>
      {toast && <div className="toast" role="status">{toast}</div>}
      <main className="wrap">
        {activeTab === 'dashboard' && <Guard ctx={ctx} module="dashboard" perm="dashboard.ver"><Dashboard ctx={ctx} /></Guard>}
        {activeTab === 'productos' && <Guard ctx={ctx} module="productos" perm="productos.ver"><Products ctx={ctx} /></Guard>}
        {activeTab === 'inventario' && <Guard ctx={ctx} module="inventario" perm="inventario.ver"><Inventory ctx={ctx} /></Guard>}
        {activeTab === 'ventas' && <Guard ctx={ctx} module="ventas" perm="ventas.ver"><Pos ctx={ctx} /></Guard>}
        {activeTab === 'gastronomia' && <Guard ctx={ctx} module="gastronomia" perm="operaciones.ver"><Gastro ctx={ctx} /></Guard>}
        {activeTab === 'clientes' && <Guard ctx={ctx} module="clientes" perm="clientes.ver"><People ctx={ctx} kind="customers" /></Guard>}
        {activeTab === 'lealtad' && <Guard ctx={ctx} module="clientes" perm="clientes.ver"><Loyalty ctx={ctx} /></Guard>}
        {activeTab === 'proveedores' && <Guard ctx={ctx} module="proveedores" perm="proveedores.ver"><People ctx={ctx} kind="suppliers" /></Guard>}
        {activeTab === 'caja' && <Guard ctx={ctx} module="caja" perm="caja.ver"><Cash ctx={ctx} /></Guard>}
        {activeTab === 'reportes' && <Guard ctx={ctx} module="reportes" perm="reportes.ver"><Reports ctx={ctx} /></Guard>}
        {activeTab === 'personal' && <Guard ctx={ctx} module="personal" perm="personal.ver"><Staff ctx={ctx} /></Guard>}
        {activeTab === 'planes' && <Guard ctx={ctx} module="dashboard" perm="planes.ver"><Plans ctx={ctx} /></Guard>}
        {activeTab === 'configuracion' && <Settings ctx={ctx} resetDemo={() => { setDb(repo.resetDemo()); notify('Datos demo restablecidos.'); }} />}
      </main>
      <footer className="wrap muted small">Plataforma SaaS multisectorial en construcción por etapas. Sin cobros reales ni integraciones conectadas en este bloque.</footer>
    </div>
  );
}

function Guard({ ctx, module, perm, children }: { ctx: Ctx; module: string; perm: Permission; children: React.ReactNode }) {
  const on = ctx.db.tenantModules.find((m) => m.tenantId === ctx.tenant.id && m.moduleKey === module && m.activated);
  if (!on) return <section className="card"><h2>Módulo no activado</h2><p>Actívalo en Configuración → Módulos (si tu plan y permisos lo permiten).</p></section>;
  if (!ctx.canDo(perm)) return <section className="card"><h2>Sin permiso</h2><p>Tu rol/perfil no incluye <code>{perm}</code>. Denegación por defecto.</p></section>;
  return <>{children}</>;
}

function Dashboard({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const sales = scoped(db, user, tenant.id, db.sales).filter((s) => s.status === 'confirmada');
  const today = new Date().toDateString();
  const todaySales = sales.filter((s) => new Date(s.createdAt).toDateString() === today);
  const low = scoped(db, user, tenant.id, db.products).filter((p) => p.active && p.kind === 'producto' && p.stock <= p.minStock);
  const pendingOps = scoped(db, user, tenant.id, db.operations).filter((o) => ['solicitada', 'confirmada', 'en_ejecucion'].includes(o.status));
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(); d.setDate(d.getDate() - (6 - i));
    const total = sales.filter((s) => new Date(s.createdAt).toDateString() === d.toDateString()).reduce((a, s) => a + s.total, 0);
    return { label: d.toLocaleDateString('es-MX', { weekday: 'short' }), total };
  });
  const max = Math.max(...days.map((d) => d.total), 1);
  return (
    <section>
      <h1>Dashboard — {tenant.name}</h1>
      <div className="grid">
        <div className="card"><h3>Ventas de hoy</h3><p className="kpi">{money(todaySales.reduce((a, s) => a + s.total, 0), tenant.currency)}</p><p className="muted">{todaySales.length} operaciones</p></div>
        <div className="card"><h3>Ingresos brutos (histórico local)</h3><p className="kpi">{money(sales.reduce((a, s) => a + s.total, 0), tenant.currency)}</p><p className="muted">Ingresos, no utilidades.</p></div>
        <div className="card"><h3>Pedidos en curso</h3><p className="kpi">{pendingOps.length}</p></div>
        <div className="card"><h3>Alertas de stock mínimo</h3><p className="kpi">{low.length}</p>{low.map((p) => <p key={p.id} className="alert">{p.name}: {p.stock} {p.unit} (mín. {p.minStock})</p>)}</div>
      </div>
      <div className="card"><h3>Ventas últimos 7 días</h3>
        <div className="chart">{days.map((d) => (
          <div key={d.label} className="bar-wrap"><div className="bar" style={{ height: `${Math.max(4, (d.total / max) * 100)}%` }} title={money(d.total)} /><span>{d.label}</span><small>{money(d.total)}</small></div>
        ))}</div>
      </div>
      <div className="card"><h3>Actividad reciente</h3>
        {scoped(db, user, tenant.id, db.audit).slice(0, 8).map((a) => <p key={a.id} className="small">{fmtDate(a.createdAt)} · {a.action} · {a.detail}</p>)}
        {db.audit.length === 0 && <p className="muted">Aún sin actividad registrada en esta sesión demo.</p>}
      </div>
    </section>
  );
}

function Products({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products);
  const categories = scoped(db, user, tenant.id, db.categories);
  const [editing, setEditing] = useState<Product | null>(null);
  const canEdit = ctx.canDo('productos.editar');
  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const data = {
      name: String(f.get('name')), description: String(f.get('description') ?? ''),
      categoryId: String(f.get('categoryId')), kind: String(f.get('kind')) as Product['kind'],
      sku: String(f.get('sku') ?? ''), price: Number(f.get('price')), cost: Number(f.get('cost') || 0),
      stock: Number(f.get('stock') || 0), minStock: Number(f.get('minStock') || 0),
      unit: String(f.get('unit') || 'pza'), variants: String(f.get('variants') ?? ''),
      available: f.get('available') === 'on',
    };
    if (!data.name || data.price < 0) return ctx.notify('Nombre y precio válido son obligatorios.');
    const ok = ctx.mutate((d) => {
      if (editing) { Object.assign(d.products.find((p) => p.id === editing.id)!, data); audit(d, tenant.id, ctx.userId, 'producto.editar', data.name); }
      else { d.products.unshift({ id: uid(), tenantId: tenant.id, active: true, ...data }); audit(d, tenant.id, ctx.userId, 'producto.crear', data.name); }
    });
    if (ok) { setEditing(null); (e.target as HTMLFormElement).reset(); ctx.notify('Producto guardado.'); }
  };
  return (
    <section><h1>Productos y servicios</h1>
      {canEdit && (
        <form className="card form" onSubmit={submit} key={editing?.id ?? 'nuevo'}>
          <h3>{editing ? `Editar: ${editing.name}` : 'Nuevo producto o servicio'}</h3>
          <label>Nombre<input name="name" required defaultValue={editing?.name} /></label>
          <label>Descripción<input name="description" defaultValue={editing?.description} /></label>
          <label>Categoría<select name="categoryId" defaultValue={editing?.categoryId}>{categories.filter((c) => c.active).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Tipo<select name="kind" defaultValue={editing?.kind ?? 'producto'}><option value="producto">Producto físico</option><option value="servicio">Servicio</option></select></label>
          <label>Código interno<input name="sku" defaultValue={editing?.sku} /></label>
          <label>Precio<input name="price" type="number" min="0" step="0.01" required defaultValue={editing?.price} /></label>
          <label>Costo<input name="cost" type="number" min="0" step="0.01" defaultValue={editing?.cost ?? 0} /></label>
          <label>Existencias<input name="stock" type="number" min="0" step="0.01" defaultValue={editing?.stock ?? 0} /></label>
          <label>Stock mínimo<input name="minStock" type="number" min="0" step="0.01" defaultValue={editing?.minStock ?? 0} /></label>
          <label>Unidad<input name="unit" defaultValue={editing?.unit ?? 'pza'} /></label>
          <label>Variantes (tallas/colores/presentación)<input name="variants" defaultValue={editing?.variants} /></label>
          <label className="check"><input name="available" type="checkbox" defaultChecked={editing?.available ?? true} /> Disponible para venta/menú</label>
          <div className="row"><button className="primary">{editing ? 'Guardar cambios' : 'Agregar'}</button>
          {editing && <button type="button" onClick={() => setEditing(null)}>Cancelar edición</button>}</div>
        </form>
      )}
      {canEdit && <CategoryForm ctx={ctx} />}
      <div className="card table-wrap"><table><thead><tr><th>Nombre</th><th>Tipo</th><th>Precio</th><th>Costo</th><th>Existencias</th><th>Disponible</th><th></th></tr></thead>
        <tbody>{products.map((p) => (
          <tr key={p.id} className={p.active ? '' : 'inactive'}>
            <td>{p.name}<br /><small className="muted">{p.sku} {p.variants}</small></td><td>{p.kind}</td>
            <td>{money(p.price, tenant.currency)}</td><td>{money(p.cost, tenant.currency)}</td>
            <td>{p.kind === 'producto' ? `${p.stock} ${p.unit}` : '—'}{p.kind === 'producto' && p.stock <= p.minStock && <span className="alert"> bajo</span>}</td>
            <td>{p.available ? 'Sí' : 'No'}</td>
            <td className="row">{canEdit && <><button onClick={() => setEditing(p)}>Editar</button>
              <button onClick={() => ctx.mutate((d) => { const x = d.products.find((y) => y.id === p.id)!; x.active = !x.active; audit(d, tenant.id, ctx.userId, x.active ? 'producto.activar' : 'producto.desactivar', p.name); })}>{p.active ? 'Desactivar' : 'Activar'}</button></>}</td>
          </tr>))}</tbody></table></div>
    </section>
  );
}

function CategoryForm({ ctx }: { ctx: Ctx }) {
  return (
    <form className="card form inline" onSubmit={(e) => {
      e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name'));
      if (ctx.mutate((d) => { d.categories.unshift({ id: uid(), tenantId: ctx.tenant.id, name, active: true }); })) {
        (e.target as HTMLFormElement).reset(); ctx.notify('Categoría creada.');
      }
    }}>
      <label>Nueva categoría<input name="name" required /></label><button className="primary">Crear categoría</button>
    </form>
  );
}

function Inventory({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products).filter((p) => p.kind === 'producto');
  const movements = scoped(db, user, tenant.id, db.movements);
  return (
    <section><h1>Inventario</h1>
      {ctx.canDo('inventario.ajustar') && (
        <form className="card form" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          const type = String(f.get('type')) as 'entrada' | 'salida' | 'ajuste' | 'transferencia';
          const qty = Math.abs(Number(f.get('quantity')));
          const delta = type === 'salida' ? -qty : qty;
          if (ctx.mutate((d) => adjustInventory(d, tenant.id, String(f.get('productId')), delta, type, String(f.get('reason') || type), ctx.userId))) {
            (e.target as HTMLFormElement).reset(); ctx.notify('Movimiento registrado.');
          }
        }}>
          <h3>Registrar movimiento</h3>
          <label>Producto<select name="productId">{products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.stock} {p.unit})</option>)}</select></label>
          <label>Tipo<select name="type"><option value="entrada">Entrada / compra</option><option value="salida">Salida</option><option value="ajuste">Ajuste (+)</option><option value="transferencia">Transferencia entre sucursales (entrada)</option></select></label>
          <label>Cantidad<input name="quantity" type="number" min="0.01" step="0.01" required /></label>
          <label>Motivo<input name="reason" placeholder="Compra a proveedor, merma, conteo…" /></label>
          <button className="primary">Registrar</button>
        </form>
      )}
      <div className="card"><h3>Existencias y alertas</h3>
        {products.map((p) => <p key={p.id}>{p.name}: <strong>{p.stock} {p.unit}</strong> {p.stock <= p.minStock && <span className="alert">⚠ stock mínimo ({p.minStock})</span>}</p>)}
      </div>
      <div className="card table-wrap"><h3>Movimientos trazables</h3><table><thead><tr><th>Fecha</th><th>Producto</th><th>Tipo</th><th>Cantidad</th><th>Existencia después</th><th>Motivo</th></tr></thead>
        <tbody>{movements.slice(0, 50).map((m) => <tr key={m.id}><td>{fmtDate(m.createdAt)}</td><td>{db.products.find((p) => p.id === m.productId)?.name ?? m.productId}</td><td>{m.type}</td><td>{m.quantity}</td><td>{m.stockAfter}</td><td>{m.reason}</td></tr>)}</tbody></table>
        {movements.length === 0 && <p className="muted">Sin movimientos todavía.</p>}</div>
    </section>
  );
}

function Pos({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products).filter((p) => p.active && p.available);
  const customers = scoped(db, user, tenant.id, db.customers).filter((c) => c.active);
  const sales = scoped(db, user, tenant.id, db.sales);
  const [cart, setCart] = useState<{ productId: string; quantity: number }[]>([]);
  const [discount, setDiscount] = useState(0);
  const [method, setMethod] = useState<Sale['paymentMethod']>('efectivo');
  const [customerId, setCustomerId] = useState('');
  const [ticket, setTicket] = useState<Sale | null>(null);
  const items = cart.map((c) => { const p = products.find((x) => x.id === c.productId)!; return { productId: p.id, name: p.name, quantity: c.quantity, unitPrice: p.price }; });
  const subtotal = items.reduce((a, i) => a + i.quantity * i.unitPrice, 0);
  const total = Math.max(0, subtotal - discount) * (1 + tenant.taxRate);
  const add = (id: string) => setCart((c) => { const ex = c.find((x) => x.productId === id); return ex ? c.map((x) => x.productId === id ? { ...x, quantity: x.quantity + 1 } : x) : [...c, { productId: id, quantity: 1 }]; });
  const confirm = () => {
    let created: Sale | null = null;
    const ok = ctx.mutate((d) => { created = createSale(d, { tenantId: tenant.id, branchId: ctx.branchId, userId: ctx.userId, customerId: customerId || undefined, items, discount, paymentMethod: method, taxRate: tenant.taxRate }); });
    if (ok && created) { setTicket(created); setCart([]); setDiscount(0); ctx.notify(`Venta ${(created as Sale).folio} confirmada; inventario descontado.`); }
  };
  return (
    <section><h1>Ventas / POS</h1>
      <div className="grid2">
        <div className="card"><h3>Productos disponibles</h3>
          <div className="product-grid">{products.map((p) => (
            <button key={p.id} className="product-btn" onClick={() => add(p.id)} disabled={!ctx.canDo('ventas.crear')}>
              {p.name}<br /><strong>{money(p.price, tenant.currency)}</strong><br /><small>{p.kind === 'producto' ? `${p.stock} ${p.unit}` : 'servicio'}</small>
            </button>))}</div>
        </div>
        <div className="card"><h3>Carrito</h3>
          {items.map((i) => (
            <div key={i.productId} className="row spread"><span>{i.name} × {i.quantity}</span><span>{money(i.quantity * i.unitPrice, tenant.currency)}</span>
              <button onClick={() => setCart((c) => c.map((x) => x.productId === i.productId ? { ...x, quantity: x.quantity - 1 } : x).filter((x) => x.quantity > 0))}>−</button></div>
          ))}
          {items.length === 0 && <p className="muted">Toca un producto para agregarlo.</p>}
          <label>Cliente (opcional)<select value={customerId} onChange={(e) => setCustomerId(e.target.value)}><option value="">Público general</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Descuento ({tenant.currency})<input type="number" min="0" step="0.01" value={discount} onChange={(e) => setDiscount(Number(e.target.value))} /></label>
          <label>Método de pago<select value={method} onChange={(e) => setMethod(e.target.value as Sale['paymentMethod'])}><option value="efectivo">Efectivo</option><option value="tarjeta">Tarjeta</option><option value="transferencia">Transferencia</option><option value="otro">Otro</option></select></label>
          <p>Subtotal {money(subtotal, tenant.currency)} · Impuesto {(tenant.taxRate * 100).toFixed(0)}% · <strong>Total {money(total, tenant.currency)}</strong></p>
          <button className="primary big" disabled={items.length === 0 || !ctx.canDo('ventas.crear')} onClick={confirm}>Confirmar venta</button>
        </div>
      </div>
      {ticket && (
        <div className="card ticket" id="ticket"><h3>Ticket {ticket.folio} — {tenant.name}</h3>
          <p className="small">{fmtDate(ticket.createdAt)} · Pago: {ticket.paymentMethod}</p>
          {ticket.items.map((i) => <div key={i.productId} className="row spread"><span>{i.name} × {i.quantity}</span><span>{money(i.quantity * i.unitPrice, tenant.currency)}</span></div>)}
          <p>Subtotal {money(ticket.subtotal, tenant.currency)} · Descuento {money(ticket.discount, tenant.currency)} · Impuesto {money(ticket.tax, tenant.currency)}</p>
          <p><strong>Total {money(ticket.total, tenant.currency)}</strong></p>
          <button onClick={() => window.print()}>Imprimir ticket (navegador)</button>
          <p className="muted small">Impresora térmica ESC/POS: adaptador no conectado (ver Configuración).</p>
        </div>
      )}
      <div className="card table-wrap"><h3>Historial de ventas</h3><table><thead><tr><th>Folio</th><th>Fecha</th><th>Total</th><th>Pago</th><th>Estado</th><th></th></tr></thead>
        <tbody>{sales.slice(0, 30).map((s) => <tr key={s.id}><td>{s.folio}</td><td>{fmtDate(s.createdAt)}</td><td>{money(s.total, tenant.currency)}</td><td>{s.paymentMethod}</td><td>{s.status}</td>
          <td className="row"><button onClick={() => setTicket(s)}>Ticket</button>
          {s.status === 'confirmada' && ctx.canDo('ventas.cancelar') && <button onClick={() => { if (ctx.mutate((d) => { cancelSale(d, tenant.id, s.id, ctx.userId); })) ctx.notify(`Venta ${s.folio} cancelada; inventario revertido.`); }}>Cancelar</button>}</td></tr>)}</tbody></table></div>
    </section>
  );
}

function Gastro({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products).filter((p) => p.active);
  const categories = scoped(db, user, tenant.id, db.categories);
  const ops = scoped(db, user, tenant.id, db.operations);
  const [cart, setCart] = useState<{ productId: string; quantity: number }[]>([]);
  const [channel, setChannel] = useState('mesa');
  const [table, setTable] = useState('Mesa 1');
  const [customer, setCustomer] = useState('');
  const add = (id: string) => setCart((c) => { const ex = c.find((x) => x.productId === id); return ex ? c.map((x) => x.productId === id ? { ...x, quantity: x.quantity + 1 } : x) : [...c, { productId: id, quantity: 1 }]; });
  const create = () => {
    const items = cart.map((c) => { const p = products.find((x) => x.id === c.productId)!; return { productId: p.id, name: p.name, quantity: c.quantity, unitPrice: p.price }; });
    const ok = ctx.mutate((d) => {
      d.operations.unshift({ id: uid(), tenantId: tenant.id, branchId: ctx.branchId, type: 'pedido', channel,
        tableLabel: channel === 'mesa' ? table : 'Para llevar', customerName: customer || 'Cliente', items,
        total: items.reduce((a, i) => a + i.quantity * i.unitPrice, 0), status: 'solicitada', paymentStatus: 'pendiente',
        notes: '', history: [{ status: 'solicitada', at: nowISO(), userId: ctx.userId }], createdAt: nowISO(),
        folio: `P-${String(d.operations.filter((o) => o.tenantId === tenant.id).length + 1).padStart(4, '0')}` });
      audit(d, tenant.id, ctx.userId, 'pedido.crear', `${channel} ${channel === 'mesa' ? table : ''}`);
    });
    if (ok) { setCart([]); ctx.notify('Pedido creado (solicitado). Confírmalo para enviarlo a cocina.'); }
  };
  const act = (_opId: string, fn: (d: DB) => void, msg: string) => { if (ctx.mutate(fn)) ctx.notify(msg); };
  const statusLabel: Record<string, string> = { solicitada: 'Solicitada', confirmada: 'Confirmada', en_ejecucion: 'En cocina / ejecución', finalizada: 'Finalizada', rechazada: 'Rechazada', cancelada: 'Cancelada', vencida: 'Vencida' };
  return (
    <section><h1>Gastronomía: menú, pedidos y cocina</h1>
      <div className="card"><h3>Menú digital (disponibilidad)</h3>
        {categories.map((cat) => (
          <div key={cat.id}><h4>{cat.name}</h4>
            {products.filter((p) => p.categoryId === cat.id).map((p) => (
              <div key={p.id} className="row spread"><span>{p.name} — {money(p.price, tenant.currency)} {p.available ? '' : '(no disponible)'}</span>
                <span className="row">
                  {ctx.canDo('productos.editar') && <button onClick={() => ctx.mutate((d) => { const x = d.products.find((y) => y.id === p.id)!; x.available = !x.available; })}>{p.available ? 'Marcar no disponible' : 'Marcar disponible'}</button>}
                  <button disabled={!p.available || !ctx.canDo('operaciones.editar')} onClick={() => add(p.id)}>Agregar al pedido</button>
                </span></div>
            ))}</div>
        ))}
      </div>
      <div className="card form"><h3>Nuevo pedido</h3>
        <label>Canal<select value={channel} onChange={(e) => setChannel(e.target.value)}><option value="mesa">Mesa / en establecimiento</option><option value="para_llevar">Para llevar</option><option value="mostrador">Mostrador</option></select></label>
        {channel === 'mesa' && <label>Mesa<select value={table} onChange={(e) => setTable(e.target.value)}>{[1, 2, 3, 4, 5, 6].map((n) => <option key={n}>Mesa {n}</option>)}</select></label>}
        <label>Cliente<input value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder="Nombre (opcional)" /></label>
        {cart.map((c) => <p key={c.productId}>{products.find((p) => p.id === c.productId)?.name} × {c.quantity}</p>)}
        <button className="primary" disabled={cart.length === 0} onClick={create}>Crear pedido</button>
      </div>
      <div className="card"><h3>Comandas / cocina y pedidos</h3>
        {ops.map((op) => (
          <article key={op.id} className="op">
            <div className="row spread"><strong>{op.folio} · {op.tableLabel} · {op.customerName}</strong><span>{money(op.total, tenant.currency)}</span></div>
            <p className="small">{op.items.map((i) => `${i.name} × ${i.quantity}`).join(' · ') || 'Sin artículos'}</p>
            <p className="small">Estado: <strong>{statusLabel[op.status]}</strong> · Pago: <strong>{op.paymentStatus}</strong> (ejes separados)</p>
            <div className="row wrap">
              {TRANSITIONS[op.status].map((to) => (
                <button key={to} disabled={!ctx.canDo('operaciones.editar')} onClick={() => act(op.id, (d) => {
                  const i = d.operations.findIndex((o) => o.id === op.id);
                  d.operations[i] = transitionOperation(d.operations[i], to as OperationStatus, ctx.userId);
                  audit(d, tenant.id, ctx.userId, 'operacion.transicion', `${op.folio}: ${op.status} → ${to}`);
                }, `${op.folio}: ${statusLabel[to]}`)}>{statusLabel[to]}</button>
              ))}
              {op.paymentStatus === 'pendiente' && ['confirmada', 'en_ejecucion', 'finalizada'].includes(op.status) && (
                <button className="primary" disabled={!ctx.canDo('operaciones.editar')} onClick={() => act(op.id, (d) => {
                  const i = d.operations.findIndex((o) => o.id === op.id);
                  d.operations[i] = payOperation(d.operations[i], ctx.userId);
                  audit(d, tenant.id, ctx.userId, 'operacion.pago', op.folio);
                }, `${op.folio} marcado pagado.`)}>Registrar pago</button>
              )}
              {op.paymentStatus === 'pagada' && (
                <button disabled={!ctx.canDo('operaciones.editar')} onClick={() => act(op.id, (d) => {
                  const i = d.operations.findIndex((o) => o.id === op.id);
                  d.operations[i] = refundOperation(d.operations[i], ctx.userId);
                }, `${op.folio} reembolsado.`)}>Reembolsar</button>
              )}
            </div>
            <p className="muted small">Historial: {op.history.map((h) => `${h.status} ${fmtDate(h.at)}`).join(' → ')}</p>
          </article>
        ))}
        {ops.length === 0 && <p className="muted">Sin pedidos.</p>}
      </div>
    </section>
  );
}

function People({ ctx, kind }: { ctx: Ctx; kind: 'customers' | 'suppliers' }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const isCustomers = kind === 'customers';
  const rows = isCustomers ? scoped(db, user, tenant.id, db.customers) : scoped(db, user, tenant.id, db.suppliers);
  const sales = scoped(db, user, tenant.id, db.sales);
  const canEdit = ctx.canDo(isCustomers ? 'clientes.editar' : 'proveedores.editar');
  return (
    <section><h1>{isCustomers ? 'Clientes' : 'Proveedores'}</h1>
      {canEdit && (
        <form className="card form" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          const ok = ctx.mutate((d) => {
            if (isCustomers) d.customers.unshift({ id: uid(), tenantId: tenant.id, name: String(f.get('name')), phone: String(f.get('phone') ?? ''), email: String(f.get('email') ?? ''), notes: String(f.get('notes') ?? ''), segment: String(f.get('segment') ?? 'general'), active: true });
            else d.suppliers.unshift({ id: uid(), tenantId: tenant.id, name: String(f.get('name')), contact: String(f.get('contact') ?? ''), phone: String(f.get('phone') ?? ''), email: String(f.get('email') ?? ''), terms: String(f.get('terms') ?? ''), products: String(f.get('products') ?? ''), active: true });
            audit(d, tenant.id, ctx.userId, isCustomers ? 'cliente.crear' : 'proveedor.crear', String(f.get('name')));
          });
          if (ok) { (e.target as HTMLFormElement).reset(); ctx.notify('Registro guardado.'); }
        }}>
          <h3>Nuevo registro</h3>
          <label>Nombre<input name="name" required /></label>
          {!isCustomers && <label>Contacto<input name="contact" /></label>}
          <label>Teléfono<input name="phone" /></label>
          <label>Correo<input name="email" type="email" /></label>
          {isCustomers ? <><label>Segmento<input name="segment" placeholder="frecuente, general…" /></label><label>Preferencias / notas<input name="notes" /></label></>
            : <><label>Productos suministrados<input name="products" /></label><label>Condiciones<input name="terms" placeholder="Contado, crédito 15 días…" /></label></>}
          <button className="primary">Guardar</button>
        </form>
      )}
      <div className="card">
        {rows.map((r) => (
          <div key={r.id} className="row spread">
            <span><strong>{r.name}</strong> <span className="muted small">{r.phone} {r.email}
              {isCustomers && ` · compras: ${sales.filter((s) => s.customerId === r.id && s.status === 'confirmada').length}`}
              {!isCustomers && 'products' in r && ` · ${(r as { products: string }).products} · ${(r as { terms: string }).terms}`}</span>
              {!r.active && ' (inactivo)'}</span>
            {canEdit && <button onClick={() => ctx.mutate((d) => {
              const list = (isCustomers ? d.customers : d.suppliers) as { id: string; active: boolean }[];
              const x = list.find((y) => y.id === r.id)!; x.active = !x.active;
            })}>{r.active ? 'Desactivar' : 'Activar'}</button>}
          </div>
        ))}
        {rows.length === 0 && <p className="muted">Sin registros.</p>}
      </div>
    </section>
  );
}

function Cash({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const sessions = scoped(db, user, tenant.id, db.cashSessions);
  const open = sessions.find((s) => s.status === 'abierta');
  const movs = open ? db.cashMovements.filter((m) => m.sessionId === open.id) : [];
  const canOperate = ctx.canDo('caja.operar');
  return (
    <section><h1>Caja</h1>
      {!open && canOperate && (
        <form className="card form" onSubmit={(e) => {
          e.preventDefault(); const amt = Number(new FormData(e.currentTarget).get('amount'));
          if (ctx.mutate((d) => openCash(d, tenant.id, ctx.branchId, ctx.userId, amt))) ctx.notify('Caja abierta.');
        }}><h3>Apertura de caja</h3><label>Fondo inicial<input name="amount" type="number" min="0" step="0.01" required /></label>
          <button className="primary">Abrir caja</button></form>
      )}
      {!open && <p className="card muted">No hay caja abierta.{!canOperate && ' Tu perfil no incluye caja.operar.'}</p>}
      {open && (
        <div className="card"><h3>Caja abierta desde {fmtDate(open.openedAt)}</h3>
          <p>Fondo inicial {money(open.openingAmount, tenant.currency)} · Esperado ahora <strong>{money(cashExpected(db, open.id), tenant.currency)}</strong></p>
          {movs.map((m) => <p key={m.id} className="small">{fmtDate(m.createdAt)} · {m.type} · {money(m.amount, tenant.currency)} · {m.reason}</p>)}
          {canOperate && <>
            <form className="form inline" onSubmit={(e) => {
              e.preventDefault(); const f = new FormData(e.currentTarget);
              if (ctx.mutate((d) => { d.cashMovements.unshift({ id: uid(), tenantId: tenant.id, sessionId: open.id, type: String(f.get('type')) as 'entrada' | 'salida' | 'retiro', amount: Math.abs(Number(f.get('amount'))), reason: String(f.get('reason') ?? ''), userId: ctx.userId, createdAt: nowISO() }); audit(d, tenant.id, ctx.userId, 'caja.movimiento', String(f.get('type'))); })) { (e.target as HTMLFormElement).reset(); ctx.notify('Movimiento de caja registrado.'); }
            }}>
              <label>Tipo<select name="type"><option value="entrada">Entrada</option><option value="salida">Salida</option><option value="retiro">Retiro</option></select></label>
              <label>Monto<input name="amount" type="number" min="0.01" step="0.01" required /></label>
              <label>Motivo<input name="reason" /></label><button className="primary">Registrar</button>
            </form>
            <form className="form inline" onSubmit={(e) => {
              e.preventDefault(); const counted = Number(new FormData(e.currentTarget).get('counted'));
              if (ctx.mutate((d) => closeCash(d, tenant.id, open.id, ctx.userId, counted))) ctx.notify('Caja cerrada; revisa la diferencia en el historial.');
            }}><label>Efectivo contado al cierre<input name="counted" type="number" min="0" step="0.01" required /></label>
              <button className="primary">Cerrar caja (corte)</button></form>
          </>}
        </div>
      )}
      <div className="card table-wrap"><h3>Historial de cortes</h3><table><thead><tr><th>Apertura</th><th>Cierre</th><th>Esperado</th><th>Contado</th><th>Diferencia</th><th>Estado</th></tr></thead>
        <tbody>{sessions.map((s) => <tr key={s.id}><td>{fmtDate(s.openedAt)}</td><td>{s.closedAt ? fmtDate(s.closedAt) : '—'}</td>
          <td>{s.expectedAmount !== undefined ? money(s.expectedAmount, tenant.currency) : '—'}</td>
          <td>{s.countedAmount !== undefined ? money(s.countedAmount, tenant.currency) : '—'}</td>
          <td>{s.difference !== undefined ? money(s.difference, tenant.currency) : '—'}</td><td>{s.status}</td></tr>)}</tbody></table></div>
    </section>
  );
}

function download(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

function Reports({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const [from, setFrom] = useState(() => new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10));
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const report = useMemo(() => salesReport(db, tenant.id, `${from}T00:00:00`, `${to}T23:59:59`), [db, tenant.id, from, to]);
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const products = scoped(db, user, tenant.id, db.products);
  const customers = scoped(db, user, tenant.id, db.customers);
  const csv = () => {
    const lines = ['folio,fecha,total,pago,estado', ...scoped(db, user, tenant.id, db.sales)
      .filter((s) => s.createdAt >= `${from}T00:00:00` && s.createdAt <= `${to}T23:59:59`)
      .map((s) => [s.folio, s.createdAt, s.total, s.paymentMethod, s.status].join(','))];
    download(`ventas-${tenant.id}-${from}-a-${to}.csv`, lines.join('\n'), 'text/csv');
  };
  return (
    <section><h1>Reportes</h1>
      <div className="card form inline">
        <label>Desde<input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label>Hasta<input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></label>
        <button onClick={csv}>Exportar ventas CSV</button>
        <button onClick={() => download(`reporte-${from}-a-${to}.json`, JSON.stringify(report, null, 2), 'application/json')}>Exportar reporte JSON</button>
      </div>
      <div className="grid">
        <div className="card"><h3>Ventas confirmadas</h3><p className="kpi">{report.salesCount}</p><p className="muted">Canceladas: {report.cancelledCount}</p></div>
        <div className="card"><h3>Ingresos brutos</h3><p className="kpi">{money(report.grossIncome, tenant.currency)}</p><p className="muted">No son utilidades: no se restan costos ni gastos.</p></div>
        <div className="card"><h3>Descuentos</h3><p className="kpi">{money(report.discounts, tenant.currency)}</p><p className="muted">Impuesto incluido/cobrado: {money(report.tax, tenant.currency)}</p></div>
        <div className="card"><h3>Por método de pago</h3>{Object.entries(report.byPayment).map(([k, v]) => <p key={k}>{k}: {money(v, tenant.currency)}</p>)}</div>
      </div>
      <div className="card"><h3>Productos más vendidos (periodo)</h3>
        {report.topProducts.map((p) => <p key={p.name}>{p.name}: {p.quantity} · {money(p.amount, tenant.currency)}</p>)}
        {report.topProducts.length === 0 && <p className="muted">Sin ventas en el periodo.</p>}</div>
      <div className="card"><h3>Inventario y clientes (actual)</h3>
        <p>Productos activos: {products.filter((p) => p.active).length} · Con stock bajo: {products.filter((p) => p.kind === 'producto' && p.stock <= p.minStock).length} · Clientes registrados: {customers.length}</p></div>
    </section>
  );
}

function Staff({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const actor = db.users.find((u) => u.id === ctx.userId)!;
  const actorMembership = membershipOf(db, actor.id, tenant.id);
  const memberships = db.memberships.filter((m) => m.tenantId === tenant.id);
  const [editingId, setEditingId] = useState<string | null>(null);
  const editing = memberships.find((m) => m.id === editingId);
  const canEdit = ctx.canDo('personal.editar');

  const saveMembership = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const role = String(f.get('role')) as 'owner' | 'admin' | 'staff';
    const profiles = f.getAll('profiles').map(String);
    const grants = String(f.get('grants') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const denies = String(f.get('denies') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const invalid = [...grants, ...denies].filter((p) => !(PERMISSIONS as readonly string[]).includes(p));
    if (invalid.length) return ctx.notify(`Permisos no reconocidos: ${invalid.join(', ')}`);
    if (editing) {
      const check = canManageMembership(actor, actorMembership, editing.userId, editing.role, role);
      if (!check.ok) return ctx.notify(check.reason ?? 'No permitido.');
      if (ctx.mutate((d) => { Object.assign(d.memberships.find((m) => m.id === editing.id)!, { role, profiles, grants, denies }); audit(d, tenant.id, ctx.userId, 'personal.editar', `${editing.userId} → ${role}`); })) {
        setEditingId(null); ctx.notify('Membresía actualizada.');
      }
    } else {
      const name = String(f.get('name')); const email = String(f.get('email'));
      const newId = uid();
      const check = canManageMembership(actor, actorMembership, newId, null, role);
      if (!check.ok) return ctx.notify(check.reason ?? 'No permitido.');
      if (ctx.mutate((d) => {
        d.users.push({ id: newId, name, email, isSuperAdmin: false, active: true });
        d.memberships.push({ id: uid(), userId: newId, tenantId: tenant.id, role, profiles, grants, denies, active: true });
        audit(d, tenant.id, ctx.userId, 'personal.invitar', `${name} (${role}) — invitación local demo, sin correo enviado`);
      })) { (e.target as HTMLFormElement).reset(); ctx.notify('Miembro agregado. Nota: en este staging no se envía correo de invitación (integración no conectada).'); }
    }
  };

  return (
    <section><h1>Personal y permisos</h1>
      <p className="muted">RBAC + ABAC: rol + perfiles combinables + permisos individuales; las denegaciones explícitas prevalecen. Nadie eleva sus propios privilegios; un admin no nombra admins ni modifica owners.</p>
      <div className="card">
        {memberships.map((m) => {
          const u = db.users.find((x) => x.id === m.userId);
          return (
            <div key={m.id} className="op">
              <div className="row spread"><strong>{u?.name} <span className="muted small">{u?.email}</span></strong><span>{m.role}{m.active ? '' : ' · inactivo'}</span></div>
              <p className="small">Perfiles: {m.profiles.join(', ') || '—'} · Extras: {m.grants.join(', ') || '—'} · Denegados: {m.denies.join(', ') || '—'}</p>
              <p className="muted small">Permisos efectivos: {[...effectivePermissions(m)].join(', ') || 'ninguno'}</p>
              {canEdit && <div className="row">
                <button onClick={() => setEditingId(editingId === m.id ? null : m.id)}>Editar</button>
                <button onClick={() => {
                  const check = canManageMembership(actor, actorMembership, m.userId, m.role, m.role);
                  if (!check.ok) return ctx.notify(check.reason ?? 'No permitido.');
                  ctx.mutate((d) => { const x = d.memberships.find((y) => y.id === m.id)!; x.active = !x.active; audit(d, tenant.id, ctx.userId, x.active ? 'personal.activar' : 'personal.desactivar', u?.name ?? m.userId); });
                }}>{m.active ? 'Desactivar' : 'Activar'}</button>
              </div>}
            </div>
          );
        })}
      </div>
      {canEdit && (
        <form className="card form" onSubmit={saveMembership} key={editing?.id ?? 'nuevo'}>
          <h3>{editing ? 'Editar membresía' : 'Invitar / agregar miembro (local demo)'}</h3>
          {!editing && <><label>Nombre<input name="name" required /></label><label>Correo<input name="email" type="email" required /></label></>}
          <label>Rol<select name="role" defaultValue={editing?.role ?? 'staff'}><option value="staff">Staff</option><option value="admin">Admin</option><option value="owner">Owner</option></select></label>
          <fieldset><legend>Perfiles combinables</legend>
            {PROFILE_NAMES.map((p) => <label key={p} className="check"><input type="checkbox" name="profiles" value={p} defaultChecked={editing?.profiles.includes(p)} /> {p}</label>)}
          </fieldset>
          <label>Permisos individuales extra (separados por coma)<input name="grants" defaultValue={editing?.grants.join(', ')} placeholder="reportes.ver, caja.operar" /></label>
          <label>Denegaciones explícitas (prevalecen)<input name="denies" defaultValue={editing?.denies.join(', ')} placeholder="ventas.cancelar" /></label>
          <p className="muted small">Permisos válidos: {PERMISSIONS.join(', ')}</p>
          <div className="row"><button className="primary">{editing ? 'Guardar' : 'Agregar miembro'}</button>
          {editing && <button type="button" onClick={() => setEditingId(null)}>Cancelar</button>}</div>
        </form>
      )}
    </section>
  );
}

function Plans({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const plan = PLANS.find((p) => p.id === tenant.planId) ?? PLANS[0];
  const isOwner = ctx.canDo('modulos.editar');
  return (
    <section><h1>Planes y módulos SaaS</h1>
      <p className="muted">Catálogo de diseño. Precios de referencia; no hay cobros reales ni pasarela conectada. Se separan: módulo disponible / incluido en plan / contratado / activado / permiso del usuario.</p>
      <div className="grid">
        {PLANS.map((p) => (
          <div key={p.id} className={`card ${p.id === plan.id ? 'highlight' : ''}`}>
            <h3>{p.name} {p.id === plan.id && '(actual)'}</h3>
            <p className="kpi">{money(p.priceMonthly, 'MXN')}<small>/mes ref.</small></p>
            <p className="small">{p.limits}</p>
            <p className="small">Incluye: {p.includedModules.map((k) => MODULES.find((m) => m.key === k)?.name ?? k).join(', ')}</p>
            {p.id !== plan.id && <button disabled={!isOwner} onClick={() => {
              if (ctx.mutate((d) => { d.tenants.find((t) => t.id === tenant.id)!.planId = p.id; audit(d, tenant.id, ctx.userId, 'plan.cambiar', p.name); }))
                ctx.notify(`Plan cambiado a ${p.name} (sin cobro: pasarela no conectada). Revisa módulos en Configuración.`);
            }}>Cambiar a este plan</button>}
          </div>
        ))}
      </div>
      <div className="card table-wrap"><h3>Estado de módulos en {tenant.name}</h3>
        <table><thead><tr><th>Módulo</th><th>Sector</th><th>Estado</th></tr></thead><tbody>
          {MODULES.map((m) => {
            const tm = db.tenantModules.find((x) => x.tenantId === tenant.id && x.moduleKey === m.key);
            return <tr key={m.key}><td>{m.name}<br /><small className="muted">{m.description}</small></td><td>{m.sector}</td>
              <td>{moduleState(plan, m.key, !!tm?.contracted, !!tm?.activated)}</td></tr>;
          })}
        </tbody></table></div>
    </section>
  );
}

function Settings({ ctx, resetDemo }: { ctx: Ctx; resetDemo: () => void }) {
  const { db, tenant } = ctx;
  const plan = PLANS.find((p) => p.id === tenant.planId) ?? PLANS[0];
  const branches = db.branches.filter((b) => b.tenantId === tenant.id);
  const canConfig = ctx.canDo('configuracion.editar');
  const canModules = ctx.canDo('modulos.editar');
  return (
    <section><h1>Configuración — {tenant.name}</h1>
      {canConfig ? (
        <form className="card form" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          if (ctx.mutate((d) => {
            Object.assign(d.tenants.find((t) => t.id === tenant.id)!, {
              name: String(f.get('name')), sector: String(f.get('sector')), municipality: String(f.get('municipality')),
              state: String(f.get('state')), currency: String(f.get('currency')), timezone: String(f.get('timezone')),
              taxRate: Number(f.get('taxRate')) / 100, schedule: String(f.get('schedule')), phone: String(f.get('phone')),
            });
            audit(d, tenant.id, ctx.userId, 'configuracion.editar', tenant.name);
          })) ctx.notify('Configuración guardada solo para este establecimiento.');
        }} key={tenant.id}>
          <h3>Datos del establecimiento</h3>
          <label>Nombre<input name="name" required defaultValue={tenant.name} /></label>
          <label>Giro / sector<input name="sector" defaultValue={tenant.sector} /></label>
          <label>Municipio<input name="municipality" defaultValue={tenant.municipality} /></label>
          <label>Estado<input name="state" defaultValue={tenant.state} /></label>
          <label>Moneda<input name="currency" defaultValue={tenant.currency} /></label>
          <label>Zona horaria<input name="timezone" defaultValue={tenant.timezone} /></label>
          <label>Impuesto sobre ventas (%)<input name="taxRate" type="number" min="0" max="100" step="0.01" defaultValue={tenant.taxRate * 100} /></label>
          <label>Horario<input name="schedule" defaultValue={tenant.schedule} /></label>
          <label>Teléfono<input name="phone" defaultValue={tenant.phone} /></label>
          <button className="primary">Guardar</button>
        </form>
      ) : <p className="card muted">Sin permiso configuracion.editar.</p>}

      <div className="card"><h3>Sucursales</h3>
        {branches.map((b) => <p key={b.id}>{b.name} — {b.address} {b.active ? '' : '(inactiva)'}</p>)}
        {canConfig && <form className="form inline" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          if (ctx.mutate((d) => { d.branches.push({ id: uid(), tenantId: tenant.id, name: String(f.get('name')), address: String(f.get('address') ?? ''), active: true }); audit(d, tenant.id, ctx.userId, 'sucursal.crear', String(f.get('name'))); })) {
            (e.target as HTMLFormElement).reset(); ctx.notify('Sucursal creada.');
          }
        }}><label>Nombre<input name="name" required /></label><label>Dirección<input name="address" /></label><button className="primary">Agregar sucursal</button></form>}
      </div>

      <div className="card"><h3>Módulos del establecimiento</h3>
        <p className="muted small">Contratado y activado son estados distintos; el permiso del usuario es otra capa. Solo el owner (modulos.editar) cambia esto.</p>
        {MODULES.map((m) => {
          const tm = db.tenantModules.find((x) => x.tenantId === tenant.id && x.moduleKey === m.key);
          const state = moduleState(plan, m.key, !!tm?.contracted, !!tm?.activated);
          return (
            <div key={m.key} className="row spread"><span>{m.name} <span className="badge">{state}</span></span>
              <span className="row">
                <label className="check"><input type="checkbox" disabled={!canModules} checked={!!tm?.contracted} onChange={(e) => ctx.mutate((d) => {
                  let x = d.tenantModules.find((y) => y.tenantId === tenant.id && y.moduleKey === m.key);
                  if (!x) { x = { tenantId: tenant.id, moduleKey: m.key, contracted: false, activated: false }; d.tenantModules.push(x); }
                  x.contracted = e.target.checked; if (!e.target.checked && !plan.includedModules.includes(m.key)) x.activated = false;
                })} /> contratado</label>
                <label className="check"><input type="checkbox" disabled={!canModules} checked={!!tm?.activated} onChange={(e) => {
                  if (e.target.checked && !tm?.contracted && !plan.includedModules.includes(m.key))
                    return ctx.notify('Primero contrata el módulo o cambia a un plan que lo incluya.');
                  ctx.mutate((d) => {
                    let x = d.tenantModules.find((y) => y.tenantId === tenant.id && y.moduleKey === m.key);
                    if (!x) { x = { tenantId: tenant.id, moduleKey: m.key, contracted: false, activated: false }; d.tenantModules.push(x); }
                    x.activated = e.target.checked;
                    audit(d, tenant.id, ctx.userId, e.target.checked ? 'modulo.activar' : 'modulo.desactivar', m.key);
                  });
                }} /> activado</label>
              </span></div>
          );
        })}
      </div>

      <div className="card"><h3>Integraciones</h3>
        {INTEGRATIONS.map((i) => <p key={i.key}><strong>{i.name}</strong> — <span className="badge">{i.status.replace('_', ' ')}</span><br /><span className="muted small">Requiere: {i.requires}</span></p>)}
      </div>

      <div className="card"><h3>Datos de demostración</h3>
        <p className="muted">Este staging usa un adaptador local (localStorage) con datos demo etiquetados. No son datos reales y se pueden restablecer o borrar del navegador.</p>
        <div className="row"><button onClick={resetDemo}>Restablecer datos demo</button>
          <button onClick={() => { localStorage.removeItem('app-restaurante-staging-db-v1'); ctx.notify('Datos locales borrados; recarga la página para regenerar la demo.'); }}>Borrar datos locales</button></div>
      </div>

      <div className="card"><h3>Auditoría reciente</h3>
        {db.audit.filter((a) => a.tenantId === tenant.id).slice(0, 15).map((a) => <p key={a.id} className="small">{fmtDate(a.createdAt)} · {a.action} · {a.detail}</p>)}
      </div>
    </section>
  );
}

function Loyalty({ ctx }: { ctx: Ctx }) {
  const { db, tenant } = ctx;
  const user = db.users.find((u) => u.id === ctx.userId)!;
  const customers = scoped(db, user, tenant.id, db.customers).filter((c) => c.active);
  const cards = scoped(db, user, tenant.id, db.loyaltyCards ?? []);
  const canEdit = ctx.canDo('clientes.editar');
  return (
    <section><h1>Lealtad / Sellos</h1>
      <p className="muted">Tarjetas de sellos locales de demostración. En Supabase existen punch_cards y loyalty_ledger; la sincronización está pendiente de reconciliar el esquema.</p>
      {canEdit && (
        <form className="card form inline" onSubmit={(e) => {
          e.preventDefault(); const f = new FormData(e.currentTarget);
          const customerId = String(f.get('customerId'));
          if (cards.some((c) => c.customerId === customerId && c.active)) return ctx.notify('Ese cliente ya tiene tarjeta activa.');
          if (ctx.mutate((d) => { d.loyaltyCards.unshift({ id: uid(), tenantId: tenant.id, customerId, stamps: 0, goal: Number(f.get('goal') || 10), rewardsRedeemed: 0, active: true }); audit(d, tenant.id, ctx.userId, 'lealtad.tarjeta_crear', customerId); }))
            ctx.notify('Tarjeta creada.');
        }}>
          <label>Cliente<select name="customerId">{customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <label>Sellos para recompensa<input name="goal" type="number" min="1" defaultValue="10" /></label>
          <button className="primary">Crear tarjeta</button>
        </form>
      )}
      <div className="card">
        {cards.map((card) => {
          const customer = customers.find((c) => c.id === card.customerId);
          const complete = card.stamps >= card.goal;
          return (
            <div key={card.id} className="row spread">
              <span><strong>{customer?.name ?? card.customerId}</strong> — {card.stamps}/{card.goal} sellos · recompensas canjeadas: {card.rewardsRedeemed}{complete ? ' · ¡tarjeta completa!' : ''}</span>
              {canEdit && <span className="row">
                <button disabled={complete} onClick={() => ctx.mutate((d) => { const x = d.loyaltyCards.find((y) => y.id === card.id)!; x.stamps += 1; audit(d, tenant.id, ctx.userId, 'lealtad.sello', customer?.name ?? card.customerId); })}>Agregar sello</button>
                <button disabled={!complete} onClick={() => { if (ctx.mutate((d) => { const x = d.loyaltyCards.find((y) => y.id === card.id)!; x.stamps = 0; x.rewardsRedeemed += 1; audit(d, tenant.id, ctx.userId, 'lealtad.canje', customer?.name ?? card.customerId); })) ctx.notify('Recompensa canjeada; tarjeta reiniciada.'); }}>Canjear recompensa</button>
              </span>}
            </div>
          );
        })}
        {cards.length === 0 && <p className="muted">Sin tarjetas. Crea un cliente primero si hace falta.</p>}
      </div>
    </section>
  );
}
