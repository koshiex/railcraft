import { expect, test, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'
import { card, records } from '../test-support/hoyolab.js'

import { scanner } from './account-file'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const upload = (page: Page, value: unknown) =>
  page.getByLabel('Файл JSON').setInputFiles({
    name: 'scanner_export.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(value)),
  })
async function open(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('total')).toBeVisible()
  await button(page, 'Мои герои').click()
}
test('Review missing pieces, filter by path and keep an ordered squad while saving the original', async ({
  page,
}) => {
  await open(page)
  const requests: string[] = []
  page.on('request', (req) => {
    if (req.method() === 'POST') requests.push(req.postData() ?? '')
  })
  await upload(page, scanner())
  await expect(page.getByRole('heading', { name: '7 из 8 героев готовы' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Зеле — 5 из 6 вещей' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Реликвии из файла' })).toContainText(/Верёвка.*нет/)
  await expect(button(page, 'В отряд · Зеле')).toHaveCount(0)
  await button(page, 'В отряд · Броня').click()
  await button(page, 'В отряд · Пела').click()
  await page.getByLabel('Найти героя в списке').fill('изобилие')
  await expect(button(page, 'В отряд · Броня')).toHaveCount(0)
  await button(page, 'В отряд · Хохо').click()
  await expect(page.getByRole('heading', { name: 'Новый отряд · 3/4' })).toBeVisible()
  await button(page, 'Сначала сохранить текущий отряд').click()
  await expect(page.getByRole('dialog', { name: 'Сохранить сборку' })).toBeVisible()
  await page.keyboard.press('Escape')
  expect(requests).toEqual([])
  await button(page, 'Другой список').click()
  await upload(page, { invalid: true })
  await expect(page.getByRole('alert')).toBeVisible()
  await button(page, 'Вернуться к проверке').click()
  await expect(page.getByRole('heading', { name: 'Новый отряд · 3/4' })).toBeVisible()
  const answer = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await button(page, 'Собрать отряд и рассчитать').click()
  const response = await answer
  expect(response.ok()).toBeTruthy()
  const { profile } = response.request().postDataJSON()
  expect(profile.team.map((m: { charId: string }) => m.charId)).toEqual(['1101', '1106', '1217'])
  expect(profile.battle.cycles).toBe(3)
  expect(requests.join()).not.toMatch(/private-account|scanner_export|HSR-Scanner|piece_1102/)
})
test('Try one free item per copy without changing the imported inventory', async ({ page }) => {
  await open(page)
  await upload(page, scanner(true))
  await button(page, 'Подобрать верёвку из свободных').click()
  const choice = page.getByLabel('Свободная вещь для Зеле')
  await expect(choice.getByRole('option')).toHaveCount(1)
  await button(page, 'Примерить для Зеле').click()
  await expect(button(page, 'В отряд · Зеле')).toBeVisible()
  await expect(button(page, 'Подобрать верёвку из свободных')).toHaveCount(0)
  await button(page, 'Снять примерку · Зеле').click()
  await expect(button(page, 'В отряд · Зеле')).toHaveCount(0)
  await button(page, 'Подобрать верёвку из свободных').click()
  await button(page, 'Примерить для Зеле').click()
  await button(page, 'В отряд · Зеле').click()
  const next = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await button(page, 'Собрать отряд и рассчитать').click()
  const res = await next
  expect(res.ok()).toBe(true)
  expect(res.request().postDataJSON().profile.team[0].relics.items).toContainEqual(
    expect.objectContaining({ id: 'spare', owner: null, slot: 'rope' }),
  )
  await button(page, 'Мои герои').click()
  await expect(button(page, 'В отряд · Зеле')).toHaveCount(0)
  await expect(button(page, 'Подобрать верёвку из свободных')).toBeVisible()
})
test('Mobile incomplete outfit keeps the squad, returns to the list and can cancel without applying', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  const incomplete = card()
  incomplete.ornaments.pop()
  await upload(page, records(incomplete, card(1101), card(1106)))
  await button(page, 'В отряд · Броня').click()
  const scan = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()
  expect(
    scan.violations.flatMap(({ id, nodes }) => nodes.map((n) => [id, n.target, n.failureSummary])),
  ).toEqual([])
  await page.getByRole('button', { name: /Проверить сборку.*Зеле/ }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toContainText('Броня')
  await expect(dialog).toContainText('Соединительная верёвка')
  await expect(dialog).toContainText('Зеле — 5/6')
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 740 })
    expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThan(2)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
  await button(page, 'Назад к списку').click()
  await expect(button(page, 'Место 1 · Броня · убрать')).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Отменить загрузку').click()
  await expect(page.getByTestId('total')).toBeVisible()
  await button(page, 'Мои герои').click()
  await expect(button(page, 'В отряд · Броня')).toHaveCount(0)
})

test('Empty cards cannot overwrite an active inventory and the quick import has named item details', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/')
  await expect(page.getByTestId('total')).toBeVisible()
  await button(page, 'Импорт').click()
  await upload(page, records(card(1101), card()))
  const pick = button(page, 'В отряд · Броня')
  await expect(pick).toHaveAccessibleDescription(/Ур\. 80 · E0/)
  await pick.click()
  const audit = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  expect(audit.violations.map(({ id, nodes }) => [id, nodes.map((node) => node.target)])).toEqual([])
  const next = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await button(page, 'Собрать отряд').click()
  expect((await next).ok()).toBe(true)
  await button(page, 'Мои герои').click()
  await button(page, 'Другой список').click()
  const empty = card()
  empty.relics.length = 0
  empty.ornaments.length = 0
  await upload(page, records(empty))
  await page.getByRole('button', { name: /Проверить сборку.*Зеле/ }).click()
  await expect(
    page.getByRole('dialog').getByRole('button', { name: 'Открыть подбор для текущего отряда' }),
  ).toBeDisabled()
  await button(page, 'Назад к списку').click()
  await button(page, 'Отменить загрузку').click()
  await button(page, 'Мои герои').click()
  await expect(button(page, 'В отряд · Броня')).toBeVisible()
})
