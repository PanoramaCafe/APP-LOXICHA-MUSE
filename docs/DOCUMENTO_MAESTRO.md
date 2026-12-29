# DOCUMENTO MAESTRO DE INGENIERÍA

## APP RESTAURANTE — Plataforma empresarial multisectorial, multiempresa y modular

> Documento rector entregado por Jordy el 28 de diciembre de 2026. Esta es una
> transcripción estructurada y fiel de su contenido por secciones; conserva el
> alcance, las reglas y los principios no negociables. Si hubiera diferencia
> con el texto original entregado por el propietario, prevalece el original.

## 1. Objetivo general

Diseñar y desarrollar una plataforma digital empresarial que permita integrar,
administrar, operar y conectar diferentes tipos de negocios en una sola
aplicación, principalmente microempresas, pequeñas empresas, emprendimientos y
negocios familiares de pueblos, comunidades y municipios de México.

No es software exclusivo para restaurantes: es un ecosistema empresarial
adaptable a múltiples giros. El nombre inicial es APP RESTAURANTE, pero su
arquitectura, identidad funcional y modelo de negocio deben permitir evolucionar
a plataforma multisectorial.

La plataforma debe permitir que diferentes empresas tengan su propio espacio,
administren sus operaciones de manera independiente, usen solo los módulos que
necesitan adaptados a su giro, que los propietarios controlen su negocio desde
una aplicación sencilla, que los clientes descubran negocios y consulten
productos y servicios y realicen solicitudes u operaciones, y que los negocios
de una misma localidad formen un ecosistema comercial digital compartido sin
perder su independencia.

Finalidad: democratizar el acceso a herramientas de administración empresarial
y digitalización comercial para negocios que normalmente no pueden acceder a
sistemas complejos o costosos.

## 2. Filosofía y principios del producto

- **2.1 Negocios reales.** No asumir departamentos administrativos, personal
  especializado, equipos avanzados ni conocimientos informáticos. Debe ser
  comprensible para quien administra su negocio desde un celular.
- **2.2 Simplicidad sin sacrificar capacidad.** Interfaz sencilla, ingeniería
  interna robusta; encontrar rápido lo necesario sin configuraciones complejas.
- **2.3 Adaptabilidad multisectorial.** Núcleo empresarial compartido y módulos
  especializados según el negocio; no una aplicación rígida de un solo giro.
- **2.4 Independencia empresarial.** Cada empresa con su información,
  empleados, clientes, productos, servicios, inventarios, operaciones y
  configuración. Ningún negocio accede a información privada de otro.
- **2.5 Crecimiento progresivo.** Empezar con lo básico y crecer conforme
  aumenten las necesidades.
- **2.6 Accesibilidad económica.** Evitar complejidad, infraestructura y costos
  innecesarios para presupuestos limitados.
- **2.7 Contexto municipal y comunitario.** Negocios familiares, emprendimientos
  informales o en formalización, conectividad variable, equipos Android y
  computadoras limitadas, poca experiencia administrativa, operaciones que aún
  se hacen con libretas, llamadas y WhatsApp, y necesidad de atraer clientes de
  la localidad y comunidades cercanas.

## 3. Modelo general de la plataforma

SaaS con arquitectura multiempresa, multisectorial y modular, en tres niveles
separados funcionalmente pero conectados por una arquitectura común:

- **Nivel 1. Ecosistema público y experiencia del cliente.** Descubrir negocios
  y relacionarse con ellos; directorio comercial y marketplace local.
- **Nivel 2. Administración y operación empresarial.** Espacio privado de cada
  negocio: operaciones, productos, servicios, ventas, clientes, inventarios.
- **Nivel 3. Administración global de la plataforma.** Control del proveedor:
  empresas, usuarios, planes, módulos, suscripciones, configuración global,
  soporte y funcionamiento general del SaaS.

## 4. Experiencia pública: ecosistema comercial

Entrada pública para explorar negocios sin crear cuenta obligatoriamente. El
registro de clientes es opcional para consultar negocios y catálogos públicos.

- **4.1 Página principal.** Explorar negocios, buscar productos y servicios,
  consultar categorías y promociones, identificar negocios de una localidad,
  establecimientos destacados, perfiles comerciales, filtrar por giro, categoría,
  ubicación y disponibilidad cuando haya información confiable.
- **4.2 Directorio de negocios.** Perfil público configurable por empresa:
  nombre, logotipo, fotografías, descripción, giro, dirección o ubicación,
  horarios, teléfono y contactos, redes sociales, catálogo, promociones,
  condiciones de atención y estado de disponibilidad. El negocio decide qué
  hace público.
- **4.3 Búsqueda y descubrimiento.** Negocios, productos, servicios, categorías,
  promociones y establecimientos por localidad, contemplando errores
  ortográficos comunes, nombres comerciales y categorías equivalentes.
- **4.4 Experiencia de compra y solicitud.** Cuando el giro y la configuración
  lo permitan: entrar al perfil, consultar catálogo, seleccionar productos o
  servicios, configurar cantidades/variantes/opciones, agregar a solicitud o
  carrito, revisar resumen, elegir método de pago disponible, enviar la
  solicitud y consultar su estado cuando haya seguimiento. El flujo se adapta
  al giro: no todos necesitan carrito; algunos necesitan citas, reservaciones,
  solicitudes de servicio o consultas.
- **4.5 Registro de clientes.** Opcional, para historial, favoritos,
  seguimiento, promociones personalizadas, lealtad, puntos o recompensas cuando
  estén habilitados. La experiencia pública no depende del registro.

## 5. Experiencia privada: administración empresarial

Cada negocio tiene un espacio privado e independiente; el propietario configura
su empresa, administra usuarios, activa módulos y controla operaciones.

- **5.1 Panel principal.** Dashboard con ventas del día y del periodo, número de
  operaciones, ingresos registrados, productos o servicios más vendidos,
  existencias bajas, actividad de empleados, estado de caja, operaciones
  pendientes, citas o reservaciones próximas, alertas e indicadores, adaptados
  al giro y módulos habilitados. No confundir ingresos con utilidad: distinguir
  ventas, costos, gastos, cobros, saldos y rentabilidad.
- **5.2 Configuración de la empresa.** Información comercial, identidad visual,
  giro y subcategoría, sucursales, dirección, horarios, días de operación,
  moneda, zona horaria, impuestos y configuración fiscal, preferencias
  operativas, canales de atención, métodos de pago aceptados y catálogo de
  módulos disponibles y activados. Independiente por empresa y, cuando
  corresponda, por sucursal.

## 6. Núcleo empresarial compartido

Capacidades reutilizables entre giros:

- **6.1 Empresas y sucursales.** Registro, propietario, configuración, múltiples
  sucursales, personal por sucursal, configuraciones generales y particulares,
  estado de operación, historial de cambios.
- **6.2 Usuarios y personal.** Invitación de empleados, registro, asignación de
  sucursales, activación/desactivación, perfiles operativos, permisos
  individuales, historial de actividad, control de acceso.
- **6.3 Clientes.** Registro, contacto, historial de operaciones, preferencias,
  segmentación, frecuencia de compra, observaciones, fidelización. Separación
  entre clientes públicos de la plataforma y clientes privados de cada negocio.
- **6.4 Catálogos.** Productos, servicios y categorías con campos configurables:
  nombre, descripción, imagen, categoría, precio, costo, variantes,
  presentaciones, unidades, disponibilidad, estado, código interno y código de
  barras cuando corresponda.
- **6.5 Ventas y operaciones.** Capacidad transversal para operaciones
  comerciales de distintos tipos, sin obligar a todos los giros al mismo flujo.
- **6.6 Inventario.** Existencias, entradas, salidas, ajustes, transferencias
  entre sucursales, unidades, stock mínimo, alertas, historial de movimientos,
  costos, proveedores. Activable según el giro.
- **6.7 Caja y movimientos de dinero.** Apertura, cierre, entradas, salidas,
  retiros, cortes, diferencias, responsable, historial, relación con ventas y
  cobros.
- **6.8 Proveedores y compras.** Directorio, contacto, productos suministrados,
  compras, recepción de mercancía, costos, historial, saldos y obligaciones.
- **6.9 Reportes y analítica.** Ventas, productos y servicios, categorías,
  clientes, inventarios, compras, gastos, caja, desempeño de empleados,
  rentabilidad, comparaciones por periodo y exportación. Datos reales,
  distinguiendo información registrada de cálculos estimados.

## 7. Módulos especializados por giro

Comparten el núcleo, con procesos y reglas propias. No una interfaz genérica
que obligue a todos a trabajar igual.

- **7.1 Gastronomía y restaurantes.** Menú digital, productos y categorías,
  ingredientes, recetas, costeo de recetas, modificadores y complementos,
  tamaños y presentaciones, pedidos, comandas, cocina, mesas, consumo en
  establecimiento, pedidos para llevar, disponibilidad, promociones, clientes
  frecuentes, fidelización.
- **7.2 Comercio y tiendas.** Catálogo, variantes de talla/color/presentación,
  códigos de barras, punto de venta, inventario, compras, proveedores,
  devoluciones, existencias, reportes de ventas, gestión de precios.
- **7.3 Servicios profesionales y personales.** Catálogo de servicios, agenda,
  citas, calendarios, disponibilidad, asignación de profesionales, clientes,
  historial de servicios, seguimiento, cobros registrados.
- **7.4 Salud, belleza y bienestar.** Servicios, agenda, citas, profesionales,
  disponibilidad, clientes, historial de atención, recordatorios, control
  administrativo. La información clínica o de salud es especialmente protegida:
  no incorporar expediente clínico sin diseño específico de privacidad,
  seguridad, consentimiento y cumplimiento normativo.
- **7.5 Alojamiento y hospedaje.** Habitaciones, tipos, tarifas, disponibilidad,
  reservaciones, huéspedes, check-in, check-out, ocupación, historial,
  servicios adicionales.
- **7.6 Entretenimiento y eventos.** Eventos, sesiones, horarios, capacidad,
  reservaciones, entradas, control de acceso, clientes, promociones, historial.
- **7.7 Otros giros futuros.** Talleres, ferreterías, papelerías, ropa,
  estéticas, barberías, consultorios, gimnasios, escuelas, servicios técnicos,
  renta, viajes, distribuidoras, agropecuarios y otros, incorporables mediante
  módulos, configuraciones, catálogos y flujos especializados sin reconstruir
  la plataforma.

## 8. Motor transversal de operaciones

Arquitectura común para venta, pedido, cita, reservación, solicitud de servicio,
compra, entrega o atención, sin confundirlos en una única tabla o flujo rígido.
Cada tipo tiene su información y reglas, compartiendo principios: identificación,
empresa, sucursal, cliente cuando corresponda, responsable, fecha, contenido,
estado, historial, método de pago cuando corresponda y referencias relacionadas.

Los estados representan el ciclo de vida real (pendiente, confirmada, en
proceso, lista, completada, rechazada, cancelada, según el giro). El estado
operativo se separa del financiero: una operación completada no necesariamente
está cobrada. Toda transición se valida y conserva historial.

## 9. Métodos de pago y control de cobros

**La plataforma no incorpora pasarela ni procesa pagos electrónicos.** Cada
negocio registra y gestiona los métodos que acepta. Métodos iniciales:
**efectivo, tarjeta y transferencia bancaria.**

- El cliente elige entre los métodos habilitados por el negocio. Se registra
  método elegido, importe, estado del cobro, fecha, referencia cuando
  corresponda, usuario que registró o verificó y observaciones.
- Efectivo: cobro directo en el establecimiento o según condiciones del
  negocio. Tarjeta: terminal externa, sin integración de procesamiento.
  Transferencia: directa a la cuenta del negocio; el negocio verifica y
  confirma.
- Estados del pago registrado: pendiente, recibido, verificado, rechazado o
  reembolsado, según las reglas aplicables.
- **Nunca almacenar datos completos de tarjetas, CVV, contraseñas bancarias ni
  credenciales financieras. No simular transacciones bancarias ni marcar un
  pago como recibido solo por seleccionar un método.**
- Integraciones con proveedores externos son futuras, fuera del alcance inicial.

## 10. Modelo de planes, paquetes y módulos

Comercialización flexible; no todos los negocios necesitan lo mismo.

- **10.1 Paquetes iniciales.** Planes por tamaño y necesidades (inicial, negocio,
  avanzado, profesional/empresarial como ejemplos), con nombres, precios y
  límites configurables desde la administración global.
- **10.2 Módulos adicionales.** Contratables o activables según necesidad:
  inventario, punto de venta, clientes, personal, reportes avanzados, pedidos,
  reservaciones, agenda, fidelización, sucursales adicionales, etc.
- **10.3 Motor de suscripciones y habilitación.** Distinguir módulos existentes,
  disponibles para contratar, incluidos en el plan, contratados, activados y
  permitidos para el usuario. Controlar plan vigente, estado de suscripción,
  inicio, vencimiento, límites, módulos habilitados, cambios de plan,
  suspensiones y renovaciones. Sin depender de pasarela para operar
  comercialmente: cobros de suscripción por registro administrativo, sin simular
  pagos automáticos.

## 11. Arquitectura multiempresa y multisucursal

Múltiples empresas en una misma infraestructura, cada una con entorno lógico
independiente. Una persona puede crear una empresa, ser propietaria, trabajar en
varias, tener roles distintos en cada una y cambiar de empresa o sucursal según
sus permisos. Cada empresa tiene sus usuarios, sucursales, clientes, productos,
servicios, inventarios, ventas, operaciones, configuraciones y reportes.

El aislamiento se aplica desde la base de datos y el backend, no solo desde la
interfaz, evitando filtraciones entre empresas incluso con errores de frontend.

## 12. Arquitectura de roles y permisos

Autorización flexible **RBAC + ABAC**: permisos por roles/perfiles más reglas por
atributos, contexto, empresa, sucursal, recurso y operación.

- Jerarquía base: **Owner** (propietario), **Admin** (administrador), **Staff**
  (personal operativo). Otros perfiles operativos no se confunden con jerarquía.
- Owner: autoridad integral (configuración, usuarios, permisos, módulos,
  operaciones, reportes, seguridad, sucursales).
- Admin: administra lo autorizado por el propietario; no cambia la propiedad ni
  eleva su propia autoridad.
- Staff: solo las funciones necesarias para su trabajo.
- Perfiles combinables y permisos individuales: uno o varios perfiles por
  empleado, concesiones o restricciones específicas del propietario, sin que
  los perfiles cambien la jerarquía. **Las restricciones explícitas prevalecen**
  sobre permisos de perfiles. **Nadie se asigna privilegios a sí mismo.** La
  delegación respeta los límites del propietario. Toda modificación de permisos
  queda auditada.

## 13. Seguridad y protección de información

Seguridad desde el inicio, no al final.

- **13.1 Autenticación.** Registro seguro, inicio y cierre de sesión,
  recuperación de contraseña, verificación de identidad cuando corresponda,
  gestión de sesiones, revocación de accesos, protección contra intentos
  automatizados.
- **13.2 Autorización.** Denegación por defecto, mínimo privilegio, validación en
  backend, aislamiento por empresa, control por sucursal, validación de cada
  operación sensible, protección contra elevación de privilegios.
- **13.3 Protección de datos.** No exponer información privada, proteger datos
  personales, evitar consultas que accedan a columnas sensibles sin autorización,
  cifrar lo sensible cuando corresponda, proteger secretos y credenciales,
  ningún secreto privado en el frontend, políticas de conservación y eliminación.
- **13.4 Auditoría.** Inicios de sesión, cambios de permisos, alta/baja de
  empleados, modificaciones de productos y precios, cancelaciones, ajustes de
  inventario, movimientos de caja, cambios de configuración y operaciones
  administrativas, identificando actor, empresa, recurso, fecha, resultado y
  motivo cuando corresponda.
- **13.5 Seguridad de la administración global.** Administrador de plataforma
  separado de los administradores de cada empresa, sin acceso indiscriminado a
  datos empresariales. El soporte que requiera información privada necesita
  controles, justificación, trazabilidad y privilegios limitados.

## 14. Administración global del SaaS

Panel central para el propietario y operadores autorizados de la plataforma:
empresas, usuarios globales, planes, módulos, activación/desactivación,
suscripciones, límites, estadísticas generales, supervisión de actividad,
soporte, incidencias, configuración global, sectores y categorías, control de
versiones y funcionalidades. Administrar la plataforma sin convertirse
automáticamente en propietario de los negocios registrados.

## 15. Experiencia de usuario y diseño

Dos experiencias diferenciadas —cliente y administración del negocio— que pueden
compartir identidad visual y autenticación, con navegación y objetivos distintos.

- Diseño moderno, limpio, intuitivo, profesional, accesible, responsive, para
  móviles, tablets y computadoras.
- Menús sencillos, acciones frecuentes visibles, formularios cortos, lenguaje
  comprensible, indicadores visuales, confirmación de acciones importantes,
  errores claros, ayudas contextuales, navegación consistente.
- Prioridad: teléfonos Android, tablets, escritorio y pantallas variadas; equipos
  modestos y conexiones variables.
- Español mexicano, moneda y fechas locales, zona horaria configurable,
  formularios fáciles, interfaces que no dependan de grandes volúmenes de datos,
  optimización de imágenes y recursos.

## 16. Ecosistema comercial municipal

Diferenciador: los negocios de una localidad forman un ecosistema comercial
digital; un municipio puede tener un espacio donde descubrir negocios y
servicios: directorio local, catálogo de productos y servicios, búsqueda por
localidad, promociones, negocios destacados, información comercial,
descubrimiento de emprendimientos y canales de atención de cada negocio.

Cada negocio conserva identidad, precios, clientes privados, operaciones,
empleados, reglas y datos; la participación pública es voluntaria. Crecimiento
territorial: municipio, comunidades, agencias, municipios cercanos, regiones,
estados y otras zonas de México, sin depender de convenios gubernamentales. El
municipio organiza la experiencia pública; no obtiene acceso a datos privados.

## 17. Integraciones futuras

Preparar la arquitectura sin reconstruirla: WhatsApp Business, correo, SMS,
notificaciones push, impresoras térmicas, lectores de códigos de barras,
terminales externas, pasarelas de pago, facturación CFDI, sistemas contables,
Excel, mapas, marketplaces, sistemas de terceros, inteligencia de negocios e
inteligencia artificial.

**No implementar integraciones ficticias.** Si una integración no está
disponible, diseñar contrato, adaptador y puntos de conexión, dejando explícito
qué requiere credenciales o servicios externos. Contemplar APIs versionadas,
webhooks, autenticación, autorización, validación, idempotencia, reintentos
controlados, registro de errores, protección de credenciales y desconexión
segura.

## 18. Arquitectura técnica conceptual

Monolito modular inicial con responsabilidades separadas; no microservicios por
moda ni complejidad innecesaria.

- **Presentación:** interfaz pública, panel empresarial, panel global,
  formularios, navegación, visualización, experiencia responsive.
- **Aplicación:** casos de uso, orquestación, validaciones, comandos, consultas,
  coordinación de módulos.
- **Dominio:** entidades, reglas de negocio, estados, transiciones, políticas,
  modelos sectoriales, contratos entre módulos.
- **Infraestructura:** base de datos, persistencia, autenticación, archivos,
  notificaciones, integraciones, servicios externos.
- **Módulos independientes:** responsabilidad, modelo de datos, reglas,
  servicios, permisos, configuración, interfaces de comunicación, pruebas y
  documentación propios. Sin depender de acceder directamente a tablas internas
  de otros módulos; comunicación por contratos y servicios definidos.

## 19. Modelo de datos y relaciones

Modelo escalable y normalizado. Entidades conceptuales mínimas: usuarios,
empresas, sucursales, membresías, roles, perfiles, permisos, planes,
suscripciones, módulos, habilitaciones, clientes, productos, servicios,
categorías, variantes, inventarios, movimientos, proveedores, compras, ventas,
operaciones, pedidos, citas, reservaciones, pagos registrados, movimientos de
caja, promociones, fidelización, notificaciones, auditoría e integraciones.

Sin crear todas las tablas con estructuras genéricas indiscriminadas; cada
entidad representa su responsabilidad. Definir relaciones, cardinalidades,
restricciones, índices, unicidad, integridad referencial, campos de auditoría,
estrategias de eliminación y políticas de aislamiento multiempresa. Evitar
duplicaciones y permitir agregar sectores y módulos sin romper los existentes.

## 20. Disponibilidad y continuidad operativa

Distinguir empresa activa/suspendida, negocio abierto/cerrado, operación
disponible/no disponible temporalmente, producto o servicio
disponible/agotado y sucursal disponible. Horarios y excepciones por negocio;
reglas según tipo de operación, horario, sucursal, canal y configuración.
Cerrar temporalmente no cancela automáticamente operaciones confirmadas.
Prepararse para interrupciones de conectividad con recuperación y sincronización
controladas. **No prometer offline completo hasta diseñarlo, implementarlo y
probarlo.**

## 21. Calidad, pruebas y confiabilidad

Pruebas unitarias, de integración, de autorización, multiempresa, de aislamiento
de datos, de transiciones de estados, de concurrencia, de rendimiento, de
experiencia de usuario y de recuperación ante errores. Pruebas negativas: un
usuario no puede acceder a información de otra empresa ni operar sin
autorización. Respaldo, recuperación y monitoreo.

## 22. Escalabilidad y evolución

Crecer en empresas, usuarios, sucursales, operaciones, sectores, módulos,
municipios, integraciones y volumen, con decisiones técnicas justificadas y sin
complejidad anticipada. Sin dependencias rígidas entre sectores; un giro nuevo
no debe exigir modificar indiscriminadamente el núcleo.

## 23. Modelo de negocio y propuesta de valor

Valor para propietarios (control, administración, menos errores, información
para decidir, digitalización progresiva, herramientas adaptadas), para clientes
(descubrir negocios, productos y servicios, consultar información, realizar
solicitudes, conocer promociones, interactuar con negocios locales) y para la
plataforma (ingresos por planes y módulos, nuevos negocios, expansión sectorial
y territorial, integraciones y servicios adicionales). Tecnología empresarial
accesible, útil y adaptable a micro y pequeñas empresas.

## 24. Principios no negociables

1. No limitar la plataforma a restaurantes.
2. No construir un sistema independiente para cada giro.
3. No mezclar los datos privados de diferentes empresas.
4. No depender de un solo municipio.
5. No hacer obligatoria una cuenta para explorar el ecosistema público.
6. No obligar a todos los negocios a contratar todos los módulos.
7. No confundir roles, perfiles y permisos.
8. No confiar exclusivamente en el frontend para proteger información.
9. No implementar pasarelas de pago en el alcance inicial.
10. No almacenar datos bancarios o de tarjetas.
11. No simular integraciones que no funcionan.
12. No desarrollar funciones sin reglas de negocio definidas.
13. No crear módulos excesivamente acoplados.
14. No sacrificar simplicidad de uso por complejidad visual.
15. No construir una arquitectura que impida incorporar nuevos sectores.
16. No confundir ventas, cobros, ingresos y utilidades.
17. No permitir que la administración global tenga acceso indiscriminado a
    información privada.
18. No sacrificar seguridad, integridad o trazabilidad por acelerar el
    desarrollo.

## 25. Resultado que debe representar el producto

Una persona administra su negocio desde un solo lugar, sea cafetería, tienda,
estética, taller, consultorio, hotel, entretenimiento u otro emprendimiento.
Una persona de la localidad entra y descubre los negocios del ecosistema,
consulta lo que ofrecen y se relaciona con ellos. Cada empresa con su espacio,
datos, usuarios, reglas y módulos necesarios, sobre infraestructura común con
experiencia adaptable a cada giro: sencilla para un pequeño emprendimiento y
sólida para evolucionar a cientos o miles de negocios.

No es solo un punto de venta, un directorio o un sistema administrativo: es un
ecosistema digital empresarial multisectorial para impulsar la administración,
digitalización, operación y conexión comercial de los negocios locales.
