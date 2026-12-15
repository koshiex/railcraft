// Reference multipliers and triggers from https://hsr.keqingmains.com/acheron/
// and https://hsr.keqingmains.com/q/jiaoqiu-quickguide/ . At equal levels,
// 0 RES, 1000 ATK, no crit and unbroken, one ATK multiplier deals 450.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DATA, OVERRIDES, defaultMember } from '../vendor/engine2/index.js'
import {
  advance,
  applyDecision,
  buildContext,
  cloneState,
  hookApi,
  initialState,
  logToArray,
  startBattle,
} from '../vendor/engine2/sim.js'

const acheron = '1308'
const jiaoqiu = '1218'
const gallagher = '1301'
const pela = '1106'

function close(actual, expected, tolerance = 1e-7) {
  assert.ok(Math.abs(actual - expected) <= tolerance, 'got ' + actual + ', expected ' + expected)
}

function member(charId, eidolon = 0, cone, overrides = {}) {
  return {
    ...defaultMember(charId),
    eidolon,
    relics: null,
    lightcone: cone ? { id: cone, superimposition: 1 } : null,
    statOverrides: {
      atk: 1000,
      spd: 120,
      critRate: 0,
      critDmg: 0,
      energyRegen: 0,
      effectHitRate: 0,
      elementDmg: 0,
      ...overrides,
    },
    policy: { mode: 'basicOnly', ultMode: 'auto' },
  }
}

function battle(team, { enemy = {}, techniques = false, startEnergyPct = 0 } = {}) {
  const ctx = buildContext(
    DATA,
    {
      team,
      options: { techniques },
      battle: { cycles: 10, startSP: 5, startEnergyPct },
      enemy: {
        level: 80,
        spd: 100,
        toughness: 600,
        weak: [],
        res: { Fire: 0, Thunder: 0, Ice: 0 },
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
    passEnemies(n) {
      for (const u of state.units) u.nextAv = state.enemy.nextAv + 100 * (n - 1) + 1
      advance(state, ctx)
    },
    turn() {
      advance(state, ctx)
      applyDecision(state, ctx, state.pending.options[0])
    },
  }
}

test('Acheron ignores Energy, grants five Knots, and requires a real debuff from Pela', () => {
  const b = battle([member(acheron), member(pela)], { startEnergyPct: 1 })
  const a = b.unit(0),
    p = b.unit(1)
  assert.equal(a.unit.energy, 5)
  assert.deepEqual(a.custom.knots, [5])
  assert.equal(a.ultReady(), false)
  p.gainEnergy(10, 0)
  p.addBuff({ stat: 'energyPct', value: 1 }, 0)
  p.cast('skill')
  p.cast('basic')
  a.cast('basic')
  assert.equal(a.unit.energy, 5)
  p.cast('ult')
  assert.equal(a.unit.energy, 6)
  a.cast('skill')
  assert.equal(a.unit.energy, 7)
  assert.deepEqual(a.custom.knots, [7])
})

test('debuff refresh, break and multiple simultaneous applications only grant one per ability', () => {
  const b = battle([member(acheron), member(pela, 4, '21015')], {
    enemy: { count: 3, weak: ['Ice'], toughness: 60 },
  })
  const a = b.unit(0),
    p = b.unit(1)
  p.cast('skill')
  assert.equal(b.state.enemy.breaks, 1)
  assert.equal(a.unit.energy, 6)
  p.cast('basic')
  assert.equal(a.unit.energy, 6)
  p.cast('skill')
  assert.equal(a.unit.energy, 7)
  b.passEnemies(1)
  p.cast('basic')
  assert.deepEqual(a.custom.knots, [8, 0, 0])
})

test('Gallagher Besotted and Nectar Blitz are separate debuffs, plain attacks and healing are not', () => {
  const b = battle([member(acheron), member(gallagher)])
  const a = b.unit(0),
    g = b.unit(1)
  g.cast('basic')
  g.cast('skill')
  assert.equal(a.unit.energy, 5)
  g.cast('ult')
  g.cast('enhancedBasic')
  assert.equal(a.unit.energy, 7)
  assert.deepEqual(g.getBuff('gallagher:atk', 'enemy'), { stacks: 1, remaining: 2, value: 0.15 })
})

test('Along the Passing Shore supplies one Dream on hit, extra DMG on the first hit, no Dream on own Ultimate', () => {
  const b = battle([member(acheron, 0, '23024')], { enemy: { toughness: 105 } })
  const a = b.unit(0)
  assert.equal(a.stats().elementDmg, 0)
  close(a.cast('basic').damage, 450 * 1.24)
  assert.equal(a.unit.energy, 6)
  a.cast('skill')
  assert.equal(a.unit.energy, 8)
  a.cast('basic')
  assert.equal(a.ultReady(), true)
  const ult = a.cast('ult')
  close(ult.hits[0].factors.bonus, 1.48)
  assert.equal(b.state.enemy.breaks, 1)
  assert.equal(a.unit.energy, 0)
  assert.deepEqual(a.custom.knots, [0])
})

test('a Lightning Weakness Break alone can grant a Dream, independently from skill generation', () => {
  const b = battle([member(acheron)], { enemy: { toughness: 60, weak: ['Thunder'] } })
  b.unit(0).cast('skill')
  assert.equal(b.unit(0).unit.energy, 7)
})

test('Quadrivalent Ascendance banks three and a cloned search branch consumes only its own Knots', () => {
  const b = battle([member(acheron, 0, '23024')])
  const a = b.unit(0)
  for (let i = 0; i < 5; i++) a.cast('skill')
  assert.equal(a.unit.energy, 9)
  assert.equal(a.custom.overflow, 3)
  const copy = cloneState(b.state)
  const sibling = hookApi(copy, b.ctx, 0)
  sibling.castUlt()
  assert.deepEqual(sibling.custom.knots, [3])
  assert.equal(sibling.unit.energy, 3)
  assert.equal(sibling.custom.overflow, 0)
  assert.equal(a.unit.energy, 9)
  assert.deepEqual(a.custom.knots, [9])
})

test('Rainblades, Stygian Resurge and six bounces use level parameters, lasting Thunder Core and 35 omnibreak', () => {
  for (const [level, scale] of [
    [1, 0.6],
    [10, 1],
  ]) {
    const m = member(acheron)
    m.skillLevels.ult = level
    const b = battle([m], { enemy: { count: 3 } })
    const a = b.unit(0)
    for (let i = 0; i < 4; i++) a.cast('skill')
    const ult = a.cast('ult')
    assert.equal(ult.hits.length, 8)
    const main = 0.24 * scale,
      group = 0.6 * scale * 3
    const multiplier = (main + group) * (1 + 1.3 + 1.6) + (1.2 * scale * 3 + 6 * 0.25) * 1.9
    close(ult.damage, 450 * 1.2 * multiplier, 0.051)
    assert.equal(b.state.enemy.toughness, 600 - 35 * 3)
    close(a.cast('basic').damage, 450 * 1.9)
    assert.equal(b.state.enemy.toughness, 600 - 35 * 3)
    b.turn()
    b.turn()
    b.turn()
    close(a.cast('basic').damage, 450)
  }
})

test('Abyss is an independent multiplier and E2 requires one Nihility ally for the maximum', () => {
  for (const [e, others, factor] of [
    [0, [], 1],
    [0, [pela], 1.15],
    [0, [pela, jiaoqiu], 1.6],
    [2, [], 1],
    [2, [pela], 1.6],
  ]) {
    const b = battle([member(acheron, e, undefined, { elementDmg: 1 }), ...others.map((id) => member(id))])
    const a = b.unit(0)
    close(a.cast('basic').damage, 450 * 2 * factor)
    b.turn()
    assert.equal(a.unit.energy, e >= 2 ? 6 : 5)
  }
})

test('E1 needs a debuffed target, E6 transforms Basic and Skill to Ultimate damage and ignores weakness', () => {
  const a = battle([member(acheron, 1, undefined, { critDmg: 1 })]).unit(0)
  close(a.cast('basic').damage, 450)
  a.addDebuff({ stat: 'dummy', value: 1 })
  close(a.cast('basic').damage, 450 * 1.18)
  const b = battle([member(acheron, 6)])
  const basic = b.unit(0).cast('basic')
  assert.equal(basic.hits[0].type, 'ult')
  assert.equal(b.unit(0).cast('skill').hits[0].type, 'ult')
  assert.equal(b.state.enemy.toughness, 600 - 90)
  close(basic.hits[0].factors.res, 1.2)
  close(basic.hits[0].factors.vulnerability, 1.08)
})

test('Acheron attack technique and Jiaoqiu dimension coexist, no second initiating attack', () => {
  const b = battle([member(jiaoqiu), member(gallagher), member(acheron, 0, '23024'), member(pela)], {
    techniques: true,
  })
  assert.deepEqual(
    b
      .timeline()
      .filter((e) => e.action === 'T')
      .map((e) => e.charId),
    [jiaoqiu, acheron],
  )
  assert.equal(b.state.enemy.toughness, 600 - 60)
  const a = b.unit(2)
  assert.equal(a.unit.energy, 7)
  assert.equal(a.custom.overflow, 1)
  a.cast('skill')
  a.castUlt()
  assert.equal(a.unit.energy, 1)
})

test('Jiaoqiu grants 15 energy, one talent stack per attack and one additional on skill main', () => {
  const b = battle([member(acheron), member(jiaoqiu)], { enemy: { count: 4 } })
  const j = b.unit(1)
  assert.equal(j.unit.energy, 15)
  assert.equal(j.getBuff('jq:ash', 'enemy'), null)
  j.cast('basic')
  assert.equal(b.unit(0).unit.energy, 6)
  close(j.getBuff('jq:ash', 'enemy').value, 0.15)
  assert.deepEqual(
    b.state.enemy.dots.map((d) => d.stacks),
    [1],
  )
  j.cast('skill')
  assert.equal(j.unit.energy, 65)
  assert.equal(b.unit(0).unit.energy, 7)
  assert.deepEqual(
    b.state.enemy.dots.map((d) => d.stacks),
    [3, 1, 1],
  )
  close(j.getBuff('jq:ash', 'enemy').value, 0.25)
  j.cast('ult')
  assert.equal(j.unit.energy, 5)
  assert.deepEqual(
    b.state.enemy.dots.map((d) => d.stacks),
    [4, 4, 4, 4],
  )
  j.cast('skill')
  close(j.getBuff('jq:ash', 'enemy').value, 0.35)
  assert.deepEqual(
    b.state.enemy.dots.map((d) => d.stacks),
    [5, 5, 5, 4],
  )
})

test('Ashen Roast burns only affected targets at their own vulnerability, cannot crit, expires in two ticks', () => {
  const b = battle([member(jiaoqiu, 0, undefined, { critRate: 1, critDmg: 2 })], { enemy: { count: 5 } })
  const j = b.unit(0)
  j.cast('skill')
  b.passEnemies(3)
  const burn = 2 * 450 * 1.8 * (1.2 + 1.15 + 1.15)
  close(b.state.byType.dot, burn)
  assert.equal(b.state.enemy.dots.length, 0)
  assert.equal(j.getBuff('jq:ash', 'enemy'), null)
  j.cast('basic')
  close(j.getBuff('jq:ash', 'enemy').value, 0.15)
})

test('zone charges count enemy actions separately and distribute Knots before greedy Rainblade targeting', () => {
  const b = battle([member(acheron), member(jiaoqiu)], { enemy: { count: 3 } })
  const a = b.unit(0),
    j = b.unit(1)
  j.cast('ult')
  assert.equal(a.unit.energy, 6)
  b.passEnemies(1)
  assert.equal(a.unit.energy, 9)
  assert.deepEqual(a.custom.knots, [7, 1, 1])
  assert.equal(j.custom.charges, 3)
  const ult = a.cast('ult')
  // Removing 3,3,1 Knots yields 60%,60%,30% AoE. Leftover Knots disappear.
  close(ult.hits[1].factors.base, ult.hits[5].factors.base * 2)
  close(ult.hits[1].factors.vulnerability, 1.35)
  assert.deepEqual(a.custom.knots, [0, 0, 0])
})

test('zone is limited to six triggers, refreshes on recast, uses caster turns and triggers after normal recovery', () => {
  const b = battle([member(acheron), member(jiaoqiu)], { enemy: { count: 4 } })
  const a = b.unit(0),
    j = b.unit(1)
  j.cast('ult')
  b.passEnemies(4)
  assert.equal(j.custom.charges, 0)
  assert.equal(a.custom.overflow, 3)
  assert.equal(j.getBuff('jq:zone', 'enemy').remaining, 3)
  j.cast('ult')
  assert.equal(j.custom.charges, 6)
  const solo = battle([member(jiaoqiu)])
  solo.unit(0).cast('ult')
  solo.turn()
  solo.turn()
  solo.turn()
  assert.equal(solo.unit(0).getBuff('jq:zone', 'enemy'), null)
  const broken = battle([member(acheron), member(jiaoqiu)], { enemy: { weak: ['Fire'], toughness: 60 } })
  broken.unit(1).cast('ult')
  broken.passEnemies(1)
  assert.equal(broken.state.enemy.broken, false)
  assert.equal(broken.unit(1).custom.charges, 5)
  assert.equal(broken.unit(0).unit.energy, 7)
})

test('Jiaoqiu EHR conversion is discrete and caps at 140% EHR', () => {
  for (const [effectHitRate, atkPct] of [
    [0.94, 0],
    [0.95, 0.6],
    [1.1, 1.2],
    [1.399, 1.8],
    [1.4, 2.4],
    [2, 2.4],
  ]) {
    const j = battle([member(jiaoqiu, 0, undefined, { effectHitRate })]).unit(0)
    close(j.stats().bag.atkPct || 0, atkPct)
  }
})

test('Those Many Springs upgrades to Cornered after the attack and cannot refresh before expiry', () => {
  const b = battle([member(jiaoqiu, 0, '23029')])
  const j = b.unit(0)
  assert.equal(j.getBuff('jq:cornered', 'enemy'), null)
  const first = j.cast('basic')
  close(first.hits[0].factors.vulnerability, 1.15)
  close(j.getBuff('jq:cornered', 'enemy').value, 0.24)
  b.passEnemies(1)
  const second = j.cast('basic')
  close(second.hits[0].factors.vulnerability, 1.44)
  assert.equal(j.getBuff('jq:cornered', 'enemy').remaining, 1)
  b.passEnemies(1)
  assert.equal(j.getBuff('jq:cornered', 'enemy'), null)
})

test('Jiaoqiu eidolons double talent application, add 300% DoT, raise stack cap and shred RES', () => {
  const b = battle([member(jiaoqiu, 2)])
  const j = b.unit(0)
  j.cast('skill')
  assert.equal(b.state.enemy.dots[0].stacks, 3)
  b.passEnemies(1)
  close(b.state.byType.dot, 450 * 4.8 * 1.4 * 1.25)
  const e6 = battle([member(jiaoqiu, 6)]).unit(0)
  for (let i = 0; i < 4; i++) e6.cast('skill')
  assert.equal(e6.enemy().dots[0].stacks, 9)
  close(e6.getBuff('jq:res', 'enemy').value, 0.27)
  close(e6.getBuff('jq:ash', 'enemy').value, 0.165 + 8 * 0.055)
})

test('an attacking technique deals 200% ATK without the Abyss multiplier for Basic, Skill or Ultimate', () => {
  const b = battle([member(acheron), member(pela), member(jiaoqiu)], { techniques: true })
  close(b.timeline().find((e) => e.charId === acheron).damage, 900)
  for (const entry of b.timeline().filter((e) => e.action === 'T')) {
    assert.equal(entry.hits[0].type, 'technique')
  }
})

test('E6 Jiaoqiu Burn adjusts both vulnerability and resistance for each target', () => {
  const b = battle([member(jiaoqiu, 6)], { enemy: { count: 2 } })
  const j = b.unit(0)
  j.cast('skill')
  b.passEnemies(1)
  const main = (1 + 0.165 + 2 * 0.055) * 1.09
  const adjacent = (1 + 0.165 + 0.055) * 1.06
  close(b.state.byType.dot, 450 * 4.98 * 1.4 * (main + adjacent))
})

const ex1 = (eidolon = 0, cone) => ({ ...member(acheron, eidolon, cone), affinitive: true })
test('EX1 requires a teammate to attack a marked enemy. Once per Acheron turn, not once per target', () => {
  const b = battle([ex1(), member(pela), member('1204')], { enemy: { count: 3, weak: ['Thunder'] } })
  const a = b.unit(0),
    p = b.unit(1),
    j = b.unit(2)
  const follow = () => b.timeline().filter((x) => x.action === 'F' && x.charId === acheron)
  a.cast('basic')
  assert.equal(follow().length, 0)
  a.custom.knots = [0, 2, 3]
  p.cast('basic')
  assert.equal(follow().length, 0)
  j.cast('skill')
  assert.equal(follow().length, 1)
  const [f] = follow()
  assert.equal(f.hits.length, 7)
  assert.ok(f.hits.every((h) => h.type === 'ult'))
  close(f.damage, 450 * (3 * 3 + 6 * 0.8) * 1.15)
  assert.equal(f.energy, 6)
  assert.deepEqual(a.custom.knots, [0, 2, 4])
  j.cast('skill')
  assert.equal(follow().length, 1)
  b.turn()
  assert.equal(follow().length, 1)
  j.cast('skill')
  assert.equal(follow().length, 2)
})
test('EX1 Acheron uses Abyss, Ultimate and FUA damage. The bounces have no toughness and consume no Knots', () => {
  const b = battle([ex1(), member(pela), member(jiaoqiu)], { enemy: { weak: ['Thunder'] } })
  const a = b.unit(0)
  a.addBuff({ key: 'u', stat: 'dmgBonus_ult', value: 0.2 })
  a.addBuff({ key: 'f', stat: 'dmgBonus_fua', value: 0.4 })
  const before = b.state.enemy.toughness
  b.unit(1).cast('basic')
  const f = b.timeline().at(-1)
  assert.equal(f.action, 'F')
  close(f.damage, 450 * 7.8 * 1.6 * (1 + 0.2 + 0.4))
  close(before - b.state.enemy.toughness, 30)
  assert.equal(a.custom.dreams, 6)
  assert.deepEqual(a.custom.knots, [6])
  assert.equal(a.getBuff('ach:core'), null)
})
test('EX1 Acheron accumulates overflow independently of the signature debuff, with no real Ultimate cast', () => {
  const b = battle([ex1(0, '23024'), member(pela)])
  const a = b.unit(0)
  a.custom.knots = [9]
  a.custom.dreams = 9
  a.setEnergy(9)
  b.unit(1).cast('basic')
  assert.equal(a.custom.overflow, 2)
  assert.equal(a.custom.dreams, 9)
  assert.deepEqual(a.custom.knots, [9])
  assert.equal(a.ultReady(), true)
})
