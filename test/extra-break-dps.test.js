// https://www.prydwen.gg/star-rail/characters/rappa
// https://www.prydwen.gg/star-rail/characters/the-dahlia
// https://hsr.keqingmains.com/ruan-mei/
// https://hsr.keqingmains.com/misc/4s-at-a-glance/
// Toughness in the engine = 3 × the amount shown in game.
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

const rappa = '1317',
  dahlia = '1321',
  xueyi = '1214',
  sushang = '1206'
const base = 3767.5533
const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, 'got ' + a + ', expected ' + b)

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
      breakEffect: 0,
      energyRegen: 0,
      outgoingHeal: 0,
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
      enemy: {
        level: 80,
        spd: 100,
        toughness: 600,
        weak: ['Fire', 'Physical', 'Imaginary', 'Quantum'],
        res: { Fire: 0, Physical: 0, Imaginary: 0, Ice: 0, Quantum: 0 },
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
      assert.ok(state.pending)
      applyDecision(state, ctx, state.pending.options[0])
    },
  }
}

test('Rappa immediately uses one extra turn, then exactly two enhanced basics without SP', () => {
  const b = battle([rappa])
  const r = b.unit()
  r.cast('ult')
  assert.deepEqual(
    b.log().map((e) => e.action),
    ['Q', 'A+'],
  )
  assert.equal(r.unit.turns, 0)
  close(r.unit.nextAv, 100)
  close(r.unit.energy, 25)
  close(r.stats().breakEffect, 0.3)
  close(r.enemy().toughness, 600 - (30 + 30 + 15 + 6) * 1.5)
  close(b.state.byType.basic, (3 * 1000 * 0.9) / 2)
  close(b.state.byType.break, (base * 0.5 * 5.5 * 0.6 * 1.3 * 0.9) / 2)
  b.turn()
  b.turn()
  close(r.unit.energy, 65)
  close(r.stats().breakEffect, 0)
  assert.equal(b.state.sp, 3)
  b.turn()
  assert.deepEqual(
    b
      .log()
      .filter((e) => e.charId === rappa)
      .map((e) => e.action),
    ['Q', 'A+', 'A+', 'A+', 'E'],
  )
  assert.equal(b.state.sp, 2)
})

test('Rappa halves only ordinary off-element hits, not the charge or an already broken bar', () => {
  const b = battle([rappa], { weak: [] })
  b.unit().cast('ult')
  close(b.state.enemy.toughness, 600 - (75 / 2 + 6) * 1.5)
  const f = battle([rappa, '1225'], { weak: [] })
  f.unit(1).cast('skill')
  f.unit().cast('ult')
  close(f.state.enemy.toughness, b.state.enemy.toughness)
  const j = battle([rappa], { weak: [], alwaysBroken: true })
  j.unit().cast('ult')
  close(j.state.byType.superBreak, (((base * (75 + 6) * 1.5) / 30) * 0.6 * 1.3) / 2)
})

test('Rappa counts an elite break from the first slash before the third, with A2/A6', () => {
  for (const elite of [true, false]) {
    const b = battle([member(rappa, 0, { atk: 3300 })], { toughness: 45, elite })
    const r = b.unit()
    r.cast('ult')
    close(r.unit.energy, elite ? 35 : 25)
    close(r.getBuff('rappa:a6', 'enemy').value, 0.1)
    close(r.custom.charge, 0)
    const extra = elite ? 2 : 1
    close(b.state.byType.superBreak, (((base * (30 + 15 + 6 + 3 * extra) * 1.5) / 30) * 0.6 * 1.3 * 1.1) / 2)
    const imaginary = (base * 0.5 * (0.5 + 15 / 40) * 1.3) / 2
    close(b.state.byType.break, imaginary * (0.9 + (0.6 + 0.5 * extra) * 1.1))
  }
})

test('Rappa technique uses 30 displayed toughness on any weakness, 10 Energy, no false charge', () => {
  const b = battle([rappa], { weak: [], count: 3 }, true)
  close(b.state.enemy.toughness, 510)
  close(b.unit().unit.energy, 10)
  close(b.state.byType.break, (base * 0.5 * 5.5 * (2 * 3 + 1.8 * 4) * 0.9) / 2)
  assert.equal(b.log()[0].action, 'T')
  close(b.unit().custom.charge, 0)
})

test('Rappa E6 starts and refills five charges, E2 scales only first two main hits and E1 refunds on exit', () => {
  const b = battle([member(rappa, 6)], { toughness: 1200 })
  const r = b.unit()
  close(r.custom.charge, 5)
  r.cast('ult')
  close(r.enemy().toughness, 1200 - (45 + 45 + 15 + 21) * 1.5)
  close(r.custom.charge, 5)
  close(r.stats().bag.defIgnore, 0.15)
  close(r.stats().bag.spdPct, 0.12)
  b.turn()
  b.turn()
  close(r.unit.energy, 85)
  assert.ok(!r.stats().bag.defIgnore)
  assert.ok(!r.stats().bag.spdPct)
})

test('Rappa signature advances after the second enhanced basic only, ultimate disabled while transformed', () => {
  const m = member(rappa, 0, {}, '23033')
  m.policy.ultMode = 'auto'
  const b = battle([m])
  const r = b.unit()
  close(r.unit.nextAv, 100)
  close(r.unit.energy, 30)
  r.cast('ult')
  r.setEnergy(140)
  assert.equal(ultReady(b.state, b.ctx, 0), false)
  b.turn()
  close(r.unit.nextAv, 150)
  b.turn()
  assert.equal(ultReady(b.state, b.ctx, 0), true)
  close(r.unit.nextAv, 250)
})

test('Dahlia Zone allows Super Break on normal and locked bars, with unbroken DR and no new global conversion', () => {
  for (const allowBreak of [true, false]) {
    const b = battle([dahlia, rappa, sushang], { allowBreak })
    const d = b.unit()
    close(d.unit.energy, 35)
    close(d.stats(1).bag.superBreak, 0.6)
    assert.ok(!d.stats(2).bag.superBreak)
    d.cast('basic')
    close(b.state.byType.superBreak ?? 0, 0)
    d.cast('skill')
    close(b.state.byType.superBreak, (base * 1.5 * 0.6 * 0.9) / 2)
    close(d.enemy().toughness, allowBreak ? 525 : 600)
    assert.equal(d.enemy().breaks, 0)
    b.unit(2).cast('basic')
    close(b.state.byType.superBreak, (base * 1.5 * 0.6 * 0.9) / 2)
  }
})

test('Dahlia shares her Break Effect only with teammates and refreshes for three turns on outside healing or shielding', () => {
  const b = battle([member(dahlia, 0, { breakEffect: 2 }), '1222', member(xueyi, 0, { breakEffect: 1.1 })])
  const d = b.unit()
  close(d.stats().breakEffect, 2)
  close(d.stats(2).breakEffect, 1.1 + 0.98)
  assert.equal(d.getBuff('dahlia:be', 2).remaining, 1)
  assert.equal(d.custom.partner, 2)
  b.unit(1).cast('skill')
  assert.equal(d.getBuff('dahlia:be', 2).remaining, 3)
  const shield = battle([dahlia, xueyi])
  shield.unit(1).addBuff({ key: 'shield', stat: 'shield', value: 100 }, 0)
  assert.equal(shield.unit().getBuff('dahlia:be', 1).remaining, 3)
})

test('Dahlia follows only her partner, once between her own turns, +1 SP every two follow-ups', () => {
  const b = battle([member(dahlia, 0, { spd: 150 }), xueyi, sushang], { alwaysBroken: true })
  const d = b.unit()
  b.unit(2).cast('basic')
  assert.equal(b.log().length, 1)
  b.unit(1).cast('skill')
  assert.equal(b.state.sp, 4)
  const follow = b.log().at(-1)
  assert.equal(follow.action, 'F')
  close(d.unit.energy, 45)
  close(b.state.byType.fua, (5 * 0.3 * 1000) / 2)
  close(b.state.byType.superBreak, (base * (2 * 0.6 * 1.5 + ((5 * 9) / 30) * (2 + 0.6))) / 2)
  b.unit(1).cast('skill')
  assert.equal(b.log().filter((e) => e.action === 'F').length, 1)
  b.turn()
  b.unit(1).cast('skill')
  assert.equal(b.log().filter((e) => e.action === 'F').length, 2)
  assert.equal(b.state.sp, 1)
})

test('Dahlia ultimate shares damage, applies Wilt and 20 fixed Fire toughness per target but refunds Energy once', () => {
  for (const count of [1, 3]) {
    const b = battle([dahlia, rappa], { count, weak: [] })
    const d = b.unit()
    d.cast('ult')
    close(b.state.byType.ult, (3 * 1000 * 0.9) / 1.82)
    close(d.enemy().toughness, 480)
    close(d.unit.energy, 5 + d.member.energyMax * 0.1)
    for (const side of d.enemy().sides) close(side.toughness, 480)
    close(d.stats().bag.spdPct, 0.3)
    const types = d.enemy().debuffs.map((e) => e.stat)
    assert.ok(types.includes('weak_Fire') && types.includes('weak_Imaginary'))
    close(d.getBuff('dahlia:wilt', 'enemy').remaining, 4)
  }
})

test('Dahlia opening technique chooses actual initiator over higher BE and adds initial conversion', () => {
  const b = battle([dahlia, member(sushang, 0, { breakEffect: 1 }), rappa], {}, true)
  const d = b.unit()
  assert.equal(d.custom.partner, 2)
  close(d.stats(1).bag.weaknessBreakEfficiency, 0.5)
  close(
    b.log()[0].hits.find((h) => h.type === 'superBreak').dmg,
    (base * 3 * 1.5 * 1.2 * 1.5 * 0.9) / 2,
    0.051,
  )
  assert.equal(b.log().filter((h) => h.action === 'F').length, 1)
  assert.ok(!d.stats(2).bag.openingSuperBreak)
})

test('Dahlia signature boosts only partners and refunds a single SP per implanting ultimate', () => {
  const b = battle([member(dahlia, 0, {}, '23050'), rappa, xueyi])
  const d = b.unit()
  close(d.stats().bag.dmgBonus_break, 0.32)
  close(d.stats(1).bag.dmgBonus_break, 0.32)
  assert.ok(!d.stats(2).bag.dmgBonus_break)
  d.cast('ult')
  assert.equal(b.state.sp, 4)
  d.cast('ult')
  assert.equal(b.state.sp, 5)
})

test('Dahlia E1 one-time fixed reduction ignores WBE, E2 opening Wilt, E4 ten procs and E6 advances', () => {
  const b = battle([member(dahlia, 6), xueyi, sushang])
  const d = b.unit()
  close(d.getBuff('dahlia:wilt', 'enemy').remaining, 3)
  close(d.stats().bag.superBreak, 1.06)
  close(d.stats(2).bag.superBreak, 0.66)
  d.cast('skill')
  close(d.enemy().toughness, 600 - 45 - 150)
  d.cast('basic')
  close(d.enemy().toughness, 600 - 45 - 150 - 45)
  b.unit(1).cast('basic')
  close(d.unit.energy, 35 + 30 + 20 + 20)
  close(
    b
      .log()
      .at(-1)
      .hits.filter((h) => h.type === 'fua').length,
    10,
  )
  assert.ok(d.unit.nextAv < 100 && b.unit(1).unit.nextAv < 100)
})

test('Xueyi gets one Karma per 10 actual toughness, rounds down and gains one per ally action', () => {
  const b = battle([xueyi, rappa])
  const x = b.unit()
  x.addBuff({ key: 'test', stat: 'weaknessBreakEfficiency', value: 0.5 })
  x.cast('basic')
  close(x.custom.karma, 1)
  b.unit(1).cast('basic')
  close(x.custom.karma, 2)
  x.cast('skill')
  close(x.custom.karma, 5)
  const locked = battle([xueyi, rappa], { allowBreak: false })
  locked.unit().cast('skill')
  locked.unit(1).cast('basic')
  close(locked.unit().custom.karma, 0)
})

test('Xueyi bypasses mismatched Weakness only on Ultimate, scales DMG by depleted toughness and current bar', () => {
  for (const remaining of [600, 300, 60]) {
    const b = battle([member(xueyi, 0, { breakEffect: 2.9 })], { weak: [] })
    const x = b.unit()
    x.enemy().toughness = remaining
    x.cast('skill')
    close(x.custom.karma, 0)
    x.cast('ult')
    close(x.custom.karma, remaining === 60 ? 2 : 4)
    const bonus = remaining === 60 ? 0.3 : 0.7
    close(b.state.byType.ult, (2.5 * 1000 * (1 + 2.4 + bonus) * 0.9) / 2)
    close(x.enemy().toughness, Math.max(0, remaining - 120))
  }
})

test('Xueyi immediately uses a three-hit FUA at 8 Karma, carries up to six overflow and gains 6 Energy', () => {
  const b = battle([xueyi], { toughness: 1200 })
  const x = b.unit()
  x.cast('ult')
  x.cast('skill')
  x.cast('basic')
  x.cast('ult')
  close(x.custom.karma, 3)
  close(x.unit.energy, 11)
  close(x.enemy().toughness, 1200 - 120 - 60 - 30 - 120 - 45)
  close(b.state.byType.fua, (3 * 0.9 * 1000 * 0.9) / 2)
  assert.deepEqual(
    b.log().map((e) => e.action),
    ['Q', 'E', 'A', 'Q', 'F'],
  )
})

test('Xueyi E6 needs six Karma, E2 FUA ignores weakness and heals 5%, E4 grants 40% BE', () => {
  const b = battle([member(xueyi, 6)], { weak: [] })
  const x = b.unit()
  x.custom.hpRatio = 0.5
  x.cast('ult')
  close(x.stats().breakEffect, 0.4)
  x.cast('ult')
  close(x.custom.karma, 2)
  close(x.custom.hpRatio, 0.55)
  close(x.enemy().toughness, 600 - 120 - 120 - 45)
  assert.equal(b.log().at(-1).action, 'F')
})

test('Sushang uses expectation for Sword Stance against unbroken targets, never creates a second attack or toughness', () => {
  const b = battle([sushang])
  const s = b.unit()
  s.cast('skill')
  close(s.enemy().toughness, 540)
  close(s.unit.energy, 30)
  close(b.state.dmg, (1000 * (2.1 + 1 * 0.33) * 0.9) / 2)
  close(s.unit.nextAv, 100)
  assert.equal(b.log().length, 1)
})

test('Sushang takes a real action on ultimate, then triggers all three stances twice against broken targets', () => {
  const b = battle([sushang], { alwaysBroken: true })
  const s = b.unit()
  s.cast('ult')
  close(s.unit.nextAv, 0)
  close(b.state.byType.ult, 3200 / 2)
  b.turn()
  close(s.unit.nextAv, 85)
  const atk = 1000 + 0.3 * s.member.panel._base.atk
  close(b.state.dmg, 1600 + (atk * (2.1 + 1 + 0.5 * 1.025 + 0.5 * 1.05)) / 2)
  b.turn()
  b.turn()
  assert.deepEqual(
    b
      .log()
      .filter((e) => e.charId === sushang)
      .map((e) => e.hits.length),
    [1, 5, 5, 3],
  )
})

test('Sushang E1 refunds only skills against broken enemies, E4 grants 40% BE and E6 starts at one speed stack', () => {
  const b = battle([member(sushang, 6)], { toughness: 120 })
  const s = b.unit()
  close(s.stats().breakEffect, 0.4)
  const speed = s.skillOf('talent').params[0]
  close(s.stats().bag.spdPct, speed)
  s.cast('skill')
  assert.equal(b.state.sp, 2)
  s.cast('skill')
  close(s.stats().bag.spdPct, 2 * speed)
  const before = b.state.sp
  s.cast('skill')
  assert.equal(b.state.sp, before)
})

test('Only the opening attack technique fires, branches do not share Karma, charges or follow-up cooldowns', () => {
  const b = battle([xueyi, sushang], {}, true)
  assert.equal(b.log().length, 1)
  assert.equal(b.log()[0].charId, xueyi)
  close(b.unit().custom.karma, 2)
  const other = cloneState(b.state)
  hookApi(other, b.ctx, 0).cast('ult')
  close(other.custom[xueyi].karma, 6)
  close(b.unit().custom.karma, 2)
})

test('Rappa, Dahlia, Fugue and Lingsha E0 convert 54 displayed toughness at 220% before break', () => {
  const b = battle([member(rappa, 0, { atk: 3200, breakEffect: 2 }), dahlia, '1225', '1222'])
  b.unit(1).cast('skill')
  b.unit().cast('ult')
  const enhanced = b.log().find((e) => e.action === 'A+')
  const damage = enhanced.hits.find((h) => h.type === 'superBreak')
  close(damage.dmg, (base * 5.4 * 2.2 * 3.8 * 0.9) / 2, 0.051)
  close(enhanced.toughnessReduced, 162)
  close(b.state.enemy.toughness, 600 - 45 - 162 - 5 * 9 * 1.5)
  assert.equal(b.state.enemy.breaks, 0)
  assert.equal(b.state.sp, 3)
})

test('Dahlia retains the opening zone for exactly three turns and accepts prior ally setup actions', () => {
  const m = member(dahlia)
  m.policy.mode = 'basicOnly'
  const b = battle([m], {}, true)
  b.turn()
  close(b.unit().getBuff('dahlia:zone').remaining, 2)
  b.turn()
  close(b.unit().getBuff('dahlia:zone').remaining, 1)
  const before = b.state.byType.superBreak
  b.turn()
  close(b.state.byType.superBreak, before)
  assert.equal(b.unit().getBuff('dahlia:zone'), null)
  const supportFirst = battle(['1303', dahlia, rappa], {}, true)
  assert.equal(supportFirst.unit(1).custom.partner, 2)
})

test('Firefly implants trigger 20 per affected target, one 10% refund and one 30% SPD buff for either party order', () => {
  for (const team of [
    ['1310', dahlia],
    [dahlia, '1310'],
  ]) {
    const b = battle(team, { weak: [], count: 3, toughness: 1200 })
    const d = b.unit(team.indexOf(dahlia))
    const f = b.unit(team.indexOf('1310'))
    d.cast('skill')
    f.cast('ult')
    const energy = f.unit.energy
    const skill = f.skillOf('enhancedSkill')
    const attack = f.cast('enhancedSkill')
    close(attack.toughnessReduced, (skill.toughness.main + 2 * skill.toughness.adjacent) * 2 + 3 * 60)
    close(f.unit.energy, energy + skill.energyGain + 0.1 * f.member.energyMax)
    close(f.stats().bag.spdPct, 0.3)
    close(f.getBuff('dahlia:speed').remaining, 2)
    const next = f.cast('enhancedBasic')
    close(next.toughnessReduced, f.skillOf('enhancedBasic').toughness.main * 2)
  }
})

test('Xueyi accumulates adjacent reductions, with a six-stack cap on A6 overflow', () => {
  const b = battle([xueyi], { count: 3, toughness: 2400 })
  const x = b.unit()
  x.cast('skill')
  close(x.custom.karma, 4)
  x.addBuff({ key: 'test', stat: 'weaknessBreakEfficiency', value: 2 })
  x.cast('skill')
  close(x.custom.karma, 6)
  assert.equal(b.log().filter((e) => e.action === 'F').length, 1)
})

test('Sushang Swordplay gains from actual primary hits and stops at five', () => {
  const b = battle([member(sushang, 0, {}, '21010')], { alwaysBroken: true })
  const s = b.unit()
  s.cast('skill')
  close(s.getBuff('lc:swordplay').stacks, 2)
  s.cast('skill')
  s.cast('skill')
  close(s.getBuff('lc:swordplay').stacks, 5)
  close(s.stats().bag.dmgBonus, 0.4)
})

test('Sushang technique is AoE and Sword Stance never exceeds ten A4 stacks', () => {
  const b = battle([sushang], { alwaysBroken: true, count: 3 }, true)
  const s = b.unit()
  close(b.state.dmg, (3 * 0.8 * 1000) / 2)
  for (let i = 0; i < 12; ++i) s.cast('skill')
  close(s.custom.odds[10], 1)
  close(b.log().at(-1).hits.at(-1).dmg, (1000 * 1.25) / 2)
})
