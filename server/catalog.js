import { DATA, OVERRIDES, defaultMember } from '../vendor/engine2/index.js'
import { specialResources } from '../vendor/engine2/sim.js'
import { enemies, enemySources, makeEnemy } from './enemies.js'
import { stages } from './moc.js'
import { SUBSTAT_VALUES } from '../vendor/engine2/stats.js'
import { coneScope } from '../vendor/engine2/cones.js'
import { rotationExamples } from './rotations.js'
import { clockExamples, fieldChecks } from './field-checks.js'
import { observations, references } from './references.js'
import farms from './farms.json' with { type: 'json' }
import { guide } from './guides.js'
import names from './names.json' with { type: 'json' }
import minor from '../vendor/starrailres/minor.json' with { type: 'json' }
import { validateProfile } from '../shared/schema.js'
import { specialTraces } from '../shared/progression.js'

export const MODEL = 'rc-1.27'
export const focused = new Set([
  '1001',
  '1002',
  '1003',
  '1004',
  '1005',
  '1006',
  '1008',
  '1009',
  '1013',
  '1014',
  '1015',
  '1101',
  '1102',
  '1103',
  '1104',
  '1105',
  '1106',
  '1107',
  '1108',
  '1109',
  '1110',
  '1111',
  '1112',
  '1201',
  '1202',
  '1203',
  '1204',
  '1205',
  '1206',
  '1207',
  '1208',
  '1209',
  '1210',
  '1211',
  '1212',
  '1213',
  '1214',
  '1215',
  '1217',
  '1218',
  '1220',
  '1221',
  '1222',
  '1223',
  '1224',
  '1225',
  '1301',
  '1302',
  '1303',
  '1304',
  '1305',
  '1306',
  '1307',
  '1308',
  '1309',
  '1310',
  '1312',
  '1313',
  '1314',
  '1315',
  '1317',
  '1321',
  '1401',
  '1402',
  '1403',
  '1404',
  '1405',
  '1406',
  '1407',
  '1408',
  '1409',
  '1410',
  '1412',
  '1413',
  '1414',
  '1415',
  '1501',
  '1502',
  '1503',
  '1504',
  '1505',
  '1506',
  '1507',
  '1508',
  '1509',
  '1510',
  '1511',
  '1512',
  '1513',
  '8001',
  '8002',
  '8003',
  '8004',
  '8005',
  '8006',
  '8007',
  '8008',
  '8009',
  '8010',
])

export function makeMember(id) {
  const { charId, eidolon, skillLevels, lightcone, relics, statOverrides } = defaultMember(id)
  return {
    charId,
    eidolon,
    skillLevels: { ...skillLevels, ...specialTraces(DATA.characters[id].path) },
    lightcone,
    relics,
    statOverrides,
    policy: {
      mode: 'auto',
      ultMode: 'asap',
      sequence: 'EAA',
      buffTarget: null,
      fuaPerTurn: null,
    },
  }
}
const entry = (group, row) => ({ id: row.id, name: names[group][row.id] || row.nameEn, nameEn: row.nameEn })
let benchmarks
let observationResult
let recorded
let rotations
let clocks
export const catalog = {
  importByUid: process.env.RAILCRAFT_OFFLINE !== '1',
  get benchmarks() {
    return (benchmarks ??= references().map((row) =>
      row.replay
        ? { ...row, replay: { ...row.replay, profile: validateProfile(row.replay.profile, catalog) } }
        : row,
    ))
  },
  get rotations() {
    return (rotations ??= rotationExamples().map((item) => ({
      ...item,
      profile: validateProfile(item.profile, catalog),
    })))
  },
  get clocks() {
    return (clocks ??= clockExamples())
  },
  get fieldChecks() {
    return (recorded ??= fieldChecks())
  },
  get observations() {
    return (observationResult ??= observations())
  },
  model: MODEL,
  snapshot: DATA.version,
  release: DATA.release,
  rolls: SUBSTAT_VALUES,
  characters: Object.values(DATA.characters).map((c) => ({
    ...entry('characters', c),
    path: c.path,
    energyMax: specialResources.has(c.id) ? null : c.energyMax,
    element: c.element,
    rarity: c.rarity,
    guide: guide(c.id),
    support: focused.has(c.id) ? 'tested' : OVERRIDES[c.id] ? 'custom' : 'auto',
    member: makeMember(c.id),
    minor: minor[c.id],
    levelBonuses: Object.fromEntries(
      c.eidolons.filter((e) => e.skillLevelUp).map((e) => [e.rank, e.skillLevelUp]),
    ),
  })),
  lightcones: Object.values(DATA.lightcones).map((l) => ({
    ...entry('lightcones', l),
    rarity: l.rarity,
    path: l.path,
    ...coneScope(l, 'generic'),
  })),
  relics: Object.values(DATA.relicSets).map((r) => ({ ...entry('relicSets', r), kind: r.kind })),
  farms,
  enemies,
  enemySources,
  stages,
}
// These are illustrative builds with the original number of useful
// substat rolls. Change only the examples, never an imported profile.
function gear(m, subStats, mainStats = {}) {
  Object.assign(m.relics.mainStats, mainStats)
  m.relics.subStats = subStats
}
function swiftHealer(m) {
  gear(m, { hpPct: 7, spd: 8, effectRes: 4, critDmg: 3 })
}
function memoryPair([, , cyrene, hyacine]) {
  gear(cyrene, { spd: 12, critDmg: 3, critRate: 4, hpPct: 3 })
  swiftHealer(hyacine)
}
function march(m) {
  m.relics.set2 = '302'
  m.relics.mainStats.rope = 'energyRegen'
}
function fugue(m, rope) {
  gear(m, { breakEffect: 5, spd: 7, effectHitRate: 7 }, { rope })
}
function preset(name, ids, boss = '1005010', { targets = [], turnOrder = false, count = 1, setup } = {}) {
  const team = ids.map(makeMember)
  for (const i of targets) team[i].policy.buffTarget = team[0].charId
  if (turnOrder) {
    // Jing Yuan 135.532, Sunday 133.692. Reallocate rolls, avoid panel overrides.
    Object.assign(team[0].relics.subStats, { atkPct: 2, spd: 5 })
    Object.assign(team[1].relics.subStats, { critDmg: 12, spd: 3 })
  }
  setup?.(team)
  return {
    name,
    note: presetNotes[name],
    profile: validateProfile(
      {
        version: 1,
        team,
        enemy: {
          ...(typeof boss === 'string' ? makeEnemy(boss) : boss),
          count,
        },
        battle: { cycles: 3, startEnergyPct: 0.5, startSP: 3 },
        options: { critMode: 'expected', beamWidth: 8, techniques: false, ignoreConditions: false },
      },
      catalog,
    ),
  }
}
import { exchangeDemo } from './exchange-demo.js'
import { presetNotes } from './preset-notes.js'
export const presets = [
  preset('Зеле и Искорка', ['1102', '1306', '1202', '1217'], '1005010', {
    targets: [1, 2],
    setup([seele, sparkle, tingyun]) {
      // Survive the Echo's locked second attack without adding extra rolls.
      gear(tingyun, { spd: 8, atkPct: 3, hpPct: 4, effectRes: 4 })
      gear(seele, { critRate: 8, critDmg: 6, spd: 8 }, { feet: 'atkPct' })
      gear(sparkle, { spd: 13, critDmg: 6 })
    },
  }),
  preset('Зеле и Броня', ['1102', '1101', '1106', '1217'], '1005010', { targets: [1] }),
  preset('Сверхпробитие', ['1310', '1303', '8005', '1301']),
  preset('Периодический урон', ['1005', '1307', '1303', '1217'], '1014010'),
  preset('Ахерон', ['1308', '1106', '1218', '1301']),
  preset('Радость', ['1506', '1501', '1503', '1511'], '1005010', { targets: [2, 3] }),
  preset('Бонус-атаки', ['1220', '1112', '1309', '1304'], '1014010'),
  preset('Цзинлю и Блэйд', ['1212', '1205', '1101', '1217'], '3024010', {
    targets: [2],
    setup([jingliu, blade, bronya]) {
      gear(jingliu, { critRate: 12, critDmg: 7, spd: 3 }, { rope: 'hpPct' })
      gear(blade, { critRate: 5, critDmg: 10, hpPct: 4, spd: 3 })
      gear(bronya, { critDmg: 13, spd: 2, effectRes: 4 })
    },
  }),
  preset('Вельт и Серебряный Волк', ['1004', '1006', '1306', '1217'], '3024010', { targets: [2] }),
  preset('Кастория и Гиацина', ['1407', '1409', '8007', '1403'], '1005010', {
    targets: [2],
    setup: (team) => swiftHealer(team[1]),
  }),
  preset('Повелитель молний', ['1204', '1313', '1202', '1217'], '1014010', {
    targets: [1, 2],
    turnOrder: true,
  }),
  preset('Пожиратель Луны', ['1213', '1306', '1202', '1217'], '1004020', {
    targets: [1, 2],
    setup([lunae]) {
      gear(lunae, { critRate: 11, critDmg: 7, atkPct: 4 }, { body: 'critDmg', feet: 'atkPct' })
    },
  }),
  preset('Бутхилл и Фуга', ['1315', '1225', '1303', '1222'], '1004020', {
    targets: [1],
    setup: (team) => fugue(team[1], 'breakEffect'),
  }),
  preset('Контратаки Сварога', ['1107', '1001', '1202', '1217'], '1003010', {
    targets: [1, 2],
    setup: (team) => march(team[1]),
  }),
  preset('Парирование Юньли', ['1221', '1309', '1202', '1304'], '1004020', {
    targets: [2],
    setup: ([yunli]) => {
      yunli.policy.ultMode = 'beforeEnemy'
    },
  }),
  preset('Духи памяти', ['1402', '1413', '1415', '1409'], '8015020', { setup: memoryPair }),
  preset('Кастория и Кирена', ['1407', '8008', '1415', '1409'], '2005010', {
    count: 3,
    targets: [1, 2],
    setup: (team) => {
      memoryPair(team)
      team[1].eidolon = 4
    },
  }),
  preset('Эрудиция · Великая Герта', ['1401', '1405', '1403', '1409'], '2024010', {
    count: 5,
    setup: (team) => swiftHealer(team[3]),
  }),
  preset('Кафка и Гисиленса', ['1410', '1005', '1307', '1217'], '1004020', {
    count: 3,
    setup([hysilens]) {
      gear(hysilens, { effectHitRate: 7, spd: 9, atkPct: 3 }, { rope: 'atkPct' })
    },
  }),
  preset('Сверхпробитие Раппы', ['1317', '1321', '1225', '1222'], '3025010', {
    count: 5,
    targets: [2],
    setup: (team) => fugue(team[2], 'energyRegen'),
  }),
  preset('Фаенон и Керидра', ['1408', '1412', '1313', '1414'], '3024010', {
    targets: [1, 2, 3],
  }),
  preset('Эванесса и Яо Гуан', ['1505', '1502', '8010', '1503'], '1003010', {
    count: 3,
    targets: [2, 3],
    // An opening Ultimate would spend Energy before Certified Banger.
    setup(team) {
      gear(team[0], { critRate: 9, critDmg: 7, spd: 4, atkPct: 2 }, { body: 'critDmg' })
      gear(team[3], { defPct: 5, spd: 10 })
      team[0].policy.ultMode = 'auto'
    },
  }),
  preset('Арчер и Рин Тосака', ['1015', '1508', '1306', '1512'], '1005010', { targets: [2, 3] }),
  preset('Химеко и Звёздный экспресс', ['1510', '1313', '1414', '8006'], '3025010', {
    count: 3,
    targets: [1, 2],
  }),
  preset('Мортенакс Блэйд', ['1507', '1504', '1406', '1414'], '1022010', {
    count: 3,
    targets: [3],
  }),
  preset('Фэйсяо и Моцзэ E1', ['1220', '1223', '1309', '1304'], '1014010', {
    setup: (team) => {
      team[1].eidolon = 1
    },
  }),
  preset('Дань Хэн · конусы 3★', ['1002', '1009', '1001', '1105'], '1014010', {
    targets: [2],
    setup: (team) => {
      march(team[2])
      const ids = ['20000', '20012', '20003', '20001']
      team.forEach((m, i) => {
        m.lightcone = { id: ids[i], superimposition: 5 }
      })
      team[2].policy = { ...team[2].policy, mode: 'sequence', sequence: 'EAA' }
      team[3].policy = {
        ...team[3].policy,
        mode: 'priority',
        rules: [{ when: 'allyHP', value: 55, action: 'E' }],
        fallback: 'A',
      }
    },
  }),
  preset(
    'Герта и Химеко · подкрепления',
    ['1013', '1003', '1309', '1301'],
    {
      ...enemies.at(-1),
      name: 'Подкрепления',
      level: 85,
      spd: 132,
      elite: false,
      weak: ['Fire', 'Ice', 'Physical'],
      toughness: 30,
      maxHp: 85000,
      reinforcements: { energy: 5, goal: 30 },
    },
    { count: 5 },
  ),
  {
    training: true,
    name: 'Обмен снаряжением · учебный отряд',
    note: 'Откройте «Подбор» и выберите «Обмен». Сравните, кто выигрывает от чужих предметов и как при этом меняется общий урон.',
    profile: validateProfile(exchangeDemo(makeMember, enemies.at(-1)), catalog),
  },
]
