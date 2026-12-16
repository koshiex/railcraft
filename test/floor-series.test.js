import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, presets } from '../server/catalog.js'
import { trials, attempt } from '../server/trials.js'
import { clearNode } from '../server/model.js'
import { planFloor, evaluateFloor, floorSettings } from '../web/floor.ts'
import {
  summarizeNode,
  summarizePair,
  compareRepeats,
  evaluateRepeats,
  seriesJobs,
} from '../web/floor-series.ts'

function node(cycles, lethal = [], seed = 73101) {
  return summarizeNode({ spentCycles: cycles, lethal, seed, iterations: cycles.length })
}
test('A floor attempt combines matching indices only. Zero cycles and AV zero are valid.', () => {
  const a = node([0, 1, 4, 6, 5, null, 0, 3], [2, 6])
  const b = node([0, 3, 3, 5, 5, 4, 2, null], [1, 2], 73102)
  assert.equal(a.firstLethal, 3)
  assert.equal(a.firstTimeout, 6)
  assert.equal(a.success, 5)
  assert.equal(b.success, 5)
  const r = summarizePair(a, b)
  assert.equal(r.success, 3)
  assert.equal(r.fast, 2)
  assert.equal(r.meanCycles, 7)
  assert.equal(r.incomplete, 2)
  assert.equal(r.unsafe, 3)
  assert.equal(r.iterations, 8)
})
test('An unfinished fight can also be lethal. Do not double count, report a missing mean explicitly.', () => {
  const r = summarizePair(node([null, 0, 1], [0, 1]), node([1, 0, null], [1]))
  assert.equal(r.unsafe, 2)
  assert.equal(r.incomplete, 1)
  assert.equal(r.left.timeouts, 0)
  assert.equal(r.left.firstTimeout, null)
  assert.equal(r.right.firstTimeout, 3)
  assert.equal(r.meanCycles, null)
  assert.equal(r.success, 0)
  assert.equal(r.fast, 0)
})
test('Rank by completed attempts without lethal hits, then by the ten-cycle target and average. Preserve ties.', () => {
  const zero = node([0, 0, 0])
  const score = (x) => summarizePair(node(x), zero)
  const order = [
    score([0, 0, 1]),
    score([0, 1, 1]),
    score([0, 0, 11]),
    score([0, 0, null]),
    score([null, null, null]),
  ]
  assert.deepEqual(order.toReversed().sort(compareRepeats), order)
  assert.equal(compareRepeats(score([10, 10, null]), score([null, 10, 10])), 0)
  assert.equal(compareRepeats(order.at(-1), order.at(-1)), 0)
})
const list = presets
  .filter((p) => !p.training)
  .map((p, i) => ({ name: p.name, key: String(i), team: p.profile.team }))
const settings = floorSettings(12, catalog.stages)
const run = (
  left,
  right,
  s = settings,
  job = async ({ index }) => ({
    model: catalog.model,
    total: index + 10,
    goal: 3,
    progress: 0,
    spentCycles: null,
    reachedAt: null,
  }),
) => evaluateFloor(planFloor(catalog, left, right, s), new AbortController().signal, job, () => {})
const mock = ({ profile, seed, iterations }, job) => ({
  seed,
  iterations,
  model: job.result.model,
  release: catalog.release,
  baseline: job.result.total,
  totals: Array(iterations).fill(1000),
  reinforcements: { goal: job.result.goal },
  reachedAt: Array(iterations).fill(0),
  spentCycles: Array(iterations).fill(job.index % 3),
  ...(profile.enemy.nextWave?.foes[0]?.scriptAttack ? { lethal: [] } : {}),
})
const options = { iterations: 8, seed: 73101 }
test('598 directed pairs reuse exactly 56 independent node series, at most two workers at a time', async () => {
  const rows = await run(list, list)
  const jobs = seriesJobs(rows)
  assert.equal(jobs.length, 56)
  const seen = new Set()
  let running = 0,
    max = 0
  const steps = []
  const checks = await evaluateRepeats(
    rows,
    options,
    new AbortController().signal,
    async (q, job) => {
      running++
      max = Math.max(running, max)
      assert.equal(q.profile, job.profile)
      assert.equal(q.seed, 73100 + job.half)
      assert.ok(!seen.has(job.index))
      seen.add(job.index)
      await new Promise((resolve) => setImmediate(resolve))
      running--
      return mock(q, job)
    },
    (n) => steps.push(n),
  )
  assert.equal(seen.size, 56)
  assert.equal(max, 2)
  assert.deepEqual(
    steps,
    Array.from({ length: 56 }, (_, i) => i + 1),
  )
  assert.equal(checks.size, 598)
  for (const row of rows) {
    const m = checks.get(row)
    assert.equal(m.success, 8)
    assert.equal(m.meanCycles, (row.left.index % 3) + (row.right.index % 3))
    assert.equal(m.left.seed, 73101)
    assert.equal(m.right.seed, 73102)
  }
})
test('Every node must match model, base total, enemy objective, counters and intended seed', async () => {
  const rows = await run([list[5]], [list[22]])
  for (const change of [
    { model: 'previous' },
    { seed: 7 },
    { baseline: 999 },
    { iterations: 1 },
    { reachedAt: [null] },
    { spentCycles: [] },
    { totals: [1] },
    { lethal: undefined },
    { lethal: [8] },
    { lethal: [0, 0] },
    { dreamWipe: [8] },
    { dreamWipe: [1] },
    { lethal: [1.5] },
    { reinforcements: { goal: 4 } },
    { spentCycles: [null, 1, 1, 1, 1, 1, 1, 1] },
    { spentCycles: [-1, 0, 0, 0, 0, 0, 0, 0] },
  ]) {
    await assert.rejects(
      evaluateRepeats(
        rows,
        options,
        new AbortController().signal,
        async (q, job) => ({ ...mock(q, job), ...change }),
        () => {},
      ),
      /условия расчёта/,
    )
  }
})
test('Aborting or failing stops the two lanes without publishing partial results', async () => {
  const rows = await run(list, list)
  for (const mode of ['before', 'during', 'fail']) {
    const ctrl = new AbortController()
    if (mode === 'before') ctrl.abort()
    let started = 0,
      done = 0
    await assert.rejects(
      evaluateRepeats(
        rows,
        options,
        ctrl.signal,
        async (q, job) => {
          started++
          if (mode === 'during') ctrl.abort()
          if (mode === 'fail') throw new Error('broken series')
          return mock(q, job)
        },
        () => done++,
      ),
      mode === 'fail' ? /broken series/ : /aborted/i,
    )
    assert.equal(done, 0)
    assert.ok(mode === 'before' ? started === 0 : started > 0 && started <= 2)
  }
})
test('Reject out-of-range seed or count before contacting workers', async () => {
  const rows = await run([list[5]], [list[22]])
  for (const input of [
    { seed: 4294967295 },
    { seed: -1 },
    { seed: 1.5 },
    { iterations: 1 },
    { iterations: 513 },
    { iterations: 4.1 },
  ]) {
    let calls = 0
    await assert.rejects(
      evaluateRepeats(
        rows,
        { ...options, ...input },
        new AbortController().signal,
        () => {
          calls++
        },
        () => {},
      ),
    )
    assert.equal(calls, 0)
  }
})
test('On floor 12, combined statistics agree with every individual replay, including the lethal flags', async () => {
  const rows = await run([list[5]], [list[22]], { ...settings, beamWidth: 1 }, async (j) =>
    clearNode(j.profile),
  )
  const [pair] = rows
  const reports = await evaluateRepeats(
    rows,
    { iterations: 4, seed: 4294967294 },
    new AbortController().signal,
    async (q) => trials(q),
    () => {},
  )
  const check = reports.get(pair)
  const spent = []
  for (let index = 0; index < 4; index++) {
    let sum = 0,
      ok = true
    for (const j of [pair.left, pair.right]) {
      const fight = attempt({ profile: j.profile, seed: 4294967293 + j.half, index })
      if (fight.reachedAt == null || fight.byMember.some((x) => x.received?.firstLethal != null)) ok = false
      sum += fight.spentCycles ?? 0
    }
    if (ok) spent.push(sum)
  }
  assert.equal(check.success, spent.length)
  assert.equal(check.fast, spent.filter((t) => t <= 10).length)
  assert.equal(check.meanCycles, spent.length ? spent.reduce((a, b) => a + b, 0) / spent.length : null)
})

test('a captured team is a defeat in the series and has a dedicated replay index', () => {
  const a = summarizeNode({ spentCycles: [null, null, null, 1], lethal: [2], dreamWipe: [0, 2] })
  const b = node([1, 1, 1, 1])
  const result = summarizePair(a, b)
  assert.equal(a.firstCapture, 1)
  assert.equal(a.firstTimeout, 2)
  assert.equal(a.timeouts, 1)
  assert.equal(result.success, 1)
  assert.equal(result.unsafe, 2)
  assert.equal(result.captured, 2)
  assert.equal(result.incomplete, 1)
})
