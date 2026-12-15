// https://www.prydwen.gg/star-rail/characters/tingyun-fugue
// https://www.prydwen.gg/star-rail/characters/boothill
// https://hsr.keqingmains.com/q/lingsha-quickguide/
// The engine's toughness units are 3 times those displayed in game.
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
} from '../vendor/engine2/sim.js'

const fugue = '1225',
  boothill = '1315',
  lingsha = '1222',
  mei = '1303'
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

function battle(heroes, { techniques = false, startSP = 3, enemy = {} } = {}) {
  const ctx = buildContext(
    DATA,
    {
      team: heroes.map((id) => (typeof id === 'string' ? member(id) : id)),
      options: { techniques, critMode: 'never' },
      battle: { cycles: 5, startSP, startEnergyPct: 0 },
      enemy: {
        level: 80,
        spd: 100,
        toughness: 600,
        weak: ['Fire', 'Physical'],
        res: { Fire: 0, Physical: 0, Imaginary: 0, Ice: 0 },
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
    log: () => logToArray(state.log),
    turn() {
      advance(state, ctx)
      assert.ok(state.pending)
      applyDecision(state, ctx, state.pending.options[0])
    },
  }
}

test('Fugue A4 grants 30% Break Effect and refunds only her first actual skill', () => {
  const b = battle([fugue, boothill, lingsha])
  const f = b.unit(0)
  close(f.stats().breakEffect, 0.3)
  close(f.stats(1).breakEffect, 0)
  assert.equal(b.state.shared.exoMax, 240)
  f.cast('skill')
  assert.equal(b.state.sp, 3)
  close(f.stats(1).breakEffect, 0.3)
  close(f.stats(2).breakEffect, 0)
  assert.equal(f.enemy().debuffs.length, 0)
  b.unit(2).cast('basic')
  assert.equal(f.enemy().debuffs.length, 0)
  b.unit(1).cast('basic')
  close(f.getBuff('fugue:def', 'enemy').value, 0.18)
  f.cast('skill')
  assert.equal(b.state.sp, 4)
  assert.equal(f.unit.energy, 60)
})

test('Fugue skill falls back to 50% off-element toughness, never halves a matching weakness or Super Break', () => {
  const b = battle([fugue, boothill], { enemy: { weak: ['Fire'] } })
  b.unit(0).cast('skill')
  const w = b.unit(1)
  w.cast('basic')
  close(b.state.enemy.toughness, 585)
  w.cast('ult')
  close(b.state.enemy.toughness, 495)
  const broken = battle([fugue, boothill], { enemy: { weak: [], alwaysBroken: true } })
  broken.unit(0).cast('skill')
  broken.unit(1).cast('basic')
  close(broken.state.byType.superBreak, (base * 1.3) / 1.82)
  assert.equal(broken.state.enemy.breaks, 0)
})

test('Fugue technique advances only Fugue and applies a two-turn DEF reduction once', () => {
  const b = battle([fugue, lingsha], { techniques: true })
  close(b.unit(0).unit.nextAv, 60)
  close(b.unit(1).unit.nextAv, 100)
  assert.equal(b.unit(0).getBuff('fugue:def', 'enemy').remaining, 2)
  assert.equal(b.unit(0).unit.energy, 0)
})

test('Fugue automatic rotation generates SP and the prayer expires on the third caster turn start', () => {
  const b = battle([{ ...member(fugue), policy: { mode: 'auto', ultMode: 'off' } }], { enemy: { count: 3 } })
  for (let i = 0; i < 4; i++) b.turn()
  assert.deepEqual(
    b
      .log()
      .filter((e) => e.charId === fugue)
      .map((e) => e.action),
    ['E', 'A+', 'A+', 'E'],
  )
  assert.equal(b.unit(0).unit.energy, 100)
  assert.equal(b.state.sp, 4)
})

test('Exo-Toughness takes any element, has no original-bar DR and rearms on actual recovery', () => {
  const b = battle([fugue, member('8005', 0, { spd: 20 })], { enemy: { toughness: 60 } })
  const f = b.unit(0)
  f.cast('basic')
  f.cast('basic')
  assert.equal(f.enemy().breaks, 1)
  close(b.state.shared.exo, 24)
  close(f.enemy().nextAv, 170) // 25% natural, 15% Fugue, 30% Harmony
  const sibling = cloneState(b.state)
  const t = hookApi(sibling, b.ctx, 1)
  const z = t.cast('basic')
  assert.equal(t.enemy().breaks, 2)
  close(t.shared.exo, 0)
  close(b.state.shared.exo, 24)
  const br = z.hits.find((h) => h.type === 'break')
  close(br.dmg, (base * 0.5 * (0.5 + 20 / 40) * 1.06) / 2, 0.051)
  close(z.hits.find((h) => h.type === 'superBreak').dmg, (base * 1.12) / 2, 0.051)
  t.cast('basic')
  assert.equal(t.enemy().breaks, 2)
  b.turn()
  advance(b.state, b.ctx)
  assert.equal(b.state.enemy.broken, false)
  close(b.state.shared.exo, 0)
  f.cast('basic')
  f.cast('basic')
  close(b.state.shared.exo, 24)
})

test('Fugue Ultimate splits 60/10/10/10/10, breaks off-element, and converts only the remaining hits', () => {
  const b = battle([fugue], { enemy: { toughness: 36, weak: [] } })
  const q = b.unit(0).cast('ult')
  assert.equal(b.state.enemy.breaks, 2)
  assert.equal(b.state.shared.exo, 0)
  assert.equal(q.hits.filter((h) => h.type === 'ult').length, 5)
  assert.equal(q.hits.filter((h) => h.type === 'superBreak').length, 1)
  close(b.state.byType.ult, (2000 * (0.9 * 0.6 + 0.4)) / 2)
  close(b.state.byType.superBreak, (base * 0.8 * 1.3) / 2)
  close(b.state.byType.break, (base * 2 * (0.5 + 12 / 40) * 1.3 * 1.9) / 2)
  close(b.state.enemy.nextAv, 180)
  assert.equal(b.state.enemy.dots.length, 1)
})

test('first-hit overkill stays on that bar, a final-hit break gets no Super Break, locked bars stay full', () => {
  const b = battle([fugue], { enemy: { toughness: 60 } })
  b.unit(0).cast('ult')
  assert.equal(b.state.enemy.breaks, 1)
  close(b.state.shared.exo, 24)
  close(b.state.byType.superBreak || 0, 0)
  const over = battle([fugue], { enemy: { toughness: 3 } })
  over.unit(0).cast('basic')
  assert.equal(over.state.enemy.breaks, 1)
  close(over.state.shared.exo, 1.2)
  const lock = battle([fugue], { enemy: { toughness: 15, allowBreak: false } })
  lock.unit(0).cast('ult')
  close(lock.state.enemy.toughness, 15)
  assert.equal(lock.state.enemy.breaks, 0)
  close(lock.state.byType.ult, 900)
})

test('Fugue E1/E4 belong to one ally, E2 energy and action advance follow real events', () => {
  const b = battle([member(fugue, 4), boothill, lingsha], { enemy: { toughness: 30 } })
  const f = b.unit(0)
  f.cast('skill')
  close(f.stats(1).bag.weaknessBreakEfficiency, 0.5)
  close(f.stats(1).bag.dmgBonus_break, 0.2)
  close(f.stats(2).bag.dmgBonus_break || 0, 0)
  b.unit(2).cast('basic')
  assert.equal(f.unit.energy, 33)
  f.cast('ult')
  close(b.unit(2).unit.nextAv, 76)
  close(f.unit.nextAv, 76)
  assert.equal(f.unit.energy, 8)
})

test('Fugue signature stacks only on actual breaks, A6 gives 6/18% twice at the 220% threshold', () => {
  for (const [be, bonus] of [
    [1.899, 0.06],
    [1.9, 0.18],
  ]) {
    const b = battle([member(fugue, 0, { breakEffect: be }, '23035'), boothill], { enemy: { toughness: 30 } })
    const f = b.unit(0)
    assert.equal(f.enemy().debuffs.length, 0)
    f.cast('basic')
    close(f.stats(1).breakEffect, bonus)
    f.cast('basic')
    close(f.stats(1).breakEffect, bonus * 2)
    close(f.stats().breakEffect, be + 0.3)
    const debuff = f.getBuff('fugue:cone', 'enemy')
    assert.equal(debuff.stacks, 2)
    close(debuff.value, 0.18)
    assert.equal(debuff.remaining, 2)
  }
})

test('Boothill uses Skill and six-shot Basic on one turn, then keeps the same duel for one turn', () => {
  const b = battle([boothill])
  const w = b.unit(0)
  b.turn()
  const log = b.log()
  assert.deepEqual(
    log.map((e) => e.action),
    ['E', 'A+'],
  )
  assert.equal(log[0].av, log[1].av)
  assert.equal(log[1].hits.length, 6)
  assert.equal(w.unit.energy, 30)
  assert.equal(b.state.sp, 2)
  close(b.state.enemy.toughness, 540)
  close(b.state.byType.basic, 2200 * 0.45 * 1.3)
  b.turn()
  b.turn()
  assert.deepEqual(
    b
      .log()
      .filter((e) => e.charId)
      .map((e) => e.action),
    ['E', 'A+', 'A+', 'E', 'A+'],
  )
  assert.equal(b.state.sp, 1)
})

test('Boothill signature requires 150% BE, trace conversion caps at 300%, and no charge at E0', () => {
  const slow = battle([member(boothill, 0, { breakEffect: 1.49 }, '23027')]).unit(0)
  close(slow.stats().spd, 100)
  const w = battle([member(boothill, 0, { breakEffect: 4 }, '23027')]).unit(0)
  close(w.stats().spd, 100 + w.member.panel._base.spd * 0.12)
  close(w.stats().critRate, 0.3)
  close(w.stats().critDmg, 1.5)
  assert.equal(w.custom.pocket, 0)
  assert.equal(w.unit.energy, 0)
})

test('Boothill technique implants only on his first duel and Ultimate delays by 40% without a free charge', () => {
  const b = battle([boothill], { techniques: true, enemy: { weak: [] } })
  const w = b.unit(0)
  assert.equal(w.enemy().debuffs.length, 0)
  b.turn()
  close(w.enemy().toughness, 540)
  b.turn()
  b.turn()
  close(w.enemy().toughness, 480)
  w.cast('ult')
  close(w.enemy().nextAv, 340)
  close(w.enemy().toughness, 390)
  assert.equal(w.custom.pocket, 0)
})

test('Boothill Standoff can be won by an ally, never amplifies that ally, and restores 10 Energy', () => {
  const b = battle([boothill, lingsha], { enemy: { toughness: 30 } })
  const w = b.unit(0)
  w.cast('skill')
  b.unit(1).cast('basic')
  close(b.state.byType.basic, 450)
  close(b.state.byType.break, base * 2 * (0.5 + 10 / 40) * 0.45)
  assert.equal(w.custom.pocket, 1)
  assert.equal(w.unit.energy, 10)
  b.unit(1).cast('basic')
  assert.equal(w.custom.pocket, 1)
})

test('Boothill E1 unlocks 70% on an already broken target, 160 Toughness cap applies only to talent', () => {
  const b = battle([member(boothill, 1)], { enemy: { alwaysBroken: true, toughness: 900, weak: [] } })
  b.turn()
  const expected = (base * 2 * (0.5 + 160 / 40) * 0.7 * 1.3) / 1.84
  close(b.state.byType.break, expected)
  assert.equal(b.state.enemy.breaks, 0)
  assert.equal(b.unit(0).custom.pocket, 1)
})

test('Boothill can earn two Pocket Trickshots breaking both bars. E2 refunds at most once', () => {
  const b = battle([member(boothill, 2, { spd: 160 }), fugue], { enemy: { toughness: 30 } })
  b.turn()
  const w = b.unit(0)
  assert.equal(w.custom.pocket, 3)
  assert.equal(w.unit.energy, 50)
  assert.equal(b.state.sp, 3)
  assert.equal(w.enemy().breaks, 2)
  assert.equal(w.enemy().dots.length, 1)
  close(w.stats().breakEffect, 0.3 + 0.12)
})

test('E0 Boothill/Fugue/Ruan Mei/Lingsha: hand-calculated 30 Toughness, then 12 Exo and 45 Super Break', () => {
  const b = battle(
    [
      member(boothill, 0, { breakEffect: 1.8, spd: 220 }),
      member(fugue, 0, { breakEffect: 1.7 }),
      mei,
      lingsha,
    ],
    { enemy: { toughness: 90, weak: ['Physical'] } },
  )
  const w = b.unit(0)
  b.unit(1).cast('skill')
  b.unit(2).cast('skill')
  b.unit(3).cast('ult')
  close(w.stats().breakEffect, 2.3)
  b.turn()
  const first = b.log().find((e) => e.action === 'A+')
  // 3767.5533 x 2 x (0.5+30/40) x 3.3 x (1+0.30+0.25) x 0.9 / 1.82
  close(first.hits.find((h) => h.type === 'break' && h.charId === boothill).dmg, 23824.08, 0.06)
  close(w.shared.exo, 36)
  close(w.stats().breakEffect, 2.48)
  b.turn()
  const second = b.log().filter((e) => e.action === 'A+')[1]
  close(second.hits.find((h) => h.type === 'break' && h.charId === boothill).dmg, 27915.09, 0.06)
  close(second.hits.find((h) => h.type === 'superBreak').dmg, 52846.15, 0.06)
  close(w.stats().breakEffect, 2.66)
  assert.equal(w.custom.pocket, 2)
})

test('Lingsha has no automatic follow-up. A basic regenerates 30, and ultimate never summons Fuyuan', () => {
  const b = battle([lingsha], { startSP: 0 })
  b.turn()
  const l = b.unit(0)
  assert.equal(l.unit.energy, 30)
  l.cast('ult')
  assert.equal(l.getTimer('fuyuan'), null)
  assert.equal(b.log().filter((e) => e.action === 'F').length, 0)
  close(l.unit.nextAv, 200)
})

test('Lingsha skill advances Fuyuan alone by 20%, caps at 5, Ultimate consumes exactly one scheduled charge', () => {
  const b = battle([lingsha])
  const l = b.unit(0)
  l.cast('skill')
  assert.equal(l.custom.charges, 3)
  close(l.getTimer('fuyuan').nextAv, 8000 / 90)
  l.cast('skill')
  assert.equal(l.custom.charges, 5)
  close(l.getTimer('fuyuan').nextAv, 6000 / 90)
  l.cast('ult')
  close(l.unit.nextAv, 100)
  close(l.getTimer('fuyuan').nextAv, 0)
  advance(b.state, b.ctx)
  const extra = b.log().filter((e) => e.action === 'F')
  assert.equal(extra.length, 1)
  assert.equal(l.custom.charges, 4)
  assert.equal(l.unit.energy, 5)
  close(extra[0].damage, 675)
  close(l.getTimer('fuyuan').nextAv, 10000 / 90)
  close(l.enemy().toughness, 420)
})

test('Lingsha technique grants three charges, Befog and no free attacks after dismissal', () => {
  const b = battle([member(lingsha, 0, { spd: 24 })], { techniques: true })
  const l = b.unit(0)
  close(l.getBuff('lingsha:befog', 'enemy').value, 0.25)
  close(l.getTimer('fuyuan').nextAv, 10000 / 90)
  advance(b.state, b.ctx)
  assert.deepEqual(
    b
      .log()
      .filter((e) => e.action === 'F')
      .map((e) => e.av),
    [111.11, 222.22, 333.33],
  )
  assert.equal(l.getTimer('fuyuan'), null)
  assert.equal(l.custom.charges, 0)
  assert.equal(l.getBuff('lingsha:befog', 'enemy'), null)
})

test('Lingsha conversion and S1 are conditional. Befog affects the Ultimate break, S1 applies afterward', () => {
  const b = battle([member(lingsha, 0, { breakEffect: 2.3 }, '23032')], { enemy: { toughness: 60 } })
  const l = b.unit(0)
  close(l.stats().outgoingHeal, 0.2)
  close(l.stats().atk, 1000 + l.member.panel._base.atk * 0.5)
  assert.equal(l.enemy().debuffs.length, 0)
  l.cast('ult')
  close(b.state.byType.break, base * 2 * (0.5 + 20 / 40) * 3.3 * 1.25 * 0.45)
  close(l.getBuff('lingsha:cone', 'enemy').value, 0.18)
  const low = battle([member(lingsha, 0, { breakEffect: 1.49 }, '23032')]).unit(0)
  low.cast('ult')
  close(low.getBuff('lingsha:cone', 'enemy').value, 0.1)
})

test('Fugue refreshes a manually chosen target. E6 applies all prayer effects to the team', () => {
  const b = battle([fugue, boothill, lingsha])
  const f = b.unit(0)
  f.cast('skill')
  f.member.policy.buffTarget = lingsha
  f.member.allyTarget = 2
  f.cast('skill')
  close(f.stats(1).breakEffect, 0)
  close(f.stats(2).breakEffect, 0.3)
  const max = battle([member(fugue, 6), boothill, lingsha]).unit(0)
  max.cast('skill')
  for (const i of [0, 1, 2]) {
    close(max.stats(i).bag.weaknessBreakEfficiency, i === 0 ? 1 : 0.5)
    close(max.stats(i).bag.dmgBonus_break, 0.2)
    close(max.stats(i).bag.ignoreWeaknessRatio, 0.5)
  }
})

test('Fugue and Backup Dancer conversions add, each qualifying hit contributes exactly once', () => {
  const b = battle([fugue, '8005'], { enemy: { count: 3, alwaysBroken: true } })
  b.unit(1).cast('ult')
  b.unit(0).cast('ult')
  const sb = 1 + 1.4
  close(b.state.byType.superBreak, (base * 2 * 3 * sb * (1 + 0.3 + 0.3)) / 2)
  assert.equal(
    b
      .log()
      .at(-1)
      .hits.filter((h) => h.type === 'superBreak').length,
    1,
  )
})

test('Ruan Mei keeps an unfinished Exo bar through Rebloom but a full recovery removes it', () => {
  const b = battle([member(fugue, 0, { spd: 60 }), member(mei, 0, { spd: 10 })], { enemy: { toughness: 30 } })
  b.unit(1).cast('ult')
  b.unit(0).cast('basic')
  assert.equal(b.state.shared.exo, 12)
  advance(b.state, b.ctx)
  assert.equal(b.state.enemy.broken, true)
  assert.equal(b.state.shared.exo, 12)
  assert.equal(b.log().filter((e) => e.action === 'trigger').length, 1)
  applyDecision(b.state, b.ctx, b.state.pending.options[0])
  advance(b.state, b.ctx)
  assert.equal(b.state.enemy.broken, false)
  assert.equal(b.state.shared.exo, 0)
})

test('Thief of Shooting Meteor restores energy on the wearer’s breaks, including Exo, never at startup', () => {
  const thief = {
    ...member(boothill, 0, { spd: 150, energyRegen: 0.2 }),
    relics: defaultMember(boothill).relics,
  }
  const b = battle([thief, fugue], { enemy: { toughness: 30 } })
  assert.equal(b.unit(0).unit.energy, 0)
  b.turn()
  assert.equal(b.state.enemy.breaks, 2)
  close(b.unit(0).unit.energy, (30 + 10 * 2 + 3 * 2) * 1.2)
  const other = battle([thief, fugue], { enemy: { toughness: 30 } })
  other.unit(1).cast('basic')
  close(other.unit(0).unit.energy, 0)
})

test('Boothill E6 affects at most two neighbors, cap 160 only modifies the talent', () => {
  for (const count of [1, 2, 5]) {
    const b = battle([member(boothill, 6)], { enemy: { count, alwaysBroken: true, toughness: 600 } })
    b.turn()
    const expected = (base * 2 * 4.5 * 0.77 * (1 + 0.33 + 0.12)) / 1.84
    close(b.state.byType.break, expected * (1.4 + Math.min(count - 1, 2) * 0.7))
  }
})

test('Lingsha emergency heal at exactly 60% HP does not spend or advance Fuyuan, and waits two turns', () => {
  const b = battle([member(lingsha, 0, { spd: 95 })], {
    techniques: true,
    enemy: { incoming: { target: 'all', hpLoss: 0.4 }, toughness: 3000 },
  })
  const l = b.unit(0)
  l.member.policy.mode = 'basicOnly'
  advance(b.state, b.ctx)
  assert.deepEqual(
    b
      .log()
      .filter((e) => e.action === 'F')
      .map((e) => e.av),
    [100],
  )
  close(l.custom.hpRatio, 0.6 + (120 + 360) / 5000)
  close(l.getTimer('fuyuan').nextAv, 10000 / 90)
  assert.equal(l.custom.charges, 3)
  applyDecision(b.state, b.ctx, b.state.pending.options[0])
  b.turn()
  advance(b.state, b.ctx)
  assert.deepEqual(
    b
      .log()
      .filter((e) => e.action === 'F')
      .map((e) => e.av),
    [100, 111.11, 222.22, 300],
  )
  assert.equal(l.custom.charges, 1)
})

test('Lingsha heals actual HP loss on Blade, cannot create an emergency attack without Fuyuan', () => {
  const b = battle([lingsha, '1205'])
  const l = b.unit(0),
    blade = b.unit(1)
  blade.cast('skill')
  blade.cast('enhancedBasic')
  assert.equal(b.log().filter((e) => e.charId === lingsha && e.action === 'F').length, 0)
  const before = blade.custom.hpRatio
  l.cast('skill')
  // https://www.prydwen.gg/star-rail/characters/blade/ — +20% received healing,
  // a quarter of the actual heal contributes to his Ultimate tally.
  const skillHeal = (0.14 * 1000 + 420) * 1.2
  close(blade.custom.hpRatio, before + skillHeal / 5000)
  close(blade.custom.tally, (1 - before) * 5000 + skillHeal * 0.25)
  blade.cast('enhancedBasic')
  close(blade.custom.hpRatio, 0.6344)
  blade.cast('enhancedBasic')
  close(blade.custom.hpRatio, 0.5344 + ((0.12 * 1000 + 360) * 1.2) / 5000)
  assert.equal(b.log().filter((e) => e.charId === lingsha && e.action === 'F').length, 1)
  assert.equal(l.custom.charges, 3)
})

test('Lingsha E6 adds exactly four single hits, 20 extra toughness and 20% RES reduction while summoned', () => {
  const b = battle([member(lingsha, 6, { spd: 50 })], { techniques: true, enemy: { count: 3 } })
  const l = b.unit(0)
  l.custom.hpRatio = 0.5
  advance(b.state, b.ctx)
  const fua = b.log().find((e) => e.action === 'F')
  assert.equal(fua.hits.length, 6)
  close(fua.damage, 1000 * (0.825 * 4 + 0.5 * 4) * 1.2 * 0.45, 0.11)
  // All three enemies have a Fire weakness and positive Toughness. Random
  // follow-up hits spread over those tied targets, not just the focus.
  close(l.enemy().toughness, 600 - (10 + (10 + 5 * 4) / 3) * 3 * 1.5)
  close(fua.toughnessReduced, (10 * 3 + 10 + 5 * 4) * 3 * 1.5)
  close(l.custom.hpRatio, 0.5 + (400 + 128 + 400.5) / 5000)
  l.cast('ult')
  close(l.stats().breakEffect, 0.4)
})

test('Lingsha E1 reduces DEF on the broken target and expires after recovery', () => {
  const b = battle([member(lingsha, 1, { spd: 60 })], { enemy: { toughness: 45 } })
  const l = b.unit(0)
  assert.equal(l.getBuff('lingsha:e1', 'enemy'), null)
  l.cast('basic')
  close(l.getBuff('lingsha:e1', 'enemy').value, 0.2)
  advance(b.state, b.ctx)
  assert.equal(l.getBuff('lingsha:e1', 'enemy'), null)
})

test('Lingsha E4 extra heal goes to the lowest-HP ally only', () => {
  const b = battle([member(lingsha, 4, { spd: 70 }), member(boothill, 0, { spd: 70 })], { techniques: true })
  b.unit(0).custom.hpRatio = 0.7
  b.unit(1).custom.hpRatio = 0.4
  advance(b.state, b.ctx)
  close(b.unit(0).custom.hpRatio, 0.7 + (128 + 400.5) / 5000)
  close(b.unit(1).custom.hpRatio, 0.4 + (128 + 400.5 + 400) / 5000)
})
