import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DATA, defaultMember, simulate, createEngine } from '../vendor/engine2/index.js'
import { buildContext, combatStats, initialState, startBattle, applyEffect } from '../vendor/engine2/sim.js'
const solo = (speed = 134, id = '1105') => ({
  team: [
    {
      ...defaultMember(id),
      lightcone: null,
      relics: null,
      statOverrides: { spd: speed },
      policy: { mode: 'basicOnly', ultMode: 'off' },
    },
  ],
  battle: { cycles: 1, startSP: 3, startEnergyPct: 0.5 },
  enemy: { level: 80, weak: [], allowBreak: false },
  options: { techniques: false },
})
const me = (r) => r.timeline.filter((x) => x.charId)
test('KQM • first MoC window takes 150 AV, next ones 100 each', () => {
  assert.equal(me(simulate(solo(133))).length, 1)
  assert.deepEqual(
    me(simulate(solo(134))).map((x) => x.av),
    [74.63, 149.25],
  )
  const cfg = solo(161)
  cfg.battle.cycles = 2
  assert.equal(me(simulate(cfg)).length, 4)
})
test('sequence EAA repeats, no available SP means basic; ult disabled even on horizon', () => {
  const cfg = solo(160)
  cfg.battle = { cycles: 3, startEnergyPct: 1, startSP: 0 }
  cfg.team[0].policy = { mode: 'sequence', sequence: 'EAA', ultMode: 'off' }
  assert.deepEqual(
    me(simulate(cfg)).map((x) => [x.action, x.sp]),
    [
      ['A', 1],
      ['A', 2],
      ['A', 3],
      ['E', 2],
      ['A', 3],
    ],
  )
})
test('automatic search respects a teammate with ultimate disabled', () => {
  const cfg = solo()
  cfg.battle.startEnergyPct = 1
  cfg.team.push({ ...defaultMember('1002'), policy: { mode: 'auto', ultMode: 'auto' } })
  assert.equal(simulate(cfg).rotation['1105'], 'A A')
})
test('party hooks run once per turn and see actual SP spend', () => {
  const calls = []
  const hooks = {
    onBattleReady() {
      calls.push('ready')
    },
    onAnyTurnStart() {
      calls.push('turn')
    },
    onAnyActionStart({ actor, spCost }) {
      calls.push([actor, spCost])
    },
    onAnyTurnEnd() {
      calls.push('end')
    },
  }
  const cfg = solo(100)
  cfg.team[0].policy.mode = 'skillFirst'
  createEngine(DATA, { 1105: { hooks } }).simulate(cfg)
  assert.deepEqual(calls, ['ready', 'turn', [0, 1], 'end'])
})
test('entering combat does not assume all techniques were used', () => {
  const cfg = solo(105, '1002')
  const without = simulate(cfg).total
  cfg.options.techniques = true
  assert.ok(simulate(cfg).total > without)
})
test('panel override for elemental damage reaches direct damage calculation', () => {
  const cfg = solo(100)
  cfg.team[0].statOverrides.elementDmg = 0
  const d = simulate(cfg).total
  cfg.team[0].statOverrides.elementDmg = 1
  assert.ok(Math.abs(simulate(cfg).total - 2 * d) < 0.2)
})
function stats(set2, overrides = {}, args = {}) {
  const cfg = solo(100, args.lightcone ? '1002' : '1008')
  Object.assign(cfg.team[0], { relics: { set2 }, statOverrides: overrides }, args)
  const ctx = buildContext(DATA, cfg, {})
  const st = startBattle(initialState(ctx), ctx)
  return {
    get: () => combatStats(st, ctx, 0),
    buff: (stat, value) => applyEffect(st, ctx, 0, { stat, value, key: stat, target: 'self' }),
  }
}
test('Glamoth checks live speed and selects the proper damage tier', () => {
  const s = stats('311', { spd: 134.99 })
  assert.equal(s.get().bag.dmgBonus || 0, 0)
  s.buff('spd', 0.01)
  assert.equal(s.get().bag.dmgBonus, 0.12)
  s.buff('spd', 25.01)
  assert.equal(s.get().bag.dmgBonus, 0.18)
})
test('Arena and Talia thresholds', () => {
  assert.equal(stats('309', { critRate: 0.699 }).get().bag.dmgBonus_skill || 0, 0)
  assert.equal(stats('309', { critRate: 0.7 }).get().bag.dmgBonus_skill, 0.2)
  assert.equal(stats('307', { spd: 144 }).get().breakEffect, 0.16)
  assert.equal(stats('307', { spd: 145 }).get().breakEffect, 0.36)
})
test('In the Night gives only one stack at 119 SPD', () => {
  const s = stats(null, { spd: 119 }, { lightcone: { id: '23001', superimposition: 1 } })
  assert.equal(s.get().bag.dmgBonus_skill, 0.06)
})
test('Super Break works on a broken target even without physical weakness', () => {
  const cfg = solo(100)
  cfg.team[0].extraBuffs = [{ stat: 'superBreak', value: 1 }]
  cfg.enemy.alwaysBroken = true
  cfg.enemy.res = { Physical: 0 }
  assert.ok(simulate(cfg).byType.superBreak > 1800)
})
test('Iron Cavalry uses separate 150/250% BE thresholds', () => {
  const f = (be) => stats(null, { breakEffect: be }, { relics: { set4: '119' } }).get().bag
  assert.equal(f(1.499).defIgnore_break || 0, 0)
  assert.equal(f(1.5).defIgnore_break, 0.1)
  assert.equal(f(2.49).defIgnore_superBreak || 0, 0)
  assert.equal(f(2.5).defIgnore_superBreak, 0.15)
})
test('Genius 4p has only 10% DEF ignore without quantum weakness', () => {
  assert.equal(stats(null, {}, { relics: { set4: '108' } }).get().bag.defIgnore, 0.1)
})
test('Past Self in Mirror restores 10 unscaled energy to everyone just once per wave', () => {
  const cfg = solo()
  cfg.team[0] = {
    ...defaultMember('1009'),
    relics: null,
    lightcone: { id: '23019', superimposition: 1 },
    statOverrides: { energyRegen: 0.5 },
  }
  cfg.team.push({ ...defaultMember('1105'), relics: null, lightcone: null })
  cfg.battle.startEnergyPct = 0
  const ctx = buildContext(DATA, cfg, {})
  const st = startBattle(initialState(ctx), ctx)
  assert.deepEqual(
    st.units.map((u) => u.energy),
    [10, 10],
  )
})
test('Whereabouts does not grant vulnerability before first Break DMG', () => {
  const cfg = solo(160, '1008')
  Object.assign(cfg.team[0], {
    lightcone: { id: '23025', superimposition: 1 },
    extraBuffs: [{ stat: 'superBreak', value: 1 }],
  })
  cfg.enemy.alwaysBroken = true
  cfg.enemy.spd = 80
  const hits = me(simulate(cfg))
    .map((x) => x.hits.find((h) => h.note === '超击破')?.dmg)
    .filter(Boolean)
  assert.ok(Math.abs(hits[1] / hits[0] - 1.24) < 0.001)
})
test('extra action has no separate turn counter or tick', () => {
  const hooks = {
    onAction({ phase, custom, extraTurn }) {
      if (phase === 'after' && !custom.used) {
        custom.used = true
        extraTurn()
      }
    },
    onTurnStart() {
      starts++
    },
    onAnyTurnEnd() {
      ends++
    },
  }
  let starts = 0,
    ends = 0
  const r = createEngine(DATA, { 1105: { hooks } }).simulate(solo(100))
  assert.deepEqual(
    me(r).map((x) => x.av),
    [100, 100],
  )
  assert.deepEqual([starts, ends], [1, 1])
})
test('only one offensive technique can open the fight', () => {
  const cfg = solo()
  cfg.team = ['1106', '1301', '1310'].map(defaultMember)
  cfg.options.techniques = true
  const ctx = buildContext(DATA, cfg, {})
  assert.equal(ctx.openingActor, 2)
})
test('no crit mode and action receipts separate critical and defence factors', () => {
  const cfg = solo(100)
  cfg.team[0].statOverrides = { spd: 100, atk: 1000, critRate: 0.5, critDmg: 2, elementDmg: 0 }
  cfg.enemy.res = { Physical: 0 }
  cfg.options.critMode = 'never'
  const r = me(simulate(cfg))[0]
  assert.equal(r.damage, 450)
  assert.equal(r.hits[0].factors.def, 0.5)
  assert.equal(r.hits[0].factors.crit, 1)
  assert.equal(r.hits[0].factors.base, 1000)
})
test('responses appear after the initiating attack and DoT ticks notify observers', () => {
  const cfg = solo(110, '1103')
  cfg.battle.cycles = 2
  cfg.team[0].policy.mode = 'skillFirst'
  let ticks = 0,
    actions = 0
  const watcher = {
    hooks: {
      onAnyAction({ deal }) {
        deal({ mult: 0.1, dmgType: 'additional' })
      },
      onAttackResolved() {
        actions++
      },
      onDotDamage() {
        ticks++
      },
    },
  }
  const r = createEngine(DATA, { 1103: watcher }).simulate(cfg)
  assert.equal(me(r)[0].action, 'E')
  assert.ok(actions > 0)
  assert.ok(ticks > 0)
})
test('Resolution marks a fresh attack once and only reapplies after enemy action', () => {
  const cfg = solo(200, '1106')
  cfg.team[0].lightcone = { id: '21015', superimposition: 5 }
  cfg.enemy.spd = 80
  const events = []
  const hooks = {
    onAnyAction({ debuffApplied }) {
      events.push(debuffApplied)
    },
  }
  createEngine(DATA, { 1106: { hooks } }).simulate(cfg)
  assert.deepEqual(events, [true, false, true])
})
test('Prisoner set counts active DoTs and caps at three', () => {
  const cfg = solo(133, '1008')
  cfg.team[0].relics = { set4: '116' }
  const ctx = buildContext(DATA, cfg, {})
  const state = startBattle(initialState(ctx), ctx)
  for (const count of [0, 1, 2, 3, 4]) {
    state.enemy.dots = Array(count).fill({})
    assert.equal(combatStats(state, ctx, 0).bag.defIgnore || 0, Math.min(count, 3) * 0.06)
  }
})
test('Pioneer checks current debuff count, separates Ashen Roast from its DoT and doubles for the wearer', () => {
  const cfg = solo(120, '1008')
  cfg.team[0].relics = { set4: '117' }
  const ctx = buildContext(DATA, cfg, {})
  const st = startBattle(initialState(ctx), ctx)
  const live = () => combatStats(st, ctx, 0)
  const rate = DATA.characters['1008'].base.critRate
  const cd = live().critDmg
  assert.equal(live().bag.dmgBonus ?? 0, 0)
  assert.ok(Math.abs(live().critRate - rate - 0.04) < 1e-5)
  applyEffect(st, ctx, 0, { key: 'jq:ash', stat: 'vuln', value: 0.15, target: 'enemy', duration: 2 })
  st.enemy.dots.push({ key: 'jq:burn:0', position: 0 })
  assert.equal(live().bag.dmgBonus, 0.12)
  assert.equal(live().critDmg, cd)
  applyEffect(st, ctx, 0, { key: 'test:2', stat: 'vuln', value: 0.15, target: 'enemy' })
  assert.ok(Math.abs(live().critDmg - cd - 0.16) < 1e-6)
  applyEffect(st, ctx, 0, { key: 'test:3', stat: 'vuln', value: 0.15, target: 'enemy' })
  assert.ok(Math.abs(live().critDmg - cd - 0.24) < 1e-6)
  assert.ok(Math.abs(live().critRate - rate - 0.08) < 1e-5)
})

// Prydwen, Feixiao A4, Inert Salsotto, Duran, 4.7 Elation cones.
import { hitDamage, castSkill } from '../vendor/engine2/sim.js'
test('hybrid FUA receives both types but Salsotto grants at most 15%', () => {
  const cfg = solo()
  Object.assign(cfg.team[0], { relics: { set2: '306' }, statOverrides: { critRate: 0.6 } })
  const ctx = buildContext(DATA, cfg)
  const st = startBattle(initialState(ctx), ctx)
  const hit = { mult: 1, target: 'single', scaling: 'atk', dmgType: 'ult' }
  const regular = hitDamage(st, ctx, 0, hit).total
  const hybrid = () => hitDamage(st, ctx, 0, { ...hit, asFua: true }).total
  assert.equal(hybrid(), regular)
  applyEffect(st, ctx, 0, { key: 'followup', stat: 'vuln_fua', value: 0.2, target: 'enemy' })
  assert.ok(Math.abs(hybrid() / regular - 1.2) < 1e-6)
})
test('Duran counts teammates’ FUA once each, max 5, +25% crit damage only at cap', () => {
  const cfg = solo()
  cfg.team[0].relics = { set2: '315' }
  cfg.team.push({ ...defaultMember('1106'), relics: null, lightcone: null })
  const ctx = buildContext(DATA, cfg)
  const st = startBattle(initialState(ctx), ctx)
  const follow = {
    ...ctx.members[1].skills.basic,
    hits: [{ target: 'single', mult: 1, scaling: 'atk', dmgType: 'basic', asFua: true }],
  }
  const stats = () => combatStats(st, ctx, 0)
  const cd = stats().critDmg
  for (let i = 1; i <= 6; i++) {
    castSkill(st, ctx, 1, follow, 'A')
    assert.equal(stats().bag.dmgBonus_fua, Math.min(5, i) * 0.05)
    assert.ok(Math.abs(stats().critDmg - cd - (i >= 5 ? 0.25 : 0)) < 1e-6)
  }
})
test('Upon the First Echo of Aha raises base speed before percentages', () => {
  const cfg = solo(100, '1511')
  Object.assign(cfg.team[0], {
    lightcone: { id: '23065', superimposition: 1 },
    statOverrides: {},
    relics: { set2: '329' },
  })
  const m = buildContext(DATA, cfg).members[0]
  assert.equal(m.panel._base.spd, 106)
  assert.equal(m.panel.spd, 106 * (1 + m.panel._bag.spdPct) + (m.panel._bag.spd ?? 0))
})
test('Dazzled by a Flowery World SP bonus follows Elation count and caps at 3', () => {
  const cfg = solo()
  cfg.team = []
  for (const [index, id] of ['1501', '1506', '1503', '1511'].entries()) {
    cfg.team.push({
      ...defaultMember(id),
      lightcone: index === 0 ? { id: '23053', superimposition: 1 } : null,
    })
    assert.equal(buildContext(DATA, cfg).battle.maxSP, 5 + Math.min(3, index + 1))
  }
})
test('Elation multipliers account for all crittable damage', () => {
  const cfg = solo()
  cfg.team[0].statOverrides = { critRate: 0.5, critDmg: 1.2, elation: 0.3 }
  const ctx = buildContext(DATA, cfg)
  const st = startBattle(initialState(ctx), ctx)
  const hit = hitDamage(
    st,
    ctx,
    0,
    {
      mult: 0.4,
      count: 2,
      scaling: 'elation',
      dmgType: 'elation',
      joke: 10,
      amplification: 0.2,
      finalMultiplier: 0.8,
    },
    0,
  )
  const f = hit.factors
  assert.equal(f.chance, 0.5)
  assert.equal(f.crit, 1.6)
  assert.ok(
    Math.abs(
      f.base * f.bonus * f.crit * f.def * f.res * f.vulnerability * f.toughness * f.rolls * f.final -
        hit.total,
    ) < 1e-6,
  )
})
test('instant extra turn takes priority over simultaneous natural turn', () => {
  const order = []
  const hooks = {
    onBattleStart(api) {
      api.addTimer({ id: 'elationExtra:1', av: 100, spd: 100 })
    },
    onTimer() {
      order.push('bonus')
    },
    onTurnStart() {
      order.push('actor')
    },
  }
  createEngine(DATA, { 1105: { hooks } }).simulate(solo(100))
  assert.deepEqual(order, ['bonus', 'actor'])
})
test('energy notifications use the scaled pre-cap amount and skip custom meters', () => {
  const calls = []
  const hooks = {
    onEnergyGain({ actor, amount }) {
      calls.push([actor, amount])
    },
  }
  const cfg = solo(100)
  cfg.battle.startEnergyPct = 1
  cfg.team[0].statOverrides.energyRegen = 0.2
  cfg.team.push({ ...defaultMember('1407'), relics: null, lightcone: null })
  const ctx = buildContext(DATA, cfg, { 1105: { hooks } })
  const st = startBattle(initialState(ctx), ctx)
  calls.length = 0
  applyEffect(st, ctx, 0, { target: 'team', stat: 'energyFlat', value: 5 })
  castSkill(st, ctx, 0, ctx.members[0].skills.basic, 'A')
  assert.deepEqual(calls, [
    [0, 6],
    [0, 24],
  ])
  assert.equal(st.units[0].energy, ctx.members[0].energyMax)
})
test('onActionResolved observes nonattacking skills and precedes follow-ups', () => {
  const order = []
  const hooks = {
    onActionResolved({ code, isAttack }) {
      order.push([code, isAttack])
    },
    onAttackResolved({ code }) {
      order.push([code])
    },
  }
  const cfg = solo(100, '1101')
  const ctx = buildContext(DATA, cfg, { 1101: { hooks } })
  const st = startBattle(initialState(ctx), ctx)
  castSkill(st, ctx, 0, ctx.members[0].skills.skill, 'E')
  castSkill(st, ctx, 0, ctx.members[0].skills.basic, 'A')
  assert.deepEqual(order, [['E', false], ['A', true], ['A']])
})
test('Poet • -8% base speed and mutually exclusive pre-battle crit thresholds', () => {
  const cfg = solo()
  cfg.team[0].relics = { set4: '124' }
  cfg.team[0].statOverrides = {}
  const m = buildContext(DATA, cfg).members[0]
  assert.equal(m.panel.spd, m.panel._base.spd * 0.92)
  for (const [spd, bonus] of [
    [94.9, 0.32],
    [95, 0.2],
    [109.9, 0.2],
    [110, 0],
  ]) {
    const s = stats(null, { spd, critRate: 0 }, { relics: { set4: '124' } })
    assert.equal(s.get().critRate, bonus)
    s.buff('spd', 30)
    assert.equal(s.get().critRate, bonus)
  }
})
