import { isChronicle } from './protocol.js'

const { devtools, tabs } = globalThis.chrome
let added = false
async function attach() {
  if (added) return
  const tab = await tabs.get(devtools.inspectedWindow.tabId).catch(() => null)
  if (added || !isChronicle(tab?.url)) return
  added = true
  devtools.panels.create('Railcraft', '', 'panel.html')
}
devtools.network.onNavigated.addListener(attach)
void attach()
