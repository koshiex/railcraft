import assert from 'node:assert/strict'
import test from 'node:test'
import { combined } from '../web/floor.ts'
import { finalists, depths, searchDefaults } from '../web/account-search.ts'
import { orderWithSamples, summarizeNode, summarizePair } from '../web/floor-series.ts'

function row(id, time, danger = false) {
  const side = {
    spentCycles: time,
    reachedAt: time === null ? null : time * 100,
    progress: time === null ? 0.9 : 1,
  }
  const node = (suffix) => ({ profile: { team: [{ charId: id + suffix }] } })
  return {
    left: node('a'),
    right: node('b'),
    score: combined({ ...side, firstLethal: danger ? {} : undefined }, side),
  }
}
test('automatic repeats include the safe leader and a fast risky alternative, with different teams before redundant outfits', () => {
  const list = [
    row('a', 2),
    row('a', 2),
    row('a', 3),
    row('b', 3),
    row('c', 4),
    row('d', null),
    row('e', 1, true),
    row('f', 2, true),
  ]
  assert.equal(searchDefaults.stability, true)
  const top = finalists(list, 4)
  assert.equal(top.length, 4)
  assert.ok(top.includes(list[0]))
  assert.ok(top.includes(list[3]))
  assert.ok(top.includes(list[6]))
  assert.equal(new Set(top.map((t) => t.left.profile.team[0].charId)).size, 4)
  assert.deepEqual(finalists(list, depths.normal.finalists), list)
  assert.deepEqual(finalists([], 4), [])
  assert.deepEqual(finalists(list.slice(0, 3), 2), list.slice(0, 2))
})
test('a sparse replay ranking preserves the baseline and never treats an untested combination as a measured loss', () => {
  const rows = [row('a', 2), row('b', 3), row('c', 4), row('e', 1, true)]
  const sample = (cycles) =>
    summarizePair(summarizeNode({ spentCycles: cycles }), summarizeNode({ spentCycles: [1, 1, 1] }))
  const samples = new Map([
    [rows[0], sample([null, null, null])],
    [rows[3], sample([null, 1, 2])],
  ])
  const cloned = structuredClone({ rows, samples })
  assert.equal(cloned.samples.get(cloned.rows[3]).firstSuccess, 2)
  assert.deepEqual(orderWithSamples(cloned.rows, cloned.samples), [rows[3], rows[0], rows[1], rows[2]])
  assert.deepEqual(cloned.rows, rows)
  assert.equal(cloned.samples.get(cloned.rows[0]).firstSuccess, null)
  assert.equal(cloned.samples.has(cloned.rows[1]), false)
})
