// Partial observations. Each recording starts in its own measured state.
// No attempt is made to infer equipment from an unknown damage number.
import { stages } from './moc.js'
import { arena, unit } from './measurements.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { hookApi, advance, applyDecision, castSkill, logToArray } from '../vendor/engine2/sim.js'
import { defaultMember, simulate } from '../vendor/engine2/index.js'
import { ahaSpeed, gainGR, gainJoke, runMoment } from '../vendor/engine2/overrides/_elation.js'
import { randomState } from '../vendor/engine2/random.js'

const tap = 'https://www.taptap.cn/moment/869484520607321167?group_id=311675'
const video = (id) => 'https://img2-tc.tapimg.com/moment/etag/' + id + '.gif/_tap_ugc.gif'
const hero = (id, eidolon = 0, cone, stats = {}) =>
  unit(
    id,
    80,
    stats,
    {},
    {
      eidolon,
      lightcone: cone ? { id: String(cone), superimposition: 1 } : null,
    },
  )
function party(signature = true) {
  const fight = arena(
    [hero(1511, 1, signature ? 23065 : null), hero(1506), hero(1501), hero(1503, 0, 23055)],
    { level: 80, count: 2 },
    { details: true },
  )
  const a = hookApi(fight.state, fight.ctx, 0)
  const counters = () => [
    a.unit.energy,
    a.forUnit(1).custom.hidden,
    a.shared.joke,
    fight.state.sp,
    a.forUnit(2).custom.thrill,
  ]
  return { ...fight, a, counters }
}
export function ahaSkill(signature = true) {
  const { cast, ctx, a, counters } = party(signature)
  runMoment(a, 20)
  gainJoke(a, 11)
  const before = counters()
  let paid
  const m = ctx.members[2]
  const previous = m.hooks.onAnyActionStart
  m.hooks = {
    ...m.hooks,
    onAnyActionStart(api) {
      previous?.(api)
      if (api.actor === 0) paid = api.sp()
    },
  }
  cast('skill')
  const after = counters()
  return before.map((v, i) => (i === 3 ? [v, paid, after[i]] : [v, after[i]]))
}
function ahaOpening() {
  const { ctx, a, counters } = party()
  gainJoke(a, 7)
  gainGR(a, 3, 20)
  const before = counters()
  let pearl
  const m = ctx.members[2]
  const previous = m.hooks.onAnyAction
  m.hooks = {
    ...m.hooks,
    onAnyAction(api) {
      previous?.(api)
      if (api.skill.slot === 'elation' && api.actor === 3) pearl = counters()[0]
    },
  }
  runMoment(a, 20)
  const after = counters()
  return [
    [before[0], pearl],
    [before[4], after[4]],
    [before[1], after[1]],
  ]
}
export function ahaVolley(eidolon) {
  const { state, ctx, cast } = arena(
    [hero(1511, eidolon)],
    { level: 80, count: 2 },
    { critMode: 'always', details: true },
  )
  state.rng = randomState(42, 0)
  hookApi(state, ctx, 0).setEnergy(10)
  const event = cast('ult')
  const [area, ...bounces] = event.hits
  return { bounces: bounces.length, ratio: bounces[0].dmg / (event.damage - area.dmg * area.portions[1]) }
}
export function hyacineHeal() {
  // Published non-percent part is 5062 including 600 from After Rain.
  // Her own trace adds 19 percentage points at SPD 219.
  const { ctx, state, cast } = arena(
    [hero(1409, 1, 23042, { hp: 5062 - 600, spd: 219, outgoingHeal: 0.735 - 0.19 }), hero(1001)],
    { level: 80 },
  )
  const healer = hookApi(state, ctx, 0)
  const ally = ctx.members[1]
  const previous = ally.hooks.onRestored
  const events = []
  ally.hooks = {
    ...ally.hooks,
    onRestored(api, event) {
      previous?.(api, event)
      if (event.key === '1')
        events.push({ amount: event.amount, hp: healer.stats().hp, outgoing: healer.stats().outgoingHeal })
    },
  }
  return [0, 1].map(() => {
    events.length = 0
    cast('ult')
    return events[0]
  })
}
export function jingSkill() {
  const f = arena(
    [hero(1204, 0, null, { critRate: 1 })],
    { level: 80, count: 4, weak: ['Thunder'], res: { Thunder: 0 }, allowBreak: true, toughness: 500 },
    { critMode: 'always', details: true },
  )
  return f.cast('skill').hits
}

export function combustion(n) {
  const m = unit(1310, 80, {}, {}, { policy: { mode: 'skillFirst', ultMode: 'off' } })
  const { cast, state, ctx } = arena([m], { level: 80, count: 4, toughness: 300, allowBreak: true })
  const targets = [state.enemy, ...state.enemy.sides]
  for (const t of targets.slice(0, n)) t.toughness = 30
  // The clip previews a single enhanced skill right after the ultimate.
  // An actual E+ decision is required to trigger the timer for each break.
  cast('ult')
  advance(state, ctx)
  applyDecision(
    state,
    ctx,
    state.pending.options.find((opt) => opt.action.code === 'E+'),
  )
  const timer = state.timers.find((t) => t.id === 'ff:countdown')
  return { broken: targets.filter((t) => t.broken).length, spd: timer.spd, av: timer.nextAv - state.av }
}
const reading = (label, expected, actual, tolerance = 0) => ({ label, expected, actual, tolerance })
const rows = (labels, expected, actual) => labels.map((l, i) => reading(l, expected[i], actual[i]))
// Only a time difference and a scripted HP loss. The roster and gear
// in these clips cannot be inferred from a damage overlay.
export function hallRecording() {
  const setup = (key) => {
    const { positions } = stages.find((w) => w.key === key)
    const [foe, ...sides] = positions.map((p) => ({ ...p.foe, toughness: 3 * p.foe.toughness }))
    return arena([unit('1105', 80)], { ...foe, count: positions.length, sides }, { details: true })
  }
  const { state } = setup('12.2.1')
  const boss = setup('12.2.2')
  return {
    interval: state.enemy.sides[0].nextAv - state.enemy.nextAv,
    loss: Array.from({ length: 8 }, () => boss.cast().armorLoss?.[0]?.amount ?? 0),
  }
}

// The overlay does not establish which effect (if any) produced the
// factor of 1.16. Apply it locally and verify one death only. Use a
// synthetic last hit on the inner right sting [3,1,0,2,4] to isolate it.
export function windRecording(factor = 0.16) {
  const foe = stages.find((w) => w.key === '12.1.2').positions[0].foe
  const { state, ctx } = arena(
    [unit('1105', 80, { spd: 35 })],
    { ...foe, toughness: 3 * foe.toughness, mode: 'normal', defeatAll: true, allowBreak: true },
    { details: true },
  )
  advance(state, ctx)
  const api = hookApi(state, combatView(state, ctx), 0)
  for (const position of [0, 1, 4]) {
    api.addDebuff({ key: 'recording', stat: 'vuln', value: factor }, position)
  }
  castSkill(
    state,
    ctx,
    0,
    {
      ...ctx.members[0].skills.basic,
      toughness: {},
      hits: [
        { dmgType: 'basic', element: 'Physical', mult: 1e4, scaling: 'atk', target: 'single', position: 2 },
      ],
    },
    'A',
  )
  const burst = logToArray(state.log).find((e) => e.defeat?.burst).defeat.burst
  const [boss, ...sides] = burst.map((t) => t.damage)
  return { boss, sides, total: burst.reduce((a, h) => a + h.damage, 0) }
}
export function fieldChecks() {
  const { interval, loss } = hallRecording()
  const wind = windRecording()
  const heal = hyacineHeal()
  const hits = jingSkill()
  const total = hits.reduce((n, h) => n + h.dmg, 0)
  const normalized = hits.map((h) => (387937 * h.dmg) / total)
  return [
    {
      title: 'Навык Эона ★ Ахи · 4.7',
      url: tap,
      clip: video('lqBVM0XUQ0SbJaBWpy0qC671uLMq_20261111073438'),
      detail:
        'Кадры на 0, 4,8 и 6,1 с. Начальные значения заданы по записи. Эон E1S1 и Жемчуг S1 воспроизводят изменения. Без сигнатуры Эона Юмор и очки Волка остаются на 11 и 46. Полная экипировка автора неизвестна, поэтому 179 042 урона здесь не проверяем.',
      rows: rows(
        ['Сила желания', 'Очки Волка', 'Юмор', 'Очки навыков', 'Заряды Искры'],
        [
          [7, 8],
          [46, 56],
          [11, 21],
          [5, 4, 5],
          [2, 2],
        ],
        ahaSkill(),
      ),
    },
    {
      title: 'Момент Ахи при входе в бой · 4.7',
      url: tap,
      clip: video('lojwaJtQYBcIK3bpJiA1PYOnj0Eb_20261111073516'),
      detail:
        'Отдельная запись с 4,1 до 7,8 с. Учитываем 7 начальных очков Волка и Момент на 20. Силу желания проверяем сразу после действия Жемчуг.',
      rows: rows(
        ['Сила желания', 'Заряды Искры', 'Очки Волка'],
        [
          [5, 6],
          [0, 2],
          [7, 42],
        ],
        ahaOpening(),
      ),
    },
    {
      title: 'Аха · доля одного отскока',
      url: tap,
      clip: video('lkQST_e1tBV43N6V3WXkQmdSpKT7_20261111073639'),
      detail:
        'Условная проверка по кадру на 8,2 с. Из 3 268 290 вычитаем 867 750 по второй цели. Если все пять отскоков пришлись на первую с теми же множителями, доля одного равна 12%. Часть цифр перекрыта. Здесь проверяем только пропорцию.',
      rows: [reading('По доле в сумме', [288064], [(3268290 - 867750) * ahaVolley(0).ratio], 1)],
    },
    {
      title: 'Гиацина E1S1 · лечение союзника',
      url: 'https://news.17173.com/content/06112025/090005862.shtml',
      detail:
        'Число сообщил автор статьи. В бою около 7 313 HP, 219 скорости и 73,5% исходящего лечения. Результат совпадает при уже действующем усилении. В первом применении движок даёт около 1 199, порядок первого лечения по статье определить нельзя.',
      rows: [reading('Лечение', [1616], [heal[1].amount], 0.5)],
    },
    {
      title: 'Цзин Юань · доли попаданий навыка · 4.7',
      url: 'https://www.taptap.cn/moment/869478575001045370?group_id=311675',
      clip: video('lr-hbY2k4VUf2RRPDAuzSrY7vg6j_20261111071456'),
      detail:
        'На 0,5 и 1,6 с видны четыре цели и три крита по каждой. Масштаб взят из общего итога 387 937. Проверяем распределение 40%, 30%, 30% и округление отдельных цифр вниз. У автора особый эйдолон. По записи нельзя восстановить экипировку или подтвердить итоговый урон.',
      rows: [
        reading(
          'На одной цели',
          [38793, 29095, 29095],
          normalized.map((n) => Math.floor(n / 4)),
        ),
        reading('После первой части', [155175], [normalized[0]], 1),
      ],
    },
    {
      title: 'Светлячок · таймер Полного сгорания · 4.2',
      url: 'https://www.taptap.cn/moment/796626358242379974',
      clip: video('19e6cbacc3ed8d335a375f8e38b93563'),
      detail:
        'Четыре прогноза одного усиленного навыка при выборе цели. Слева направо от нуля до трёх пробитий. Позиция таймера на шкале показана с округлением вверх. Цифра 158 различима хуже остальных.',
      rows: [
        reading(
          'До конца, AV',
          [143, 158, 172, 186],
          [0, 1, 2, 3].map((n) => Math.ceil(combustion(n).av)),
        ),
      ],
    },
    {
      title: 'Время хода врагов · 12.2.1 · 4.7',
      url: 'https://i.ytimg.com/vi/7Bz-7iPO20Y/maxres1.jpg',
      source: 'Кадр · 16 и 22',
      related: [{ title: 'Кадр · 31 и 37', url: 'https://i.ytimg.com/vi/39BQrBFL69w/maxres1.jpg' }],
      detail:
        'На шкале слева видны две пары таймеров врагов. В обоих боях разница составляет 6 AV. При скоростях 174,24 и 158,4 Авангард идёт первым. На экране значения округлены до целых, поэтому разность может отличаться менее чем на 1 AV.',
      rows: [reading('Разница, AV', [6], [interval], 1)],
    },
    {
      title: 'Потеря HP за атаку после разрушения брони · 12.2.2 · 4.7',
      url: 'https://www.youtube.com/watch?v=Pj-qQj8woVw&t=660s',
      source: 'Запись боя · 11:00',
      related: [
        { title: 'Другой отряд · 12:30', url: 'https://www.youtube.com/watch?v=p2v5mbNQAyA&t=750s' },
        { title: 'Ещё один бой · 2:40', url: 'https://www.youtube.com/watch?v=39BQrBFL69w&t=160s' },
      ],
      detail:
        'Виден отдельный показатель 155 026. Это согласуется с расходом 1% от 15 502 607 HP босса за следующую атаку по открытой цели. Само разрушение седьмого слоя в модели стоит 10% HP (1 550 260,7). Этот момент и общий урон игрока по кадру не проверяем.',
      rows: [reading('Потеря HP', [155026], [loss[7]], 1)],
    },
    {
      title: 'Взрыв жаложука · 12.1.2 · 4.7',
      url: 'https://www.youtube.com/watch?v=seEiMyfS7TI&t=210s',
      source: 'Запись боя · 3:30',
      related: [
        { title: 'Появление жуков · 2:50', url: 'https://www.youtube.com/watch?v=seEiMyfS7TI&t=170s' },
        { title: 'Конус · 16:30', url: 'https://www.youtube.com/watch?v=seEiMyfS7TI&t=990s' },
        { title: 'Условия конуса', url: 'https://www.prydwen.gg/star-rail/light-cones/this-love-forever' },
      ],
      detail:
        'На записи MMOJACKX57 видны итог, число над боссом и два одинаковых попадания по жукам. Левое число различимо хуже. Принимаем 15% от HP погибшего жука, множитель защиты 0,5 и сопротивление ветру 20% у жуков. Для совпадения нужен множитель 1,16 на боссе и двух жуках. Он выведен из чисел на кадре. На 16:30 показан конус «Как этот миг вечна любовь». На S1 с обоими статусами он даёт 16%, но должен влиять на всех. При таком усилении на четырёх целях вышло бы 513 305. Источник разницы не установлен. Дополнительное снижение на 10% за стойкость в этом примере не применяется.',
      rows: [
        reading('Босс', [150972], [wind.boss], 1),
        reading('Два жука', [120777, 120777], [wind.sides[0], wind.sides[2]], 1),
        reading('Сумма четырёх попаданий', [496646], [wind.total], 1),
      ],
    },
  ]
}

// GamerSky 2092056, Vortex 670167. Only natural Instants, no Ultimate
// inserts. The 180.2 SPD case tests the unrounded side of the threshold.
export function clockExamples() {
  return [
    [180, 136, 0],
    [180, 136, 2],
    [180.2, 136, 2],
    [210, 114, 0],
  ].map(([yao, spark, eidolon]) => {
    const team = [
      [1502, yao, eidolon],
      [1501, spark, 0],
    ].map(([id, spd, e]) => ({
      ...defaultMember(String(id)),
      eidolon: e,
      lightcone: null,
      relics: null,
      statOverrides: { spd },
      policy: { mode: 'basicOnly', ultMode: 'off' },
    }))
    const enemy = { level: 80, allowBreak: false, spd: 75 }
    const options = { techniques: !!eidolon }
    const { state, ctx } = arena(team, enemy, options)
    const speed = ahaSpeed(hookApi(state, ctx, 0))
    const events = simulate({
      team,
      enemy,
      battle: { cycles: 2, startSP: 3, maxSP: 5 },
      options,
    }).timeline.filter((e) => e.action === 'AHA')
    return {
      yao,
      spark,
      eidolon,
      speed,
      second: events[1].av,
      count: events.filter((e) => e.av < 150).length,
    }
  })
}
