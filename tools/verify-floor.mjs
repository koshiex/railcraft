// Reproduce the two-node benchmark in README with the same builds as the browser.
import assert from 'node:assert/strict'
import { parseArgs } from 'node:util'
import { catalog, MODEL, presets } from '../server/catalog.js'
import { clearNode, run } from '../server/model.js'
import { attempt, trials } from '../server/trials.js'
import { evaluateFloor, floorSettings, planFloor } from '../web/floor.ts'
import { compareRepeats, evaluateRepeats, seriesJobs } from '../web/floor-series.ts'
import { checkReplay } from '../web/series.ts'
import { inspectReport } from './inspect-report.mjs'

const { values } = parseArgs({ options: { extended: { type: 'boolean' } } })
const teams = presets
  .filter((p) => !p.training)
  .map(({ name, profile }, i) => ({ key: String(i), name, team: profile.team }))
const settings = floorSettings(12, catalog.stages)
const plan = planFloor(catalog, teams, teams, settings)
assert.equal(teams.length, 28)
assert.equal(plan.jobs.length, 56)
assert.equal(plan.pairs.length, 598)
console.log({ model: MODEL, settings, pairs: plan.pairs.length, jobs: plan.jobs.length })
const signal = new AbortController().signal
const rows = await evaluateFloor(
  plan,
  signal,
  async ({ profile }) => {
    const short = clearNode(profile)
    const report = run(profile)
    inspectReport(report, profile)
    assert.equal(short.total, report.total)
    assert.equal(short.reachedAt, report.reachedAt)
    assert.equal(short.spentCycles, report.spentCycles)
    return short
  },
  () => {},
)
const name = (row) => [row.left.candidate.name, row.right.candidate.name].join(' / ')
console.log({
  first: name(rows[0]),
  cycles: rows[0].score.cycles,
  av: rows[0].score.av,
  complete: rows.filter((x) => x.score.completed === 2 && !x.score.unsafe).length,
  lethal: rows.filter((x) => x.score.unsafe).length,
})

// Count joint observations directly from the raw responses. A lethal hit
// and a timeout on the same observation count as a single failed pair.
function verifyCounts(sample) {
  const a = sample.left.series,
    b = sample.right.series
  assert.equal(a.seed + 1, b.seed)
  const unsafe = new Set([...a.lethal, ...b.lethal, ...(a.dreamWipe ?? []), ...(b.dreamWipe ?? [])])
  const times = []
  for (let i = 0; i < a.iterations; i++) {
    if (unsafe.has(i) || a.reachedAt[i] == null || b.reachedAt[i] == null) continue
    times.push(a.spentCycles[i] + b.spentCycles[i])
  }
  assert.equal(sample.unsafe, unsafe.size)
  assert.equal(sample.success, times.length)
  assert.equal(sample.incomplete, a.iterations - unsafe.size - times.length)
  assert.equal(sample.fast, times.filter((t) => t <= 10).length)
  assert.equal(sample.meanCycles, times.length ? times.reduce((s, t) => s + t, 0) / times.length : null)
}
async function bench(pairs, iterations, seed) {
  const samples = await evaluateRepeats(
    pairs,
    { iterations, seed },
    signal,
    async (q) => trials(q),
    () => {},
  )
  for (const sample of samples.values()) verifyCounts(sample)
  const best = pairs.toSorted((a, b) => compareRepeats(samples.get(a), samples.get(b))).slice(0, 8)
  console.log({ seed, iterations, battles: seriesJobs(pairs).length * iterations })
  console.table(
    best.map((row) => {
      const { success, unsafe, incomplete, fast, meanCycles } = samples.get(row)
      return { team: name(row), success, unsafe, incomplete, fast, meanCycles }
    }),
  )
  const tested = new Set()
  for (const row of [best[0], rows[0]]) {
    if (!samples.has(row)) continue
    for (const side of ['left', 'right']) {
      const { profile, index: job } = row[side]
      if (tested.has(job)) continue
      tested.add(job)
      const { series: s } = samples.get(row)[side]
      for (const index of new Set([
        0,
        s.minimum,
        s.maximum,
        iterations - 1,
        s.lethal[0],
        s.reachedAt.indexOf(null),
      ])) {
        if (index == null || index < 0) continue
        const replay = attempt({ profile, seed: s.seed, index })
        checkReplay(replay, s, index)
        inspectReport(replay, profile)
      }
    }
  }
  return best
}
const finalists = await bench(rows, 32, 73101)
if (values.extended) {
  // Retain the single-run ranking as the final tiebreaker in every batch.
  const subset = rows.filter((r) => finalists.includes(r))
  for (const seed of [73101, 12839, 20261214]) await bench(subset, 512, seed)
}
