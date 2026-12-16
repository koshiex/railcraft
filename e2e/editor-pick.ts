import type { Page } from '@playwright/test'

export async function pickPreset(page: Page, preset: string) {
  await page.getByRole('button', { name: 'Пример отряда', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Примеры отрядов', exact: true })
  await dialog.getByRole('button', { name: preset, exact: true }).click()
}

export async function pickGearValue(page: Page, label: string, value: string) {
  await page.getByRole('button', { name: new RegExp('^' + label) }).click()
  const options = page.getByRole('dialog', { name: label, exact: true })
  await options.locator(`button[value="${value}"]`).click()
}
