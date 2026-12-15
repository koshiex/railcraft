import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, close } from '../test-support/battle.js'
import { hookApi, advance, buildResult, logToArray, cloneState } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'
import { presets, catalog } from '../server/catalog.js'
import { attempt, trials } from '../server/trials.js'
import { run } from '../server/model.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { validateProfile } from '../shared/schema.js'

// https://www.hoyolab.com/article/47394097 + floor 12 from
// https://www.hsrarchive.cc/endgame/moc/1037/?encounter=5612
function pair(second = false, overrides = {}) {
  const tank = { level: 95, spd: 15, weak: [], res: { Thunder: 0, Quantum: 0 }, toughness: 480, elite: true }
  const enemy = {
    ...tank,
    mode: 'locked',
    name: 'A',
    count: 2,
    turbulence: 'echo',
    maxHp: second ? 4650782 : 4462237,
    protection: second ? 'praetor' : undefined,
    res: { Thunder: 0, Quantum: 0.2 },
    sides: [{ ...tank, name: 'B', maxHp: second ? 4134028 : 3718531 }],
    ...overrides,
  }
  const b = setup([1105], {
    cycles: 3,
    policy: [{ mode: 'basicOnly' }],
    stats: [{ atk: 2150, spd: 55, elementDmg: 0 }],
    options: { details: true },
    enemy,
  })
  const a = hookApi(b.st, b.ctx, 0)
  const cast = (slot = 'basic', count = 1) =>
    a.cast(
      {
        ...a.skillOf('basic'),
        slot,
        spCost: 0,
        toughness: {},
        hits: [
          {
            target: 'aoe',
            dmgType: slot === 'skill' ? 'skill' : 'basic',
            scaling: 'atk',
            element: second ? 'Thunder' : 'Quantum',
            mult: 1,
            count,
            targetBonus: 0.5,
          },
        ],
      },
      { code: slot === 'skill' ? 'E' : slot === 'enhancedBasic' ? 'A+' : 'A', noSP: true, noEnergy: true },
    )
  return { ...b, a, cast }
}
function ticks(b) {
  return logToArray(b.st.log).filter((e) => e.action === 'turbulence')
}
test('ATK 2150 and +50% DMG. Echo of Darkness adds 50 points only to Basics and counts uses', () => {
  for (const second of [false, true]) {
    const b = pair(second)
    const expected = second ? 3420 : 3240
    const plain = b.cast()
    close(plain.damage, expected)
    close(plain.hits[0].factors.bonus, 2)
    close(plain.hits[0].portions[0] * plain.damage, second ? 1620 : 1440)
    assert.equal(plain.stageCharge, 1)
    const multi = b.cast('enhancedBasic', 4)
    close(multi.damage, 4 * expected)
    assert.equal(multi.stageCharge, 2)
    const skill = b.cast('skill')
    close(skill.damage, expected * 0.75)
    assert.equal(skill.stageCharge, 2)
    advance(b.st, b.ctx)
    const [event] = ticks(b)
    assert.equal(event.av, 150)
    assert.equal(event.hits.length, 2)
    assert.equal(event.stageCharge, 0)
    assert.equal(event.charId, null)
    assert.ok(event.hits.every((h) => h.type === 'true' && h.element === 'Physical'))
    close(event.damage, second ? 175696.2 : 163615.36)
    close(b.st.byType.true, event.damage)
    if (second) assert.equal(b.a.enemy(0).armor, 3)
    const r = buildResult(b.st, b.ctx)
    close(r.byMember[0].damage, expected * 5.75)
    close(r.turbulence.damage, event.damage)
    assert.equal(r.turbulence.hits, 2)
    close(r.total, r.byMember[0].damage + event.damage)
  }
  const b = pair(true, {
    extraVuln: 0.2,
    sides: [{ level: 95, spd: 55, weak: [], res: { Thunder: 0 }, maxHp: 30000, toughness: 480 }],
  })
  const event = b.cast()
  close(event.hits[0].portions[0] * event.damage, 1944)
})

test('At most 15 charges, one volley per boundary. Ranks, empty cycles and clone isolation', () => {
  for (const [foe, ratio] of [
    [{ elite: false }, 0.12],
    [{ elite: true }, 0.02],
    [{ elite: true, boss: true }, 0.012],
  ]) {
    const b = pair(false, { count: 1, sides: undefined, maxHp: 100000, ...foe })
    const empty = cloneState(b.st)
    for (let j = 0; j < 20; j++) b.cast()
    advance(b.st, b.ctx)
    const one = ticks(b)[0]
    assert.equal(one.hits.length, 15)
    close(one.damage, 15 * ratio * 100000)
    advance(empty, b.ctx)
    assert.equal(ticks({ st: empty }).length, 0)
    b.act('A')
    advance(b.st, b.ctx)
    const two = ticks(b)[1]
    assert.equal(two.av, 250)
    assert.equal(two.hits.length, 1)
    close(two.damage, ratio * 100000)
  }
})

test('Independent throws can repeat one victim, use a separate seed stream and replay exactly', () => {
  const results = new Set()
  const b = pair()
  b.cast()
  b.cast()
  for (let n = 0; n < 160; n++) {
    const st = cloneState(b.st)
    st.rng = randomState(124, n)
    advance(st, b.ctx)
    const event = ticks({ st })[0]
    results.add(+event.damage.toFixed(2))
    assert.ok(event.hits.every((h) => h.position === 0 || h.position === 1))
    assert.deepEqual(Object.keys(st.rng.streams), ['stage:echo'])
  }
  assert.deepEqual(results, new Set([178489.48, 163615.36, 148741.24]))
})

test('No ghost charge before the first basic or at a tie. The right edge is included in the finite horizon', () => {
  const b = pair()
  b.st.units[0].nextAv = 150
  b.act('A')
  assert.equal(ticks(b).length, 0)
  advance(b.st, b.ctx)
  assert.equal(ticks(b)[0].av, 250)
  const c = pair()
  c.ctx.totalAV = 150
  c.cast()
  advance(c.st, c.ctx)
  assert.equal(c.st.done, true)
  assert.equal(ticks(c)[0].av, 150)
})

const profile = () => {
  const p = structuredClone(presets[0].profile)
  p.enemy = {
    ...p.enemy,
    name: 'Тест',
    mode: 'locked',
    count: 2,
    maxHp: 4462237,
    elite: true,
    turbulence: 'echo',
  }
  p.team.forEach((m) => {
    m.policy.mode = 'basicOnly'
    m.policy.ultMode = 'off'
  })
  p.options.techniques = false
  p.battle.cycles = 2
  p.battle.targetDamage = 300000
  return p
}
test('Stage contribution has no fictitious hero. It counts for targets, time, attempts and replay', () => {
  const p = profile()
  const r = run(p)
  inspectReport(r, p)
  assert.equal(
    r.timeline.some((e) => e.action === 'turbulence'),
    true,
  )
  assert.equal(r.byMember.length, p.team.length)
  assert.equal(r.turbulence.hits, r.timeline.filter((e) => e.action === 'A' || e.action === 'A+').length)
  assert.equal(r.reachedAt, 150)
  const params = { profile: p, seed: 373, index: 2 }
  const a = attempt(params)
  inspectReport(a, p)
  assert.deepEqual(a, attempt(params))
  const series = trials({ profile: p, seed: 373, iterations: 8 })
  assert.ok(series)
})

test('The seasonal effect requires per-enemy HP and a stable lineup', () => {
  const p = profile()
  assert.equal(validateProfile(p, catalog).enemy.turbulence, 'echo')
  for (const enemy of [
    { ...p.enemy, maxHp: undefined },
    { ...p.enemy, boss: true, elite: false },
    { ...p.enemy, turbulence: 'future' },
    { ...p.enemy, reinforcements: { energy: 5, goal: 30 } },
  ]) {
    assert.throws(() =>
      validateProfile({ ...p, enemy, battle: { ...p.battle, targetDamage: undefined } }, catalog),
    )
  }
})
