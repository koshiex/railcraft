// The public manifest key keeps the ID constant for unpacked installations.
export const extensionId = 'aicackfiolkodcaiopohcpbfhkidkoel'
export const chronicleURL =
  'https://act.hoyolab.com/app/community-game-records-sea/rpg/index.html?bbs_auth_required=true&bbs_presentation_style=fullscreen&gid=6&v=101#/hsr'
export const panelName = 'railcraft-hsr-1:'
export const waitForPanel = 3 * 60 * 1000

export function isChronicle(value) {
  if (typeof value !== 'string') return false
  const page = value.split(/[?#]/, 1)[0]
  const base = 'https://act.hoyolab.com/app/community-game-records-sea/'
  if (page === base + 'rpg/index.html' || page === base + 'rpg/') return true
  if (page !== base + 'index.html' && page !== base) return false
  const url = new URL(value)
  const game = url.searchParams.getAll('gid')
  return game.length === 1 && game[0] === '6' && (!url.hash || /^#\/hsr(?:$|[/?])/.test(url.hash))
}

export function appOrigin(sender) {
  if (!sender?.url || sender.id || sender.frameId !== 0 || sender.tab?.id == null) return null
  try {
    const { origin, protocol, hostname, pathname, username, password } = new URL(sender.url)
    if (
      protocol !== 'http:' ||
      !['127.0.0.1', 'localhost'].includes(hostname) ||
      username ||
      password ||
      !['/', '/index.html'].includes(pathname) ||
      sender.origin !== origin
    )
      return null
    return origin
  } catch {
    return null
  }
}

export function playerCode(name) {
  if (typeof name !== 'string' || !name.startsWith(panelName)) return null
  const code = name.slice(panelName.length)
  return /^\d{6}$/.test(code) ? code : null
}
