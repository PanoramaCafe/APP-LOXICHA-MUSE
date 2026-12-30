import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import {
  computeBuildVersion, renderServiceWorker,
} from './scripts/sw-version.mjs'

// https://vite.dev/config/
// Rendimiento móvil: código dividido por ruta/módulo (lazyScreen) y
// librerías en archivos propios con huella, para que una publicación
// nueva no obligue a volver a descargar React/Supabase en datos móviles.
// La publicación sube TODO dist/ (ver docs/PUBLICACION_Y_RENDIMIENTO.md).

/**
 * Actualización que sí llega (30-dic-2026): genera dist/sw.js con una
 * versión única automática derivada del contenido de la publicación.
 * Antes public/sw.js salía idéntico entre publicaciones (CACHE_VERSION
 * manual sin subir) y el teléfono nunca detectaba la versión nueva.
 * También precarga la conexión a Supabase (preconnect) para ahorrar
 * DNS+TLS antes de la primera consulta en datos móviles.
 */
function serviceWorkerVersionPlugin(): Plugin {
  let outDir = 'dist'
  let root = process.cwd()
  return {
    name: 'app-restaurante-sw-version',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir
      root = config.root
    },
    transformIndexHtml(html) {
      const supabaseUrl = process.env.VITE_SUPABASE_URL
      if (!supabaseUrl) return html
      let origin: string
      try {
        origin = new URL(supabaseUrl).origin
      } catch {
        return html
      }
      if (!origin.startsWith('https://')) return html
      const tags = `<link rel="preconnect" href="${origin}" crossorigin />\n    `
        + `<link rel="dns-prefetch" href="${origin}" />\n    `
      return html.replace('<meta name="viewport"', `${tags}<meta name="viewport"`)
    },
    closeBundle() {
      const distDir = join(root, outDir)
      const files: { name: string; content: Buffer }[] = []
      const walk = (dir: string) => {
        for (const entry of readdirSync(dir, { withFileTypes: true })) {
          const full = join(dir, entry.name)
          if (entry.isDirectory()) {
            walk(full)
          } else {
            const name = relative(distDir, full).split('\\').join('/')
            // sw.js es el resultado (no su propia entrada) y 404.html es
            // copia de index.html que se hace después de compilar.
            if (name === 'sw.js' || name === '404.html') continue
            files.push({ name, content: readFileSync(full) })
          }
        }
      }
      walk(distDir)
      const template = readFileSync(join(root, 'public', 'sw.js'), 'utf8')
      files.push({ name: 'public/sw.js (plantilla)', content: Buffer.from(template) })
      const version = computeBuildVersion(files)
      writeFileSync(
        join(distDir, 'sw.js'),
        renderServiceWorker(template, version),
      )
      console.log(`[sw] dist/sw.js generado con versión ${version} `
        + `(${files.length} archivos en la huella)`)
    },
  }
}

export default defineConfig({
  plugins: [react(), serviceWorkerVersionPlugin()],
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
