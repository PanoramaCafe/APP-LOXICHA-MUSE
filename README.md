# APP RESTAURANTE

Plataforma SaaS empresarial multisectorial para micro y pequeñas empresas de
México. Validación inicial: San Agustín Loxicha, Oaxaca, con Panorama Café
como primer establecimiento. Gastronomía es el primer sector; el núcleo es
compartido (módulos activables por establecimiento, multi-tenant).

Stack: React 19, Vite, TypeScript, React Router, Supabase (PostgreSQL, Auth,
RLS). Monolito modular; ver `docs/ARQUITECTURA.md`.

## Arranque

```bash
npm install
npm run dev
```

- **Sin credenciales de Supabase**: la app arranca en **modo demo local
  explícito**. Abre `/demo` para probar los módulos (dashboard, productos,
  inventario, POS, pedidos/cocina, clientes, lealtad, proveedores, caja,
  reportes, personal/permisos, planes, configuración) con datos de
  demostración etiquetados que se guardan en el navegador y se pueden borrar.
  Nada de esto se sincroniza con Supabase todavía.
- **Con Supabase**: copia `.env.example` a `.env.local`, completa
  `VITE_SUPABASE_URL` y `VITE_SUPABASE_ANON_KEY`, y entra por
  `/panel/<slug-de-tu-negocio>` con tu cuenta. Nunca subas `.env.local` a Git
  ni uses la clave `service_role` en el frontend.

## Verificación

```bash
npm test        # pruebas unitarias (vitest)
npm run lint    # ESLint
npm run build   # TypeScript + build de producción
```

## Estado y continuidad

Lee en orden: `PROJECT_CONTEXT.md`, `CURRENT_STATUS.md`, `NEXT_TASK.md`,
`CHANGELOG.md`, `SECURITY_STATUS.md`. Las migraciones Supabase 001–010 están
aplicadas remotamente pero su SQL aún no está en Git; ver
`supabase/migrations/README.md` para el plan de reconciliación. Los documentos
rectores DA-001…DT-001 no están en este repositorio todavía (pendiente de
incorporar).

## Giros y alta de negocios (proceso manual)

El proceso oficial para configurar un negocio según su giro, dar de
alta establecimientos y agregar giros nuevos sin afectar funcionalidad,
operación ni arquitectura está en `docs/PROCESO_MANUAL_GIROS.md`. El
detalle técnico del perfil por giro está en `docs/PERFIL_POR_GIRO.md`.
