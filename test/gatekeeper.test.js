import test from 'node:test'
import assert from 'node:assert/strict'
import { close, setup } from '../test-support/battle.js'
import { advance, buildResult, castSkill, cloneState, logToArray, ultReady } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { attackStrength } from '../shared/attacks.js'
import { presets } from '../server/catalog.js'
import { run } from '../server/model.js'
import { makeEnemy } from '../server/enemies.js'
import { inspectReport } from '../tools/inspect-report.mjs'

function gate(ids = [1105, 1106], enemy = {}, cycles = 6) {
  const f = setup(ids, {
    cycles,
    stats: ids.map(() => ({
      hp: 40000,
      atk: 2150,
      def: 1000,
      critRate: 0,
      effectRes: 0,
      spd: 5,
      energyRegen: 0,
    })),
    options: { details: true },
    enemy: {
      name: 'Ауруматон-привратник',
      count: 1,
      allowBreak: true,
      mode: 'normal',
      attackId: 2013010,
      attacks: 'auto',
      maxHp: 1e7,
      toughness: 300,
      defeatAll: true,
      weak: ['Physical', 'Thunder', 'Fire'],
      spd: 120,
      level: 80,
      ...enemy,
    },
  })
  const fire = (slot = 'skill', pos = 0, count = 1, base = 500, toughness = 0) => {
    const hit = {
      dmgType: slot,
      element: 'Thunder',
      mult: base / 900,
      scaling: 'atk',
      target: 'single',
      position: pos,
    }
    return castSkill(
      f.st,
      f.ctx,
      0,
      {
        ...f.ctx.members[0].skills.basic,
        slot,
        hits: Array.from({ length: count }, () => ({ ...hit })),
        toughness: { main: toughness, focus: pos },
        spCost: 0,
      },
      slot,
      { noSP: true, noEnergy: true },
    )
  }
  const until = (av) => {
    for (const u of f.st.units) u.nextAv = av
    f.st.pending = null
    advance(f.st, f.ctx)
    return logToArray(f.st.log).filter((e) => e.av <= av)
  }
  return { ...f, fire, until }
}

test('Imprisonment denies an already charged Q until the next turn without a second speed penalty or a lost action', () => {
  const f = gate([1105], { defeatAll: false })
  const u = f.st.units[0]
  f.ctx.members[0].policy.ultMode = 'asap'
  // The second strike alone tops up the remaining 10 points.
  const en = f.st.enemy
  en.sanctionTurns = 1
  en.nextAv = 10
  u.nextAv = 30
  u.energy = 70
  f.ctx.totalAV = 90
  advance(f.st, f.ctx)
  assert.equal(logToArray(f.st.log).filter((e) => e.action === 'Q' && e.av === 10).length, 0)
  assert.equal(u.spdCur, 5)
  assert.ok(u.buffs.some((b) => b.key === 'incoming:imprisonment'))
  assert.equal(ultReady(f.st, f.ctx, 0), false)
  en.nextAv = 3000
  f.ctx.totalAV = 1500
  f.st.done = false
  advance(f.st, f.ctx)
  close(f.st.av, 1030)
  assert.equal(f.st.pending.unit, 0)
  assert.ok(!u.buffs.some((b) => b.key === 'incoming:imprisonment'))
  assert.ok(ultReady(f.st, f.ctx, 0) || logToArray(f.st.log).some((e) => e.action === 'Q' && e.av === 1030))
})

test('Dread fills the gauge in three turns. No extra immediate attack on its own third Dread. Two enhanced turns with +30 SPD, then normal time', () => {
  const f = gate([1105], { defeatAll: false }, 5)
  const log = f.until(480)
  const moves = log.filter((e) => e.enemyMove)
  assert.deepEqual(
    moves.map((e) => e.enemyMove.id),
    [201301002, 201301002, 201301002, 201301001, 201301003, 201301004, 201301003, 201301004, 201301002],
  )
  assert.deepEqual(
    moves.map((e) => e.av),
    [83.33, 166.67, 250, 250, 316.67, 316.67, 383.33, 383.33, 466.67],
  )
  assert.deepEqual(
    moves.map((e) => e.incoming?.[0].regeneration.base ?? 0),
    [5, 5, 5, 0, 10, 15, 10, 15, 5],
  )
  assert.equal(moves[5].incoming[0].effects[0].kind, 'imprisonment')
  close(moves[5].incoming[0].damage.raw, 552.320784 * 5)
  close(f.st.enemy.spdCur, 120)
})
test('three damaging skills or ultimates charge once per cast and activate at once. A basic, a support skill and an FUA do not', () => {
  const f = gate()
  f.fire('skill', 0, 3)
  f.fire('basic')
  f.fire('skill', 0, 0)
  f.fire('fua')
  f.fire('ult')
  assert.equal(f.st.enemy.sanctionCharge, 2)
  const old = cloneState(f.st)
  f.fire('skill')
  const log = f.until(1)
  assert.deepEqual(
    log.flatMap((e) => (e.enemyMove ? [e.enemyMove.id] : [])),
    [201301001, 201301003, 201301004],
  )
  assert.equal(log.find((e) => e.enemyMove).av, 0)
  assert.equal(old.enemy.sanctionCharge, 2)
  assert.equal(old.enemy.sides.length, 0)
  assert.equal(f.st.enemy.sanctionTurns, 1)
  assert.equal(f.st.enemy.sides.length, 2)
  close(f.st.enemy.spdCur, 150)
  const bar = f.st.enemy.toughness
  f.fire('skill', 0, 1, 200, 30)
  assert.equal(f.st.enemy.toughness, bar)
  f.until(70)
  f.fire('basic', 0, 1, 200, 30)
  assert.equal(f.st.enemy.toughness, bar - 30)
})
test('no charge on a breaking skill, even when two charges are already present. A skill hitting another enemy can complete the gauge', () => {
  const f = gate()
  f.fire()
  f.fire()
  f.st.enemy.toughness = 5
  f.fire('skill', 0, 1, 50, 30)
  assert.ok(f.st.enemy.broken)
  assert.equal(f.st.enemy.sanctionCharge, 2)
  assert.ok(!f.until(10).some((e) => e.enemyMove))
  const g = gate([1105], {
    count: 2,
    defeatAll: false,
    sides: [{ name: 'Приманка', toughness: 100, spd: 120, weak: [], res: {} }],
  })
  g.fire('skill', 1)
  g.fire('skill', 1)
  g.fire('ult', 1)
  assert.deepEqual(
    g
      .until(1)
      .filter((e) => e.enemyMove)
      .map((e) => e.enemyMove.id),
    [201301001, 201301003, 201301004],
  )
})
test('dragonfish act independently, award energy to everyone and apply their own DEF down to two different targets', () => {
  const f = gate([1105, 1106, 1211, 1009])
  f.fire()
  f.fire()
  f.fire()
  const log = f.until(103)
  const view = combatView(f.st, f.ctx)
  const fishes = log.filter((e) => e.enemyMove?.id === 201201001)
  assert.equal(fishes.length, 2)
  for (const e of fishes) {
    assert.equal(e.incoming.length, 4)
    close(e.av, 10000 / view.foes[e.position].cfg.spd)
    const affected = e.incoming.filter((t) => t.effects?.some((s) => s.kind === 'defDown'))
    assert.equal(affected.length, 2)
    for (const h of e.incoming) {
      close(h.damage.raw, 1.5 * attackStrength(view.foes[e.position].cfg))
      assert.equal(h.regeneration.base, 5)
    }
  }
  const before = f.st.enemy.toughness
  f.fire('basic', 1, 1, 1e6)
  const burst = logToArray(f.st.log).find((e) => e.defeat?.burst)
  assert.equal(burst.defeat.burst.length, 2)
  assert.equal(burst.defeat.burst[0].kind, 'fish')
  assert.equal(f.st.enemy.toughness, before - 30)
  const b = buildResult(f.st, f.ctx)
  assert.ok(b.byTarget[0].selfLoss > 0)
  assert.equal(b.byTarget[1].defeats, 1)
})
test('Gatekeeper parses and reconciles as a finite fight with live summons through the report API', () => {
  const p = structuredClone(presets[0].profile)
  p.enemy = { ...makeEnemy('2013010'), defeatAll: true, maxHp: 1e7 }
  const r = run(p)
  assert.ok(r.timeline.some((e) => e.arrivals?.length))
  inspectReport(r, p)
})
