import test from 'node:test'
import assert from 'node:assert/strict'
import { presets, makeMember } from '../server/catalog.js'
import { preview, run } from '../server/model.js'
const rows = new Map()
function panel(i, id) {
  const p = presets[i].profile
  const slot = p.team.findIndex((t) => t.charId === String(id))
  return preview(p, slot).panel
}
function opening(i, id) {
  if (!rows.has(i)) rows.set(i, run(presets[i].profile))
  return rows.get(i).timeline.find((e) => e.charId === String(id) && e.snapshot).snapshot.stats
}
test('Starter builds spend the same roll budget without panel overrides; each example explains its purpose', () => {
  for (const { name, profile, note } of presets) {
    assert.ok(note?.length >= 55, name)
    for (const m of profile.team) {
      const r = m.relics
      if (!r || r.items) continue
      const count = (x) => Object.values(x.subStats).reduce((n, v) => n + v, 0)
      assert.equal(count(r), count(makeMember(m.charId).relics), m.charId)
      assert.deepEqual(m.statOverrides, {}, m.charId)
    }
  }
})
test('Jingliu gets her turn before Bronya against an Ice-weak target', () => {
  const j = panel(7, 1212),
    b = panel(7, 1101)
  assert.ok(j.spd > b.spd && b.spd > 133.34 && j.spd - b.spd < 3)
  assert.ok(j.hp >= 6000)
  assert.ok(presets[7].profile.enemy.weak.includes('Ice'))
  assert.ok(presets[7].profile.team[2].policy.buffTarget === '1212')
})
test('Presets reach their in-battle speed thresholds before temporary buffs from the rotation', () => {
  for (const i of [15, 16]) assert.ok(opening(i, 1415).spd >= 180)
  for (const i of [9, 15, 16, 17]) assert.ok(opening(i, 1409).spd >= 200)
  assert.ok(opening(21, 1503).spd >= 160)
  assert.ok(opening(0, 1102).spd >= 160)
  assert.ok(panel(0, 1306).spd >= 160)
  assert.ok(opening(18, 1410).spd >= 160 && opening(18, 1410).effectHitRate >= 1.2)
})
test('The sample teams use Fugue’s 220% bonus without sacrificing application reliability or overcapping CRIT on carries', () => {
  for (const i of [12, 19]) {
    const { effectHitRate, breakEffect } = opening(i, 1225)
    assert.ok(effectHitRate >= 2 / 3 && breakEffect >= 2.2)
  }
  const ev = opening(21, 1505).critRate
  assert.ok(ev > 0.98 && ev <= 1)
  const lunae = opening(11, 1213).critRate
  assert.ok(lunae > 0.8 && lunae <= 1)
})
