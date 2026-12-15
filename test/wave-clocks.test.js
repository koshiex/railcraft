import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import {
  advance,
  applyDecision,
  hookApi,
  cloneState,
  buildResult,
  castSkill,
  logToArray,
} from '../vendor/engine2/sim.js'
import { catalog, presets } from '../server/catalog.js'
import { configuration } from '../server/model.js'
import { withNode } from '../shared/hall.js'
const foe = (maxHp = 1000, spd = 20) => ({
  name: 'Цель',
  maxHp,
  level: 80,
  weak: [],
  res: { Physical: 0 },
  toughness: 180,
  spd,
})
const wave = (maxHp, opts = {}) => ({
  maxHp,
  defeatAll: true,
  nextWave: { foes: [foe()], mode: 'locked' },
  ...opts,
})
const result = (b, st = b.st) => buildResult(st, b.ctx, [])
const actNext = (b, st = b.st) => {
  advance(st, b.ctx)
  applyDecision(st, b.ctx, st.pending.options[0])
}
function groupHit(b, damage = 250000) {
  const m = b.ctx.members[0]
  const h = { target: 'aoe', dmgType: 'skill', scaling: 'atk', element: 'Physical', mult: damage / 450 }
  return castSkill(
    b.st,
    b.ctx,
    0,
    { ...m.skills.basic, hits: [h], slot: 'skill', toughness: {}, spCost: 1, spGain: 0, energyGain: 30 },
    'E',
  )
}

for (const policy of ['auto', 'off'])
  test(
    'First clear restarts clocks, including a waiting ally and timer. Elapsed cycles are kept · ' + policy,
    () => {
      const profile = withNode(presets[0].profile, catalog.stages, '7.1')
      profile.enemy.attacks = policy
      const enemy = configuration(profile).enemy
      // Normalize defence and resistance only to make the 250k hit exact.
      for (const e of [enemy, ...enemy.sides]) {
        e.level = 80
        e.res = { Physical: 0 }
      }
      const b = setup([1002, 1105], {
        stats: [{ spd: 180 }, { spd: 135 }],
        sp: 3,
        enemy,
        options: { details: true },
      })
      const { st, ctx } = b
      hookApi(st, ctx, 0).addTimer({ id: 'countdown', spd: 90, av: 60 })
      st.units[0].energy = 20
      st.units[0].buffs.push({
        key: 'clock',
        stat: 'energyRegen',
        value: 0.2,
        remaining: 4,
        stacks: 1,
        appliedIn: -1,
      })
      st.av = 10000 / 180
      st.echo.charge = 4
      groupHit(b)
      const previous = cloneState(st)
      assert.equal(st.reachedAt, undefined)
      assert.equal(st.shared.defeats, 3)
      close(st.shared.hpDamage, 291109)
      close(st.dmg, 750000)
      advance(st, ctx)
      assert.ok(st.pending && !st.done)
      assert.equal(st.transition.at, 10000 / 180)
      assert.equal(st.transition.spent, 0)
      const log = logToArray(st.log)
      const enter = log.find((e) => e.action === 'wave')
      assert.equal(enter.focus, 3)
      assert.deepEqual(enter.targetBars, [0, 0, 0, 100, 120])
      assert.equal(enter.sp, 2)
      assert.equal(enter.stageCharge, 4)
      assert.equal(st.echo.nextAv, st.transition.at + 150)
      assert.equal(previous.units[0].energy, 92)
      assert.equal(st.units[0].energy, policy === 'off' ? 92 : 100)
      if (policy === 'auto') close(st.units[0].custom.enemyEnergy.credited, 8)
      assert.equal(st.units[0].buffs.find((t) => t.key === 'clock').remaining, 4)
      close(st.units[1].nextAv, st.transition.at + 10000 / 135)
      close(st.timers[0].nextAv, st.transition.at + 10000 / 90)
      assert.equal(st.pending.unit, 0)
      close(st.av, 20000 / 180)
      const turn = log.find((e) => e.action === 'enemy')
      assert.equal(turn.position, 4)
      close(turn.av, 71.338384)
      assert.equal(result(b).reinforcements.goal, 5)
      assert.equal(result(b).reinforcements.overkill, 458891)
      assert.deepEqual(
        result(b).byTarget.map((t) => t.hpLeft),
        [0, 0, 0, 232887, 349331],
      )
      assert.equal(previous.transition, undefined)
      advance(previous, ctx)
      assert.deepEqual(result(b, previous), result(b))
    },
  )
test('Clock resets add 150 AV after the start of wave two even after one completed cycle', () => {
  const b = setup([1105], {
    enemy: wave(400, { turbulence: 'echo' }),
    cycles: 2,
    policy: [{ mode: 'basicOnly' }],
    stats: [{ spd: 10000 / 212.5 }],
  })
  b.act()
  advance(b.st, b.ctx)
  const r = result(b)
  assert.equal(r.transition.spent, 1)
  close(r.transition.at, 212.5)
  close(r.totalAV, 362.5)
  close(b.st.av, 362.5)
  assert.equal(r.reachedAt, null)
  assert.equal(r.turbulence.hits, 1)
  const echo = r.timeline.find((t) => t.action === 'turbulence')
  close(echo.av, 362.5)
  assert.deepEqual(echo.hits[0].positions, [1])
})
test('Exact boundary and a final automatic ultimate may finish the first wave', () => {
  const b = setup([1105], {
    enemy: wave(400),
    cycles: 1,
    policy: [{ mode: 'basicOnly' }],
    stats: [{ spd: 10000 / 150 }],
  })
  b.act()
  advance(b.st, b.ctx)
  assert.ok(b.st.pending)
  close(b.st.av, 300)
  assert.equal(b.st.shared.defeats, 1)
  const u = setup([1002], {
    enemy: wave(1),
    cycles: 1,
    start: 1,
    policy: [{ ultMode: 'auto' }],
    stats: [{ spd: 50 }],
  })
  advance(u.st, u.ctx)
  assert.equal(u.st.transition.at, 150)
  assert.equal(u.st.pending, null)
  assert.equal(u.st.done, true)
  assert.equal(u.st.av, 300)
})
test('If the first wave survives, the next wave is absent and has no debt, credit, breaks or turns', () => {
  const b = setup([1105, 1511], {
    cycles: 1,
    enemy: wave(1e6),
    gear: [{}, { eidolon: 6 }],
    policy: [{ mode: 'basicOnly' }],
  })
  while (!advance(b.st, b.ctx).done) actNext(b)
  const r = result(b)
  assert.equal(r.transition, undefined)
  assert.equal(r.totalAV, 150)
  assert.equal(r.byTarget[1].waiting, true)
  assert.equal(r.byTarget[1].hpLeft, 1000)
  assert.equal(r.byTarget[1].debt, undefined)
  assert.equal(r.byTarget[1].damage, 0)
  assert.ok(r.timeline.every((e) => e.targetBars[1] === 0))
  assert.equal(r.reinforcements.goal, 2)
})
test('All fresh enemies get the initial debt in a new group with a larger footprint', () => {
  const b = setup([1105, 1511], {
    stats: [{ spd: 140 }],
    enemy: wave(450, { nextWave: { mode: 'locked', foes: [foe(1200), foe(1100), foe(1000)] } }),
    gear: [{}, { eidolon: 6 }],
  })
  b.cast('basic')
  advance(b.st, b.ctx)
  const r = result(b)
  assert.deepEqual(
    r.byTarget.map((t) => t.hpLeft),
    [0, 960, 880, 800],
  )
  assert.deepEqual(
    r.byTarget.map((t) => t.debt.occupied),
    [180, 240, 220, 200],
  )
  assert.equal(r.reinforcements.entryLoss, 750)
  assert.equal(r.reinforcements.effective, 360)
  assert.equal(r.reinforcements.overkill, 90)
})

test('An existing Aha timer can clear wave two before the next hero turn', () => {
  const b = setup([1105, 1511], {
    enemy: wave(450, { nextWave: { mode: 'locked', foes: [foe(1200), foe(1100), foe(1000)] } }),
    gear: [{}, { eidolon: 6 }],
  })
  const start = hookApi(b.st, b.ctx, 1).getTimer('ahaMoment')
  b.st.av = 30
  b.cast('basic')
  advance(b.st, b.ctx)
  const r = result(b)
  assert.deepEqual(
    r.byTarget.map((t) => t.hpLeft),
    [0, 0, 0, 0],
  )
  close(r.reachedAt, 30 + 10000 / start.spd)
  assert.equal(r.timeline.find((t) => t.action === 'AHA').wave, 2)
  assert.equal(r.reinforcements.effective, 3000)
  assert.equal(r.reinforcements.entryLoss, 750)
})

test('Killing a wave with Echo spends a cycle before the next 150 AV window', () => {
  for (const cycles of [1, 2]) {
    const b = setup([1105], {
      enemy: wave(685, { turbulence: 'echo' }),
      cycles,
      policy: [{ mode: 'basicOnly' }],
      stats: [{ spd: 100 }],
    })
    b.act()
    advance(b.st, b.ctx)
    const r = result(b)
    assert.equal(r.timeline.find((t) => t.action === 'turbulence').av, 150)
    assert.equal(r.byTarget[0].effective, 685)
    assert.equal(r.byTarget[0].overkill, 3.7)
    if (cycles === 1) {
      assert.ok(b.st.done)
      assert.equal(r.transition, undefined)
      assert.equal(r.byTarget[1].waiting, true)
      assert.equal(r.totalAV, 150)
    } else {
      assert.deepEqual(r.transition, { at: 150, spent: 1 })
      assert.equal(r.totalAV, 300)
      assert.equal(b.st.pending.unit, 0)
      assert.equal(b.st.av, 250)
    }
  }
})
test('If Echo kills the last target its start-of-cycle cost is visible at the inclusive horizon', () => {
  const b = setup([1105], {
    options: { details: true },
    enemy: wave(1, { turbulence: 'echo', nextWave: { mode: 'locked', foes: [foe(695)] } }),
    cycles: 1,
    policy: [{ mode: 'basicOnly' }],
  })
  b.act()
  b.act()
  advance(b.st, b.ctx)
  const r = result(b)
  assert.equal(r.timeline.find((e) => e.action === 'wave').stageCharge, 1)
  assert.equal(r.turbulence.hits, 2)
  assert.equal(r.reachedAt, 250)
  assert.equal(r.spentCycles, 1)
  assert.equal(r.totalAV, 250)
})
