import test from 'node:test'
import assert from 'node:assert/strict'
import { close, setup } from '../test-support/battle.js'
import { initialState, startBattle, castSkill, hookApi } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'

// https://www.prydwen.gg/star-rail/characters/march-7th-swordmaster/
// StarRailRes skills 122408 and 122403.
function scenario(critMode = 'never', cone = false) {
  const { ctx } = setup([1224, 1305], {
    policy: [{ buffTarget: 1 }],
    options: { critMode, details: true },
    stats: [{ critRate: 0.5, effectHitRate: 2 }],
    enemy: { weak: ['Imaginary'], allowBreak: true, toughness: 9999, effectRes: 1 },
    gear: cone ? [{ lightcone: { id: '23012', superimposition: 1 } }] : [],
  })
  return (index) => {
    const st = initialState(ctx)
    if (index !== null) st.rng = randomState(59012, index)
    startBattle(st, ctx)
    const cast = (slot, i = 0) => castSkill(st, ctx, i, ctx.members[i].skills[slot], slot)
    const api = hookApi(st, ctx, 0)
    cast('skill')
    return {
      st,
      cast,
      api,
      charge() {
        for (let i = 0; i < 7; i++) cast('basic', 1)
      },
    }
  }
}

test('Hunt March makes independent fixed checks until her first failure, paying out complete paired hits only', () => {
  const make = scenario()
  for (const fortified of [false, true]) {
    const guaranteed = fortified ? 5 : 3
    const chance = fortified ? 0.8 : 0.6
    const seen = new Set()
    let sum = 0
    for (let index = 0; index < 256; index++) {
      const b = make(index)
      if (fortified) b.cast('ult')
      b.charge()
      const prior = b.st.units[0].energy
      const sp = b.st.sp
      const e = b.cast('enhancedBasic')
      const checks = e.checks?.filter((c) => c.kind.includes('Март 7')) ?? []
      assert.ok(checks.length >= 1 && checks.length <= 3)
      for (const c of checks) close(c.chance, chance)
      assert.ok(checks.slice(0, -1).every((c) => c.success))
      if (checks.length < 3) assert.equal(checks.at(-1).success, false)
      const n = guaranteed + checks.filter((c) => c.success).length
      seen.add(n)
      sum += n
      assert.equal(e.hits.length, 2 * n)
      assert.equal(e.hits.filter((h) => h.type === 'basic').length, n)
      assert.equal(e.hits.filter((h) => h.type === 'additional').length, n)
      assert.ok(e.hits.every((h) => h.factors.rolls === 1))
      close(e.damage, n * 1000 * 1.8 * 0.5 * 0.9)
      close(e.toughnessReduced, n * 15)
      close(b.st.units[0].energy - prior, 30)
      close(b.st.sp, sp)
      close(b.api.custom.charge, 0)
    }
    assert.deepEqual([...seen].sort(), [guaranteed, guaranteed + 1, guaranteed + 2, guaranteed + 3])
    const expected = guaranteed + chance + chance ** 2 + chance ** 3
    assert.ok(Math.abs(sum / 256 - expected) < 0.2)
    const fixed = make(null)
    if (fortified) fixed.cast('ult')
    fixed.charge()
    close(fixed.cast('enhancedBasic').damage, expected * 1000 * 1.8 * 0.5 * 0.9)
  }
})

test('Hunt March Ultimate improves exactly one enhanced attack. A failed extra chain does not lock the next use', () => {
  const b = scenario()(0)
  b.cast('ult')
  for (const chance of [0.8, 0.6]) {
    b.charge()
    const e = b.cast('enhancedBasic')
    const checks = e.checks.filter((c) => c.kind.includes('Март 7'))
    assert.ok(checks.length)
    close(checks[0].chance, chance)
  }
})

test('Sleep Like the Dead only responds to observed missed basic crits, never Shifu additional damage', () => {
  const make = scenario('expected', true)
  const cases = new Set()
  for (let index = 0; index < 128; index++) {
    const b = make(index)
    if (index % 2) b.charge()
    const e = b.cast(index % 2 ? 'enhancedBasic' : 'basic')
    const failed = (type) => e.hits.some((h) => h.type === type && !h.factors.critCount)
    const trigger = failed('basic')
    cases.add([trigger, failed('additional')].join())
    close(b.api.stats().critRate, trigger ? 0.86 : 0.5)
    close(b.api.custom.cooldown, trigger ? 3 : 0)
  }
  assert.equal(cases.size, 4)
})
