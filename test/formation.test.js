import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, close } from '../test-support/battle.js'
import { hookApi, advance, logToArray } from '../vendor/engine2/sim.js'
import { debuff } from '../vendor/engine2/random.js'
import { highestHP, hpFraction } from '../vendor/engine2/overrides/_erudition.js'
import { enemyCopy, changeEnemy, resizeFormation, lineup, totalHP } from '../shared/formation.js'
import { catalog, presets } from '../server/catalog.js'
import { run } from '../server/model.js'
import { attempt } from '../server/trials.js'
import { validateProfile } from '../shared/schema.js'
import { inspectReport } from '../tools/inspect-report.mjs'

const stats = (overrides = {}) => ({
  name: 'Левый',
  level: 80,
  weak: [],
  toughness: 120,
  spd: 100,
  maxHp: 5000,
  res: { Physical: 0 },
  ...overrides,
})
const main = stats({
  name: 'Основной',
  weak: ['Physical'],
  elite: true,
  spd: 50,
  maxHp: 10000,
  toughness: 30,
})
const left = stats({ level: 60, spd: 200, res: { Physical: 0.2 }, elite: false })
const right = stats({
  name: 'Правый',
  level: 100,
  weak: ['Physical'],
  res: { Physical: -0.2 },
  elite: false,
  toughness: 60,
  spd: 80,
  maxHp: 30000,
})
const scene = (options = {}) =>
  setup([1105], { enemy: { ...main, count: 3, sides: [left, right], ...options } })
const actor = (b) => hookApi(b.st, b.ctx, 0)
const area = { mult: 1, scaling: 'atk', dmgType: 'skill', target: 'aoe' }
const damage = (b) => [b.st.enemy, ...b.st.enemy.sides].map((t) => t.damage)
function attack(b, bar = 0, hit = area) {
  return actor(b).cast(
    { ...actor(b).skillOf('skill'), hits: [hit], toughness: { aoe: bar }, spCost: 0 },
    { code: 'E', noSP: true },
  )
}
test('Different levels and resistance change each AoE share and an aimed attack uses the selected enemy', () => {
  const b = scene()
  const hit = attack(b)
  const expected = [450, ((1000 * 0.9 * 100) / 180) * 0.8, ((1000 * 0.9 * 100) / 220) * 1.2]
  const got = damage(b)
  got.forEach((n, i) => close(n, expected[i]))
  close(
    hit.damage,
    expected.reduce((a, x) => a + x, 0),
  )
  const f = hit.hits[0].factors
  close(f.base * f.rolls * f.def * f.res * f.toughness, hit.damage)
  for (const p of [0, 1, 2]) {
    const total = actor(b).deal({ ...area, position: p })
    close(total, expected[p])
  }
})
test('Damage cap, current HP and highest absolute HP belong to individual targets', () => {
  const b = scene()
  const a = actor(b)
  assert.equal(highestHP(a), 2)
  attack(b, 0, { ...area, hpCap: 0.1 })
  const got = damage(b)
  close(got[1], 200)
  close(hpFraction(a, 1), 0.96)
  close(hpFraction(a, 2), 1 - got[2] / 30000)
})
test('Each enemy has its own Weakness, gauge, break factor, Bleed cap and recovery schedule', () => {
  const b = scene({ allowBreak: true })
  const a = actor(b)
  const hit = attack(b, 60)
  assert.deepEqual(
    [0, 1, 2].map((p) => a.enemy(p).toughness),
    [0, 120, 0],
  )
  const breaks = hit.hits.filter((h) => h.type === 'break')
  assert.deepEqual(
    breaks.map((h) => h.position),
    [0, 2],
  )
  close(breaks[0].dmg, 3767.5533 * 2 * 0.75 * 0.5 * 0.9)
  close(breaks[1].dmg, ((3767.5533 * 2 * 1 * 100) / 220) * 1.2 * 0.9)
  const dots = b.st.enemy.dots.filter((d) => d.hit.element === 'Physical')
  close(dots[0].hit.base, 700)
  close(dots[1].hit.base, 4800)
  close(a.enemy(1).nextAv, 50)
  close(a.enemy(2).nextAv, 156.25)
  assert.equal(a.enemy(2).spdCur, 80)
})
test('Different speeds drive separate DoT ticks and slow scales the affected clock only', () => {
  const b = scene()
  const a = actor(b)
  for (const position of [0, 1, 2])
    a.enemy().dots.push({
      key: 'bleed' + position,
      position,
      owner: 0,
      name: 'Bleed',
      remaining: 2,
      hit: { ...area, target: 'single', dmgType: 'dot' },
    })
  a.addDebuff({ key: 'probe:slow', stat: 'slow', value: 0.2, duration: 2 }, 1)
  close(a.enemy(1).spdCur, 160)
  close(a.enemy(1).nextAv, 62.5)
  close(a.enemy(2).nextAv, 125)
  advance(b.st, b.ctx)
  assert.equal(a.enemy(1).turns, 1)
  assert.equal(a.enemy().turns, 0)
  assert.equal(a.enemy(2).turns, 0)
  assert.ok(logToArray(b.st.log).some((e) => e.action === 'DoT' && e.position === 1 && e.av === 62.5))
  close(damage(b)[1], 400)
  assert.equal(damage(b)[2], 0)
})
test('Each foe has separate status resistance, including guaranteed control immunity', () => {
  const b = scene({
    sides: [
      { ...left, controlRes: 1 },
      { ...right, statusRes: { freeze: 1 } },
    ],
  })
  const a = actor(b)
  for (const [kind, expected] of [
    ['freeze', [true, false, false]],
    ['entanglement', [true, false, true]],
  ])
    assert.deepEqual(
      [0, 1, 2].map((p) => debuff(a, 'probe', 1, kind, undefined, p)),
      expected,
    )
})
test('Reinforcement replaces the correct occupant and restores the correct gauge without changing others', () => {
  const b = scene({ sides: [{ ...left, maxHp: 200 }, right], reinforcements: { energy: 5, goal: 10 } })
  attack(b)
  const a = actor(b)
  assert.equal(a.shared.defeats, 1)
  assert.equal(a.enemy(1).defeats, 1)
  close(a.enemy(1).toughness, 120)
  close(a.enemy(1).nextAv, 50)
  close(hpFraction(a, 1), 1)
  close(hpFraction(a), 0.955)
})

const base = presets[0].profile
const foe = (e) => ({ ...e, toughness: e.toughness / 3, res: { ...base.enemy.res, ...e.res } })
const line = { ...base.enemy, ...foe(main), count: 3, sides: [foe(left), foe(right)], mode: 'normal' }
test('Profile changes detach copies including resistances and preserve mirrors as the line grows or shrinks', () => {
  const first = resizeFormation({ ...base.enemy, ...foe(main) }, 3)
  const second = changeEnemy(first, 1, foe(left))
  const third = changeEnemy(second, 0, foe(right))
  assert.deepEqual(
    lineup(third).map((f) => f.name),
    ['Правый', 'Левый', 'Правый'],
  )
  assert.equal(totalHP(third), 65000)
  assert.equal(totalHP(third, 500), 6000)
  const fourth = resizeFormation(third, 5)
  assert.deepEqual(fourth.sides.slice(1), [null, null, null])
  assert.equal(resizeFormation(fourth, 1).sides, undefined)
  assert.equal(changeEnemy(fourth, 1, null).sides, undefined)
  assert.deepEqual(
    Object.keys(enemyCopy(first)).filter((k) =>
      ['count', 'sides', 'mode', 'incoming', 'extraVuln', 'reinforcements'].includes(k),
    ),
    [],
  )
  assert.deepEqual(enemyCopy(first).statusRes, first.statusRes)
  const copy = changeEnemy(first, 2, first)
  copy.sides[1].res.Fire = 0.71
  assert.notEqual(first.res.Fire, 0.71)
})
test('Static foe validation rejects a misaligned formation, duplicate weaknesses, recursive settings and missing replacement HP', () => {
  const parse = (enemy) => validateProfile({ ...base, enemy }, catalog)
  for (const invalid of [
    { ...line, count: 2 },
    { ...line, sides: [line, null] },
    { ...line, sides: [null, { ...foe(right), weak: ['Fire', 'Fire'] }] },
    { ...line, reinforcements: { energy: 5 }, sides: [{ ...foe(left), maxHp: undefined }, null] },
  ])
    assert.throws(() => parse(invalid))
  assert.deepEqual(parse(line).enemy, line)
  assert.deepEqual(parse({ ...line, sides: [null, null] }).enemy.sides, [null, null])
})
test('Mirrors preserve the prior timeline while heterogeneous formations reconcile in both modes', () => {
  const simple = { ...line, sides: undefined }
  assert.deepEqual(run({ ...base, enemy: simple }), run({ ...base, enemy: { ...line, sides: [null, null] } }))
  for (const reinforcements of [undefined, { energy: 5, goal: 12 }]) {
    const profile = { ...base, enemy: { ...line, reinforcements } }
    for (const r of [run(profile), attempt({ profile, seed: 17, index: 2 })]) {
      inspectReport(r, profile)
      assert.deepEqual(
        r.byTarget.map((t) => t.name),
        ['Основной', 'Левый', 'Правый'],
      )
      for (const [p, f] of lineup(profile.enemy).entries()) {
        const t = r.byTarget[p]
        close(t.hpLeft, Math.max(0, f.maxHp * (1 + (t.defeats ?? 0)) - (t.effective ?? t.damage)))
        assert.ok(r.timeline.every((e) => e.targetBars[p] <= f.toughness))
      }
    }
  }
})
test('Broken and intact mixed targets match three independent single-target calculations including Super Break', () => {
  for (const broken of [false, true]) {
    const group = scene({ alwaysBroken: broken })
    const separate = [main, left, right].map((enemy) =>
      setup([1105], { enemy: { ...enemy, alwaysBroken: broken } }),
    )
    for (const b of [group, ...separate]) {
      actor(b).addBuff({ key: 'probe:sb', stat: 'superBreak', value: 1.4 })
      actor(b).addBuff({ key: 'probe:sb2', stat: 'superBreakUnbroken', value: 1 })
      attack(b, 60)
    }
    for (const [i, b] of separate.entries()) close(damage(group)[i], damage(b)[0])
  }
})

test('Anaxa implants missing elements independently, Himeko gains only one charge for a normal neighbour', () => {
  const enemy = { ...main, count: 2, sides: [left], allowBreak: true }
  const a = actor(setup([1405], { gear: [{ eidolon: 2 }], enemy }))
  assert.deepEqual(Object.keys(a.custom.implants[0]), ['Fire'])
  assert.deepEqual(Object.keys(a.custom.implants[1]), ['Physical'])
  const h = setup([1003], { enemy: { ...enemy, sides: [{ ...left, weak: ['Fire'] }] } })
  const before = actor(h).custom.charge
  attack(h, 120)
  assert.equal(actor(h).custom.charge, before + 1)
  assert.equal(actor(h).enemy(1).breaks, 1)
  assert.equal(actor(h).enemy(0).breaks, 0)
})
