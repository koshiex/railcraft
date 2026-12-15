import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, close } from '../test-support/battle.js'
import { cloneState, combatStats, hookApi } from '../vendor/engine2/sim.js'

test('Unchanged raw stats are reused only for one combatant, including repeated reads inside an action', () => {
  const { ctx, st, stats } = setup([1105, 1106])
  const a = hookApi(st, ctx, 0)
  const first = stats()
  assert.equal(stats(), first)
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.bag) && Object.isFrozen(first.dmgBonus))
  assert.notEqual(stats(1), first)
  const bonus = { key: 'help', stat: 'dmgBonus', maxStacks: 2, value: 0.1 }
  a.addBuff(bonus)
  const second = stats()
  close(first.dmgBonus.all ?? 0, 0)
  close(second.elementDmg, 0.1)
  a.addBuff(bonus)
  close(stats().elementDmg, 0.2)
  a.addBuff({ ...bonus, value: 0.23 })
  close(stats().elementDmg, 0.46)
  close(second.elementDmg, 0.1)
  const copy = cloneState(st)
  const alternate = hookApi(copy, ctx, 0)
  alternate.removeBuff('help')
  close(alternate.stats().elementDmg, 0)
  close(stats().elementDmg, 0.46)
  a.removeBuff('help')
  close(stats().elementDmg, 0)
})
test('A gear condition can change on a hit, owner, enemy or position without any change to the recipient buffs', () => {
  const { st, ctx, stats } = setup([1105, 1106], { enemy: { count: 2 } })
  const partner = hookApi(st, ctx, 1)
  ctx.scaling = [
    {
      index: 1,
      team: true,
      stat: 'dmgBonus',
      value: 0.25,
      factor: (s, ctx, enemy, i, state, source, p) =>
        s.critRate >= 0.25 && (p === 1 || state.enemy.broken) ? 1 : 0,
    },
  ]
  close(stats().elementDmg, 0)
  close(combatStats(st, ctx, 0, 1).elementDmg, 0)
  partner.addBuff({ key: 'x', stat: 'critRate', value: 0.25 })
  const side = combatStats(st, ctx, 0, 1)
  close(side.elementDmg, 0.25)
  close(stats().elementDmg, 0)
  st.enemy.broken = true
  close(stats().elementDmg, 0.25)
  close(stats().elementDmg, 0.25)
  partner.removeBuff('x')
  close(stats().elementDmg, 0)
  close(side.elementDmg, 0.25)
  ctx.scaling = []
  close(stats().elementDmg, 0)
})
test('Replacing a stat on the same buff or crossing a branch boundary invalidates only that view', () => {
  const { st, stats } = setup([1105])
  const b = { key: 'private', value: 0.2, stacks: 1, stat: 'critRate' }
  st.units[0].buffs.push(b)
  close(stats().critRate, 0.2)
  b.stat = 'critDmg'
  close(stats().critRate, 0)
  close(stats().critDmg, 0.7)
  b.stacks = 2
  close(stats().critDmg, 0.9)
  st.units[0].buffs = [{ ...b, value: 0.1 }]
  close(stats().critDmg, 0.7)
})
