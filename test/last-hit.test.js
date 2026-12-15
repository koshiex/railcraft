import test from 'node:test'
import assert from 'node:assert/strict'
import { close, setup } from '../test-support/battle.js'
import { advance, logToArray } from '../vendor/engine2/sim.js'
import { catalog, presets, makeMember } from '../server/catalog.js'
import { run, rank } from '../server/model.js'
import { attempt, trials } from '../server/trials.js'
import { withNode } from '../shared/hall.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { validateProfile } from '../shared/schema.js'

function lethal(ids, gear = [], opts = {}) {
  const f = setup(ids, {
    gear,
    cycles: 5,
    options: { details: true, ...opts },
    stats: ids.map(() => ({ hp: 5000, def: 1000, energyRegen: 0, spd: 10, outgoingHeal: 0 })),
    enemy: { spd: 100, incoming: { target: 'first', energy: 10, rawDamage: 50000 } },
  })
  const until = (av) => {
    f.st.units[0].nextAv = av
    f.st.pending = null
    advance(f.st, f.ctx)
    return logToArray(f.st.log).flatMap((e) => e.incoming ?? [])
  }
  return { ...f, until }
}
test('Gepard survives the first killing blow, fills Energy independently from a hit and cannot repeat', () => {
  const f = lethal([1104])
  const [first] = f.until(116)
  assert.equal(first.damage.lethal, true)
  assert.equal(first.rescue.source, '1104')
  close(first.regeneration.credited, 10)
  close(first.energyAfter, 10)
  close(first.rescue.energy, 90)
  close(first.energyAfterReactions, 100)
  close(f.st.custom['1104'].hpRatio, 0.5)
  assert.equal(f.st.units[0].custom.received.firstLethal, undefined)
  const [, second] = f.until(212)
  assert.ok(!second.rescue)
  assert.equal(f.st.units[0].custom.received.firstLethal, 200)
})
test('Bailu can save a teammate once, twice at E6, never herself or while incapacitated', () => {
  const f = lethal([1105, 1211])
  const [first, second] = f.until(220)
  assert.equal(first.rescue.source, '1211')
  close(first.rescue.hp, 5000 * 0.18 + 480)
  assert.equal(second.rescue, undefined)
  const b = lethal([1105, 1211], [{}, { eidolon: 6 }])
  assert.deepEqual(
    b.until(310).map((x) => x.rescue?.source),
    ['1211', '1211', undefined],
  )
  const c = lethal([1105, 1211])
  c.st.custom['1211'].threats = { stun: { left: 1 } }
  assert.ok(!c.until(110)[0].rescue)
  const self = lethal([1211])
  assert.ok(!self.until(110)[0].rescue)
})
test('Huohuo E2 spends one turn of Divine Provision for each rescue and stops after two', () => {
  const f = lethal([1105, 1217], [{}, { eidolon: 2 }])
  const [one] = f.until(120)
  assert.equal(one.rescue.source, '1217')
  assert.equal(f.st.custom['1217'].turns, 1)
  // The saved target (Natasha, +10% healing) is the healer here.
  close(one.rescue.hpRatio, 0.55)
  // Provision then heals the starting unit and the lowest-HP ally.
  close(f.st.custom['1105'].hpRatio, 0.55 + (2 * (5000 * 0.045 + 120) * 1.2) / 5000)
  const [, two] = f.until(220)
  assert.equal(two.rescue.source, '1217')
  assert.equal(f.st.custom['1217'].turns, 0)
  f.st.custom['1217'].turns = 3
  assert.equal(f.until(310)[2].rescue, undefined)
})
test('Fu Xuan E2 protects everyone in one action, even the redirected lethal packet, without spending the ordinary reversal on a fatal hit', () => {
  const f = lethal([1105, 1208], [{}, { eidolon: 2 }], { techniques: true })
  const saved = f.until(120)
  assert.deepEqual(
    saved.map((x) => x.rescue?.source),
    ['1208', '1208'],
  )
  close(f.st.custom['1105'].hpRatio, 0.7 * 1.1)
  close(f.st.custom['1208'].hpRatio, 0.7)
  assert.equal(f.st.custom['1208'].charges, 1)
  assert.ok(saved[1].indirect && !saved[1].regeneration)
  const later = f.until(205)
  assert.ok(later.slice(2).every((h) => !h.rescue))
  assert.equal(f.st.custom['1208'].charges, 1)
})
test('A killing blow in Vendetta is intercepted and does not put an impossible survivor in the report', () => {
  const f = lethal([1404], [{ eidolon: 6 }])
  const [one] = f.until(110)
  assert.equal(one.rescue.source, '1404')
  assert.equal(f.st.custom['1404'].revives, 2)
  assert.equal(f.st.units[0].custom.received.firstLethal, undefined)
})

test('Automatic healing after a hit cannot spend Invigoration or a reversal on a killing blow', () => {
  const f = lethal([1106, 1211], [{}, {}], { techniques: true })
  const before = f.st.custom['1211'].charges[0]
  const [h] = f.until(112)
  assert.equal(h.rescue.source, '1211')
  assert.equal(f.st.custom['1211'].charges[0], before)
  close(f.st.custom['1106'].hpRatio, 0.276)
  const g = lethal([1208])
  g.until(110)
  assert.equal(g.st.custom['1208'].charges, 1)
  close(g.st.custom['1208'].hpRatio, 1 / 5000)
})

test('Gepard consumes his own save first and can use the refilled Ultimate between incoming attacks', () => {
  const f = lethal([1104, 1211])
  f.ctx.members[0].policy.ultMode = 'asap'
  const [one, two] = f.until(210)
  assert.equal(one.rescue.source, '1104')
  assert.equal(two.rescue.source, '1211')
  const events = logToArray(f.st.log)
  const casts = events.filter((e) => e.action === 'Q')
  assert.equal(casts.length, 1)
  assert.equal(casts[0].av, 100)
  assert.equal(casts[0].snapshot.energy, 100)
  assert.ok(two.damage.absorbed > 0)
})

test('Bailu E6 protects two allies in their team order and other heroes keep their resources', () => {
  const f = lethal([1106, 1105, 1002, 1211], [{}, {}, {}, { eidolon: 6 }])
  f.ctx.enemyCfg.incoming = {
    target: 'blast',
    energy: 10,
    rawDamage: 50000,
    adjacent: { energy: 5, rawDamage: 50000 },
  }
  f.st.enemy.debuffs.push({ stat: 'taunt', src: 1, order: 2, value: 1, stacks: 1 })
  const hits = f.until(115)
  assert.deepEqual(
    hits.map((h) => [h.charId, h.rescue?.source]),
    [
      ['1105', '1211'],
      ['1106', '1211'],
      ['1002', undefined],
    ],
  )
  assert.equal(f.st.units[2].custom.received.firstLethal, 100)
})

test('Subsequent Mydei revivals return to a repeatable ordinary Vendetta after the third charge', () => {
  const f = lethal([1404], [{ eidolon: 6 }])
  const hits = f.until(409)
  assert.equal(hits.length, 4)
  assert.ok(hits.every((h) => h.rescue?.source === '1404'))
  assert.equal(f.st.custom['1404'].revives, 0)
  assert.equal(f.st.custom['1404'].vendetta, false)
  assert.equal(f.st.custom['1404'].charge, 0)
})

function stopProfile() {
  const p = structuredClone(presets[0].profile)
  p.team = [makeMember('1105'), makeMember('1106')]
  p.enemy = { ...p.enemy, spd: 220, weak: [], incoming: { target: 'all', energy: 10, rawDamage: 100000 } }
  p.options.beamWidth = 2
  p.battle.stopOnLethal = true
  return p
}
test('Opt-in full-team limit ends the report, trials and optimizer on the first unprevented lethal attack', () => {
  const p = stopProfile()
  assert.throws(
    () => validateProfile({ ...p, battle: { ...p.battle, stopOnLethal: 1 } }, catalog),
    /stopOnLethal/,
  )
  const r = run(p)
  inspectReport(r, p)
  close(r.stoppedAt, 10000 / 220)
  assert.equal(r.timeline.filter((e) => e.action === 'enemy').length, 1)
  assert.equal(r.timeline.at(-1).incoming.length, 2)
  assert.equal(r.total, 0)
  for (const member of r.byMember) close(member.received.firstLethal, r.stoppedAt)
  assert.ok(r.warnings.some((w) => w.includes('остановлен')))
  const list = rank(p, 0, [p.team[0], { ...p.team[0], eidolon: 4 }])
  assert.ok(list.rows.every((x) => x.firstLethal && x.total === 0))
  const series = trials({ profile: p, seed: 1234, iterations: 4 })
  assert.deepEqual(series.lethal, [0, 1, 2, 3])
  assert.deepEqual(series.totals, [0, 0, 0, 0])
  const replay = attempt({ profile: p, seed: 1234, index: 0 })
  close(replay.stoppedAt, r.stoppedAt)
  p.battle.stopOnLethal = false
  const normal = run(p)
  assert.ok(normal.total > 0)
  assert.equal(normal.stoppedAt, undefined)
})
test('A deadly first skill of a boss prevents its second action, another wave and late kill credit', () => {
  const p = withNode(stopProfile(), catalog.stages, '12.1')
  p.battle.startHpPct = [0, 0]
  p.battle.cycles = 4
  const r = run(p)
  inspectReport(r, p)
  assert.ok(r.stoppedAt > 0)
  assert.ok(r.timeline.every((e) => e.av <= r.stoppedAt + 0.005))
  assert.equal(r.timeline.at(-1).action, 'enemy')
  assert.equal(r.reachedAt, null)
  assert.equal(r.transition, undefined)
})
test('A shielded ally never spends a rescue, and unprevented received DoT stops the turn before its decision', () => {
  const f = lethal([1105, 1211])
  f.st.units[0].buffs.push({ key: 'shield', stat: 'shield', value: 40000, stacks: 1 })
  const [h] = f.until(110)
  assert.ok(!h.rescue)
  assert.equal(h.damage.taken, 0)
  assert.equal(f.until(210)[1].rescue.source, '1211')
  const g = lethal([1105])
  g.ctx.battle.stopOnLethal = true
  g.st.custom['1105'].threats = { shock: { raw: 50000, left: 2, level: 80 } }
  g.until(40)
  assert.equal(g.st.done, true)
  assert.equal(g.st.pending, null)
  assert.equal(g.st.shared.stoppedAt, 40)
})
