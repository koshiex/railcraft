import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, makeMember, presets } from '../server/catalog.js'
import { avatar, output } from '../test-support/showcase.js'
import { parseShowcase } from '../shared/showcase.js'
import { validateProfile } from '../shared/schema.js'
import { floorSettings, planFloor } from '../web/floor.ts'
import { scanTeams, floorCandidates } from '../web/floor-teams.ts'

const ids = ['1001', '1002', '1003', '8008', '1413', '1213', '1013', '1307']
function snapshot() {
  const members = ids.map((x) => avatar(+x))
  for (const i of [2, 6]) members[i].equipment.tid = 23000
  return parseShowcase(output(...members), catalog)
}
const from = (keys = ids.slice(0, 4)) => ({ team: keys.map((id) => makeMember(String(id))) })
const initial = presets[0].profile
const cfg = floorSettings(6, catalog.stages)
test('Full account builds use actual levels, owned cones and 48 different relics with no sharing', () => {
  const inv = snapshot()
  const roster = scanTeams(catalog, inv)
  assert.equal(roster.available.length, 8)
  assert.deepEqual(roster.missing, [])
  const [left, right] = [ids.slice(0, 4), ids.slice(4)].map((v, i) =>
    roster.resolve({ key: 'u' + i, name: 'User ' + i, team: from(v).team }),
  )
  assert.ok(left.candidate && right.candidate)
  const plan = planFloor(catalog, [left.candidate], [right.candidate], cfg)
  assert.equal(plan.pairs.length, 1)
  const both = plan.jobs.flatMap((j) => validateProfile(j.profile, catalog).team)
  assert.equal(new Set(both.flatMap((m) => m.relics.items.map((x) => x.id))).size, 48)
  assert.deepEqual(
    both.filter((m) => m.lightcone.id === '23000').map((m) => m.coneSource.owner),
    ['1003', '1013'],
  )
  assert.ok(both.every((m) => m.eidolon === 5 && m.skillLevels.talent === 8))
  assert.ok(both.every((m) => Object.keys(m.statOverrides).length === 0))
})
test('A preset can use the alternate Trailblazer gender on the same Path, never their other Path', () => {
  const roster = scanTeams(catalog, snapshot())
  const { team } = from(['1001', '8007', '1307'])
  team[0].policy.buffTarget = '8007'
  team[1].statOverrides.spd = 212
  const r = roster.resolve({ key: 'one', name: 'A', team })
  assert.deepEqual(
    r.candidate.team.map((m) => m.charId),
    ['1001', '8008', '1307'],
  )
  assert.deepEqual(r.candidate.team[1].statOverrides, {})
  assert.equal(r.candidate.team[0].policy.buffTarget, '8008')
  assert.equal(team[0].policy.buffTarget, '8007')
  const missing = roster.resolve({ key: 'two', name: 'B', team: from([8005]).team })
  assert.equal(missing.candidate, undefined)
  assert.match(missing.reason, /нет в файле/)
})
test('Unavailable rows cannot inherit demo gear and no cone in the scan means no cone on that side', () => {
  const inv = snapshot()
  inv.items = inv.items.filter((p) => p.owner !== '1001' || p.slot !== 'head')
  inv.cones = inv.cones.filter((l) => l.owner !== '1002')
  const roster = scanTeams(catalog, inv)
  assert.equal(roster.available.length, 7)
  assert.equal(roster.missing.length, 1)
  const own = roster.resolve({ key: 'a', name: 'Current', team: from([1002]).team })
  assert.equal(own.candidate.team[0].lightcone, null)
  assert.equal(own.candidate.team[0].coneSource, undefined)
  const bad = roster.resolve({ key: 'b', name: 'Current', team: from().team })
  assert.match(bad.reason, /5 ?\/ ?6/)
})
test('Duplicate current, preset and saved team share one entry, training team is excluded', () => {
  const saved = [{ id: 'date1', name: 'Original', profile: structuredClone(initial) }]
  const all = floorCandidates(catalog, presets, saved, initial)
  assert.equal(all.list.length, 28)
  assert.equal(all.list.find((v) => v.key === 'current').team[0].charId, '1102')
  assert.equal(all.duplicates, 2)
  assert.ok(!all.list.some((v) => v.name.includes('учебный')))
  const account = floorCandidates(catalog, presets, saved, { ...initial, ...from() }, snapshot())
  assert.ok(account.list.length)
  assert.ok(account.excluded.length > 20)
  for (const x of account.list) for (const m of x.team) assert.equal(m.relics.items.length, 6)
})
