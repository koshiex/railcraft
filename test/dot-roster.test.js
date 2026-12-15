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

test('Hysilens starts the Zone, refunds SP on each deployment, and her Skill applies vulnerability before damage', () => {
  const { st, cast } = fight([1410])
  assert.equal(st.sp, 4)
  const hit = cast(0, 'skill')
  close(hit.damage, (1400 * 0.9 * 1.2) / 1.75)
  assert.equal(st.sp, 3)
  assert.equal(st.enemy.dots.length, 1)
  assert.equal(st.enemy.dots[0].remaining, 2)
  cast(0, 'ult')
  assert.equal(st.sp, 4)
  assert.equal(st.units[0].energy, 5)
})

test('Hysilens applies four different DoTs from allied attacks. Zone cannot recursively trigger itself', () => {
  const { st, cast, tick } = fight([1410, 1304], { enemy: { spd: 120 } })
  for (let i = 0; i < 4; i++) cast(1, 'basic')
  assert.equal(new Set(st.enemy.dots.map((d) => d.hit.element)).size, 4)
  tick()
  close(st.byType.dot, (4 * (250 + 800) * 0.9) / 1.75)
  assert.ok(st.enemy.dots.every((d) => d.remaining === 1))
})

test('Hysilens Ultimate detonates once at 150% with a separate 80% Zone hit per DoT', () => {
  const { st, cast } = fight([1410])
  cast(0, 'basic')
  const ult = cast(0, 'ult')
  close(st.byType.dot, (2 * (250 * 1.5 + 800) * 0.9) / 1.75)
  close(ult.damage, (2000 * 0.9) / 1.75 + st.byType.dot, 0.15)
  assert.ok(st.enemy.dots.every((d) => d.remaining === 2))
})

test('Hysilens Trace uses whole EHR steps, E1 multiplies all DoTs, E2 shares the Trace', () => {
  const { cast, st, stats, tick } = fight([1410, 1304], {
    ranks: [2],
    stats: [{ effectHitRate: 0.87 }],
    enemy: { spd: 120 },
  })
  close(stats(1).bag.dmgBonus, 0.3, 1e-8)
  cast(1, 'basic')
  assert.equal(st.enemy.dots.length, 2)
  tick()
  close(st.byType.dot, ((2 * (250 + 800) * 0.9) / 1.75) * 1.16 * 1.3)
})

test('Serval shocks all three Skill targets, triggers additional damage, then extends existing shocks by two', () => {
  const { st, cast, tick } = fight([1103], { enemy: { count: 5, spd: 160 } })
  assert.equal(st.units[0].energy, 15)
  const skill = cast(0, 'skill')
  close(skill.damage, (1400 + 600 * 2 + 720 * 3) * factor)
  assert.equal(st.enemy.dots.length, 3)
  const ult = cast(0, 'ult')
  close(ult.damage, (1800 * 5 + 720 * 3) * factor)
  assert.ok(st.enemy.dots.every((d) => d.remaining === 4))
  tick()
  close(st.byType.dot, 1040 * 3 * factor)
})

test('Serval E4 applies then extends Shock, E2 restores 4 energy per target, no duplicate Skill DoTs', () => {
  const { st, cast } = fight([1103], { ranks: [4], enemy: { count: 3 } })
  cast(0, 'ult')
  assert.equal(st.units[0].energy, 5 + 3 * 4)
  assert.equal(st.enemy.dots.length, 3)
  assert.ok(st.enemy.dots.every((d) => d.remaining === 4))
  cast(0, 'skill')
  assert.equal(st.enemy.dots.length, 3)
})

test('Sampo applies three Wind Shear stacks from Basic and five from Skill, 4-turn duration, per-bounce energy', () => {
  const { st, cast, tick } = fight([1108], { enemy: { spd: 140 } })
  cast(0, 'basic')
  assert.equal(st.enemy.dots[0].stacks, 3)
  const skill = cast(0, 'skill')
  close(skill.damage, 5 * 560 * factor)
  assert.equal(st.enemy.dots[0].stacks, 5)
  assert.equal(st.enemy.dots[0].remaining, 4)
  assert.equal(st.units[0].energy, 50)
  cast(0, 'ult')
  assert.equal(st.units[0].energy, 15)
  tick()
  close(st.byType.dot, 5 * 520 * 1.3 * factor)
})

test('Sampo focuses the first toughness hit and scatters the remaining four over the enemy team', () => {
  const { st, cast } = fight([1108], {
    enemy: { count: 3, weak: ['Wind'], allowBreak: true, toughness: 1000 },
  })
  const skill = cast(0, 'skill')
  close(skill.toughnessReduced, 30 + 4 * 15)
  close(st.enemy.toughness, 1000 - 30 - (4 * 15) / 3)
})

test('Sampo E1 adds a sixth hit, E4 triggers on every hit against fully stacked Wind Shear', () => {
  const { st, cast } = fight([1108], { ranks: [4] })
  cast(0, 'skill')
  const before = st.byType.dot
  cast(0, 'skill')
  close(st.byType.dot - before, 5 * 520 * 6 * 0.08 * factor)
  assert.equal(st.units[0].energy, 72)
})

test('Hook needs Burn before the first Talent proc. Ultimate advances 20% and enhances only the next skill', () => {
  const { st, cast, tick, act, rows } = fight([1109], {
    enemy: { count: 3 },
    policy: [{ mode: 'skillFirst' }],
  })
  close(cast(0, 'skill').damage, 2400 * factor)
  close(cast(0, 'ult').damage, 5000 * factor)
  assert.equal(st.units[0].energy, 15)
  close(st.units[0].nextAv, 80)
  tick()
  assert.equal(st.pending.options[0].action.code, 'E+')
  act()
  close(rows().at(-1).damage, (2800 + 1600 + 1000) * factor)
  assert.equal(st.units[0].energy, 50)
  tick()
  assert.equal(st.pending.options[0].action.code, 'E')
  assert.equal(st.enemy.dots.length, 1)
})

test('Luka uses enemy HP, limits Bleed by ATK, and his enhanced Basic detonates but does not consume it', () => {
  for (const [maxHp, bleed] of [
    [5000, 1200],
    [100000, 3380],
  ]) {
    const { st, cast, tick, act, rows } = fight([1111], { enemy: { maxHp, spd: 140 } })
    assert.equal(st.custom[1111].will, 1)
    const before = st.units[0].energy
    cast(0, 'skill')
    assert.equal(st.custom[1111].will, 2)
    assert.equal(st.units[0].energy - before, 33)
    tick()
    close(st.byType.dot, bleed * factor)
    act()
    const hit = rows().find((r) => r.action === 'A+')
    assert.ok(hit)
    close(hit.damage, (200 * 4.5 + 800 + 0.85 * bleed) * factor)
    assert.equal(st.enemy.dots[0].remaining, 2)
    assert.equal(st.custom[1111].will, 0)
    assert.equal(st.sp, 3)
  }
})

test('Luka caps at four Fighting Will, E2 generates a second stack on Physical weakness', () => {
  const { st, cast } = fight([1111], { ranks: [2], enemy: { weak: ['Physical'] } })
  cast(0, 'skill')
  assert.equal(st.custom[1111].will, 3)
  cast(0, 'ult')
  assert.equal(st.custom[1111].will, 4)
})

test('Guinaifen advances by 25%, applies a Burn on Basic and detonates Burn only with Ultimate', () => {
  const { st, cast } = fight([1210, 1103])
  close(st.units[0].nextAv, 75)
  cast(1, 'skill')
  assert.equal(st.enemy.dots.length, 1)
  cast(0, 'basic')
  assert.equal(st.enemy.dots.length, 2)
  const ult = cast(0, 'ult')
  close(ult.damage, (1200 + 2182.08 * 0.92) * 1.2 * factor)
  close(st.byType.dot, 2182.08 * 0.92 * 1.2 * factor)
  assert.equal(st.enemy.debuffs.find((b) => b.key === 'gui:kiss').stacks, 1)
})

test('Guinaifen Firekiss counts burns from other owners and E4 energy only from her own', () => {
  const { st, cast, tick, rows } = fight([1210, 1109], { ranks: [4], enemy: { spd: 160 } })
  cast(1, 'skill')
  cast(0, 'basic')
  tick()
  assert.equal(st.units[0].energy, 22)
  assert.equal(rows().find((e) => e.charId === '1210' && e.action === 'DoT').energy, 22)
  assert.equal(st.enemy.debuffs.find((b) => b.key === 'gui:kiss').stacks, 2)
})

test('Kafka respects the enemy HP cap during a Bleed detonation and preserves Luka as its source', () => {
  const { st, cast } = fight([1111, 1005], { enemy: { maxHp: 5000 } })
  st.custom[1005].charges = 0
  cast(0, 'skill')
  const before = st.units[0].dmg
  const e = cast(1, 'skill')
  close(st.units[0].dmg - before, 5000 * 0.24 * 0.75 * factor)
  close(e.damage, (1600 + 5000 * 0.24 * 0.75) * factor)
  assert.equal(st.enemy.dots[0].remaining, 3)
})

test('Serval extends all Kafka Shock sources on each enemy but triggers just once per target', () => {
  const { st, cast } = fight([1103, 1005], { enemy: { count: 3 }, cones: [null, 23006] })
  cast(1, 'ult')
  // Isolate the duration extension before a follow-up can refresh Shock.
  st.custom[1005].charges = 0
  assert.equal(st.enemy.dots.length, 6)
  const q = cast(0, 'ult')
  assert.deepEqual(st.enemy.dots.map((d) => d.remaining).sort(), [3, 3, 3, 4, 4, 4])
  close(q.damage, (1800 + 720) * 3 * factor)
})

test('Guinaifen detonates current Arcana as Burn without halving it, and gains Firekiss', () => {
  const { st, cast } = fight([1210, 1307])
  const before = st.custom[1307].arcana[0]
  cast(0, 'ult')
  assert.equal(st.custom[1307].arcana[0], before + 1)
  assert.ok(st.units[1].dmg > 0)
  assert.equal(st.enemy.debuffs.find((b) => b.key === 'gui:kiss').stacks, 1)
})

test('Hysilens extra hits are capped independently per enemy per attack and each new tick window', () => {
  const { st, cast, api } = fight([1410], { enemy: { count: 2 } })
  function trigger(target) {
    return api(0).deal({ mult: 1, dmgType: 'dot', position: target })
  }
  for (let j = 0; j < 10; j++) trigger(0)
  for (let j = 0; j < 3; j++) trigger(1)
  close(st.byType.dot, ((13 + 11 * 0.8) * 1000 * 0.9) / 1.75)
  cast(0, 'skill')
  assert.deepEqual(st.custom[1410].triggers, {})
  trigger(0)
  assert.equal(st.custom[1410].triggers[0], 1)
})

test('Hysilens + Black Swan + Kafka + Guinaifen produce stable DoT totals in a multi-enemy search', () => {
  const { config } = fight([1410, 1307, 1005, 1210], {
    enemy: { count: 3, spd: 140, maxHp: 100000 },
    battle: { cycles: 3, startEnergyPct: 0.5 },
    options: { techniques: true, beamWidth: 4 },
    cones: [23047, 23022, 23006, 21008],
  })
  for (const member of config.team) member.policy = { mode: 'auto', ultMode: 'asap' }
  const run = simulate(config)
  assert.ok(run.byType.dot > run.total / 2)
  assert.deepEqual(run.timeline, simulate(config).timeline)
  for (const [i, entry] of run.timeline.entries()) {
    assert.ok(entry.av >= (run.timeline[i - 1]?.av || 0) && entry.av <= run.totalAV)
    assert.ok(entry.sp >= 0 && entry.sp <= 5)
    assert.ok(Number.isFinite(entry.damage) && entry.damage >= 0)
  }
})

test('Hook light cone needs three distinct actions and repeated Skills cannot farm a second stack', () => {
  const { cast, stats } = fight([1109], { cones: [21005] })
  const base = stats(0).atk
  cast(0, 'skill')
  const step = stats(0).atk - base
  assert.ok(step > 0)
  cast(0, 'skill')
  close(stats(0).atk, base + step)
  cast(0, 'ult')
  cast(0, 'enhancedSkill')
  close(stats(0).atk, base + step * 2)
  cast(0, 'basic')
  close(stats(0).atk, base + step * 3)
})
