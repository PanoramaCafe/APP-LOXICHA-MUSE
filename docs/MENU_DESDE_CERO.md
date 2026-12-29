# Menú desde cero: asistente, plantillas, patrones y fotos

Pedido de Jordy (29-dic-2026): un establecimiento nuevo o en blanco debe
poder crear su menú completo sin conocimientos técnicos — categorías,
grupos con opciones y precio, extras, elecciones con reglas (base de
crepas/waffles, salsas para dippear, sabores), disponibilidad, vista
previa del cliente y publicación.

Estado: construido localmente; migración
`20261229001400_menu_media_featured.sql` **sin aplicar** y app **sin
republicar** (eso lo hace el agente principal, después de 012 y 013).
Sin push. No se cargaron datos reales de Panorama Café.

## Proceso paso a paso (panel → Menú)

Si el negocio no tiene productos, el panel abre con el asistente
«Crea tu menú paso a paso» (`MenuArranque.tsx`); si ya tiene menú pero
falta algo para publicar, queda la checklist compacta. Cuando todo está
listo, el asistente se oculta y el panel sigue compacto.

1. **Crea tus categorías** — Bebidas, Antojitos, Postres… El cliente las
   ve como carrusel con foto o icono. Cada categoría puede llevar foto
   (sección «Categorías» al final del Menú).
2. **Agrega tus productos o grupos** — Un grupo junta opciones con
   precio final propio (Tortas: quesillo, tasajo con quesillo…). Sin
   opciones es un producto simple.
3. **Pon tus precios** — Lo que nazca de plantilla trae $0: la checklist
   nombra los productos disponibles sin precio para que nadie venda a
   $0 por accidente.
4. **Extras y elecciones del cliente** — Extras con +$ por unidad
   (queso extra) y grupos de elección con reglas, con ejemplos de un
   toque en el editor (ver patrones abajo).
5. **Enciende lo que sí vendes hoy** — Interruptor Disponible/No
   disponible por producto, opción, extra y elección.
6. **Revisa cómo lo verá el cliente** — Vista previa tipo teléfono en el
   asistente (portada, logo, estado, preparación y productos con foto o
   icono) y vista previa por producto dentro del editor.
7. **Publica y abre tu tienda** — Checklist con datos reales: menú,
   precios, entregas, pagos, contacto (opcional), tienda visible,
   abierta y aceptando pedidos. Cada pendiente dice dónde se arregla
   (Menú o Configuración, con botón directo).

## Plantillas por giro

Cafetería, restaurante, taquería, comida rápida y pizzería
(`src/modules/productos/arranque.ts`). Solo estructura: categorías,
grupos, opciones, extras y elecciones de ejemplo. **Sin precios del
negocio**: todo nace en $0 y **no disponible**; el dueño elige qué
categorías crear, revisa la vista previa (la misma de importar CSV),
confirma, pone sus precios, edita nombres, quita lo que no vende
(desactivar) y enciende cada producto. Si ya existe un producto con el
mismo nombre en la categoría, se salta y se reporta: nunca se pisa.
También puede ignorar las plantillas y empezar producto por producto o
importar su CSV, como antes.

## Patrones de elección (ejemplos editables)

En el editor del producto → «Elecciones del cliente» → «Empieza con un
ejemplo»:

- **Salsas según el tamaño (alitas):** requerido, máximo general 2, con
  pista para poner el máximo por opción (5 piezas → 1; 7/10 → 2).
- **Salsa para dippear (tenders):** requerido elegir 1; subir el máximo
  si se incluyen más.
- **Base de crepa / waffle / hot cakes:** requerido, máximo 2, opciones
  lechera/Nutella/cajeta/maple/mermelada/Philadelphia; fruta y helado
  van como extras con +$.
- **Sabor al mismo precio (helado/malteada):** requerido elegir 1,
  incluido; un sabor más caro lleva precio adicional solo en ese.

Las plantillas de cafetería/comida rápida/pizzería ya traen estos
patrones aplicados a Alitas, Tenders, Crepa, Waffle, Hot cakes, Helado
y Malteadas. **No se cargaron en Panorama Café**: siguen pendientes de
confirmación de reglas de Jordy (máximo de tenders, base máximo 2,
sabores de helado y precios), como quedó en `docs/GRUPOS_ELECCION.md`.

## Fotos (producto, categoría, portada y logo)

- Subir desde el teléfono/galería en el editor de producto, en
  «Categorías» y en Configuración (portada ancha y logo). También se
  puede pegar una URL https, como antes.
- Validación en cliente: JPG/PNG/WebP, máximo 8 MB antes de comprimir.
  Compresión/redimensión con canvas, sin dependencias: producto
  1000px, categoría/logo 600px, portada 1400px, WebP 0.82 (JPEG si el
  navegador no puede WebP).
- Bucket **privado** `store-media` (migración 014), ruta
  `<store_id>/<productos|categorias|portada|logo>/<uuid>.<ext>`, límite
  de servidor 5 MB y tipos jpeg/png/webp. En la base se guarda la
  referencia `storage://store-media/<ruta>`, nunca una URL firmada.
- Políticas: subir/borrar solo miembros con permiso de esa tienda
  (`products.write` para productos/categorías, `settings.write` para
  portada/logo). Lectura pública **solo** de fotos referenciadas por un
  producto/categoría activo o por la portada/logo de una tienda pública
  y activa; una foto sin referencia o de tienda privada no se lee en
  público aunque se conozca la ruta. Para mostrar se firma URL temporal
  (12 h) en lote; si no se puede firmar, se muestra el icono.
- Guarda en base: ninguna fila puede referenciar una foto de otra
  tienda. Al cambiar/quitar una foto y guardar, el objeto anterior se
  borra (best effort); una foto subida y no guardada queda sin
  referencia y no es legible en público.
- Demo: la foto se guarda como data URL comprimido solo en el navegador,
  etiquetado como demostración.
- Sin la migración 014: subir foto explica que falta aplicarla; el
  resto del guardado no se rompe (portada/logo/destacado solo se envían
  si cambiaron, y guardar un destacado avisa en vez de perderlo).

## Destacados

Criterio real y único: el negocio marca «Destacado» en el editor o con
el botón Destacar de la lista (`products.is_featured`, migración 014).
La sección «Destacados» del cliente muestra solo destacados
disponibles; si no hay ninguno, se oculta. Sin ventas, calificaciones
ni descuentos inventados. Importar CSV/plantilla no pisa el destacado.

## Verificación local

- Unitarias nuevas en `tests/menuArranque.test.ts` (plantillas $0/no
  disponible, patrones, checklist, destacados, promociones, fotos).
- SQL embebido `supabase/tests/menu_media_tests.sql`: bucket privado,
  políticas por tienda, anon solo fotos referenciadas, guarda
  anti-referencia cruzada y destacado por RPC sin pisarlo al importar.
- Detalle de comandos y resultados en el reporte de la sesión y en
  `CURRENT_STATUS.md`.

## Límites honestos

- Sin aplicar/republicar: en línea nada de esto existe todavía. La
  subida real de fotos solo se puede probar tras aplicar 014 (en local
  se probaron políticas con stub de Storage y la lógica de cliente).
- La vista previa del asistente es una aproximación fiel (portada, logo,
  estado y primeros productos), no la tienda pública completa.
- Las plantillas no ponen precios ni fotos: eso es de cada negocio.
- Una foto huérfana (subida y no guardada) no se limpia sola; no es
  legible en público y ocupa espacio mínimo tras la compresión.
