import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

/** Generated data the game loads; it lives on the server, not in git. */
const DATA = /^\/(tiles|dict|talk|life|trains|sounds|voice|data|index)\//

/**
 * In `bun run dev`, data files that aren't in public/ come from the live
 * site, so the game runs without downloading anything first. Files built
 * or pulled into public/ (`bun run data:pull`) win. NAKANAKA_DATA_URL picks
 * another site; set it to "off" to use only local files.
 */
function serverData(): Plugin {
  const site = (process.env.NAKANAKA_DATA_URL || process.env.JAPANGO_DATA_URL || 'https://nakanaka.app').replace(/\/$/, '')
  return {
    name: 'nakanaka-server-data',
    apply: 'serve',
    configureServer(server) {
      if (site === 'off') return
      server.middlewares.use(async (req, res, next) => {
        const path = (req.url ?? '').split('?')[0]
        if (!DATA.test(path) || path.includes('..') || existsSync(resolve(server.config.publicDir, `.${decodeURIComponent(path)}`))) return next()
        try {
          const up = await fetch(`${site}${req.url}`)
          res.statusCode = up.status
          for (const h of ['content-type', 'cache-control', 'etag']) {
            const v = up.headers.get(h)
            if (v) res.setHeader(h, v)
          }
          res.end(Buffer.from(await up.arrayBuffer()))
        } catch (e) {
          server.config.logger.warn(`Couldn't get ${path} from ${site}: ${e}`)
          next()
        }
      })
    },
  }
}

/**
 * In `bun run dev`, tells the character playground (/characters/) when a
 * model in public/characters/ changes, e.g. re-exported from Blender, so it
 * reloads it without a page refresh.
 */
function characterReload(): Plugin {
  return {
    name: 'nakanaka-character-reload',
    apply: 'serve',
    configureServer(server) {
      const dir = resolve(server.config.publicDir, 'characters')
      server.watcher.add(dir)
      const changed = (file: string) => {
        if (file.startsWith(dir) && /\.(glb|gltf)$/i.test(file)) server.ws.send({ type: 'custom', event: 'characters:changed', data: { file: file.slice(dir.length + 1), at: Date.now() } })
      }
      server.watcher.on('change', changed)
      server.watcher.on('add', changed)
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), serverData(), characterReload()],
  // JAPANGO_API=http://localhost:8787 sends /api/* to a local `wrangler dev`
  // (the IC card, the gate...), so `bun run dev` can use the real API.
  server: process.env.JAPANGO_API ? { proxy: { '/api': { target: process.env.JAPANGO_API, changeOrigin: true } } } : undefined,
  build: {
    rollupOptions: {
      // The landing page at /, the game at /play/, the UI kit playground at
      // /playground/, art-direction samples at /looks/, and the modeled
      // people at /characters/.
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        play: resolve(import.meta.dirname, 'play/index.html'),
        playground: resolve(import.meta.dirname, 'playground/index.html'),
        looks: resolve(import.meta.dirname, 'looks/index.html'),
        characters: resolve(import.meta.dirname, 'characters/index.html'),
      },
    },
  },
})
