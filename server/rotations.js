// External benchmarks, then two independent worked examples (arithmetic
// spelled out in test/rotations.test.js). All inputs are ordinary profiles.
// Never derive a target value from a run of the simulator.
import { ELEMENTS } from '../shared/schema.js'

function actor(charId, eidolon, sequence, statOverrides, cone, superimposition = 5, buffTarget = null) {
  return {
    charId,
    eidolon,
    skillLevels: { basic: 6, skill: 10, ult: 10, talent: 10 },
    lightcone: cone ? { id: cone, superimposition } : null,
    relics: null,
    statOverrides,
    policy: { mode: 'sequence', sequence, ultMode: 'asap', buffTarget, fuaPerTurn: null },
  }
}

function profile(team, cycles, startSP, startEnergyPct, weak, foe = {}) {
  return {
    version: 1,
    team,
    enemy: {
      name: 'Контрольная цель',
      count: 1,
      level: 95,
      spd: 100,
      weak,
      res: Object.fromEntries(ELEMENTS.map((k) => [k, weak.includes(k) ? 0 : 0.2])),
      mode: 'locked',
      toughness: 120,
      extraDefShred: 0,
      extraResShred: 0,
      extraVuln: 0,
      ...foe,
    },
    battle: { cycles, startSP, startEnergyPct },
    options: { critMode: 'expected', beamWidth: 1, techniques: false, ignoreConditions: false },
  }
}

export function asta(sequence, s5, energyRegen) {
  return profile([actor('1009', 0, sequence, { spd: 100, energyRegen }, s5 ? '21004' : null)], 1, 3, 1, [], {
    spd: 50,
  })
}
export function guinaifen(sequence, eidolon, energyRegen) {
  const prep = eidolon ? 'E' : ''
  const hero = actor('1210', eidolon, prep + sequence, { spd: 100, effectHitRate: 1, energyRegen })
  return profile([hero], hero.policy.sequence.length, 5, eidolon ? 0.75 : 1, [], {
    initialAVRatio: 2,
    effectRes: 0,
  })
}

// Translate combat panels to inputs once. Dynamic bonuses already simulated
// by skills and equipment must not be counted twice.
function anaxa() {
  const hero = actor(
    '1405',
    6,
    'EEEA',
    {
      atk: 5822.3603516 - 0.6 * (756.756 + 582.12),
      hp: 3651.2683105,
      def: 1674.0800781,
      spd: 175.1921082,
      critRate: 1.314,
      critDmg: 5.0139999 - 1.4,
      elementDmg: 6.0868 - (0.5 + 0.324 + 1 + 0.2 + 0.2 + 0.2 + 0.25),
      effectHitRate: 0.432,
      energyRegen: 0,
      breakEffect: 0.648,
      effectRes: 0.932,
    },
    '23041',
  )
  hero.relics = {
    set4: '122',
    set2: '309',
    mainStats: { body: 'critDmg', feet: 'spd', sphere: 'dmgBonus_Wind', rope: 'atkPct' },
    subStats: {},
  }
  return profile([hero], 2, 3, 0.5, [...ELEMENTS], {
    name: 'Fribbels · Анакса',
    spd: 50,
    extraResShred: 0.24,
    extraDefShred: 0.16,
  })
}
function acheron() {
  const hero = actor(
    '1308',
    6,
    'EEEEA',
    {
      atk: 5081.6889781,
      hp: 4360.8474121,
      def: 1283.574585,
      spd: 127,
      critRate: 1.026 - 0.18,
      critDmg: 5.6319999,
      elementDmg: 2.8388 - 0.9 - 0.8,
      effectHitRate: 0.432,
      energyRegen: 0,
      breakEffect: 0.648,
      effectRes: 0.432,
    },
    '23024',
  )
  const ally = actor('1218', 6, 'EAA', { spd: 20 })
  return profile([hero, ally], 4, 5, 0.5, ['Thunder'], {
    name: 'Fribbels · Ахерон',
    extraResShred: 0.37,
    extraDefShred: 0.3,
    extraVuln: 1.4934,
  })
}

const fribbels =
  'https://github.com/fribbels/hsr-optimizer/blob/a148c3dea5fe535d5e8432861ad4192c326804cd/src/lib/simulations/tests/statSim/statSim.test.ts'
const point = (label, expected, at, tolerance = 0.05) => ({
  label,
  expected,
  at: Array.isArray(at) ? at : [at],
  tolerance,
})
export function rotationExamples() {
  return [
    {
      title: 'Анакса · пять атак подряд',
      source: 'Fribbels · Анакса',
      url: fribbels + '#L35-L87',
      detail:
        'Анакса E6S5. Первые E и E+ готовят заряды и энергию. Дальше Q, два платных навыка и два бесплатных. Первый E после Q получает бонус Учёного. Базовая атака проверяется отдельно. Усиления Воскресенья, Зарянки и Хохо зафиксированы в характеристиках. Их собственные ходы в этот расчёт не входят.',
      profile: anaxa(),
      charId: '1405',
      metric: 'damage',
      sequence: ['E', 'E+', 'Q', 'E', 'E+', 'E', 'E+', 'Q', 'A', 'E+'],
      checks: [
        point('Базовая атака', 352794.5246537, 8),
        point('Первый E после Q', 1359471.2947962, 3),
        point('Первая Q', 564471.2394459, 2),
        point('Q → E → E+ → E → E+', 5858482.8126597, [2, 3, 4, 5, 6], 0.2),
      ],
    },
    {
      title: 'Ахерон · три атаки и формула',
      source: 'Fribbels · Ахерон',
      url: fribbels + '#L89-L141',
      detail:
        'Ахерон E6S5. Берём последние E, Q и A при полных зарядах Громового ядра. Цзяоцю активирует бонус Небытия, его скорость для проверки снижена до 20. Усиления команды зафиксированы. Последняя строка трижды учитывает одну Q по формуле источника. За это время в журнале сыграна одна такая Q.',
      profile: acheron(),
      charId: '1308',
      metric: 'damage',
      sequence: ['E', 'Q', 'E', 'E', 'E', 'Q', 'A'],
      checks: [
        point('Базовая атака', 458704.4993477, 6),
        point('Последний E', 733927.1989564, 4),
        point('Вторая Q', 2623275.5197605, 5),
        point('Формула 3 × Q + E', 8603753.7582378, [5, 5, 5, 4]),
      ],
    },
    {
      title: 'Гуйнайфэнь · энергия после Горения',
      url: 'https://docs.google.com/spreadsheets/d/1vNcqhCyrHkFH7_evql0eb0tIDAtmGucFd5VMd-bYECQ/edit?gid=651177352',
      source: 'Camaraderia · AG12–AG16',
      detail:
        'Гуйнайфэнь E4. Первым E накладываем Горение. После Q восстанавливается 5 энергии и ещё 2 за Горение. Далее учитываем тики после каждого хода и 19,4394% восстановления энергии. Расчётная сумма таблицы в последней строке 137,35531. В игре запас ограничен 120, затем снова срабатывает Q.',
      profile: guinaifen('EAEA', 4, 0.194394),
      charId: '1210',
      metric: 'energy',
      sequence: ['E', 'Q', 'E', 'DoT', 'A', 'DoT', 'E', 'DoT', 'A', 'Q', 'DoT'],
      checks: [
        point('После Q', 8.360758, 1),
        point('E · 200 AV', 46.581366, 3),
        point('A · 300 AV', 72.858034, 5),
        point('E · 400 AV', 111.078642, 7),
        point('A · предел', 120, 8),
      ],
    },
    {
      title: 'Аста · заряд за два хода',
      source: 'JAMayo13240 · F144',
      url: 'https://github.com/JAMayo13240/hsr-spreadsheet/blob/b5093084244742837e3582dab871b70f05cc3eff/Honkai%20Star%20Rail%20Energy%20Calculator.xlsx',
      detail:
        'Аста E0 с «Воспоминаниями о прошлом» S5. Сверхспособность возвращает 5 энергии. Навык и базовая атака дают 30 и 20, конус добавляет по 8 за каждую. Лист Support Energy Sheet использует 24,4% восстановления. В журнале результат округлён до десятых.',
      profile: asta('EA', true, 0.244),
      charId: '1009',
      metric: 'energy',
      sequence: ['Q', 'E', 'A'],
      checks: [point('Q → E → A', 88.324, 2)],
    },
    {
      title: 'Зеле · сверхспособность под усилением Брони',
      source: 'Ручной расчёт · порядок действий',
      url: 'https://wikiwiki.jp/star-rail/速度/行動値',
      detail:
        'Расчёт по правилам для четырёх героев E0. Пела снижает защиту на 40%, Хохо и Броня прибавляют к атаке 95% от базы. На 60,24 AV Зеле набирает энергию навыком и ставит сверхспособность в очередь. На оба удара действуют +66% урона от навыка Брони и +30% от её конуса S1. Переключите Зеле на «После своего хода», чтобы увидеть разницу.',
      profile: profile(
        [
          actor(
            '1102',
            0,
            'EEE',
            { spd: 160, atk: 3000, critRate: 0.8, critDmg: 1.6, elementDmg: 0.3888 },
            '23001',
            1,
          ),
          actor('1101', 0, 'EAA', { spd: 166, critDmg: 2 }, '23003', 1, '1102'),
          actor('1106', 0, 'EAA', { spd: 174, effectHitRate: 1 }),
          actor('1217', 0, 'EAA', { spd: 170 }, null, 1, '1102'),
        ],
        1,
        5,
        0.6,
        ['Quantum'],
        { mode: 'normal', spd: 50, effectRes: 0, toughness: 180 },
      ),
      charId: '1102',
      metric: 'damage',
      sequence: ['E', 'Q', 'E'],
      checks: [point('Навык', 60413.0976729, 0), point('Сверхспособность', 212015.045057, 1)],
    },
    {
      title: 'Светлячок · порог 300% эффекта пробития',
      source: 'Ручной расчёт · Prydwen',
      url: 'https://www.prydwen.gg/star-rail/characters/firefly/',
      detail:
        'У Светлячка на панели 177%. Атака 2 400 даёт ещё 48 п. п., Фуга даёт 30, Жуань Мэй даёт 20, Полное сгорание даёт 25. Цель уже пробита. Снизьте эффект пробития на панели до 176,9% и сравните первое суперпробитие усиленным навыком. Ориентир снизится со 191 965 до 153 534. При исходных 177% и Фуге E1 он вырастет до 239 956.',
      profile: profile(
        [
          actor('1310', 0, 'EEE', {
            spd: 130,
            atk: 2400,
            critRate: 0.2,
            critDmg: 0.9,
            elementDmg: 0,
            breakEffect: 1.77,
          }),
          actor('1225', 0, 'EAA', { spd: 155, breakEffect: 2, effectHitRate: 1 }, null, 1, '1310'),
          actor('1303', 0, 'EAA', { spd: 170, breakEffect: 1.6 }),
          actor('1301', 0, 'AAA', { spd: 145, breakEffect: 1.5 }),
        ],
        1,
        5,
        0.85,
        ['Fire'],
        { mode: 'broken', spd: 50, effectRes: 0, toughness: 180 },
      ),
      charId: '1310',
      metric: 'damage',
      sequence: ['E', 'Q', 'E+', 'E+'],
      checks: [
        { ...point('E · прямой', 6121.66752445, 0), type: 'skill' },
        { ...point('E · суперпробитие', 30539.86848945, 0), type: 'superBreak' },
        { ...point('E+ · прямой', 7958.16778178, 2), type: 'skill' },
        { ...point('E+ · суперпробитие', 191964.88764797, 2), type: 'superBreak' },
      ],
    },
  ]
}
