// End-to-end reference case for the account optimizer, without a private save.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { catalog, presets } from '../server/catalog.js'
import { clearNode, run } from '../server/model.js'
import { trials, attempt } from '../server/trials.js'
import { parseHoYoLab } from '../shared/hoyolab.js'
import { identity, validateProfile } from '../shared/schema.js'
import { accountPlan, evaluateAccount, searchDefaults } from '../web/account-search.ts'
import { accountMoves } from '../web/account-inventory.ts'
import { floorSettings, conflict, comparePairs } from '../web/floor.ts'
import { checkReplay } from '../web/series.ts'
import { evaluateRepeats, repeatDefaults, orderWithSamples } from '../web/floor-series.ts'
import { inspectReport } from './inspect-report.mjs'

const demo = JSON.parse(await readFile(new URL('../examples/rc-1.27/demo-8.json', import.meta.url), 'utf8'))
const scan = parseHoYoLab(demo, catalog)
const settings = floorSettings(10, catalog.stages)
const search = accountPlan(catalog, scan, presets, settings, searchDefaults)
const signal = new AbortController().signal

// Independently enumerate ordered partitions and compare with the plan.
const ids = scan.characters.map((t) => t.charId).sort()
assert.equal(new Set(ids.map(identity)).size, 8)
const keys = new Set()
for (let mask = 0; mask < 256; mask++) {
  const left = ids.filter((_, i) => mask & (1 << i))
  if (left.length === 4) keys.add(left.join('-'))
}
assert.equal(keys.size, 70)
for (const { left, right } of search.plan.pairs) {
  assert.equal(conflict(left.profile.team, right.profile.team), undefined)
  const team = [...left.profile.team, ...right.profile.team]
  assert.deepEqual(team.map((t) => t.charId).sort(), ids)
  assert.ok(
    keys.delete(
      left.profile.team
        .map((t) => t.charId)
        .sort()
        .join('-'),
    ),
  )
  assert.deepEqual(accountMoves(team), [])
}
assert.equal(keys.size, 0)
const observed = new Set()
const result = await evaluateAccount(
  search,
  signal,
  async (job) => {
    const profile = validateProfile(job.profile, catalog)
    assert.ok(!observed.has(job.index))
    observed.add(job.index)
    return clearNode(profile)
  },
  () => {},
)
assert.equal(result.compositions, 70)
assert.equal(result.placements, 105)
assert.equal(result.rows.length, 175)
assert.equal(observed.size, 170)
const plain = result.rows.filter((row) => row.left.index < 140 && row.right.index < 140)
assert.equal(plain.length, 70)
const initial = plain[0]
for (const [i, row] of result.rows.entries()) {
  if (i > 0) assert.ok(comparePairs(result.rows[i - 1].score, row.score) <= 0)
}
const best = result.rows[0]
const inverse = plain.find(
  (r) =>
    r.left.candidate.key === initial.right.candidate.key &&
    r.right.candidate.key === initial.left.candidate.key,
)
assert.ok(inverse)
assert.equal(best.score.completed, 2)
assert.equal(best.score.unsafe, 0)
console.log({
  model: catalog.model,
  compositions: result.compositions,
  simulations: result.jobs,
  placements: result.placements,
  successBeforePositioning: plain.filter((r) => r.score.completed === 2 && !r.score.unsafe).length,
  success: result.rows.filter((r) => r.score.completed === 2 && !r.score.unsafe).length,
})

// Cross-check the automatic shortlist against a deliberately exhaustive
// set of repeats for this small reference account.
const chosen = result.shortlist
assert.equal(chosen.length, 115)
const series = await evaluateRepeats(
  result.rows,
  repeatDefaults,
  signal,
  async (q) => trials(q),
  () => {},
)
const actual = new Map(chosen.map((row) => [row, series.get(row)]))
const [winner] = orderWithSamples(result.rows, actual)
const [allWinner] = orderWithSamples(result.rows, series)
assert.equal(winner, allWinner)
assert.ok(series.get(winner).success > 0)
assert.ok(series.get(winner).success >= series.get(best).success)
console.log({
  repeated: series.size,
  shortlist: actual.size,
  attempts: repeatDefaults.iterations * observed.size,
})
const [baseWinner] = orderWithSamples(plain, series)
const selected = new Set([initial, inverse, baseWinner, best, winner])
for (const row of selected) {
  for (const node of [row.left, row.right]) {
    const report = run(node.profile)
    inspectReport(report, node.profile)
    for (const k of ['total', 'reachedAt', 'spentCycles']) assert.equal(report[k], node.result[k])
  }
  const { success, unsafe, fast, meanCycles, firstSuccess } = series.get(row)
  if (firstSuccess) {
    for (const side of ['left', 'right']) {
      const { series: sample } = series.get(row)[side]
      const profile = row[side].profile
      const playback = attempt({ profile, seed: sample.seed, index: firstSuccess - 1 })
      checkReplay(playback, sample, firstSuccess - 1)
      inspectReport(playback, profile)
      assert.equal(playback.firstLethal, undefined)
      assert.equal(playback.dreamWipe, undefined)
      assert.notEqual(playback.spentCycles, null)
    }
  }
  console.log({
    initial: row === initial,
    baseWinner: row === baseWinner,
    bestSingle: row === best,
    winner: row === winner,
    first: row.left.candidate.name,
    second: row.right.candidate.name,
    cycles: row.score.cycles,
    unsafe: row.score.unsafe,
    series: { success, unsafe, fast, meanCycles },
  })
}

// A separate seed avoids estimating the success rate on the same sample
// that selected the team. The longer run is informational, not a claim
// that short and long series must always rank the same formation first.
if (process.argv.includes('--extended')) {
  const controlSettings = { iterations: 512, seed: 12839 }
  const control = await evaluateRepeats(
    chosen,
    controlSettings,
    signal,
    async (q) => trials(q),
    () => {},
  )
  console.log({ ...controlSettings, pairs: control.size })
  console.table(
    orderWithSamples(chosen, control).flatMap((row, index) => {
      const { success, unsafe, incomplete, fast, meanCycles } = control.get(row)
      assert.equal(success + unsafe + incomplete, controlSettings.iterations)
      if (index >= 10 && !selected.has(row)) return []
      return {
        first: row.left.candidate.name,
        second: row.right.candidate.name,
        shortListWinner: row === winner,
        baselineWinner: row === best,
        baseWinner: row === baseWinner,
        initial: row === initial,
        success,
        unsafe,
        incomplete,
        fast,
        meanCycles,
      }
    }),
  )
}
