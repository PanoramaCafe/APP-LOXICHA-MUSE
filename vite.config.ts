import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
// Rendimiento móvil: código dividido por ruta/módulo (lazyScreen) y
// librerías en archivos propios con huella, para que una publicación
// nueva no obligue a volver a descargar React/Supabase en datos móviles.
// La publicación sube TODO dist/ (ver docs/PUBLICACION_Y_RENDIMIENTO.md).
export default defineConfig({
  plugins: [react()],
  base: process.env.VITE_BASE_PATH || '/',
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: 'react',
              test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/,
            },
            {
              name: 'supabase',
              test: /node_modules[\\/]@supabase[\\/]/,
            },
            {
              name: 'router',
              test: /node_modules[\\/]react-router/,
            },
          ],
        },
      },
    },
  },
})
