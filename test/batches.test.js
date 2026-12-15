import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rankBatches } from '../web/batch.ts'
import { presets } from '../server/catalog.js'
const p = presets[0].profile
const members = Array.from({ length: 87 }, (_, i) => ({ ...p.team[0], statOverrides: { spd: 100 + i } }))
test('rank batches merge out of order with one baseline, bounded workers and stable tied indices', async () => {
  let busy = 0,
    peak = 0
  const progress = []
  const execute = async ({ mode, variants }) => {
    assert.equal(mode, 'lineup')
    peak = Math.max(peak, ++busy)
    await new Promise((resolve) => setTimeout(resolve, variants[0].statOverrides.spd === 100 ? 25 : 1))
    busy--
    return {
      baseline: 42,
      rows: [
        { index: -1, total: 42 },
        ...variants.map((x, index) => ({ index, total: x.statOverrides.spd % 3 })),
      ],
    }
  }
  const out = await rankBatches(p, 0, members, 'lineup', new AbortController().signal, execute, (n) =>
    progress.push(n),
  )
  assert.equal(peak, 2)
  assert.equal(progress.at(-1), members.length)
  assert.deepEqual(
    progress,
    [...progress].sort((a, b) => a - b),
  )
  assert.equal(out.rows.length, 88)
  assert.equal(new Set(out.rows.map((r) => r.index)).size, 88)
  assert.deepEqual(
    out.rows.slice(0, 5).map((x) => x.index),
    [-1, 1, 4, 7, 10],
  )
})
test('cancel stops starting requests, publishing progress and returning stale results', async () => {
  const c = new AbortController()
  let calls = 0
  const execute = async () => {
    calls++
    c.abort()
    return { baseline: 1, rows: [] }
  }
  await assert.rejects(
    rankBatches(p, 0, members, 'gear', c.signal, execute, () => assert.fail()),
    { name: 'AbortError' },
  )
  assert.equal(calls, 1)
})
