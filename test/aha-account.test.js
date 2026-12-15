import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, makeMember, presets } from '../server/catalog.js'
import { validateProfile } from '../shared/schema.js'
import { run, rank } from '../server/model.js'
import { attempt, trials } from '../server/trials.js'

function single(aha, charId = '1502') {
  const p = structuredClone(presets[0].profile)
  p.team = [
    {
      ...makeMember(charId),
      relics: null,
      lightcone: null,
      statOverrides: { spd: 110 },
      policy: { ...makeMember(charId).policy, mode: 'basicOnly', ultMode: 'off' },
    },
  ]
  p.battle = { cycles: 1, startSP: 3, startEnergyPct: 0.5 }
  p.options = { ...p.options, aha, techniques: false, beamWidth: 1 }
  return p
}
const moments = (r) => r.timeline.filter((e) => e.action === 'AHA')
const time = (r) => moments(r).map((e) => e.av)
for (const [setting, base, expected] of [
  [undefined, 80, [98.04]],
  ['off', 80, [98.04]],
  ['owned', 94, [86.21]],
  ['S1', 106, [78.13]],
  ['S2', 108, [76.92]],
  ['S3', 110, [75.76]],
  ['S4', 112, [74.63, 149.25]],
  ['S5', 114, [73.53, 147.06]],
])
  test('External Aeon ' + setting + ' sets the base of the timer only', () => {
    const p = single(setting)
    const result = run(p)
    assert.deepEqual(time(result), expected)
    assert.deepEqual(result.aha, { base, speed: base + 22, source: base === 80 ? 'default' : 'account' })
    assert.equal(result.byMember.length, 1)
    assert.deepEqual(result.panels, run(single()).panels)
    assert.ok(result.timeline.filter((e) => e.action === 'X').every((e) => e.charId === '1502'))
    if (base !== 80) {
      const self = single('off', '1511')
      if (setting !== 'owned') self.team[0].lightcone = { id: '23065', superimposition: +setting[1] }
      const r = run(self)
      assert.deepEqual(time(r), expected)
      assert.deepEqual(r.aha, { base, speed: base + 22, source: 'party' })
    }
  })
test('Aha in the lineup takes precedence, extra speed on the panel is not base speed', () => {
  const self = single('S5', '1511')
  assert.deepEqual(run(self).aha, { base: 94, speed: 116, source: 'party' })
  self.team[0].statOverrides.spd = 210
  assert.equal(run(self).aha.speed, 136)
  assert.equal(run(single('S5', '1102')).aha, undefined)
  for (const v of ['s1', 0, 'S0', 'S6', null, {}]) assert.throws(() => validateProfile(single(v), catalog))
})
test('Technique order follows positions, both moment sequences use the same Elation IDs', () => {
  const start = (ids) => {
    const p = single()
    p.team = ids.map((id) => single(undefined, id).team[0])
    p.options.techniques = true
    return run(p).timeline.filter((e) => e.av === 0)
  }
  const before = start(['1502', '1511']),
    after = start(['1511', '1502'])
  const sequence = (events) =>
    events.filter((e) => ['AHA', 'T', 'X'].includes(e.action)).map((e) => e.action + (e.charId ?? ''))
  assert.deepEqual(sequence(before), ['T1502', 'AHA', 'X1502', 'X1511'])
  assert.deepEqual(sequence(after), ['AHA', 'X1502', 'X1511', 'T1502'])
  assert.ok(before.find((e) => e.action === 'X').damage > after.find((e) => e.action === 'X').damage)
})
test('Same external timer for retained rotation, edited lineups and seeded replays', () => {
  const profile = single('S5')
  const r = run(profile)
  const series = trials({ profile, seed: 18, iterations: 4 })
  for (const [index, total] of series.totals.entries()) {
    const fight = attempt({ profile, index, seed: 18 })
    assert.deepEqual(time(fight), [73.53, 147.06])
    assert.equal(total, fight.total)
  }
  const replacement = single('off', '1511').team[0]
  const ranked = rank(profile, 0, [replacement], 'lineup')
  assert.equal(ranked.baseline, r.total)
  assert.equal(ranked.rows.find((x) => x.index === 0).total, run(single('S5', '1511')).total)
})
