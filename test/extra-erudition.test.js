import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advance } from '../vendor/engine2/sim.js'
import { base, close, setup } from '../test-support/battle.js'

// https://hsr.keqingmains.com/argenti/
test('Argenti unlocks 90 Energy ult, preserves the excess and regenerates 3 Energy per distinct enemy', () => {
  const { st, ctx, logs } = setup([1302], { start: 0.6, enemy: { count: 3 }, policy: [{ ultMode: 'asap' }] })
  advance(st, ctx)
  assert.deepEqual(
    logs().map((e) => e.skillId),
    ['130203'],
  )
  close(logs()[0].damage, base * 1.6 * 3)
  close(st.units[0].energy, 108 + 6 - 90 + 5 + 3 * 3)
})

test('Argenti full ult hits all once, then exactly six times and returns Energy only for distinct targets', () => {
  for (const count of [1, 3, 5]) {
    const { st, ctx, logs } = setup([1302], { start: 1, enemy: { count }, policy: [{ ultMode: 'asap' }] })
    advance(st, ctx)
    assert.deepEqual(
      logs().map((e) => e.skillId),
      ['130214'],
    )
    close(st.byType.ult, base * (2.8 * count + 6 * 0.95))
    close(st.units[0].energy, 5 + count * 3)
    assert.equal(logs()[0].hits.length, 7)
  }
})

test('Argenti full ult uses the effective Ultimate level and the E6 DEF ignore', () => {
  const { st, ctx, logs } = setup([1302], { start: 1, gear: [{ eidolon: 6 }], policy: [{ ultMode: 'asap' }] })
  advance(st, ctx)
  close(logs()[0].hits[0].factors.base, 3024)
  close(logs()[0].hits[1].factors.base, 1026)
  close(logs()[0].hits[0].factors.def, 1 / 1.7)
})

test('Argenti charges Apotheosis from enemies hit and at turn start, with distinct E0 and E4 caps', () => {
  for (const eidolon of [0, 4]) {
    const { act, st, stats } = setup([1302], { enemy: { count: 5 }, gear: [{ eidolon }] })
    close(st.units[0].energy, 10)
    act()
    close(st.units[0].energy, 10 + 30 + 15)
    close(stats().critRate, eidolon ? 0.028 * 8 : 0.025 * 6)
    act()
    act()
    close(stats().critRate, eidolon ? 0.028 * 12 : 0.025 * 10)
    close(stats().critDmg, eidolon ? 0.5 + 0.04 * 12 : 0.5)
  }
})

test('Argenti technique and signature use the correct Energy basis', () => {
  const { st, ctx, logs } = setup([1302], {
    options: { techniques: true },
    start: 0.5,
    policy: [{ ultMode: 'asap' }],
    gear: [{ lightcone: { id: '23018', level: 80, superimposition: 1 } }],
  })
  close(st.units[0].energy, 107)
  advance(st, ctx)
  close(logs()[0].damage, base * 0.8)
  close(logs()[1].hits[0].factors.bonus, 1 + 0.0036 * 180)
})

test('Veil does not refund an SP when Argenti casts only the low-cost ult', () => {
  for (const start of [0.5, 1]) {
    const { st, ctx } = setup([1302], {
      start,
      sp: 2,
      policy: [{ ultMode: 'asap' }],
      gear: [{ lightcone: { id: '23037', level: 80, superimposition: 1 } }],
    })
    advance(st, ctx)
    close(st.sp, start === 1 ? 3 : 2)
  }
})

// https://www.prydwen.gg/star-rail/characters/qingque/
test('Qingque ultimate guarantees her next enhanced Basic with 72% ATK, but normal SP generation is absent', () => {
  const { cast, act, logs, stats, st } = setup([1201], { enemy: { count: 3 }, sp: 1 })
  cast('ult')
  const e = act('A+')
  const attack = logs()[1]
  const atk = attack.hits[0].factors.base / 2.4
  assert.ok(atk > 1000)
  close(attack.damage, atk * (2.4 + 2) * 0.45)
  assert.equal(attack.skillId, '120108')
  close(st.units[0].energy, 25)
  close(st.sp, 1)
  close(stats().spd, 100 + 9.8)
  close(e.av, 100)
})

test('Qingque draws two tiles per Skill, refunds the first SP once and does not end her turn', () => {
  const { act, logs, st } = setup([1201], { sp: 3, policy: [{ mode: 'auto' }] })
  act('E')
  assert.equal(st.custom[1201].tiles.length, 3)
  close(st.sp, 3)
  act('E')
  close(st.sp, 2)
  assert.equal(st.units[0].turns, 1)
  assert.deepEqual(
    logs().map((e) => e.av),
    [100, 100],
  )
  const next = act(st.custom[1201].hidden ? 'A+' : 'A')
  close(next.hits[0].factors.bonus, 1 + 0.38 * 2)
})

test('Qingque can cast her Ultimate inside her turn while retaining Skill stacks for both attacks', () => {
  const { act, cast, logs, st } = setup([1201], { sp: 1 })
  act('E')
  cast('ult')
  act('A+')
  for (const e of logs().slice(-2)) close(e.hits[0].factors.bonus, 1.38)
  close(st.sp, 1)
})

test('Qingque E6 refunds one SP on enhanced Basic and E1 boosts Ultimate', () => {
  const { cast, act, logs, st } = setup([1201], { sp: 2, gear: [{ eidolon: 6 }] })
  cast('ult')
  close(logs()[0].hits[0].factors.bonus, 1.1)
  act('A+')
  close(st.sp, 3)
})

test('Qingque techniques and ally turns contribute tiles, with the E2 Energy trigger', () => {
  const { act, st } = setup([1201, 1013], {
    options: { techniques: true },
    gear: [{ eidolon: 2 }],
    stats: [{}, { spd: 101 }],
  })
  assert.equal(st.custom[1201].tiles.length, 2)
  const energy = st.units[0].energy
  act()
  assert.equal(st.custom[1201].tiles.length, 3)
  close(st.units[0].energy, energy + 1)
})

test('Qingque reproducibly draws the same suits between runs and cannot spend SP indefinitely', () => {
  function rotation() {
    const { act, logs, st } = setup([1201], { sp: 5, gear: [{ eidolon: 6 }] })
    for (let i = 0; i < 8; i++) {
      act()
      if (logs().some((e) => e.action === 'A' || e.action === 'A+')) break
    }
    assert.ok(st.sp >= 0)
    assert.equal(st.units[0].turns, 1)
    assert.ok(logs().some((e) => e.action === 'A' || e.action === 'A+'))
    return logs().map((e) => [e.action, e.damage, e.sp])
  }
  assert.deepEqual(rotation(), rotation())
})

test('Qingque E4 duplicates the enhanced hit only once after six draws, with no extra SP and a 4-stack DMG cap', () => {
  const { act, logs, st, stats } = setup([1201], { gear: [{ eidolon: 4 }] })
  for (let i = 0; i < 6; i++) act('E')
  act('A+')
  const [main, fua] = logs().slice(-2)
  assert.equal(fua.action, 'F')
  close(fua.damage, main.damage)
  close(fua.hits[0].factors.bonus, 1 + 0.38 * 4)
  close(st.sp, 0)
  close(stats().bag.dmgBonus ?? 0, 0)
  close(st.units[0].energy, 20 + 7)
})

test('Today Is Another Peaceful Day grants 28% on Qingque and caps at 32% on Argenti', () => {
  for (const [id, bonus] of [
    [1201, 0.28],
    [1302, 0.32],
  ]) {
    const { cast, logs } = setup([id], {
      gear: [{ lightcone: { id: '21034', level: 80, superimposition: 1 } }],
    })
    cast('basic')
    close(logs()[0].hits[0].factors.bonus, 1 + bonus)
  }
})

test('Argenti full Ultimate counts six bounces for total reduction, two on the main target in expectation', () => {
  const { st, ctx, logs } = setup([1302], {
    start: 1,
    policy: [{ ultMode: 'asap' }],
    enemy: { count: 3, allowBreak: true, toughness: 300, weak: ['Physical'] },
  })
  advance(st, ctx)
  close(st.enemy.toughness, 300 - 60 - 2 * 15)
  close(logs()[0].toughnessReduced, 3 * 60 + 6 * 15)
})
