import { test } from 'node:test'
import assert from 'node:assert/strict'
import { summarize, reach, compareMembers } from '../web/comparison.ts'
import { run } from '../server/model.js'
import { presets } from '../server/catalog.js'

test('team milestones use actual action timestamps, including zero AV, and remove bulky hit records', () => {
  const timeline = [
    { damage: 25, av: 0, cycle: 0, hits: [{}] },
    { damage: 0, av: 92, cycle: 0 },
    { damage: 24.8, av: 150, cycle: 0 },
    { damage: 50.2, av: 151.5, cycle: 1 },
  ]
  const result = summarize({ timeline, total: 100 })
  assert.deepEqual(reach(result, 25), { av: 0, cycle: 0, damage: 25 })
  assert.equal(reach(result, 49).av, 150)
  assert.equal(reach(result, 50).cycle, 1)
  assert.equal(reach(result, 100).av, 151.5)
  assert.equal(reach(result, 101), undefined)
  assert.ok(!('timeline' in result))
})
test('member comparison follows identity across swaps and accounts for every change in team damage', () => {
  const p = structuredClone(presets[0].profile)
  const next = structuredClone(p)
  next.team = [p.team[1], p.team[0], presets[1].profile.team[1]]
  const a = summarize(run(p)),
    b = summarize(run(next))
  const rows = compareMembers(a, b)
  assert.equal(rows.length, 5)
  assert.equal(rows.find((t) => t.charId === p.team[0].charId).beforeIndex, 0)
  assert.equal(rows.find((t) => t.charId === p.team[0].charId).afterIndex, 1)
  assert.equal(rows.filter((t) => t.afterIndex === -1).length, 2)
  assert.equal(rows.filter((t) => t.beforeIndex === -1).length, 1)
  assert.ok(Math.abs(rows.reduce((n, t) => n + t.delta, 0) - (b.total - a.total)) < 0.4)
})

test('the compact summary preserves lethal-hit timing separately from progress', () => {
  const byMember = [{ charId: '1015', received: { firstLethal: 0 } }]
  const row = summarize({ timeline: [], total: 0, byMember })
  assert.deepEqual(row.firstLethal, { charId: '1015', av: 0 })
  assert.deepEqual(row.points, [])
})
