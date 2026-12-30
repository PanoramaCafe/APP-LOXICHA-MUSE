# Arquitectura modular — APP RESTAURANTE

Fecha: 29 de diciembre de 2026 (Bloque B, Personas).

Objetivo: que corregir un error o actualizar una parte de la app toque
**un solo módulo**, sin miedo a romper los demás. Antes, `PanelApp.tsx`
concentraba 13 pantallas en ~1,575 líneas y `Marketplace.tsx` era otro
monolito; ahora cada dominio vive en su carpeta con límites claros y el
panel se arma desde un registro central.

## Mapa de módulos

```
src/
  modules/
    registry.ts          Registro central de módulos del panel
    resumen/             Dashboard del panel
    productos/           Menú/Catálogo (variantes, disponibilidad,
                         importar/exportar CSV en catalogo.ts) + inventario
    ventas/              POS e historial de ventas
    pedidos/             Pedidos y cocina (incluye solicitudes marketplace)
    clientes/            Clientes del negocio + lealtad/sellos
    proveedores/         Proveedores
    caja/                Caja y cortes
    reportes/            Reportes y exportaciones
    personal/            Personal, permisos, invitaciones, sucursal asignada
    configuracion/       Configuración, sucursales, módulos, planes
    marketplace/         Marketplace público (sin login) y solicitudes
    cuenta-cliente/      Cuenta opcional de cliente: favoritos e historial
    plataforma/          Registro de negocios + panel del superadministrador
  shared/
    panel.ts             Contrato PanelContext + definición de módulo
    catalogLabels.ts     Giro→«Menú»/«Catálogo» y FOOD_SECTORS (único lugar)
    auth.ts              Sesión Supabase Auth (login/registro/salida)
    icons.tsx            Iconos SVG compartidos
    PeopleList.tsx       Lista genérica clientes/proveedores
  presentation/
    PanelApp.tsx         Orquestador delgado del panel (~360 líneas)
    styles.css           Sistema visual compartido del panel
    Marketplace.tsx      Shim de compatibilidad → modules/marketplace
    icons.tsx            Shim de compatibilidad → shared/icons
  domain/ application/ security/ infrastructure/ integrations/ features/
                         Capas existentes (ver docs/ARQUITECTURA.md)
```

Cada módulo tiene:

- **Componente(s)** de pantalla (`<Modulo>Panel.tsx` o página pública).
- **`services.ts`**: frontera de datos del módulo. Las escrituras reales
  pasan por el repositorio Supabase existente
  (`src/infrastructure/supabaseRepository.ts`) o por RPC del módulo; la
  demo escribe con `ctx.mutate`. No se duplica lógica de datos: si cambia
  una tabla o RPC, se ajusta en el `services.ts` del módulo dueño.
- **Lógica pura** cuando aplica (`invitations.ts`, `account.ts`): reglas y
  mapeos sin React, probados con unit tests.
- **`index.ts` público**: lo único que otros módulos y el registro pueden
  importar. Los internos del módulo no se importan desde fuera.
- **Estilos propios** cuando el módulo los necesita (`personal.css`,
  `cuenta.css`, `Marketplace.css`). El sistema visual común (tokens,
  tarjetas, formularios) sigue en `src/index.css` +
  `src/presentation/styles.css`: es diseño compartido, no de un módulo.

## Registro central del panel

`src/modules/registry.ts` define cada módulo del panel con: `id`, nombre,
nombre corto, icono, módulo SaaS requerido (`moduleKey`), permiso de UI,
si va en la barra inferior (`primary`), si solo lo ven owner/admin en el
layout real (`ownerOnly`) y el componente.

- `PanelApp` (orquestador) carga la fuente de datos, arma el
  `PanelContext` y renderiza navegación + módulo activo desde el registro.
- `DashboardLayout` (panel real) lee la misma navegación del registro;
  solo fija el orden visual de su barra lateral.
- **Agregar un módulo al panel = crear su carpeta + una entrada en el
  registro.** No se toca el layout, ni las guardas, ni la navegación.
- Quitarlo = quitar su entrada (y su carpeta cuando ya no se use).

Ojo: el registro controla visibilidad en la UI. La seguridad real la
imponen RLS + RPC en Supabase; ocultar un módulo no protege datos.

## Reglas de dependencia

1. Un módulo **no importa internos de otro módulo**: solo su `index.ts`
   público (ejemplo: marketplace importa `FavoriteButton` y
   `useFavorites` desde `../cuenta-cliente`, nunca sus archivos internos).
2. Los módulos del panel reciben todo por `PanelContext`
   (`src/shared/panel.ts`): datos, tenant, sucursal, `mutate` (demo),
   `runRemote` (Supabase), `canDo`, `notify`, `onNavigate`. No conocen al
   orquestador ni entre sí.
3. Lo compartido de verdad va a `src/shared/` (contratos, sesión, iconos)
   o a las capas existentes: `domain` (tipos/reglas), `application`
   (casos de uso demo), `security` (RBAC de dominio), `infrastructure`
   (repositorios y adaptadores), `integrations` (adaptadores externos).
4. `shared` no importa de `modules`. `domain` no importa de nadie.
5. Las rutas públicas nuevas se registran en `src/App.tsx` importando la
   página desde el `index.ts` del módulo dueño.
6. Datos reales y demo nunca se mezclan: la selección de fuente sigue en
   `src/infrastructure/panelData.ts` y cada módulo respeta
   `ctx.source`/`ctx.runRemote` (en real, nada se guarda local fingiendo).

## Cómo corregir un error en un módulo sin tocar los demás

1. Ubica el módulo dueño en el mapa de arriba (la pantalla que falla).
2. Reproduce con sus pruebas: `npm test` (lógica pura) y, si es de base de
   datos, `scripts/test-sql.py` (Postgres embebido).
3. Corrige dentro de `src/modules/<modulo>/`. Si el error es de datos,
   el ajuste va en su `services.ts` o en la migración/RPC del módulo.
4. Si la corrección exige cambiar el contrato compartido
   (`PanelContext`, registro), el cambio es deliberado y se revisa qué
   módulos lo consumen (`grep -r "PanelContext" src/modules`).
5. Verifica: `npm test`, `npm run lint` (0 errores) y
   `VITE_BASE_PATH=/APP-LOXICHA-MUSE/ npm run build`.

Ejemplo real de este bloque: la política RLS de favoritos consultaba
`stores` y fallaba porque el cliente no es miembro; la corrección quedó
en la migración 009 (validar contra la vista pública) sin tocar otros
módulos, y la prueba SQL que lo detectó vive en
`supabase/tests/personas_tests.sql`.

## Cómo crear un módulo nuevo (paso a paso)

1. Crea `src/modules/<modulo>/` con:
   - `<Modulo>Panel.tsx` (panel) o `<Modulo>Page.tsx` (ruta pública),
     recibiendo `PanelContext` si es del panel.
   - `services.ts` con su frontera de datos (repositorio/RPC; demo con
     `ctx.mutate` si aplica, siempre etiquetada).
   - Lógica pura separada si hay reglas (validaciones, mapeos).
   - `index.ts` exportando solo lo público.
   - `<modulo>.css` solo si necesita estilos propios.
2. Si es del panel: agrega su entrada a `src/modules/registry.ts`
   (id nuevo en `PanelTabKey` de `src/shared/panel.ts`, nombre, icono en
   `src/shared/icons.tsx` si falta, `moduleKey` del catálogo SaaS y
   permiso). Si es ruta pública: agrégala en `src/App.tsx`.
3. Si necesita tablas: migración versionada nueva en
   `supabase/migrations/` (siguiente número), RLS deny-by-default, RPC
   `security definer` con `search_path` fijo, errores en español, y
   regenera `supabase/install.sql` concatenando las migraciones en orden.
4. Pruebas: unitarias de su lógica pura en `tests/<modulo>.test.ts` y, si
   hay SQL, casos en `supabase/tests/<modulo>_tests.sql` (el runner los
   recoge solo). Nada se declara terminado sin pruebas en verde.
5. Documenta: estado en `CURRENT_STATUS.md`, seguridad en
   `SECURITY_STATUS.md`, matriz en `docs/MATRIZ_CUMPLIMIENTO.md` y este
   mapa si el módulo es nuevo.

## Convenciones de nombres

- Carpetas de módulo en español, minúsculas con guion: `cuenta-cliente`.
- Componentes `PascalCase`: `PersonalPanel`, `CuentaClientePage`.
- Archivos de lógica/servicios en minúsculas: `invitations.ts`,
  `account.ts`, `services.ts`, `hooks.ts`.
- Migraciones: `AAAAMMDDNNNN_nombre.sql` en `supabase/migrations/`.
- Pruebas TS en `tests/*.test.ts`; pruebas SQL en
  `supabase/tests/*_tests.sql` (corren con `scripts/test-sql.py`).
- Textos de UI en español de México; errores accionables y honestos
  (si algo no está conectado, se dice; nunca se simula).

## Estado de la modularización (29-dic-2026)

| Pieza | Estado |
|---|---|
| Panel (13 pantallas) | ✅ Extraídas a módulos; `PanelApp` orquestador delgado |
| Marketplace público | ✅ Módulo propio con su CSS |
| Personal e invitaciones | ✅ Módulo nuevo (Bloque B) |
| Cuenta de cliente | ✅ Módulo nuevo (Bloque B) |
| Registro central + guardas | ✅ `registry.ts`; layout sin listas duplicadas |
| Estilos del panel | ⚠️ Sistema visual compartido en `presentation/styles.css`; estilos específicos ya viven en su módulo. Plan: ir moviendo reglas por módulo cuando se toque cada pantalla, sin reescribir el CSS de golpe |
| `features/auth`, `features/store-tablet` | ⚠️ Siguen como están (login y layout reales funcionan); plan: mover a `modules/acceso` y que el layout viva junto al registro cuando se toque esa zona |
| `infrastructure/supabaseRepository.ts` | ⚠️ Repositorio único tras los `services.ts` de cada módulo; plan: partirlo por módulo cuando un cambio lo justifique, sin duplicar consultas |
| `application/services.ts` (demo) | ⚠️ Casos de uso del adaptador demo compartidos; se parten junto con su módulo si la demo crece |

La extracción se hizo sin cambiar comportamiento: mismas rutas, permisos,
fuentes de datos excluyentes y diseño delivery. Único cambio visible
menor: la barra lateral del panel real dice «Dashboard» (antes «Resumen»)
para unificar el nombre del registro; la barra inferior sigue diciendo
«Resumen».

## Bloque B en esta arquitectura

- `personal`: invitaciones por enlace (token hasheado en BD, un solo uso,
  expiración, jerarquía), asignación a sucursal y nombre visible. Sin
  envío de correo: no hay proveedor conectado; el adaptador queda
  documentado en `invitations.ts` (`invitationEmailAdapter`) pendiente de
  credenciales (proveedor transaccional + dominio verificado + función de
  servidor).
- `cuenta-cliente`: perfil, favoritos e historial propio con RLS por
  `auth.uid()`. Lealtad visible queda pendiente de una vinculación
  verificada aprobada por el propietario; no se finge.
- Migración `20261229000900_personas.sql` + pruebas
  `supabase/tests/personas_tests.sql` + `tests/personas.test.ts`.


## Menú/Catálogo (29-dic-2026)

- `productos/catalogo.ts`: lógica pura (CSV, plan de importación,
  precio final↔delta, «desde $X») probada en `tests/menuCatalogo.test.ts`.
- `shared/catalogLabels.ts`: único mapa giro→etiqueta; el registro usa
  `labelForSector` y marketplace reutiliza `FOOD_SECTORS` desde ahí.
- Datos reales: RPC `save_catalog_product`/`import_catalog` y variantes
  en `confirm_sale`/`create_public_request` (migración 010, sin aplicar
  aún a Supabase real); pruebas en `supabase/tests/menu_variants_tests.sql`.

## Actualización 29-dic-2026: extras del menú

`product_extras` (migración 012) cuelga del producto/grupo con RLS
`products.read/write`; el público solo lee la vista curada
`marketplace_product_extras`. Las RPC de pedido público, POS
(`confirm_sale`), pedido interno (`create_internal_operation`), editor
(`save_catalog_product`) e importador (`import_catalog`) validan extras
en servidor y guardan snapshot en `operation_items.extras`. Detalle en
`docs/MENU_AGRUPADO_EXTRAS.md`.


## Actualización 29-dic-2026: plataforma (registro + superadministrador)

- `plataforma/registro.ts`: lógica pura (catálogo de giros espejo de
  `business_sectors`, validación, slug, mensajes WhatsApp, mapeos, demo
  etiquetada) probada en `tests/plataforma.test.ts`.
- `plataforma/services.ts`: frontera RPC de la migración 016 (solicitud
  pública, estado folio+correo, listar/decidir/crear solo
  `platform_admins`, establecimientos, auditoría).
- Páginas públicas `/registra-tu-negocio` y `/soy-negocio`; panel
  `/superadmin` fuera del registro del panel de tienda (no es un módulo
  de un establecimiento: es el Nivel 3). Detalle:
  `docs/REGISTRO_NEGOCIOS_SUPERADMIN.md`.

## Actualización 29-dic-2026: Bloque C (compras y gastos)

- `compras/`: registrar compra con recepción, saldos por proveedor,
  abonos y cancelación; `gastos/`: registro rápido, categorías
  editables, comprobante privado y recurrentes mensuales. Ambos en el
  registro central con módulo SaaS y permiso propios
  (`compras.ver` / `gastos.ver`); sin `ownerOnly`, porque un empleado
  con permiso (perfil inventario) también registra compras.
- Cálculos puros compartidos en `src/domain/finanzas.ts` (costo
  promedio ponderado, saldos, rentabilidad por periodo, flujo, CSV),
  usados por Compras, Gastos, Reportes, Resumen y Proveedores sin que
  los módulos se importen entre sí. Espejo demo etiquetado en
  `src/application/finanzas.ts`; en real mandan las RPC de la migración
  017 tras los `services.ts` de cada módulo.
- Estilos compartidos del bloque en `src/shared/finanzas.css` (tokens
  del sistema visual, teléfono primero).

## Actualización 29-dic-2026: Bloque D (recetas y mesas)

- Lógica pura compartida en `src/domain/recetas.ts` (unidades,
  conversión, costo de receta/margen, necesidades y faltante) y
  `src/domain/mesas.ts` (estado de mesa derivado del pedido); la usan
  productos, ventas, pedidos, inventario y rentabilidad sin que los
  módulos se importen entre sí. Espejo demo en
  `src/application/recetas.ts`; en real mandan la RPC `save_recipe` y
  los triggers de consumo/reversa de la migración 018.
- `productos/RecetaEditor.tsx`: editor dentro del panel del producto
  (destino base/variante con factor/extra/elección, costo en vivo).
- `pedidos/MesasPanel.tsx`: vista visual de mesas dentro del módulo
  pedidos; la entrada «Mesas» del registro abre la misma bandeja con
  la vista del salón primero (sin duplicar el formulario de pedido).

## Actualización 29-dic-2026: Bloque E (agenda y citas)

- Lógica pura en `src/domain/agenda.ts` (disponibilidad, choques,
  estados, cancelación cliente, plantillas, checklist); la usan
  panel Agenda, marketplace y cuenta de cliente sin importarse entre
  módulos. En real mandan las RPC de la migración 019; cada cita se
  enlaza 1 a 1 con una operación tipo `cita` del motor transversal
  (folio, pago/caja, historial, alarma) sin duplicar cobros.
- `src/modules/agenda/` (panel día/semana + configuración) registrado
  en el registro central con módulo `agenda` y permiso `agenda.ver`,
  no primario en barra inferior. `marketplace/AppointmentBooking.tsx`
  es el flujo público «Agendar cita»; la home de comida no cambia.

## Bloque F — Alojamiento y eventos (29-dic-2026)

- `src/domain/alojamientoEventos.ts`: lógica pura de fechas/noches,
  totales, anticipo/saldo, disponibilidad, cupo, validaciones,
  etiquetas, cancelación, plantillas y checklists.
- Reservación (`reservacion`) y compra de boletos (`boleto`) enlazan
  1 a 1 con el motor transversal de operaciones (folio, seguimiento,
  pago parcial/caja, historial, alarma, clientes) sin duplicar
  cobros; excluidos de Pedidos/cocina/agenda.
- `src/modules/alojamiento/` y `src/modules/eventos/` (paneles) y
  `src/modules/booking/` (UI/CSS compartidos) registrados en el
  registro central con módulos `alojamiento`/`eventos` y permisos
  `alojamiento.ver`/`eventos.ver`, no primarios en barra inferior.
  `marketplace/LodgingBooking.tsx` y `marketplace/EventBooking.tsx`
  son los flujos públicos «Reservar»/«Comprar boletos»; la home de
  comida no cambia y un negocio de otro giro suma la sección.
- Migración 020: tablas con FK compuestas, RLS deny-by-default, RPC
  atómicas anti-sobreventa y vistas públicas curadas. Sin migración,
  el panel avisa en español y no sustituye datos por demo.

## Actualización 29-dic-2026: Bloque G (planes, límites y cobros)

- `plataforma/suscripciones.ts`: lógica pura (estados, vencimientos,
  límites/uso, validaciones de plan/pago, recordatorio WhatsApp,
  mapeos, demo etiquetada) probada en `tests/suscripciones.test.ts`.
- `plataforma/AdminPlanes.tsx` y `plataforma/AdminCobros.tsx`:
  pestañas del panel `/superadmin`; `plataforma/services.ts` suma la
  frontera RPC de la migración 021.
- La vista del negocio vive en `configuracion/PlanesPanel.tsx` (plan,
  uso, recibos, solicitud de ampliación) con aviso en
  `configuracion/SubscriptionBanner.tsx` montado por `PanelApp`.
  Detalle: `docs/PLANES_LIMITES_COBROS.md`.
