import { test } from 'node:test'
import assert from 'node:assert/strict'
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
} from '../vendor/engine2/sim.js'

const factor = 0.9 / 2
const close = (actual, expected, eps = 0.055) =>
  assert.ok(Math.abs(actual - expected) <= eps, actual + ' vs ' + expected)

function fight(ids, opts = {}) {
  const config = {
    team: ids.map((id, i) => ({
      charId: String(id),
      level: 80,
      eidolon: opts.ranks?.[i] ?? 0,
      relics: null,
      lightcone: opts.cones?.[i] ? { id: String(opts.cones[i]), superimposition: 1 } : null,
      statOverrides: {
        hp: 10000,
        atk: 1000,
        spd: 100,
        energyRegen: 0,
        effectHitRate: 0,
        critRate: 0,
        critDmg: 0.5,
        outgoingHeal: 0,
        elementDmg: 0,
        ...opts.stats?.[i],
      },
      policy: { mode: 'basicOnly', ultMode: 'off', ...opts.policy?.[i] },
    })),
    enemy: {
      count: 1,
      level: 80,
      spd: 30,
      weak: [],
      allowBreak: false,
      res: { Physical: 0, Fire: 0, Thunder: 0, Ice: 0, Wind: 0, Quantum: 0, Imaginary: 0 },
      ...opts.enemy,
    },
    battle: { cycles: 4, startSP: 3, maxSP: 5, startEnergyPct: 0, ...opts.battle },
    options: { techniques: false, ...opts.options },
  }
  const ctx = buildContext(DATA, config, OVERRIDES)
  const st = startBattle(initialState(ctx), ctx)
  const cast = (i, slot) =>
    castSkill(
      st,
      ctx,
      i,
      ctx.members[i].skills[slot],
      { basic: 'A', enhancedBasic: 'A+', enhancedSkill: 'E+', skill: 'E', ult: 'Q' }[slot],
    )
  const api = (i) => hookApi(st, ctx, i)
  const stats = (i) => combatStats(st, ctx, i)
  const tick = () => advance(st, ctx)
  const act = () => {
    if (!st.pending) tick()
    if (st.pending) applyDecision(st, ctx, st.pending.options[0])
  }
  return { config, ctx, st, cast, api, stats, tick, act, rows: () => logToArray(st.log) }
}

test('Cipher records health damage from the Patron and other targets at distinct rates, then cashes out once', () => {
  const { api, cast, st } = fight([1406], { enemy: { count: 3 } })
  const source = api(0)
  const normal = source.deal({ mult: 1, target: 'aoe', dmgType: 'basic' })
  close(normal, 3000 * factor * 1.4)
  source.deal({ mult: 1, scaling: 'true', ref: 6000, dmgType: 'true' })
  const tally = (normal / 3) * (0.12 + 0.08 * 2)
  close(source.custom.tally, tally)
  const ult = cast(0, 'ult')
  close(ult.damage, 2400 * factor * 1.4 + tally, 0.11)
  const trueHits = ult.hits.filter((h) => h.type === 'true')
  close(trueHits[0].dmg, 0.25 * tally)
  close(
    trueHits.slice(1).reduce((sum, h) => sum + h.dmg, 0),
    0.75 * tally,
    0.11,
  )
  close(source.custom.tally, 0)
  close(st.byType.true, 6000 + tally)
})

test('Cipher Skill is a two-scaling blast. The damage tally and CRIT Rate switch at 140 and 170 SPD', () => {
  for (const [spd, boost] of [
    [139, 1],
    [140, 1.5],
    [169, 1.5],
    [170, 2],
  ]) {
    const { api, stats, cast, st } = fight([1406], { stats: [{ spd }], enemy: { count: 3 } })
    const cr = (boost - 1) / 2
    close(stats(0).critRate, cr, 1e-8)
    const hit = cast(0, 'skill')
    const per = (1000 + 640.332 * 0.3) * (1 + 0.5 * cr) * factor * 1.4
    close(hit.damage, per * 4)
    close(api(0).custom.tally, per * 2 * boost * (0.12 + 0.08))
    assert.equal(st.sp, 2)
    assert.equal(st.units[0].energy, 30)
  }
})

test('Cipher assists once between the starts of her own turns, and does not react to herself', () => {
  const { cast, st, act, rows } = fight([1406, 1304])
  cast(0, 'basic')
  cast(1, 'basic')
  cast(1, 'basic')
  assert.equal(st.units[0].energy, 25)
  const assists = () => rows().filter((e) => e.action === 'F')
  assert.equal(assists().length, 1)
  close(assists()[0].damage, 1500 * factor * 1.4)
  act()
  cast(1, 'basic')
  assert.equal(assists().length, 2)
})

test('Cipher triples the technique tally, and applies signature debuffs only after the attack', () => {
  const { api, rows } = fight([1406], {
    cones: [23043],
    stats: [{ spd: 170 }],
    options: { techniques: true },
  })
  close(rows()[0].damage, 1000 * 1.25 * 1.4 * factor)
  close(api(0).custom.tally, rows()[0].damage * 0.12 * 2 * 3)
  const pen = api(0)
    .enemy()
    .debuffs.filter((e) => e.stat === 'defShred')
  assert.deepEqual(
    pen.map((e) => e.value),
    [0.16, 0.08],
  )
  assert.ok(pen.every((e) => e.remaining === 2))
})

test('Dr Ratio rolls before his Skill debuff and awards expected damage and energy', () => {
  const { api, cast, st, rows, stats } = fight([1305])
  const e = cast(0, 'skill')
  close(e.damage, 1500 * factor)
  close(rows()[1].damage, 2700 * factor * 0.4)
  close(st.units[0].energy, 32)
  assert.equal(api(0).enemy().debuffs.length, 1)
  cast(0, 'skill')
  close(stats(0).critRate, 0.025, 1e-9)
  close(stats(0).critDmg, 0.55, 1e-9)
  close(rows().at(-1).damage, 2700 * factor * 0.6 * (1 + 0.025 * 0.55))
  close(st.units[0].energy, 65)
})

test('Ratio Summation adds one stack per existing debuff and A6 dynamically caps at five debuffs', () => {
  const { api, cast, st, rows, stats } = fight([1305])
  const debuff = (n) => api(0).addDebuff({ key: 'x' + n, stat: 'test', value: 1 })
  for (let n = 0; n < 3; n++) debuff(n)
  const attack = cast(0, 'skill')
  close(attack.damage, 1500 * factor * 1.3 * (1 + 0.075 * 0.65))
  close(rows()[1].damage, 2700 * factor * 1.4 * (1 + 0.075 * 0.65))
  assert.equal(st.units[0].energy, 35)
  debuff(4)
  debuff(5)
  cast(0, 'skill')
  close(stats(0).critRate, 0.15, 1e-9)
  close(rows().at(-1).damage, 2700 * factor * 1.5 * (1 + 0.15 * 0.8))
})

test('Wiseman’s Folly is not a debuff and only other allies can consume its two triggers', () => {
  const { cast, rows, st } = fight([1305, 1304])
  cast(0, 'ult')
  cast(0, 'basic')
  assert.equal(st.enemy.debuffs.length, 0)
  for (let i = 0; i < 3; i++) cast(1, 'basic')
  assert.deepEqual(
    rows().map((r) => r.action),
    ['Q', 'A', 'A', 'F', 'A', 'F', 'A'],
  )
  assert.equal(st.units[0].energy, 35)
})

test('Ratio signature defense ignore is reserved for follow-ups after Ultimate', () => {
  const { api, cast, rows } = fight([1305, 1304], { cones: [23020], options: { techniques: true } })
  close(api(0).enemy().spdCur, 25.5, 1e-9)
  const ult = cast(0, 'ult')
  close(ult.damage, 2400 * factor * 1.36)
  cast(1, 'basic')
  close(rows().at(-1).damage, (2700 * 0.9 * 1.36) / 1.76)
  close(api(0).stats().critDmg, 0.58, 1e-9)
})

test('Hunt March designates Shifu only once and advances immediately upon reaching seven charges', () => {
  const { api, act, cast, stats, st, rows } = fight([1224, 1305], { policy: [{ mode: 'skillFirst' }] })
  close(st.units[0].nextAv, 75)
  act()
  assert.equal(api(0).custom.shifu, 1)
  close(stats(1).spd, 100 + 103 * 0.1)
  const normal = cast(0, 'basic')
  close(normal.damage, 1200 * factor)
  for (let i = 0; i < 6; i++) cast(1, 'basic')
  assert.equal(api(0).custom.charge, 7)
  close(st.units[0].nextAv, 75)
  act()
  assert.equal(rows().at(-1).action, 'A+')
  close(rows().at(-1).damage, 1000 * (3 + 0.6 + 0.36 + 0.216) * factor * 1.8)
  assert.equal(api(0).custom.charge, 0)
  close(stats(1).critDmg, 1.1, 1e-8)
  close(stats(1).breakEffect, 0.36, 1e-8)
  assert.equal(st.units[0].energy, 80)
  assert.equal(st.sp, 5)
  act()
  act()
  assert.equal(rows().filter((e) => e.charId === '1224' && e.action === 'E').length, 1)
})

test('March Ultimate changes the next enhanced basic only and never grants extra SP or energy per hit', () => {
  const { api, cast, st, act, rows } = fight([1224, 1305])
  cast(0, 'skill')
  cast(0, 'ult')
  for (let i = 0; i < 12; i++) cast(1, 'basic')
  assert.equal(api(0).custom.charge, 10)
  api(0).gainSP(-2)
  act()
  close(rows().at(-1).damage, 1000 * (5 + 0.8 + 0.64 + 0.512) * factor * 1.8)
  assert.equal(api(0).custom.charge, 3)
  assert.equal(st.units[0].energy, 35)
  assert.equal(st.sp, 3)
  for (let i = 0; i < 4; i++) cast(1, 'basic')
  act()
  close(rows().at(-1).damage, 1000 * 4.176 * factor * 1.8)
})

test('March inherits Shifu weakness access and doubles base Toughness reduction with support Shifu', () => {
  const { api, cast, st } = fight([1224, 1106], {
    enemy: { weak: ['Ice'], allowBreak: true, toughness: 300 },
  })
  cast(0, 'skill')
  api(0).addBuff({ key: 'x', stat: 'weaknessBreakEfficiency', value: 0.5 })
  close(cast(0, 'basic').damage, 1000 * factor)
  assert.equal(st.enemy.toughness, 210)
  close(cast(0, 'ult').damage, 2400 * factor)
  assert.equal(st.enemy.toughness, 75)
})

test('March E2 reacts once each turn. A non-attacking Shifu Ultimate also grants one charge', () => {
  const { api, cast, act, rows, st } = fight([1224, 1309], { ranks: [2] })
  cast(0, 'skill')
  cast(1, 'basic')
  cast(1, 'basic')
  assert.equal(api(0).custom.charge, 3)
  assert.equal(st.units[0].energy, 35)
  assert.equal(rows().filter((e) => e.action === 'F').length, 1)
  act()
  cast(1, 'ult')
  assert.equal(api(0).custom.charge, 5)
})

test('March technique counts teammates while E4 regenerates energy at turn start', () => {
  const { api, st, tick } = fight([1224, 1304], { ranks: [4], options: { techniques: true } })
  assert.equal(api(0).custom.charge, 1)
  assert.equal(st.units[0].energy, 30)
  tick()
  assert.equal(st.units[0].energy, 35)
})

test('Ashveil refunds one SP against Bait, but still needs a point to initiate the Skill', () => {
  const { api, st, cast, act, rows } = fight([1504], { policy: [{ mode: 'skillFirst' }] })
  close(cast(0, 'skill').damage, (3000 * 0.9) / 1.6)
  assert.equal(st.sp, 3)
  assert.equal(st.units[0].energy, 30)
  assert.equal(api(0).custom.gluttony, 1)
  api(0).gainSP(-3)
  act()
  assert.equal(rows().at(-1).action, 'A')
  assert.equal(st.sp, 1)
})

test('Ashveil grants 40% team CD plus 80% follow-up CD and restores fixed energy without charges', () => {
  const { api, rows, cast, stats, st } = fight([1504, 1304], { stats: [{ energyRegen: 0.2 }] })
  close(stats(1).critDmg, 0.9, 1e-8)
  close(stats(1).bag.critDmg_fua, 0.8, 1e-8)
  for (let i = 0; i < 3; i++) cast(1, 'basic')
  assert.equal(api(0).custom.charge, 0)
  assert.equal(api(0).custom.gluttony, 4)
  assert.equal(st.units[0].energy, 3 * 8 + 2 * 5 * 1.2)
  close(rows()[1].damage, (2000 * 1.8 * 0.9) / 1.6)
  close(rows()[3].damage, (2000 * 2.0 * 0.9) / 1.6)
  assert.equal(rows().length, 5)
})

test('Ashveil Ultimate spends Gluttony in batches of four during a single enhanced follow-up', () => {
  const { api, rows, cast, st } = fight([1504, 1304])
  cast(1, 'basic')
  cast(1, 'basic')
  cast(0, 'skill')
  cast(0, 'skill')
  close(cast(0, 'ult').damage, (4000 * 0.9) / 1.6)
  assert.deepEqual(
    rows()
      .slice(-2)
      .map((t) => t.action),
    ['Q', 'F'],
  )
  const f = rows().at(-1)
  assert.equal(f.hits.length, 3)
  close(f.damage, (2000 * (2.6 + 2.6 + 2.2) * 0.9) / 1.6)
  assert.equal(api(0).custom.charge, 3)
  assert.equal(api(0).custom.gluttony, 2)
  assert.equal(st.units[0].energy, 10)
})

test('Ashveil Technique grants a third charge and the signature grants team vulnerability', () => {
  const { api, rows, stats } = fight([1504], { cones: [23056], options: { techniques: true } })
  assert.equal(api(0).custom.charge, 3)
  close(rows()[0].damage, (stats(0).atk * 1.2 * 0.9) / 1.6)
  assert.ok(stats(0).atk > 1000)
})

test('E0 four-way chain conserves tally, SP, charges and energy without multiplying True damage', () => {
  const { api, rows, st, cast } = fight([1406, 1305, 1224, 1504], {
    policy: [{}, {}, { buffTarget: '1305' }],
  })
  cast(2, 'skill')
  cast(1, 'skill')
  // Ratio starts with three debuffs. His Skill adds a fourth for the chalk.
  const scale = ((1000 * 0.9) / (2 - 0.4)) * 1.4
  const skill = 1.5 * 1.3 * (1 + 0.075 * (0.5 + 0.15 + 0.4))
  const chalk = 2.7 * 1.4 * (1 + 0.075 * (0.5 + 0.15 + 0.4 + 0.8))
  const total = scale * (skill + chalk + 1.5 + 2 * (1.8 + 2))
  close(st.dmg, total, 1e-7)
  close(api(0).custom.tally, total * 0.12, 1e-7)
  assert.deepEqual(
    st.units.map((u) => u.energy),
    [5, 35, 30, 34],
  )
  assert.equal(api(2).custom.charge, 2)
  assert.equal(api(3).custom.gluttony, 4)
  assert.equal(st.sp, 1)
  assert.equal(rows().filter((r) => r.action === 'F').length, 4)
  cast(0, 'ult')
  close(st.dmg, total * 1.12 + scale * 1.6, 1e-7)
  assert.equal(api(0).custom.tally, 0)
})

test('Extended Hunt teams reproduce identical timelines with equipment-free E0 and E6 rotations', () => {
  for (const eidolon of [0, 6]) {
    const { config } = fight([1224, 1504, 1406, 1305], {
      options: { techniques: true },
      ranks: Array(4).fill(eidolon),
      policy: Array.from({ length: 4 }, () => ({ mode: 'skillFirst', ultMode: 'asap' })),
      battle: { cycles: 7, startEnergyPct: 0.5 },
      enemy: { spd: 132 },
    })
    const run = simulate(config)
    assert.deepEqual(run.timeline, simulate(config).timeline)
    assert.ok(run.byType.true > 0 && run.byType.fua > 0 && run.total > 0)
    assert.ok(run.timeline.some((e) => e.action === 'A+'))
    for (const row of run.timeline) {
      assert.ok(row.av >= 0 && row.av <= run.totalAV)
      assert.ok(row.sp >= 0 && row.sp <= 5)
      assert.ok(Number.isFinite(row.damage) && row.damage >= 0)
    }
  }
})

test('Ashveil E1 upgrades vulnerability below the HP threshold only when an enemy maximum HP was provided', () => {
  const { cast } = fight([1504], { ranks: [1], enemy: { maxHp: 1200 } })
  close(cast(0, 'basic').damage, ((1000 * 0.9) / 1.6) * 1.24)
  close(cast(0, 'basic').damage, ((1000 * 0.9) / 1.6) * 1.36)
})
