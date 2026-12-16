import { test, expect, type Page } from '@playwright/test'
import { pickGearValue, pickPreset } from './editor-pick'
import { withNode, withWave } from '../shared/hall.js'
import { save as fribbels } from '../test-support/fribbels.js'
const boot = async (page: Page) => {
  await page.goto('/')
  await expect(page.getByTestId('total')).toHaveText(/\d+/)
}
test('rerank finalists, download pair data and apply the same profile on a narrow screen', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 360, height: 800 })
  await boot(page)
  await page.getByRole('button', { name: 'Улучшить', exact: true }).click()
  await page.getByRole('button', { name: 'Сравнить варианты' }).click()
  await page.getByText('Проверить лидеров в серии').click()
  await page.getByLabel('Альтернатив', { exact: true }).selectOption('2')
  await page.getByLabel('Боёв на сборку').selectOption('64')
  await page.getByLabel('Начальное число').fill('617')
  await page.getByRole('button', { name: 'Сравнить в серии', exact: true }).click()
  const ranking = page.getByRole('region', { name: 'Результаты серий' })
  await expect(ranking.getByText(/Разница урона/)).toHaveCount(2, { timeout: 20000 })
  const download = page.waitForEvent('download')
  await ranking.getByRole('button', { name: 'Скачать серии JSON' }).click()
  const { readFile } = await import('node:fs/promises')
  const out = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  expect(out.rows).toHaveLength(3)
  expect(out.iterations).toBe(64)
  expect(out.seed).toBe(617)
  const winner = out.rows.find((x: { index: number }) => x.index !== 0)
  const replay = await request.post('/api/attempt', {
    data: { profile: winner.profile, seed: out.seed, index: 23 },
  })
  expect((await replay.json()).total).toBe(winner.series.totals[23])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await ranking.getByRole('button', { name: 'Взять сборку' }).first().click()
  await expect(page.getByTestId('total')).toHaveText(
    winner.series.baseline.toLocaleString('ru-RU', { maximumFractionDigits: 0, useGrouping: 'always' }),
  )
})
test('saved comparison of two identical profiles ties on every attempt and disables pairs for unequal conditions', async ({
  page,
}) => {
  await boot(page)
  await page.getByRole('button', { name: 'Сохранить сборку' }).click()
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await page.getByRole('button', { name: 'Варианты', exact: true }).click()
  await page.getByText('Сравнить в серии боёв').click()
  await page.getByLabel('Боёв на сборку').selectOption('64')
  await page.getByRole('button', { name: 'Сравнить в серии', exact: true }).click()
  await expect(page.getByText('Лучше в 0 из 64 · поровну 64')).toBeVisible({ timeout: 15000 })
  await page.getByLabel('Начальное число').fill('0')
  await expect(page.getByRole('region', { name: 'Результаты серий' })).toHaveCount(0)
  await page.getByLabel('Использовать текущие условия боя для всех команд').uncheck()
  await expect(page.getByText('Сравнить в серии боёв')).toHaveCount(0)
})
test('sample series and replay a specific fight on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await boot(page)
  await page.getByText('Серия боёв', { exact: true }).click({ timeout: 3000 })
  const seed = page.getByLabel('Начальное число', { exact: true })
  await seed.fill('4294967296')
  await page.getByRole('button', { name: 'Запустить серию' }).click()
  await expect(seed).toBeFocused()
  await seed.fill('107')
  await page.getByLabel('Число боёв').selectOption('64')
  const results = page.waitForResponse((r) => r.url().endsWith('/api/trials'))
  await page.getByRole('button', { name: 'Запустить серию' }).click()
  const series = await (await results).json()
  expect(series.totals.length).toEqual(64)
  expect(series.seed).toEqual(107)
  await expect(page.getByRole('group', { name: 'Распределение урона' }).getByRole('button')).toHaveCount(
    series.histogram.length,
  )
  await page.getByLabel('Порог урона в серии').fill('1')
  await expect(page.getByText('64 из 64 · 100%')).toBeVisible()
  const fight = page.waitForResponse((r) => r.url().endsWith('/api/attempt'))
  await page.getByRole('button', { name: 'Лучший бой' }).click()
  const attempt = await (await fight).json()
  expect(attempt.search.index).toEqual(series.maximum)
  expect(attempt.total).toEqual(Math.max(...series.totals))
  const dialog = page.getByRole('dialog')
  await expect(dialog).toHaveAccessibleName('Бой №' + (series.maximum + 1))
  await expect(dialog.getByRole('heading', { name: 'Хронология' })).toBeVisible()
  expect(await dialog.evaluate((node) => node.scrollWidth <= node.clientWidth)).toBeTruthy()
  await page.keyboard.press('Escape')
  await page.getByLabel('Номер попытки').fill('2')
  await page.getByRole('button', { name: 'Открыть бой' }).click()
  await expect(dialog).toHaveAccessibleName('Бой №2')
  await dialog.getByRole('button', { name: 'Сверить с игрой' }).click()
  const lab = page.getByRole('dialog', { name: 'Сверка с игрой' })
  await expect(lab).toContainText('Бой №2 · 107')
  await lab.getByLabel('Число в игре').fill('0')
  await lab.getByRole('button', { name: 'Добавить замер' }).click()
  const file = page.waitForEvent('download')
  await lab.getByRole('button', { name: 'Скачать замеры' }).click()
  const { readFile } = await import('node:fs/promises')
  const raw = await readFile(await (await file).path())
  const data = JSON.parse(raw.toString())
  expect(data.attempt).toEqual({ seed: 107, index: 1 })
  const replay = page.waitForResponse((r) => r.url().endsWith('/api/attempt'))
  await lab
    .locator('input[type=file]')
    .setInputFiles({ name: 'fight.json', mimeType: 'application/json', buffer: raw })
  expect((await (await replay).json()).total).toBe(series.totals[1])
  await expect(lab).toContainText('Повторный расчёт')
  await page.keyboard.press('Escape')
  await expect(dialog).toHaveAccessibleName('Бой №2')
  await expect(page.locator('body')).toHaveCSS('overflow', 'hidden')
  await page.keyboard.press('Escape')
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy()
})
test('the editor previews new gear before simulating and links to the right public guide', async ({
  page,
}) => {
  await boot(page)
  await page.getByRole('button', { name: 'Настроить Зеле' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('link', { name: /Prydwen/ })).toHaveAttribute('href', /characters\/seele\/$/)
  const tab = dialog.getByRole('button', { name: 'Характеристики', exact: true })
  await tab.click()
  const atk = dialog.getByLabel('Сила атаки', { exact: true })
  await expect(atk).toHaveAttribute('placeholder', /\d/)
  const previous = await atk.getAttribute('placeholder')
  await dialog.getByRole('button', { name: 'Следы', exact: true }).click()
  await expect(dialog.getByText('Малые следы · 10 из 10')).toBeVisible()
  await dialog.getByRole('checkbox', { name: /^10 · Атака/ }).uncheck()
  await expect(dialog.getByText('Малые следы · 9 из 10')).toBeVisible()
  await tab.click()
  await expect(atk).toHaveAttribute('placeholder', /\d/)
  await expect(atk).not.toHaveAttribute('placeholder', previous!)
  await dialog.getByRole('button', { name: 'Следы', exact: true }).click()
  await expect(dialog.getByText('Малые следы · 9 из 10')).toBeVisible()
  await dialog.getByRole('button', { name: 'Открыть все малые следы' }).click()
  await tab.click()
  await expect(atk).toHaveAttribute('placeholder', previous!)
  await dialog.getByRole('button', { name: 'Сборка', exact: true }).click()
  await dialog.getByRole('button', { name: 'Снять конус' }).click()
  await tab.click()
  await expect(atk).toHaveAttribute('placeholder', /\d/)
  await expect(atk).not.toHaveAttribute('placeholder', previous!)
  await dialog.getByText('Из чего складываются характеристики').click()
  await expect(dialog.getByRole('table', { name: 'Статы от экипировки' })).toBeVisible()
})
test('lineup filters available heroes, ranks the whole team and reproduces the selected result', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 850 })
  await boot(page)
  await page.getByRole('button', { name: 'Улучшить', exact: true }).click()
  await page.getByRole('button', { name: 'Другой союзник', exact: true }).click()
  await page.getByLabel('Имя для замены').fill('Фэйсяо')
  await expect(page.getByText('Вариантов · 1', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Сравнить варианты' }).click()
  const candidate = page.locator('.candidate').filter({ hasText: 'Фэйсяо' })
  const value = await candidate.locator('.num b').innerText()
  await candidate.getByRole('button', { name: 'Применить' }).click()
  await expect(page.getByRole('button', { name: 'Настроить Фэйсяо' })).toBeVisible()
  await expect(page.getByTestId('total')).toHaveText(value)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
})
test('upgrade comparison shows reachable levels and applies a selected eidolon on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await boot(page)
  await page.getByRole('button', { name: 'Улучшить', exact: true }).click()
  await page.getByRole('button', { name: 'Уровни и эйдолоны', exact: true }).click()
  await expect(page.getByText('Вариантов · 2', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Все уровни', exact: true }).click()
  await expect(page.getByText('Вариантов · 10', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Сравнить варианты' }).click()
  const change = page.locator('.candidate').filter({ hasText: 'Эйдолон · E0 → E3' })
  await expect(change).toContainText('Навык +2')
  const value = await change.locator('.num b').innerText()
  await change.getByRole('button', { name: 'Применить' }).click()
  await expect(page.getByTestId('total')).toHaveText(value)
  await page.getByRole('button', { name: 'Настроить Зеле' }).click()
  await expect(page.getByRole('button', { name: 'E3', exact: true })).toHaveAttribute('aria-pressed', 'true')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})
test('multi-layer template and edited bars set the total Toughness on the chart', async ({ page }) => {
  await boot(page)
  await page.getByLabel('Противник', { exact: true }).selectOption({ label: 'Хор гармонии' })
  await expect(page.getByText('Ур. 95 · 3×60 стойкости')).toBeVisible()
  await page.getByRole('button', { name: 'Параметры боя', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Число полос')).toHaveValue('3')
  await dialog.getByLabel('Стойкость полосы').fill('36')
  await dialog.getByLabel('Число полос').fill('9')
  await expect(dialog.getByText(/Всего 324 стойкости/)).toBeVisible()
  await dialog.getByRole('button', { name: 'Готово' }).click()
  await page.getByRole('button', { name: 'Рассчитать', exact: true }).click()
  await page.getByRole('button', { name: 'Стойкость', exact: true }).click()
  const bar = page.getByRole('slider', { name: 'Стойкость основной цели по времени' })
  await bar.press('Home')
  await expect(bar).toHaveAttribute('aria-valuetext', '0 AV · 324')
})
test('target references distinguish level-dependent numbers, immunity and the time objective', async ({
  page,
}) => {
  await boot(page)
  await page.getByRole('button', { name: 'Параметры боя', exact: true }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByLabel('Скорость', { exact: true })).toHaveValue('158.4')
  await expect(dialog.getByLabel('Заморозка', { exact: true })).toHaveValue('100')
  await expect(dialog.getByLabel('Связывание', { exact: true })).toHaveValue('')
  await dialog.getByText('Справочные параметры · ур. 95').click()
  await dialog.getByRole('button', { name: 'Подставить HP' }).click()
  await expect(dialog.getByLabel('Макс. HP цели')).toHaveValue('520243')
  await dialog.getByRole('button', { name: 'Искать по сумме HP' }).click()
  await expect(dialog.getByLabel('Целевой урон')).toHaveValue('520243')
  await dialog.getByLabel('Уровень', { exact: true }).fill('60')
  await expect(dialog.getByLabel('Скорость', { exact: true })).toHaveValue('158.4')
  await dialog.getByRole('button', { name: 'Взять скорость и сопротивления эффектам' }).click()
  await expect(dialog.getByLabel('Скорость', { exact: true })).toHaveValue('120')
  await expect(dialog.getByLabel('Сопротивление эффектам', { exact: true })).toHaveValue('4')
  for (const [level, spd] of [
    ['65', '120'],
    ['66', '132'],
  ]) {
    await dialog.getByLabel('Уровень', { exact: true }).fill(level)
    await dialog.getByRole('button', { name: 'Взять скорость и сопротивления эффектам' }).click()
    await expect(dialog.getByLabel('Скорость', { exact: true })).toHaveValue(spd)
  }
  await dialog.getByRole('button', { name: 'Готово' }).click()
  await page.getByRole('button', { name: 'Рассчитать', exact: true }).click()
  await expect(page.getByLabel('Время до цели', { exact: true })).toContainText('AV')
})
test('time-to-target optimizes the rotation, traces the first hit, ranks and replays attempts', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await boot(page)
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await page.getByRole('button', { name: 'Все параметры боя' }).click()
  await page.getByLabel('Цель поиска', { exact: true }).selectOption('time')
  await page.getByLabel('Целевой урон', { exact: true }).fill('100000')
  await page.getByRole('button', { name: 'Готово' }).click()
  await page.getByRole('button', { name: 'Рассчитать', exact: true }).click()
  await expect(page.getByLabel('Время до цели', { exact: true })).toContainText('AV')
  await page.getByText('Серия боёв', { exact: true }).click()
  await page.getByLabel('Число боёв').selectOption('64')
  await page.getByRole('button', { name: 'Запустить серию' }).click()
  await expect(page.getByLabel('Достижение цели по циклам')).toBeVisible()
  await page.getByRole('button', { name: 'Самый быстрый бой' }).click()
  await expect(page.getByRole('dialog').getByLabel('Время до цели', { exact: true })).toContainText('AV')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Улучшить', exact: true }).click()
  await page.getByRole('button', { name: 'Сравнить варианты' }).click()
  await expect(page.getByText('Рейтинг по времени')).toBeVisible()
  const candidate = page.locator('.candidate').filter({ hasText: 'Применить' }).first()
  const value = await candidate.getByTestId('target-av').innerText()
  await candidate.getByRole('button', { name: 'Применить' }).click()
  await expect(page.getByLabel('Время до цели', { exact: true })).toContainText(value)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
})
test('team simulation, cycle change, edit and timeline', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  await boot(page)
  const first = await page.getByTestId('total').textContent()
  await page.getByLabel('Циклы', { exact: true }).selectOption('1')
  await page.getByRole('button', { name: 'Рассчитать', exact: true }).click()
  await expect(page.getByTestId('total')).not.toHaveText(first!)
  await page.getByRole('button', { name: 'Настроить Зеле' }).click()
  await page.getByRole('button', { name: 'E2', exact: true }).click()
  await page.getByRole('button', { name: 'Готово' }).click()
  await expect(page.getByRole('button', { name: 'Настроить Зеле' })).toContainText('E2')
  await page.getByRole('button', { name: 'Рассчитать', exact: true }).click()
  await page.getByRole('button', { name: 'Журнал', exact: true }).click()
  await expect(page.getByText('Очки навыков', { exact: true }).first()).toBeVisible()
  await page.getByTestId('hit-detail').first().click()
  await expect(page.getByText('Множитель защиты').first()).toBeVisible()
  expect(errors).toEqual([])
})
test('rank, apply, save and compare with baseline', async ({ page }) => {
  await boot(page)
  await page.getByRole('button', { name: 'Сохранить сборку' }).click()
  await page.getByLabel('Название сборки').fill('Моя база')
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await page.getByRole('button', { name: 'Улучшить', exact: true }).click()
  await page.getByRole('button', { name: 'Сравнить варианты' }).click()
  await expect(page.locator('.candidate').getByText('Исходная сборка', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Применить', exact: true }).first().click()
  await expect(page.getByTestId('total')).toBeVisible()
  await page.getByRole('button', { name: 'Варианты', exact: true }).click()
  await expect(page.getByText('Моя база', { exact: true }).first()).toBeVisible()
  await page.getByLabel('Порог урона команды').fill('100000')
  await expect(page.getByText(/Порог достигнут/)).toHaveCount(2)
  await page.getByText('Разобрать отличия', { exact: true }).click()
  await expect(page.getByRole('table', { name: 'Урон по циклам' })).toBeVisible()
  await expect(page.getByText('Вклад героев', { exact: true })).toBeVisible()
  await page.getByLabel('Порог урона команды').fill('900000000')
  await expect(page.getByText('Порог не достигнут', { exact: true })).toHaveCount(2)
  await page.getByLabel('Использовать текущие условия боя для всех команд').uncheck()
  await expect(page.getByText('Разобрать отличия', { exact: true })).toHaveCount(0)
  await page.reload()
  await page.getByRole('button', { name: 'Варианты', exact: true }).click()
  await expect(page.getByText('Моя база', { exact: true }).first()).toBeVisible()
})
test('download profile, reject corrupted JSON and restore', async ({ page }) => {
  await boot(page)
  const file = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Выгрузить профиль' }).click()
  const path = await (await file).path()
  await page.getByRole('button', { name: 'Импорт', exact: true }).click()
  const input = page.getByLabel('Файл JSON')
  await input.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{') })
  await expect(page.getByRole('alert').first()).toBeVisible()
  await input.setInputFiles(path!)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByTestId('total')).toBeVisible()
})
test('phone layout, help and manual rotation', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await boot(page)
  const fits = async () =>
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await fits()
  await page.getByRole('button', { name: 'Настроить Зеле' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Ротация', exact: true }).click()
  await page.getByRole('group', { name: 'Стратегия' }).getByRole('button', { name: 'Своя цепочка' }).click()
  await page.getByLabel('Цепочка действий').fill('EAA')
  await page.getByRole('button', { name: 'Готово' }).click()
  await page.getByRole('button', { name: 'Справка', exact: true }).click()
  await expect(page.getByText('Как считается урон')).toBeVisible()
  await page.getByText(/Записи боёв и лечение/).click()
  const skill = page.getByRole('table', { name: 'Навык Эона ★ Ахи · 4.7' })
  await expect(skill.getByText('5 → 4 → 5')).toHaveCount(2)
  await expect(page.getByRole('link', { name: 'Запись игрока' })).toHaveCount(5)
  await expect(page.getByRole('table', { name: /Цзин Юань · доли/ })).toContainText(
    /38\s793 → 29\s095 → 29\s095/,
  )
  await expect(page.getByRole('table', { name: /Светлячок · таймер/ })).toContainText('143 → 158 → 172 → 186')
  await expect(page.getByRole('table', { name: /Потеря HP за атаку/ })).toContainText(/155\s026,07/)
  await expect(page.getByRole('table', { name: /Время хода врагов/ })).toContainText('5,74')
  await expect(page.getByRole('link', { name: 'Запись боя · 11:00' })).toHaveAttribute(
    'href',
    /Pj-qQj8woVw&t=660s/,
  )
  await expect(page.getByRole('table', { name: /Взрыв жаложука/ })).toContainText(/496\s646,87/)
  await expect(page.getByRole('link', { name: 'Запись боя · 3:30' })).toHaveAttribute(
    'href',
    /seEiMyfS7TI&t=210s/,
  )
  await expect(page.getByRole('table', { name: /Гиацина E1S1/ })).toContainText(/1\s615,78/)
  await fits()
  await page.locator('summary').filter({ hasText: 'Сверка с примерами' }).click()
  const table = page.getByRole('table', { name: 'Проверка механик' })
  await expect(table.locator('tbody').getByRole('row')).toHaveCount(46)
  await expect(table.getByRole('link', { name: '17173 · Miyoushe' })).toHaveCount(5)
  await expect(table.getByRole('row').filter({ hasText: 'Хор · общий щит за 17 слоёв' })).toContainText(
    /42\s456/,
  )
  await expect(table.getByRole('link', { name: 'HoYoLAB · Nable' })).toHaveCount(9)
  await expect(table.getByRole('link', { name: 'KQM · DaitoByte' })).toHaveCount(2)
  await expect(table.getByText('Сюэи · суперпробитие')).toBeVisible()
  await expect(table.getByRole('link', { name: 'Prydwen' })).toHaveCount(9)
  const observed = page.getByRole('region', { name: 'Расхождение с игрой' })
  await expect(observed).toContainText(/2\s842/)
  await expect(observed).toContainText(/2\s837,59/)
  await expect(observed).toContainText(/3\s635/)
  await expect(observed).toContainText(/3\s633,83/)
  await observed.getByText('Яо Гуан · исходные данные').click()
  await expect(observed.getByRole('link', { name: 'Характеристики в бою' })).toHaveAttribute(
    'href',
    /AVkeHjbtvdlyEbj/,
  )
  await observed.getByText('Зеле · Связывание, 5 слоёв · исходные данные').click()
  await expect(observed.getByText(/Круизом по галактике/)).toBeVisible()
  await expect(observed.getByRole('link', { name: 'Скриншот Яо Гуан' })).toHaveAttribute(
    'href',
    /i\.17173cdn\.com/,
  )
  await expect(observed.getByRole('link', { name: 'Скриншот Дань Хэна' })).toHaveAttribute(
    'href',
    /upload-os-bbs\.hoyolab\.com/,
  )
  for (const name of [
    'Тинъюнь · до пробития',
    'Тинъюнь · после пробития',
    'Тинъюнь · слабость к электро',
    'Цинцюэ · до пробития',
    'Цинцюэ · слабость к кванту',
    'Сервал · Шок',
    'Хук · Горение',
    'Сампо · два слоя Выветривания',
    'Сушан · Кровотечение от пробития',
  ]) {
    await table.getByText(name, { exact: true }).click()
  }
  await expect(table.getByRole('link', { name: 'Скриншот боя' })).toHaveCount(9)
  await expect(table.locator('a[href$="/damage_4.webp"]')).toBeVisible()
  await expect(table.getByRole('link', { name: 'KQM', exact: true })).toHaveCount(6)
  await expect(table.getByRole('link', { name: 'HSR Wiki' })).toHaveCount(3)
  await expect(table.locator('.miss')).toHaveCount(0)
  await expect(table.getByText('Мемо · заряд от действий Кирены')).toBeVisible()
  await fits()
})
test('scanner items stay local and equipped items can be optimized', async ({ page }) => {
  const requests: string[] = []
  page.on('request', (req) => {
    if (req.method() === 'POST') requests.push(req.postData() || '')
  })
  await boot(page)
  const relics = [
    ['102', 'Head', 'HP'],
    ['102', 'Hands', 'ATK'],
    ['114', 'Body', 'CRIT Rate'],
    ['114', 'Feet', 'SPD'],
    ['309', 'Planar Sphere', 'Quantum DMG Boost'],
    ['309', 'Link Rope', 'Energy Regeneration Rate'],
    ['108', 'Body', 'CRIT Rate'],
  ].map(([set_id, slot, mainstat], i) => ({
    set_id,
    slot,
    mainstat,
    rarity: 5,
    level: 15,
    location: i === 6 ? '' : '1102',
    lock: false,
    discard: false,
    _uid: 'r' + i,
    substats: [
      { key: 'DEF', value: 33 },
      { key: 'ATK_', value: 8.6 },
      { key: 'CRIT DMG_', value: 11 },
      { key: 'Effect RES_', value: 6.9 },
    ],
  }))
  relics[0].substats[0] = { key: 'SPD', value: 4 }
  const file = {
    source: 'HSR-Scanner',
    version: 4,
    metadata: { uid: 'NOT_SENT_884643232' },
    relics,
    characters: [],
    light_cones: [],
  }
  await page.getByRole('button', { name: 'Импорт', exact: true }).click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'scanner.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  })
  const range = page.getByLabel('Скорость на реликвиях')
  await expect(range).toHaveValue('low')
  await range.selectOption('high')
  await page.getByRole('button', { name: 'Открыть подбор' }).click()
  await expect(page.getByText(/В инвентаре 7 вещей/)).toBeVisible()
  await page.getByText(/Экипировка героя из файла/).click()
  await page.getByRole('button', { name: 'Надеть из файла' }).click()
  await expect(page.getByRole('button', { name: 'Настроить Зеле' })).toContainText('Без конуса')
  await page.getByRole('button', { name: 'Улучшить', exact: true }).click()
  await page.getByText('Комплекты и закрепление слотов', { exact: true }).click()
  await page.getByLabel('Первая пара').selectOption('102')
  await page.getByLabel('Вторая пара').selectOption('102')
  await expect(page.getByRole('button', { name: 'Сравнить варианты' })).toBeDisabled()
  await page.getByLabel('Вторая пара').selectOption('114')
  await page.getByLabel('Планарная пара').selectOption('309')
  await expect(page.getByText(/Подходит только текущая сборка/)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Сравнить варианты' })).toBeDisabled()
  await page.getByRole('button', { name: 'Сбросить фильтры', exact: true }).click()
  await page.getByRole('button', { name: 'Закрепить · Тело' }).click()
  await expect(page.getByText(/Подходит только текущая сборка/)).toBeVisible()
  await page.getByRole('button', { name: 'Закрепить · Тело' }).click()
  await expect(page.getByText('Вариантов · 1', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Сравнить варианты' }).click()
  await expect(page.getByRole('button', { name: 'Применить', exact: true })).toHaveCount(1)
  await page.getByText('Влияние скрытой скорости', { exact: true }).click()
  await page.getByRole('button', { name: 'Проверить замену' }).click()
  const sensitivity = page.getByTestId('speed-result')
  await expect(sensitivity).toContainText('Все 4 сценария')
  await expect(sensitivity).toContainText('Голова')
  const download = page.waitForEvent('download')
  await sensitivity.getByRole('button', { name: 'С заменой · JSON' }).click()
  const { readFile } = await import('node:fs/promises')
  const exportData = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  const replay = await page.request.post('/api/simulate', { data: { profile: exportData } })
  await expect(sensitivity).toContainText(
    ((await replay.json()).total as number).toLocaleString('ru-RU', {
      maximumFractionDigits: 1,
      useGrouping: 'always',
    }),
  )
  await page.getByText('Минимум характеристик до боя', { exact: true }).click()
  await page.getByLabel('Скорость от').fill('450')
  await expect(page.getByRole('button', { name: 'Применить', exact: true })).toHaveCount(0)
  await expect(page.getByText('Исходная сборка', { exact: true })).toBeVisible()
  await page.getByLabel('Скорость от').fill('100')
  await expect(page.getByRole('button', { name: 'Применить', exact: true })).toHaveCount(1)
  await page.getByRole('button', { name: 'Применить', exact: true }).first().click()
  await expect(page.getByTestId('total')).toBeVisible()
  expect(requests.some((r) => r.includes('"spd":4.9'))).toBe(true)
  expect(
    requests.some(
      (r) => r.includes('NOT_SENT_884643232') || r.includes('HSR-Scanner') || r.includes('speedBounds'),
    ),
  ).toBe(false)
})
test('all presets, controls for conditions and stat weights, no browser errors', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', (err) => errors.push(err.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text().slice(0, 150))
  })
  const catalog = page.waitForResponse((r) => r.url().endsWith('/api/catalog'))
  const simulated = () => page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  const initial = simulated()
  await boot(page)
  const { presets } = await (await catalog).json()
  expect(presets.length).toBeGreaterThan(1)
  expect((await initial).request().postDataJSON().profile.team).toEqual(presets[0].profile.team)
  for (const preset of presets.slice(1)) {
    const pending = simulated()
    await pickPreset(page, preset.name)
    const result = await pending
    expect(result.ok(), preset.name).toBeTruthy()
    expect(result.request().postDataJSON().profile.team, preset.name).toEqual(preset.profile.team)
  }
  await page.getByRole('button', { name: 'Все параметры боя' }).click()
  await page.getByLabel('Использовать техники перед боем').check()
  await page.getByRole('button', { name: 'Уже пробит' }).click()
  await page.getByRole('button', { name: 'Готово' }).click()
  await page.getByRole('button', { name: 'Рассчитать', exact: true }).click()
  await expect(page.getByText(/Включены поддерживаемые эффекты техник/)).toBeVisible()
  await page.getByRole('button', { name: 'Улучшить', exact: true }).click()
  await page.getByRole('button', { name: 'Вес характеристик' }).click()
  await page.getByRole('button', { name: 'Рассчитать веса' }).click()
  await expect(page.getByText('Прирост от усиления')).toBeVisible()
  expect(errors).toEqual([])
})
test('offline Enka showcase builds a team with exact rolls, no identifiers leave browser', async ({
  page,
}) => {
  const posts: string[] = []
  page.on('request', (r) => {
    if (r.method() === 'POST') posts.push(r.postData() || '')
  })
  await boot(page)
  const hero = {
    avatarId: 1102,
    level: 80,
    rank: 2,
    promotion: 6,
    skillTreeList: [1, 2, 3, 4, 7, 101, 102, 103, 201, 202, 203, 204, 205, 206, 207, 208, 209, 210].map(
      (v, i) => ({ pointId: 1102000 + v, level: [6, 10, 9, 8][i] ?? 1 }),
    ),
    equipment: { tid: 23001, level: 80, promotion: 6, rank: 3 },
    relicList: [61081, 61082, 61083, 61084, 63095, 63096].map((tid, i) => ({
      tid,
      mainAffixId: [1, 1, 4, 3, 9, 2][i],
      type: i + 1,
      level: 15,
      subAffixList: [
        { affixId: 7, cnt: 2, step: 1 },
        { affixId: 3, cnt: 2 },
        { affixId: 9, cnt: 3, step: 1 },
        { affixId: 4, cnt: 1, step: 2 },
      ],
    })),
  }
  const file = {
    detailInfo: { avatarDetailList: [hero], nickname: 'DEMO_NOT_SHARED', uid: 'DEMO_NOT_SHARED' },
  }
  await page.getByRole('button', { name: 'Импорт', exact: true }).click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'enka.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  })
  const pick = page.getByRole('button', { name: 'В отряд · Зеле' })
  await expect(pick).toBeVisible({ timeout: 2500 })
  await expect(page.locator('.import-notes')).toContainText('Novaflare — Зеле')
  await pick.click()
  const response = page.waitForResponse((r) => r.url().endsWith('/simulate'))
  await page.getByRole('button', { name: 'Собрать отряд' }).click()
  expect((await response).ok()).toBe(true)
  await expect(page.getByRole('button', { name: 'Настроить Зеле' })).toContainText('E2 S3')
  await expect(page.getByRole('button', { name: 'Добавить героя' })).toBeVisible()
  await page.getByRole('button', { name: 'Настроить Зеле' }).click()
  await expect(page.getByText(/Проверьте, что в игре включено усиление/)).toBeVisible()
  expect(posts.join('')).toContain('"spd":4.3')
  expect(posts.join('')).not.toContain('DEMO_NOT_SHARED')
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('DEMO_NOT_SHARED')
})
test('UID lookup is opt-in and shows upstream errors without storing an identifier', async ({ page }) => {
  let count = 0
  await page.route('**/api/showcase', async (route) => {
    count++
    expect(route.request().postDataJSON()).toEqual({ uid: '123456789' })
    await route.fulfill({ status: 404, json: { error: 'Витрина недоступна.' } })
  })
  await boot(page)
  await page.getByRole('button', { name: 'Импорт', exact: true }).click()
  await page.getByText('Загрузить открытую витрину по UID').click()
  const input = page.getByLabel('UID Honkai: Star Rail')
  const submit = page.getByRole('button', { name: 'Загрузить', exact: true })
  await input.fill('12-abc')
  await expect(submit).toBeDisabled()
  await input.fill('123456789')
  expect(count).toBe(0)
  await submit.click()
  await expect(page.getByRole('alert')).toHaveText('Витрина недоступна.')
  expect(count).toBe(1)
  await page.getByRole('button', { name: 'Закрыть', exact: true }).click()
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('123456789')
})
test('speed graph uses real simulations and applies a selected point', async ({ page }) => {
  await boot(page)
  await page.getByRole('button', { name: 'Улучшить', exact: true }).click()
  await page
    .getByRole('navigation', { name: 'Что улучшаем' })
    .getByRole('button', { name: 'Скорость', exact: true })
    .click()
  await page.getByLabel('От скорости').fill('133')
  await page.getByLabel('До скорости').fill('135')
  await page.getByLabel('Шаг скорости').selectOption('0.1')
  await page.getByRole('button', { name: 'Построить график' }).click()
  await expect(page.getByRole('img', { name: 'Урон отряда по скорости' })).toBeVisible()
  const slider = page.getByLabel('Точка графика')
  await slider.focus()
  await slider.press('Home')
  await slider.press('ArrowRight')
  await expect(page.getByTestId('selected-spd')).toContainText('133,1')
  const response = page.waitForResponse((r) => r.url().endsWith('/simulate'))
  await page.getByRole('button', { name: 'Применить скорость' }).click()
  const result = await (await response).json()
  expect(result.panels[0].spd).toBe(133.1)
  await expect(page.getByText(/заданные вручную характеристики/)).toBeVisible()
})
test('incoming attack opt-in shows an HP and energy receipt', async ({ page }) => {
  await boot(page)
  await page.getByRole('button', { name: 'Параметры боя', exact: true }).click()
  await page.getByRole('button', { name: 'Без пробития' }).click()
  await page.getByLabel('Кого атакует').selectOption('first')
  await page.getByLabel('Потеря HP').fill('12.5')
  await page.getByLabel('Энергия за удар').fill('10')
  await page.getByRole('button', { name: 'Готово' }).click()
  await page.getByRole('button', { name: 'Рассчитать', exact: true }).click()
  await page.getByRole('button', { name: 'Журнал', exact: true }).click()
  await page.getByText('Атака противника', { exact: true }).first().click()
  await expect(page.getByText('HP 100% → 87,5%').first()).toBeVisible()
  await expect(page.getByText(/Энергия [0-9,]+ →/).first()).toBeVisible()
})

test('all four set search modes and a filtered 2 + 2 comparison, apply and export', async ({ page }) => {
  await boot(page)
  await page.getByRole('button', { name: 'Улучшить', exact: true }).click()
  await page.getByRole('button', { name: 'Комплекты', exact: true }).click()
  const mode = page.getByLabel('Что сравнить')
  await expect(page.getByText('Вариантов · 33', { exact: true })).toBeVisible()
  await mode.selectOption('planar')
  await expect(page.getByText('Вариантов · 29', { exact: true })).toBeVisible()
  await mode.selectOption('both')
  await expect(page.getByText(/Вариантов · 1\s019/)).toBeVisible()
  await mode.selectOption('split')
  await expect(page.getByText('Вариантов · 561', { exact: true })).toBeVisible()
  await page.getByText('Пещерные · 34 из 34').click()
  await page.getByRole('button', { name: 'Снять выбор' }).click()
  await expect(page.getByRole('button', { name: 'Сравнить варианты' })).toBeDisabled()
  const check = page.locator('.set-list input')
  for (const n of [1, 7, 8]) await check.nth(n).check()
  await expect(page.getByText('Вариантов · 3', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Сравнить варианты' }).click()
  await expect(page.getByRole('button', { name: 'Применить', exact: true })).toHaveCount(3)
  const file = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Рейтинг JSON' }).click()
  const { readFile } = await import('node:fs/promises')
  const comparison = JSON.parse(await readFile(await (await file).path(), 'utf-8'))
  expect(comparison.rows).toHaveLength(4)
  expect(
    comparison.rows.filter((x: { m: { relics: { pair?: string[] } } }) => x.m.relics.pair?.length === 2),
  ).toHaveLength(3)
  const simulation = page.waitForResponse((r) => r.url().endsWith('/simulate'))
  await page.getByRole('button', { name: 'Применить', exact: true }).first().click()
  expect((await (await simulation).json()).total).toEqual(
    comparison.rows.find((x: { index: number }) => x.index >= 0).total,
  )
  await page.getByRole('button', { name: 'Настроить Зеле' }).click()
  await expect(page.getByLabel('Два пещерных комплекта по 2 предмета')).toBeChecked()
  await expect(page.getByRole('button', { name: /^Пещерный комплект 1/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /^Пещерный комплект 2/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Импорт', exact: true }).click()
  await page.getByLabel('Файл JSON').setInputFiles(await (await file).path())
  await page.getByLabel('Строка рейтинга').selectOption('3')
  const reloaded = page.waitForResponse((r) => r.url().endsWith('/simulate'))
  await page.getByRole('button', { name: 'Открыть и пересчитать' }).click()
  expect((await (await reloaded).json()).total).toBe(comparison.rows[3].total)
})

test('cone ranks and missing inventory are explicit on a narrow screen', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await boot(page)
  await page.getByRole('button', { name: 'Улучшить', exact: true }).click()
  await page.getByRole('button', { name: 'Световой конус', exact: true }).click()
  await page.getByRole('button', { name: 'Из инвентаря', exact: true }).click()
  await expect(page.getByText('Загрузите JSON инвентаря', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Все конусы', exact: true }).click()
  await page.getByLabel('Наложение для сравнения').selectOption('5')
  await page.getByLabel('Редкость').selectOption('5')
  await page.getByRole('button', { name: 'Сравнить варианты' }).click()
  await expect(page.getByText(/5★ .* · S5/).first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('invalid numbers retain their draft and block committing a different value', async ({ page }) => {
  await boot(page)
  await page.getByRole('button', { name: 'Все параметры боя' }).click()
  const invalid = page.getByRole('spinbutton', { name: 'Ширина поиска' })
  await invalid.fill('40')
  await page.getByRole('button', { name: 'Готово' }).click()
  await expect(invalid).toHaveValue('40')
  await expect(invalid).toBeFocused()
  await expect(invalid).toHaveAttribute('aria-invalid', 'true')
  await invalid.fill('8')
  await page.getByRole('button', { name: 'Готово' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.getByRole('button', { name: 'Улучшить', exact: true }).click()
  await page
    .getByRole('navigation', { name: 'Что улучшаем' })
    .getByRole('button', { name: 'Скорость', exact: true })
    .click()
  await page.getByLabel('От скорости').fill('501')
  await page.getByRole('button', { name: 'Построить график' }).click()
  await expect(page.getByLabel('От скорости')).toBeFocused()
})
test('inspect combat buffs and move between coincident resource events at mobile width', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 820 })
  await boot(page)
  await page.getByRole('button', { name: 'ОН', exact: true }).click()
  const points = page.getByRole('slider', { name: 'Очки навыков по времени' })
  await points.press('Home')
  await expect(points).toHaveAttribute('aria-valuetext', '0 AV · 3')
  await points.press('ArrowRight')
  await expect(points).toHaveAttribute('aria-valuenow', '1')
  await page.getByRole('button', { name: 'Стойкость', exact: true }).click()
  const bar = page.getByRole('slider', { name: 'Стойкость основной цели по времени' })
  await bar.press('End')
  await expect(bar).toHaveAttribute('aria-valuetext', /^350 AV/)
  await page.getByRole('button', { name: 'Журнал' }).click()
  await page.getByTestId('hit-detail').first().click()
  await expect(page.getByText('Характеристики в бою').first()).toBeVisible()
  const effects = page.locator('.timeline details[open] .modifiers summary').first()
  await effects.click()
  await expect(page.locator('.modifiers[open] th').first()).toHaveText('Источник')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(375)
  await page.getByRole('button', { name: 'Ротация', exact: true }).click()
  await expect(page.getByText(/Энергия · цена 120 · лимит 120/)).toBeVisible()
})

test('priorities and manually timed ultimates survive a JSON round trip', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 840 })
  await boot(page)
  await page.getByRole('button', { name: 'Настроить Зеле' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Ротация', exact: true }).click()
  await dialog
    .getByRole('group', { name: 'Стратегия' })
    .getByRole('button', { name: 'Правила приоритета' })
    .click()
  await dialog.getByLabel('Порог 1').fill('2')
  await dialog.getByRole('button', { name: 'Добавить правило' }).click()
  await dialog.getByLabel('Условие 2').selectOption('turn')
  await dialog.getByLabel('Действие 2').selectOption('A')
  await dialog.getByRole('button', { name: 'Поднять правило 2' }).click()
  await dialog
    .getByRole('group', { name: 'Сверхспособность' })
    .getByRole('button', { name: 'После своего хода' })
    .click()
  expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBeTruthy()
  await dialog.getByRole('button', { name: 'Готово' }).click()
  const sim = page.waitForResponse((r) => r.url().endsWith('/simulate'))
  await page.getByRole('button', { name: 'Рассчитать', exact: true }).click()
  const report = await (await sim).json()
  expect(report.rotation['1102'].split(' ')[0]).toEqual('A')
  const d = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Выгрузить профиль' }).click()
  const path = await (await d).path()
  await page.getByRole('button', { name: 'Импорт', exact: true }).click()
  await page.getByLabel('Файл JSON').setInputFiles(path)
  await page.getByRole('button', { name: 'Настроить Зеле' }).click()
  await dialog.getByRole('button', { name: 'Ротация', exact: true }).click()
  await expect(dialog.getByLabel('Условие 1')).toHaveValue('turn')
  await expect(dialog.getByLabel('Порог 2')).toHaveValue('2')
  await expect(
    dialog
      .getByRole('group', { name: 'Сверхспособность' })
      .getByRole('button', { name: 'После своего хода' }),
  ).toHaveAttribute('aria-pressed', 'true')
})

test('individual target damage and toughness are inspectable at mobile width', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 790 })
  await boot(page)
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await page.getByLabel('Цели', { exact: true }).selectOption('5')
  await page.getByRole('button', { name: 'Рассчитать', exact: true }).click()
  await page.getByRole('button', { name: 'Цели', exact: true }).click()
  await expect(page.getByTestId('target-row')).toHaveCount(5)
  await expect(page.getByTestId('target-row').first()).toContainText('Основная')
  const target = page.getByLabel('Цель графика', { exact: true })
  await target.selectOption('4')
  const curve = page.getByRole('slider', { name: 'Урон по цели 5 по времени' })
  await curve.press('End')
  await expect(curve).toHaveAttribute('aria-valuetext', /^350 AV · /)
  await page.getByRole('button', { name: 'Стойкость', exact: true }).click()
  const gauge = page.getByRole('slider', { name: 'Стойкость цели 5 по времени' })
  await gauge.press('Home')
  await expect(gauge).toHaveAttribute('aria-valuetext', '0 AV · 180')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await page.getByRole('button', { name: 'Журнал' }).click()
  await page.getByTestId('hit-detail').first().click()
  await expect(page.locator('.timeline details[open]')).toContainText('Цель 5')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('farm route groups both rewards, keeps the best per source and applies a legal virtual replacement on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 790 })
  await boot(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Улучшить').click()
  await button('Где фармить').click({ timeout: 2000 })
  await expect(page.getByText('Вариантов · 62')).toBeVisible()
  await page.getByLabel('Место добычи').selectOption('1217')
  await expect(page.getByText('Вариантов · 2')).toBeVisible()
  await button('Сравнить варианты').click()
  await expect(page.getByText(/Путь тайного актёра ·/).first()).toBeVisible()
  await expect(button('Применить')).toHaveCount(2)
  await page.getByLabel('Место добычи').selectOption('')
  await expect(button('Применить')).toHaveCount(0)
  await button('Извлечение').click()
  await button('Сравнить варианты').click()
  await expect(page.getByText(/Показано мест добычи · 15/)).toBeVisible({ timeout: 16000 })
  await page.getByLabel('Только лучшая замена для каждого места').uncheck()
  await expect(page.getByText(/Показано мест добычи/)).toHaveCount(0)
  const { avatar, output } = await import('../test-support/showcase.js')
  await button('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'gear.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(output(avatar()))),
  })
  await button('В отряд · Зеле').click()
  await button('Собрать отряд').click()
  await expect(page.getByTestId('total')).toBeVisible()
  await button('Улучшить').click()
  await button('Где фармить').click()
  await expect(page.getByText('Вариантов · 196')).toBeVisible()
  await page.getByLabel('Место добычи').selectOption('1003')
  await page.getByLabel('Слот реликвии').selectOption('rope')
  await page.getByLabel('Основное свойство').selectOption('energyRegen')
  await page.getByText('Приоритет свойств и усиления').click()
  await page.getByLabel('Приоритет 1', { exact: true }).selectOption('spd')
  await page.getByLabel('Распределение усилений').selectOption('6111')
  await expect(page.getByText('Вариантов · 2')).toBeVisible()
  await button('Сравнить варианты').click()
  await expect(button('Применить')).toHaveCount(2)
  await expect(page.locator('.candidate').filter({ hasText: 'Нежные речи' })).toHaveCount(2)
  await expect(page.locator('.candidate').filter({ hasText: 'Скорость 13,8' })).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await button('Применить').first().click()
  const data = (await sent).postDataJSON()
  expect(
    data.profile.team[0].relics.items.filter((x: { id: string }) => x.id.startsWith('sim-')),
  ).toHaveLength(1)
  await expect(page.getByTestId('total')).toBeVisible()
  await page.reload()
  await expect(page.getByTestId('total')).toBeVisible()
  await page.getByRole('button', { name: 'Настроить Зеле В ночи', exact: true }).click()
  await expect(page.getByText('Виртуальная вещь', { exact: true })).toHaveCount(1)
})

test('light cone ascension survives Enka import, rank edit and inventory projection on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 750 })
  await boot(page)
  const { avatar, output } = await import('../test-support/showcase.js')
  const unit = avatar()
  Object.assign(unit.equipment, { level: 20, promotion: 0 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'gear.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(output(unit))),
  })
  await button('В отряд · Зеле').click()
  await button('Собрать отряд').click()
  const gear = page.getByRole('button', { name: 'Настроить Зеле' })
  await expect(gear).toContainText('20/20')
  await gear.click()
  const level = page.getByRole('button', { name: /^Уровень конуса/ })
  await expect(level).toHaveAttribute('value', '20/20')
  await level.click()
  const choices = page.getByRole('group', { name: 'Варианты уровня' })
  await expect(choices.getByRole('button')).toHaveCount(86)
  await expect(button('20/20')).toHaveAttribute('aria-pressed', 'true')
  await button('20/30').click()
  await button('S3').click()
  await expect(button('S3')).toHaveAttribute('aria-pressed', 'true')
  await expect(level).toHaveAttribute('value', '20/30')
  const sim = () => page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  const sent = sim()
  await button('Готово').click()
  await button('Рассчитать').click()
  expect((await sent).postDataJSON().profile.team[0].lightcone).toEqual({
    id: '23001',
    level: 20,
    ascension: 1,
    superimposition: 3,
  })
  await expect(gear).toContainText('20/30')
  await button('Улучшить').click()
  await button('Световой конус').click()
  await button('Из инвентаря').click()
  await button('Сравнить варианты').click()
  await expect(page.locator('.candidate').filter({ hasText: 'S2 · 20/20' })).toHaveCount(1)
  await button('Изменить поиск').click()
  await page.getByLabel('Считать конусы из инвентаря на уровне 80/80').check()
  await button('Сравнить варианты').click()
  await expect(page.locator('.candidate').filter({ hasText: 'S2 · 80/80' })).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const projected = sim()
  await page.getByRole('button', { name: /^Применить/ }).click()
  expect((await projected).postDataJSON().profile.team[0].lightcone).toEqual({
    id: '23001',
    superimposition: 2,
  })
})

test('final ascension import and editor enforce level gates and preserve choices when applying level 75', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await boot(page)
  const { avatar, output } = await import('../test-support/showcase.js')
  const unit = avatar()
  unit.level = 74
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'hero.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(output(unit))),
  })
  await button('В отряд · Зеле').click()
  await button('Собрать отряд').click()
  const gear = page.getByRole('button', { name: 'Настроить Зеле' })
  await expect(gear).toContainText('Ур. 74')
  await gear.click()
  const level = page.getByLabel('Уровень героя', { exact: true })
  await expect(level).toHaveValue('74')
  await button('Следы').click()
  await expect(page.getByText('Малые следы · 8 из 10')).toBeVisible()
  const node = (n: number) => page.getByRole('checkbox', { name: new RegExp('^' + n + ' ·') })
  await expect(node(9)).toBeDisabled()
  await expect(node(10)).toBeDisabled()
  await level.fill('80')
  await expect(node(10)).toBeEnabled()
  await expect(node(10)).not.toBeChecked()
  await node(10).check()
  await level.fill('74')
  await expect(node(10)).not.toBeChecked()
  await button('Готово').click()
  await button('Рассчитать').click()
  await button('Улучшить').click()
  await button('Уровни и эйдолоны').click()
  await button('Сравнить варианты').click()
  const choice = page.locator('.candidate').filter({ hasText: 'Уровень героя · 74 → 75' })
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await choice.getByRole('button', { name: 'Применить' }).click()
  const member = (await sent).postDataJSON().profile.team[0]
  expect(member.level).toBe(75)
  expect(member.inactiveTraces).toEqual([9, 10])
  await gear.click()
  await expect(level).toHaveValue('75')
  await button('Следы').click()
  await expect(page.getByText('Малые следы · 8 из 10')).toBeVisible()
  await expect(node(9)).toBeEnabled()
  await expect(node(10)).toBeDisabled()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('Path-specific skill ranks from a public showcase can be edited and upgraded independently', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await boot(page)
  const { avatar, output } = await import('../test-support/showcase.js')
  const a = avatar(1402),
    b = avatar(1501)
  a.skillTreeList.push({ pointId: 1402301, level: 2 }, { pointId: 1402302, level: 4 })
  b.skillTreeList.push({ pointId: 1501420, level: 8 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await button('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'traces.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(output(a, b))),
  })
  await button('В отряд · Аглая').click()
  await button('В отряд · Искра').click()
  await button('Собрать отряд').click()
  await page.getByRole('button', { name: 'Настроить Аглая' }).click()
  await button('Следы').click()
  const skills = page.getByRole('group', { name: 'Уровни следов', exact: true })
  const skill = skills.getByRole('button', { name: /^Навык духа памяти/ })
  await expect(skill).toHaveAttribute('value', '2')
  await skill.click()
  const levels = page.getByRole('group', { name: 'Уровень навыка', exact: true }).getByRole('button')
  await expect(levels).toHaveCount(6)
  await expect(skills.getByRole('button', { name: /^Талант духа памяти/ })).toHaveAttribute('value', '4')
  await button('Уровень навыка 5').click()
  await expect(skill).toHaveAttribute('value', '5')
  await button('Готово').click()
  await page.getByRole('button', { name: 'Настроить Искра' }).click()
  await button('Следы').click()
  const elation = skills.getByRole('button', { name: /^Навык Радости/ })
  await expect(elation).toHaveAttribute('value', '8')
  await elation.click()
  await expect(levels).toHaveCount(10)
  await button('Уровень навыка 7').click()
  await expect(elation).toHaveAttribute('value', '7')
  await button('Готово').click()
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await button('Рассчитать').click()
  const members = (await sent).postDataJSON().profile.team
  expect(members[0].skillLevels).toMatchObject({ memo: 5, memoTalent: 4 })
  expect(members[1].skillLevels).toMatchObject({ elation: 7 })
  await button('Улучшить').click()
  await button('Уровни и эйдолоны').click()
  await button('Сравнить варианты').click()
  await expect(page.locator('.candidate').filter({ hasText: 'Навык духа памяти · 5 → 6' })).toHaveCount(1)
  await expect(page.locator('.candidate').filter({ hasText: 'Талант духа памяти · 4 → 5' })).toHaveCount(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('weighted blast shows the selected target and neighbours and preserves seeding on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 790 })
  await boot(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await button('Параметры боя').click()
  await button('Без пробития').click()
  const recipient = page.getByLabel('Кого атакует')
  await recipient.selectOption('blast')
  await page.getByLabel('Потеря HP', { exact: true }).fill('10')
  await page.getByLabel('Энергия за удар', { exact: true }).fill('10')
  await page.getByLabel('Потеря HP соседями').fill('5')
  await page.getByLabel('Энергия соседям').fill('4')
  await button('Готово').click()
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await button('Рассчитать').click()
  expect((await sent).postDataJSON().profile.enemy.incoming.adjacent).toEqual({ hpLoss: 0.05, energy: 4 })
  await button('Журнал').click()
  await page.getByText('Атака противника', { exact: true }).first().click()
  await expect(page.getByText('Шанс стать основной целью', { exact: true })).toBeVisible()
  await expect(page.getByText('Сосед', { exact: true }).first()).toBeVisible()
  await page.getByText('Серия боёв', { exact: true }).click()
  await page.getByLabel('Число боёв').selectOption('64')
  await page.getByLabel('Начальное число').fill('3740')
  const reply = page.waitForResponse((r) => r.url().endsWith('/api/trials'))
  await button('Запустить серию').click()
  const series = await (await reply).json()
  const region = page.getByRole('region', { name: 'Входящие удары в серии' })
  await expect(region).toBeVisible()
  await expect(region.getByText(/По соседству/)).toHaveCount(4)
  for (const member of series.incoming) await expect(region).toContainText(member.direct + ' прямых')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  await button('Параметры боя').click()
  await recipient.selectOption('aggro')
  await expect(page.getByLabel('Энергия соседям')).toHaveCount(0)
  await button('Готово').click()
  const again = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await button('Рассчитать').click()
  expect((await again).postDataJSON().profile.enemy.incoming).toEqual({
    target: 'aggro',
    energy: 10,
    hpLoss: 0.1,
  })
})

test('six relic slots allow only possible rolls, survive save, feed the farm planner and cancel locally', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await boot(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const gear = page.getByRole('button', { name: 'Настроить Зеле' })
  await gear.click()
  await button('Собрать по предметам').click({ timeout: 2000 })
  const dialog = page.getByRole('dialog', { name: 'Реликвии по слотам' })
  const apply = button('Применить 6 предметов')
  await expect(dialog.getByText(/подставлен пример/i)).toBeVisible()
  await expect(dialog.getByLabel('До начала боя')).toHaveAttribute('aria-busy', 'false')
  await expect(dialog.getByRole('button', { name: /^Основное свойство/ })).toHaveAttribute('value', 'hp')
  await pickGearValue(page, 'Уровень реликвии', '0')
  await expect(apply).toBeDisabled()
  await expect(dialog.getByRole('alert')).toContainText(/Число усилений/)
  await page.getByRole('button', { name: /^Слот · Тело/ }).click()
  await expect(apply).toBeDisabled()
  await pickGearValue(page, 'Основное свойство', 'critDmg')
  await dialog.getByRole('button', { name: /^Свойство 1/ }).click()
  const substats = page.getByRole('dialog', { name: 'Свойство 1', exact: true })
  await expect(substats.getByRole('button').filter({ hasText: 'Скорость' })).toBeVisible()
  await expect(substats.locator('button[value="critDmg"]')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: /^Слот · Голова/ }).click()
  await button('3 исходных').click()
  await expect(dialog.getByRole('button', { name: /^Свойство 4/ })).toHaveCount(0)
  await expect(apply).toBeEnabled()
  await button('4 исходных').click()
  await expect(dialog.getByRole('button', { name: /^Свойство 4/ })).toBeVisible()
  await expect(dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).resolves.toBe(0)
  await apply.click()
  await expect(page.getByText('Ручной ввод', { exact: true })).toHaveCount(6)
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await button('Готово').click()
  await button('Рассчитать').click()
  const items = (await sent).postDataJSON().profile.team[0].relics.items
  expect(items).toHaveLength(6)
  expect(items[0].level).toBe(0)
  expect(items[2].main).toBe('critDmg')
  await expect(page.getByTestId('total')).toBeVisible()
  await page.reload()
  await expect(page.getByTestId('total')).toBeVisible()
  await gear.click()
  await button('Редактировать по слотам').click()
  await expect(dialog.getByRole('button', { name: /^Уровень реликвии/ })).toHaveAttribute('value', '0')
  await pickGearValue(page, 'Уровень реликвии', '12')
  await page.keyboard.press('Escape')
  await button('Редактировать по слотам').click()
  await expect(dialog.getByRole('button', { name: /^Уровень реликвии/ })).toHaveAttribute('value', '0')
  await button('Отменить').click()
  await button('Готово').click()
  await button('Улучшить').click()
  await button('Где фармить').click()
  await expect(page.getByText('Вариантов · 196')).toBeVisible()
})

test('editing an imported relic keeps the untouched Enka identities and hidden speed', async ({ page }) => {
  await boot(page)
  const { avatar, output } = await import('../test-support/showcase.js')
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const sim = () => page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await button('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'gear.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(output(avatar()))),
  })
  await button('В отряд · Зеле').click()
  const initial = sim()
  await button('Собрать отряд').click()
  const first = (await initial).postDataJSON().profile.team[0].relics.items
  await page.getByRole('button', { name: 'Настроить Зеле' }).click()
  await button('Редактировать по слотам').click({ timeout: 2000 })
  await page.getByRole('button', { name: /^Слот · Верёвка/ }).click()
  await pickGearValue(page, 'Основное свойство', 'breakEffect')
  await expect(page.getByRole('button', { name: /^Значение 1/ })).toHaveAttribute('value', '4.3')
  await pickGearValue(page, 'Значение 1', '4.6')
  await button('Применить 6 предметов').click()
  await expect(page.getByText('Ручной ввод', { exact: true })).toHaveCount(1)
  await button('Готово').click()
  const sent = sim()
  await button('Рассчитать').click()
  const next = (await sent).postDataJSON().profile.team[0].relics.items
  expect(next.slice(0, 5)).toEqual(first.slice(0, 5))
  expect(next[5].id).toMatch(/^hand-/)
  expect(next[5].subStats.spd).toBe(4.6)
  expect(next[5].main).toBe('breakEffect')
  await expect(page.getByTestId('total')).toBeVisible()
})

test('reinforcements on mobile keep the defeat goal through replay, paired ranking and applying a winner', async ({
  page,
}) => {
  test.setTimeout(60000)
  await page.setViewportSize({ width: 320, height: 800 })
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await boot(page)
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await page.getByRole('button', { name: 'Все параметры боя' }).click()
  const waves = page.getByLabel('Подкрепления', { exact: true })
  const objective = page.getByLabel('Цель поиска', { exact: true })
  await objective.selectOption('time')
  await waves.selectOption('5')
  await expect(objective).toHaveValue('waves')
  await expect(page.getByLabel('Целевой урон', { exact: true })).toHaveCount(0)
  await page.getByLabel('Макс. HP цели', { exact: true }).fill('1000')
  await page.getByLabel('Сколько врагов победить').fill('3')
  await page.getByRole('button', { name: 'Готово' }).click()
  await page.getByRole('button', { name: 'Рассчитать', exact: true }).click()
  const score = page.getByRole('group', { name: 'Победы над подкреплениями' })
  await expect(score).toContainText('из 3')
  await expect(score).toContainText('Снято HP')
  await expect(score).toContainText('AV')
  await page.getByRole('button', { name: 'Победы', exact: true }).click()
  const chart = page.getByRole('slider', { name: 'Побеждено врагов по времени' })
  await chart.press('End')
  await expect(chart).toHaveAttribute('aria-valuetext', /AV · [3-7]$/)
  await page.getByRole('button', { name: 'Журнал', exact: true }).click()
  const entry = page.locator('summary.event').filter({ hasText: 'Победа' }).first()
  await entry.click()
  await expect(page.getByText(/Энергия за победу/).first()).toBeVisible()
  await page.getByText('Серия боёв', { exact: true }).click()
  await page.getByLabel('Число боёв').selectOption('64')
  await page.getByRole('button', { name: 'Запустить серию' }).click()
  await expect(page.getByText(/Побеждено в среднем/)).toBeVisible()
  await page.getByRole('button', { name: 'Самый быстрый бой' }).click()
  await expect(
    page.getByRole('dialog').getByRole('group', { name: 'Победы над подкреплениями' }),
  ).toContainText('из 3')
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Улучшить', exact: true }).click()
  await page.getByRole('button', { name: 'Сравнить варианты' }).click()
  await page.getByText('Проверить лидеров в серии').click()
  await page.getByLabel('Альтернатив', { exact: true }).selectOption('2')
  await page.getByLabel('Боёв на сборку').selectOption('64')
  await page.getByRole('button', { name: 'Сравнить в серии', exact: true }).click()
  const ranking = page.getByRole('region', { name: 'Результаты серий' })
  await expect(ranking.getByText(/Разница по HP/)).toHaveCount(2, { timeout: 20000 })
  await expect(ranking).toContainText('Шанс победить 3')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await ranking.getByRole('button', { name: 'Взять сборку' }).first().click()
  await expect(score).toContainText('из 3')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  expect(errors).toEqual([])
})

test('published field measurements replay through the public API without replacing the current team until requested', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await boot(page)
  const total = page.getByTestId('total')
  const first = await total.textContent()
  const verify = async (name: string, answer: RegExp) => {
    await page.getByRole('button', { name: 'Справка', exact: true }).click()
    await page.locator('summary').filter({ hasText: 'Сверка с примерами' }).click()
    const table = page.getByRole('table', { name: 'Проверка механик' })
    const row = table.getByRole('row').filter({ hasText: name })
    await row.getByText(name, { exact: true }).click()
    const request = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
    await row.getByRole('button', { name: 'Воспроизвести' }).click()
    expect((await request).ok()).toBe(true)
    const modal = page.getByRole('dialog', { name: 'Повтор контрольного боя' })
    const result = modal.getByRole('region', { name: 'Сверка журнала' })
    await expect(result).toContainText('В пределах допуска')
    await expect(result).toContainText(answer)
    await modal.locator('summary').first().click()
    if (name.includes('восстановление HP'))
      await expect(modal.getByTestId('heal-receipt')).toContainText(/HP 569 → 9\s286,52 из 9\s626,165/)
    else if (name.startsWith('Фу Сюань'))
      await expect(modal.getByText(/Из матрицы .*До защиты 12\s850,9/)).toBeVisible()
    else if (name.startsWith('Юньли')) {
      await expect(modal.getByText('После реакций · 172,25')).toBeVisible()
      await expect(modal.getByText('Энергия 146 → 151,25')).toBeVisible()
    } else await expect(modal.getByText('Характеристики в бою')).toBeVisible()
    expect(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  }
  await verify('Юньли · энергия после атаки', /26,25/)
  await page.keyboard.press('Escape')
  await verify('Фу Сюань · восстановление HP', /8\s717,5213/)
  await page.keyboard.press('Escape')
  await verify('Фу Сюань · два снижения урона', /9\s694,7473/)
  await page.keyboard.press('Escape')
  await verify('Сюэи · суперпробитие', /70\s641,6244/)
  await page.keyboard.press('Escape')
  await expect(total).toHaveText(first!)
  await verify('Эванесса · сверхспособность', /46\s133,9459/)
  await page.keyboard.press('Escape')
  await verify('Волк 999 · Радость', /33\s426,4882/)
  await page.keyboard.press('Escape')
  await expect(total).toHaveText(first!)
  await verify('Лоча · суперпробитие', /2\s545,5952/)
  await expect(page.getByRole('dialog').getByText(/Сверхпробитие · 2\s545,6/)).toBeVisible()
  await page.getByRole('button', { name: 'Открыть в симуляторе' }).click()
  await expect(total).not.toHaveText(first!)
  await expect(page.getByRole('button', { name: /Настроить Лоч/ })).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('direct equip cannot reclaim the single light cone borrowed by a teammate', async ({ page }) => {
  const { avatar, output } = await import('../test-support/showcase.js')
  const a = avatar(1002),
    b = avatar(1102)
  Object.assign(a.equipment, { tid: 24001, rank: 1 })
  Reflect.deleteProperty(b, 'equipment')
  b.relicList[0].tid = 61091
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  const upload = async () =>
    page.getByLabel('Файл JSON').setInputFiles({
      name: 'team.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(output(a, b))),
    })
  await boot(page)
  await btn('Импорт').click()
  await upload()
  await btn('В отряд · Дань Хэн').click()
  await btn('В отряд · Зеле').click()
  await btn('Собрать отряд').click()
  await page.getByRole('button', { name: /Настроить Дань Хэн/ }).click()
  await btn('Снять конус').click()
  await btn('Готово').click()
  await btn('Улучшить').click()
  const second = page
    .getByRole('group', { name: 'Место в отряде' })
    .getByRole('button', { name: 'Зеле · место 2', exact: true })
  await second.click()
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await btn('Световой конус').click()
  await btn('Из инвентаря').click()
  await page.getByLabel('Взять конусы у других героев').check()
  await btn('Сравнить варианты').click()
  await page.getByRole('button', { name: /^Применить/ }).click()
  await btn('Улучшить').click()
  await page.getByText(/Экипировка героя из файла/).click()
  await expect(btn('Надеть из файла')).toBeDisabled()
  await expect(page.getByText(/Конус из файла уже носит союзник/)).toBeVisible()
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await btn('Надеть без конуса').click()
  expect(
    (await sent)
      .postDataJSON()
      .profile.team.map((t: { lightcone: { id: string } | null }) => t.lightcone?.id),
  ).toEqual([undefined, '24001'])
  await btn('Улучшить').click()
  await btn('Заменить').click()
  ;[a.relicList[0], b.relicList[0]] = [b.relicList[0], a.relicList[0]]
  await upload()
  await btn('Открыть подбор').click()
  await second.click()
  await expect(second).toHaveAttribute('aria-pressed', 'true')
  await page.getByText(/Экипировка героя из файла/).click()
  await expect(page.getByText(/Часть этих реликвий уже носит союзник/)).toBeVisible()
  await expect(btn('Надеть из файла')).toBeDisabled()
  await expect(btn('Сравнить варианты')).toBeDisabled()
})

test('exact enhanced Basics and Squama are usable on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 810 })
  await boot(page)
  const response = page.waitForResponse((r) => r.url().endsWith('/simulate'))
  await pickPreset(page, 'Пожиратель Луны')
  expect((await response).ok()).toBeTruthy()
  await page.getByRole('button', { name: /Настроить .*Пожиратель Луны/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Ротация', exact: true }).click()
  await dialog.getByRole('group', { name: 'Стратегия' }).getByRole('button', { name: 'Своя цепочка' }).click()
  const input = dialog.getByLabel('Цепочка действий')
  await input.fill('A++++')
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Готово' })).toBeDisabled()
  await input.fill('А+ e A+++')
  await expect(input).toHaveValue('A+EA+++')
  await dialog
    .getByRole('group', { name: 'Стратегия' })
    .getByRole('button', { name: 'Правила приоритета' })
    .click()
  await dialog.getByLabel('Действие 1').selectOption('A++')
  await dialog.getByLabel('В остальных случаях').selectOption('A+')
  expect(await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBeTruthy()
  await dialog.getByRole('group', { name: 'Стратегия' }).getByRole('button', { name: 'Своя цепочка' }).click()
  await expect(input).toHaveValue('A+EA+++')
  await dialog.getByRole('button', { name: 'Готово' }).click()
  const sim = page.waitForResponse((r) => r.url().endsWith('/simulate'))
  await page.getByRole('button', { name: 'Рассчитать', exact: true }).click()
  const report = await (await sim).json()
  const attacks = report.timeline.filter(
    (e: { charId: string; action: string }) => e.charId === '1213' && e.action.startsWith('A'),
  )
  expect(attacks[0].action).toBe('A+')
  expect(attacks.every((e: { snapshot: { sp: number } }) => e.snapshot.sp <= report.maxSP)).toBeTruthy()
  const i = report.timeline
    .filter((e: { hits: { factors?: object }[] }) => e.hits.some((h) => h.factors))
    .findIndex((e: { snapshot?: { squamaUsed?: number } }) => e.snapshot?.squamaUsed)
  expect(i).toBeGreaterThanOrEqual(0)
  await page.getByRole('button', { name: 'Журнал' }).click()
  await page.getByTestId('hit-detail').nth(i).click()
  await expect(page.getByText(/Потрачено Чешуй дракона/).first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('joint attacks identify the sprite and its independent damage receipt', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 820 })
  await boot(page)
  const sim = page.waitForResponse((r) => r.url().endsWith('/simulate'))
  await pickPreset(page, 'Духи памяти')
  const report = await (await sim).json()
  await page.getByRole('button', { name: 'Журнал' }).click()
  const rows = report.timeline.filter((e: { hits: { factors?: object }[] }) => e.hits.some((h) => h.factors))
  for (const action of ['A+', 'M']) {
    const i = rows.findIndex(
      (e: { action: string; charId: string }) => e.action === action && e.charId === '1402',
    )
    expect(i).toBeGreaterThanOrEqual(0)
    await page.getByTestId('hit-detail').nth(i).click()
    if (action === 'M') await expect(page.getByText('Расчёт урона духа памяти')).toBeVisible()
    else await expect(page.getByText(/Дух памяти · /).first()).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  }
})

test('personal readings round-trip on a phone and replay privately without overwriting the current fight', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await boot(page)
  const total = await page.getByTestId('total').textContent()
  await page.getByRole('button', { name: 'Журнал', exact: true }).click()
  await page.getByTestId('hit-detail').first().click()
  await page.getByRole('button', { name: 'Сверить это действие' }).click({ timeout: 2000 })
  const modal = page.getByRole('dialog', { name: 'Сверка с игрой' })
  const observed = modal.getByLabel('Число в игре')
  const add = modal.getByRole('button', { name: 'Добавить замер' })
  await expect(add).toBeDisabled()
  await observed.fill('1e19')
  await expect(add).toBeDisabled()
  await observed.fill('1 200,5')
  await modal.getByLabel('Комментарий').fill('личная заметка, только локально')
  await expect(add).toBeEnabled()
  await add.click()
  const list = modal.getByRole('region', { name: 'Список замеров' })
  await expect(list).toContainText('За пределами допуска')
  await modal.getByLabel('Показатель').selectOption('av')
  await modal.getByLabel('Допуск').fill('0')
  await observed.fill((await modal.getByTestId('reading-value').innerText()).replace(/\s/g, ''))
  await add.click()
  await expect(list).toContainText('В пределах допуска')
  await expect(list).toContainText('Совпало 1 из 2')
  expect(await modal.evaluate((m) => m.scrollWidth - m.clientWidth)).toBe(0)
  const download = page.waitForEvent('download')
  await modal.getByRole('button', { name: 'Скачать замеры' }).click()
  const { readFile } = await import('node:fs/promises')
  const buffer = await readFile(await (await download).path())
  const data = JSON.parse(buffer.toString())
  expect(data.readings[0].observed).toBe(1200.5)
  expect(data.readings[0].note).toContain('личная заметка')
  expect(data.report).toBeUndefined()
  await page.keyboard.press('Escape')
  await page.reload()
  await page.getByRole('button', { name: 'Журнал', exact: true }).click()
  await page.getByRole('button', { name: 'Сверить с игрой' }).click()
  await expect(list).toContainText('Совпало 1 из 2')
  const upload = (input: Buffer) =>
    modal
      .locator('input[type=file]')
      .setInputFiles({ name: 'data.json', mimeType: 'application/json', buffer: input })
  await upload(Buffer.from('{}'))
  await expect(modal.getByRole('alert')).toContainText('поле')
  const request = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await upload(buffer)
  expect((await request).postDataJSON()).toEqual({ profile: data.profile })
  await expect(modal).toContainText('Повторный расчёт')
  await expect(list).toContainText('Совпало 1 из 2')
  await modal.getByRole('button', { name: 'К своим замерам' }).click()
  await list.getByRole('button', { name: 'Удалить замер 1' }).click()
  await expect(list).toContainText('Совпало 1 из 1')
  await modal.getByRole('button', { name: 'Проверить пример Лочи' }).click()
  await expect(list).toContainText('Совпало 2 из 2')
  await expect(list).toContainText(/2\s545,5952/)
  await expect(list).toContainText(/7\s123,2932/)
  await list.getByText('Действие в расчёте', { exact: false }).first().click()
  expect(await modal.evaluate((m) => m.scrollWidth - m.clientWidth)).toBe(0)
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('total')).toHaveText(total!)
})

test('mixed formation edits preserve neighbour stats, show the right gauge and restore mirrored targets', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 755 })
  await boot(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const label = (name: string) => page.getByLabel(name, { exact: true })
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await label('Цели').selectOption('3')
  await button('Параметры боя').click()
  await label('Позиция противника').selectOption('1')
  await expect(label('Параметры цели')).toHaveValue('main')
  await label('Параметры цели').selectOption({ label: 'Хор гармонии' })
  await expect(label('Число полос')).toHaveValue('3')
  await label('Стойкость полосы').fill('42')
  await label('Уровень').fill('80')
  await label('Макс. HP цели').fill('50000')
  await label('Скорость').fill('206.5')
  await label('Название противника').fill('Левый спутник')
  await label('Позиция противника').selectOption('0')
  await expect(label('Стойкость полосы')).toHaveValue('180')
  await label('Макс. HP цели').fill('10000')
  await label('Позиция противника').selectOption('2')
  await label('Параметры цели').selectOption('manual')
  await expect(label('Макс. HP цели')).toHaveValue('10000')
  await label('Параметры цели').selectOption('main')
  await button('Готово').click()
  const pending = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await button('Рассчитать').click()
  const side = (await pending).postDataJSON().profile.enemy.sides
  expect(side[0]).toMatchObject({
    level: 80,
    name: 'Левый спутник',
    toughness: 42,
    spd: 206.5,
    bars: 3,
    maxHp: 50000,
  })
  expect(side[1]).toBeNull()
  await button('Цели').click()
  await expect(page.getByTestId('target-row').nth(1)).toContainText('Левый спутник')
  await button('Стойкость').click()
  await label('Цель графика').selectOption('1')
  const bar = page.getByRole('slider', { name: 'Стойкость цели 2 по времени' })
  await bar.press('Home')
  await expect(bar).toHaveAttribute('aria-valuetext', '0 AV · 126')
  await expect(page.getByText('Левый спутник · ур. 80', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await button('Журнал').click()
  await page.getByTestId('hit-detail').first().click()
  await expect(page.locator('.timeline details[open]')).toContainText('Левый спутник')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await label('Цели').selectOption('1')
  await label('Цели').selectOption('2')
  await button('Параметры боя').click()
  await label('Позиция противника').selectOption('1')
  await expect(label('Параметры цели')).toHaveValue('main')
})

test('party exchange fits on mobile, ranks a global improvement, rechecks finalists and applies four players together', async ({
  page,
}) => {
  test.setTimeout(60000)
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.setViewportSize({ width: 320, height: 790 })
  await boot(page)
  const btn = (name: string) => page.getByRole('button', { name, exact: true })
  const opening = page.waitForResponse((r) => r.url().endsWith('/simulate'))
  await pickPreset(page, 'Обмен снаряжением · учебный отряд')
  expect((await (await opening).json()).total).toBe(104500.7)
  await btn('Улучшить').click()
  await btn('Обмен в отряде').click()
  await expect(page.getByText('Вариантов · 95', { exact: true })).toBeVisible()
  await page.getByLabel('Лимит распределений').selectOption('16')
  await expect(page.getByText(/За пределами выборки/)).toBeVisible()
  await page.getByLabel('Лимит распределений').selectOption('128')
  await page.getByText('Комплекты и отбор по героям').click()
  await page.getByLabel('Первая пара · Зеле').selectOption('102')
  await page.getByLabel('Вторая пара · Зеле').selectOption('102')
  await page.getByLabel('Украшения · Зеле').selectOption('309')
  await expect(page.getByText('Вариантов · 95', { exact: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await btn('Сравнить варианты').click()
  const best = page.locator('.candidate').first()
  await expect(best.locator('.exchange-step')).toHaveCount(4)
  await best.locator('.exchange-step summary').first().click()
  await expect(best).toContainText('demo_1002_head')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const download = page.waitForEvent('download')
  await btn('Рейтинг JSON').click()
  const { readFile } = await import('node:fs/promises')
  const result = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  expect(result.rows).toHaveLength(96)
  expect(result.rows[0].team).toHaveLength(4)
  expect(result.rows[0].total).toBe(115591.4)
  await page.getByText('Проверить лидеров в серии').click()
  await page.getByLabel('Альтернатив', { exact: true }).selectOption('2')
  await page.getByLabel('Боёв на сборку').selectOption('64')
  await btn('Сравнить в серии').click()
  await expect(page.getByRole('region', { name: 'Результаты серий' })).toContainText('Распределение')
  const applied = page.waitForResponse((r) => r.url().endsWith('/simulate'))
  await best.getByRole('button', { name: 'Применить' }).click()
  const response = await applied
  expect(response.request().postDataJSON().profile.team).toEqual(result.rows[0].team)
  expect((await response.json()).total).toBe(result.rows[0].total)
  await btn('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles(await (await download).path())
  const entries = page.getByLabel('Строка рейтинга')
  await expect(entries.locator('option')).toHaveCount(96)
  const baseline = result.rows.findIndex((x: { index: number }) => x.index === -1)
  await entries.selectOption(String(baseline))
  const restored = page.waitForResponse((r) => r.url().endsWith('/simulate'))
  await btn('Открыть и пересчитать').click()
  expect((await (await restored).json()).total).toBe(104500.7)
  expect(errors).toEqual([])
})

test('Hall waves remember focus, explain the linked boss and apply an editable encounter at 320px', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 735 })
  await boot(page)
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  const label = (name: string) => page.getByLabel(name, { exact: true })
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await page.getByRole('button', { name: /^Волны Зала/ }).click()
  const d = page.getByRole('dialog', { name: 'Волны Зала' })
  await expect(d.getByText('Рок-н-ролльный хулиган', { exact: true })).toBeVisible()
  await label('Узел Зала').selectOption('2')
  await label('Волна Зала').selectOption('2')
  await expect(d.getByText(/общие HP/)).toBeVisible()
  await expect(d.getByText(/240 стойкости/)).toBeVisible()
  expect(await d.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
  await label('Волна Зала').selectOption('1')
  await page.getByRole('button', { name: /^Основная цель 2/ }).click()
  await button('Применить волну').click()
  await expect(page.getByRole('button', { name: /^Волны Зала/ })).toContainText('12.2.1')
  const req = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await button('Рассчитать').click()
  const foe = (await req).postDataJSON().profile.enemy
  expect(foe).toMatchObject({
    count: 2,
    maxHp: 4134028,
    level: 95,
    spd: 158.4,
    turbulence: 'echo',
    sides: [{ maxHp: 4650782, protection: 'praetor' }],
  })
  await expect(page.getByText(/Эхо тьмы · \d+ уд/).first()).toBeVisible()
  await page.getByRole('button', { name: /^Волны Зала/ }).click()
  await expect(page.getByRole('button', { name: /^Основная цель 2/ })).toHaveAttribute('aria-pressed', 'true')
  await label('Этаж Зала').selectOption('1')
  await label('Узел Зала').selectOption('1')
  await expect(d.getByText('Солдат Среброгривых Стражей', { exact: true })).toHaveCount(2)
  await label('Турбулентность «Эхо тьмы»').uncheck()
  await button('Применить волну').click()
  await expect(label('Цели')).toHaveValue('3')
  await expect(page.getByRole('button', { name: /^Волны Зала/ })).toContainText('1.1.1')
  await button('Параметры боя').click()
  await label('Защита цели').selectOption('shell')
  await label('Иммунитет к Горению').check()
  await button('Готово').click()
  await expect(page.getByRole('button', { name: /^Волны Зала/ })).not.toContainText('1.1.1')
})

test('Finite Hall clear works in the editor, time ranking and paired trials on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 762 })
  await boot(page)
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  const c = (name: string) => page.getByLabel(name, { exact: true })
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await page.getByRole('button', { name: /^Волны Зала/ }).click()
  await c('Этаж Зала').selectOption('1')
  await c('Победить всех').check()
  await b('Применить волну').click()
  await b('Цель · победить всех').click()
  await expect(c('Цель поиска')).toHaveValue('all')
  await expect(c('Подкрепления')).toHaveValue('all')
  await b('Готово').click()
  await b('Рассчитать').click()
  const score = page.getByRole('group', { name: 'До последнего добивания' })
  await expect(score).toContainText('3 из 3')
  await expect(score).toContainText(/101\s401/)
  await expect(score).toContainText('AV')
  await b('Журнал').click()
  await expect(page.locator('summary.event').filter({ hasText: 'Победа' })).toHaveCount(3)
  await b('Улучшить').click()
  await expect(page.getByText('Цель · победить 3')).toBeVisible()
  await b('Сравнить варианты').click()
  await expect(page.getByText('Рейтинг по времени')).toBeVisible()
  await page.getByText('Проверить лидеров в серии').click()
  await c('Альтернатив').selectOption('1')
  await c('Боёв на сборку').selectOption('64')
  await b('Сравнить в серии').click()
  const results = page.getByRole('region', { name: 'Результаты серий' })
  await expect(results).toContainText('Шанс победить 3', { timeout: 20000 })
  await expect(results).toContainText('Разница по HP')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await results.getByRole('button', { name: 'Взять сборку' }).first().click()
  await expect(score).toContainText('3 из 3')
  await b('Цель · победить всех').click()
  await c('Цель поиска').selectOption('time')
  await expect(c('Подкрепления')).toHaveValue('off')
  await expect(c('Целевой урон')).toBeVisible()
  await c('Подкрепления').selectOption('all')
  await expect(c('Цель поиска')).toHaveValue('all')
  await expect(c('Целевой урон')).toHaveCount(0)
})

test('external rotation comparisons verify ordered attacks and post-Burn energy without replacing the build', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 })
  await boot(page)
  const total = page.getByTestId('total')
  const initial = await total.textContent()
  for (const [name, text, number] of [
    ['Анакса · пять атак', /5\s858\s482,9873/, 4],
    ['Ахерон · три атаки', /8\s603\s753,7163/, 4],
    ['Гуйнайфэнь · энергия', /46,581366/, 5],
    ['Зеле · сверхспособность', /212\s015,0451/, 2],
    ['Светлячок · порог', /191\s964,8876/, 4],
    ['Аста · заряд', /88,324/, 1],
  ] as const) {
    await page.getByRole('button', { name: 'Справка', exact: true }).click()
    await page.getByText('Контрольные ротации', { exact: false }).click()
    await page.getByRole('button', { name: new RegExp(name) }).click()
    const modal = page.getByRole('dialog', { name: 'Повтор ротации' })
    const results = modal.getByRole('region', { name: 'Результаты ротации' })
    await expect(results).toContainText('Все значения в допуске')
    await expect(results).toContainText(text)
    await expect(results.locator('tbody tr')).toHaveCount(number)
    await modal.locator('summary').first().click()
    await expect(modal.locator('details[open]').getByText('Характеристики в бою')).toBeVisible()
    expect(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
    if (number === 1) {
      await modal.getByRole('button', { name: 'Открыть в симуляторе' }).click()
      await expect(total).not.toHaveText(initial!)
    } else {
      await page.keyboard.press('Escape')
      await expect(total).toHaveText(initial!)
    }
  }
})

test('changing a locked Bronya recipient to automatic shows the assignment before saving and in the report', async ({
  page,
}) => {
  await boot(page)
  const loaded = page.waitForResponse((r) => r.url().endsWith('/simulate'))
  await pickPreset(page, 'Цзинлю и Блэйд')
  await loaded
  await page.getByText('Как работает отряд', { exact: true }).click()
  await expect(page.getByText(/Цзинлю быстрее Брони/)).toBeVisible()
  await expect(page.getByRole('link', { name: 'Броня', exact: true })).toHaveAttribute(
    'href',
    /prydwen\.gg\/star-rail\/characters\/bronya/,
  )
  await page.getByRole('button', { name: 'Ротация', exact: true }).click()
  await expect(page.getByText('Цель усиления · Цзинлю', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: /Настроить Брон/ }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Ротация', exact: true }).click()
  const recipients = dialog.getByRole('group', { name: 'Цель усилений' })
  const selected = recipients.getByRole('button', { pressed: true })
  await expect(selected).toHaveAttribute('value', '1212')
  await expect(selected).toHaveAccessibleName('Цзинлю')
  await recipients.getByRole('button', { name: 'Автоматически', exact: true }).click()
  await expect(selected).toHaveAttribute('value', '')
  await expect(dialog.getByText(/Цель усиления .авто. · /)).toBeVisible()
  await dialog.getByRole('button', { name: 'Готово' }).click()
  await page.getByRole('button', { name: 'Рассчитать', exact: true }).click()
  await page.getByRole('button', { name: 'Ротация', exact: true }).click()
  await expect(page.locator('.rotation').filter({ hasText: 'Броня' })).toContainText('Цель усиления (авто)')
})

test('Aha E6 separates occupied HP from damage in both the goal and target breakdown', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 320, height: 705 })
  const { presets } = await (await request.get('/api/catalog')).json()
  const { profile } = presets.find((p: { profile: { team: { charId: string }[] } }) =>
    p.profile.team.some((m) => m.charId === '1511'),
  )
  profile.team.find((m: { charId: string }) => m.charId === '1511').eidolon = 6
  Object.assign(profile.enemy, { defeatAll: true, maxHp: 1000 })
  const button = (name: string) => page.getByRole('button', { name, exact: true })
  await boot(page)
  await button('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'aha.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(profile)),
  })
  const result = page.getByRole('group', { name: 'До последнего добивания' })
  await expect(result).toContainText(/Снято HP · 800/)
  await expect(result).toContainText(/ещё 200 HP вне урона/)
  await expect(result).toContainText(/Всего в зачёт · 1\s?000 HP/)
  await button('Цели').click()
  await expect(page.getByTestId('target-row')).toContainText(/занято 400 HP/)
  await expect(page.getByTestId('target-row')).toContainText(/потеряно 200 HP/)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('Two Hall waves share a party, keep separate focus, edit independently and replay on mobile', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 725 })
  await boot(page)
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  const l = (name: string) => page.getByLabel(name, { exact: true })
  const hall = page.getByRole('button', { name: /^Волны Зала/ })
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await hall.click()
  await l('Этаж Зала').selectOption('7')
  await l('Волна Зала').selectOption('both')
  const wave = page.getByRole('group', { name: 'Волна 2 · 7.1.2' })
  await wave.getByRole('button', { name: /Основная цель 2/ }).click()
  await b('Применить узел').click()
  await expect(hall).toContainText('7.1 · обе')
  const simulation = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await b('Рассчитать').click()
  const result = await (await simulation).json()
  expect(result.transition).toBeTruthy()
  expect(result.reinforcements.goal).toBe(5)
  expect(result.byTarget).toHaveLength(5)
  expect(result.byTarget[3].name).toBe('Рок-н-ролльный хулиган')
  await expect(page.getByTestId('wave-switch')).toContainText('Волна 2')
  await b('Цели').click()
  await expect(page.getByTestId('target-row')).toHaveCount(5)
  await expect(page.getByTestId('target-row').nth(3)).toContainText('Волна 2')
  await b('Журнал').click()
  await l('Фильтр волны').selectOption('2')
  await expect(page.getByText('Вторая волна', { exact: true })).toBeVisible()
  await page.setViewportSize({ width: 320, height: 725 })
  await b('Итог').click()
  await l('Цель графика').selectOption('3')
  await expect(page.getByRole('slider', { name: 'Победы на позиции 4 по времени' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await b('Стойкость').click()
  const gauge = page.getByRole('slider', { name: 'Стойкость цели 4 по времени' })
  await gauge.press('Home')
  await expect(gauge).toHaveAttribute('aria-valuetext', /^0 AV · 0$/)
  await gauge.press('ArrowRight')
  await expect(gauge).toHaveAttribute('aria-valuetext', / · [1-9]/)
  await page.setViewportSize({ width: 360, height: 725 })
  await b('Параметры боя').click()
  await b('Волна 2').click()
  await expect(l('Название противника')).toHaveValue('Рок-н-ролльный хулиган')
  await l('Название противника').fill('Вторая группа')
  await b('Волна 1').click()
  await expect(l('Название противника')).toHaveValue('«Гармоничное будущее»')
  await b('Готово').click()
  await expect(hall).not.toContainText('7.1')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('Enka off-Path cone remains equipped at the scanned level and is explicitly base-only', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 })
  await boot(page)
  const { avatar, output } = await import('../test-support/showcase.js')
  const a = avatar()
  Object.assign(a.equipment, { tid: 23019, level: 70, promotion: 6, rank: 3 })
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await b('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'off-path.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(output(a))),
  })
  await expect(page.getByRole('dialog')).toContainText('другого Пути')
  await b('В отряд · Зеле').click()
  await b('Собрать отряд').click()
  const gear = page.getByRole('button', { name: /Настроить Зеле/ })
  await expect(gear).toContainText('70/80')
  await gear.click()
  const cone = page.getByRole('button', { name: /^Световой конус/ })
  await expect(cone).toHaveAttribute('value', '23019')
  await expect(page.getByRole('dialog')).toContainText('Способность отключена')
  await expect(b('S3')).toHaveAttribute('aria-pressed', 'true')
  await b('Готово').click()
  const sim = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await b('Рассчитать').click()
  const result = await (await sim).json()
  expect(result.warnings.join(' ')).toContain('конус другого Пути')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await gear.click()
  await pickGearValue(page, 'Световой конус', '23001')
  await expect(cone).toHaveAttribute('value', '23001')
  await expect(page.getByRole('dialog')).not.toContainText('Способность отключена')
})

test('Account-level Aha can be set outside the party and stays independent of the equipped signature', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 730 })
  await boot(page)
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  const settings = page.getByRole('combobox', { name: 'Глобальный эффект Ахи' })
  await pickPreset(page, 'Эванесса и Яо Гуан')
  await expect(page.getByTestId('aha-speed')).toBeVisible()
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await b('Параметры боя').click()
  await settings.selectOption('S5')
  await b('Готово').click()
  const req = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await b('Рассчитать').click()
  const response = await req
  expect(response.request().postDataJSON().profile.options.aha).toBe('S5')
  expect((await response.json()).aha.base).toBe(114)
  const summary = page.getByTestId('aha-speed')
  await summary.locator('summary').click()
  await expect(summary).toContainText('База 114 · глобальный эффект')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.reload()
  await expect(page.getByTestId('aha-speed')).toContainText('База 114 · глобальный эффект')
  await pickPreset(page, 'Радость')
  await expect(page.getByTestId('aha-speed')).toContainText('Аха в отряде')
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await b('Параметры боя').click()
  await expect(settings).toBeDisabled()
})

test('A second boss bar refills only once and can be inspected in the mobile timeline', async ({
  page,
  request,
}) => {
  const {
    catalog: { stages },
    presets,
  } = await (await request.get('/api/catalog')).json()
  const p = withNode(presets[0].profile, stages, '10.1')
  p.battle.cycles = 6
  p.enemy.maxHp = p.enemy.sides[0].maxHp = p.enemy.nextWave.foes[0].maxHp = 1
  await page.setViewportSize({ width: 320, height: 740 })
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await boot(page)
  await b('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'phase.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(p)),
  })
  await b('Цели').click()
  await expect(page.getByTestId('target-row').nth(2)).toContainText('Фаза 2 из 2')
  await b('Журнал').click()
  await page.getByLabel('Фильтр волны').selectOption('2')
  await page.locator('summary').filter({ hasText: 'Смена фазы' }).click()
  await expect(page.getByText('Вторая полоса · 1 HP')).toBeVisible()
  await expect(page.getByText(/Сверх первой полосы/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('Fribbels save on mobile uses only the selected equipment without a fake cone copy', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 725 })
  await boot(page)
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await b('Импорт').click()
  const data = fribbels()
  const raw = {
    ...data,
    userMetadata: 'private',
    relics: [...data.relics, { ...data.relics[0], id: 'external', equippedBy: '', grade: 4 }],
  }
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'optimizer.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(raw)),
  })
  await expect(page.getByText(/Fribbels · Реликвий 6/)).toContainText('Настроено конусов 1')
  await page.getByText('Причины пропуска и допущения').click()
  await expect(page.getByText(/Редкость ниже/)).toBeVisible()
  const pick = b('В отряд · Цзинлю')
  await expect(pick).not.toHaveAccessibleDescription(/Без конуса/)
  await pick.click()
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await b('Собрать отряд').click()
  const req = await sent
  const p = req.postDataJSON().profile
  expect(p.team).toHaveLength(1)
  expect(p.team[0].relics.items).toHaveLength(6)
  expect(p.team[0].lightcone).toMatchObject({ id: '23014', superimposition: 1 })
  expect(p.team[0].coneSource).toBeUndefined()
  expect(p.team[0].inactiveTraces).toEqual([2])
  expect(req.postData()).not.toMatch(/private|scoringMetadata|characters|external|configuredCones/)
  await expect(page.getByRole('button', { name: /^Настроить Цзинлю/ })).toBeVisible()
  await b('Улучшить').click()
  await expect(page.getByText(/Fribbels не сообщает/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('switching hidden SPD during gear search never ranks an item as its own upgrade', async ({ page }) => {
  await boot(page)
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  const file = fribbels()
  file.relics[0].verified = false
  await b('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'hidden.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(file)),
  })
  await b('В отряд · Цзинлю').click()
  await b('Собрать отряд').click()
  await b('Улучшить').click()
  await expect(page.getByText(/Подходит только текущая сборка/)).toBeVisible()
  await b('Заменить').click()
  await page.getByLabel('Скорость на реликвиях').selectOption('high')
  await b('Открыть подбор').click()
  await expect(page.getByText(/сохранена скорость текущего отряда · 1/)).toBeVisible()
  await expect(page.getByText(/Подходит только текущая сборка/)).toBeVisible()
  await b('Заменить').click()
  await page.getByText('Обновить текущий отряд из файла').click()
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await b('Обновить отряд и рассчитать').click()
  expect((await sent).postDataJSON().profile.team[0].relics.items[0].subStats.spd).toBe(2.6)
  await b('Улучшить').click()
  await expect(page.getByText(/сохранена скорость текущего отряда/)).toHaveCount(0)
  await expect(page.getByText(/Подходит только текущая сборка/)).toBeVisible()
})

test('Sam displays actual attacks, burning point costs and the manual override on a small phone', async ({
  page,
  request,
}) => {
  const {
    catalog: { stages },
    presets,
  } = await (await request.get('/api/catalog')).json()
  const p = withWave(
    presets[0].profile,
    stages.find((w: { key: string }) => w.key === '10.2.2'),
    0,
    true,
    false,
  )
  p.battle.cycles = 3
  p.enemy.toughness = 600
  await page.setViewportSize({ width: 320, height: 740 })
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await boot(page)
  await b('Импорт').click()
  await page
    .getByLabel('Файл JSON')
    .setInputFiles({ name: 'sam.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(p)) })
  await b('Журнал').click()
  const detail = page
    .locator('details')
    .filter({ has: page.locator('summary').filter({ hasText: 'Вторичное сгорание' }) })
    .last()
  await detail.locator('summary').click()
  await expect(detail).toContainText('Скорость босса237,6')
  await expect(detail).toContainText('Энергия плавления5 / 5')
  await expect(detail).toContainText('BHF: Небесный огонь')
  await expect(detail).toContainText('№ 302402002')
  await expect(detail).toContainText('Основная цель')
  await expect(detail).toContainText('Сосед')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const burn = page.locator('summary').filter({ hasText: 'Горение от Сэма' }).first()
  await burn.click()
  await expect(page.getByText('Осталось ходов · 2', { exact: true }).first()).toBeVisible()
  const paid = page.locator('summary').filter({ hasText: 'Плавление' }).first()
  await paid.click()
  await expect(page.getByText('Потеря HP за горящие ОН', { exact: false }).first()).toBeVisible()
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await b('Параметры боя').click()
  const target = page.getByLabel('Кого атакует')
  await expect(target.locator('option:checked')).toHaveText('По сценарию Сэма')
  await expect(page.getByLabel('Удары Сэма по отряду')).toBeChecked()
  await expect(page.getByLabel('Сила атаки Сэма')).toHaveValue('610.10575')
  await target.selectOption('first')
  await expect(page.getByText(/Ваши параметры заменяют удары/)).toBeVisible()
  await page.getByLabel('Удары Сэма по отряду').uncheck()
  await expect(target.locator('option[value="off"]')).toHaveText('Без атак')
  await expect(page.getByLabel('Сила атаки Сэма')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('Recalculating protects previous hit details until a delayed answer, including failure', async ({
  page,
}) => {
  await boot(page)
  const original = await page.getByTestId('total').innerText()
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  const cycles = page.getByLabel('Циклы', { exact: true })
  await cycles.selectOption('1')
  let finish!: () => void
  const blocked = new Promise<void>((resolve) => {
    finish = resolve
  })
  await page.route(
    '**/api/simulate',
    async (route) => {
      await blocked
      await route.continue()
    },
    { times: 1 },
  )
  const request = page.waitForRequest('**/api/simulate')
  await b('Рассчитать').click()
  await request
  try {
    await expect(page.locator('[inert]').getByTestId('total')).toHaveText(original, { timeout: 1500 })
    const inactive = b('Журнал')
    await inactive.scrollIntoViewIfNeeded()
    // A disabled subtree is still in the layout. Test real hit-testing and
    // focus rather than assuming that the element disappears from the DOM.
    await inactive.click({ force: true })
    await inactive.focus()
    await expect(inactive).not.toBeFocused()
    await expect(inactive).toHaveAttribute('aria-pressed', 'false')
  } finally {
    finish()
  }
  await expect(page.getByTestId('total')).not.toHaveText(original)
  await b('Журнал').click()
  await page.getByTestId('hit-detail').first().click()
  await expect(page.getByText('Множитель защиты').first()).toBeVisible()
  await cycles.selectOption('2')
  await page.route(
    '**/api/simulate',
    (route) => route.fulfill({ status: 503, json: { error: 'Временный отказ' } }),
    { times: 1 },
  )
  const failed = page.waitForResponse('**/api/simulate')
  await b('Рассчитать').click()
  await failed
  await expect(b('Выгрузить отчёт JSON')).toBeVisible()
  await expect(page.getByText(/Показан предыдущий расчёт/)).toBeVisible()
})

test('Both Fortune Sellers show the actual energy restored after the cap', async ({ page, request }) => {
  const {
    catalog: { stages },
    presets,
  } = await (await request.get('/api/catalog')).json()
  const p = withNode(presets[0].profile, stages, '8.2')
  p.battle.cycles = 5
  p.options.beamWidth = 2
  p.enemy.maxHp = 1
  for (const side of p.enemy.sides) side.maxHp = 1
  await page.setViewportSize({ width: 320, height: 720 })
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await boot(page)
  await b('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'fortune.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(p)),
  })
  await b('Журнал').click()
  const rewards = page.locator('summary').filter({ hasText: 'приз Торговца' })
  await expect(rewards).toHaveCount(2)
  await rewards.first().click()
  await expect(page.getByText('Приз Торговца удачей', { exact: true })).toBeVisible()
  await expect(page.getByText('+10 энергии', { exact: true })).toBeVisible()
  await rewards.last().click()
  await expect(page.getByText('+20 энергии', { exact: true })).toBeVisible()
  await expect(page.getByText('+0 энергии', { exact: true }).first()).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('War Armor lists the uncredited HP loss separately from party damage and progress', async ({
  page,
  request,
}) => {
  const {
    catalog: { stages },
    presets,
  } = await (await request.get('/api/catalog')).json()
  const p = withWave(
    presets[2].profile,
    stages.find((x: { key: string }) => x.key === '12.2.2'),
    0,
    true,
    true,
  )
  p.options.beamWidth = 5
  p.battle.cycles = 3
  await page.setViewportSize({ width: 320, height: 720 })
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await boot(page)
  await b('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'armor.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(p)),
  })
  const report = page.getByRole('group', { name: 'До последнего добивания' })
  await expect(report).toContainText('Всего в зачёт')
  await expect(report).toContainText('В урон отряда не включено')
  await b('Журнал').click()
  await page.locator('summary').filter({ hasText: 'броня разрушена' }).first().click()
  await expect(page.getByText(/Потеря HP за броню · цель 1/)).toBeVisible()
  await expect(page.getByText(/−1\s550\s260,7 HP/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('Mobile Legion report separates the copies from required targets and can switch off summons', async ({
  page,
  request,
}) => {
  const {
    catalog: { stages },
    presets,
  } = await (await request.get('/api/catalog')).json()
  const p = withNode(presets[5].profile, stages, '12.2')
  p.enemy.maxHp = 1
  for (const f of p.enemy.sides) f.maxHp = 1
  p.options.beamWidth = 2
  p.battle.cycles = 5
  await page.setViewportSize({ width: 320, height: 740 })
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await boot(page)
  await b('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'legion.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(p)),
  })
  await expect(page.getByTestId('copy-score')).toContainText(/Уничтожено · [1-9]/)
  await b('Цели').click()
  const targets = page.getByTestId('target-row')
  await expect(targets).toHaveCount(7)
  await expect(targets.nth(6)).toContainText('Копия')
  await page.getByLabel('Цель графика').selectOption('6')
  await b('Стойкость').click()
  const slider = page.getByRole('slider', { name: 'Стойкость цели 7 по времени' })
  await slider.press('Home')
  await expect(slider).toHaveAttribute('aria-valuetext', /^0 AV · 0$/)
  await b('Журнал').click()
  await page.locator('summary').filter({ hasText: 'Призыв копий' }).first().click()
  await expect(page.getByText('Копии героев', { exact: true })).toBeVisible()
  await expect(page.getByText(/1\s356\s478 HP/)).toHaveCount(4)
  await page.locator('summary').filter({ hasText: ' · копия' }).first().click()
  await expect(page.getByText(/Потеря HP босса · 2\s092\s851,9/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await b('Параметры боя').click()
  await b('Волна 2').click()
  await page.getByLabel('Призыв копий', { exact: true }).uncheck()
  await b('Готово').click()
  await b('Рассчитать').click()
  await b('Итог').click()
  await b('Цели').click()
  await expect(targets).toHaveCount(3)
  await expect(page.getByTestId('copy-score')).toHaveCount(0)
})

test('EX1 remains separate from a normal Eidolon in mobile import, manual settings, upgrade and refresh', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 790 })
  await boot(page)
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  const upload = async (flag?: number) => {
    const data = fribbels(['1204'])
    Object.assign(data.characters[0].form, { characterEx: flag, lightCone: '23010' })
    await b('Импорт').click()
    await page.getByLabel('Файл JSON').setInputFiles({
      name: 'jy.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(data)),
    })
  }
  await upload(1)
  const pick = b('В отряд · Цзин Юань')
  await expect(pick).toHaveAccessibleDescription(/E1 · EX1/)
  await pick.click()
  await b('Собрать отряд').click()
  const gear = page.getByRole('button', { name: 'Настроить Цзин Юань' })
  const check = page.getByRole('checkbox', { name: /Судьбоносный Эйдолон/ })
  await gear.click()
  await expect(check).toBeChecked()
  await check.uncheck()
  await expect(page.getByRole('button', { name: 'E1', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await b('Готово').click()
  await expect(gear).not.toContainText('EX')
  await b('Улучшить').click()
  await b('Уровни и эйдолоны').click()
  await b('Сравнить варианты').click()
  const candidate = page.locator('.candidate').filter({ hasText: 'Судьбоносный Эйдолон' })
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await candidate.getByRole('button', { name: 'Применить' }).click()
  expect((await sent).postDataJSON().profile.team[0]).toMatchObject({
    charId: '1204',
    eidolon: 1,
    affinitive: true,
  })
  await expect(gear).toContainText('E1 · EX1')
  await upload()
  await expect(pick).toHaveAccessibleDescription(/EX\?/)
  await page.getByText('Обновить текущий отряд из файла').click()
  await b('Обновить отряд и рассчитать').click()
  await expect(gear).toContainText('E1 · EX?')
  await gear.click()
  await expect(check).not.toBeChecked()
  await expect(page.getByText(/Статус неизвестен/)).toBeVisible()
})

test('damage before defense persists on mobile and can replay the first lethal trial', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 790 })
  await boot(page)
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await b('Параметры боя').click()
  await b('Без пробития').click()
  await page.getByLabel('Кого атакует').selectOption('blast')
  await page.getByLabel('Как задать удар').selectOption('raw')
  await page.getByLabel('Урон до защиты', { exact: true }).fill('100000')
  await page.getByLabel('Урон по соседям').fill('9000')
  await page.getByLabel('Энергия за удар').fill('10')
  await b('Готово').click()
  const reply = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await b('Рассчитать').click()
  const data = await (await reply).json()
  expect(
    data.byMember.some((m: { received?: { firstLethal?: number } }) => m.received?.firstLethal != null),
  ).toBe(true)
  await b('Журнал').click()
  await page.getByText('Атака противника', { exact: true }).first().click()
  await expect(page.getByText(/Урон по HP/).first()).toBeVisible()
  await b('Ротация').click()
  await expect(page.getByRole('columnheader', { name: 'Не хватило HP' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  const download = page.waitForEvent('download')
  await b('Выгрузить отчёт JSON').click()
  const { readFile } = await import('node:fs/promises')
  const exported = JSON.parse(await readFile(await (await download).path(), 'utf8'))
  expect(exported.profile.enemy.incoming).toEqual({
    target: 'blast',
    rawDamage: 100000,
    energy: 10,
    adjacent: { rawDamage: 9000, energy: 0 },
  })
  const replay = await page.request.post('/api/simulate', { data: { profile: exported.profile } })
  expect((await replay.json()).byMember).toEqual(data.byMember)
  await page.getByText('Серия боёв', { exact: true }).click()
  await page.getByLabel('Число боёв').selectOption('64')
  await b('Запустить серию').click()
  await expect(page.getByText(/Не хватило HP · 64 из 64/)).toBeVisible()
  await b('Показать бой с нехваткой HP').click()
  await expect(page.getByRole('dialog').getByRole('columnheader', { name: 'Не хватило HP' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('Gluttony II adds a finisher on each marked enemy in the mobile report', async ({ page, request }) => {
  const {
    catalog: { stages },
    presets,
  } = await (await request.get('/api/catalog')).json()
  const p = withNode(presets[0].profile, stages, '11.2')
  p.battle.cycles = 7
  p.enemy.maxHp = p.enemy.sides[0].maxHp = p.enemy.nextWave.foes[0].maxHp = 100
  await page.setViewportSize({ width: 320, height: 740 })
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await boot(page)
  await b('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'invasion.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(p)),
  })
  await b('Цели').click()
  const rows = page.getByTestId('target-row')
  await expect(rows.nth(0)).toContainText('Ненасытность II · шкала 40 HP · подавление 20 HP')
  await expect(rows.nth(1)).not.toContainText('Ненасытность')
  await expect(rows.nth(2)).toContainText('Ненасытность II · шкала 72 HP · подавление 36 HP')
  await b('Журнал').click()
  await page.getByLabel('Фильтр волны').selectOption('2')
  await page.locator('summary.event').filter({ hasText: 'Ненасытность II' }).click()
  await expect(page.getByText('Дополнительная шкала · 72 HP')).toBeVisible()
  await expect(page.getByText(/Подавление снимает столько/)).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('Zandar at 320px separates required deaths from minions and explains the AV clock and mode in the log', async ({
  page,
  request,
}) => {
  const {
    catalog: { stages },
    presets,
  } = await (await request.get('/api/catalog')).json()
  const p = withNode(presets[3].profile, stages, '11.1')
  p.enemy.maxHp = p.enemy.sides[0].maxHp = 1
  p.options.beamWidth = 2
  p.battle.cycles = 5
  await page.setViewportSize({ width: 320, height: 740 })
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await boot(page)
  await b('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'zandar.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(p)),
  })
  await expect(page.getByTestId('minion-score')).toContainText(/Побеждено · 1\d/)
  await b('Цели').click()
  await expect(page.getByTestId('target-row').filter({ hasText: 'Воин ярости' })).toHaveCount(4)
  await b('Журнал').click()
  await page.getByLabel('Фильтр героя').selectOption('minions')
  const rows = page.locator('summary.event')
  await expect(rows.first()).toContainText('Воины ярости')
  await rows.filter({ hasText: 'Режим обсуждения' }).first().click()
  const mode = page.getByTestId('zandar-mode').filter({ visible: true })
  await expect(mode).toContainText('Уязвимость босса+50%')
  await expect(page.getByText(/При появлении теряют 40%/).filter({ visible: true })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await b('Параметры боя').click()
  await b('Волна 2').click()
  await page.getByLabel('Смена режима Зандара', { exact: true }).uncheck()
  await b('Готово').click()
  await b('Рассчитать').click()
  await b('Итог').click()
  await b('Цели').click()
  await expect(page.getByTestId('target-row')).toHaveCount(3)
  await expect(page.getByTestId('minion-score')).toHaveCount(0)
})

test('An unavailable optional module keeps the simulation and editor intact', async ({ page }) => {
  // Simulate opening a cached tab immediately after a local rebuild. Only
  // the JS file for the gear tab is unavailable, the rest stays usable.
  let requested = 0
  await page.route(/\/(?:assets\/gear-[\w-]+\.js|web\/gear\.tsx)(?:\?.*)?$/, (route) => {
    requested++
    return route.fulfill({ status: 404, body: 'missing' })
  })
  await boot(page)
  const total = await page.getByTestId('total').innerText()
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  expect(requested).toBe(0)
  await b('Улучшить').click()
  await expect(page.getByRole('alert').filter({ hasText: 'Не удалось открыть вкладку' })).toBeVisible({
    timeout: 3000,
  })
  expect(requested).toBe(1)
  await b('Бой').click()
  await expect(page.getByTestId('total')).toHaveText(total)
  await page.unrouteAll()
  await b('Улучшить').click()
  await b('Обновить страницу').click()
  await expect(page.getByTestId('total')).toHaveText(total)
  await b('Улучшить').click()
  await expect(b('Сравнить варианты')).toBeVisible()
})

test('Swarm wave shows the selected ally, charge, healing and all stings on mobile', async ({
  page,
  request,
}) => {
  const {
    catalog: { stages },
    presets,
  } = await (await request.get('/api/catalog')).json()
  const p = withNode(presets[3].profile, stages, '12.1')
  p.enemy.maxHp = p.enemy.sides[0].maxHp = 1
  p.options.beamWidth = 2
  p.battle.cycles = 4
  p.enemy.nextWave.foes[0].nemesis = 2
  await page.setViewportSize({ width: 320, height: 740 })
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await boot(page)
  await b('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'swarm.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(p)),
  })
  await expect(page.getByTestId('enemy-healing')).toContainText('Восстановлено')
  await b('Цели').click()
  await expect(page.getByTestId('target-row').filter({ hasText: 'Незрелый жаложук' })).toHaveCount(4)
  await b('Журнал').click()
  await page.getByLabel('Фильтр героя').selectOption('minions')
  const rows = page.locator('summary.event')
  await expect(rows.first()).toContainText('Репликация генов')
  await rows.first().click()
  const mode = page.getByTestId('swarm-mode').filter({ visible: true })
  await expect(mode.first()).toContainText('Заклятый врагЧёрный Лебедь')
  await expect(mode.first()).toContainText('1 / 5')
  await rows.filter({ hasText: 'Первородная волна' }).first().click()
  await expect(mode.last()).toContainText('Лечение')
  await rows.filter({ hasText: 'взрыв жаложука' }).first().click()
  await expect(page.getByTestId('burst-receipt').filter({ visible: true })).toContainText('уязвимость +10%')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await b('Параметры боя').click()
  await b('Волна 2').click()
  await expect(page.getByLabel('Удары Роя по отряду')).toBeChecked()
  await expect(page.getByLabel('Сила атаки Роя')).toHaveValue('625.5117')
  const pick = page.getByLabel('Заклятый враг', { exact: true })
  await expect(pick).toHaveValue('2')
  await pick.selectOption('1')
  await b('Готово').click()
  await b('Рассчитать').click()
  await b('Итог').click()
  await b('Журнал').click()
  await page.getByLabel('Фильтр героя').selectOption('minions')
  await rows.first().click()
  await expect(mode.first()).toContainText('Заклятый врагКафка')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('Opening health by slot survives the editor, the API and a narrow report', async ({ page, request }) => {
  const {
    catalog: { characters },
    presets,
  } = await (await request.get('/api/catalog')).json()
  const p = presets[0].profile
  p.team = ['1105', '1104'].map((id) => characters.find((x: { id: string }) => x.id === id).member)
  p.team[1].lightcone = { id: '21023', superimposition: 1 }
  p.options.techniques = false
  // Isolate healing at entry from later enemy turns.
  p.enemy.attacks = 'off'
  p.battle.cycles = 1
  await page.setViewportSize({ width: 320, height: 740 })
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await boot(page)
  await b('Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'opening-hp.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(p)),
  })
  await expect(page.getByRole('button', { name: /Настроить Гепард/ })).toBeVisible()
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await b('Параметры боя').click()
  await page.getByLabel('Задать начальные HP отряда').check()
  await page.getByLabel('HP · 1 · Наташа').fill('40')
  await b('Готово').click()
  await b('Рассчитать').click()
  await b('Ротация').click()
  const hp = page.getByTestId('opening-hp')
  await expect(hp.locator('tbody tr').first()).toContainText('Наташа40%58%58%')
  await expect(hp.locator('tbody tr').last()).toContainText('Гепард100%100%100%')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await b('Параметры боя').click()
  await expect(page.getByLabel('HP · 1 · Наташа')).toHaveValue('40')
})

test('A field check can be opened as an editable profile and saved as personal HP observations', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 808 })
  await boot(page)
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await b('Справка').click()
  await page.locator('summary').filter({ hasText: 'Сверка с примерами' }).click()
  const row = page.getByRole('row').filter({ hasText: 'Фу Сюань · восстановление HP' })
  await row.getByText('Фу Сюань · восстановление HP').click()
  await row.getByRole('button', { name: 'Воспроизвести' }).click()
  const example = page.getByRole('dialog', { name: 'Повтор контрольного боя' })
  await expect(example.getByRole('link', { name: 'Перед лечением' })).toHaveAttribute('href', /426669a2/)
  await expect(example).toContainText('В пределах допуска')
  await b('Открыть в симуляторе').click()
  await expect(page.getByRole('button', { name: /Настроить Фу Сюань/ })).toBeVisible()
  await b('Журнал').click()
  await b('Сверить с игрой').click()
  const modal = page.getByRole('dialog', { name: 'Сверка с игрой' })
  await modal.getByLabel('Действие в хронологии').selectOption('0')
  for (const [key, n] of [
    ['hpBefore', '569'],
    ['healing', '8717'],
    ['hpAfter', '9286'],
  ]) {
    await modal.getByLabel('Показатель').selectOption('heal-0-' + key, { timeout: 3500 })
    await modal.getByLabel('Число в игре').fill(n)
    await modal.getByRole('button', { name: 'Добавить замер' }).click()
  }
  await expect(modal).toContainText('Совпало 3 из 3')
  const save = page.waitForEvent('download')
  await modal.getByRole('button', { name: 'Скачать замеры' }).click()
  const { readFile } = await import('node:fs/promises')
  const buffer = await readFile(await (await save).path())
  expect(JSON.parse(buffer.toString()).readings[1].at.heal).toEqual({
    index: 0,
    source: '1208',
    target: '1208',
    memo: false,
  })
  await modal
    .locator('input[type=file]')
    .setInputFiles({ name: 'healing.json', mimeType: 'application/json', buffer })
  await expect(modal).toContainText('Повторный расчёт')
  await expect(modal).toContainText('Совпало 3 из 3')
  expect(await modal.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
})

test('Swarm attacks on a phone show actual recipients, Wind Shear and editable automatic hits', async ({
  page,
  request,
}) => {
  const {
    catalog: { stages },
    presets,
  } = await (await request.get('/api/catalog')).json()
  const p = withWave(
    presets[3].profile,
    stages.find((x: { key: string }) => x.key === '12.1.2'),
    0,
    false,
    true,
  )
  p.battle.cycles = 4
  p.options.beamWidth = 2
  p.enemy.nemesis = 2
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await page.setViewportSize({ width: 320, height: 750 })
  await boot(page)
  await b('Импорт').click()
  const pending = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'swarm-attack.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(p)),
  })
  expect((await pending).ok()).toBe(true)
  await b('Журнал').click()
  const detail = (text: string) =>
    page
      .locator('details')
      .filter({ has: page.locator('summary.event').filter({ hasText: text }) })
      .first()
  const sting = detail('Шорох крыльев')
  await sting.locator('summary.event').first().click()
  await expect(sting).toContainText('Заклятый враг · Чёрный Лебедь')
  await expect(sting).toContainText(/Выветривание · 100.*слоёв · 1/)
  const dot = detail('Выветривание от жаложуков')
  await dot.locator('summary.event').first().click()
  // Enhanced Huohuo cleanses earlier stacks. A single sting remains
  // on Black Swan when the first Wind Shear ticks at 217.35 AV.
  await expect(dot).toContainText('Слоёв · 1')
  await expect(dot).toContainText('Урон по HP 171,4')
  await expect(dot).toContainText('Осталось ходов · 2')
  await expect(dot).toContainText('Урон по HP')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await b('Параметры боя').click()
  const target = page.getByLabel('Кого атакует')
  await expect(target.locator('option:checked')).toHaveText('По сценарию Роя')
  const toggle = page.getByLabel('Удары Роя по отряду')
  await expect(toggle).toBeChecked()
  const power = page.getByLabel('Сила атаки Роя')
  await expect(power).toHaveValue('625.5117')
  await target.selectOption('first')
  await expect(page.getByText(/Ваши параметры заменяют удары Роя/)).toBeVisible()
  await target.selectOption('off')
  await toggle.uncheck()
  await expect(target.locator('option:checked')).toHaveText('Без атак')
  await expect(power).toHaveCount(0)
  await toggle.check()
  await expect(power).toHaveValue('625.5117')
  await toggle.uncheck()
  await expect(page.getByLabel('Заклятый враг', { exact: true })).toHaveValue('2')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await b('Готово').click()
  const updated = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await b('Рассчитать').click()
  const r = await (await updated).json()
  expect(r.timeline.some((e: { action: string }) => e.action === 'sting')).toBe(true)
  expect(r.timeline.some((e: { incoming?: unknown; windShear?: unknown }) => e.incoming || e.windShear)).toBe(
    false,
  )
})
