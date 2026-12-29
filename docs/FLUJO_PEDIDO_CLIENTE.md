# Flujo del pedido del cliente — lógica, arquitectura e integración

Documento de diseño aprobado antes de construir (29-dic-2026). Define el
recorrido completo del cliente y cómo se integra a los módulos existentes sin
mezclar responsabilidades. La construcción sigue este documento por fases.

## 1. Recorrido del cliente (lógica de uso)

1. **Descubre** en la primera pantalla de comida o en la tienda pública.
2. **Elige productos** (con variante cuando aplica) y los agrega al carrito
   de **una sola tienda**. Si intenta agregar de otra tienda, la app le pide
   confirmar vaciar el carrito: nunca se mezclan tiendas en un pedido.
3. **Revisa su carrito**: cantidades, quitar, notas por producto
   («sin cebolla») y total. Precios siempre recalculados por el servidor.
4. **Elige forma de entrega**, solo entre las que el establecimiento ofrece:
   - **A domicilio** (solo si el negocio activó envíos): dirección,
     referencias y costo de envío configurado por el negocio.
   - **Pick up / pasar a recoger**: hora estimada que confirma el negocio.
   - **Comer dentro**: el negocio asigna mesa al aceptar o el cliente
     indica mesa si ya está en el local.
5. **Elige forma de pago**, solo entre las habilitadas por el negocio
   (efectivo, tarjeta en terminal del negocio, transferencia directa
   verificada por el negocio). Sin pasarela: nada se cobra en la app y el
   pago queda **pendiente** hasta que el negocio lo registra como cobrado.
6. **Confirma con nombre y teléfono** (obligatorios, teléfono mexicano de
   10 dígitos). Sirven para confirmar por llamada o WhatsApp. Con cuenta de
   cliente se prellenan; sin cuenta también funciona.
7. **Envía el pedido** y recibe folio + código de seguimiento. El pedido
   entra como **Orden recibida**; todavía no es venta ni cobro.
8. **Sigue su pedido** en una vista de estado en vivo (ver §3) y puede
   contactar al negocio por llamada/WhatsApp con botones directos.
9. El negocio acepta o rechaza; si acepta, prepara, marca listo y entrega.
   El cobro se registra al entregar/recoger según la forma elegida.

Reglas duras del recorrido:

- Tienda cerrada o que no acepta pedidos: catálogo visible, envío bloqueado
  con explicación.
- Producto o variante **No disponible**: no se puede agregar; si se agotó
  entre agregar y enviar, el servidor rechaza esa línea y la app lo dice
  en español sin perder el resto del carrito.
- Nombre y teléfono obligatorios para enviar; sin ellos no hay pedido.
- Total, envío y precios los calcula el servidor desde la base de datos;
  el cliente nunca fija precios.
- Un envío = un pedido (idempotencia): doble toque no duplica.
- Cancelación: el cliente puede pedir cancelar mientras esté en
  «Orden recibida»; después, solo el negocio cancela con motivo.

## 2. Configuración del establecimiento

En Configuración → Pedidos de clientes, interruptores y campos del dueño:

- **Aceptar pedidos en línea** (ya existe).
- **Envíos a domicilio: sí/no** (interruptor nuevo). Si está apagado, el
  cliente no ve esa opción.
- **Costo de envío** y **pedido mínimo para envío** (opcionales).
- **Zonas de reparto** en texto simple («San Agustín Loxicha centro») para
  esta fase; mapa/polígonos quedan para después.
- **Pick up: sí/no** y **Comer dentro: sí/no**.
- **Tiempo estimado** de preparación (minutos) que se muestra al cliente.
- **Teléfono/WhatsApp del negocio** para los botones de contacto.
- **Formas de pago habilitadas** (ya existe).

## 3. Estados del pedido (vista del cliente y del negocio)

Eje operativo (lo que pasa con la comida), con etiquetas según entrega:

| Estado interno | Cliente ve | Negocio hace |
|---|---|---|
| solicitada | Orden recibida | Aceptar o rechazar |
| confirmada | Orden aceptada | Empezar preparación |
| en_ejecucion | En preparación | Marcar listo |
| lista | Listo para recoger / Listo, sale a domicilio / Listo en mesa | Entregar |
| completada | Entregado | Registrar cobro si falta |
| rechazada | No pudimos aceptar tu pedido (+ motivo) | — |
| cancelada | Pedido cancelado (+ motivo) | — |

Eje de pago, separado: pendiente → cobrado (registrado por el negocio) →
reembolsado si aplica. Completado no significa pagado.

La vista de seguimiento del cliente muestra la línea de estados con el
actual resaltado, folio, productos, entrega elegida, total, forma de pago
y botones de llamada/WhatsApp al negocio. Se actualiza sola (consulta
periódica o tiempo real) sin recargar.

## 4. Notificación que no se calla

Cuando llega un pedido nuevo, el panel del negocio:

- Suena una **alarma repetida** y muestra una **tarjeta urgente** con el
  pedido, hasta que alguien con permiso **la atiende**: abrir el pedido y
  aceptarlo/rechazarlo, o marcar «Ya lo estoy atendiendo» (queda registrado
  quién y cuándo). Silenciar sin atender no es opción; pausar el sonido
  unos minutos sí, y vuelve a sonar si sigue sin atenderse.
- Si hay varios pedidos sin atender, la alarma sigue y la tarjeta lista
  todos.
- Límites honestos del navegador: el sonido requiere que el panel esté
  abierto y que el usuario haya tocado la pantalla al menos una vez
  (política de autoplay). Por eso la primera vez el panel pide
  «Activar sonido de pedidos» con un botón. Con el panel cerrado no suena:
  eso requiere notificaciones push/PWA (Bloque H) o WhatsApp Business con
  credenciales del negocio; no se finge.

## 5. Arquitectura por módulos (qué hace cada uno)

Se reutiliza lo construido; cada pieza vive en un módulo con su frontera:

| Módulo | Responsabilidad en este flujo | Ya existe / nuevo |
|---|---|---|
| `marketplace` (cliente) | Primera pantalla de comida, tienda pública, **carrito**, **checkout** (entrega, pago, nombre/teléfono), **seguimiento** | Existe; carrito y solicitud básicos se elevan a checkout completo |
| `productos` (Menú) | Productos, variantes, disponibilidad que el carrito respeta | Existe |
| `pedidos` (negocio) | Bandeja de pedidos, aceptar/rechazar, preparación, listo, entregar, cobrar; **alarma** de pedidos nuevos | Existe; se agregan estados lista/entrega y alarma |
| `configuracion` | Interruptores de entrega/envíos, costo de envío, tiempos, contacto, pagos | Existe; campos nuevos |
| `cuenta-cliente` | Prellenado de nombre/teléfono, historial y seguimiento de sus pedidos | Existe |
| `ventas`/POS y `caja` | Cobro al entregar y su registro en caja | Existe; se conecta el cobro del pedido |
| `clientes` | El cliente del pedido se vincula/crea en la cartera privada del negocio por teléfono | Existe; vinculación nueva |
| Núcleo de operaciones (BD) | Motor transversal: estados validados, historial, idempotencia, anti-abuso, precios desde BD | Existe; se amplía |

Reglas de integración:

- El carrito es estado local del cliente; **no** crea nada en la base
  hasta enviar. Al enviar, una sola RPC crea el pedido completo.
- El pedido es una **operación** del motor transversal (tipo pedido,
  canal marketplace), no una tabla paralela. Así cocina, historial,
  reportes y cuenta del cliente leen lo mismo.
- Ningún módulo importa internos de otro: marketplace y pedidos se
  comunican por la operación y sus estados, no entre sí.
- Preparado para otros giros: el mismo recorrido sirve cambiando
  etiquetas (recoger/comer dentro → recoger/en el local; cita/reservación
  en su bloque). La forma de entrega es configuración por negocio, no
  código por giro.

## 6. Datos y seguridad (migración siguiente)

- `stores`: `offers_delivery`, `delivery_fee`, `delivery_minimum`,
  `delivery_zones` (texto), `offers_pickup`, `offers_dine_in`,
  `prep_time_minutes`, `contact_phone`, `contact_whatsapp`.
- `operations`: `fulfillment_type` (domicilio/recoger/comer_dentro),
  `delivery_address`, `delivery_references`, `delivery_fee`,
  `customer_name`, `customer_phone`, `acknowledged_at/by` para la alarma,
  estado `lista` en el motor con transiciones validadas.
- RPC de envío ampliada: valida tienda abierta y que acepta pedidos,
  forma de entrega ofrecida, pago habilitado, productos/variantes
  disponibles, nombre/teléfono, dirección si es domicilio; precios y
  envío desde BD; idempotencia y anti-abuso existentes.
- RPC de seguimiento por código (ya existe) ampliada con estado legible,
  entrega, total y contacto del negocio; sin exponer datos de otros.
- RLS: el cliente sin cuenta solo ve su pedido por código; con cuenta,
  los suyos; el negocio, solo los de su tienda. Anon sin tablas base.
- Auditoría: aceptación, rechazo, cancelación, cobro y atención de alarma.

## 7. Fases de construcción

1. **Configuración de entrega** en el negocio + migración de datos.
2. **Carrito y checkout del cliente**: entrega, pago, nombre/teléfono,
   dirección, notas; envío validado en servidor.
3. **Bandeja del negocio y estados**: aceptar/rechazar, preparación,
   listo según entrega, entregar y cobrar conectado a caja.
4. **Seguimiento del cliente** en vivo con contacto llamada/WhatsApp.
5. **Alarma persistente** en el panel hasta atender, con registro.
6. Pruebas por fase (unitarias + SQL + recorrido completo con Panorama
   Café), documentación y republicación al cerrar.

Fuera de esta fase, sin fingir: pasarela de pago, push con panel cerrado,
mapas/rutas de reparto, repartidores, modificadores cobrables (Bloque D).

## 8. Estado de construcción (2026-12-29)

Todas las fases quedaron construidas y probadas en local; falta aplicar la
migración 011 a Supabase real, verificar con cuentas reales y republicar
(lo hace el agente principal tras verificación del coordinador).

1. **Configuración de entrega**: hecha (interruptores, costo/mínimo/zonas,
   tiempo, contacto; defaults seguros solo pick up).
2. **Carrito y checkout**: hechos (una tienda con confirmación, notas,
   entrega ofrecida, pago habilitado sin pasarela, teléfono MX, resumen,
   idempotencia y validación total en servidor).
3. **Bandeja y estados**: hechos (estado `lista`, motivo obligatorio,
   contacto llamada/WhatsApp, cobro con caja consistente con POS, cliente
   privado vinculado al aceptar).
4. **Seguimiento**: hecho (código sin cuenta e historial con cuenta,
   consulta periódica 10/15 s, cancelación solo en Orden recibida).
5. **Alarma persistente**: hecha (Web Audio, tarjeta urgente, pausa que
   reanuda, atención registrada vía RPC, demo etiquetada).
6. **Pruebas**: 91/91 unitarias, SQL embebido con `order_flow_tests.sql`
   (migraciones e `install.sql`), lint 0 errores y build en verde.

Límites que se mantienen sin fingir: sin pasarela de pago, sin push con el
panel cerrado, zonas en texto sin mapas/rutas/repartidores y modificadores
cobrables en el Bloque D.

## Actualización 29-dic-2026: menú agrupado, extras y cocina

Ver `docs/MENU_AGRUPADO_EXTRAS.md`. Resumen: grupos desplegables con
opciones (steppers), extras +$X por unidad y comentarios; carrito como
hoja inferior desplegable; causa raíz del bug de cocina (módulo
`gastronomia` no activado en tiendas de comida del plan básico) corregida
en la migración 012 con backfill, alarma que lleva directo al pedido y
detalle completo con llamar/WhatsApp y siguiente estado claro.
