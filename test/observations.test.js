import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { catalog, presets } from '../server/catalog.js'
import { run } from '../server/model.js'
import { scenarios } from '../server/scenarios.js'
import { validateProfile } from '../shared/schema.js'
import { enemyCopy } from '../shared/formation.js'
import { attempt } from '../server/trials.js'
import { observationSet, capture, compareReadings, readSet } from '../shared/observations.js'

const profile = validateProfile(scenarios.wolf(), catalog)
const report = run(profile)
const index = report.timeline.findIndex((e) => e.action === 'A+')
const entry = report.timeline[index]
const check = (field, observed, tolerance = 1, extra = {}) => ({
  at: capture(report, index, { field, ...extra }),
  observed,
  tolerance,
})
const numbers = [
  check('damage', 34269),
  check('damage', 11142, 1, { target: 2 }),
  check('energy', 83, 0),
  check('av', 300, 0),
]
const rows = (r, readings = numbers) => compareReadings(r, readings)
test('A measurement file has no stored solver output and decimal readings use the raw value before rounding', () => {
  const file = observationSet(report, profile, numbers)
  assert.equal(file.report, undefined)
  assert.equal(file.attempt, undefined)
  const roundtrip = readSet(JSON.parse(JSON.stringify(file)), catalog)
  assert.deepEqual(roundtrip, file)
  const actual = rows(run(roundtrip.profile), roundtrip.readings)
  assert.deepEqual(
    actual.map((e) => e.status),
    Array(4).fill('pass'),
  )
  assert.ok(Math.abs(actual[0].value - 34268.76242316) < 1e-7)
  assert.equal(actual[1].value, entry.targetDamage[2])
  assert.ok(actual[0].delta < 0)
  assert.equal(actual[0].relative, actual[0].delta / 34269)
  assert.deepEqual(
    rows(report, [check('damage', 34269, 0.2), check('sp', 0, 0)]).map((e) => e.status),
    ['fail', 'fail'],
  )
  assert.equal(rows(report, [check('sp', 0, 0)])[0].relative, null)
})
test('A component follows its actual target, with the distributed shares reconciling to the reported damage', () => {
  for (const p of [profile, presets[21].profile, presets[27].profile]) {
    const fight = attempt({ profile: p, seed: 6, index: 3 })
    for (const e of fight.timeline)
      for (const h of e.hits) {
        if (h.positions?.length > 1) {
          assert.equal(h.shares.length, h.positions.length)
          assert.ok(Math.abs(h.shares.reduce((s, x) => s + x, 0) - 1) < 1e-8)
        }
      }
  }
  const i = entry.hits.findIndex((h) => h.type === 'true')
  const checks = [
    check('hit', 842, 1, { hit: i, target: 0 }),
    check('hit', 0, 0, { hit: i, target: 1 }),
    check('hit', 1560, 1, { hit: entry.hits.length - 2, target: 2 }),
  ]
  const result = rows(report, checks)
  assert.deepEqual(
    result.map((e) => e.status),
    ['pass', 'pass', 'pass'],
  )
  assert.equal(result[1].value, 0)
  assert.equal(result[2].value, entry.hits.at(-2).damage / 3)
  const changed = structuredClone(report)
  changed.timeline[index].hits[i].type = 'elation'
  assert.equal(rows(changed, checks)[0].status, 'changed')
  changed.timeline[index].hits = []
  assert.equal(rows(changed, checks)[0].status, 'missing')
})
test('The third matching action can be found after unrelated events, missing events never imply zero', () => {
  const i = report.timeline.findLastIndex((e) => e.action === 'E')
  const at = capture(report, i, { field: 'sp' })
  assert.equal(at.occurrence, 3)
  const reading = [{ at, observed: 0, tolerance: 0 }]
  const r = structuredClone(report)
  r.timeline.unshift(r.timeline.at(-1))
  assert.equal(rows(r, reading)[0].value, 0)
  r.timeline[i + 1].av += 1
  assert.equal(rows(r, reading)[0].status, 'changed')
  r.timeline.splice(i + 1, 1)
  assert.equal(rows(r, reading)[0].status, 'missing')
  const [bad] = rows({ timeline: [] }, reading)
  assert.equal(bad.value, null)
})
test('The real Toughness of a selected target and Punchline include zeros, readings validate strictly', () => {
  const a = report.timeline.findIndex((e) => e.action === 'AHA')
  const obs = [
    { at: capture(report, a, { field: 'punchline' }), observed: 5, tolerance: 0 },
    check('toughness', 120, 0, { target: 1 }),
  ]
  assert.deepEqual(
    rows(report, obs).map((e) => e.status),
    ['pass', 'pass'],
  )
  const base = observationSet(report, profile, obs)
  const parse = (x) => readSet({ ...base, ...x }, catalog)
  for (const bad of [
    { version: 2 },
    { readings: [] },
    { attempt: { index: 512, seed: 1 } },
    { profile: { ...profile, team: [] } },
    { report: {} },
  ])
    assert.throws(() => parse(bad))
  for (const bad of [
    { tolerance: -1 },
    { observed: Infinity },
    { observed: '5' },
    { at: { ...obs[1].at, target: 7 } },
    { at: { ...obs[1].at, field: 'energy' } },
  ])
    assert.throws(() => parse({ readings: [{ ...obs[0], ...bad }] }))
  assert.throws(() => capture(report, index, { field: 'hit', hit: 200 }))
})
function cli(o) {
  return spawnSync(process.execPath, ['server/cli.js', '--check'], {
    input: JSON.stringify(o),
    encoding: 'utf8',
  })
}
test('CLI can replay an individual seeded experiment and distinguishes mismatch from a malformed file', () => {
  const p = presets[21].profile
  const r = attempt({ profile: p, seed: 0, index: 0 })
  const n = r.timeline.findIndex((e) => e.damage > 0)
  const expected = r.timeline[n].damage
  const reading = {
    at: capture(r, n, { field: 'damage' }),
    observed: expected,
    tolerance: 0,
    note: 'ручной замер',
  }
  const data = observationSet(r, p, [reading])
  assert.deepEqual(data.attempt, { seed: 0, index: 0 })
  const result = cli(data)
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).results[0].value, expected)
  const mismatch = cli({ ...data, readings: [{ ...reading, observed: 1 }] })
  assert.equal(mismatch.status, 2, mismatch.stderr)
  assert.equal(JSON.parse(mismatch.stdout).results[0].status, 'fail')
  assert.equal(cli({ ...data, version: 123 }).status, 1)
})

test('Example file checks the published observations independently of the current report', () => {
  const result = spawnSync(process.execPath, ['server/cli.js', '--check', 'shared/dancer-readings.json'], {
    encoding: 'utf8',
  })
  assert.equal(result.status, 0, result.stderr)
  const { results } = JSON.parse(result.stdout)
  assert.deepEqual(
    results.map((r) => Math.round(r.value)),
    [2546, 7123],
  )
  assert.deepEqual(
    results.map((r) => r.status),
    ['pass', 'pass'],
  )
})

test('Mem charge is readable for an allied action at full capacity, including fractional carry before support', () => {
  const p = structuredClone(presets.find((x) => x.profile.team.some((m) => m.charId === '8007')).profile)
  p.options.techniques = false
  p.battle.startEnergyPct = 1
  p.battle.cycles = 3
  for (const m of p.team) {
    m.policy.ultMode = 'off'
    m.policy.mode = m.charId === '8007' ? 'skillFirst' : 'basicOnly'
  }
  const r = run(p)
  const n = r.timeline.findIndex((e) => e.charId === '8007' && e.action === 'E')
  assert.ok(n >= 0)
  const k = r.timeline.findIndex((e, i) => i > n && e.charId && e.charId !== '8007' && e.action === 'A')
  assert.ok(k > n)
  assert.equal(r.timeline[n].memCharge, 90)
  assert.equal(r.timeline[k].memCarry, 0)
  const a = capture(r, k, { field: 'memCharge' })
  const row = { at: a, observed: 90, tolerance: 0 }
  const set = readSet(observationSet(r, p, [row]), catalog)
  assert.equal(compareReadings(run(set.profile), set.readings)[0].status, 'pass')
})

test('A two-wave capture uses the active formation and counts identical actions within that wave', () => {
  const p = structuredClone(profile)
  p.enemy.count = 5
  p.enemy.defeatAll = true
  p.enemy.maxHp = 5
  p.enemy.nextWave = { mode: 'normal', foes: Array.from({ length: 5 }, () => enemyCopy(p.enemy)) }
  const r = run(p)
  const atIndex = r.timeline.findIndex((e) => e.wave === 2 && e.action === 'wave')
  assert.ok(atIndex > 0)
  const at = capture(r, atIndex, { field: 'toughness', target: 9 })
  assert.equal(at.wave, 2)
  const reading = { at, observed: p.enemy.toughness, tolerance: 0 }
  const file = readSet(observationSet(r, p, [reading]), catalog)
  assert.equal(rows(r, file.readings)[0].status, 'pass')
  const testAt = (v) => readSet({ ...file, readings: [{ ...reading, at: { ...at, ...v } }] }, catalog)
  for (const v of [{ wave: 1 }, { wave: undefined }, { target: 4 }, { position: 3 }, { target: 10 }])
    assert.throws(() => testAt(v))
  const event = r.timeline[atIndex]
  const edited = { timeline: [{ ...event, wave: 1 }, event] }
  assert.equal(capture(edited, 1, { field: 'damage' }).occurrence, 1)
  assert.equal(rows(edited, file.readings)[0].index, 1)
})

test('Saved measurements retain the extra target and enemy event positions of both waves, summons and copies', async () => {
  const { withNode } = await import('../shared/hall.js')
  for (const node of ['11.1', '12.1', '12.2']) {
    // This rotation both defeats a copy and sees one replaced with attacks enabled.
    const p = withNode(presets[node === '12.2' ? 23 : 3].profile, catalog.stages, node)
    p.enemy.maxHp = 1
    for (const foe of p.enemy.sides ?? []) if (foe) foe.maxHp = 1
    p.battle.cycles = 4
    const r = run(p)
    const target = r.byTarget.findLastIndex((t) => t.wave === 2)
    const i = r.timeline.findIndex((e) => e.targetDamage?.[target] > 0)
    const k = r.timeline.findIndex((e) => e.position > p.enemy.count)
    assert.ok(i >= 0 && k >= 0)
    if (node === '12.2') {
      assert.ok(r.timeline[k].defeat.copy)
      assert.ok(r.timeline.some((e) => e.replaced?.length))
    }
    const a = capture(r, i, { field: 'damage', target })
    const b = capture(r, k, { field: 'av' })
    const saved = observationSet(r, p, [
      { at: a, observed: r.timeline[i].targetDamage[target], tolerance: 0 },
      { at: b, observed: b.av, tolerance: 0 },
    ])
    assert.deepEqual(
      rows(r, readSet(saved, catalog).readings).map((x) => x.status),
      ['pass', 'pass'],
    )
    for (const change of [{ target: target + 1 }, { wave: 1 }, { target: p.enemy.count - 1 }]) {
      assert.throws(() => observationSet(r, p, [{ ...saved.readings[0], at: { ...a, ...change } }]))
    }
  }
})

test('enemy hits can be checked against both published HP and Energy gauges, including reaction gains', () => {
  const p = scenarios.gatekeeper()
  const r = run(p)
  const i = r.timeline.findIndex((e) => e.enemyMove?.id === 201301002)
  const checks = [
    [0, 'beforeHit', 6618],
    [0, 'afterHit', 6236],
    [0, 'received', 382],
    [0, 'energyBefore', 78],
    [0, 'energyAfter', 85],
    [1, 'beforeHit', 2818],
    [1, 'afterHit', 2437],
    [1, 'received', 381],
    [1, 'energyBefore', 146],
    [1, 'energyAfter', 151],
    [1, 'energyAfterReactions', 172],
    [1, 'hitCredit', 5.25],
    [1, 'hitOverflow', 0],
  ]
  const saved = observationSet(
    r,
    p,
    checks.map(([incoming, field, observed]) => ({
      at: capture(r, i, { field, incoming }),
      observed,
      tolerance: 1,
    })),
  )
  assert.equal(cli(saved).status, 0)
  const item = saved.readings.at(-1)
  const entry = item.at.incoming
  assert.equal(entry.charId, '1221')
  assert.equal(entry.move, 201301002)
  for (const change of [{ charId: '1105' }, { indirect: true }, { move: 201301003 }, { attackId: 1004020 }]) {
    const revised = { ...item, at: { ...item.at, incoming: { ...entry, ...change } } }
    assert.equal(compareReadings(r, [revised])[0].status, 'changed')
  }
  assert.throws(() => capture(r, i, { field: 'hitCredit', incoming: 2 }))
  assert.throws(() => capture(r, i, { field: 'damage', incoming: 1 }))
  assert.throws(() => capture(r, i, { field: 'hitCredit' }))
  const changed = structuredClone(saved)
  changed.readings[0].at.incoming.charId = '1107'
  assert.throws(() => readSet(changed, catalog))
})
test('Healing readings replay the source, beneficiary, uncapped total and actual HP in the CLI. Missing and changed targets do not pass', () => {
  const p = scenarios.fuRestore()
  const r = run(p)
  const i = r.timeline.findIndex((e) => e.heals?.length)
  const checks = [
    ['healing', 8717],
    ['restored', 8717],
    ['hpAfter', 9286],
    ['hpBefore', 569],
    ['maxHp', 9626],
  ]
  const saved = observationSet(
    r,
    p,
    checks.map(([field, observed]) => ({ at: capture(r, i, { field, heal: 0 }), observed, tolerance: 1 })),
  )
  assert.equal(cli(saved).status, 0)
  const item = saved.readings[0]
  assert.deepEqual(item.at.heal, { index: 0, source: '1208', target: '1208', memo: false })
  for (const change of [{ target: '1002' }, { source: '1105' }, { memo: true }]) {
    const changed = structuredClone(r)
    Object.assign(changed.timeline[i].heals[0], change)
    assert.equal(rows(changed, [item])[0].status, 'changed')
  }
  r.timeline[i].heals = []
  assert.equal(rows(r, [item])[0].status, 'missing')
  assert.throws(() => capture(r, i, { field: 'healing', heal: 0 }))
  for (const change of [
    { target: 0 },
    { field: 'av' },
    { heal: undefined },
    { heal: { ...item.at.heal, target: '1234' } },
  ])
    assert.throws(() => observationSet(r, p, [{ ...item, at: { ...item.at, ...change } }]))
})

test('Overheal remains visible as its own quantity when an action hits a healing cap', () => {
  const p = structuredClone(presets[0].profile)
  p.team = [{ ...catalog.characters.find((x) => x.id === '1105').member }]
  p.team[0].policy.mode = 'skillFirst'
  p.team[0].policy.ultMode = 'off'
  p.battle.cycles = 1
  p.battle.startHpPct = [0.98]
  const r = run(p)
  const i = r.timeline.findIndex((e) => e.heals?.length)
  assert.ok(i >= 0)
  const checks = ['healing', 'restored'].map((field) => ({
    at: capture(r, i, { field, heal: 0 }),
    observed: 0,
    tolerance: 0,
  }))
  const [{ value: a }, { value: b }] = rows(r, checks)
  assert.ok(a > b && b > 0)
})
