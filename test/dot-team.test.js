import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DATA, OVERRIDES, simulate } from '../vendor/engine2/index.js'
import {
  advance,
  applyDecision,
  buildContext,
  castSkill,
  combatStats,
  initialState,
  logToArray,
  startBattle,
} from '../vendor/engine2/sim.js'

// Prydwen Kafka (3.4) and Black Swan (4.0) Novaflare kits.
// Same levels, unbroken, neutral RES, no crits or gear unless stated.
const flat = 0.9 / 2
const shred = 0.9 / (2 - 0.208)
const arcana = 0.9 / (2 - 0.208 - 0.2)
const close = (value, expected, epsilon = 0.055) =>
  assert.ok(Math.abs(value - expected) < epsilon, value + ' vs ' + expected)

function setup(ids, options = {}) {
  const config = {
    team: ids.map((charId, i) => ({
      charId: String(charId),
      level: 80,
      eidolon: options.ranks?.[i] ?? 0,
      lightcone: options.cones?.[i] ?? null,
      relics: options.relics?.[i] ?? null,
      // Remove Black Swan's innate 14.4% Wind trace in isolated examples.
      statOverrides: {
        atk: 1000,
        critRate: 0,
        critDmg: 0.5,
        effectHitRate: 0,
        ...(charId === 1307 && { elementDmg: 0 }),
        ...options.stats?.[i],
      },
      skillLevels: options.levels?.[i] ?? {},
      policy: { mode: 'skillFirst', ultMode: 'off', ...options.policy?.[i] },
    })),
    enemy: {
      level: 80,
      spd: 70,
      count: 1,
      allowBreak: false,
      weak: [],
      res: { Thunder: 0, Wind: 0, Ice: 0, Quantum: 0 },
      ...options.enemy,
    },
    battle: { cycles: 1, startSP: 3, startEnergyPct: 0, maxSP: 5, ...options.battle },
    options: { techniques: false, ...options.rules },
  }
  const ctx = buildContext(DATA, config, OVERRIDES)
  const state = startBattle(initialState(ctx), ctx)
  const use = (i, slot) => castSkill(state, ctx, i, ctx.members[i].skills[slot], slot)
  const stats = (i) => combatStats(state, ctx, i)
  const tick = () => advance(state, ctx)
  const act = () => {
    tick()
    assert.ok(state.pending)
    applyDecision(state, ctx, state.pending.options[0])
  }
  const rows = () => logToArray(state.log)
  return { ctx, config, state, use, stats, act, tick, rows }
}

test('Kafka does not follow her own attack, a teammate heal or a non-attacking ultimate', () => {
  const { state, act, use } = setup([1005, 1217], { stats: [{ spd: 130 }] })
  act()
  close(state.dmg, 1000 * 1.6 * flat)
  assert.equal(state.units[0].energy, 30)
  assert.equal(state.sp, 2)
  use(1, 'skill')
  use(1, 'ult')
  assert.equal(state.units[0].counts.F ?? 0, 0)
  assert.equal(state.enemy.dots.length, 0)
})

test('Kafka follows allied basic and skill after impact, recharges once at turn end and once on ultimate', () => {
  const { state, use, act, rows } = setup([1005, 1106], { stats: [{ spd: 200 }] })
  use(1, 'basic')
  const follow = rows()[1]
  assert.equal(follow.action, 'F')
  assert.equal(follow.sp, 4)
  assert.equal(follow.energy, 10)
  close(follow.damage, (1400 + 2900 * 0.8) * flat)
  use(1, 'skill')
  use(1, 'basic')
  assert.equal(state.units[0].counts.F, 2)
  assert.equal(state.enemy.dots.length, 1)
  act()
  assert.equal(state.units[0].counts.F, 2)
  assert.equal(state.units[0].energy, 50)
  use(1, 'basic')
  use(1, 'basic')
  assert.equal(state.units[0].counts.F, 3)
  use(0, 'ult')
  use(1, 'basic')
  use(1, 'basic')
  assert.equal(state.units[0].counts.F, 4)
  assert.equal(state.units[0].energy, 15)
})

test('Kafka ultimate applies Shock to all first, then detonates 120%. Skill hits only the three nearest targets', () => {
  const { state, use } = setup([1005], { enemy: { count: 5 } })
  const ult = use(0, 'ult')
  close(ult.damage, (800 + 2900 * 1.2) * 5 * flat)
  assert.equal(state.enemy.dots.length, 5)
  const skill = use(0, 'skill')
  close(skill.damage, (1600 + 2 * 600 + 2900 * (0.75 + 2 * 0.5)) * flat)
  assert.equal(state.sp, 2)
  assert.ok(state.enemy.dots.every((d) => d.remaining === 2))
  use(0, 'ult')
  assert.equal(state.enemy.dots.length, 5)
})

test('Kafka technique costs no SP or energy, Shock ticks exactly twice and cannot crit', () => {
  const { state, rows, tick } = setup([1005], {
    rules: { techniques: true, critMode: 'always' },
    enemy: { spd: 200 },
    stats: [{ spd: 40 }],
  })
  tick()
  const opener = rows()[0]
  assert.deepEqual([opener.action, opener.sp, opener.energy], ['T', 3, 0])
  close(opener.damage, 500 * 1.5 * flat)
  assert.deepEqual(
    rows()
      .filter((r) => r.action === 'DoT')
      .map((r) => r.av),
    [50, 100],
  )
  close(state.byType.dot, 2 * 2900 * flat)
  assert.equal(state.enemy.dots.length, 0)
})

test('Kafka Novaflare respects level 1 ratios and E1, E2, E4, E6 boosts', () => {
  const tiny = setup([1005], { levels: [{ ult: 1, skill: 1 }], enemy: { count: 2 } })
  close(tiny.use(0, 'ult').damage, (480 + 1160) * flat * 2)
  close(tiny.use(0, 'skill').damage, (800 + 300 + 1160 * (0.6 + 0.4)) * flat)
  const max = setup([1005], { ranks: [6], enemy: { count: 2 } })
  max.use(0, 'ult')
  close(max.state.byType.dot, 2 * 1000 * (3.18275 + 1.56) * 1.24 * 1.33 * 1.3 * flat)
  assert.equal(max.state.units[0].energy, 5 + 2 * 2)
  assert.ok(max.state.enemy.dots.every((d) => d.remaining === 3))
})

test('Patience Is All You Need applies an independent 1-turn Erode, including the triggering detonation', () => {
  const { state, use, tick } = setup([1005], {
    cones: [{ id: '23006', level: 80, superimposition: 1 }],
    stats: [{ spd: 80 }],
    enemy: { spd: 120 },
  })
  use(0, 'ult')
  assert.deepEqual(state.enemy.dots.map((d) => d.remaining).sort(), [1, 2])
  close(state.byType.dot, (600 + 2900) * 1.24 * 1.2 * flat)
  tick()
  close(state.byType.dot, (600 + 2900) * 1.24 * 2.2 * flat)
  assert.equal(state.enemy.dots.length, 1)
})

test('Black Swan applies initial DEF down, 1 entry stack and 5 per attack on each target hit', () => {
  const { state, use } = setup([1307], { enemy: { count: 5 } })
  close(use(0, 'basic').damage, 1000 * shred)
  close(use(0, 'skill').damage, 900 * 3 * shred)
  assert.deepEqual(state.custom[1307].arcana, [11, 6, 6, 1, 1])
  assert.equal(state.sp, 3)
  assert.equal(state.units[0].energy, 50)
  assert.equal(state.enemy.debuffs.filter((d) => d.stat === 'defShred').length, 1)
})

test('Black Swan DEF ignore is unconditional for Arcana only. Splash is limited to adjacent pairs on natural ticks', () => {
  const { use, tick, state, rows, stats } = setup([1307], { enemy: { count: 3, spd: 140 } })
  use(0, 'basic')
  tick()
  close(state.byType.dot, 1000 * (3 * 2.4 + 8 * 0.12 + 4 * 1.8) * arcana)
  assert.equal(rows().filter((r) => r.action === 'DoT').length, 1)
  assert.equal(stats(0).bag.defIgnore_dot ?? 0, 0)
  close(use(0, 'basic').damage, 1000 * shred)
})

test('Black Swan Epiphany affects direct damage, adds mean stacks and prevents halving for both turns', () => {
  const { state, use, tick, rows } = setup([1307], { enemy: { spd: 200 }, stats: [{ spd: 35 }] })
  close(use(0, 'ult').damage, 1200 * 1.25 * shred)
  close(state.custom[1307].arcana[0], 1 + 5 * 1.5)
  tick()
  const dots = rows().filter((r) => r.action === 'DoT')
  assert.equal(dots.length, 3)
  close(dots[0].damage, 1000 * (2.4 + 8.5 * 0.12) * 1.25 * arcana)
  close(dots[1].damage, 1000 * (2.4 + 10 * 0.12) * 1.25 * arcana)
  close(dots[2].damage, 1000 * (2.4 + 11.5 * 0.12) * arcana)
  assert.ok(state.custom[1307].arcana[0] < 8)
  assert.ok(!state.enemy.debuffs.some((d) => d.stat === 'vuln' || d.stat === 'defShred'))
})

test('Black Swan E1 covers all four DoT types, E2 entry, E4 energy, E6 doubled stacks with cap 80', () => {
  const { state, use, tick, rows } = setup([1307, 1217], { ranks: [6], enemy: { spd: 130 } })
  const elements = state.enemy.debuffs
    .filter((d) => d.stat.startsWith('resShred_'))
    .map((d) => d.stat)
    .sort()
  assert.deepEqual(elements, ['resShred_Fire', 'resShred_Physical', 'resShred_Thunder', 'resShred_Wind'])
  assert.equal(state.custom[1307].arcana[0], 62)
  use(1, 'basic')
  assert.equal(state.custom[1307].arcana[0], 64)
  use(0, 'basic')
  use(0, 'ult')
  tick()
  close(
    rows().find((r) => r.action === 'DoT').damage,
    (1000 * (2.64 + 0.132 * 80) * 1.25 * 1.47 * 0.9) / (2 - 0.22 - 0.2),
  )
  close(state.units[0].energy, 5 + 8)
})

test('75% EHR gives Kafka and eligible teammates 100% base ATK. Black Swan A6 shares DMG% up to 72%', () => {
  const { ctx, stats } = setup([1005, 1307, 1217], {
    stats: [{ effectHitRate: 0.75 }, { effectHitRate: 1.5 }, { effectHitRate: 0.7499 }],
  })
  for (const i of [0, 1]) close(stats(i).atk, 1000 + ctx.members[i].panel._base.atk)
  close(stats(2).atk, 1000)
  for (const i of [0, 1, 2]) close(stats(i).elementDmg, 0.72, 1e-6)
})

test('Shock resolves before detonated Arcana, damage is credited to each owner, detonation never splashes', () => {
  const { state, use, rows } = setup([1005, 1307], { enemy: { count: 3 } })
  use(1, 'basic')
  const direct = 1000 * shred,
    fua = 1400 * shred,
    shock = 2900 * 0.8 * shred
  const wind = (2400 + 7 * 120) * 0.8 * arcana
  close(state.units[0].dmg, fua + shock)
  close(state.units[1].dmg, direct + wind)
  close(state.dmg, direct + fua + shock + wind)
  assert.deepEqual(
    rows()[1].hits.map((h) => h.type),
    ['fua', 'dot', 'dot'],
  )
  assert.deepEqual(state.custom[1307].arcana, [8, 1, 1])
  use(0, 'skill')
  assert.deepEqual(state.custom[1307].arcana, [10, 2, 2])
})

test('Arcana counts once for Prisoner, grants four Prophet stacks and can activate Revelation via ATK', () => {
  const { ctx, stats, use } = setup([1307, 1005], {
    stats: [{ atk: 2250 }],
    enemy: { count: 5 },
    cones: [
      { id: '23022', level: 80, superimposition: 1 },
      { id: '23006', level: 80, superimposition: 1 },
    ],
    relics: [{ set4: '116', set2: '322' }],
  })
  const swan = stats(0)
  close(swan.atk, 2250 + ctx.members[0].panel._base.atk * 0.2)
  close(swan.bag.defIgnore, 0.06, 1e-6)
  close(swan.bag.defIgnore_dot, 0.288, 1e-6)
  close(swan.bag.dmgBonus_dot, 0.12, 1e-6)
  use(1, 'ult')
  close(stats(0).bag.defIgnore, 0.18, 1e-6)
})

test('Four-member E0 opening against a slower neutral target agrees with an independent hand calculation', () => {
  const { config } = setup([1005, 1307, 1106, 1217], {
    enemy: { spd: 90 },
    battle: { startEnergyPct: 0.5 },
  })
  for (const [i, member] of config.team.entries()) {
    member.statOverrides = {}
    member.policy = { mode: i ? 'basicOnly' : 'skillFirst', ultMode: 'asap' }
  }
  const run = simulate(config)
  assert.deepEqual(
    run.timeline.map((r) => [r.av, r.charId, r.action, r.sp, r.energy]),
    [
      [95.24, '1106', 'A', 4, 85],
      [95.24, '1005', 'F', 4, 70],
      // Novaflare Huohuo starts at 70 + 30. The two turns give two procs each, then Basic gives 20.
      [97.09, '1217', 'A', 5, 124],
      [97.09, '1005', 'F', 5, 80],
      [98.04, '1307', 'A', 5, 80],
      [100, '1005', 'E', 4, 110],
      [111.11, '1005', 'DoT', 4, 110],
      [111.11, '1307', 'DoT', 4, 80],
      [111.11, null, 'enemy', 4, 0],
    ],
  )
  // Pela's +10% EHR plus Swan's native 10% gives the whole team 12% DMG.
  const kafka = 679.14 * 1.28 * 1.12
  const swan = 659.736 * 1.28 * 1.264
  const pela = 546.84 * 1.18 * (1 + 0.224 + 0.2 + 0.12)
  const huohuo = 1358.28 * 1.28 * 0.5 * 1.12
  const direct = (pela + huohuo + swan + kafka * (2 * 1.4 + 1.6)) * 1.025 * shred
  const shock = kafka * 2.9 * (0.8 + 0.8 + 0.75 + 1) * shred
  // 1 initial Arcana, +1 per Shock, +1 per detonation, +5 from Swan's basic.
  const wind =
    swan *
    ((2.4 + 2 * 0.12) * 0.8 + (2.4 + 4 * 0.12) * 0.8 + (2.4 + 11 * 0.12) * 0.75 + 2.4 + 13 * 0.12) *
    arcana
  close(run.byType.dot, shock + wind)
  close(run.total, direct + shock + wind)
  assert.deepEqual(simulate(config).timeline, run.timeline)
})

test('Black Swan enhancement technique stacks cumulatively with exactly one opening attack', () => {
  const { state, rows } = setup([1005, 1307], { rules: { techniques: true }, enemy: { count: 3 } })
  assert.deepEqual(
    rows().map((r) => [r.action, r.charId, r.sp]),
    [['T', '1005', 3]],
  )
  assert.equal(state.enemy.dots.length, 3)
  const p2 = 0.75,
    p3 = p2 * 0.375,
    p4 = p3 * 0.1875,
    p5 = p4 * 0.09375
  // The remaining tail is less than 0.00025 at 0% EHR and zero Effect RES.
  for (const n of state.custom[1307].arcana) close(n, 1 + 1 + p2 + p3 + p4 + p5, 0.00025)
})

test('Five simultaneous Shocks count as one on the primary target for both Prisoner and Prophet', () => {
  const { stats, use } = setup([1005], {
    cones: [{ id: '23022', level: 80, superimposition: 1 }],
    relics: [{ set4: '116', set2: '322' }],
    stats: [{ atk: 3600 }],
    enemy: { count: 5 },
  })
  close(stats(0).bag.defIgnore_dot ?? 0, 0, 1e-6)
  use(0, 'ult')
  close(stats(0).bag.defIgnore, 0.06, 1e-6)
  close(stats(0).bag.defIgnore_dot, 0.072, 1e-6)
  close(stats(0).bag.dmgBonus_dot, 0.24, 1e-6)
})

test('E4 Kafka gains energy for both her Shock and her own Erode, not allied Arcana', () => {
  const { state, use, tick } = setup([1005, 1307], {
    cones: [{ id: '23006', level: 80, superimposition: 1 }],
    ranks: [4],
    enemy: { spd: 140 },
  })
  use(0, 'ult')
  assert.equal(state.units[0].energy, 5 + 2 + 2)
  tick()
  assert.equal(state.units[0].energy, 5 + 4 + 4)
})
