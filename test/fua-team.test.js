import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DATA, OVERRIDES, simulate } from '../vendor/engine2/index.js'
import {
  advance,
  applyDecision,
  buildContext,
  castSkill,
  combatStats,
  hookApi,
  initialState,
  logToArray,
  startBattle,
  ultReady,
} from '../vendor/engine2/sim.js'

// Neutral resistance, Lv80 versus Lv80, unbroken toughness. Strip panel
// bonuses to isolate combat effects. No enemy attacks or incoming energy.
const factor = 0.9 / 2
const close = (value, expected, epsilon = 0.055) =>
  assert.ok(Math.abs(value - expected) < epsilon, value + ' vs ' + expected)

function setup(ids, options = {}) {
  const config = {
    team: ids.map((id, i) => ({
      charId: String(id),
      level: 80,
      eidolon: options.ranks?.[i] ?? 0,
      lightcone: options.cones?.[i] ? { id: String(options.cones[i]), level: 80, superimposition: 1 } : null,
      relics: options.relics?.[i] ?? null,
      statOverrides: {
        atk: 1000,
        def: 1000,
        spd: 100,
        critRate: 0,
        critDmg: 0.5,
        elementDmg: 0,
        ...options.stats?.[i],
      },
      skillLevels: options.levels?.[i] ?? {},
      policy: { mode: 'basicOnly', ultMode: 'off', ...options.policy?.[i] },
    })),
    enemy: {
      level: 80,
      spd: 50,
      count: 1,
      allowBreak: false,
      weak: [],
      res: { Wind: 0, Physical: 0, Fire: 0, Imaginary: 0, Thunder: 0 },
      ...options.enemy,
    },
    battle: { cycles: 3, startSP: 3, startEnergyPct: 0, maxSP: 5, ...options.battle },
    options: { techniques: false, ...options.rules },
  }
  const ctx = buildContext(DATA, config, OVERRIDES)
  const state = startBattle(initialState(ctx), ctx)
  const use = (i, slot) =>
    castSkill(state, ctx, i, ctx.members[i].skills[slot], { basic: 'A', skill: 'E', ult: 'Q' }[slot])
  const stats = (i) => combatStats(state, ctx, i)
  const tick = () => advance(state, ctx)
  const act = () => {
    tick()
    assert.ok(state.pending)
    applyDecision(state, ctx, state.pending.options[0])
  }
  const rows = () => logToArray(state.log)
  return { ctx, config, state, use, stats, act, tick, rows }
}

test('Feixiao starts with 3 Aureus, Skill grants an independent follow-up, teammate attacks trigger one per turn', () => {
  const { ctx, state, use, act, rows } = setup([1220, 1304])
  assert.equal(state.units[0].energy, 3)
  const base = 1000 + ctx.members[0].panel._base.atk * 0.48
  close(use(0, 'skill').damage, 2 * base * factor)
  assert.equal(state.sp, 2)
  close(rows()[1].damage, 1.1 * base * 1.6 * factor)
  assert.equal(state.units[0].energy, 4)
  use(1, 'basic')
  use(1, 'basic')
  assert.equal(state.units[0].energy, 5.5)
  assert.equal(state.units[0].counts.F, 2)
  act()
  assert.equal(state.units[0].counts.F, 2)
  use(1, 'basic')
  assert.equal(state.units[0].counts.F, 3)
})

// https://hsr.keqingmains.com/q/feixiao-quickguide/ — Ult, hidden 13th point.
test('Feixiao ignores energy gifts, stores one Aureus above the visible 12 and spends 6 per ultimate', () => {
  const { state, ctx, use } = setup([1220, 1202], {
    battle: { startEnergyPct: 1 },
    policy: [{ ultMode: 'asap' }],
  })
  use(1, 'ult')
  assert.equal(state.units[0].energy, 3)
  for (let i = 0; i < 18; i++) use(1, 'basic')
  assert.equal(state.custom[1220].reserve, 0.5)
  for (let i = 0; i < 2; i++) use(1, 'basic')
  assert.equal(state.units[0].energy, 12)
  assert.equal(state.custom[1220].reserve, 1)
  assert.equal(ultReady(state, ctx, 0), true)
  use(0, 'ult')
  assert.equal(state.units[0].energy, 7)
  assert.equal(state.custom[1220].reserve, 0)
  use(0, 'ult')
  assert.equal(state.units[0].energy, 1)
  assert.equal(ultReady(state, ctx, 0), false)
})

// https://hsr.keqingmains.com/q/moze-quickguide/ — E1, standard team.
// The guide specifies relative speeds. Use concrete values on a neutral
// target and check both the first Moze ultimate and the resulting Feixiao Q.
test('KQM Moze team opens Robin → Moze → Aventurine → Feixiao with E1 Moze ready to ult by his first FUA', () => {
  const { state, act, rows, use } = setup([1220, 1223, 1309, 1304], {
    ranks: [0, 1, 0, 0],
    policy: [{ mode: 'skillFirst' }, { mode: 'skillFirst' }, { mode: 'skillFirst' }, {}],
    stats: [137, 112, 125, 138].map((spd) => ({ spd, def: 2500 })),
    battle: { startEnergyPct: 0.5 },
  })
  const energy = () => state.units.map((unit) => unit.energy)
  const checkpoints = [
    [2, 0, [3, 80, 115, 55]],
    [1, 8, [4, 114, 119, 55]],
    [2, 7, [4.5, 116, 121, 75]],
    [2, 4, [6.5, 120, 129, 75]],
  ]
  for (const [sp, charges, expected] of checkpoints) {
    act()
    assert.equal(state.sp, sp)
    assert.equal(state.custom[1223].charges, charges)
    assert.deepEqual(energy(), expected)
  }
  assert.deepEqual(
    rows()
      .filter((r) => ['A', 'E'].includes(r.action))
      .map((r) => [r.charId, r.av]),
    [
      ['1309', 60],
      ['1223', 62.5],
      ['1304', 72.46],
      ['1220', 72.99],
    ],
  )
  assert.equal(state.units[1].counts.F, 1)
  use(1, 'ult') // Q consumes the 6th charge, so both Q and Talent launch follow-ups.
  assert.equal(state.units[1].counts.F, 3)
  assert.deepEqual(energy(), [8, 31, 135, 75])
  const before = state.units[0].dmg
  use(0, 'ult')
  assert.deepEqual(energy(), [2, 33, 137, 75])
  // Skill trace ATK, 6 optimal hits + finisher, Robin E, talent, Prey, DEF + DR.
  const atk = 1000 + 0.48 * 601.524
  close(state.units[0].dmg - before, atk * (6 * 0.9 + 1.6) * (1 + 0.5 + 0.6) * 1.25 * factor)
})

test('Feixiao Q has six optimal 90% hits and one 160% finisher, no double counting, ignores weakness', () => {
  const { state, use } = setup([1220, 1112], {
    enemy: { allowBreak: true, toughness: 600 },
    stats: [{ critRate: 1 }],
  })
  const toughness = state.enemy.toughness
  const q = use(0, 'ult')
  assert.equal(q.hits.length, 7)
  close(state.units[0].dmg, 7000 * 1.86 * 1.5 * factor)
  assert.equal(toughness - state.enemy.toughness, 180)
  use(0, 'basic')
  assert.equal(toughness - state.enemy.toughness, 180)
  const e1 = setup([1220], { ranks: [1] })
  e1.use(0, 'ult')
  close(e1.state.dmg, 1000 * (0.9 * (1 + 1.1 + 1.2 + 1.3 + 1.4 + 1.5) + 1.6 * 1.5) * factor)
})

test('Feixiao E2 upgrades a follow-up from half to one Aureus, up to six such actions per turn', () => {
  const { use, state } = setup([1220, 1112], { ranks: [2] })
  use(1, 'basic')
  assert.equal(state.units[0].energy, 5) // Topaz basic + Feixiao follow-up
  for (let i = 0; i < 5; i++) use(1, 'basic')
  assert.equal(state.units[0].energy, 9.5)
})

test('Feixiao technique gives 1 Aureus plus half for the attack, guarantees CRIT and does not raise combat SPD', () => {
  const { rows, stats, state } = setup([1220], { rules: { techniques: true }, enemy: { count: 3 } })
  assert.equal(state.units[0].energy, 4.5)
  assert.equal(rows()[0].action, 'T')
  close(rows()[0].damage, 4000 * 3 * 1.5 * factor)
  close(stats(0).spd, 100)
})

test('Topaz basic and Skill benefit from Proof of Debt. Numby runs at 80 SPD with no automatic self-advance', () => {
  const { state, use, tick, rows } = setup([1112], { stats: [{ spd: 40 }] })
  close(use(0, 'basic').damage, 1000 * 1.5 * factor)
  tick()
  assert.deepEqual(
    rows()
      .filter((r) => r.action === 'F')
      .map((r) => r.av),
    [62.5, 187.5],
  )
  assert.equal(state.units[0].energy, 20)
  close(use(0, 'skill').damage, 1500 * 1.5 * factor)
  assert.equal(state.units[0].energy, 50)
  const fire = setup([1112], { enemy: { weak: ['Fire'] } })
  close(fire.use(0, 'basic').damage, 1000 * 1.5 * 1.15 * factor)
})

test('Enhanced Topaz Skill spends the first charge and advances Numby twice to consume the second immediately', () => {
  const { use, tick, rows, state } = setup([1112], { stats: [{ critRate: 1 }] })
  use(0, 'ult')
  close(use(0, 'skill').damage, 3000 * 1.75 * 1.5 * factor)
  tick()
  const extra = rows().filter((row) => row.action === 'F')
  assert.equal(extra.length, 1)
  assert.equal(extra[0].av, 0)
  close(extra[0].damage, 3000 * 1.75 * 1.5 * factor)
  assert.equal(state.units[0].energy, 5 + 30 + 2 * 10)
  assert.equal(state.sp, 2)
  close(use(0, 'skill').damage, 1500 * 1.5 * 1.5 * factor)
})

test('Topaz technique grants 60 energy once, after Numby on skill or autonomous turn, never her basic', () => {
  const { use, tick, state } = setup([1112], { rules: { techniques: true } })
  use(0, 'basic')
  assert.equal(state.units[0].energy, 20)
  use(0, 'skill')
  assert.equal(state.units[0].energy, 110)
  tick()
  assert.equal(state.units[0].energy, 110)
})

test('Robin first action at 75 AV. Skill gives 35 energy and lasts until the start of her third later turn', () => {
  const { state, act, stats, rows, tick } = setup([1309], {
    policy: [{ mode: 'sequence', sequence: 'EAA' }],
    battle: { cycles: 4 },
  })
  act()
  assert.equal(rows()[0].av, 75)
  assert.equal(state.units[0].energy, 35)
  act()
  assert.equal(state.units[0].energy, 57)
  act()
  close(stats(0).elementDmg, 0.5, 1e-6)
  tick()
  close(stats(0).elementDmg, 0, 1e-6)
})

test('Robin Concerto: 90 SPD independent countdown, one fixed critical hit per attack, cannot recast', () => {
  const { state, ctx, use, tick, stats, act } = setup([1309, 1304], {
    stats: [{ critDmg: 4, spd: 200 }, { spd: 50 }],
    policy: [{ ultMode: 'asap' }],
  })
  use(0, 'ult')
  close(stats(1).atk, 1428)
  assert.equal(state.units[1].nextAv, 0)
  act()
  close(state.units[0].dmg, 1428 * 1.2 * 2.5 * factor)
  assert.equal(state.units[0].energy, 7)
  const api = hookApi(state, ctx, 0)
  api.setEnergy(160)
  assert.equal(ultReady(state, ctx, 0), false)
  api.setEnergy(7)
  api.addBuff({ key: 'test:speed', stat: 'spd', value: 120 })
  tick()
  close(state.av, 10000 / 90)
  assert.equal(state.pending.unit, 0)
  close(stats(1).atk, 1000)
})

test('Aventurine has no free attacks, DEF grants 2% CRIT per full 100 beyond 1600, capped at 48%', () => {
  for (const [def, crit] of [
    [1699, 0],
    [1700, 0.02],
    [4000, 0.48],
    [4900, 0.48],
  ]) {
    const { stats, state, act } = setup([1304], { stats: [{ def }] })
    close(stats(0).critRate, crit, 1e-6)
    act()
    assert.equal(state.units[0].counts.F ?? 0, 0)
    assert.equal(state.units[0].energy, 20)
  }
})

test('Aventurine gains at most 3 Blind Bet from shielded ally follow-ups. Mean +4 ultimate enables a 7-hit attack', () => {
  const { state, use, rows } = setup([1304, 1112], {
    enemy: { count: 2, weak: ['Imaginary'], allowBreak: true, toughness: 1000 },
  })
  for (let i = 0; i < 5; i++) use(1, 'basic')
  assert.equal(state.units[0].counts.F ?? 0, 0)
  assert.equal(state.custom[1304].bet, 3)
  close(use(0, 'ult').damage, 2700 * factor)
  assert.equal(state.units[0].counts.F, 1)
  // Topaz's Proof of Debt affects one of the two equally likely recipients.
  close(rows().at(-1).damage, 7 * 250 * ((1.5 + 1) / 2) * factor)
  close(rows().at(-1).hits[0].portions[0], 1.5 / 2.5)
  close(rows().at(-1).toughnessReduced, 70)
  close(state.enemy.toughness, 1000 - 90 - 70 / 2)
  assert.equal(state.units[0].energy, 5 + 7)
  assert.equal(state.custom[1304].bet, 0)
})

test('Aventurine E1 shield bonuses expire with the recipient, refresh on Skill, E2 applies a real RES debuff', () => {
  const { state, use, stats, act } = setup([1304, 1309], {
    ranks: [2],
    stats: [{ spd: 50 }, { spd: 180 }],
  })
  close(stats(1).effectRes, 0.5, 1e-6)
  close(stats(1).critDmg, 0.9, 1e-6)
  for (let i = 0; i < 3; i++) act()
  close(stats(1).effectRes, 0, 1e-6)
  close(stats(1).critDmg, 0.7, 1e-6)
  use(0, 'skill')
  close(stats(1).effectRes, 0.5, 1e-6)
  use(0, 'basic')
  assert.ok(state.enemy.debuffs.some((d) => d.stat === 'resShred' && d.value === 0.12))
})

test('Moze cannot leave a solo team. With allies, 9 charges cause 3 follow-ups and only 1 SP refund', () => {
  const solo = setup([1223], { policy: [{ mode: 'skillFirst' }] })
  solo.act()
  assert.equal(solo.rows()[0].action, 'A')
  const { state, use, act, rows } = setup([1223, 1304], {
    policy: [{ mode: 'skillFirst' }],
    battle: { maxSP: 20 },
  })
  act()
  assert.equal(rows()[0].av, 70)
  assert.equal(state.sp, 2)
  for (let i = 0; i < 9; i++) use(1, 'basic')
  assert.equal(state.units[0].counts.F, 3)
  assert.equal(state.sp, 12)
  assert.equal(state.units[0].energy, 60)
  close(state.units[0].dmg, (1500 + 13 * 300 + 3 * 1600 * 1.25) * factor)
  assert.equal(
    state.enemy.debuffs.some((d) => d.stat === 'vuln_fua'),
    false,
  )
  close(state.units[0].nextAv, 150)
})

test('Luminflux stacks on launch, ignores DEF only for Ultimate damage and decays once at turn end', () => {
  const { state, stats, act, use } = setup([1220, 1304], {
    cones: [23031],
    policy: [{ mode: 'skillFirst' }],
  })
  close(stats(0).bag.defIgnore ?? 0, 0, 1e-6)
  act() // Skill's extra follow-up gains one stack, then the turn ends.
  close(stats(0).bag.defIgnore_ult ?? 0, 0, 1e-6)
  use(1, 'basic')
  close(stats(0).bag.defIgnore_ult, 0.27, 1e-6)
  const before = state.units[0].dmg
  use(0, 'ult')
  close(state.units[0].dmg - before, (stats(0).atk * 7 * 1.6 * 0.9) / (2 - 0.54))
})

test('Topaz signature Tame starts empty and raises allied CRIT DMG by 12% per stack up to two', () => {
  const { use } = setup([1112, 1304], { cones: [23016], stats: [{}, { critRate: 1 }] })
  close(use(1, 'basic').damage, 1000 * 1.5 * factor)
  for (const cd of [0.62, 0.74, 0.74]) {
    use(0, 'basic')
    close(use(1, 'basic').damage, 1000 * (1 + cd) * factor)
  }
})

test('Robin signature: five allied attacks stack 15% ERR, Concerto converts them into 48% ATK and 24% DMG', () => {
  const { ctx, use, stats, state, tick, act } = setup([1309, 1304], {
    cones: [23026],
    stats: [{}, { spd: 40 }],
  })
  for (let i = 0; i < 6; i++) use(1, 'basic')
  close(stats(0).energyRegen, 0.15, 1e-6)
  use(0, 'ult')
  close(stats(0).energyRegen, 0, 1e-6)
  const base = 1000 + ctx.members[0].panel._base.atk * 0.48
  const grant = base * 0.228 + 200
  close(stats(1).atk, 1000 + grant)
  close(stats(1).elementDmg, 0.24, 1e-6)
  act()
  close(state.units[0].dmg, (base + grant) * 1.2 * 2.5 * 1.24 * factor)
  tick()
  close(stats(1).atk, 1000)
  close(stats(1).elementDmg, 0, 1e-6)
})

test('Aventurine signature requires shield grant for CRIT DMG and his own follow-up for vulnerability', () => {
  const { use, stats, state } = setup([1304, 1112], { cones: [23023] })
  close(stats(0).critDmg, 0.9, 1e-6)
  for (let i = 0; i < 3; i++) use(1, 'basic')
  assert.equal(
    state.enemy.debuffs.some((d) => d.stat === 'vuln'),
    false,
  )
  use(0, 'ult')
  assert.ok(state.enemy.debuffs.some((d) => d.stat === 'vuln' && d.value === 0.1 && d.remaining === 2))
  close(use(1, 'basic').damage, 1000 * (1 + 0.5 + 0.1) * factor)
})

test('Moze ultimate spends one charge, triggers a free follow-up, and E1 grants 2 energy for both riders', () => {
  const { state, use, rows } = setup([1223, 1304], { ranks: [1] })
  assert.equal(state.units[0].energy, 20)
  use(0, 'skill')
  assert.equal(state.units[0].energy, 52)
  assert.equal(state.custom[1223].charges, 9)
  use(0, 'ult')
  assert.deepEqual(
    rows().map((r) => r.action),
    ['E', 'Q', 'F'],
  )
  assert.equal(state.custom[1223].charges, 8)
  assert.equal(state.units[0].energy, 5 + 2 + 10 + 2)
  assert.equal(state.sp, 3)
})

test('Four-character opening: independent 150 AV E0 calculation, attack order, Aureus and SP', () => {
  const { config } = setup([1220, 1112, 1309, 1304], {
    battle: { cycles: 1, startEnergyPct: 0.5 },
    enemy: { spd: 90 },
  })
  for (const [i, member] of config.team.entries()) {
    member.statOverrides = {}
    member.policy = { mode: i % 2 ? 'basicOnly' : 'skillFirst', ultMode: 'asap' }
  }
  const run = simulate(config)
  assert.deepEqual(
    run.timeline.map((e) => [e.av, e.charId, e.action, e.sp, e.energy]),
    [
      [70.09, '1309', 'E', 2, 115],
      [89.29, '1220', 'E', 1, 3.5],
      [89.29, '1220', 'F', 1, 4],
      [89.29, '1112', 'F', 1, 65],
      [89.29, '1220', 'F', 1, 5],
      [90.91, '1112', 'A', 2, 85],
      [94.34, '1304', 'A', 3, 75],
      [94.34, '1220', 'Q', 3, 0],
      [94.34, '1112', 'F', 3, 85],
      [111.11, null, 'enemy', 3, 0],
    ],
  )
  const fei = 601.524 * (1 + 0.28 + 0.48)
  const crit = 1 + 0.17 * (0.5 + 0.2)
  // The 60% talent buff starts with the first follow-up. Topaz's Proof
  // affects all follow-ups, including Feixiao's Ultimate, but not her Skill.
  const skill = fei * 2 * 1.5 * crit
  const follow = fei * (1.1 * 2 + 7) * 2.1 * (1 + 0.17 * 1.06) * 1.5
  const topaz = 620.928 * (1 + 2 * 1.5) * (1 + 0.224 + 0.5) * crit * 1.5
  const aventurine = 654.885 * 1.35 * 1.644 * (1 + 0.05 * 0.7)
  close(run.total, (skill + follow + topaz + aventurine) * factor)
  assert.deepEqual(simulate(config).timeline, run.timeline)
})

test('Robin E6 only enhances eight hits per Concerto. E2 adds one energy per allied attack', () => {
  const { use, state, rows } = setup([1309, 1304], { ranks: [6] })
  use(0, 'ult')
  for (let i = 0; i < 9; i++) use(1, 'basic')
  const extra = rows().filter((r) => r.charId === '1309' && r.action === 'custom')
  const per = (1000 + 243.2 + 230) * 1.296 * 1.24 * factor
  assert.equal(extra.length, 9)
  for (let i = 0; i < 8; i++) close(extra[i].damage, per * 7)
  close(extra[8].damage, per * 2.5)
  assert.equal(state.units[0].energy, 5 + 3 * 9)
})

test('Aventurine E4 adds DEF before his first follow-up, 3 extra bounces and 3 energy', () => {
  const { ctx, use, state, rows } = setup([1304, 1112], { ranks: [4] })
  for (let i = 0; i < 3; i++) use(1, 'basic')
  use(0, 'ult')
  close(rows().at(-1).damage, (1000 + ctx.members[0].panel._base.def * 0.4) * 10 * 0.25 * 1.5 * factor)
  assert.equal(state.units[0].energy, 15)
})

test('Mixed follow-up teams with hidden Moze and Numby have finite, repeatable timelines under auto search', () => {
  const { config } = setup([1220, 1112, 1309, 1223], {
    rules: { techniques: true, beamWidth: 4 },
    battle: { cycles: 4, startEnergyPct: 0.5 },
  })
  for (const m of config.team) m.policy = { mode: 'auto', ultMode: 'asap' }
  const run = simulate(config)
  assert.ok(run.total > 0 && Number.isFinite(run.total))
  assert.deepEqual(run.timeline, simulate(config).timeline)
  assert.ok(run.timeline.some((r) => r.charId === '1223' && r.action === 'F'))
  assert.ok(run.timeline.some((r) => r.charId === '1112' && r.action === 'F'))
  assert.ok(run.timeline.some((r) => r.charId === '1309' && r.action === 'Q'))
  for (const [i, r] of run.timeline.entries()) {
    assert.ok(r.av >= (run.timeline[i - 1]?.av ?? 0) && r.av <= run.totalAV)
    assert.ok(r.sp >= 0 && r.sp <= run.maxSP)
    assert.ok(Number.isFinite(r.damage))
  }
})
