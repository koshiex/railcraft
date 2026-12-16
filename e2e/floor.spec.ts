import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { avatar, output } from '../test-support/showcase.js'
import { pickMembers, pickPreset } from './floor-pick'

async function floor(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('total')).toBeVisible()
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  const field = (name: string) => page.getByRole('combobox', { name, exact: true })
  await b('Этаж').click()
  await expect(page.getByRole('heading', { name: 'Два отряда на этаж' })).toBeVisible()
  return { b, field }
}
test('Two squads, directed assignment, winner replay and return to ranking on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 790 })
  const { b, field } = await floor(page)
  const count = page.getByTestId('floor-plan')
  await expect(count).toContainText('598')
  await expect(count).toContainText('56')
  await field('Этаж').selectOption('6')
  await pickPreset(page, 1, 'preset5')
  await pickPreset(page, 2, 'preset21')
  await expect(b('Сравнить пары')).toBeDisabled()
  await expect(count).toContainText('общий герой')
  await pickPreset(page, 2, 'preset22')
  await expect(count).toContainText('Пар · 1')
  await b('Сравнить пары').click()
  const winner = page.getByTestId('pair-result')
  await expect(winner).toContainText('Циклов потрачено')
  await expect(winner).toContainText('Радость')
  await expect(winner).toContainText('Арчер')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const file = page.waitForEvent('download')
  await b('Скачать узел 1').click()
  const downloaded = await file
  const p = JSON.parse(readFileSync(await downloaded.path(), 'utf8'))
  expect(p.enemy.nextWave.foes.length).toBeGreaterThan(0)
  expect(p.team[0].charId).toBe('1506')
  const req = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await b('Открыть узел 1').click()
  const res = await req
  expect(res.request().postDataJSON().profile).toEqual(p)
  const data = await res.json()
  await expect(page.getByTestId('wave-switch')).toBeVisible()
  await b('Этаж').click()
  await expect(winner).toContainText('Радость')
  await expect(page.getByTestId('pair-av-1')).toContainText(
    data.reachedAt.toLocaleString('ru-RU', { maximumFractionDigits: 2 }),
  )
  await b('Изменить').click()
  await b('Поменять местами').click()
  await expect(page.getByRole('button', { name: /^Отряд на узел 1 ·/ })).toHaveAttribute(
    'data-current',
    'preset22',
  )
  await expect(winner).toHaveCount(0)
})

test('Floor on a file uses eight equipped builds, does not expose the full inventory to the server', async ({
  page,
}) => {
  const { b } = await floor(page)
  const ids = [1001, 1002, 1003, 8008, 1413, 1213, 1013, 1307]
  const sample = output(...ids.map((x) => avatar(x)))
  await b('Загрузить инвентарь').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'all.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(sample)),
  })
  await b('Использовать в Зале').click()
  await expect(page.getByText('Из файла · 8 героев', { exact: true })).toBeVisible()
  for (const half of [1, 2]) await pickMembers(page, half, ids.slice(4 * (half - 1), 4 * half))
  const jobs: unknown[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/api/clear')) jobs.push(req.postDataJSON())
  })
  await b('Сравнить пары').click()
  await expect(page.getByTestId('pair-result')).toBeVisible()
  expect(jobs).toHaveLength(2)
  const summaries = jobs.map(
    (x) => x as { profile: { team: { charId: string; relics: { items: { id: string }[] } }[] } },
  )
  const team = summaries.flatMap((x) => x.profile.team)
  expect(team.map((m) => +m.charId).sort()).toEqual(ids.toSorted())
  expect(new Set(team.flatMap((m) => m.relics.items.map((item) => item.id))).size).toBe(48)
  expect(JSON.stringify(jobs)).not.toContain('avatarDetailList')
})
test('Floor screen supports cancellation and a fresh ranking on a different stage', async ({ page }) => {
  const { b, field } = await floor(page)
  await page.route('**/api/clear', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 350))
    try {
      await route.continue()
    } catch {
      /* aborted */
    }
  })
  await b('Сравнить пары').click()
  await b('Остановить').click()
  await expect(b('Сравнить пары')).toBeEnabled()
  await page.unroute('**/api/clear')
  await field('Этаж').selectOption('1')
  await pickPreset(page, 1, 'preset5')
  await field('Лимит интервалов').selectOption('1')
  await b('Сравнить пары').click()
  await expect(page.getByTestId('pair-result')).toBeVisible()
  const list = page.getByRole('group', { name: 'Рейтинг пар' })
  await list.getByRole('button', { name: /^2 · / }).click()
  await expect(page.getByTestId('pair-result')).toContainText('Пара №2')
  await b('Показать ещё').click()
  await expect(list.getByRole('button', { name: /^11 · / })).toBeVisible()
})

test('Lethal enemy attack demotes a faster pair on mobile and the player can change the order without new jobs', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 790 })
  const { b } = await floor(page)
  let jobs = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/clear')) jobs++
  })
  await pickPreset(page, 2, 'preset5')
  await b('Сравнить пары').click()
  const winner = page.getByTestId('pair-result')
  const risk = page.getByTestId('pair-risk')
  const check = page.getByRole('switch', { name: /Сначала пары, где все выжили|Безопасные выше/ })
  await expect(winner).toBeVisible({ timeout: 60000 })
  await expect(winner).toContainText('Оба узла без нехватки HP · 0 из')
  await expect(check).toBeChecked()
  await expect(risk).toHaveCount(0)
  const calculated = jobs
  expect(calculated).toBeGreaterThan(5)
  await check.uncheck()
  await expect(risk).toContainText('1 HP')
  await expect(winner).toContainText('Условное время')
  // The rebel's second turn lands at 1.25 × 10000 / 174.24 AV.
  // The gryphon has summoned archers but they cannot fire yet.
  await expect(winner).toContainText('Не хватило HP · Арчер · 71,74 AV')
  await expect(winner).not.toContainText('Цели по времени')
  await expect(winner.getByRole('group', { name: 'Рейтинг пар' }).getByRole('button').first()).toContainText(
    'Не хватило HP',
  )
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await check.check()
  await expect(risk).toHaveCount(0)
  await check.uncheck()
  expect(jobs).toBe(calculated)
  await b('Открыть узел 1').click()
  await expect(page.getByTestId('lethal')).toContainText('Арчер · 71,74 AV')
  await expect(page.getByTestId('lethal')).toContainText('1 HP')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('Nikador on a phone shows the ten recipients, accepts manual hits and can be switched off without changing summons', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 812 })
  const { b } = await floor(page)
  const script = page.getByLabel('Удары Никадора', { exact: true })
  await expect(script).toBeChecked()
  await pickPreset(page, 1, 'preset5')
  await pickPreset(page, 2, 'preset22')
  await b('Сравнить пары').click()
  const right = page.getByTestId('pair-av-2')
  await expect(right).toBeVisible()
  const sent = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await b('Открыть узел 2').click()
  const data = await (await sent).json()
  const volley = data.timeline.find((e: { nikador?: number }) => e.nikador === 14)
  expect(volley.targeting.path).toHaveLength(10)
  expect(volley.wave).toEqual(2)
  await b('Журнал').click()
  const detail = page
    .locator('details')
    .filter({ has: page.locator('summary.event').filter({ hasText: 'Приказ на испепеление дня и ночи' }) })
    .first()
  await detail.locator('summary.event').first().click()
  await expect(detail).toContainText('Шанс первого попадания')
  const path = await detail.getByTestId('bounce-path').innerText()
  expect(path.split('→')).toHaveLength(10)
  await expect(detail).toContainText('Попаданий ·')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await b('Параметры боя').click()
  await b('Волна 2').click()
  const toggle = page.getByLabel('Удары Никадора по отряду')
  await expect(toggle).toBeChecked()
  await expect(page.getByLabel('Сила атаки Никадора')).toHaveValue('625.5117')
  const target = page.getByLabel('Кого атакует')
  await expect(target.locator('option:checked')).toHaveText('По сценарию Никадора')
  await target.selectOption('first')
  await expect(page.getByText(/Ваши параметры заменяют удары Никадора/)).toBeVisible()
  await target.selectOption('off')
  await toggle.uncheck()
  await expect(target.locator('option:checked')).toHaveText('Без атак')
  await expect(page.getByLabel('Призыв копий', { exact: true })).toBeChecked()
  await b('Готово').click()
  await b('Этаж').click()
  await b('Изменить').click()
  await script.uncheck()
  await expect(right).toHaveCount(0)
  await b('Сравнить пары').click()
  // This switch affects Nikador alone. Incoming attacks on wave one remain.
  // The six strikes of wave one return 500 ATK to Archer.
  await expect(right).toContainText('466,81')
  const updated = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await b('Открыть узел 2').click()
  const changed = await (await updated).json()
  expect(changed.reachedAt).toBeCloseTo(466.81030153164926, 5)
  expect(
    changed.timeline.some((e: { devour?: { kind: string; beneficiary?: string; reward?: number }[] }) =>
      e.devour?.some((d) => d.kind === 'release' && d.beneficiary === '1015' && d.reward === 500),
    ),
  ).toBe(true)
  expect(changed.timeline.some((e: { incoming?: unknown; wave: number }) => e.incoming && e.wave === 1)).toBe(
    true,
  )
  expect(changed.timeline.some((e: { nikador?: number }) => e.nikador != null)).toBe(false)
})

test('Floor series on mobile matches each seed, replays a flagged attack and resets on edits', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 812 })
  const { b, field } = await floor(page)
  await pickPreset(page, 1, 'preset5')
  await pickPreset(page, 2, 'preset22')
  const seeds: number[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/trials')) seeds.push(r.postDataJSON().seed)
  })
  await b('Сравнить пары').click()
  await expect(page.getByTestId('pair-result')).toBeVisible({ timeout: 45000 })
  await page.getByText('Проверка стабильности', { exact: true }).click()
  const seed = page.getByLabel('Начальное число для узла 1')
  await seed.fill('4294967295')
  await b('Проверить пары').click()
  await expect(seed).toBeFocused()
  expect(seeds).toEqual([])
  await seed.fill('73101')
  await field('Попыток на узел').selectOption('8')
  const rightRes = page.waitForResponse(
    (r) => r.url().endsWith('/api/trials') && r.request().postDataJSON().seed === 73102,
  )
  await b('Проверить пары').click()
  const report = await (await rightRes).json()
  expect(report.lethal.length).toBeGreaterThan(0)
  const summary = page.getByTestId('pair-sample')
  await expect(summary).toContainText('из 8')
  expect(seeds.sort()).toEqual([73101, 73102])
  const n = report.lethal[0] + 1
  const sent = page.waitForResponse((r) => r.url().endsWith('/api/attempt'))
  await b('Узел 2 · бой №' + n).click()
  const replay = await sent
  const { profile, index } = replay.request().postDataJSON()
  const fight = await replay.json()
  expect(index).toBe(n - 1)
  expect(fight.total).toBe(report.totals[n - 1])
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('1 HP')
  await expect(dialog).toContainText('73102')
  await expect(dialog).toContainText('Хронология')
  const html = dialog.getByLabel('Скачать попытку HTML')
  const json = dialog.getByRole('button', { name: /JSON/ })
  await expect(html).toBeVisible()
  await expect(json).toBeVisible()
  const title = await dialog.getByRole('heading', { level: 2 }).boundingBox()
  const warning = await dialog.getByRole('alert').filter({ hasText: '1 HP' }).boundingBox()
  expect(warning!.x).toBeGreaterThanOrEqual(title!.x)
  expect((await html.boundingBox())!.y).toBe((await json.boundingBox())!.y)
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const file = page.waitForEvent('download')
  await json.click()
  const downloaded = await file
  expect(downloaded.suggestedFilename()).toBe('railcraft-attempt-' + n + '.json')
  expect(JSON.parse(readFileSync(await downloaded.path(), 'utf8'))).toEqual({ profile, report: fight })
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await expect(seed).toBeHidden()
  await page.getByText('Проверка стабильности', { exact: true }).click()
  await seed.fill('1')
  await expect(summary).toHaveCount(0)
  expect(seeds).toHaveLength(2)
})
test('Floor series cancellation discards both lanes and reranking makes no new requests', async ({
  page,
}) => {
  const { b, field } = await floor(page)
  await field('Этаж').selectOption('6')
  await pickPreset(page, 1, 'preset5')
  await b('Сравнить пары').click()
  await expect(page.getByTestId('pair-result')).toBeVisible({ timeout: 45000 })
  await page.getByText('Проверка стабильности', { exact: true }).click()
  await field('Попыток на узел').selectOption('8')
  let release: () => void = () => {}
  const pending = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/api/trials', async (route) => {
    await pending
    await route.abort().catch(() => {})
  })
  const started = page.waitForRequest((r) => r.url().endsWith('/api/trials'))
  await b('Проверить пары').click()
  await started
  await b('Остановить серии').click()
  release()
  await page.unroute('**/api/trials')
  await expect(page.getByTestId('pair-sample')).toHaveCount(0)
  let jobs = 0
  page.on('request', (r) => {
    if (r.url().endsWith('/api/trials')) jobs++
  })
  await b('Проверить пары').click()
  const check = page.getByLabel('Сначала по результатам серии')
  await expect(check).toBeChecked({ timeout: 45000 })
  const num = jobs
  expect(num).toBeGreaterThan(2)
  const list = page.getByRole('group', { name: 'Рейтинг пар' })
  await expect(list.getByRole('button').first()).toContainText('из 8')
  await check.uncheck()
  await list.getByRole('button').nth(1).click()
  await expect(page.getByTestId('pair-sample')).toContainText('из 8')
  await check.check()
  expect(jobs).toBe(num)
  await b('Изменить').click()
  await b('Поменять местами').click()
  await expect(page.getByTestId('pair-result')).toHaveCount(0)
})
