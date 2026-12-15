import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, presets } from '../server/catalog.js'
import { run } from '../server/model.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { setup, close } from '../test-support/battle.js'
import { advance, hookApi, logToArray } from '../vendor/engine2/sim.js'
import { cleanse, incapacitated } from '../vendor/engine2/enemy-effects.js'
import { randomState } from '../vendor/engine2/random.js'

test('a dominated hero uses the public Russian name in API receipts', () => {
  const p = structuredClone(presets[2].profile)
  p.enemy = { ...catalog.enemies.find((e) => e.attackId === 2004010), defeatAll: true, maxHp: 10000000 }
  p.options.beamWidth = 1
  const r = run(p)
  const actor = r.timeline.find((e) => e.enemyMove?.charmed)
  assert.ok(actor)
  assert.equal(actor.actor, catalog.characters.find((c) => c.id === actor.enemyMove.charmed).name)
  inspectReport(r, p)
})

function duel({ count = 2, cycles = 1, res = 0, spd = 40, seed } = {}) {
  const ids = [1105, 1106, 1104, 1102].slice(0, count)
  const f = setup(ids, {
    enemy: { level: 80, spd: 100, attackId: 2004010, attacks: 'auto' },
    cycles,
    sp: 2,
    stats: ids.map((_, i) => ({
      hp: 20000,
      atk: i ? 5000 : 1000,
      def: 1000,
      spd,
      effectRes: res,
      energyRegen: 0.2,
    })),
  })
  if (seed) f.st.rng = randomState(seed)
  advance(f.st, f.ctx)
  const events = logToArray(f.st.log)
  return {
    ...f,
    events,
    charm: events.find((e) => e.enemyMove?.afflicted),
    forced: events.find((e) => e.enemyMove?.charmed),
  }
}

test('Kafka advances a dominated ally, whose friendly fire pays no SP or energy. Only Cruelty pays +10', () => {
  const { st, events, charm, forced } = duel()
  const actions = events.filter((e) => e.enemyMove)
  assert.deepEqual(
    actions.map((e) => e.enemyMove.id),
    [200401001, 200401004, 200401004, 200401006],
  )
  assert.equal(charm.enemyMove.afflicted[0].charId, '1106')
  assert.equal(charm.enemyMove.afflicted[0].effects[0].advanced, 150)
  assert.equal(forced.enemyMove.charmed, '1106')
  assert.equal(forced.incoming[0].charId, '1105')
  close(forced.incoming[0].damage.raw, 552.320784 * 2 * 1.5)
  assert.equal(forced.incoming[0].regeneration.generated, 0)
  assert.equal(st.sp, 2)
  assert.equal(st.units[1].energy, 0)
  close(st.units[0].energy, 24)
  assert.equal(actions.at(-1).enemyMove.hits, 6)
  assert.equal(actions.at(-1).incoming[0].regeneration.generated, 12)
  assert.equal(events.at(-1).affliction.kind, 'shock')
  assert.ok(events.every((e) => e.av === 100))
  assert.equal(incapacitated(st.custom[1106], st.units[1]), true)
})

test('resisted Spirit Whisper still advances an ordinary action and never grants the unused SPHitBase', () => {
  const { st, charm, forced } = duel({ res: 1 })
  assert.equal(charm.enemyMove.afflicted[0].effects[0].success, false)
  assert.equal(charm.enemyMove.energy, 0)
  assert.equal(forced, undefined)
  assert.equal(st.pending.unit, 1)
  assert.equal(st.av, 100)
  assert.equal(st.units[1].energy, 0)
})

test('first cleanse removes Domination, which otherwise substitutes two actions without self-hits', () => {
  const f = duel()
  const api = hookApi(f.st, f.ctx, 1)
  assert.equal(cleanse(api), 'domination')
  assert.equal(incapacitated(api.custom, api.unit), false)
  const single = duel({ count: 1, cycles: 2, spd: 80 })
  const lost = single.events.filter((e) => e.enemyMove?.charmed)
  assert.equal(lost.length, 2)
  assert.ok(lost.every((e) => !e.incoming && e.enemyMove.missed))
  assert.equal(single.st.custom[1105].threats.domination, undefined)
  assert.equal(single.st.units[0].custom.enemyEnergy.attacks, 3)
})

test('seeded domination attacks another present ally with a clamped ATK weight', () => {
  const choices = new Set()
  for (let seed = 1; seed <= 48; seed++) {
    const f = duel({ count: 4, seed })
    const e = f.forced
    if (!e) continue
    const actor = e.enemyMove.charmed
    const target = e.incoming[0].charId
    assert.notEqual(actor, target)
    choices.add(actor + '>' + target)
    // Gepard adds 35% of his DEF to ATK.
    close(e.enemyMove.scale, actor === '1105' ? 1 : (2 * (actor === '1104' ? 5350 : 5000)) / (16350 / 4))
  }
  assert.ok(choices.size >= 8)
})
