# Planes, límites y cobros de suscripción (Bloque G)

Fecha: 29 de diciembre de 2026. Construido en local con la migración
`20261229002100_planes_limites_cobros.sql` **sin aplicar** a Supabase real
y sin republicar: el coordinador verifica, el agente principal aplica la
migración 021 (después de la 020) y republica. Sin pasarela: nadie paga
en línea en la app y nunca se guardan datos de tarjeta.

## Guía paso a paso para Jordy

### 1. Poner tus precios (una sola vez, editable cuando quieras)

1. Entra a **`/superadmin`** con tu cuenta de superadministrador.
2. Abre la pestaña **Planes y precios**.
3. En cada plan (Básico, Negocio, Pro) pulsa **Editar plan y precio** y
   captura: nombre, descripción, **precio mensual**, días de prueba,
   días de gracia, límites (sucursales, usuarios, productos o servicios
   y operaciones por mes; campo vacío = sin límite) y módulos incluidos.
   Desmarca **«Precio provisional»** cuando el precio ya sea el tuyo.
4. Abajo, en **Módulos adicionales**, pon el precio mensual de cada
   módulo que quieras vender aparte (agenda, reportes, inventario…).
5. Puedes crear planes nuevos con **Crear plan nuevo** (ej. «Inicial» o
   «Empresarial»). Apagar un plan lo oculta para contrataciones nuevas;
   quien ya lo tiene lo conserva.

Los precios que trae la app (Básico $149, Negocio $349, Pro $699 y
adicionales de $49 a $199) son **semillas provisionales de arranque**,
marcadas como provisionales en la app. No son tu oferta hasta que tú los
confirmes editándolos.

**Regla de oro:** cambiar un precio o un límite **no le cambia nada** a
los negocios que ya contrataron. Cada establecimiento conserva sus
condiciones contratadas (precio, límites y módulos incluidos, guardados
como *snapshot*) hasta que **cambie de plan** o **renueve** (pague
cuando su prueba convierte a pago o cuando su periodo ya venció). Pagar
por adelantado solo extiende la fecha y conserva el precio contratado.

### 2. Cobrar el primer mes a un negocio

1. El negocio entra en **prueba** al ser aceptado (días de prueba del
   plan elegido, 30 por defecto).
2. En **Cobros** ves quién vence en 7 días, quién está en gracia y quién
   está suspendido. Pulsa **Recordatorio por WhatsApp** para enviarle el
   mensaje ya redactado con su monto y fecha (manual: tú lo envías).
3. El negocio te paga **fuera de la app**: efectivo o transferencia.
4. En **Cobros**, en su tarjeta, pulsa **Registrar pago** y captura
   monto recibido, cómo te pagó, fecha, meses que cubre y una nota.
   Al guardar se genera su **folio de recibo** (`SUS-000001`), su
   vencimiento se extiende y el negocio ve el recibo en su panel
   (Planes y módulos → Historial de pagos).
   - Si paga durante la prueba, el mes pagado empieza cuando termina la
     prueba: no pierde días.
   - Si paga después de vencer, el nuevo periodo empieza el día del
     pago: los días de gracia no se cobran.
   - Si es cortesía, registra **$0** con la nota que lo explique.
   - Si el monto no coincide con su mensualidad, la app te avisa pero
     registra lo que realmente recibiste.
5. Para contratarle un **módulo adicional**: en su tarjeta, **Módulos
   adicionales → Contratar**. Se suma a su mensualidad desde ese
   momento con el precio vigente; al renovar se actualiza al precio
   nuevo si lo cambiaste.
6. Para **cambiarle el plan**: pestaña Establecimientos → Cambiar plan
   (no cobra ni extiende fechas; el cobro se registra aparte).
7. Para **extender una prueba o dar una cortesía de días**: Cobros →
   Ajustar vencimiento, con motivo obligatorio. No registra pago.
8. Las **solicitudes de los negocios** (cambio de plan, módulo
   adicional, ampliar límite) llegan arriba de Cobros. Aplica primero
   el cambio/cobro y luego márcala **atendida** con tu nota.

### 3. Qué ve el negocio

En su panel, **Planes y módulos**: su plan y estado (en prueba, vigente,
en gracia, suspendida), mensualidad total, fecha de vencimiento,
límites con su uso actual (ej. productos 53/200), módulos con su estado
(incluido, adicional contratado, disponible con precio), planes
disponibles, formulario para **solicitar ampliación** y su historial de
pagos con folio. Además, un aviso visible en todo el panel cuando su
prueba/vigencia está por vencer (7 días), está en gracia o suspendida.
El texto le dice claro que el pago es directo con la plataforma y que
en la app no se paga en línea.

### 4. Qué pasa si no paga

1. **Vence** → entra en **días de gracia** (configurables por plan, 7
   por defecto): opera normal, con aviso visible.
2. **Termina la gracia** → **suspendida por falta de pago**: su panel
   queda en **solo lectura** (ve todo, no puede crear ni cambiar
   registros principales) y su **tienda deja de verse** en la app
   (listado, catálogo y pedidos/reservas/citas en línea se rechazan con
   un mensaje neutro para el cliente). **No se borra ningún dato.**
3. **Paga y registras el pago** → todo se reactiva de inmediato.

La suspensión manual de un establecimiento (Establecimientos →
Suspender) sigue existiendo y es distinta: apaga el acceso del equipo.

## Límites: qué se mide y dónde se impone

| Límite | Qué cuenta | Dónde rechaza el servidor |
|---|---|---|
| Sucursales | Sucursales activas | Al crear o reactivar una sucursal |
| Usuarios | Miembros activos; al invitar cuentan también las invitaciones pendientes | Al invitar personal y al crear/reactivar membresías |
| Productos o servicios | Productos vendibles activos (los insumos no cuentan) + servicios de agenda activos | Al crear o reactivar un producto/servicio |
| Operaciones por mes | Pedidos, ventas, citas, reservaciones y órdenes de eventos creados en el mes calendario (hora de México), sin canceladas/rechazadas | Al crear cualquier operación, incluida la solicitud pública en línea |

El rechazo es en español, dice el límite alcanzado y cómo ampliar
(solicitarlo en Planes y módulos). Al cliente público se le responde
neutro («Este negocio no está recibiendo pedidos…») sin exponer la
suscripción del negocio.

**Módulos no contratados.** Capas distintas: módulo existente (catálogo)
→ incluido en el plan contratado (snapshot, incluidos los módulos del
giro al alta: comida→gastronomía, comercio→inventario/proveedores,
servicios/salud→agenda, alojamiento→alojamiento) → contratado como
adicional → activado por el negocio → permiso del usuario. El servidor
impone: activar un módulo sin derecho se rechaza; agenda, alojamiento y
eventos consultan derecho + activación + suscripción no suspendida en
sus RPC y vistas públicas; crear productos exige el módulo productos,
crear servicios exige agenda, crear unidades exige alojamiento y crear
eventos exige eventos.

**Cobertura honesta (lo que NO se impone por módulo en servidor):** las
escrituras internas de inventario, caja, clientes, proveedores, compras,
gastos, reportes, personal y gastronomía no verifican el derecho al
módulo tabla por tabla (sí el permiso del usuario, la suspensión en solo
lectura y los límites). En la interfaz esos módulos se ocultan si no
están activados y no se pueden activar sin derecho, pero un usuario con
permiso y conocimiento técnico podría escribir por API en esas tablas
aunque el módulo no esté contratado. Cerrarlo exige guardas por tabla
adicionales; queda anotado como endurecimiento futuro (Bloque H).

**Solo lectura en suspensión** cubre las escrituras principales:
configuración de la tienda, sucursales, personal e invitaciones,
catálogo y variantes/extras/grupos, clientes, proveedores, mesas, caja y
movimientos, operaciones y líneas, pagos del negocio, inventario,
promociones, compras, gastos, recetas, agenda, alojamiento y eventos.
No bloquea: leer, solicitar ampliación a la plataforma, ni los registros
de la propia plataforma (pagos de suscripción, auditoría).

## Grandfathering al aplicar la migración 021

Nadie queda bloqueado de golpe, Panorama Café incluido:

- Todo establecimiento existente queda con suscripción vigente o de
  prueba con **al menos 30 días desde la aplicación** de la migración.
- Sus límites contratados quedan **al menos iguales a su uso actual**
  (si usa más que su plan, su límite sube a su uso).
- Sus módulos activados quedan **incluidos** en su snapshot.
- Los módulos de giro que antes se marcaban «contratados» pasan a
  incluidos: **no se cobran como adicionales por sorpresa** (antes de
  esta migración no existía contratar adicionales de pago).
- Una tienda sin suscripción recibe el plan más amplio provisional por
  30 días para que Jordy le asigne el correcto y le cobre.

## Seguridad y datos

- Precios, planes, adicionales, contrataciones, ajustes y pagos: **solo
  RPC del superadministrador**, auditadas en `audit_log`. Por tabla ya
  no se pueden escribir planes/módulos/precios.
- El negocio solo lee su suscripción, sus pagos y sus solicitudes
  (RLS + RPC con permiso `plans.read`); no ve pagos ni datos de otros.
- El superadministrador ve la facturación de la plataforma (planes,
  vencimientos, pagos, uso agregado) y **no** ventas, clientes ni caja
  de ningún negocio; su acceso a paneles sigue exigiendo membresía.
- Tablas nuevas `subscription_payments` y `subscription_requests` con
  RLS deny-by-default; escritura solo por RPC. Folio interno de recibo
  `SUS-000001` en adelante.
- Demo etiquetada en superadmin y panel; sin la migración 021 la app no
  se rompe: Planes/Cobros y Planes y módulos avisan en español que falta
  activarla y no se guarda nada.

## Verificación local (29-dic-2026)

- Unitarias: 274/274 (18 archivos; 15 nuevas de suscripciones).
- SQL embebido: migraciones 001–021 + 15 archivos de pruebas, incluido
  `planes_limites_cobros_tests.sql` (límite alcanzado en sucursales,
  productos, usuarios/invitaciones y operaciones; módulo no contratado;
  adicional contratado y retirado; snapshot intacto al editar el plan;
  pago convierte prueba, extiende y renueva con confirmación por
  módulos en riesgo; pago adelantado conserva precio; gracia opera;
  suspensión solo lectura + tienda pública oculta + pedido rechazado
  neutro; pago reactiva; grandfathering de tienda vencida sobre el
  límite y de tienda sin suscripción; aislamiento de pagos/solicitudes;
  no-superadministrador rechazado; auditoría) e `install.sql` desde
  cero en verde.
- `tsc -b` sin errores; lint 0 errores (1 aviso previo en
  `useAuthStore.ts`); build con `VITE_BASE_PATH=/APP-LOXICHA-MUSE/` en
  verde.

## Pendiente del coordinador / agente principal

1. Revisar el Bloque G y aplicar la migración 021 a MUSE APP (después
   de la 020). Al aplicarla, Panorama Café queda con al menos 30 días
   vigentes y límites compatibles con su uso.
2. Republicar la app y entregar el link.
3. Jordy pone sus precios reales en Planes y precios (desmarcar
   provisional) y cobra el primer mes cuando termine la prueba.
4. Verificar en real con cuentas: editar precio sin afectar a un negocio
   contratado, registrar un pago y ver el recibo en el panel del
   negocio, límite alcanzado, solicitud de ampliación atendida,
   recordatorio de WhatsApp y que Panorama Café sigue operando.
5. Siguiente bloque: H — PWA, conectividad y endurecimiento (incluye
   guardas por módulo en tablas internas, anotadas arriba).
