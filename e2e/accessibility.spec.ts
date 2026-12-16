import { test, expect, type Page } from '@playwright/test'
import { AxeBuilder } from '@axe-core/playwright'

async function audit(page: Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze()
  const problems = results.violations.map((v) => ({
    issue: v.id,
    impact: v.impact,
    count: v.nodes.length,
    first: v.nodes[0].target,
    reason: v.nodes[0].failureSummary,
  }))
  expect.soft(problems).toEqual([])
}
test('axe AA scan of results, mobile editor and gear', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByTestId('total')).toHaveText(/\d+/)
  await audit(page)
  await page.getByRole('button', { name: /^Волны Зала/ }).click()
  await audit(page)
  await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: 'Настроить Зеле' }).click()
  const editor = page.getByRole('dialog', { name: 'Настройка героя' })
  await expect(editor.getByRole('button', { name: 'Готово', exact: true })).toBeVisible()
  await audit(page)
  await page.keyboard.press('Escape')
  await expect(editor).toHaveCount(0)
  await page.getByRole('button', { name: 'Улучшить', exact: true }).click()
  await audit(page)
})

test('HoYoLAB connection and editable card preview pass the mobile AA scan', async ({ page }) => {
  const { card, records } = await import('../test-support/hoyolab.js')
  await page.setViewportSize({ width: 375, height: 820 })
  await page.goto('/')
  await expect(page.getByTestId('total')).toHaveText(/\d+/)
  await page.getByRole('button', { name: 'Импорт', exact: true }).click()
  await page.getByRole('button', { name: 'HoYoLAB Герои и надетые предметы', exact: true }).click()
  await page.getByText('Как установить в Chrome').click()
  await audit(page)
  const m = card()
  m.equip.level = 60
  m.rank = 5
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'cards.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(records(m, card(1101)))),
  })
  await page.getByText(/^Проверить карточки ·/).click()
  await audit(page)
})
