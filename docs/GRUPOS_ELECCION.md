# Grupos de elección del cliente (salsas, sabores, bases…)

Pedido de Jordy (29-dic-2026): elecciones especiales editables en el panel
y fáciles para el cliente, en el menú del cliente y del administrador.
Ejemplos reales: **Alitas** 5/7/10 piezas con salsas (5 piezas máximo 1
salsa; 7 y 10 máximo 2) y **Malteadas** con sabor a elegir.

Estado: construido localmente; migración
`20261229001300_choice_groups.sql` **sin aplicar**, datos reales **sin
cargar** y app **sin republicar** (eso lo hace el agente principal). Sin
push. La demo etiquetada trae Alitas/Malteadas de ejemplo.

## Modelo

Un producto puede tener uno o varios **grupos de elección**
(`product_choice_groups` + `product_choice_options` +
`product_choice_variant_limits`, migración 013):

- Grupo: nombre que ve el cliente («Elige tu salsa», «Elige tu sabor»),
  etiqueta de cocina opcional («Salsas»; vacía = solo la elección, ej.
  «fresa»), requerido u opcional, mínimo y máximo de elecciones, activo
  y orden. Requerido equivale a mínimo ≥ 1.
- Opciones: nombre, **precio adicional por unidad** ($0 = incluido,
  +$X si suma), disponible/no disponible, activo y orden.
- **Máximo según la variante** (`variantMax`): tabla variante → máximo
  que sobrescribe el máximo general. Se eligió esta forma porque la
  regla de Jordy es «según el tamaño»: en el editor se lee «Con
  “5 piezas” puede elegir hasta 1», sin tecnicismos, y sirve igual para
  cualquier producto (ej. base de crepa según tamaño). Alitas: grupo
  mínimo 1, máximo general 2, límites 5 piezas→1, 7→2, 10→2.
- Malteadas: producto con precio único $40 y grupo requerido «Elige tu
  sabor», elegir 1. **Ojo con el precio:** Jordy describió «todas del
  mismo precio», pero el menú real cobra fresa/vainilla/galleta/
  napolitano/chocolate $40 y **Gansito/Ferrero $55**. Para no inventar
  ni perder $15, esos dos sabores quedaron con precio adicional **+$15**
  (total $55). Si Jordy confirma que deben costar $40, se pone su precio
  adicional en $0 en el editor y listo.
- Snapshot en la línea (`operation_items.choices`): cocina, seguimiento,
  historial y POS muestran «Alitas · 7 piezas · Salsas: BBQ miel,
  Buffalo clásica» y «Malteadas · fresa». `unit_price` ya incluye
  variante + elecciones + extras.
- Servidor manda: cliente/POS/interno solo envían ids
  (`choices: [{group_id, option_ids}]`); las RPC validan que grupo y
  opciones sean del producto y la tienda, estén activos/disponibles,
  sin duplicados y dentro de mínimo/máximo **según la variante**, y
  cobran el precio guardado (precio manipulado se ignora). `anon` solo
  lee vistas públicas curadas
  (`marketplace_product_choice_groups/options/variant_limits`).
- RLS con `products.read`/`products.write`, auditoría en las tres
  tablas, `install.sql` regenerado (00100 a 01300). Quitar un grupo u
  opción lo desactiva, nunca lo borra (historial intacto).
- Sin la migración 013, la app no inventa elecciones: el catálogo se
  muestra sin ellas y guardar elecciones avisa que falta la migración.

## Cómo se edita en el panel (paso a paso)

Panel → **Menú** → abrir el producto (ej. Alitas) → sección
**«Elecciones del cliente (opcional)»** (permiso `products.write`:
propietario/administrador/empleado con ese permiso):

1. **+ Agregar grupo de elección**.
2. Nombre que verá el cliente: «Elige tu salsa». Etiqueta de cocina:
   «Salsas» (así se lee en cocina; déjala vacía si basta el nombre de la
   elección, como en malteadas).
3. Marca **«El cliente debe elegir (obligatorio para pedir)»** si aplica
   y ajusta «Debe elegir al menos» y «Puede elegir hasta» (alitas: 1 y
   2; malteadas: 1 y 1).
4. Si el máximo cambia según la opción del producto, llena por variante:
   «Con “5 piezas” puede elegir hasta **1**», «Con “7 piezas” … **2**»,
   «Con “10 piezas” … **2**». Vacío = máximo general.
5. Opciones: escribe varias separadas por comas (ej. las 15 salsas) o
   agrégalas una por una. Cada opción tiene precio adicional (0 si va
   incluido) y interruptor Disponible/No disponible (salsa agotada).
6. Revisa **«Así lo verá el cliente»**: misma vista del cliente, con
   contador y cómo quedará en cocina.
7. Guardar. Todo se guarda junto (producto, opciones, extras y
   elecciones): si algo no es válido, no se guarda nada y se explica en
   español.

La lista del menú resume cada grupo (obligatorio/opcional, rango,
límites por variante y opciones con +$ si suma). La disponibilidad de
cada salsa/sabor se cambia dentro del editor (sin interruptor rápido en
la lista, para no saturarla con 15 salsas).

## Cómo elige el cliente

- La tarjeta muestra el grupo («Elige tu salsa») y precio «desde».
- **Alitas:** al desplegar, primero el tamaño con steppers como hoy;
  cada tamaño dice «Elige 1 salsa» o «Elige hasta 2 salsas». Al tocar
  `+` se abre una hoja con chips grandes tocables (≥48px), contador
  «Elige hasta 2 salsas (1 de 2)», no deja pasar del máximo, avisa si
  falta elegir y confirma con el total («Agregar a mi pedido · $125»).
  El stepper `−` quita una unidad de la última combinación agregada.
- **Malteadas:** tocar `+` abre directo el selector de sabor; tocar otro
  sabor lo cambia. Sabores incluidos no muestran precio (sin ruido);
  Gansito/Ferrero muestran «+$15».
- Carrito y checkout muestran las elecciones y permiten **«Corregir
  elecciones»** antes de enviar (si la corrección iguala otra línea, se
  fusionan). POS y pedido interno usan el mismo selector; cocina y
  seguimiento muestran el snapshot.
- Compacto según `docs/SISTEMA_VISUAL.md`: filas/chips compactos,
  café/terracota, teléfono primero, sin degradados.

## CSV importar/exportar

Columnas nuevas al final, sin romper el formato anterior (el CSV de
8/11 columnas sigue importando): `eleccion, etiqueta_cocina,
eleccion_requerida, eleccion_min, eleccion_max, opcion_eleccion,
precio_opcion_eleccion, disponible_opcion_eleccion, limite_por_variante`
(una fila por opción de elección; límite como
`5 piezas=1;7 piezas=2;10 piezas=2`). Exportar incluye las elecciones;
la plantilla descargable trae ejemplos de alitas y malteadas. Importar
crea/actualiza por nombre y nunca borra ni desactiva lo ausente; si el
archivo no trae elecciones, las existentes no se tocan. La vista previa
muestra la columna «Elecciones del cliente».

## Cargar Panorama Café (procedimiento exacto, agente principal)

1. Verificar el slug real de la tienda (los scripts asumen
   `panorama-cafe`) y aplicar en orden las migraciones pendientes:
   `20261229001200_menu_extras.sql` si aún no está, luego
   `20261229001300_choice_groups.sql`.
2. Republicar la app.
3. Panel de Panorama Café → Menú → **Importar CSV…** →
   `docs/menus/panorama-cafe-2026-agrupado.csv` (ya trae las columnas de
   elección: Alitas con 15 salsas y límites 1/2/2; Malteadas $40 con 7
   sabores, Gansito/Ferrero +$15). Revisar la vista previa y confirmar.
4. Ejecutar `docs/menus/panorama-cafe-elecciones.sql` en Supabase
   (idempotente): confirma grupos/opciones/límites y descripciones, y
   desactiva las variantes viejas por sabor de Malteadas si el menú se
   había importado antes sin elecciones. Revisar los `NOTICE` (15
   salsas, 7 sabores, 0 variantes de malteada). Si el menú agrupado aún
   no se importaba, el script falla con instrucción clara en vez de
   inventar catálogo.
5. Si aplica el reagrupado previo, ejecutar también
   `docs/menus/reagrupar-panorama-desactivar-originales.sql` según
   `docs/menus/README.md`.
6. Verificar en la tienda pública: Alitas 5 piezas solo deja 1 salsa,
   7/10 dejan 2; Malteadas pide sabor y Gansito suma +$15. Pedido
   controlado y revisar Cocina («Salsas: …»), seguimiento, POS y pedido
   interno.
7. Confirmar con Jordy el precio de Gansito/Ferrero ($55 real vs $40 si
   quiere igualarlos) y ajustarlo en el editor si decide cambiarlo.

## Siguientes candidatos (documentados, no cargados)

Detectados en el menú real; cargarlos cuando Jordy confirme reglas:

- **Tenders** ($80): misma lista de salsas para dippear; falta confirmar
  máximo (¿1?).
- **Crepa dulce clásica** ($55), **Hot cakes** (1 pza $30 / 2 pzas $45)
  y **Waffle clásico** ($35): base máximo 2 (lechera, Nutella, cajeta,
  Hershey's, maple, mermelada, Philadelphia) como grupo requerido;
  fruta +$15 y helado +$10 ya van como extras.
- **Helados**: sabor (chocolate/fresa/vainilla/galleta/napolitano $35,
  gansito $40) como grupo requerido elegir 1; topping +$15 y topping
  extra +$10 ya van como extras.

## Límites honestos

- Sin aplicar/republicar: en línea nada de esto existe todavía.
- La hoja de elecciones tiene `aria-modal`, Escape y toque fuera, pero
  no focus trap completo.
- El precio «desde» suma elecciones obligatorias en Menú, tienda
  pública, Pedidos y POS (corregido 30-dic-2026 para micheladas).
- Máximos: 10 grupos por producto, 50 opciones por grupo, elegir hasta
  20. Una opción no puede bajar el precio (adicional ≥ $0).
- Sin pasarela de pago: esto no cambia cobros; el pago sigue como hoy.

## Actualización 29-dic-2026: patrones y plantillas (sin cargar datos)

Tenders (salsa para dippear), base de crepas/waffles/hot cakes (máximo
2) y sabor de helados/malteadas ya existen como **patrones editables**
en el editor y dentro de las plantillas de arranque por giro
(`docs/MENU_DESDE_CERO.md`). Siguen **sin cargarse en Panorama Café**
hasta que Jordy confirme reglas y precios de la lista de candidatos de
arriba.

## Actualización 30-dic-2026: micheladas (cerveza + sabor)

Pedido de Jordy con captura de iPhone: la sección Pedidos → «Menú
digital (disponibilidad)» se veía con filas enormes y botones
desacomodados, y las micheladas debían pedirse eligiendo cerveza y
sabor. Sin push, sin aplicar migraciones ni tocar datos reales: esto
queda construido localmente para que el agente principal lo publique y
cargue los datos.

### Causa del desacomodo y cómo queda la fila

Causa: esa sección usaba `.row.spread` sin CSS propio; los botones
heredaban el botón global (padding ancho) con textos largos («Marcar
no disponible», «Agregar al pedido · …»). Al no caber en el teléfono,
flex los encogía y el texto se partía en varias líneas, inflando cada
fila; las variantes (Alitas) eran botones grandes iguales.

Ahora (`.menu-row` en `src/presentation/styles.css`, compartido por
Pedidos, POS y Menú): nombre + precio a la izquierda (`min-width: 0`,
puede encoger), interruptor **Disponible/No disponible** claro
(`src/shared/AvailabilitySwitch.tsx`, `role="switch"`) y botón corto
**«+ Agregar»** a la derecha, con `white-space: nowrap` y `flex: none`
(nunca se parten ni se encogen), táctil ≥44px. Variantes y extras son
chips compactos secundarios (precio corto «$100», sin código de moneda;
el total a cobrar sigue con precio completo). En teléfono la fila son
dos líneas cortas: 4+20+4+44+4 = **76px por producto simple**, así
caben ≥5 productos (380px) en la pantalla típica al llegar a la
sección; desde 640px (tablet/escritorio) es una sola línea. Sin
desborde a 320/360/390/430px: las acciones envuelven controladas y el
nombre es lo único que encoge. Panel compacto café/terracota solo en
acentos, fondo claro, sin degradados.

Lo mismo se aplicó a las hermanas con el patrón: selector de variantes
del pedido interno y del POS (chips), fila del POS (56px, precio
«desde» honesto), acciones de la lista de Menú y filas del editor
(botones sin partir texto), y el botón de sesiones de Eventos (mismo
interruptor).

### Dónde se edita

Pedidos → «Menú digital (disponibilidad)» y Vender/POS traen aviso
breve («Aquí solo prendes/apagas…») y botón **«Editar menú»** que lleva
directo al módulo Menú (`ctx.onNavigate('productos')`), solo con
permiso `productos.editar`; sin permiso se explica y no hay botón. En
Menú, agregar/editar/quitar producto, opción (variante), extra y grupo
de elección ya era evidente («+ Agregar opción/extra/grupo», «Quitar»)
y quedó compacto en teléfono; la vista previa del editor muestra el
«desde» incluyendo elecciones obligatorias.

### Estructura de micheladas (datos reales, sin inventar)

Los grupos existentes (migración 013) ya soportan **2 grupos
obligatorios con precio**: no hizo falta migración nueva. El servidor
revalida y suma; cliente/POS/pedido interno solo envían ids.

- **Michelada** — precio base **$0**, dos grupos obligatorios, elegir 1
  en cada uno:
  - «Elige tu cerveza» (cocina: «Cerveza»): Corona $30, Victoria $30,
    Modelo Negra $40, Modelo Clara $40, Pacífico $35, Ultra $35
    (precio de la cerveza sola).
  - «Elige tu sabor» (cocina: «Sabor»): clásica, tamarindo, tamarindo
    chamoy, mango, mango chamoy, piña, piña chamoy, frutos rojos,
    manzana verde, maracuyá — cada uno **+$20** (la base escarchada).
  - Total servidor = cerveza + $20: **desde $50 hasta $60**. Cocina ve
    «Michelada · Cerveza: Corona · Sabor: mango chamoy».
- **Cervezas** sola: variantes como hoy, sin grupos.
- **Base michelada** sola: **$20** + grupo obligatorio «Elige tu sabor»
  con los mismos 10 sabores **incluidos ($0)**.

Duda abierta para Jordy: la descripción de Michelada quedó «Cerveza
escarchada con hielos. Elige tu cerveza y tu sabor.» (del texto real de
la base); si quiere otra redacción o destacar el producto, se ajusta
en el editor. Ningún precio ni sabor se inventó.

### Carga de datos (agente principal) y proceso manual en panel

Dos rutas equivalentes, ambas sin borrar historial:

1. **Script** `docs/menus/panorama-cafe-micheladas.sql`: idempotente,
   solo slug `panorama-cafe`, crea/actualiza Michelada y los 3 grupos,
   desactiva lo que sobre (variantes/extras/grupos/opciones ajenas y
   duplicados de nombre) y no revive lo apagado por agotado. Requiere
   migración 013 aplicada y el menú agrupado ya importado.
2. **CSV**: `panorama-cafe-2026-agrupado.csv` ya trae Michelada (16
   filas) y Base michelada con sabores (10 filas); reimportarlo desde
   Menú → Importar CSV actualiza sin duplicar. Si se reimporta, el
   script solo confirma y limpia.
3. **Manual en panel** (sin SQL): Menú → «+ Agregar platillo» →
   Michelada, categoría «Cervezas y micheladas», precio **0** →
   «Elecciones del cliente» → tocar el patrón **«Bebida con base +
   sabor (michelada)»** (inserta los 2 grupos) → ajustar cervezas y
   sabores con la lista y precios de arriba («+ Agregar opción»,
   «Agregar lista» para sabores) → Guardar. Luego abrir «Base
   michelada» → patrón «Sabor al mismo precio» o grupo manual «Elige tu
   sabor» obligatorio con los 10 sabores a $0 → Guardar. Verificar en
   tienda pública/POS/Pedidos: Michelada «desde $50», sin elegir
   cerveza o sabor no deja agregar, y un pedido controlado se ve en
   cocina con cerveza + sabor.

### Patrón reutilizable

«Bebida con base + sabor (michelada)» en el editor
(`CHOICE_PATTERNS`, ahora con soporte de varios grupos a la vez):
inserta «Elige tu cerveza» y «Elige tu sabor» obligatorios con precios
de ejemplo editables y explica dejar el precio del producto en $0.
Sirve para cualquier bebida armada base + sabor de otro negocio
cambiando nombres y precios antes de guardar.
