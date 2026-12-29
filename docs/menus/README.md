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
