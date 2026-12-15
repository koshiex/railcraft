import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import {
  advance,
  buildResult,
  castSkill,
  cloneState,
  hookApi,
  logToArray,
  ultReady,
} from '../vendor/engine2/sim.js'
import { seats } from '../vendor/engine2/recipients.js'
import { character, restore } from '../vendor/engine2/health.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { cleanse } from '../vendor/engine2/enemy-effects.js'

function combat(ids = [1105, 1202]) {
  const f = setup(ids, {
    stats: ids.map(() => ({ spd: 8, def: 1000, hp: 60000, effectRes: 1, energyRegen: 0 })),
    enemy: {
      attackId: 1014010,
      attacks: 'auto',
      count: 1,
      level: 80,
      maxHp: 1000000,
      toughness: 600,
      mode: 'normal',
      allowBreak: true,
      defeatAll: true,
      spd: 100,
    },
    cycles: 9,
  })
  function reach(av, state = f.st) {
    f.ctx.totalAV = av
    state.done = false
    advance(state, f.ctx)
    return logToArray(state.log)
  }
  function hit(toughness, mult = 0.1) {
    const part = { mult, scaling: 'atk', element: 'Thunder', target: 'single', dmgType: 'basic', position: 1 }
    const skill = {
      ...f.ctx.members[1].skills.basic,
      hits: [part],
      toughness: { main: toughness, focus: 1 },
      spCost: 0,
    }
    return castSkill(f.st, f.ctx, 1, skill, 'A', { noEnergy: true, noSP: true })
  }
  return { ...f, reach, hit }
}
test('the arm seizes only a hero, suppresses healing, and restores hit energy for each squeeze', () => {
  const f = combat()
  const log = f.reach(210)
  const grasp = log.find((e) => e.enemyMove?.id === 101204004)
  assert.equal(grasp?.av, 200)
  const h = grasp.incoming[0]
  close(h.regeneration.base, 10)
  close(h.damage.raw, 30000)
  close(h.damage.defense, 0.5)
  const i = f.ctx.members.findIndex((m) => m.charId === h.charId)
  assert.ok(!seats(f.st, f.ctx).includes(i))
  const api = hookApi(f.st, f.ctx, i)
  assert.equal(cleanse(api), undefined)
  const before = api.custom.hpRatio
  restore(api, character(api), 300)
  close(api.custom.hpRatio, before)
  api.unit.energy = api.member.energyMax
  api.member.policy.ultMode = 'asap'
  assert.equal(ultReady(f.st, f.ctx, i), false)
  const copy = cloneState(f.st)
  const after = f.reach(380)
  const squeezes = after.filter((e) => e.enemyMove?.id === 101204005)
  assert.deepEqual(
    squeezes.map((e) => [e.av, e.incoming[0].charId, e.incoming[0].regeneration.base]),
    [
      [283.33, h.charId, 10],
      [366.67, h.charId, 10],
    ],
  )
  assert.ok(!after.some((e) => !e.position && e.av > 200 && e.incoming?.some((t) => t.charId === h.charId)))
  assert.deepEqual(f.reach(380, copy), after)
})
test('breaking or killing the arm frees the hero without losing the next natural turn', () => {
  for (const destroy of [false, true]) {
    const f = combat()
    const log = f.reach(210)
    const h = log.find((e) => e.enemyMove?.id === 101204004)?.incoming[0]
    assert.ok(h)
    assert.equal(seats(f.st, f.ctx).length, 1)
    f.hit(destroy ? 0 : 300, destroy ? 5000 : 0.1)
    assert.equal(seats(f.st, f.ctx).length, 2)
    if (destroy) assert.equal(combatView(f.st, f.ctx).enemyCount, 1)
    else assert.ok(f.st.enemy.sides[0].broken)
  }
})
test('release and overload do not grant a kill or fake energy outside the explosion', () => {
  const f = combat()
  const log = f.reach(550)
  const release = log.find((e) => e.enemyMove?.id === 101204007)
  assert.equal(release?.av, 450)
  assert.ok(!release.incoming)
  assert.equal(seats(f.st, f.ctx).length, 2)
  const bomb = log.find((e) => e.enemyMove?.id === 101204006)
  assert.equal(bomb.av, 533.33)
  assert.equal(bomb.incoming[0].regeneration.base, 25)
  assert.equal(f.st.enemy.sides.length, 0)
  const r = buildResult(f.st, f.ctx, [])
  assert.equal(r.byTarget[1].defeats, 0)
  assert.ok(r.byTarget[1].minion.dismissed)
})
test('a lone hero is never removed from the field and Svarog uses Shrewd Bombing instead of a second arm', () => {
  const f = combat([1105])
  const log = f.reach(420)
  assert.ok(log.some((e) => e.position && e.av === 200 && e.enemyMove?.id === 101204003))
  assert.ok(!log.some((e) => e.enemyMove?.id === 101204004))
  assert.deepEqual(
    log.filter((e) => !e.position && e.av === 400 && e.enemyMove).map((e) => e.enemyMove.id),
    [101401002, 101401004],
  )
})
