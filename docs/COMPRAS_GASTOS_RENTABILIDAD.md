# Bloque C — Compras, gastos y rentabilidad

Fecha: 29 de diciembre de 2026. Estado: construido y probado en local,
**sin aplicar** la migración `20261229001700_compras_gastos_rentabilidad.sql`
a Supabase real y sin republicar. Lo verifica el coordinador; el agente
principal aplica la 017 a MUSE APP y republica.

Objetivo: Panorama Café ya vende y cobra; ahora registra compras y gastos
para saber cuánto gana, con procesos sencillos desde el teléfono.

## Cómo registra el dueño una compra (paso a paso)

1. Panel → **Compras** → «Registrar compra».
2. Elige el proveedor o escribe uno nuevo (queda dado de alta).
3. Fecha y forma de pago:
   - **Efectivo de caja**: exige caja abierta en la sucursal y genera la
     salida de caja (misma regla que cobrar en efectivo).
   - **Transferencia**: queda pagada, no mueve la caja.
   - **Crédito del proveedor**: queda saldo por pagar, con vencimiento
     opcional. Es registro administrativo; no se finge ningún pago
     bancario.
4. Agrega renglones: producto existente (se ve cuánto queda) o nuevo.
   Lo nuevo nace como **insumo no vendible** por defecto (café en grano,
   tortillas, gas de cocina…): lleva inventario y costo, no aparece en
   el menú, el POS ni la tienda pública. Si desmarca «Es insumo» y pone
   precio de venta, nace como producto vendible (exige permiso de
   productos). Si el nombre ya existe, se reutiliza ese producto.
5. Cantidad y costo por unidad en cada renglón; el total se calcula.
6. «Guardar compra»: la mercancía **entra al inventario de la sucursal**
   (recepción inmediata; no hay orden previa en esta etapa), queda
   movimiento trazable ligado a la compra y se actualiza el costo.

**Costo elegido: promedio ponderado vigente** (`products.cost`):
(existencia total × costo anterior + cantidad × costo de compra) ÷
(existencia total + cantidad). Si no había costo registrado (0 = «sin
costo») o no había existencias, el costo queda en el de esta compra:
promediar contra un costo desconocido inventaría margen. El costo manual
del editor de producto sigue existiendo como ajuste del dueño.

**Crédito y abonos**: arriba de Compras y en Proveedores se ve el saldo
por proveedor, con lo vencido destacado. En el detalle de la compra se
registra el abono (efectivo de caja o transferencia, fecha); no puede
superar el saldo y reenviar el mismo abono no lo duplica.

**Cancelar/devolver**: en el detalle, con motivo obligatorio. Revierte
inventario (movimiento «devolución de compra»), recalcula el costo
promedio sin esa compra, marca los abonos como revertidos, deja el saldo
en cero y, si hubo efectivo, registra la entrada de reversa en la **caja
abierta actual** (no se toca un corte cerrado). No se borra historial.
Si la mercancía ya se vendió o se usó (existencia insuficiente), la
cancelación se rechaza explicándolo: primero se ajusta inventario con
su motivo.

## Cómo registra el dueño un gasto (paso a paso)

1. Panel → **Gastos** → toca la categoría (Renta, Luz, Agua, Gas,
   Nómina, Transporte, Mantenimiento, Otros; puede escribir otra y
   queda guardada). Las categorías se renombran/desactivan en
   «Categorías de gasto»; los gastos viejos conservan su nombre.
2. Monto, fecha, forma de pago (efectivo de caja / transferencia /
   tarjeta / otro), concepto y nota opcionales.
3. Foto del comprobante opcional: sube al bucket privado `store-media`
   en `<tienda>/comprobantes/…`. Solo la ve quien tiene permiso de
   gastos en esa tienda; nunca es pública ni se puede referenciar desde
   un producto o la portada.
4. «Guardar gasto»: si fue en efectivo sale de la caja abierta; si no,
   queda registrado sin mover caja. Cancelar un gasto (con motivo)
   regresa el efectivo a la caja abierta y conserva el historial.

**Gastos de cada mes** (renta, luz…): plantilla con concepto, monto, día
y forma de pago. Cuando llega la fecha, Gastos muestra «Toca registrar»
y el dueño confirma con un toque. Nunca se registra ni se cobra solo, y
el mismo periodo no se duplica.

## Cómo se calcula la utilidad y sus límites

Reporte por periodo (Este mes / 7 días / 30 días / fechas), en
**Reportes** y una tira compacta del mes en **Resumen** (ventas, gastos,
utilidad estimada y saldo por pagar; solo con permiso financiero).

- **Ventas**: ventas POS confirmadas + pedidos entregados
  (finalizados), por fecha de la operación. Es lo vendido.
- **Cobros**: pagos registrados en el periodo, por fecha de cobro y
  método. Un pedido puede cobrarse antes de entregarse: ventas y cobros
  no son lo mismo y se muestran separados.
- **Costo de lo vendido**: cantidad vendida × costo promedio ponderado
  **vigente** de cada producto.
- **Gastos**: gastos registrados (no cancelados) del periodo, por
  categoría.
- **Utilidad estimada = ventas − costo de lo vendido − gastos.**
  Siempre se llama estimada.
- **Sin costo registrado**: si un producto vendido no tiene costo, se
  lista por nombre con lo vendido, su margen se muestra «—» y la
  utilidad se marca **incompleta** (la real es menor). Nunca se inventa
  un costo.
- **Compras del periodo** se muestran aparte (total y por proveedor) y
  **no se restan** en la utilidad: sería doble conteo, porque ya se
  resta el costo de lo vendido.
- **Flujo simple**: cobros − salidas registradas (compras pagadas al
  comprar + abonos + gastos). Aparte, el **movimiento neto de caja**
  refleja solo el efectivo registrado en caja.
- **Margen por producto y por categoría**, productos más vendidos,
  saldo por pagar (con vencido) y exportación CSV del reporte, de
  compras y de gastos.

Límites honestos:

- El costo es el promedio vigente, no el costo histórico exacto de cada
  venta: cambia con cada compra. Por eso la utilidad es estimada.
- No incluye costo de extras/elecciones ni de insumos por receta
  (eso es el Bloque D, gastronomía avanzada con recetas y costeo).
  Para un café, el costo que cuenta hoy es el capturado en el producto
  o el de comprarlo ya hecho; el grano como insumo todavía no se
  descuenta por taza.
- Compras a crédito pagadas parcialmente con efectivo y transferencia
  se registran como abonos separados; la compra inicial es de una sola
  forma de pago (todo efectivo, todo transferencia o todo crédito).
- La carga del panel trae hasta 1,000 compras/gastos/abonos recientes;
  para un negocio que supere eso habrá que paginar por periodo en el
  servidor (pendiente anotado, no fingido).

## Permisos y módulos

- Módulos SaaS nuevos **Compras** y **Gastos** en el registro central,
  incluidos en todos los planes (núcleo) y activados por la migración
  para las tiendas existentes; el dueño puede apagarlos en
  Configuración. Tiendas nuevas los reciben por su plan.
- Permisos propios: `compras.ver/editar/cancelar` y
  `gastos.ver/editar/cancelar` (`purchases.*` / `expenses.*` en la base).
  Dueño y admin los tienen todos. El personal no, salvo perfil
  **inventario** (registra compras y proveedores, no cancela ni ve
  gastos), perfil **reportes** (solo lee compras/gastos) o concesión
  individual. La denegación explícita prevalece.
- Aislamiento multiempresa por RLS + RPC: un negocio no ve compras ni
  gastos de otro; el superadministrador tampoco (sin herencia, 016).
  Compras/gastos solo se escriben por RPC atómica; categorías y
  plantillas por tabla con permiso, sin borrado (se desactivan).
- Sin la migración 017 aplicada, la app no se rompe: los módulos no
  aparecen (aún no están activados en la tienda) y Resumen/Reportes
  avisan en español que falta activarlos. Nunca se sustituye por demo.
  La demo sí trae compras, crédito con abono, gastos y recurrente de
  ejemplo, etiquetados como demostración.

## Datos y seguridad (migración 017)

- Tablas: `purchases`, `purchase_items`, `purchase_payments` (abonos),
  `expenses`, `expense_categories`, `recurring_expenses`; FK compuestas
  multi-tenant, checks, índices, RLS deny-by-default, auditoría por
  trigger y registro explícito en cada RPC.
- `products.is_supply` + costo `numeric(14,4)`;
  `inventory_movements.purchase_id/unit_cost` y tipos `compra` /
  `devolucion_compra`; `cash_movements` ligados a compra/abono/gasto.
- RPC `security definer` con `search_path` fijo y errores en español:
  `register_purchase`, `register_purchase_payment`, `cancel_purchase`,
  `register_expense`, `cancel_expense`, `register_recurring_expense`
  (atómicas; compra/abono/gasto idempotentes por llave del cliente).
- Comprobantes: `store_media_can_write/read_member` extendidos solo
  para `comprobantes` con permiso de gastos; la lectura pública no los
  incluye y la guarda impide referenciarlos desde fotos públicas.
- `supabase/install.sql` regenerado (00100–01700).

## Verificaciones locales

- `npm test`: 179/179 (21 nuevas en `tests/comprasGastos.test.ts`:
  promedio ponderado, recepción/caja, insumo, crédito/abonos/saldos,
  cancelación y reversa, gastos/recurrentes, rentabilidad con y sin
  costo, flujo, aislamiento, permisos, registro y normalización demo).
- `scripts/test-sql.py`: migraciones 001–017 + todas las pruebas SQL en
  verde, incluidas `supabase/tests/compras_gastos_tests.sql` (recepción,
  costo, caja, crédito/abono, cancelación, gasto/comprobante privado,
  recurrente, permisos, aislamiento, superadmin, anon, tienda nueva).
- `scripts/test-sql.py --install-sql`: `install.sql` desde cero en verde.
- `npm run lint`: 0 errores (1 aviso previo en `useAuthStore`).
- `VITE_BASE_PATH=/APP-LOXICHA-MUSE/ npm run build`: correcto.
- Preview local: `/APP-LOXICHA-MUSE/`, `…/demo`, `…/marketplace` → 200.

## Qué sigue

1. Coordinador verifica; agente principal aplica la migración 017 a
   MUSE APP, republica y entrega el link.
2. Verificar con cuentas reales (owner/admin/staff/inventario/cliente/
   anon): compra en efectivo con caja, compra a crédito y abono, gasto
   con foto de comprobante, recurrente, cancelación y reporte del mes
   de Panorama Café.
3. Jordy captura sus primeras compras y gastos reales (renta, luz, gas,
   insumos) y revisa si la utilidad estimada le hace sentido.
4. Siguiente bloque del roadmap: **D — gastronomía avanzada** (recetas e
   ingredientes con costeo usando estos costos de compra).

## Actualización 29-dic-2026 (Bloque D)

El límite «sin costo de extras/insumos por receta» quedó cerrado en
local por el Bloque D (migración 018 sin aplicar): la rentabilidad usa
el costo de receta cuando existe. Detalle: `docs/GASTRONOMIA_AVANZADA.md`.
