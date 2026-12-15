import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalog, makeMember, presets } from '../server/catalog.js'
import { opponentProfile } from '../shared/opponent-profile.js'
import { changeEnemy } from '../shared/formation.js'
import { configuration, run } from '../server/model.js'
import { withWave, withNode } from '../shared/hall.js'
import { reportFoes } from '../shared/legion.js'
import { advance, logToArray, castSkill, cloneState } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { targetAt } from '../vendor/engine2/targets.js'
import { setup, close } from '../test-support/battle.js'
import { inspectReport } from '../tools/inspect-report.mjs'

function fight(key, focus, ids = [1105, 1211, 1106, 1402], adjust = {}) {
  const stage = catalog.stages.find((s) => s.key === key)
  const cfg = configuration(withWave(presets[0].profile, stage, focus, false, true))
  const f = setup(ids, {
    cycles: 8,
    enemy: { ...cfg.enemy, ...adjust },
    options: { details: true },
    stats: ids.map(() => ({ spd: 10, hp: 90000, def: 1100, energyRegen: 0, effectRes: 0 })),
  })
  function until(av, st = f.st) {
    st.pending = null
    for (const u of st.units) u.nextAv = av
    advance(st, f.ctx)
    return logToArray(st.log)
  }
  return { ...f, until }
}
const opening = (e) => e.arrivals?.length
const skill = (id) => (e) => e.enemyMove?.id === id
function strike(f, position, mult = 1, count = 1) {
  const h = { dmgType: 'basic', element: 'Quantum', scaling: 'atk', target: 'single', position, mult }
  const basic = { ...f.ctx.members[0].skills.basic, hits: Array(count).fill(h), toughness: {}, spCost: 0 }
  castSkill(f.st, f.ctx, 0, basic, 'A', { noSP: true, noEnergy: true })
}
test('The first Eagle attacks. Its allies can then give a different creature an immediate extra turn', () => {
  const f = fight('6.2.2', 1)
  const a = f.until(106)
  const mark = a.find(skill(402201002))
  assert.ok(mark)
  assert.equal(mark.incoming, undefined)
  assert.ok(mark.enemyMove.helping != null)
  const spare = cloneState(f.st)
  const events = f.until(200)
  const extra = events.find((e) => e.enemyMove?.stormride)
  assert.ok(extra)
  const same = events.filter((e) => e.position === extra.position && e.av === extra.av && !e.extraAction)
  assert.equal(same.length, 2)
  assert.deepEqual(f.until(200, spare), events)
})
test('Fifth direct action advances the Mistress. After the dance begins it takes four. Extra hits are not extra actions', () => {
  const f = fight('2.1.1')
  f.until(12)
  for (let j = 0; j < 4; j++) strike(f, 0, 0.1, 3)
  close(f.st.enemy.nextAv, 10000 / 158.4)
  strike(f, 0)
  close(f.st.enemy.nextAv, 12)
  const opening = f.until(80)
  assert.equal(opening.find(skill(405301001)).av, 12)
  assert.ok(opening.some(skill(405301004)))
  for (let j = 0; j < 3; j++) strike(f, 0)
  assert.ok(f.st.enemy.nextAv > 80)
  strike(f, 0)
  close(f.st.enemy.nextAv, 80)
})
test('Each Soda Hound gains 0.3 ATK per attack received up to four times, independently of the other Hound', () => {
  const f = fight('1.2.2', 1)
  f.until(70)
  const a = combatView(f.st, f.ctx)
  const pos = a.foes.findIndex((y) => y.cfg.attackId === 3002030)
  for (let i = 0; i < 5; i++) strike(f, pos, 0.1, 4)
  const attacks = f.until(135).filter(skill(300203001))
  assert.equal(attacks[0].enemyMove.scale, 3.7)
  assert.equal(attacks[1].enemyMove.scale, 2.5)
  assert.equal(attacks[0].incoming[0].regeneration.base, 10)
})
test('An attendant dying to a hero hits only the enemy side. No new energy attack is manufactured', () => {
  const f = fight('2.1.1')
  const a = f.until(130)
  const before = a.filter((x) => x.incoming).length
  const hp = f.st.enemy.selfLoss ?? 0
  strike(f, 1, 1000)
  const b = logToArray(f.st.log)
  const kill = b.find((e) => e.defeat?.minion)
  assert.equal(kill.defeat.burst?.length, 4)
  assert.ok(kill.defeat.burst.every((t) => t.kind === 'foam' && t.paid > 0))
  assert.ok(f.st.enemy.selfLoss > hp)
  assert.equal(b.filter((e) => e.incoming).length, before)
})

test('Lady of the Waves summons two foam attendants at 1/4 action distance. Each awards 10 to every ally', () => {
  const f = fight('2.1.1')
  const first = f.until(150)
  const summoned = first.find(opening)
  assert.ok(summoned)
  close(summoned.av, (2 * 10000) / 158.4)
  assert.deepEqual(
    summoned.arrivals.map((a) => [a.hp, a.bar]),
    [
      [28710, 40],
      [28710, 40],
    ],
  )
  const hits = first.filter(skill(405201001))
  assert.equal(hits.length, 2)
  for (const hit of hits) {
    close(hit.av, (2.25 * 10000) / 158.4)
    assert.equal(hit.incoming.length, 4)
    for (const h of hit.incoming) {
      assert.equal(h.regeneration.base, 10)
      close(h.damage.raw, 435.804984 * 1.8)
    }
  }
  const view = combatView(f.st, f.ctx)
  assert.equal(view.enemyCount, 5)
  assert.deepEqual(
    view.foes.map((row) => row.cfg.attackId),
    [4053010, 4052010, 4052010, 1022010, 1022010],
  )
})
test('Noontide Gryphon can add only three eagles with another boss present. First peck is 5 energy', () => {
  for (const focus of [0, 1]) {
    const f = fight('6.2.2', focus)
    const events = f.until(90)
    const group = events.find(opening)
    assert.ok(group)
    assert.equal(group.arrivals.length, 3)
    assert.ok(group.arrivals.every((a) => a.hp === 52238 && a.bar === 30))
    const e = events.find(skill(402201001))
    // Stage 30127062 opens at half action distance for 402301001.
    close(group.av, 5000 / 144)
    close(e.av, 5000 / 144 + 5000 / 120)
    close(e.incoming[0].damage.raw, 552.320784 * 2)
    assert.equal(e.incoming[0].regeneration.base, 5)
    const next = combatView(f.st, f.ctx)
    assert.equal(next.enemyCount, 5)
    const birds = next.foes
      .flatMap(({ cfg }, p) => (cfg.attackId === 402201001 ? [targetAt(f.st, p).nextAv] : []))
      .sort((a, b) => a - b)
    close(birds[0], 5000 / 144 + 8000 / 120)
    close(birds[1], 5000 / 144 + 11000 / 120)
  }
})
test('Lieutenant can reinforce a mixed group. The two original Silvermane Soldiers and two reinforcements have distinct identities', () => {
  const f = fight('1.1.1')
  const events = f.until(275)
  assert.deepEqual(
    events.find(opening)?.arrivals.map((a) => a.position),
    [3, 4],
  )
  const ammo = events.filter(skill(100204001))
  assert.deepEqual([...new Set(ammo.map((e) => e.position))].sort(), [1, 2, 3, 4])
  assert.ok(ammo.every((a) => a.incoming[0].regeneration.base === 10))
  assert.equal(events.filter(opening).length, 1)
})
test('Gorilla calls two Soda Hounds with different opening delays', () => {
  const f = fight('1.2.2', 1)
  const events = f.until(135)
  assert.equal(events.find(opening)?.arrivals.length, 2)
  const dogs = events.filter(skill(300203001))
  assert.equal(dogs.length, 2)
  for (const [i, e] of dogs.entries()) {
    close(e.av, 10000 / 158.4 + [2500, 7500][i] / 110)
    assert.equal(e.incoming[0].regeneration.base, 10)
    close(e.incoming[0].damage.raw, e.enemyMove.strength * 2.5)
  }
})
test("A shield reflects the Gorilla's drink without cancelling hit energy. Each bounce tests the remaining shield", () => {
  const f = fight('1.2.2', 1, [1105])
  f.st.units[0].buffs.push({ stat: 'shield', key: 'high', value: 1000000, stacks: 1 })
  const events = f.until(196)
  const first = events.find(skill(300302001)),
    four = events.find(skill(300302002))
  assert.equal(first.environment?.kind, 'reflection')
  assert.ok(first.environment.paid > 0)
  assert.equal(first.environment.count, 1)
  assert.equal(first.incoming[0].damage.taken, 0)
  assert.equal(first.incoming[0].regeneration.base, 10)
  assert.equal(four.environment.count, 4)
  assert.equal(four.incoming[0].regeneration.base, 40)
  assert.ok(f.st.enemy.selfLoss > first.environment.paid * 4)
  const thin = fight('1.2.2', 1, [1105])
  // Keep the other elite's control out of this isolated shield check.
  thin.st.enemy.sides[0].nextAv = 800
  thin.until(179)
  assert.equal(thin.st.av, 179)
  thin.st.units[0].buffs.push({ stat: 'shield', key: 'tiny', value: 1, stacks: 1 })
  const final = thin.until(196).find(skill(300302002))
  assert.equal(final.environment.count, 1)
  assert.equal(final.incoming[0].damage.absorbed, 1)
})
test('When a Soda Hound dies it boosts the speed of neighbours and bleeds them without hit or kill credit', () => {
  const f = fight('1.2.2', 1)
  f.until(70)
  const position = combatView(f.st, f.ctx).foes.findIndex((g) => g.cfg.attackId === 3002030)
  strike(f, position, 1)
  strike(f, position, 500)
  const events = f.until(159)
  const blast = events.find((e) => e.defeat?.burst)?.defeat.burst
  assert.ok(blast?.some((a) => a.kind === 'hound' && a.position === 0 && a.speed === 0.3))
  const tick = events.find((e) => e.environment?.kind === 'soda')
  assert.equal(tick.charId, null)
  assert.equal(tick.incoming, undefined)
  assert.ok(tick.environment.paid > 0)
  const next = events.filter(skill(300302001)).at(-1)
  close(next.av, 70 + (20000 / 158.4 - 70) / 1.3)
})
test('Soda Hound bleeding debits exactly its damage even on a large custom HP pool', () => {
  const p = structuredClone(presets[1].profile)
  p.options.beamWidth = 1
  p.battle.cycles = 6
  p.battle.startEnergyPct = 0
  p.team = ['1413', '1407'].map(makeMember)
  const boss = opponentProfile({ attackId: 3003020, level: 120 })
  p.enemy = { ...changeEnemy(p.enemy, 0, boss), defeatAll: true, maxHp: 20_000_000 }
  const r = run(p)
  const ticks = r.timeline.filter((e) => e.environment?.kind === 'soda' && e.environment.position === 0)
  assert.ok(ticks.length)
  for (const { environment: hit } of ticks) {
    assert.equal(hit.damage, 1_400_000)
    assert.equal(hit.paid, hit.damage)
  }
  inspectReport(r, p)
})
test('Four more kinds of escorts are optional and have no impact on stage HP at either focus', () => {
  for (const node of ['1.1', '1.2', '2.1', '5.2', '6.2', '11.2']) {
    const p = withNode(structuredClone(presets[1].profile), catalog.stages, node)
    p.options.beamWidth = 1
    p.battle.cycles = 4
    const all = reportFoes(p)
    assert.ok(
      all.some((f) => f.escortOf != null && [1002040, 3002030, 4052010, 402201001].includes(f.attackId)),
    )
    const r = run(p)
    inspectReport(r, p)
    assert.equal(r.reinforcements.goal, p.enemy.count + p.enemy.nextWave.foes.length)
    p.enemy.attacks = 'off'
    assert.ok(!reportFoes(p).some((f) => f.escortOf != null))
  }
})
