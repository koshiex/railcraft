import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalog } from '../server/catalog.js'

test('catalog uses in-game screenshots, an independent equipment swap and analytical checks', () => {
  const refs = catalog.benchmarks
  assert.equal(refs.length, 46)
  assert.equal(new Set(refs.map((r) => r.name)).size, 46)
  assert.deepEqual(
    refs.map((r) => r.expected),
    [
      312, 346, 390, 518, 648, 441, 198, 127, 412, 2244, 4794, 3551, 122, 2197, 102, 114, 35603, 16954, 25431,
      1, 2, 4, 120, 10656.198756, 15, 141.68, 158.4, 40, 383337, 2835, 30, 1620, 70641.6244, 2546, 7123,
      46133.945874, 33426.4881627, 2396, 12850, 9695, 8717, 382, 381, 7, 26, 42456,
    ],
  )
  assert.equal(refs.filter((r) => r.screenshot).length, 20)
  assert.deepEqual(
    refs.slice(0, 5).map((r) => new URL(r.screenshot).pathname.split('_').at(-1)),
    ['2.webp', '3.webp', '4.webp', '6.webp', '7.webp'],
  )
  for (const [i, visible] of [
    [0, [93, 218]],
    [2, [117, 273]],
  ]) {
    const { parts } = refs[i]
    assert.equal(parts.length, 2)
    visible.forEach((n, k) => assert.ok(Math.abs(parts[k] - n) < 1))
  }
  for (const r of refs) {
    assert.equal(new URL(r.url).protocol, 'https:')
    assert.ok(r.tolerance >= 0 && r.tolerance <= 1)
    assert.ok(Math.abs(r.actual - r.expected) <= r.tolerance, r.name + ' = ' + r.actual)
  }
  assert.notEqual(refs[0].actual, refs[0].expected)
})

test('publish the actual Dan Heng mismatch, and independently check the same visible inputs and the sensitivity interval', () => {
  const o = catalog.observations[0]
  assert.equal(o.observed, 2842)
  assert.equal(o.worksheet, 2838)
  const factor = 2.88 * (70 / 129) * 0.8 * 0.9
  assert.ok(Math.abs(o.actual - 1202 * 1.186 * 1.769 * factor) < 1e-8)
  assert.ok(Math.abs(o.upper - 1203 * 1.187 * 1.77 * factor) < 1e-8)
  assert.equal(Math.round(o.actual), o.worksheet)
  assert.ok(o.observed - o.actual > 4 && o.observed - o.actual < 5)
  assert.equal(new URL(o.screenshot).hostname, 'upload-os-bbs.hoyolab.com')
})

test('Yao Guang talent matches the published calculation but is below the in-game 3635', () => {
  const o = catalog.observations[1]
  assert.equal(o.observed, 3635)
  assert.equal(o.worksheet, 3633.8308)
  const factor = (0.2 * 7535.107 * 2.2 * (1 + 10 / 242) * 1.26 * 0.8 * 0.9 * 1000) / 1960
  assert.ok(Math.abs(o.actual - factor * 2.274) < 1e-8)
  assert.ok(Math.abs(o.upper - factor * 2.275) < 1e-8)
  assert.equal(Number(o.actual.toFixed(4)), o.worksheet)
  assert.ok(o.actual < o.observed - 1 && o.upper > o.observed)
  assert.equal(new URL(o.screenshot).hostname, 'i.17173cdn.com')
})

test('published Japanese field test: 10 points at two levels, five enemies, 20% Imaginary resistance, Backup Dancer', () => {
  const cases = catalog.benchmarks.filter((r) => r.source === 'WIKIWIKI')
  assert.deepEqual(
    cases.map((c) => c.expected),
    [2546, 7123],
  )
  const [luocha, harmony] = cases
  assert.ok(Math.abs(luocha.actual - 2659.6406 * 1.994 * 1.2 * 0.5 * 0.8) < 1e-6)
  assert.ok(Math.abs(harmony.actual - 3767.5533 * 3.742 * 1.2 * (100 / 190) * 0.8) < 1e-6)
  for (const row of cases) assert.equal(Math.round(row.actual), row.expected)
})

test('public, editable profiles reproduce each selected measurement with the standard engine and skill log', async () => {
  const { run } = await import('../server/model.js')
  const { measure } = await import('../shared/measure.js')
  const { validateProfile } = await import('../shared/schema.js')
  const examples = catalog.benchmarks.filter((row) => row.replay)
  assert.equal(examples.length, 19)
  for (const row of examples) {
    const { profile } = row.replay
    assert.equal(JSON.stringify(validateProfile(profile, catalog)), JSON.stringify(profile))
    const report = run(JSON.parse(JSON.stringify(profile)))
    const result = measure(report, row.replay)
    assert.ok(result && Number.isFinite(result.value), row.name)
    assert.ok(Math.abs(result.value - row.actual) < 1e-6, row.name + ' ' + result.value)
    assert.ok(Math.abs(result.value - row.expected) <= row.tolerance, row.name)
    assert.ok(result.events.length > 0)
    assert.equal(measure({ ...report, timeline: [] }, row.replay), null)
  }
})

test('stat precision examples are independent hypotheses and never replace the visible inputs', () => {
  const [dan, yao] = catalog.observations
  assert.equal(dan.precision.low.toFixed(2), '2840.66')
  assert.equal(dan.precision.high.toFixed(2), '2843.03')
  assert.equal(yao.precision.low.toFixed(2), '3635.36')
  assert.equal(yao.precision.high, undefined)
  assert.equal(yao.observed, 3635)
  assert.equal(dan.observed, 2842)
  assert.ok(dan.actual < dan.precision.low && yao.actual < yao.precision.low)
})

test('Nable measurements compare real status ticks and Break events to the numbers in the frames', () => {
  const cases = catalog.benchmarks.filter((x) => x.source === 'HoYoLAB · Nable')
  const base = 1640.3068
  const rows = [
    [441, ((1820 * 0.52 * 1.206 * 80) / 149) * 0.8 * 0.9],
    [198, ((1294 * 0.3 * 1.523 * 60) / 129) * 0.8 * 0.9],
    [127, 474 * 0.24 * 1.24 * 0.5 * 0.9 * 2],
    [412, ((base * 0.5 * 1.046 * 80) / 150) * 0.9],
    [2244, ((base * 2 * 1.425 * 80) / 150) * 0.9],
    [4794, ((base * 1.5 * 1.353 * 80) / 150) * 0.9 * 3],
    [3551, (base * 3 * 1.353 * 80) / 150],
    [122, ((67.52638 * 2 * 3 * 1.311 * 24) / 94) * 0.9],
    [2197, ((base * 0.6 * 1.046 * 80) / 150) * 4],
  ]
  assert.equal(cases.length, rows.length)
  for (const [i, [observed, raw]] of rows.entries()) {
    assert.equal(cases[i].expected, observed)
    assert.equal(new URL(cases[i].screenshot).hostname, 'upload-os-bbs.hoyolab.com')
    assert.ok(Math.abs(cases[i].actual - raw) < 1e-6, cases[i].name + ' ' + cases[i].actual + ' vs ' + raw)
    assert.ok(Math.abs(raw - observed) <= 1)
  }
  const [entangle, bleed] = catalog.observations.slice(2)
  assert.equal(entangle.observed, 8240)
  assert.ok(Math.abs(entangle.precision.low - 8240.81737949) < 1e-6)
  assert.ok(Math.abs(entangle.actual - ((base * 0.6 * 1.046 * 80) / 150) * 3 * 5) < 1e-6)
  assert.equal(bleed.observed, 2019)
  assert.ok(Math.abs(bleed.actual - ((35245 * 0.07 * 1.706 * 80) / 150) * 0.9) < 1e-6)
  for (const row of [entangle, bleed]) assert.ok(Math.abs(row.actual - row.observed) > 1)
})
test('KQM DaitoByte control only infers ranks, the sphere swaps independently check both additional hits', async () => {
  const { sphereTest } = await import('../server/measurements.js')
  const control = [120, 43, 101, 141, 73, 102]
  const possible = []
  for (const bailu of [1, 2, 3])
    for (const tingyun of [1, 2, 3])
      for (const skill of [1, 2, 3, 4]) {
        const levels = [bailu, tingyun, skill]
        if (
          sphereTest(null, levels)
            .slice(0, 4)
            .every((d, i) => Math.floor(d) === control[i])
        )
          possible.push(levels)
      }
  assert.deepEqual(possible, [[1, 2, 4]])
  assert.deepEqual(sphereTest(null).map(Math.floor), control)
  assert.deepEqual(sphereTest(1).map(Math.floor), [120, 48, 113, 141, 73, 102])
  assert.deepEqual(sphereTest(0).map(Math.floor), [134, 43, 101, 158, 82, 114])
})

test('Published observations retain the original values and show independently testable alternatives', () => {
  const [dan, yao, seele, mc] = catalog.observations
  for (const item of [dan, yao, seele, mc]) {
    assert.ok(Math.abs(item.observed - item.actual) > 1)
    assert.ok(item.alternative.detail.length > 50)
  }
  assert.deepEqual(dan.alternative.values.map(Math.floor), [2840, 2841, 2842])
  assert.deepEqual(yao.alternative.values.map(Math.floor), [4313, 4313])
  assert.deepEqual(seele.alternative.values.map(Math.floor), [412, 2197, 8240])
  assert.deepEqual(seele.alternative.values.map(Math.round), [412, 2198, 8241])
  const hp = 1023 * 22.14011700032279 * 1.400000000372529
  const first = (hp * 0.07 * 1.706 * 80) / 150
  assert.ok(Math.abs(mc.alternative.values[0] - first) < 1e-6)
  assert.ok(Math.abs(mc.alternative.values[1] - first * 0.9) < 1e-6)
  assert.equal(Math.floor(first), 2019)
  assert.match(mc.alternative.url, /6afd96fa9/)
})
test('Aha’s second natural turn crosses the zero-cycle boundary at a hidden fraction of SPD', async () => {
  const { clockExamples } = await import('../server/field-checks.js')
  const cases = clockExamples()
  assert.deepEqual(
    cases.map((r) => r.second),
    [154.32, 150.03, 149.98, 149.93],
  )
  assert.deepEqual(
    cases.map((r) => r.count),
    [1, 1, 2, 2],
  )
  for (const [i, speed] of [129.6, 133.308, 133.348, 133.4].entries()) {
    assert.ok(Math.abs(speed - cases[i].speed) < 1e-6)
    assert.ok(Math.abs(cases[i].second - 20000 / speed) < 0.005)
  }
})

test('Yanqing and Fu Xuan references distinguish incoming damage from the damage done in response', async () => {
  const { measure } = await import('../shared/measure.js')
  const rows = catalog.benchmarks.filter((x) => x.replay?.incoming && x.replay.profile.enemy.incoming)
  assert.equal(rows.length, 3)
  assert.ok(Math.abs(rows[0].actual - (697 * 6.25 * 1100) / 2000) < 1e-6)
  assert.ok(Math.abs(rows[1].actual - 697 * 6.25 * 2.95) < 1e-6)
  assert.ok(Math.abs(rows[2].actual - 697 * 6.25 * 2.95 * 0.82 * 0.92) < 1e-6)
  assert.ok(
    rows.every((r) => measure({ timeline: [{ action: 'enemy', damage: 100, hits: [] }] }, r.replay) === null),
  )
  const event = {
    action: 'enemy',
    incoming: [{ charId: '1208', damage: { raw: 20, mitigation: 0.25, taken: 1 } }],
    damage: 500,
    hits: [],
    av: 80,
  }
  assert.equal(measure({ timeline: [event] }, rows[2].replay).value, 5)
  assert.equal(measure({ timeline: [event] }, rows[0].replay), null)
})

test('HoYoLAB 28937559: Matrix maximum and a single HP reversal at talent level 8 under Passerby', async () => {
  const { run } = await import('../server/model.js')
  const { measure } = await import('../shared/measure.js')
  const row = catalog.benchmarks.find((r) => r.replay?.recovery)
  assert.ok(row)
  for (const defeatAll of [true, false]) {
    const p = structuredClone(row.replay.profile)
    p.enemy.maxHp = 200000
    p.enemy.defeatAll = defeatAll
    const r = run(p)
    const e = r.timeline.find((e) => e.action === 'enemy')
    assert.equal(e.heals.length, 1)
    const [h] = e.heals
    assert.equal(h.source, '1208')
    assert.equal(h.target, '1208')
    assert.equal(Math.floor(h.max), 9626)
    assert.ok(Math.abs(h.before - 569) < 1e-6)
    assert.equal(Math.floor(h.healing), 8717)
    assert.equal(Math.floor(h.after), 9286)
    assert.ok(Math.abs(h.healing - (9146 * 1.0525 - 569) * 0.875 * 1.1) < 1e-6)
    assert.equal(measure(r, row.replay).value, h.healing)
    assert.equal(measure(r, { ...row.replay, charId: '1002' }), null)
  }
})
