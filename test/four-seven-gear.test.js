import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { hookApi, advance } from '../vendor/engine2/sim.js'
const set = (k) => ({ relics: { [+k > 300 ? 'set2' : 'set4']: k, mainStats: {}, subStats: {} } })
test('Navigator: skill and ultimate stacks increase on entry and skills, and deplete on turn start and ultimates', () => {
  const { cast, st, ctx } = setup([1102], { gear: [set('131')] })
  close(cast('skill').hits[0].factors.bonus, 1.36)
  close(cast('skill').hits[0].factors.bonus, 1.54)
  advance(st, ctx)
  close(hookApi(st, ctx, 0).stats().bag.dmgBonus_skill, 0.36)
  cast('ult')
  close(hookApi(st, ctx, 0).stats().bag.dmgBonus_skill, 0.18)
})
test('Smith: only a defense-shredded target grants CD, only the wearer can apply the 15% team bonus', () => {
  const { st, ctx, stats } = setup([1102, 1009], { gear: [set('132')] })
  const owner = hookApi(st, ctx, 0)
  const ally = hookApi(st, ctx, 1)
  close(stats().critDmg, 0.5)
  close(stats(1).elementDmg, 0.18)
  ally.addDebuff({ key: 'def:ally', stat: 'defShred', value: 0.2 })
  close(stats().critDmg, 0.78)
  close(stats(1).elementDmg, 0.18)
  owner.addDebuff({ key: 'def:owner', stat: 'defShred', value: 0.2 })
  close(stats(1).elementDmg, 0.33)
  owner.addDebuff({ key: 'def:owner', stat: 'defShred', value: 0.2 })
  close(stats(1).elementDmg, 0.33)
})
test('Fallen Star Anchorage requires two Trailblaze Companions including the wearer', () => {
  for (const [ids, valid] of [
    [[1002, 1009], false],
    [[1009, 1002, 1004], false],
    [[1002, 1004], true],
    [[8008, 1413], true],
    [[1313, 1224], true],
  ]) {
    const { stats } = setup(ids, { gear: [set('327')] })
    close(stats().critDmg, 0.5 + (valid ? 0.32 : 0))
  }
})
test('SP listener sees only actual changes and distinguishes spent SP from a refund', () => {
  const { st, ctx, cast } = setup([1102], { sp: 5 })
  const log = []
  ctx.spListeners = [ctx.members[0]]
  ctx.members[0].hooks = {
    ...ctx.members[0].hooks,
    onSPChange: ({ actor, amount, previousSP }) => log.push([actor, amount, previousSP]),
  }
  cast('basic')
  cast('skill')
  const unit = hookApi(st, ctx, 0)
  unit.gainSP(3)
  unit.addBuff({ stat: 'spFlat', value: -2 }, 'team')
  assert.deepEqual(log, [
    [0, -1, 5],
    [0, 1, 4],
    [0, -2, 5],
  ])
})
