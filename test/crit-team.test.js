import assert from 'node:assert/strict'
import { test } from 'node:test'
import { DATA, OVERRIDES, simulate } from '../vendor/engine2/index.js'
import {
  advance,
  applyDecision,
  buildContext,
  castSkill,
  combatStats,
  initialState,
  startBattle,
} from '../vendor/engine2/sim.js'

// References: https://www.prydwen.gg/star-rail/characters/{seele,bronya,tingyun,pela,sparkle,huohuo}
// No gear, no automatic conditional passives or techniques. Lv.80 vs Lv.80, intact
// toughness, zero RES, 0% CR. Arithmetic below is independent of engine formula.js.
const factor = 0.5 * 0.9
const close = (value, expected) => assert.ok(Math.abs(value - expected) < 0.055, value + ' vs ' + expected)

function setup(ids, settings = {}) {
  const config = {
    team: ids.map((id, i) => ({
      charId: String(id),
      level: 80,
      eidolon: settings.ranks?.[i] ?? 0,
      lightcone: null,
      relics: null,
      skillLevels: settings.levels?.[i] ?? {},
      statOverrides: { atk: 1000, critRate: 0, critDmg: 0.5, ...settings.stats?.[i] },
      policy: { mode: 'skillFirst', ultMode: 'asap', ...settings.policy?.[i] },
    })),
    enemy: {
      level: 80,
      count: 1,
      weak: [],
      allowBreak: false,
      spd: 70,
      res: { Quantum: 0, Thunder: 0, Wind: 0, Ice: 0 },
      ...settings.enemy,
    },
    battle: { cycles: 3, startSP: 3, startEnergyPct: 0, maxSP: 5, ...settings.battle },
    options: { ignoreConditions: true, techniques: false, ...settings.options },
  }
  const ctx = buildContext(DATA, config, OVERRIDES)
  const state = startBattle(initialState(ctx), ctx)
  const use = (i, slot) => castSkill(state, ctx, i, ctx.members[i].skills[slot], slot)
  const stats = (i) => combatStats(state, ctx, i)
  const act = () => {
    advance(state, ctx)
    assert.ok(state.pending)
    applyDecision(state, ctx, state.pending.options[0])
    return state.log.e
  }
  return { ctx, state, use, stats, act, config }
}

test('Seele Novaflare: no permanent Amplification, ultimate uses it immediately', () => {
  const { use, stats } = setup([1102])
  assert.equal(stats(0).elementDmg, 0)
  close(use(0, 'skill').damage, 1000 * 3.6 * factor)
  close(stats(0).spd, 115 * 1.25)
  close(use(0, 'ult').damage, 1000 * 7.2 * 1.8 * 1.25 * factor)
  close(use(0, 'skill').damage, 1000 * 3.6 * 1.8 * 1.25 * factor)
})

test('Seele: three turns after Ultimate, 20% basic advance; skill SPD stacks only at E2', () => {
  const { use, act, stats } = setup([1102], { policy: [{ mode: 'basicOnly' }] })
  use(0, 'ult')
  const hits = [act(), act(), act(), act()]
  for (const entry of hits.slice(0, 3)) close(entry.damage, 1000 * 1.8 * 1.25 * factor)
  close(hits[3].damage, 1000 * factor)
  close(hits[1].av, (10000 / stats(0).spd) * 1.8)
  for (const rank of [0, 2]) {
    const scene = setup([1102], { ranks: [rank] })
    scene.use(0, 'skill')
    scene.use(0, 'skill')
    close(scene.stats(0).spd, 115 * (rank === 2 ? 1.5 : 1.25))
  }
})

test('Seele: level-specific Novaflare scalings and E6 True DMG follow an actual Ultimate', () => {
  const scene = setup([1102], { levels: [{ skill: 1, ult: 1, talent: 1 }] })
  close(scene.use(0, 'skill').damage, 1000 * 1.8 * factor)
  close(scene.use(0, 'ult').damage, 1000 * 3.6 * 1.4 * 1.25 * factor)
  const { use, state } = setup([1102, 1106], { ranks: [6] })
  const ult = use(0, 'ult')
  assert.equal(state.byType.true, 0)
  use(1, 'basic')
  close(state.byType.true, ult.damage * 0.3)
})

test('Bronya: guaranteed Basic CRIT, 30% advance, team DMG +10% even without idealized conditions', () => {
  const { act } = setup([1101], { policy: [{ mode: 'basicOnly' }] })
  const first = act()
  close(first.damage, 1000 * 1.5 * (1 + 0.224 + 0.1) * factor)
  assert.equal(first.energy, 20)
  close(act().av, (10000 / 99) * 1.7)
})

test('Bronya: immediate second action for the carry, no self advance, E2 SPD after the action', () => {
  const { act, stats } = setup([1102, 1101], { ranks: [0, 2], stats: [{ spd: 135 }, { spd: 134 }] })
  const first = act(),
    support = act()
  assert.equal(first.charId, '1102')
  assert.equal(support.charId, '1101')
  close(stats(0).spd, 135 + 115 * 0.25)
  const second = act()
  assert.equal(second.charId, '1102')
  close(second.av, support.av)
  close(second.damage, 1000 * 3.6 * 1.76 * factor)
  close(stats(0).spd, 135 + 115 * 0.55)
  const solo = setup([1101])
  solo.act()
  close(solo.act().av, 20000 / 99)
})

test('Bronya: E4 follow-up requires Wind weakness, once per turn and only +5 Energy', () => {
  for (const weak of [[], ['Wind']]) {
    const { use, state } = setup([1101, 1102], { ranks: [4], enemy: { weak } })
    use(1, 'basic')
    use(1, 'basic')
    assert.equal(state.units[0].energy, weak.length * 5)
    close(state.byType.fua, weak.length * 1000 * 0.8 * (1 + 0.224 + 0.1) * factor)
  }
})

test('Tingyun: Benediction capped by the lower of ally base ATK and caster combat ATK percentages', () => {
  for (const atk of [500, 3000]) {
    const { use, stats } = setup([1202, 1102], { stats: [{ atk }] })
    use(0, 'skill')
    close(stats(1).atk, 1000 + Math.min(640.332 * 0.5, atk * 0.25))
    close(stats(0).spd, 112 * 1.2)
  }
})

test('Tingyun: both Lightning triggers use the buffed attacker, without inheriting Quantum or Skill DMG', () => {
  const { use, state } = setup([1202, 1102], { enemy: { res: { Thunder: 0.2, Quantum: 0 } } })
  use(0, 'skill')
  const carry = use(1, 'basic')
  close(carry.hits[1].dmg, 1250 * 0.4 * factor * 0.8)
  use(0, 'basic')
  close(state.units[1].dmg, 1250 * (1 + (0.4 + 0.6) * 0.8) * factor)
})

test('Tingyun: 5 Energy per turn scales with ERR, ultimate grants flat 50 (60 at E6)', () => {
  const { act, state } = setup([1202], { stats: [{ energyRegen: 0.2 }], policy: [{ mode: 'basicOnly' }] })
  assert.equal(state.units[0].energy, 0)
  close(act().energy, 30)
  close(act().energy, 60)
  for (const rank of [0, 6]) {
    const scene = setup([1202, 1102], { ranks: [rank], stats: [{}, { energyRegen: 0.4 }] })
    scene.use(0, 'ult')
    assert.equal(scene.state.units[1].energy, rank ? 60 : 50)
  }
})

test('Pela: no energy or DMG proc without a debuff. Exposed refunds once per attack, also against 3 enemies', () => {
  const { use, state, stats } = setup([1106, 1102], { enemy: { count: 3 } })
  close(stats(1).effectHitRate, 0.1)
  const basic = use(0, 'basic')
  close(basic.damage, 1000 * 1.224 * factor)
  assert.equal(basic.energy, 20)
  assert.equal(use(0, 'ult').energy, 15)
  close(use(0, 'basic').damage, (1000 * 1.424 * 0.9) / 1.6)
  assert.equal(state.units[0].energy, 45)
  close(use(1, 'basic').damage, (1000 * 0.9) / 1.6)
})

test('Sparkle Novaflare: SP cap, Figment on the current attack, 2-turn Dreamdiver, expanded Cipher', () => {
  const { ctx, state, use, stats } = setup([1306, 1102])
  assert.equal(ctx.battle.maxSP, 7)
  assert.equal(state.sp, 3)
  close(stats(1).atk, 1000 + 640.332 * 0.45)
  use(0, 'skill')
  close(stats(1).critDmg, 0.5 + 0.24 * 0.5 + 0.45)
  close(state.units[1].nextAv, 5000 / 115)
  const first = use(1, 'skill')
  close(first.damage, (1000 + 640.332 * 0.45) * 3.6 * 1.08 * 1.1 * factor)
  close(state.units[0].energy, 31)
  use(0, 'ult')
  assert.equal(state.sp, 7)
  close(use(1, 'skill').damage, (1000 + 640.332 * 0.45) * 3.6 * 1.3 * 1.1 * factor)
})

test('Sparkle: overflow is retained then spent at turn end, never above the legal SP maximum', () => {
  const { state, use, act } = setup([1306, 1102], { battle: { startSP: 3 } })
  use(0, 'ult')
  for (const expected of [7, 7, 6]) {
    act()
    assert.equal(state.sp, expected)
  }
})

test('Huohuo Novaflare: 30 Energy on entry, talent per turn and fixed 20% to other teammates only', () => {
  const { state, use, act, stats } = setup([1217, 1102], { stats: [{}, { energyRegen: 0.5 }] })
  close(state.units[0].energy, 30)
  act()
  close(state.units[0].energy, 32)
  const before = state.units[1].energy
  use(0, 'ult')
  close(state.units[1].energy - before, 24)
  close(stats(1).atk, 1000 + 0.4 * 640.332)
  close(stats(0).atk, 1000)
  close(state.units[0].energy, 7)
})

test('No opening techniques unless requested. Damage, energy and the action sequence repeat exactly', () => {
  const { config } = setup([1102, 1306, 1202, 1217])
  const run = simulate(config)
  const repeat = simulate(JSON.parse(JSON.stringify(config)))
  assert.deepEqual(repeat.timeline, run.timeline)
  assert.equal(run.maxSP, 7)
  assert.equal(run.timeline[0].sp, 2)
  assert.equal(run.timeline[0].action, 'E')
  assert.ok(run.timeline.every((row) => row.sp >= 0 && row.sp <= run.maxSP))
  const opener = simulate({ ...config, options: { ...config.options, techniques: true } })
  const firstSkill = opener.timeline.find((row) => row.action === 'E')
  assert.equal(firstSkill.sp, 5)
  assert.ok(firstSkill.damage > run.timeline[0].damage)
})

test('Seele Novaflare technique guarantees a critical hit without spending SP or displacing an attack technique', () => {
  const { config } = setup([1102], { options: { techniques: true } })
  const [opener] = simulate(config).timeline
  assert.equal(opener.action, 'T')
  assert.equal(opener.av, 0)
  assert.equal(opener.sp, 3)
  assert.equal(opener.energy, 0)
  close(opener.damage, 1000 * 3.6 * 1.8 * 1.25 * 1.5 * factor)
  const duo = setup([1102, 1106], { options: { techniques: true } })
  const timeline = simulate(duo.config).timeline
  assert.deepEqual(
    timeline.filter((row) => row.action === 'T').map((row) => row.charId),
    ['1106'],
  )
  close(timeline[0].damage, 1000 * 0.8 * 1.224 * factor)
  close(timeline.find((row) => row.charId === '1102').damage, (1000 * 3.6 * 0.9) / 1.8)
})

test('Pela technique reports a debuff to teammate reactions on the same attack', () => {
  const { config } = setup([1106, 1102], { options: { techniques: true } })
  const attacks = []
  const observer = {
    hooks: {
      onAnyAction(api) {
        attacks.push([api.code, api.debuffApplied])
      },
    },
  }
  const ctx = buildContext(DATA, config, { ...OVERRIDES, 1102: observer })
  startBattle(initialState(ctx), ctx)
  assert.deepEqual(attacks, [['T', true]])
})

test('A full opening cycle matches an independent calculation with level 80 E0 stats and no gear', () => {
  const { config } = setup([1102, 1101, 1202, 1106], {
    policy: [{}, {}, { mode: 'sequence', sequence: 'EAA' }, { mode: 'basicOnly' }],
    battle: { startEnergyPct: 0.5, cycles: 1 },
    enemy: { weak: ['Quantum', 'Thunder', 'Wind', 'Ice'], allowBreak: true, toughness: 540, spd: 100 },
  })
  for (const member of config.team) member.statOverrides = {}
  const result = simulate(config)
  assert.deepEqual(
    result.timeline.map((e) => [e.av, e.charId, e.action, e.sp, e.energy]),
    [
      [86.96, '1102', 'E', 2, 90],
      [89.29, '1202', 'E', 1, 100],
      [95.24, '1106', 'A', 2, 75],
      [100, null, 'enemy', 2, 0],
      [101.01, '1101', 'E', 1, 90],
      [101.01, '1102', 'E', 0, 120],
      [101.01, '1102', 'Q', 0, 5],
    ],
  )
  const atk = 640.332 * 1.28,
    blessed = atk + 529.2 * 1.28 * 0.25
  const crit = 1 + 0.05 * 0.74
  // The ready Ultimate is queued before the advanced turn loses Bronya's
  // 66%. Only the Quantum portion receives Seele's RES penetration.
  const damage = [
    atk * 3.6 * 1.1 * crit * factor,
    546.84 * 1.18 * 1.324 * 1.025 * factor,
    blessed * (3.6 + 0.4) * 1.76 * crit * factor,
    blessed * (7.2 * 1.25 + 0.4) * (1.9 + 0.66) * crit * factor,
  ]
  result.timeline.filter((e) => e.damage > 0).forEach((e, i) => close(e.damage, damage[i]))
  close(
    result.total,
    damage.reduce((sum, hit) => sum + hit, 0),
  )
})
