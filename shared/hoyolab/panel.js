import { isChronicle } from './protocol.js'
import { receiveCards } from './receive.js'
import { recipients } from './recipients.js'

const { devtools, tabs, runtime } = globalThis.chrome
const byId = (id) => document.getElementById(id)
const tabId = devtools.inspectedWindow.tabId
let snapshot
let cancel
let active = false
let revision = 0
const clients = recipients(render, (accepted) => {
  if (accepted) {
    snapshot = undefined
    status('Данные переданы. Вернитесь в Railcraft и проверьте состав.')
  } else status('Вкладка не подтвердила приём. Откройте импорт заново или скачайте JSON.', true)
  render()
})
function status(text, bad = false) {
  const node = byId('status')
  node.classList.toggle('bad', bad)
  node.textContent = text
}

function render() {
  const busy = clients.busy()
  byId('read').disabled = !active || busy
  byId('read').hidden = !!cancel
  byId('stop').hidden = !cancel
  byId('local').hidden = !snapshot || busy
  byId('result').hidden = !snapshot
  byId('read').textContent = snapshot ? 'Обновить персонажей' : 'Загрузить персонажей'
  const rows = snapshot?.avatar_list ?? []
  const pieces = rows.flatMap((c) => [...c.relics, ...c.ornaments])
  byId('heroes').textContent = String(rows.length)
  byId('gear').textContent = String(pieces.length)
  byId('cones').textContent = String(rows.filter((c) => c.equip).length)
  byId('detail').textContent =
    'Railcraft проверит карточки перед применением. При смене аккаунта или сервера обновите список.'
  const links = byId('links')
  links.replaceChildren()
  for (const client of clients.tabs()) {
    const row = document.createElement('div')
    row.className = 'target'
    const title = document.createElement('div')
    const label = document.createElement('small')
    label.textContent = client.origin
    const code = document.createElement('b')
    code.textContent = client.code
    title.append(label, code)
    const button = document.createElement('button')
    button.textContent = busy ? 'Отправка…' : 'Передать в Railcraft'
    button.disabled = !snapshot || busy || !active
    button.addEventListener('click', () => clients.send(client, snapshot))
    row.append(title, button)
    links.append(row)
  }
}

async function atChronicle() {
  const tab = await tabs.get(tabId).catch(() => null)
  return isChronicle(tab?.url)
}
function reset() {
  ++revision
  cancel?.()
  cancel = undefined
  snapshot = undefined
}
function leave() {
  active = false
  reset()
  clients.clear()
  status('Для загрузки откройте Боевую хронику Honkai: Star Rail в этой вкладке.', true)
  render()
}
function enter() {
  active = true
  if (!snapshot && !cancel) status('')
  render()
}
devtools.network.onNavigated.addListener((url) => {
  if (!isChronicle(url)) leave()
  else if (!active) enter()
})
runtime.onConnectExternal.addListener((port) => {
  if (!active) port.disconnect()
  else clients.connect(port)
})
window.addEventListener('pagehide', leave)
byId('read').addEventListener('click', async () => {
  if (!active || clients.busy() || cancel) return
  reset()
  const current = revision
  const ok = await atChronicle()
  if (current !== revision) return
  if (!ok) return leave()
  status('Обновляем хронику. Если список пуст, откройте «Мои персонажи».')
  cancel = receiveCards(
    devtools,
    async (result) => {
      const valid = await atChronicle()
      if (current !== revision) return
      if (!valid) return leave()
      cancel = undefined
      snapshot = result.snapshot
      status(result.error ?? 'Список получен. Выберите способ передачи.', !!result.error)
      render()
    },
    status,
  )
  render()
})
for (const id of ['stop', 'clear'])
  byId(id).addEventListener('click', () => {
    reset()
    status(id === 'stop' ? 'Загрузка отменена.' : 'Данные очищены.')
    render()
  })
byId('download').addEventListener('click', () => {
  if (!snapshot) return
  const blob = new Blob([JSON.stringify(snapshot)], { type: 'application/json' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = 'railcraft-hoyolab.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
})
void atChronicle().then((ok) => (ok ? enter() : leave()))
