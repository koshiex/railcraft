import test from 'node:test'
import assert from 'node:assert/strict'
import { raiseGlory } from '../vendor/engine2/nikador.js'
import { setup, close } from '../test-support/battle.js'
import { catalog, presets } from '../server/catalog.js'
import { withWave } from '../shared/hall.js'
import { configuration } from '../server/model.js'
import { advance, logToArray, castSkill } from '../vendor/engine2/sim.js'

function battle(key, ids = [1105], ultMode = 'asap') {
  const stage = catalog.stages.find((s) => s.key === key)
  const { enemy } = configuration(withWave(presets[0].profile, stage, 0, false, true))
  const f = setup(ids, {
    enemy,
    options: { details: true },
    stats: ids.map(() => ({ atk: 2150, hp: 30000, def: 1150, spd: 20, effectRes: 0, energyRegen: 0 })),
    policy: ids.map(() => ({ ultMode })),
  })
  function until(at) {
    for (const u of f.st.units) u.nextAv = at
    advance(f.st, f.ctx)
    return logToArray(f.st.log)
  }
  return { ...f, until }
}
test('an Ultimate paid for by the first hit acts before the second skill or summon at the same AV', () => {
  for (const [key, start, until, energy] of [
    ['12.2.2', 75, 69, 10],
    ['10.2.2', 60, 171, 20],
    ['12.1.2', 80, 64, 0],
  ]) {
    const f = battle(key)
    f.st.units[0].energy = start
    const events = f.until(until)
    const i = events.findIndex((e) => e.action === 'Q')
    assert.ok(i > 0, key)
    const first = events.slice(0, i).findLast((e) => e.incoming)
    const ult = events[i]
    const second = events.slice(i + 1).find((e) => e.incoming || e.arrivals)
    assert.equal(first.incoming[0].energyAfter, 90)
    assert.equal(first.av, ult.av)
    assert.equal(ult.av, second.av)
    if (energy) {
      assert.equal(second.incoming[0].regeneration.credited, energy)
      assert.equal(second.incoming[0].energyBefore, ult.energy)
    } else assert.ok(second.arrivals?.length)
  }
})
test('Hearse hits heroes only, gives them 20 each, then delays only those whose sign survives', () => {
  const f = battle('12.2.2', [1105, 1211, 1106, 1402], 'off')
  f.cast('skill', 3)
  for (const t of f.st.timers) t.nextAv = 900
  const punch = (base, position = 0) => {
    const h = {
      dmgType: 'basic',
      element: 'Thunder',
      mult: base / 900,
      scaling: 'atk',
      target: 'single',
      position,
    }
    return castSkill(
      f.st,
      f.ctx,
      0,
      { ...f.ctx.members[0].skills.basic, hits: [h], toughness: {}, spCost: 0 },
      'A',
      { noSP: true, noEnergy: true },
    )
  }
  punch(20000000)
  const intro = f.until(1)
  // Protect against N06 without blocking the subsequent Hearse imprisonment.
  for (const u of f.st.units) raiseGlory(u)
  const owner = intro.find((e) => e.summon).summon.find((x) => x.position === 1).owner
  punch(3000000, 1)
  f.st.pending = null
  const end = f.until(177).find((e) => e.hearse)
  assert.equal(end.incoming.length, 4)
  for (const t of end.incoming) {
    assert.equal(t.owner, undefined)
    assert.equal(t.regeneration.base, 20)
    assert.equal(t.effects?.[0]?.kind, t.charId === owner ? undefined : 'imprisonment')
    if (t.charId !== owner) close(t.effects[0].delay, 150)
  }
})

test('Titan still intact: only two stacks of Glory stop N06 imprisonment before Glory expires', () => {
  for (const intact of [true, false]) {
    const f = battle('12.2.2', [1105, 1106], 'off')
    const first = f.until(130)
    const charge = first.find((e) => e.nikador === 5)
    assert.ok(charge && !charge.incoming.some((h) => h.effects))
    assert.ok(f.st.enemy.titan)
    if (!intact) delete f.st.enemy.titan
    raiseGlory(f.st.units[1])
    f.st.pending = null
    const crush = f.until(218).find((e) => e.nikador === 6)
    assert.ok(crush)
    const [n, p] = crush.incoming
    close(n.regeneration.generated, 15 * 1.1)
    close(p.regeneration.generated, 15 * 1.2)
    if (intact) {
      assert.equal(n.effects?.[0].kind, 'imprisonment')
      close(n.effects[0].chance, 0.6 * 1.36)
      close(n.effects[0].delay, (0.3 * 10000) / 20)
      assert.equal(n.effects[0].success, true)
      assert.equal(p.effects[0].blocked, 'glory')
      assert.equal(p.effects[0].success, false)
    } else {
      assert.ok(!n.effects && !p.effects)
    }
  }
})
test('The Swarm recovers with skill 03 into 06 after a sting breaks it during replication', () => {
  const f = battle('12.1.2', [1105, 1211], 'off')
  f.until(58)
  f.st.pending = null
  f.until(88)
  const body = f.st.enemy
  assert.equal(body.nextPair, 1)
  body.toughness = 30
  castSkill(
    f.st,
    f.ctx,
    0,
    {
      ...f.ctx.members[0].skills.basic,
      hits: [
        {
          dmgType: 'basic',
          element: 'Physical',
          mult: 3000000 / 900,
          scaling: 'atk',
          target: 'single',
          position: 1,
        },
      ],
      toughness: {},
      spCost: 0,
    },
    'A',
    { noSP: true, noEnergy: true },
  )
  assert.equal(body.replication, true)
  assert.equal(body.broken, true)
  assert.equal(body.nextPair, 3)
  f.st.pending = null
  const recovered = f.until(131.6).filter((e) => e.av > 89 && e.swarm && (e.swarm.attack || e.swarm.skill))
  assert.deepEqual(
    recovered.map((e) => e.swarm.attack ?? e.swarm.skill),
    [3, 6],
  )
  assert.equal(recovered[1].incoming, undefined)
  assert.ok(body.sides.every((s) => s.bugHaste === 2))
})
