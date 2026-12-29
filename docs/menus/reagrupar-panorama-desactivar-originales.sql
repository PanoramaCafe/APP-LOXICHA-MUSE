-- Reagrupado Panorama Café — paso 2 (lo ejecuta el agente principal en
-- Supabase, NO este constructor; ver docs/menus/README.md).
--
-- Precondiciones:
--   1. Migración 20261229001200_menu_extras.sql aplicada.
--   2. docs/menus/panorama-cafe-2026-agrupado.csv importado desde el panel
--      (Menú → Importar) y verificado en la tienda pública.
--
-- Qué hace: desactiva (is_active = false, is_available = false) los
-- productos sueltos originales SOLO si su grupo destino ya existe activo
-- con opciones. No borra nada: el historial de pedidos/ventas conserva
-- nombre y precio snapshot, y reactivar un original es volver a poner
-- is_active = true. Idempotente: correrlo dos veces no cambia nada más.
--
-- Ajusta v_slug si el slug real de la tienda no es 'panorama-cafe'.

do $$
declare
  v_slug constant text := 'panorama-cafe';
  v_store uuid;
  v_pair record;
  v_done integer := 0;
  v_skipped integer := 0;
begin
  select id into v_store from public.stores where slug = v_slug;
  if v_store is null then
    raise exception 'No existe tienda con slug %. Revisa v_slug.', v_slug;
  end if;

  for v_pair in
    select * from (values
      ('Hamburguesa Clásica', 'Hamburguesas'),
      ('Hamburguesa Hawaiana', 'Hamburguesas'),
      ('Hamburguesa Pollo Crispy Panorama', 'Hamburguesas'),
      ('Torta de tasajo', 'Tortas'),
      ('Torta de tasajo con quesillo', 'Tortas'),
      ('Torta de jamón', 'Tortas'),
      ('Torta de quesillo', 'Tortas'),
      ('Torta de jamón con quesillo', 'Tortas'),
      ('Torta de chorizo', 'Tortas'),
      ('Torta de choriqueso', 'Tortas'),
      ('Sándwich de jamón', 'Sándwiches'),
      ('Sándwich de quesillo', 'Sándwiches'),
      ('Sándwich de chorizo', 'Sándwiches'),
      ('Sándwich combinado', 'Sándwiches'),
      ('Club sándwich clásico', 'Club sándwich'),
      ('Club sándwich especial', 'Club sándwich'),
      ('Tostada de tasajo', 'Tostadas'),
      ('Tostada de quesillo', 'Tostadas'),
      ('Tostada de chorizo', 'Tostadas'),
      ('Tostada de queso', 'Tostadas'),
      ('Sincronizada clásica', 'Sincronizadas'),
      ('Sincronizada de tasajo', 'Sincronizadas'),
      ('Sincronizada de chorizo', 'Sincronizadas'),
      ('Gringas de tasajo', 'Gringas'),
      ('Gringas de chorizo', 'Gringas'),
      ('Papas a la francesa clásicas', 'Papas a la francesa'),
      ('Papas a la francesa especiales', 'Papas a la francesa'),
      ('Nachos clásicos', 'Nachos'),
      ('Nachos mexicanos', 'Nachos'),
      ('Helado de chocolate', 'Helados'),
      ('Helado de fresa', 'Helados'),
      ('Helado de vainilla', 'Helados'),
      ('Helado de galleta', 'Helados'),
      ('Helado de napolitano', 'Helados'),
      ('Helado de gansito', 'Helados'),
      ('Tisana Amor en Rosa', 'Tisanas'),
      ('Tisana Dorado Amanecer', 'Tisanas'),
      ('Tisana Verde Tropical', 'Tisanas'),
      ('Capuccino', 'Café'),
      ('Latte', 'Café'),
      ('Mocaccino clásico', 'Café'),
      ('Mocaccino Nutella', 'Café'),
      ('Americano', 'Café'),
      ('Café de olla', 'Café'),
      ('Café con leche', 'Café'),
      ('Espresso', 'Café'),
      ('Affogatto', 'Café'),
      ('Frappé clásico', 'Frappés'),
      ('Frappé Oreo', 'Frappés'),
      ('Frappé vainilla', 'Frappés'),
      ('Frappé cajeta', 'Frappés'),
      ('Frappé mazapán', 'Frappés'),
      ('Frappé Gansito', 'Frappés'),
      ('Frappé Ferrero', 'Frappés'),
      ('Soda italiana mango explosivo', 'Sodas italianas'),
      ('Soda italiana manzana verde', 'Sodas italianas'),
      ('Limonada natural', 'Limonadas'),
      ('Limonada mineral', 'Limonadas'),
      ('Limonada de fresa', 'Limonadas'),
      ('Rusa clásica', 'Rusas'),
      ('Rusa de sabores', 'Rusas'),
      ('Malteada de fresa', 'Malteadas'),
      ('Malteada de vainilla', 'Malteadas'),
      ('Malteada de galleta', 'Malteadas'),
      ('Malteada de napolitano', 'Malteadas'),
      ('Malteada de chocolate', 'Malteadas'),
      ('Malteada de Gansito', 'Malteadas'),
      ('Malteada de Ferrero', 'Malteadas'),
      ('Licuado de fresa', 'Licuados'),
      ('Licuado de plátano', 'Licuados'),
      ('Licuado de fresa con plátano', 'Licuados'),
      ('Cerveza Corona', 'Cervezas'),
      ('Cerveza Victoria', 'Cervezas'),
      ('Cerveza Modelo Negra', 'Cervezas'),
      ('Cerveza Modelo Clara', 'Cervezas'),
      ('Cerveza Pacífico', 'Cervezas'),
      ('Cerveza Ultra', 'Cervezas'),
      ('Whisky a las rocas', 'Whisky'),
      ('Whisky mineral', 'Whisky'),
      ('Whisky-Cola', 'Whisky'),
      ('Margarita clásica', 'Margarita'),
      ('Margarita clásica frozen', 'Margarita'),
      ('Margarita de fresa', 'Margarita'),
      ('Margarita de sabores', 'Margarita'),
      ('Cuba libre', 'Cuba'),
      ('Cuba campechana', 'Cuba'),
      ('Piña colada con alcohol', 'Piña colada'),
      ('Piña colada sin alcohol', 'Piña colada'),
      ('Mojito clásico', 'Mojito'),
      ('Mojito de fresa', 'Mojito'),
      ('Vodka arándano', 'Vodka'),
      ('Vodka piña', 'Vodka'),
      ('Vodka tamarindo', 'Vodka'),
      ('Azulito sin alcohol', 'Azulito'),
      ('Azulito con alcohol', 'Azulito'),
      ('Copeo whisky Red Label', 'Copeo'),
      ('Copeo tequila José Cuervo', 'Copeo'),
      ('Copeo ron Bacardí', 'Copeo'),
      ('Vino Reservado Lambrusco', 'Vino Lambrusco'),
      ('Vino Riunite Lambrusco', 'Vino Lambrusco')
    ) as t(original, grupo)
  loop
    if exists (
      select 1 from public.products g
        join public.product_variants v
          on v.product_id = g.id and v.is_active
       where g.store_id = v_store and g.name = v_pair.grupo and g.is_active
    ) then
      update public.products
         set is_active = false, is_available = false
       where store_id = v_store and name = v_pair.original and is_active;
      if found then v_done := v_done + 1; end if;
    else
      v_skipped := v_skipped + 1;
      raise notice 'Grupo % aún no existe: % se deja activo.',
        v_pair.grupo, v_pair.original;
    end if;
  end loop;

  raise notice 'Originales desactivados: %. Omitidos (grupo ausente): %.',
    v_done, v_skipped;
end $$;
