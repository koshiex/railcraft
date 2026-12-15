import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeMember, presets } from '../server/catalog.js'
import { run, rank } from '../server/model.js'

const profile = (...ids) => ({ ...presets[0].profile, team: ids.map(makeMember) })
test('combat snapshots keep pre-cast resources, active stats, grantor and ally-only casts', () => {
  const p = profile('1102', '1202')
  p.enemy = { ...p.enemy, attacks: 'off' } // Only Tingyun’s own resource change.
  p.battle = { ...p.battle, startSP: 3, startEnergyPct: 0, cycles: 1 }
  const [seele, ting] = p.team
  seele.policy.mode = 'basicOnly'
  ting.policy.mode = 'skillFirst'
  ting.policy.buffTarget = seele.charId
  seele.statOverrides = { spd: 105, atk: 1000 }
  ting.statOverrides = { spd: 130, atk: 2000 }
  for (const m of p.team) {
    m.lightcone = null
    m.relics = null
    m.policy.ultMode = 'off'
  }
  const r = run(p)
  const [e, a] = r.timeline.filter((t) => t.charId && ['A', 'E'].includes(t.action))
  assert.equal(e.charId, '1202')
  assert.equal(e.action, 'E')
  assert.equal(e.damage, 0)
  assert.equal(e.snapshot.sp, 3)
  assert.equal(e.sp, 2)
  // Jubilant Passage restores 5 before the first action even at 0 initial energy.
  assert.equal(e.snapshot.energy, 5)
  assert.equal(e.energy, 35)
  assert.equal(a.snapshot.sp, 2)
  assert.equal(a.sp, 3)
  assert.equal(a.snapshot.stats.spd, 105)
  assert.ok(a.snapshot.stats.atk > 1000)
  assert.ok(a.snapshot.effects.some((b) => b.source === '1202' && b.stat.startsWith('atk') && b.value > 0))
  assert.equal(r.panels[0].atk, 1000)
  const check = rank(p, 0, [seele])
  assert.ok(
    check.rows.every((row) => row.total === r.total),
    'compact and inspectable simulations choose the same outcome',
  )
})
test('Evanescia and Yunli accumulate two ultimates, Phainon E6 hides the unbounded overflow cap', () => {
  for (const [id, cost, max] of [
    ['1505', 240, 480],
    ['1221', 120, 240],
    ['1408', 12, null],
    ['1220', 6, 12],
    ['1407', 34000, 34000],
    ['1308', 9, 9],
  ]) {
    const p = profile(id)
    if (id === '1408') p.team[0].eidolon = 6
    const m = run(p).byMember[0]
    assert.equal(m.resource.cost, cost, id)
    assert.equal(m.resource.max, max, id)
  }
})
