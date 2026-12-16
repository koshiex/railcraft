import { test, expect, type Page } from '@playwright/test'

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' })
const modal = (page: Page, name: string) => page.getByRole('dialog', { name, exact: true })

async function open(page: Page) {
  await page.goto('/')
  await expect(page.getByTestId('total')).toBeVisible()
}

test('pick a cone, sets and a main affix from illustrated tiles without losing the draft', async ({
  page,
}) => {
  await open(page)
  await page.getByRole('button', { name: 'Настроить Зеле' }).click()
  const editor = modal(page, 'Настройка героя')
  const build = editor.getByRole('region', { name: 'Экипировка' })
  await expect(build).toBeVisible()
  await expect(build.locator('select')).toHaveCount(0)
  const tiles = build.getByRole('group', { name: 'Слоты реликвий' })
  await expect(tiles.getByRole('button')).toHaveCount(6)
  await expect(tiles.locator('img')).toHaveCount(6)
  const cone = button(page, /^Световой конус/)
  await expect(cone.locator('img')).toHaveCount(1)
  await cone.click()
  const choose = modal(page, 'Световой конус')
  await choose.getByLabel('Найти конус').fill('мнимый предмет')
  await expect(choose).toContainText('Ничего не найдено')
  await choose.getByLabel('Найти конус').fill('23019')
  await button(page, 'Все Пути').click()
  const other = choose.getByRole('button', { name: /Отражение прошлой меня/ })
  await expect(other.locator('img')).toBeVisible()
  await other.click()
  await expect(build).toContainText('Способность отключена')
  await button(page, 'S4').click()
  await button(page, /^Уровень конуса/).click()
  await button(page, '20/30').click()
  await expect(button(page, /^Уровень конуса/)).toHaveAttribute('value', '20/30')
  await cone.click()
  await page.keyboard.press('Escape')
  await expect(editor).toBeVisible()
  await expect(cone).toBeFocused()
  await expect(cone).toHaveAttribute('value', '23019')
  await button(page, /^Пещерный комплект/).click()
  const sets = modal(page, 'Пещерный комплект')
  await sets.getByLabel('Найти комплект').fill('musketeer')
  await sets.getByRole('button', { name: /Стрелок дикой пшеницы/ }).click()
  await page.getByLabel('Два пещерных комплекта по 2 предмета').check()
  await button(page, /^Пещерный комплект 2/).click()
  await expect(modal(page, 'Пещерный комплект 2').locator('button[value="102"]')).toHaveCount(0)
  await modal(page, 'Пещерный комплект 2').locator('button[value="108"]').click()
  await button(page, /^Планарный комплект/).click()
  await modal(page, 'Планарный комплект').locator('button[value="309"]').click()
  await button(page, /^Реликвия · Тело/).click()
  await modal(page, 'Основное свойство · Тело').locator('button[value="critDmg"]').click()
  await expect(button(page, /^Реликвия · Тело/)).toContainText('Крит. урон')
  await expect(build.locator('img').first()).toBeVisible()
  await expect
    .poll(() =>
      build
        .locator('img')
        .evaluateAll((imgs) => imgs.every((img) => (img as HTMLImageElement).naturalWidth > 0)),
    )
    .toBe(true)
  await button(page, 'Готово').click()
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await button(page, 'Рассчитать').click()
  expect((await sent).postDataJSON().profile.team[0]).toMatchObject({
    lightcone: { id: '23019', superimposition: 4, level: 20, ascension: 1 },
    relics: { pair: ['102', '108'], set4: null, set2: '309', mainStats: { body: 'critDmg' } },
  })
})

function scan() {
  const owners = ['1102', '1101']
  const base = [
    ['102', 'Head', 'HP'],
    ['102', 'Hands', 'ATK'],
    ['114', 'Body', 'CRIT Rate'],
    ['114', 'Feet', 'SPD'],
    ['309', 'Planar Sphere', 'Quantum DMG Boost'],
    ['309', 'Link Rope', 'Energy Regeneration Rate'],
  ]
  const relics = owners.flatMap((location) =>
    base.map(([set_id, slot, mainstat], i) => ({
      _uid: 'r_' + location + '_' + i,
      set_id,
      slot,
      mainstat,
      location,
      level: 15,
      rarity: 5,
      lock: false,
      substats: [
        { key: 'DEF', value: 33 },
        { key: 'ATK_', value: 8.6 },
        { key: 'CRIT DMG_', value: 11 },
        { key: 'Effect RES_', value: 6.9 },
      ],
    })),
  )
  const cones = owners.map((location) => ({
    _uid: 'c_' + location,
    location,
    id: '23001',
    level: 80,
    ascension: 6,
    superimposition: 1,
    lock: false,
  }))
  return {
    source: 'HSR-Scanner',
    version: 4,
    relics: [
      ...relics,
      { ...relics[4], _uid: 'free_orb', location: '' },
      { ...relics[4], _uid: 'other_orb', location: '1106' },
      { ...relics[4], _uid: 'locked_orb', location: '', lock: true },
    ],
    light_cones: [
      ...cones,
      { ...cones[0], _uid: 'free_cone', location: '', level: 70, ascension: 5 },
      { ...cones[0], _uid: 'twin_cone', location: '', level: 70, ascension: 5 },
      { ...cones[0], _uid: 'other_cone', location: '1106' },
      { ...cones[0], _uid: 'locked_cone', location: '', lock: true },
    ],
    characters: owners.map((id) => ({
      id,
      level: 80,
      ascension: 6,
      eidolon: 0,
      skills: { basic: 6, skill: 10, ult: 10, talent: 10 },
    })),
  }
}

test('mobile inventory keeps the exact spare copy and never duplicates a teammate’s gear', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 })
  await open(page)
  await button(page, 'Импорт').click()
  await page.getByLabel('Файл JSON').setInputFiles({
    name: 'sample.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(scan())),
  })
  await button(page, 'В отряд · Зеле').click()
  await button(page, 'В отряд · Броня').click()
  await button(page, 'Собрать отряд').click()
  await page.getByRole('button', { name: 'Настроить Зеле' }).click()
  await button(page, /^Световой конус/).click()
  const picker = modal(page, 'Световой конус')
  await picker.getByRole('button', { name: 'Из инвентаря' }).click()
  await expect(picker.locator('button[value="23001"]')).toHaveCount(3)
  await picker.getByLabel('Разрешить снятие с героев вне отряда').check()
  await expect(picker.locator('button[value="23001"]')).toHaveCount(4)
  await expect(picker.getByRole('button', { name: /Пела/ })).toHaveCount(1)
  expect(await picker.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await picker.getByRole('button', { name: /В ночи.*70\/70.*free_cone/ }).click()
  await expect(button(page, /^Уровень конуса/)).toHaveAttribute('value', '70/70')
  await button(page, /^Реликвия · Сфера/).click()
  const pieces = modal(page, 'Реликвии по слотам')
  await expect(pieces.getByRole('button', { name: /^Слот · Сфера/ })).toHaveAttribute('aria-pressed', 'true')
  await expect(pieces.locator('select')).toHaveCount(0)
  await button(page, 'Выбрать из инвентаря').click()
  const select = modal(page, 'Сфера · инвентарь')
  await expect(select.locator('button[value="other_orb"]')).toHaveCount(0)
  await select.getByLabel('Разрешить снятие с героев вне отряда').check()
  await expect(select.locator('button[value="other_orb"]')).toHaveCount(1)
  await expect(select.locator('button[value="r_1101_4"]')).toHaveCount(0)
  await expect(select.locator('button[value="locked_orb"]')).toHaveCount(0)
  expect(await select.evaluate((el) => el.scrollWidth - el.clientWidth)).toBe(0)
  await select.locator('button[value="free_orb"]').click()
  await button(page, 'Применить 6 предметов').click()
  await expect(page.getByText('Ручной ввод', { exact: true })).toHaveCount(0)
  await button(page, 'Готово').click()
  const sent = page.waitForRequest((r) => r.url().endsWith('/api/simulate'))
  await button(page, 'Рассчитать').click()
  const [seele, bronya] = (await sent).postDataJSON().profile.team
  expect(seele.coneSource).toMatchObject({ copyId: 'free_cone', owner: null, level: 70, ascension: 5 })
  expect(bronya.coneSource.copyId).toBe('c_1101')
  expect(seele.relics.items[4]).toMatchObject({ id: 'free_orb', owner: null })
  expect(bronya.relics.items[4]).toMatchObject({ id: 'r_1101_4', owner: '1101' })
})
