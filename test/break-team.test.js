// Numerical checks for the Break archetype, isolated from equipment procs and beam search.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DATA, OVERRIDES, defaultMember } from '../vendor/engine2/index.js'
import {
  advance,
  applyDecision,
  buildContext,
  hookApi,
  initialState,
  logToArray,
  startBattle,
} from '../vendor/engine2/sim.js'
import { breakHit, superBreakHit } from '../vendor/engine2/formula.js'

const firefly = '1310'
const ruan = '1303'
const gallagher = '1301'
const trailblazer = '8005'

function close(actual, expected, tolerance = 1e-6) {
  assert.ok(Math.abs(actual - expected) <= tolerance, 'got ' + actual + ', expected ' + expected)
}

function member(id, eidolon = 0, stats = {}) {
  return {
    ...defaultMember(id),
    eidolon,
    relics: null,
    lightcone: null,
    statOverrides: { atk: 1800, spd: 120, critRate: 0, energyRegen: 0, breakEffect: 0, ...stats },
    policy: { mode: 'skillFirst', ultMode: 'asap' },
  }
}

function battle(team, { enemy = {}, startEnergyPct = 0, techniques = false, startSP = 3 } = {}) {
  const ctx = buildContext(
    DATA,
    {
      team,
      options: { techniques },
      battle: { cycles: 5, startSP, startEnergyPct },
      enemy: {
        level: 80,
        spd: 100,
        toughness: 600,
        weak: ['Fire', 'Imaginary', 'Ice'],
        res: { Fire: 0, Imaginary: 0, Ice: 0 },
        ...enemy,
      },
    },
    OVERRIDES,
  )
  const state = startBattle(initialState(ctx), ctx)
  return {
    ctx,
    state,
    unit: (i) => hookApi(state, ctx, i),
    timeline: () => logToArray(state.log),
    turn() {
      advance(state, ctx)
      assert.ok(state.pending, 'expected an available turn')
      applyDecision(state, ctx, state.pending.options[0])
    },
  }
}

// https://www.hsrzone.com/guides/hsr-break-effect-super-break-guide/ §§4.1–4.3.
// The vendored engine represents one in-game toughness unit with three data units.
test('reference numbers for initial Fire Break and Super Break', () => {
  const base = { attackerLevel: 80, targetLevel: 80, breakEffect: 2 }
  const fire = breakHit({ ...base, element: 'Fire', maxToughness: 360 })
  assert.equal(Math.round(fire.damage), 35603)
  for (const [toughnessReduced, shown] of [
    [90, 16954],
    [135, 25431],
  ]) {
    const hit = superBreakHit({ ...base, toughnessReduced, superBreak: 1 })
    assert.equal(Math.round(hit.damage), shown)
  }
})

// https://www.prydwen.gg/star-rail/characters/firefly • Novaflare 4.2
test('Firefly starts at 50% minimum, spends one point and has an immediate enhanced turn', () => {
  const b = battle([member(firefly, 0, { energyRegen: 0.2 })])
  assert.equal(b.unit(0).unit.energy, 120)
  b.turn()
  b.turn()
  const [skill, ult, enhanced] = b.timeline().filter((e) => e.charId)
  assert.deepEqual([skill.action, ult.action, enhanced.action], ['E', 'Q', 'E+'])
  assert.deepEqual([skill.sp, ult.sp, enhanced.sp], [2, 2, 1])
  assert.deepEqual([skill.energy, ult.energy, enhanced.energy], [240, 6, 6])
  assert.equal(skill.av, enhanced.av)
})

test('Firefly cannot reuse Ultimate while burning, timer expiry rescales remaining AV', () => {
  const b = battle([member(firefly, 1, { spd: 140 })], { startEnergyPct: 1 })
  b.turn()
  const f = b.unit(0)
  assert.equal(f.stats().spd, 200)
  f.setEnergy(240)
  assert.equal(f.ultReady(), false)
  f.setEnergy(5)
  b.turn()
  b.turn()
  advance(b.state, b.ctx)
  assert.equal(f.stats().spd, 140)
  const expiry = 10000 / 70
  close(b.state.av, expiry + ((150 - expiry) * 200) / 140)
})

test('Firefly enhanced skill implants Fire before reducing toughness, E1 is free and E2 repeats', () => {
  const b = battle([member(firefly, 2)], {
    startEnergyPct: 1,
    startSP: 0,
    enemy: { weak: [], toughness: 135 },
  })
  b.turn()
  assert.equal(b.state.enemy.breaks, 1)
  assert.equal(b.state.sp, 0)
  assert.equal(b.unit(0).stats().bag.defIgnore || 0, 0)
  close(b.state.timers[0].nextAv, 11000 / 70)
  b.turn()
  assert.deepEqual(
    b
      .timeline()
      .filter((e) => e.charId)
      .map((e) => [e.action, e.av]),
    [
      ['Q', 0],
      ['E+', 0],
      ['E+', 0],
    ],
  )
})

test('Firefly Novaflare thresholds apply after the 25% boost and use current combat stats', () => {
  const b = battle([member(firefly, 0, { breakEffect: 1.24 })], { enemy: { alwaysBroken: true } })
  const f = b.unit(0)
  f.cast('ult')
  assert.equal(f.cast('enhancedSkill').hits.filter((h) => h.dmg > 0).length, 1)
  f.addBuff({ key: 'atk', stat: 'atk', value: 100 })
  const first = f.cast('enhancedSkill')
  // 30 displayed toughness × 1.5 efficiency, 157% BE, 100% conversion, +20% break damage taken.
  close(first.hits.at(-1).dmg, 3767.5533 * 4.5 * 2.57 * 1 * 1.2 * 0.5, 0.05)
  f.addBuff({ key: 'be', stat: 'breakEffect', value: 1.43 })
  const second = f.cast('enhancedSkill')
  close(second.hits.at(-1).dmg, 3767.5533 * 4.5 * 4 * 1.5 * 1.2 * 0.5, 0.05)
})

test('Firefly E6 stacks efficiency and pierce, A+ at zero SP restores a point', () => {
  const b = battle([member(firefly, 6)])
  const f = b.unit(0)
  f.cast('ult')
  f.cast('enhancedBasic')
  assert.equal(b.state.enemy.toughness, 600 - 45 * 2)
  assert.equal(b.state.sp, 4)
  assert.equal(f.stats().bag.resPen_Fire, 0.2)
  const zero = battle([member(firefly)], { startEnergyPct: 1, startSP: 0 })
  zero.turn()
  assert.equal(zero.timeline().at(-1).action, 'A+')
  assert.equal(zero.state.sp, 1)
})

// https://www.prydwen.gg/star-rail/characters/trailblazer-harmony
for (const id of [trailblazer, '8006']) {
  test('Harmony ' + id + ' bounces, E1 SP refund, E2 energy and E6 hit count', () => {
    const base = battle([member(id)])
    const basic = base.unit(0).cast('skill')
    assert.equal(basic.energy, 30)
    assert.equal(basic.sp, 2)
    assert.equal(base.state.enemy.toughness, 600 - 120)
    const b = battle([member(id, 6)])
    const h = b.unit(0)
    const first = h.cast('skill')
    assert.equal(first.energy, 52.5)
    assert.equal(first.sp, 3)
    assert.equal(b.state.enemy.toughness, 600 - 150)
    close(first.damage, 7 * h.skillOf('skill').params[0] * 1800 * 1.144 * 0.5 * 0.9, 0.1)
    assert.equal(h.cast('skill').sp, 2)
  })
}

test('Backup Dancer applies to everyone and scales only its own conversion with target count', () => {
  for (const [count, ratio] of [
    [1, 1.6],
    [2, 1.5],
    [3, 1.4],
    [4, 1.3],
    [5, 1.2],
  ]) {
    const b = battle([member(trailblazer), member(firefly, 0, { breakEffect: 2.45 })], {
      enemy: { count, alwaysBroken: true },
    })
    const h = b.unit(0)
    const f = b.unit(1)
    f.cast('ult')
    h.cast('ult')
    close(h.stats().bag.superBreak, ratio)
    // 15 toughness × 150% WBE, 300% BE, additive Firefly + HMC, 20% vulnerability.
    const result = f.cast('enhancedBasic')
    close(result.hits.at(-1).dmg, 3767.5533 * 2.25 * 4 * (1.5 + ratio) * 1.2 * 0.5, 0.05)
  }
})

test('Backup Dancer converts non-matching damage while broken and expires on third caster turn', () => {
  const b = battle([member(trailblazer, 0, { spd: 150 }), member(gallagher, 0, { spd: 40 })], {
    enemy: { alwaysBroken: true, weak: [] },
  })
  b.unit(0).cast('ult')
  const g = b.unit(1)
  close(g.cast('basic').hits.at(-1).dmg, 3767.5533 * 1.3 * 1.6 * 0.5, 0.05)
  b.turn()
  b.turn()
  close(g.stats().breakEffect, 0.3)
  b.turn()
  close(g.stats().breakEffect, 0)
  close(g.stats().bag.superBreak || 0, 0)
})

test('Harmony Trailblazer E4 shares current BE, break event grants talent energy and delays the enemy', () => {
  const b = battle([member(trailblazer, 4, { breakEffect: 2 }), member(gallagher)], {
    enemy: { toughness: 30 },
  })
  const h = b.unit(0)
  const g = b.unit(1)
  close(g.stats().breakEffect, 0.3)
  assert.equal(h.unit.energy, 0)
  h.cast('ult')
  close(g.stats().breakEffect, 0.3 + 2.3 * 0.15)
  g.cast('basic')
  close(h.unit.energy, (5 + h.skillOf('talent').params[0]) * 1.25)
  close(b.state.enemy.nextAv, 155)
})

// https://hsr.keqingmains.com/q/gallagher-quickguide/
test('Gallagher applies Besotted on ultimate, advances and enhances only the next basic', () => {
  const unit = member(gallagher)
  unit.policy.mode = 'basicOnly'
  const b = battle([unit], { startEnergyPct: 1 })
  assert.equal(
    b.state.enemy.debuffs.some((e) => e.stat === 'vuln_break'),
    false,
  )
  b.turn()
  assert.deepEqual(
    b.timeline().map((e) => [e.action, e.av, e.energy, e.sp]),
    [
      ['Q', 0, 5, 3],
      ['A+', 0, 25, 4],
    ],
  )
  assert.equal(b.state.enemy.toughness, 600 - 60 - 90)
  assert.equal(b.state.enemy.debuffs.find((e) => e.stat === 'vuln_break')?.value, 0.12)
  b.turn()
  assert.equal(b.timeline().at(-1).action, 'A')
  b.turn()
  b.turn()
  assert.equal(
    b.state.enemy.debuffs.some((e) => e.stat === 'vuln_break'),
    false,
  )
})

test('Gallagher E1, E4 and E6 distinguish energy, debuff duration, BE and efficiency', () => {
  const b = battle([member(gallagher, 6, { breakEffect: 0.2 })])
  const g = b.unit(0)
  close(g.unit.energy, 20)
  assert.equal(b.ctx.members[0].panel._bag.breakEffect, DATA.characters[gallagher].traceStats.breakEffect)
  close(g.stats().breakEffect, 0.2 + 0.2) // manual panel and the E6 combat effect
  g.cast('ult')
  close(b.state.enemy.toughness, 600 - 60 * 1.2)
  assert.equal(b.state.enemy.debuffs.find((e) => e.stat === 'vuln_break')?.remaining, 3)
})

// https://hsr.keqingmains.com/ruan-mei/ and https://www.prydwen.gg/star-rail/characters/ruan-mei
test('Ruan Mei casts a free Skill with technique only, gains energy at each turn start', () => {
  const r = member(ruan, 0, { energyRegen: 0.2 })
  r.policy.mode = 'basicOnly'
  const plain = battle([r])
  const buffed = battle([r], { techniques: true })
  assert.equal(plain.unit(0).stats().bag.weaknessBreakEfficiency || 0, 0)
  assert.equal(plain.state.units[0].energy, 0)
  assert.equal(buffed.state.units[0].energy, 36)
  assert.equal(buffed.state.sp, 3)
  assert.equal(buffed.unit(0).stats().bag.weaknessBreakEfficiency, 0.5)
  buffed.turn()
  buffed.turn()
  assert.equal(buffed.state.units[0].energy, 36 + 2 * (5 + 20) * 1.2)
  buffed.turn()
  assert.equal(buffed.unit(0).stats().bag.weaknessBreakEfficiency || 0, 0)
})

test('Ruan Mei E2 ATK and E4 BE activate only on a broken target and actual break', () => {
  const b = battle([member(ruan, 4), member(gallagher)], { enemy: { toughness: 30 } })
  const r = b.unit(0)
  const g = b.unit(1)
  close(r.stats().breakEffect, 0.2)
  close(g.stats().atk, 1800)
  g.cast('basic')
  close(r.stats().breakEffect, 1.2)
  const hit = g.cast('basic')
  close(hit.damage, (1800 + DATA.characters[gallagher].base.atk * 0.4) / 2, 0.05)
})

test('Ruan Mei ultimate alone does not delay recovery, a marked target is delayed once', () => {
  for (const marked of [false, true]) {
    const b = battle([member(ruan, 0, { spd: 30, breakEffect: 1.8 })], { enemy: { toughness: 30 } })
    const r = b.unit(0)
    r.cast('basic')
    r.cast('ult')
    if (marked) r.cast('basic')
    advance(b.state, b.ctx)
    const triggers = b.timeline().filter((e) => e.action === 'trigger')
    assert.equal(triggers.length, marked ? 1 : 0)
    assert.equal(b.state.enemy.broken, false)
    const turns = b
      .timeline()
      .filter((e) => e.action === 'enemy')
      .map((e) => e.av)
    // Freeze advances the next action 50%. At this particular BE,
    // Rebloom's delay also equals 50%, so verify the actual recovery.
    assert.deepEqual(turns, [125, 175, 275])
    const recovery = b.timeline().find((e) => e.action === 'enemy' && e.skillName.includes('恢复'))
    assert.equal(recovery.av, marked ? 175 : 125)
  }
})

test('Rebloom delays recovery independently of Freeze when another ally breaks with Fire', () => {
  for (const marked of [false, true]) {
    const b = battle([member(ruan, 0, { spd: 30, breakEffect: 1.8 }), member(gallagher, 0, { spd: 15 })], {
      enemy: { toughness: 30 },
    })
    b.unit(1).cast('basic')
    b.unit(0).cast('ult')
    if (marked) b.unit(0).cast('basic')
    advance(b.state, b.ctx)
    assert.deepEqual(
      b
        .timeline()
        .filter((e) => e.action === 'enemy')
        .map((e) => e.av),
      marked ? [125, 175, 275] : [125, 225, 325],
    )
  }
})

test('Only one offensive technique is used, after support techniques, regardless of slot order', () => {
  const team = [firefly, ruan, trailblazer, gallagher]
  for (const ids of [team, team.toReversed()]) {
    const b = battle(
      ids.map((id) => member(id)),
      { techniques: true, enemy: { weak: [] } },
    )
    assert.deepEqual(
      b
        .timeline()
        .filter((e) => e.action === 'T')
        .map((e) => e.charId),
      [ruan, firefly],
    )
    close(b.state.enemy.toughness, 600 - 60 * 1.5)
    close(b.unit(ids.indexOf(gallagher)).stats().breakEffect, 0.5)
    assert.equal(b.state.sp, 3)
  }
})

test('Only the selected initiator attacks when several offensive techniques are available', () => {
  for (const ids of [
    ['1106', gallagher, firefly],
    ['1106', gallagher],
  ]) {
    const b = battle(
      ids.map((id) => member(id)),
      { techniques: true },
    )
    assert.deepEqual(
      b
        .timeline()
        .filter((e) => e.action === 'T')
        .map((e) => e.charId),
      [ids.at(-1)],
    )
  }
})

test('Firefly conversion excludes Ruan Mei E2 hit-only ATK and converted Robin ATK', () => {
  const b = battle([member(firefly, 0, { breakEffect: 1 }), member(ruan, 2)], {
    enemy: { alwaysBroken: true },
  })
  const f = b.unit(0)
  f.cast('ult')
  f.addBuff({ key: 'rb:atk', stat: 'atk', value: 1000 })
  const attack = f.cast('enhancedSkill')
  const expectedAtk = 1800 + 1000 + DATA.characters[firefly].base.atk * 0.4
  close(f.stats().breakEffect, 1.45)
  close(attack.damage, (expectedAtk * (2 + 0.2 * 1.45)) / 2, 0.05)
})

test('Firefly keeps released Devour ATK for damage but does not convert borrowed ATK a second time', () => {
  const b = battle([member(firefly)], { enemy: { alwaysBroken: true } })
  const f = b.unit(0)
  f.addBuff({ key: 'devour:reward:1', stat: 'atk', value: 350 })
  f.addBuff({ key: 'devour:reward:2', stat: 'atk', value: 500 })
  f.addBuff({ key: 'flat', stat: 'atk', value: 100 })
  f.cast('basic')
  close(f.stats().atk, 2750)
  close(f.stats().breakEffect, 0.08)
})

test('Firefly E2 extra action stays in the same turn and cannot consume another buff turn', () => {
  const b = battle([member(firefly, 2)], { startEnergyPct: 1, enemy: { toughness: 135 } })
  const f = b.unit(0)
  f.addBuff({ key: 'timed', stat: 'critDmg', value: 0.1, duration: 2 })
  b.turn()
  b.turn()
  assert.equal(f.unit.turns, 1)
  assert.equal(f.getBuff('timed').remaining, 1)
})

test('A Firefly blast against already broken enemies converts toughness from at most two neighbors', () => {
  for (const [count, reduction] of [
    [1, 30],
    [2, 45],
    [3, 60],
    [5, 60],
  ]) {
    const b = battle([member(firefly, 0, { breakEffect: 1.75 })], { enemy: { count, alwaysBroken: true } })
    const f = b.unit(0)
    f.cast('ult')
    f.cast('enhancedSkill')
    close(b.state.byType.superBreak, 3767.5533 * (reduction / 10) * 1.5 * 3 * 1.2 * 0.5)
  }
})
