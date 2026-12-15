// https://www.prydwen.gg/star-rail/characters/castorice/
// https://hsr.keqingmains.com/misc/memosprite-mechanics/
// https://www.prydwen.gg/star-rail/characters/dan-heng-permansor-terrae/
import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, hitDamage, hookApi } from '../vendor/engine2/sim.js'
import { makeMember, presets } from '../server/catalog.js'
import { run } from '../server/model.js'
const options = { techniques: true, ignoreConditions: false, details: true }
function memoTimes(id, spd) {
  const { act, logs, st, ctx } = setup([id, 1313], {
    cycles: 1,
    options,
    stats: [{ spd: 107 }, { spd }],
    policy: [{ mode: 'basicOnly' }, { buffTarget: String(id) }],
  })
  while (!advance(st, ctx).done) act()
  return logs().filter((e) => e.action === 'M')
}
test('Sunday advances an active Garmentmaker alongside Aglaea, twice in the first cycle', () => {
  assert.deepEqual(
    memoTimes(1402, 160).map((e) => e.av),
    [0, 62.5, 125],
  )
})
test('Sunday moves an active Evey to his Skill timestamp between her natural actions', () => {
  const events = memoTimes(1413, 125)
  // Her third attack reaches 16 Memoria, advancing the terminal attack immediately.
  assert.deepEqual(
    events.map((e) => e.av),
    [0, 62.5, 80, 80],
  )
  assert.match(events[3].skillName, /Рассеивание/)
})
function castorice(health, eidolon = 1, last = 1105) {
  const b = setup([1407, 1409, 8007, last], {
    stats: [135, 80, 70, 80].map((spd) => ({ spd, hp: 20000, energyRegen: 0, breakEffect: 0 })),
    gear: [{ eidolon }],
    enemy: { maxHp: health, spd: 60 },
    options: { ignoreConditions: false, details: true },
    policy: [{ ultMode: 'asap' }, ...Array(3).fill({ mode: 'basicOnly' })],
  })
  b.act()
  advance(b.st, b.ctx)
  return b.logs().filter((e) => e.charId === '1407')
}
test('Castorice E1 checks current HP after ordinary Skill, only modifying the dragon hits', () => {
  for (const [health, eidolon, factor] of [
    [14000, 0, 1],
    [14000, 1, 1.4],
    [14400, 1, 1.4],
    [14401, 1, 1.2],
    [36000, 1, 1.2],
    [36001, 1, 1],
    [1e6, 1, 1],
  ]) {
    const rows = castorice(health, eidolon)
    close(rows.find((e) => e.action === 'E').damage, 7200)
    const dragon = rows.find((e) => e.action === 'M')
    close(dragon.hits[0].dmg, 5184 * factor)
    close(dragon.hits[0].factors.final, factor)
    if (health === 36001) {
      close(dragon.hits[1].factors.final, 1.2)
      close(dragon.hits.at(-1).factors.final, 1.4)
    }
  }
})
test('Tribbie can cross a Castorice HP threshold with her intervening follow-up', () => {
  const rows = castorice(14401, 1, 1403)
  close(rows.find((e) => e.action === 'M').hits[0].dmg, 5184 * 1.4)
})
test('Castorice E1 applies both HP boundaries individually to both halves of the joint Skill', () => {
  const { st, ctx, cast } = setup([1407], { gear: [{ eidolon: 1 }], enemy: { count: 3, maxHp: 100000 } })
  cast('ult')
  st.enemy.sides[0].damage = 20000
  st.enemy.sides[1].damage = 50000
  const s = ctx.members[0].skills
  for (const hit of [
    ...s.enhancedSkill.hits,
    { scaling: 'hp', mult: 0.34, dmgType: 'memo', target: 'aoe', count: 1 },
  ]) {
    const r = hitDamage(st, ctx, 0, hit)
    close(r.factors.final, 1.2)
    for (const [i, x] of [1, 1.2, 1.4].entries()) close(r.portions[i], x / 3.6)
    const f = r.factors
    close(
      r.total,
      f.base * f.bonus * f.def * f.crit * f.res * f.vulnerability * f.toughness * f.rolls * f.final,
    )
  }
  assert.equal(hitDamage(st, ctx, 0, s.basic.hits[0]).factors.final, 1)
  assert.equal(hitDamage(st, ctx, 0, s.skill.hits[0]).factors.final, 1)
})
test('The finishing bounces crossing an HP boundary update E1 before the next one', () => {
  const full = castorice(1e6).find((e) => e.action === 'M')
  const first = full.hits.filter((h) => h.type === 'memo')
  const breaths = first.slice(0, 4).reduce((n, h) => n + h.dmg, 7200)
  // Choose HP so the 80% boundary is crossed on the first of six bounces.
  assert.equal(first.length, 10)
  const health = 5 * (breaths + first[4].dmg * 0.5)
  const final = castorice(health)
    .find((e) => e.action === 'M')
    .hits.slice(-6)
  assert.deepEqual(
    final.map((h) => h.factors.final),
    [1, 1.2, 1.2, 1.2, 1.2, 1.2],
  )
})
test('E1 uses remaining HP of the current occupant and the UI warns about unspecified maximum', () => {
  const { st, ctx } = setup([1407], {
    gear: [{ eidolon: 1 }],
    enemy: { count: 2, maxHp: 1000, reinforcements: { energy: 10 } },
  })
  st.enemy.damage = st.enemy.offset = 1300
  st.enemy.sides[0].damage = 400
  const r = hitDamage(st, ctx, 0, { scaling: 'hp', mult: 0.4, dmgType: 'memo', target: 'aoe', count: 1 })
  close(r.factors.final, 1.1)
  const p = structuredClone(presets[0].profile)
  p.team = [{ ...makeMember('1407'), eidolon: 1 }]
  delete p.enemy.maxHp
  assert.match(run(p).warnings.join(' '), /Кастории.*80%/)
})
test('Enhanced Souldragon targets the enemy with the most remaining HP for the 40% extra hit', () => {
  const { st, ctx, cast, logs } = setup([1008, 1414], {
    options,
    start: 1,
    stats: [{ atk: 2000 }, { atk: 1000, spd: 90 }],
    enemy: { count: 3, maxHp: 100000 },
    policy: [{ mode: 'basicOnly' }, { buffTarget: '1008' }],
  })
  cast('ult', 1)
  st.enemy.damage += 450
  advance(st, ctx)
  const f = logs().find((e) => e.action === 'F' && e.charId === '1414')
  close(f.hits.at(-1).dmg, 387)
  assert.equal(f.hits.at(-1).position, 1)
  const amounts = [0, 0, 0]
  for (const h of f.hits) {
    if (h.positions) for (const [j, p] of h.positions.entries()) amounts[p] += h.dmg * h.portions[j]
    else amounts[h.position ?? 0] += h.dmg
  }
  for (const [i, x] of [1134, 1521, 1134].entries()) close(amounts[i], x)
})
test('Evey acting independently cannot be attributed to the Bondmate', () => {
  const { st, ctx, act, logs } = setup([1413, 1414], {
    stats: [{ spd: 70 }, { spd: 125 }],
    policy: [{ mode: 'basicOnly' }, { mode: 'sequence', sequence: 'EAA', buffTarget: '1413' }],
    options: { ignoreConditions: false },
  })
  act()
  advance(st, ctx)
  const dragon = logs().find((e) => e.skillName === 'Дракон духа · щит')
  assert.ok(logs().some((e) => e.action === 'M' && e.av === 62.5))
  assert.equal(dragon.av, 108.61)
  assert.equal(dragon.energy, 30)
  assert.equal(hookApi(st, ctx, 1).custom.bondmate, 0)
})

for (const [goal, last] of [
  [10, 'E+'],
  [12, 'Q+'],
  [13, 'E+'],
  [14, 'A+'],
]) {
  test('Phainon E2 with Ode stops the countdown at defeat ' + goal + ' even on an Ultimate restart', () => {
    const { st, ctx, cast, logs } = setup([1415, 1408], {
      gear: [{}, { eidolon: 2 }],
      policy: [{ buffTarget: '1408' }, {}],
      enemy: { maxHp: 1, reinforcements: { goal, energy: 5 } },
    })
    cast('ult')
    cast('ult', 1)
    advance(st, ctx)
    const wave = logs().filter((e) => e.action === 'defeat')
    assert.equal(wave.length, goal)
    assert.equal(wave.at(-1).defeat.code, last)
    assert.equal(st.done, true)
    if (goal === 12) assert.equal(st.custom[1408].turn, 8)
  })
}
