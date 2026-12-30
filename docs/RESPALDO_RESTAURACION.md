# Respaldo y restauración (Bloque H)

Tres niveles, cada uno con su alcance honesto. Ninguno expone datos de
otros establecimientos y todos quedan auditados (`audit_log`).

## 1. Respaldo de tu establecimiento (desde la app)

**Para qué:** recuperar configuración y catálogo si algo se borra o se
edita por error, o clonar el catálogo en otro establecimiento tuyo.

**Exportar:** panel → Configuración → **Respaldo de tu establecimiento**
→ «Descargar respaldo». Baja un JSON
(`respaldo-<negocio>-<fecha>.json`) con: datos del establecimiento
(nombre, giro, municipio, zona horaria, horario semanal e interruptor,
contacto, entregas y métodos de pago), sucursales, categorías,
productos con variantes/extras/grupos de elección, promociones y mesas.

**No incluye:** ventas, pedidos, caja, clientes, lealtad, compras,
gastos, contraseñas ni fotos (las fotos viven en Storage; ver nivel 3).
Tampoco incluye si la tienda está pública/abierta/aceptando pedidos:
eso lo decides tú a mano después de restaurar.

**Restaurar:** Configuración → Respaldo → «Restaurar desde archivo…»,
elige el JSON, revisa el resumen y confirma. La restauración **fusiona
por nombre**: actualiza lo que ya existe y crea lo que falta; no borra
nada que no venga en el archivo. Si restauras en el límite de tu plan
(sucursales/productos), lo existente se actualiza sin contar como nuevo;
crear de más sí respeta el límite. En suspensión por falta de pago no
se restaura hasta regularizar (solo lectura).

**Permisos:** solo el equipo del establecimiento con permiso de
configuración. El superadministrador **no** puede exportar ni restaurar
negocios ajenos. En demostración el mismo formato funciona con datos de
ejemplo etiquetados.

**Probado en local:** exportar → restaurar el mismo archivo sin
duplicar, sin incluir clientes, archivo incompatible rechazado,
aislamiento entre dueñas y auditoría
(`supabase/tests/pwa_horarios_endurecimiento_tests.sql`).

## 2. Respaldo de la plataforma (superadmin)

**Para qué:** recuperar planes, precios, límites, módulos, adicionales
y giros si se editan por error.

**Exportar/restaurar:** `/superadmin` → **Respaldo**. El archivo trae
planes (con sus módulos), módulos y giros. Restaurar solo actualiza
esos catálogos: **nunca** toca establecimientos, suscripciones, cobros
ni datos de negocios. Solo cuentas `platform_admins`.

Ojo: cambiar precios al restaurar no le cambia nada a los negocios ya
contratados (snapshot del Bloque G); aplica al cambiar de plan o
renovar, como cualquier edición de precios.

## 3. Respaldo completo de la base (Supabase, manual)

**Para qué:** desastre mayor (borrado masivo, proyecto dañado). Este sí
incluye ventas, clientes, caja y todo lo demás, por eso **no** se
descarga desde la app ni viaja por el navegador.

Procedimiento para Jordy (dueño del proyecto MUSE APP):

1. En Supabase → tu proyecto → **Database → Backups**: verifica que los
   respaldos automáticos diarios estén activos y anota la fecha del
   último. En planes sin respaldo automático, hazlo manual con el paso 2.
2. Respaldo manual completo (antes de aplicar cualquier migración):
   - **Database → Backups →** descargar el respaldo si tu plan lo
     permite, o con la CLI de Supabase:
     `supabase db dump --db-url "<cadena de conexión>" -f respaldo-completo.sql`
     La cadena de conexión contiene la contraseña de la base: guárdala
     solo en tu gestor de contraseñas, nunca en el repo ni en el chat.
   - **Storage:** descarga el bucket `store-media` (fotos de portada,
     logo, productos y comprobantes) desde Storage → `store-media`.
3. Guarda ambos archivos fuera de Supabase (tu computadora + una copia
   en otro lugar). Un respaldo que nunca se probó no es respaldo:
   pruébalo restaurando en un proyecto Supabase **nuevo y vacío**
   (SQL Editor o `psql`), nunca sobre el proyecto en uso, y verifica
   que la app entra con `VITE_SUPABASE_URL`/`VITE_SUPABASE_ANON_KEY` de
   ese proyecto de prueba.
4. Restauración real: solo sobre proyecto nuevo/vacío o con soporte de
   Supabase (restaurar un respaldo automático reemplaza la base
   completa). Después de restaurar, revisa: login del propietario,
   tienda pública de Panorama Café, un pedido de prueba y la alarma.

Frecuencia recomendada: respaldo manual antes de aplicar cada
migración (la siguiente es la 022) y revisión mensual de que el
automático sigue corriendo.

## Qué no hace ningún nivel

- No guarda contraseñas de usuarios (las maneja Supabase Auth; si se
  pierde una cuenta, se recupera por correo o con invitación nueva).
- No sustituye el control de acceso: RLS y permisos siguen mandando
  sobre los datos restaurados.
- El respaldo de establecimiento no es para mover ventas entre
  negocios: el historial operativo pertenece a cada establecimiento.
