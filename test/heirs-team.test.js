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

test('Mydei pays current HP without SP, earns charge, and uses raw maximum HP as damage basis', () => {
  const { api, cast, st, stats } = fight([1404], { enemy: { count: 3 }, battle: { startSP: 0 } })
  const c = api(0).custom
  close(stats(0).critRate, 0.48, 1e-9)
  close(c.incomingBonus, 0.3, 1e-9)
  const hit = cast(0, 'skill')
  close(hit.damage, 10000 * (0.9 + 2 * 0.5) * factor * (1 + 0.48 * 0.5))
  assert.equal(c.charge, 50)
  assert.equal(c.hpRatio, 0.5)
  assert.equal(st.sp, 0)
  cast(0, 'skill')
  assert.equal(c.charge, 75)
  assert.equal(c.hpRatio, 0.25)
  assert.equal(st.units[0].energy, 60)
})

test('Mydei enters Vendetta at 100 and converts subsequent turns to Kingslayer without costing SP', () => {
  const { act, api, cast, st, stats, rows } = fight([1404], { options: { techniques: true } })
  const c = api(0).custom
  assert.equal(c.charge, 50)
  close(rows()[0].damage, 8000 * factor * 1.24)
  cast(0, 'skill')
  assert.equal(c.vendetta, true)
  close(c.charge, 0)
  close(c.hpRatio, 0.5 + 0.25 * 1.3, 1e-8)
  close(stats(0).hp, 15000)
  close(stats(0).def, 0)
  close(st.units[0].nextAv, 0)
  act()
  close(rows().at(-1).damage, 15000 * 1.1 * factor * 1.24)
  close(c.charge, 82.5 * 0.35)
  close(c.hpRatio, 0.825 * 0.65, 1e-8)
  assert.equal(st.units[0].energy, 60)
  assert.equal(st.sp, 3)
})

test('Mydei only doubles charge from enemy damage and fires Godslayer as an extra attack', () => {
  const { api, cast, tick, st, rows } = fight([1404], {
    options: { techniques: true },
    enemy: { spd: 130, incoming: { target: 'all', hpLoss: 0.25, energy: 0 } },
  })
  tick()
  const c = api(0).custom
  assert.equal(c.vendetta, true)
  assert.equal(c.charge, 0)
  close(c.hpRatio, 1, 1e-8)
  c.charge = 140
  const q = cast(0, 'ult')
  close(q.damage, 15000 * 1.6 * factor * 1.24)
  close(rows().at(-1).damage, 15000 * 2.8 * factor * 1.24)
  assert.equal(rows().at(-1).action, 'E++')
  assert.equal(c.charge, 10)
  assert.equal(st.units[0].energy, 15)
  assert.equal(st.units[0].turns, 1)
})

test('Mydei signature checks actual HP consumed against a strict 500 HP threshold', () => {
  for (const [hp, mult] of [
    [8000, 1.3],
    [9000, 1.6],
  ]) {
    const { api, cast, stats } = fight([1404], { cones: [23039], stats: [{ hp }] })
    const hit = cast(0, 'skill')
    close(hit.damage, hp * 0.9 * factor * mult * 1.24)
    close(api(0).custom.incomingBonus, 0.5, 1e-9)
    close(stats(0).elementDmg, 0, 1e-8)
    const basic = cast(0, 'basic')
    close(basic.damage, hp * 0.5 * factor * 1.24)
  }
})

test('E1 Mydei Godslayer and an Ode from Cyrene use one equal hit on each enemy without charging', () => {
  const { api, cast, ctx, rows } = fight([1404], {
    options: { techniques: true },
    ranks: [1],
    enemy: { count: 4 },
  })
  cast(0, 'skill')
  ctx.members[0].hooks.onOde(api(0), [2, 1])
  close(rows().at(-1).damage, 15000 * (2.8 + 0.3) * 4 * factor * (1 + 0.48 * 2.5))
  assert.equal(api(0).custom.charge, 0)
})

test('Cerydra designates an ally and adds Wind damage, flat SPD, energy and charge at the right events', () => {
  const { api, cast, rows, stats, st } = fight([1412, 1305], { policy: [{ buffTarget: '1305' }] })
  cast(0, 'skill')
  assert.equal(api(0).custom.charge, 1)
  assert.equal(stats(0).critRate, 1)
  assert.equal(stats(0).spd, 120)
  assert.equal(stats(1).spd, 120)
  assert.equal(stats(1).atk, 1240)
  const hit = cast(1, 'basic')
  close(hit.damage, 1240 * factor)
  close(rows().at(-1).damage, 600 * factor * 1.5)
  assert.equal(api(0).custom.charge, 2)
  assert.equal(st.units[0].energy, 35)
  cast(1, 'ult')
  cast(1, 'ult')
  assert.equal(api(0).custom.charge, 3)
  cast(0, 'ult')
  assert.equal(api(0).custom.charge, 5)
  // The Ultimate resets to 20. Its attack also spends one Wiseman's
  // Folly trigger, so the ensuing Ratio follow-up uses one charge.
  assert.equal(rows().at(-2).action, 'F')
  assert.equal(api(0).custom.remaining, 19)
})

test('Cerydra copies an offensive skill with both Peerage bonuses, spending only the original SP', () => {
  const { api, cast, rows, stats, st } = fight([1412, 1106], {
    policy: [{ buffTarget: '1106' }],
    stats: [{}, { critRate: 1 }],
  })
  cast(0, 'skill')
  for (let i = 0; i < 5; i++) cast(1, 'basic')
  assert.equal(api(0).custom.charge, 6)
  close(stats(1).bag.critDmg_skill, 0.72, 1e-9)
  const sp = st.sp
  const single = cast(1, 'skill')
  const skills = rows().filter((r) => r.charId === '1106' && r.skillId === single.skillId)
  assert.deepEqual(
    skills.map((r) => r.action),
    ['E×2', 'E'],
  )
  for (const s of skills) {
    close(s.hits[0].factors.critDmg, 1.22, 1e-9)
    close(s.hits[0].factors.res, 1.1, 1e-9)
  }
  assert.equal(api(0).custom.charge, 0)
  assert.equal(st.sp, sp - 1)
  assert.equal(stats(1).bag.critDmg_skill, undefined)
})

test('Cerydra technique, A2 and her LC affect the correct owner and actions', () => {
  const { api, cast, st, stats } = fight([1412, 1305], {
    cones: [23048],
    options: { techniques: true },
    policy: [{ buffTarget: '1305' }],
    stats: [{ atk: 4500 }],
  })
  assert.equal(st.sp, 3)
  assert.equal(st.units[0].energy, 30)
  assert.equal(stats(1).atk, 2080)
  close(stats(0).critDmg, 4.1, 1e-8)
  close(stats(1).bag.dmgBonus_skill, 0.54, 1e-8)
  assert.equal(api(0).custom.charge, 1)
  cast(0, 'ult')
  assert.equal(st.sp, 4)
})

test('Permansor stacks shields up to triple the current skill shield and summons a 165 SPD dragon', () => {
  const { api, cast, stats, st } = fight([1414, 1305], { policy: [{ buffTarget: '1305' }] })
  close(st.units[0].nextAv, 60)
  cast(0, 'skill')
  assert.equal(api(0).custom.bondmate, 1)
  assert.equal(stats(1).atk, 1150)
  assert.equal(stats(1).bag.shield, 600)
  assert.equal(api(0).getTimer('dan:souldragon').spd, 165)
  cast(1, 'basic')
  close(api(0).getTimer('dan:souldragon').nextAv, (10000 / 165) * 0.85)
  assert.equal(st.units[0].energy, 36)
  for (let i = 0; i < 4; i++) cast(0, 'skill')
  close(stats(1).bag.shield, 1800)
  close(stats(1).atk, 1150)
})

test('Permansor dragon deals one FUA and separate Bondmate damage only while enhanced', () => {
  const { api, cast, rows, stats, st, tick } = fight([1414, 1305], {
    policy: [{ buffTarget: '1305' }],
    enemy: { count: 3 },
    options: { techniques: true },
  })
  assert.equal(st.sp, 3)
  assert.equal(st.units[0].energy, 30)
  cast(1, 'basic')
  close(cast(0, 'ult').damage, 3000 * 3 * factor)
  assert.equal(api(0).custom.enhanced, 2)
  tick()
  const f = rows().find((r) => r.action === 'F')
  close(f.damage, (800 * 3 + 1150 * (0.8 * 3 + 0.4)) * factor)
  assert.deepEqual(
    f.hits.map((h) => h.charId),
    ['1414', '1305', '1305'],
  )
  assert.equal(stats(0).bag.shield, 1650)
  assert.equal(stats(1).bag.shield, 1500)
  assert.equal(api(0).custom.enhanced, 1)
  assert.equal(st.units[0].energy, 5)
})

test('Permansor E2 accelerates dragon, grants SP and doubles its shield and Bondmate damage', () => {
  const { api, cast, st, stats, rows, tick } = fight([1414, 1305], {
    ranks: [2],
    policy: [{ buffTarget: '1305' }],
  })
  cast(0, 'skill')
  cast(0, 'ult')
  assert.equal(st.sp, 3)
  assert.equal(api(0).custom.enhanced, 4)
  close(api(0).getTimer('dan:souldragon').nextAv, 0)
  const before = st.dmg
  tick()
  const f = rows().find((r) => r.action === 'F')
  close(st.dmg - before, (800 + 1150 * 1.2 * 2 * 1.18) * factor, 1e-8)
  close(f.hits[1].dmg, 1150 * 0.8 * 2 * 1.18 * factor)
  close(f.hits[2].dmg, 1150 * 0.4 * 2 * 1.18 * factor)
  close(stats(1).bag.shield, 1800)
})

test('Sunday can advance both a Bondmate and the attached dragon', () => {
  const { cast, api, stats, st } = fight([1414, 1305, 1313], {
    policy: [{ buffTarget: '1305' }, {}, { buffTarget: '1305' }],
  })
  cast(0, 'skill')
  cast(2, 'skill')
  close(api(0).getTimer('dan:souldragon').nextAv, 0)
  close(st.units[1].nextAv, 0)
  close(stats(1).elementDmg, 0.8)
})

test('Phainon starts from one Coreflame independent of energy ratio. Sunday E and Q give one and two', () => {
  const { api, cast, st, stats } = fight([1408, 1313, 1412], {
    policy: [{ ultMode: 'asap' }, { buffTarget: '1408' }, { buffTarget: '1408' }],
    battle: { startEnergyPct: 1 },
    ranks: [0, 0, 1],
  })
  assert.equal(st.units[0].energy, 1)
  close(cast(0, 'skill').damage, (1000 + 0.5 * 582.12) * 3 * factor)
  assert.equal(st.units[0].energy, 3)
  cast(1, 'skill')
  assert.equal(st.units[0].energy, 4)
  close(stats(0).critDmg, 0.8, 1e-9)
  cast(1, 'ult')
  assert.equal(st.units[0].energy, 6)
  cast(2, 'skill')
  assert.equal(st.units[0].energy, 8)
  api(0).gainEnergy(3)
  assert.equal(api(0).ultReady(), false)
  api(0).gainEnergy(1)
  assert.equal(api(0).ultReady(), true)
  api(0).gainEnergy(10)
  assert.equal(st.units[0].energy, 15)
})

test('Phainon Technique grants Scourge, SP and energy to allies. Only one enemy attack can grant one flame', () => {
  const { api, rows, st, tick } = fight([1408, 1304], {
    options: { techniques: true },
    enemy: { spd: 150, incoming: { target: 'all', hpLoss: 0.1, energy: 10 } },
  })
  assert.equal(st.sp, 4)
  assert.equal(api(0).custom.scourge, 2)
  assert.equal(st.units[1].energy, 25)
  close(rows()[0].damage, (1000 + 0.5 * 582.12) * 2 * 1.45 * factor)
  tick()
  assert.equal(st.units[0].energy, 2)
})

test('Khaslana has seven playable turns and one final hit over seven equal intervals. The Territory freezes turns', () => {
  const { api, cast, st, rows, stats, tick } = fight([1408, 1406], { stats: [{ spd: 180 }, { spd: 160 }] })
  api(0).setEnergy(14)
  const q = cast(0, 'ult')
  assert.equal(q.damage, 0)
  assert.equal(st.shared.territory, 0)
  const base = (1000 + 1.3 * 582.12) * factor * 1.4
  const period = 10000 / (94 * 0.6)
  tick()
  const hits = rows().filter((r) => r.damage > 0)
  assert.deepEqual(
    hits.map((r) => r.action),
    ['E+', 'A+', 'A+', 'E+', 'A+', 'A+', 'E+', 'Q+'],
  )
  assert.ok(hits.every((r) => r.charId === '1408'))
  hits.forEach((r, i) => close(r.av, (period / 7) * i, 0.006))
  close(hits[0].damage, 11.7 * base)
  close(hits[1].damage, 2.5 * base)
  close(hits.at(-1).damage, 9.6 * base)
  assert.equal(st.units[0].energy, 5)
  assert.equal(st.sp, 3)
  assert.equal(st.shared.territory, undefined)
  close(stats(0).atk, 1000 + 582.12)
  close(st.units[1].nextAv, period + 10000 / (160 + 106 * 0.15))
})

test('Khaslana meteor reduces 16 × 10 random toughness plus 60 per target across the whole group', () => {
  const { api, cast, rows, tick, st } = fight([1408], {
    battle: { firstCycleAV: 1, cycles: 1 },
    enemy: { count: 4, weak: ['Physical'], allowBreak: true, toughness: 1000 },
  })
  api(0).setEnergy(12)
  cast(0, 'ult')
  tick()
  const meteor = rows().find((r) => r.skillId === '140811')
  close(st.enemy.toughness, 1000 - 160 / 4 - 60)
  close(meteor.toughnessReduced, 160 + 4 * 60)
})

test('Khaslana technique and Cerydra copy preserve Scourge and trigger two 16-bounce meteors for one cost', () => {
  const { api, cast, rows, tick, st } = fight([1408, 1412], {
    policy: [{}, { buffTarget: '1408' }],
    options: { techniques: true },
    battle: { firstCycleAV: 1, cycles: 1 },
  })
  api(1).custom.charge = 5
  cast(1, 'skill')
  api(0).setEnergy(12)
  cast(0, 'ult')
  const sp = st.sp
  tick()
  const meteors = rows().filter((r) => r.skillId === '140811')
  assert.deepEqual(
    meteors.map((r) => r.action),
    ['E×2', 'E+'],
  )
  for (const r of meteors)
    close(
      r.hits.filter((h) => h.target.startsWith('random')).reduce((n, h) => n + h.factors.rolls, 0),
      16,
    )
  close(meteors[0].damage, meteors[1].damage)
  assert.equal(api(0).custom.scourge, 2)
  assert.equal(st.sp, sp)
})

test('Khaslana counters a forced enemy turn with reduced incoming damage, then distributes his final total across enemies', () => {
  const { api, cast, tick, rows, st } = fight([1305, 1408], {
    enemy: { count: 4, spd: 1, incoming: { target: 'all', hpLoss: 0.4, energy: 5 } },
  })
  api(1).setEnergy(12)
  cast(1, 'ult')
  tick()
  const counter = rows().find((r) => r.action === 'F')
  const base = (1000 + 1.3 * 582.12) * factor
  close(counter.damage, (4 * 0.4 + 4 * 0.3) * (1 + 5 * 0.2) * base)
  const incoming = rows().find((r) => r.action === 'enemy').incoming
  assert.equal(incoming.length, 1)
  assert.equal(incoming[0].charId, '1408')
  close(incoming[0].hpAfter, 0.9, 1e-9)
  close(rows().find((r) => r.action === 'Q+').damage, 9.6 * base)
  assert.equal(st.units[0].energy, 0)
})

test('Khaslana E2 bonus turns and signature use base speed, preserving the 7 timer intervals', () => {
  const { api, cast, rows, tick } = fight([1408], { cones: [23044], ranks: [2], stats: [{ spd: 210 }] })
  api(0).setEnergy(12)
  cast(0, 'ult')
  tick()
  const hits = rows().filter((r) => r.damage)
  assert.equal(hits[0].av, 0)
  assert.equal(hits[1].av, 0)
  assert.ok(hits.length > 8)
  close(hits.at(-1).av, 10000 / (106 * 0.66), 0.006)
  close(hits[0].hits[0].factors.def, 1 / 1.82, 1e-8)
  close(hits[0].hits[0].factors.bonus, 1.6, 1e-8)
  close(hits[0].hits[0].factors.res, 1.2, 1e-8)
})

test('Khaslana cannot open a second Territory while Nova is present', () => {
  const { api, ctx } = fight([1408, 1510], { policy: [{ ultMode: 'asap' }] })
  api(0).setEnergy(12)
  assert.equal(ctx.novaIndex, 1)
  assert.equal(api(0).ultReady(), false)
})

test('Ode of Worldbearing grants six flames, caps overflow, and restarts a full countdown after the final hit', () => {
  const { api, st, cast, tick, rows, stats } = fight([1415, 1408], { battle: { cycles: 2 } })
  api(0).setEnergy(24)
  cast(0, 'ult')
  assert.equal(st.units[1].energy, 15)
  cast(1, 'ult')
  close(stats(1).critRate, 0.16, 1e-8)
  close(stats(1).critDmg, 0.5 + 3 * 0.12, 1e-8)
  tick()
  const all = rows()
  const i = all.findIndex((e) => e.action === 'Q+')
  assert.ok(i > 0)
  close(all[i + 1].av, all[i].av, 1e-8)
  assert.equal(all[i + 1].action, 'E+')
  assert.ok(
    all[i + 1].hits.some((h) => h.element === 'Fire' && h.type === 'additional' && h.factors.rolls === 5),
  )
  assert.equal(st.shared.territory, 1)
  assert.equal(st.done, true)
})

test('Ode of Reason gives Anaxa one SP, extra bounces on both Skills and a one-turn Erudition buff', () => {
  const { api, st, cast, act, stats, rows } = fight([1415, 1405, 1003], {
    policy: [{ buffTarget: '1405' }, { mode: 'skillFirst' }],
    enemy: { weak: ['Wind', 'Physical', 'Ice', 'Fire', 'Thunder'] },
  })
  api(0).setEnergy(24)
  cast(0, 'ult')
  assert.equal(st.sp, 4)
  assert.equal(st.units[1].nextAv, 0)
  api(1).setEnergy(0)
  const atk = stats(2).atk
  act()
  const hits = () =>
    rows()
      .filter((r) => r.skillId === '140502')
      .map((r) => r.hits.filter((h) => h.type === 'skill').length)
  assert.deepEqual(hits(), [8, 8])
  assert.equal(st.units[1].energy, 96)
  close(stats(2).atk, atk + 0.6 * DATA.characters['1003'].base.atk)
  close(stats(2).bag.dmgBonus_skill, 0.4, 1e-9)
  act()
  act()
  assert.deepEqual(hits(), [8, 8, 5, 5])
  close(stats(2).atk, atk)
})

test('Ode of Earth grants an immediate enhanced dragon without consuming an Ultimate charge', () => {
  const { st, api, cast, tick, stats, rows } = fight([1415, 1414, 1305], {
    policy: [{ buffTarget: '1414' }, { buffTarget: '1305' }],
  })
  cast(1, 'skill')
  cast(1, 'ult')
  api(0).setEnergy(24)
  cast(0, 'ult')
  assert.equal(api(1).getTimer('dan:souldragon').nextAv, 0)
  tick()
  assert.equal(api(1).custom.enhanced, 2)
  assert.equal(api(1).custom.odeUses, 2)
  close(stats(2).bag.shield, 1650)
  close(stats(2).elementDmg, 0.2 + 0.24) // Cyrene talent and Ode
  const f = rows().find((r) => r.action === 'F')
  close(f.hits.findLast((h) => h.type === 'additional').factors.base, 1650 * 0.8)
  assert.equal(st.units[1].turns, 1)
})

test('Ode of Law gives Peerage its one-point refund and a persistent crit damage buff', () => {
  const { api, cast, stats } = fight([1415, 1412, 1106], {
    policy: [{ buffTarget: '1412' }, { buffTarget: '1106' }],
  })
  cast(1, 'skill')
  for (let i = 0; i < 5; i++) cast(2, 'basic')
  api(0).setEnergy(24)
  cast(0, 'ult')
  close(stats(2).critDmg, 0.8, 1e-8)
  cast(2, 'skill')
  assert.equal(api(1).custom.charge, 1)
})

test('Ode of Strife permits an extra free Godslayer and can be used again', () => {
  const { api, cast, rows } = fight([1415, 1404], { options: { techniques: true } })
  cast(1, 'skill')
  api(0).setEnergy(24)
  cast(0, 'ult')
  cast(0, 'ult')
  assert.equal(rows().filter((r) => r.action === 'E++').length, 2)
  assert.equal(api(1).custom.charge, 0)
})

test('Phainon, Cerydra, Permansor and Sunday reproduce the E0 timeline and retain the attached dragon', () => {
  const { config } = fight([1408, 1412, 1414, 1313], {
    stats: [100, 130, 111, 99].map((spd) => ({ spd })),
    policy: Array.from({ length: 4 }, () => ({ mode: 'skillFirst', ultMode: 'asap', buffTarget: '1408' })),
    options: { techniques: true },
    battle: { startEnergyPct: 0.5 },
  })
  for (const [pct, enhanced] of [
    [0.5, 0],
    [0.25, 1],
  ]) {
    config.battle.startEnergyPct = pct
    const run = simulate(config)
    const log = run.timeline
    assert.deepEqual(log, simulate(config).timeline)
    const first = log.findIndex((e) => e.charId === '1408' && e.action === 'Q')
    const last = log.findIndex((e) => e.charId === '1408' && e.action === 'Q+')
    assert.ok(first > 0 && last > first)
    close(log[last].av - log[first].av, 10000 / (94 * 0.6), 0.011)
    const attacks = log
      .slice(first + 1, last)
      .filter((e) => e.charId && !['custom', 'enemy'].includes(e.action))
    // At the standard 50% both enhanced actions occur before Q. At
    // 25% one falls inside the Territory. Shield turns continue in both.
    const dragon = log.slice(first + 1, last).filter((e) => e.charId === '1414')
    assert.ok(dragon.some((e) => e.action === 'custom'))
    assert.equal(dragon.filter((e) => e.action === 'F').length, enhanced)
    assert.ok(attacks.every((e) => e.charId === '1408' || (e.charId === '1414' && e.action === 'F')))
    assert.ok(attacks.some((e) => e.action === 'E×2'))
    assert.ok(log.every((e) => e.sp >= 0 && e.sp <= run.maxSP && e.energy >= 0))
  }
})

test('A lethal calculated hit in Khaslana ends the Territory before using a team rescue or ending the run', () => {
  const { st, api, tick, cast, rows } = fight([1408, 1305, 1211], {
    enemy: { spd: 100, initialAVRatio: 0.1, incoming: { target: 'all', rawDamage: 500000, energy: 10 } },
    battle: { stopOnLethal: true },
    options: { castorice: true },
  })
  api(0).setEnergy(12)
  cast(0, 'ult')
  tick()
  const events = rows()
  const attack = events.find((e) => e.incoming)
  const hit = attack.incoming[0]
  assert.ok(hit.damage.lethal)
  assert.equal(hit.rescue?.source, '1408')
  assert.ok(Math.abs(hit.rescue.hpRatio - 0.25) < 0.001)
  assert.equal(st.shared.cocoonUsed, undefined)
  assert.equal(api(2).custom.saves, undefined)
  assert.equal(st.units[0].custom.received.firstLethal, undefined)
  assert.ok(events.some((e) => e.action === 'Q+' && e.av === attack.av))
  assert.equal(st.shared.territory, undefined)
  assert.equal(st.shared.stoppedAt, undefined)
})

test('A killing blow during Khaslana triggers the reduced final hit and returns allies at the current AV', () => {
  const { api, tick, st, cast, rows } = fight([1408, 1305], {
    enemy: { spd: 500, incoming: { target: 'all', hpLoss: 1, energy: 0 } },
  })
  api(0).setEnergy(12)
  cast(0, 'ult')
  tick()
  const hit = rows().find((r) => r.action === 'Q+')
  close(hit.av, 20)
  close(hit.damage, (1000 + 1.3 * 582.12) * factor * 9.6 * (1 - 7 * 0.125))
  assert.equal(st.shared.territory, undefined)
  assert.equal(api(0).getTimer('phainon:khaslana'), null)
  assert.ok(st.units[1].nextAv < 120)
})
