import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog, makeMember, presets } from '../server/catalog.js'
import { validateProfile } from '../shared/schema.js'
import { withWave, withNode } from '../shared/hall.js'
import { hasScriptedAttacks } from '../shared/formation.js'
import { attackStrength, knownAttack, skillInfo } from '../shared/attacks.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { run } from '../server/model.js'
import { attempt } from '../server/trials.js'
function team() {
  const p = structuredClone(presets[0].profile)
  p.team = [makeMember('1105'), makeMember('1001')]
  p.options.beamWidth = 1
  p.battle.cycles = 5
  return p
}
test('every starting creature has a registered action plan or a dedicated boss controller', () => {
  const entries = catalog.stages.flatMap((w) => w.positions)
  assert.equal(entries.length, 108)
  assert.equal(new Set(entries.map((x) => x.id)).size, 42)
  const missing = new Set()
  for (const { id, foe } of entries) {
    if (!foe.attackId) {
      if (!foe.scriptAttack) missing.add(id)
      continue
    }
    assert.equal(foe.attackId, id)
    assert.ok(knownAttack(id))
    assert.equal(foe.attackGroup, 'hall')
    assert.ok(attackStrength(foe) > 0)
  }
  assert.deepEqual([...missing], [])
})
test('all 48 standalone waves produce auditable energy from actual hits and can be silenced', () => {
  const p = team()
  const missing = []
  for (const w of catalog.stages) {
    for (const full of [false, true]) {
      const copy = withWave(p, w, undefined, false, full)
      validateProfile(copy, catalog)
      const r = run(copy)
      if (!hasScriptedAttacks(copy.enemy) || !r.timeline.some((e) => e.incoming))
        missing.push(w.key + (full ? ' finite' : ''))
      inspectReport(r, copy)
      copy.enemy.attacks = 'off'
      const control = run(copy)
      assert.ok(!control.timeline.some((e) => e.incoming || e.affliction), w.key)
      assert.ok(!control.byMember.some((e) => e.enemyEnergy), w.key)
    }
  }
  assert.deepEqual(missing, [])
})
test('individual Hall boss controllers report the skill which paid energy. Manual packets have no game ID', () => {
  const p = team()
  p.battle.cycles = 7
  for (const [key, opening] of [
    ['10.2.2', 302402002],
    ['12.1.2', 302403001],
    ['12.2.2', 401401204],
  ]) {
    const profile = withWave(
      p,
      catalog.stages.find((s) => s.key === key),
      0,
      false,
      true,
    )
    // The carrier absorbs copies only after the body enters the second phase.
    if (key === '12.2.2') profile.team = presets[23].profile.team
    const r = run(profile)
    const attacks = r.timeline.filter((e) => e.incoming)
    assert.equal(attacks[0].enemyMove?.id, opening, key)
    for (const { enemyMove: move, incoming: hits, skillName } of attacks) {
      assert.equal(move.attackId, Math.floor(move.id / 100))
      assert.ok(skillName.includes(skillInfo(move.id).name))
      assert.equal(move.energy, skillInfo(move.id).energy)
      const sum = hits.reduce((n, h) => n + h.regeneration.base, 0)
      assert.equal(sum, move.energy * (move.bounces ?? hits.length))
    }
    if (key === '10.2.2') {
      const setup = attacks.find((e) => e.sam?.skills?.includes(4))
      assert.equal(setup.enemyMove.id, 302402002)
      assert.equal(setup.enemyMove.scale, 2.4)
    }
    if (key === '12.1.2') assert.ok(attacks.some((e) => e.enemyMove.id === 802201201))
    if (key === '12.2.2') {
      assert.ok(attacks.some((e) => e.hearse && e.enemyMove.id === 401402003))
      const volley = attacks.find((e) => e.nikador === 14)
      assert.equal(volley.enemyMove.id, 401401208)
      assert.equal(volley.enemyMove.bounces, 10)
    }
    profile.enemy.incoming = { target: 'first', energy: 7, hpLoss: 0 }
    const forced = run(profile).timeline.filter((e) => e.incoming)
    assert.ok(forced.length)
    assert.ok(forced.every((e) => !e.enemyMove && e.incoming[0].regeneration.base === 7))
  }
})
test('all 24 joined Hall nodes produce auditable records under random and fixed target policies', () => {
  const p = team()
  let count = 0
  for (const w of catalog.stages.filter((w) => w.key.endsWith('.1'))) {
    count++
    const copy = withNode(p, catalog.stages, w.key.slice(0, -2))
    validateProfile(copy, catalog)
    const report = run(copy)
    assert.ok(
      report.timeline.some((e) => e.incoming || e.affliction),
      w.key,
    )
    inspectReport(report, copy)
    const rolled = attempt({ profile: copy, seed: 12893, index: 2 })
    inspectReport(rolled, copy)
  }
  assert.equal(count, 24)
})

test('7.2 healing on an incubated minion never replenishes a required Hall HP bar', () => {
  const p = withNode(team(), catalog.stages, '7.2')
  const r = attempt({ profile: p, seed: 12893, index: 2 })
  const hounds = r.timeline.filter((e) => e.enemyMove?.id === 101201002)
  const receipts = hounds.flatMap((e) => e.enemyMove.restored ?? [])
  const adds = receipts.filter((x) => r.byTarget[x.position].minion)
  assert.ok(adds.length > 0)
  const total = hounds.reduce((n, e) => n + e.enemyMove.healing, 0)
  assert.ok(Math.abs(total - receipts.reduce((n, x) => n + x.hp, 0)) < 1e-6)
  assert.ok(Math.abs(total - adds.reduce((n, x) => n + x.hp, 0) - r.reinforcements.healed) < 0.051)
  inspectReport(r, p)
})
