# Alojamiento y eventos — Bloque F

Reservaciones de habitaciones/cabañas y venta de boletos para eventos,
para negocios de la plataforma. Español (México), teléfono primero,
sin pasarela de pago y sin datos de tarjeta: el cobro se registra
administrativamente como en pedidos y citas.

> Estado: código local + migración
> `supabase/migrations/20261229002000_alojamiento_eventos.sql`
> **sin aplicar** al proyecto real y app **sin republicar** por este
> bloque. Sin la migración 020 la app avisa en español y no finge
> guardar ni muestra la demo en lugar de datos reales.

## Modelo elegido

Se reutiliza el motor transversal de operaciones, igual que citas
(Bloque E), sin duplicar cobros:

- Reservación: `operations.operation_type = 'reservacion'`, detalle
  1 a 1 en `lodging_reservations`, folio `RES-…`, canales
  `alojamiento_en_linea` / `alojamiento_manual`.
- Compra de boletos: nuevo `operations.operation_type = 'boleto'`,
  detalle en `event_orders`, boletos individuales en `event_tickets`
  con código de acceso único, folio `BOL-…`, canales
  `eventos_en_linea` / `eventos_manual`.
- Se reutilizan folio, idempotencia, código de seguimiento, cliente
  privado, historial, auditoría, alarma, cobro y caja.
- Unidades y boletos **no** son productos: no entran al carrito ni
  aparecen como comida. El detalle económico va en `operation_items`
  con `product_id = null` (alojamiento: cantidad = noches, precio =
  tarifa; eventos: una línea por tipo de boleto).
- Reservaciones y boletos están excluidos de Pedidos/cocina/mesas y
  de Agenda. Sus ingresos cuentan en reportes/finanzas sin costo
  inventado (líneas sin producto quedan sin costo registrado).

### Estados

- `solicitada`: nueva, por aceptar; ya aparta unidad/cupo.
- `confirmada`: aceptada.
- `en_ejecucion`: alojamiento = huésped hospedado (check-in);
  eventos = ya entró al menos un boleto.
- `finalizada`: alojamiento = check-out; eventos = compra terminada.
- `rechazada`, `cancelada`, `vencida`, `no_asistio` (no se presentó /
  no asistió). No se usa `lista`.

### Pago parcial, anticipo y saldo

Nuevo estado de pago `parcial` (pendiente → parcial → pagada, o
reembolsada). El anticipo es solo administrativo, sin pasarela:

- `register_operation_partial_payment` registra anticipo/cobro/saldo
  con idempotencia por clave; en efectivo exige caja abierta y genera
  movimiento por el monto parcial; tarjeta/transferencia no mueven
  caja; nunca cobra más que el saldo.
- El cobro completo posterior cobra solo el saldo restante.
- Al cancelar con cobro, los pagos pasan a reembolsados y la caja se
  revierte por el monto realmente cobrado en efectivo (no por el
  total), importante con anticipo parcial.

### Cancelación del cliente (regla documentada)

Igual para alojamiento y eventos:

- Mientras está `solicitada`: siempre puede cancelar en línea.
- Ya `confirmada`: solo con la anticipación configurada por el
  negocio (alojamiento: horas antes de la entrada; eventos: horas
  antes de la sesión).
- Si ya hay cobro registrado: no cancela en línea; contacta al
  negocio para revisar el reembolso.
- Fuera de ventana: contacta al negocio.

## Alojamiento

Tablas: `lodging_units` (nombre, descripción, capacidad de huéspedes,
tarifa por noche, cantidad de unidades idénticas, foto opcional,
disponible/activa), `lodging_settings` (en línea sí/no, hora de
entrada/salida, noches mínima/máxima, anticipación y horizonte en
días, anticipación de cancelación en horas, anticipo ninguno /
porcentaje / monto), `lodging_blocks` (fechas inclusivas, cantidad
bloqueada, motivo) y `lodging_reservations` (unidad con snapshot,
entrada/salida —la salida es exclusiva: noches = salida − entrada—,
huéspedes, tarifa y anticipo snapshot, notas).

Anti-sobreventa transaccional: lock de la fila de unidad y
revalidación de ocupación por noche dentro de la transacción;
cuentan reservaciones vivas (`solicitada/confirmada/en_ejecucion`)
más bloqueos, respetando la cantidad de unidades idénticas. La noche
de salida no se ocupa: otra reservación puede entrar ese día.
Reducir la cantidad o crear un bloqueo que dejaría sin unidad a una
reservación existente se rechaza.

### Cómo configura el dueño (paso a paso)

1. Panel → **Alojamiento** → **Unidades**: «Usar plantilla» (hotel o
   cabañas) crea unidades de ejemplo en **$0 y no disponibles**, o
   crea las suyas con nombre, capacidad, tarifa por noche, cantidad
   si son idénticas, descripción y foto opcional.
2. Pon la tarifa real y marca **Disponible** (sin tarifa mayor a $0
   no se puede publicar).
3. **Reglas**: sigue la lista de publicación, enciende
   «Reservaciones en línea», ajusta hora de entrada/salida, noches
   mínima/máxima, anticipación, cancelación y anticipo si quieres,
   y confirma los métodos de pago habilitados.
4. **Calendario**: revisa la ocupación de 14 días por unidad y crea
   **bloqueos** de mantenimiento cuando lo necesites.

### Cómo reserva el cliente

En la tienda pública pulsa **Reservar**, elige fechas de entrada y
salida y huéspedes, ve solo unidades realmente disponibles con
tarifa, noches, total y anticipo/saldo, deja nombre y teléfono
mexicano de 10 dígitos, nota opcional y método de pago habilitado.
Recibe folio `RES-…` y código de seguimiento. El total lo calcula el
servidor (noches × tarifa); no hay cobro en línea ni tarjeta. Con su
código consulta el estado y cancela según la regla de arriba.

### Cómo opera el negocio

- La alarma avisa cada reservación nueva; **Reservaciones** filtra
  Nuevas / Hoy / Por llegar / Activas.
- Aceptar o rechazar con motivo; al aceptar se vincula el cliente
  por teléfono. Llamar/WhatsApp, nota privada e historial del
  huésped en el detalle.
- **Registrar llegada** (check-in), **Registrar salida** (check-out),
  **No se presentó**, cancelar con motivo.
- **Anticipo/cobro/saldo** con método y monto, conectado a caja.
- **Reservación manual** (teléfono/presencial): nace aceptada,
  respeta disponibilidad, bloqueos y capacidad.

## Eventos y entretenimiento

Tablas: `events` (nombre, descripción, lugar, foto, disponible),
`event_sessions` (fecha-hora inicio/fin, capacidad total),
`event_ticket_types` (precio, cupo por tipo en cada sesión),
`event_settings` (venta en línea, anticipación en horas, horizonte,
cancelación en horas), `event_orders` y `event_tickets` (código de
acceso único por boleto, entrada marcada una sola vez).

Anti-sobreventa transaccional: lock de la sesión y revalidación de
la capacidad total **y** del cupo por tipo; cuentan los boletos de
compras vivas. Reducir capacidad o cupo por debajo de lo vendido se
rechaza. Selección: al menos 1 boleto, máximo 20 por tipo y 50 por
compra; tipos duplicados se fusionan en el servidor.

### Cómo configura el dueño (paso a paso)

1. Panel → **Eventos** → **Eventos y boletos**: «Usar plantilla» crea
   un evento de ejemplo con boletos General/Preferente/Niños en
   **$0 y no disponibles, sin sesión** (la fecha la pones tú), o crea
   tu evento con descripción, lugar y foto.
2. Agrega una **sesión** con fecha, hora y capacidad total.
3. Pon **precio** y cupo a cada tipo de boleto y márcalos
   disponibles (sin precio mayor a $0 no se venden).
4. **Reglas**: sigue la lista de publicación, enciende «Venta de
   boletos en línea», ajusta anticipación y cancelación, y confirma
   métodos de pago.

### Cómo compra el cliente

En la tienda pública pulsa **Comprar boletos**, elige sesión (con
lugares restantes reales) y cantidad por tipo, deja nombre y
teléfono, nota opcional y método habilitado. Recibe folio `BOL-…`,
un código de acceso por boleto y código de seguimiento. El acceso
vale cuando el negocio acepta la compra. Total calculado en
servidor; sin pago en línea.

### Cómo opera el negocio

- **Ventas y asistentes**: vendidos/restantes por sesión y por tipo,
  lista de asistentes con detalle, boletos y entradas.
- Aceptar/rechazar con motivo, finalizar, no asistió, cancelar con
  reembolso administrativo y reversa de caja si hubo cobro.
- **Validar acceso**: escribe el código de un boleto o el folio de
  la compra (marca los restantes del grupo). La entrada se marca una
  sola vez; el segundo intento avisa que ya entró. Compra por
  aceptar, cancelada o finalizada no da acceso.
- **Venta manual en taquilla**: nace aceptada y respeta cupo total y
  por tipo; permite sesión ya iniciada si aún no termina.
- Cobro/saldo conectado a caja como en alojamiento.

## Marketplace e integración

- La primera pantalla de comida queda intacta; los bloques
  Alojamiento y Entretenimiento llevan a estos negocios.
- La tarjeta y la tienda pública muestran «Reservar en línea» /
  «Comprar boletos en línea» según giro y configuración. Un negocio
  de otro giro con el módulo conserva su catálogo/carrito y suma la
  sección nueva. Si falta la migración 020 o la venta en línea está
  apagada, se avisa sin inventar disponibilidad ni cupo.
- Alarma, Dashboard (llegadas/hospedados y sesiones de hoy),
  Clientes (historial de reservaciones y boletos), Cuenta del
  cliente (Mis reservaciones / Mis boletos) y Finanzas integrados.

## Seguridad y permisos

- FK compuestas `(id, store_id)`, checks, índices y auditoría.
- RLS deny-by-default; escrituras solo por RPC `security definer`
  con `search_path = ''` y errores en español.
- Vistas públicas curadas `marketplace_*`: anon solo ve
  disponibilidad/cupo mínimos y puede crear, consultar y cancelar lo
  suyo por código; no lee tablas base ni datos de otros clientes.
- Superadministrador sin acceso a reservaciones, boletos ni datos
  privados ajenos.
- Foto de unidad/evento pública solo si está referenciada por algo
  publicado de una tienda pública con venta en línea; foto de otra
  tienda y comprobantes privados rechazados como foto pública.
- Permisos BD: `lodging.read/write/config`, `events.read/write/
  config`; UI: `alojamiento.ver/editar/configurar`,
  `eventos.ver/editar/configurar`. Owner y admin: todos; staff:
  ver/editar sin configurar; perfil recepción: ver/editar de ambos
  más clientes. La denegación explícita prevalece.
- Módulos SaaS `alojamiento` y `eventos` en planes Negocio y Pro.
  Giros hotel/cabañas nacen con alojamiento y entretenimiento con
  eventos al aceptar el negocio; la migración activa el módulo para
  tiendas existentes de esos giros, con la venta en línea apagada
  hasta que el dueño la encienda.
- Antiabuso e idempotencia como en citas: máximo 3 en línea por
  tienda+teléfono en 15 minutos, 60 por tienda en 15 minutos y 5
  reservaciones/compras futuras vivas por teléfono.

## Demo

Tenant demo etiquetado «Cabañas y Eventos Ejemplo (demo)» con
cabañas, anticipo 30%, reservaciones de ejemplo (una nueva para la
alarma y una aceptada con anticipo y saldo) y evento con boletos y
códigos de acceso demo. La tienda demo del marketplace muestra
Reservar/Comprar boletos sin productos. Nada de la demo se presenta
como dato real.

## Verificaciones (locales, 29-dic-2026)

- `npm test`: **259/259** (17 archivos; 222 previos + 37 del Bloque F).
- `npx tsc -b`: sin errores.
- `npm run lint`: **0 errores**, 1 aviso previo en `useAuthStore.ts`.
- `VITE_BASE_PATH=/APP-LOXICHA-MUSE/ npm run build`: en verde
  (aviso previo de tamaño de chunk).
- `scripts/test-sql.py`: migraciones 001–020 + pruebas SQL en
  Postgres embebido en verde, incluida
  `supabase/tests/alojamiento_eventos_tests.sql` (traslape, unidades
  idénticas, bloqueo, salida/entrada mismo día, sobreventa por sesión
  y tipo, acceso duplicado, check-in/out, no se presentó,
  cancelaciones dentro/fuera de regla y con cobro, anticipo/saldo/
  caja/reversa, aislamiento, sin permiso, anon, superadmin,
  plantillas $0 y fotos).
- `scripts/test-sql.py --install-sql`: `install.sql` regenerado
  (00100–02000, 20 migraciones) desde cero en verde.
- CSS nuevo sin degradados.

## Límites honestos

- Migración 020 **sin aplicar** y app **sin republicar**: falta que
  el coordinador revise, aplique, verifique en real con cuentas y
  republice. Hasta entonces, en producción la app avisa que falta
  activar alojamiento/eventos y no guarda nada de este bloque.
- Sin pasarela de pago: anticipo y cobros son registro
  administrativo; el reembolso real lo hace el negocio por su medio.
- Sin recordatorios automáticos, sin códigos QR impresos (el acceso
  se valida escribiendo código o folio), sin tarifas por temporada
  ni precios dinámicos, sin sincronización con canales externos
  (Booking/Airbnb) y sin sobreventa intencional: la capacidad es un
  límite duro.
