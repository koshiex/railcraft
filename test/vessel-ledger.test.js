import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, presets } from '../server/catalog.js'
import { withNode } from '../shared/hall.js'
import { run } from '../server/model.js'
import { inspectReport } from '../tools/inspect-report.mjs'

// The life bar is replaced while Silent Sorrow is charging. Absorption
// returns the outstanding HP on the new bar, not on the discarded one.
test('vessel healing during Gluttony is available to suppression, previous healing is not', () => {
  const p = withNode(structuredClone(presets[3].profile), catalog.stages, '11.2', { focus: 1 })
  // Offset the Lieutenant's first wave clock to make both absorptions fall
  // on opposite sides of the invasion in this controlled rotation.
  p.enemy.sides[0].spd = 155
  p.battle.cycles = 6
  p.options.beamWidth = 1
  const r = run(p)
  const t = r.byTarget[2]
  const start = r.timeline.findIndex((e) => e.invasion && e.position === 2)
  assert.ok(start > 0)
  const restored = r.timeline
    .slice(start + 1)
    .filter((e) => e.position === 2)
    .reduce((n, e) => n + (e.vessels?.healed ?? 0), 0)
  assert.ok(restored > 0 && t.healed - restored > 0.05)
  assert.equal(t.hpLeft, 0)
  assert.ok(Math.abs(2 * t.invasion.suppressed - t.invasion.hp - restored) < 0.11)
  inspectReport(r, p)
})
