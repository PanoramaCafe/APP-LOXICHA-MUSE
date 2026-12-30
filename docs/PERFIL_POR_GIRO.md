# Perfil por giro — requerimientos de cada sector

**Fecha:** 30 de diciembre de 2026.
**Estado:** construido en local, migración 024 **sin aplicar** y sin
republicar. El agente principal verifica, aplica
`supabase/migrations/20261230002400_perfil_por_giro.sql`, corrige
Integra+ si procede y republica todo `dist/`.

## Reporte que lo originó

Jordy creó el negocio de prueba «Integra+» (giro Consultorio, Barrio
Santa María, San Agustín Loxicha) para probar citas. Como cliente no
podía agendar («Este negocio aún no acepta citas en línea. Contáctalo
directamente»), la tienda mostraba «Acepta pedidos en línea», «Pick up»
y «Comer dentro», y en las plantillas no encontró «servicios como
odontología».

## Causa raíz (con evidencia)

1. **No existía perfil por giro.** Los valores de nacimiento eran de
   comida para todos: `offers_pickup` nacía en `true` para cualquier
   giro (migración 011). `accepts_public_requests` y `offers_dine_in`
   nacían apagados, pero nada impedía encenderlos en un consultorio:
   Configuración ofrecía «Pedidos de clientes», domicilio, pick up,
   comer dentro y tiempo de preparación a todos los giros, con pick up
   pre-marcado (`offersPickup !== false`).
2. **La tienda pública no filtraba por giro:** las insignias salían
   directo de las banderas guardadas (`offeredFulfillments`), así que un
   consultorio con banderas encendidas se anunciaba como comida.
3. **El plan activaba especialidades ajenas:** Negocio incluye
   `gastronomia` y Pro todos los módulos; al aceptar/crear se activaban
   todos los módulos del plan + giro sin filtrar, así que un consultorio
   nacía con Pedidos encendido.
4. **El panel real mostraba todos los módulos** (`DashboardLayout` solo
   filtraba owner/admin) y la barra inferior privilegiaba Pedidos.
5. **Citas apagadas sin guía visible:** `accepts_online_appointments`
   nace en `false` (opt-in correcto) y hacen falta servicio con precio
   > $0, profesional, horario y asignación; pero el checklist vivía
   enterrado en Agenda → «Reglas y arranque» (cuarta pestaña), sin
   botones por paso. La plantilla dental existía como «Dentista /
   consultorio (administrativo)», sin la palabra **odontología**, sin
   buscador ni sinónimos. El propietario nuevo aterrizaba siempre en
   Productos («crear tu menú»), donde veía plantillas de menú/catálogo,
   no servicios.

## Fuente única de verdad

- App: `src/domain/sectorProfile.ts` (capacidades, valores de
  nacimiento, acción principal, pestañas relevantes, barra inferior).
- Servidor: espejo SQL en la migración 024
  (`sector_profile_defaults`, `store_has_capability`, internas sin
  EXECUTE para anon/authenticated).
- Catálogo de giros: `SECTOR_OPTIONS` en la app y
  `public.business_sectors` en BD, alineados. Giro nuevo explícito:
  **Odontología / dentista** (`odontologia`); `consultorio` se etiqueta
  «Consultorio general / médico».

## Matriz por giro

| Grupo | Giros | Capacidad principal | Nace con | Entregas posibles | Acción principal |
|---|---|---|---|---|---|
| Comida | cafetería, restaurante, comida, bar | pedidos + catálogo | pick up sí; domicilio/comer dentro según configure; aceptar pedidos apagado | domicilio, recoger, comer dentro | Pedir en línea |
| Comercio | abarrotes, tienda, papelería, ropa | pedidos + catálogo | recoger sí; envío según configure | recoger, envío (nunca comer dentro) | Pedir en línea |
| Citas | servicios, odontología, consultorio, barbería, salón | citas | sin pedidos, sin domicilio, sin pick up, sin comer dentro | ninguna | Agendar cita |
| Alojamiento | hotel, cabañas | reservaciones | sin pedidos ni entregas | ninguna | Reservar |
| Entretenimiento | entretenimiento | boletos | sin pedidos ni entregas ni citas | ninguna | Comprar boletos |
| Otro | otro | catálogo | sin pedidos ni entregas | ninguna | Ver catálogo |

Reglas para todos: publicar la tienda, abrir y aceptar en línea nacen
apagados (opt-in del dueño). El núcleo empresarial del panel (resumen,
ventas, clientes, caja, compras, gastos, reportes, personal, planes,
configuración) siempre se ve; lo especializado solo con su capacidad.

## Negocio mixto (activación consciente)

- **Pedidos en giro de citas/alojamiento/eventos/otro:** capacidad extra
  explícita `stores.extra_capabilities` con `'pedidos'`, marcada por el
  dueño en Configuración → «¿También vendes productos? (negocio mixto,
  avanzado)» + módulo Gastronomía/Pedidos activado. Puede recoger/envío;
  «comer dentro» sigue siendo solo de comida.
- **Citas/reservaciones/boletos extra** (ej. cafetería que agenda
  citas): activar el módulo Agenda/Alojamiento/Eventos en Configuración
  → «Activar otro módulo (negocio mixto, avanzado)».
- Sin esa activación, la tienda no muestra insignias/acciones ajenas y
  el servidor **rechaza** el pedido público aunque queden banderas
  viejas encendidas (`create_public_request` parcheada en la 024).
- Al aceptar/crear un negocio, el snapshot de la suscripción conserva
  plan + giro (derecho adquirido), pero solo nacen **activados** el
  núcleo y la especialidad del giro.

## Corrección de negocios existentes (migración 024)

Criterio exacto, idempotente, sin borrar datos:

- Giro de citas, alojamiento o entretenimiento **y** ninguna operación
  `operation_type='pedido'` **y** ningún producto activo, no insumo, con
  precio > $0 → se apagan `accepts_public_requests`, `offers_delivery`,
  `offers_pickup`, `offers_dine_in`, se quita `'pedidos'` de
  `extra_capabilities` y se desactiva el módulo `gastronomia`.
  Costo/mínimo/zonas de envío guardados no se borran.
- Si hay operación de pedido o catálogo con precios reales → se respeta
  como mixto consciente y se registra `'pedidos'` en
  `extra_capabilities`.
- Comida, comercio y otro giro no se tocan en esa corrección.
- Además, cualquier módulo especializado activado fuera del giro y sin
  evidencia de uso (operaciones o configuración real de ese módulo) se
  desactiva; con evidencia se queda. No se toca `contracted` ni el
  snapshot: reactivable en Configuración como mixto.
- Cada corrección deja auditoría (`sector_profile_correction`,
  `sector_profile_module_off`); reaplicar no duplica.

**Integra+:** si cumple el criterio (consultorio sin operaciones de
pedido ni catálogo con precios), la migración sola le apaga pedidos,
domicilio, pick up y comer dentro y desactiva Pedidos; su tienda deja
de mostrar insignias de comida. Si tuviera catálogo con precio u
operaciones de pedido, se presumiría mixto y habría que revisarlo a
mano antes de apagar nada.

## Citas que sí se pueden probar

- Asistente de arranque visible: checklist en Agenda (primera pantalla
  de citas si aún no se puede agendar) y tarjeta en Resumen, con botón
  directo a cada paso (servicios, profesional, horario, asignación,
  reglas, publicar, activar en línea).
- Negocio publicado sin poder agendar: el dueño ve la explicación
  accionable («Tu tienda ya se ve, pero todavía no se puede agendar:
  falta…») con el botón del paso, no un callejón.
- Con servicios + profesional + horario + asignación listos, un solo
  toque explícito: «Activar citas en línea ahora» o «Publicar mi tienda
  y activar citas en línea» (nunca se enciende solo).
- Plantillas buscables con sinónimos: **Odontología / dentista**
  (consulta/valoración, limpieza, revisión, tratamiento programado,
  urgencia), consultorio general, barbería, salón de belleza, taller,
  veterinaria y asesoría. Buscador acepta odontología, dentista,
  dental, peluquería, etc. Recomendada según giro arriba. Todo nace en
  $0 y no disponible hasta precio real. Sin expediente clínico: solo
  administrativo (advertencia existente se mantiene).
- El propietario nuevo aterriza en Resumen con arranque según su giro,
  no en «crear tu menú».

## Procedimiento exacto para dejar Integra+ agendable

Tras aplicar la migración 024 y republicar todo `dist/`:

**Lo que la migración corrige sola** (si Integra+ cumple el criterio de
arriba): apaga pedidos en línea, domicilio, pick up y comer dentro,
quita la capacidad extra de pedidos si existiera, desactiva el módulo
Pedidos/Gastronomía y deja auditoría. No borra datos ni inventa
servicios/precios.

**Lo que Jordy hace en su panel** (datos reales, nada inventado):

1. Entrar a Integra+ → **Agenda y citas**. Arriba aparece el checklist
   «Para recibir citas en línea».
2. Paso Servicios: usar la plantilla **Odontología / dentista** (o crear
   el servicio a mano). Editar al menos un servicio: precio real,
   duración real y encender «Disponible». Los demás pueden quedar en
   $0/no disponibles.
3. Paso Profesionales y horarios: agregar quién atiende, marcar los
   servicios que realiza, encender los días y poner el horario real.
4. Revisar reglas y métodos de pago solo si quiere cambiar los valores
   sencillos (anticipación 60 min, horizonte 30 días, pago al atender).
5. Cuando el checklist diga que solo falta publicar/activar, tocar
   **«Publicar mi tienda y activar citas en línea»** (o «Activar citas
   en línea ahora» si ya estaba publicada).
6. Abrir la tienda pública como cliente: debe verse «Agendar cita en
   línea» y **no** pedidos/pick up/comer dentro. Elegir servicio,
   profesional o cualquiera, día, hora, nombre, teléfono y método al
   atender; confirmar y guardar folio/código.
7. En el panel Agenda, verificar que la cita llega y puede aceptarse.

## Verificación

Ver reporte de la sesión: unitarias, lint, build con
`VITE_BASE_PATH=/APP-LOXICHA-MUSE/`, SQL embebido e `install.sql`
regenerado (00100–02400). Sin push, sin aplicar la migración, sin tocar
Supabase real.

## Proceso manual (30-dic-2026)

La guía operativa para hacerlo a mano, sin depender de Muse —alta de
negocios por giro, requerimientos mínimos, cómo agregar un giro nuevo,
reglas de oro y lista de verificación— quedó asentada en
`docs/PROCESO_MANUAL_GIROS.md`.
