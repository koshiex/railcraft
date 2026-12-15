import { extensionId, panelName, waitForPanel } from '../shared/hoyolab/protocol.js'

type Port = {
  onMessage: {
    addListener: (fn: (value: { type?: string; code?: string; snapshot?: unknown }) => void) => void
  }
  onDisconnect: { addListener: (fn: () => void) => void }
  disconnect: () => void
  postMessage: (value: { type: 'accepted' | 'rejected' }) => void
}
type Runtime = {
  connect: (id: string, params: { name: string }) => Port
  lastError?: unknown
}
export type Invitation = { code: string; ready: boolean }
type Handlers = {
  progress: (state: Invitation) => void
  accept: (snapshot: unknown) => void
  error: (message: string) => void
}
const notInstalled =
  'Не удалось найти панель. Установите расширение в Chrome и перезагрузите Railcraft или выберите файл JSON.'

// The website can offer a one-time destination but cannot trigger a read.
// No page-wide message listener. The code is a visible tab label, not a login.
export function openPanelConnection(
  signal: AbortSignal,
  actions: Handlers,
  runtime = (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime,
) {
  if (signal.aborted) return
  if (!runtime?.connect) {
    actions.error(notInstalled)
    return
  }
  const number = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000
  const code = String(number).padStart(6, '0')
  let port: Port | undefined
  let finished = false
  let retry: ReturnType<typeof setTimeout>
  const expires = setTimeout(() => {
    close()
    actions.error(
      'Время подключения истекло. Откройте панель Railcraft в хронике и подключите вкладку заново.',
    )
  }, waitForPanel)
  function close() {
    if (finished) return
    finished = true
    clearTimeout(expires)
    clearTimeout(retry)
    signal.removeEventListener('abort', close)
    port?.disconnect()
    port = undefined
  }
  function connect() {
    if (finished || !runtime) return
    let client: Port
    try {
      client = runtime.connect(extensionId, { name: panelName + code })
    } catch {
      close()
      actions.error(notInstalled)
      return
    }
    port = client
    let ready = false
    function lost() {
      if (finished || port !== client) return
      port = undefined
      clearTimeout(retry)
      actions.progress({ code, ready: false })
      retry = setTimeout(connect, 1400)
    }
    // A DevTools panel can be opened after the player starts connecting.
    // Reconnect to the extension only. Never poll the external website.
    retry = setTimeout(() => {
      if (port !== client || finished) return
      lost()
      client.disconnect()
    }, 3500)
    client.onDisconnect.addListener(() => {
      void runtime?.lastError
      lost()
    })
    client.onMessage.addListener((m) => {
      if (finished || port !== client || m?.code !== code) return
      if (m.type === 'ready') {
        ready = true
        clearTimeout(retry)
        actions.progress({ code, ready: true })
        return
      }
      if (!ready || m.type !== 'preview') return
      let accepted = false
      try {
        actions.accept(m.snapshot)
        accepted = true
      } catch {
        actions.error('Проверьте формат и версию данных HoYoLAB. Предпросмотр недоступен.')
      }
      try {
        client.postMessage({ type: accepted ? 'accepted' : 'rejected' })
      } catch {
        // The sender may close its tab while the app validates a preview.
        // Delivery is complete on this end. Do not retry or apply it twice.
      } finally {
        close()
      }
    })
  }
  signal.addEventListener('abort', close, { once: true })
  actions.progress({ code, ready: false })
  connect()
}
