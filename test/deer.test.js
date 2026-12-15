import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, logToArray, castSkill, ultReady, actionCandidates } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { attackStrength } from '../shared/attacks.js'
import { presets } from '../server/catalog.js'
import { run } from '../server/model.js'
import { inspectReport } from '../tools/inspect-report.mjs'

function deer(ids = [1105], cycles = 11) {
  const f = setup(ids, {
    cycles,
    sp: 1,
    options: { details: true },
    stats: ids.map(() => ({ hp: 120000, def: 1200, spd: 5, effectRes: 0, energyRegen: 0 })),
    enemy: {
      count: 1,
      mode: 'normal',
      name: 'Олень',
      maxHp: 1e7,
      spd: 100,
      toughness: 10000,
      level: 80,
      attacks: 'auto',
      attackId: 2024010,
      defeatAll: true,
    },
  })
  const until = (av) => {
    for (const u of f.st.units) u.nextAv = av
    f.st.pending = null
    advance(f.st, f.ctx)
    return logToArray(f.st.log)
  }
  return { ...f, until }
}
test('Deer admits one twig of each kind at a time, replaces a summon at cap and benefits from Leaf buff for two turns', () => {
  const f = deer()
  const events = f.until(851)
  const moves = events.filter((e) => e.enemyMove)
  const boss = moves.filter((e) => e.enemyMove.attackId === 2024010)
  assert.deepEqual(
    boss.map((e) => e.enemyMove.id % 100),
    [1, 5, 2, 5, 5, 6, 1, 5, 2, 5, 5, 6, 6, 5, 6, 5],
  )
  const gust = moves.filter((e) => e.enemyMove.attackId === 2022070)
  const leaf = moves.filter((e) => e.enemyMove.attackId === 2022080)
  assert.deepEqual(
    leaf.slice(0, 2).map((e) => e.enemyMove.id),
    [202208002, 202208001],
  )
  assert.equal(leaf[0].av, 200)
  assert.ok(gust[0].av > 100 && gust[0].av < 200)
  assert.equal(gust[0].incoming[0].regeneration.base, 15)
  assert.equal(gust[0].incoming[0].effects[0].kind, 'outrage')
  assert.equal(f.st.field.slots.length, 5)
  const strikes = boss.filter((e) => e.incoming)
  const boosted = strikes.find((e) => e.av > leaf[1].av)
  close(boosted.enemyMove.strength, attackStrength(f.ctx.foes[0].cfg) * 1.2)
  assert.ok(leaf.some((e) => e.enemyMove.id === 202208003))
})
test('Outrage blocks the Ultimate but forces a Basic with regular SP and energy instead of a skipped turn', () => {
  const f = deer()
  f.until(181)
  const u = f.st.units[0],
    c = f.st.custom['1105']
  assert.equal(c.threats.outrage.left, 2)
  u.energy = 0
  const before = f.st.sp
  assert.deepEqual(
    f.st.pending.options.map((o) => o.action.code),
    ['A'],
  )
  const action = f.act()
  assert.equal(action.action, 'A')
  assert.ok(action.outrage)
  assert.equal(f.st.sp, before + 1)
  close(u.energy, 20)
  u.energy = f.ctx.members[0].maxEnergy ?? 140
  assert.equal(ultReady(f.st, f.ctx, 0), false)
  assert.equal(c.threats.outrage.left, 1)
  f.st.enemy.nextAv = 500
  for (const en of f.st.enemy.sides) en.nextAv = 500
  f.until(191)
  f.act()
  assert.equal(c.threats.outrage, undefined)
  assert.ok(actionCandidates(f.st, f.ctx, 0).some((a) => a.slot === 'skill'))
})
test('A stance counters the actual attacker once per turn without advancing the normal action', () => {
  const f = deer([1105, 1106])
  f.until(212)
  const ctx = combatView(f.st, f.ctx)
  const p = ctx.foes.findIndex((x) => x.cfg.attackId === 2022080)
  assert.ok(p > 0)
  const next = f.st.enemy.sides[p - 1].nextAv
  const basic = ctx.members[1].skills.basic
  const attack = () =>
    castSkill(
      f.st,
      ctx,
      1,
      { ...basic, hits: basic.hits.map((h) => ({ ...h, target: 'single', position: p })) },
      'A',
    )
  attack()
  attack()
  const events = f.until(215)
  const retaliation = events.filter((e) => e.enemyMove?.reaction && e.enemyMove.id === 202208003)
  assert.equal(retaliation.length, 1)
  assert.equal(retaliation[0].incoming[0].charId, '1106')
  assert.equal(f.st.enemy.sides[p - 1].nextAv, next)
})
test('A finite Deer encounter accounts for the enemies, all hits and energy with the public model', () => {
  const p = structuredClone(presets[1].profile)
  Object.assign(p.enemy, { attackId: 2024010, defeatAll: true, maxHp: 9000000, spd: 130, name: 'Олень' })
  p.options.beamWidth = 2
  p.battle.cycles = 5
  const r = run(p)
  inspectReport(r, p)
  assert.ok(r.timeline.some((e) => e.enemyMove?.attackId === 2022070))
  assert.ok(r.timeline.some((e) => e.enemyMove?.attackId === 2022080))
})
