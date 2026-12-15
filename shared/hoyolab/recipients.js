import { appOrigin, playerCode, waitForPanel } from './protocol.js'

// One Port corresponds to a single, visible invitation in the import dialog.
// Nothing supplied by the web page can ask this panel to reload or send data.
export function recipients(changed, done) {
  const pending = new Set()
  let sending
  function drop(entry) {
    if (!pending.delete(entry)) return
    const { port, receive, closed, timeout } = entry
    clearTimeout(timeout)
    port.onDisconnect.removeListener(closed)
    port.onMessage.removeListener(receive)
    port.disconnect()
  }
  function clear() {
    sending = undefined
    for (const e of pending) drop(e)
    changed()
  }
  function finish(ok) {
    clear()
    done(ok)
  }
  function connect(port) {
    const code = playerCode(port.name),
      origin = appOrigin(port.sender)
    if (!origin || !code || sending || pending.size >= 5) return port.disconnect()
    const entry = { port, code, origin }
    function closed() {
      if (sending === entry) return finish(false)
      drop(entry)
      changed()
    }
    function receive(msg) {
      if (sending === entry && (msg?.type === 'accepted' || msg?.type === 'rejected'))
        finish(msg.type === 'accepted')
    }
    Object.assign(entry, { closed, receive, timeout: setTimeout(closed, waitForPanel) })
    pending.add(entry)
    port.onDisconnect.addListener(closed)
    port.onMessage.addListener(receive)
    try {
      port.postMessage({ type: 'ready', code })
    } catch {
      return closed()
    }
    changed()
  }
  function send(entry, snapshot) {
    if (!snapshot || sending || !pending.has(entry)) return
    sending = entry
    clearTimeout(entry.timeout)
    entry.timeout = setTimeout(() => finish(false), 10000)
    try {
      entry.port.postMessage({ type: 'preview', code: entry.code, snapshot })
    } catch {
      return finish(false)
    }
    changed()
  }
  return { connect, send, clear, tabs: () => [...pending], busy: () => !!sending }
}
