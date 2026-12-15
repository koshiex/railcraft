import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from '../test-support/battle.js'
import { randomState } from '../vendor/engine2/random.js'
import {
  advance,
  buildResult,
  hookApi,
  logToArray,
  startBattle,
  initialState,
} from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { recipientDebuffs } from '../vendor/engine2/equipment.js'

function room(ids, opts = {}, size = 3) {
  const foe = {
    name: 'Цель',
    weak: ['Wind'],
    res: { Wind: 0 },
    level: 80,
    spd: 50,
    maxHp: 1e6,
    toughness: 240,
  }
  return setup(ids, {
    ...opts,
    stats: [{ spd: 200 }, ...(opts.stats ?? [])],
    enemy: {
      defeatAll: true,
      maxHp: 1,
      count: 1,
      nextWave: {
        mode: 'normal',
        foes: Array.from({ length: size }, (_, i) => ({ ...foe, elite: i === 1 })),
      },
      ...opts.enemy,
    },
  })
}
function move(b) {
  if (!b.st.field?.slots.length || b.st.shared.defeats === 1) advance(b.st, b.ctx)
  else {
    b.cast('basic')
    advance(b.st, b.ctx)
  }
  assert.ok(b.st.transition)
}
test('A technique wipe still sets up the Elation timer and its participants', () => {
  for (const order of [
    [1210, 1501],
    [1501, 1210],
  ]) {
    const b = room(order, { options: { techniques: true } })
    assert.equal(b.st.shared.defeats, 1)
    move(b)
    assert.deepEqual(b.st.shared.participants, [order.indexOf(1501)])
    assert.equal(b.st.timers.filter((t) => t.id === 'ahaMoment').length, 1)
    assert.equal(logToArray(b.st.log).filter((e) => e.action === 'T').length, 1)
    b.act()
  }
})
test('No stale implant maps after transitioning from one target to five and back to a smaller roster', () => {
  for (const [first, n] of [
    [1, 5],
    [3, 1],
  ]) {
    const b = room([1105, 1405], { enemy: { count: first }, gear: [{}, { eidolon: 2 }] }, n)
    const owner = hookApi(b.st, b.ctx, 1)
    owner.custom.implants[0].old = 2
    if (first === 3) b.cast('ult', 1)
    move(b)
    assert.equal(owner.custom.implants.length, n)
    for (const [i, entry] of owner.custom.implants.entries()) {
      assert.equal(entry.old, undefined)
      assert.equal(Object.keys(entry).length, 1)
      assert.ok(recipientDebuffs(b.st, i).some((d) => d.key === 'anaxa:e2'))
    }
    assert.equal(combatView(b.st, b.ctx).enemyCount, n)
  }
})
test('New Herta Interpretation prioritizes an elite. Old Answer stays, old Interpretation is lost', () => {
  const b = room([1105, 1401])
  const c = b.st.custom[1401]
  c.interpretation[0] = 42
  b.cast('basic')
  assert.equal(c.answer, 27) // 26 at the start plus one attack, despite the per-target cap
  move(b)
  assert.deepEqual(c.interpretation, [1, 26, 1])
  assert.equal(c.answer, 27 + 28)
})
test('All Crimson Knots follow the next group, without granting Slashed Dream again', () => {
  const b = room([1105, 1308])
  const c = b.st.custom[1308]
  c.overflow = 2
  move(b)
  assert.deepEqual(c.knots, [5, 0, 0])
  assert.equal(c.dreams, 5)
  assert.equal(c.overflow, 2)
})
test('Jiaoqiu zone follows new arrivals through a change of focus, but old status, break and DoT do not', () => {
  const b = room([1105, 1218], { enemy: { count: 2 }, start: 1 })
  const api = hookApi(b.st, b.ctx, 1)
  api.addDebuff({
    key: 'jq:zone',
    stat: 'vuln_ult',
    value: 0.15,
    duration: 3,
    tickOnCaster: true,
    persist: true,
  })
  api.custom.zonePeak = 3
  b.cast('basic')
  assert.ok(b.st.enemy.debuffs.some((d) => d.key === 'jq:zone'))
  hookApi(b.st, b.ctx, 1).addDebuff({ key: 'old', stat: 'vuln', value: 0.2 })
  b.st.enemy.broken = true
  b.st.enemy.dots.push({ key: 'old', position: 0 })
  b.cast('basic')
  advance(b.st, b.ctx)
  assert.equal(b.st.enemy.broken, false)
  assert.ok(!b.st.enemy.debuffs.some((d) => d.key === 'old'))
  assert.deepEqual(
    b.st.enemy.dots.map((d) => [d.position, d.stacks]),
    [
      [0, 3],
      [1, 3],
      [2, 3],
    ],
  )
})
test('A stage strike, defeat and ultimate at the same clock time report the same timestamp', () => {
  const b = room([1105], { cycles: 1, enemy: { turbulence: 'echo' } }, 1)
  b.st.av = 59.68296409
  b.st.units[0].spdCur = 10
  b.st.echo.charge = 1
  move(b)
  const r = buildResult(b.st, b.ctx, [])
  assert.ok(r.timeline.some((t) => t.action === 'turbulence'))
  assert.ok(r.timeline.every((t) => Math.abs(t.av * 100 - Math.round(t.av * 100)) < 1e-7))
})

test('Fugue uses the bar of the active target after a focus change or wave', () => {
  const next = {
    name: 'Фокус',
    level: 80,
    maxHp: 1e7,
    toughness: 30,
    spd: 40,
    weak: ['Physical'],
    res: { Physical: 0 },
  }
  for (const second of [false, true]) {
    const b = room([1105, 1225], {
      enemy: {
        maxHp: 1,
        toughness: 300,
        allowBreak: true,
        count: second ? 1 : 2,
        ...(second ? {} : { sides: [next] }),
        nextWave: { mode: 'normal', foes: [next] },
      },
    })
    if (second) move(b)
    else b.cast('basic')
    b.cast('basic')
    assert.equal(b.st.enemy.broken, true)
    assert.equal(b.st.shared.exo, 12)
    const e = logToArray(b.st.log).at(-1)
    assert.equal(e.targetExo[1], 4)
  }
})
test('Exo starts at zero when the original focus becomes a neighbour in wave two', () => {
  const b = room([1105, 1225], {}, 4)
  b.ctx.allFoes[3].cfg.maxHp = 1
  move(b)
  const m = hookApi(b.st, b.ctx, 0)
  const s = m.skillOf('basic')
  m.cast({ ...s, hits: s.hits.map((h) => ({ ...h, target: 'aoe' })) }, { code: 'A', noSP: true })
  assert.equal(b.st.field.slots.length, 3)
  b.cast('basic')
  assert.deepEqual(logToArray(b.st.log).at(-1).targetExo, [0, 0, 0, 0, 0])
})

test('Welt has no checks against a formation wiped by an earlier technique', () => {
  const b = room([1210, 1004], { options: { techniques: true, details: true }, enemy: { effectRes: 0.5 } })
  const st = initialState(b.ctx)
  st.rng = randomState(91368, 20)
  startBattle(st, b.ctx)
  advance(st, b.ctx)
  const log = logToArray(st.log)
  assert.equal(log[1].action, 'defeat')
  assert.equal(log[2].action, 'wave')
  assert.ok(log.every((e) => e.wave))
})

test('Silver Wolf LV.999 E6 grants Absolute Weakness again with the RES of each new enemy', () => {
  const b = room([1105, 1506], { gear: [{}, { eidolon: 6 }] })
  const next = b.ctx.allFoes.slice(1)
  next[0].cfg.res = { ...next[0].cfg.res, Fire: 0.4 }
  next[1].cfg.res = { ...next[1].cfg.res, Fire: 0.6 }
  move(b)
  const ctx = combatView(b.st, b.ctx)
  for (const [p, foe] of [b.st.enemy, ...b.st.enemy.sides].entries()) {
    const byKey = (key) => recipientDebuffs(b.st, p).filter((d) => d.key === key)
    assert.equal(foe.debuffs.filter((d) => d.key === 'sw999:weak:Physical').length, 1)
    assert.deepEqual(
      byKey('sw999:res:Fire').map((d) => d.value),
      [ctx.foes[p].cfg.res.Fire ?? 0.2],
    )
    assert.equal(byKey('sw999:weak:Physical').length, 1)
  }
})
