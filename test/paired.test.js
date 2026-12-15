import { test } from 'node:test'
import assert from 'node:assert/strict'
import { paired, runComparison } from '../web/series.ts'
import { presets } from '../server/catalog.js'
import { trials, attempt } from '../server/trials.js'
import { run } from '../server/model.js'

const p = presets[0].profile
const controller = () => new AbortController()
const sample = (totals, reachedAt) => ({ totals, reachedAt })
test('paired difference removes shared variation and uses sample standard error, including tied results', () => {
  const base = sample([20, 5000, 14, 1800])
  const same = paired(base, base)
  assert.deepEqual(same, { delta: 0, error: 0, wins: 0, ties: 4 })
  const better = paired(base, sample([22, 5002, 16, 1802]))
  assert.deepEqual(better, { delta: 2, error: 0, wins: 4, ties: 0 })
  const mixed = paired(base, sample([16, 5000, 18, 1804]))
  assert.equal(mixed.delta, 1)
  assert.ok(Math.abs(mixed.error - Math.sqrt((25 + 1 + 9 + 9) / 3 / 4)) < 1e-10)
  assert.equal(mixed.wins, 2)
  assert.equal(mixed.ties, 1)
})
test('earliest reached AV wins a pair, with zero as a valid time. Ties and misses use damage', () => {
  const base = sample([11, 0, 11, 50, 40], [20, null, 10, 0, 10])
  const other = sample([10, 3, 11, 30, 8], [0, null, 10, 2, null])
  const r = paired(base, other)
  assert.equal(r.wins, 2)
  assert.equal(r.ties, 1)
  assert.equal(r.reached, 3)
  assert.equal(r.averageAV, 4)
  assert.equal(paired(base, sample([0, 0, 0, 0, 0], Array(5).fill(null))).averageAV, null)
})

const fakeSeries = (seed, totals, reachedAt) => ({
  model: 'version',
  release: '4.7',
  seed,
  iterations: totals.length,
  totals,
  reachedAt,
  targetDamage: reachedAt ? 100 : undefined,
  baseline: 100,
  mean: totals.reduce((s, n) => s + n) / totals.length,
})
const names = ['Current', 'Low', 'High', 'Most', 'Never']
const inputs = names.map((name, i) => ({ name, team: presets[i].profile.team, baseline: 100 }))
test('a target ranks success frequency then average time conditional on success then mean damage', async () => {
  const byTeam = new Map(inputs.map((r, i) => [r.team, i]))
  const reports = [
    fakeSeries(7, [100, 90], [12, null]),
    fakeSeries(7, [95, 100], [null, 0]),
    fakeSeries(7, [105, 98], [0, null]),
    fakeSeries(7, [100, 100], [33, 87]),
    fakeSeries(7, [90, 95], [null, null]),
  ]
  const control = controller()
  const progress = []
  let pending = 0,
    peak = 0
  const rows = await runComparison(
    { ...p, battle: { ...p.battle, targetDamage: 100 } },
    inputs,
    2,
    7,
    control.signal,
    async ({ profile, seed, iterations }) => {
      assert.equal(profile.enemy, p.enemy)
      assert.equal(seed, 7)
      assert.equal(iterations, 2)
      pending++
      peak = Math.max(pending, peak)
      const i = byTeam.get(profile.team)
      await new Promise((r) => setTimeout(r, i === 0 ? 12 : 1))
      pending--
      return reports[i]
    },
    (n) => progress.push(n),
  )
  assert.equal(peak, 2)
  assert.deepEqual(progress, [1, 2, 3, 4, 5])
  assert.deepEqual(
    rows.map((r) => r.name),
    ['Most', 'High', 'Low', 'Current', 'Never'],
  )
  assert.deepEqual(
    rows.map((r) => r.index),
    [3, 2, 1, 0, 4],
  )
  assert.equal(rows[3].comparison.ties, 2)
})

test('ignore cancelled jobs and reject mismatched seeds, trials and underlying baselines', async () => {
  const c = controller()
  let calls = 0
  await assert.rejects(
    runComparison(
      p,
      inputs,
      2,
      9,
      c.signal,
      async () => {
        calls++
        c.abort()
        return fakeSeries(9, [1, 2])
      },
      () => assert.fail(),
    ),
    { name: 'AbortError' },
  )
  assert.equal(calls, 1)
  for (const broken of [
    { seed: 1 },
    { iterations: 3 },
    { totals: [1] },
    { baseline: 99 },
    { targetDamage: 100 },
    { reachedAt: [null, 0] },
  ]) {
    const run = async () => ({ ...fakeSeries(9, [1, 2]), ...broken })
    await assert.rejects(
      runComparison(p, inputs, 2, 9, controller().signal, run, () => {}),
      /условия|расчёт/i,
    )
  }
})
test('the two actual simulations match direct attempts with the same seed and are ranked by sampled mean', async () => {
  const team = p.team.map((m, i) => (i ? m : { ...m, statOverrides: { atk: 9999 } }))
  const entries = [p.team, team].map((team, i) => ({
    name: names[i],
    team,
    baseline: run({ ...p, team }).total,
  }))
  const rows = await runComparison(
    p,
    entries,
    8,
    75,
    controller().signal,
    async (a) => trials(a),
    () => {},
  )
  assert.equal(rows.length, 2)
  assert.ok(rows[0].series.mean > rows[1].series.mean)
  for (const row of rows) {
    const a = attempt({ profile: row.profile, seed: 75, index: 3 })
    assert.equal(row.series.totals[3], a.total)
    assert.equal(row.series.baseline, entries[row.index].baseline)
  }
})

test('Count goal attempts that had no lethal hits, including an opening win at AV zero', async () => {
  const { withoutLethal } = await import('../web/series.ts')
  const reachedAt = [0, null, 211, 300]
  assert.equal(withoutLethal({ reachedAt }), undefined)
  assert.equal(withoutLethal({ lethal: [0] }), undefined)
  assert.equal(withoutLethal({ reachedAt, lethal: [] }), undefined)
  assert.equal(withoutLethal({ reachedAt, lethal: [1, 3] }), 2)
  assert.equal(withoutLethal({ reachedAt, lethal: [0, 2, 3] }), 0)
})
