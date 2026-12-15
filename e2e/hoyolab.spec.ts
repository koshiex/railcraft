import { expect, test, type Page } from '@playwright/test'
import { unzipSync } from 'fflate'
import { readFileSync } from 'node:fs'
import { card, records } from '../test-support/hoyolab.js'
import { chronicleURL } from '../shared/hoyolab/protocol.js'
import { hoyoSnapshot } from '../shared/hoyolab/snapshot.js'

const btn = (p: Page, name: string) => p.getByRole('button', { name, exact: true })
const file = (p: Page, obj: unknown) =>
  p.getByLabel('Файл JSON').setInputFiles({
    name: 'characters.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(obj)),
  })
async function open(p: Page) {
  await p.goto('/')
  await expect(p.getByTestId('total')).toBeVisible()
  await btn(p, 'Импорт').click()
}

test('the installable Chrome panel is packaged with the site and links only to the official record', async ({
  page,
  request,
}) => {
  const response = await request.get('/railcraft-hoyolab.zip')
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toContain('application/zip')
  expect(response.headers()['cache-control']).toContain('no-cache')
  const contents = unzipSync(await response.body())
  const names = [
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
  expect(Object.keys(contents).sort()).toEqual(names)
  for (const name of names)
    expect(Buffer.compare(Buffer.from(contents[name]), readFileSync('shared/hoyolab/' + name))).toBe(0)
  expect((await request.get('/other.zip')).status()).toBe(404)
  await open(page)
  await btn(page, 'HoYoLAB Герои и надетые предметы').click()
  await expect(page.getByRole('link', { name: 'Открыть HoYoLAB' })).toHaveAttribute('href', chronicleURL)
  const download = page.waitForEvent('download')
  await page.getByRole('link', { name: 'Скачать расширение' }).click()
  const blob = await download
  expect(blob.suggestedFilename()).toEqual('railcraft-hoyolab.zip')
  expect(Buffer.compare(await response.body(), readFileSync(await blob.path()))).toBe(0)
})

test('HoYoLAB on mobile previews first, downloads a clean snapshot and actually simulates only the chosen hero', async ({
  page,
}) => {
  await page.setViewportSize({ width: 350, height: 840 })
  await open(page)
  const requests: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST') requests.push(r.postData() ?? '')
  })
  const cards = [1102, 1101, 1106, 1217, 1407, 1204, 1001, 1511].map((id) => card(id))
  const raw = records(...cards)
  await file(page, raw)
  await expect(page.getByRole('heading', { name: 'Герои из HoYoLAB' })).toBeVisible()
  await expect(page.getByText('Готовы к расчёту · 8 из 8')).toBeVisible()
  expect(requests).toEqual([])
  const save = page.waitForEvent('download')
  await btn(page, 'Скачать копию JSON').click()
  expect(JSON.parse(readFileSync(await (await save).path(), 'utf8'))).toEqual(hoyoSnapshot(raw))
  await page.getByLabel('Найти героя в списке').fill('Seele')
  await expect(btn(page, 'В отряд · Броня')).toHaveCount(0)
  await btn(page, 'В отряд · Зеле').click()
  await page.getByLabel('Скорость на реликвиях').selectOption('high')
  await expect(page.locator('dialog')).toBeVisible()
  expect(await page.locator('dialog').evaluate((x) => x.scrollWidth - x.clientWidth)).toBeLessThan(2)
  const response = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await btn(page, 'Собрать отряд').click()
  const answer = await response
  expect(answer.ok()).toBe(true)
  const { profile } = answer.request().postDataJSON()
  expect(profile.team).toHaveLength(1)
  expect(profile.team[0].charId).toEqual('1102')
  expect(profile.team[0].relics.items).toHaveLength(6)
  expect(profile.team[0].relics.items[0].subStats.spd).toEqual(4.9)
  expect((await answer.json()).total).toBeGreaterThan(0)
  await expect(btn(page, 'Настроить Зеле В ночи')).toContainText('E0 S2')
  expect(requests.join()).not.toMatch(/avatar_list|test-private|985761234|hoyo_1001|servant_detail/)
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toMatch(
    /avatar_list|test-private|985761234|hoyo_1001/,
  )
})

test('clarify missing promotion and E5 levels, keep all corrections in a portable local copy, then update the team', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await open(page)
  const m = card()
  m.rank = 5
  m.level = 70
  m.equip.level = 70
  await file(page, records(m))
  await expect(page.getByText('Готовы к расчёту · 0 из 1')).toBeVisible()
  await page.getByText(/^Проверить карточки ·/).click()
  await page.getByLabel('Последнее возвышение · Зеле').check()
  await expect(btn(page, 'В отряд · Зеле')).toHaveCount(0)
  await page.getByLabel('Возвышение конуса · Зеле').selectOption({ label: '70/70' })
  await page.getByLabel('Уровни уже включают эйдолоны · Зеле').check()
  await expect(page.getByText('Готовы к расчёту · 1 из 1')).toBeVisible()
  expect(await page.locator('dialog').evaluate((x) => x.scrollWidth - x.clientWidth)).toBeLessThan(2)
  await btn(page, 'В отряд · Зеле').click()
  await page.getByLabel('Возвышение конуса · Зеле').selectOption('')
  await expect(btn(page, 'В отряд · Зеле')).toHaveCount(0)
  await page.getByLabel('Возвышение конуса · Зеле').selectOption({ label: '70/80' })
  await expect(btn(page, 'В отряд · Зеле')).toHaveAttribute('aria-pressed', 'false')
  const save = page.waitForEvent('download')
  await btn(page, 'Скачать копию JSON').click()
  const corrected = JSON.parse(readFileSync(await (await save).path(), 'utf8'))
  expect(corrected.avatar_list[0].adjustments).toEqual({ hero: 6, cone: 6, ranks: 1 })
  await file(page, corrected)
  await btn(page, 'В отряд · Зеле').click()
  const report = () => page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  const first = report()
  await btn(page, 'Собрать отряд').click()
  const r = await first
  expect(r.ok()).toBe(true)
  const hero = r.request().postDataJSON().profile.team[0]
  expect(hero.level).toBe(70)
  expect(hero.lightcone).toMatchObject({ ascension: 6, level: 70 })
  expect(hero.skillLevels).toMatchObject({ basic: 5, skill: 8, ult: 7, talent: 6 })
  await btn(page, 'Импорт').click()
  await file(page, records(card(1101), card()))
  await expect(page.getByText(/новых 1, изменилось 1, отсутствует 0/)).toBeVisible()
  await page.getByText('Обновить текущий отряд из HoYoLAB').click()
  const second = report()
  await btn(page, 'Обновить отряд и рассчитать').click()
  const rr = await second
  expect(rr.ok()).toBe(true)
  const updated = rr.request().postDataJSON().profile.team
  expect(updated).toHaveLength(1)
  expect(updated[0]).toMatchObject({
    charId: '1102',
    eidolon: 0,
    skillLevels: { basic: 6, skill: 10, ult: 9, talent: 8 },
    lightcone: { id: '23001', superimposition: 2 },
    policy: hero.policy,
  })
  expect(updated[0].level ?? 80).toBe(80)
})

test('use just eight equipped characters in two Hall teams. Extra roster records stay in the browser', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByTestId('total')).toBeVisible()
  await btn(page, 'Зал').click()
  await btn(page, 'Загрузить инвентарь').click()
  const ids = [1001, 1002, 1003, 8008, 1413, 1213, 1013, 1307]
  const list = [...ids, 1102].map((id) => card(id))
  await file(page, records(...list))
  await btn(page, 'Использовать в Зале').click()
  await expect(page.getByText('HoYoLAB · 9 героев', { exact: true })).toBeVisible()
  for (const half of [1, 2]) {
    await page.getByLabel('Отряд на узел ' + half, { exact: true }).selectOption('custom')
    for (let i = 1; i <= 4; i++) {
      await page
        .getByLabel('Герой ' + i + ' · узел ' + half, { exact: true })
        .selectOption(String(ids[4 * (half - 1) + i - 1]))
    }
  }
  const jobs: { profile: { team: { charId: string; relics: { items: { id: string }[] } }[] } }[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/api/clear')) jobs.push(req.postDataJSON())
  })
  await btn(page, 'Сравнить пары').click()
  await expect(page.getByTestId('pair-result')).toBeVisible()
  expect(jobs).toHaveLength(2)
  const team = jobs.flatMap((x) => x.profile.team)
  expect(team.map((m) => +m.charId).sort()).toEqual(ids.toSorted())
  expect(new Set(team.flatMap((m) => m.relics.items.map((x) => x.id))).size).toBe(48)
  expect(JSON.stringify(jobs)).not.toMatch(/hoyo_1102|avatar_list|test-private|985761234|servant_detail/)
})

test('safely inspect an incomplete build, then equip from HoYoLAB and forget the roster without losing the team', async ({
  page,
}) => {
  await open(page)
  const m = card()
  m.equip.level = 60
  await file(page, records(m, card(1101)))
  await btn(page, 'Открыть подбор').click()
  await expect(page.getByText('HoYoLAB · 12 реликвий')).toBeVisible()
  await page.getByText(/Экипировка героя из HoYoLAB/).click()
  await expect(btn(page, 'Надеть из HoYoLAB')).toBeDisabled()
  await btn(page, 'Заменить').click()
  await page.getByText(/^Проверить карточки ·/).click()
  await page.getByLabel('Возвышение конуса · Зеле').selectOption({ label: '60/70' })
  await btn(page, 'Открыть подбор').click()
  await page.getByText(/Экипировка героя из HoYoLAB/).click()
  const res = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await btn(page, 'Надеть из HoYoLAB').click()
  const req = await res
  expect(req.ok()).toBe(true)
  expect(req.request().postDataJSON().profile.team[0].lightcone).toMatchObject({
    ascension: 5,
    level: 60,
    id: '23001',
  })
  await btn(page, 'Импорт').click()
  await btn(page, 'Убрать список из вкладки').click()
  await expect(page.getByRole('heading', { name: 'Герои из HoYoLAB' })).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(btn(page, 'Настроить Зеле В ночи · 60/70 E0 S2')).toContainText('E0 S2')
  await btn(page, 'Подбор').click()
  await btn(page, 'Инвентарь').click()
  await expect(btn(page, 'Импортировать')).toBeVisible()
})

test('a summary or failed export cannot replace a working import or expose private error fields', async ({
  page,
}) => {
  await open(page)
  await file(page, records(card()))
  await btn(page, 'В отряд · Зеле').click()
  await btn(page, 'Собрать отряд').click()
  await btn(page, 'Импорт').click()
  await file(page, { retcode: -100, message: 'internal-response-test', data: { avatar_list: [] } })
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('HoYoLAB')
  await expect(page.locator('dialog')).not.toContainText('internal-response-test')
  await file(page, {
    data: { avatar_list: [{ id: 1102, level: 80, rank: 0, skills: [], ornaments: [], relics: [] }] },
  })
  await expect(page.getByText('Готовы к расчёту · 0 из 1')).toBeVisible()
  await expect(btn(page, 'Открыть подбор')).toBeDisabled()
  await expect(btn(page, 'Собрать отряд')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await btn(page, 'Импорт').click()
  await expect(page.getByText('Готовы к расчёту · 1 из 1')).toBeVisible()
  await expect(btn(page, 'В отряд · Зеле')).toBeVisible()
})

test('a four slot team stays visible across Russian and English search in a full size roster', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 765 })
  await open(page)
  const response = await page.request.get('/api/catalog')
  const { catalog } = await response.json()
  const ids = catalog.characters.map((c: { id: string }) => Number(c.id))
  expect(ids).toHaveLength(99)
  await file(page, records(...ids.map((id: number) => card(id))))
  await expect(page.getByText('Готовы к расчёту · 99 из 99')).toBeVisible()
  const search = page.getByLabel('Найти героя в списке')
  for (const [filter, hero] of [
    ['броня', 'Броня'],
    ['jing yuan', 'Цзин Юань'],
    ['1102', 'Зеле'],
    ['huohuo', 'Хохо'],
  ]) {
    await search.fill(filter)
    await btn(page, 'В отряд · ' + hero).click()
  }
  await search.fill('Pela')
  await expect(btn(page, 'В отряд · Пела')).toBeDisabled()
  const picker = page.getByRole('group', { name: 'Выбранные герои' })
  await expect(picker.getByRole('button')).toHaveCount(4)
  await expect(btn(page, 'Убрать из отряда · Цзин Юань')).toBeVisible()
  await btn(page, 'Убрать из отряда · Цзин Юань').click()
  await btn(page, 'В отряд · Пела').click()
  expect(await page.locator('dialog').evaluate((x) => x.scrollWidth - x.clientWidth)).toBeLessThan(2)
  const next = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await btn(page, 'Собрать отряд').click()
  const r = await next
  expect(r.ok()).toBe(true)
  expect(
    r
      .request()
      .postDataJSON()
      .profile.team.map((m: { charId: string }) => m.charId),
  ).toEqual(['1101', '1102', '1217', '1106'])
  expect(r.request().postData()).not.toContain('hoyo_1204')
})

test('review and resolve a missing EX only for a matching character in a large questionable roster', async ({
  page,
}) => {
  await open(page)
  const list = [1101, 1102, 1106, 1217, 1001, 1002, 1003, 1204].map((id) => ({ ...card(id), rank: 5 }))
  await file(page, records(...list))
  await page.getByText(/^Проверить карточки ·/).click()
  await page.getByLabel('Поиск по карточкам').fill('Jing Yuan')
  await expect(page.locator('.hoyo-review li')).toHaveCount(1)
  await expect(page.locator('.hoyo-review li')).toContainText('В ночи · 80/80 · S2')
  await expect(page.locator('.hoyo-review li')).toContainText('Базовые уровни · 6 / 10 / 9 / 8')
  await page.getByLabel('Судьбоносный Эйдолон · Цзин Юань').selectOption('1')
  await btn(page, 'В отряд · Цзин Юань').click()
  const next = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await btn(page, 'Собрать отряд').click()
  const r = await next
  expect(r.ok()).toBe(true)
  expect(r.request().postDataJSON().profile.team[0]).toMatchObject({
    charId: '1204',
    affinitive: true,
    eidolon: 5,
  })
})

// Stub just the Chrome messaging surface in an isolated web app. No external
// tab. The test exercises the real modal's consent, cancellation, file
// precedence and acknowledgement lifecycle in all browser engines.
test('only an active HoYoLAB invitation may update the preview', async ({ page }) => {
  await page.addInitScript(() => {
    const demo = {
      ports: [] as Array<{ code: string; deliver: (v: unknown) => void }>,
      acks: [] as string[],
      closed: 0,
    }
    Object.defineProperty(window, 'testPanel', { value: demo })
    const host = (window as Window & { chrome?: object }).chrome ?? {}
    if (!('chrome' in window)) Object.defineProperty(window, 'chrome', { value: host })
    Object.defineProperty(host, 'runtime', {
      value: {
        connect(_id: string, { name }: { name: string }) {
          const code = name.slice(-6)
          let callback: (m: unknown) => void
          demo.ports.push({
            code,
            deliver(snapshot) {
              callback({ type: 'preview', code, snapshot })
            },
          })
          return {
            onMessage: {
              addListener(fn: (m: unknown) => void) {
                callback = fn
                queueMicrotask(() => callback({ type: 'ready', code }))
              },
            },
            onDisconnect: { addListener() {} },
            postMessage({ type }: { type: string }) {
              demo.acks.push(type)
            },
            disconnect() {
              demo.closed++
            },
          }
        },
      },
    })
  })
  type BrowserPanel = {
    testPanel: {
      ports: Array<{ code: string; deliver: (v: unknown) => void }>
      acks: string[]
      closed: number
    }
  }
  const status = () =>
    page.evaluate(() => {
      const { ports, closed, acks } = (window as unknown as BrowserPanel).testPanel
      return { code: ports.at(-1)?.code, count: ports.length, closed, acks }
    })
  const deliver = (slot: number, id: number) =>
    page.evaluate(
      ({ slot, snapshot }) => {
        const demo = (window as unknown as BrowserPanel).testPanel
        demo.ports[slot].deliver(snapshot)
      },
      { slot, snapshot: hoyoSnapshot(records(card(id))) },
    )
  await open(page)
  await btn(page, 'HoYoLAB Герои и надетые предметы').click()
  const connect = async () => {
    await btn(page, 'Подключить вкладку').click()
    await expect(page.getByText('Панель подключена', { exact: true })).toBeVisible()
    await expect(page.locator('.hoyo-wait strong')).toHaveText((await status()).code!)
  }
  expect((await status()).count).toBe(0)
  await connect()
  await btn(page, 'Отменить подключение').click()
  await deliver(0, 1001)
  await expect(page.getByText('Герои из HoYoLAB')).toHaveCount(0)
  await connect()
  await file(page, records(card(1102)))
  await deliver(1, 1101)
  await expect(btn(page, 'В отряд · Зеле')).toBeVisible()
  await expect(btn(page, 'В отряд · Броня')).toHaveCount(0)
  expect(await status()).toMatchObject({ count: 2, closed: 2, acks: [] })
  await btn(page, 'HoYoLAB').click()
  await connect()
  await deliver(2, 1101)
  await expect(btn(page, 'В отряд · Броня')).toBeVisible()
  await expect(btn(page, 'В отряд · Зеле')).toHaveCount(0)
  expect(await status()).toMatchObject({ count: 3, closed: 3, acks: ['accepted'] })
  await page.keyboard.press('Escape')
  await btn(page, 'Импорт').click()
  await btn(page, 'HoYoLAB Герои и надетые предметы').click()
  await connect()
  await page.keyboard.press('Escape')
  await deliver(3, 1002)
  expect(await status()).toMatchObject({ count: 4, closed: 4, acks: ['accepted'] })
  await expect(page.locator('dialog')).toHaveCount(0)
})
