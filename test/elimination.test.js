import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close, base } from '../test-support/battle.js'
import { advance, hookApi, cloneState, buildResult, logToArray, castSkill } from '../vendor/engine2/sim.js'
import { formation } from '../vendor/engine2/targets.js'
import { apply } from '../vendor/engine2/overrides/_dot.js'

function foe(hp, i = 0, extra = {}) {
  return {
    name: 'Цель ' + i,
    weak: ['Thunder'],
    res: { Thunder: 0 },
    level: 80,
    spd: 70 + i,
    maxHp: hp,
    toughness: 240,
    elite: true,
    ...extra,
  }
}
function fight(list, extra = {}) {
  const [main, ...sides] = list.map((e, i) => (typeof e === 'number' ? foe(e, i) : e))
  return setup([1105], {
    cycles: 4,
    enemy: { ...main, count: list.length, sides, defeatAll: true, ...extra },
    options: { details: true },
  })
}
function cast(b, hit = {}, bar = {}, st = b.st) {
  const skill = b.ctx.members[0].skills.basic
  const hits = (Array.isArray(hit) ? hit : [hit]).map((h) => ({
    target: 'single',
    dmgType: 'basic',
    scaling: 'atk',
    element: 'Thunder',
    mult: 1,
    ...h,
  }))
  return castSkill(st, b.ctx, 0, { ...skill, hits, toughness: bar, spCost: 0 }, 'A', {
    noSP: true,
    noEnergy: true,
  })
}
const report = (b, state = b.st) => buildResult(state, b.ctx, [])
test('Time to defeat all counts actual health once, redirects the next hit and leaves the setting optional', () => {
  const b = fight([100, 600])
  b.st.av = 5
  cast(b)
  const ongoing = report(b)
  assert.equal(ongoing.reinforcements?.defeats, 1)
  assert.equal(ongoing.reachedAt, null)
  assert.equal(b.st.enemy.sides.length, 0)
  assert.equal(b.st.enemy.nextAv, 10000 / 71)
  close(b.st.units[0].energy, 10)
  b.st.av = 25
  cast(b)
  b.st.av = 45
  cast(b)
  advance(b.st, b.ctx)
  assert.ok(b.st.done)
  const r = report(b)
  assert.equal(r.reachedAt, 45)
  assert.equal(r.total, 3 * base)
  assert.deepEqual(
    r.byTarget.map((t) => [t.name, t.damage, t.effective, t.overkill, t.defeats, t.hpLeft]),
    [
      ['Цель 0', 450, 100, 350, 1, 0],
      ['Цель 1', 900, 600, 300, 1, 0],
    ],
  )
  assert.deepEqual(r.reinforcements, { finite: true, goal: 2, defeats: 2, effective: 700, overkill: 650 })
  assert.deepEqual(
    r.timeline.filter((e) => e.defeat).map((e) => [e.position, e.defeat.energy]),
    [
      [0, 10],
      [1, 10],
    ],
  )
  assert.deepEqual(
    r.timeline.filter((e) => e.action === 'A').map((e) => e.hits[0].position ?? 0),
    [0, 1, 1],
  )
  close(b.st.units[0].energy, 20)
  assert.equal(r.timeline.at(-1).action, 'defeat')
  const immortal = fight([100, 600], { defeatAll: false })
  cast(immortal)
  cast(immortal)
  assert.equal(report(immortal).byTarget[0].damage, 900)
  assert.equal(report(immortal).reinforcements, undefined)
})
test('Every subset of a line of 1 to 5 retains relative order up to reflection and original target ids', () => {
  for (let n = 1; n <= 5; n++)
    for (let mask = 1; mask < 2 ** n; mask++) {
      const live = Array.from({ length: n }, (_, i) => i).filter((i) => mask & (1 << i))
      const b = fight(Array.from({ length: n }, (_, i) => (live.includes(i) ? 10000 : 1)))
      cast(b, { target: 'aoe' })
      const a = hookApi(b.st, b.ctx, 0)
      assert.equal(a.ctx.enemyCount, live.length)
      const actual = formation(live.length).map((i) => Number(a.ctx.foes[i].cfg.name.split(' ')[1]))
      const expected = formation(n).filter((i) => live.includes(i))
      assert.ok(
        [expected, expected.toReversed()].some((arr) => JSON.stringify(arr) === JSON.stringify(actual)),
      )
      cast(b, [{ target: 'single' }, { target: 'adjacent', mult: 0.5 }])
      const r = report(b)
      const main = actual[Math.floor(live.length / 2)]
      for (const t of r.byTarget) {
        const idx = actual.indexOf(t.position)
        const damage =
          base *
          (1 +
            (idx === -1 ? 0 : main === t.position ? 1 : Math.abs(idx - actual.indexOf(main)) === 1 ? 0.5 : 0))
        close(t.damage, damage)
        assert.equal(t.hpLeft, idx === -1 ? 0 : 10000 - damage)
      }
      assert.equal(b.ctx.enemyCount, n)
    }
})
test('Focus moves without sharing HP, clocks, effects or combat stats between branches', () => {
  const b = fight(
    [
      100,
      foe(5000, 1, {
        level: 95,
        res: { Thunder: 0.2 },
        initialAVRatio: 0.5,
        toughness: 90,
        protection: 'praetor',
      }),
      3000,
    ],
    { allowBreak: true },
  )
  const a = hookApi(b.st, b.ctx, 0)
  a.addDebuff({ key: 'mark', stat: 'vuln', value: 0.25, duration: 2 }, 1)
  a.enemy(1).armor = 4
  a.enemy(1).toughness = 33
  const branch = cloneState(b.st)
  cast(b, {}, {}, branch)
  assert.equal(branch.enemy.sides.length, 1)
  assert.equal(branch.enemy.nextAv, 5000 / 71)
  assert.equal(branch.enemy.armor, 4)
  assert.equal(branch.enemy.toughness, 33)
  assert.equal(branch.enemy.debuffs[0].key, 'mark')
  cast(b, {}, {}, branch)
  const r = report(b, branch)
  close(r.byTarget[1].damage, ((1000 * 100) / 215) * 0.9 * 0.8 * 1.25 * 0.9)
  assert.deepEqual(r.timeline.at(-1).warArmor, [null, 3, null])
  assert.deepEqual(r.timeline.at(-1).targetBars, [0, 11, 80])
  assert.equal(b.st.enemy.sides[0].armor, 4)
  assert.equal(b.st.enemy.damage, 0)
  assert.equal(b.st.enemy.sides.length, 2)
  assert.equal(b.ctx.foes[0].cfg.maxHp, 100)
  const clone = cloneState(branch)
  cast(b, { target: 'aoe', mult: 25 }, {}, clone)
  assert.equal(report(b, clone).reachedAt, 0)
  assert.equal(report(b, branch).reachedAt, null)
  assert.equal(report(b, branch).reinforcements.defeats, 1)
})
test('Simultaneous defeats keep each HP total and never create a replacement', () => {
  const b = fight([25, 75, 100])
  cast(b, { target: 'aoe', count: 3 })
  advance(b.st, b.ctx)
  const r = report(b)
  assert.equal(r.reachedAt, 0)
  assert.deepEqual(
    r.timeline.map((e) => e.action),
    ['A', 'defeat', 'defeat', 'defeat'],
  )
  assert.equal(r.reinforcements.effective, 200)
  assert.equal(r.reinforcements.overkill, 9 * base - 200)
  close(b.st.units[0].energy, 30)
})
test('A surviving DoT follows the target. Reapplication updates it and a lethal tick prevents the action', () => {
  const b = fight([100, foe(350, 1, { spd: 125 })], { incoming: { target: 'all', hpLoss: 0.2, energy: 10 } })
  const a = hookApi(b.st, b.ctx, 0)
  apply(a, 'Thunder', 0, 0.5, 3)
  apply(a, 'Thunder', 1, 0.6, 3)
  const original = cloneState(b.st)
  cast(b)
  assert.equal(b.st.enemy.dots.length, 1)
  assert.equal(b.st.enemy.dots[0].hit.position, 0)
  apply(hookApi(b.st, b.ctx, 0), 'Thunder', 0, 1, 2)
  assert.equal(b.st.enemy.dots.length, 1)
  assert.equal(original.enemy.dots[1].hit.position, 1)
  advance(b.st, b.ctx)
  const r = report(b)
  assert.equal(r.reachedAt, 80)
  assert.equal(r.timeline.at(-1).defeat.type, 'dot')
  assert.equal(r.timeline.at(-1).position, 1)
  assert.equal(
    r.timeline.some((e) => e.action === 'enemy'),
    false,
  )
  assert.equal(r.byTarget[1].damage, 450)
  close(b.st.units[0].energy, 20)
})
test('Final defeat suppresses further attacks from a teammate on the same event', () => {
  const b = fight([80, 1])
  b.ctx.members[0].hooks = {
    ...b.ctx.members[0].hooks,
    onAttackResolved: () => assert.fail('post-victory hook'),
  }
  cast(b, { target: 'aoe' })
  assert.equal(logToArray(b.st.log).at(-1).action, 'defeat')
})

test('The stage cannot restore energy or credit a fictitious attacker. Its next strike excludes a defeated target', () => {
  const b = fight([foe(700, 0, { elite: false }), foe(7000, 1)], { turbulence: 'echo' })
  cast(b)
  close(b.st.enemy.damage, 675)
  b.st.echo.charge = 2
  b.st.units[0].nextAv = 155
  advance(b.st, b.ctx)
  const r = report(b)
  assert.equal(r.turbulence.hits, 2)
  assert.equal(r.turbulence.damage, (84 + 140) / 2 + 140)
  assert.equal(r.byTarget[0].damage, 717)
  assert.equal(r.byTarget[1].damage, 210)
  assert.equal(r.reinforcements.defeats, 1)
  assert.equal(r.timeline.at(-1).charId, null)
  assert.equal(r.timeline.at(-1).defeat.code, 'turbulence')
  assert.equal(b.st.units[0].energy, 0)
})

test('Skills whose multipliers depend on the count use the surviving formation, not the opening count', () => {
  for (const [id, slot] of [
    [1401, 'enhancedSkill'],
    [1405, 'skill'],
    [1505, 'ult'],
    [1508, 'ult'],
    [8001, 'ult'],
    [8002, 'ult'],
    [1014, 'enhancedBasic'],
  ]) {
    for (const n of [1, 2]) {
      const enemy = {
        ...foe(999999),
        count: 3,
        sides: [foe(n === 1 ? 1 : 999999, 1), foe(1, 2)],
        defeatAll: true,
      }
      const b = setup([1105, id], { enemy })
      const single = setup([1105, id], { enemy: { ...enemy, count: n, sides: enemy.sides.slice(0, n - 1) } })
      cast(b, { target: 'aoe' })
      const a = hookApi(b.st, b.ctx, 1)
      const expected = hookApi(single.st, single.ctx, 1)
      assert.equal(a.ctx.enemyCount, n)
      const shots = (x) =>
        JSON.stringify([x.skillOf(slot).hits, x.skillOf(slot).toughness, x.member.ch.bounces])
      assert.equal(shots(a), shots(expected), String(id) + ' ' + slot + ' ' + n)
    }
  }
})

test('Aha records the true damage rider on the same targets before removing anyone', () => {
  const enemy = { ...foe(1), count: 2, sides: [foe(999999, 1)], defeatAll: true }
  const b = setup([1511], { enemy, options: { details: true, techniques: true } })
  const r = report(b)
  const x = r.timeline.find((e) => e.action === 'X')
  assert.ok(x?.damage > 0)
  const sum = x.hits.reduce((sum, h) => sum + h.dmg, 0)
  const truth = x.hits.find((h) => h.type === 'true')
  assert.ok(truth)
  close(x.damage, sum)
  close(truth.dmg, (x.damage - truth.dmg) * 0.2)
  assert.deepEqual(truth.positions, [0, 1])
  close(r.total, x.damage)
  assert.equal(r.timeline.at(-1).action, 'defeat')
})

test('The Herta prioritizes elites at entry, Ultimate redistribution and after a defeat (KQM)', () => {
  const b = setup([1105, 1401], {
    enemy: {
      ...foe(1, 0, { elite: false }),
      count: 3,
      defeatAll: true,
      sides: [foe(40000, 1, { elite: false }), foe(65000, 2)],
    },
  })
  const c = b.st.custom[1401]
  assert.deepEqual(c.interpretation, [1, 1, 26])
  c.interpretation = [10, 26, 4]
  const unit = hookApi(b.st, b.ctx, 1)
  b.ctx.members[1].hooks.onAction({ ...unit, phase: 'before', skill: unit.skillOf('ult') })
  assert.deepEqual(c.interpretation, [10, 4, 26])
  cast(b)
  const active = hookApi(b.st, b.ctx, 1)
  assert.equal(c.interpretation[active.ctx.foes.findIndex((t) => t.cfg.elite)], 37)
  assert.equal(c.interpretation[active.ctx.foes.findIndex((t) => !t.cfg.elite)], 4)
})
test('Night on the Milky Way scales ATK with the live formation for both dedicated and shared cone models', () => {
  for (const id of [1401, 1204]) {
    const b = setup([1105, id], {
      gear: [{}, { lightcone: { id: '23000', level: 80, superimposition: 1 } }],
      enemy: { ...foe(8000), count: 3, sides: [foe(1, 1), foe(1, 2)], defeatAll: true },
    })
    const opening = b.stats(1).bag.atkPct
    cast(b, { target: 'aoe' })
    close(opening - b.stats(1).bag.atkPct, 0.18)
    assert.ok(!b.st.enemy.sides.length)
  }
})
test('A lethal Clara counter cannot end another target’s turn, mark it, or restore the attacker’s armor', () => {
  const b = setup([1107], {
    enemy: {
      ...foe(1, 0, { spd: 200, protection: 'praetor' }),
      count: 2,
      sides: [foe(9000, 1)],
      defeatAll: true,
      incoming: { target: 'all', hpLoss: 0.1, energy: 5 },
    },
  })
  b.st.enemy.armor = 0
  let ended = 0
  b.ctx.members[0].hooks = {
    ...b.ctx.members[0].hooks,
    onEnemyTurnEnd() {
      ended++
    },
  }
  advance(b.st, b.ctx)
  assert.equal(b.st.shared.defeats, 1)
  assert.equal(ended, 0)
  assert.ok(!b.st.enemy.markedByClara)
  b.cast('skill')
  assert.ok(
    !b
      .logs()
      .at(-1)
      .hits.some((h) => h.note === 'Метка контратаки'),
  )
  assert.equal(b.st.enemy.turns, 0)
  assert.equal(b.st.enemy.nextAv, 10000 / 71)
  assert.ok(report(b).timeline.every((e) => e.action !== 'armor'))
})
test('After a simultaneous defeat only the survivors retain implants and transfer all Crimson Knot stacks once', () => {
  const b = setup([1105, 1308, 1405], {
    enemy: { ...foe(1), count: 4, sides: [foe(1, 1), foe(40000, 2), foe(40000, 3)], defeatAll: true },
  })
  const ac = b.st.custom[1308]
  ac.knots = [2, 1, 2, 0]
  const an = b.st.custom[1405]
  an.implants = [{ Fire: 2 }, { Wind: 3 }, { Imaginary: 4 }, { Ice: 5 }]
  cast(b, { target: 'aoe' })
  for (const [p, slot] of b.st.field.slots.entries()) {
    assert.equal(ac.knots[p], slot === 2 ? 5 : 0)
    assert.deepEqual(an.implants[p], slot === 2 ? { Imaginary: 4 } : { Ice: 5 })
  }
  assert.equal(ac.dreams, 5)
})
