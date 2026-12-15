import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { catalog, presets } from '../server/catalog.js'
import { configuration } from '../server/model.js'
import { withNode, withWave } from '../shared/hall.js'
import { advance, castSkill, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { targetAt } from '../vendor/engine2/targets.js'
import { hpLost } from '../vendor/engine2/enemy-health.js'

// MoC 1037. A normal incubation lasts 150% of the mother's base interval,
// regardless of the interval of her children or the timing of their birth.
// https://honkai-star-rail.fandom.com/wiki/Cyclonic_Swarm_Mother
// https://honkai-star-rail.fandom.com/wiki/Mirage_Fizzle_Kid
const mother = 4053020,
  child = 4052020
const single = 405302001,
  blast = 405302002,
  incubate = 405302003,
  rain = 405302004,
  hatch = 405302005
const follow = 405202001,
  rush = 405202002
const period = 10000 / 181.5
const due = 3.5 * period
const baby = 10000 / 132
const brood = (log) => log.filter((e) => e.enemyMove?.attackId === mother)
const children = (log) => log.filter((e) => e.enemyMove?.attackId === child)
function fight(key = '3.1.1', focus) {
  const stage = catalog.stages.find((s) => s.key === key)
  const profile = stage
    ? withWave(presets[0].profile, stage, focus, false, true)
    : withNode(presets[0].profile, catalog.stages, key, { nextFocus: focus, echo: false })
  const enemy = configuration(profile).enemy
  const ids = [1106, 1211, 1105, 1402]
  const { st, ctx } = setup(ids, {
    enemy,
    stats: ids.map(() => ({ hp: 60000, def: 1200, energyRegen: 0 })),
    options: { details: true },
  })
  const view = () => combatView(st, ctx)
  const positions = (id) => view().foes.flatMap((f, p) => (f.cfg.attackId === id ? [p] : []))
  const until = (at, state = st) => {
    state.pending = null
    for (const u of state.units) u.nextAv = at
    advance(state, ctx)
    return logToArray(state.log)
  }
  function strike(p, mult = 1, main = 0, actor = 0, repeat = 1) {
    const hit = { dmgType: 'basic', scaling: 'atk', mult, target: p == null ? 'aoe' : 'single', position: p }
    const skill = {
      ...ctx.members[actor].skills.basic,
      hits: Array(repeat).fill(hit),
      toughness: p == null ? { aoe: main } : { main, focus: p },
      spCost: 0,
    }
    castSkill(st, ctx, actor, skill, 'A', { noSP: true, noEnergy: true })
    return logToArray(st.log).findLast((e) => e.charId === String(ids[actor]))
  }
  return { ctx, st, view, positions, strike, until }
}

test('3.1.1 incubation fits two full-HP kids before the first single rain action', () => {
  const f = fight()
  const before = f.until(due - 0.01)
  assert.deepEqual(
    brood(before).map((e) => e.enemyMove.id),
    [single, blast, single, incubate],
  )
  close(brood(before).at(-1).brood.at, due)
  assert.equal(f.positions(child).length, 0)
  const branch = cloneState(f.st)
  const log = f.until(due + 0.01)
  assert.deepEqual(f.until(due + 0.01, branch), log)
  const [born, storm] = brood(log).slice(-2)
  assert.equal(born.enemyMove.id, hatch)
  assert.equal(born.brood.count, 2)
  assert.equal(born.brood.eggs, 0)
  assert.equal(storm.enemyMove.id, rain)
  assert.equal(storm.av, born.av)
  assert.equal(storm.enemyMove.scale, 4.2)
  assert.equal(storm.enemyMove.hits, 5)
  assert.equal(storm.incoming.length, 4)
  for (const row of storm.incoming) assert.equal(row.regeneration.base, 10)
  assert.deepEqual(f.positions(child), [1, 2])
  close(hpLost(f.st.enemy), 0)
  for (const p of f.positions(child)) {
    const en = targetAt(f.st, p)
    close(en.nextAv, due + baby)
    assert.equal(f.view().foes[p].cfg.maxHp, 35531)
    assert.equal(en.toughness, 120)
    assert.equal(hpLost(en), 0)
    assert.ok(en.broodBarrier)
  }
})
test('each natural barrier blocks one complete multi-hit attack on its own target including Toughness', () => {
  const f = fight()
  f.until(195)
  const a = targetAt(f.st, 1),
    b = targetAt(f.st, 2)
  const first = f.strike(1, 1, 30, 1, 3)
  assert.equal(first.damage, 0)
  assert.equal(a.toughness, 120)
  assert.deepEqual(first.barriers, [f.st.field.slots[1]])
  assert.ok(!a.broodBarrier && b.broodBarrier)
  const second = f.strike(null, 1, 30, 1)
  assert.ok(second.damage > 0)
  assert.ok(a.damage > 0)
  assert.equal(a.toughness, 90)
  assert.equal(b.damage, 0)
  assert.equal(b.toughness, 120)
  assert.ok(!b.broodBarrier)
  assert.equal(b.dance, 1)
  assert.equal(a.dance, 2)
  const sum = [0, 1, 2, 3, 4].reduce((n, p) => n + targetAt(f.st, p).damage, 0)
  close(sum, second.damage)
  assert.equal(f.st.enemy.toughness, 480)
})
test('a fourth direct attack brings two weak children to the edges, charges 5% once and delays incubation', () => {
  const f = fight()
  const control = f.strike(0).damage
  f.until(115)
  const cost = 163989 * 0.05
  for (let i = 0; i < 3; i++) close(f.strike(0).damage, control * 0.7)
  const move = brood(f.until(116)).at(-1)
  assert.equal(move.enemyMove.id, hatch)
  assert.equal(move.brood.early, true)
  assert.equal(move.brood.count, 2)
  assert.equal(move.brood.eggs, 2)
  close(move.brood.paid, cost)
  close(f.st.enemy.selfLoss, cost)
  close(f.st.enemy.nextAv, due + 0.1 * period)
  assert.deepEqual(f.positions(child), [3, 4])
  for (const p of f.positions(child)) {
    const en = targetAt(f.st, p)
    close(en.nextAv, 115 + 0.25 * baby)
    close(hpLost(en), 35531 * 0.5)
    assert.ok(!en.broodBarrier)
    assert.equal(en.debuffs.find((b) => b.stat === 'defShred').value, 0.3)
  }
  assert.equal(brood(f.until(194)).at(-1).av, 115)
  const [natural, storm] = brood(f.until(200)).slice(-2)
  assert.equal(natural.brood.count, 0)
  assert.equal(storm.enemyMove.id, rain)
  close(storm.av, due + 0.1 * period)
  close(f.st.enemy.selfLoss, cost)
})
test('breaking during incubation hatches all remaining eggs immediately and clears break at the independent timer', () => {
  const f = fight()
  // Each flanking Mara-Struck soldier must be finished twice.
  for (let i = 0; i < 4; i++) f.strike(1, 1e5)
  assert.equal(logToArray(f.st.log).filter((e) => e.rebirth).length, 2)
  assert.equal(f.view().enemyCount, 1)
  f.until(115)
  f.strike(0, 1, 480)
  const log = f.until(116)
  const born = brood(log).at(-1)
  assert.equal(born.brood.broken, true)
  assert.equal(born.brood.count, 4)
  assert.equal(born.brood.eggs, 0)
  close(born.av, 115)
  assert.equal(f.st.enemy.broken, true)
  assert.deepEqual(f.positions(child), [1, 2, 3, 4])
  f.st.enemy.nextAv = 300
  f.st.enemy.spdCur = 181.5 * 0.9
  f.st.enemy.debuffs.push({ key: 'welt:prison', stat: 'slow', value: 0.1, stacks: 1 })
  const end = brood(f.until(200))
  assert.equal(end.filter((e) => e.brood?.broken).length, 1)
  assert.equal(end.at(-1).enemyMove.id, rain)
  close(end.at(-1).av, due + 0.1 * period)
  assert.equal(f.st.enemy.broken, false)
  close(f.st.enemy.spdCur, 181.5)
  assert.equal(f.st.enemy.toughness, 480)
})
test('one commander stops acting, directs a 2×200% attack for 10 energy and releases on loss of its only ally', () => {
  const f = fight()
  const log = f.until(270)
  const [leader, other] = children(log)
  assert.equal(leader.enemyMove.id, rush)
  assert.equal(other.enemyMove.id, follow)
  assert.equal(other.enemyMove.scale, 4)
  assert.equal(other.enemyMove.hits, 2)
  assert.equal(other.incoming[0].charId, leader.enemyMove.aim)
  assert.equal(other.incoming[0].regeneration.base, 10)
  const en = targetAt(f.st, f.st.field.slots.indexOf(leader.position))
  assert.ok(en.nextAv > 1e8)
  const otherPos = f.st.field.slots.indexOf(other.position)
  f.strike(otherPos)
  f.strike(otherPos, 1e5)
  assert.ok(!targetAt(f.st, f.positions(child)[0]).broodLeader)
  const solo = children(f.until(353)).at(-1)
  assert.equal(solo.enemyMove.scale, 2)
  assert.equal(solo.enemyMove.id, follow)
})
test('the last child unlocks the mother and restores the two-action opener, dismissals grant no child defeats', () => {
  const f = fight()
  f.until(195)
  f.strike(0, 1, 30)
  assert.equal(f.st.enemy.toughness, 480)
  f.strike(null)
  for (let i = 0; i < 2; i++) f.strike(f.positions(child)[0], 1e5)
  const dead = logToArray(f.st.log).filter((e) => e.defeat)
  assert.equal(dead.length, 2)
  assert.ok(dead.every((e) => e.defeat.burst.some((b) => b.kind === 'brood')))
  f.strike(0, 1, 30)
  assert.equal(f.st.enemy.toughness, 450)
  assert.deepEqual(
    brood(f.until(250))
      .slice(-2)
      .map((e) => e.enemyMove.id),
    [single, blast],
  )
  const g = fight()
  g.until(195)
  g.strike(0, 1e5)
  assert.equal(g.positions(child).length, 0)
  assert.equal(logToArray(g.st.log).filter((e) => e.defeat).length, 1)
})
test('7.2.1 uses the level-82 speeds and leaves the two original foes alive', () => {
  const f = fight('7.2.1')
  const log = f.until(179)
  const born = brood(log).find((e) => e.enemyMove.id === hatch)
  close(born.av, (3.5 * 10000) / 198)
  assert.equal(born.brood.count, 2)
  assert.equal(f.view().enemyCount, 5)
  for (const p of f.positions(child)) {
    const cfg = f.view().foes[p].cfg
    assert.equal(cfg.maxHp, 63074)
    close(targetAt(f.st, p).nextAv, (3.5 * 10000) / 198 + 10000 / 144)
    assert.equal(cfg.escortOf, f.st.field.slots[f.positions(mother)[0]])
  }
})
test('the mother alone gets 30% attack mitigation on the equal-resistance 7.2.1 trio', () => {
  const f = fight('7.2.1')
  f.until(106)
  const h = f.strike(null, 1, 0, 1).hits[0]
  const per = ((1000 * 100) / (100 + 102)) * 0.9
  close(h.dmg, per * 2.7)
  close(h.factors.final, 0.9)
  close(h.dmg * h.portions[0], per * 0.7)
  close(h.dmg * h.portions[1], per)
  close(h.dmg * h.portions[2], per)
})
test('7.2.2 cannot overwrite the three reinforcements of the other elite', () => {
  const f = fight('7.2.2')
  const log = f.until(180)
  const opening = brood(log).slice(4, 7)
  assert.deepEqual(
    opening.map((e) => e.enemyMove.id),
    [hatch, single, blast],
  )
  assert.equal(opening[0].brood.count, 0)
  assert.equal(f.positions(child).length, 0)
  assert.equal(f.positions(8032040).length, 3)
})
test('a side mother releases two early, then only one healthy infant can fit among the survivors', () => {
  const f = fight('3.1.2', 1)
  f.until(115)
  for (let i = 0; i < 4; i++) f.strike(1, 0.1)
  const log = f.until(201)
  const events = brood(log).filter((e) => e.enemyMove.id === hatch)
  assert.deepEqual(
    events.map((e) => [e.brood.count, e.brood.eggs]),
    [
      [2, 2],
      [1, 0],
    ],
  )
  const [owner] = f.positions(mother)
  assert.equal(owner, 1)
  assert.equal(f.st.field.slots[0], 0)
  const infants = f.positions(child)
  assert.equal(infants.length, 3)
  assert.equal(infants.filter((p) => targetAt(f.st, p).broodBarrier).length, 1)
  assert.ok(infants.every((p) => f.view().foes[p].cfg.escortOf === 1))
  f.strike(owner, 1, 30)
  assert.equal(targetAt(f.st, owner).toughness, 480)
})
test('ordinary DoT skips the infant barrier. Breaking a commander removes the mark and enforces a cooldown', () => {
  const f = fight()
  f.until(200)
  f.st.enemy.dots.push({
    name: 'Burn',
    owner: 0,
    remaining: 1,
    position: 1,
    hit: { dmgType: 'dot', element: 'Fire', scaling: 'atk', mult: 0.1, position: 1, target: 'single' },
  })
  const log = f.until(270)
  const captain = targetAt(f.st, 1)
  assert.ok(captain.broodLeader)
  assert.ok(captain.broodBarrier)
  const tick = log.find((e) => e.hits.some((h) => h.type === 'dot'))
  close(captain.damage, tick.damage)
  assert.ok(tick.damage > 0)
  f.strike(1, 0.1, 120, 1)
  assert.equal(captain.broken, false)
  f.strike(1, 0.1, 120, 1)
  assert.equal(captain.broken, true)
  const next = children(f.until(350))
  assert.ok(!captain.broodLeader)
  assert.equal(next.filter((e) => e.enemyMove.id === rush).length, 1)
  assert.equal(next.at(-1).enemyMove.scale, 2)
  close(captain.nextAv, 270 + 1.25 * baby)
})
test('killing an incubating mother cancels her timer. The next wave uses separate eggs and stable slots', () => {
  const f = fight('3.1', 1)
  f.until(115)
  f.strike(null, 1e5)
  assert.equal(f.positions(2022010).length, 2)
  f.strike(null, 1e5) // Finish the revived soldiers at the same timestamp.
  f.until(215) // Wave change resets the party turn clocks.
  const log = f.until(410)
  const hatches = brood(log).filter((e) => e.enemyMove.id === hatch)
  assert.equal(hatches.length, 1)
  assert.equal(hatches[0].wave, 2)
  assert.equal(hatches[0].brood.count, 3)
  close(hatches[0].av, 115 + due)
  const owner = f.st.field.slots[f.positions(mother)[0]]
  assert.ok(owner >= 3)
  assert.equal(f.positions(child).length, 3)
  for (const p of f.positions(child)) assert.equal(f.view().foes[p].cfg.escortOf, owner)
})
