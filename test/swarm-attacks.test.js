import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, logToArray, hookApi, cloneState } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'
import { configuration } from '../server/model.js'
import { catalog, presets } from '../server/catalog.js'
import { withWave } from '../shared/hall.js'
const atk = 625.5117
const stage = catalog.stages.find((w) => w.key === '12.1.2')
const enemy = configuration(withWave(presets[0].profile, stage, 0, false, true)).enemy
const single = { hp: 30000, def: 1150, spd: 30, critRate: 0, effectRes: 0 }
function setupSwarm(ids = [1105, 1009], effectRes = 0, seed) {
  const f = setup(ids, {
    options: { details: true, critMode: 'never' },
    stats: ids.map(() => ({ ...single, effectRes })),
    enemy: { ...enemy, nemesis: 1 },
  })
  if (seed != null) f.st.rng = randomState(1212, seed)
  advance(f.st, f.ctx)
  assert.equal(f.st.pending?.unit, 0)
  f.st.pending = null
  for (const u of f.st.units) u.nextAv = 350
  return f
}
const events = (f, type) => logToArray(f.st.log).filter((e) => e.action === type)
const stings = (f) => events(f, 'sting')
function tick(f, time = 101) {
  f.st.units[0].nextAv = time
  f.st.pending = null
  advance(f.st, f.ctx)
}
function isolate(f) {
  f.st.enemy.nextAv = 1000
  for (const side of f.st.enemy.sides) side.nextAv = 1000
}
test('Each sting targets the nemesis, gives energy and one shared Wind Shear stack. Three ticks roll together', () => {
  const f = setupSwarm()
  tick(f, 140)
  const hits = stings(f)
  assert.equal(hits.length, 4)
  for (const [i, e] of hits.entries()) {
    assert.equal(e.position, i + 1)
    assert.equal(e.targeting?.reason, 'nemesis')
    assert.equal(e.targeting.focus, '1105')
    assert.deepEqual(
      e.targeting.odds.map((o) => o.chance),
      [1, 0],
    )
    const h = e.incoming[0]
    close(h.energyAfter - h.energyBefore, 10)
    close(h.damage.raw, 2 * atk)
    close(h.damage.taken, atk)
    assert.deepEqual(h.windShear, { chance: 1, success: true, stacks: i + 1 })
  }
  const energy = f.st.units[0].energy
  isolate(f)
  for (const t of [170, 200, 230]) tick(f, t)
  const dots = events(f, 'windShear')
  assert.deepEqual(
    dots.map((e) => e.windShear.left),
    [2, 1, 0],
  )
  for (const e of dots) {
    assert.equal(e.windShear.stacks, 4)
    close(e.windShear.amount, atk)
    close(e.windShear.incoming[0].damage.raw, 4 * 0.5 * atk)
    close(e.windShear.incoming[0].damage.taken, atk)
  }
  close(f.st.units[0].energy, energy)
})
test('Further stings refresh duration and cannot exceed five stacks', () => {
  const f = setupSwarm()
  tick(f, 140)
  tick(f, 164)
  const last = stings(f).at(-1).incoming[0]
  assert.equal(last.windShear.stacks, 5)
  assert.deepEqual(
    events(f, 'windShear').map((e) => [e.windShear.stacks, e.windShear.left]),
    [
      [4, 2],
      [5, 2],
    ],
  )
})
test('Effect hit rate 36% and one roll per sting in the sampled fight, deterministic resistance 100%', () => {
  const f = setupSwarm([1105], 1)
  tick(f)
  assert.equal(stings(f)[0].incoming[0].windShear.success, false)
  assert.equal(events(f, 'windShear').length, 0)
  const results = []
  for (let i = 0; i < 24; i++) {
    const f = setupSwarm([1105], 0.5, i)
    const twin = { st: cloneState(f.st), ctx: f.ctx }
    tick(f)
    tick(twin)
    const shear = stings(f)[0].incoming[0].windShear
    close(shear.chance, 0.68)
    assert.deepEqual(shear, stings(twin)[0].incoming[0].windShear)
    assert.equal(events(f, 'windShear').length, Number(shear.success))
    results.push(shear.success)
  }
  assert.equal(new Set(results).size, 2)
})
test('A sting uses its own attack modifiers on impact and snapshots attack for Wind Shear', () => {
  const f = setupSwarm()
  hookApi(f.st, f.ctx, 0).addDebuff({ key: 'test', stat: 'atkReduction', value: 0.4, duration: 1 }, 1)
  tick(f)
  const e = stings(f)[0].incoming[0]
  close(e.damage.taken, atk * 0.6)
  assert.ok(!f.st.enemy.sides[0].debuffs.some((b) => b.key === 'test'))
  close(events(f, 'windShear')[0].windShear.amount, 0.5 * atk * 0.6 * 0.5)
})
test('Fu Xuan sharing does not generate a second Wind Shear or energy. Shields absorb periodic damage', () => {
  const f = setupSwarm([1105, 1208])
  f.cast('skill', 1)
  hookApi(f.st, f.ctx, 0).addBuff({ key: 'fixture', stat: 'shield', value: 5000 })
  tick(f)
  const [target, transfer] = stings(f)[0].incoming
  close(target.damage.raw, 2 * atk * 0.35)
  close(transfer.damage.raw, 2 * atk * 0.65)
  close(transfer.energyBefore, transfer.energyAfter)
  assert.equal(transfer.windShear, undefined)
  assert.ok(target.damage.absorbed > 0)
  const dot = events(f, 'windShear')[0].windShear
  close(dot.amount, 0)
  assert.ok(dot.incoming[0].damage.absorbed > 0)
  close(dot.incoming[1].damage.transferred, 0.5 * atk * 0.65)
})

function counterFixture(id, position = 3, enhanced = false, seed) {
  const f = setupSwarm([id, 1105], 0, seed)
  isolate(f)
  const api = hookApi(f.st, f.ctx, 0)
  for (let p = 0; p < 5; p++)
    api.addDebuff({ key: 'test', stat: 'weak_' + (id === 1001 ? 'Ice' : 'Physical'), value: 1 }, p)
  delete f.st.enemy.markedByClara
  f.st.enemy.sides[position - 1].nextAv = 90
  if (id === 1001) api.addBuff({ key: 'fixture', stat: 'shield', value: 5000 })
  if (enhanced) f.cast('ult')
  if (id === 1507) for (const s of [f.st.enemy, ...f.st.enemy.sides]) s.debuffs = []
  const bars = () => [f.st.enemy, ...f.st.enemy.sides].map((s) => s.toughness)
  const before = bars()
  tick(f)
  return { f, hit: events(f, 'F').at(-1), delta: bars().map((v, i) => before[i] - v) }
}
test('An ordinary Clara counter damages, marks and reduces toughness of the attacking sting only', () => {
  const { f, hit, delta } = counterFixture(1107)
  assert.equal(hit.hits[0].position, 3)
  assert.equal(hit.focus, 3)
  assert.deepEqual(delta, [0, 0, 0, 30, 0])
  assert.deepEqual(
    [f.st.enemy, ...f.st.enemy.sides].map((e) => !!e.markedByClara),
    [false, false, false, true, false],
  )
  const skill = f.cast('skill')
  assert.equal(skill.hits.at(-1).position, 3)
  assert.equal(f.st.enemy.sides[2].markedByClara, undefined)
})
test('March responds to a sting that hit a shield, not to the boss', () => {
  const { hit, delta } = counterFixture(1001)
  assert.equal(hit.hits[0].position, 3)
  assert.equal(hit.focus, 3)
  assert.deepEqual(delta, [0, 0, 0, 30, 0])
})
test('Enhanced Clara and normal Yunli hit the one or two actual neighbours of the sting', () => {
  for (const id of [1107, 1221])
    for (const p of [1, 2, 3, 4]) {
      const { hit, delta } = counterFixture(id, p, id === 1107)
      assert.equal(hit.hits[0].position, p)
      const near = p < 3 ? [0, p + 2] : [p - 2]
      const splash = hit.hits[1]
      assert.deepEqual((splash.positions ?? [splash.position]).slice().sort(), near)
      assert.deepEqual(
        delta,
        Array.from({ length: 5 }, (_, i) => (near.includes(i) || i === p ? 30 : 0)),
      )
    }
})
test('Cull attacks the same sting over eight strikes, then six independent bounces of 2.5 toughness', () => {
  for (const seed of [undefined, 123]) {
    const { hit, delta } = counterFixture(1221, 3, true, seed)
    assert.equal(hit.hits.length, 22)
    for (let i = 0; i < 16; i++) assert.equal(hit.hits[i].position, i % 2 ? 1 : 3)
    close(
      delta.reduce((a, b) => a + b, 0),
      2 * 30 + 6 * 7.5,
    )
    if (seed == null) delta.forEach((n, i) => close(n, 9 + ([1, 3].includes(i) ? 30 : 0)))
    else for (const h of hit.hits.slice(16)) assert.ok(Number.isInteger(h.position))
  }
})
test('An incoming sting refreshes Mortenax’s binding on itself alone', () => {
  const { f } = counterFixture(1507, 3, true)
  assert.deepEqual(
    [f.st.enemy, ...f.st.enemy.sides].map((s) => s.debuffs.some((b) => b.key === 'mortenax:def')),
    [false, false, false, true, false],
  )
})

const trend = { lightcone: { id: '21016', superimposition: 1 } }
function preservation(sample) {
  const f = setup([1104, 1308], {
    options: { details: true, critMode: 'never' },
    stats: [single, single],
    enemy: { ...enemy, nemesis: 1, burnImmune: true },
    gear: [trend],
  })
  advance(f.st, f.ctx)
  f.st.pending = null
  for (const u of f.st.units) u.nextAv = 350
  isolate(f)
  if (sample != null) f.st.rng = randomState(892, sample)
  f.st.enemy.sides[1].nextAv = 75
  f.st.enemy.sides[3].nextAv = 85
  return f
}
test('Trend checks Burn immunity on each attacker. Independent DoTs and Acheron stacks survive repeated sting attacks', () => {
  const f = preservation()
  const a = f.st.custom[1308]
  assert.equal(a.dreams, 5)
  tick(f, 151)
  assert.deepEqual(
    stings(f).map((e) => e.position),
    [2, 4, 2, 4],
  )
  assert.deepEqual(
    f.st.enemy.dots.map((d) => [d.position, d.remaining, d.owner]),
    [
      [2, 2, 0],
      [4, 2, 0],
    ],
  )
  assert.equal(a.dreams, 9)
  assert.deepEqual(a.knots, [5, 0, 2, 0, 2])
  assert.deepEqual(
    events(f, 'DoT').map((e) => e.hits[0].position),
    [2, 4],
  )
})
test('Trend uses the resistances of a summoned attacker and reports the result on its own action', () => {
  const outcomes = new Set()
  for (let index = 0; index < 16; index++) {
    const f = preservation(index)
    tick(f, 91)
    for (const entry of stings(f)) {
      const check = entry.checks.find((t) => t.kind.includes('Тренд'))
      close(check.chance, 0.7)
      outcomes.add(check.success)
      assert.equal(
        check.success,
        f.st.enemy.dots.some((d) => d.position === entry.position),
      )
    }
  }
  assert.equal(outcomes.size, 2)
})
test('A two-action boss can grant two Slashed Dreams, while Trend and Ashen Roast on one action count once', () => {
  for (const ids of [
    [1104, 1308],
    [1104, 1308, 1218],
  ]) {
    const f = setup(ids, {
      options: { details: true, critMode: 'never' },
      gear: [trend],
      stats: ids.map(() => ({ ...single, effectHitRate: 2 })),
      enemy: {
        behavior: 'sam',
        allowBreak: true,
        scriptAttack: 610.105752,
        level: 90,
        spd: 158.4,
        maxHp: 1752061,
        toughness: 200,
      },
    })
    if (ids.length === 3) f.cast('ult', 2)
    const before = f.st.custom[1308].dreams
    f.st.enemy.samEnergy = 5
    f.st.enemy.samStep = 2
    tick(f, 70)
    assert.equal(f.st.enemy.turns, 1)
    assert.deepEqual(
      events(f, 'enemy').map((e) => [e.sam.skills[0], e.incoming[0].charId]),
      [
        [1, '1104'],
        [5, '1104'],
      ],
    )
    assert.equal(f.st.custom[1308].dreams, before + 2)
    assert.equal(f.st.enemy.dots.filter((d) => d.key.startsWith('lc:trend')).length, 1)
  }
})
