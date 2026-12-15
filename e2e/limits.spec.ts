import { test, expect, type Page } from '@playwright/test'
async function inventory(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('total')).toBeVisible()
  const gear = [
    ['102', 'Head', 'HP'],
    ['102', 'Hands', 'ATK'],
    ['114', 'Body', 'CRIT Rate'],
    ['309', 'Planar Sphere', 'Quantum DMG Boost'],
    ['309', 'Link Rope', 'Energy Regeneration Rate'],
    ...Array.from({ length: 33 }, () => ['114', 'Feet', 'HP']),
    ['114', 'Feet', 'SPD'],
  ]
  const relics = gear.map(([set_id, slot, mainstat], i) => ({
    set_id,
    slot,
    mainstat,
    rarity: 5,
    level: 15,
    location: '',
    lock: false,
    discard: false,
    _uid: 'screen_' + i,
    substats: [
      { key: 'DEF', value: 33 },
      { key: 'ATK_', value: 8.6 },
      { key: 'CRIT DMG_', value: 11 },
      { key: 'Effect RES_', value: 6.9 },
    ],
  }))
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await b('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'bounds.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      JSON.stringify({ source: 'HSR-Scanner', version: 4, relics, characters: [], light_cones: [] }),
    ),
  })
  await b('Открыть подбор').click()
  await expect(page.getByText(/В инвентаре 39 вещей/)).toBeVisible()
  await page.getByLabel('Предварительный отбор').selectOption('equipped')
  await page.getByText('Ограничения до отбора', { exact: true }).click()
  return b
}
test('Stat bounds search beyond the first 32 in a worker and send only the matching outfit', async ({
  page,
}) => {
  await page.setViewportSize({ width: 340, height: 800 })
  const b = await inventory(page)
  const ranks: string[] = [],
    bases: string[] = []
  page.on('request', (r) => {
    if (r.url().endsWith('/api/bases')) bases.push(r.postData() || '')
    if (r.url().endsWith('/api/rank')) ranks.push(r.postData() || '')
  })
  const min = page.getByLabel('Мин. скорость', { exact: true }),
    max = page.getByLabel('Макс. скорость', { exact: true })
  await min.fill('135')
  await max.fill('123')
  await expect(b('Сравнить варианты')).toBeDisabled()
  await expect(page.getByRole('alert')).toContainText('Минимум')
  await max.fill('135')
  await b('Сравнить варианты').click()
  await expect(page.getByText(/Нет сборок в заданных пределах/)).toBeVisible()
  expect(ranks).toHaveLength(0)
  await max.fill('180')
  await b('Сравнить варианты').click()
  const summary = page.getByTestId('screen-result')
  await expect(summary).toContainText('Проверено 34')
  await expect(summary).toContainText('подходит 1')
  await expect(b('Применить')).toHaveCount(1)
  expect(bases).toHaveLength(2)
  expect(bases.some((x) => x.includes('screen_'))).toBe(false)
  expect(ranks).toHaveLength(1)
  expect(JSON.parse(ranks[0]).variants).toHaveLength(1)
  expect(ranks[0]).toContain('screen_38')
  expect(ranks[0]).not.toContain('screen_37')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(340)
  const file = page.waitForEvent('download')
  await b('Рейтинг JSON').click()
  const { readFile } = await import('node:fs/promises')
  const out = JSON.parse(await readFile(await (await file).path(), 'utf8'))
  expect(out.limits).toEqual({ minimum: { speed: 135 }, maximum: { speed: 180 } })
  expect(out.screened.checked).toBe(34)
  await b('Применить').click()
  await expect(page.getByTestId('total')).toBeVisible()
})
test('Stat bounds requests can be cancelled, cleared and retried without stale results', async ({ page }) => {
  const b = await inventory(page)
  let resume: () => void = () => {}
  const wait = new Promise<void>((resolve) => {
    resume = resolve
  })
  await page.route('**/api/bases', async (route) => {
    await wait
    await route.continue()
  })
  await page.getByLabel('Мин. скорость', { exact: true }).fill('135')
  const started = page.waitForRequest('**/api/bases')
  await b('Сравнить варианты').click()
  await started
  await b('Отмена').click()
  resume()
  await expect(page.getByTestId('screen-result')).toHaveCount(0)
  await b('Сбросить пороги').click()
  await expect(page.getByLabel('Мин. скорость', { exact: true })).toHaveValue('')
  await b('Сравнить варианты').click()
  await expect(b('Применить').first()).toBeVisible()
  await expect(page.getByTestId('screen-result')).toHaveCount(0)
})
