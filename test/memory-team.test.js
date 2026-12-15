import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DATA, OVERRIDES, simulate } from '../vendor/engine2/index.js'
import {
  advance,
  applyDecision,
  buildContext,
  castSkill,
  combatStats,
  hookApi,
  initialState,
  logToArray,
  startBattle,
  ultReady,
} from '../vendor/engine2/sim.js'

// Lv80, max Equilibrium, full HP, neutral resistances, intact toughness.
// The per-action checks below use artificial stats to isolate the effects.
const factor = 0.9 / 2
const close = (value, expected, tolerance = 0.055) =>
  assert.ok(Math.abs(value - expected) < tolerance, value + ' vs ' + expected)

function setup(ids, options = {}) {
  const config = {
    team: ids.map((id, i) => ({
      charId: String(id),
      level: 80,
      eidolon: options.ranks?.[i] ?? 0,
      lightcone: options.cones?.[i] ? { id: String(options.cones[i]), level: 80, superimposition: 1 } : null,
      relics: options.relics?.[i] ?? null,
      statOverrides: {
        hp: 10000,
        atk: 1000,
        spd: 100,
        critRate: 0,
        critDmg: 0.5,
        elementDmg: 0,
        outgoingHeal: 0,
        energyRegen: 0,
        ...options.stats?.[i],
      },
      skillLevels: options.levels?.[i] ?? {},
      policy: { mode: 'basicOnly', ultMode: 'off', ...options.policy?.[i] },
    })),
    enemy: {
      level: 80,
      spd: 50,
      count: 1,
      allowBreak: false,
      weak: [],
      res: { Wind: 0, Quantum: 0, Ice: 0, Imaginary: 0 },
      ...options.enemy,
    },
    battle: { cycles: 3, startSP: 3, startEnergyPct: 0, maxSP: 5, ...options.battle },
    options: { techniques: false, ...options.rules },
  }
  const ctx = buildContext(DATA, config, OVERRIDES)
  const state = startBattle(initialState(ctx), ctx)
  const use = (i, slot) =>
    castSkill(
      state,
      ctx,
      i,
      ctx.members[i].skills[slot],
      { basic: 'A', skill: 'E', enhancedBasic: 'A+', enhancedSkill: 'E+', ult: 'Q' }[slot],
    )
  const stats = (i) => combatStats(state, ctx, i)
  const tick = () => advance(state, ctx)
  const act = () => {
    if (!state.pending) tick()
    assert.ok(state.pending)
    applyDecision(state, ctx, state.pending.options[0])
  }
  const rows = () => logToArray(state.log)
  return { ctx, config, state, use, stats, act, tick, rows }
}

test('Castorice starts at 30% Newbud, spends current HP instead of SP and loses her 40% SPD below half', () => {
  const { ctx, state, stats, use } = setup([1407, 1409, 8007, 1403], {
    battle: { startEnergyPct: 1 },
    policy: [{ ultMode: 'asap' }],
  })
  assert.equal(ctx.members[0].energyMax, 34000)
  assert.equal(state.units[0].energy, 10200)
  close(stats(0).spd, 138)
  close(use(0, 'skill').damage, 5000 * 1.6 * factor)
  close(state.units[0].energy, 22200)
  use(0, 'skill')
  close(state.units[0].energy, 30600)
  close(state.custom[1407].hpRatio, 0.49, 1e-8)
  close(stats(0).spd, 100)
  assert.equal(ultReady(state, ctx, 0), false)
  use(0, 'skill')
  assert.equal(state.units[0].energy, 34000)
  assert.equal(ultReady(state, ctx, 0), true)
  assert.equal(state.sp, 3)
})

test('Castorice: no unsummoned attacks. Netherwing gets four breaths, six bounces and no Newbud from its exit heal', () => {
  const { state, rows, use, tick } = setup([1407, 1409, 8007, 1106])
  for (let i = 0; i < 3; i++) use(0, 'skill')
  assert.equal(rows().length, 3)
  use(0, 'ult')
  assert.equal(state.units[0].energy, 0)
  close(state.custom[1407].sprite.hpRatio, 1, 1e-8)
  tick()
  const dragon = rows().filter((r) => r.action === 'M')
  assert.equal(dragon.length, 1)
  const mult = 0.24 * 2 + 0.28 * 2.3 + 0.34 * 2.6 + 0.34 * 2.9 + 6 * 0.4 * 2.9
  close(state.byType.memo, 10000 * mult * 1.2 * factor)
  assert.equal(state.custom[1407].sprite, null)
  close(state.custom[1407].hpRatio, 0.343 + 0.14, 1e-8)
  assert.equal(state.units[0].energy, 0)
  assert.equal(
    state.enemy.debuffs.some((d) => d.stat === 'resShred'),
    false,
  )
})

// https://hsr.keqingmains.com/castorice/ — AoE rotation and the
// Trailblazer / Tribbie / Hyacine team. No energy or HP injection.
// By 99.50 AV, Tribbie gains 4.5 + min(16,30) + 5 + 1.5 + 4.5 = 31.5
// after summon. TB + Hyacine gain (30 + 20 + 5) × (1 + ERR). At 24.44%
// that is 99.942 total. At 25% it crosses 100, triggering the earlier advance.
for (const regen of [0, 0.2444, 0.25])
  test('Castorice, Hyacine, Tribbie, Mem. First advance and dragon breaths with ERR ' + regen, () => {
    const early = regen === 0.25
    const { act, tick, rows, state } = setup([1407, 1409, 1403, 8007], {
      stats: [
        { hp: 8000, spd: 94 },
        { hp: 6500, spd: 201, energyRegen: regen },
        { hp: 8500, spd: 108 },
        { hp: 6000, spd: 134, energyRegen: regen },
      ],
      policy: ['skillFirst', 'skillFirst', 'sequence', 'sequence'].map((mode) => ({
        mode,
        sequence: 'EAA',
        ultMode: 'asap',
      })),
      battle: { startEnergyPct: 0.5 },
      enemy: { count: 3 },
    })
    for (let i = 0; i < 5; i++) act()
    if (!early) {
      const actual = 31.5 + 55 * (1 + regen)
      close(state.custom[8007].charge, 90 + Math.floor(actual / 10), 1e-8)
      close(state.custom[8007].rem, actual % 10, 1e-8)
    }
    for (let i = 5; i < 12; i++) act()
    tick()
    const dragon = rows().filter((r) => r.charId === '1407' && r.action === 'M')
    const first = early ? (2 * 10000) / 201 : ((0.7 + 1) * 10000) / 134
    assert.deepEqual(
      dragon.map((r) => r.av),
      [0, 1, 2].map((n) => Math.round(100 * (first + (n * 10000) / 165)) / 100),
    )
    assert.equal(state.custom[1407].sprite, null)
    const boosted = 8000 + 1629.936 * 0.3 + 600 // Hyacine Q expires before turn three.
    const expected = [
      [0.24, 0.28],
      [0.34, 0.34],
      early ? [0.34, 0.34, 0.34, 0.34, 0.4] : [0.34, 0.34, 0.34, 0.4],
    ]
    for (const [turn, multipliers] of expected.entries()) {
      const hp = turn < 2 ? boosted : 8000
      const row = dragon[turn]
      assert.equal(row.hits.length, multipliers.length)
      for (const [i, mult] of multipliers.entries()) {
        // Trace stacks reset per turn. The detonation keeps the last stack.
        const detonation = turn === 2 && i === multipliers.length - 1
        const bonus = 1 + 0.6 + 0.1 + 0.3 * (detonation ? i : i + 1)
        const rolls = detonation ? 6 : 3
        close(row.hits[i].dmg, hp * mult * rolls * bonus * (1 + 0.24 + 0.2) * 1.3 * factor)
      }
    }
  })

test('Netherwing and Mem scatter their bounces in addition to full area toughness damage', () => {
  for (const [id, element, area, random] of [
    [1407, 'Quantum', 120, 90],
    [8007, 'Ice', 30, 60],
  ]) {
    const { use, tick, state, rows } = setup([id], {
      enemy: { count: 2, weak: [element], allowBreak: true, toughness: 1000 },
      stats: [{ spd: 60 }],
    })
    if (id === 1407) use(0, 'ult')
    else use(0, 'skill')
    tick()
    close(rows().find((r) => r.action === 'M').toughnessReduced, area * 2 + random)
    close(state.enemy.toughness, 1000 - area - random / 2)
  }
})

test('Castorice technique summons at 17,000 HP, then converts the actual 40% party drain into dragon HP', () => {
  const { state, tick, rows } = setup([1407, 1304], { rules: { techniques: true } })
  close(state.custom[1407].sprite.hpRatio, (17000 + 8000) / 34000, 1e-8)
  close(state.custom[1304].hpRatio, 0.6, 1e-8)
  tick()
  assert.equal(rows().filter((r) => r.action === 'M').length, 1)
  assert.equal(rows().find((r) => r.action === 'M').av, 0)
  assert.equal(state.units[0].energy, 0)
})

test('Hyacine first summon refunds 45 energy only once. Overhealing also feeds Newbud and the healing tally', () => {
  const { use, state, rows } = setup([1407, 1409])
  use(1, 'skill')
  assert.equal(state.units[1].energy, 75)
  const healing = 2 * (800 + 160) + (1000 + 200)
  close(state.units[0].energy, 10200 + healing)
  close(state.custom[1409].tally, healing)
  use(1, 'skill')
  assert.equal(state.units[1].energy, 105)
  close(state.custom[1409].tally, 2 * healing)
  assert.equal(rows().filter((r) => r.action === 'M').length, 0)
})

test('Hyacine caps Newbud conversion at 4080 per recipient and per action, without capping the healing tally', () => {
  const { use, state } = setup([1407, 1409], { stats: [{}, { hp: 60000 }] })
  use(1, 'skill')
  close(state.units[0].energy, 10200 + 3 * 4080)
  close(state.custom[1409].tally, 4960 * 2 + 6200)
  use(1, 'skill')
  close(state.units[0].energy, 34000)
})

test('One simultaneous party HP drain costs Little Ica 4% once, then heals damaged characters', () => {
  const { use, state } = setup([1407, 1409])
  use(1, 'skill')
  const charge = state.units[0].energy
  use(0, 'skill')
  close(state.custom[1409].sprite.hpRatio, 0.7 - 0.04, 1e-8)
  close(state.custom[1407].hpRatio, 0.7 + 220 / 10000, 1e-8)
  close(state.units[0].energy - charge, 0.3 * 25000 + 0.04 * 5000 + 2 * 220)
})

test('Little Ica attacks only during After Rain, scales from the tally and clears half, grants 5 energy', () => {
  const { use, state, stats, ctx, rows } = setup([1407, 1409])
  use(1, 'skill')
  use(1, 'ult')
  const tally = 3120 + 2 * 1200 + 1440
  close(state.byType.memo, tally * 0.2 * 3.4 * 1.5 * factor)
  close(state.custom[1409].tally, tally / 2)
  close(stats(0).hp, 10000 + ctx.members[0].panel._base.hp * 0.3 + 600)
  assert.equal(state.units[1].energy, 10)
  use(1, 'basic')
  assert.deepEqual(
    rows().map((r) => r.action),
    ['E', 'Q', 'M', 'A', 'M'],
  )
  close(state.custom[1409].tally, tally / 4)
})

test('Hyacine SPD conversion is conditional and applies to both outgoing healing and Max HP', () => {
  for (const spd of [199, 200, 201, 227, 450]) {
    const { ctx, stats } = setup([1409], { stats: [{ spd }] })
    close(stats(0).critRate, 1, 1e-6)
    close(stats(0).outgoingHeal, Math.max(0, Math.min(spd - 200, 200)) * 0.01, 1e-6)
    close(stats(0).hp, 10000 + (spd > 200 ? 0.2 : 0) * ctx.members[0].panel._base.hp)
  }
})

test('Mem is absent before summon, starts at 90% plus actual energy and acts at independent 130 SPD', () => {
  for (const id of [8007, 8008]) {
    const { state, use, rows, tick, stats } = setup([id, 1304], { stats: [{ spd: 60 }] })
    close(stats(1).critDmg, 0.5, 1e-6)
    use(0, 'skill')
    close(state.custom[id].charge, 93)
    close(stats(1).critDmg, 0.5 + 0.12 * 0.5 + 0.24, 1e-6)
    tick()
    const memo = rows().find((r) => r.action === 'M')
    close(memo.av, 10000 / 130)
    close(memo.damage, (4 * 360 + 900) * factor)
    assert.equal(state.units[0].energy, 40)
    close(state.custom[id].charge, 99)
  }
})

// https://wikiwiki.jp/star-rail/開拓者-記憶#discussion_trace_talent
test('Only actual credited Energy charges Mem. Carry fractional amounts and ignore overflow and expenses', () => {
  for (const id of [8007, 8008]) {
    const { state, ctx, use } = setup([id, 1304], { battle: { startEnergyPct: 1 } })
    use(0, 'skill')
    const mem = state.custom[id]
    const api = hookApi(state, ctx, 1)
    for (let j = 0; j < 6; j++) use(1, 'basic')
    assert.equal(mem.charge, 90)
    assert.equal(mem.rem, 0)
    api.gainEnergy(-6.75)
    api.gainEnergy(50)
    close(mem.rem, 6.75, 1e-8)
    assert.equal(mem.charge, 90)
    api.gainEnergy(-3.25, 0)
    api.gainEnergy(40, 0)
    close(mem.rem, 0, 1e-8)
    assert.equal(mem.charge, 91)
    assert.equal(api.getBuff('mem:support'), null)
  }
})

test('At 100% Mem advances the chosen ally and adds True DMG to its next attack', () => {
  const { state, ctx, use } = setup([8007, 1304], {
    policy: [{ buffTarget: '1304' }],
  })
  use(0, 'skill')
  const api = hookApi(state, ctx, 1)
  api.gainEnergy(50)
  use(1, 'basic')
  assert.equal(state.units[1].nextAv, 0)
  const before = state.byType.true
  const attack = use(1, 'basic')
  close(state.byType.true - before, attack.hits[0].dmg * 0.3)
})

test('Trailblazer ultimate enables an enhanced Basic joint attack but never creates a free per-turn memosprite attack', () => {
  const { state, use, act, rows } = setup([8007])
  use(0, 'ult')
  act()
  assert.equal(rows().filter((r) => r.action === 'A+').length, 1)
  close(state.byType.basic, 2 * 1200 * factor)
  assert.equal(state.sp, 4)
})

test('Tribbie gains 30 starting Energy and 1.5 for each distinct enemy hit by allies', () => {
  const { state, use, stats } = setup([1403, 1407], { enemy: { count: 5 } })
  assert.equal(state.units[0].energy, 30)
  use(1, 'skill')
  close(state.units[0].energy, 34.5)
  use(0, 'skill')
  close(stats(1).bag.resPen, 0.24, 1e-6)
})

test('Tribbie Zone has its own HP conversion and one rider per target, each other Ultimate triggers F once per reset', () => {
  const { state, use, stats } = setup([1403, 1304], { enemy: { count: 3 } })
  use(0, 'ult')
  close(stats(0).hp, 11800)
  close(state.units[0].dmg, 11800 * (0.3 + 0.12) * 3 * 1.3 * factor)
  use(1, 'ult')
  use(1, 'ult')
  assert.equal(state.units[0].counts.F, 1)
  use(0, 'ult')
  close(stats(0).hp, 11800)
  use(1, 'ult')
  assert.equal(state.units[0].counts.F, 2)
})

test('E0 four-member opening from Lv80 base stats, 150 AV, no equipment, techniques or enemy damage', () => {
  const { config } = setup([1407, 1409, 8007, 1403], {
    battle: { cycles: 1, startEnergyPct: 0.5 },
    enemy: { spd: 90 },
  })
  for (const member of config.team) {
    member.statOverrides = {}
    member.policy = { mode: 'skillFirst', ultMode: 'asap' }
  }
  const run = simulate(config)
  assert.deepEqual(
    run.timeline.map((e) => [e.av, e.charId, e.action, e.sp, e.energy]),
    [
      [67.96, '8007', 'E', 2, 110],
      [75.19, '1407', 'E', 2, 12230.4],
      [80.65, '1409', 'E', 1, 140],
      [80.65, '8007', 'M', 1, 120],
      [80.65, '1409', 'Q', 1, 5],
      [80.65, '1409', 'M', 1, 10],
      [80.65, '1403', 'F', 1, 98],
      [80.65, '1407', 'E', 1, 19656.2],
      [104.17, '1403', 'E', 0, 120],
      [104.17, '1403', 'Q', 0, 5],
      [111.11, null, 'enemy', 0, 0],
    ],
  )
  // Before After Rain, both Hyacine heals hit 4 heroes + Mem and a
  // separate Little Ica target. All six contribute to the healing tally.
  const hp = 1086.624 * 1.1
  const heals = 5 * (hp * 0.08 + 160) + 6 * (hp * 0.1 + 200) + hp * 0.12 + 240
  const mem = 0.873 * 0.12 + 0.24
  const ica = heals * 0.2 * 3.4 * (1.5 + mem)
  const rain = [1629.936 * 1.3 + 600, 1086.624 * 1.4 + 600, 1047.816 * 1.44 + 600, 1047.816 * 1.4 + 600]
  // Each spirit gets the full +600 flat HP, so the second team drain
  // adds 30% of both pet pools on top of the four character pools.
  const baseParty = 1629.936 + hp + 1047.816 * (1.14 + 1.1 + 1.14 * 0.8) + 640
  const afterRain = rain.reduce((sum, n) => sum + n, 0) + (rain[1] - 600) * 0.5 + (rain[2] - 600) * 0.8 + 1840
  close(run.timeline[7].energy, 10200 + 0.3 * (baseParty + afterRain) + heals)
  const skill = 0.5 * 1.744 * (1 + 0.237 * (0.633 + mem))
  const tribbieCrit = 1 + 0.17 * (0.873 + mem)
  const follow = rain[3] * 0.18 * tribbieCrit
  const zoneHp = rain[3] + rain.reduce((sum, n) => sum + n, 0) * 0.09
  const zone = zoneHp * (0.3 + 0.12) * 1.72 * 1.24 * 1.3 * tribbieCrit
  const damage = [1629.936 * skill, ica, follow, rain[0] * skill * 1.28, zone]
  const events = run.timeline.filter((r) => r.damage)
  assert.equal(events.length, damage.length)
  damage.forEach((d, i) => close(events[i].damage, d * factor, 0.105))
  close(run.total, damage.reduce((sum, n) => sum + n, 0) * factor)
  assert.deepEqual(run.timeline, simulate(config).timeline)
})

test('Memory light cones grant actual conditional buffs, without unconditional initial DEF ignore or vulnerability', () => {
  const { use, stats, state, rows } = setup([1407, 1409, 8007, 1403], { cones: [23040, 23042, 21050, 23038] })
  assert.equal(stats(0).bag.defIgnore ?? 0, 0)
  assert.equal(stats(0).bag.dmgBonus ?? 0, 0)
  assert.equal(state.enemy.debuffs.length, 0)
  close(stats(0).critDmg, 0.98, 1e-6)
  assert.equal(state.units[3].energy, 51)
  use(0, 'skill')
  close(stats(0).bag.defIgnore, 0.3, 1e-6)
  use(2, 'skill')
  use(1, 'skill')
  close(stats(1).bag.dmgBonus, 0.08, 1e-6)
  assert.equal(state.enemy.debuffs.length, 0)
  // The manual 10k HP already includes the cone's permanent 30% HP.
  close(stats(0).hp, 10000)
  const cost = 0.01 * (4 * 7000 + 8640)
  close(state.custom[1409].consumed, cost)
  use(1, 'ult')
  close(state.enemy.debuffs.find((e) => e.stat === 'vuln').value, 0.18, 1e-6)
  assert.equal(state.custom[1409].consumed, 0)
  const hit = rows().find((r) => r.charId === '1409' && r.action === 'M')
  assert.equal(hit.hits.length, 2)
  assert.ok(hit.hits[1].dmg > 0)
  close(state.units[3].energy, 51 + 1.5 + 1.5 + 5 + 12)
})

test('Relic 123 waits for a memosprite, 125 for healing a different ally', () => {
  const { use, stats, tick } = setup([8007, 1409], {
    relics: [{ set4: '123' }, { set4: '125' }],
    stats: [{ spd: 60 }, { spd: 60 }],
  })
  close(stats(0).spd, 60)
  close(stats(0).critDmg, 0.5, 1e-6)
  use(0, 'skill')
  close(stats(0).spd, 60 + 103 * 0.06)
  close(stats(0).critDmg, 0.8, 1e-6)
  tick()
  close(stats(0).critDmg, 1.1, 1e-6)
  use(1, 'skill')
  close(stats(1).spd, 60 + 110 * 0.06)
  close(stats(0).critDmg, 1.25, 1e-6)
  use(1, 'skill')
  close(stats(0).critDmg, 1.25, 1e-6)
})

test('A low-HP target benefits from Hyacine healing bonus only below the threshold', () => {
  const { use, state } = setup([1407, 1409, 1304])
  state.custom[1407].hpRatio = 0.5
  state.custom[1304].hpRatio = 0.5001
  use(1, 'skill')
  close(state.custom[1407].hpRatio, 0.5 + (960 * 1.25) / 10000, 1e-8)
  close(state.custom[1304].hpRatio, 0.5001 + 960 / 10000, 1e-8)
})

test('Mem uses special-resource max zero, E4 improves True damage for Castorice, E2 triggers once', () => {
  const { use, state, ctx } = setup([8007, 1407, 1409], { ranks: [4] })
  use(0, 'skill')
  use(1, 'skill')
  close(state.custom[8007].charge, 96)
  use(2, 'skill')
  const api = hookApi(state, ctx, 1)
  close(api.getBuff('mem:support').value, 0.34, 1e-6)
  use(2, 'ult')
  const energy = state.units[0].energy
  use(2, 'basic')
  assert.equal(energy, 30 + 10 + 8)
  assert.equal(state.units[0].energy, energy)
})

test('AoE Netherwing retains HP for enhanced Skill, then leaves after at most three turns', () => {
  const { use, rows, state, tick, act } = setup([1407, 1409, 8007, 1403], {
    enemy: { count: 3 },
    policy: [{ mode: 'skillFirst' }],
    stats: [{ spd: 180 }],
  })
  use(0, 'ult')
  tick()
  close(state.custom[1407].sprite.hpRatio, 0.5, 1e-6)
  assert.equal(state.pending.unit, 0)
  assert.equal(state.pending.options[0].action.slot, 'enhancedSkill')
  act()
  assert.equal(rows().filter((r) => r.action === 'E+').length, 1)
  assert.equal(state.sp, 3)
  while (state.custom[1407].sprite && !state.done) act()
  assert.ok(rows().filter((r) => r.charId === '1407' && r.action === 'M').length <= 3)
  assert.equal(state.custom[1407].sprite, null)
})

test('After Rain gives each spirit the full fixed HP bonus on top of their inherited HP', () => {
  const { state, ctx, use } = setup([1409, 8007])
  use(1, 'skill')
  use(0, 'ult')
  use(1, 'skill')
  const memHP = 0.8 * (10000 + 0.3 * 1047.816) + 640 + 600
  state.custom[8007].sprite.hpRatio = 0.1
  state.custom[1409].sprite.hpRatio = 0.1
  use(0, 'skill')
  const hyacineHP = 10000 + 0.3 * 1086.624 + 600
  const icaHP = (10000 + 0.3 * ctx.members[0].panel._base.hp) * 0.5 + 600
  close(state.custom[8007].sprite.hpRatio, 0.1 + ((hyacineHP * 0.08 + 160) * 1.25) / memHP, 1e-8)
  close(state.custom[1409].sprite.hpRatio, 0.1 + ((hyacineHP * 0.1 + 200) * 1.25) / icaHP, 1e-8)
})

test('Castorice E2 moves before the summoned dragon and banks 30% Newbud for the next ultimate', () => {
  const { use, state, tick, act, rows } = setup([1407, 1304], {
    ranks: [2],
    policy: [{ mode: 'skillFirst' }],
  })
  use(0, 'ult')
  tick()
  assert.equal(state.pending.unit, 0)
  assert.equal(state.av, 0)
  assert.equal(state.pending.options[0].action.code, 'E+')
  act()
  tick()
  assert.equal(rows().find((r) => r.action === 'M').hits.length, 7)
  assert.equal(state.units[0].energy, 10200)
  assert.equal(state.custom[1407].sprite, null)
})

test('Imported four-piece bonuses use item IDs, same as a manually selected set', () => {
  const items = ['hp', 'atk', 'critRate', 'hpPct'].map((main) => ({
    setId: '123',
    level: 15,
    main,
    subStats: {},
  }))
  const { use, stats } = setup([8007], { relics: [{ items }] })
  use(0, 'skill')
  close(stats(0).spd, 100 + 103 * 0.06)
})

test('Hyacine and Castorice opening techniques grant equal HP regardless of team slot', () => {
  function opening(ids) {
    const { state } = setup(ids, { rules: { techniques: true } })
    return [state.custom[1407].sprite.hpRatio, state.custom[1407].hpRatio, state.custom[1409].hpRatio]
  }
  assert.deepEqual(opening([1407, 1409]), opening([1409, 1407]))
})
