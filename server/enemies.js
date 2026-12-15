import { DATA, defaultEnemy } from '../vendor/engine2/index.js'
import { enemyStats } from '../shared/enemies.js'
import { ELEMENTS } from '../shared/schema.js'

// Normal versions including phase 1 for multi-phase bosses. No stage-specific
// buffs. Summons and protection are resolved in the engine at runtime.
const pages = {
  1003010: {
    page: 'Silvermane_Lieutenant',
  },
  1004020: {
    page: 'Gepard_%28Boss%29',
    control: 0.5,
  },
  1005010: {
    attackId: 1005012,
    page: 'Cocolia%2C_Mother_of_Deception',
    freeze: 1,
    imprisonment: 1,
  },
  1014010: {
    page: 'Svarog_%28Boss%29',
    control: 0.5,
  },
  1022010: {
    page: 'Everwinter_Shadewalker',
    freeze: 1,
  },
  2004010: {
    page: 'Stellaron_Hunter%3A_Kafka',
    freeze: 0.5,
  },
  2005010: {
    page: 'Maddened_Feixiao',
    control: 1,
  },
  2013010: { page: 'Aurumaton_Gatekeeper' },
  2024010: {
    page: 'Abundant_Ebon_Deer',
    freeze: 0.5,
    imprisonment: 0.5,
  },
  3024010: {
    page: 'Argenti_%28Boss%29',
    control: 0.5,
  },
  3025010: {
    page: '%22Harmonious_Choir%22_The_Great_Septimus',
    control: 1,
  },
  8012010: {
    page: 'Voidranger%3A_Reaver',
  },
  8015020: {
    attackId: 8015021,
    page: 'Phantylia_the_Undying',
    freeze: 0.5,
    entanglement: 0.5,
  },
}
const names = {
  1005010: 'Коколия, Мать обмана',
  1004020: 'Гепард',
  1014010: 'Сварог',
  2013010: 'Ауруматон-привратник',
  2024010: 'Олень Изобилия',
  3024010: 'Аргенти',
  1003010: 'Лейтенант Среброгривых Стражей',
  2004010: 'Кафка',
  8015020: 'Фантилия',
  8012010: 'Рейнджер пустоты',
  2005010: 'Фэйсяо · сюжетный бой',
  1022010: 'Тень вечнозимья',
  3025010: 'Хор гармонии',
}
export const enemySources = Object.fromEntries(
  Object.entries(pages).map(([id, { page, ...status }]) => {
    const { hpBase, spd: speedBase, effectRes: resBase } = DATA.monsters[id]
    const { control = 0, attackId = Number(id), ...specific } = status
    return [
      names[id],
      {
        id,
        hpBase,
        speedBase,
        attackId,
        resBase,
        url: 'https://honkai-star-rail.fandom.com/wiki/' + page,
        controlRes: control,
        ...(Object.keys(specific).length ? { statusRes: specific } : {}),
      },
    ]
  }),
)

export function makeEnemy(id) {
  const { weak, res, toughness } = defaultEnemy(id)
  const name = names[id]
  const source = enemySources[name]
  const { spd, effectRes } = enemyStats(source, 95)
  return {
    name,
    attacks: 'auto',
    attackId: source.attackId,
    level: 95,
    count: 1,
    weak,
    res,
    spd,
    effectRes,
    controlRes: source.controlRes,
    ...(source.statusRes ? { statusRes: { ...source.statusRes } } : {}),
    ...(id === '3025010' ? { bars: 3 } : {}),
    ...(Number(id) === 2005010 ? { protection: 'shell' } : {}),
    toughness: toughness / 3,
    elite: !DATA.monsters[id].rank.startsWith('Minion'),
    ...(DATA.monsters[id].rank.endsWith('Boss') ? { boss: true } : {}),
    mode: 'normal',
    extraDefShred: 0,
    extraResShred: 0,
    extraVuln: 0,
  }
}
export const enemies = [
  ...Object.keys(names).map(makeEnemy),
  {
    name: 'Манекен',
    level: 95,
    count: 1,
    res: Object.fromEntries(ELEMENTS.map((e) => [e, 0])),
    weak: [...ELEMENTS],
    spd: 120,
    toughness: 120,
    mode: 'normal',
    elite: true,
    extraDefShred: 0,
    extraResShred: 0,
    extraVuln: 0,
  },
]
