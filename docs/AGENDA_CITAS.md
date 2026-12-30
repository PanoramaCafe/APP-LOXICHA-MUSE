# Agenda y citas (Bloque E)

Servicios profesionales, salud y belleza **solo administrativo**: sin
expediente clínico, diagnósticos, síntomas ni datos sensibles de salud.
Migración `20261229001900_agenda_citas.sql` creada y probada en local,
**sin aplicar** a Supabase real ni republicar (lo hace el coordinador
tras verificar). Sin la 019 la app no se rompe: el panel Agenda y la
tienda pública avisan en español y no fingen guardar ni muestran
disponibilidad inventada.

## Diseño y decisiones

- Modelo propio conectado al motor transversal: cada cita es una fila
  `appointments` enlazada 1 a 1 con una `operations` de tipo `cita`.
  Folio, idempotencia, código de seguimiento, cliente, historial,
  auditoría, alarma, cobro y caja se reutilizan; no se duplica el
  sistema de pagos.
- Los servicios agendables **no** reutilizan `products`: así no
  aparecen como comida/carrito ni heredan variantes, extras o
  inventario. El precio vigente al agendar queda como snapshot en
  `operation_items` (`product_id = null`, cantidad 1).
- Canales: `agenda_en_linea` (cliente) y `agenda_manual`
  (teléfono/presencial, nace aceptada).
- Estados de cita: solicitada → aceptada (`confirmada`) / rechazada /
  cancelada / vencida; aceptada → en curso (`en_ejecucion`) /
  cancelada / no asistió (`no_asistio`, nuevo) / vencida; en curso →
  terminada (`finalizada`) / cancelada. La cita no usa `lista` y el
  pedido no usa `no_asistio` ni salta `lista` (guarda SQL y dominio
  por tipo).
- Disponibilidad real según horario semanal del profesional, duración,
  citas vivas (solicitada/aceptada/en curso), bloqueos, anticipación
  mínima, horizonte y zona horaria de la tienda. Paso de horarios:
  15 min si el servicio dura menos de 30; 30 min en los demás casos.
- Anti-doble-reserva en servidor: lock transaccional por profesional y
  revalidación de horario, bloqueo y traslape dentro de la misma
  transacción; nunca se depende solo de lo mostrado en pantalla.
- «Cualquiera»: el servidor asigna el primer profesional libre según
  orden/nombre/id. El mismo teléfono no puede tener otra cita
  traslapada en la misma tienda aunque otro profesional esté libre.
- Antiabuso público: máx. 3 citas en línea por tienda+teléfono en
  15 min, 60 por tienda en 15 min y 5 futuras vivas por
  tienda+teléfono. Idempotencia por clave del cliente.
- Sin pago en línea ni datos de tarjeta: método habilitado por el
  negocio y cobro al atender, conectado a caja igual que pedidos
  (efectivo exige caja abierta y genera movimiento;
  tarjeta/transferencia sin movimiento; idempotente; cancelar con
  cobro revierte caja y reembolsa el eje de pago).
- Permiso para operar y cobrar la cita: `agenda.write` (quien atiende
  la agenda registra su cobro). Configurar exige `agenda.config`.
- Nota del cliente y nota privada del negocio: solo administrativas.
  La nota privada nunca se muestra al cliente ni en el seguimiento
  público. La UI advierte que no se capturen datos clínicos.

## Cómo configura el dueño

Panel **Agenda y citas** → Servicios / Profesionales y horarios /
Reglas y arranque (teléfono primero):

- Servicios: nombre, duración en minutos, precio, descripción, foto
  opcional (tipo `servicios` en store-media), disponible/no
  disponible. No se puede publicar disponible con precio $0.
- Profesionales: nombre, servicios que realiza, horario semanal por
  días (hasta 3 tramos por día en la UI) y bloqueos/días no
  laborables.
- Reglas: citas en línea sí/no o solo internas, anticipación mínima
  (defecto 60 min), horizonte para agendar (defecto 30 días),
  anticipación de cancelación del cliente (defecto 120 min) y métodos
  de pago existentes.
- Arranque en blanco: plantillas barbería, salón de belleza,
  dentista/consultorio administrativo y taller/servicios. Los
  servicios de plantilla nacen en $0 y no disponibles hasta que el
  dueño ponga su precio y los active; nada se inventa como real.
- Checklist de publicación con datos reales (servicio con precio y
  disponible, profesional con horario que lo realice, reglas, tienda
  pública y citas en línea).

## Cómo agenda el cliente

En la tienda pública, «Agendar cita» (en vez de carrito cuando el giro
o la configuración corresponden; la primera pantalla de comida no
cambia y otro giro con agenda activada conserva catálogo/carrito y
suma la sección de agenda):

1. Servicio → 2. profesional o «cualquiera» → 3. día → 4. hora libre
real → 5. nombre y teléfono MX obligatorios → 6. nota administrativa
opcional → 7. método de pago al atender → 8. confirmar.

Sin cuenta obligatoria; con cuenta se prellena nombre/teléfono y se ve
el historial en «Mis citas». Recibe folio y código de seguimiento;
puede consultar estado, llamar/WhatsApp al negocio y cancelar según
la regla: solicitada siempre; aceptada solo con la anticipación
configurada por el negocio.

## Cómo atiende el negocio

- Vista día/semana en teléfono: hora, servicio, profesional, cliente,
  estado con color, precio y cobro. Banner de citas nuevas en línea.
- Alarma sonora reutilizada de pedidos (panel abierto y sonido
  activado por toque): distingue «Ver esta cita» de «Ver este pedido»;
  atender/aceptar/rechazar la detiene. Resumen recuerda las citas de
  hoy con la próxima cita.
- Detalle: aceptar (vincula/crea cliente privado por teléfono),
  rechazar con motivo, empezar, terminar, no asistió, cancelar con
  motivo, reprogramar validando choque, nota privada, llamar/WhatsApp
  e historial administrativo del cliente (también en Clientes).
- Cita manual telefónica/presencial con horas libres calculadas.
- Las citas no aparecen en Pedidos/cocina/mesas; las finalizadas
  cuentan como ingreso por servicios en rentabilidad, sin costo
  inventado.

## Seguridad

- RLS deny-by-default; lectura interna solo con `agenda.read`; sin
  escritura directa en tablas de agenda (solo RPC atómicas con
  errores en español). FK compuestas `(id, store_id)` contra
  referencias cruzadas entre tiendas.
- Permisos BD `agenda.read/write/config`: owner/admin todos; staff
  read/write; perfil `recepcion` agenda + clientes, sin configurar.
- Anon solo ve vistas curadas (servicios publicados con precio > 0,
  profesionales que los realizan, columnas de agenda en
  `marketplace_stores`) y RPC de disponibilidad, crear, consultar y
  cancelar su propia cita por código. Sin nombres/teléfonos ajenos ni
  nota privada.
- Superadministrador sin acceso a citas, servicios ni operaciones de
  negocios ajenos. Foto de servicio pública solo si está referenciada
  por un servicio publicado; comprobantes siguen privados.
- Demo etiquetada: «Barbería Ejemplo (demo)» en panel y marketplace,
  con un servicio de plantilla en $0/no disponible.

## Verificación local (29-dic-2026)

- Unitarias: 222/222 (21 nuevas de agenda; se actualizaron conteos
  previos por la tercera tienda demo y la pestaña 17).
- SQL embebido: migraciones 001–019 + todas las pruebas, incluida
  `agenda_citas_tests.sql` (doble reserva, fuera de horario, bloqueo,
  anticipación/horizonte, cualquiera, idempotencia, cancelación en
  ventana y fuera, reprogramar, manual, no asistió, rechazo/cancelar
  con motivo, cobro efectivo con/sin caja, tarjeta sin movimiento,
  aislamiento, sin permiso, anon, superadmin, foto de servicio).
- `install.sql` regenerado (00100–01900) y probado desde cero.
- Lint 0 errores (1 aviso previo en `useAuthStore.ts`), build con
  `VITE_BASE_PATH=/APP-LOXICHA-MUSE/`.

## Límites honestos

- Migración 019 **sin aplicar** y app sin republicar por este bloque.
- Sin recordatorios push/WhatsApp automáticos ni expediente clínico.
- Sin pasarela de pago: cobro al atender por el negocio.
- La disponibilidad depende de los horarios que capture el dueño.
- Alarma solo con el panel abierto y sonido activado por toque.

## Actualización 30-dic-2026 — arranque guiado y plantillas buscables

Tras el reporte de «Integra+» (consultorio que no podía agendar y
mostraba insignias de comida), el arranque de agenda quedó guiado de
principio a fin. Detalle en `docs/PERFIL_POR_GIRO.md`.

- Checklist visible en Agenda (primera pantalla de citas si aún no se
  puede agendar) y tarjeta en Resumen, con botón directo a cada paso:
  servicios con precio, profesional, horario, asignación, reglas,
  publicar tienda y activar citas en línea.
- Tienda publicada sin poder agendar: explicación accionable al dueño
  con el paso que falta, no callejón sin salida.
- Con servicios + profesional + horario + asignación, un toque explícito
  publica (si falta) y activa citas en línea con las reglas guardadas o
  las sencillas por defecto. Nunca se enciende solo.
- Plantillas buscables con sinónimos (odontología/dentista/dental,
  peluquería…): Odontología / dentista, consultorio general, barbería,
  salón de belleza, taller, veterinaria y asesoría; recomendada según
  giro arriba y también en Servicios cuando aún no hay ninguno. Todo en
  $0/no disponible hasta precio real. Sin expediente clínico.
- Un giro de citas ya no muestra pedidos/pick up/comer dentro en tienda
  ni panel salvo activación mixta explícita (migración 024, sin
  aplicar).
