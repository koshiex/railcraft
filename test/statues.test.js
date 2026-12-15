import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { advance, castSkill, cloneState, hookApi, logToArray } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { targetAt } from '../vendor/engine2/targets.js'
import { randomState } from '../vendor/engine2/random.js'
import {
  blockWithStatue,
  shatterStatues,
  statueAction,
  statueGroup,
  statuePlan,
  tickStatue,
} from '../vendor/engine2/statues.js'

const honored = 3021020
const spear = 3021030
const shield = 3021040
const boss = {
  mode: 'normal',
  count: 1,
  level: 80,
  name: 'Аргенти',
  spd: 100,
  attackId: 3024010,
  attacks: 'auto',
  maxHp: 1e6,
  toughness: 540,
  defeatAll: true,
  allowBreak: true,
  weak: ['Physical'],
}

function encounter(changes = {}, ids = [1105, 1211]) {
  const { st, ctx } = setup(ids, {
    enemy: { ...boss, ...changes },
    cycles: 10,
    stats: ids.map(() => ({ spd: 10, hp: 300000, def: 1200, energyRegen: 0 })),
    options: { details: true },
  })
  function until(av, state = st) {
    state.pending = null
    for (const u of state.units) u.nextAv = av
    advance(state, ctx)
    return logToArray(state.log)
  }
  function strike(position, mult = 1, count = 1, dmgType = 'basic') {
    const hit = {
      dmgType,
      element: 'Physical',
      scaling: 'atk',
      mult,
      ...(position != null ? { position, target: 'single' } : { target: 'aoe' }),
      ...(dmgType === 'dot' ? { _instant: true } : {}),
    }
    const basic = {
      ...ctx.members[0].skills.basic,
      hits: Array(count).fill(hit),
      toughness: dmgType === 'dot' ? {} : position == null ? { aoe: 30 } : { main: 30, focus: position },
      spCost: 0,
    }
    return castSkill(st, ctx, 0, basic, 'A', { noSP: true, noEnergy: true })
  }
  const view = () => combatView(st, ctx)
  const find = (id) => view().foes.findIndex((f) => f.cfg.attackId === id)
  return { st, ctx, until, strike, view, find }
}
test('one barrier stops every part of one attack, only on the protected target', () => {
  const a = { statueBarrier: true },
    b = {},
    entry = {}
  assert.equal(blockWithStatue(a, entry, 0), true)
  assert.equal(blockWithStatue(b, entry, 1), false)
  assert.equal(blockWithStatue(a, entry, 0), true)
  assert.equal(blockWithStatue(a, {}, 0), false)
})
test('weighted unique statue draws use independent seeds and replace a live type by The Honored', () => {
  const { st, ctx } = encounter()
  const all = ctx.summons.def.pool.map((id, i) => ({ slot: i + 1, id }))
  const pick = (state, empty = all) => statueGroup(state, ctx, empty).map((s) => s.id)
  assert.deepEqual(pick(st), [spear, shield])
  assert.deepEqual(pick(st, all.slice(0, 4)), [honored, honored])
  const choose = (i) => pick({ ...st, rng: randomState(123, i) })
  const first = Array.from({ length: 1000 }, (_, i) => choose(i))
  assert.deepEqual(
    first.slice(0, 8),
    Array.from({ length: 8 }, (_, i) => choose(i)),
  )
  assert.ok(first.every(([a, b]) => a !== b))
  // P(Honored in either draw) = 3/11 + 8/11 * 3/7.
  const rate = first.filter((group) => group.includes(honored)).length / first.length
  assert.ok(Math.abs(rate - 45 / 77) < 0.05)
})
test('Argenti summons at 100 AV and powers Speartip without advancing its next action', () => {
  const f = encounter()
  const alternate = cloneState(f.st)
  const entries = f.until(295)
  const arrivals = entries.find((e) => e.arrivals)
  assert.equal(arrivals?.av, 100)
  assert.deepEqual(
    arrivals.arrivals.map((x) => x.position),
    [5, 6],
  )
  const guards = entries.filter((e) => e.enemyMove?.id === 302104001)
  const lances = entries.filter((e) => e.enemyMove?.id === 302103001)
  const speed = f.view().foes[f.find(spear)].cfg.spd
  close(guards[0].av, 100 + 5000 / speed)
  close(lances[0].av, 100 + 10000 / speed)
  close(lances[1].av, 100 + 20000 / speed)
  assert.deepEqual(
    lances.slice(0, 2).map((e) => [e.enemyMove.scale, e.enemyMove.hits ?? 1]),
    [
      [2.4, 1],
      [4, 2],
    ],
  )
  for (const e of lances) {
    assert.deepEqual(
      e.incoming.map((r) => r.regeneration.base),
      [10, 10],
    )
    close(e.incoming[0].damage.raw, 552.320784 * e.enemyMove.scale)
  }
  assert.deepEqual(f.until(295, alternate), entries)
})

test('three Soulfreed turns, refresh fallback and no automatic advance outside Argenti’s special variant', () => {
  const f = encounter()
  f.until(115)
  const ctx = f.view()
  const charge = { id: 302401004, buff: 'statue', target: 'prepare' }
  const a = targetAt(f.st, f.find(spear)),
    b = targetAt(f.st, f.find(shield))
  const before = [a.nextAv, b.nextAv]
  statueAction(f.st, ctx, 0, charge, {})
  assert.equal(a.statuePower, 3)
  statueAction(f.st, ctx, 0, charge, {})
  assert.equal(b.statuePower, 3)
  tickStatue(a)
  tickStatue(b)
  assert.deepEqual([a.statuePower, b.statuePower], [2, 2])
  statueAction(f.st, ctx, 0, charge, {})
  assert.equal(a.statuePower + b.statuePower, 5)
  assert.deepEqual([a.nextAv, b.nextAv], before)
  for (let t = 0; t < 3; t++) {
    tickStatue(a)
    tickStatue(b)
  }
  assert.equal(a.statuePower, undefined)
  assert.equal(b.statuePower, undefined)
})
test('when no statue survives, AI phases 3 and 9 substitute the documented attacks', () => {
  const f = encounter()
  f.until(110)
  f.strike(f.find(shield), 500)
  f.strike(f.find(spear), 500)
  const plan = [
    { id: 302401004, target: 'prepare' },
    { id: 302401002, target: 'blast' },
  ]
  assert.deepEqual(statuePlan(f.st, f.view(), 0, plan), [302401001, plan[1]])
  const log = f.until(205)
  assert.deepEqual(
    log.filter((e) => e.enemyMove && e.av === 200).map((e) => e.enemyMove.id),
    [302401002, 302401005],
  )
})
test('on a full field Argenti empowers a statue instead of summoning a fifth and Honored buffs last three turns', () => {
  const f = encounter()
  const log = f.until(710)
  const groups = log.filter((e) => e.arrivals)
  assert.deepEqual(
    groups.map((e) => [e.av, e.arrivals.map((t) => t.position)]),
    [
      [100, [5, 6]],
      [400, [1, 2]],
    ],
  )
  assert.deepEqual(
    log.filter((e) => e.enemyMove && e.av === 700).map((e) => e.enemyMove.id),
    [302401004, 302401001],
  )
  const buffs = log.filter((e) => e.enemyMove?.id === 302102001 && e.av < 500)
  assert.equal(buffs.length, 2)
  close(buffs[0].enemyMove.statueBonus, 0.12)
  close(buffs[1].enemyMove.statueBonus, 0.24)
  close(log.find((e) => e.av === 500 && e.incoming).incoming[0].damage.raw, 552.320784 * 3.6 * 1.24)
  const en = { statueTurns: 3, statueBonus: 0.24 }
  tickStatue(en)
  tickStatue(en)
  close(en.statueBonus, 0.24)
  tickStatue(en)
  assert.equal(en.statueBonus, undefined)
})
test('the ordinary Shield goes to its killer, stops one full attack and does not cost hit energy', () => {
  const f = encounter()
  f.until(110)
  f.strike(f.find(shield), 500)
  const log = f.until(205)
  assert.deepEqual(log.find((e) => e.defeat).defeat.statue, {
    kind: 'barrier',
    targets: ['1105'],
    power: false,
  })
  const spearHit = log.find((e) => e.enemyMove?.id === 302103001)
  const [first, second] = spearHit.incoming
  assert.equal(first.damage.statue, true)
  assert.equal(first.damage.taken, 0)
  assert.ok(second.damage.taken > 0)
  assert.deepEqual(
    spearHit.incoming.map((e) => e.regeneration.base),
    [10, 10],
  )
  const next = log.find((e) => e.enemyMove?.id === 302401005)
  assert.ok(next.incoming.every((e) => e.damage.taken > 0))
})
test('a Soulfreed Shield applies one barrier to every living foe, then every ally when killed', () => {
  const f = encounter()
  f.until(110)
  targetAt(f.st, f.find(shield)).statuePower = 3
  const log = f.until(150)
  assert.deepEqual(log.find((e) => e.enemyMove?.id === 302104001).enemyMove.barriers, [0, 5, 6])
  f.strike(f.find(shield), 500, 3)
  assert.equal(targetAt(f.st, f.find(shield)).damage, 0)
  f.strike(f.find(shield), 500)
  const after = f.until(205)
  assert.deepEqual(after.find((e) => e.defeat).defeat.statue, {
    kind: 'barrier',
    targets: ['1105', '1211'],
    power: true,
  })
  const hit = after.find((e) => e.enemyMove?.id === 302103001)
  assert.ok(hit.incoming.every((e) => e.damage.statue && e.damage.taken === 0))
})
test('Speartip death uses its own Max HP, not Argenti HP, and breaks Physical-weak targets without hero credit', () => {
  for (const power of [false, true]) {
    const f = encounter()
    f.until(110)
    const p = f.find(spear)
    assert.equal(f.view().foes[p].cfg.maxHp, 22024)
    if (power) targetAt(f.st, p).statuePower = 2
    f.st.enemy.toughness = power ? 60 : 30
    const next = f.st.enemy.nextAv
    f.strike(p, 500)
    const defeats = logToArray(f.st.log).filter((e) => e.defeat)
    assert.equal(defeats.length, 1)
    const burst = defeats[0].defeat.burst
    assert.deepEqual(
      burst.map((t) => [t.position, t.kind, t.bar]),
      [
        [0, 'spear', power ? 20 : 10],
        [6, 'spear', power ? 20 : 10],
      ],
    )
    const expected = 22024 * (power ? 0.8 : 0.6) * 0.5
    for (const t of burst) {
      close(t.damage, expected)
      close(t.paid, expected)
    }
    assert.equal(f.st.enemy.broken, true)
    assert.equal(f.st.enemy.damage, 0)
    close(f.st.enemy.selfLoss, expected)
    close(f.st.enemy.nextAv, next + 25)
  }
})
test('Speartip explosion consumes a barrier and gives no hero bonus or extra energy on environmental kills', () => {
  const f = encounter()
  f.until(150)
  const q = f.find(shield)
  const shieldRemaining = 100
  targetAt(f.st, q).selfLoss = f.view().foes[q].cfg.maxHp - shieldRemaining
  f.strike(f.find(spear), 500)
  const defeats = logToArray(f.st.log).filter((e) => e.defeat)
  assert.equal(defeats.length, 2)
  const [boss, guard] = defeats[0].defeat.burst
  assert.deepEqual([boss.blocked, boss.bar, boss.damage], [true, 0, 0])
  close(guard.paid, shieldRemaining)
  assert.equal(f.st.enemy.statueBarrier, undefined)
  assert.equal(defeats[1].defeat.type, 'spear')
  assert.equal(defeats[1].defeat.energy, 0)
  assert.equal(defeats[1].charId, null)
  assert.equal(defeats[1].defeat.statue, undefined)
})
test('the Honored grants stackable 20% and 40% DMG Boost to the attacker, refreshed to three turns', () => {
  const f = encounter()
  f.until(405)
  f.strike(f.find(honored), 500)
  const read = () => f.st.units[0].buffs.find((b) => b.key === 'statues:honored')
  close(read().value, 0.2)
  read().remaining = 1
  targetAt(f.st, f.find(honored)).statuePower = 2
  f.strike(f.find(honored), 500)
  close(read().value, 0.6)
  assert.equal(read().remaining, 3)
  assert.ok(!f.st.units[1].buffs.some((b) => b.key === 'statues:honored'))
})
test('a simultaneous kill of Argenti suppresses the deathrattle and dismissal does not pay out a buff', () => {
  const f = encounter()
  f.until(110)
  const ctx = f.view()
  const dead = (f.st.shared.defeated = [0, f.find(shield), f.find(spear)])
  for (const p of dead) targetAt(f.st, p).defeat = { actor: 0, position: p }
  shatterStatues(f.st, ctx, () => ({}), hookApi)
  for (const p of dead) {
    assert.equal(targetAt(f.st, p).defeat.burst, undefined)
    assert.equal(targetAt(f.st, p).defeat.statue, undefined)
  }
  assert.equal(f.st.custom['1105'].statueBarrier, undefined)
})

test('a multi-hit AoE retains the two unblocked targets, their damage and only their toughness reductions', () => {
  const f = encounter()
  f.until(145)
  const e = f.strike(null, 1, 2)
  assert.deepEqual(e.barriers, [0])
  close(e.damage, 2 * 2 * 450)
  assert.deepEqual(
    [f.st.enemy, ...f.st.enemy.sides].map((t) => [t.damage, t.toughness]),
    [
      [0, 540],
      [900, 60],
      [900, 60],
    ],
  )
  const next = f.strike(0, 1, 2)
  close(next.damage, 900)
  close(f.st.enemy.toughness, 510)
})
test('Soulfreed Shield fully blocks AoE including Break and Super Break, then permits the next action', () => {
  const f = encounter()
  f.until(110)
  targetAt(f.st, f.find(shield)).statuePower = 3
  f.until(145)
  const all = [f.st.enemy, ...f.st.enemy.sides]
  for (const enemy of all) enemy.toughness = 30
  all[0].broken = true
  all[0].toughness = 0
  hookApi(f.st, f.view(), 0).addBuff({ key: 'test:superBreak', stat: 'superBreak', value: 1 })
  const e = f.strike(null, 1, 2)
  assert.deepEqual(e.barriers, [0, 5, 6])
  assert.equal(e.damage, 0)
  assert.ok(!e.hits.some((h) => h.type === 'break' || h.type === 'superBreak'))
  assert.deepEqual(
    all.map((t) => [t.damage, t.toughness]),
    [
      [0, 0],
      [0, 30],
      [0, 30],
    ],
  )
  const next = f.strike(null, 1, 2)
  assert.equal(next.hits.filter((h) => h.type === 'break').length, 2)
  assert.equal(next.hits.filter((h) => h.type === 'superBreak').length, 1)
  assert.ok(all.every((t) => t.damage > 0))
})
test('DoT ticks bypass a barrier without using it up', () => {
  const f = encounter()
  f.until(145)
  assert.ok(f.strike(0, 1, 1, 'dot').damage > 0)
  assert.equal(f.st.enemy.statueBarrier, true)
  assert.equal(f.strike(0).damage, 0)
  assert.equal(f.st.enemy.statueBarrier, undefined)
})
test('Pela Skill and Luocha Ultimate dispel the barrier before dealing damage and reducing toughness', () => {
  const f = encounter({ weak: ['Ice', 'Imaginary'] }, [1106, 1203])
  f.until(110)
  targetAt(f.st, f.find(shield)).statuePower = 3
  f.until(145)
  const pela = castSkill(f.st, f.ctx, 0, f.ctx.members[0].skills.skill, 'E')
  assert.deepEqual(pela.dispelled, [0])
  assert.ok(pela.damage > 0 && f.st.enemy.toughness < 540)
  const before = f.st.enemy.toughness
  const luocha = castSkill(f.st, f.ctx, 1, f.ctx.members[1].skills.ult, 'Q')
  assert.deepEqual(luocha.dispelled, [5, 6])
  assert.ok(luocha.damage > 0 && f.st.enemy.toughness < before)
  assert.ok(f.st.enemy.sides.every((en) => en.damage > 0 && !en.statueBarrier))
})
test('training has no phantom barriers and the final wave owns all six reserve slots', () => {
  const training = encounter({ defeatAll: false })
  const preview = training.until(210)
  assert.ok(!preview.some((e) => e.arrivals))
  assert.equal(training.st.enemy.statueBarrier, undefined)
  assert.deepEqual(
    preview.filter((e) => e.enemyMove).map((e) => e.enemyMove.id),
    [302401003, 302401001, 302401004, 302401005],
  )
  const f = encounter({ maxHp: 1, nextWave: { mode: 'normal', foes: [{ ...boss, res: { Physical: 0 } }] } })
  assert.ok(!f.until(105).some((e) => e.arrivals))
  f.strike(0)
  // Wave entry resets every active gauge. Next natural decision is 125 AV after transition.
  f.st.units[0].spdCur = 80
  const log = f.until(230)
  assert.equal(f.st.av, 230)
  const arrival = log.find((e) => e.arrivals)
  assert.equal(arrival.av, 205)
  assert.equal(arrival.wave, 2)
  assert.deepEqual(
    arrival.arrivals.map((a) => a.position),
    [6, 7],
  )
  assert.deepEqual(f.st.field.slots, [1, 6, 7])
})
test('search states stay isolated and the same seed repeats draws and empowerment targets', () => {
  const f = encounter()
  const run = (seed) => {
    const state = cloneState(f.st)
    state.rng = randomState(seed, 0)
    return f
      .until(720, state)
      .filter((e) => e.arrivals || e.enemyMove?.id === 302401004)
      .map((e) => e.arrivals?.map((a) => a.position) ?? e.enemyMove.helping)
  }
  const first = run(992)
  assert.deepEqual(first, run(992))
  assert.ok([1, 2, 3, 4].some((n) => JSON.stringify(run(n)) !== JSON.stringify(first)))
  assert.deepEqual(f.st.field.slots, [0])
})

test('Luka also dispels before attacking and Luocha removes Soulfreed or DMG Boost once the barrier is gone', () => {
  const f = encounter({}, [1111, 1203])
  f.until(205)
  const p = f.find(spear)
  assert.ok(targetAt(f.st, p).statuePower > 0)
  const luka = castSkill(f.st, f.ctx, 0, f.ctx.members[0].skills.skill, 'E')
  assert.deepEqual(luka.dispelled, [0])
  assert.ok(luka.damage > 0 && f.st.enemy.toughness < 540)
  f.st.enemy.statueBonus = 0.24
  f.st.enemy.statueTurns = 3
  const luocha = castSkill(f.st, f.ctx, 1, f.ctx.members[1].skills.ult, 'Q')
  assert.deepEqual(luocha.stripped, [
    { slot: 0, effect: 'bonus' },
    { slot: 5, effect: 'power' },
  ])
  assert.equal(f.st.enemy.statueBonus, undefined)
  assert.equal(f.st.enemy.statueTurns, undefined)
  assert.equal(targetAt(f.st, p).statuePower, undefined)
})

test('a Soulfreed Shield still protects the whole party when Speartip delivers the killing blow', () => {
  const f = encounter()
  f.until(110)
  const q = f.find(shield)
  targetAt(f.st, q).statuePower = 2
  targetAt(f.st, q).selfLoss = f.view().foes[q].cfg.maxHp - 100
  f.strike(f.find(spear), 500)
  const last = logToArray(f.st.log).findLast((e) => e.defeat)
  assert.equal(last.charId, null)
  assert.deepEqual(last.defeat.statue, { kind: 'barrier', targets: ['1105', '1211'], power: true })
})
