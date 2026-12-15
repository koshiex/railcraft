import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../test-support/battle.js'

test('a split hit has the same total as a single hit and credits exact damage to all entries', () => {
  const single = setup([1102], { stats: [{ atk: 1000.093 }] })
  const p = single.cast('basic')
  const split = setup([1102], { stats: [{ atk: 1000.093 }] })
  split.ctx.members[0].skills.basic.toughness = { main: 30, parts: Array(12).fill(1 / 12) }
  const q = split.cast('basic')
  assert.equal(q.hits.length, 12)
  const exact = 1000.093 * 0.5 * 0.9
  assert.ok(Math.abs(q.damage - p.damage) < 1e-8, q.damage + ' vs ' + p.damage)
  assert.ok(Math.abs(q.damage - exact) < 1e-8)
  assert.ok(Math.abs(q.hits.reduce((s, h) => s + h.dmg, 0) - exact) < 1e-8)
  assert.ok(Math.abs(q.damage - split.st.units[0].dmg) < 1e-8)
})
