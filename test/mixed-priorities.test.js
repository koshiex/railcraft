import assert from 'node:assert/strict'
import test from 'node:test'
import { makeMember, presets, catalog } from '../server/catalog.js'
import { withNode } from '../shared/hall.js'
import { rankOrder } from '../shared/objective.js'
import { run } from '../server/model.js'
import { attempt, trials } from '../server/trials.js'
function team() {
  const p = structuredClone(presets[0].profile)
  p.team = ['1102', '1306', '1202', '1217'].map(makeMember)
  return p
}
function fixed(p, mask) {
  const q = structuredClone(p)
  for (const [i, m] of q.team.entries()) {
    if (m.policy.mode === 'auto') m.policy.mode = mask & (1 << i) ? 'skillFirst' : 'basicOnly'
    if (m.policy.ultMode === 'auto') m.policy.ultMode = 'asap'
  }
  return q
}
test('Search also compares every split of automatic SP spenders and generators', () => {
  const p = team()
  p.enemy.attacks = 'off' // Fixed EEEA reference with no hit energy.
  const r = run(p)
  const forced = run(fixed(p, 7))
  assert.ok(r.total >= forced.total, r.total + ' below EEEA ' + forced.total)
  assert.equal(r.search.fixedPriorities, 16)
  for (let mask = 0; mask < 16; mask++) {
    const s = run(fixed(p, mask))
    assert.ok(rankOrder(r, s) <= 0)
    assert.equal(s.search.fixedPriorities ?? 0, 0)
  }
  assert.equal(r.rotation['1217'], 'A Q A A A Q A')
  assert.equal(r.search.priorities?.join(''), 'EEEA')
  const input = { profile: p, seed: 20261214 }
  const replay = attempt({ ...input, index: 1 })
  const control = attempt({ ...input, profile: fixed(p, 7), index: 1 })
  assert.equal(replay.total, control.total)
  assert.deepEqual(replay.rotation, control.rotation)
  assert.equal(trials({ ...input, iterations: 2 }).baseline, r.total)
})
test('Fixed positions stay fixed and the Hall objective takes priority over raw damage', () => {
  for (const n of [1, 2, 3]) {
    const p = withNode(team(), catalog.stages, '12.2')
    p.options.beamWidth = 1
    p.battle.cycles = 2
    const slots = [2, 0, 3, 1]
    for (const i of slots.slice(n))
      Object.assign(p.team[i].policy, { mode: 'sequence', sequence: 'AE', ultMode: 'off' })
    const a = run(p)
    assert.equal(a.search.fixedPriorities, 2 ** n)
    for (let k = 0; k < 2 ** n; k++) {
      const mask = slots.slice(0, n).reduce((m, i, j) => (k & (1 << j) ? m | (1 << i) : m), 0)
      const b = run(fixed(p, mask))
      assert.ok(rankOrder(a, b) <= 0)
    }
  }
})

test('Starting another search path cannot duplicate the team warning for Summeretto E6', () => {
  const p = team()
  p.team[0] = { ...makeMember('1512'), eidolon: 6 }
  const r = run(p)
  assert.equal(r.warnings.filter((t) => t.includes('Зарянка Яснопея E6')).length, 1)
})

test('The E2 Sparxie bonus action before the first turn already uses the chosen policy', () => {
  const p = team()
  p.team = ['1501', '1511'].map(makeMember)
  p.team[0].eidolon = 2
  p.team[1].eidolon = 6
  p.options.beamWidth = 1
  p.options.techniques = true
  Object.assign(p.battle, { cycles: 1, startEnergyPct: 0, startSP: 0 })
  const a = run(p)
  const b = run(fixed(p, 0))
  const first = b.timeline.find((e) => e.charId === '1501' && ['A', 'E'].includes(e.action))
  assert.equal(first.av, 0)
  assert.equal(first.action, 'A')
  assert.equal(a.search.baseline_basicOnly, Math.round(b.total))
  assert.equal(a.search.baseline_skillFirst, Math.round(run(fixed(p, 3)).total))
})
