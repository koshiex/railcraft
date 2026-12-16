import type { Page } from '@playwright/test'

export async function pickPreset(page: Page, half: number, key: string) {
  await page.getByRole('button', { name: new RegExp('^Отряд на узел ' + half + ' ·') }).click()
  await page
    .getByRole('dialog')
    .locator('[data-preset="' + key + '"]')
    .click()
}

export async function pickMembers(page: Page, half: number, ids: number[]) {
  await page.getByRole('button', { name: 'Выбрать героев на узел ' + half, exact: true }).click()
  const draft = page.getByRole('dialog')
  for (const id of ids) await draft.locator('[data-hero="' + id + '"]').click()
  await draft.getByRole('button', { name: 'Применить отряд' }).click()
}
