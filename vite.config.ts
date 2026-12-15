import { readFileSync } from 'node:fs'
import { zipSync } from 'fflate'
import { defineConfig } from 'vite'

const extension = 'railcraft-hoyolab.zip'
// Only reviewed browser files are shipped. Keep incidental local files out.
function panelArchive() {
  const files = [
    'devtools.html',
    'devtools.js',
    'manifest.json',
    'panel.css',
    'panel.html',
    'panel.js',
    'protocol.js',
    'receive.js',
    'recipients.js',
    'snapshot.js',
  ]
  const entries = files.map((name) => [
    name,
    readFileSync(new URL('./shared/hoyolab/' + name, import.meta.url)),
  ])
  return zipSync(Object.fromEntries(entries), { level: 9, mtime: new Date(2020, 0, 1, 12) })
}

export default defineConfig({
  plugins: [
    {
      name: 'railcraft-hoyolab',
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: extension, source: panelArchive() })
      },
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          if (req.method !== 'GET' || req.url?.split('?')[0] !== '/' + extension) return next()
          res.writeHead(200, { 'Content-Type': 'application/zip', 'Cache-Control': 'no-cache' })
          res.end(panelArchive())
        })
      },
    },
  ],
  build: {
    assetsInlineLimit: 0,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom/client'],
          enemies: ['./shared/enemy-skills.json'],
          schema: ['zod'],
        },
      },
    },
  },
})
