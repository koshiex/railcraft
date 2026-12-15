import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { advance, buildResult, logToArray } from '../vendor/engine2/sim.js'
import { attempt, trials } from '../server/trials.js'
import { makeMember, presets } from '../server/catalog.js'

function fight(ids, target = 'all', options = {}) {
  const f = setup(ids, {
    enemy: { level: 80, spd: 100, incoming: { target, rawDamage: 300, energy: 10 } },
    stats: ids.map(() => ({ hp: 5000, def: 2000, spd: 10, energyRegen: 0.2 })),
    cycles: 1,
    ...options,
  })
  f.play = () => {
    advance(f.st, f.ctx)
    const events = logToArray(f.st.log)
    const attack = events.find((e) => e.incoming)
    return { events, attack, members: buildResult(f.st, f.ctx, []).byMember }
  }
  return f
}

// KQM Beginner Guide: ERR applies to taking damage. Test with exact
// recipient DEF and a shield strong enough to absorb the entire hit.
test('a shielded attack grants its own energy, capped independently of HP loss and special gauges', () => {
  const f = fight([1102, 1308, 1205])
  for (const u of f.st.units) u.buffs.push({ stat: 'shield', value: 500, stacks: 1, key: 'test:barrier' })
  f.st.units[0].energy = f.ctx.members[0].energyMax - 4
  const { attack, members } = f.play()
  assert.ok(attack.incoming.every((h) => h.damage.taken === 0 && h.damage.absorbed === 100))
  const [seele, acheron, blade] = attack.incoming
  assert.deepEqual(seele.regeneration, { base: 10, generated: 12, credited: 4, overflow: 8 })
  assert.deepEqual(acheron.regeneration, { base: 10, generated: 0, credited: 0, overflow: 0, special: true })
  assert.equal(acheron.energyBefore, acheron.energyAfter)
  assert.equal(blade.regeneration.credited, 12)
  assert.equal(f.st.custom[1205].charge, 0)
  assert.deepEqual(members[0].enemyEnergy, { attacks: 1, ...seele.regeneration })
  assert.equal(members[1].enemyEnergy.credited, 0)
})
test('Fu Xuan only receives attack energy when she was targeted as well as absorbing damage', () => {
  for (const target of ['first', 'all']) {
    const f = fight([1102, 1208], target, { options: { techniques: true } })
    const { attack, members } = f.play()
    assert.ok(attack.incoming[1].damage.transferred > 0)
    assert.equal(attack.incoming[1].regeneration?.credited, target === 'first' ? undefined : 12)
    assert.equal(members[1].enemyEnergy?.attacks, target === 'first' ? undefined : 1)
    assert.equal(members[0].enemyEnergy.credited, 12)
  }
})
test('the hit unlocks an immediate Ultimate at the same AV and does not absorb reaction or cast energy', () => {
  for (const missing of [12, 13]) {
    const f = fight([1102], 'first', { policy: [{ ultMode: 'asap' }] })
    f.st.units[0].energy = f.ctx.members[0].energyMax - missing
    const { events, members } = f.play()
    assert.deepEqual(
      events.filter((e) => e.action === 'Q').map((e) => e.av),
      missing === 12 ? [100] : [],
    )
    assert.equal(members[0].enemyEnergy.credited, 12)
  }
  const yunli = fight([1221])
  const { members } = yunli.play()
  close(members[0].enemyEnergy.credited, 12)
  assert.ok(yunli.st.units[0].energy >= 30) // Her extra 15 also receives ERR.
})
test('per-member receipts in a seeded series reconcile to its individual attempts, including AoE', () => {
  const p = structuredClone(presets[0].profile)
  p.team = ['1102', '1308'].map(makeMember)
  p.battle.cycles = 2
  p.options.beamWidth = 1
  p.enemy.incoming = { target: 'all', rawDamage: 300, energy: 15 }
  const input = { profile: p, seed: 481 }
  const batch = trials({ ...input, iterations: 8 })
  const repeats = batch.totals.map((_, index) => attempt({ ...input, index }))
  for (const [i, m] of p.team.entries()) {
    const row = batch.enemyEnergy[i]
    assert.equal(row.charId, m.charId)
    const receipts = repeats.flatMap((r) => r.timeline.flatMap((e) => e.incoming?.[i]?.regeneration ?? []))
    assert.ok(receipts.length > 0)
    assert.equal(row.attacks, receipts.length)
    for (const k of ['base', 'generated', 'credited', 'overflow'])
      close(
        row[k],
        receipts.reduce((s, h) => s + h[k], 0),
      )
  }
})
