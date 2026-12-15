// https://www.prydwen.gg/star-rail/characters/yao-guang
// https://www.prydwen.gg/star-rail/characters/trailblazer-elation
// https://www.prydwen.gg/star-rail/characters/evanescia
// https://www.prydwen.gg/star-rail/characters/aventurine-waveflair
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DATA, OVERRIDES, defaultMember } from '../vendor/engine2/index.js'
import {
  advance,
  applyDecision,
  buildContext,
  cloneState,
  hookApi,
  initialState,
  logToArray,
  startBattle,
  ultReady,
} from '../vendor/engine2/sim.js'
import { ahaSpeed, gainGR, gainJoke, runMoment } from '../vendor/engine2/overrides/_elation.js'

const yao = '1502',
  tb = '8009',
  eva = '1505',
  wave = '1513'
const wolf = '1506',
  pearl = '1503',
  aha = '1511'
const hit = (mult, n = 0) => 7535.107 * mult * (1 + (5 * n) / (240 + n)) * 0.45
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, 'got ' + a + ', expected ' + b)

function member(id, eidolon = 0, stats = {}, cone) {
  return {
    ...defaultMember(id),
    eidolon,
    relics: null,
    lightcone: cone ? { id: cone, superimposition: 1 } : null,
    statOverrides: {
      spd: 100,
      atk: 1000,
      hp: 5000,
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
      options: { techniques, critMode: 'never' },
      battle: { cycles: 6, startEnergyPct, startSP },
      enemy: {
        level: 80,
        spd: 100,
        toughness: 1200,
        weak: [],
        res: { Fire: 0, Physical: 0, Thunder: 0, Imaginary: 0, Quantum: 0, Ice: 0 },
        ...enemy,
      },
    },
    OVERRIDES,
  )
  const state = startBattle(initialState(ctx), ctx)
  return {
    ctx,
    state,
    unit: (i = 0) => hookApi(state, ctx, i),
    log: () => logToArray(state.log),
    turn() {
      advance(state, ctx)
      applyDecision(state, ctx, state.pending.options[0])
    },
  }
}

test('Aha Instant uses the participant IDs instead of the order of the team', () => {
  for (const ids of [
    [pearl, yao, tb, '1501'],
    [eva, wave, wolf, aha],
  ]) {
    const b = battle([...ids].reverse())
    runMoment(b.unit(), 20)
    assert.deepEqual(
      b
        .log()
        .filter((e) => e.action === 'X')
        .map((e) => e.charId),
      ids,
    )
  }
})

test('Yao Guang generates 3 Punchline, grants the Zone after Skill, and her opening is optional and free', () => {
  const fast = member(yao, 0, { spd: 150 })
  const b = battle([fast, '1106'])
  const y = b.unit()
  close(y.stats().elation, 0.6)
  close(y.stats().critDmg, 0.6)
  close(y.stats(1).elation, 0)
  y.cast('skill')
  close(y.stats().elation, 0.72)
  close(y.stats(1).elation, 0.12)
  y.cast('basic')
  close(y.unit.energy, 60)
  close(y.shared.joke, 6)
  const t = battle([fast], { techniques: true, startSP: 0 })
  close(t.unit().unit.energy, 30)
  close(t.unit().shared.joke, 3)
  close(t.state.sp, 0)
  close(t.unit().stats().elation, 0.72)
})

test('Yao Guang Ultimate grants one fixed 20-Punchline Instant, retains the pool and returns one SP', () => {
  const b = battle([yao], { enemy: { weak: ['Physical'] } })
  const y = b.unit()
  gainJoke(y, 17)
  y.cast('ult')
  close(y.shared.joke, 22)
  close(y.custom.gr, 20)
  close(y.stats().bag.resPen, 0.2)
  close(y.unit.energy, 10)
  close(y.enemy().toughness, 1200 - (60 + 15 * 5))
  close(b.state.byType.elation, hit(2, 20) * 1.16 * 1.2)
  assert.equal(b.state.sp, 4)
  assert.equal(b.log().find((e) => e.action === 'AHA').punchline, 20)
  assert.equal(y.custom.batches[0].end, 3)
})

test('Great Boon uses Yao Banger and the larger Elation stat, once per attack plus one for SP', () => {
  const b = battle([member(yao, 0, { elation: 1 }), '1206'])
  const y = b.unit()
  gainGR(y, 0, 30)
  b.unit(1).cast('basic')
  close(b.state.byType.elation, 2 * hit(0.2, 30))
  b.unit(1).cast('skill')
  close(b.state.byType.elation, 2 * hit(0.6, 30))
  b.unit(1).addBuff({ key: 'test', stat: 'elation', value: 1.5 })
  b.unit(1).cast('basic')
  close(b.state.byType.elation, 2 * hit(0.6, 30) + 2.5 * hit(0.2, 30))
  assert.equal(b.log().length, 3)
})

test('Yao E1/E2/E4/E6 and Great Fortune affect only their declared timing and type', () => {
  const b = battle([member(yao, 6, {}, '23054')])
  const y = b.unit()
  close(y.unit.energy, 15)
  close(y.stats().energyRegen, 0.12)
  close(y.stats().bag.defIgnore_elation, 0.2)
  y.cast('skill')
  close(y.stats().bag.spdPct, 0.18 + 0.12)
  close(y.stats().bag.amplification, 0.25)
  y.cast('ult')
  close(y.custom.gr, 40)
  const n = y.skillOf('elation').params
  const factors = b.log().find((e) => e.action === 'X').hits[0].factors
  close(factors.base * factors.final, 7535.107 * n[1] * 2 * 1.5)
  close(y.unit.energy, 11.2)
})

test('Trailblazer Skill adds 20 Banger and scales to highest ally. Both gender variants use fixed Energy', () => {
  for (const id of [tb, '8010']) {
    const b = battle([member(id, 0, { energyRegen: 0.2, atk: 2300 }), pearl], { enemy: { count: 3 } })
    const t = b.unit()
    gainGR(t, 1, 44)
    t.cast('skill')
    close(t.custom.gr, 20)
    close(t.unit.energy, 46)
    close(t.shared.joke, 3)
    close(t.stats().elation, 0.6)
    close(b.state.byType.elation, 3 * hit(0.3, 44) * 1.6)
    t.cast('basic')
    close(t.unit.energy, 80)
    close(t.shared.joke, 6)
  }
})

test('Trailblazer X deals eight bounces plus a distributed final hit, banking 2 CB for the next Skill', () => {
  for (const count of [1, 3]) {
    const b = battle([tb], { enemy: { count } })
    const t = b.unit()
    runMoment(t, 20)
    close(b.state.byType.elation, hit(2.2, 20))
    close(t.unit.energy, 15)
    close(t.shared.joke, 3)
    t.cast('skill')
    close(t.custom.gr, 42)
    t.cast('skill')
    close(t.custom.gr, 62)
  }
})

test('Trailblazer Ultimate grants 10 Banger and one forced X to the selected ally, with no team Instant', () => {
  const m = member(tb)
  m.policy.buffTarget = yao
  const b = battle([m, yao, wolf])
  b.unit().cast('ult')
  close(b.unit(1).custom.gr, 10)
  close(b.unit(2).custom.gr, 0)
  close(b.unit(1).stats().critDmg, 1.1)
  close(b.state.shared.joke, 5)
  close(b.state.sp, 5)
  assert.deepEqual(
    b.log().map((e) => e.action),
    ['Q', 'X'],
  )
  close(b.state.byType.elation, (hit(2, 20) + hit(0.2, 10)) * 1.16)
  const c = battle([tb, '1206'])
  c.unit().cast('ult')
  close(c.unit(1).unit.nextAv, 50)
  assert.equal(c.log().length, 1)
})

test('Trailblazer E6 grants up to +6 CB, extra Elation and personal X bonuses', () => {
  const b = battle([member(tb, 6), pearl], { techniques: true })
  const t = b.unit()
  close(t.stats().elation, 0.2)
  for (let i = 0; i < 4; i++) t.cast('skill')
  t.cast('ult')
  close(b.unit(1).custom.gr, 20 + 10 + 6)
  close(b.unit(1).stats().elation, 0.32)
  runMoment(t, 20)
  close(t.getBuff('etb:e4', 'enemy').value, 0.1)
  close(t.stats().critDmg, 1)
})

test('At Ascension, targeting Aha forces an empowered Trailblazer X and derives True DMG from that hit only', () => {
  const b = battle([tb, aha])
  const t = b.unit()
  b.unit(1).cast('ult')
  gainGR(t, 0, 70)
  t.cast('ult')
  const list = b.log().filter((e) => e.action === 'X')
  assert.deepEqual(
    list.map((e) => e.charId),
    [tb, aha],
  )
  close(b.state.byType.true, hit(2.2 * 3, 70) * 0.2)
  close(t.stats().critDmg, 0.7)
  close(b.unit(1).stats().critDmg, 0.7)
})

test('Evanescia spends 240 out of 480, with no initial Master Fox or accidental infinite exchange', () => {
  const b = battle([eva], { startEnergyPct: 1 })
  const e = b.unit()
  assert.equal(e.member.energyMax, 480)
  close(e.unit.energy, 480)
  close(e.custom.gr, 0)
  assert.equal(ultReady(b.state, b.ctx, 0), true)
  e.cast('ult')
  close(e.unit.energy, 245)
  close(e.custom.gr, 5)
  e.cast('ult')
  close(e.unit.energy, 10)
  close(e.custom.gr, 10)
  assert.equal(ultReady(b.state, b.ctx, 0), false)
  assert.equal(b.log().length, 2)
})

test('Evanescia receives one Banger for Energy, one Energy per Banger capped at 100, and one Fox at 240', () => {
  const b = battle([eva])
  const e = b.unit()
  gainGR(e, 0, 150)
  close(e.unit.energy, 100)
  close(e.custom.gr, 150)
  e.gainEnergy(110)
  close(e.custom.gr, 260)
  e.cast('skill')
  assert.deepEqual(
    b.log().map((entry) => entry.action),
    ['E', 'F'],
  )
  close(e.unit.energy, 250)
  close(e.custom.gr, 300)
  close(e.custom.fox, 10)
  close(e.getBuff('eva:fox', 'enemy').value, 0.12)
  close(b.state.byType.fua, 1000 * 0.45 * 1.12)
})

test('Evanescia Ultimate adds 4/2/1 bounces, and 480 Banger is a floor on the Elation portion', () => {
  for (const [count, bounce] of [
    [1, 9],
    [2, 7],
    [4, 6],
  ]) {
    const b = battle([member(eva, 0, { critDmg: 2 })], { enemy: { count, weak: ['Physical'] } })
    const e = b.unit()
    gainGR(e, 0, 1)
    e.cast('ult')
    close(e.stats().critRate, 0.3)
    close(e.stats().elation, 0.4)
    close(b.state.byType.ult, 1000 * (1.6 * count + 1.2 * bounce) * 0.45)
    close(b.state.byType.elation, hit(0.24 * count + 0.28 * bounce, 480) * 1.4)
    close(e.enemy().toughness, 1200 - 60 - (15 * bounce) / count)
  }
})

test('Evanescia transfers half the new Banger from lower IDs, and expired Banger from all teammates', () => {
  const b = battle([eva, tb, wave])
  const e = b.unit()
  gainGR(e, 1, 20)
  gainGR(e, 2, 30)
  close(b.unit(1).custom.gr, 10)
  close(b.unit(2).custom.gr, 30)
  close(e.custom.gr, 10)
  close(e.unit.energy, 10)
  const copy = cloneState(b.state)
  gainGR(hookApi(copy, b.ctx, 1), 1, 50)
  close(e.custom.gr, 10)
  close(copy.custom[eva].gr, 35)
  assert.equal(b.unit(2).custom.batches[0].end, 3)
  b.state.units[2].turns = 3
  const leader = b.state.shared.participants[0]
  b.ctx.members[leader].hooks.onAnyTurnEnd({ ...b.unit(leader), actor: 2 })
  close(e.custom.gr, 25)
  close(e.unit.energy, 25)
})

test('Evanescia technique, 23058, E1 follow-up skill, E2 conversion and E4 DEF Ignore', () => {
  const b = battle([member(eva, 4, {}, '23058'), tb], { techniques: true })
  const e = b.unit()
  close(e.stats().energyRegen, 0.1 + 36 * 0.003)
  close(e.stats().bag.defIgnore, 0.15)
  close(e.stats().bag.resPen, 0.2)
  close(e.custom.gr, 20)
  gainGR(e, 1, 20)
  close(e.custom.gr, 35)
  e.gainEnergy(205)
  b.unit(1).cast('basic')
  assert.deepEqual(
    b.log().map((entry) => entry.action),
    ['T', 'A', 'F', 'X'],
  )
  close(e.getBuff('eva:cone', 'enemy').value, 0.15)
})

test('Waveflair triggers free Cheers! at ten Fervor without consuming it, then All In! in the Instant', () => {
  const b = battle([wave])
  const a = b.unit()
  a.cast('skill')
  a.cast('ult')
  close(a.custom.fervor, 12)
  close(a.unit.energy, 10)
  close(a.shared.joke, 10)
  assert.deepEqual(
    b.log().map((e) => e.action),
    ['E', 'Q', 'X'],
  )
  close(b.state.byType.elation, hit(2.4, 20))
  const before = b.state.byType.elation
  runMoment(a, 30)
  close(a.custom.fervor, 0)
  close(b.state.byType.elation - before, hit(2.4 + 12 * 0.21, 30))
  close(a.custom.gr, 30)
  assert.equal(a.custom.batches[0].end, 3)
})

test('Waveflair solo gains stacking Aha speed from teammate attacks, a six-use A6 and a Skill reset', () => {
  const b = battle([wave, '1206'])
  const a = b.unit()
  for (let i = 0; i < 8; ++i) b.unit(1).cast('basic')
  close(a.custom.gr, 16)
  close(a.shared.joke, 16)
  close(a.custom.fervor, 8 + 6 * 2)
  close(a.stats().critDmg, 0.96)
  close(b.unit(1).stats().critDmg, 0.48)
  close(ahaSpeed(a), 100 + 8 * 25)
  assert.equal(b.log().filter((e) => e.action === 'X').length, 1)
  runMoment(a)
  close(ahaSpeed(a), 100)
  a.cast('skill')
  b.unit(1).cast('basic')
  close(a.custom.fervor, 7)
})

test('Waveflair duo path grants 20% team + 80% personal Elation and only one Punchline per ally attack', () => {
  const b = battle([member(wave, 0, { spd: 160 }), tb])
  const a = b.unit()
  close(a.stats().elation, 1.5)
  close(b.unit(1).stats().elation, 0.2)
  b.unit(1).cast('basic')
  close(a.shared.joke, 4)
  close(a.custom.fervor, 3)
  close(a.custom.gr, 0)
  close(ahaSpeed(a), 80 + 160 / 5 + 100 / 10)
})

test('Waveflair S1 crosses 140 SPD only after Updraft. Repeating the skill never stacks it', () => {
  const wearer = member(wave, 0, {}, '23064')
  delete wearer.statOverrides.spd
  const b = battle([wearer])
  const a = b.unit()
  close(a.member.panel.spd, 107 + 9)
  close(a.stats().spd, 116)
  close(a.getBuff('wave:speed')?.value ?? 0, 0)
  for (let n = 0; n < 2; n++) {
    runMoment(a, 10)
    close(a.stats().spd, 107 * 1.24 + 9)
    close(a.getBuff('wave:speed').value, 0.31)
  }
})

test('Waveflair E2 crosses each threshold once, gains Fervor on X, LC rewards a change and every third X', () => {
  const b = battle([member(wave, 2, {}, '23064')], { techniques: true })
  const a = b.unit()
  close(a.custom.fervor, 2)
  close(a.custom.gr, 20)
  close(a.sp(), 4)
  a.cast('ult')
  close(a.custom.fervor, 14)
  a.cast('ult')
  close(a.custom.fervor, 26)
  runMoment(a, 20)
  close(a.custom.fervor, 4)
  close(a.sp(), 5)
  close(a.getBuff('wave:uptrend').value, 0.4)
  assert.equal(b.log().filter((e) => e.action === 'X').length, 3)
})

test('One attack technique only between Evanescia and Waveflair, no precombat attack if disabled', () => {
  for (const ids of [
    [eva, wave],
    [wave, eva],
  ]) {
    const off = battle(ids)
    assert.equal(off.log().length, 0)
    const b = battle(ids, { techniques: true })
    assert.deepEqual(
      b
        .log()
        .filter((e) => e.action === 'T')
        .map((e) => e.charId),
      [ids[0]],
    )
  }
})

test('Pearl skill restores actual HP, grants Aha a single Wish, and a later teammate shield can reset it', () => {
  const b = battle([pearl, aha])
  const p = b.unit()
  p.custom.hpRatio = 0.7
  b.unit(1).custom.hpRatio = 0.5
  p.cast('skill')
  close(p.custom.hpRatio, 0.7 + 360 / 5000)
  close(b.unit(1).custom.hpRatio, 0.5 + 720 / 5000)
  close(b.unit(1).unit.energy, 1)
  p.cast('skill')
  close(b.unit(1).unit.energy, 1)
  b.unit(1).cast('ult')
  p.addBuff({ stat: 'shield', key: 'test', value: 100 }, 1)
  close(b.unit(1).unit.energy, 1)
})

test('Repellency pays for mitigated damage but the configured net HP loss is not reduced twice', () => {
  const b = battle([pearl], { enemy: { spd: 140, incoming: { target: 'all', hpLoss: 0.08 } } })
  const p = b.unit()
  gainGR(p, 0, 10)
  b.state.timers = []
  advance(b.state, b.ctx)
  // 400 final damage corresponds to 600 absorbed = 3 Banger, then +5 on turn start.
  close(p.custom.gr, 10 - 3 + 5)
  close(p.custom.hpRatio, 0.92)
})

test('Ascended Evanescia holds at most 60 overflow, refunds it once, and grants no CB for the refund', () => {
  const b = battle([eva, aha])
  const e = b.unit()
  b.unit(1).cast('ult')
  e.setEnergy(480)
  e.gainEnergy(90)
  close(e.custom.overflow, 60)
  close(e.stats().bag.defIgnore, 0.1)
  close(e.custom.gr, 90)
  e.cast('ult')
  close(e.custom.overflow, 0)
  close(e.unit.energy, 305)
  close(e.custom.gr, 95)
})

test('Faces of Elation empowers a single Evanescia Ultimate after 480 Party Trick, direct and Elation damage alike', () => {
  const b = battle([eva, aha])
  const e = b.unit()
  b.unit(1).cast('ult')
  gainGR(e, 0, 480)
  e.setEnergy(480)
  const first = e.cast('ult')
  const second = e.cast('ult')
  for (const h of first.hits.filter((h) => h.type === 'ult')) close(h.factors.final, 1.75)
  for (const h of second.hits.filter((h) => h.type === 'ult')) close(h.factors.final, 1)
  const talent = first.hits.filter((h) => h.type === 'elation')
  close(talent[0].factors.base, 7535.107 * 0.24 * 1.75)
  close(talent[1].factors.base, 7535.107 * 0.28 * 1.75)
})

test('Evanescia E6 extends Banger, caps Merrymake and regenerates a fixed 120 only on the first and fifth ults', () => {
  const b = battle([member(eva, 6)])
  const e = b.unit()
  gainGR(e, 0, 1100)
  close(e.custom.batches[0].end, 3)
  const u = []
  for (let i = 0; i < 5; i++) {
    e.setEnergy(240)
    u.push(e.cast('ult').energy)
  }
  close(e.stats().bag.amplification, 0.35)
  assert.deepEqual(u, [125, 5, 5, 5, 125])
})

test('Evanescia can only charge one Fox per single 480-Energy grant and follows up a teammate on incoming damage', () => {
  const b = battle([eva], { enemy: { spd: 140, incoming: { target: 'first', hpLoss: 0.05, energy: 480 } } })
  b.state.timers = []
  advance(b.state, b.ctx)
  const e = b.unit()
  close(e.custom.fox, 10)
  close(e.custom.gr, 490)
  assert.equal(b.log().filter((h) => h.action === 'F').length, 1)
})

test('Waveflair and Aha together gain the solo follow-up effects only when the path ascends', () => {
  const b = battle([wave, aha])
  const a = b.unit()
  b.unit(1).cast('basic')
  close(a.custom.gr, 0)
  b.unit(1).cast('ult')
  close(a.stats().bag.spdPct, 0.15)
  close(a.custom.gr, 2)
  close(a.custom.fervor, 3 + 4)
  close(a.shared.waveSpeed, 25)
  close(a.shared.joke, 4)
  runMoment(a, 20)
  close(a.shared.waveSpeed, 0)
})

test('Waveflair E6 upgrades all Elation skills after the second and preserves Fervor outside Instants', () => {
  const b = battle([member(wave, 6)])
  const a = b.unit()
  a.cast('ult')
  a.cast('ult')
  a.cast('ult')
  a.cast('ult')
  const extras = b.log().filter((e) => e.action === 'X')
  assert.deepEqual(
    extras.slice(0, 3).map((h) => h.skillId),
    ['151320', '151320', '151321'],
  )
  assert.ok(a.custom.fervor >= 30)
  runMoment(a, 20)
  close(a.custom.fervor, 4)
  a.cast('skill')
  close(a.stats().bag.defIgnore, 0.18)
})

test('Yao Guang Ascension grants 12 fixed Energy, 10 extra Bliss, and 20% larger Great Boon', () => {
  const b = battle([yao, aha])
  const y = b.unit()
  b.unit(1).cast('ult')
  y.cast('ult')
  close(y.unit.energy, 22)
  close(y.shared.joke, 15)
  const basic = y.cast('basic')
  const boon = basic.hits.find((h) => h.type === 'elation')
  close(boon.factors.base, 7535.107 * 0.2 * 1.2)
})
