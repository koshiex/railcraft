import test from 'node:test'
import assert from 'node:assert/strict'
import { close, setup } from '../test-support/battle.js'
import { advance, buildResult, logToArray } from '../vendor/engine2/sim.js'
import { chooseTargets, weights } from '../vendor/engine2/aggro.js'
import { attempt, trials } from '../server/trials.js'
import { presets, makeMember } from '../server/catalog.js'

function fight(ids, enemy = {}, spell = true) {
  const f = setup(ids, {
    cycles: 1,
    enemy: { attacks: 'auto', attackId: 1002017, spd: 100, ...enemy },
    stats: ids.map(() => ({ hp: 5000, spd: 20, def: 1000, energyRegen: 0.2 })),
  })
  if (spell && !f.st.custom[ids[0]].sprite) f.cast('skill')
  for (const t of f.st.timers) t.nextAv = 900
  for (const u of f.st.units) {
    u.nextAv = 800
    u.energy = 0
  }
  f.play = () => {
    advance(f.st, f.ctx)
    const attack = logToArray(f.st.log).find((e) => e.incoming)
    return { ...attack, team: buildResult(f.st, f.ctx, []).byMember }
  }
  return f
}

test('a living memosprite takes a separate AoE hit but both packets fill only the master gauge', () => {
  for (const [id, spirit] of [
    [1402, '11402'],
    [8007, '18007'],
    [8008, '18007'],
    [1413, '11413'],
    [1409, '11409'],
    [1512, '11512'],
  ]) {
    const f = fight([id])
    const before = f.st.custom[id].memoria
    const { incoming, team } = f.play()
    assert.deepEqual(
      incoming.map((x) => x.charId),
      [String(id), spirit],
    )
    assert.equal(incoming[1].owner, String(id))
    assert.equal(incoming[1].energyBefore, 12)
    assert.equal(incoming[1].energyAfter, 24)
    assert.equal(team[0].enemyEnergy.credited, 24)
    assert.equal(team[0].enemyEnergy.attacks, 2)
    assert.equal(team[0].enemyEnergy.sprite, 12)
    assert.equal(team[0].spriteReceived.taken, incoming[1].damage.taken)
    assert.equal(team[0].received.taken, incoming[0].damage.taken)
    if (id === 1413) assert.equal(f.st.custom[id].memoria - before, 4)
  }
})
test('the formation interleaves living memosprites, applies their own aggro, and drops a stale lock', () => {
  const f = fight([1413, 8007, 1102])
  f.cast('skill', 1)
  const { st, ctx } = f
  const blast = (locked) => chooseTargets(st, ctx, { target: 'blast', locked, position: 0 })
  assert.deepEqual(weights(st, ctx), [100, 500, 100, 100, 75])
  assert.deepEqual(
    blast(4).targeting.odds.map((t) => t.charId),
    ['1413', '11413', '8007', '18007', '1102'],
  )
  assert.deepEqual(blast(4).targets, [4, 0, 1])
  assert.deepEqual(blast(1).targets, [1, 4, 5])
  assert.deepEqual(blast(2).targets, [2, 5])
  st.custom[1413].sprite = null
  assert.equal(blast(4).targeting.reason, 'weighted')
  assert.equal(blast(1).targets.includes(4), false)
})
test('Aventurine shields an existing sprite independently, and never backfills a new summon', () => {
  const f = fight([8007, 1304])
  f.cast('skill', 1)
  const unit = f.st.units[0].buffs.find((b) => b.key === 'avent:wager')
  unit.value = 5
  const before = f.st.custom[8007].sprite.buffs.find((b) => b.key === 'avent:wager').value
  const { incoming } = f.play()
  assert.equal(incoming[0].damage.absorbed, 5)
  assert.equal(incoming[1].damage.shieldBefore, before)
  assert.ok(incoming[1].damage.absorbed > 5)
  assert.equal(incoming[1].regeneration.credited, 12)
  const later = fight([8007, 1304], {}, false)
  later.cast('skill', 1)
  later.cast('skill')
  const laterAttack = later.play()
  assert.ok(laterAttack.incoming[0].damage.absorbed > 0)
  assert.equal(laterAttack.incoming[1].damage.absorbed, undefined)
})
test('a defeated Garmentmaker grants separate talent energy, despawns, and leaves Aglaea alive', () => {
  const f = fight([1402])
  f.st.custom[1402].sprite.hpRatio = 0.001
  const { incoming, team } = f.play()
  assert.equal(incoming[1].hpAfter, 0)
  assert.equal(incoming[1].damage.lethal, true)
  assert.equal(team[0].spriteReceived.defeats, 1)
  assert.equal(team[0].received.firstLethal, undefined)
  assert.equal(f.st.custom[1402].sprite, null)
  assert.equal(
    f.st.timers.some((t) => t.id === 'aglaea:garmentmaker'),
    false,
  )
  assert.equal(team[0].enemyEnergy.credited, 24)
  close(f.st.units[0].energy, 24 + 20 * 1.2)
})
test('legacy manual schedules and untargetable companion units preserve the hero-only recipient list', () => {
  const f = fight([8007], { incoming: { target: 'all', energy: 10, rawDamage: 500 } })
  assert.deepEqual(
    f.play().incoming.map((r) => r.charId),
    ['8007'],
  )
  for (const [id, kind] of [
    [1407, 'netherwing'],
    [1415, 'demiurge'],
  ]) {
    const fixture = fight([id], {}, false)
    fixture.st.custom[id].sprite = { kind, hpRatio: 1 }
    assert.deepEqual(
      fixture.play().incoming.map((r) => r.charId),
      [String(id)],
    )
  }
})
test('seeded targeting and energy summaries include spirit focus and reconcile with every replay', () => {
  const profile = structuredClone(presets[0].profile)
  profile.team = ['1413', '1409', '8007', '1304'].map(makeMember)
  profile.battle.cycles = 2
  profile.options.beamWidth = 1
  Object.assign(profile.enemy, { attacks: 'auto', attackId: 1002040, spd: 145 })
  const seed = 387
  const batch = trials({ profile, iterations: 8, seed })
  const attacks = batch.totals.flatMap((_, index) =>
    attempt({ profile, index, seed }).timeline.filter((e) => e.targeting),
  )
  assert.ok(attacks.some((e) => e.incoming[0].owner))
  for (const r of batch.enemyEnergy) {
    const hits = attacks.flatMap((e) => e.incoming).filter((x) => (x.owner ?? x.charId) === r.charId)
    close(
      r.credited,
      hits.reduce((sum, x) => sum + x.regeneration.credited, 0),
    )
  }
  for (const e of attacks) {
    const row = batch.incoming.find((r) => r.charId === e.targeting.focus)
    assert.ok(row)
    assert.equal(row.owner, e.incoming[0].owner)
  }
})
