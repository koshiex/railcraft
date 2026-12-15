import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, makeMember, presets } from '../server/catalog.js'
import { run, rank } from '../server/model.js'
import { attempt, trials } from '../server/trials.js'
import { validateProfile } from '../shared/schema.js'
import { setup } from '../test-support/battle.js'
import { advance, applyDecision, cloneState, actionCandidates } from '../vendor/engine2/sim.js'

function squad(ids, spd, sp = 3) {
  const p = structuredClone(presets[0].profile)
  p.team = ids.map((id, i) => {
    const m = makeMember(String(id))
    m.lightcone = m.relics = null
    m.statOverrides = { spd: spd - 7 * i }
    Object.assign(m.policy, { mode: 'auto', ultMode: 'off' })
    return m
  })
  p.battle = { cycles: 1, startEnergyPct: 0, startSP: sp }
  p.options = { critMode: 'expected', beamWidth: 12, techniques: false, ignoreConditions: false }
  Object.assign(p.enemy, { mode: 'locked', spd: 90 })
  return p
}
for (const [id, spd, sequence, rotation] of [
  [1102, 110, 'EAEEE', 'E E* A E E* E E'],
  [1201, 140, 'EAEEEEA', 'E A E E E E A+'],
]) {
  test(
    id + ' advances one instruction per decision, ignoring bonus attacks and counting extra choices',
    () => {
      const p = squad([id], spd)
      if (id === 1102) Object.assign(p.enemy, { maxHp: 2500, reinforcements: { energy: 10, goal: 8 } })
      const first = run(p)
      assert.equal(first.rotation[id], rotation)
      Object.assign(p.team[0].policy, { mode: 'sequence', sequence })
      const replay = run(p)
      assert.equal(replay.rotation[id], rotation)
      assert.equal(first.total, replay.total)
      assert.deepEqual(first.reinforcements, replay.reinforcements)
      if (id === 1102) assert.equal(replay.reinforcements.defeats, 5)
    },
  )
}
test('Peeking, copying a decision and inserting an Ultimate do not consume extra instructions', () => {
  const { st, ctx } = setup([1002], {
    sp: 3,
    start: 1,
    policy: [{ mode: 'sequence', sequence: 'EA', ultMode: 'auto' }],
  })
  advance(st, ctx)
  const copy = cloneState(st)
  const codes = (s) => actionCandidates(s, ctx, 0).map((a) => a.code)
  assert.deepEqual(codes(st), ['E'])
  assert.deepEqual(codes(copy), ['E'])
  applyDecision(
    st,
    ctx,
    st.pending.options.find((o) => o.ults.length),
  )
  assert.equal(st.units[0].rot, 'Q E')
  assert.deepEqual(codes(st), ['A'])
  assert.deepEqual(codes(copy), ['E'])
  advance(st, ctx)
  assert.deepEqual(codes(st), ['A'])
})
test('Jingliu cannot interrupt the last enhanced Skill in a scheduled Ultimate mode', () => {
  const p = squad([1212], 162)
  p.battle.cycles = 2
  p.enemy.spd = 75
  const baseline = run(p)
  for (const mode of ['beforeEnemy', 'off', 'asap', 'afterTurn', 'auto']) {
    p.team[0].policy.ultMode = mode
    const r = run(p)
    const q = r.timeline.filter((x) => x.action === 'Q')
    if (['beforeEnemy', 'off'].includes(mode)) {
      assert.equal(q.length, 0)
      assert.equal(r.total, baseline.total)
      assert.equal(attempt({ profile: p, seed: 47, index: 0 }).rotation[1212], baseline.rotation[1212])
    } else {
      assert.equal(q.length, 1)
      assert.equal(q[0].av, mode === 'auto' ? 246.91 : 185.19)
      const bonus = q[0].snapshot.effects.find((e) => e.stat === 'dmgBonus_ult')
      assert.equal(bonus.value, 0.2)
    }
  }
})
test('Jingliu reverts before casting an after-turn Ultimate charged on the last enhanced Skill', () => {
  for (const ultMode of ['asap', 'afterTurn']) {
    const { st, ctx, act, logs } = setup([1212], { options: { details: true }, policy: [{ ultMode }] })
    act()
    act()
    act()
    // Start the last enhanced turn just below the 140 energy threshold.
    st.custom[1212].syzygy = 1
    st.units[0].energy = ctx.members[0].energyMax - 1
    act()
    const q = logs().at(-1)
    assert.equal(q.action, 'Q')
    assert.equal(
      q.snapshot.effects.some((e) => e.stat === 'dmgBonus_ult'),
      ultMode === 'asap',
    )
    assert.equal(st.custom[1212].transformed, ultMode === 'asap')
  }
})
test('Fugue can be told to refresh before expiry by all three explicit Skill policies', () => {
  const p = squad([1225], 140, 1)
  for (const mode of ['sequence', 'priority', 'skillFirst']) {
    Object.assign(p.team[0].policy, {
      mode,
      sequence: 'E',
      rules: [{ when: 'minSP', value: 1, action: 'E' }],
    })
    const r = run(p)
    assert.equal(r.rotation[1225], 'E E', mode)
    assert.equal(r.timeline.filter((e) => e.charId === '1225').at(-1).sp, 0)
  }
})
test('Squama are displayed separately and count as spent SP without altering the real balance', () => {
  for (const sp of [0, 1, 5]) {
    const { st, cast, act } = setup([1213, 1312], { sp, options: { details: true } })
    cast('ult')
    const hit = act()
    assert.equal(hit.snapshot.sp, sp)
    assert.equal(hit.snapshot.squamaUsed, 2)
    assert.equal(hit.sp, Math.max(0, sp - 1))
    assert.equal(st.custom[1312].count, 3 + (sp ? 3 : 2))
  }
})
test('A+ can deliberately leave one SP for an ally and exactly reproduce the optimized result', () => {
  const p = squad([1213, 1102], 110, 2)
  p.enemy.spd = 115
  const auto = run(p)
  assert.deepEqual(auto.rotation, { 1213: 'A+', 1102: 'E' })
  const m = p.team[0]
  const exact = { ...m, policy: { ...m.policy, mode: 'sequence', sequence: 'A+' } }
  const rows = rank(p, 0, [exact]).rows
  assert.equal(rows.find((x) => x.index === 0).total, auto.total)
  p.team[0] = exact
  const manual = run(p)
  assert.deepEqual(manual.rotation, auto.rotation)
  assert.equal(manual.total, auto.total)
  const roll = attempt({ profile: p, seed: 19, index: 0 })
  assert.equal(roll.rotation[1213], 'A+')
  assert.equal(roll.total, trials({ profile: p, seed: 19, iterations: 2 }).totals[0])
})
test('Exact choices respect stages, SP fallback, repetition and priority order', () => {
  const { act } = setup([1213], { sp: 5, cycles: 5, policy: [{ mode: 'sequence', sequence: 'A+AA++A+++' }] })
  assert.deepEqual(
    Array.from({ length: 5 }, () => act().action),
    ['A+', 'A', 'A++', 'A+++', 'A'],
  )
  const b = setup([1213], {
    sp: 3,
    policy: [{ mode: 'priority', rules: [{ when: 'turn', value: 1, action: 'A+' }], fallback: 'A++' }],
  })
  assert.deepEqual([b.act().action, b.act().action, b.act().action], ['A+', 'A++', 'A'])
})
test('Reject malformed or impossible manual instructions at the profile boundary', () => {
  const p = squad([1213], 100)
  const policy = p.team[0].policy
  policy.mode = 'sequence'
  for (const s of ['+A', 'E+', 'A++++', 'A+E+', 'A'.repeat(65), 'A++E ', 'Q', '']) {
    policy.sequence = s
    assert.throws(() => validateProfile(p, catalog), s)
  }
  policy.sequence = 'A+++'.repeat(64)
  policy.rules = [{ when: 'minSP', value: 2, action: 'A++' }]
  policy.fallback = 'A+'
  validateProfile(p, catalog)
  p.team[0].charId = '1002'
  assert.throws(() => validateProfile(p, catalog))
  policy.sequence = 'EAA'
  assert.throws(() => validateProfile(p, catalog))
  policy.rules[0].action = 'A'
  assert.throws(() => validateProfile(p, catalog))
  policy.fallback = 'E'
  validateProfile(p, catalog)
})
