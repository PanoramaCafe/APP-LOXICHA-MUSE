# Migraciones Supabase — esquema desde cero

> **Actualización 28-dic-2026:** el propietario confirmó que no tiene el SQL
> de las migraciones 001–010 y autorizó construir el SQL desde cero. Las
> migraciones de esta carpeta (`20261228000100`–`20261228000500`) son para un
> **proyecto Supabase nuevo y vacío**; no aplicar sobre el proyecto anterior.
> Pasos de aplicación y verificación en [`../README.md`](../README.md).
> El registro histórico de reconciliación se conserva abajo como contexto.

---
# Migraciones Supabase — estado y reconciliación pendiente

Fecha de este registro: 28 de diciembre de 2026.

## Hechos confirmados

- Según `CURRENT_STATUS.md`, `SECURITY_STATUS.md` y `CHANGELOG.md` (24-dic-2026),
  las migraciones **001 a 010 están aplicadas remotamente** en el proyecto
  Supabase "App Restaurante". Alcances documentados: 005 identidad de
  plataforma y permisos, 006 refuerzo de funciones, 007 catálogo de permisos y
  privilegios, 008 políticas RLS por permisos, 009 permisos en funciones
  operativas, 010 clientes, equipo y canje de recompensas. De 001–004 no hay
  descripción detallada en la documentación.
- **No hay SQL de esas migraciones en Git** y esta carpeta se creó vacía de SQL
  el 28-dic-2026. No se inventó ni se reconstruyó ninguna migración a partir de
  descripciones, conforme a la regla del proyecto.
- 20 tablas identificadas, todas con RLS habilitado según verificaciones
  previas: `audit_logs`, `categories`, `customer_phone_guards`, `customers`,
  `loyalty_ledger`, `order_items`, `orders`, `product_variants`, `products`,
  `promotion_redemptions`, `promotion_rewards`, `promotions`, `punch_cards`,
  `store_members`, `store_secrets`, `stores`, `platform_members`,
  `permissions`, `role_permissions`, `store_member_permissions`.
- Columnas confirmadas solo por el código frontend: `stores(id, slug, name,
  accent_color)` y `store_members(store_id, user_id, role)`. El resto de
  columnas **no está documentado**.
- Funciones documentadas: `is_platform_admin` (usada por el frontend),
  `is_store_member`, `is_store_owner_or_admin`, `resolve_store_actor_role`,
  `create_order_from_cart`, `get_order_by_tracking_token`,
  `cancel_order_with_side_effects`, `complete_order_and_stamp`,
  `confirm_order_and_queue_pos`, `grant_pos_stamp_and_rollover`,
  `issue_reward_and_rollover_card`.

## Por qué no hay una migración 011 propuesta todavía

El esquema no está suficientemente documentado (sin columnas, tipos, llaves ni
políticas concretas). Escribir SQL ahora sería inventar el esquema y arriesgar
duplicar tablas o romper RLS. En su lugar queda este contrato/plan.

## Plan de reconciliación (siguiente bloque, requiere acceso al proyecto)

1. Con acceso autorizado al proyecto Supabase, exportar el esquema real
   (definiciones de tablas, columnas, constraints, índices, políticas RLS y
   funciones) y el historial de migraciones remoto.
2. Guardar el SQL exacto recuperado en esta carpeta como `001_*.sql` …
   `010_*.sql`, en orden histórico, sin reaplicar nada.
3. Comparar esquema real contra la documentación y registrar diferencias en
   `CURRENT_STATUS.md` / `SECURITY_STATUS.md`.
4. Solo después, proponer la migración siguiente (011) para lo que el panel
   local ya modela y no tiene tabla confirmada: inventario/movimientos, caja,
   proveedores, planes/módulos SaaS y sucursales — marcada PENDIENTE DE
   REVISIÓN, no destructiva, RLS habilitado en toda tabla nueva y políticas por
   membresía (`store_members`) + permisos (`permissions`/`role_permissions`/
   `store_member_permissions`).
5. Implementar el adaptador Supabase del panel
   (`src/infrastructure/supabaseRepository.ts`) contra ese esquema verificado,
   reutilizando las RPC operativas existentes en vez de duplicarlas.

## Reglas que se mantienen

- No desactivar RLS ni usar políticas generales para resolver errores.
- No aplicar cambios remotos sin autorización ni reaplicar migraciones.
- `store_secrets` sin acceso directo para `anon`/`authenticated`.
- Ninguna credencial en Git; `service_role` nunca en el frontend.
