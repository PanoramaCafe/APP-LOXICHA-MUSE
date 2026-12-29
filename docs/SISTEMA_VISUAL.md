# Sistema visual — compacto, limpio y cálido

Rediseño visual del 29-dic-2026 (solo presentación: sin cambios de lógica,
base de datos, rutas, permisos ni textos de cobro). Los tokens viven en
`src/index.css`; cada módulo consume esos tokens, no valores sueltos.

## Tokens

| Token | Valor | Uso |
|---|---|---|
| `--crema` | `#fbf8f3` | fondo general claro |
| `--papel` | `#ffffff` | tarjetas, listas, encabezados |
| `--tinta` / `--tinta-suave` / `--tinta-tenue` | `#292019` / `#5f5348` / `#6f5f4f` | texto principal / secundario / metadatos |
| `--cafe-800` / `--cafe-700` / `--cafe-600` | `#b23a1f` / `#c94c2e` / `#e0643c` | terracota: solo acentos y acciones (botón principal, precio, pestaña activa, foco) |
| `--cafe-950` / `--cafe-900` | `#2b1a12` / `#3b2417` | café oscuro: títulos y texto sobre acento |
| `--cafe-100` / `--cafe-50` | `#f3e7da` / `#faf4ec` | fondos de acento suaves (activo, detalle desplegado) |
| `--linea` / `--linea-suave` | `#e7dccd` / `#f0e7da` | bordes finos de 1px |
| `--verde` / `--ambar` / `--rojo` (+ fondos) | estados | Abierto, demostración, errores |
| `--fuente` | system-ui… | una sola familia tipográfica, sin fuentes web |
| `--texto-xs/sm/base/lg/xl/2xl` | 13 / 14 / 16 / 18 / 20 / 22px | base 14–16px; título de página 20–22px; 13px solo metadatos e insignias |
| `--texto-kpi` | 24px | cifra de indicador |
| `--e1…--e8` | 4 / 8 / 12 / 16 / 20 / 24 / 32px | espaciado en múltiplos de 4px |
| `--radio-sm` / `--radio` / `--radio-lg` | 8 / 12 / 12px | esquinas 8–12px (píldora solo en insignias y steppers) |
| `--sombra-sm` / `--sombra` | `0 1px 2px …5%` / `0 2px 8px …8%` | sombras mínimas; `--sombra` solo en elementos flotantes (menú de usuario, carrito, aviso) |
| `--toque` | 44px | área táctil mínima, aunque el control se vea más chico (el «+» se ve de 36px y toca 44px) |

Iconos: un solo juego, los SVG propios de `src/shared/icons.tsx`
(incluye `atras` y `chevron`). Sin degradados en todo el CSS
(`grep -rn gradient src --include='*.css'` = 0).

Contraste verificado (WCAG): tinta/papel 15.97, tinta-suave/papel 7.45,
tinta-tenue/crema 5.79, terracota `--cafe-800`/papel 5.97,
blanco/`--cafe-800` 5.97, verde/fondo 5.16, ámbar/fondo 4.62,
rojo/fondo 5.72.

## Panel

- Un solo encabezado: nombre del negocio + menú de usuario (correo, rol,
  cerrar sesión). En el panel real lo pone `DashboardLayout` y `PanelApp`
  ya no repite encabezado; en la demo el encabezado lleva la etiqueta
  «Demostración · datos de ejemplo» y el aviso de que se guarda solo en
  el navegador (la demo sigue claramente etiquetada).
- Sin saludos duplicados («Hola, …» ×2), sin banner, sin etiquetas
  «Datos reales · Supabase» ni texto técnico sobre RLS en datos reales.
- Menú lateral angosto (208px), claro, iconos y texto a la izquierda;
  en teléfono barra inferior con 4 accesos + «Más».
- Indicadores del resumen: 4 en una fila en computadora
  (`.kpi-grid { repeat(4, 1fr) }`), 2×2 en teléfono
  (`@media ≤760px { repeat(2, 1fr) }`).
- Alerta de stock: solo el total y el enlace «Ver inventario». Solo
  alerta quien configuró un mínimo mayor que 0; mínimo 0 es «sin
  configurar» y no se marca «por acabarse» (resumen, inventario,
  catálogo, POS y reportes usan el mismo criterio de presentación).

## Menú de productos (tienda pública y primera pantalla)

- Lista compacta en filas: nombre y precio en la primera línea,
  descripción de máximo 2 líneas (en la primera pantalla 1 línea, porque
  la segunda es el negocio) y botón «+». Sin foto no se muestra cuadro
  con la inicial; con foto, miniatura de 56px.
- Nombre del negocio y «Abierto/Cerrado» una sola vez, arriba.
- Agrupado por categoría con buscador y pestañas fijas (`sticky`,
  104px de alto: 8 + buscador 44 + 4 + pestañas 44 + 4). En la tienda
  las pestañas llevan a cada categoría; en la primera pantalla filtran.
- El «+» agrega directo si el producto es simple; si tiene opciones o
  extras despliega el grupo (opciones con steppers, extras y
  comentarios, como antes). El carrito desplegable inferior no cambia.
- Promociones y sucursales van debajo del menú para que el menú se vea
  primero; no se elimina información.

### Cálculo: 5 productos sin desplazarse en teléfono

Fila de producto: mínimo 64px; con descripción de 2 líneas,
8 + nombre 21 + descripción 38 + 8 = **75px** (con foto 72px).
Rango real 64–75px.

Tienda pública, peor caso típico (descripción de 2 líneas, contacto
visible), alto en px:

| Bloque | Alto |
|---|---|
| Relleno superior | 8 |
| Fila volver / favorito / cuenta | 44 |
| Encabezado (nombre 27 + meta 20 + descripción 38 + pedidos/envío 20 + contacto 44 + rellenos 12) | 161 |
| Buscador + pestañas fijos | 104 |
| Título de la primera categoría | 31 |
| **Antes de los productos** | **348** |
| 5 filas × 75px | 375 |
| **Total** | **723** |

Cabe en un teléfono típico de 360×740 (margen 17px) y sobra en
390×844. Sin contacto o sin descripción baja a ~679px; sin ambos,
~635px, que también cabe en 375×667. Límite honesto: si además hay
aviso de tienda cerrada o conflicto de carrito de otra tienda, ese
aviso ocupa su espacio y el quinto producto puede quedar parcialmente
visible en pantallas chicas; es información que no se debe esconder.

Primera pantalla de comida: 8 + accesos 44 + título 35 + buscador y
pestañas 104 + título de sección 46 = 237px antes de los productos;
5 filas × 75px = 375px; total **612px**, cabe incluso en 375×667.

## Qué no cambió

Lógica, datos, rutas, permisos, textos de botones de cobro, grupos
desplegables con opciones/steppers/extras/comentarios, carrito
desplegable, alarma de pedidos y funciones existentes. No se
inventaron datos.

## Actualización 29-dic-2026: vista del cliente tipo delivery

La vista del cliente (inicio, marketplace y tienda) se enriqueció con
identidad propia; el panel se mantiene compacto como arriba. Fondo
blanco, terracota vivo en acciones, texto café oscuro, tarjetas
12–16px con sombra suave, buscador grande redondeado, carrusel de
categorías con foto/icono fijo y con scrollspy, portada+logo del
negocio, promociones y destacados solo reales, filas de producto con
foto cuadrada a la derecha y «+» encima (sin foto, icono de categoría),
panel de producto desde abajo, barra flotante «Ver pedido»,
animaciones cortas y esqueletos de carga. Detalle, pantallas a
capturar y límites: `docs/REDISENO_CLIENTE.md`. El cálculo de 5
productos sin desplazarse de arriba correspondía a la lista compacta
anterior; con foto cuadrada de 88px la fila crece y ese cálculo ya no
aplica a la tienda (se priorizó la experiencia tipo delivery pedida).
