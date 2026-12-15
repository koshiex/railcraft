import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog, presets } from '../server/catalog.js'
import { configuration } from '../server/model.js'
import { withWave } from '../shared/hall.js'
import { close, setup } from '../test-support/battle.js'
import { advance, castSkill, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { randomState } from '../vendor/engine2/random.js'
import { targetAt } from '../vendor/engine2/targets.js'

// MoC 1037. The 25%-delay Rebel moves at 174.24 SPD, the Griffin at 190.08.
// These clock calculations use neither the simulator's haste nor the plans.
const rebel = 5013010,
  left = 501301001,
  right = 501301002,
  rehearse = 501301003,
  rock = 501301004,
  hype = 501301005
const beat = 10000 / 174.24
const castAt = 2.25 * beat
const wing = 10000 / 190.08
const advanced = castAt + (3 * wing - castAt) / 1.5
const find = (log, id) => log.find((e) => e.enemyMove?.id === id)
const moves = (log) => log.filter((e) => e.enemyMove?.attackId === rebel).map((e) => e.enemyMove.id)

function fight({ key = '12.1.1', aha, seed, off = false } = {}) {
  const stage = catalog.stages.find((s) => s.key === key)
  const enemy = configuration(withWave(presets[0].profile, stage, undefined, false, true)).enemy
  if (off) enemy.attacks = 'off'
  const ids = [1211, 1106, 1101, aha ? 1502 : 1303]
  const { st, ctx } = setup(ids, {
    enemy,
    stats: ids.map(() => ({ hp: 2e5, def: 1000, energyRegen: 0, effectRes: 0 })),
    options: { details: true },
  })
  if (seed != null) st.rng = randomState(seed, 0)
  if (aha) st.timers.find((t) => t.id === 'ahaMoment').nextAv = aha
  const until = (av, s = st) => {
    s.pending = null
    for (const u of s.units) u.nextAv = av
    advance(s, ctx)
    return logToArray(s.log)
  }
  const position = (id, s = st) => combatView(s, ctx).foes.findIndex((f) => f.cfg.attackId === id)
  const foe = (id, s = st) => targetAt(s, position(id, s))
  const attack = (id, mult = 1) => {
    const h = { target: 'single', position: position(id), dmgType: 'basic', scaling: 'atk', mult }
    const s = { ...ctx.members[0].skills.basic, hits: [h], toughness: {}, spCost: 0 }
    castSkill(st, ctx, 0, s, 'A', { noSP: true, noEnergy: true })
  }
  return { st, ctx, until, foe, position, attack }
}

test('12.1.1 Get Hyped advances the Griffin through the 150 AV boundary, then expires after that one turn', () => {
  const f = fight()
  const before = f.until(140)
  const info = find(before, hype)
  close(info.timestamp, castAt)
  assert.equal(info.hype?.kind, 'speed')
  assert.equal(info.hype.haste, 0.5)
  assert.equal(info.hype.turns, 1)
  assert.equal(info.incoming, undefined)
  close(f.foe(4033030).nextAv, advanced)
  close(f.foe(4033030).spdCur, 1.5 * 190.08)
  close(f.foe(rebel).nextAv, 3.25 * beat)
  // The Gryphon and two Archers each supply 10 before the energy cap.
  const energy = f.st.units.map((u) => u.energy)
  const log = f.until(150)
  const swoop = find(log, 403303004)
  close(swoop.timestamp, advanced)
  assert.deepEqual(
    swoop.incoming.map((h) => h.regeneration.base),
    [10, 10, 10, 10],
  )
  assert.deepEqual(
    f.st.units.map((u, i) => u.energy - energy[i]),
    energy.map((before, i) => Math.min(30, f.ctx.members[i].energyMax - before)),
  )
  close(f.foe(4033030).spdCur, 190.08)
  close(f.foe(4033030).nextAv, advanced + wing)
  assert.deepEqual(moves(log), [left, rehearse, rock, right, hype])
})

test('9.1.2 accelerated second pounce still pays 15 to the locked recipient', () => {
  const f = fight({ key: '9.1.2' })
  const log = f.until(150)
  const pounces = log.filter((e) => e.enemyMove?.id === 202302001)
  assert.equal(pounces.length, 2)
  close(pounces[1].timestamp, advanced)
  assert.equal(pounces[1].incoming[0].regeneration.base, 15)
  assert.equal(pounces[0].incoming[0].charId, pounces[1].incoming[0].charId)
  assert.equal(find(log, hype).hype.position, 1)
})

test('Aha Instant during rehearsal cancels Time to Rock, grants 10 future Punchline and applies a local two-turn vulnerability', () => {
  const f = fight({ aha: 40 })
  const log = f.until(41)
  const event = log.find((e) => e.action === 'AHA')
  assert.equal(event.hype?.kind, 'rehearsal')
  assert.equal(event.punchline, 0)
  assert.equal(event.hype.punchline, 10)
  assert.equal(f.st.shared.joke, 10)
  assert.equal(f.foe(rebel).charging, undefined)
  const vuln = () => f.foe(rebel).debuffs.find((b) => b.key === 'hype:vuln')
  assert.equal(vuln().value, 0.4)
  assert.equal(vuln().remaining, 2)
  assert.ok(vuln().local)
  assert.ok(!f.foe(4033030).debuffs.some((b) => b.key === 'hype:vuln'))
  const log2 = f.until(75)
  assert.deepEqual(moves(log2), [left, rehearse, right, hype])
  assert.equal(vuln().remaining, 1)
  assert.equal(find(log2, hype).hype.kind, 'elation')
  assert.equal(f.st.shared.joke, 20)
  f.until(135)
  assert.equal(vuln(), undefined)
})

test('Instant outside rehearsal affects only Get Hyped, including active escorts and no extra hero damage or energy', () => {
  const f = fight({ aha: 100 })
  const log = f.until(131)
  assert.deepEqual(moves(log), [left, rehearse, rock, right, hype])
  const move = find(log, hype)
  assert.equal(move.hype?.kind, 'elation')
  assert.equal(move.incoming, undefined)
  assert.equal(move.hype.punchline, 10)
  assert.equal(f.st.shared.joke, 10)
  assert.equal(f.foe(rebel).hypeElation, undefined)
  assert.equal(f.foe(4033030).hypeHaste, undefined)
  close(f.foe(4033030).nextAv, 3 * wing)
  assert.deepEqual(
    move.hype.impacts.map((i) => i.position),
    [1, 2, 3],
  )
  const hit = move.hype.impacts[0]
  // 10% caster Max HP, equal-level DEF, 20% Imaginary RES, no Imaginary weakness.
  // Yao Guang already applied 16% vulnerability with her Elation Skill.
  assert.equal(f.st.enemy.debuffs.find((b) => b.key === 'yao:woe')?.value, 0.16)
  close(hit.damage, 4462237 * 0.1 * 0.5 * 0.8 * 1.16)
  close(hit.paid, hit.damage)
  assert.equal(hit.bar, 0)
})

test('Revelry skips one allied turn, rolls the Rebel sweep and does not advance the Rebel clock', () => {
  const f = fight({ aha: 100 })
  const log = f.until(166)
  const skip = log.find((e) => e.hype?.kind === 'enjoy')
  const counter = log.find((e) => e.hype?.kind === 'sweep')
  close(skip?.timestamp, 3 * wing)
  assert.equal(find(log, 403303004), undefined)
  assert.equal(counter?.timestamp, skip.timestamp)
  assert.ok([left, right].includes(counter.enemyMove.id))
  assert.ok(counter.enemyMove.reaction)
  assert.deepEqual(
    counter.incoming.map((h) => h.regeneration.base),
    [10, 10, 10],
  )
  close(f.foe(rebel).nextAv, 3.25 * beat)
  assert.equal(f.foe(4033030).hypeEnjoy, undefined)
  assert.ok(find(f.until(212), 403303004))
})

test('breaking an ordinary rehearsal gives no Punchline or vulnerability, then AIFlag 2 leads to the right sweep', () => {
  const f = fight({ aha: 300 })
  f.until(20)
  const h = { target: 'single', position: 0, dmgType: 'basic', scaling: 'atk', mult: 0.1 }
  const s = { ...f.ctx.members[2].skills.basic, hits: [h], toughness: { main: 500 }, spCost: 0 }
  castSkill(f.st, f.ctx, 2, s, 'A', { noSP: true, noEnergy: true })
  assert.ok(f.foe(rebel).broken)
  assert.equal(f.foe(rebel).attackTurn, 2)
  assert.equal(f.st.shared.joke, 0)
  assert.ok(!f.foe(rebel).debuffs.some((b) => b.key === 'hype:vuln'))
  const log = f.until(110)
  assert.deepEqual(moves(log), [left, rehearse, right, hype])
  assert.equal(find(log, hype).hype.kind, 'speed')
})

test('off suppresses hostile effects and ordinary no-Instant rehearsals never award Punchline', () => {
  const f = fight({ off: true, aha: 40 })
  const log = f.until(152)
  assert.equal(
    log.some((e) => e.hype),
    false,
  )
  assert.equal(f.st.shared.joke, 0)
})

test('seeded Revelry checks and the random side of a sweep are reproducible after branching', () => {
  const seen = new Set()
  for (let seed = 1; seed <= 28; seed++) {
    const f = fight({ aha: 100, seed })
    f.until(119)
    const copy = cloneState(f.st)
    const events = (log) => log.filter((e) => e.hype).map((e) => [e.hype, e.checks])
    const log = f.until(165)
    assert.deepEqual(events(log), events(f.until(165, copy)))
    const info = find(log, hype)
    assert.ok(info.checks.some((c) => c.kind.includes('Наслаждение')))
    seen.add(log.find((e) => e.hype?.kind === 'sweep')?.hype.side ?? 'none')
  }
  assert.deepEqual([...seen].sort(), ['left', 'none', 'right'])
})

test('an Archer cleanses Revelry on its first aborted reaction and only fires once control has gone', () => {
  const f = fight({ aha: 100 })
  const count = (log) => log.filter((e) => e.enemyMove?.id === 403205001).length
  const before = count(f.until(133))
  // Isolate the first Revelry. A second Yao Guang action breaks both Archers.
  f.st.timers.find((t) => t.id === 'ahaMoment').nextAv = 400
  const archer = f.foe(403205002)
  assert.ok(archer.hypeEnjoy)
  f.attack(4033030)
  assert.equal(count(f.until(134)), before)
  assert.ok(archer.hypeEnjoy)
  assert.equal(count(f.until(165)), before) // The stunned Gryphon itself did not attack.
  assert.equal(count(f.until(215)), before + 1)
  assert.equal(archer.hypeEnjoy, undefined)
  assert.equal(count(f.until(270)), before + 3)
})

test('a dead Rebel cannot sweep when a surviving stunned Griffin loses its turn', () => {
  const f = fight({ aha: 100 })
  f.until(132)
  f.attack(rebel, 1e5)
  const log = f.until(160)
  assert.equal(f.position(rebel), -1)
  assert.ok(log.some((e) => e.hype?.kind === 'enjoy'))
  assert.ok(!log.some((e) => e.hype?.kind === 'sweep'))
  assert.equal(find(log, 403303004), undefined)
})
