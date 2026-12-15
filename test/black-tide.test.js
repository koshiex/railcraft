import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, close, base } from '../test-support/battle.js'
import { advance, buildResult, castSkill, cloneState, hookApi, logToArray } from '../vendor/engine2/sim.js'
import { report } from '../server/model.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { restore, character } from '../vendor/engine2/health.js'
import { targetAt } from '../vendor/engine2/targets.js'

function encounter(id, ids = [1105], changes = {}) {
  const f = setup(ids, {
    stats: ids.map(() => ({ hp: 50000, def: 1000, spd: 10, energyRegen: 0 })),
    cycles: 10,
    enemy: {
      attackId: id,
      name: 'Проверка',
      spd: 100,
      attacks: 'auto',
      allowBreak: true,
      toughness: 150,
      weak: ['Physical'],
      level: 80,
      maxHp: 1e6,
      ...changes,
    },
    options: { details: true },
  })
  function until(t, st = f.st) {
    st.pending = null
    st.done = false
    advance(st, { ...f.ctx, totalAV: t })
    return logToArray(st.log).filter((e) => e.enemyMove)
  }
  function use(i = 0, mult = 1, gauge = 0, st = f.st, all = false) {
    const h = { dmgType: 'basic', element: 'Physical', mult, scaling: 'atk', target: all ? 'aoe' : 'single' }
    const skill = {
      ...f.ctx.members[i].skills.basic,
      element: 'Physical',
      hits: [h],
      toughness: all ? { aoe: gauge } : { main: gauge },
    }
    return castSkill(st, f.ctx, i, skill, 'A', { noEnergy: true, noSP: true })
  }
  function read() {
    const r = report(f.ctx.cfg, { ...buildResult(f.st, f.ctx), search: {} })
    inspectReport(r)
    return r
  }
  return { ...f, use, until, read, api: (i = 0) => hookApi(f.st, f.ctx, i) }
}
test('one corroded target gives one stack per absorption. The daemon needs three, then spends them', () => {
  const f = encounter(4033010)
  const log = f.until(502)
  assert.deepEqual(
    log.map((e) => e.enemyMove.id),
    [403301001, 403301002, 403301003, 403301002, 403301003, 403301002, 403301003, 403301004, 403301005],
  )
  assert.deepEqual(
    log.filter((e) => e.enemyMove.id === 403301003).map((e) => e.enemyMove.filth),
    [1, 2, 3],
  )
  for (const e of log.filter((e) => e.enemyMove.id === 403301002)) {
    assert.equal(e.incoming[0].regeneration.base, 50)
    assert.equal(e.targeting.path.length, 5)
  }
  const surge = log.at(-1).incoming[0]
  assert.equal(surge.regeneration.base, 15)
  close(surge.hpBefore - surge.hpAfter, 0.2 + surge.damage.taken / surge.maxHp)
  close(surge.corrosion.cost, surge.maxHp * 0.2)
  assert.equal(f.st.enemy.filth, undefined)
  f.read()
})
test('without HP loss or after healing to full the daemon fails to consume and loses 30% DEF for one turn', () => {
  for (const shield of [false, true]) {
    const f = encounter(4033010)
    const api = f.api()
    if (shield) api.addBuff({ key: 'test', stat: 'shield', value: 50000 })
    const opening = f.until(110)
    assert.equal(opening[1].incoming[0].regeneration.base, 50)
    if (!shield) restore(api, character(api), 50000)
    const log = f.until(210)
    assert.equal(log[2].enemyMove.id, 403301007)
    assert.equal(log[3].enemyMove.id, 403301002)
    assert.equal(f.st.enemy.filth ?? 0, 0)
    close(f.use().damage, (1000 / 1.7) * 0.9 * (shield ? 1 : 1.5))
    if (!shield) {
      assert.equal(f.until(310).at(-2).enemyMove.filth, 1)
      assert.ok(!f.st.enemy.debuffs.some((x) => x.stat === 'defShred'))
    }
  }
})
test('three corroded recipients enable the all-target surge on the next turn. A shield blocks its strike, not its HP cost', () => {
  const f = encounter(4033010, [1105, 1106, 1202, 1211])
  const charged = f.until(210)
  assert.equal(charged.at(-1).enemyMove.id, 403301004)
  const feed = charged.at(-2).enemyMove
  assert.equal(feed.filth, 3)
  assert.ok(feed.absorbed >= 3)
  f.api().addBuff({ key: 'barrier', stat: 'shield', value: 50000 }, 'team')
  for (const r of f.until(301).at(-1).incoming) {
    assert.equal(r.damage.taken, 0)
    assert.equal(r.regeneration.base, 15)
    close(r.hpBefore - r.hpAfter, 0.2)
  }
  f.read()
})

test('a break during charge retains the three absorbed stacks but defers the surge for one more action', () => {
  const f = encounter(4033010, [1105, 1106, 1202, 1211], { toughness: 5 })
  f.until(201)
  f.use(0, 0, 10)
  assert.equal(f.st.enemy.filth, 3)
  const steps = f.until(430).slice(3)
  assert.deepEqual(
    steps.map((e) => [e.av, e.enemyMove.id, e.enemyMove.filth]),
    [
      [200, 403301004, 3],
      [325, 403301004, 3],
      [425, 403301005, 3],
    ],
  )
  assert.ok(!steps[1].incoming)
  assert.equal(steps[2].incoming[0].regeneration.base, 15)
  assert.equal(f.st.enemy.filth, undefined)
  f.read()
})

test('a charged gryphon consumes the band once and grants one payment of energy even for four sub-hits', () => {
  const f = encounter(4033030)
  const log = f.until(305)
  const hit = log.at(-1)
  assert.equal(hit.enemyMove.id, 403303004)
  const r = hit.incoming[0]
  const expected = (log[0].incoming[0].damage.taken + log[2].incoming[0].damage.taken) * 0.5
  // DamageValue is present only in the first (55%) segment.
  close(r.corrosion.extra, expected * 0.55)
  close(r.damage.raw, hit.enemyMove.strength * 4.5 + expected * 0.55)
  close(r.corrosion.before * r.maxHp, expected)
  assert.equal(r.corrosion.after, 0)
  assert.equal(r.regeneration.base, 10)
  assert.equal(f.api().custom.rallyHP, undefined)
  assert.equal(f.api().custom.renewal, undefined)
  f.read()
})

function champion(changes = {}) {
  const f = encounter(4033020, [1105, 1106], changes)
  f.api(1).addBuff({ key: 'flag:1', stat: 'effectRes', value: 0.03 })
  f.api(1).addBuff({ key: 'flag:2', stat: 'effectRes', value: 0.03 })
  return f
}
test('duel forces three shots on the most buffed hero. Both parties accelerate and independently gain 20% after an attack', () => {
  const f = champion()
  const before = f.stats(1).spd
  const def = f.ctx.members[1].panel._base.spd
  const log = f.until(203)
  assert.equal(log[1].enemyMove.aim, '1106')
  assert.equal(log[2].enemyMove.id, 403302003)
  close(f.st.enemy.spdCur, 150)
  close(f.st.enemy.nextAv, 200 + 10000 / 150)
  close(f.stats(1).spd, before + 0.5 * def)
  close(f.use(0).damage, base / 2)
  close(f.use(1).damage, base)
  close(f.use(1).damage, base * 1.2)
  const branch = cloneState(f.st)
  close(branch.units[1].nextAv, 200 + ((1000 - 200) * 10) / (before + 0.5 * def))
  // Suspend the accelerated hero's next input while inspecting the full enemy sequence.
  f.st.units[1].nextAv = 450
  const shots = f.until(402).slice(2)
  assert.deepEqual(
    shots.map((e) => e.enemyMove.id),
    [403302003, 403302003, 403302003, 403302004],
  )
  assert.ok(shots.slice(0, 3).every((e) => e.incoming[0].charId === '1106'))
  const strength = shots[0].enemyMove.strength
  for (const [i, e] of shots.entries()) {
    close(e.incoming[0].damage.raw, strength * (i === 3 ? 5 : 4) * (1 + i * 0.2))
    assert.ok(e.incoming.every((x) => x.regeneration.base === 10))
  }
  close(f.st.enemy.spdCur, 100)
  close(f.stats(1).spd, before)
  close(f.use(0).damage, base)
  assert.ok(branch.shared.duel)
  assert.ok(!f.st.shared.duel)
  f.read()
})
test('a winning Ultimate during the challenge cancels the pending strike at the same AV', () => {
  const f = champion({ maxHp: 2000 })
  const pela = f.ctx.members[1]
  pela.policy.ultMode = 'asap'
  // Supply energy in the targeting window and let the normal priority queue resolve her Ultimate.
  pela.hooks = {
    ...pela.hooks,
    onEnemyActionStart(api) {
      if (api.entry.enemyMove?.id === 403302002) api.gainEnergy(180)
    },
  }
  f.until(205)
  const queue = logToArray(f.st.log).filter((e) => e.av === 200)
  assert.equal(queue[0].duel.kind, 'start')
  assert.equal(queue[1].action, 'Q')
  assert.equal(queue[1].duel.kind, 'won')
  assert.equal(queue.length, 2)
  assert.equal(f.st.shared.duel, undefined)
  assert.equal(f.until(301).at(-1).enemyMove.id, 403302001)
  f.read()
})

test('only the duelist fills the 30% progress bar. A win or a break cancels the rush and rewards both heroes', () => {
  for (const byBreak of [false, true]) {
    const f = champion({ toughness: 10, maxHp: 15000 })
    f.until(201)
    close(f.use(0, 24).damage, 5400)
    assert.ok(f.st.shared.duel)
    const e = byBreak ? f.use(0, 1, 30) : f.use(1, 10)
    assert.equal(e.duel.kind, byBreak ? 'break' : 'won')
    assert.equal(f.st.shared.duel, undefined)
    close(f.st.enemy.spdCur, 100)
    for (let i = 0; i < 2; i++) assert.equal(f.api(i).getBuff('duel:honor').remaining, 2)
    if (!byBreak) {
      close(f.use(0).damage, base * 1.2)
      assert.equal(f.until(301).at(-1).enemyMove.id, 403302001)
    }
  }
})
test('an off-centre duel redirects a single target attack and shields the duelist from the other enemy, then cleans up on defeat', () => {
  const f = champion({
    attackId: 8012010,
    spd: 40,
    count: 2,
    defeatAll: true,
    sides: [
      {
        attackId: 4033020,
        name: 'Дуэлянт',
        level: 80,
        maxHp: 5000,
        spd: 100,
        toughness: 180,
        allowBreak: true,
        res: { Physical: 0 },
        weak: ['Physical'],
      },
    ],
  })
  f.st.enemy.sides[0].attackTurn = 1
  f.until(101)
  const h = f.use(1)
  assert.equal(h.hits[0].position, 1)
  const other = f.use(0, 1, 0, f.st, true)
  close(other.hits[0].dmg * other.hits[0].portions[0], base)
  close(other.hits[0].dmg * other.hits[0].portions[1], base / 2)
  f.st.enemy.sides[0].nextAv = 500
  f.st.units[1].nextAv = 310
  f.st.units[1].buffs.push({ key: 'lead', stat: 'aggro', stacks: 1, value: 50 })
  const outside = f.until(251).find((e) => e.enemyMove.id === 801201001)
  assert.equal(outside.incoming[0].charId, '1106')
  close(outside.incoming[0].damage.mitigation, 0.5)
  f.use(1, 20)
  assert.equal(f.st.shared.duel, undefined)
  assert.equal(targetAt(f.st, 0).attackTurn, 1)
  close(f.stats(1).spd, 10)
})
