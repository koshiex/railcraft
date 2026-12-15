import { test, expect, type Page, type Browser, type TestInfo } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { withNode, withWave } from '../shared/hall.js'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const display = (n: number) => n.toLocaleString('ru-RU', { useGrouping: 'always', maximumFractionDigits: 0 })
async function boot(page: Page) {
  await page.setViewportSize({ width: 320, height: 780 })
  await page.goto('/')
  await expect(page.getByTestId('total')).toContainText(/\d/)
}
async function offline(
  page: Page,
  browser: Browser,
  info: TestInfo,
  name: string,
  check: (file: Page) => Promise<void>,
) {
  const trigger = button(page, name)
  await expect(trigger).toBeVisible({ timeout: 2000 })
  const pending = page.waitForEvent('download')
  await trigger.click()
  const download = await pending
  expect(download.suggestedFilename()).toMatch(/^railcraft-[a-z0-9-]+\.html$/)
  const path = info.outputPath(download.suggestedFilename())
  await download.saveAs(path)
  const raw = await readFile(path, 'utf8')
  expect(raw).not.toContain('test-physical-copy')
  expect(raw).not.toContain('coneSource')
  expect(raw).not.toContain('subStats":')
  const context = await browser.newContext({
    javaScriptEnabled: false,
    offline: true,
    viewport: { width: 320, height: 754 },
  })
  try {
    const file = await context.newPage()
    const requests: string[] = []
    file.on('request', (req) => {
      if (!req.isNavigationRequest()) requests.push(req.url())
    })
    await file.goto(pathToFileURL(path).href)
    await expect(file.getByRole('heading', { level: 1 })).toBeVisible()
    await expect(
      file.locator('script, iframe, object, img, embed, link, [onclick], [onerror], form'),
    ).toHaveCount(0)
    await expect(file.locator('meta[http-equiv="Content-Security-Policy"]')).toHaveAttribute(
      'content',
      /default-src 'none'/,
    )
    await check(file)
    for (const width of [320, 768, 1280]) {
      await file.setViewportSize({ width, height: 820 })
      expect(await file.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
    }
    expect(requests).toEqual([])
  } finally {
    await context.close()
  }
}
test('portable battle report opens offline, contains actual receipts, escapes enemy labels and excludes physical identifiers', async ({
  page,
  browser,
  request,
}, info) => {
  const { catalog, presets } = await (await request.get('/api/catalog')).json()
  const p = withNode(presets[3].profile, catalog.stages, '12.1')
  p.enemy.name = '</p><img src=x onerror=alert(1)> & <boss>'
  p.team[0].coneSource = {
    ...p.team[0].lightcone,
    copyId: 'test-physical-copy',
    owner: p.team[0].charId,
    ambiguous: false,
    locked: false,
  }
  p.enemy.maxHp = p.enemy.sides[0].maxHp = 1
  p.battle.cycles = 4
  p.options.beamWidth = 2
  await boot(page)
  await button(page, 'Импорт').click()
  const pending = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'boss.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(p)),
  })
  const r = await (await pending).json()
  await expect(page.getByTestId('total')).toHaveText(display(r.total))
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await page.getByLabel('Циклы', { exact: true }).selectOption('1')
  await expect(page.getByText(/Показан предыдущий расчёт/)).toBeVisible()
  await offline(page, browser, info, 'Скачать отчёт HTML', async (file) => {
    await expect(file.locator('body')).toContainText(p.enemy.name)
    await expect(file.locator('body')).toContainText('Лимит циклов · 4')
    await expect(file.locator('body')).toContainText(display(r.total))
    await expect(file.locator('body')).toContainText(display(r.reinforcements.removedHP))
    await expect(file.locator('body')).toContainText('Незрелый жаложук')
    await expect(file.locator('body')).toContainText('Выветривание от жаложуков')
    await expect(file.locator('body')).toContainText('Входящий урон ·')
    await expect(file.locator('body')).toContainText('Слоёв ·')
    await expect(file.locator('body')).toContainText('Кафка')
    await expect(file.locator('body')).toContainText('Бонус восст. энергии')
    await expect(file.locator('body')).toContainText(catalog.model)
    await file.locator('summary').filter({ hasText: 'Хронология' }).click()
    await expect(file.getByRole('table', { name: 'Хронология боя' }).locator('tbody tr')).toHaveCount(
      r.timeline.length,
    )
  })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})
test('portable comparison keeps custom titles as text, references only like-for-like deltas and shows AV thresholds', async ({
  page,
  browser,
}, info) => {
  await boot(page)
  const title = '<script>throw Error(1)</script> & Test'
  await button(page, 'Сохранить сборку').click()
  await page.getByLabel('Название сборки').fill(title)
  await button(page, 'Сохранить').click()
  await button(page, 'Сравнение').click()
  await page.getByLabel('Порог урона команды').fill('1')
  const name = 'Скачать сравнение HTML'
  await offline(page, browser, info, name, async (file) => {
    await expect(file.locator('body')).toContainText(title)
    await expect(file.locator('body')).toContainText('До порога 1')
    await expect(file.locator('body')).toContainText('Разница с текущей')
    await expect(file.locator('body')).toContainText('0%')
  })
  await page.getByLabel('Использовать текущие условия боя для всех команд').uncheck()
  await offline(page, browser, info, name, async (file) => {
    await expect(file.locator('body')).toContainText('У каждой сборки свои условия')
    await expect(file.locator('body')).not.toContainText('Разница с текущей')
  })
})
test('portable replay is attached to the displayed attempt, not the deterministic baseline', async ({
  page,
  browser,
}, info) => {
  await boot(page)
  await page.getByText('Серия боёв', { exact: true }).click()
  await page.getByLabel('Число боёв').selectOption('64')
  await page.getByLabel('Начальное число', { exact: true }).fill('86420')
  await button(page, 'Запустить серию').click()
  await page.getByLabel('Номер попытки').fill('7')
  const response = page.waitForResponse((r) => r.url().endsWith('/api/attempt'))
  await button(page, 'Открыть бой').click()
  const r = await (await response).json()
  await offline(page, browser, info, 'Скачать попытку HTML', async (file) => {
    await expect(file.locator('body')).toContainText('Бой №7')
    await expect(file.locator('body')).toContainText('Начальное число 86420')
    await expect(file.locator('body')).toContainText(display(r.total))
  })
})

test('a lethal hit remains visible in a portable report, timed rankings and repeated battles', async ({
  page,
  browser,
  request,
}, info) => {
  const { presets } = await (await request.get('/api/catalog')).json()
  const p = presets[0].profile
  p.battle.targetDamage = 10000
  p.enemy.incoming = {
    target: 'blast',
    rawDamage: 100000,
    energy: 10,
    adjacent: { rawDamage: 9000, energy: 0 },
  }
  await boot(page)
  const b = (name: string) => button(page, name)
  await b('Импорт').click()
  const pending = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'lethal.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(p)),
  })
  expect((await pending).ok()).toBe(true)
  const warning = page.getByTestId('lethal')
  await expect(warning).toContainText('Не хватило HP')
  const line = await warning.innerText()
  await offline(page, browser, info, 'Скачать отчёт HTML', async (file) => {
    await expect(file.locator('body')).toContainText(line)
  })
  await page.getByText('Серия боёв', { exact: true }).click()
  await page.getByLabel('Число боёв').selectOption('64')
  await b('Запустить серию').click()
  await expect(page.getByText('Цель без нехватки HP · 0 из 64')).toBeVisible()
  await b('Сохранить сборку').click()
  await b('Сохранить').click()
  await b('Сравнение').click()
  await expect(page.locator('small.bad').filter({ hasText: 'Не хватило HP' })).toHaveCount(2)
  await page.getByText('Сравнить в серии боёв').click()
  await page.getByLabel('Боёв на сборку').selectOption('64')
  await b('Сравнить в серии').click()
  const ranking = page.getByRole('region', { name: 'Результаты серий' })
  await expect(ranking.getByText(/Цель без нехватки HP · 0 из 64/)).toHaveCount(2)
  await b('Подбор').click()
  await b('Сравнить варианты').click()
  await expect(page.locator('.candidate').first()).toContainText('Не хватило HP')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('Titanic Corpus, Glory, the party refund and the split attack survive offline HTML on mobile', async ({
  page,
  browser,
}, info) => {
  await boot(page)
  const b = (name: string) => button(page, name)
  const field = (name: string) => page.getByRole('combobox', { name, exact: true })
  await b('Зал').click()
  await field('Отряд на узел 1').selectOption('preset5')
  await field('Отряд на узел 2').selectOption('preset15')
  await b('Сравнить пары').click()
  const sent = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await b('Открыть узел 2').click()
  const report = await (await sent).json()
  const crack = report.timeline.find((e: { titanEnergy?: unknown }) => e.titanEnergy)
  expect(crack.titanEnergy.length).toBeGreaterThan(0)
  expect(report.timeline.some((e: { glory?: number }) => e.glory === 2)).toBe(true)
  await b('Хронология').click()
  const show = async (text: string) => {
    const head = page.locator('summary.event').filter({ hasText: text }).first()
    await head.click()
    return head.locator('..')
  }
  await expect(await show('Вечное бедствие')).toContainText('12 / 12')
  await expect(await show('Тело титана разрушено')).toContainText('Энергия +')
  await expect(await show('Царства и их войска стали пеплом')).toContainText('Без усиления')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await offline(page, browser, info, 'Скачать отчёт HTML', async (file) => {
    const body = file.locator('body')
    await expect(body).toContainText('Зарядка · Слава 1')
    await expect(body).toContainText('№ 401401209')
    await expect(body).toContainText('Слава · 2 · урон +60%')
    await expect(body).toContainText('Удар без усиления')
    await expect(body).toContainText('Тело титана · цель')
    await expect(body).toContainText('Порядок попаданий')
  })
})

test('The carrier replaces, marks and absorbs copies, including offline at phone width', async ({
  page,
  browser,
  request,
}, info) => {
  const { presets, catalog } = await (await request.get('/api/catalog')).json()
  const stage = catalog.stages.find((s: { key: string }) => s.key === '12.2.2')
  const p = withWave(presets[0].profile, stage, 0, false, true)
  p.enemy.maxHp = 2000000
  p.battle.cycles = 6
  p.options.beamWidth = 1
  await boot(page)
  await button(page, 'Импорт').click()
  const sent = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'carrier.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(p)),
  })
  const r = await (await sent).json()
  expect(r.timeline.find((e: { hearse?: unknown }) => e.hearse).hearse.absorbed).toHaveLength(4)
  await button(page, 'Хронология').click()
  const open = async (title: string) => {
    const head = page.locator('summary.event').filter({ hasText: title }).first()
    await head.click({ timeout: 4000 })
    return head.locator('..')
  }
  await expect(await open('Замена копий')).toContainText('без награды')
  await expect(await open('Дарованный раздором страх')).toContainText('на 10% больше')
  const hit = await open('Постигшая неверных ярость')
  await expect(hit).toContainText('Поглощено копий · 4')
  await expect(hit).toContainText('120%')
  await expect(hit).toContainText('Страх +10%')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await offline(page, browser, info, 'Скачать отчёт HTML', async (file) => {
    const body = file.locator('body')
    for (const text of ['Замена копий', 'Поглощено копий · 4', '120%', 'Страх +10%'])
      await expect(body).toContainText(text)
  })
})
