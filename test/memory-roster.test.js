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
  ultReady,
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
      res: { Thunder: 0, Ice: 0, Wind: 0, Quantum: 0, Imaginary: 0 },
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
      { basic: 'A', enhancedBasic: 'A+', skill: 'E', ult: 'Q' }[slot],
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

test('Aglaea starts with half energy. Skill summons Garmentmaker and advances both units once', () => {
  const { st, cast, tick, act, rows } = fight([1402])
  assert.equal(st.units[0].energy, 175)
  cast(0, 'skill')
  assert.equal(st.units[0].energy, 195)
  assert.equal(st.units[0].nextAv, 0)
  assert.equal(st.sp, 2)
  act()
  tick()
  assert.deepEqual(
    rows()
      .slice(0, 3)
      .map((r) => [r.av, r.action]),
    [
      [0, 'E'],
      [0, 'A'],
      [0, 'M'],
    ],
  )
  close(rows()[1].damage, (1000 + 300) * factor)
  close(rows()[2].damage, 1100 * factor)
  assert.equal(st.units[0].energy, 225)
  assert.equal(st.custom[1402].stacks, 1)
  assert.equal(st.sp, 3)
})

test('Supreme Stance produces a two-owner enhanced basic, shares flat speed conversion and expires at 100 AV', () => {
  const { st, cast, stats, act, rows, tick } = fight([1402])
  cast(0, 'ult')
  const atk = 1000 + 7.2 * 100 + 3.6 * 35
  close(stats(0).atk, atk)
  act()
  const entry = rows().find((r) => r.action === 'A+')
  assert.ok(entry)
  close(entry.damage, atk * (2 + 2 + 0.3) * factor)
  assert.equal(st.units[0].energy, 25)
  assert.equal(st.sp, 3)
  close(stats(0).spd, 100 + 102 * 0.15)
  while (st.av < 100 && !st.done) {
    tick()
    if (st.av < 100) act()
  }
  assert.equal(st.custom[1402].sprite, null)
  close(stats(0).atk, 1000)
  cast(0, 'skill')
  assert.equal(st.custom[1402].stacks, 1)
})

test('Aglaea technique grants 30 above the 50% floor. Signature changes base SPD and stacks only after hits', () => {
  const { ctx, st, stats } = fight([1402], { options: { techniques: true }, cones: [23036] })
  close(ctx.members[0].panel._base.spd, 114)
  assert.equal(st.units[0].energy, 205)
  close(stats(0).critDmg, 0.59, 1e-6)
  close(stats(0).bag.dmgBonus_basic ?? 0, 0)
})

test('Evey starts on the field at 160 SPD, charges from its own HP loss and acts at 0 AV', () => {
  const { st, rows, tick } = fight([1413])
  assert.equal(st.units[0].energy, 70)
  assert.equal(st.custom[1413].memoria, 1)
  tick()
  const first = rows().find((r) => r.action === 'M')
  assert.equal(first.av, 0)
  close(first.damage, 5000 * 0.6 * 1.5 * (1 + 0.35 * 1.25) * factor)
  close(st.custom[1413].sprite.hpRatio, 0.95 ** 2, 1e-8)
  assert.equal(st.custom[1413].memoria, 9)
  assert.equal(st.units[0].energy, 120)
})

test('Evernight skill costs HP, not SP. Distinct self-drains count and Evey explodes on 16+', () => {
  const { cast, st, tick, rows, act } = fight([1413, 8007], { stats: [{}, { spd: 140 }] })
  act()
  assert.equal(st.custom[1413].memoria, 5)
  cast(0, 'skill')
  assert.equal(st.custom[1413].memoria, 12)
  close(st.custom[1413].hpRatio, 0.9 * 0.95, 1e-8)
  assert.equal(st.sp, 4)
  cast(0, 'skill')
  tick()
  assert.equal(st.custom[1413].sprite, null)
  assert.equal(st.sp, 5)
  assert.equal(rows().filter((r) => r.action === 'M').length, 2)
  assert.equal(st.units[0].energy, 95 + 35 * 2 + 15)
})

test('Evernight Ultimate scales with Evey HP and receives memosprite effects, then starts Darkest Riddle', () => {
  const { st, cast } = fight([1413, 1409], { ranks: [1] })
  const ult = cast(0, 'ult')
  close(ult.damage, 5000 * 2 * 1.5 * (1 + 0.35 * 1.25) * 1.5 * factor)
  assert.equal(st.custom[1413].riddle, 2)
  assert.equal(st.enemy.debuffs.find((e) => e.stat === 'vuln').value, 0.3)
  assert.equal(st.units[0].energy, 10)
})

test('Cyrene opens with 0/2/3/6 points and gains Future once per allied character, always for allied spirits', () => {
  for (const [n, expected] of [0, 2, 3, 6].entries()) {
    const { st } = fight([1415, ...[1403, 1409, 8007].slice(0, n)], { battle: { startEnergyPct: 1 } })
    assert.equal(st.units[0].energy, expected)
  }
  const { st, cast } = fight([1415, 1409])
  cast(1, 'skill')
  cast(1, 'basic')
  assert.equal(st.units[0].energy, 3)
  cast(0, 'skill')
  cast(1, 'ult')
  assert.equal(st.units[0].energy, 8)
  cast(1, 'basic')
  assert.equal(st.units[0].energy, 9)
})

test('Cyrene Skill is a non-attack Zone. True DMG is 24% of the underlying hit and cannot recursively amplify itself', () => {
  const { st, cast, stats } = fight([1415, 1403], { stats: [{ spd: 190 }] })
  const skill = cast(0, 'skill')
  assert.equal(skill.damage, 0)
  assert.equal(st.sp, 2)
  close(stats(0).bag.resPen_Ice, 0.2)
  const hit = cast(0, 'basic')
  close(hit.damage, 5000 * 1.4 * 1.2 * 1.24 * factor)
  close(st.byType.true, 5000 * 1.4 * 1.2 * 0.24 * factor)
  assert.equal(st.units[1].energy, 31.5)
})

test('Cyrene first ultimate needs 24, spends only 12, fills allies, summons Demiurge and permanently changes Basic', () => {
  const { st, ctx, api, cast, tick } = fight([1415, 1407, 1409], {
    policy: [{ ultMode: 'auto' }],
    stats: [{ spd: 150 }],
  })
  api(0).setEnergy(23)
  assert.equal(ultReady(st, ctx, 0), false)
  api(0).setEnergy(24)
  assert.equal(ultReady(st, ctx, 0), true)
  cast(0, 'ult')
  assert.equal(st.units[0].energy, 12)
  assert.equal(ultReady(st, ctx, 0), true)
  assert.equal(st.units[1].energy, 34000)
  assert.equal(st.units[2].energy, 140)
  cast(0, 'ult')
  assert.equal(st.units[0].energy, 0)
  // First summon and two activations give three Story. Two Odes
  // are followed by the automatic attack, even at E0.
  assert.equal(st.units[0].counts.M, 3)
  close(st.byType.memo, (10000 + 1397.088 * 0.24) * 0.6 * 1.2 * 1.25 * factor)
  tick()
  assert.equal(st.pending.options[0].action.code, 'A+')
})

// https://www.hoyolab.com/article/42157120 — the two first ultimates
// provide 5 × 3% charge via E4, separately from the team's energy top-up.
// https://hsr.keqingmains.com/cyrene/ — Trailblazer (Remembrance).
test('E4 Mem counts Cyrene Q + Ode twice, the automatic Minuet, and only actual normal Energy restored', () => {
  const { act, api, cast, st, rows } = fight([1415, 8007, 1407, 1409], {
    ranks: [0, 4, 0, 0],
    stats: [
      { hp: 4500, spd: 184 },
      { hp: 6000, spd: 134 },
      { hp: 8000, spd: 94 },
      { hp: 6500, spd: 201 },
    ],
    policy: [
      { mode: 'skillFirst' },
      { mode: 'sequence', sequence: 'EAA' },
      { mode: 'skillFirst', ultMode: 'asap' },
      { mode: 'skillFirst', ultMode: 'asap' },
    ],
    battle: { startEnergyPct: 0.5 },
    enemy: { count: 3 },
  })
  for (let i = 0; i < 10; i++) act()
  assert.deepEqual(
    st.units.map((u) => u.energy),
    [25, 160, 0, 70],
  )
  const mem = api(1).custom
  const start = mem.charge
  cast(0, 'ult')
  assert.equal(mem.charge - start, 2 * 3 + 70 / 10)
  cast(0, 'ult')
  assert.deepEqual(
    rows()
      .slice(-5)
      .map((r) => r.action),
    ['Q', 'M', 'Q', 'M', 'M'],
  )
  assert.equal(mem.charge - start, 5 * 3 + 70 / 10)
})

// https://www.taptap.cn/moment/735037375855462514 — Ode to Sky.
test('Hyacine receives 24 flat Energy only when targeted by the Ode, even with regeneration bonuses', () => {
  const { api, st, cast } = fight([1415, 1407, 1409], { stats: [{}, {}, { energyRegen: 0.2 }] })
  api(0).setEnergy(24)
  cast(0, 'ult') // First Ode targets Castorice, passively grants Ode to Sky to Hyacine.
  assert.equal(api(2).custom.sky, 2)
  cast(2, 'ult')
  assert.equal(api(2).custom.sky, 1)
  const before = st.units[2].energy
  cast(0, 'ult') // Hyacine is targeted, then the Minuet refreshes only her stacks.
  assert.equal(api(2).custom.sky, 2)
  close(st.units[2].energy - before, 24)
})

test('Summeretto gives 20 extra Energy for the first bird only. Vulnerability rises at 1, 2 and 3 members', () => {
  const { st, cast, stats } = fight([1512, 1403])
  const vuln = () => st.enemy.debuffs.find((e) => e.stat === 'vuln')?.value
  cast(0, 'skill')
  close(vuln(), 0.08, 1e-6)
  assert.equal(st.units[0].energy, 50)
  for (let i = 0; i < 6; i++) cast(1, 'basic')
  close(vuln(), 0.12, 1e-6)
  assert.equal(st.units[0].energy, 50)
  for (let i = 0; i < 6; i++) cast(1, 'basic')
  close(vuln(), 0.16, 1e-6)
  assert.equal(st.custom[1512].vibes, 12)
  close(stats(1).bag.defIgnore, 0.21, 1e-6)
  assert.ok(st.units[0].nextAv > 9999)
})

test('Summeretto skill at Fever uses Songbird HP, distinct 180 SPD attack and 140 SPD countdown', () => {
  const { st, cast, tick, rows } = fight([1512], { options: { techniques: true } })
  cast(0, 'skill')
  cast(0, 'skill')
  const vibes = st.custom[1512].vibes
  assert.equal(vibes, 12)
  tick()
  const bird = rows().find((r) => r.action === 'M')
  close(bird.av, 10000 / 180)
  const dmg = 7000 * 1.5 * (1 + 0.3 + 0.6 + 12 * 0.02) * (1 + 0.5 * 0.5) * 1.16
  close(bird.damage, (dmg * 0.9) / (2 - 0.21))
})

test('Summeretto Guest gets a fixed 20% Energy boost and cannot advance another ally', () => {
  const { st, cast, api } = fight([1512, 8007, 1409], {
    stats: [{}, { energyRegen: 0.5 }],
    policy: [{ buffTarget: '8007' }],
  })
  cast(0, 'ult')
  assert.equal(st.units[1].energy, 32)
  assert.equal(st.units[1].nextAv, 0)
  api(1).advance(1, 2)
  assert.equal(st.units[2].nextAv, 100)
  cast(1, 'basic')
  assert.equal(st.custom[1512].vibes, 3)
})

test('Cyrene plus Mem support stack additively in either order even on the same attack', () => {
  for (const ids of [
    [1415, 8007, 1304],
    [8007, 1415, 1304],
  ]) {
    const { cast } = fight(ids, { policy: ids.map(() => ({ buffTarget: '1304' })) })
    cast(ids.indexOf(1415), 'skill')
    cast(ids.indexOf(8007), 'ult')
    const hit = cast(2, 'basic')
    assert.equal(hit.hits.filter((h) => h.type === 'true').length, 2)
    close(hit.damage, hit.hits[0].dmg * (1 + 0.24 + 0.3), 0.11)
  }
})

test('Castorice Ode carries overflow into the next explosion and consumes it once', () => {
  const { api, cast, st } = fight([1415, 1407])
  api(0).setEnergy(24)
  cast(0, 'ult')
  assert.equal(st.units[1].energy, 34000)
  cast(1, 'skill')
  const overflow = (20000 + 1397.088 * 0.24) * 0.3
  close(st.custom[1407].overflow, overflow)
  cast(1, 'ult')
  close(st.custom[1407].sprite.extra, (overflow / 34000) * 100 * (0.0024 + 0.0048), 1e-6)
  assert.equal(st.custom[1407].overflow, 0)
})

test('Aglaea Ode caps the Garmentmaker SPD stacks and grants 70 energy on the next attack only', () => {
  const { api, cast, st } = fight([1415, 1402])
  api(0).setEnergy(24)
  cast(0, 'ult')
  assert.equal(st.custom[1402].stacks, 6)
  cast(1, 'ult')
  cast(1, 'enhancedBasic')
  close(st.units[1].energy, 5 + 20 + 70)
  cast(1, 'enhancedBasic')
  close(st.units[1].energy, 5 + 40 + 70)
})

test('Evernight E1 applies separately to the memosprite half of a joint attack', () => {
  const { cast, st } = fight([1402, 1413], { ranks: [0, 1] })
  cast(0, 'ult')
  const attack = cast(0, 'enhancedBasic')
  close(attack.hits[0].factors.final, 1, 1e-8)
  close(attack.hits[2].factors.final, 1.5, 1e-8)
  assert.equal(st.units[0].energy, 25)
})

test('Incoming damage on the entire party triggers a single Ica drain, plus one heal per injured hero', () => {
  const { st, tick, cast } = fight([1407, 1409], {
    enemy: {
      spd: 160,
      incoming: { target: 'all', hpLoss: 0.2, energy: 10 },
    },
  })
  cast(1, 'skill')
  const start = st.units[0].energy
  tick()
  close(st.custom[1409].sprite.hpRatio, 0.96, 1e-8)
  close(st.custom[1407].hpRatio, 0.8 + 220 / 10000, 1e-8)
  close(st.units[0].energy - start, 2 * 2000 + 200 + 2 * 220)
  assert.equal(st.units[1].energy, 85)
})

test('Summeretto receives Groove from healing and spends only one per turn. Signature refunds one SP on Ultimate', () => {
  const { st, cast, stats, tick } = fight([1512, 1409], { cones: [23063] })
  close(stats(1).spd, 122)
  cast(1, 'skill')
  assert.equal(st.custom[1512].groove, 12)
  cast(0, 'ult')
  assert.equal(st.sp, 3)
  cast(1, 'basic')
  assert.equal(st.custom[1512].groove, 12)
  assert.equal(st.units[0].energy, 5)
  tick()
  cast(1, 'basic')
  cast(1, 'basic')
  assert.equal(st.custom[1512].groove, 11)
  assert.equal(st.units[0].energy, 8)
})

test('Three memory carries and Cyrene give reproducible auto-search branches and bounded resources', () => {
  const { config } = fight([1407, 1413, 1415, 1409], {
    options: { techniques: true, beamWidth: 4 },
    battle: { startEnergyPct: 0.5, cycles: 4 },
    enemy: { count: 3, spd: 120, incoming: { target: 'all', hpLoss: 0.1, energy: 10 } },
  })
  for (const m of config.team) m.policy = { mode: 'auto', ultMode: 'asap' }
  const r = simulate(config)
  assert.ok(r.total > 0 && Number.isFinite(r.total))
  assert.deepEqual(r.timeline, simulate(config).timeline)
  for (const id of ['1407', '1413', '1415', '1409']) {
    assert.ok(r.timeline.some((e) => e.charId === id && e.action === 'M'))
  }
  const max = { 1407: 34000, 1413: 240, 1415: 27, 1409: 140 }
  for (const [i, e] of r.timeline.entries()) {
    assert.ok(e.av >= (r.timeline[i - 1]?.av ?? 0) && e.av <= r.totalAV)
    assert.ok(e.sp >= 0 && e.sp <= 5)
    if (e.charId) assert.ok(e.energy >= 0 && e.energy <= max[e.charId])
  }
})
