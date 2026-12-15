import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, cloneState, hookApi, logToArray } from '../vendor/engine2/sim.js'
import { randomState, uniform } from '../vendor/engine2/random.js'
import { makeMember, presets } from '../server/catalog.js'
import { run } from '../server/model.js'
import { attempt, trials } from '../server/trials.js'

const hit = { target: 'aggro', hpLoss: 0, energy: 0 }
const blast = { target: 'blast', hpLoss: 0.1, energy: 10, adjacent: { hpLoss: 0.04, energy: 4 } }
const gear = (id) => ({ lightcone: { id: String(id), superimposition: 1 } })
function scene(ids = [1102, 1202, 1105, 8003], incoming = hit, options = {}) {
  return setup(ids, {
    cycles: 1,
    ...options,
    stats: ids.map((_, i) => ({ spd: 20, hp: 1000, energyRegen: 0, ...options.stats?.[i] })),
    enemy: { incoming, spd: 100, ...options.enemy },
  })
}
function attack({ st, ctx }) {
  advance(st, ctx)
  return logToArray(st.log).find((e) => e.incoming)
}
test('base chances match HoYoLAB 17.6% for a Hunt unit with two 100s and one Preservation', () => {
  const e = attack(scene())
  const expected = [75, 100, 100, 150]
  assert.equal(e.targeting.reason, 'weighted')
  assert.equal(e.targeting.focus, '8003')
  assert.deepEqual(
    e.incoming.map((x) => x.charId),
    ['8003'],
  )
  for (const [i, n] of expected.entries()) close(e.targeting.odds[i].chance, n / 425)
  assert.equal((100 * e.targeting.odds[0].chance).toFixed(1), '17.6')
})
test('Blast follows actual formation at edge and center, with independent energy and HP', () => {
  const e = attack(scene([1202, 1104, 1002, 1102], blast))
  assert.deepEqual(
    e.incoming.map((t) => t.charId),
    ['1104', '1202', '1002'],
  )
  assert.deepEqual(
    e.incoming.map((t) => t.energyAfter - t.energyBefore),
    [10, 4, 4],
  )
  assert.deepEqual(
    e.incoming.map((t) => t.hpAfter),
    [0.9, 0.96, 0.96],
  )
  const edge = attack(scene([1104, 1202, 1002, 1102], blast))
  assert.deepEqual(
    edge.incoming.map((t) => t.charId),
    ['1104', '1202'],
  )
  const solo = scene([1104, 1202, 1002, 1102], blast)
  solo.st.shared.territory = 2
  assert.deepEqual(
    attack(solo).incoming.map((t) => t.charId),
    ['1002'],
  )
})
test('fixed selection ignores weights and takes no adjacent properties', () => {
  const e = attack(scene([1202, 1104], { ...hit, target: 'first' }))
  assert.equal(e.targeting, undefined)
  assert.equal(e.incoming[0].charId, '1202')
  const p = structuredClone(presets[0].profile)
  p.enemy.incoming = { ...blast, target: 'aggro' }
  assert.throws(() => run(p))
  p.enemy.incoming = { ...blast, adjacent: { energy: -1, hpLoss: 1 } }
  assert.throws(() => run(p))
})
test('a real aggro series aggregates direct and adjacent hits and replays each selected owner', () => {
  const team = ['1202', '1107', '1209', '1105'].map(makeMember)
  const p = structuredClone(presets[0].profile)
  p.team = team
  p.battle.cycles = 2
  p.options.beamWidth = 1
  p.enemy.incoming = blast
  const args = { seed: 7732, profile: p }
  const s = trials({ ...args, iterations: 16 })
  const totals = team.map((m) => ({ charId: m.charId, direct: 0, adjacent: 0 }))
  for (const [index, n] of s.totals.entries()) {
    const a = attempt({ ...args, index })
    assert.equal(a.total, n)
    for (const e of a.timeline.filter((e) => e.incoming)) {
      assert.ok(['draw', 'taunt', 'territory'].includes(e.targeting.reason))
      close(
        e.targeting.odds.reduce((a, o) => a + o.chance, 0),
        1,
      )
      const focus = e.targeting.focus
      assert.equal(e.incoming[0].charId, focus)
      for (const t of e.incoming)
        totals.find((x) => x.charId === t.charId)[t.charId === focus ? 'direct' : 'adjacent']++
    }
  }
  assert.ok(totals.some((t) => t.adjacent > 0))
  assert.deepEqual(s.incoming, totals)
})
test('Landau and Moment of Victory stack additively with Integrity, Dance at Sunset boosts Destruction', async () => {
  const { weights } = await import('../vendor/engine2/aggro.js')
  for (const id of [21009, 23005]) {
    const { st, ctx } = scene([1104, 1221, 1002, 1102], hit, { gear: [gear(id), gear(23030)] })
    assert.deepEqual(weights(st, ctx), [900, 750, 75, 75])
    st.custom[1002].hpRatio = 0.5
    st.custom[1102].hpRatio = 0.3
    // Seele is on the new kit, which replaced the old A2.
    assert.deepEqual(weights(st, ctx), [900, 750, 37.5, 75])
  }
})
test('Lynx, March, Clara, Yanqing and Hellscape use active state rather than static score', async () => {
  const { weights } = await import('../vendor/engine2/aggro.js')
  const s = scene([1107, 1110, 1001, 1209], hit, { policy: [{}, { buffTarget: 0 }, { buffTarget: 0 }] })
  s.cast('skill', 1)
  s.cast('skill', 2)
  s.cast('skill', 3)
  assert.deepEqual(weights(s.st, s.ctx), [1375, 100, 150, 30])
  s.st.custom[1107].hpRatio = 0.299
  assert.equal(weights(s.st, s.ctx)[0], 750)
  s.st.custom[1107].hpRatio = 0.3
  s.cast('ult')
  assert.equal(weights(s.st, s.ctx)[0], 2000)
  const b = scene([1205, 1002])
  b.cast('skill')
  assert.equal(weights(b.st, b.ctx)[0], 1375)
  const c = scene([1107, 1002], hit, { options: { techniques: true } })
  assert.equal(weights(c.st, c.ctx)[0], 750)
  const f = scene([1507], hit)
  f.st.custom[1507].fury = true
  // Mortenax belongs to Nihility, both 4.7 promotion tables give him 100.
  assert.equal(weights(f.st, f.ctx)[0], 1100)
})
test('taunts and Yunli parry override weighted choices, Taunt respects Effect RES in seeded trials', async () => {
  const { chooseTargets } = await import('../vendor/engine2/aggro.js')
  const { st, ctx, cast } = scene([1104, 8003, 1221], hit, { options: { ignoreConditions: false } })
  cast('skill', 1)
  assert.equal(chooseTargets(st, ctx, hit).targeting.focus, '8003')
  hookApi(st, ctx, 0).addDebuff({ key: 'demo', stat: 'taunt', value: 1, duration: 2 })
  assert.equal(chooseTargets(st, ctx, hit).targeting.focus, '1104')
  cast('skill', 1)
  assert.equal(chooseTargets(st, ctx, hit).targeting.focus, '8003')
  cast('ult', 2)
  const t = chooseTargets(st, ctx, hit)
  assert.deepEqual(t.targets, [2])
  assert.deepEqual(
    t.targeting.odds.map((x) => x.chance),
    [0, 0, 1],
  )
  assert.equal(t.targeting.reason, 'taunt')
  const immune = scene([1104, 8003], hit, { options: { ignoreConditions: false }, enemy: { effectRes: 1 } })
  immune.st.rng = randomState(2, 1)
  immune.cast('skill', 1)
  assert.equal(chooseTargets(immune.st, immune.ctx, hit).targeting.reason, 'draw')
})
test('expected mode balances discrete hits, RNG is isolated, repeated seeds reproduce 17000 choices', async () => {
  const { chooseTargets } = await import('../vendor/engine2/aggro.js')
  const { st, ctx } = scene()
  const tally = (state) => {
    const counts = [0, 0, 0, 0]
    for (let k = 0; k < (state.rng ? 17000 : 17); k++) counts[chooseTargets(state, ctx, hit).targets[0]]++
    return counts
  }
  assert.deepEqual(tally(st), [3, 4, 4, 6])
  const branch = cloneState(st)
  chooseTargets(st, ctx, hit)
  assert.deepEqual(tally(branch), [3, 4, 4, 6])
  const one = { ...st, rng: randomState(6, 1) },
    two = { ...st, rng: randomState(6, 1) }
  uniform(two, 'crit:1102')
  const counts = tally(one)
  assert.deepEqual(counts, tally(two))
  counts.forEach((n, i) => assert.ok(Math.abs(n - [3000, 4000, 4000, 6000][i]) < 240))
})
