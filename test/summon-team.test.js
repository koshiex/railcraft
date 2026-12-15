import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DATA, OVERRIDES } from '../vendor/engine2/index.js'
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

// Independent arithmetic. Equal levels, 1000 ATK, unbroken, no innate RES.
// https://www.prydwen.gg/star-rail/characters/jing-yuan/
// https://hsr.keqingmains.com/q/sunday-quickguide/
// https://hsr.keqingmains.com/imbibitor-lunae/
const base = 1000 * 0.5 * 0.9
const close = (actual, expected) =>
  assert.ok(
    Math.abs(actual - expected) < (Math.abs(expected) < 10 ? 1e-7 : 0.055),
    actual + ' vs ' + expected,
  )
function setup(ids, cfg = {}) {
  const team = ids.map((id, i) => ({
    charId: String(id),
    level: 80,
    lightcone: null,
    relics: null,
    eidolon: 0,
    ...cfg.gear?.[i],
    statOverrides: { atk: 1000, spd: 100, critRate: 0, critDmg: 0.5, elementDmg: 0, ...cfg.stats?.[i] },
    policy: { mode: 'skillFirst', ultMode: 'off', ...cfg.policy?.[i] },
  }))
  const ctx = buildContext(
    DATA,
    {
      team,
      battle: { cycles: cfg.cycles ?? 4, startSP: cfg.sp ?? 5, startEnergyPct: cfg.start ?? 0, maxSP: 5 },
      options: { ignoreConditions: true, techniques: false, ...cfg.options },
      enemy: {
        level: 80,
        count: 1,
        weak: [],
        allowBreak: false,
        spd: 20,
        res: { Thunder: 0, Imaginary: 0 },
        ...cfg.enemy,
      },
    },
    OVERRIDES,
  )
  const st = startBattle(initialState(ctx), ctx)
  const cast = (slot, i = 0) => castSkill(st, ctx, i, ctx.members[i].skills[slot], slot)
  const stats = (i = 0) => combatStats(st, ctx, i)
  const logs = () => logToArray(st.log).filter((e) => e.charId)
  function act(code) {
    if (!st.pending) advance(st, ctx)
    assert.ok(st.pending)
    const move = st.pending.options.find((o) => !code || o.action.code === code)
    assert.ok(move, 'Unavailable choice ' + code)
    applyDecision(st, ctx, move)
    return logs().at(-1)
  }
  return { st, ctx, cast, stats, act, logs }
}
const timer = (st) => st.timers.find((t) => t.id === 'jy:lord')

test('Lightning-Lord acts at 60 SPD independent of Jing Yuan, with one attack for three hits', () => {
  const { st, ctx, logs } = setup([1204], {
    stats: [{ spd: 20 }],
    cycles: 2,
    enemy: { allowBreak: true, toughness: 300, weak: ['Thunder'] },
  })
  close(st.units[0].energy, 15)
  advance(st, ctx)
  const [f] = logs()
  assert.equal(st.units[0].rot, 'F')
  assert.equal(f.hits.length, 3)
  close(f.av, 10000 / 60)
  close(f.damage, base * 0.66 * 3)
  close(st.enemy.toughness, 255)
})

test('Skill and Ultimate speed up the remaining Lightning-Lord distance, reset after impact', () => {
  const { st, ctx, cast, act, logs, stats } = setup([1204])
  const skill = act()
  close(skill.damage, base)
  close(stats().critRate, 0.1)
  close(timer(st).nextAv, 150)
  close(timer(st).spd, 80)
  close(cast('ult').damage, 2 * base * 1.05)
  const expected = 100 + 4000 / 110
  close(timer(st).nextAv, expected)
  advance(st, ctx)
  const f = logs().at(-1)
  close(f.av, expected)
  close(f.damage, 8 * 0.66 * base * (1 + 0.1 * (0.5 + 0.25)))
  close(timer(st).nextAv, expected + 10000 / 60)
  close(timer(st).spd, 60)
})

test('Jing Yuan caps at ten hits and uses expected adjacent damage on a random primary', () => {
  for (const eidolon of [0, 1]) {
    const { st, ctx, cast, logs } = setup([1204], {
      gear: [{ eidolon }],
      options: { techniques: true, critMode: 'never' },
      enemy: { count: 3 },
      cycles: 1,
    })
    close(timer(st).spd, 90)
    cast('skill')
    cast('ult')
    close(timer(st).spd, 130)
    advance(st, ctx)
    const f = logs().at(-1)
    close(f.damage, 10 * base * 0.66 * (1 + (4 / 3) * (eidolon === 0 ? 0.25 : 0.5)))
    assert.equal(f.action, 'F')
  }
})

test('Jing Yuan E2, E4, E6 and bonus levels apply to their respective actions', () => {
  const { st, ctx, cast, logs } = setup([1204], { gear: [{ eidolon: 6 }], stats: [{ spd: 20 }], cycles: 2 })
  advance(st, ctx)
  const f = logs().at(-1)
  close(f.damage, base * 0.726 * (1 + 1.12 + 1.24))
  close(st.units[0].energy, 15 + 2 * 3)
  close(cast('basic').damage, base * 1.1 * 1.2)
})

test('Before Dawn requires Skill or Ultimate and expires on the next Lightning-Lord', () => {
  const { st, ctx, cast, logs } = setup([1204], {
    gear: [{ lightcone: { id: '23010', superimposition: 1 } }],
    stats: [{ spd: 20 }],
    cycles: 4,
    options: { critMode: 'never', ignoreConditions: false },
  })
  close(cast('skill').damage, base * 1.18)
  advance(st, ctx)
  const f = logs().filter((e) => e.action === 'F')
  close(f[0].damage, base * 5 * 0.66 * 1.48)
  close(f[1].damage, base * 3 * 0.66)
})

test('Grand Duke stacks during a follow-up, resets at the start of the next follow-up', () => {
  const { st, ctx, logs } = setup([1204], {
    gear: [{ relics: { set4: '115' } }],
    stats: [{ spd: 20 }],
    cycles: 4,
  })
  advance(st, ctx)
  const f = logs().filter((e) => e.action === 'F')
  assert.equal(f.length, 2)
  const atk = ctx.members[0].panel._base.atk
  for (const e of f) {
    close(e.damage, (3 * 1000 + 6 * 0.06 * atk) * 0.66 * 1.2 * 0.45)
  }
})

test('Sunday advances Jing Yuan, then his summon on the same AV, with distinct E1 DEF ignore', () => {
  const { st, ctx, act, logs } = setup([1204, 1313], {
    gear: [{}, { eidolon: 1 }],
    stats: [{ spd: 80 }, { spd: 125 }],
    policy: [{}, { buffTarget: '1204' }],
  })
  close(st.units[1].energy, 25)
  act()
  close(st.units[0].nextAv, 80)
  close(timer(st).nextAv, 80)
  const skill = act()
  close(skill.damage, (base * 1.8 * 1.1 * 2) / 1.84)
  advance(st, ctx)
  const f = logs().at(-1)
  assert.deepEqual(
    logs().map((e) => [e.charId, e.action, e.av]),
    [
      ['1313', 'E', 80],
      ['1204', 'E', 80],
      ['1204', 'F', 80],
    ],
  )
  close(f.damage, (base * 5 * 0.66 * 1.8 * (1 + 0.3 * 0.5) * 2) / 1.6)
})

test('Sunday excludes Harmony from action advance and only refunds SP for The Beatified', () => {
  const { st, cast, stats } = setup([1313, 1101], { policy: [{ buffTarget: '1101' }] })
  const before = st.units[1].nextAv
  const innate = stats(1).elementDmg
  cast('skill')
  close(st.units[1].nextAv, before)
  close(stats(1).elementDmg, innate + 0.3)
  close(stats(1).critRate, 0.2)
  assert.equal(st.sp, 4)
  cast('ult')
  close(st.units[1].energy, 40)
  close(stats(1).critDmg, 0.5 + 0.3 * 0.5 + 0.12)
  cast('skill')
  assert.equal(st.sp, 4)
})

test('Sunday CRIT DMG lasts three caster turns and fixed energy does not scale with recipient ERR', () => {
  const { st, cast, stats, act } = setup([1313, 1204], {
    policy: [{ buffTarget: '1204', mode: 'basicOnly' }],
    stats: [
      { spd: 120, critDmg: 2 },
      { spd: 20, energyRegen: 0.25 },
    ],
  })
  cast('ult')
  close(st.units[1].energy, 15 * 1.25 + 40)
  act()
  act()
  close(stats(1).critDmg, 0.5 + 0.72)
  act()
  close(stats(1).critDmg, 0.5)
})

test('Sunday technique, A Grounded Ascent and Sacerdos reward single-target casts only', () => {
  const { st, stats, cast } = setup([1313, 1204], {
    gear: [{ lightcone: { id: '23034', superimposition: 1 }, relics: { set4: '121' } }],
    sp: 3,
    options: { techniques: true, ignoreConditions: false },
    policy: [{ buffTarget: '1204' }],
  })
  close(st.units[0].energy, 25)
  assert.equal(st.sp, 3)
  cast('basic')
  close(stats(1).elementDmg, 0)
  cast('skill')
  close(stats(1).elementDmg, 0.8 + 0.5 + 0.15)
  close(stats(1).critDmg, 0.68)
  close(st.units[0].energy, 25 + 20 + 30 + 6)
  cast('ult')
  close(st.units[0].energy, 11)
  close(stats(1).elementDmg, 0.8 + 0.5 + 0.3)
  close(stats(1).critDmg, 0.5 + 0.36 + 0.27)
  assert.equal(st.sp, 4)
  cast('skill')
  close(stats(1).elementDmg, 0.8 + 0.5 + 0.45)
  assert.equal(st.sp, 4)
})

test('Sunday E2 once, E4 energy and E6 converts excess CR, including Jing Yuan’s self-buff', () => {
  const { st, act, cast, stats } = setup([1313, 1204], {
    sp: 1,
    gear: [{ eidolon: 6 }],
    stats: [{ spd: 120 }, { critRate: 0.9 }],
    policy: [{ buffTarget: '1204' }],
  })
  cast('ult')
  assert.equal(st.sp, 3)
  cast('ult')
  assert.equal(st.sp, 3)
  act()
  close(st.units[0].energy, 5 + 8 + 30)
  close(stats(1).critRate, 0.9 + 0.22 * 3)
  close(stats(1).elementDmg, 0.33 + 0.55 + 0.3)
  cast('skill', 1)
  close(stats(1).critDmg, 0.5 + 0.336 * 0.5 + 0.128 + 2 * (0.9 + 0.66 + 0.1 - 1))
})

test('Imbibitor Lunae respects Basic policy and SP budget at all enhancement stages', () => {
  for (const [sp, code, energy] of [
    [0, 'A', 20],
    [1, 'A+', 30],
    [2, 'A++', 35],
    [3, 'A+++', 40],
  ]) {
    const { act, st } = setup([1213], { sp })
    assert.equal(act().action, code)
    assert.equal(st.sp, sp ? 0 : 1)
    close(st.units[0].energy, 15 + energy)
  }
  const { act } = setup([1213], { policy: [{ mode: 'basicOnly' }] })
  assert.equal(act().action, 'A')
})

test('Imbibitor Lunae grants Righteous Heart after a hit and Outroar before hit four', () => {
  const { act } = setup([1213], { stats: [{ critRate: 1 }], enemy: { count: 3 } })
  const hit = act()
  const expected = [0.5, 0.5, 1.6, 1.2, 1.2, 1.8, 1.8].reduce(
    (sum, m, i) => sum + m * (1 + 0.1 * i) * (1.5 + 0.12 * Math.max(0, i - 2)),
    0,
  )
  close(hit.damage, expected * base)
  assert.equal(hit.hits.length, 11)
  const weak = setup([1213], { sp: 1, stats: [{ critRate: 1 }], enemy: { weak: ['Imaginary'] } })
  close(weak.act().damage, base * (0.5 + 0.5 * 1.1 + 1.6 * 1.2) * 1.74)
})

test('Imbibitor Lunae Ultimate within his turn snapshots full stacks and grants Squama', () => {
  const { st, act, logs } = setup([1213], {
    sp: 3,
    start: 0.65,
    stats: [{ critRate: 1 }],
    policy: [{ ultMode: 'asap' }],
  })
  act()
  const [first, ult] = logs()
  assert.equal(ult.action, 'Q')
  close(first.av, ult.av)
  close(ult.damage, base * 3 * 1.6 * (1.5 + 0.48))
  assert.equal(st.sp, 0)
  const second = act()
  assert.equal(second.action, 'A++')
  close(second.hits[0].factors.critDmg, 0.5)
  close(second.hits[0].factors.bonus, 1)
})

test('Imbibitor Lunae E2 grants an immediate full attack, E4 retains Outroar, E6 stacks from allied Ultimates', () => {
  const { st, act, cast, logs } = setup([1213, 1313], {
    gear: [{ eidolon: 6 }],
    sp: 3,
    start: 0.65,
    policy: [{ ultMode: 'asap' }, { buffTarget: '1213' }],
  })
  act()
  assert.equal(st.units[0].rot, 'A+++ Q')
  assert.equal(st.sp, 0)
  close(st.units[0].nextAv, st.av)
  cast('ult', 1)
  const follow = act()
  assert.equal(follow.action, 'A+++')
  close(follow.hits[0].factors.res, 1.2)
  close(follow.hits[0].factors.bonus, 1)
  close(follow.hits[0].factors.critDmg, 0.5 + 0.132 * 4 + 0.27)
  close(follow.hits[0].factors.base, 550)
  close(logs()[0].av, follow.av)
})

test('Imbibitor Lunae technique grants one Squama and Brighter Than the Sun grows on actual Basics', () => {
  const { act, st, stats, logs, ctx } = setup([1213], {
    sp: 2,
    gear: [{ lightcone: { id: '23015', superimposition: 1 } }],
    options: { techniques: true, ignoreConditions: false },
  })
  close(logs()[0].damage, 1.2 * base)
  close(stats().energyRegen, 0)
  const first = act()
  assert.equal(first.action, 'A+++')
  assert.equal(st.sp, 0)
  close(first.hits[0].factors.base, 0.5 * (1000 + ctx.members[0].panel._base.atk * 0.18))
  close(st.units[0].energy, 15 + 40 * 1.06)
  act()
  close(st.units[0].energy, 15 + 40 * 1.06 + 20 * 1.12)
  close(stats().energyRegen, 0.12)
})

test('Imbibitor Lunae enhanced Basic spends virtual SP for Sparkle without refunds or overflow', () => {
  const { cast, act, st } = setup([1213, 1306], { sp: 7 })
  cast('ult')
  assert.equal(st.sp, 7)
  const hit = act()
  assert.equal(hit.action, 'A+++')
  assert.equal(st.sp, 6)
  assert.equal(st.custom[1306].free, true)
  assert.equal(st.custom[1213].squama, 0)
})

test('Level 1 traces persist across both low-SP variations of the enhanced Basic', () => {
  const levels = { basic: 1, skill: 1, talent: 1, ult: 1 }
  const scene = setup([1213], { sp: 2, gear: [{ skillLevels: levels }], stats: [{ critRate: 1 }] })
  const hit = scene.act()
  assert.equal(hit.action, 'A++')
  const expected = [0.25, 0.25, 0.8, 0.3, 0.3].reduce(
    (sum, m, i) => sum + m * (1 + i * 0.05) * (1.5 + Math.max(0, i - 2) * 0.06),
    0,
  )
  close(hit.damage, base * expected)
  const ult = scene.cast('ult')
  close(ult.damage, base * 1.8 * (0.3 + 0.3 * 1.05 + 0.4 * 1.1) * 1.5)
})

test('Sunday restores 20% for large energy pools and respects a designated secondary target', () => {
  const { ctx, cast, stats, st } = setup([1313, 1204, 1213], { policy: [{ buffTarget: '1213' }] })
  ctx.members[2].energyMax = 250
  cast('ult')
  close(st.units[2].energy, 15 + 50)
  close(st.units[1].energy, 15)
  cast('skill')
  close(stats(2).elementDmg, 0.3)
  close(stats(1).elementDmg, 0)
  close(timer(st).nextAv, 10000 / 60)
})

test('Lightning-Lord splits expected reduction across enemies without losing group toughness', () => {
  const { st, ctx, logs } = setup([1204], {
    stats: [{ spd: 20 }],
    cycles: 2,
    enemy: { count: 3, allowBreak: true, toughness: 300, weak: ['Thunder'] },
  })
  advance(st, ctx)
  close(st.enemy.toughness, 285)
  close(logs()[0].toughnessReduced, 45)
})

test('Jing Yuan EX1 grants 240% immediately, speeds up 8 + 15 bounces and refreshes after acting', () => {
  const { st, ctx, cast, act, logs } = setup([1204], {
    gear: [{ affinitive: true }],
    options: { critMode: 'never' },
  })
  close(act().damage, base * 3.4)
  close(timer(st).spd, 140)
  close(cast('ult').damage, 2 * base * 3.4)
  close(timer(st).spd, 290)
  close(timer(st).nextAv, 100 + 4000 / 290)
  advance(st, ctx)
  const f = logs().at(-1)
  assert.equal(f.action, 'F')
  assert.equal(f.hits.length, 26)
  close(f.damage, 26 * 0.66 * base * 3.4)
  close(timer(st).spd, 60)
  assert.equal(st.units[0].buffs.find((x) => x.key === 'jy:ex1')?.remaining, 4)
})
test('Jing Yuan EX1 advances a capped 30-hit Lightning-Lord immediately, including E4 energy and E6 marks', () => {
  for (const count of [1, 5]) {
    const { st, ctx, cast, logs } = setup([1204], {
      gear: [{ eidolon: 6, affinitive: true }],
      enemy: { count },
      options: { critMode: 'never', techniques: true },
    })
    close(timer(st).spd, 90)
    cast('skill')
    cast('ult')
    cast('skill')
    close(timer(st).spd, 330)
    close(timer(st).nextAv, 0)
    const before = st.units[0].energy
    advance(st, ctx)
    const f = logs().at(-1)
    assert.equal(f.action, 'F')
    close(f.av, 0)
    assert.equal(f.hits.length, count === 1 ? 30 : 60)
    assert.ok(Number.isFinite(f.damage))
    if (count === 1) close(f.damage, base * 0.726 * 3.4 * (1 + 1.12 + 1.24 + 27 * 1.36))
    close(st.units[0].energy, Math.min(130, before + 60))
    close(timer(st).nextAv, 10000 / 60)
  }
})

test('Imbibitor EX1 counts spending across a party, not Basic hits or point recovery. Its six FUA hits deal Basic damage', () => {
  for (const eidolon of [0, 1]) {
    const { st, cast, logs } = setup([1213, 1204], {
      gear: [{ affinitive: true, eidolon }],
      enemy: { count: 3, allowBreak: true, weak: ['Imaginary'], toughness: 360 },
    })
    for (let k = 0; k < 4; k++) cast('skill', 1)
    cast('basic', 1)
    assert.equal(logs().length, 5)
    assert.equal(st.sp, 2)
    cast('skill', 1)
    const f = logs().at(-1)
    assert.equal(f.action, 'F')
    assert.equal(f.charId, '1213')
    assert.equal(f.hits.length, 6)
    f.hits.forEach((hit, i) => {
      assert.equal(hit.type, 'basic')
      close(hit.dmg, base * 3 * (i === 5 ? 1 : 0.8) * (3.4 + 0.1 * i * (1 + eidolon)))
    })
    close(st.enemy.toughness, 330)
    close(st.enemy.sides[1].toughness, 330)
    close(st.units[0].energy, 20)
    assert.equal(st.sp, 1)
    assert.equal(st.custom[1213].squama, 1)
    assert.equal(st.units[0].buffs.find((b) => b.key === 'il:ex1').remaining, 3)
    assert.ok(!st.units[0].buffs.some((b) => b.key === 'il:heart'))
  }
})
test('Imbibitor EX1 stores four Squama. A 3+3 spend even through Squama leaves a point for the next threshold', () => {
  const { st, cast, act, logs } = setup([1213, 1204], {
    gear: [{ affinitive: true, eidolon: 2 }],
    stats: [{}, { spd: 20 }],
  })
  cast('ult')
  cast('ult')
  assert.equal(st.custom[1213].squama, 4)
  act()
  assert.equal(st.sp, 5)
  assert.equal(st.custom[1213].squama, 1)
  act()
  assert.equal(st.sp, 3)
  assert.equal(st.custom[1213].squama, 1)
  const follow = () => logs().filter((x) => x.action === 'F' && x.charId === '1213')
  assert.equal(follow().length, 1)
  const [first] = follow()
  close(first.hits[0].dmg, base * 0.8 * (3.4 + 1))
  act()
  assert.equal(st.sp, 1)
  assert.equal(follow().length, 1)
  cast('skill', 1)
  assert.equal(follow().length, 2)
  assert.equal(st.sp, 0)
})
