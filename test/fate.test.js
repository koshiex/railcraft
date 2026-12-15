import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advance, hookApi } from '../vendor/engine2/sim.js'
import { base, close, setup } from '../test-support/battle.js'

// https://www.prydwen.gg/star-rail/characters/saber/
// https://www.prydwen.gg/star-rail/characters/gilgamesh/
test('Saber begins at a minimum of 60% Energy, 20% extra CRIT Rate and one core', () => {
  const { st, stats } = setup([1014])
  close(st.units[0].energy, 216)
  assert.equal(st.custom[1014].cores, 1)
  close(stats().critRate, 0.2)
  close(stats().critDmg, 0.54)
  const withTech = setup([1014], { start: 0.75, options: { techniques: true } })
  close(withTech.st.units[0].energy, 270)
  assert.equal(withTech.st.custom[1014].cores, 3)
  close(withTech.stats().critDmg, 0.62)
})

test('Saber gains 3 cores from a normal Skill and 3 more and +60% DMG from each ally Ultimate', () => {
  const { cast, logs, st, stats } = setup([1014, 1013])
  cast('skill')
  close(logs()[0].damage, base * 1.5)
  close(st.units[0].energy, 246)
  close(stats().critDmg, 0.5 + 0.16 + 0.5)
  cast('ult', 1)
  assert.equal(st.custom[1014].cores, 7)
  close(stats().bag.dmgBonus, 0.6)
})

test('Mana Burst advances immediately and restores SP when a teammate action makes all cores sufficient', () => {
  const { cast, logs, st, ctx } = setup([1014, 1013], { start: 330 / 360, sp: 1 })
  cast('ult', 1)
  close(st.units[0].nextAv, 0)
  close(st.sp, 2)
  cast('skill')
  close(logs()[1].damage, base * (1.5 + 0.14 * 4) * 1.6)
  close(st.units[0].energy, 360)
  close(st.custom[1014].overflow, 32)
  assert.equal(st.custom[1014].cores, 0)
  cast('ult')
  close(st.units[0].energy, 37)
  close(st.custom[1014].overflow, 0)
  assert.equal(st.custom[1014].cores, 3)
  advance(st, ctx)
  assert.deepEqual(
    st.pending.options.map((o) => o.action.slot),
    ['enhancedBasic'],
  )
})

test('Saber ult has ten bounces with 40+10×2 toughness and self-triggers her Talent', () => {
  const { cast, logs, st } = setup([1014], {
    start: 1,
    enemy: { allowBreak: true, toughness: 300, weak: ['Wind'] },
  })
  cast('ult')
  close(st.byType.ult, base * (2.8 + 10 * 1.1) * 1.6)
  assert.equal(logs()[0].hits.length, 11)
  close(st.enemy.toughness, 120)
  close(st.units[0].energy, 5)
})

test('Saber next Basic after Ultimate is forced and scales with 1/2/3 enemies, then normal choices return', () => {
  for (const [count, mult] of [
    [1, 3.7],
    [2, 3],
    [3, 1.5],
  ]) {
    const { cast, act, logs, st } = setup([1014], { enemy: { count }, sp: 2 })
    cast('ult')
    act('A+')
    close(logs()[1].damage, base * mult * count * 1.6)
    close(st.sp, 3)
    close(st.units[0].energy, 35)
    assert.equal(st.custom[1014].cores, 6)
    assert.equal(act().action, 'E')
  }
})

test('Saber E6 banks 200 excess, then grants 300 fixed once on the first and each fourth Ultimate', () => {
  const { cast, st, ctx } = setup([1014], { gear: [{ eidolon: 6 }], start: 1 })
  const api = hookApi(st, ctx, 0)
  api.gainEnergy(250)
  close(st.custom[1014].overflow, 200)
  cast('ult')
  close(st.units[0].energy, 360)
  close(st.custom[1014].overflow, 145)
  cast('ult')
  close(st.units[0].energy, 150)
  for (const e of [5, 305]) {
    api.setEnergy(360)
    cast('ult')
    close(st.units[0].energy, e)
  }
})

test('A Thankless Coronation restores 36 fixed Energy, 80% ATK at S1, and high-Energy ornament grants 32%', () => {
  const gear = [{ lightcone: { id: '23045', level: 80, superimposition: 1 }, relics: { set2: '328' } }]
  const { cast, st, stats } = setup([1014], { gear, stats: [{ energyRegen: 0.2 }] })
  close(stats().bag.dmgBonus, 0.32)
  const prior = stats().bag.atkPct ?? 0
  cast('ult')
  close(stats().bag.atkPct - prior, 0.8)
  close(st.units[0].energy, 42)
})

test('Gilgamesh initially uses only Basic, unlocks permanent zero-cost Skill at 10 Interest and clears current stacks', () => {
  const { cast, act, st, stats } = setup([1509, 1013], { stats: [{}, { spd: 20 }] })
  assert.equal(act().action, 'A')
  for (let i = 0; i < 10; i++) cast('basic', 1)
  assert.equal(st.custom[1509].interest, 10)
  close(stats().critDmg, 0.5 + 1.2 + 0.25 * 6)
  const sp = st.sp
  assert.equal(act().action, 'E')
  close(st.sp, sp)
  close(stats().bag.defIgnore, 0.3)
  close(st.custom[1509].interest, 0)
  assert.equal(act().action, 'E')
})

test('Gilgamesh scales each ally by their own maximum Energy and takes 30% of actual ult cost without ERR', () => {
  const { cast, stats, st } = setup([1509, 1014, 1013, 1302], { stats: [{ energyRegen: 0.2 }] })
  for (const [i, bonus] of [1.2, 1.2, 0.2, 0.6].entries()) {
    close(stats(i).critDmg, 0.5 + bonus + (i === 1 ? 0.04 : 0))
  }
  cast('ult', 1)
  close(st.units[0].energy, 108)
  assert.equal(st.custom[1509].interest, 3)
  close(stats().bag.dmgBonus_ult, 0.4)
})

test('Gilgamesh and Saber launch ONE joint follow-up at 8 attacks and double only the next Saber ult', () => {
  const { cast, logs, st, stats } = setup([1509, 1014])
  for (let i = 0; i < 8; i++) cast('basic', 0)
  const joint = logs().filter((e) => e.action === 'F')
  assert.equal(joint.length, 1)
  assert.equal(st.custom[1509].tally, 0)
  assert.equal(st.custom[1509].interest, 3)
  close(st.units[1].energy, 336)
  const hits = joint[0].hits
  close(hits.find((h) => h.charId === '1509').factors.base, 4 * stats(0).atk)
  close(hits.find((h) => h.charId === '1014').factors.base, 6 * stats(1).atk)
  cast('ult', 1)
  close(logs().at(-1).hits[0].factors.final, 2)
  cast('ult', 1)
  close(logs().at(-1).hits[0].factors.final, 1)
})

test('Gilgamesh E1 shares 30% DEF ignore, grants 60% personal ATK and restores 40 fixed Energy', () => {
  const { cast, stats, st } = setup([1509, 1013], { gear: [{ eidolon: 1 }] })
  const before = stats().bag.atkPct
  cast('skill')
  close(stats(1).bag.defIgnore, 0.3)
  close(stats().bag.atkPct - before, 0.6)
  close(st.units[0].energy, 70)
})

test('Gilgamesh E6 boosts 10 bounces by 80 points each and spends Golden Rule on Ultimate', () => {
  const { cast, logs, stats, st } = setup([1509, 1013], { gear: [{ eidolon: 6 }] })
  for (let i = 0; i < 4; i++) cast('ult', 1)
  assert.equal(st.custom[1509].gold, 3)
  close(stats(1).bag.resPen, 0.2)
  cast('ult')
  const hits = logs().at(-1).hits
  assert.equal(hits.length, 11)
  close(hits[0].factors.base / stats().atk, 4.4)
  close(hits[1].factors.base / stats().atk, 1.1 + 0.8)
  close(st.custom[1509].gold, 0)
})

// https://www.prydwen.gg/star-rail/characters/archer/
// https://www.prydwen.gg/star-rail/characters/rin-tohsaka/
test('Archer raises the SP limit by 2; a repeated Skill spends 2 each and stacks +100% up to twice', () => {
  const { act, ctx, st, logs } = setup([1015], { cycles: 6 })
  assert.equal(ctx.battle.maxSP, 7)
  st.sp = 7
  act()
  act()
  act()
  assert.deepEqual(
    logs().map((e) => e.damage),
    [base * 3.6, base * 3.6 * 2, base * 3.6 * 3],
  )
  close(st.sp, 1)
  close(st.units[0].energy, 90)
  assert.equal(st.units[0].turns, 1)
  assert.equal(act().action, 'A')
  assert.equal(st.units[0].turns, 2)
})

test('Archer initial charge triggers one 200% follow-up on an ally attack, refunds SP and checks A6', () => {
  const { cast, st, logs, stats } = setup([1015, 1013], { sp: 4 })
  cast('skill', 1)
  cast('skill', 1)
  const fua = logs().filter((e) => e.action === 'F')
  assert.equal(fua.length, 1)
  close(fua[0].damage, base * 2)
  close(st.units[0].energy, 5)
  close(st.sp, 3)
  close(stats().critDmg, 0.5 + 1.2)
  cast('ult')
  close(logs().at(-1).damage, base * 10)
  assert.equal(st.custom[1015].charge, 2)
})

test('Archer E1 recovers 2 SP on his third Skill, E6 increases stack limit and gives Skill 20% DEF ignore', () => {
  const { act, logs, st } = setup([1015], { gear: [{ eidolon: 6 }] })
  for (let i = 0; i < 4; i++) act()
  assert.equal(st.units[0].turns, 1)
  close(st.sp, 0)
  close(logs()[3].hits[0].factors.bonus, 1 + 3 * 1.08)
  close(logs()[3].hits[0].factors.def, 1 / 1.8)
})

test('Rin shares 150% ATK and 15% Quantum PEN with Archer, contributes two extra SP capacity', () => {
  const { stats, ctx, st } = setup([1508, 1015, 1013])
  assert.equal(ctx.battle.maxSP, 9)
  assert.equal(st.custom[1508].gems, 20)
  close(stats().bag.resPen_Quantum, 0.15)
  close(stats(1).bag.resPen_Quantum, 0.15)
  close(stats(2).bag.resPen_Quantum ?? 0, 0)
  close(stats().bag.atkPct - setup([1508]).stats().bag.atkPct, 0)
  close(stats(1).bag.atkPct - (setup([1015]).stats().bag.atkPct ?? 0), 1.5)
})

test('Rin enhanced Skill spends SP down to two, earns both talent and conversion Gems and returns the remainder', () => {
  const { act, st, stats, logs } = setup([1508], { sp: 5, enemy: { count: 3 } })
  act('E+')
  close(st.sp, 2)
  assert.equal(st.custom[1508].gems, 2)
  close(st.units[0].energy, 30)
  close(st.byType.skill, stats().atk * 0.9 * (3 + 9) * 0.45 * 1.15)
  assert.equal(logs()[0].hits.length, 10)
  assert.equal(act().action, 'E')
})

test('Rin activates her joint attack exactly once before her turn resets, extending Archer to four shots from 5 SP', () => {
  const { act, st, logs } = setup([1015, 1508], { stats: [{ spd: 180 }, { spd: 20 }], sp: 5 })
  for (let i = 0; i < 4; i++) act()
  const joint = logs().filter((e) => e.action === 'F')
  assert.equal(joint.length, 1)
  assert.equal(joint[0].skillId, '150805')
  assert.deepEqual(joint[0].hits.map((h) => h.charId).sort(), ['1015', '1508'])
  assert.equal(st.units[0].turns, 1)
  close(st.sp, 1)
  assert.equal(st.custom[1508].gems, 20 + 8 + 4)
  close(st.units[0].energy, 120)
  close(st.units[1].energy, 10)
})

test('Rin E1 stores and exhausts Shadow Gems without spending real gems or SP', () => {
  const { act, st, logs } = setup([1508], { gear: [{ eidolon: 1 }], options: { techniques: true } })
  act()
  assert.equal(st.custom[1508].shadow, 39)
  assert.equal(st.custom[1508].gems, 0)
  close(st.sp, 2)
  st.sp = 5
  act()
  close(st.sp, 5)
  assert.equal(st.custom[1508].shadow, 0)
  assert.equal(st.custom[1508].gems, 0)
  assert.deepEqual(
    logs().map((e) => e.hits.length),
    [14, 14],
  )
})

test('Rin E2 grants the team 1.30× final Skill damage, and E6 has a separate 24-Gem and extra-turn effect', () => {
  const { cast, st, logs } = setup([1508, 1013], { gear: [{ eidolon: 6 }], sp: 2 })
  cast('skill', 1)
  close(logs()[0].hits[0].factors.final, 1.3)
  const before = st.custom[1508].gems
  cast('ult')
  close(st.custom[1508].gems - before, 12 + 24 + 1)
  assert.equal(st.units[0].custom.extraTurn, true)
  close(st.sp, 2)
})

test('Rin Ultimate deals 600% primary and 200% to each other target with 20% vulnerability', () => {
  const { cast, stats, st } = setup([1508], { enemy: { count: 5 } })
  cast('ult')
  close(st.byType.ult, stats().atk * (6 + 2 * 4) * 0.45 * 1.15 * 1.2)
  close(st.sp, 6)
})

test('Archer S1 checks the new SP limit and stacks ATK only after each shot', () => {
  const gear = [{ lightcone: { id: '23046', level: 80, superimposition: 1 } }]
  const { stats, act, logs } = setup([1015], { gear })
  const previous = setup([1015]).stats().bag.atkPct ?? 0
  close(stats().bag.atkPct - previous, 0.4)
  const start = stats().atk
  act()
  close(logs()[0].hits[0].factors.base / start, 3.6)
  close(stats().bag.atkPct - previous, 0.5)
  act()
  close(stats().bag.atkPct - previous, 0.6)
})

test('Flickering Stars grants 20% DEF ignore for the second shot and 72% Skill DMG to Rin at four SP in one turn', () => {
  const gear = [{}, { lightcone: { id: '23061', level: 80, superimposition: 1 } }]
  const { act, logs, stats } = setup([1015, 1508], { gear, stats: [{ spd: 170 }, { spd: 20 }] })
  act('E')
  act('E')
  const shots = logs().filter((e) => e.skillId === '101502')
  close(shots[0].hits[0].factors.def, 1 / 2)
  close(shots[1].hits[0].factors.def, 1 / (2 - 0.2))
  close(stats(1).bag.dmgBonus_skill, 0.72)
  close(stats(0).bag.defIgnore, 0.2)
})

test('I Am As You Behold shares 24% CRIT DMG, grants 10% ERR and 0.2% Ult DMG per spent Energy', () => {
  const gear = [{ lightcone: { id: '23062', level: 80, superimposition: 1 } }]
  const { cast, stats, logs } = setup([1509, 1013], { gear })
  close(stats(1).critDmg, 0.5 + 0.2 + 0.24)
  close(stats().energyRegen, 0.1)
  cast('ult')
  close(logs()[0].hits[0].factors.bonus, 1 + 0.002 * 360)
  close(stats().bag.dmgBonus_ult ?? 0, 0)
})

test('Gilgamesh receives only 27 Energy when Argenti uses 90 rather than 180', () => {
  const { st, ctx } = setup([1509, 1302], { start: 0.5, policy: [{}, { ultMode: 'asap' }] })
  advance(st, ctx)
  close(st.units[0].energy, 180 + 90 * 0.3)
})

test('Rin stops at 33 bounces and cannot use up preserved gems from a Shadow Gem Skill', () => {
  const { st, act, logs } = setup([1508], { sp: 0 })
  st.custom[1508].gems = 150
  act('E+')
  assert.equal(logs()[0].hits.length, 34)
  close(st.custom[1508].gems, 51)
  close(st.sp, 0)
})

test('Rin tracks only actual SP transfers, including capped teammate refunds and distinct actor CRIT DMG', () => {
  const { st, ctx, stats } = setup([1508, 1013], { sp: 5 })
  const ally = hookApi(st, ctx, 1)
  ally.gainSP(100)
  close(st.sp, 7)
  assert.equal(st.custom[1508].gems, 22)
  close(stats(1).critDmg, 0.5 + 0.7)
  close(stats().critDmg, 0.5)
  ally.gainSP(100)
  assert.equal(st.custom[1508].gems, 22)
})

test('Saber can repeat Mana Burst only after the forced enhanced basic', () => {
  const { st, ctx, cast } = setup([1014, 1013], { sp: 0, start: 330 / 360 })
  cast('ult', 1)
  close(st.sp, 1)
  cast('ult', 1)
  close(st.sp, 1)
  cast('skill')
  cast('ult')
  cast('enhancedBasic')
  const api = hookApi(st, ctx, 0)
  api.gainEnergy(250)
  close(st.sp, 2)
})

test('Archer has a firm 5-shot cap and Joint Follow-Up is re-enabled by the end of Rin’s actual turn', () => {
  const { st, ctx, act, logs } = setup([1015, 1508], {
    stats: [{ spd: 160 }, { spd: 115 }],
    gear: [{ eidolon: 1 }],
  })
  st.sp = ctx.battle.maxSP
  for (let k = 0; k < 5; k++) act('E')
  assert.equal(st.units[0].turns, 1)
  assert.equal(logs().filter((e) => e.action === 'F').length, 1)
  assert.equal(st.custom[1508].jointUsed, true)
  act('E+')
  assert.equal(st.custom[1508].jointUsed, false)
})
