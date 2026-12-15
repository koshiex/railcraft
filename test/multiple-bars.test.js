// https://honkai-star-rail.fandom.com/wiki/Tutorial/Multi-Layer_Toughness
import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance } from '../vendor/engine2/sim.js'
import { catalog, presets } from '../server/catalog.js'
import { run } from '../server/model.js'

const enemy = { bars: 3, allowBreak: true, toughness: 30, spd: 100, weak: ['Physical'] }
const battle = (overrides = {}) =>
  setup([1105], { stats: [{ breakEffect: 0 }], enemy: { ...enemy, ...overrides } })
const breakDamage = 3767.5533 * 2 * (0.5 + 10 / 40) * 0.5 * 0.9

test('partial bars cause only Break damage, the last one delays and applies Bleed. Recovery fills all bars', () => {
  const { st, cast, ctx } = battle()
  close(st.enemy.toughness, 90)
  for (let i = 1; i <= 3; i++) {
    const event = cast('basic')
    close(event.damage, 450 + breakDamage)
    const hits = event.hits.filter((h) => h.type === 'break')
    assert.equal(hits.length, 1)
    assert.equal(!!hits[0].partial, i < 3)
    close(st.enemy.toughness, 90 - 30 * i)
    assert.equal(st.enemy.broken, i === 3)
    close(st.enemy.nextAv, i < 3 ? 100 : 125)
    assert.equal(st.enemy.breaks, i < 3 ? 0 : 1)
    assert.deepEqual(
      st.enemy.dots.map((d) => d.key),
      i < 3 ? [] : ['break:Physical'],
    )
  }
  st.units[0].nextAv = 150
  advance(st, ctx)
  assert.equal(st.enemy.broken, false)
  close(st.enemy.toughness, 90)
})

test('a reduction crosses multiple boundaries in order, counting real loss only and spending no overflow on Exo', () => {
  const { st, cast } = battle({ toughness: 9 })
  st.shared.exoMax = 10
  const event = cast('basic')
  close(event.toughnessReduced, 27)
  const hits = event.hits.filter((h) => h.type === 'break')
  assert.deepEqual(
    hits.map((h) => !!h.partial),
    [true, true, false],
  )
  for (const h of hits) close(h.dmg, 3767.5533 * 2 * (0.5 + 3 / 40) * 0.5 * 0.9)
  close(st.shared.exo, 10)
  assert.equal(st.enemy.breaks, 1)
  const exo = cast('basic').hits.find((h) => h.exo)
  close(exo.dmg, 3767.5533 * 2 * (0.5 + 3 / 40) * 0.5)
  assert.equal(st.enemy.breaks, 2)
})

test('initial Septimus has three 60-point bars. Public report exposes remaining total and partial breaks', () => {
  const [name] = Object.entries(catalog.enemySources).find(([, s]) => s.id === '3025010')
  const choir = catalog.enemies.find((e) => e.name === name)
  assert.deepEqual([choir.bars, choir.toughness], [3, 60])
  const p = structuredClone(presets[0].profile)
  p.enemy = { ...choir, toughness: 10, weak: ['Physical'] }
  const member = structuredClone(catalog.characters.find((c) => c.id === '1105').member)
  member.policy.mode = 'basicOnly'
  member.policy.ultMode = 'off'
  p.team = [member]
  p.battle.cycles = 4
  p.options.techniques = false
  const r = run(p)
  const hits = r.timeline.filter((e) => e.hits.some((h) => h.type === 'break'))
  assert.deepEqual(
    hits.slice(0, 3).map((e) => e.toughness),
    [20, 10, 0],
  )
  assert.equal(hits[0].hits.find((h) => h.type === 'break').partial, true)
  assert.equal(hits[0].broken, false)
  assert.equal(hits[2].broken, true)
  for (const bars of [0, 1.5, 10]) assert.throws(() => run({ ...p, enemy: { ...p.enemy, bars } }))
})

test('single-bar profiles retain identical behaviour without the new field', () => {
  const p = structuredClone(presets[0].profile)
  assert.deepEqual(run({ ...p, enemy: { ...p.enemy, bars: 1 } }), run(p))
})
