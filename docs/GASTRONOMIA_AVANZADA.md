# Bloque D — Gastronomía avanzada: recetas, insumos y mesas

Fecha: 29 de diciembre de 2026. Estado: construido y probado en local,
**sin aplicar** la migración `20261229001800_recetas_mesas.sql` a
Supabase real y sin republicar. Lo verifica el coordinador; el agente
principal aplica la 018 a MUSE APP (después de la 017) y republica.

Objetivo: Panorama Café ya vende, cobra y registra compras; ahora cada
platillo dice qué lleva, cuánto cuesta hacerlo, descuenta sus
ingredientes al venderse y el salón se ve por mesas.

## Cómo crea el dueño una receta (paso a paso)

1. Primero registra sus **insumos en Compras** (café en grano, leche,
   pollo…): nacen como insumo no vendible con existencias y costo de
   compra. Sin compra registrada, el ingrediente aparece «sin costo» y
   el costo total de la receta no se inventa.
2. Panel → **Menú** → abre el producto (ej. «Café americano») →
   sección **«Receta e ingredientes»**. Si el producto es nuevo, primero
   se guarda y luego se abre para ponerle receta.
3. «+ Agregar ingrediente»: elige el insumo, cuánto lleva y la unidad
   sencilla (pieza, g, kg, ml, L, cucharada, porción). Solo se ofrecen
   unidades que convierten a la unidad del insumo. «Quitar» borra el
   renglón. Plantillas rápidas opcionales (bebida de café, alitas,
   torta, licuado) solo sugieren ingredientes típicos: las cantidades
   las pone el dueño; **no se cargó ninguna receta inventada en
   Panorama Café**.
4. En vivo se ve el costo por ingrediente, el **costo de la receta**,
   el **margen** y el **% del precio que es costo**. Si falta el costo
   de un ingrediente dice «sin costo» y nombra cuál.
5. «Guardar receta» (botón propio, aparte de guardar el producto).
   Lista vacía = quitar la receta de ese destino.
6. Recomendado: en «Datos de inventario y costo» apagar «Llevar
   existencias de este producto terminado» para platillos con receta
   (no guardas tazas ya hechas; se descuentan ingredientes). Para lo
   que se compra ya hecho (pan dulce, refresco) se deja encendido.

### Variantes, extras y elecciones

- **Receta base + factor por variante** (diseño elegido, simple):
  la base es para la opción de referencia y cada variante multiplica.
  Alitas: base 400 g de pollo para 5 piezas (factor 1), 7 piezas
  factor 1.4, 10 piezas factor 2. En el editor, «Receta para: Opción
  10 piezas» permite poner el factor y, si hace falta, ingredientes
  propios de esa variante que **se suman** a la base multiplicada.
- **Extras y elecciones con costo opcional**: «Receta para: Extra
  chorizo extra» (30 g de chorizo) o «Elección: Elige tu salsa: BBQ»
  (30 ml de salsa). Solo cuentan cuando el cliente los elige. En el
  editor su costo se compara contra su precio adicional.
- Un ingrediente puede ser insumo o producto; si ese producto tiene
  receta base, su costo para costear es el de su receta (con corte de
  ciclos: una receta circular se rechaza al guardar). Al descontar se
  descuenta la existencia de ese ingrediente, no se «explota» su
  receta: si es un preparado, lleva sus propias existencias.

### Unidades y conversión (documentada)

1 kg = 1000 g · 1 L = 1000 ml · 1 cucharada (sopera) = 15 ml ·
1 porción = 1 pieza del insumo. La unidad del insumo manda: la
cantidad de receta se convierte a esa unidad para costear (costo de
compra por unidad de existencia) y para descontar. Entre familias
(pieza → gramos) no hay conversión honesta: el guardado se rechaza en
español explicándolo.

## Cómo se descuenta y se costea

- **POS**: al cobrar, se descuentan los ingredientes de cada línea
  (base × factor + variante + extras/elecciones elegidos) con
  movimiento «Receta (ingrediente)» en Inventario y fila trazable de
  consumo (qué línea, cuánto se necesitaba, cuánto se descontó, costo
  unitario vigente).
- **Pedido**: no descuenta al crearse ni al aceptarse; descuenta **al
  entregarse** (finalizada), igual para mesa, pick up, domicilio y
  comer dentro. En el detalle del pedido se avisa antes si faltan
  insumos.
- **Faltante**: por defecto **no bloquea la venta real**. Se descuenta
  lo que haya (nunca existencias negativas silenciosas: la base lo
  prohíbe) y el faltante queda registrado en Inventario → «Faltantes
  registrados» y en auditoría. En el carrito del POS se avisa antes de
  cobrar: «Faltan insumos… hay X y se necesitan Y». Configurable en
  Inventario → «Insumos por receta»: **avisar** (defecto) o
  **bloquear** la venta/entrega hasta registrar la compra o ajustar.
- **Cancelación**: cancelar una venta POS revierte el descuento
  (movimiento «Reversa de receta», consumo marcado revertido, historial
  conservado). Un pedido cancelado/rechazado antes de entregarse no
  había descontado nada; si hubiera consumo, también se revierte. Un
  pedido ya entregado no se puede cancelar (regla existente).
- **Rentabilidad**: el costo de lo vendido usa el **costo de receta**
  cuando el producto tiene receta aplicable (con factor y
  extras/elecciones con receta; un extra con receta sin receta base
  suma sobre el costo directo). Sin receta, el costo directo de
  siempre. Si falta el costo de algún ingrediente, la línea queda
  «sin costo registrado» y la utilidad se marca incompleta, como hoy.
  Sigue siendo estimado: costo promedio vigente y receta actual, no
  histórico por venta.

## Mesas visuales

- Panel → **Mesas** (o el interruptor «Mesas del salón» dentro de
  Pedidos): cuadrícula compacta para teléfono y tableta con cada mesa
  **Libre / Ocupada / Pedido en curso**, personas y, si está ocupada,
  su cuenta (total y por cobrar/pagada). El estado se deriva del
  pedido en curso de la mesa (incluye comer dentro del marketplace
  cuando la mesa indicada coincide por nombre); no hay estado guardado
  que se desincronice.
- Tocar una mesa libre abre el pedido nuevo en esa mesa con el mismo
  formulario y carrito de Pedidos (sin duplicar lógica). Tocar una
  ocupada despliega su cuenta por renglón y «Ver pedido y cobrar»
  entra a la bandeja para cobrar/entregar.
- Crear/editar/quitar mesas (nombre y personas) exige permiso de
  configuración; verlas y abrir pedidos, permiso de operaciones. Si
  aún no hay mesas, se ofrece crear «Mesa 1 a Mesa 6» de un toque.
  Quitar una mesa no borra su historial. El selector de mesa del
  pedido nuevo usa las mesas dadas de alta de la sucursal.

## Permisos y datos (migración 018)

- **Sin permisos nuevos** (reutilizados, documentado): ver recetas
  `products.read`, guardarlas `products.write` (dueño/admin y perfil
  inventario), ver consumos/faltantes `inventory.read` u
  `operations.read`, mesas `operations.read`, editar mesas y la
  política de faltante `settings.write`. En la UI: `productos.editar`,
  `operaciones.ver`, `configuracion.editar`.
- Tablas `recipe_ingredients`, `variant_recipe_factors`,
  `recipe_consumptions`; `stores.recipe_stock_policy`;
  `restaurant_tables.sort_order`;
  `inventory_movements.recipe_consumption_id` y tipos
  `receta`/`reversa_receta`. FK compuestas multiempresa, checks,
  índices, RLS deny-by-default (solo lectura; escritura por RPC/
  triggers), auditoría por trigger y registro explícito en la RPC.
- RPC `save_recipe` atómica `security definer` con `search_path` fijo
  y errores en español (pertenencia, unidad convertible, duplicados,
  ciclos). Descuento/reversa por triggers `security definer` sobre
  `operation_items` (venta POS ya finalizada) y `operations` (entrega/
  cancelación): no se reescribieron `confirm_sale` ni las transiciones.
  Idempotente por línea; aislamiento multiempresa y superadministrador
  sin acceso (ninguna política lo incluye); anon sin tablas.
- Sin la migración 018 aplicada la app no se rompe: el editor de
  receta y el aviso de Inventario explican en español que falta
  activarla y no se guarda nada; mesas funcionan (existen desde la
  002) y el resto sigue igual. Nunca se sustituye por demo. La demo sí
  trae receta de café/capuchino, alitas con factor, extra con
  ingrediente y mesas 1–6, etiquetados como demostración.
- `supabase/install.sql` regenerado (00100–01800).

## Verificaciones locales

- `npm test`: 201/201 (22 nuevas en `tests/recetas.test.ts`: conversión,
  costo/margen/factor/extra, sin costo, guardar receta, descuento POS,
  faltante, bloqueo, reversa, entrega, rentabilidad con receta, mesas,
  permisos y normalización demo; 7 expectativas viejas actualizadas a
  la demo con receta y a las 16 pestañas).
- `scripts/test-sql.py`: migraciones 001–018 + todas las pruebas SQL
  en verde, incluidas `supabase/tests/recetas_mesas_tests.sql`
  (conversión, guardar receta/factor/elección, descuento POS/pedido en
  mesa, reversa, faltante, bloqueo, sin permiso, aislamiento,
  superadmin, anon).
- `scripts/test-sql.py --install-sql`: `install.sql` desde cero en verde.
- `npm run lint`: 0 errores (1 aviso previo en `useAuthStore`).
- `VITE_BASE_PATH=/APP-LOXICHA-MUSE/ npm run build`: correcto.

## Límites honestos

- El descuento es al cobrar/entregar, no al preparar: si la cocina
  prepara y el cliente cancela antes de entregar, el insumo ya usado
  se registra con un ajuste de inventario con su motivo (merma).
- Un ingrediente que es producto preparado descuenta su existencia,
  no los ingredientes de su receta (su costo sí usa su receta).
- La receta de un extra/elección sin receta base suma sobre el costo
  directo del producto; si ese costo directo es 0 («sin costo»), la
  línea queda sin costo completo aunque el extra sí tenga costo.
- Disponibilidad por horario y modificadores nuevos no entran en este
  bloque (extras/elecciones ya existían; aquí solo ganan costo).
- La carga del panel trae hasta 1,000 consumos recientes; los
  faltantes viejos siguen en la base y en movimientos.

## Qué sigue

1. Coordinador verifica; agente principal aplica la migración 018 a
   MUSE APP (después de la 017), republica y entrega el link.
2. Verificar con cuentas reales (owner/admin/staff/cliente/anon):
   receta de un producto real, venta POS con descuento, pedido en mesa
   entregado, cancelación de venta, faltante y mesas del salón.
3. Jordy captura sus primeras recetas reales (cantidades suyas) y da
   de alta las mesas de Panorama Café; revisa margen por platillo.
4. Siguiente bloque del roadmap: **E — agenda y citas**, salvo que
   Jordy priorice otra cosa.
