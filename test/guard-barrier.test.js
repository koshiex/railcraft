import assert from 'node:assert/strict'
import test from 'node:test'
import { base, setup, close } from '../test-support/battle.js'
import { advance, logToArray, castSkill } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'

// 100402003 AllTeammate, 210030204 BlockDamageExcludeDot + MuteBreak.
// https://honkai-star-rail.fandom.com/wiki/Gepard_(Boss)
function scene(finite = true, id = 1106, eidolon = 0) {
  const enemy = {
    name: 'Гепард',
    level: 80,
    attackId: 1004020,
    spd: 100,
    toughness: 540,
    mode: 'normal',
    attacks: 'auto',
    allowBreak: true,
    weak: ['Ice'],
  }
  const f = setup([id], {
    enemy: finite
      ? { ...enemy, defeatAll: true, maxHp: 1e6 }
      : { ...enemy, count: 2, attackId: undefined, sides: [{ ...enemy }] },
    cycles: 6,
    stats: [{ spd: 10, hp: 1e6, def: 1200 }],
    gear: [{ eidolon }],
  })
  f.st.units[0].nextAv = 215
  advance(f.st, f.ctx)
  const log = logToArray(f.st.log)
  const shield = log.find((e) => e.enemyMove?.id === 100402003)?.enemyMove?.barriers
  const view = finite ? combatView(f.st, f.ctx) : f.ctx
  return { ...f, view, shield }
}
test('Garrison blocks one complete attack on the summoned cannoneer but not on Gepard himself', () => {
  const { st, ctx, view, shield } = scene()
  assert.equal(view.foes[1].cfg.attackId, 1002030)
  assert.deepEqual(shield, [1])
  const a = st.enemy.toughness,
    b = st.enemy.sides[0].toughness
  const hit = { dmgType: 'basic', element: 'Ice', scaling: 'atk', mult: 1, target: 'aoe' }
  const skill = { ...ctx.members[0].skills.basic, hits: [hit, hit], toughness: { aoe: 30 } }
  const strike = () => castSkill(st, ctx, 0, skill, 'A')
  const e = strike()
  assert.deepEqual(e.barriers, [1])
  close(e.damage, base * 2)
  assert.ok(st.enemy.toughness < a)
  assert.equal(st.enemy.sides[0].toughness, b)
  assert.ok(strike().damage > e.damage)
})
test('a side Gepard protects the other position even without a finite encounter', () => {
  const f = scene(false, 1105)
  assert.deepEqual(f.shield, [0])
  const dot = { dmgType: 'dot', element: 'Fire', scaling: 'atk', mult: 1, target: 'single', _instant: true }
  const skill = { ...f.ctx.members[0].skills.basic, hits: [dot], toughness: {} }
  assert.ok(castSkill(f.st, f.ctx, 0, skill, 'A').damage > 0)
  assert.equal(f.cast('basic').damage, 0)
  assert.ok(f.cast('basic').damage > 0)
})
test('Pela’s A6 applies to the next attack only and E2 also changes the turn clock', () => {
  for (const eidolon of [0, 2]) {
    const f = scene(false, 1106, eidolon)
    assert.equal(f.ctx.members[0].skills.basic.params[0], 1) // trace 6
    const start = f.stats().spd
    const e = f.cast('skill')
    assert.deepEqual(e.dispelled, [0])
    close(e.damage, base * 2.1)
    assert.equal(f.stats().spd > start, eidolon === 2)
    if (eidolon === 2) assert.equal(f.st.units[0].buffs.find((b) => b.key === 'pela:haste')?.remaining, 2)
    close(f.cast('basic').damage, base * 1.2)
    close(f.cast('basic').damage, base)
    close(f.cast('skill').damage, base * 2.1)
    close(f.cast('basic').damage, base)
  }
})
test('Luocha strips every existing barrier before the damage', () => {
  const f = scene(true, 1203)
  const e = f.cast('ult')
  assert.deepEqual(e.dispelled, [1])
  assert.equal(e.barriers, undefined)
  assert.ok(f.st.enemy.sides[0].damage > 0)
})
