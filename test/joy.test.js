import test from 'node:test'
import assert from 'node:assert/strict'
import { presets, catalog } from '../server/catalog.js'
import { run } from '../server/model.js'
import { withNode } from '../shared/hall.js'
import { totalHP } from '../shared/formation.js'
import { reportFoes } from '../shared/legion.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { rankingScore } from '../shared/objective.js'
import { setup, close } from '../test-support/battle.js'
import { advance, logToArray } from '../vendor/engine2/sim.js'
const profile = (id) => withNode(structuredClone(presets[0].profile), catalog.stages, id)
test('3.2 and 9.2 reserve both generations separately. Hall scales the child templates before setting current HP', () => {
  for (const [id, owners, hp1, hp2, spd, total] of [
    ['3.2', [0, 3], 57396, 49197, 158.4, 293049.28],
    ['9.2', [4], 146566, 125628, 190.08, 748323.12],
  ]) {
    const p = profile(id)
    const foes = reportFoes(p)
    for (const owner of owners) {
      const children = foes.filter((t) => t.escortOf === owner)
      assert.deepEqual(
        children.map((t) => t.maxHp),
        [hp1, hp1, hp2, hp2, hp2, hp2],
      )
      assert.ok(children.every((t) => t.minion === 'joy' && t.toughness === 140 && t.spd === spd))
    }
    const other = foes.filter((t) => !t.minion && t.attackId !== 5023010).reduce((n, t) => n + t.maxHp, 0)
    close(totalHP(p.enemy), other + total * owners.length)
    p.enemy.attacks = 'off'
    assert.equal(reportFoes(p).length, 5)
  }
})
test('an otherwise empty encounter stays alive between splits, with one reward per form and a single completed group', () => {
  const p = profile('9.2')
  p.enemy = {
    ...p.enemy,
    ...p.enemy.nextWave.foes[1],
    count: 1,
    sides: undefined,
    nextWave: undefined,
    turbulence: undefined,
  }
  p.battle.cycles = 10
  const r = run(p)
  const entries = r.timeline.filter((t) => t.arrivals?.length)
  const arrivals = entries.flatMap((t) => t.arrivals)
  assert.equal(arrivals.length, 6)
  assert.deepEqual(
    arrivals.slice(0, 2).map((t) => [t.bar, t.hp, t.paid]),
    [
      [119.98, 146566, 21984.9],
      [119.98, 146566, 21984.9],
    ],
  )
  assert.deepEqual(
    arrivals.slice(2).map((t) => t.bar),
    [79.94, 79.94, 79.94, 79.94],
  )
  assert.ok(r.reachedAt != null)
  const deaths = r.timeline.filter((t) => t.defeat)
  assert.equal(deaths.length, 7)
  assert.equal(deaths.filter((e) => e.defeat.division?.punchline === 5).length, 3)
  assert.ok(deaths.every((e) => e.defeat.energy > 0))
  assert.equal(r.reinforcements.goal, 1)
  assert.equal(r.reinforcements.defeats, 1)
  assert.equal(r.reinforcements.minionKills, 0)
  close(rankingScore(r), 748323.12)
  assert.ok(Math.abs(deaths.at(-1).av - r.reachedAt) < 0.006)
  inspectReport(r, p)
})
test('3.2 cannot switch waves before the last Finale and never assigns a report slot twice', () => {
  const p = profile('3.2')
  const r = run(p)
  const children = reportFoes(p)
  const events = r.timeline.filter((e) => e.arrivals?.length)
  const arrivals = events.flatMap((e) => e.arrivals)
  assert.ok(arrivals.length >= 10)
  assert.equal(new Set(arrivals.map((a) => a.position)).size, arrivals.length)
  for (const e of events)
    for (const a of e.arrivals) assert.equal(e.wave, children[a.position].escortOf === 0 ? 1 : 2)
  for (const e of r.timeline.filter((e) => e.defeat && e.wave === 1))
    assert.ok(e.av <= r.transition.at + 0.005)
  assert.equal(r.reinforcements.defeats, 5)
  inspectReport(r, p)
})

test('Fugue: Exo-Toughness starts at zero on every new side form, including a full formation replacement', () => {
  const p = withNode(
    { ...profile('3.2'), team: structuredClone(presets[12].profile.team) },
    catalog.stages,
    '3.2',
  )
  const r = run(p)
  const event = r.timeline.find((e) => e.arrivals?.length)
  assert.ok(event)
  for (const a of event.arrivals) assert.equal(event.targetExo[a.position], 0)
  inspectReport(r, p)
})

function petals({ count = 1, heroes = 2, cycles = 1, spd = 20 } = {}) {
  const f = setup([1105, 1106].slice(0, heroes), {
    cycles,
    sp: 3,
    enemy: { count, attackId: 5023011, attacks: 'auto', spd: 100, level: 80 },
    stats: [0, 1].map(() => ({ hp: 1e5, def: 1000, effectRes: 1, energyRegen: 0, spd })),
  })
  if (count > 1) f.st.enemy.sides[0].nextAv = 500
  return {
    ...f,
    play() {
      advance(f.st, f.ctx)
      return logToArray(f.st.log).filter((e) => e.enemyMove)
    },
  }
}
test('two Preludes: four main hits, four 35% assists, exactly 27 Energy before ERR', () => {
  const f = petals({ count: 2 })
  const [hit] = f.play()
  assert.equal(hit.enemyMove.id, 502301102)
  assert.equal(hit.enemyMove.joy.assistants, 1)
  assert.equal(hit.targeting.path.length, 8)
  assert.ok(hit.targeting.path.every((id, i, x) => i % 2 === 0 || x[i - 1] !== id))
  close(
    hit.incoming.reduce((n, r) => n + r.regeneration.base, 0),
    4 * 5 + 4 * 1.75,
  )
  close(
    hit.incoming.reduce((n, r) => n + r.damage.raw, 0),
    10.8 * hit.enemyMove.strength,
  )
  assert.ok(hit.incoming.every((r) => r.effects.some((e) => e.kind === 'bliss' && e.success)))
  const solo = petals({ count: 2, heroes: 1 })
  const [one] = solo.play()
  close(one.incoming[0].regeneration.base, 27)
  close(one.incoming[0].damage.raw, 10.8 * one.enemyMove.strength)
  const controlled = petals({ count: 2 })
  controlled.st.enemy.sides[0].broken = true
  const [fewer] = controlled.play()
  close(
    fewer.incoming.reduce((n, r) => n + r.regeneration.base, 0),
    20,
  )
  assert.equal(fewer.targeting.path.length, 4)
})

test('Spiral drains and delays exactly once per marked target. A Basic clears Bliss without treating stolen SP as hero spending', () => {
  const f = petals({ cycles: 2 })
  const moves = f.play()
  const spiral = moves.find((e) => e.enemyMove.id === 502301104)
  assert.equal(spiral.enemyMove.spLost, 2)
  assert.equal(f.st.sp, 1)
  close(f.st.units[0].nextAv, 625)
  assert.ok(spiral.incoming.every((r) => r.effects.some((e) => e.kind === 'delay' && e.delay === 125)))
  assert.equal(f.st.custom[1106].threats.bliss, undefined)
  const g = petals()
  g.play()
  g.cast('basic')
  assert.equal(g.st.custom[1105].threats.bliss, undefined)
  assert.ok(g.st.custom[1106].threats.bliss)
  assert.equal(g.st.sp, 5)
  assert.equal(g.logs().at(-1).bliss.restored, 1)
})

test('one free slot means one child, and its first attack has the 40% action delay', () => {
  const f = setup([1105], {
    cycles: 1,
    enemy: {
      count: 5,
      level: 73,
      attackId: 5023010,
      attacks: 'auto',
      mode: 'normal',
      spd: 158.4,
      maxHp: 1,
      defeatAll: true,
      sides: Array.from({ length: 4 }, () => ({
        level: 73,
        attackId: 3002020,
        maxHp: 999999,
        spd: 1,
        weak: [],
        toughness: 20,
        name: 'Сосед',
      })),
    },
    stats: [{ hp: 20000, spd: 200, atk: 2000 }],
  })
  f.cast('basic')
  const arrivals = logToArray(f.st.log).flatMap((e) => e.arrivals ?? [])
  assert.equal(arrivals.length, 1)
  const current = [f.st.enemy, ...f.st.enemy.sides]
  assert.equal(current.length, 5)
  const child = current.find((e) => e.minion === 'joy')
  close(child.nextAv, 4000 / 158.4)
  assert.ok(f.st.shared.omittedHP > 0)
  assert.equal(f.st.shared.joke, 5)
})
