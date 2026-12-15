import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeMember, presets } from '../server/catalog.js'
import { run } from '../server/model.js'
import { trials, attempt } from '../server/trials.js'
import { inspectReport } from '../tools/inspect-report.mjs'

function solo(id = '1105') {
  const p = structuredClone(presets[0].profile)
  const m = makeMember(id)
  Object.assign(m, {
    relics: null,
    lightcone: null,
    statOverrides: { atk: 1000, critRate: 0.5, critDmg: 2, spd: 100, elementDmg: 0 },
  })
  Object.assign(m.policy, { mode: 'basicOnly', ultMode: 'off' })
  p.team = [m]
  p.battle.cycles = 1
  Object.assign(p.enemy, { mode: 'locked', level: 80, spd: 60 })
  p.enemy.res.Physical = 0
  return p
}
test('one fair critical roll has exactly two legal outcomes and converges to analytical damage', () => {
  const profile = solo()
  const opts = { profile, seed: 0, iterations: 512 }
  const r = trials(opts)
  assert.equal(r.baseline, run(profile).total)
  assert.equal(r.baseline, 900)
  assert.equal(r.p10, 450)
  assert.equal(r.p90, 1350)
  assert.deepEqual(
    [...new Set(r.totals)].sort((a, b) => a - b),
    [450, 1350],
  )
  assert.ok(Math.abs(r.mean - 900) < 70)
  assert.ok(Math.abs(r.deviation - 450) < 8)
  assert.deepEqual(trials({ ...opts, iterations: 16 }).totals, r.totals.slice(0, 16))
  assert.notDeepEqual(trials({ ...opts, seed: 123, iterations: 16 }).totals, r.totals.slice(0, 16))
  assert.equal(
    r.histogram.reduce((n, h) => n + h.count, 0),
    512,
  )
})
test('fixed crit and no crit cases have no statistical spread and intentionally one histogram bin', () => {
  for (const [critMode, value] of [
    ['always', 1350],
    ['never', 450],
  ]) {
    const profile = solo()
    profile.options.critMode = critMode
    const r = trials({ profile, seed: 99, iterations: 16 })
    assert.ok(r.totals.every((n) => n === value))
    assert.equal(r.deviation, 0)
    assert.equal(r.histogram.length, 1)
  }
})
test('critical replay retains hit attribution and the original legal plan; earlier actions cannot see later rolls', () => {
  const profile = structuredClone(presets[0].profile)
  profile.enemy.attacks = 'off'
  // Isolate crit rolls. Carve the Moon can independently change the
  // team's energy regeneration and therefore Ultimate readiness.
  profile.team.find((m) => m.charId === '1202').lightcone = null
  const before = JSON.stringify(profile)
  const opts = { profile, seed: 20261214, iterations: 32 }
  const r = trials(opts)
  const expected = run(profile)
  assert.equal(r.baseline, expected.total)
  for (const index of [r.minimum, r.maximum, 16]) {
    const report = attempt({ profile, seed: opts.seed, index })
    inspectReport(report)
    assert.equal(report.total, r.totals[index])
    assert.equal(report.critSample, null)
    assert.deepEqual(report.rotation, expected.rotation)
    assert.equal(report.search.strategy, 'replay')
    assert.deepEqual(attempt({ profile, seed: opts.seed, index }), report)
  }
  assert.equal(JSON.stringify(profile), before)
})
test('Carve the Moon can change Huohuo Ultimate readiness on a replay without overwriting legal normal turns', () => {
  const profile = structuredClone(presets[0].profile)
  profile.enemy.attacks = 'off'
  // With enhanced Talent healing also granting energy, the fourth
  // Basic is now the borderline one. At 142 SPD, the fifth is outside 350 AV.
  profile.team = ['1102', '1306', '1202', '1217'].map(makeMember)
  profile.team[3].statOverrides = { spd: 142 }
  const series = trials({ profile, seed: 20261214, iterations: 32 })
  const ultCounts = new Set()
  for (let index = 0; index < 32 && ultCounts.size < 2; index++) {
    const r = attempt({ profile, seed: series.seed, index })
    assert.equal(r.total, series.totals[index])
    assert.ok(r.timeline.some((e) => e.checks?.some((c) => c.kind.includes('Луна'))))
    const casts = r.timeline.filter((e) => e.charId === '1217')
    const n = casts.filter((e) => e.action === 'Q').length
    assert.equal(casts.filter((e) => e.action === 'A').length, 4)
    assert.equal(casts.at(-1).energy < 10, n === 2)
    assert.ok(casts.filter((e) => e.action === 'Q').every((e) => e.snapshot.energy >= 140))
    ultCounts.add(n)
  }
  assert.deepEqual([...ultCounts].sort(), [1, 2])
})
test('a Dr Ratio follow-up has a real success or failure, no fractional energy, and no phantom FUA', () => {
  const profile = solo('1305')
  profile.team[0].policy.mode = 'skillFirst'
  profile.options.critMode = 'never'
  const r = trials({ profile, seed: 981, iterations: 512 })
  const rate = r.totals.filter((n) => n === r.totals[r.maximum]).length / r.totals.length
  assert.ok(Math.abs(rate - 0.4) < 0.07, String(rate))
  const high = attempt({ profile, seed: r.seed, index: r.maximum })
  const low = attempt({ profile, seed: r.seed, index: r.minimum })
  assert.equal(high.timeline.filter((t) => t.action === 'F').length, 1)
  assert.equal(low.timeline.filter((t) => t.action === 'F').length, 0)
  assert.equal(high.timeline.at(-1).energy - low.timeline.at(-1).energy, 5)
  assert.equal(new Set(r.totals).size, 2)
})
test('Bronya E1 refund can fund a second skill, without consecutive refunds', () => {
  const profile = solo('1101')
  Object.assign(profile.team[0], { eidolon: 1, statOverrides: { spd: 140 } })
  profile.battle.startSP = 1
  profile.team[0].policy.mode = 'skillFirst'
  const rotations = new Set()
  for (let index = 0; index < 16; index++) {
    const r = attempt({ profile, index, seed: 12 })
    rotations.add(r.rotation['1101'])
    const actions = r.timeline.filter((e) => e.charId)
    if (actions[0].sp === 1) assert.equal(actions[1].sp, 0)
  }
  assert.deepEqual([...rotations].sort(), ['E A', 'E E'])
})
test('tile randomness and skill point use in Qingque simulations are reproducible by index', () => {
  const profile = solo('1201')
  profile.battle.cycles = 3
  profile.team[0].eidolon = 4
  profile.team[0].policy.mode = 'skillFirst'
  profile.options.critMode = 'never'
  const opts = { profile, seed: 421, iterations: 32 }
  const r = trials(opts)
  assert.ok(r.rotations > 1)
  assert.deepEqual(r, trials(opts))
  const report = attempt({ profile, seed: opts.seed, index: r.maximum })
  inspectReport(report)
  assert.equal(report.total, Math.max(...r.totals))
})
test('series size, index and seed have hard boundaries, including CLI entry points', () => {
  const profile = solo()
  for (const iterations of [0, 1, 2.5, 513]) assert.throws(() => trials({ profile, seed: 0, iterations }))
  for (const seed of [-1, 4294967296, '0', 0.5])
    assert.throws(() => trials({ profile, seed, iterations: 16 }))
  for (const index of [-1, 0.5, 512]) assert.throws(() => attempt({ profile, seed: 0, index }))
})
