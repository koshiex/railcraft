import { DATA, OVERRIDES, defaultMember, simulate } from '../vendor/engine2/index.js'
import { breakHit, superBreakHit } from '../vendor/engine2/formula.js'
import {
  advance,
  actionCandidates,
  applyDecision,
  buildContext,
  castSkill,
  hookApi,
  initialState,
  startBattle,
} from '../vendor/engine2/sim.js'
import { gainGR, gainJoke, runMoment } from '../vendor/engine2/overrides/_elation.js'
import { addChoirLayer } from '../vendor/engine2/choir.js'
import { enemySources } from './enemies.js'
import { enemyStats } from '../shared/enemies.js'
import { scenarios } from './scenarios.js'
import { subValue } from '../shared/inventory.js'
import { damagePlan } from '../vendor/engine2/incoming.js'
import { arena, archive, frameChecks, frameDifferences, sphereExperiment } from './measurements.js'

// Unlike roster coverage, these checks have an external numerical reference.
// Expected values are fixed independently of the solver. Keep unrounded output.
function directHits() {
  // Prydwen publishes both the visible panel values and the actual Total DMG
  // screenshots. Use those totals as observations (the article's predicted
  // 389 differs from the 390 visible in screenshot 4).
  const url = 'https://www.prydwen.gg/star-rail/guides/damage-formula/'
  return [
    ['Тинъюнь · до пробития', '1202', 2, 1062, 0.258, 0.2, false, 312, 2, [93, 218]],
    ['Тинъюнь · после пробития', '1202', 2, 1062, 0.258, 0.2, true, 346, 3],
    ['Тинъюнь · слабость к электро', '1202', 2, 1062, 0.258, 0, false, 390, 4, [117, 273]],
    ['Цинцюэ · до пробития', '1201', 3, 1432, 0.336, 0.2, false, 518, 6],
    ['Цинцюэ · слабость к кванту', '1201', 3, 1432, 0.336, 0, false, 648, 7],
  ].map(([name, charId, basic, atk, elementDmg, res, broken, expected, index, observedParts]) => {
    const element = DATA.characters[charId].element
    const team = [
      {
        ...defaultMember(charId),
        eidolon: 0,
        level: 50,
        lightcone: null,
        relics: { set4: '102', set2: null, mainStats: {}, subStats: {} },
        // The Lv. 50 example does not have Tingyun's +40% A4 trace.
        disabledEffects: charId === '1202' ? ['1202:trace:1202102:0'] : [],
        skillLevels: { basic },
        statOverrides: { atk, elementDmg, spd: 100, critRate: 0 },
        policy: { mode: 'basicOnly', ultMode: 'off' },
      },
    ]
    const r = simulate({
      team,
      enemy: {
        level: 50,
        res: { [element]: res },
        weak: res ? [] : [element],
        allowBreak: false,
        alwaysBroken: broken,
      },
      battle: { cycles: 1 },
      options: { critMode: 'never', techniques: false },
    })
    const attack = r.timeline.find((e) => e.action === 'A')
    const parts = attack.hits.flatMap((h) => (h.factors.critWeights ?? [1]).map((w) => h.dmg * w))
    const bonus =
      charId === '1202'
        ? 'Бонус электрического урона 25,8%, без следа на 40%.'
        : 'Бонус квантового урона 18,6% и усиление на 15%.'
    return {
      name,
      expected,
      tolerance: 1,
      source: 'Prydwen',
      url,
      actual: attack.damage,
      parts,
      observedParts,
      screenshot: 'https://cdn.prydwen.gg/images/honkai-star-rail/generic/damage_' + index + '.webp',
      detail:
        'Уровни 50. Атака ' +
        atk +
        ', базовая атака ур. ' +
        basic +
        ', сопротивление ' +
        res * 100 +
        '%. Четыре части «Стрелка» дают ещё 10% к базовой атаке. ' +
        bonus,
    }
  })
}

function breaks() {
  const stats = { attackerLevel: 80, targetLevel: 80, breakEffect: 2 }
  const common = {
    source: 'HSR Zone',
    url: 'https://www.hsrzone.com/guides/hsr-break-effect-super-break-guide/',
    tolerance: 0.5,
    detail: 'Уровни 80, эффект пробития 200%, сопротивление 0%. Для суперпробития множитель 100%.',
  }
  return [
    {
      ...common,
      name: 'Огонь · стойкость 120',
      replay: { profile: scenarios.fire(), charId: '1009', action: 'E', type: 'break' },
      expected: 35603,
      actual: breakHit({ ...stats, element: 'Fire', maxToughness: 360 }).damage,
    },
    ...[
      [30, 16954],
      [45, 25431],
    ].map(([points, expected]) => ({
      ...common,
      name: 'Суперпробитие · ' + points + ' ед.',
      expected,
      actual: superBreakHit({ ...stats, toughnessReduced: points * 3, superBreak: 1 }).damage,
    })),
  ]
}

function turns() {
  return [
    [133, 1, 1],
    [134, 1, 2],
    [161, 2, 4],
  ].map(([spd, cycles, expected]) => {
    const report = simulate({
      team: [
        {
          ...defaultMember('1105'),
          lightcone: null,
          relics: null,
          statOverrides: { spd },
          policy: { mode: 'basicOnly', ultMode: 'off' },
        },
      ],
      battle: { cycles, startSP: 3, startEnergyPct: 0.5 },
      enemy: { level: 80, weak: [], allowBreak: false },
      options: { techniques: false },
    })
    return {
      name: 'Ходы · ' + spd + ' скорости, ' + (cycles * 100 + 50) + ' AV',
      replay: { profile: scenarios.speed(spd, cycles), charId: '1105', action: 'A', count: true },
      source: 'KQM',
      url: 'https://hsr.keqingmains.com/misc/speed-guide/',
      tolerance: 0,
      expected,
      actual: report.timeline.filter((x) => x.charId === '1105').length,
      detail: 'Одиночный бой Наташи. Только базовые атаки, без продвижения. Ориентир по формуле скорости.',
    }
  })
}

function opening(team, enemySpeed, count, turns, enemy = {}, startEnergyPct = 0.5) {
  const ctx = buildContext(
    DATA,
    {
      team: team.map(([id, eidolon, statOverrides, mode, ultMode = 'off', relics = null, level = 80]) => ({
        charId: String(id),
        level,
        eidolon,
        statOverrides: { atk: 1000, critRate: 0, critDmg: 0.5, elementDmg: 0, ...statOverrides },
        relics,
        lightcone: null,
        skillLevels: {},
        policy: { mode, ultMode, sequence: 'EAA' },
      })),
      enemy: {
        count,
        level: 80,
        spd: enemySpeed,
        weak: [],
        allowBreak: false,
        res: { Wind: 0, Physical: 0, Fire: 0, Imaginary: 0, Thunder: 0, Ice: 0, Quantum: 0 },
        ...enemy,
      },
      battle: { cycles: 4, startSP: 3, maxSP: 5, startEnergyPct },
      options: { techniques: false },
    },
    OVERRIDES,
  )
  const state = startBattle(initialState(ctx), ctx)
  for (let turn = 0; turn < turns; turn++) {
    if (!state.pending) advance(state, ctx)
    if (!state.pending) break
    applyDecision(state, ctx, state.pending.options[0])
  }
  return { state, ctx }
}

function mozeAndFeixiao() {
  const { state, ctx } = opening(
    [
      [1220, 0, { spd: 137, def: 2500 }, 'skillFirst'],
      [1223, 1, { spd: 112, def: 2500 }, 'skillFirst'],
      [1309, 0, { spd: 125, def: 2500 }, 'skillFirst'],
      [1304, 0, { spd: 138, def: 2500 }, 'basicOnly'],
    ],
    50,
    1,
    4,
  )
  const moze = {
    name: 'Моцзэ E1 · энергия',
    expected: 120,
    tolerance: 0,
    actual: state.units[1].energy,
    source: 'KQM',
    url: 'https://hsr.keqingmains.com/q/moze-quickguide/',
    detail:
      'Старт с 50% энергии, без техник. Зарянка → Моцзэ → Авантюрин → Фэйсяо. После навыка и первой бонус-атаки сверхспособность готова.',
  }
  castSkill(state, ctx, 1, ctx.members[1].skills.ult, 'Q')
  const before = state.units[0].dmg
  castSkill(state, ctx, 0, ctx.members[0].skills.ult, 'Q')
  return [
    moze,
    {
      name: 'Фэйсяо · сверхспособность',
      expected: 10656.198756,
      tolerance: 1e-6,
      actual: state.units[0].dmg - before,
      source: 'KQM',
      url: 'https://hsr.keqingmains.com/q/feixiao-quickguide/',
      detail:
        'Сразу после сверхспособности Моцзэ из предыдущего примера. Расчёт по коэффициентам без крита, все на уровне 80. (1000 + 0,48 × 601,524) × (6 × 0,9 + 1,6) × (1 + 0,5 + 0,6) × 1,25 × 0,5 × 0,9.',
    },
  ]
}

function waveflair() {
  const team = [
    { ...defaultMember('1513'), eidolon: 0, relics: null, lightcone: { id: '23064', superimposition: 1 } },
  ]
  const ctx = buildContext(
    DATA,
    {
      team,
      enemy: { level: 80, count: 1, spd: 100, allowBreak: false },
      battle: { cycles: 1 },
      options: { techniques: false },
    },
    OVERRIDES,
  )
  const api = hookApi(startBattle(initialState(ctx), ctx), ctx, 0)
  const start = api.stats().spd
  runMoment(api, 10)
  return {
    name: 'Авантюрин «Прибой» · скорость',
    expected: 141.68,
    actual: api.stats().spd,
    tolerance: 1e-6,
    source: 'Prydwen',
    url: 'https://www.prydwen.gg/star-rail/characters/aventurine-waveflair/',
    detail:
      'Уровень 80, без реликвий, со своим конусом S1. Скорость на старте 107 + 9 = ' +
      start +
      '. После первого навыка Радости 107 × 1,24 + 9.',
  }
}

function targets() {
  const rows = [
    ['1005010', 'Коколия · скорость', 'spd', 158.4, 1],
    ['1014010', 'Сварог · сопротивление эффектам, %', 'effectRes', 40, 100],
    ['2004010', 'Кафка · HP', 'maxHp', 383337, 1],
  ]
  return rows.map(([id, name, field, expected, factor]) => {
    const source = Object.values(enemySources).find((row) => row.id === id)
    return {
      name,
      expected,
      actual: enemyStats(source, 95)[field] * factor,
      tolerance: 0,
      source: 'HSR Wiki',
      url: source.url,
      detail: 'Строка уровня 95 в таблице обычного противника, без модификаторов этапа.',
    }
  })
}

function mem() {
  const panel = (hp, spd) => ({ hp, spd, energyRegen: 0, outgoingHeal: 0 })
  const { state, ctx } = opening(
    [
      [1415, 0, panel(4500, 184), 'skillFirst'],
      [8007, 4, panel(6000, 134), 'sequence'],
      [1407, 0, panel(8000, 94), 'skillFirst', 'asap'],
      [1409, 0, panel(6500, 201), 'skillFirst', 'asap'],
    ],
    30,
    3,
    10,
  )
  const before = state.custom[8007].charge
  const energy = state.units[3].energy
  for (let i = 0; i < 2; i++) castSkill(state, ctx, 0, ctx.members[0].skills.ult, 'Q')
  const restored = state.units[3].energy - energy
  return {
    name: 'Мемо · заряд от действий Кирены',
    expected: 15,
    tolerance: 0,
    actual: state.custom[8007].charge - before - restored / 10,
    source: 'HoYoLAB',
    url: 'https://www.hoyolab.com/article/42157120',
    detail:
      'Первопроходец Памяти E4, Кастория и Гиацина. Две сверхспособности Кирены, две оды и Менуэт дают 5 × 3%. Ещё ' +
      restored / 10 +
      '% за энергию Гиацины считаются отдельно.',
  }
}

function groupCombat() {
  const herta = [1401, 0, { spd: 100 }, 'skillFirst']
  const rings = opening([herta], 50, 5, 1)
  const talent = opening([herta, [8005, 0, { spd: 80 }, 'basicOnly']], 50, 3, 0, {
    allowBreak: true,
    toughness: 15,
    weak: ['Ice'],
  })
  const start = talent.state.units[1].energy
  castSkill(talent.state, talent.ctx, 0, talent.ctx.members[0].skills.skill, 'E')
  const spins = opening(
    [
      [1105, 0, { spd: 120 }, 'basicOnly'],
      [1013, 0, { spd: 80 }, 'skillFirst'],
    ],
    50,
    3,
    1,
    { maxHp: 300 },
  )
  return [
    {
      name: 'Великая Герта · пять целей',
      replay: { profile: scenarios.rings(), charId: '1401', action: 'E' },
      expected: 2835,
      tolerance: 1e-6,
      actual: rings.state.dmg,
      source: 'KQM',
      url: 'https://hsr.keqingmains.com/the-herta/',
      detail:
        'Навык ур. 10 по центру, без крита и пробития. Три волны задевают 1, 3 и 5 врагов. На уровне 80 с нулевым сопротивлением получаем 1000 × 0,7 × (1 + 3 + 5) × 0,5 × 0,9.',
    },
    {
      name: 'Гармония · три пробития',
      expected: 30,
      tolerance: 1e-6,
      actual: talent.state.units[1].energy - start,
      source: 'Prydwen',
      url: 'https://www.prydwen.gg/star-rail/characters/trailblazer-harmony/',
      detail:
        'Великая Герта пробивает три ледяные уязвимости со стойкостью 5. Талант Первопроходца Гармонии ур. 10 возвращает по 10 энергии за каждую цель.',
    },
    {
      name: 'Герта · цепочка вращений',
      replay: { profile: scenarios.spins(), charId: '1013', action: 'F' },
      expected: 1620,
      tolerance: 1e-6,
      actual: spins.state.units[1].dmg,
      source: 'Prydwen',
      url: 'https://www.prydwen.gg/star-rail/characters/herta/',
      detail:
        'Три мишени по 300 HP. Наташа атакует одну, первое вращение Герты наносит по 180 и доводит до порога ещё две. Сумма без крита на уровне 80 равна 1000 × 0,4 × 0,5 × 0,9 × 3 × 3.',
    },
  ]
}

// The author reports rounded panel inputs, a worksheet total and a
// different game result. Keep all three. The upper corner is a sensitivity
// check under truncation, not an inferred set of the player's hidden stats.
function danHeng() {
  function crit(atk, elementDmg, critDmg) {
    const r = simulate({
      team: [
        {
          ...defaultMember('1002'),
          level: 50,
          eidolon: 0,
          lightcone: null,
          relics: null,
          skillLevels: { ult: 4 },
          statOverrides: { atk, elementDmg, critDmg, critRate: 0.364, spd: 100 },
          policy: { mode: 'basicOnly', ultMode: 'asap' },
        },
      ],
      enemy: { level: 39, res: { Wind: 0.2 }, weak: [], allowBreak: false },
      battle: { cycles: 1, startEnergyPct: 1 },
      options: { critMode: 'always', techniques: false },
    })
    return r.timeline.find((e) => e.action === 'Q').damage
  }
  // Hypothetical values from the game's affix tables, checked in
  // verify-farming. These demonstrate sensitivity, not the author's build.
  const wind = 0.032 + 0.154901009
  const cd = 0.5 + 0.269568
  return {
    name: 'Дань Хэн',
    source: 'HoYoLAB',
    caption: 'Скриншот Дань Хэна',
    detail:
      'Дань Хэн ур. 50 критует сверхспособностью ур. 4 по цели ур. 39. Атака 1202, критический урон 76,9%, бонус ветра 18,6%, сопротивление 20%. Нет замедления, пробития и пробивания сопротивления.',
    sensitivity: 'АТК до 1203, критический урон до 77% и бонус ветра до 18,7%',
    digits: 0,
    observed: 2842,
    worksheet: 2838,
    alternative: {
      detail:
        'При той же сфере и следе возможны, например, 1202,046, 1202,166 и 1202,590 атаки с конусом «Выпущенная стрела» до усиления. Все три варианта дают на панели 1202, но при отсечении дробной части урона на экране получаются разные целые числа.',
      values: [1202.04585976, 1202.166221624304, 1202.589597624304].map((v) => crit(v, wind, cd)),
      url: archive,
    },
    actual: crit(1202, 0.186, 0.769),
    upper: crit(1203, 0.187, 0.77),
    precision: {
      detail:
        'Если взять сферу ветра 3★ +9 и след на 3,2%, получится 18,6901%. Два минимальных и четыре средних усиления критического урона 4★ дадут вместе с базой 76,9568%. При атаке от 1202 до 1203 это даёт диапазон',
      low: crit(1202, wind, cd),
      high: crit(1203, wind, cd),
    },
    url: 'https://www.hoyolab.com/article/18324159',
    screenshot:
      'https://upload-os-bbs.hoyolab.com/upload/2023/05/06/125476456/bfe59cc1fd9e0786cc20faa20ad76e6c_1809107552619005554.png',
    worksheetImage:
      'https://upload-os-bbs.hoyolab.com/upload/2023/05/06/125476456/85dd16ecbac2f0adb98e9242d083892f_6996545915427904737.png',
  }
}

// https://news.17173.com/content/04012026/095051478.shtml
// Compare the multicoloured 3635 talent hit only. The white total includes
// the separate Basic ATK hits whose ATK is not published.
function yaoGuang() {
  function talent(critDmg) {
    const { ctx, state } = opening(
      [[1502, 0, { elation: 1.2, spd: 100, critRate: 1, critDmg: critDmg - 0.6 }, 'basicOnly']],
      100,
      1,
      0,
      { level: 76, res: { Physical: 0.2 }, extraVuln: 0.1 + 0.16 },
    )
    gainGR(hookApi(state, ctx, 0), 0, 2)
    const e = castSkill(state, ctx, 0, ctx.members[0].skills.basic, 'A')
    return e.hits.find((h) => h.type === 'elation').dmg
  }
  return {
    name: 'Яо Гуан',
    source: '17173',
    caption: 'Скриншот Яо Гуан',
    detail:
      'Яо Гуан ур. 80 атакует цель ур. 76. Выделен только урон таланта Радости (20%) после базовой атаки. На экране он входит в общий урон 4313. В бою Радость 120%, два заряда таланта, критический урон 127,4%, уязвимость 10% + 16%, сопротивление 20%, стойкость цела.',
    sensitivity: 'критический урон до 127,5%',
    observed: 3635,
    worksheet: 3633.8308,
    alternative: {
      detail:
        'Условная проверка всей суммы на кадре. Возьмём базовую атаку ур. 6 с четырьмя равными ударами, два крита, снижение прямого урона на 20% и критический урон 127,496%. При атаке 1350,45 или 1349,81 и крите таланта оба варианта дают видимые 235 за один крит и 4313 за всю атаку при отсечении дробей.',
      values: [1350.45192288, 1349.814811].map((atk) => {
        const basic = (atk * 0.9 * 0.8 * 1.16 * 0.8 * 0.9 * 100) / 196 / 4
        const cd = 1.27496
        return 2 * basic * (2 + cd) + talent(cd)
      }),
    },
    digits: 4,
    actual: talent(1.274),
    upper: talent(1.275),
    precision: {
      detail:
        'В 16 возможных сборках 5★ с конусом «Приключения грибочков» S5 совпадают девять видимых параметров. При базе 50%, следе на 60% и отсутствии других источников критического урона его скрытое значение 127,496%. Урон таланта во всех 16 случаях',
      panel: 'https://i.17173cdn.com/2fhnvk/YWxqaGBf/cms3/AVkeHjbtvdlyEbj.jpg',
      low: talent(0.5 + 0.6 + subValue('critDmg', 3, 3)),
    },
    url: 'https://news.17173.com/content/04012026/095051478.shtml',
    screenshot: 'https://i.17173cdn.com/2fhnvk/YWxqaGBf/cms3/qjqgcJbtvdlyEbn.jpg',
  }
}

export function observations() {
  return [danHeng(), yaoGuang(), ...frameDifferences()]
}

function xueyiSuperBreak() {
  // Reproduce Guoba's independent sheet through in-engine casts. The
  // calculation specifies 200% BE in combat, including both allies.
  const { state, ctx } = opening(
    [
      [1214, 0, { breakEffect: 1.5 }, 'basicOnly', 'off', { set4: '108' }],
      [1303, 0, {}, 'skillFirst'],
      [8005, 0, {}, 'basicOnly'],
    ],
    100,
    1,
    0,
    { level: 95, weak: ['Quantum'], alwaysBroken: true },
    1,
  )
  const act = (i, slot) => castSkill(state, ctx, i, ctx.members[i].skills[slot], slot === 'ult' ? 'Q' : 'E')
  act(1, 'skill')
  act(1, 'ult')
  act(2, 'ult')
  const e = act(0, 'ult')
  return {
    name: 'Сюэи · суперпробитие',
    replay: { profile: scenarios.xueyi(), charId: '1214', action: 'Q', type: 'superBreak' },
    expected: 70641.6244,
    tolerance: 0.00005,
    actual: e.hits.filter((h) => h.type === 'superBreak').reduce((n, h) => n + h.dmg, 0),
    source: 'Guoba',
    url: 'https://www.reddit.com/r/HonkaiStarRail/comments/1co5sqr/calculating_understanding_super_break/',
    detail:
      'Сюэи ур. 80 в четырёх частях «Гения бриллиантовых звёзд» против пробитой цели ур. 95 с квантовой уязвимостью. Навык и сверхспособность Жуань Мэй, затем сверхспособности Первопроходца Гармонии и Сюэи. В бою эффект пробития 200%, снижение стойкости 60, игнор защиты 20%, пробивание сопротивления 25%. Здесь учтено только суперпробитие.',
  }
}

// Reported by a player on 2025-01-04. Use the numbers they observed in
// combat, not the rounded intermediate coefficients in their calculations.
function backupDancer() {
  const { ctx, state } = opening(
    [
      [1203, 0, { breakEffect: 0.694 }, 'basicOnly', 'off', null, 70],
      [8005, 0, { breakEffect: 2.442 }, 'basicOnly'],
    ],
    50,
    5,
    0,
    { level: 70, res: { Imaginary: 0.2 }, alwaysBroken: true },
    1,
  )
  castSkill(state, ctx, 1, ctx.members[1].skills.ult, 'Q')
  return [
    [0, 'Лоча', 70, 99.4, 2546],
    [1, 'Первопроходец Гармонии', 80, 274.2, 7123],
  ].map(([i, hero, level, be, expected]) => {
    const hit = castSkill(state, ctx, i, ctx.members[i].skills.basic, 'A').hits.find(
      (h) => h.type === 'superBreak',
    )
    return {
      name: hero + ' · суперпробитие',
      source: 'WIKIWIKI',
      url: 'https://wikiwiki.jp/star-rail/コメント/ダメージ計算式',
      expected,
      tolerance: 0.5,
      actual: hit.dmg,
      replay: { profile: scenarios.dancer(), charId: ctx.members[i].charId, action: 'A', type: 'superBreak' },
      detail:
        'Игрок привёл замер 4 января 2025 года. ' +
        hero +
        ' ур. ' +
        level +
        ' под «Подтанцовкой». Эффект пробития в бою ' +
        String(be).replace('.', ',') +
        '%. У пяти противников 70-го уровня нет мнимой уязвимости, принято 20% сопротивления. Сравниваем только суперпробитие базовой атаки по пробитой цели при снижении стойкости на 10 и множителе 120%.',
    }
  })
}

// Directly set the Banger and MMR for the numerical check. The ordinary
// editable profiles reach these states by casting normal attacks and skills.
function elationExamples() {
  const stats = { critDmg: 0, elation: 0, spd: 100 }
  const ev = opening([[1505, 0, stats, 'basicOnly']], 50, 1, 0)
  const eva = hookApi(ev.state, ev.ctx, 0)
  gainGR(eva, 0, 20)
  const ult = eva.cast('ult')
  const sw = opening([[1506, 0, stats, 'skillFirst']], 50, 3, 0)
  const wolf = hookApi(sw.state, sw.ctx, 0)
  gainGR(wolf, 0, 10)
  gainJoke(wolf, 60)
  wolf.cast('ult')
  actionCandidates(sw.state, sw.ctx, 0)[0].run(wolf)
  return [
    {
      name: 'Эванесса · сверхспособность',
      source: 'Prydwen',
      url: 'https://www.prydwen.gg/star-rail/characters/evanescia/',
      actual: ult.damage,
      expected: 46133.945874,
      tolerance: 1e-6,
      replay: { profile: scenarios.evanescia(), charId: '1505', action: 'Q' },
      detail:
        'Одна цель ур. 80. После базовой атаки действует Настоящий хит, для сверхспособности взято не менее 480 зарядов. С учётом следа срабатывает девять отскоков. При 1000 атаки, нулевой Радости и без критов получаем 450 × (1,6 + 9 × 1,2) + 7535,107 × 0,45 × (1 + 5 × 480 / 720) × (0,24 + 9 × 0,28).',
    },
    {
      name: 'Волк 999 · Радость',
      source: 'WIKIWIKI · расчёт',
      url: 'https://wikiwiki.jp/star-rail/銀狼LV.999',
      actual: sw.state.byType.elation,
      expected: 33426.4881627,
      tolerance: 1e-6,
      replay: { profile: scenarios.wolf(), charId: '1506', action: 'A+', type: 'elation' },
      detail:
        'Считаем только урон Радости первой усиленной базовой атаки. При 80 очках рейтинга множитель ста отскоков, трёх ящиков и финала равен 701,5%. Талант добавляет по 40% на три цели. При 10 зарядах Настоящего хита и нулевой Радости получается 7535,107 × 0,45 × (1 + 5 × 10 / 250) × (7,015 + 3 × 0,4). Истинный урон меча указан отдельно.',
    },
  ]
}

// Published intermediate calculations for the level 90 encounter.
// These are the author's numbers, not a recording of live combat.
export function yanqingHit(profile) {
  const { state, ctx } = arena(profile.team, profile.enemy, profile.options)
  const targets = ctx.members.map((m) => m.idx)
  return damagePlan(hookApi(state, ctx, 0), targets, profile.enemy.incoming).map((x) => x.damage)
}
function matrix() {
  const plain = scenarios.yanqing()
  const party = scenarios.yanqing(true)
  const [ting] = yanqingHit(plain)
  const [, fu] = yanqingHit(party)
  const reference = {
    url: 'https://www.reddit.com/r/FuXuan_Mains/comments/16l3d6d/',
    source: 'FuXuan Mains · расчёт',
    tolerance: 1,
  }
  return [
    {
      ...reference,
      name: 'Тинъюнь · удар Яньцина',
      expected: 2396,
      actual: ting.taken,
      replay: { profile: plain, action: 'enemy', charId: '1202', incoming: 'taken' },
      detail:
        'Пример из расчёта сообщества. Яньцин ур. 90 наносит 625% от 697 силы атаки. У Тинъюнь 900 защиты. Матрица и щиты выключены.',
    },
    {
      ...reference,
      name: 'Фу Сюань · перенос до защиты',
      expected: 12850,
      actual: fu.raw,
      replay: { profile: party, action: 'enemy', charId: '1208', incoming: 'raw' },
      detail:
        'Тот же удар по четырём героям. Фу Сюань получает свой удар и по 65% от каждого союзника до применения защиты. В источнике есть опечатка в основании. Используем приведённые там 697 × 625%.',
    },
    {
      ...reference,
      name: 'Фу Сюань · два снижения урона',
      expected: 9695,
      actual: fu.raw * fu.mitigation,
      replay: { profile: party, action: 'enemy', charId: '1208', incoming: 'mitigated' },
      detail:
        'Расчётное промежуточное значение. После переноса действуют 18% от таланта и 8% от двух предметов «Стража снежной метели». Здесь исключаем множитель защиты. После защиты 1135 Фу Сюань теряет около 4771 HP.',
    },
  ]
}
function fuRestore() {
  const profile = scenarios.fuRestore()
  const { timeline } = simulate({
    ...profile,
    enemy: { ...profile.enemy, toughness: profile.enemy.toughness * 3, allowBreak: false },
    options: { ...profile.options, details: true },
  })
  const hit = timeline.find((e) => e.action === 'enemy')
  return {
    name: 'Фу Сюань · восстановление HP',
    expected: 8717,
    tolerance: 1,
    actual: hit.heals[0].healing,
    url: 'https://www.hoyolab.com/article/28937559',
    source: 'HoYoLAB · Фу Сюань',
    related: [
      {
        title: 'Панель',
        url: 'https://upload-os-bbs.hoyolab.com/upload/2024/05/21/107763647/5af8a73f70bd45647e0de39c37249d54_8232203623114953556.jpg',
      },
      {
        title: 'Комплекты',
        url: 'https://upload-os-bbs.hoyolab.com/upload/2024/05/21/107763647/0031afc1ef4602e4239fab4b89781e66_1895966773146330817.jpg',
      },
      {
        title: 'В Матрице',
        url: 'https://upload-os-bbs.hoyolab.com/upload/2024/05/21/107763647/26d99aa6cb93a09a74b0cb293bf36893_9068802756224025965.jpg',
      },
      {
        title: 'Талант',
        url: 'https://upload-os-bbs.hoyolab.com/upload/2024/05/21/107763647/bbf8cdafbc0ddce5d1692c011d825b05_6780541861099813434.jpg',
      },
      {
        title: 'Перед лечением',
        url: 'https://upload-os-bbs.hoyolab.com/upload/2024/05/22/107763647/426669a2a383e25876353b5c7ffafd6c_1269209883262525096.jpg',
      },
    ],
    screenshot:
      'https://upload-os-bbs.hoyolab.com/upload/2024/05/22/107763647/188cb6444091a8bd6017d0cf3f0447c9_8769877061030092645.jpg',
    detail:
      'На экране после атаки 569 HP, после таланта 9 286 HP. Матрица ур. 8 поднимает максимум с 9 146 до 9 626. Талант ур. 8 возвращает 87,5% недостающих HP. Два предмета Скитальца добавляют 10% лечения. Кадр с максимумом взят из другого фрагмента той же статьи. Предполагаем, что экипировка не менялась. Задаём потерю HP до отметки 569, без расчёта исходного удара босса.',
    replay: { profile, action: 'enemy', charId: '1208', recovery: true },
  }
}
// Independent readings from two pairs of in-battle panels. The article
// identifies the automaton and AoE, but not the exact stage or level.
function gatekeeper() {
  const profile = scenarios.gatekeeper()
  const { timeline } = simulate({
    ...profile,
    enemy: { ...profile.enemy, toughness: profile.enemy.toughness * 3, allowBreak: false },
    options: { ...profile.options, details: true },
  })
  const entry = timeline.find((e) => e.action === 'enemy')
  const frame = (key) => 'https://i.17173cdn.com/2fhnvk/YWxqaGBf/cms3/' + key + '.jpg!a-3-854x.jpg'
  const context =
    'Массовая атака ауруматона. Обычный привратник ур. 80 и момент его первого хода выбраны для воспроизведения. Точный уровень, версия противника и предыдущие ходы на кадрах не видны. '
  return [
    ['Наташа', '1105', 'taken', 382, 'HP снизились с 6 618 до 6 236. Защита 837 + 330.'],
    ['Юньли', '1221', 'taken', 381, 'HP снизились с 2 818 до 2 437. Защита 923 + 249.'],
    ['Наташа', '1105', 'energy', 7, 'На экране 78 → 85 из 90. Базовые 5 за попадание умножаются на 1,35.'],
    [
      'Юньли',
      '1221',
      'energy',
      26,
      'На экране 146 → 172 из 240. Получает 5 за попадание, 15 от таланта и 5 за обычную контратаку. Коэффициент восстановления 1,05.',
    ],
  ].map(([hero, charId, incoming, expected, explanation]) => {
    const hit = entry.incoming.find((h) => h.charId === charId)
    const energy = incoming === 'energy'
    return {
      name: hero + ' · ' + (energy ? 'энергия после атаки' : 'урон от привратника'),
      expected,
      tolerance: 1,
      actual: energy ? hit.energyAfterReactions - hit.energyBefore : hit.damage.taken,
      url: 'https://news.17173.com/content/08012024/141801597.shtml',
      source: '17173 · Miyoushe',
      related: [{ title: 'До удара', url: frame(charId === '1105' ? 'dTnyjAbsegjngmC' : 'vRonFkbsegjngjn') }],
      screenshot: frame(charId === '1105' ? 'GesvLVbsegjngmE' : 'LRdAbtbsegjngjv'),
      detail: context + explanation + ' Сравниваем разность двух целых показаний с допуском в единицу.',
      replay: { profile, action: 'enemy', charId, incoming },
    }
  })
}
function choirShield() {
  const state = { shared: {} }
  for (let n = 0; n < 17; n++) addChoirLayer(state, { level: 82, attackId: 3025010 })
  return {
    name: 'Хор · общий щит за 17 слоёв',
    expected: 42456,
    tolerance: 1,
    actual: state.shared.collectiveShield,
    source: '17173 · Miyoushe',
    url: 'https://news.17173.com/z/xqtd/content/05172024/221532674.shtml',
    screenshot:
      'https://upload-bbs.miyoushe.com/upload/2024/05/17/258229537/9de875496b4dd89f7d6c15c457a1741c_3404304194117339670.png',
    detail:
      'Хор, ур. 82. На опубликованном кадре возле четвёртого героя видно 42 456 HP общего щита. В разборе указано 17 слоёв. Каждый добавляет 400% базовой силы атаки босса к остатку щита. Проверяем накопление без промежуточного расхода. Весь бой до кадра здесь не воспроизводится.',
  }
}
export function references() {
  return [
    ...directHits(),
    ...frameChecks(),
    ...sphereExperiment(),
    ...breaks(),
    ...turns(),
    ...mozeAndFeixiao(),
    mem(),
    waveflair(),
    ...targets(),
    ...groupCombat(),
    xueyiSuperBreak(),
    ...backupDancer(),
    ...elationExamples(),
    ...matrix(),
    fuRestore(),
    ...gatekeeper(),
    choirShield(),
  ]
}
