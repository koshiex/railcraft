import assert from 'node:assert/strict'
import { test } from 'node:test'
import { advance } from '../vendor/engine2/sim.js'
import { base, close, setup } from '../test-support/battle.js'

// Independent arithmetic. Equal levels, 1000 ATK, unbroken, no innate RES.
// https://www.prydwen.gg/star-rail/characters/himeko/
// https://hsr.keqingmains.com/the-herta/
// https://hsr.keqingmains.com/q/jade-quickguide/
const fuas = (logs, id) => logs().filter((e) => e.action === 'F' && e.charId === String(id))
const breaking = { weak: ['Fire', 'Ice'], allowBreak: true, toughness: 30 }

test('Himeko begins with one charge but gains none from simply taking turns', () => {
  const { act, logs, st, stats } = setup([1003])
  close(stats().critRate, 0.15)
  for (let n = 0; n < 3; n++) act()
  assert.equal(st.custom[1003].charge, 1)
  assert.equal(fuas(logs, 1003).length, 0)
  close(st.units[0].energy, 90)
})

test('Himeko responds to an ally breaking an elite but a single normal break is insufficient', () => {
  for (const elite of [false, true]) {
    const { cast, logs, st } = setup([1003, 1013], { enemy: { ...breaking, elite } })
    cast('basic', 1)
    assert.equal(st.enemy.breaks, 1)
    assert.equal(st.custom[1003].charge, elite ? 0 : 2)
    assert.equal(fuas(logs, 1003).length, Number(elite))
    if (elite) close(fuas(logs, 1003)[0].damage, 1400 * 0.5)
    close(st.units[0].energy, elite ? 10 : 0)
  }
})

test('Himeko E4 adds one charge on Skill break and E1 gives two turns of SPD', () => {
  const { cast, logs, st, stats } = setup([1003], {
    gear: [{ eidolon: 4 }],
    enemy: { ...breaking, elite: false },
  })
  cast('skill')
  assert.equal(fuas(logs, 1003).length, 1)
  assert.equal(st.custom[1003].charge, 0)
  close(stats().bag.spdPct, 0.2)
  close(st.units[0].energy, 40)
})

test('Himeko E6 adds exactly two random 40% Ultimate hits, without fictitious kill energy', () => {
  const { cast, logs, st } = setup([1003], { gear: [{ eidolon: 6 }], enemy: { count: 3 } })
  cast('ult')
  close(logs()[0].damage, base * 2.484 * (3 + 2 * 0.4))
  close(st.units[0].energy, 5)
})

test('Himeko loses A6 after taking HP damage and only benefits from Burn after application', () => {
  const { cast, logs, st, stats, ctx } = setup([1003], {
    options: { ignoreConditions: false },
    enemy: { spd: 150, incoming: { target: 'all', hpLoss: 0.25, energy: 0 } },
  })
  cast('skill')
  close(logs()[0].damage, base * 2)
  assert.equal(st.enemy.dots.length, 1)
  cast('skill')
  close(logs()[1].damage, base * 2 * 1.2)
  advance(st, ctx)
  close(stats().critRate, 0)
  close(st.byType.dot, base * 0.3)
})

test('Herta needs a configured HP threshold. Full health grants +20% and A2 +25% on Skill', () => {
  const { act, logs, st } = setup([1013], { enemy: { count: 5 } })
  act()
  close(logs()[0].damage, base * 5 * 1.45)
  assert.equal(fuas(logs, 1013).length, 0)
  close(st.units[0].energy, 30)
})

test('Herta crosses 50% only once, five simultaneous spins count as one follow-up, each returns 5 Energy', () => {
  const { cast, logs, st } = setup([1013], { enemy: { count: 5, maxHp: 1200 } })
  cast('skill')
  assert.equal(fuas(logs, 1013).length, 1)
  close(fuas(logs, 1013)[0].damage, base * 0.4 * 5 * 5)
  close(st.units[0].energy, 55)
  cast('skill')
  close(logs().at(-1).damage, base * 5)
  assert.equal(fuas(logs, 1013).length, 1)
})

test('Herta reacts to a teammate crossing exact half HP and E1 adds damage only at low HP', () => {
  const { cast, logs, st, stats } = setup([1013, 1003], {
    gear: [{ eidolon: 2 }],
    enemy: { count: 1, maxHp: 900 },
  })
  cast('basic', 1)
  assert.equal(fuas(logs, 1013).length, 1)
  close(stats().critRate, 0.03)
  cast('basic')
  close(st.byType.additional, base * 0.4)
  close(st.units[0].energy, 25)
})

test('Night on the Milky Way grants ATK per enemy and activates the damage bonus only on break', () => {
  const { cast, stats } = setup([1003], {
    gear: [{ lightcone: { id: '23000', superimposition: 1, level: 80 } }],
    enemy: { ...breaking, count: 4 },
  })
  close(stats().bag.atkPct - setup([1003]).stats().bag.atkPct, 0.36)
  close(stats().bag.dmgBonus ?? 0, 0)
  cast('skill')
  close(stats().bag.dmgBonus, 0.3)
})

test('The Herta attacks 1, then up to 3, then up to 5 targets at 70% and gains fixed Energy', () => {
  for (const n of [1, 2, 3, 4, 5]) {
    const { cast, logs, st } = setup([1401], { enemy: { count: n }, stats: [{ energyRegen: 0.2 }] })
    cast('skill')
    close(logs()[0].damage, base * 0.7 * (1 + Math.min(3, n) + n))
    close(st.units[0].energy, 30 * 1.2 + 3 * n)
    assert.deepEqual(st.custom[1401].interpretation, [28, ...Array(n - 1).fill(2)])
  }
})

test('The Herta and a second Erudition unit grant team CRIT DMG, a 9 Energy floor, +4 primary stacks per ally attack', () => {
  const { cast, st, stats } = setup([1401, 1013, 1314], { stats: [{ energyRegen: 0.25 }] })
  close(stats().critDmg, 1.3)
  close(stats(1).critDmg, 1.3)
  cast('skill', 2)
  close(st.units[0].energy, 0)
  cast('basic', 1)
  close(st.units[0].energy, 9)
  assert.deepEqual(st.custom[1401].interpretation, [30])
  assert.equal(st.custom[1401].answer, 30)
})

test('The Herta stacks affect the final hit only, with double Interpretation in double Erudition', () => {
  const { cast, st, logs } = setup([1401, 1013], { enemy: { count: 5 } })
  for (let i = 0; i < 4; i++) cast('skill', 1)
  assert.equal(st.custom[1401].interpretation[0], 42)
  cast('ult')
  const afterUlt = st.custom[1401].answer
  const e = st.units[0].energy
  close(e, 20)
  assert.equal(st.custom[1401].inspiration, 1)
  close(st.units[0].nextAv, 0)
  cast('enhancedSkill')
  const hits = logs().at(-1).hits
  const normalized = hits.map((h) => ((h.factors.base * h.factors.rolls) / hits[0].factors.base) * 0.8)
  close(
    normalized.reduce((a, b) => a + b, 0),
    9 * 0.8 + 5 * 0.4 + 42 * (0.16 + 4 * 0.08),
  )
  close(hits[0].factors.bonus, 1.5)
  assert.equal(st.custom[1401].inspiration, 0)
  assert.equal(st.custom[1401].interpretation[0], 1)
  assert.ok(st.custom[1401].answer >= afterUlt)
})

test('The Herta E1 calculates 63 stacks at cap, E2 grants one opening E+ and 35% advance', () => {
  const { act, cast, st, logs } = setup([1401], { gear: [{ eidolon: 2 }] })
  for (let i = 0; i < 16; i++) cast('basic')
  act('E+')
  assert.equal(st.custom[1401].inspiration, 0)
  assert.equal(st.custom[1401].interpretation[0], 15)
  close(logs().at(-1).damage, base * (0.8 * 3 + 0.4 + 0.08 * 63) * 1.5)
  close(st.units[0].nextAv, 165)
  cast('ult')
  assert.equal(st.custom[1401].inspiration, 2)
})

test('The Herta Answer caps at 99, E6 single enemy Ultimate gains 400% and 20% RES PEN', () => {
  const { cast, st, logs, stats } = setup([1401, 1013], { gear: [{ eidolon: 6 }] })
  for (let i = 0; i < 30; i++) cast('basic', 1)
  assert.equal(st.custom[1401].answer, 99)
  cast('ult')
  close(logs().at(-1).hits[0].factors.base / stats().atk, 2.2 + 0.99 + 4)
  close(logs().at(-1).hits[0].factors.res, 1.2)
  assert.equal(st.custom[1401].answer, 99)
})

test('Scholar empowers one Skill after ult, Veil returns SP only for 140+ Energy', () => {
  const gear = [{ lightcone: { id: '23037', superimposition: 1, level: 80 }, relics: { set4: '122' } }]
  const { cast, logs, st } = setup([1401], { gear, sp: 2 })
  cast('ult')
  close(st.sp, 3)
  close(logs()[0].hits[0].factors.bonus, 1 + 0.2 + 0.6)
  cast('enhancedSkill')
  close(logs()[1].hits[0].factors.bonus, 1 + 0.2 + 0.6 + 0.25)
  cast('skill')
  close(logs()[2].hits[0].factors.bonus, 1 + 0.2 + 0.6)
  const other = setup([1013], { gear, sp: 2 })
  other.cast('ult')
  close(other.st.sp, 2)
})

test('Jade starts half an action earlier and Debt Collector lasts three Jade turns', () => {
  const { act, stats, st, logs } = setup([1314, 1013], { stats: [{}, { spd: 1 }], cycles: 6 })
  close(st.units[0].nextAv, 50)
  act('E')
  close(logs()[0].damage, 0)
  close(stats(1).spd, 31)
  act('A')
  act('A')
  act('E')
  assert.deepEqual(
    logs().map((e) => e.action),
    ['E', 'A', 'A', 'E'],
  )
  close(st.sp, 4)
  close(stats(1).spd, 31)
})

test('Jade charges by distinct targets, spends 8 on a follow-up and its own follow-up never adds charges', () => {
  const { cast, stats, st, logs } = setup([1314, 1013], { enemy: { count: 5 } })
  cast('skill')
  const atk = stats().atk
  cast('skill', 1)
  close(st.byType.additional, atk * 0.25 * 5 * 0.45)
  close(st.custom[1013].hpRatio, 0.98)
  assert.equal(st.custom[1314].charge, 5)
  cast('basic')
  assert.equal(fuas(logs, 1314).length, 1)
  assert.equal(st.custom[1314].charge, 0)
  close(st.units[0].energy, 30 + 20 + 10)
  close(stats().critDmg, 0.5 + 10 * 0.024)
  close(st.byType.fua, stats().atk * 1.2 * 5 * 0.45)
})

test('Jade Ultimate enhances exactly two follow-ups from 120% to 200%', () => {
  const { cast, logs } = setup([1314, 1013], { enemy: { count: 4 } })
  cast('skill')
  cast('ult')
  for (let i = 0; i < 5; i++) cast('skill', 1)
  const fu = fuas(logs, 1314)
  assert.deepEqual(
    fu.map((f) => f.hits.length),
    [5, 5, 4],
  )
  assert.deepEqual(
    fu.map((f) => f.energy),
    [15, 25, 35],
  )
})

test('Jade E1 gains three single-target charges per Collector attack and E2 activates at 15 assets', () => {
  const { cast, st, stats, logs } = setup([1314, 1013], { gear: [{ eidolon: 2 }] })
  cast('skill')
  for (let i = 0; i < 3; i++) cast('basic', 1)
  assert.equal(st.custom[1314].charge, 1)
  close(fuas(logs, 1314)[0].hits[0].factors.bonus, 1.32)
  close(stats().critRate, 0)
  for (let i = 0; i < 5; i++) cast('basic', 1)
  close(stats().critRate, 0.18)
})

test('Jade self-collection consumes no HP, gives no SPD and adds the damage once', () => {
  const { cast, stats, st } = setup([1314])
  cast('skill')
  cast('basic')
  close(st.custom[1314].hpRatio ?? 1, 1)
  close(stats().spd, 100)
  close(st.byType.additional, stats().atk * 0.25 * 0.45)
})

const weaknesses = ['Physical', 'Fire', 'Ice', 'Thunder', 'Wind']
const implanted = (st) =>
  new Set(st.enemy.debuffs.filter((b) => b.stat.startsWith('weak_')).map((b) => b.stat))
test('Anaxa performs 5 bounces with 6 Energy each, 10+4×5 toughness and 20% Skill DMG per enemy', () => {
  const { cast, logs, st, stats } = setup([1405], {
    enemy: { weak: ['Wind'], allowBreak: true, toughness: 300 },
  })
  close(stats().critDmg, 1.9)
  cast('skill')
  assert.equal(logs().length, 1)
  assert.equal(logs()[0].hits.length, 5)
  close(st.enemy.toughness, 210)
  close(st.units[0].energy, 30)
  assert.equal(implanted(st).size, 5)
  close(logs()[0].hits[0].factors.base, 700)
  close(logs()[0].hits[0].factors.bonus, 1.2)
  close(logs()[0].hits[0].factors.def, 1 / (2 - 0.04))
  close(logs()[0].hits[4].factors.def, 1 / (2 - 0.2))
  close(logs()[0].hits[4].factors.bonus, 1.5)
})

test('Anaxa follows up once against disclosed targets. Costs one SP and returns 60 Energy for two Skills', () => {
  const { cast, logs, st } = setup([1405], { enemy: { weak: weaknesses } })
  cast('skill')
  assert.deepEqual(
    logs().map((e) => e.skillId),
    ['140502', '140502'],
  )
  close(st.sp, 4)
  close(st.units[0].energy, 60)
  close(logs()[1].hits[0].factors.def, 1 / (2 - 0.28))
  cast('basic')
  close(st.sp, 5)
  close(st.units[0].energy, 120)
  assert.deepEqual(
    logs()
      .slice(-2)
      .map((e) => e.skillId),
    ['140501', '140502'],
  )
})

test('Anaxa bounce hits all five different targets, without applying five weaknesses to one', () => {
  const { cast, stats, logs, st } = setup([1405, 1401], {
    enemy: { count: 5, weak: ['Wind'], allowBreak: true, toughness: 300 },
  })
  cast('skill')
  assert.equal(implanted(st).size, 1)
  close(st.enemy.toughness, 270)
  close(stats().critDmg, 1.3)
  close(stats(1).bag.dmgBonus, 0.5)
  close(st.units[1].energy, 15)
  for (const hit of logs()[0].hits) {
    close(hit.factors.bonus, 2.5)
    close(hit.factors.def, 1 / (2 - 0.04))
  }
})

test('Sublimation grants 7 weaknesses before ult damage, ending when the enemy turn starts', () => {
  const { cast, logs, st, ctx } = setup([1405], { enemy: { spd: 120 } })
  cast('ult')
  assert.equal(implanted(st).size, 7)
  close(logs()[0].hits[0].factors.def, 1 / (2 - 0.28))
  close(logs()[0].hits[0].factors.bonus, 1.3)
  advance(st, ctx)
  assert.equal(implanted(st).size, 1)
  close(st.units[0].energy, 35)
})

test('Anaxa E1 refunds one SP once, debuffs DEF and grants only the first refund on a free Skill', () => {
  const { cast, logs, st } = setup([1405], { gear: [{ eidolon: 1 }], enemy: { weak: weaknesses }, sp: 1 })
  cast('skill')
  close(st.sp, 1)
  close(logs()[0].hits[0].factors.def, 1 / (2 - 0.2 - 0.16))
  cast('skill')
  close(st.sp, 0)
  assert.equal(logs().length, 4)
})

test('Anaxa E6 combines both Erudition effects, E2 RES shred and ×1.3 independent multiplier', () => {
  const { cast, logs, stats, st } = setup([1405], { gear: [{ eidolon: 6 }] })
  assert.equal(implanted(st).size, 1)
  close(stats().critDmg, 1.9)
  cast('basic')
  const f = logs()[0].hits[0].factors
  close(f.final, 1.3)
  close(f.bonus, 1.5)
  close(f.res, 1.2)
})

test('Life Should Be Cast to Flames grants 10 turn-start Energy and tests for an actual implant', () => {
  const { act, logs, st } = setup([1405], {
    gear: [{ lightcone: { id: '23041', level: 80, superimposition: 1 } }],
  })
  act()
  close(st.units[0].energy, 30 + 10 + 30)
  close(logs()[0].hits[0].factors.def, 1 / (2 - 0.12))
  close(logs()[0].hits[0].factors.bonus, 1.2)
  close(logs()[0].hits[1].factors.bonus, 1.8)
})

test('The Herta removes 5 toughness per ring. Neighbours keep DR until their first hit in ring two', () => {
  const { cast, logs } = setup([1401], {
    enemy: { allowBreak: true, weak: ['Ice'], toughness: 15, count: 3 },
  })
  cast('skill')
  const hits = logs()[0].hits.filter((h) => h.type === 'skill')
  assert.deepEqual(
    hits.map((h) => h.factors.toughness),
    [0.9, 1, 0.9, 1],
  )
  assert.deepEqual(
    logs()[0]
      .hits.filter((h) => h.type === 'break')
      .map((h) => h.position),
    [0, 1, 2],
  )
})

test('The Herta E+ hits the central enemy four times but rolls critical damage once per final target', () => {
  const { act, logs } = setup([1401], { gear: [{ eidolon: 2 }], enemy: { count: 5 } })
  act()
  const hits = logs()[0].hits
  assert.equal(
    hits.reduce((sum, h) => sum + h.factors.rolls, 0),
    1 + 3 + 5 + 5,
  )
  close(hits.at(-2).factors.base, 1000 * (0.4 + 0.08 * 42))
  close(hits.at(-1).factors.base, 1000 * (0.4 + 0.04 * 42))
})

test('Combat state does not advance Herta across 50% if a DoT alone pushed the enemy below the threshold', () => {
  const { cast, ctx, st, logs } = setup([1003, 1013], {
    enemy: { maxHp: 1000, spd: 120 },
    options: { ignoreConditions: false },
  })
  cast('basic')
  advance(st, ctx)
  close(st.dmg, 450 + 135)
  cast('basic')
  assert.equal(fuas(logs, 1013).length, 0)
})

test('Himeko counts simultaneous normal enemy breaks and Grand Duke restacks per target hit', () => {
  const { cast, st, stats, logs } = setup([1003], {
    gear: [{ relics: { set4: '115' } }],
    enemy: { ...breaking, elite: false, count: 3 },
  })
  const noDuke = stats().bag.atkPct
  cast('ult')
  assert.equal(fuas(logs, 1003).length, 1)
  assert.equal(st.custom[1003].charge, 0)
  close(stats().bag.atkPct - noDuke, 8 * 0.06)
})

test('Jade and Herta count a five-spin attack as 5 distinct targets, not 25 extra targets', () => {
  const { cast, st, logs } = setup([1314, 1013], { enemy: { maxHp: 1200, count: 5 } })
  cast('skill')
  cast('skill', 1)
  assert.equal(fuas(logs, 1013).length, 1)
  assert.equal(fuas(logs, 1314).length, 1)
  assert.equal(st.custom[1314].charge, 2)
  close(st.custom[1013].hpRatio, 0.96)
})

test('Jade at E6 doubles her own charge while Debt Collector exists and cannot consume the other ally HP on a self attack', () => {
  const { cast, st, stats } = setup([1314, 1013], { gear: [{ eidolon: 6 }], enemy: { count: 3 } })
  cast('skill')
  cast('basic')
  assert.equal(st.custom[1314].charge, 6)
  close(st.custom[1013].hpRatio ?? 1, 1)
  close(stats().bag.resPen_Quantum, 0.2)
})

test('Anaxa implants expire after three enemy turns if not refreshed', () => {
  const { cast, ctx, st } = setup([1405], { enemy: { spd: 310 } })
  cast('basic')
  assert.equal(implanted(st).size, 1)
  advance(st, ctx)
  assert.equal(st.enemy.turns, 3)
  assert.equal(implanted(st).size, 0)
  assert.deepEqual(st.custom[1405].implants, [{}])
})

test('Anaxa counts off-target bounces in total toughness without treating them as primary hits', () => {
  const { st, cast } = setup([1405], {
    enemy: { count: 5, allowBreak: true, toughness: 300, weak: ['Wind'] },
  })
  const entry = cast('skill')
  close(st.enemy.toughness, 270)
  close(entry.toughnessReduced, 30 + 4 * 15)
})
