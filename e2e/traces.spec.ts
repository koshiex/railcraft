import { AxeBuilder } from '@axe-core/playwright'
import { test, expect } from '@playwright/test'

for (const width of [320, 1440]) {
  test('personal trace map, rank gates and reversible edits at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 840 })
    await page.goto('/')
    const editor = page.getByRole('dialog', { name: 'Настройка героя' })
    const open = page.getByRole('button', { name: 'Настроить Зеле' })
    await open.click()
    const button = (name: string) => editor.getByRole('button', { name, exact: true })
    await button('Следы').click({ timeout: 2500 })
    const tree = editor.getByRole('group', { name: 'Карта следов' })
    await expect(tree.getByRole('checkbox')).toHaveCount(10)
    await expect(tree.locator('img')).toHaveCount(5)
    await expect(editor.locator('select')).toHaveCount(0)
    const audit = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze()
    expect(audit.violations.map((v) => [v.id, v.nodes[0].target])).toEqual([])
    await tree.getByRole('button', { name: /^Навык ·/ }).click()
    await button('Уровень навыка 7').click()
    await button('E3').click()
    await expect(tree.getByRole('button', { name: /^Навык · 7 \+ 2/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
    const node = (id: number) => tree.getByRole('checkbox', { name: new RegExp('^' + id + ' ·') })
    await expect(node(10)).toBeChecked()
    await editor.getByLabel('Уровень героя', { exact: true }).fill('74')
    await expect(node(9)).toBeDisabled()
    await expect(node(10)).not.toBeChecked()
    await editor.getByLabel('Уровень героя', { exact: true }).fill('80')
    await expect(node(10)).toBeEnabled()
    await expect(node(10)).not.toBeChecked()
    await node(9).press('Space')
    await expect(node(9)).toBeChecked()
    await expect(editor.getByText('Малые следы · 9 из 10')).toBeVisible()
    expect(await editor.evaluate((e) => e.scrollWidth - e.clientWidth)).toBeLessThanOrEqual(1)
    await page.keyboard.press('Escape')
    await open.click()
    await button('Следы').click()
    await expect(button('E0')).toHaveAttribute('aria-pressed', 'true')
    await expect(node(10)).toBeChecked()
    await tree.getByRole('button', { name: /^Навык · 10/ }).click()
    await button('Уровень навыка 6').click()
    await button('Готово').click()
    const sent = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
    await page.getByRole('button', { name: 'Рассчитать', exact: true }).click()
    expect((await sent).postDataJSON().profile.team[0].skillLevels.skill).toBe(6)
  })
}
test('an editor can be dismissed before its first script has loaded', async ({ page }) => {
  let release!: () => void
  const delay = new Promise<void>((r) => {
    release = r
  })
  await page.route(/\/(?:assets\/unit-editor-[^/]+\.js|web\/unit-editor\.tsx)(\?.*)?$/, async (request) => {
    await delay
    await request.continue()
  })
  await page.goto('/')
  await expect(page.getByTestId('total')).toBeVisible()
  const open = page.getByRole('button', { name: 'Настроить Зеле' })
  await open.click()
  try {
    await expect(page.getByText('Загрузка редактора…')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByText('Загрузка редактора…')).toHaveCount(0, { timeout: 1500 })
    await expect(open).toBeFocused()
  } finally {
    release()
  }
  await open.click()
  await expect(
    page.getByRole('dialog', { name: 'Настройка героя' }).getByRole('button', { name: 'Готово' }),
  ).toBeVisible()
})
