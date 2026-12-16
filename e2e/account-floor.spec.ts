import { test, expect, type Page } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { AxeBuilder } from '@axe-core/playwright'
import { scanner } from './account-file'
import { card, records } from '../test-support/hoyolab.js'
import type { Profile } from '../web/domain'

function account() {
  const f = scanner(true)
  const rope = f.relics.find((x) => x._uid === 'spare')!
  f.relics.push({ ...rope, _uid: 'second-spare' })
  f.light_cones.find((t) => t.location === '1102')!.location = ''
  return f
}
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
async function upload(page: Page, data: unknown) {
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'local.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(data)),
  })
}
async function start(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('total')).toBeVisible()
  await button(page, 'Мои герои').click()
  await upload(page, account())
  await button(page, 'Подобрать два отряда').click({ timeout: 2500 })
  await expect(page.getByRole('heading', { name: 'Подбор по аккаунту' })).toBeVisible()
}
test('the inventory search uses both sides and real copies, discloses coverage and can replay a winning formation', async ({
  page,
  request,
}) => {
  const posts: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST') posts.push(r.postData() ?? '')
  })
  await start(page)
  const b = (s: string) => button(page, s)
  await expect(b('Подобрать отряды')).toBeInViewport({ ratio: 1, timeout: 1500 })
  await expect(page.getByTestId('composition-space')).toContainText('70')
  await b('Только надетое').click()
  await expect(b('Подобрать отряды')).toBeDisabled()
  await b('Со склада').click()
  await b('Инвентарь аккаунта').click()
  const stash = page.getByRole('dialog', { name: 'Инвентарь аккаунта' })
  await stash.getByRole('button', { name: 'Свободно', exact: true }).click()
  await expect(stash).toContainText('Заблокировано')
  await expect(stash).toContainText('В ночи')
  await page.keyboard.press('Escape')
  await b('Быстро').click()
  await page.getByLabel('Этаж', { exact: true }).selectOption('6')
  await page.getByText('Параметры боя', { exact: true }).click()
  await page.getByLabel('Лимит интервалов').selectOption('1')
  await page.getByLabel('Ширина поиска').selectOption('1')
  await b('Подобрать отряды').click()
  const results = page.getByTestId('pair-result')
  await expect(results).toBeVisible({ timeout: 45000 })
  await expect(page.getByTestId('account-coverage')).toContainText(/из 70/)
  await expect(page.getByTestId('account-sampled')).toContainText('4 из ')
  await expect(page.getByTestId('pair-sample')).toContainText('из 32')
  await expect(page.getByLabel('Сначала по результатам серии')).toBeChecked()
  await page.getByLabel('Сначала по результатам серии').uncheck()
  await page.getByLabel('Сначала по результатам серии').check()
  await expect(page.getByTestId('account-coverage')).toContainText('Частичный поиск')
  await expect(page.getByTestId('account-moves')).toContainText('Перестановки · 3')
  const parties = page.getByRole('group', { name: 'Составы и экипировка' })
  await expect(parties.getByRole('button')).toHaveCount(8, { timeout: 1200 })
  await page.setViewportSize({ width: 320, height: 740 })
  await expect(parties).toBeInViewport({ ratio: 1 })
  await parties.getByRole('button', { name: 'Зеле · экипировка' }).click()
  const member = results.locator('.account-member[open]')
  await expect(member.locator('summary')).toBeFocused()
  await expect(member).toContainText('В ночи')
  await page.setViewportSize({ width: 1320, height: 880 })
  const both: Profile[] = []
  for (const i of [1, 2]) {
    const saving = page.waitForEvent('download')
    await b('Скачать узел ' + i).click()
    const profile: Profile = JSON.parse(readFileSync(await (await saving).path(), 'utf8'))
    both.push(profile)
    const resp = await request.post('/api/clear', { data: { profile } })
    expect(resp.ok()).toBeTruthy()
    const summary = await resp.json()
    expect(profile.enemy.nextWave?.foes.length).toBeGreaterThan(0)
    expect(profile.enemy.attacks).toBe('auto')
    const side = page.getByTestId('pair-av-' + i)
    if (summary.reachedAt === null) await expect(side).toHaveText('Цель не достигнута')
    else
      await expect(side).toContainText(
        summary.reachedAt.toLocaleString('ru-RU', { maximumFractionDigits: 2 }),
      )
  }
  const team = both.flatMap((t) => t.team)
  expect(new Set(team.map((t) => t.charId)).size).toBe(8)
  const itemIds = new Set(
    team.flatMap((t) => (t.relics && 'items' in t.relics ? t.relics.items.map((x) => x.id) : [])),
  )
  expect(itemIds.size).toBe(48)
  expect([...itemIds].filter((k) => k.includes('spare')).length).toBe(2)
  expect([...itemIds].some((k) => k.includes('locked'))).toBe(false)
  expect(posts.length).toBeGreaterThan(1)
  for (const payload of posts) {
    expect(payload).not.toMatch(/private-account|metadata|light_cones|second-spare.*second-spare/)
    expect(JSON.parse(payload).profile.team.length).toBeLessThanOrEqual(4)
  }
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await b('Открыть узел 1').click()
  expect((await sent).postDataJSON().profile).toEqual(both[0])
  await b('Этаж').click()
  await expect(results).toBeVisible()
})
test('small screen pinning, audit and cancel, replacing input removes stale results', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 760 })
  await start(page)
  const b = (s: string) => button(page, s)
  await expect(b('Подобрать отряды')).toBeInViewport({ ratio: 1, timeout: 1500 })
  await b('Зеле · узел 1').click()
  await expect(b('Подобрать отряды')).toBeInViewport({ ratio: 1, timeout: 1500 })
  await b('Броня · узел 2').click()
  await expect(page.getByTestId('composition-space')).toContainText('20')
  await b('Зеле · исключить').click()
  await expect(b('Подобрать отряды')).toBeDisabled()
  await b('Сбросить выбор').click()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(scan.violations.map((v) => [v.id, v.nodes[0].target])).toEqual([])
  await b('Подобрать отряды').click()
  await b('Остановить').click()
  await expect(b('Подобрать отряды')).toBeEnabled()
  await expect(page.getByTestId('pair-result')).toHaveCount(0)
  await b('Загрузить инвентарь').click()
  await upload(page, records(card()))
  await b('Использовать в Зале').click()
  await expect(b('Подобрать отряды')).toBeDisabled()
  await expect(page.getByTestId('account-stock')).toContainText('HoYoLAB')
  await expect(page.getByTestId('account-stock')).toContainText('Нужны 8 разных героев')
  await b('Готовые и ручные').click()
  await expect(b('Сравнить пары')).toBeVisible()
})

async function pinned(page: Page) {
  await start(page)
  for (const [index, name] of [
    'Зеле',
    'Броня',
    'Пела',
    'Хохо',
    'Светлячок',
    'Жуань Мэй',
    'Келус · Гармония',
    'Галлахер',
  ].entries())
    await button(page, name + ' · узел ' + (index < 4 ? 1 : 2)).click({ timeout: 2000 })
  await expect(page.getByTestId('composition-space')).toHaveText(/^1 пар/)
  await page.getByLabel('Этаж', { exact: true }).selectOption('1')
  await page.getByText('Параметры боя', { exact: true }).click()
  await page.getByLabel('Ширина поиска').selectOption('1')
}
test('a successful series replays the same attempt on both nodes', async ({ page }) => {
  await pinned(page)
  await button(page, 'Подобрать отряды').click()
  const summary = page.getByTestId('winning-replays')
  await expect(summary).toBeVisible({ timeout: 25000 })
  const number = Number((await summary.textContent())!.match(/№(\d+)/)![1])
  for (const half of [1, 2]) {
    const attempt = page.waitForRequest((r) => r.url().endsWith('/api/attempt'))
    await button(page, 'Успешный бой · узел ' + half).click()
    const body = (await attempt).postDataJSON()
    expect(body.index).toBe(number - 1)
    expect(body.seed).toBe(73100 + half)
    await expect(page.getByRole('dialog', { name: 'Узел ' + half + ' · бой №' + number })).toBeVisible()
    await page.keyboard.press('Escape')
  }
})
test('a failed series still exposes the completed baseline and allows an explicit opt-out', async ({
  page,
  context,
}) => {
  let sent = 0
  await context.route('**/api/trials', (r) => {
    sent++
    return r.fulfill({ status: 503, json: { error: 'Проверка недоступна' } })
  })
  await pinned(page)
  await button(page, 'Подобрать отряды').click()
  const result = page.getByTestId('pair-result')
  await expect(result).toContainText('Показан одиночный расчёт', { timeout: 18000 })
  const before = sent
  expect(before).toBeGreaterThan(0)
  await button(page, 'Изменить').click()
  await page.getByLabel('Проверить лидеров в 32 боях').uncheck()
  await button(page, 'Подобрать отряды').click()
  await expect(result).toBeVisible()
  await expect(result).not.toContainText('Показан одиночный расчёт')
  expect(sent).toBe(before)
})

test('floor number survives mode switches and re-import; disabled attacks disable stability', async ({
  page,
}) => {
  await page.goto('/')
  await expect(page.getByTestId('total')).toBeVisible()
  const b = (s: string) => button(page, s)
  await b('Этаж').click()
  const floor = page.getByLabel('Этаж', { exact: true })
  await floor.selectOption('9')
  await b('По аккаунту').click()
  await b('Загрузить инвентарь').click()
  await upload(page, account())
  await b('Использовать в Зале').click()
  await expect(floor).toHaveValue('9', { timeout: 1500 })
  await page.getByText('Параметры боя', { exact: true }).click()
  await page.getByLabel('Атаки противников', { exact: true }).uncheck()
  await expect(page.getByLabel('Проверить лидеров в 32 боях')).toBeDisabled()
  await expect(page.getByLabel('Проверить лидеров в 32 боях')).not.toBeChecked()
  await floor.selectOption('4')
  await b('Готовые и ручные').click()
  await expect(floor).toHaveValue('4')
})

test('built-in demo uses all 70 splits of the eight builds and reproduces the verified winner', async ({
  page,
}) => {
  test.setTimeout(150000)
  const b = (s: string) => button(page, s)
  await page.goto('/')
  await expect(page.getByTestId('total')).toBeVisible()
  await b('Этаж').click()
  await b('По аккаунту').click()
  await b('Пример на 10-м этаже').click({ timeout: 2200 })
  await expect(page.getByLabel('Этаж', { exact: true })).toHaveValue('10')
  await expect(page.getByTestId('account-stock')).toContainText('Учебный аккаунт')
  await b('Подобрать отряды').click()
  await expect(page.getByTestId('account-coverage')).toContainText('70 из 70', { timeout: 125000 })
  await expect(page.getByTestId('account-sampled')).toContainText('115 из 175')
  await expect(page.getByTestId('account-coverage')).toContainText('по 6 расстановок')
  await expect(page.getByTestId('pair-sample')).toContainText(/30\s+из 32/)
  await expect(page.getByTestId('pair-sample')).toContainText('4,33')
  await expect(page.getByLabel('Итог пары')).toContainText('Оба отряда выживают')
  await expect(page.getByLabel('Итог пары')).toContainText('Осталось 27 циклов')
  await expect(page.getByLabel('Итог пары')).toContainText('Жуань Мэй, Келус · Гармония, Галлахер, Светлячок')
  await expect(page.getByTestId('account-moves')).toContainText('Перестановки не нужны')
  const ranking = page.getByRole('group', { name: 'Рейтинг пар' })
  await ranking.getByRole('button').nth(1).click()
  await expect(page.getByTestId('pair-result')).toBeFocused()
  await expect(page.getByRole('group', { name: 'Составы и экипировка' })).toBeInViewport()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await b('Изменить').click()
  await b('Закрыть пример').click()
  await expect(b('Пример на 10-м этаже')).toBeVisible()
  await expect(page.getByTestId('pair-result')).toHaveCount(0)
})

test('time-only manual repeats explicitly omit survival claims and return focus to the result', async ({
  page,
}) => {
  const b = (s: string) => button(page, s)
  await pinned(page)
  await page.getByLabel('Атаки противников', { exact: true }).uncheck()
  await b('Подобрать отряды').click()
  const result = page.getByTestId('pair-result')
  await expect(result).toBeVisible()
  await expect(page.getByTestId('pair-sample')).toHaveCount(0)
  await page.getByText('Проверка стабильности', { exact: true }).click()
  await page.getByLabel('Попыток на узел').selectOption('8')
  await b('Проверить пары').click()
  const sample = page.getByTestId('pair-sample')
  await expect(sample).toBeVisible()
  await expect(sample).toContainText('Без проверки выживания', { timeout: 1500 })
  await expect(sample).not.toContainText('без нехватки HP')
  await expect(sample).toBeInViewport()
  await expect(result).toBeFocused()
})

test('an extra series can target one selected pair without overwriting the ranking, the finalists, or all pairs', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 760 })
  await start(page)
  const b = (name: string) => button(page, name)
  await b('Быстро').click()
  await page.getByLabel('Этаж', { exact: true }).selectOption('6')
  await page.getByText('Параметры боя', { exact: true }).click()
  await page.getByLabel('Лимит интервалов').selectOption('1')
  await page.getByLabel('Ширина поиска').selectOption('1')
  await b('Подобрать отряды').click()
  const measured = page.getByTestId('account-sampled')
  await expect(measured).toContainText('4 из ', { timeout: 45000 })
  const ranking = page.getByRole('group', { name: 'Рейтинг пар' })
  const sample = page.getByTestId('pair-sample')
  await ranking.getByRole('button').nth(1).click()
  const names = await page
    .getByRole('group', { name: 'Составы и экипировка' })
    .getByRole('button')
    .allTextContents()
  const original = await sample.textContent()
  const settings = page.getByText('Проверка стабильности', { exact: true })
  await settings.click()
  await expect(b('Финалисты')).toHaveAttribute('aria-pressed', 'true', { timeout: 1200 })
  const lines = await b('Финалисты').evaluate((button) => {
    const range = document.createRange()
    range.selectNodeContents(button)
    return range.getClientRects().length
  })
  expect(lines).toBe(1)
  await page.getByLabel('Попыток на узел').selectOption('8')
  await page.getByLabel('Начальное число для узла 1').fill('910')
  await b('Эта пара').click()
  await expect(page.getByTestId('series-size')).toContainText('2 × 8 = 16')
  const posted: number[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/trials')) posted.push(r.postDataJSON().seed)
  })
  await b('Проверить пару').click()
  await expect(page.getByRole('heading', { name: 'Отдельная проверка пары' })).toBeInViewport()
  await expect(sample).toContainText('из 8')
  await expect(measured).toContainText('4 из ')
  expect(posted.sort()).toEqual([910, 911])
  expect(
    await page.getByRole('group', { name: 'Составы и экипировка' }).getByRole('button').allTextContents(),
  ).toEqual(names)
  await expect(ranking.getByRole('button').nth(1)).toContainText('из 32')
  await b('Вернуть результат рейтинга').click()
  await expect(sample).toHaveText(original!)
  await settings.click()
  await b('Все пары').click()
  const all = await page.getByTestId('series-size').textContent()
  await b('Финалисты').click()
  expect(await page.getByTestId('series-size').textContent()).not.toEqual(all)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await b('Проверить пары').click()
  await expect(sample).toContainText('из 8', { timeout: 15000 })
  await expect(measured).toContainText('4 из ')
  await expect(ranking.getByRole('button').nth(1)).toContainText('из 8')
  expect(posted.length).toBeGreaterThan(2)
  expect(posted.length).toBeLessThanOrEqual(10)
})
