import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, close } from '../test-support/battle.js'
import { advance, logToArray } from '../vendor/engine2/sim.js'
import { enemies } from '../server/enemies.js'
import { catalog, presets } from '../server/catalog.js'
import { run } from '../server/model.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { validateProfile } from '../shared/schema.js'

const actions = {
  1003010: [100301001, 10],
  1004020: [100402001, 10],
  1005012: [100501201, 10],
  1014010: [101401001, 15],
  1022010: [102201001, 15],
  2004010: [200401001, 10],
  2005010: [200501002, 10],
  2013010: [201301002, 5],
  2024010: [202401005, 20],
  3024010: [302401001, 15],
  3025010: [302501001, 10],
  8012010: [801201001, 10],
  8015021: [801502101, 10],
}
test('all 13 catalog enemies attack without manual input at their real speed, while the last dummy is passive', () => {
  assert.deepEqual(
    enemies
      .slice(0, -1)
      .map((e) => e.attackId)
      .sort(),
    Object.keys(actions).map(Number).sort(),
  )
  for (const enemy of enemies) {
    const p = structuredClone(presets[0].profile)
    p.enemy = { ...enemy, mode: 'locked' }
    p.battle.cycles = 2
    p.options.beamWidth = 1
    validateProfile(p, catalog)
    const r = run(p)
    inspectReport(r, p)
    const first = r.timeline.find((e) => e.incoming)
    if (enemy.name === 'Манекен') {
      assert.equal(first, undefined)
      continue
    }
    assert.ok(first, enemy.name)
    assert.deepEqual(
      [first.enemyMove.id, first.incoming[0].regeneration.base],
      actions[enemy.attackId],
      enemy.name,
    )
    close(first.av, ((enemy.initialAVRatio ?? 1) * 10000) / enemy.spd)
    assert.ok(
      !run({ ...p, enemy: { ...p.enemy, attacks: 'off' } }).timeline.some((e) => e.incoming),
      enemy.name,
    )
  }
})
function play(attackId, cycles = 2, immune = true) {
  const { st, ctx } = setup([1102, 1105], {
    cycles,
    enemy: { name: 'Босс', attackId, level: 80, spd: 100, attacks: 'auto', mode: 'normal' },
    stats: [1, 2].map(() => ({ spd: 5, hp: 50000, def: 2000, effectRes: immune ? 1 : 0, energyRegen: 0.2 })),
  })
  advance(st, ctx)
  return { st, ctx, moves: logToArray(st.log).filter((e) => e.enemyMove) }
}
test('Svarog Shrewd Bombing is a single reaction with twelve 2-Energy hits on each character and a post-damage defense reduction', () => {
  const { moves } = play(1014010, 2, false)
  const volley = moves.find((e) => e.enemyMove.id === 101401004)
  assert.equal(volley.enemyMove.hits, 12)
  assert.equal(volley.incoming.length, 2)
  for (const r of volley.incoming) {
    close(r.damage.raw, 2.4 * 552.320784)
    close(r.damage.defense, 1 / 3)
    close(r.regeneration.base, 2 * 12)
    close(r.regeneration.generated, 28.8)
    assert.equal(r.effects[0].kind, 'defDown')
    close(r.effects[0].amount, 0.3)
    assert.equal(r.effects[0].success, true)
  }
})
test('only damaging steps feed the team. Summons, buffs and a nominal SPHitBase with no direct hit do not', () => {
  const { moves } = play(1004020, 3)
  assert.deepEqual(
    moves.map((e) => [e.enemyMove.id, e.incoming?.[0].regeneration.base ?? 0]),
    [
      [100402001, 10],
      [100402002, 15],
      [100402005, 0],
      [100402003, 0],
      [100402004, 15],
    ],
  )
  const kafka = play(2004010, 1)
  assert.equal(kafka.moves[1].enemyMove.energy, 0)
  assert.equal(kafka.moves[1].incoming, undefined)
  const phantylia = play(8015020, 3)
  assert.deepEqual(
    phantylia.moves.map((e) => e.enemyMove.id),
    [801502004, 801502001, 801502002, 801502001, 801502003, 801502001],
  )
  close(phantylia.moves[4].incoming[0].effects[0].delay, 600)
})
test('in the story and weekly fights the same lock ends with different damage and energy', () => {
  const story = play(1005010)
  const weekly = play(1005012)
  const a = story.moves[2].incoming[0],
    b = weekly.moves[2].incoming[0]
  assert.equal(a.regeneration.base, 20)
  assert.equal(b.regeneration.base, 15)
  close(a.damage.raw, 9.5 * 552.320784)
  close(b.damage.raw, 6.5 * 552.320784)
  assert.equal(a.effects, undefined)
  assert.equal(b.effects[0].kind, 'freeze')
})
