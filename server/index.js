import { createApp } from './app.js'
const port = Number(process.env.PORT || 4317)
const host = process.env.HOST || '127.0.0.1'
const dev = process.argv.includes('--dev')
const vite = dev
  ? await import('vite').then((v) => v.createServer({ server: { middlewareMode: true, hmr: false } }))
  : null
const server = createApp({ vite })
server.listen(port, host, () => console.log('Railcraft • http://' + host + ':' + port))
function close() {
  server.close()
  vite?.close()
}
process.once('SIGTERM', close)
process.once('SIGINT', close)
