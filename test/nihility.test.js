import test from 'node:test'
import assert from 'node:assert/strict'
import { DATA, defaultMember, OVERRIDES } from '../vendor/engine2/index.js'
import {
  buildContext,
  initialState,
  startBattle,
  castSkill,
  combatStats,
  applyEffect,
} from '../vendor/engine2/sim.js'
import { countDebuffs } from '../vendor/engine2/equipment.js'

function setup(ids, options = {}) {
  const team = ids.map((id) => ({
    ...defaultMember(id),
    relics: null,
    lightcone: null,
    statOverrides: { atk: 1000, critRate: 0, elementDmg: 0, energyRegen: 0 },
  }))
  Object.assign(team.at(-1), options.member)
  const cfg = {
    team,
    battle: { cycles: 3, startEnergyPct: 0, startSP: 5 },
    enemy: { level: 80, weak: [], res: { Imaginary: 0, Quantum: 0.2 }, spd: 100, ...options.enemy },
    options: { critMode: 'never', techniques: false },
  }
  const ctx = buildContext(DATA, cfg, OVERRIDES)
  const st = startBattle(initialState(ctx), ctx)
  const cast = (slot, i = ids.length - 1) =>
    castSkill(st, ctx, i, ctx.members[i].skills[slot], { basic: 'A', skill: 'E', ult: 'Q' }[slot])
  return { ctx, st, cast, stats: () => combatStats(st, ctx, ids.length - 1) }
}
const near = (v, want, eps = 1e-6) => assert.ok(Math.abs(v - want) < eps, v + ' != ' + want)
const find = (st, key) => st.enemy.debuffs.find((b) => b.stat === key)
test('Welt 4.2+ • five bounces, A4, five talent hits on pre-slowed enemy', () => {
  const { st, ctx, cast } = setup(['1004'])
  assert.equal(st.units[0].energy, 30)
  applyEffect(st, ctx, 0, { key: 'slowed', stat: 'slow', value: 0.1, target: 'enemy', duration: 2 })
  const skill = cast('skill')
  assert.equal(skill.energy, 60)
  near(skill.damage, (0.72 * 5 + 1 * 5 + 0.72 * 1.2) * 1000 * 0.5 * 0.9, 0.15)
  near(st.enemy.spdCur, 80)
})
test('Welt 4.2+ • Weightless and Imprisonment, 8 delays per enemy turn', () => {
  const { st, cast, stats } = setup(['1004'])
  const ult = cast('ult')
  assert.equal(ult.energy, 10)
  near(st.enemy.spdCur, 85)
  near(st.enemy.nextAv, 112 / 0.85)
  near(find(st, 'defShred').value, 0.4)
  assert.equal(countDebuffs(st), 2)
  for (let i = 0; i < 11; i++) cast('basic')
  near(st.enemy.nextAv, (112 + 8 * 4) / 0.85)
  near(stats().bag.dmgBonus, 1)
})
test('Welt • signature EHR/ATK bonuses expire at the end of the skill', () => {
  const { stats, cast } = setup(['1004'], {
    member: { lightcone: { id: '23004', superimposition: 1 }, statOverrides: {} },
  })
  const initial = stats()
  const hit = cast('skill').hits[0]
  assert.ok(hit.factors.base > initial.atk * 0.72)
  near(stats().atk, initial.atk)
  near(stats().effectHitRate, initial.effectHitRate)
})
test('Silver Wolf • implant first ally type, 13% general and 20% type shred once', () => {
  const { st, cast } = setup(['1004', '1006'])
  assert.equal(st.units[1].energy, 20)
  const e = cast('skill')
  near(e.hits[0].factors.res, 0.93)
  assert.equal(find(st, 'weak_Imaginary').remaining, 3)
  near(find(st, 'resShred_Imaginary').value, 0.2)
  const a = cast('basic', 0)
  near(a.hits[0].factors.res, 1.33)
  assert.equal(st.enemy.toughness, 130)
  cast('skill')
  assert.equal(st.enemy.debuffs.filter((b) => b.stat === 'resShred_Imaginary').length, 1)
})
test('Silver Wolf • no weakness RES discount against native weakness', () => {
  const { st, cast } = setup(['1006'], { enemy: { weak: ['Quantum'], res: { Quantum: 0 } } })
  const e = cast('skill')
  near(e.hits[0].factors.res, 1.13)
  assert.equal(find(st, 'resShred_Quantum'), undefined)
})
test('Silver Wolf • AoE ultimate applies 45% DEF reduction before the hit', () => {
  const { st, cast } = setup(['1006'], { enemy: { count: 3 } })
  const q = cast('ult')
  near(q.hits[0].factors.def, 1 / 1.55)
  // A6 converts one full ten percent of the innate 18% EHR into ATK.
  const atk = 1000 + 0.1 * 640.332
  near(q.hits[0].factors.base, 3.8 * atk)
  near(q.damage, (3.8 * atk * 0.8 * 0.9 * 3) / 1.55, 0.1)
  assert.equal(find(st, 'defShred').remaining, 3)
})
test('Incessant Rain applies a one-turn Aether Code only after attack', () => {
  const { st, cast } = setup(['1006'], { member: { lightcone: { id: '23007', superimposition: 1 } } })
  near(cast('basic').hits[0].factors.vulnerability, 1)
  near(find(st, 'vuln').value, 0.12)
  near(cast('basic').hits[0].factors.vulnerability, 1.12)
})
