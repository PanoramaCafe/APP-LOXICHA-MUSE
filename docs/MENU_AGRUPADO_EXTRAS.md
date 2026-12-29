# Menú agrupado con opciones y extras + carrito desplegable + cocina

Correcciones pedidas por Jordy tras probar la app (29-dic-2026). Estado:
construido localmente; migración `20261229001200_menu_extras.sql` **sin
aplicar** y app **sin republicar** (eso lo hace el agente principal).

## Modelo

- **Grupo = producto** (ej. «Tortas»). Tarjeta compacta desplegable.
- **Opciones = variantes** (`product_variants`) con precio final propio
  (quesillo $50, tasajo con quesillo $55 en el ejemplo/demo; en el menú
  real quesillo cuesta $40 y así quedó en el CSV agrupado).
- **Extras = `product_extras`** (migración 012): nombre, precio adicional
  fijo por unidad, disponibilidad y orden. Se marcan/desmarcan una vez y
  aplican a cada unidad agregada con `+` (chorizo extra +$15, queso
  extra +$10). Máximo 10 por línea, sin duplicados.
- Cada línea de pedido guarda snapshot en `operation_items.extras`
  (`[{id,name,price}]`); `unit_price` ya incluye opción + extras.
  Carrito, checkout, POS, cocina y seguimiento muestran
  **grupo · opción · + extras · comentario**.
- Servidor manda: cliente/POS solo envían IDs; las RPC validan que el
  extra sea del grupo y la tienda correctos, esté activo y disponible, y
  toman el precio de la base de datos (precio manipulado se ignora).
  `anon` solo lee la vista curada `marketplace_product_extras`.

## Dónde se edita

Panel → Menú → editor del producto/grupo: opciones (nombre, precio,
disponible) y extras (nombre, precio adicional, disponible). Permiso
`products.write` (propietario/administrador/empleado con ese permiso).
Quitar una opción/extra lo desactiva, no lo borra (historial intacto).
La lista del menú permite apagar un extra sin abrir el editor.

CSV ampliado sin romper el anterior: columnas nuevas al final
`extra,precio_extra,disponible_extra` (opcionales). Una fila por opción y
una por extra; importar nunca borra ni desactiva lo ausente.

## Tienda pública y carrito desplegable

- Tarjeta de grupo: «desde $X», número de opciones, extras desde +$X,
  unidades/monto ya en el pedido; al desplegar: steppers `− 0 +` por
  opción, extras marcables, caja de comentarios y total del grupo.
- Hoja inferior del carrito: minimizada muestra cantidad y total;
  expandida muestra líneas grupo·opción·extras con comentario, steppers,
  Quitar, subtotal/envío/total, «Seguir viendo el menú» y «Terminar
  pedido». Accesible (`aria-expanded`, Escape minimiza), mobile-first.
- En checkout también se pueden cambiar extras por línea.

## Bug Cocina/Pedidos: causa raíz y corrección

**Causa raíz:** el plan de prueba `basico` no incluye el módulo
`gastronomia`, y `create_store_with_owner` solo activaba los módulos del
plan. Una cafetería nueva aceptaba pedidos y sonaba la alarma (que
consulta `operations` directo), pero «Pedidos y cocina» no existía en el
panel y la navegación caía en silencio a Resumen: sin detalle, sin
llamar/WhatsApp y sin botones de estado.

**Corrección (migración 012 + cliente):**

1. Backfill idempotente: activa `gastronomia` en tiendas que aceptan
   pedidos públicos o cuyo giro es cafeteria/restaurante/comida/bar
   (sin tocar `contracted`).
2. Tiendas de comida nuevas nacen con `gastronomia` activado.
3. Si aun así el módulo no está activado, el panel explica qué pasa y
   dónde activarlo en vez de caer a Resumen en silencio.
4. La alarma lleva directo a ese pedido (resaltado, con foco y recarga).
5. Cada pedido muestra detalle completo (folio, hora, cliente, teléfono,
   entrega/dirección/mesa, pago y cobro, líneas con extras/comentarios,
   totales, historial), botones Llamar/WhatsApp y un botón principal de
   siguiente estado (Aceptar → Empezar preparación → Listo para
   recoger/sale a domicilio/listo en mesa → Entregado), más
   rechazar/cancelar con motivo y registrar cobro.
6. Fragilidad corregida: la bandeja ya no se limita a las 100
   operaciones recientes mezcladas (los pedidos en curso siempre se
   cargan) y los artículos se piden por operación (sin corte global de
   PostgREST que dejaba pedidos «Sin artículos»).

## Reagrupar Panorama Café (agente principal)

1. Aplicar migración 012 y republicar.
2. Panel de Panorama Café → Menú → Importar
   `docs/menus/panorama-cafe-2026-agrupado.csv`; revisar vista previa y
   confirmar. Crea los grupos (Tortas, Hamburguesas, Café, Frappés…)
   con opciones y extras conservando precios reales; no borra nada.
3. Verificar tienda pública: Tortas despliega opciones/extras; probar
   pedido controlado y verlo en Cocina con detalle y botones.
4. Ejecutar `docs/menus/reagrupar-panorama-desactivar-originales.sql`
   (idempotente; solo desactiva originales cuyo grupo ya existe; no
   borra historial). Revisar el slug real antes de correrlo.
5. Confirmar con Jordy: torta de quesillo quedó en $40 (menú real),
   aunque su ejemplo verbal fue $50; extras de Tortas chorizo +$15 y
   queso +$10 según su pedido; salsa de alitas y base de crepas se
   piden en comentarios.

## Límites honestos

- Sin pasarela de pago ni push fingidos: cobro registrado como pendiente
  hasta cobrar de verdad; alarma solo con la app abierta.
- Extras son por unidad y sin cantidad propia (marcar/desmarcar).
- Salsas/bases sin precio siguen en descripción + comentarios.
- Antes de aplicar 012, la app nueva no se rompe: catálogo sin extras y
  guardar con extras explica que falta la migración.
