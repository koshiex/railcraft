import { expect, test, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'

async function gear(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('total')).toHaveText(/\d+/)
  await page.getByRole('button', { name: 'Улучшить', exact: true }).click()
  return page.getByRole('navigation', { name: 'Что улучшаем' })
}

async function cones(page: Page) {
  const rail = await gear(page)
  await rail.getByRole('button', { name: 'Световой конус', exact: true }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Какой конус дать Зеле?')
  await page.getByLabel('Редкость', { exact: true }).selectOption('5')
  await page.getByLabel('Наложение для сравнения').selectOption('2')
  await page.getByRole('button', { name: 'Сравнить варианты' }).click()
  const table = page.getByRole('table', { name: 'Сравнение конусов' })
  await expect(table).toBeVisible({ timeout: 20000 })
  return table
}

test('choose any ranked cone, inspect the baseline, run the chosen pair and apply only the cone', async ({
  page,
}) => {
  const table = await cones(page)
  const row = (name: string) => table.getByRole('row').filter({ hasText: name })
  const current = row('«В ночи» S1')
  const higher = row('«В ночи» S2')
  const lower = row('«Круиз по галактике» S2')
  await expect(page.getByRole('region', { name: 'Вывод' })).toContainText('Все герои живы')
  await expect(current).toContainText('2 261 269,5')
  await expect(higher).toContainText('▲ +4,54%')
  await expect(lower).toContainText('▼ −21,08%')
  await lower.getByRole('button').click()
  const details = page.getByRole('region', { name: 'Выбранная сборка' })
  await expect(details).toContainText('−476 645,3')
  await expect(details.getByRole('button', { name: 'Применить всё равно' })).toBeVisible()
  await current.getByRole('button').click()
  await expect(details).toContainText('Текущая сборка')
  await expect(page.getByRole('button', { name: /^Применить/ })).toHaveCount(0)
  await higher.getByRole('button').click()
  await expect(higher.getByRole('button')).toHaveAttribute('aria-pressed', 'true')
  await expect(details).toContainText('S1 → S2')
  await expect(details).toContainText('+102 686,9')
  const trials: number[] = []
  page.on('request', (req) => {
    if (req.url().endsWith('/api/trials')) {
      const { profile, iterations } = req.postDataJSON()
      expect(iterations).toBe(128)
      trials.push(profile.team[0].lightcone.superimposition)
    }
  })
  await page.getByRole('button', { name: 'Проверить серией из 128 боёв' }).click()
  await expect(page.getByRole('region', { name: 'Результаты серий' })).toContainText('В ночи', {
    timeout: 30000,
  })
  expect(trials.sort()).toEqual([1, 2])
  const simulation = page.waitForResponse('**/api/simulate')
  await page.getByRole('button', { name: /Применить.*конус Зеле → S2/ }).click()
  const result = await simulation
  expect(result.request().postDataJSON().profile.team[0].lightcone).toEqual({
    id: '23001',
    superimposition: 2,
  })
  expect((await result.json()).total).toBe(2363956.4)
})

test('mobile cone selection keeps the original build, scope and filters accessible', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const table = await cones(page)
  const lower = table.getByRole('row').filter({ hasText: '«Круиз по галактике» S2' })
  await lower.getByRole('button').click()
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 760 })
    await expect(lower.getByRole('button')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: 'Применить всё равно' })).toBeInViewport()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  const issues = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(issues.violations.map((x) => [x.id, x.nodes[0].failureSummary])).toEqual([])
  await page.getByText('Минимум характеристик до боя').click()
  // 70.73% for the chosen cone, 81.73% for In the Night S2. Filtering
  // out the choice must not arm the other cone under the player's thumb.
  await page.getByLabel('Крит. шанс от').fill('80')
  await expect(lower).toHaveCount(0)
  await expect(table.getByRole('row').filter({ hasText: '«В ночи» S2' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Выбранная сборка' })).toContainText('Текущая сборка')
  await expect(page.getByRole('button', { name: /^Применить/ })).toHaveCount(0)
  await page.getByLabel('Скорость от').fill('499')
  await expect(table.getByRole('row').filter({ hasText: '«В ночи» S1' })).toBeVisible()
  await expect(lower).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Применить/ })).toHaveCount(0)
  await page.getByRole('button', { name: 'Изменить поиск' }).click()
  await expect(page.getByLabel('Редкость', { exact: true })).toHaveValue('5')
  await page.getByLabel('Наложение для сравнения').selectOption('3')
  await expect(table).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Назад к выбору задачи' })).toBeVisible()
})

test('all ten tasks are available and selecting a different slot clears its previous ranking', async ({
  page,
}) => {
  const rail = await gear(page)
  for (const title of ['Надеть сейчас', 'Вложиться', 'Проверить идею']) {
    await expect(rail.getByText(title, { exact: true })).toBeVisible()
  }
  const tasks = rail.getByRole('group', { name: /^(Надеть сейчас|Вложиться|Проверить идею)$/ })
  await expect(tasks.getByRole('button')).toHaveCount(10)
  const places = rail.getByRole('group', { name: 'Место в отряде' })
  await expect(places.getByRole('button')).toHaveCount(4)
  await rail.getByRole('button', { name: 'Световой конус' }).click()
  await page.getByRole('button', { name: 'Сравнить варианты' }).click()
  const table = page.getByRole('table', { name: 'Сравнение конусов' })
  await expect(table).toBeVisible({ timeout: 20000 })
  const second = places.getByRole('button', { name: 'Искорка · место 2', exact: true })
  await second.click()
  await expect(table).toHaveCount(0)
  await expect(second).toHaveAttribute('value', '1')
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await expect(rail.getByRole('button', { name: 'Световой конус' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByLabel('Наложение для сравнения')).toBeVisible()
})

test('a ranking without enemy attacks does not claim the team survived', async ({ page, request }) => {
  const { presets } = await (await request.get('/api/catalog')).json()
  const profile = presets[0].profile
  profile.enemy.attacks = 'off'
  await page.addInitScript((p) => localStorage.setItem('railcraft.profile.v1', JSON.stringify(p)), profile)
  await cones(page)
  const summary = page.getByRole('region', { name: 'Вывод' })
  const details = page.getByRole('region', { name: 'Выбранная сборка' })
  await expect(summary).toContainText('Выживание не проверялось')
  await expect(details).toContainText('без атак')
  await expect(summary).not.toContainText('Все герои живы')
  await expect(details).not.toContainText('все живы')
})
