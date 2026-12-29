# Arquitectura — APP RESTAURANTE (bloque 28-dic-2026)

Monolito modular React + Vite + TypeScript. Tres aplicaciones lógicas en el
mismo proyecto (marketplace público, panel de negocio, administración general);
este bloque construye el **panel de negocio** sobre lo existente.

> **Actualización 29-dic-2026 (Bloque B):** el frontend se organizó en
> módulos por dominio con registro central del panel. El detalle vigente
> (mapa de módulos, reglas de dependencia, cómo crear/corregir un módulo)
> está en [`docs/ARQUITECTURA_MODULAR.md`](ARQUITECTURA_MODULAR.md). Este
> documento conserva las capas y decisiones de fondo.

## Capas

| Capa | Carpeta | Responsabilidad |
|---|---|---|
| Presentación | `src/modules/`, `src/shared/`, `src/presentation/`, `src/features/` | UI responsive por módulos de dominio con registro central; `PanelApp` orquestador delgado, auth y `DashboardLayout` existentes. Ver `docs/ARQUITECTURA_MODULAR.md` |
| Aplicación | `src/application/` | Casos de uso transaccionales: venta, cancelación, inventario, caja, reportes |
| Dominio | `src/domain/` | Tipos, catálogo de módulos/planes, motor de operaciones (máquina de estados) |
| Seguridad | `src/security/` | RBAC+ABAC de dominio: roles, perfiles combinables, permisos individuales, denegaciones que prevalecen |
| Infraestructura | `src/infrastructure/`, `src/lib/` | Repositorio local demo, semilla demo, contrato Supabase, cliente Supabase |
| Integraciones | `src/integrations/` | Adaptadores con estado honesto "no conectado" y requisitos |

## Multisectorialidad y multi-tenant

- Sin condicionales de giro dispersos: cada establecimiento activa **módulos**
  (dashboard, productos, inventario, ventas, gastronomía, clientes, lealtad,
  proveedores, caja, reportes, personal, agenda, alojamiento…). Estados
  separados: disponible / incluido en plan / contratado / activado / permiso
  del usuario.
- Todo dato lleva `tenantId`; las lecturas pasan por `scoped()` que exige
  membresía activa. Un usuario puede pertenecer a varios establecimientos y
  cambiar entre ellos (en el panel real, por slug `/panel/:slug` con
  `store_members`).
- Motor transversal de operaciones (`pedido`, `reservacion`, `cita`,
  `compra`) con estados solicitada → confirmada → en ejecución → finalizada y
  salidas rechazada/cancelada/vencida. El **pago es un eje separado**:
  finalizar no implica pagada. Transiciones inválidas se rechazan.

## Persistencia: estado honesto

- **Hoy**: adaptador local de desarrollo/demo (`localStorage`, datos demo
  etiquetados de Panorama Café y una papelería demo, borrables en
  Configuración). Permite arrancar y probar sin credenciales.
- **Supabase**: Auth + `store_members` + RPC `is_platform_admin` ya funcionaban
  y se conservan. Los módulos del panel **aún no** leen/escriben en las tablas
  reales porque el esquema 001–010 no está en Git y las columnas no están
  documentadas. Contrato y mapeo módulo→tabla en
  `src/infrastructure/supabaseRepository.ts`; plan en
  `supabase/migrations/README.md`.
- Sin variables `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` la app ya no
  truena: entra en modo demo explícito y lo dice en pantalla. Con variables,
  el flujo real de login se conserva intacto.

## Seguridad

- La autoridad final sigue siendo Supabase Auth + RLS + RPC protegidas.
  `src/security/permissions.ts` es la capa de dominio (misma semántica:
  denegación por defecto, denegaciones explícitas prevalecen, nadie eleva sus
  privilegios, admin no nombra admins ni modifica owners) y está probada con
  unit tests. Ocultar botones nunca sustituye RLS.
- Pendiente: mapear los permisos locales a los 18 permisos reales del catálogo
  `permissions` (nombres no documentados) tras reconciliar el esquema.

## Pruebas

`npm test` (vitest): aislamiento multi-tenant, RBAC/ABAC y denegaciones,
venta/inventario/caja, transiciones de operaciones, catálogo SaaS y lealtad.
