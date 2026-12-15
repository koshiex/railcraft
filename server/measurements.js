import { DATA, OVERRIDES } from '../vendor/engine2/index.js'
import {
  advance,
  buildContext,
  castSkill,
  initialState,
  logToArray,
  startBattle,
} from '../vendor/engine2/sim.js'

// The early game articles publish a final combat panel. These fixtures
// measure individual components without guessing a complete account,
// speed tuning, ascension or the number of turns before the screenshot.
const url = 'https://www.hoyolab.com/article/18525394'
const frames = [
  'https://upload-os-bbs.hoyolab.com/upload/2023/05/14/26950348/7de6671df6f11192457e649a4aeba818_7309100064322395499.jpg',
  'https://upload-os-bbs.hoyolab.com/upload/2023/05/14/26950348/27acf941208ea014627bfe8331eeaec0_3127754496209104288.jpg',
  'https://upload-os-bbs.hoyolab.com/upload/2023/05/14/26950348/85be47a245f2b5e26e82e713f00ca8b8_629012069405204386.jpg',
  'https://upload-os-bbs.hoyolab.com/upload/2023/05/14/26950348/c0ec8459d5c9fe5c2bb76b81f9199209_265000167184826859.jpg',
  'https://upload-os-bbs.hoyolab.com/upload/2023/05/14/26950348/df41fcefa4b6fc48d66a32f06ad88963_1665956082744523285.jpg',
  'https://upload-os-bbs.hoyolab.com/upload/2023/05/14/26950348/9f675fab184f37b49eaf85134a156a12_6625632588478891333.jpg',
  'https://upload-os-bbs.hoyolab.com/upload/2023/05/14/26950348/d158fb5388c7242a5f392feaa197e152_7321296286108713112.jpg',
  'https://upload-os-bbs.hoyolab.com/upload/2023/05/14/26950348/beef710fb6a1d5a78ccb7be09ae6ac0e_2613128671166234002.jpg',
  'https://upload-os-bbs.hoyolab.com/upload/2023/05/14/26950348/158abcdbd6d5c12b6fe6be390029661c_2094363138006470213.jpg',
  'https://upload-os-bbs.hoyolab.com/upload/2023/05/14/26950348/cff0a4f17ae678fd58cef71da544dfec_5071571087463518629.jpg',
  'https://upload-os-bbs.hoyolab.com/upload/2023/05/14/26950348/7e0590d530701a0f5bf9dcdb75583807_1901415551353854413.jpg',
]
export const unit = (id, level, stats, skillLevels = {}, extra = {}) => ({
  charId: String(id),
  level,
  eidolon: 0,
  relics: null,
  lightcone: null,
  skillLevels,
  statOverrides: { atk: 1000, spd: 100, critRate: 0, critDmg: 0.5, elementDmg: 0, ...stats },
  policy: { mode: 'basicOnly', ultMode: 'off' },
  ...extra,
})
export function arena(team, enemy, options = {}) {
  const ctx = buildContext(
    DATA,
    {
      team,
      enemy: { count: 1, spd: 100, level: 49, weak: [], allowBreak: false, ...enemy },
      battle: { cycles: 4, startSP: 5, maxSP: 5, startEnergyPct: 0 },
      options: { techniques: false, critMode: 'never', ignoreConditions: true, ...options },
    },
    OVERRIDES,
  )
  const state = startBattle(initialState(ctx), ctx)
  return {
    ctx,
    state,
    cast: (slot = 'basic', i = 0) => castSkill(state, ctx, i, ctx.members[i].skills[slot], slot),
    ticks() {
      // Only advance the enemy clocks, through the second DoT tick.
      for (const u of state.units) u.nextAv = 350
      advance(state, ctx)
      return logToArray(state.log).filter((e) => e.action === 'DoT' || e.action === 'breakStatus')
    },
  }
}
const frame = (i, name, actual, expected, detail) => ({
  name,
  actual,
  expected,
  tolerance: 1,
  detail,
  url,
  source: 'HoYoLAB · Nable',
  screenshot: frames[i],
})

function dots() {
  const b = arena(
    [
      unit(1103, 60, { atk: 1820, elementDmg: 0.206 }, { skill: 4 }),
      unit(
        1109,
        40,
        { atk: 1294, elementDmg: 0.323 },
        { skill: 3 },
        { lightcone: { id: '21026', level: 50, ascension: 3, superimposition: 2 } },
      ),
    ],
    { res: { Fire: 0.2, Thunder: 0.2 }, weak: ['Wind', 'Imaginary'] },
  )
  b.cast('skill')
  b.cast('skill', 1)
  const first = b.ticks()
  // Sampo's 5 impacts distributed over 3 targets put two Wind Shears
  // on the focus. Only the two-stack tick is being tested here.
  const s = arena(
    [
      unit(
        1108,
        40,
        { atk: 474 },
        { talent: 3 },
        { lightcone: { id: '21008', level: 30, ascension: 1, superimposition: 1 } },
      ),
    ],
    { count: 3, level: 40, res: { Wind: 0 } },
  )
  s.cast('skill')
  const wind = s.ticks().find((e) => e.charId === '1108' && !e.hits[0].position)
  return [
    frame(
      0,
      'Сервал · Шок',
      first.find((e) => e.charId === '1103').damage,
      441,
      'Уровень 60, навык ур. 4, 1820 АТК, электрический урон +20,6%. Цель ур. 49 с целой стойкостью и сопротивлением 20%. Сверяем первый тик в 52% от атаки.',
    ),
    frame(
      1,
      'Хук · Горение',
      first.find((e) => e.charId === '1109').damage,
      198,
      'Уровень 40, навык ур. 3, 1294 АТК, огненный урон +32,3%. «Гав! Время прогулок!» S2 даёт ещё 20% по горящей цели. Цель ур. 49, сопротивление 20%, стойкость цела.',
    ),
    frame(
      2,
      'Сампо · два слоя Выветривания',
      wind.damage,
      127,
      'Уровень 40, талант ур. 3, 474 АТК, «Взгляд жертвы» S1. Равные уровни, сопротивление ветру 0%, стойкость цела. Два слоя по 24%. Проверяем величину тика при заданном числе слоёв.',
    ),
  ]
}

// Start just before the final 10 points of toughness are removed. Damage
// uses the full original gauge. Previous attacks are not part of the claim.
function broken(id, level, be, max, stacks = 1, hp = 35245) {
  const element = DATA.characters[id].element
  const b = arena([unit(id, level, { breakEffect: be }, { basic: 1 })], {
    level: 50,
    toughness: max,
    elite: max === 300,
    maxHp: hp,
    allowBreak: true,
    weak: [element],
    res: { [element]: 0 },
  })
  b.state.enemy.toughness = 30
  const initial = b.cast().hits.find((h) => h.type === 'break').dmg
  for (let i = 1; i < stacks; i++) b.cast()
  return { initial, ticks: b.ticks().map((t) => t.damage) }
}
export function frameChecks() {
  const quantum = broken(1102, 60, 0.046, 60, 4)
  const phys = broken(8001, 60, 0.425, 60)
  const wind = broken(1002, 60, 0.353, 300)
  const bleed = broken(1206, 4, 0.311, 300)
  return [
    ...dots(),
    frame(
      8,
      'Зеле · квантовое пробитие',
      quantum.initial,
      412,
      'Герой ур. 60, противник ур. 50. Эффект пробития 4,6%, исходная стойкость 20. Сравниваем отдельный белый удар на кадре.',
    ),
    frame(
      9,
      'Первопроходец · физическое пробитие',
      phys.initial,
      2244,
      'Герой ур. 60, противник ур. 50. Эффект пробития 42,5%, исходная стойкость 20. Урон прямой атаки исключён.',
    ),
    frame(
      10,
      'Дань Хэн · ветряное пробитие',
      wind.initial,
      4794,
      'Герой ур. 60, противник ур. 50. Эффект пробития 35,3%, исходная стойкость 100, сопротивление ветру 0%.',
    ),
    frame(
      5,
      'Дань Хэн · Выветривание от пробития',
      wind.ticks[0],
      3551,
      'Элитная цель ур. 50. Три слоя, пока враг пробит. У Дань Хэна ур. 60 эффект пробития 35,3%.',
    ),
    frame(
      4,
      'Сушан · Кровотечение от пробития',
      bleed.ticks[1],
      122,
      'Сушан ур. 4, эффект пробития 31,1%. Для цели ур. 50 со стойкостью 100 срабатывает предел по уровню героя. Сравниваем второй тик после восстановления стойкости.',
    ),
    frame(
      6,
      'Зеле · Связывание, 4 слоя',
      quantum.ticks[0],
      2197,
      'Герой ур. 60, противник ур. 50. Эффект пробития 4,6%, стойкость 20. После пробития ещё три атаки до срабатывания эффекта.',
    ),
  ]
}

// The author's calculations rounded several intermediate factors. Keep the
// worksheet, the observed value and the direct engine output separate.
export const launch = '6afd96fa9660510232f291909646551af52e6f96'
export const archive = 'https://github.com/imakokoda/StarRailData/tree/' + launch + '/ExcelOutput'
// Candidate stage from OSPRODWin 1.0.5, not a change to present-day stats.
export const shadowHP = 1023 * 22.14011700032279 * 1.400000000372529
export function frameDifferences() {
  const quantum = broken(1102, 60, 0.046656, 60, 4)
  const entangle = (be) => broken(1102, 60, be, 300, 5).ticks[0]
  const bleed = (be, hp) => broken(8001, 60, be, 300, 1, hp).ticks[1]
  const common = { source: 'HoYoLAB', url, roundedWorksheet: true }
  return [
    {
      ...common,
      name: 'Зеле · Связывание, 5 слоёв',
      caption: 'Скриншот Зеле',
      screenshot: frames[7],
      detail:
        'Уровни 60 и 50. Эффект пробития 4,6%, пять слоёв на цели с исходной стойкостью 100. В тексте автор округлил базу пробития до 1640. В таблице для ур. 60 значение 1640,3068.',
      sensitivity: 'эффект пробития до 4,7%',
      alternative: {
        detail:
          'При отсечении дробей белые значения 1388 HP, 863 атаки и 607 защиты в архиве совпадают только с Зеле 60/60 и «Круизом по галактике» 60/60. Если эффект пробития задан только свойствами реликвий, для видимых 4,6% подходит значение 4,6656%. Для пробития, четырёх слоёв Связывания и пяти слоёв на разных целях в игре видны 412, 2197 и 8240. При отбрасывании дробной части все три совпадают. При округлении к ближайшему целому совпадает только первое.',
        values: [quantum.initial, quantum.ticks[0], entangle(0.046656)],
        url: archive,
      },
      observed: 8240,
      worksheet: 8234.11,
      digits: 2,
      actual: entangle(0.046),
      upper: entangle(0.047),
      precision: {
        detail: 'Одно среднее усиление эффекта пробития реликвии 4★ даёт 4,6656%. Урон при таком значении',
        low: entangle(0.041472 + 0.005184),
      },
    },
    {
      ...common,
      name: 'Первопроходец · Кровотечение',
      caption: 'Скриншот Первопроходца',
      screenshot: frames[3],
      detail:
        'Уровни 60 и 50. Эффект пробития 70,6%. Берём второй тик Кровотечения после восстановления стойкости, для которого в статье использован множитель 0,9. Урон ограничен 7% максимального HP цели. Автор оценил HP в 35 245 и округлил множитель защиты до 0,533. Точное HP в источнике неизвестно.',
      sensitivity: 'эффект пробития до 70,7% при тех же 35 245 HP',
      alternative: {
        detail:
          'В архиве 1.0.5 для Тени хранительницы ур. 50 найден этап 1012033. Максимум HP по таблицам около 31 709. Ниже два тика с эффектом пробития 70,6%. Первый проходит до восстановления стойкости и согласуется с числом 2019 на скриншоте. Шкала стойкости на кадре пуста. Номер этапа не виден, а точное значение эффекта пробития неизвестно.',
        values: broken(8001, 60, 0.706, 300, 1, shadowHP).ticks.slice(0, 2),
        url: archive,
      },
      observed: 2019,
      worksheet: 2018.9,
      digits: 1,
      actual: bleed(0.706, 35245),
      upper: bleed(0.707, 35245),
    },
  ]
}

// DaitoByte, KQM, 2023-05-04. Only the control row was used to infer
// Basic and Skill ranks. Keep the inferred ranks fixed when the relic moves.
export function sphereTest(sphere, [basicB, basicT, skill] = [1, 2, 4]) {
  const b = arena(
    [
      unit(1211, 50, { atk: 600, elementDmg: sphere === 0 ? 0.119 : 0 }, { basic: basicB }),
      unit(
        1202,
        50,
        { atk: 602, elementDmg: sphere === 1 ? 0.119 : 0 },
        { basic: basicT, skill, talent: 3 },
        { disabledEffects: ['1202:trace:1202102:0'] },
      ),
    ],
    { level: 36, weak: ['Physical', 'Ice'], res: { Thunder: 0.2 }, allowBreak: true, toughness: 60 },
  )
  const basic = (i) => b.cast('basic', i).hits.map((h) => h.dmg)
  const first = basic(0),
    second = basic(1)
  b.cast('skill', 1)
  return [...first, ...second, ...basic(0), basic(1)[2]]
}
export function sphereExperiment() {
  const controls = sphereTest(null)
  const owner = sphereTest(1),
    ally = sphereTest(0)
  const detail =
    'Уровень 50, противник ур. 36. По порядку указаны базовые удары Байлу и Тинъюнь (две части), затем усиленная атака Байлу и два добавочных попадания от Благословения. Уровни двух базовых атак и навыка Тинъюнь восстановлены по контрольной строке без сферы. При переносе сферы электрического урона +11,9% меняется только её владелец.'
  const source = 'KQM · DaitoByte'
  const link =
    'https://docs.google.com/spreadsheets/d/18swR7bqRVjG6RI0FHuKryU5OZ9Cs9q5OwP3PG1Gtc3s/edit#gid=0'
  return [
    {
      name: 'Тинъюнь · сфера на Тинъюнь',
      source,
      url: link,
      detail:
        detail +
        ' По сравнению с контрольными ударами ' +
        controls.slice(-2).map(Math.floor).join(' и ') +
        ' прибавки нет.',
      expected: 102,
      actual: owner.at(-1),
      parts: owner,
      observedParts: [120, 48, 113, 141, 73, 102],
      tolerance: 1,
    },
    {
      name: 'Тинъюнь · сфера на Байлу',
      source,
      url: link,
      detail:
        detail + ' Теперь усиливаются оба добавочных удара. В таблице отдельно сравнивается урон от таланта.',
      expected: 114,
      actual: ally.at(-1),
      parts: ally,
      observedParts: [134, 43, 101, 158, 82, 114],
      tolerance: 1,
    },
  ]
}
