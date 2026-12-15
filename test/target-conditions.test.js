// Independent acceptance examples, stripped to ATK 1000, equal level,
// no crit or resistance. KQM Jiaoqiu and Ruan Mei, Prydwen Prisoner and
// Pioneer, GamerSky guide to Dr. Ratio (1697972, p.5).
import test from 'node:test'
import assert from 'node:assert/strict'
import { run } from '../server/model.js'
import { attempt } from '../server/trials.js'
import { makeMember, presets } from '../server/catalog.js'
function actor(id, spd = 100, ult = false, ehr = 0, skill = false, eidolon = 0) {
  const m = makeMember(String(id))
  m.lightcone = null
  m.relics = null
  m.eidolon = eidolon
  m.statOverrides = {
    atk: 1000,
    spd,
    critRate: 0,
    critDmg: 0.5,
    elementDmg: 0,
    breakEffect: 0,
    energyRegen: 0,
    effectHitRate: ehr,
  }
  m.policy = {
    ...m.policy,
    mode: skill ? 'skillFirst' : 'basicOnly',
    ultMode: ult ? 'asap' : 'off',
    buffTarget: null,
  }
  return m
}
function scenario(team, enemy = {}) {
  const p = structuredClone(presets[0].profile)
  p.team = team
  p.enemy = {
    name: 'Test',
    level: 80,
    count: 1,
    spd: 60,
    toughness: 10,
    elite: true,
    weak: [],
    res: Object.fromEntries(
      ['Physical', 'Fire', 'Ice', 'Wind', 'Thunder', 'Quantum', 'Imaginary'].map((k) => [k, 0]),
    ),
    effectRes: 0,
    controlRes: 0,
    extraDefShred: 0,
    extraResShred: 0,
    extraVuln: 0,
    mode: 'normal',
    ...enemy,
  }
  p.battle = { cycles: 1, startSP: 5, startEnergyPct: 1 }
  p.options = { critMode: 'never', beamWidth: 1, techniques: false, ignoreConditions: false }
  return p
}
const rolls = (p) =>
  attempt({ profile: p, index: 0, seed: 111 }).timeline.flatMap((e) =>
    (e.checks || []).map((r) => ({ ...r, av: e.av })),
  )
const zone = (p) =>
  rolls(p)
    .filter((x) => x.kind.endsWith('от поля'))
    .map((x) => x.av)
const close = (x, y) => assert.ok(Math.abs(x - y) < 1e-6, x + ' vs ' + y)
const j = () => actor(1218, 100, true, 0.7)
const march = () => actor(1001, 90, true, 2)
test('a turn without an action ticks Ashen Roast without giving Acheron an ultimate', () => {
  const p = scenario([actor(1218, 100, true), actor(1308, 105, true)], {
    count: 3,
    mode: 'broken',
    weak: ['Fire'],
    toughness: 100,
    spd: 160,
    incoming: { target: 'first', hpLoss: 0, energy: 5 },
  })
  const r = run(p)
  assert.deepEqual(
    r.timeline.filter((e) => e.action === 'DoT').map((e) => e.damage),
    [1035, 1035, 1035, 1080, 1035, 1035],
  )
  assert.equal(r.timeline.filter((e) => e.charId === '1308' && e.action === 'Q').length, 0)
  assert.equal(r.total, 9466.3)
  assert.deepEqual(zone(p), [])
})
test('a frozen turn skips field rolls, a later real action does not need incoming damage enabled', () => {
  const p = scenario([j(), march()], { spd: 160, toughness: 20 })
  assert.deepEqual(zone(p), [93.75])
})
test('an ordinary recovery acts, an extension skips, side enemies trigger independently', () => {
  const p = scenario([actor(1218, 110, true, 0.7)], { spd: 180, weak: ['Fire'], toughness: 20 })
  assert.deepEqual(zone(p), [69.44, 125])
  p.enemy.count = 3
  assert.deepEqual(zone(p), [69.44, 69.44, 69.44, 125, 125, 125])
  p.team.unshift(actor(1303, 80, true))
  const z = zone(p)
  assert.equal(z.length, 6)
  assert.ok(z[0] > 69.44)
})
const ratio = () => actor(1305, 100, false, 0, true)
const proc = (p) => rolls(p).find((x) => x.kind === 'ratio:talent').chance
for (const resistance of [0, 1]) {
  test('Ratio counts March freeze before its own debuff with immunity ' + resistance, () => {
    const p = scenario([march(), ratio()], { spd: 80, statusRes: { freeze: resistance } })
    close(proc(p), resistance ? 0.4 : 0.6)
  })
  test('Ratio counts the actual Break effect, not the empty toughness bar, immunity ' + resistance, () => {
    const p = scenario([actor(1001, 125), ratio()], { weak: ['Ice'], statusRes: { freeze: resistance } })
    close(proc(p), resistance ? 0.4 : 0.6)
    p.enemy.mode = 'broken'
    close(proc(p), 0.4)
  })
}
test('Ratio counts Thanatoplum Rebloom on the previously attacked enemy', () => {
  for (const ult of [false, true]) {
    const p = scenario([actor(1303, 80, ult), actor(1008, 115), ratio()])
    close(proc(p), ult ? 0.6 : 0.4)
  }
})
const argenti = () => actor(1302, 100, false, 0, true)
const skill = (p) => run(p).timeline.find((e) => e.action === 'E')
for (const [set4, primary] of [
  [null, 540],
  ['116', 1080 / 1.94],
  ['117', 604.8],
]) {
  test('a single burn only affects the set bonus on the primary: ' + set4, () => {
    const carry = argenti()
    if (set4) carry.relics = { ...makeMember('1302').relics, set4, set2: null }
    const p = scenario([actor(1210, 100, false, 1), carry], { count: 3, toughness: 100 })
    const values = skill(p).targetDamage
    ;[primary, 540, 540].forEach((v, i) => close(values[i], v))
  })
}
const rm = (e) => actor(1303, 70, false, 0, false, e)
test('Reedside Promenade buffs ATK only on the target with a depleted gauge', () => {
  for (const e of [1, 2]) {
    const p = scenario([actor(1008, 125), argenti(), rm(e)], { count: 3, weak: ['Thunder'] })
    const values = skill(p).targetDamage
    ;[e === 1 ? 600 : 776.96448, 540, 540].forEach((v, i) => close(values[i], v))
  }
})
test('Reedside Promenade activates on the bounces after the first hit breaks a bar', () => {
  const p = scenario([actor(8005, 100, false, 0, true), rm(2)], { weak: ['Imaginary'] })
  const perHit = () =>
    skill(p)
      .hits.filter((h) => h.type === 'skill')
      .map((h) => h.damage)
  const hits = perHit()
  assert.equal(hits.length, 5)
  ;[225, 294.6292, 294.6292, 294.6292, 294.6292].forEach((v, i) => close(hits[i], v))
  p.enemy.mode = 'broken'
  perHit().forEach((x) => close(x, 294.6292))
})

import { setup } from '../test-support/battle.js'
import { hitDamage, hookApi } from '../vendor/engine2/sim.js'
import { randomState, sampleHit } from '../vendor/engine2/random.js'

const groupHit = { dmgType: 'skill', scaling: 'atk', mult: 1, target: 'aoe' }
test('Wastelander checks both imprisonment and CRIT chance on each enemy in trials', () => {
  const relics = { ...makeMember('1302').relics, set4: '112', set2: null }
  const { ctx, st } = setup([1302], {
    gear: [{ relics }],
    enemy: { count: 3 },
    options: { critMode: 'expected', ignoreConditions: false },
  })
  const origin = hookApi(st, ctx, 0)
  origin.addDebuff({ key: 'break:prison', stat: 'slow', value: 0.1, duration: 1 }, 1)
  origin.addDebuff({ key: 'x', stat: 'atkReduction', value: 0.1, duration: 1 }, 2)
  const r = hitDamage(st, ctx, 0, groupHit)
  const f = r.factors
  assert.equal(f.critRates.length, 3)
  ;[0, 0.1, 0.1].forEach((v, i) => assert.ok(Math.abs(f.critRates[i] - v) < Number.EPSILON))
  ;[0.5, 0.7, 0.5].forEach((v, i) => close(f.critDamages[i], v))
  const expected = [450, 450 * 1.07, 450 * 1.05]
  expected.forEach((v, i) => close(r.portions[i] * r.total, v))
  close(
    f.base * f.bonus * f.crit * f.def * f.res * f.vulnerability * f.toughness * f.rolls * f.final,
    r.total,
  )
  const seen = new Set()
  for (let n = 0; n < 500; n++) {
    const sample = structuredClone(r)
    st.rng = randomState(102, n)
    const amount = sampleHit(st, ctx, 0, sample, sample.total)
    const damage = sample.portions.map((x) => Math.round(x * amount))
    assert.equal(damage[0], 450)
    assert.ok([450, 765].includes(damage[1]))
    assert.ok([450, 675].includes(damage[2]))
    seen.add(damage.join(','))
  }
  assert.equal(seen.size, 4)
})
test('a cone gated by one DoT checks that recipient for grouped and explicitly targeted attacks', () => {
  const { ctx, st } = setup([1106], {
    gear: [{ lightcone: { id: '21022', superimposition: 1 } }],
    enemy: { count: 3 },
  })
  st.enemy.dots.push({ key: 'shock', position: 1, owner: 0, hit: { element: 'Thunder' } })
  const r = hitDamage(st, ctx, 0, groupHit)
  ;[450, 450 * 1.16, 450].forEach((v, i) => {
    close(r.portions[i] * r.total, v)
    close(hitDamage(st, ctx, 0, { ...groupHit, position: i }).total, v)
  })
})
test('Cruising in the Stellar Sea checks the HP of each actual recipient', () => {
  const { ctx, st } = setup([1002], {
    gear: [{ lightcone: { id: '24001', superimposition: 1 } }],
    enemy: { count: 3, maxHp: 500 },
    options: { critMode: 'expected' },
  })
  st.enemy.sides[0].damage = 260
  const r = hitDamage(st, ctx, 0, groupHit)
  assert.equal(r.factors.critRates.length, 3)
  ;[0, 0.08, 0].forEach((v, i) => assert.ok(Math.abs(r.factors.critRates[i] - v) < Number.EPSILON))
  ;[450, 468, 450].forEach((v, i) => close(r.portions[i] * r.total, v))
})
