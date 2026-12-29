# Menús para importar

## Panorama Café 2026

- `panorama-cafe-2026.csv` — menú real transcrito del PDF (21 categorías,
  125 productos, 10 variantes). Formato del importador del módulo Menú.
- `panorama-cafe-2026-dudas.md` — lo excluido/ambiguo para confirmar.

### Procedimiento exacto de carga (agente principal, tras aplicar 010)

1. Aplicar la migración `20261229001000_menu_variants.sql` a MUSE APP y
   republicar la app (sin esto, el importador real no existe en línea).
2. Entrar al panel de Panorama Café con la cuenta dueña
   (iordivalencia@gmail.com) → módulo **Menú**.
3. **Importar CSV…** → elegir `panorama-cafe-2026.csv`.
4. Revisar la vista previa: debe decir «Se crearán 125 productos, 10
   variantes y 21 categorías; se actualizarán 0…» (si ya había productos
   con el mismo nombre+categoría, se actualizarán en vez de duplicarse;
   nada se borra). Si hay errores por fila, corregir el CSV y reintentar.
5. **Confirmar importación** y esperar el aviso de éxito.
6. Verificar en el panel: Alitas con variantes 5/7/10 ($100/$125/$175),
   interruptores en Disponible, y en la tienda pública
   `/marketplace/panorama-cafe` el menú completo con «desde $100» en
   Alitas. Probar una solicitud con variante y cancelarla/rechazarla en
   Pedidos, y una venta POS con variante (o al menos el selector).
7. Confirmar con Jordy las dudas de `panorama-cafe-2026-dudas.md`
   (copeo de mezcal y vodka) y agregarlos desde el editor si aplica.
8. Reimportar el mismo CSV es seguro: actualiza por nombre+categoría sin
   duplicar. Para quitar algo, usar su interruptor (No disponible) o
   Desactivar; importar nunca borra.

No cargar por SQL directo: el importador de la UI usa la RPC
`import_catalog` con el permiso del dueño y deja auditoría.

### Reagrupado con opciones y extras (29-dic-2026, tras migración 012)

- `panorama-cafe-2026-agrupado.csv` — mismo menú real reagrupado en
  grupos desplegables (Tortas, Hamburguesas, Café, Frappés…) con
  opciones de precio propio y extras +$X (hamburguesas +$15, tortas
  chorizo +$15 / queso +$10, crepas fruta +$15 / helado +$10, helados
  topping +$15 / extra +$10, café/tisana frío +$5). Precios reales
  conservados (torta de quesillo $40).
- `reagrupar-panorama-desactivar-originales.sql` — paso 2 idempotente.

Procedimiento exacto (agente principal):

1. Aplicar `20261229001200_menu_extras.sql` y republicar la app.
2. Panel Panorama Café → Menú → Importar CSV… →
   `panorama-cafe-2026-agrupado.csv`; revisar vista previa (grupos,
   opciones y extras nuevos) y confirmar. Importar no borra nada.
3. Verificar en tienda pública que Tortas despliega opciones/extras y
   que un pedido controlado se ve en Cocina con detalle y botones.
4. Ejecutar el SQL de desactivación (revisar slug real): desactiva los
   productos sueltos originales solo si su grupo ya existe; no borra
   historial y se puede reejecutar.
5. Confirmar con Jordy el precio de quesillo ($40 real vs $50 de su
   ejemplo) y extras de Tortas.

### Grupos de elección: alitas y malteadas (29-dic-2026, tras migración 013)

- `panorama-cafe-2026-agrupado.csv` ya trae columnas de elección
  (`eleccion…limite_por_variante`): Alitas con «Elige tu salsa»
  (15 salsas del menú real, requerido, 5 piezas máx. 1 y 7/10 máx. 2) y
  Malteadas $40 con «Elige tu sabor» (7 sabores; Gansito/Ferrero +$15
  porque en el menú real cuestan $55). Las variantes por sabor de
  Malteadas ya no van en el CSV.
- `panorama-cafe-elecciones.sql` — idempotente: confirma grupos,
  opciones, límites y descripciones, y desactiva las variantes viejas
  por sabor de Malteadas si el menú se importó antes sin elecciones.

Procedimiento exacto (agente principal): aplicar 012 (si falta) y 013,
republicar, importar el CSV agrupado actualizado, ejecutar
`panorama-cafe-elecciones.sql` (revisar slug real y los NOTICE),
verificar tienda pública/cocina/POS y confirmar con Jordy el precio de
Gansito/Ferrero. Detalle: `docs/GRUPOS_ELECCION.md`.
