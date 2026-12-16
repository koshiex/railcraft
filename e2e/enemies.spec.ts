import { expect, test } from '@playwright/test'
import { pickPreset } from './editor-pick'

test('old JSON opts into real turns, credits on the curve lead to incoming observations', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 320, height: 820 })
  const profile = (await (await request.get('/api/catalog')).json()).presets[1].profile
  delete profile.enemy.attacks
  delete profile.enemy.attackId
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  const pending = () => page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await page.goto('/')
  await expect(page.getByTestId('total')).toBeVisible()
  await b('Импорт').click()
  const original = pending()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'archive.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(profile)),
  })
  expect((await (await original).json()).timeline.some((e: { incoming?: unknown }) => e.incoming)).toBe(false)
  const banner = b('Включить атаки и пересчитать')
  await expect(banner).toBeVisible()
  await expect(b('Энергия')).toHaveCount(0)
  const current = pending()
  await banner.click()
  const response = await current
  expect(response.request().postDataJSON().profile.enemy).toMatchObject({
    attacks: 'auto',
    attackId: 1005012,
  })
  const r = await response.json()
  const first = r.timeline.findIndex(
    (e: { cycle: number; incoming?: unknown }) => e.cycle === 1 && e.incoming,
  )
  expect(first).toBeGreaterThan(0)
  await expect(banner).toHaveCount(0)
  await b('Энергия').click()
  const graph = page.getByRole('slider', { name: /Энергия от ударов/ })
  await graph.press('End')
  await expect(graph).toHaveAttribute('aria-valuetext', '350 AV · 78,36')
  await page.getByLabel('Получатель энергии').selectOption('1102')
  await expect(page.locator('.legend')).toContainText('Сверх лимита · 9')
  await graph.press('Home')
  await graph.press('ArrowRight')
  await expect(graph).toHaveAttribute('aria-valuetext', '189,39 AV · 1')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const shortcut = page.getByRole('button', { name: /Атаки противников/ })
  await expect(shortcut).toContainText('+78,36')
  await shortcut.click()
  const who = page.getByLabel('Фильтр героя', { exact: true })
  await expect(who).toHaveValue('incoming')
  await expect(who).toBeInViewport()
  await expect(page.locator('.timeline .received-credit')).toHaveCount(6)
  await page.getByLabel('Фильтр цикла').selectOption('1')
  await expect(page.locator('.timeline .received-credit')).toHaveCount(2)
  await b('Сверить с игрой').click()
  const lab = page.getByRole('dialog', { name: 'Сверка с игрой' })
  await expect(lab.getByLabel('Действие в хронологии')).toHaveValue(String(first))
  await expect(lab.getByLabel('Показатель')).toHaveValue('incoming-0-energyAfter')
  await page.keyboard.press('Escape')
  await who.selectOption('1102')
  await shortcut.click()
  await expect(who).toHaveValue('incoming')
  await b('Журнал').click()
  await expect(who).toHaveValue('')
  await page.reload()
  await expect(banner).toHaveCount(0)
  await expect(shortcut).toBeVisible()
})

test('a phone opens the exact attempts behind the energy range and first ultimate timings', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await page.goto('/')
  await expect(page.getByTestId('total')).toHaveText(/\d+/)
  const ready = page.waitForResponse((r) => r.url().endsWith('/simulate'))
  await pickPreset(page, 'Периодический урон')
  await ready
  await page.getByText('Серия боёв', { exact: true }).click()
  await page.getByLabel('Начальное число', { exact: true }).fill('1198')
  await page.getByLabel('Число боёв').selectOption('8')
  const incoming = page.waitForResponse((r) => r.url().endsWith('/api/trials'))
  await page.getByRole('button', { name: 'Запустить серию' }).click()
  const { energyRuns } = await (await incoming).json()
  const region = page.getByRole('region', { name: 'Разброс по попыткам' })
  const row = energyRuns.find(
    (x: { credits: number[]; first: (number | null)[] }) =>
      new Set(x.credits).size > 1 && new Set(x.first.filter((v) => v != null)).size > 1,
  )
  expect(row).toBeTruthy()
  await region.getByLabel('Герой в серии').selectOption(row.charId)
  const first = row.first.filter((v: number | null) => v != null)
  for (const [label, index] of [
    ['Максимум', row.credits.indexOf(Math.max(...row.credits))],
    ['Раньше всего', row.first.indexOf(Math.min(...first))],
    ['Позже всего', row.first.indexOf(Math.max(...first))],
  ] as const) {
    const opened = page.waitForResponse((r) => r.url().endsWith('/api/attempt'))
    await region.getByRole('button', { name: label + ' · бой №' + (index + 1), exact: true }).click()
    const fight = await (await opened).json()
    expect(fight.search.index).toEqual(index)
    expect(
      fight.timeline.find(
        (e: { action: string; charId: string }) => e.action === 'Q' && e.charId === row.charId,
      )?.av ?? null,
    ).toEqual(row.first[index])
    await expect(page.getByRole('dialog')).toHaveAccessibleName('Бой №' + (index + 1))
    await page.keyboard.press('Escape')
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('A fatal hit can stop a recalculation and the switch persists without leaking into passive comparisons', async ({
  page,
}) => {
  await page.goto('/')
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await expect(page.getByTestId('total')).toHaveText(/\d+/)
  await b('Все параметры боя').click()
  await page.getByLabel('Кого атакует').selectOption('all')
  await page.getByLabel('Как задать удар').selectOption('raw')
  const raw = page.getByLabel('Урон до защиты', { exact: true })
  await raw.fill('100000')
  await raw.blur()
  const stop = page.getByRole('checkbox', { name: 'Остановить при нехватке HP' })
  await stop.check()
  await b('Готово').click()
  const pending = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await b('Рассчитать').click()
  const report = await (await pending).json()
  expect(report.stoppedAt).toBeGreaterThan(0)
  expect(report.timeline.at(-1).av).toBeCloseTo(report.stoppedAt, 1)
  await expect(page.getByTestId('lethal')).toContainText('остановлен на этом ударе')
  const passive = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await b('Сравнить без атак').click()
  expect((await (await passive).json()).stoppedAt).toBeUndefined()
  await b('Все параметры боя').click()
  await expect(stop).toBeChecked()
  await expect(raw).toHaveValue('100000')
})

test('choosing a move set preserves edited stats until the full enemy is applied. A duel is visible from its start to its outcome', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 840 })
  await page.goto('/')
  await expect(page.getByTestId('total')).toHaveText(/\d+/)
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await b('Все параметры боя').click()
  const dialog = page.getByRole('dialog')
  const speed = dialog.getByLabel('Скорость', { exact: true })
  const scenario = page.getByLabel('Сценарий противника')
  await expect(speed).toHaveValue('158.4')
  await scenario.selectOption('4033020')
  await expect(speed).toHaveValue('158.4')
  await b('Подставить характеристики противника').click()
  await expect(speed).toHaveValue('174.24')
  await expect(dialog.getByLabel('Стойкость полосы')).toHaveValue('160')
  await expect(dialog.getByLabel('Название противника')).toHaveValue('Боец чёрного течения')
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await b('Готово').click()
  const request = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await b('Рассчитать').click()
  const reply = await request
  const p = reply.request().postDataJSON().profile
  expect(p.enemy).toMatchObject({ attackId: 4033020, maxHp: 492862, attacks: 'auto', level: 95, spd: 174.24 })
  const report = await reply.json()
  const start = report.timeline.find((e: { duel?: { kind: string } }) => e.duel?.kind === 'start')
  expect(start.av).toBeCloseTo((2 * 10000) / 174.24, 2)
  expect(start.duel.limit).toBeCloseTo(0.3 * 492862, 2)
  await b('Журнал').click()
  await page.getByLabel('Фильтр героя').selectOption('incoming')
  const details = page
    .locator('details')
    .filter({ has: page.locator('summary.event', { hasText: 'Смертельная битва' }) })
    .first()
  await details.locator('summary.event').first().click()
  await expect(details).toContainText('До победы в дуэли')
  await expect(details).toContainText('обоим +50% скорости')
  const outcome = page
    .locator('details')
    .filter({ has: page.locator('summary.event', { hasText: 'Дуэль выиграна' }) })
    .first()
  await expect(page.locator('summary.event .received-credit').first()).toHaveText(/^\+\d/)
  const timeline = page.locator('.timeline')
  expect(await timeline.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await outcome.locator('summary.event').first().click()
  await expect(outcome).toContainText('Честь · +20% урона отряду на 2 хода')
  expect(await timeline.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('gear results explain incoming energy and hide unsafe candidates without submitting new builds', async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 320, height: 820 })
  const profile = (await (await request.get('/api/catalog')).json()).presets[0].profile
  profile.battle.cycles = 1
  profile.options.beamWidth = 1
  profile.enemy.incoming = { target: 'first', rawDamage: 5600, energy: 15 }
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  await page.goto('/')
  await expect(page.getByTestId('total')).toBeVisible()
  await b('Импорт').click()
  const pending = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'gear.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(profile)),
  })
  const original = await (await pending).json()
  expect(original.firstLethal.charId).toBe('1102')
  await b('Улучшить').click()
  const choose = (row: string, name: string) =>
    page.locator('.choice-row').filter({ hasText: row }).getByRole('button', { name, exact: true }).click()
  await choose('Тело', 'Крит. урон')
  await choose('Ноги', 'Скорость')
  await choose('Сфера', 'Атака %')
  await choose('Верёвка', 'HP %')
  await choose('Верёвка', 'Защита %')
  let count = 0
  page.on('request', (req) => {
    if (req.url().endsWith('/api/rank')) count++
  })
  const ranking = page.waitForResponse((r) => r.url().endsWith('/api/rank'))
  await b('Сравнить варианты').click()
  const ranked = await (await ranking).json()
  const candidates = page.locator('.candidate')
  await expect(candidates).toHaveCount(4)
  const regen = candidates.filter({ hasText: 'Бонус восст. энергии' })
  await expect(regen).toContainText('сверхспособностей 2')
  await expect(regen).toContainText('Энергия за удары +')
  await expect(regen).toContainText('Не хватило HP')
  expect(ranked.rows[0].enemyEnergy.credited).toBeGreaterThan(
    ranked.rows.find((r: { index: number }) => r.index === -1).enemyEnergy.credited,
  )
  const toggle = page.getByRole('checkbox', { name: /Скрыть замены с нехваткой HP/ })
  await toggle.check()
  await expect(candidates).toHaveCount(3)
  await expect(regen).toHaveCount(0)
  await expect(candidates.filter({ hasText: 'Исходная сборка' })).toContainText('Не хватило HP')
  await expect(candidates.filter({ hasText: 'Верёвка · HP %' })).not.toContainText('Не хватило HP')
  await toggle.uncheck()
  await expect(candidates).toHaveCount(4)
  expect(count).toEqual(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('automatic, passive and control fights preserve individual settings on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 820 })
  await page.goto('/')
  const b = (name: string) => page.getByRole('button', { name, exact: true })
  const mode = page.getByLabel('Кого атакует')
  const interval = page.getByLabel('Сценарий противника')
  const run = async () => {
    await b('Готово').click()
    const result = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
    await b('Рассчитать').click()
    const res = await result
    expect(res.ok()).toBeTruthy()
    return res.json()
  }
  await expect(page.getByTestId('total')).toHaveText(/\d+/)
  await page.getByRole('button', { name: /Условия боя/ }).click()
  await expect(page.getByText('Атаки по сценарию', { exact: true }).first()).toBeVisible()
  await b('Все параметры боя').click()
  await expect(mode).toHaveValue('auto')
  await expect(interval).toHaveValue('1005012')
  await interval.selectOption('2013010')
  await page.getByText(/Приёмы и энергия/).click()
  await expect(page.getByRole('table', { name: 'Приёмы противника' })).toContainText('Страх')
  await page.getByText(/Энергия по героям/).click()
  const opening = page.getByLabel(/Энергия · 1 ·/).first()
  await opening.fill('11.25')
  await opening.blur()
  const dialog = page.getByRole('dialog')
  expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await mode.selectOption('off')
  const off = await run()
  expect(off.timeline.some((e: { incoming?: unknown }) => e.incoming)).toBe(false)
  await b('Все параметры боя').click()
  await expect(mode).toHaveValue('off')
  await expect(interval).toHaveValue('2013010')
  await expect(opening).toHaveValue('11.25')
  await mode.selectOption('all')
  await page.getByLabel('Энергия за удар', { exact: true }).fill('17')
  const manual = await run()
  expect(manual.timeline.find((e: { incoming?: unknown }) => e.incoming).incoming[0].regeneration.base).toBe(
    17,
  )
  await b('Все параметры боя').click()
  await mode.selectOption('auto')
  const active = await run()
  expect(
    active.timeline.some((e: { enemyMove?: { id: number } }) => e.enemyMove?.id === 201301002),
  ).toBeTruthy()
  expect(active.total).not.toBe(off.total)
  await expect(page.getByRole('region', { name: 'Энергия от атак' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const comparison = page.getByRole('region', { name: 'Влияние атак' })
  const control = page.waitForResponse((r) => r.url().endsWith('/api/simulate'))
  await b('Сравнить без атак').click()
  const replay = await (await control).json()
  expect(replay.total).toBe(off.total)
  await expect(comparison.getByText('Первая сверхспособность', { exact: false }).first()).toBeVisible()
  const count = (a: { timeline: { action: string }[] }) => a.timeline.filter((e) => e.action === 'Q').length
  await expect(comparison.getByTestId('compare-ult')).toHaveText(count(off) + ' → ' + count(active))
  await expect(page.getByTestId('total')).toHaveText(
    new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 }).format(active.total),
  )
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await b('Журнал').click()
  const hit = active.timeline.find((e: { incoming?: unknown }) => e.incoming)
  const taken = hit.incoming.reduce(
    (sum: number, h: { damage: { taken: number } }) => sum + h.damage.taken,
    0,
  )
  const credited = hit.incoming.reduce(
    (sum: number, h: { regeneration: { credited: number } }) => sum + h.regeneration.credited,
    0,
  )
  const row = page.locator('summary.event:has(.received-credit)').first()
  const fmt = (value: number, digits: number) =>
    new Intl.NumberFormat('ru-RU', { maximumFractionDigits: digits }).format(value)
  await expect(row.locator('.received-credit')).toHaveText('+' + fmt(credited, 2))
  await expect(row.locator('.received-damage')).toHaveText('−' + fmt(taken, 0))
  await b('Сверить с игрой').click()
  const lab = page.getByRole('dialog', { name: 'Сверка с игрой' })
  const ix = active.timeline.findIndex((e: { incoming?: unknown }) => e.incoming)
  const first = active.timeline[ix].incoming[0]
  await lab.getByLabel('Действие в хронологии').selectOption(String(ix))
  const field = lab.getByLabel('Показатель')
  await expect(field).toHaveValue('incoming-0-energyAfter')
  for (const [key, value] of [
    ['beforeHit', first.hpBefore * first.maxHp],
    ['hitCredit', first.regeneration.credited],
    ['energyAfterReactions', first.energyAfterReactions],
  ]) {
    await field.selectOption('incoming-0-' + key)
    await lab.getByLabel('Число в игре').fill(String(Math.round(value)))
    await lab.getByRole('button', { name: 'Добавить замер' }).click()
  }
  const list = lab.getByRole('region', { name: 'Список замеров' })
  await expect(list.getByText(/Энергия после реакций/)).toBeVisible()
  expect(await lab.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
})
