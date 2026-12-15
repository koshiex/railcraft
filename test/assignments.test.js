import assert from 'node:assert/strict'
import test from 'node:test'
import { assignments } from '../web/assignments.ts'

test('single-slot assignment scores, tie ranks and completeness agree with independent exhaustive enumeration', () => {
  let seed = 4472
  const choose = (n) => Math.floor(((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296) * n)
  for (let n = 0; n < 160; n++) {
    const buckets = Array.from({ length: 2 + choose(3) }, () =>
      Array.from({ length: 1 + choose(7) }, (_, id) => ({ piece: { id }, score: choose(5) })).sort(
        (a, b) => b.score - a.score,
      ),
    )
    const expected = []
    function visit(items = [], score = 0, rank = 0) {
      if (items.length === buckets.length) {
        expected.push({ items, score, rank })
        return
      }
      for (const [i, item] of buckets[items.length].entries())
        if (!items.some((p) => p.id === item.piece.id))
          visit([...items, item.piece], score + item.score, rank + i)
    }
    visit()
    const rows = [...assignments(buckets)]
    const order = (a, b) => b.score - a.score || a.rank - b.rank
    const key = (x) => x.items.map((p) => p.id).join(',')
    const sorted = (a, b) => order(a, b) || key(a).localeCompare(key(b))
    assert.ok(rows.every((v, i) => !i || order(rows[i - 1], v) <= 0))
    assert.deepEqual(rows.sort(sorted), expected.sort(sorted))
  }
})
test('two late players competing for the same standout piece do not open all pairs for earlier players', () => {
  let reads = 0
  const candidates = Array.from({ length: 160 }, (_, id) => ({ id }))
  const list = (best) =>
    candidates.map((piece) => ({
      piece,
      get score() {
        reads++
        return piece.id === best ? 100 : 0
      },
    }))
  const one = assignments([list(-1), list(-1), list(0), list(0)]).next().value
  assert.equal(one.score, 100)
  assert.equal(new Set(one.items).size, 4)
  assert.ok(reads < 5000, 'score reads ' + reads)
})
