-- APP RESTAURANTE — Semilla de catálogos (sin negocios ni usuarios reales).
-- Precios de planes: referencia de diseño, no son cobros ni oferta vigente.

insert into public.permissions (key, description, module_key) values
  ('dashboard.read',    'Ver indicadores del dashboard',        'dashboard'),
  ('products.read',     'Ver productos y categorías',           'productos'),
  ('products.write',    'Crear y editar productos',             'productos'),
  ('inventory.read',    'Ver existencias y movimientos',        'inventario'),
  ('inventory.adjust',  'Ajustar inventario',                   'inventario'),
  ('sales.read',        'Ver ventas e historial',               'ventas'),
  ('sales.write',       'Registrar ventas en POS',              'ventas'),
  ('sales.cancel',      'Cancelar ventas',                      'ventas'),
  ('customers.read',    'Ver clientes y lealtad',               'clientes'),
  ('customers.write',   'Crear y editar clientes',              'clientes'),
  ('suppliers.read',    'Ver proveedores',                      'proveedores'),
  ('suppliers.write',   'Crear y editar proveedores',           'proveedores'),
  ('cash.read',         'Ver caja y cortes',                    'caja'),
  ('cash.write',        'Operar caja (abrir, mover, cerrar)',   'caja'),
  ('reports.read',      'Ver reportes y exportaciones',         'reportes'),
  ('staff.read',        'Ver personal y permisos',              'personal'),
  ('staff.write',       'Gestionar personal y permisos',        'personal'),
  ('settings.write',    'Editar configuración y sucursales',    'configuracion'),
  ('modules.write',     'Activar o desactivar módulos',         'configuracion'),
  ('operations.read',   'Ver pedidos y operaciones',            'gastronomia'),
  ('operations.write',  'Crear y mover operaciones',            'gastronomia'),
  ('kitchen.read',      'Ver comandas de cocina',               'gastronomia'),
  ('plans.read',        'Ver plan y módulos contratados',       'configuracion')
on conflict (key) do nothing;

-- Owner: todo. Admin: todo menos modules.write. Staff: operación diaria.
insert into public.role_permissions (role, permission_key)
select 'owner', key from public.permissions
on conflict do nothing;

insert into public.role_permissions (role, permission_key)
select 'admin', key from public.permissions where key <> 'modules.write'
on conflict do nothing;

insert into public.role_permissions (role, permission_key) values
  ('staff', 'dashboard.read'), ('staff', 'products.read'),
  ('staff', 'inventory.read'), ('staff', 'sales.read'),
  ('staff', 'sales.write'),    ('staff', 'customers.read'),
  ('staff', 'customers.write'),('staff', 'cash.read'),
  ('staff', 'operations.read'),('staff', 'operations.write'),
  ('staff', 'kitchen.read')
on conflict do nothing;

-- Perfiles combinables (se suman al rol; el deny individual sigue prevaleciendo).
insert into public.profile_permissions (profile_key, permission_key) values
  ('cajero',     'cash.write'),      ('cajero',     'sales.cancel'),
  ('cocina',     'kitchen.read'),    ('cocina',     'operations.write'),
  ('inventario', 'inventory.adjust'),('inventario', 'products.write'),
  ('inventario', 'suppliers.read'),
  ('reportes',   'reports.read')
on conflict do nothing;

insert into public.modules (key, name, description, sector) values
  ('dashboard',   'Dashboard',              'Indicadores y actividad reciente',        'nucleo'),
  ('productos',   'Productos y servicios',  'Catálogo, categorías, precios y costos',  'nucleo'),
  ('inventario',  'Inventario',             'Existencias, movimientos y alertas',      'nucleo'),
  ('ventas',      'Ventas y POS',           'Punto de venta, tickets e historial',     'nucleo'),
  ('clientes',    'Clientes',               'Directorio, historial y lealtad',         'nucleo'),
  ('proveedores', 'Proveedores',            'Directorio y condiciones',                'nucleo'),
  ('caja',        'Caja',                   'Apertura, cierre y cortes',               'nucleo'),
  ('reportes',    'Reportes',               'Ventas por periodo y exportaciones',      'nucleo'),
  ('personal',    'Personal y permisos',    'Membresías, perfiles y permisos',         'nucleo'),
  ('gastronomia', 'Gastronomía',            'Menú, pedidos, comandas/cocina y mesas',  'gastronomia'),
  ('agenda',      'Agenda y citas',         'Servicios, salud y belleza',              'servicios'),
  ('alojamiento', 'Alojamiento',            'Habitaciones y reservaciones',            'alojamiento')
on conflict (key) do nothing;

insert into public.plans (id, name, price_monthly_mxn, limits) values
  ('basico',  'Básico',  149, '{"branches": 1, "users": 3,  "products": 200}'::jsonb),
  ('negocio', 'Negocio', 349, '{"branches": 3, "users": 15, "products": null}'::jsonb),
  ('pro',     'Pro',     699, '{"branches": null, "users": null, "products": null}'::jsonb)
on conflict (id) do nothing;

insert into public.plan_modules (plan_id, module_key) values
  ('basico', 'dashboard'), ('basico', 'productos'), ('basico', 'ventas'),
  ('basico', 'clientes'),  ('basico', 'caja'),
  ('negocio', 'dashboard'), ('negocio', 'productos'), ('negocio', 'inventario'),
  ('negocio', 'ventas'), ('negocio', 'clientes'), ('negocio', 'proveedores'),
  ('negocio', 'caja'), ('negocio', 'reportes'), ('negocio', 'personal'),
  ('negocio', 'gastronomia')
on conflict do nothing;

insert into public.plan_modules (plan_id, module_key)
select 'pro', key from public.modules
on conflict do nothing;
