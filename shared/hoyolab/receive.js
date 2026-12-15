import { HoyoOverview, hoyoSnapshot } from './snapshot.js'

// These are exact names of the game record resource displayed in the tab.
// The extension makes no API requests and does not read the request headers,
// query parameters, browser storage or unrelated response bodies.
const roster = new Set([
  'https://sg-act-public-api.hoyolab.com/event/game_record/hkrpg/api/avatar/info',
  'https://sg-public-api.hoyolab.com/event/game_record/hkrpg/api/avatar/info',
  'https://bbs-api-os.hoyolab.com/game_record/hkrpg/api/avatar/info',
])
const limit = 20 * 1024 * 1024
function decode(content, encoding) {
  if (typeof content !== 'string' || content.length > limit * (encoding === 'base64' ? 4 / 3 : 1)) return null
  if (encoding === 'base64') {
    const bytes = Uint8Array.from(atob(content), (x) => x.charCodeAt(0))
    content = new TextDecoder().decode(bytes)
  } else if (encoding) return null
  return JSON.parse(content.replace(/^\uFEFF/, ''))
}

// Activated from the panel only for a Battle Chronicle tab. One refresh,
// one result. No inspection of the previous log, including on retry.
export function receiveCards(devtools, update, notify) {
  const events = devtools.network.onRequestFinished
  let done = false
  let summary = false
  const timer = setTimeout(
    () =>
      finish({
        error: summary
          ? 'В сводке нет характеристик. Откройте подробные карточки своего аккаунта и повторите загрузку.'
          : 'Данные не поступили. Откройте своих персонажей в хронике и повторите загрузку.',
      }),
    90000,
  )
  function stop() {
    if (done) return
    done = true
    clearTimeout(timer)
    events.removeListener(completed)
  }
  function finish(result) {
    if (done) return
    stop()
    update(result)
  }
  function waitForDetails() {
    if (!summary)
      notify?.('Получена только сводка. Откройте «Мои персонажи» в своей хронике. Ждём подробные карточки.')
    summary = true
  }
  function completed(entry) {
    if (
      done ||
      !['GET', 'POST'].includes(entry.request?.method) ||
      typeof entry.request.url !== 'string' ||
      !roster.has(entry.request.url.split(/[?#]/, 1)[0])
    )
      return
    try {
      entry.getContent((text, encoding) => {
        if (done) return
        let data
        try {
          data = decode(text, encoding)
        } catch {
          return finish({
            error: 'Не удалось прочитать карточки. Проверьте, что открыта ваша Боевая хроника.',
          })
        }
        let snapshot
        try {
          snapshot = hoyoSnapshot({
            retcode: data?.retcode,
            avatar_list: data?.data?.avatar_list ?? data?.avatar_list,
          })
        } catch (error) {
          if (error instanceof HoyoOverview) return waitForDetails()
          return finish({
            error: 'Нет данных персонажей. Проверьте вход, выбранный аккаунт и сервер в HoYoLAB.',
          })
        }
        // A preloaded overview can arrive before the detailed list. Do
        // not combine responses from different character or server views.
        const pieces = snapshot.avatar_list.flatMap((row) => [...row.relics, ...row.ornaments])
        const detailed = pieces.length
          ? pieces.some((r) => r.main_property && r.properties.length)
          : snapshot.avatar_list.some((row) => row.skills.length > 0)
        if (!detailed) return waitForDetails()
        finish({ snapshot })
      })
    } catch {
      finish({ error: 'Браузер не передал данные карточек. Повторите загрузку.' })
    }
  }
  events.addListener(completed)
  try {
    devtools.inspectedWindow.reload()
  } catch {
    finish({ error: 'Страница хроники недоступна. Откройте её заново.' })
  }
  return stop
}
