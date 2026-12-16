import { test, expect, type Page } from '@playwright/test'

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' })
async function start(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('total')).toHaveText('2 261 270')
}
async function fits(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
}

test('five destinations, local Cyrillic fonts, measured contribution and accessible battle data', async ({
  page,
}) => {
  const remote: string[] = []
  page.on('request', (req) => {
    if (new URL(req.url()).hostname !== '127.0.0.1' && req.resourceType() === 'font') remote.push(req.url())
  })
  await start(page)
  const nav = page.getByRole('navigation', { name: 'Разделы' })
  await expect(nav.getByRole('button')).toHaveCount(5)
  for (const name of ['Бой', 'Мои герои', 'Улучшить', 'Варианты', 'Этаж'])
    await expect(nav.getByRole('button', { name, exact: true })).toBeVisible()
  await expect(button(page, 'Бой')).toHaveAttribute('aria-current', 'page')
  await expect(page.getByRole('region', { name: 'Отряд и условия' })).toContainText('Актуален')
  const outcome = page.getByRole('region', { name: 'Итог', exact: true })
  await expect(outcome).toContainText('6 460,8')
  await expect(outcome).toContainText('+86,86')
  await expect(page.getByRole('region', { name: 'Кто нанёс урон' })).toContainText('99,2%')
  const fonts = await page.evaluate(async () => {
    await document.fonts.ready
    return await Promise.all(
      ['IBM Plex Sans', 'IBM Plex Sans Condensed', 'IBM Plex Mono'].map(
        async (family) => (await document.fonts.load('600 16px "' + family + '"', 'Бой 123')).length,
      ),
    )
  })
  expect(fonts.every((count) => count > 0)).toBe(true)
  expect(remote).toEqual([])
  await expect(page.getByRole('slider', { name: 'Накопленный урон по времени' })).toBeVisible()
  await button(page, 'Таблицей').click()
  const table = page.getByRole('table', { name: 'Накопленный урон по времени' })
  await expect(table.locator('tbody tr').last()).toContainText('2 261 270')
  await button(page, 'Графиком').click()
  await button(page, 'Журнал').click()
  await expect(page.locator('.timeline')).toBeVisible()
  await button(page, 'Итог').click()
  await button(page, 'Защита и HP').click()
  await expect(page.getByRole('heading', { name: 'Защита и HP', exact: true })).toBeVisible()
  await fits(page)
})

test('a changed horizon keeps old measurements distinct and can be undone without changing gear', async ({
  page,
}) => {
  await start(page)
  const summary = page.getByRole('region', { name: 'Отряд и условия' })
  await button(page, 'Больше циклов').click()
  await expect(summary).toContainText('4 цикла')
  await expect(summary).toContainText('450 AV')
  await expect(summary).toContainText('Устарел')
  await expect(page.getByTestId('total')).toHaveText('2 261 270')
  await expect(page.getByText('Прошлый расчёт', { exact: true })).toBeVisible()
  await button(page, /^Пересчитать/).click()
  await expect(page.getByTestId('total')).toHaveText('2 963 701')
  await expect(summary).toContainText('Актуален')
  await expect(page.getByText(/бой длиннее на 100 AV/)).toBeVisible()
  await button(page, 'Вернуть 3 цикла').click()
  await expect(page.getByTestId('total')).toHaveText('2 261 270')
  await expect(summary).toContainText('350 AV')
  await expect(page.getByText('Прошлый расчёт', { exact: true })).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('total')).toHaveText('2 261 270')
})

test('mobile navigation and sticky recalculation at the minimum and maximum durations', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await start(page)
  await button(page, 'Больше циклов').click()
  await expect(button(page, 'Пересчитать · 4 цикла')).toBeInViewport()
  await expect(button(page, 'Этаж')).toBeInViewport()
  await fits(page)
  await page.setViewportSize({ width: 320, height: 700 })
  for (let i = 4; i < 10; i++) await button(page, 'Больше циклов').click()
  await expect(button(page, 'Больше циклов')).toBeDisabled()
  await expect(button(page, 'Пересчитать · 10 циклов')).toBeInViewport()
  await fits(page)
  for (let i = 10; i > 1; i--) await button(page, 'Меньше циклов').click()
  await expect(button(page, 'Меньше циклов')).toBeDisabled()
  await button(page, 'Пересчитать · 1 цикл').click()
  await expect(page.getByTestId('total')).not.toHaveText('2 261 270')
  await button(page, 'Варианты').click()
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Варианты')
  await fits(page)
  await button(page, 'Бой').click()
  await expect(page.getByRole('region', { name: 'Отряд и условия' })).toContainText('150 AV')
  await fits(page)
})

test('improve opens the hero named in the report regardless of party order', async ({ page, request }) => {
  const { presets } = await (await request.get('/api/catalog')).json()
  const p = presets[0].profile
  p.team.push(p.team.shift())
  await page.addInitScript(
    (profile) => localStorage.setItem('railcraft.profile.v1', JSON.stringify(profile)),
    p,
  )
  await page.goto('/')
  await expect(page.getByTestId('total')).toHaveText(/\d/)
  const improve = button(page, /Что улучшить/)
  await expect(improve).toContainText('Зеле')
  await improve.click()
  const places = page.getByRole('group', { name: 'Место в отряде' })
  const picked = places.getByRole('button', { name: 'Зеле · место 4', exact: true })
  await expect(picked).toHaveAttribute('value', '3')
  await expect(picked).toHaveAttribute('aria-pressed', 'true')
  await expect(picked.locator('img')).toHaveAttribute('src', '/avatars/1102.png')
})

test('edit the fight in context and avoid attributing other changes to duration', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 960 })
  await start(page)
  await button(page, 'Больше циклов').click()
  await button(page, /^Бой Коколия/).click()
  const goals = page.getByLabel('Цели', { exact: true })
  await expect(goals).toBeInViewport()
  await goals.selectOption('2')
  await button(page, 'К результату').click()
  await expect(page.getByTestId('total')).toBeInViewport()
  const next = page.waitForResponse('**/api/simulate')
  await button(page, /^Пересчитать/).click()
  const result = await next
  expect(result.request().postDataJSON().profile.enemy.count).toBe(2)
  await expect(page.getByRole('region', { name: 'Отряд и условия' })).toContainText('Актуален')
  await expect(button(page, 'Вернуть 3 цикла')).toHaveCount(0)
  await expect(page.getByText(/Экипировка та же/)).toHaveCount(0)
})

test('mobile links go to the requested section and the summary returns to the score', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 710 })
  await start(page)
  await button(page, 'Ход боя').click()
  await expect(page.getByRole('slider', { name: 'Накопленный урон по времени' })).toBeInViewport()
  await button(page, 'Журнал').click()
  await expect(page.locator('.timeline')).toBeInViewport()
  await button(page, 'Итог').click()
  await expect(page.getByTestId('total')).toBeInViewport()
  await fits(page)
})
