// https://www.prydwen.gg/star-rail/characters/aha
// Damage checks use independently tabulated multipliers, equal level, 0 RES,
// unbroken target, no CRIT and 0% Elation unless stated otherwise.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DATA, OVERRIDES, defaultMember } from '../vendor/engine2/index.js'
import {
  actionCandidates,
  advance,
  applyDecision,
  buildContext,
  cloneState,
  hookApi,
  initialState,
  logToArray,
  startBattle,
} from '../vendor/engine2/sim.js'
import { ahaSpeed, gainGR, gainJoke, runMoment } from '../vendor/engine2/overrides/_elation.js'

const wolf = '1506',
  sparxie = '1501',
  pearl = '1503',
  aha = '1511'
const team = [wolf, sparxie, pearl, aha]
const elation = (mult, n = 0) => 7535.107 * mult * (1 + (5 * n) / (240 + n)) * 0.45
const close = (actual, expected, tolerance = 1e-6) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, 'got ' + actual + ', expected ' + expected)

function member(id, eidolon = 0, stats = {}, cone) {
  return {
    ...defaultMember(id),
    eidolon,
    relics: null,
    lightcone: cone ? { id: cone, superimposition: 1 } : null,
    statOverrides: {
      spd: 100,
      atk: 1000,
      def: 1000,
      critRate: 0,
      critDmg: 0,
      energyRegen: 0,
      elation: 0,
      elementDmg: 0,
      ...stats,
    },
    policy: { mode: 'skillFirst', ultMode: 'auto' },
  }
}

function battle(heroes, { techniques = false, enemy = {}, startSP = 3, startEnergyPct = 0 } = {}) {
  const ctx = buildContext(
    DATA,
    {
      team: heroes.map((h) => (typeof h === 'string' ? member(h) : h)),
      options: { techniques },
      battle: { cycles: 6, startEnergyPct, startSP },
      enemy: {
        level: 80,
        spd: 100,
        toughness: 1200,
        weak: [],
        res: { Fire: 0, Imaginary: 0, Quantum: 0, Ice: 0 },
        ...enemy,
      },
    },
    OVERRIDES,
  )
  const state = startBattle(initialState(ctx), ctx)
  return {
    ctx,
    state,
    unit: (i) => hookApi(state, ctx, i),
    timeline: () => logToArray(state.log),
    act(i, mode = 'skillFirst') {
      const actor = this.unit(i)
      const a = actionCandidates(state, ctx, i, mode)[0]
      if (a.run) a.run(actor)
      else actor.cast(a.slot)
    },
    turn() {
      advance(state, ctx)
      applyDecision(state, ctx, state.pending.options[0])
    },
  }
}

test('no techniques means no fake starting Banger, Deep Learning or Punchline', () => {
  const b = battle(team, { startEnergyPct: 1 })
  assert.equal(b.unit(0).custom.gr || 0, 0)
  assert.equal(b.unit(2).custom.gr || 0, 0)
  assert.equal(b.unit(2).custom.charges || 0, 0)
  assert.equal(b.state.shared.joke || 0, 0)
  assert.equal(b.unit(0).unit.energy, 0)
  assert.equal(b.unit(3).unit.energy, 0)
  assert.equal(b.timeline().length, 0)
})

test('Aha timer starts from 80 or Aeon base 94, adds only Elation allies sorted by live speed', () => {
  const mixed = battle([member(sparxie, 0, { spd: 150 }), member('1106', 0, { spd: 230 })])
  close(ahaSpeed(mixed.unit(0)), 80 + 150 / 5)
  const b = battle([member(aha, 0, { spd: 150 }), member(wolf, 0, { spd: 160 }), sparxie, pearl])
  const expected = 94 + 160 / 5 + 150 / 10 + 100 / 20 + 100 / 40
  close(b.unit(0).getTimer('ahaMoment').spd, expected)
  close(b.unit(0).unit.nextAv, 7000 / 150)
  close(b.unit(0).stats().elation, 1.5)
  const signature = battle([member(aha, 0, { spd: 150 }, '23065')])
  close(ahaSpeed(signature.unit(0)), 106 + 150 / 5)
})

test('Aha techniques open exactly one fixed 20 Instant, Wolf uses 99 for a single box, Pearl gets two charges', () => {
  const b = battle(team, { techniques: true })
  assert.equal(b.state.sp, 5)
  assert.equal(b.state.shared.joke, 3)
  assert.equal(b.unit(0).custom.gr, 20)
  assert.equal(b.unit(0).custom.hidden, 3 + 15 + 20)
  assert.equal(b.unit(1).custom.thrill, 2)
  assert.equal(b.unit(2).custom.gr, 40)
  assert.equal(b.unit(2).custom.charges, 2)
  assert.equal(b.unit(3).unit.energy, 1)
  assert.equal(b.timeline().filter((e) => e.action === 'AHA').length, 1)
  assert.deepEqual(
    b
      .timeline()
      .filter((e) => e.action === 'X')
      .map((e) => e.charId),
    [pearl, sparxie, wolf, aha],
  )
  const loneWolf = battle([wolf], { techniques: true })
  assert.equal(loneWolf.unit(0).custom.gr || 0, 0)
  close(loneWolf.state.dmg, elation(0.9, 99))
})

test('Banger batches expire independently after two real turns, Elation skills scale only off current Punchline', () => {
  const b = battle([member(sparxie, 0, { spd: 180 })])
  b.state.timers = []
  const s = b.unit(0)
  s.member.policy.mode = 'basicOnly'
  gainGR(s, 0, 35)
  b.turn()
  assert.equal(s.custom.gr, 35)
  gainJoke(s, 10)
  const start = b.state.dmg
  runMoment(s)
  close(b.state.dmg - start, elation(0.5 + 20 * 0.25, 10))
  assert.equal(s.custom.gr, 45)
  b.turn()
  assert.equal(s.custom.gr, 10)
  b.turn()
  assert.equal(s.custom.gr, 0)
})

test('Sparxie enhances within a single turn, spends real SP and never receives a phantom 30 energy', () => {
  const b = battle([member(sparxie, 0, { spd: 140 })], { startSP: 3 })
  b.turn()
  const s = b.unit(0)
  const actions = b.timeline().filter((e) => e.charId === sparxie)
  assert.deepEqual(
    actions.map((e) => e.action),
    ['E', 'A+'],
  )
  assert.equal(actions[0].av, actions[1].av)
  assert.equal(s.unit.energy, 40)
  assert.equal(b.state.sp, 1)
  assert.equal(b.state.shared.joke, 3)
  close(b.state.dmg, 450 * (1 + 0.2 * 3))
})

test('Thrill offsets SP at zero SP and policy basicOnly is honored', () => {
  const b = battle([sparxie, pearl, wolf], { startSP: 0 })
  const s = b.unit(0)
  s.cast('ult')
  assert.equal(s.custom.thrill, 4)
  assert.equal(b.state.shared.joke, 10)
  b.act(0)
  assert.equal(s.custom.thrill, 0)
  assert.equal(s.unit.energy, 45)
  assert.equal(b.timeline().at(-1).action, 'A+')
  b.act(0, 'basicOnly')
  assert.equal(b.timeline().at(-1).action, 'A')
})

test('Sparxie E1 keeps the five points it grants after an Instant, E2 extra turn preserves the AV clock', () => {
  const b = battle([member(sparxie, 2)])
  const s = b.unit(0)
  runMoment(s)
  assert.equal(b.state.shared.joke, 5)
  assert.equal(s.custom.thrill, 4)
  const av = s.unit.nextAv
  advance(b.state, b.ctx)
  assert.equal(b.timeline().find((e) => e.action === 'A+').av, 0)
  close(b.state.av, av)
  close(s.stats().critDmg, 0.8 + 0.4)
})

test('Silver Wolf gains Hidden MMR with room to overflow to 300, with crit overflow from talent only', () => {
  const b = battle([member(wolf, 0, { critRate: 0.9 })])
  const w = b.unit(0)
  gainJoke(w, 60)
  assert.equal(w.ultReady(), true)
  close(w.stats().critRate, 1)
  close(w.stats().critDmg, (60 - 25) * 0.008)
  gainJoke(w, 500)
  assert.equal(w.custom.hidden, 300)
  const over = battle([member(wolf, 0, { critRate: 1.05 })]).unit(0)
  close(over.stats().critDmg, 0)
})

test('Silver Wolf Enhanced Basic consumes one use and no SP, converts both parts, rolls three guaranteed boxes', () => {
  const b = battle([wolf], { startSP: 0, enemy: { weak: ['Imaginary'] } })
  const w = b.unit(0)
  gainGR(w, 0, 20)
  gainJoke(w, 100)
  w.castUlt()
  assert.equal(w.custom.hidden, 120)
  assert.equal(w.unit.nextAv, 0)
  b.act(0)
  assert.equal(w.custom.left, 2)
  assert.equal(w.custom.boxes, 3)
  // https://wikiwiki.jp/star-rail/銀狼LV.999 — 793% at 120 MMR before Talent.
  close(b.state.byType.elation, elation(7.93 + 0.4, 20))
  close(b.state.byType.true, elation(0.9 * 1.3, 20) * 0.2)
  close(b.state.enemy.toughness, 1200 - 60)
  b.act(0)
  b.act(0)
  assert.equal(w.custom.stance, false)
  assert.equal(w.custom.hidden, 0)
})

test('Wolf zone spends and enhanced Elation reset are distinct from guaranteed boxes', () => {
  const b = battle([wolf, '1106'])
  const w = b.unit(0)
  gainGR(w, 0, 20)
  gainJoke(w, 60)
  w.castUlt()
  b.unit(1).cast('skill')
  close(w.custom.boxChance, 0.2)
  b.act(0)
  close(w.custom.boxChance, 0.2)
  runMoment(w)
  close(w.custom.boxChance, 1)
})

test('Wolf signature starts a 3-basic cooldown and the talent follows all targets of her normal skill', () => {
  const b = battle([member(wolf, 0, {}, '23057')], { enemy: { count: 3 } })
  const w = b.unit(0)
  gainGR(w, 0, 20)
  w.cast('skill')
  close(b.state.byType.elation, (elation(0.4, 20) * 3) / 0.9)
  gainJoke(w, 55)
  w.castUlt()
  assert.equal(b.state.shared.joke, 80)
  for (let i = 0; i < 3; i++) b.act(0)
  gainJoke(w, 60)
  const before = b.state.shared.joke
  w.castUlt()
  assert.equal(b.state.shared.joke, before + 20)
})

test('Pearl applies a pending next-attack effect instead of directly attacking in the Instant', () => {
  const b = battle([pearl, '1106'])
  const p = b.unit(0)
  gainJoke(p, 20)
  runMoment(p)
  assert.equal(b.state.dmg, 0)
  assert.equal(p.unit.energy, 5)
  b.unit(1).cast('basic')
  close(b.state.byType.elation, elation(0.1, 20))
  b.unit(1).cast('basic')
  close(b.state.byType.elation, elation(0.1, 20))
})

test('Pearl advances her archetype by 30% AND grants a temporary extra turn in a four-Elation team', () => {
  const b = battle(team)
  const p = b.unit(2),
    w = b.unit(0)
  p.cast('ult')
  close(w.unit.nextAv, 70)
  assert.equal(w.custom.hidden, 0)
  advance(b.state, b.ctx)
  assert.equal(b.timeline().find((e) => e.charId === wolf).av, 0)
  assert.equal(w.unit.turns, 1)
  assert.equal(w.custom.hidden, 65)
  assert.equal(w.custom.gr || 0, 0)
  assert.equal(b.state.shared.joke, 5)
  assert.equal(p.custom.charges, 3)
  assert.equal(w.ultReady(), true)
})

test('Pearl regenerates 90 fixed once per Deep Learning, and grants no energy for non-Elation allies', () => {
  const b = battle([pearl, wolf])
  const p = b.unit(0),
    w = b.unit(1)
  w.cast('ult')
  assert.equal(p.unit.energy, 0)
  p.cast('ult')
  w.cast('ult')
  w.cast('ult')
  assert.equal(p.unit.energy, 95)
  p.cast('ult')
  assert.equal(p.custom.charges, 3)
  w.cast('ult')
  assert.equal(p.unit.energy, 95)
  const mixed = battle([pearl, '1106'], { techniques: true })
  mixed.unit(1).cast('ult')
  assert.equal(mixed.unit(0).unit.energy, 0)
})

test('Pearl signature applies vulnerability, healing and fixed energy on Elation Skill, never at battle start', () => {
  const b = battle([member(pearl, 0, { energyRegen: 0.2 }, '23055'), aha])
  const p = b.unit(0),
    a = b.unit(1)
  assert.equal(p.unit.energy, 0)
  assert.equal(p.enemy().debuffs.length, 0)
  runMoment(p)
  assert.equal(p.unit.energy, 16)
  assert.equal(a.unit.energy, 2)
  close(p.getBuff('pearl:cone', 'enemy').value, 0.22)
  p.cast('skill')
  assert.equal(a.unit.energy, 2)
})

test('Aha acts last regardless of party order, true damage includes his hit, each participant gains once', () => {
  const b = battle([aha, sparxie])
  const a = b.unit(0)
  gainJoke(a, 40)
  assert.equal(a.unit.energy, 1)
  runMoment(a)
  assert.deepEqual(
    b
      .timeline()
      .filter((e) => e.action === 'X')
      .map((e) => e.charId),
    [sparxie, aha],
  )
  close(b.state.byType.true, b.state.byType.elation * 0.2)
  assert.equal(a.unit.energy, 2)
  gainJoke(a, 40)
  assert.equal(a.unit.energy, 3)
  close(a.getBuff('aha:crit').value, 0.4)
})

test('Aha uses Wishpower up to ten, retains overflow and activates Ascension before Ultimate damage', () => {
  const b = battle([aha], { enemy: { weak: ['Quantum'] } })
  const a = b.unit(0)
  for (let i = 0; i < 12; i++) a.cast('basic')
  assert.equal(a.unit.energy, 10)
  const before = b.state.enemy.toughness
  const t = a.getTimer('ahaMoment')
  const ult = a.cast('ult')
  assert.equal(a.unit.energy, 2)
  close(a.stats().critRate, 0.12)
  close(a.stats().bag.defIgnore, 0.3)
  close(a.getTimer('ahaMoment').nextAv, t.nextAv * 0.8)
  close(ult.damage, (7535.107 * (2 + 5 * 0.6) * 0.9) / 1.7, 0.051)
  close(b.state.enemy.toughness, before - 3 * 45)
})

test('Ascension uses Aha eidolon for the whole team. Bliss refund follows real consumption', () => {
  for (const [e, pen, multiplier, rate] of [
    [0, 0.15, 1.5, 0.12],
    [2, 0.2, 2.2, 0.2],
  ]) {
    const b = battle([member(aha, e), sparxie, wolf, pearl])
    const a = b.unit(0),
      s = b.unit(1),
      w = b.unit(2)
    a.cast('ult')
    close(a.stats().critRate, rate)
    close(s.stats().bag.defIgnore, pen)
    close(w.stats().bag.defIgnore, pen)
    gainJoke(a, 40)
    runMoment(a)
    assert.equal(b.state.shared.joke, 4)
    assert.equal(w.custom.hidden, 40 + 15 + 40 + 40 * (e ? 0.4 : 0.2) + 4)
    const x = b.timeline().find((e) => e.action === 'X' && e.charId === sparxie)
    const teamAmplification = e >= 1 ? 1.15 : 1
    close(x.hits[0].dmg, ((elation(0.5 * multiplier, 40) * 2) / (2 - pen)) * teamAmplification, 0.06)
  }
})

test('equipping Sparxie signature increases SP cap by Elation count, up to three, and requires four spent for promo', () => {
  const s1 = member(sparxie, 0, {}, '23053')
  const solo = battle([s1])
  assert.equal(solo.ctx.battle.maxSP, 6)
  const b = battle([s1, pearl, wolf, aha], { startSP: 4 })
  assert.equal(b.ctx.battle.maxSP, 8)
  close(b.unit(2).stats().elation, 0)
  b.act(0)
  close(b.unit(2).stats().elation, 0.2)
  close(b.unit(0).stats().bag.defIgnore_elation, 0.2)
  close(solo.unit(0).stats().bag.defIgnore_elation || 0, 0)
})

test('separate runs and beam search clones cannot share timers, counts or resource queues', () => {
  const b = battle(team)
  const sibling = cloneState(b.state)
  const s = hookApi(sibling, b.ctx, 1)
  gainJoke(s, 60)
  runMoment(s)
  assert.equal(s.custom.thrill, 2)
  assert.equal(b.unit(1).custom.thrill, 0)
  assert.equal(b.unit(0).custom.hidden, 0)
  assert.equal(b.state.enemy.toughness, 1200)
})

test('Aha Skill targets a different ally, refunds exactly the spent SP, grants Wishpower and S1 once per turn', () => {
  const b = battle([member(aha, 0, {}, '23065'), wolf])
  const a = b.unit(0),
    w = b.unit(1)
  a.cast('skill')
  assert.equal(b.state.sp, 3)
  close(w.stats().elation, 0.2)
  close(w.stats().bag.defIgnore, 0.16)
  close(b.state.dmg, (elation(0.5 + 0.2) * 2) / 1.84)
  assert.equal(b.state.shared.joke, 10)
  a.cast('skill')
  assert.equal(b.state.shared.joke, 10)
  b.turn()
  assert.equal(b.state.shared.joke, 20)
  b.state.timers = []
  advance(b.state, b.ctx)
  assert.equal(b.state.pending.unit, 1)
  assert.equal(a.unit.energy, 4)
})

test('Aha E1 starts at five, E6 advances only the first Instant to now, E4 multiplies its True DMG by 1.25', () => {
  const b = battle([member(aha, 6)])
  const a = b.unit(0)
  assert.equal(a.unit.energy, 5)
  a.cast('ult')
  assert.equal(b.state.shared.joke, 100)
  assert.equal(a.getTimer('ahaMoment').nextAv, 0)
  advance(b.state, b.ctx)
  const x = b.timeline().find((e) => e.action === 'X')
  close(x.hits[1].dmg, 0.25 * x.hits[0].dmg, 0.1)
  assert.equal(b.state.shared.joke, 10)
  a.cast('ult')
  assert.equal(b.state.shared.joke, 10)
})

test('the Faces buff expires on third own turn start, teammate speed changes rescale remaining timer AV', () => {
  const b = battle([aha])
  const a = b.unit(0)
  a.cast('ult')
  assert.equal(a.stats().bag.defIgnore, 0.3)
  b.turn()
  b.turn()
  assert.equal(a.stats().bag.defIgnore, 0.3)
  b.turn()
  assert.equal(a.stats().bag.defIgnore, 0)
  const before = a.getTimer('ahaMoment')
  a.addBuff({ key: 'speed', stat: 'spd', value: 50 })
  a.cast('basic')
  const after = a.getTimer('ahaMoment')
  close(after.spd, before.spd + 10)
  close(after.nextAv, a.av() + ((before.nextAv - a.av()) * before.spd) / after.spd)
})

test('Aha and Jiaoqiu cannot simultaneously open Special Dimensions', () => {
  const b = battle([aha, '1218'], { techniques: true })
  assert.equal(b.timeline().filter((e) => e.action === 'T').length, 0)
  assert.equal(b.timeline().filter((e) => e.action === 'AHA').length, 1)
})

test('Pearl Enhanced Basic heals once per action, regenerates 30 + one SP and borrows the archetype stats', () => {
  const b = battle([member(pearl, 0, { def: 2000 }), member(wolf, 0, { elation: 0.5 })], {
    techniques: true,
    enemy: { count: 2 },
    startSP: 1,
  })
  const before = b.state.dmg
  b.act(0)
  close(b.state.dmg - before, 2 * (900 + elation(0.15, 20) + 1.5 * elation(0.6)))
  assert.equal(b.unit(0).unit.energy, 30)
  assert.equal(b.state.sp, 2)
  assert.equal(b.unit(0).custom.charges, 1)
  b.act(0)
  assert.equal(b.unit(0).custom.charges, 0)
})

test('Pearl E2 doubles the temporary resources. Only a portion remains on Ascension', () => {
  const b = battle([wolf, sparxie, member(pearl, 2), member(aha, 2)], { startSP: 0 })
  const p = b.unit(2),
    w = b.unit(0)
  b.unit(3).cast('ult')
  b.state.timers = []
  p.cast('ult')
  close(b.unit(1).unit.nextAv, 70)
  advance(b.state, b.ctx)
  assert.equal(w.custom.gr, 12)
  assert.equal(w.custom.hidden, 120 + 24)
  assert.equal(b.state.shared.joke, 24)
  close(p.stats().bag.amplification, 0.3)
})

test('Pearl extra turn retains only the specified part of temporary resources plus 3 from Yao Guang', () => {
  const b = battle([member(pearl), aha, '1502', sparxie])
  b.unit(0).member.policy.buffTarget = '1502'
  b.unit(1).cast('ult')
  b.state.timers = []
  b.unit(0).cast('ult')
  advance(b.state, b.ctx)
  assert.equal(b.unit(2).custom.gr, 3)
  assert.equal(b.state.shared.joke, 6 + 3)
})

test('Pearl E6 resistance penetration lasts only for Deep Learning. DEF conversion caps at 6000', () => {
  const b = battle([member(pearl, 6, { def: 7500 }), '1106'], { techniques: true })
  const p = b.unit(0)
  close(p.stats().elation, 1.4)
  close(b.unit(1).stats().bag.resPen, 0.2)
  b.act(0)
  assert.ok(b.state.byType.elation > 0)
  b.act(0)
  close(b.unit(1).stats().bag.resPen || 0, 0)
  b.act(0)
  assert.equal(p.custom.gr, 35)
})

test('Wolf cap, extra turn and bonus uses include the initial Hidden MMR and preserve ongoing buff duration', () => {
  const b = battle([member(wolf, 2)], { startSP: 0 })
  const w = b.unit(0)
  gainGR(w, 0, 10)
  gainJoke(w, 100)
  w.addBuff({ key: 'check', stat: 'critDmg', value: 0.1, duration: 1 })
  w.castUlt()
  assert.equal(w.custom.left, 4)
  assert.equal(w.getBuff('check').remaining, 2)
  assert.equal(w.custom.batches[0].end, 3)
  advance(b.state, b.ctx)
  assert.equal(b.timeline().find((e) => e.action === 'A+').av, 0)
  assert.equal(w.custom.left, 3)
  assert.equal(w.unit.turns, 1)
  for (let i = 0; i < 3; i++) b.act(0)
  assert.equal(w.custom.stance, false)
  assert.equal(w.custom.hidden, Math.floor((120 + 4 * 3) * 0.2))
})

test('Wolf E6 grants all weaknesses, removes base resistance and amplifies only during Enhanced Basic', () => {
  const b = battle([member(wolf, 6), '1106'], { enemy: { res: { Imaginary: 0.2, Ice: 0 } } })
  const w = b.unit(0)
  b.unit(1).cast('basic')
  close(b.state.enemy.toughness, 1200 - 30)
  assert.equal(w.getBuff('sw999:res:Ice', 'enemy').value, 0.2)
  assert.equal(w.getBuff('sw999:res:Imaginary', 'enemy').value, 0.2)
  gainJoke(w, 60)
  w.castUlt()
  b.act(0)
  assert.equal(w.getBuff('sw999:e6'), null)
  assert.ok(b.state.byType.basic > 0)
  assert.ok(b.state.byType.elation > 0)
})

test('conditional equipment effects 129/133/324/325/329 have independent timing', () => {
  const b = battle(team.map((id) => ({ ...member(id), relics: defaultMember(id).relics })))
  const w = b.unit(0),
    s = b.unit(1),
    a = b.unit(3)
  close(w.stats().bag.defIgnore_elation, 0.1)
  close(w.stats().critDmg, 0)
  close(a.unit.nextAv, 70)
  w.addBuff({ key: 'boost', stat: 'elation', value: 0.8 })
  gainJoke(w, 5)
  close(w.getBuff('elation:325').value, 0.32)
  close(w.stats().bag.defIgnore_elation, 0.11)
  gainGR(a, 3, 10)
  a.cast('skill')
  close(w.getBuff('elation:133:3').value, 0.16)
  close(w.getBuff('elation:133:3:cd').value, 0.12)
  b.act(1)
  close(s.getBuff('spx:324').value, 0.32)
  const sped = battle([{ ...member(aha, 0, { spd: 125 }), relics: defaultMember(aha).relics }])
  close(sped.unit(0).unit.nextAv, 24)
})

test('Sparxie E6 caps Elation skill at 40 bounces, bonus conversion at 3600 ATK, and has self-only RES PEN', () => {
  const b = battle([member(sparxie, 6, { atk: 4000 }), aha])
  const s = b.unit(0)
  close(s.stats().elation, 0.8)
  close(s.stats().bag.resPen, 0.2)
  close(b.unit(1).stats().bag.resPen, 0)
  gainJoke(s, 50)
  runMoment(s)
  const x = b.timeline().find((e) => e.action === 'X' && e.charId === sparxie)
  assert.equal(x.hits[1].factors.rolls, 40)
  s.cast('ult')
  assert.equal(s.custom.thrill, 2 + 2 + 1)
  assert.equal(b.state.shared.joke, 16)
  close(s.stats().elation, 0.8 + 0.36)
  assert.ok(b.state.byType.elation > 0)
})

test('Engagement Farming adds exactly one random 20% Banger hit per spend, one main and two adjacent', () => {
  const b = battle([sparxie], { enemy: { count: 5, weak: ['Fire'] } })
  const s = b.unit(0)
  gainGR(s, 0, 20)
  b.act(0)
  close(b.state.byType.elation, elation(0.4 + 2 * 0.2 + 3 * 0.2, 20))
  close(b.state.byType.basic, 450 * (1.6 + 2 * 0.8))
  assert.equal(b.state.enemy.toughness, 1200 - 45)
  assert.equal(b.timeline().at(-1).hits.at(-1).factors.rolls, 3)
})

test('Aha receipt separates current Punchline from retained Banger and reconstructs each crit-capable hit', () => {
  const b = battle([member(aha, 4, { critRate: 0.5, critDmg: 0.8 }), sparxie], { enemy: { count: 3 } })
  const a = b.unit(0)
  gainGR(a, 0, 20)
  gainGR(a, 1, 30)
  gainJoke(a, 10)
  a.cast('basic')
  a.cast('skill')
  a.cast('ult')
  b.act(1)
  runMoment(a)
  for (const entry of b.timeline()) {
    for (const h of entry.hits) {
      const f = h.factors
      if (!f) continue
      close(
        h.dmg,
        f.base * f.bonus * f.crit * f.def * f.res * f.vulnerability * f.toughness * f.rolls * f.final,
        0.051,
      )
    }
  }
})

test('a technique casting before Pearl initializes does not consume her later next-attack effect', () => {
  const b = battle(['1303', sparxie, pearl, aha], { techniques: true })
  assert.equal(b.timeline()[0].charId, '1303')
  assert.equal(b.timeline()[0].action, 'T')
  assert.ok(b.unit(2).custom.pending[0])
  b.unit(0).cast('basic')
  assert.equal(b.unit(2).custom.pending[0], null)
})

test('Wolf reports actual MMR including overflow and trace gains in the action receipt', () => {
  const b = battle([wolf])
  const w = b.unit(0)
  gainJoke(w, 40)
  runMoment(w)
  assert.equal(w.unit.energy, 95)
  assert.equal(b.timeline().find((e) => e.action === 'X').energy, 95)
  w.castUlt()
  assert.equal(b.timeline().at(-1).energy, 115)
  assert.equal(w.ultReady(), false)
})

test('an ASAP Aha Ultimate at turn start can chain Wolf Ultimate and replace the preselected Skill', () => {
  const b = battle([member(wolf, 0, { spd: 200 }), member(aha, 6)])
  const a = b.unit(1)
  a.cast('skill')
  a.setEnergy(7)
  for (const m of b.ctx.members) m.policy.ultMode = 'asap'
  b.turn()
  assert.deepEqual(
    b.timeline().map((e) => e.action),
    ['E', 'Q', 'Q', 'A+'],
  )
  assert.equal(b.unit(0).custom.left, 2)
})

test('Dreamlit Actor stacks once per wearer, including two simultaneous buffs on Wolf', () => {
  const b = battle(
    team.map((id) =>
      [pearl, aha].includes(id) ? { ...member(id), relics: defaultMember(id).relics } : member(id),
    ),
  )
  const w = b.unit(0),
    p = b.unit(2),
    a = b.unit(3)
  gainGR(a, 3, 10)
  const start = w.stats()
  a.cast('skill')
  p.cast('ult')
  a.cast('skill')
  close(w.stats().elation - start.elation, 0.2 + 0.16 * 2)
  close(w.stats().critDmg - start.critDmg, 0.12 * 2)
})

test('under Aha E2 even a full 999 Hidden MMR tank grants Wolf only eight extra attacks', () => {
  const b = battle([member(wolf, 6), member(aha, 2)])
  const w = b.unit(0)
  b.unit(1).cast('ult')
  gainJoke(w, 1999)
  w.castUlt()
  assert.equal(w.custom.hidden, 999)
  assert.equal(w.custom.left, 3 + Math.floor(999 / 120))
  assert.equal(b.state.timers.filter((t) => t.id.startsWith('elationExtra:')).length, 8)
  advance(b.state, b.ctx)
  assert.equal(b.timeline().filter((a) => a.action === 'A+').length, 8)
  assert.equal(w.custom.left, 3)
  // 40% from Ascension, 40% from reaching the Wishpower threshold.
  close(w.stats().critDmg, 0.4 + 0.4 + (999 - 228) * 0.0088)
})

// Isolate the largest E6S1 hit group in the five-cycle Cocolia preset.
// Freeze the observed 174 Punchline instead of pinning a search rotation.
test('Sparxie E6S1 full-party multipliers independently reconstruct 40 bounces and one AoE per target', () => {
  for (const n of [1, 5]) {
    const b = battle(
      team.map((id) => ({ ...defaultMember(id), eidolon: 6 })),
      {
        enemy: { level: 95, alwaysBroken: true, count: n, res: { Fire: 0, Imaginary: 0.2 } },
      },
    )
    const w = b.unit(0),
      s = b.unit(1),
      p = b.unit(2),
      a = b.unit(3)
    gainGR(a, 3, 10)
    a.cast('skill')
    a.cast('ult')
    p.cast('ult')
    w.cast('ult')
    s.cast('ult')
    b.act(1)
    gainJoke(a, 174 - b.state.shared.joke)
    assert.equal(b.state.shared.joke, 174)
    runMoment(a)
    const x = b.timeline().find((e) => e.charId === sparxie && e.action === 'X')
    const degree = 0.28 + 0.6 + 0.65 + 0.2 + 0.36
    const crit = 1 + 0.72728 * (1.84124 + 0.8 + 0.44 + 0.4 + 0.32 + 2 * 0.12)
    const defense = 1000 / (1000 + 1150 * (1 - 0.2 - 0.16 - 0.2 - 0.2))
    const resistance = 1 + 0.2 + 0.15 + 0.2 + 0.2
    const per =
      7535.107 *
      (1 + degree) *
      (1 + (5 * 174) / 414) *
      (1 + 0.15 + 0.15) *
      crit *
      defense *
      resistance *
      (1 + 0.22 + 0.2)
    assert.deepEqual(
      x.hits.map((h) => h.factors.rolls),
      [n, 40, n],
    )
    close(x.hits[0].dmg, per * 0.55 * 2.2 * n, 0.051)
    close(x.hits[1].dmg, per * 0.275 * 2.2 * 40, 0.051)
    close(x.hits[2].dmg, per * 0.44 * 2 * n, 0.051)
    close(x.damage, n === 1 ? 18933054.5 : 24953607.5, 0.11)
  }
})

// Reconstruct the strongest Wolf attack under the same conditions. The two
// supports each wear Dreamlit Actor. The first box grants three extra MMR.
test('Wolf E6S1 at 494 MMR uses 100 divided bounces, one finisher and distinct loot box damage', () => {
  const b = battle(
    team.map((id) => ({ ...defaultMember(id), eidolon: 6 })),
    {
      enemy: { level: 95, alwaysBroken: true, res: { Fire: 0, Imaginary: 0.2 } },
    },
  )
  const w = b.unit(0),
    s = b.unit(1),
    p = b.unit(2),
    a = b.unit(3)
  gainGR(a, 3, 10)
  a.cast('skill')
  a.cast('ult')
  p.cast('ult')
  p.cast('elation')
  w.cast('basic')
  w.cast('ult')
  s.cast('ult')
  b.act(1)
  gainGR(w, 0, 260)
  gainJoke(w, 494 - w.custom.hidden)
  w.custom.boxes = 47
  b.act(0)
  const x = b.timeline().at(-1)
  const degree = 0.18 + 0.6 + 0.94 + 0.22 + 0.16 * 2 + 0.2
  const baseCD = 0.89328 + 0.32 + 0.8 + 0.44 + 0.12 * 2 + 0.4
  const crit = 1 + baseCD + (494 - 54) * 0.0088
  const defense = 1000 / (1000 + 1150 * (1 - 0.2 - 0.16 - 0.2 - 0.2))
  const per =
    7535.107 *
    (1 + degree) *
    (1 + (5 * 260) / 500) *
    (1 + 0.15 + 0.15 + 0.5) *
    defense *
    (1 + 0.15 + 0.2) *
    (1 + 0.22 + 0.2)
  const after = per * (crit + 3 * 0.0088)
  const box = after * 0.99 * 1.3
  const group = after * 0.66 * 1.3
  const expected = [
    per * crit * 0.66 * 1.3,
    per * crit * 0.99 * 1.3,
    group,
    box,
    0.2 * box,
    group,
    box,
    group,
    after * 1.1 * 1.3,
    after * 0.44,
  ]
  assert.equal(
    x.hits.reduce((sum, h) => sum + (h.factors?.rolls === 25 ? 25 : 0), 0),
    100,
  )
  assert.equal(x.hits.length, expected.length)
  expected.forEach((value, i) => close(x.hits[i].dmg, value, 0.051))
  close(x.damage, 19093810.34, 0.011)
})

// Both enhanced variants belong to the Basic node even though the rank
// list names just the regular skill. Cross-check the guide's Lv 7 (E3) row.
// https://honkai.gg/pearl-full-character-guide-builds-teams/
test('Pearl E3 raises Deep Learning damage and actual healing together with the Basic trace', () => {
  for (const [rank, base, def, ice, heal, flat] of [
    [0, 0.9, 1, 0.15, 0.08, 160],
    [3, 0.99, 1.1, 0.1625, 0.088, 176],
  ]) {
    const b = battle([member(pearl, rank, { def: 2000, hp: 6000 }), member(wolf, 0, { hp: 6000 })], {
      techniques: true,
    })
    const p = b.unit(0)
    close(p.skillOf('basic').hits[0].mult, base)
    close(p.skillOf('enhancedBasic').hits[0].mult, def)
    close(p.skillOf('enhancedBasic').params[4], ice)
    p.custom.hpRatio = 0.16
    b.unit(1).custom.hpRatio = 0.4
    const expected = (2000 * heal + flat) * (1 + p.stats().outgoingHeal + 0.2 * p.stats().elation)
    b.act(0)
    close((p.custom.hpRatio - 0.16) * p.stats().hp, 2 * expected)
    close((b.unit(1).custom.hpRatio - 0.4) * b.unit(1).stats().hp, expected)
  }
})
