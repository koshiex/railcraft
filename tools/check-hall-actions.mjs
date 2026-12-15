import assert from 'node:assert/strict'
import { catalog, presets } from '../server/catalog.js'
import { configuration } from '../server/model.js'
import { withWave } from '../shared/hall.js'
import { setup } from '../test-support/battle.js'
import { advance, logToArray } from '../vendor/engine2/sim.js'

// Defer normal turns until the end of the observation. Otherwise breaks,
// counters and kills hide the enemy scripts we want to compare to raw tables.
function observe(wave, foes) {
  const stage = catalog.stages.find((s) => s.key === wave.key)
  const ids = [1211, 1106, 1101, 1303]
  const profile = withWave(presets[0].profile, stage, undefined, false, true)
  const { st, ctx } = setup(ids, {
    enemy: configuration(profile).enemy,
    stats: ids.map(() => ({ hp: 5e6, def: 1000, energyRegen: 0, effectRes: 0 })),
    cycles: 8,
    options: { details: true },
  })
  const lineup = [st.enemy, ...st.enemy.sides]
  const slots = wave.positions.length === 3 ? [1, 0, 2] : wave.positions.map((_, i) => i)
  assert.equal(lineup.length, slots.length, wave.key)
  for (const [index, slot] of slots.entries()) {
    const raw = wave.positions[slot]
    const p = raw.body ?? raw
    const label = wave.key + ' · ' + p.id
    const actual = lineup[index]
    assert.equal(ctx.foes[index].cfg.name, foes[p.id].name, label)
    assert.equal(actual.spdCur, p.spd, label)
    assert.ok(Math.abs(actual.nextAv - (foes[p.id].initial * 10000) / p.spd) < 1e-7, label + ' · AV')
    assert.ok(Math.abs(actual.toughness - p.bar * 3) < 1e-6, label + ' · стойкость')
  }
  const end = 795
  for (;;) {
    for (const u of st.units) u.nextAv = end
    const old = st.av
    advance(st, ctx)
    if (!st.pending || st.av >= end - 1e-6) break
    // Swarm can give an immediate turn to its nemesis.
    assert.ok(st.av > old, wave.key + ' · очередь остановилась')
    st.pending = null
  }
  return logToArray(st.log).filter((e) => e.incoming?.length)
}

function energyMultiplier(e, hit, index) {
  const move = e.enemyMove
  if (move.bounces) {
    assert.equal(e.targeting.path.length, move.bounces)
    return e.targeting.path.filter((id) => id === hit.charId).length
  }
  if (move.id === 202303002 && index > 0) return 0.5
  if ([102301005, 800301001].includes(move.id) && hit.bonus) return 2
  if (move.id === 403401004) return 1 + e.vessels.count / 2
  return 1
}

export function checkHallActions(waves, foes, skills) {
  const raw = new Map(skills.map((s) => [s.SkillID, s]))
  let receipts = 0
  for (const wave of waves) {
    const actions = observe(wave, foes)
    assert.ok(actions.length, wave.key + ' · нет атак')
    for (const e of actions) {
      const id = e.enemyMove?.id
      const label = wave.key + ' · ' + id + ' @ ' + e.av
      const base = raw.get(id)?.SPHitBase?.Value
      assert.ok(base > 0, label)
      if (e.enemyMove.bounces)
        assert.deepEqual(new Set(e.incoming.map((h) => h.charId)), new Set(e.targeting.path), label)
      for (const [index, hit] of e.incoming.entries()) {
        const expected = base * energyMultiplier(e, hit, index)
        assert.equal(hit.regeneration.base, expected, label + ' · ' + hit.charId)
        receipts++
      }
    }
  }
  return { firstTurns: waves.reduce((sum, w) => sum + w.positions.length, 0), energyReceipts: receipts }
}
