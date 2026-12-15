import test from 'node:test'
import assert from 'node:assert/strict'
import { presets, catalog } from '../server/catalog.js'
import { run } from '../server/model.js'
import { attackStrength } from '../shared/attacks.js'
import { withNode } from '../shared/hall.js'
import { reportFoes } from '../shared/legion.js'
import { inspectReport } from '../tools/inspect-report.mjs'

const profile = (id) => withNode(structuredClone(presets[0].profile), catalog.stages, id)

test('a summoned escort belongs to its own primary even when opposite-wave copies or stings already reserve positions', () => {
  for (const [id, position, unit, hp, atk, spd, bar] of [
    ['11.2', 1, 4012010, 155523, 616.22208, 132, 30],
    ['12.1', 1, 403205002, 520594, 500.40936, 204.6, 30],
    ['12.2', 0, 4012010, 671780, 625.5117, 132, 30],
  ]) {
    const p = profile(id)
    const foes = reportFoes(p)
    const escorts = foes.filter((x) => x.escortOf === position)
    assert.ok(escorts.length >= 2, id)
    for (const foe of escorts) {
      assert.equal(foe.attackId, unit)
      assert.equal(foe.maxHp, hp)
      assert.equal(foe.spd, spd)
      assert.equal(foe.toughness, bar)
      assert.equal(attackStrength(foe), atk)
    }
    if (id === '12.2') assert.equal(foes.filter((x) => x.copyOf != null).length, 4)
    if (id === '12.1') assert.equal(foes.filter((x) => x.minion === 'sting').length, 4)
    p.enemy.attacks = 'off'
    assert.ok(!reportFoes(p).some((x) => x.escortOf != null))
  }
})
test('first-wave escorts and the final boss have separate clocks and reports, including reversed focus', () => {
  for (const id of ['11.2', '12.1', '12.2']) {
    for (const focus of [0, 1]) {
      const p = withNode(structuredClone(presets[0].profile), catalog.stages, id, { focus })
      p.battle.cycles = 3
      p.options.beamWidth = 1
      const r = run(p)
      inspectReport(r, p)
      assert.ok(
        r.byTarget.some((t) => t.minion && t.wave === 1),
        id,
      )
      assert.ok(r.byTarget.filter((t) => t.copy || t.minion?.kind === 'sting').every((t) => t.wave === 2))
      assert.ok(
        r.timeline.some((t) => t.wave === 1 && t.arrivals?.length),
        id,
      )
    }
  }
})
