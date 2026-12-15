import test from 'node:test'
import assert from 'node:assert/strict'
import { close, setup } from '../test-support/battle.js'
import { advance, logToArray } from '../vendor/engine2/sim.js'
import { catalog, presets } from '../server/catalog.js'
import { withNode } from '../shared/hall.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { run } from '../server/model.js'

function duel(id = 1102, n = 1) {
  const f = setup([id], {
    enemy: {
      count: n,
      level: 80,
      mode: 'normal',
      attackId: 2022010,
      attacks: 'auto',
      spd: 100,
      maxHp: 100,
      toughness: 30,
      defeatAll: true,
    },
    stats: [{ hp: 10000, spd: 20, energyRegen: 0, atk: 2000 }],
  })
  return { ...f, all: () => logToArray(f.st.log) }
}

test('Rebirth restores half a bar without overkill transfer, Energy or an early Resurgence. The second defeat counts', () => {
  const f = duel()
  // Isolate the kill trigger from Seele’s separate 50% HP threshold.
  f.st.custom[1102].freeSkillUsed = true
  f.cast('basic')
  const { st } = f
  const e = f.all().find((e) => e.rebirth)
  assert.ok(e)
  assert.equal(e.rebirth.healed, 50)
  assert.ok(e.rebirth.overkill > 500)
  assert.equal(st.enemy.healed, 50)
  assert.equal(st.enemy.effective, 100)
  assert.equal(st.enemy.spdCur, 150)
  close(st.enemy.nextAv, 10000 / 150)
  assert.equal(st.units[0].energy, 20)
  assert.ok(!st.shared.resurgences?.length)
  assert.equal(st.enemy.defeat, undefined)
  assert.ok(st.reachedAt == null)
  f.cast('basic')
  assert.equal(st.reachedAt, 0)
  assert.equal(f.all().filter((e) => e.defeat).length, 1)
  assert.equal(f.all().at(-1).defeat.energy, 10)
})

test('Seele’s free Skill at half HP can kill the revived soldier. Only this second hit pays 10 Energy', () => {
  const f = duel()
  f.cast('basic')
  assert.deepEqual(
    f.all().map((e) => e.action),
    ['basic', 'rebirth', 'E*', 'defeat'],
  )
  assert.equal(f.all()[1].defeat, undefined)
  assert.equal(f.all().at(-1).defeat.energy, 10)
  assert.equal(f.st.units[0].energy, 30)
})

test('Luka A2 strips Rebirth before even a lethal Skill', () => {
  const f = duel(1111)
  const e = f.cast('skill')
  assert.deepEqual(e.stripped, [{ slot: 0, effect: 'rebirth' }])
  assert.ok(!f.all().some((e) => e.rebirth))
  assert.equal(f.st.reachedAt, 0)
})

test('dispel timing: Pela targets the focus and Luocha can strip an entire wave before dealing damage', () => {
  const single = duel(1106, 2)
  const e = single.cast('skill')
  assert.deepEqual(e.stripped, [{ slot: 0, effect: 'rebirth' }])
  assert.equal(single.st.field.slots.length, 1)
  assert.equal(single.st.field.slots[0], 1)
  assert.ok(!single.all().some((e) => e.rebirth))
  const aoe = duel(1203, 3)
  const u = aoe.cast('ult')
  assert.deepEqual(
    u.stripped.map((d) => d.slot),
    [0, 1, 2],
  )
  assert.equal(aoe.all().filter((e) => e.defeat).length, 3)
  assert.ok(!aoe.all().some((e) => e.rebirth))
  assert.equal(aoe.st.reachedAt, 0)
})

test('a revived soldier clears break and debuffs before attacking at the increased speed for 15', () => {
  const f = duel(1105)
  const en = f.st.enemy
  en.broken = true
  en.toughness = 0
  en.debuffs.push({ key: 'test', stat: 'slow', value: 0.2, stacks: 1 })
  f.cast('basic')
  assert.equal(en.broken, false)
  assert.equal(en.toughness, 30)
  assert.equal(en.debuffs.length, 0)
  advance(f.st, f.ctx)
  const strike = f.all().find((e) => e.enemyMove)
  close(strike.av, 66.67)
  assert.equal(strike.incoming[0].regeneration.base, 15)
})

test('Hall 8.1 and 3.1 count both soldiers only once and reconcile revival HP in the finite-goal ledger', () => {
  for (const id of ['3.1', '8.1']) {
    const p = withNode(structuredClone(presets[0].profile), catalog.stages, id)
    const r = run(p)
    assert.equal(r.timeline.filter((e) => e.rebirth).length, 2)
    assert.ok(r.reinforcements.healed > 0)
    inspectReport(r, p)
    p.enemy.attacks = 'off'
    const off = run(p)
    assert.ok(!off.timeline.some((e) => e.rebirth))
    inspectReport(off, p)
  }
})
