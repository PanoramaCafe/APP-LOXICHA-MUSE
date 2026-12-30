# Proceso manual de giros — guía oficial

**Fecha:** 30 de diciembre de 2026.
**Para quién:** Jordy como superadministrador, el dueño de cada negocio y
cualquier persona que en el futuro administre o toque código. Este
proceso **no depende de Muse**: se sigue a mano, paso a paso.

**Regla madre:** el giro decide cómo nace y cómo se ve un negocio. Si
algo de otro giro aparece en su tienda o en su panel (ejemplo real:
Integra+, un consultorio, mostraba «Pick up» y «Comer dentro»), es un
error de configuración o de perfil, no algo que el dueño deba aguantar.

Documentos hermanos: `docs/PERFIL_POR_GIRO.md` (detalle técnico y causa
raíz del caso Integra+), `docs/REGISTRO_NEGOCIOS_SUPERADMIN.md` (alta y
aprobación), `docs/ARQUITECTURA_MODULAR.md` (cómo está armado el código).

---

## 1. Qué es un giro y qué decide

El **giro** es el tipo de negocio (cafetería, odontología, hotel…).
Al elegirlo quedan definidos, sin que nadie tenga que programar nada:

1. **Capacidad principal:** lo que el cliente hace en su tienda —
   pedir en línea, agendar cita, reservar, comprar boletos o ver el
   catálogo. Es el botón principal de la tienda pública.
2. **Módulos que nacen encendidos:** además del núcleo común (resumen,
   ventas, clientes, caja, compras, gastos, reportes, personal,
   planes, configuración), solo la especialidad del giro (Pedidos en
   comida, Agenda en citas, Alojamiento, Eventos).
3. **Insignias y acciones de la tienda pública:** solo las de su giro.
   Un dentista nunca anuncia pick up; una cafetería nunca anuncia citas
   salvo que las active como negocio mixto (sección 6).
4. **Configuración que se muestra:** el panel solo ofrece opciones del
   giro. A un consultorio no se le ofrece «comer dentro» ni tiempo de
   preparación; a una cafetería no se le ofrece agenda por defecto.
5. **Plantillas de arranque:** las del giro (menú para comida,
   servicios de odontología/barbería/salón para citas, unidades para
   alojamiento, boletos para eventos), siempre en $0 y no disponibles
   hasta que el dueño ponga precios reales.

Lo que el giro **no** decide: publicar la tienda, abrir y aceptar en
línea nacen **apagados en todos los giros**. Encenderlos es decisión
del dueño, cuando su checklist esté completo.

La definición vive en **un solo lugar**: `src/domain/sectorProfile.ts`
en la app, con espejo en el servidor (migración 024:
`sector_profile_defaults`, `store_has_capability` y el catálogo
`business_sectors`). Nadie debe repartir reglas de giro por las
pantallas.

---

## 2. Giros actuales y requerimientos mínimos

| Grupo | Giros | Acción del cliente | Antes de encender en línea, el dueño captura | Nunca debe mostrar |
|---|---|---|---|---|
| Comida | Cafetería, restaurante, comida/antojitos, bar | Pedir en línea | Menú con precios reales y productos disponibles; formas de entrega reales (recoger y, si aplica, domicilio con costo/mínimo/zonas y/o comer dentro); métodos de pago habilitados; horario; teléfono/WhatsApp de contacto | Citas, reservaciones o boletos sin activarlos como mixto |
| Comercio | Abarrotes, tienda, papelería, ropa | Pedir en línea | Catálogo con precios reales y disponibles; recoger y/o envío según opere; métodos de pago; horario; contacto | «Comer dentro» (nunca, ni como mixto); mesas/recetas |
| Citas | Odontología/dentista, consultorio general/médico, barbería, salón de belleza, servicios/taller | Agendar cita | Al menos un servicio disponible **con precio y duración reales**; profesional que lo realiza; días y horario reales; reglas de anticipación/cancelación; métodos de pago al atender | Pedidos en línea, pick up, domicilio, comer dentro, carrito |
| Alojamiento | Hotel/hospedaje, cabañas | Reservar | Unidades con tarifa real por noche y capacidad; reglas de entrada/salida, noches mínimas/máximas, anticipación, cancelación y anticipo si aplica | Pedidos, entregas, citas o boletos sin activarlos como mixto |
| Entretenimiento | Entretenimiento/eventos | Comprar boletos | Evento con sesión (fecha y hora), capacidad real y tipos de boleto con precio y cupo | Pedidos, entregas o citas sin activarlos como mixto |
| Otro | Otro giro | Ver catálogo | Catálogo con precios reales si quiere mostrarlo; contacto y horario | Pedidos/entregas hasta activar pedidos como mixto; comer dentro nunca |

Notas que aplican a todos:

- **Precios reales o nada:** las plantillas nacen en $0 y no
  disponibles a propósito. Un servicio/producto en $0 no se publica
  como si fuera gratis.
- **Sin datos inventados:** sin calificaciones, descuentos, tiempos ni
  fotos que no existan. Si falta el dato, el elemento se oculta.
- **Salud sin expediente clínico:** en odontología/consultorio solo se
  agenda y se cobra administrativamente. No se capturan diagnósticos
  ni datos clínicos en notas.
- **Cobro sin pasarela:** el cliente elige método habilitado (efectivo,
  tarjeta en terminal del negocio, transferencia directa) y el negocio
  registra el cobro cuando de verdad cobra. Nunca se guardan datos de
  tarjeta.

---

## 3. Proceso manual: dar de alta un negocio de un giro existente

No requiere código ni Muse. Lo hacen el interesado, Jordy como
superadministrador y el dueño.

1. **Registro:** el interesado llena «Registra tu negocio» con nombre,
   **giro correcto**, municipio, responsable, teléfono/WhatsApp y
   correo. Recibe un folio. Todavía no existe cuenta ni tienda.
   - Elegir bien el giro aquí es el paso más importante: de él depende
     todo lo demás. Si el negocio es mixto de verdad (ej. cafetería que
     también agenda citas), se registra por su giro principal y lo
     extra se activa después (sección 6).
2. **Revisión de Jordy:** en el panel de superadministrador revisa la
   solicitud. Si algo no cuadra (giro equivocado, datos incompletos),
   se aclara **antes** de aceptar, por WhatsApp.
3. **Aceptación:** Jordy acepta eligiendo plan. El sistema crea la
   tienda privada, la sucursal principal y la suscripción de prueba,
   con los módulos y valores **de su giro** (sección 1). El
   responsable queda como propietario: si ya tiene cuenta con ese
   correo entra directo; si no, Jordy le manda el enlace de propietario
   por WhatsApp (vence en 14 días, un solo uso).
   - Rechazar también es válido: motivo obligatorio, queda registrado
     y el solicitante lo ve con su folio.
4. **Arranque del dueño:** al entrar, el propietario aterriza en el
   Resumen con el asistente de arranque **de su giro** y una lista de
   verificación con botón directo a cada paso. Completa lo de la
   tabla de la sección 2 con datos reales: plantilla o captura a mano,
   precios, disponibilidad, horarios, contacto, métodos de pago.
5. **Publicar y encender en línea:** solo cuando la lista esté
   completa. En citas es un solo toque explícito («Publicar mi tienda
   y activar citas en línea»); en comida, publicar, abrir y aceptar
   pedidos son interruptores separados del dueño. Nada se enciende
   solo.
6. **Prueba como cliente (obligatoria):** abrir la tienda pública sin
   sesión de dueño, como lo haría un cliente, y completar el recorrido
   real del giro: pedir, agendar, reservar o comprar boleto de
   prueba. Verificar de paso que **no** aparezca nada de otro giro
   (sin pick up en el dentista, sin citas en la cafetería).
7. **Prueba en el panel (obligatoria):** confirmar que la operación de
   prueba llega al negocio (alarma si el panel está abierto), se puede
   aceptar/avanzar/cobrar y el cliente ve el cambio de estado. Cancelar
   la operación de prueba al terminar, con motivo, para no ensuciar
   reportes.
8. **Entrega:** el negocio queda operando. Jordy solo vuelve a entrar
   como superadministrador para planes, cobros de suscripción o
   soporte; **no** ve ventas, clientes ni caja del negocio.

Si el paso 6 o 7 falla, no se anuncia el negocio: se corrige con la
sección 8 y se repite la prueba.

---

## 4. Proceso para agregar un giro NUEVO sin romper nada

Esto sí toca código, pero de forma acotada y segura. La idea: un giro
nuevo se **declara** en la fuente única; no se cosen condiciones por
las pantallas.

1. **Decidir primero, en papel:** grupo al que pertenece (comida,
   comercio, citas, alojamiento, entretenimiento, otro) o si de verdad
   necesita capacidad nueva. La mayoría de giros nuevos son una
   etiqueta nueva dentro de un grupo existente (ej. «veterinaria» en
   citas) y no requieren capacidad nueva.
2. **Declararlo en la fuente única:** agregar la clave y etiqueta en
   `SECTOR_OPTIONS` y su grupo en `GROUP_BY_SECTOR`, ambos en
   `src/domain/sectorProfile.ts`. Si el grupo es nuevo, definir su
   perfil completo: capacidad principal, texto de la acción,
   capacidades de nacimiento, módulos que nacen, valores por defecto
   (publicar/abrir/aceptar siempre apagados), formas de entrega
   permitidas y pestaña de arranque.
3. **Espejo en servidor con migración versionada:** nueva migración
   numerada (nunca editar una ya aplicada) que agregue el giro al
   catálogo `business_sectors` con sus `module_keys` y actualice
   `sector_profile_defaults` para que coincida con la app. Sin tocar
   datos de negocios existentes; si hiciera falta corregirlos, solo
   con criterio idempotente, auditado y sin borrar datos, como hizo la
   migración 024.
4. **Plantillas del giro:** si aplica, plantilla de arranque buscable
   por las palabras que usa el dueño (con sinónimos: odontología =
   dentista = dental), en $0 y no disponible. Sin plantilla también
   se puede: el dueño captura a mano.
5. **Insignias y configuración salen del perfil:** si el giro quedó
   bien declarado, tienda, primera pantalla, panel y configuración lo
   muestran correctamente sin tocar pantallas. Si hay que tocar una
   pantalla, que sea leyendo el perfil, **nunca** con un
   `if (giro === '...')` suelto.
6. **Pruebas obligatorias antes de publicar:**
   - Unitarias del perfil: el giro nace solo con su capacidad, sin
     entregas ajenas; «comer dentro» solo en comida.
   - SQL embebido de la migración nueva + instalación desde cero.
   - Alta de un negocio de prueba del giro nuevo y recorrido completo
     como cliente y en panel (pasos 6 y 7 de la sección 3).
   - Regresión: Panorama Café (comida) e Integra+ (citas) intactos;
     un negocio de cada grupo sigue viendo solo lo suyo.
   - `npm test`, `npm run lint` y build en verde.
7. **Publicar completo:** aplicar la migración y republicar todo
   `dist/` según `docs/PUBLICACION_Y_RENDIMIENTO.md` (nunca solo el
   HTML). Verificar el sitio en vivo como cliente.
8. **Documentar:** actualizar la tabla de la sección 2 de este
   documento y `docs/PERFIL_POR_GIRO.md` en el mismo cambio.

---

## 5. Reglas de oro — qué no hacer

- **No repartir reglas de giro por las pantallas.** Todo sale de
  `sectorProfile.ts` y su espejo SQL. Un condicional suelto hoy es el
  próximo Integra+ mañana.
- **No encender capacidades ajenas «por si acaso».** Lo extra es
  negocio mixto y se activa explícitamente (sección 6).
- **No publicar un negocio sin la prueba como cliente.** El caso
  Integra+ se detectaba en 30 segundos abriendo su tienda: un
  consultorio anunciando pick up y sin poder agendar.
- **No inventar datos** para que «se vea completo»: ni precios,
  servicios, horarios, fotos, calificaciones ni tiempos.
- **No desactivar RLS ni abrir tablas** para «arreglar» un giro. El
  aislamiento entre negocios no se negocia; un negocio nunca ve datos
  de otro y el superadministrador no ve ventas/clientes/caja ajenos.
- **No editar migraciones ya aplicadas** ni aplicar cambios sobre el
  proyecto Supabase anterior desconocido. Migración nueva, versionada,
  probada en embebido antes de tocar el proyecto real.
- **No borrar datos para corregir configuración.** Se apaga el
  interruptor; el historial se conserva.
- **No cambiar el giro de un negocio a la ligera** una vez operando:
  cambia módulos, insignias y configuración. Si el giro quedó mal
  desde el registro y aún no opera, se corrige antes de publicar; si
  ya opera, se revisa caso por caso con el dueño.

---

## 6. Negocio mixto (la excepción consciente)

Un negocio puede tener una capacidad extra, pero solo si el dueño la
activa a propósito:

- **Pedidos en giro de citas/alojamiento/eventos/otro:** Configuración
  → «¿También vendes productos? (negocio mixto, avanzado)» + módulo de
  Pedidos activado. Puede recoger o enviar; **comer dentro sigue
  siendo solo de comida**.
- **Citas/reservaciones/boletos extra** (ej. cafetería que agenda):
  Configuración → «Activar otro módulo (negocio mixto, avanzado)».
- Sin esa activación, la tienda no muestra la capacidad aunque queden
  interruptores viejos encendidos, y el servidor rechaza la operación.
- Al dar de alta, el plan puede **incluir** módulos de otros giros
  (derecho adquirido), pero solo nacen **activados** el núcleo y la
  especialidad del giro.

---

## 7. Lista de verificación final (antes de publicar giro o negocio)

**Funcionalidad**
- [ ] La tienda pública muestra solo la acción e insignias de su giro.
- [ ] El recorrido del cliente se completó de principio a fin
      (pedir/agendar/reservar/boleto) y llegó al panel.
- [ ] El panel solo muestra módulos del giro (más el núcleo común).

**Operación**
- [ ] Precios, horarios, contacto y métodos de pago son reales.
- [ ] El dueño sabe aceptar, avanzar, cobrar y cancelar.
- [ ] La operación de prueba quedó cancelada con motivo.

**Arquitectura**
- [ ] El giro está declarado solo en `sectorProfile.ts` + espejo SQL;
      sin condicionales sueltos nuevos.
- [ ] Migración versionada, probada en embebido e instalación desde
      cero; `install.sql` regenerado.
- [ ] Publicación completa de `dist/`, verificada en vivo.

**Seguridad y datos**
- [ ] RLS intacto; ningún negocio ve datos de otro.
- [ ] Sin datos inventados ni datos de tarjeta; sin expediente
      clínico en salud.
- [ ] Negocios existentes intactos (Panorama Café e Integra+ como
      regresión mínima).

---

## 8. Si algo sale mal

1. **Apagar en línea, sin borrar nada:** el dueño apaga «aceptar en
   línea» / citas en línea / publicar, según el caso. La tienda deja
   de recibir operaciones y los datos quedan intactos para revisar.
2. **Revisar el perfil antes que los datos:** ¿el giro registrado es el
   correcto? ¿hay una capacidad extra activada como mixto sin querer?
   ¿el checklist de arranque está completo (precio real, profesional,
   horario)? La mayoría de fallas tipo Integra+ viven ahí.
3. **No tocar otros negocios** para «probar»: cada corrección se hace
   en el negocio afectado o, si es de perfil, en la fuente única con
   su migración y pruebas (sección 4).
4. **Repetir la prueba como cliente** antes de volver a encender.

---

## 9. Huecos honestos (hoy no se puede sin código)

- **Agregar un giro nuevo requiere código y migración** (sección 4):
  no existe un panel para crear giros desde la app. Es deliberado: el
  giro define seguridad y operación, no es un texto libre.
- **Cambiar el giro de un negocio existente no tiene botón** en el
  panel; se corrige de forma controlada, no desde la configuración
  diaria.
- **Las invitaciones no se envían por correo** (no hay proveedor
  conectado): el enlace de propietario se comparte por WhatsApp.
- **Avisos con la app cerrada** (push) siguen preparados, no activos:
  falta servidor de envío con claves VAPID. La alarma suena con el
  panel abierto.
- **Sin pasarela de pago:** los cobros se registran a mano cuando el
  negocio cobra de verdad.

Si alguno de estos huecos se cierra, se actualiza este documento en el
mismo cambio.
