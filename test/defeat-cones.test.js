import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DATA } from '../vendor/engine2/index.js'
import { coneScope, prepareCone } from '../vendor/engine2/cones.js'
import { incomingGear } from '../vendor/engine2/equipment.js'
import { consumeHp } from '../vendor/engine2/health.js'
import { apply } from '../vendor/engine2/overrides/_dot.js'
import { advance, cloneState, hookApi } from '../vendor/engine2/sim.js'
import { setup, close } from '../test-support/battle.js'

const cone = (id, rank = 1) => ({ id: String(id), level: 80, superimposition: rank })
function scene(id, hero, rank = 1) {
  const b = setup([hero, 1001], {
    gear: [{ lightcone: cone(id, rank) }],
    stats: [{ hp: 2000, energyRegen: 0.2 }],
    enemy: { count: 5, maxHp: 1e6, reinforcements: { energy: 10 } },
  })
  const api = hookApi(b.st, b.ctx, 0)
  function defeat(actor = 0, position = 0, defeated = [position]) {
    api.member.hooks.onDefeat({ ...api, actor, position, defeated, type: 'skill', code: 'E' })
  }
  return { ...b, api, defeat }
}

// StarRailRes light_cone_ranks, release text verified against Prydwen.
// The only non-wearer kill trigger is Solitary Healing.
test('Every released cone that mentions defeating an enemy has a model on all matching Paths', () => {
  const list = Object.values(DATA.lightcones).filter((lc) => /消灭|击败|击杀|敌方.*死亡/.test(lc.rawDesc))
  assert.deepEqual(
    list.map((lc) => Number(lc.id)).sort(),
    [20007, 20014, 21019, 21020, 21027, 21033, 23002, 24001, 24003],
  )
  for (const lc of list) {
    const scope = coneScope(lc)
    assert.notEqual(scope.support, 'base', lc.id)
    assert.match(scope.note, /подкреплен/i)
    for (const ch of Object.values(DATA.characters)) {
      const member = { charId: ch.id, lightcone: cone(lc.id) }
      const { hooks } = prepareCone(DATA, ch, member)
      assert.equal(typeof hooks.onDefeat === 'function', lc.path === ch.path, lc.id + ' / ' + ch.id)
    }
  }
})

// S1, per-rank step and duration are independent of the runtime data.
for (const [id, hero, stat, first, step, turns] of [
  [20007, 1002, 'atkPct', 0.24, 0.06, 3],
  [20014, 1002, 'spdPct', 0.1, 0.02, 2],
  [21019, 1014, 'critRate', 0.12, 0.03, 3],
  [21020, 1003, 'critDmg', 0.24, 0.06, 3],
  [24001, 1002, 'atkPct', 0.2, 0.05, 2],
])
  test(DATA.lightcones[id].nameEn + ' refreshes on the wearer’s defeats only, at S1–S5', () => {
    for (let rank = 1; rank <= 5; rank++) {
      const b = scene(id, hero, rank)
      const bonus = () => b.stats().bag[stat] ?? 0
      const initial = bonus()
      b.defeat(1)
      close(bonus(), initial)
      const isolated = cloneState(b.st)
      b.defeat(0, 2, [1, 2])
      const value = first + step * (rank - 1)
      close(bonus(), initial + value)
      const buff = b.api.unit.buffs.find((b) => b.stat === stat && b.src === 0 && b.remaining === turns)
      assert.ok(buff)
      assert.ok(!isolated.units[0].buffs.some((x) => x.key === buff.key))
      buff.remaining = 1
      b.defeat(0, 1, [1, 2])
      assert.equal(buff.remaining, turns)
      assert.equal(buff.stacks, 1)
      close(bonus(), initial + value)
      if (stat === 'spdPct') close(b.api.unit.nextAv, 10000 / b.stats().spd)
    }
  })

test('Breakfast counts each defeated enemy once, up to three permanent stacks, and keeps its passive DMG', () => {
  for (let rank = 1; rank <= 5; rank++) {
    const b = scene(21027, 1003, rank)
    const initial = b.stats().bag.atkPct
    b.defeat(1)
    close(b.stats().bag.atkPct, initial)
    for (const position of [0, 1, 2, 3]) {
      b.defeat(0, position, [0, 1, 2, 3])
      close(b.stats().bag.atkPct, initial + Math.min(3, position + 1) * (0.03 + 0.01 * rank))
      close(b.stats().bag.dmgBonus, 0.09 + 0.03 * rank)
    }
  }
})

test('Nowhere to Run heals on every personal defeat using current ATK, including overheal', () => {
  for (let rank = 1; rank <= 5; rank++) {
    const b = scene(21033, 1014, rank)
    consumeHp(b.api, 0, 0.2)
    b.api.addBuff({ key: 'test:atk', stat: 'atk', value: 100 })
    close(b.stats().atk, 1100)
    b.defeat(1)
    close(b.api.custom.hpRatio, 0.8)
    for (const position of [1, 2, 3, 4]) b.defeat(0, position, [1, 2, 3, 4])
    close(b.api.custom.hpRatio, 1)
    close(b.api.unit.custom.healing, 4 * 1100 * (0.09 + 0.03 * rank))
    close(b.api.unit.custom.restored, 400)
  }
})

test('Something Irreplaceable shares one trigger per wearer turn between incoming hits and defeats', () => {
  for (let rank = 1; rank <= 5; rank++)
    for (const hitFirst of [true, false]) {
      const b = scene(23002, 1107, rank)
      consumeHp(b.api, 0, 0.5)
      b.defeat(1)
      close(b.api.custom.hpRatio, 0.5)
      const incoming = () => incomingGear(b.api)
      if (hitFirst) incoming()
      b.defeat()
      b.defeat(0, 1)
      incoming()
      const healed = 1000 * (0.07 + 0.01 * rank)
      const dmg = 0.2 + 0.04 * rank
      close(b.api.unit.custom.healing, healed)
      close(b.stats().bag.dmgBonus, dmg)
      b.api.unit.turns++
      b.defeat()
      incoming()
      close(b.api.unit.custom.healing, 2 * healed)
      close(b.api.custom.hpRatio, 0.5 + (2 * healed) / 2000)
      close(b.stats().bag.dmgBonus, dmg)
      assert.equal(b.api.getBuff('irreplaceable:hit').remaining, 1)
    }
})

test('Solitary Healing pays once per afflicted position even for a teammate’s kill, multiplied by ERR', () => {
  for (let rank = 1; rank <= 5; rank++) {
    const b = scene(24003, 1106, rank)
    const amount = (3.5 + 0.5 * rank) * 1.2
    b.api
      .enemy()
      .dots.push(
        { owner: 0, position: 1, key: 'break:Fire:1' },
        { owner: 0, position: 1, key: 'second:dot' },
        { owner: 1, position: 2, key: 'teammate' },
        { owner: 0, position: 3, key: 'personal' },
      )
    b.defeat(0, 0)
    b.defeat(1, 2)
    close(b.api.unit.energy, 0)
    b.defeat(1, 1)
    close(b.api.unit.energy, amount)
    b.defeat(0, 3)
    close(b.api.unit.energy, 2 * amount)
    close(b.stats().breakEffect, 0.15 + 0.05 * rank)
    b.cast('ult')
    close(b.stats().bag.dmgBonus_dot, 0.18 + 0.06 * rank)
  }
})

test('Solitary Healing recognizes Black Swan Arcana on its target and cannot fill Acheron’s resource', () => {
  const swan = scene(24003, 1307, 5)
  swan.api.custom.arcana = [0, 0, 5, 0, 0]
  swan.defeat(1, 1)
  close(swan.api.unit.energy, 0)
  swan.defeat(1, 2)
  close(swan.api.unit.energy, 7.2)
  const acheron = scene(24003, 1308, 5)
  acheron.api.enemy().dots.push({ owner: 0, position: 0, key: 'break:Thunder' })
  const before = acheron.api.unit.energy
  acheron.defeat(1)
  close(acheron.api.unit.energy, before)
})

test('Swordplay retains stacks when a neighbour leaves and loses them when its target is replaced', () => {
  for (const hero of [1002, 1206]) {
    const b = scene(21010, hero)
    const dmg = () => b.stats().bag.dmgBonus ?? 0
    const before = dmg()
    b.cast('basic')
    const charged = dmg()
    assert.ok(charged > before)
    b.api.member.hooks.onReinforcement({ ...b.api, actor: 1, position: 1, defeated: [1] })
    close(dmg(), charged)
    b.api.member.hooks.onReinforcement({ ...b.api, actor: 1, position: 0, defeated: [0] })
    close(dmg(), before)
    b.cast('basic')
    close(dmg(), charged)
  }
})

// With ordinary target HP the initial cast and the target are unchanged.
// Only defeating an enemy in the reinforcement scenario pays the proc.
function battle(id, team, enemy, energy = 10) {
  return setup(team, {
    gear: [{ lightcone: cone(id) }],
    stats: [{ hp: 2000, energyRegen: 0.2 }],
    policy: [{ mode: 'auto' }],
    enemy: { maxHp: 100, ...enemy, ...(energy ? { reinforcements: { energy } } : {}) },
  })
}

test('Real AoE gives Breakfast three stacks only after all five targets take damage', () => {
  const b = battle(21027, [1003], { count: 5 })
  const control = battle(21027, [1003], { count: 5 }, 0)
  const first = b.cast('ult')
  close(first.damage, control.cast('ult').damage)
  assert.equal(b.logs().filter((e) => e.action === 'defeat').length, 5)
  close(b.stats().bag.atkPct - control.stats().bag.atkPct, 0.12)
  close(b.cast('ult').damage, first.damage * (1 + (1233.036 * 0.12) / 1000))
})

test('A real attack grants a timed bonus only to its killer. An ally replacing the same enemy gives no credit', () => {
  for (const [id, ch, stat, bonus] of [
    [20007, 1002, 'atkPct', 0.24],
    [21019, 1014, 'critRate', 0.12],
    [21020, 1003, 'critDmg', 0.24],
  ]) {
    const b = battle(id, [ch, 1001])
    const initial = b.stats().bag[stat] ?? 0
    b.cast('basic', 1)
    close(b.stats().bag[stat] ?? 0, initial)
    b.cast('basic')
    close(b.stats().bag[stat], initial + bonus)
    const defeats = b.logs().filter((e) => e.action === 'defeat')
    assert.deepEqual(
      defeats.map((e) => e.charId),
      ['1001', String(ch)],
    )
  }
})

test('Cruising gains the extra CRIT at exactly half HP and loses it when a fresh enemy replaces the focus', () => {
  for (const count of [1, 3]) {
    const b = battle(24001, [1002], { count, maxHp: 900 })
    const initial = b.stats().bag.atkPct
    close(b.stats().bag.critRate, 0.08)
    close(b.cast('basic').damage, 450)
    close(b.stats().bag.critRate, 0.16)
    b.cast('basic')
    close(b.stats().bag.critRate, 0.08)
    close(b.stats().bag.atkPct, initial + 0.2)
    assert.equal(b.st.enemy.defeats, 1)
  }
})

test('Adversarial advances exactly two subsequent turns and expires without a fresh defeat', () => {
  const b = battle(20014, [1002], { maxHp: 1000 })
  b.act('E')
  close(b.st.units[0].nextAv, 100 + 10000 / 111)
  b.act('A')
  close(b.st.units[0].nextAv, 100 + (2 * 10000) / 111)
  b.act('A')
  close(b.stats().spd, 100)
  close(b.st.units[0].nextAv, b.st.av + 100)
  assert.equal(b.st.enemy.defeats, 1)
})

test('Five lethal Clara hits heal five times with Nowhere to Run and only once with Something Irreplaceable', () => {
  for (const [id, healing] of [
    [21033, 600],
    [23002, 80],
  ]) {
    const b = battle(id, [1107], { count: 5 })
    consumeHp(hookApi(b.st, b.ctx, 0), 0, 0.5)
    const entry = b.cast('skill')
    close(entry.damage, 2700)
    close(b.st.units[0].custom.healing, healing)
    close(b.st.custom[1107].hpRatio, 0.5 + healing / 2000)
  }
})

test('An incoming hit powers Clara’s counter before it kills, without a second heal from the kill', () => {
  const b = battle(23002, [1107], { spd: 150, incoming: { target: 'all', hpLoss: 0, energy: 0 } }, 5)
  consumeHp(hookApi(b.st, b.ctx, 0), 0, 0.5)
  advance(b.st, b.ctx)
  assert.equal(b.logs().filter((e) => e.action === 'defeat' && e.defeat.type === 'fua').length, 1)
  close(b.logs().find((e) => e.action === 'F').damage, 450 * 1.6 * 1.54)
  close(b.st.units[0].custom.healing, 80)
})

test('A lethal final Shock tick pays the base energy, Plunder and Solitary Healing before the DoT is cleared', () => {
  for (const energy of [5, 10]) {
    const b = battle(24003, [1005], { count: 3, spd: 140 }, energy)
    apply(hookApi(b.st, b.ctx, 0), 'Thunder', 2, 1, 1)
    advance(b.st, b.ctx)
    const defeats = b.logs().filter((e) => e.action === 'defeat')
    assert.deepEqual(
      defeats.map((e) => [e.position, e.defeat.type]),
      [[2, 'dot']],
    )
    close(defeats[0].defeat.energy, energy * 1.2)
    close(b.st.units[0].energy, (energy + 5 + 4) * 1.2)
    assert.equal(b.st.enemy.dots.length, 0)
  }
})

test('A teammate killing three targets pays Solitary Healing only for the one with its wearer’s own DoT', () => {
  const b = battle(24003, [1106, 1003], { count: 3 })
  const api = hookApi(b.st, b.ctx, 0)
  apply(api, 'Wind', 1, 0.2, 2)
  apply(api, 'Fire', 1, 0.2, 2)
  apply(api.forUnit(1), 'Fire', 2, 0.2, 2)
  b.cast('ult', 1)
  close(b.st.units[0].energy, 4 * 1.2)
  assert.deepEqual(
    b
      .logs()
      .filter((e) => e.action === 'defeat')
      .map((e) => e.charId),
    ['1003', '1003', '1003'],
  )
  assert.equal(b.st.enemy.dots.length, 0)
})

test('An off-Path Something Irreplaceable grants no healing for either trigger', () => {
  const b = battle(23002, [1002], { spd: 150, incoming: { target: 'all', hpLoss: 0.2, energy: 0 } })
  advance(b.st, b.ctx)
  b.cast('basic')
  assert.equal(b.st.enemy.defeats, 1)
  close(b.st.custom[1002].hpRatio, 0.8)
  close(b.stats().bag.dmgBonus ?? 0, 0)
})

test('Black Swan earns Solitary Healing only on existing Arcana, before the replacement receives new stacks', () => {
  const b = battle(24003, [1307, 1003], { count: 3 })
  const swan = hookApi(b.st, b.ctx, 0)
  swan.custom.arcana[1] = 0
  swan.removeBuff('swan:arcana', 'enemy', 1)
  b.cast('ult', 1)
  close(swan.unit.energy, 2 * 4 * 1.2)
  assert.deepEqual(swan.custom.arcana, [1, 1, 1])
})

test('Swordplay starts the next real attack with no bonus against the new enemy, including Sushang', () => {
  for (const hero of [1002, 1206]) {
    const b = battle(21010, [hero])
    const first = b.cast('basic').damage
    close(b.cast('basic').damage, first)
    assert.equal(b.st.enemy.defeats, 2)
    close(b.stats().bag.dmgBonus ?? 0, 0)
  }
})

test('Swordplay clears the old multiplier before the hit on a different target, including a return to an earlier target', () => {
  for (const hero of [1002, 1206]) {
    const b = scene(21010, hero)
    const hit = (position) => b.api.deal({ position, scaling: 'atk', mult: 1, dmgType: 'basic' })
    for (const [p, n] of [
      [0, 0],
      [0, 1],
      [1, 0],
      [0, 0],
      [0, 1],
      [2, 0],
      [2, 1],
    ])
      close(hit(p), 450 * (1 + 0.08 * n))
    b.api.member.hooks.onReinforcement({ ...b.api, position: 0, defeated: [0] })
    close(hit(2), 450 * 1.16)
    b.api.member.hooks.onReinforcement({ ...b.api, position: 2, defeated: [2] })
    close(hit(2), 450)
  }
})
test('The opening AoE of a Hunt wearer does not pre-stack five Swordplay layers on the main enemy', () => {
  for (const hero of [1015, 1206, 1220, 1504]) {
    const b = scene(21010, hero)
    const opening = b.cast('technique')
    assert.ok(opening.hits.some((h) => h.positions?.length === 5))
    const hit = (p) => b.api.deal({ position: p, scaling: 'atk', mult: 1, dmgType: 'basic' })
    const first = hit(0)
    close(hit(0) / first, 1.08)
  }
})
