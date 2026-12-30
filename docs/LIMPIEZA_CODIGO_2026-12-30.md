# Limpieza de código muerto — 30-dic-2026

A petición de Jordy: borrar código muerto y limpiar la arquitectura/
estructura **sin modificar ni perder funciones**. Regla de oro aplicada:
cero cambio de comportamiento. No se tocaron lógica, textos, rutas,
permisos, precios ni flujos. No se hizo push, no se aplicaron
migraciones, no se tocaron datos reales. El agente principal republica
desde `dist/` como siempre.

## Cómo se probó que algo estaba muerto (antes de borrar)

1. Grafo de imports desde `src/main.tsx` (incluye rutas lazy
   `lazyScreen(() => import(...))` y el registro `src/modules/registry.ts`),
   cruzado con lo que importan `tests/`.
2. Exportaciones sin ninguna referencia fuera de su archivo **y** sin uso
   dentro de su propio archivo (una sola mención: su declaración),
   buscadas por palabra completa en `src/`, `tests/`, `scripts/`,
   `index.html`, `public/` y los `.md` vigentes.
3. Clases CSS sin ninguna mención en `src/`+`tests/`+`index.html`,
   descartando las que se arman dinámicamente (ver «conservado»).
4. Duplicados exactos por huella MD5 fuera de `node_modules/` y `dist/`.
5. `tsconfig` ya trae `noUnusedLocals`/`noUnusedParameters`: el código
   interno sin uso ya lo bloquea el compilador; quedaba solo lo exportado.

## Qué se borró, con evidencia

### Archivos completos (25 archivos, ~2.72 MB, la mayoría copias viejas)

| Archivo | Evidencia |
|---|---|
| `src/App.backup.tsx` (68 líneas) | Pantalla histórica de «comprobando conexión» de la plantilla inicial; inalcanzable desde `main.tsx`, sin referencias en `src/tests/scripts/index.html/public`. Solo lo mencionaban notas históricas. |
| `src/App.css` (73 líneas) + su `import` en `src/App.tsx` | Portada vieja (`.home-page`, `.home-card`, …): ninguna de sus clases se renderiza hoy; la primera pantalla es `FoodHomePage` con `Marketplace.css`. |
| `src/assets/hero.png`, `react.svg`, `vite.svg` (+ carpeta `src/assets/`) | Restos de la plantilla de Vite/React; cero imports. |
| `src/presentation/Marketplace.tsx`, `src/presentation/icons.tsx` | Shims de compatibilidad ya sin consumidores: todo importa de `src/modules/marketplace` y `src/shared/icons` directo. `presentation/` conserva `PanelApp.tsx` y `styles.css`, que sí se usan. |
| `src/modules/proveedores/services.ts` | Re-exportaba `upsertSupplier` y nadie lo importaba; el panel lee del contexto y las escrituras van por `src/shared/PeopleList.tsx`. |
| `publish-index.html`, `publish-404.html` (586 KB c/u, idénticos entre sí) | Copia vieja de una publicación de un solo archivo (29-dic). La publicación vigente sale de `dist/` (ver `docs/PUBLICACION_Y_RENDIMIENTO.md`); la auditoría de seguridad ya los llamaba «copias viejas». |
| Build viejo dentro de `docs/`: `index.html`, `404.html`, `offline.html`, `sw.js`, `favicon.svg`, `icons.svg`, `manifest.webmanifest`, `icons/*` (4), `assets/*` (2, ~1.42 MB) | Staging histórico del 30-dic 01:17 (bundle único pre-división). Varios eran duplicados exactos de `public/`; el resto era una versión anterior de la app. En `docs/` quedan solo los `.md` y `docs/menus/`. **No publicar desde `docs/`**: se publica `dist/` completo. |
| `scripts/__pycache__/*.pyc` (2) | Bytecode generado por Python; además `.gitignore` ahora ignora `__pycache__/` y `*.pyc`. |

### Exportaciones muertas (21 declaraciones, cero referencias)

Cada una aparecía una sola vez en todo el repo: su propia declaración.
Sin efectos secundarios (constantes literales o funciones nunca llamadas).

- `src/domain/agenda.ts`: `AGENDA_SECTORS`, `WEEKDAY_SHORT`,
  `APPOINTMENT_TERMINAL` (los giros con agenda los decide hoy
  `sectorProfile.ts`; `isAgendaSector` se conserva).
- `src/domain/alojamientoEventos.ts`: `LODGING_SECTORS`, `EVENT_SECTORS`
  (igual: manda `sectorProfile.ts`).
- `src/domain/catalog.ts`: `moduleUsable` (devolvía su argumento).
- `src/domain/choiceGroups.ts`: `MAX_CHOICE_GROUPS`, `MAX_CHOICE_OPTIONS`,
  `MAX_SELECTIONS` (límites no aplicados en cliente; el servidor revalida
  en la migración 013. Si se quieren topes en la UI, es función nueva,
  no limpieza).
- `src/domain/orderFlow.ts`: `FULFILLMENT_TYPES` (la validación viva es
  `isFulfillmentType` + `FULFILLMENT_LABELS`).
- `src/domain/finanzas.ts`: `periodKeyOf`.
- `src/domain/sectorProfile.ts`: `isCommerceGroup`, `isOrderGroup`
  (sus hermanas `isFoodGroup`/`isAppointmentGroup`/… sí se usan).
- `src/infrastructure/media.ts`: `MEDIA_KINDS` (el tipo `MediaKind` sigue).
- `src/infrastructure/supabaseRepository.ts`: `MODULE_TABLE_MAP`,
  `listMyStores`, `createStore`, `listOperationItems` (sustituida por
  `listOperationItemsFor`, que carga por bloques; la creación real de
  negocios va por registro/superadministrador, no por `createStore`).
  Ojo: esto no toca la RPC `create_store_with_owner` en la base; solo se
  retiró el envoltorio cliente que nadie llamaba.
- `src/modules/cuenta-cliente/account.ts`: `REQUEST_STATUS_LABELS`
  (las etiquetas vivas salen de `customerStatusLabel`/`requestStatusLabel`).
- `src/modules/productos/catalogo.ts`: `hasExtras`.
- `src/security/permissions.ts`: `assertCan` (la guarda viva es `can`).

### CSS muerto

- `src/modules/marketplace/Marketplace.css`: 37 reglas/selectores de
  clases que ya no se renderizan (`market-tabs`, `market-promos`,
  `market-group-head/main/detail/total`, `market-option-*`,
  `market-product-art/line`, `market-cart-total`, `market-choice-hint`,
  `food-brand`, `food-hero`, `food-title-row`, `food-all-stores`,
  `food-add-btn`, `food-product-art`, `sector-block(s)`), resto de
  pantallas anteriores a la primera pantalla aprobada. En selectores
  compartidos (`.market-tabs, .market-chips`) se quitó solo la parte
  muerta y la regla viva quedó intacta. El archivo pasó de 1,229 a
  1,154 líneas y ya no quedan clases sin mención en ese CSS.

### Estructura / docs

- Carpetas huérfanas fuera: `src/assets/`, `docs/assets/`, `docs/icons/`,
  `scripts/__pycache__/`.
- `.gitignore`: se agregó `__pycache__/` y `*.pyc` (Python de `scripts/`).
- `docs/ARQUITECTURA_MODULAR.md`: el mapa ya no lista los shims borrados.
- No se movió ningún archivo vivo: mover `presentation/PanelApp.tsx`,
  `features/` o partir `supabaseRepository.ts` arriesga contratos y ya
  estaba documentado como plan futuro; no es limpieza segura.

## Qué se conservó a propósito (parecía muerto y no lo era)

- **`src/modules/*/index.ts` (17 sin importadores hoy)**: son el contrato
  público de cada módulo según `docs/ARQUITECTURA_MODULAR.md` («lo único
  que otros módulos y el registro pueden importar»). El registro importa
  los paneles directo por rendimiento (lazy), pero borrar los `index.ts`
  rompería el contrato declarado. Se conservan.
- **Ruta `/demo` y todo el adaptador demo** (`infrastructure/seed.ts`,
  `repository.ts`, `application/*`): es función viva y etiquetada.
- **`invitationEmailAdapter`** (`modules/personal/invitations.ts`): única
  exportación con una sola referencia que se conservó; está documentada
  como adaptador de correo pendiente de proveedor, sin fingir envío.
- **Clases CSS dinámicas** `mesa-en_curso`, `mesa-ocupada`
  (`mesa-${state}`) y `estado-*` (`estado-${sub.state}`): no aparecen
  literales, pero se generan en tiempo de ejecución. Vivas.
- **Exportaciones usadas solo dentro de su archivo** (tipos de fila,
  constantes internas, ~200): son contrato interno/tipos; quitar el
  `export` sería cosmético y tocaría muchos archivos sin ganar nada.
- **`public/sw.js` (plantilla), `scripts/*`, `supabase/migrations/*`,
  `supabase/install.sql`, `supabase/tests/*`, `tests/*`, `docs/menus/*`**:
  no se importan desde la app y aun así son fuente viva (publicación,
  provisión, esquema y pruebas). Intactos.
- **`docs/MATRIZ_CUMPLIMIENTO.md` y `docs/AUDITORIA_SEGURIDAD_2026-12-30.md`**:
  mencionan archivos hoy borrados, pero son auditorías fechadas
  (foto del momento); no se reescribe la historia. Esta nota es la
  constancia de que esas copias ya no existen.
- **Contradicción detectada y NO tocada**: `src/integrations/adapters.ts`
  declara Supabase como «no conectado» y eso se muestra en
  Configuración → Integraciones, aunque Supabase sí está conectado.
  Corregirlo cambiaría un texto visible: es decisión de producto de
  Jordy/agente principal, no limpieza. Queda pendiente.

## Verificación de no-pérdida (antes → después)

- Pruebas: **357/357 verdes antes y 357/357 después** (25 archivos).
  No se borró ni modificó ninguna prueba; ninguna cubría el código
  retirado.
- Lint: **0 errores antes y después** (`npm run lint`).
- Build: verde antes y después con
  `VITE_BASE_PATH=/APP-LOXICHA-MUSE/` y las variables reales de Supabase;
  `dist/sw.js` se genera con su huella automática y `dist/404.html`
  sigue siendo copia de `index.html` al publicar.
- Primera pantalla (HTML+JS+CSS referenciados por `dist/index.html`):
  **673,083 B → 667,763 B** (−5,320 B); gzip nivel 9:
  189,612 B → 188,893 B (−719 B). Es el CSS muerto que ya no viaja.
  `dist/` total: 1,578,352 B → 1,573,032 B.
- Rutas: lista idéntica antes/después (`/`, `/demo`, `/marketplace`,
  `/marketplace/:slug`, `/cuenta`, `/recuperar`, `/invitacion/:token`,
  `/registra-tu-negocio`, `/soy-negocio`, `/superadmin`, `/panel/:slug`,
  `*`). Módulos del registro: los mismos 19 ids, en el mismo orden.
- Referencias rotas a lo borrado en `src/tests/scripts/index.html/public`:
  **cero** (grep por nombre exacto).
- `src/`: 164 → 156 archivos; líneas TS/TSX/CSS: 45,578 → 45,241.

## Pendiente (no es limpieza segura; requiere decisión)

1. Texto «Supabase no conectado» en Integraciones (arriba).
2. Mover `features/auth` y `features/store-tablet` a módulos y partir
   `supabaseRepository.ts` por módulo: ya documentado como plan en
   `docs/ARQUITECTURA_MODULAR.md`; hacerlo junto con un cambio funcional
   que toque esa zona, con sus pruebas.
3. El mapa de módulos de `docs/ARQUITECTURA_MODULAR.md` no lista módulos
   posteriores (agenda, alojamiento, eventos, compras, gastos, pwa,
   booking): actualizarlo es documentación, sin prisa ni riesgo.
4. Si algún día se quieren topes de grupos de elección en la UI
   (antes `MAX_CHOICE_*`), implementarlos como función con pruebas.

## Proceso manual para repetir la limpieza sin Muse

1. Antes de tocar nada: `npm test`, `npm run lint` y build con
   `VITE_BASE_PATH=/APP-LOXICHA-MUSE/`; anota pruebas verdes y tamaño de
   primera pantalla. Guarda la lista de rutas de `src/App.tsx` y los
   `id:` de `src/modules/registry.ts`.
2. Busca candidatos: archivos que nadie importa (revisa imports desde
   `src/main.tsx`, rutas lazy y el registro), exportaciones que solo
   aparecen en su declaración (`grep -rnw NOMBRE src tests scripts
   index.html public`), clases CSS sin mención en el código, duplicados.
3. Descarta falsos muertos: clases armadas con plantilla
   (`` `mesa-${state}` ``), `index.ts` de módulo (contrato), demo,
   adaptadores documentados como pendientes, `public/sw.js`, `scripts/`,
   migraciones, `install.sql` y pruebas.
4. Borra de a poco y repite `npm test` + lint + build. Si algo se pone
   rojo, ese código no estaba muerto: revierte ese borrado.
5. Compara rutas/módulos con la lista del paso 1: deben ser idénticas.
   Grep final de cada nombre borrado: cero referencias.
6. Anota en este documento (o uno nuevo con fecha) qué se borró y la
   evidencia, y actualiza `CURRENT_STATUS.md`/`CHANGELOG.md` sin borrar
   historial. Republicar sigue siendo subir `dist/` completo.

## Cierre del pendiente 1 — Integraciones (30-dic-2026)

Jordy aprobó la corrección y preguntó si era necesario que fuera
visible: no. La sección «Integraciones» se retiró de Configuración
del panel del negocio (detalle técnico que no le sirve al dueño), sin
perder funciones reales ni desconectar nada. Por dentro,
`src/integrations/adapters.ts` ya refleja el estado real: Supabase
conectado solo con variables reales y datos reales, no conectado en
la demostración; las demás integraciones siguen no conectadas. Si una
integración futura necesita que el dueño capture algo (WhatsApp,
impresora de tickets), volverá a Configuración como sección propia
en lenguaje sencillo, solo cuando la conexión sea real. Textos
técnicos parecidos en Configuración pasaron a lenguaje sencillo.
Verificación: 365/365 pruebas (8 nuevas en
`tests/integraciones.test.ts`, sin borrar pruebas), lint 0, build
base `/APP-LOXICHA-MUSE/` verde. Pendiente cerrado; quedan los
pendientes 2–4 de arriba.
