import { test } from 'node:test'
import assert from 'node:assert/strict'
import { run } from '../server/model.js'
import { presets, makeMember, catalog } from '../server/catalog.js'
import { validateProfile } from '../shared/schema.js'
import { setup } from '../test-support/battle.js'
import { actionCandidates, hookApi, cloneState } from '../vendor/engine2/sim.js'

function team(id = '1102') {
  const p = structuredClone(presets[0].profile)
  const m = makeMember(id)
  m.relics = null
  m.lightcone = null
  m.statOverrides = { spd: 100 }
  m.policy = { ...m.policy, mode: 'basicOnly', ultMode: 'off' }
  return { ...p, team: [m], enemy: { ...p.enemy, mode: 'locked', spd: 90 } }
}
test('priority list honors the first match and saves a point for the next ally', () => {
  const p = team('1002')
  // Exclude Dan Heng's chance-based speed increase. Five turns at 100 SPD.
  p.options.ignoreConditions = true
  const m = p.team[0]
  m.policy = {
    ...m.policy,
    mode: 'priority',
    rules: [
      { when: 'turn', value: 1, action: 'A' },
      { when: 'minSP', value: 3, action: 'E' },
    ],
    fallback: 'A',
  }
  p.battle.cycles = 5
  assert.equal(run(p).rotation[m.charId], 'A E E A E')
  p.battle.startSP = 0
  assert.equal(run(p).rotation[m.charId], 'A A A E A')
})
test('priority predicates see current toughness, resources, HP, wave time and own temporary buffs', () => {
  const { ctx, st } = setup([1202, 1102], { policy: [{ mode: 'priority', buffTarget: '1102' }] })
  const m = ctx.members[0]
  m.policy.fallback = 'A'
  const actor = hookApi(st, ctx, 0)
  const use = (when, value = 0) => {
    m.policy.rules = [{ when, value, action: 'E' }]
    return actionCandidates(st, ctx, 0)[0].code
  }
  assert.equal(use('noBuff'), 'E')
  actor.addBuff({ key: 'test', stat: 'atk', value: 150, duration: 2 }, 1)
  assert.equal(use('noBuff'), 'A')
  assert.equal(use('broken'), 'A')
  st.enemy.broken = true
  assert.equal(use('broken'), 'E')
  st.enemy.broken = false
  st.enemy.toughness = 90
  assert.equal(use('toughness', 29), 'A')
  assert.equal(use('toughness', 30), 'E')
  assert.equal(use('ownHP', 50), 'A')
  actor.custom.hpRatio = 0.5
  assert.equal(use('ownHP', 50), 'E')
  assert.equal(use('allyHP', 50), 'E')
  assert.equal(use('energy', 50), 'E')
  actor.setEnergy(130)
  assert.equal(use('energy', 50), 'A')
  st.av = 170
  assert.equal(use('av', 169), 'A')
  assert.equal(use('av', 170), 'E')
  assert.equal(use('minSP', 6), 'A')
})
test('a scheduled ultimate holds during other turns, fires before the enemy and parries with Cull', () => {
  const p = team('1221')
  p.battle.startEnergyPct = 0.5
  p.battle.cycles = 1
  p.enemy.incoming = { target: 'first', hpLoss: 0, energy: 10 }
  p.team[0].policy.ultMode = 'beforeEnemy'
  const events = run(p).timeline
  assert.deepEqual(
    events.map((e) => e.action),
    ['A', 'Q', 'enemy', 'F'],
  )
  assert.equal(events[1].av, events[2].av)
  assert.match(events[3].skillName, /истребление/)
})
test('manual ultimate timing survives automatic baselines and is not dumped at the simulation horizon', () => {
  const p = team()
  p.battle.startEnergyPct = 1
  p.battle.cycles = 1
  p.enemy.spd = 1
  p.team[0].policy = { ...p.team[0].policy, mode: 'auto', ultMode: 'beforeEnemy' }
  assert.equal(
    run(p).timeline.some((x) => x.action === 'Q'),
    false,
  )
  p.team[0].policy.ultMode = 'afterTurn'
  const actions = run(p).timeline
  assert.equal(actions[1].action, 'Q')
  assert.equal(actions[1].av, actions[0].av)
  assert.ok(['A', 'E'].includes(actions[0].action))
})
test('reject malformed or excessive priorities in the API and imported JSON', () => {
  const p = team()
  const m = p.team[0]
  const rule = { when: 'minSP', value: 3, action: 'E' }
  const policy = { ...m.policy, mode: 'priority', fallback: 'A' }
  for (const rules of [
    undefined,
    [],
    [{}],
    [{ ...rule, when: 'typo' }],
    [{ ...rule, value: 11 }],
    [{ ...rule, value: 1.5 }],
    [{ ...rule, action: 'Q' }],
    Array(9).fill(rule),
  ]) {
    m.policy = { ...policy, rules }
    assert.throws(() => validateProfile(p, catalog))
  }
})
test('forked branches do not share mutable timer payloads', () => {
  const { ctx, st } = setup([1102])
  hookApi(st, ctx, 0).addTimer({ id: 'tester', spd: 200, data: { remaining: [1] } })
  const branch = cloneState(st)
  branch.timers[0].data.remaining[0] = 100
  assert.equal(st.timers[0].data.remaining[0], 1)
})

test('Targeted relics, noBuff and the support preview share one actual recipient', () => {
  for (const [id, recipient] of [
    [1225, 1310],
    [8007, 1407],
    [8008, 1407],
    [1503, 1506],
    [1511, 1506],
    [8009, 1506],
    [8010, 1506],
  ]) {
    const f = setup([id, 1002, recipient], {
      stats: [{}, { atk: 90000 }, {}],
      gear: [{ relics: { set4: '121' } }],
    })
    const { ctx, st } = f
    const m = ctx.members[0]
    assert.equal(m.support.target, String(recipient))
    assert.equal(m.allyTarget, 2, m.charId)
    if (id === 1225) {
      f.cast('skill')
      const buff = (key) => st.units.map((u) => u.buffs.some((x) => x.key === key))
      assert.deepEqual(buff('fugue:be'), [false, false, true])
      assert.deepEqual(buff('sacerdos'), [false, false, true])
    }
  }
})
