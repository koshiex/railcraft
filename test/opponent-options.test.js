import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, makeMember, presets } from '../server/catalog.js'
import { planFloor, floorSettings } from '../web/floor.ts'
import { validateProfile } from '../shared/schema.js'
import { run } from '../server/model.js'
import { inspectReport } from '../tools/inspect-report.mjs'

const left = { key: 'one', team: [makeMember('1102')] }
const right = { key: 'two', team: [makeMember('1202')] }
function jobs(castorice) {
  const settings = { ...floorSettings(12, catalog.stages), stopOnLethal: true, castorice }
  return planFloor(catalog, [left], [right], settings).jobs.map((j) => validateProfile(j.profile, catalog))
}
test('4.7 ownership switch is explicit and shared across both Hall profiles', () => {
  assert.deepEqual(
    jobs(true).map((p) => p.options.castorice),
    [true, true],
  )
  assert.ok(jobs(false).every((p) => !p.options.castorice))
  const p = structuredClone(presets[1].profile)
  p.options.castorice = 1
  assert.throws(() => validateProfile(p, catalog))
})
test('An external Cocoon can buy a turn, but never two unhealed actions. Audit both endpoints', () => {
  const p = structuredClone(presets[1].profile)
  p.team = left.team
  p.battle = { ...p.battle, cycles: 6, stopOnLethal: true }
  p.options = { ...p.options, castorice: true, beamWidth: 1 }
  p.enemy = {
    ...catalog.enemies.find((e) => !e.attackId && !e.scriptAttack),
    spd: 20,
    initialAVRatio: 0.1,
    attacks: 'auto',
    incoming: { target: 'first', rawDamage: 50000, energy: 10 },
  }
  const r = run(validateProfile(p, catalog))
  inspectReport(r, p)
  const attack = r.timeline.find((x) => x.incoming)
  assert.ok(attack.incoming[0].rescue.cocoon)
  assert.ok(r.timeline.some((x) => x.expired?.charId === '1102'))
  assert.ok(r.stoppedAt > attack.av && r.stoppedAt < attack.av + 500)
  p.options.castorice = false
  const off = run(p)
  assert.equal(off.stoppedAt, attack.av)
})
