import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog, presets } from '../server/catalog.js'
import { clearNode, rank, run } from '../server/model.js'
import { trials, attempt } from '../server/trials.js'
import { paired, comparisonMean } from '../web/series.ts'
import { rankingScore, rankOrder } from '../shared/objective.js'
import { withNode } from '../shared/hall.js'
function profiles() {
  const team = structuredClone(presets[1].profile)
  team.team[3] = structuredClone(presets[5].profile.team[3])
  team.team[3].eidolon = 5
  team.team[3].policy.buffTarget = null
  team.options.beamWidth = 4
  team.battle.cycles = 2
  const p = withNode(team, catalog.stages, '11.1')
  const q = structuredClone(p)
  q.team[3].eidolon = 6
  return [p, q]
}
test('An unfinished 11.1 ranks Aha E6 by actual lost HP, consistently with the full Hall', () => {
  const [p, q] = profiles()
  // Isolate occupied HP from incoming damage and energy-driven changes of rotation.
  p.enemy.attacks = q.enemy.attacks = 'off'
  const [x, y] = [p, q].map(clearNode)
  assert.equal(y.spentCycles, null)
  assert.ok(y.progress > x.progress)
  assert.ok(y.entryLoss > 0)
  const r = run(q)
  const required = r.byTarget.filter((t) => !t.minion)
  const others = r.byTarget.filter((t) => t.minion)
  assert.equal(required.length, 3)
  assert.ok(others.some((t) => t.hpLeft > 0))
  assert.ok(Math.abs(y.minionDamage - others.reduce((n, t) => n + t.effective, 0)) < 0.51)
  const removed = y.hp - required.reduce((a, t) => a + t.hpLeft, 0)
  assert.ok(Math.abs(rankingScore(r) - removed) < 0.21)
  assert.ok(Math.abs(y.progress * y.hp - rankingScore(r)) < 0.11)
  assert.equal(Math.round((y.effective + r.reinforcements.overkill) * 10), Math.round(r.total * 10))
  const { rows } = rank(p, 3, [q.team[3]])
  assert.equal(rows[0].index, 0)
  assert.ok(rows[0].delta > 0)
  assert.equal(rankingScore(rows[0]), rankingScore(r))
  assert.ok(rankOrder(run(p), r) > 0)
})
test('The finite trial distribution, replay and paired wins include occupied HP, never overkill', () => {
  const [p, q] = profiles()
  const seed = 20261214
  const input = { seed, iterations: 12 }
  const [one, two] = [p, q].map((profile) => trials({ ...input, profile }))
  const measured = [p, q].map((profile, j) => {
    const s = j ? two : one
    const amounts = s.totals.map((_, index) => {
      const r = attempt({ profile, index, seed })
      const { effective, entryLoss = 0, selfLoss = 0, minionDamage } = r.reinforcements
      const value = rankingScore(r)
      const mandatory = r.byTarget.slice(0, 3)
      const actual = mandatory.reduce(
        (sum, t) => sum + t.effective + (t.debt?.entryLoss ?? 0) + (t.selfLoss ?? 0),
        0,
      )
      assert.ok(Math.abs(value - actual) < 0.36)
      assert.ok(Math.abs(value - effective + minionDamage - entryLoss - selfLoss) < 0.16)
      return value
    })
    assert.deepEqual(s.reinforcements.removedHP, amounts)
    const sorted = amounts.toSorted((a, b) => a - b)
    assert.equal(s.reinforcements.removedP10, sorted[1])
    assert.equal(s.reinforcements.removedP90, sorted[10])
    assert.equal(
      comparisonMean(s),
      Math.round((amounts.reduce((a, b) => a + b, 0) * 100) / amounts.length) / 100,
    )
    return amounts
  })
  const pair = paired(one, two)
  assert.equal(pair.wins, measured[1].filter((v, i) => v > measured[0][i]).length)
  assert.ok(pair.delta > 0)
})
test('Finite comparison includes enemy self-costs, while endless reinforcements retain the damage benchmark', () => {
  const s = { effective: 600, entryLoss: 200, selfLoss: 150, overkill: 1700 }
  assert.equal(rankingScore({ reinforcements: { ...s, finite: true } }), 950)
  assert.equal(rankingScore({ reinforcements: s }), 600)
  assert.equal(rankingScore({ total: 2300 }), 2300)
})
