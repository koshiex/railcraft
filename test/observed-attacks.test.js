import test from 'node:test'
import assert from 'node:assert/strict'
import { close } from '../test-support/battle.js'
import { catalog } from '../server/catalog.js'
import { run } from '../server/model.js'
import { scenarios } from '../server/scenarios.js'
import { validateProfile } from '../shared/schema.js'
import { measure } from '../shared/measure.js'

test('Miyoushe frames: one AoE, direct energy plus talent and counter, at two different ERR values', () => {
  const p = validateProfile(scenarios.gatekeeper(), catalog)
  assert.equal(p.enemy.incoming, undefined)
  const r = run(p)
  const hit = r.timeline.find((e) => e.action === 'enemy')
  assert.equal(hit.enemyMove.id, 201301002)
  assert.equal(hit.enemyMove.target, 'all')
  assert.deepEqual(
    hit.incoming.map((h) => h.charId),
    ['1105', '1221'],
  )
  assert.deepEqual(
    hit.incoming.map((h) => h.energyBefore),
    [78, 146],
  )
  assert.deepEqual(
    hit.incoming.map((h) => h.energyAfter),
    [84.75, 151.25],
  )
  const [n, y] = hit.incoming
  close(n.hpBefore * 7000, 6618)
  close(y.hpBefore * 3885, 2818)
  assert.ok(Math.abs(n.hpAfter * 7000 - 6236) < 1)
  assert.ok(Math.abs(y.hpAfter * 3885 - 2437) < 1)
  close(n.damage.taken, (18 * 30.684488 * 1.5 * 1000) / 2167)
  close(y.damage.taken, (18 * 30.684488 * 1.5 * 1000) / 2172)
  close(n.energyAfterReactions, 78 + 5 * 1.35)
  close(y.energyAfterReactions, 146 + (5 + 15 + 5) * 1.05)
  assert.ok(r.timeline.some((e) => e.action === 'F' && e.charId === '1221' && e.av === hit.av))
  assert.deepEqual(
    catalog.benchmarks
      .filter((row) => row.replay?.incoming === 'energy')
      .map((row) => measure(r, row.replay).value),
    [6.75, 26.25],
  )
  assert.equal(
    measure(
      { timeline: [{ ...hit, incoming: [{ ...n, energyAfterReactions: undefined }] }] },
      { action: 'enemy', charId: '1105', incoming: 'energy' },
    ),
    null,
  )
})

test('Personal opening energy is absolute, accepts zero, respects caps and rejects substitute resources', () => {
  const p = scenarios.gatekeeper()
  const n = p.team[0]
  assert.equal(catalog.characters.find((c) => c.id === n.charId).energyMax, 90)
  assert.equal(catalog.characters.find((c) => c.id === '1221').energyMax, 240)
  for (const value of [-0.01, 90.01, Infinity, '5', NaN]) {
    n.startEnergy = value
    assert.throws(() => validateProfile(p, catalog))
  }
  for (const value of [0, 45.25, 90]) {
    n.startEnergy = value
    const r = run(validateProfile(p, catalog))
    const h = r.timeline.find((e) => e.action === 'enemy').incoming[0]
    assert.equal(h.energyBefore, value)
    assert.equal(h.energyAfter, Math.min(90, value + 6.75))
  }
  delete n.startEnergy
  p.battle.startEnergyPct = 0.25
  assert.equal(
    run(validateProfile(p, catalog)).timeline.find((e) => e.action === 'enemy').incoming[0].energyBefore,
    22.5,
  )
  n.charId = '1308'
  n.startEnergy = 1
  assert.throws(() => validateProfile(p, catalog), /энерг/iu)
})
