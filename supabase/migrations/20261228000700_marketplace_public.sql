-- APP RESTAURANTE — Marketplace público (capa de descubrimiento municipal).
--
-- Qué se expone y por qué es seguro:
-- * La visibilidad es OPT-IN: is_public nace en false y solo el negocio
--   (permiso settings.write, política stores_update existente) puede activarla.
-- * anon NO recibe acceso a ninguna tabla base (sigue revocado desde
--   20261228000300). Solo puede leer las VISTAS marketplace_* de abajo, que
--   seleccionan únicamente columnas públicas y filtran por is_public + is_active.
--   Las vistas se ejecutan con los privilegios de su dueño, por eso el filtro
--   y la lista de columnas de cada vista SON el límite de seguridad: no agregar
--   columnas internas (costos, sku, stock, teléfono, impuestos, etc.).
-- * Nunca se exponen: clientes, ventas/operaciones, pagos, inventario exacto,
--   costos, personal/membresías, suscripciones, configuración ni auditoría.
-- * Productos: solo disponibles y activos de tiendas públicas (sin stock).
-- * Promociones: solo activas y vigentes en el momento de la consulta.
-- * Sucursales: nombre y dirección de tiendas públicas (el negocio acepta al
--   activar su visibilidad; es su dirección comercial de atención al público).
-- * La geografía (municipio/localidad) es solo para descubrir negocios;
--   no otorga acceso a ningún dato interno.

alter table public.stores
  add column if not exists public_description text not null default ''
    check (length(public_description) <= 280),
  add column if not exists locality text
    check (locality is null or length(trim(locality)) between 1 and 120),
  add column if not exists is_public boolean not null default false,
  add column if not exists is_open boolean not null default false;

comment on column public.stores.is_public is
  'Opt-in del negocio: visible en el marketplace público. Por defecto false.';
comment on column public.stores.is_open is
  'Abierto/cerrado controlado por el negocio para el marketplace.';
comment on column public.stores.public_description is
  'Descripción breve que el negocio muestra a clientes en el marketplace.';

create index if not exists stores_marketplace_idx
  on public.stores (is_public, is_open, municipality)
  where is_public;

-- Vistas públicas curadas -----------------------------------------------------

create or replace view public.marketplace_stores as
select
  s.id,
  s.slug,
  s.name,
  s.accent_color,
  s.sector,
  s.municipality,
  s.locality,
  s.state,
  s.public_description,
  s.schedule,
  s.is_open
from public.stores s
where s.is_public and s.is_active;

create or replace view public.marketplace_branches as
select
  b.id,
  b.store_id,
  b.name,
  b.address
from public.branches b
join public.stores s on s.id = b.store_id
where s.is_public and s.is_active and b.is_active;

create or replace view public.marketplace_categories as
select
  c.id,
  c.store_id,
  c.name,
  c.sort_order
from public.categories c
join public.stores s on s.id = c.store_id
where s.is_public and s.is_active and c.is_active;

create or replace view public.marketplace_products as
select
  p.id,
  p.store_id,
  p.category_id,
  p.name,
  p.description,
  p.kind,
  p.price,
  p.unit,
  p.image_url
from public.products p
join public.stores s on s.id = p.store_id
where s.is_public and s.is_active and p.is_active and p.is_available;

create or replace view public.marketplace_promotions as
select
  pr.id,
  pr.store_id,
  pr.name,
  pr.description,
  pr.discount_type,
  pr.discount_value,
  pr.starts_at,
  pr.ends_at
from public.promotions pr
join public.stores s on s.id = pr.store_id
where s.is_public and s.is_active and pr.is_active
  and (pr.starts_at is null or pr.starts_at <= now())
  and (pr.ends_at is null or pr.ends_at >= now());

-- Solo lectura pública sobre las vistas; las tablas base siguen cerradas a anon.
revoke all on public.marketplace_stores, public.marketplace_branches,
  public.marketplace_categories, public.marketplace_products,
  public.marketplace_promotions from public;
grant select on public.marketplace_stores, public.marketplace_branches,
  public.marketplace_categories, public.marketplace_products,
  public.marketplace_promotions to anon, authenticated;

-- Alta pública de Panorama Café (primer negocio de validación).
-- Idempotente: si la tienda aún no existe (instalación desde cero), no hace
-- nada; si existe, la deja visible y abierta con sus datos públicos. Solo
-- rellena la descripción si está vacía, para no pisar textos del negocio.
update public.stores
set is_public = true,
    is_open = true,
    sector = 'cafeteria',
    municipality = 'San Agustín Loxicha',
    state = coalesce(state, 'Oaxaca'),
    public_description = case
      when trim(public_description) = ''
        then 'Café de especialidad y antojitos en San Agustín Loxicha.'
      else public_description
    end
where slug = 'panorama-cafe';
