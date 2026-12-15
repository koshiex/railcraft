// Independent arithmetic from the levels and action descriptions at
// https://www.prydwen.gg/star-rail/characters/himeko-nova
// https://www.prydwen.gg/star-rail/characters/blade-mortenax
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
import { character, restore } from '../vendor/engine2/health.js'

const nova = '1510',
  blade = '1507',
  sunday = '1313',
  march = '1001',
  acheron = '1308'
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, 'got ' + a + ', expected ' + b)

function member(id, eidolon = 0, stats = {}, cone) {
  return {
    ...defaultMember(id),
    eidolon,
    relics: null,
    lightcone: cone ? { id: cone, superimposition: 1 } : null,
    statOverrides: {
      atk: 1000,
      hp: 5000,
      spd: 100,
      critRate: 0,
      critDmg: 0,
      energyRegen: 0,
      outgoingHeal: 0,
      breakEffect: 0,
      elementDmg: 0,
      ...stats,
    },
    policy: { mode: 'skillFirst', ultMode: 'off' },
  }
}

function battle(heroes, enemy = {}, techniques = false) {
  const ctx = buildContext(
    DATA,
    {
      team: heroes.map((id) => (typeof id === 'string' ? member(id) : id)),
      options: { techniques, critMode: 'never' },
      battle: { cycles: 5, startSP: 3, startEnergyPct: 0 },
      enemy: { level: 80, spd: 80, toughness: 600, weak: ['Fire'], res: { Fire: 0 }, ...enemy },
    },
    OVERRIDES,
  )
  const state = startBattle(initialState(ctx), ctx)
  return {
    ctx,
    state,
    unit: (i = 0) => hookApi(state, ctx, i),
    log: () => logToArray(state.log),
    choices: (i = 0, mode) => actionCandidates(state, ctx, i, mode).map((x) => x.code),
    turn() {
      advance(state, ctx)
      assert.ok(state.pending)
      applyDecision(state, ctx, state.pending.options[0])
    },
  }
}

test('Mortenax starts without a skill and deploys a 70 SPD countdown at a 20% HP cost', () => {
  const b = battle([blade])
  const m = b.unit()
  close(m.unit.energy, 120)
  assert.deepEqual(b.choices(), ['A'])
  b.turn()
  close(m.unit.energy, 140)
  close(b.state.dmg, 5000 * 0.5 * 0.45)
  assert.ok(m.getBuff('mortenax:taunt', 'enemy'))
  m.gainEnergy(20)
  const first = m.cast('ult')
  close(first.damage, 0)
  close(m.custom.hpRatio, 0.8)
  close(m.stats().critRate, 0.2)
  close(m.stats().critDmg, 0.6)
  close(m.stats().elementDmg, 1.25)
  close(m.unit.energy, 5)
  close(m.getTimer('mortenax:fury').nextAv, 100 + 10000 / 70)
  assert.deepEqual(b.choices(), ['E'])
  assert.deepEqual(b.choices(0, 'basicOnly'), ['A+'])
  b.turn()
  close(m.custom.hpRatio, 0.7)
  close(m.unit.energy, 35)
  close(m.sp(), 4)
  close(m.enemy().toughness, 600 - 30 - 90)
  close(b.state.byType.skill, (5000 * (0.72 + 4 * 0.24) * 2.25 * 1.5 * 0.9) / 1.7)
  assert.equal(m.custom.charge, 1)
  advance(b.state, b.ctx)
  assert.equal(m.getTimer('mortenax:fury'), null)
  close(m.unit.energy, 120)
  close(m.stats().elementDmg, 0)
  close(m.stats().critRate, 0)
  assert.deepEqual(b.choices(), ['A'])
})

test('Mortenax overflow is limited to 80 and each ultimate refunds it only once', () => {
  const b = battle([blade, acheron])
  const m = b.unit()
  m.gainEnergy(170)
  close(m.custom.overflow, 80)
  m.cast('ult')
  close(m.unit.energy, 85)
  close(m.custom.overflow, 0)
  close(m.stats().elementDmg, 0.5)
  close(b.unit(1).stats().bag.dmgBonus_ult, 0.75)
  m.gainEnergy(100)
  const tenax = m.cast('ult')
  assert.equal(String(tenax.skillId), '150714')
  close(m.unit.energy, 30)
  close(m.custom.overflow, 0)
  close(b.state.byType.ult, (5000 * 3.5 * 2.25 * 1.5 * 0.9) / 1.7)
  close(m.custom.hpRatio, 0.8)
  close(m.enemy().toughness, 540)
  close(m.getTimer('mortenax:fury').nextAv, 10000 / 70)
})

test('Mortenax charges once per attack, even on several enemies, and the extra Skill restores 55 Energy', () => {
  const b = battle([blade, sunday], { count: 3 })
  const m = b.unit()
  m.cast('ult')
  const s = b.unit(1)
  s.cast('ult')
  for (let i = 0; i < 8; ++i) s.cast('basic')
  assert.equal(m.custom.charge, 8)
  const before = m.unit.energy
  s.cast('basic')
  assert.equal(b.log().at(-1).action, 'F')
  assert.equal(m.custom.charge, 1)
  close(m.unit.energy, before + 55)
  close(m.custom.hpRatio, 0.7)
  close(m.enemy().toughness, 550)
  close(b.state.byType.skill, (5000 * (3 * 0.72 + 4 * 0.24) * 2.25 * 1.5 * 0.9) / 1.7)
})

test('Balefire Bind counts once for Acheron regardless of party order', () => {
  for (const team of [
    [blade, acheron, sunday],
    [acheron, blade, sunday],
  ]) {
    const b = battle(team)
    const m = b.unit(team.indexOf(blade))
    const a = b.unit(team.indexOf(acheron))
    const dreams = a.custom.dreams
    m.cast('ult')
    close(a.custom.dreams, dreams + 1)
    b.unit(2).cast('basic')
    close(a.custom.dreams, dreams + 2)
    m.cast('enhancedBasic') // Taunt + Bind still constitute one debuffing action.
    close(a.custom.dreams, dreams + 3)
    close(m.custom.charge, 2)
    assert.equal(m.enemy().debuffs.length, 3)
  }
})

test('Jiaoqiu, Trend and Mortenax cannot award three Dreams for the same enemy turn', () => {
  const trend = member('1104', 0, { effectHitRate: 2 }, '21016')
  for (const ids of [
    [blade, acheron, trend, '1218'],
    [trend, acheron, blade, '1218'],
  ]) {
    const b = battle(ids, { spd: 150, incoming: { target: 'all', hpLoss: 0, energy: 0 } })
    b.unit(ids.indexOf(blade)).cast('ult')
    b.unit(3).cast('ult')
    const a = b.unit(1)
    const before = a.custom.dreams + a.custom.overflow
    advance(b.state, b.ctx)
    assert.equal(b.state.enemy.turns, 1)
    assert.ok(b.state.enemy.dots.some((d) => d.key.startsWith('lc:trend:')))
    close(a.custom.dreams + a.custom.overflow, before + 1)
  }
})

test('Mortenax locks his skill at 1 HP and receives the 50% Incoming Healing bonus in Fury', () => {
  const b = battle([blade])
  const m = b.unit()
  m.cast('ult')
  m.custom.hpRatio = 0.06
  m.cast('skill')
  close(m.custom.hpRatio, 1 / 5000)
  assert.deepEqual(b.choices(), ['A+'])
  restore(m, character(m), 100)
  close(m.custom.hpRatio, 151 / 5000)
  assert.deepEqual(b.choices(), ['E'])
})

test('Mortenax A4 gains one Charge and applies Bind on an incoming hit', () => {
  const b = battle([blade, acheron], { spd: 130, incoming: { target: 'first', hpLoss: 0.1 } })
  const m = b.unit()
  m.cast('ult')
  const before = b.unit(1).custom.dreams
  advance(b.state, b.ctx)
  close(m.custom.hpRatio, 0.7)
  close(m.custom.charge, 1)
  close(b.unit(1).custom.dreams, before + 1)
})

test('Mortenax E1 delay, E2 follow-ups and E4 party bonus apply in the right categories', () => {
  const b = battle([member(blade, 4), sunday])
  const m = b.unit()
  const s = b.unit(1)
  m.cast('ult')
  close(s.stats().elementDmg, 1)
  for (let i = 0; i < 7; ++i) s.cast('basic')
  close(m.getTimer('mortenax:fury').nextAv, 11500 / 70)
  close(m.unit.energy, 5 + 30 + 27)
  close(b.state.byType.skill, (5000 * 1.68 * (1 + 1 + 0.75 + 0.75) * 1.5 * 1.2 * 0.9) / 1.68)
  const q = m.cast('ult')
  close(q.damage, (5000 * 3.78 * (1 + 1 + 0.75 + 0.75) * 1.5 * 1.2 * 0.9) / 1.68)
})

test('Mortenax E6 triggers its extra charge once per turn, boosts Tenax, and S1 grants 20 once', () => {
  const b = battle([member(blade, 6, {}, '23059')], {}, true)
  const m = b.unit()
  assert.ok(m.getBuff('mortenax:taunt', 'enemy'))
  advance(b.state, b.ctx)
  close(m.unit.energy, 140)
  m.cast('ult')
  m.cast('skill')
  m.cast('skill')
  close(m.custom.charge, 3)
  b.ctx.opts.critMode = 'always'
  m.cast('ult')
  close(b.state.byType.ult, (5000 * 3.78 * 1.5 * 3.5 * 1.5 * 1.2 * 0.9 * (1 + 0.66 + 0.3 + 0.3)) / 1.68)
  applyDecision(b.state, b.ctx, b.state.pending.options[0])
  const energy = m.unit.energy
  advance(b.state, b.ctx)
  close(m.unit.energy, energy)
})

test('Only a lethal incoming hit dispels the zone early and restores half of Max HP', () => {
  for (const [hpLoss, expected, alive] of [
    [0.79, 0.01, true],
    [0.8, 0.5, false],
    [1, 0.5, false],
  ]) {
    const b = battle([blade], { spd: 130, incoming: { target: 'all', hpLoss } })
    const m = b.unit()
    m.cast('ult')
    advance(b.state, b.ctx)
    close(m.custom.hpRatio, expected)
    assert.equal(m.custom.fury, alive)
    close(m.unit.energy, alive ? 5 : 120)
    assert.equal(!!m.getTimer('mortenax:fury'), alive)
  }
})

function assist(b, i = 0) {
  const option = actionCandidates(b.state, b.ctx, i, 'auto').find((a) => a.code === 'AS')
  assert.ok(option)
  option.run(b.unit(i))
}

test('Nova Ultimate matches the 762% and 252% panel totals before A6 and 1032% at max traces', () => {
  for (const count of [1, 3, 5]) {
    const b = battle([nova], { count, weak: [] })
    const n = b.unit()
    n.cast('ult')
    const aoe = 6 * 0.32 + 3 * 0.2
    const random = 9 * 0.3 + 3 * 0.8
    close(aoe, 2.52)
    close(aoe + random, 7.62)
    close(b.state.byType.ult, 1000 * (aoe * count + random + 9 * 0.3) * 1.2 * 0.45)
    close(n.enemy().toughness, 600 - 6 * 6 - 3 * 6 - (9 * 6 + 3 * 12) / count)
    close(n.stats().critDmg, 0.8)
    close(n.unit.energy, 5)
    assert.equal(n.sp(), 3)
  }
})

test('A6 opening Pulse can break before random hits and the six beams', () => {
  const b = battle([nova], { toughness: 6, weak: [] })
  b.unit().cast('ult')
  close(b.state.byType.ult, 1000 * (0.2 * 0.9 + 10.12) * 1.2 * 0.5)
  assert.ok(b.state.byType.break > 0)
})

test('Nova technique grants a free Skill. Semaphore locks recasting for three turns', () => {
  const b = battle([nova], {}, true)
  const n = b.unit()
  assert.deepEqual(
    b.log().map((s) => s.action),
    ['T'],
  )
  close(n.unit.energy, 30)
  close(n.sp(), 3)
  close(n.stats().elementDmg, 0.2)
  assert.deepEqual(b.choices(), ['AS'])
  b.turn()
  close(n.unit.energy, 30 + 5 + 18)
  close(n.custom.uses, 1)
  close(b.state.byType.skill, 1000 * (2 + 4 * 0.32) * 1.2 * 1.2 * 0.45)
  close(n.enemy().toughness, 510)
  b.turn()
  b.turn()
  assert.deepEqual(
    b
      .log()
      .filter((e) => e.charId)
      .map((s) => s.action),
    ['T', 'AS', 'AS', 'E'],
  )
  close(n.sp(), 2)
  const off = battle([nova])
  assert.equal(off.log().length, 0)
  assert.deepEqual(off.choices(), ['E'])
  assert.deepEqual(off.choices(0, 'basicOnly'), ['A'])
  off.state.sp = 0
  assert.deepEqual(off.choices(), ['AS'])
})

test('Sunday spends one shared use, gets four Energy and a single extra action. The assistant owns the hit', () => {
  const b = battle([sunday, nova, march], { weak: [] })
  const s = b.unit(),
    n = b.unit(1)
  b.turn()
  assert.equal(n.custom.protocol, 'verdict')
  assert.equal(n.custom.uses, 0)
  close(n.stats().elementDmg, 1)
  close(n.stats().bag.dmgBonus_ult, 1)
  close(n.unit.energy, 18)
  close(s.unit.energy, 25 + 4) // Sunday starts with 25.
  close(n.sp(), 3)
  close(n.enemy().toughness, 525)
  close(n.unit.dmg, 1000 * (1.6 + 3 * 0.24) * 2 * 1.2 * 0.45)
  close(s.unit.dmg, 0)
  assert.equal(b.log().at(-1).charId, nova)
  assert.equal(b.log().at(-1).action, 'AS')
  assert.ok(!b.choices(2, 'auto').includes('AS'))
  b.turn()
  assert.equal(s.unit.turns, 1)
  assert.equal(s.av(), 100)
  close(s.sp(), 2)
})

test('Verdict counts only teammate ultimates. Its free Assists stop after two and reset on Nova Q', () => {
  const b = battle([nova, sunday], { toughness: 2000 })
  const n = b.unit(),
    s = b.unit(1)
  assist(b, 1)
  const uses = () => b.log().filter((e) => e.action === 'AS').length
  s.cast('ult')
  assert.equal(uses(), 1)
  s.cast('ult')
  assert.equal(uses(), 2)
  close(n.unit.energy, 2 * 18 + 2 * 40) // Two Assists and two Sunday refunds.
  for (let i = 0; i < 4; i++) s.cast('ult')
  assert.equal(uses(), 3)
  n.cast('ult')
  s.cast('ult')
  assert.equal(uses(), 3)
  s.cast('ult')
  assert.equal(uses(), 4)
  assert.equal(n.custom.uses, 0)
  assert.equal(n.custom.free, 1)
})

test('Decimation counts distinct targets, not hits, excludes its own free assist, and preserves progress across forms', () => {
  const b = battle([nova, march, sunday], { count: 3 })
  const n = b.unit(),
    m = b.unit(1),
    s = b.unit(2)
  assist(b, 1)
  close(m.stats().critDmg, 1)
  close(m.stats().bag.critDmg_skill, 1)
  close(n.stats().critDmg, 1.8)
  assert.equal(n.custom.decimation, 3)
  m.cast('ult')
  assert.equal(n.custom.decimation, 6)
  n.cast('skill')
  assist(b, 2)
  assert.equal(n.custom.protocol, 'verdict')
  close(m.stats().critDmg, 0)
  close(n.stats().elementDmg, 1.2)
  s.cast('ult')
  assert.equal(n.custom.verdict, 1)
  n.cast('skill')
  assist(b, 1)
  assert.equal(n.custom.decimation, 0)
  assert.equal(n.custom.verdict, 1)
  assert.equal(n.custom.free, 1)
  assert.equal(b.log().filter((e) => e.action === 'AS').length, 4)
  close(n.stats().elementDmg, 0.2)
})

test('Allies outside the Express trade their action before E2, and cannot recursively gain extra turns at E2', () => {
  const a = battle([blade, nova])
  assert.deepEqual(a.choices(), ['A'])
  assert.ok(a.choices(0, 'auto').includes('AS'))
  assist(a)
  assert.ok(!a.unit().unit.custom.extraTurn)
  assert.equal(a.unit(1).custom.uses, 0)
  assert.ok(!a.unit(1).custom.protocol)
  const b = battle([blade, member(nova, 2)])
  b.turn()
  assert.equal(b.unit(1).custom.uses, 1)
  assert.ok(b.unit().unit.custom.extraTurn)
  assert.deepEqual(b.choices(), ['A'])
  b.turn()
  assert.equal(b.unit().unit.turns, 1)
  assert.equal(b.unit(1).custom.uses, 1)
  assert.equal(b.unit().unit.nextAv, 200)
})

test('E1/E2 accelerate protocols, add a bounce and apply an independent 1.30× multiplier', () => {
  const b = battle([member(nova, 2), sunday])
  const n = b.unit()
  assist(b, 1)
  close(n.unit.dmg, 1000 * 2.32 * 2 * 1.2 * 0.45 * 1.3)
  b.unit(1).cast('ult')
  close(n.unit.dmg, 1000 * (2.32 + 2 + 5 * 0.32) * 2 * 1.2 * 0.45 * 1.3)
  close(n.custom.free, 2)
  close(n.custom.uses, 1)
  n.cast('ult')
  close(b.state.byType.ult, 1000 * 10.32 * 3 * 1.2 * 0.45 * 1.3)
  close(n.custom.free, 3)
})

test('Nova E6 only reaches six Source on the first Pulse after three actual Assists', () => {
  for (const opening of [0, 1, 3]) {
    const b = battle([member(nova, 6), sunday], { toughness: 2000 })
    const n = b.unit()
    for (let i = 0; i < opening; ++i) assist(b)
    close(b.state.byType.skill || 0, opening * 1000 * (2.2 + 5 * 0.348) * 1.75 * 1.52 * 0.45 * 1.3)
    close(b.unit(1).stats().bag.resPen, 0.22)
    n.cast('ult')
    const aoe = 6 * 0.352 + 3 * 0.22 + (2 + (opening === 3 ? 1 : 0)) * 1.6
    const random = (3 + opening + 6 + 6) * (0.33 + 0.3) + 3 * 0.88
    close(b.state.byType.ult, 1000 * (aoe + random) * 1.52 * 0.45 * 1.3)
    close(n.custom.source, 0)
  }
})

test('S1 counts only Assist Skills for Sail. Two stacks do not grant an Ultimate bonus', () => {
  for (const stacks of [2, 3]) {
    const b = battle([member(nova, 0, {}, '23060')], { toughness: 2000 })
    const n = b.unit()
    for (let i = 0; i < stacks; ++i) assist(b)
    close(n.unit.energy, 24 * stacks)
    close(b.state.byType.skill, (1000 * 3.28 * (stacks + 0.1 * stacks * (stacks + 1)) * 1.2 * 0.9) / 1.68)
    n.cast('ult')
    close(b.state.byType.ult, (1000 * 10.32 * (stacks === 3 ? 1.6 : 1) * 1.2 * 0.9) / 1.68)
    close(n.stats().elementDmg, 0)
  }
})

test('A cloned branch cannot spend the original shared Assist or mutate its protocol', () => {
  const b = battle([sunday, nova])
  advance(b.state, b.ctx)
  const branch = cloneState(b.state)
  applyDecision(branch, b.ctx, branch.pending.options[0])
  assert.equal(branch.custom[nova].uses, 0)
  assert.equal(b.unit(1).custom.uses, 1)
  assert.ok(!b.unit(1).custom.protocol)
  assert.equal(b.state.dmg, 0)
})

test('Decimation receives one target from a Basic and at most three from a Blast', () => {
  const b = battle([nova, march, acheron], { count: 4 })
  const n = b.unit()
  assist(b, 1)
  assert.equal(n.custom.decimation, 4)
  n.cast('basic')
  assert.equal(n.custom.decimation, 5)
  b.unit(2).cast('skill')
  assert.equal(n.custom.decimation, 8)
  n.cast('basic')
  assert.equal(n.custom.decimation, 0)
  assert.equal(n.custom.free, 1)
})

test('E2 grants at most one additional turn even when the same actor spends both uses', () => {
  const b = battle([sunday, member(nova, 2)])
  b.turn()
  const n = b.unit(1),
    s = b.unit()
  assert.equal(n.custom.uses, 1)
  advance(b.state, b.ctx)
  assert.equal(s.unit.custom.extraTurn, undefined)
  assist(b)
  assert.equal(s.unit.custom.extraTurn, undefined)
  assert.equal(n.custom.uses, 0)
  assert.ok(!b.choices(0, 'auto').includes('AS'))
  assert.deepEqual(b.choices(1), ['E'])
  b.state.sp = 0
  assert.deepEqual(b.choices(1), ['A'])
})

test('A forced enhanced attack stays the only command while Rappa has Chroma Ink', () => {
  const b = battle([member(nova, 2), '1317'])
  b.unit(1).cast('ult')
  assert.deepEqual(b.choices(1, 'auto'), ['A+'])
  assert.equal(b.unit().custom.uses, 2)
})

test('Nova/Sunday share no extra summon bonus, and skill and Assist energy get the correct ERR', () => {
  const b = battle([member(sunday, 0, { energyRegen: 0.2 }), member(nova, 0, { energyRegen: 0.3 }, '23060')])
  b.turn()
  const n = b.unit(1)
  close(n.unit.energy, 24 * 1.3)
  close(b.unit().unit.energy, 29 * 1.2)
  b.turn()
  close(n.stats().elementDmg, 1 + 0.3)
  b.turn()
  close(n.unit.energy, (24 + 30) * 1.3)
  assert.equal(n.custom.uses, 1)
})

test('An ally Ultimate gains the independent E2 FUA bonus on each Nova sub-hit', () => {
  const b = battle([member(blade, 2), nova])
  const n = b.unit(1)
  n.cast('ult')
  close(b.state.byType.ult, 1000 * 10.32 * 1.2 * 0.45 * 1.75)
  assert.equal(b.unit().custom.charge, 0)
  b.unit().cast('ult')
  n.cast('ult')
  assert.equal(b.unit().custom.charge, 1)
})

test('Nova E2 restores two uses every active turn and S1 Sail expires after two turns', () => {
  const b = battle([member(nova, 2, {}, '23060'), march, sunday], {}, true)
  const n = b.unit()
  assist(b, 1)
  assist(b, 2)
  close(n.custom.uses, 0)
  close(n.getBuff('nova:sail').stacks, 2)
  b.ctx.members[0].policy.mode = 'basicOnly'
  b.ctx.members[1].policy.mode = 'basicOnly'
  b.ctx.members[2].policy.mode = 'basicOnly'
  b.turn()
  close(n.custom.uses, 2)
  close(n.getBuff('nova:sail').remaining, 1)
  while (n.unit.turns < 2) b.turn()
  assert.equal(n.getBuff('nova:sail'), null)
})

test('Random Toughness spreads over targets, without losing group reduction or duplicating adjacent damage', () => {
  const b = battle([blade], { count: 5 })
  const m = b.unit()
  const skill = m.skillOf('basic')
  const random = m.cast({ ...skill, toughness: { random: 75 } })
  close(m.enemy().toughness, 585)
  close(random.toughnessReduced, 75)
  const mix = m.cast({ ...skill, toughness: { main: 30, adjacent: 15, aoe: 9, random: 60 } })
  close(m.enemy().toughness, 585 - (30 + 9 + 12))
  close(mix.toughnessReduced, 30 + 2 * 15 + 9 * 5 + 60)
})

test('Super Break on three enemies retains all nine Pulse bounces and all three final hits', () => {
  const b = battle([nova], { count: 3, alwaysBroken: true })
  const n = b.unit()
  n.addBuff({ key: 'sb', stat: 'superBreak', value: 1 })
  n.cast('ult')
  const total = (6 + 3) * 6 * 3 + 9 * 6 + 3 * 12
  close(b.state.byType.superBreak, (((3767.5533 * total) / 30) * 1.2) / 2)
})

test('A Mortenax Skill removes 50 Toughness across three enemies and 16⅔ on the focus', () => {
  const b = battle([blade], { count: 3 })
  const m = b.unit()
  m.cast('ult')
  const skill = m.cast('skill')
  close(skill.toughnessReduced, 3 * 30 + 4 * 15)
  close(m.enemy().toughness, 600 - 30 - (4 * 15) / 3)
})

test('A bounce guaranteed to hit a different enemy counts once, keeps the focus intact and never hits a phantom enemy', () => {
  for (const count of [1, 2, 5]) {
    for (const alwaysBroken of [false, true]) {
      const b = battle([blade], { count, alwaysBroken })
      const m = b.unit()
      m.addBuff({ key: 'sb', stat: 'superBreak', value: 1 })
      const skill = m.skillOf('basic')
      const entry = m.cast({ ...skill, toughness: { other: 15 } })
      close(m.enemy().toughness, 600)
      close(entry.toughnessReduced || 0, count > 1 && !alwaysBroken ? 15 : 0)
      close(b.state.byType.superBreak || 0, count > 1 && alwaysBroken ? (3767.5533 * 0.5) / 2 : 0)
    }
  }
})

test('Harmony Trailblazer doubles only the initial hit. Later bounces can Super Break immediately', () => {
  for (const e of [0, 6]) {
    const b = battle([member('8005', e)], { count: 3, weak: ['Imaginary'] })
    const h = b.unit()
    const x = h.cast('skill')
    const bounces = e === 6 ? 6 : 4
    close(h.enemy().toughness, 600 - 60 - (15 * bounces) / 3)
    close(x.toughnessReduced, 60 + 15 * bounces)
  }
  const b = battle(['8006'], { toughness: 60, weak: ['Imaginary'], res: { Imaginary: 0 } })
  const h = b.unit()
  h.cast('ult')
  h.cast('skill')
  close(b.state.byType.superBreak, (((3767.5533 * 4 * 15) / 30) * 1.6 * 1.3) / 2)
})

test('Aha distributes the five Quantum bounces without losing any Toughness across the group', () => {
  const b = battle(['1511'], { count: 5, weak: ['Quantum'] })
  const result = b.unit().cast('ult')
  close(result.toughnessReduced, 5 * 60 + 5 * 15)
  close(b.unit().enemy().toughness, 600 - 60 - 15)
})

test('Dahlia and Xueyi retain their full follow-up Toughness but do not focus all bounces on one enemy', () => {
  const b = battle(['1321', '1214'], { count: 3, weak: ['Fire', 'Quantum'] })
  b.unit(1).cast('basic')
  const dahliaHit = b.log().find((s) => s.action === 'F')
  close(dahliaHit.toughnessReduced, 5 * 9)
  close(b.unit().enemy().toughness, 600 - 30 - (5 * 9) / 3)
  const other = battle(['1214'], { count: 3, weak: ['Quantum'] })
  const x = other.unit()
  x.cast('ult')
  x.cast('ult')
  close(other.log().at(-1).toughnessReduced, 3 * 15)
  close(x.enemy().toughness, 600 - 2 * 120 - (3 * 15) / 3)
})

// Skill tree node 1510004 controls Assist and both protocols. Node 1510002
// controls Semaphore. Identical trace levels used to mask this difference.
test('Nova scores Assist and both protocols from Talent independently of the active Skill', () => {
  for (const [skill, talent, buff, pen, aoe, random, protocol] of [
    [10, 1, 0.2, 0.1, 1, 0.18, 0.5],
    [1, 10, 0.1, 0.2, 2, 0.32, 1],
  ]) {
    const n = member(nova)
    Object.assign(n.skillLevels, { skill, talent })
    const b = battle([n], {}, true)
    close(b.unit().stats().elementDmg, buff)
    b.turn()
    close(b.state.byType.skill, 1000 * (aoe + 4 * random) * (1 + buff) * (1 + pen) * 0.45)
    for (const name of ['verdict', 'decimation']) {
      const params = b.ctx.members[0].ch[name]
      close(params[7], protocol)
      close(params[9], protocol)
    }
  }
})
