import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { catalog, presets } from '../server/catalog.js'
import { configuration } from '../server/model.js'
import { withWave } from '../shared/hall.js'
import { advance, castSkill, cloneState, hookApi, logToArray } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { targetAt } from '../vendor/engine2/targets.js'
import { cleanse, lostTurn } from '../vendor/engine2/enemy-effects.js'
import { lycanTurn, nextLycan } from '../vendor/engine2/lycan.js'
import { randomState } from '../vendor/engine2/random.js'
import { summon } from '../vendor/engine2/overrides/_memory.js'

// Monster_W2_LycanMecha_00 and Monster_W2_Lycan_00, MoC 1037 floor 4.
// https://myhsr.wiki/monster/2033010
const coffin = 2033010,
  claw = 203301001,
  roar = 203301002,
  moon = 203301003,
  poison = 203301004,
  algorithm = 203301005
const normal = 10000 / 132
const soldier = 10000 / 91.3
const interval = 10000 / 171.6
const first = soldier + (2 * normal - soldier) / 1.3
const finish = soldier + 10000 / 60
const hits = (log) => log.filter((e) => e.enemyMove?.attackId === coffin)
const ids = (log) => hits(log).map((e) => e.enemyMove.id)
const records = (log) => log.filter((e) => e.lycan)

function fight({ key = '4.1.1', focus, heroes = [1211, 1105, 1106, 1402], auto = true } = {}) {
  const stage = catalog.stages.find((s) => s.key === key)
  const enemy = configuration(withWave(presets[0].profile, stage, focus, false, true)).enemy
  if (!auto) enemy.attacks = 'off'
  const { st, ctx } = setup(heroes, {
    enemy,
    stats: heroes.map(() => ({ hp: 90000, def: 1000, effectRes: 0, energyRegen: 0 })),
    options: { details: true },
  })
  const view = () => combatView(st, ctx)
  const pos = () => view().foes.findIndex((f) => f.cfg.attackId === coffin)
  const foe = () => targetAt(st, pos())
  const api = (i = 0) => hookApi(st, ctx, i)
  const until = (at, state = st) => {
    state.pending = null
    for (const u of state.units) u.nextAv = at
    advance(state, ctx)
    return logToArray(state.log)
  }
  const strike = ({ p = pos(), actor = 0, mult = 0.1, bar = 0, kind = 'basic', memo = false } = {}) => {
    const h = { target: 'single', position: p, dmgType: kind, asMemo: memo, scaling: 'atk', mult }
    const s = { ...ctx.members[actor].skills.basic, hits: [h], toughness: { main: bar, focus: p }, spCost: 0 }
    return castSkill(st, ctx, actor, s, 'A', { noSP: true, noEnergy: true })
  }
  return { st, ctx, api, view, foe, pos, until, strike }
}

test('4.1.1 both allied attacks count towards four, the insert is harmless and preserves the unfinished interval', () => {
  const f = fight()
  const log = f.until(111)
  const events = records(log)
  assert.deepEqual(
    events.map((e) => e.lycan.kind),
    ['stack', 'stack', 'stack', 'stack', 'start'],
  )
  assert.deepEqual(
    events.slice(0, 4).map((e) => e.lycan.count),
    [1, 2, 3, 4],
  )
  assert.deepEqual(
    events.slice(0, 4).map((e) => e.enemyMove.attackId),
    [coffin, coffin, 1002040, 1002040],
  )
  assert.ok(events.every((e) => e.lycan.position === 0 && e.lycan.max === 4))
  assert.deepEqual(ids(log), [claw, roar, moon])
  const start = events.at(-1)
  close(start.av, soldier)
  close(start.lycan.until, finish)
  close(start.lycan.haste, 0.3)
  assert.equal(start.enemyMove.energy, 0)
  assert.ok(!start.incoming?.length)
  close(f.foe().spdCur, 171.6)
  close(f.foe().nextAv, first)
  close(nextLycan(f.st, f.ctx), finish)
})
test('20011 ends at a full interval, 004 and 005 alternate once per turn and ordinary 001+002 resume', () => {
  const f = fight()
  const log = f.until(340)
  const form = hits(log)
  assert.deepEqual(ids(log).slice(0, 8), [claw, roar, moon, poison, algorithm, poison, claw, roar])
  for (let j = 0; j < 3; j++) close(form[3 + j].av, first + j * interval)
  const end = records(log).find((e) => e.lycan.kind === 'end')
  close(end.av, finish)
  close(form[6].av, finish + (first + interval * 3 - finish) * 1.3)
  assert.equal(form[6].av, form[7].av)
  assert.ok(!log.some((e) => e.lycan?.kind === 'stack' && e.av > soldier + 0.01 && e.av < finish))
})
test('004 targets all and 005 adds 180% with no extra energy only on frightened enemies', () => {
  const f = fight()
  const log = f.until(145)
  const strike = hits(log).at(-1)
  assert.equal(strike.enemyMove.id, poison)
  assert.equal(strike.incoming.length, 4)
  for (const packet of strike.incoming) {
    close(packet.regeneration.base, 20)
    close(packet.damage.raw, 494.062902 * 1.2)
    assert.ok(packet.effects.some((e) => e.kind === 'fearPre' && e.success))
  }
  f.api(1).addDebuff({ stat: 'taunt', value: 1, key: 'test:focus' }, 0)
  f.strike({ actor: 0 })
  f.strike({ actor: 1, p: 1 })
  f.strike({ actor: 2, kind: 'additional' })
  assert.equal(f.api().custom.threats.fearPre, undefined)
  assert.ok(f.api(1).custom.threats.fearPre)
  assert.ok(f.api(2).custom.threats.fearPre)
  const blast = hits(f.until(205)).at(-1)
  assert.equal(blast.enemyMove.id, algorithm)
  assert.equal(blast.incoming.length, 3)
  for (const packet of blast.incoming) {
    const scale = { 1211: 1.8, 1105: 5, 1106: 3.6 }[packet.charId]
    close(packet.damage.raw, 494.062902 * scale)
    close(packet.regeneration.base, 15)
  }
})
test('an ordinary turn is allowed before Terror Grip becomes one skipped turn, then control expires', () => {
  const f = fight()
  f.until(145)
  const api = f.api()
  assert.equal(lostTurn(api.custom), undefined)
  assert.equal(api.custom.threats.fearPre.left, 1)
  f.st.pending = null
  for (const u of f.st.units) u.nextAv = 158
  f.st.units[0].nextAv = 150
  advance(f.st, f.ctx)
  const skipped = logToArray(f.st.log).filter((e) => e.affliction?.kind === 'fear')
  assert.equal(skipped.length, 1)
  assert.equal(skipped[0].charId, '1211')
  assert.equal(api.custom.threats.fearPre, undefined)
  assert.equal(api.custom.threats.fear.left, 1)
  lycanTurn(api)
  assert.equal(lostTurn(api.custom), undefined)
  assert.equal(api.custom.threats.fear, undefined)
})
test('breaking Moon Rage cancels its timer, restores ordinary speed and leaves an independent branch intact', () => {
  const f = fight()
  f.until(111)
  const branch = cloneState(f.st)
  const action = f.strike({ bar: 360 })
  assert.equal(action.lycan.kind, 'break')
  assert.equal(nextLycan(f.st, f.ctx), Infinity)
  close(f.foe().spdCur, 132)
  close(nextLycan(branch, f.ctx), finish)
  assert.ok(!ids(f.until(218)).includes(poison))
  assert.ok(ids(f.until(218, branch)).includes(poison))
})
test('4.1.2 a side Casket keeps its mark through promotion, then death removes only the precursor', () => {
  const f = fight({ key: '4.1.2', focus: 1 })
  const log = f.until(145)
  assert.equal(f.pos(), 1)
  assert.equal(hits(log).at(-1).enemyMove.id, poison)
  assert.equal(records(log).at(-1).lycan.position, 1)
  assert.equal(f.api().custom.threats.fearPre.slot, 1)
  f.strike({ p: 0, mult: 1e5 })
  assert.equal(f.pos(), 0)
  assert.equal(f.api().custom.threats.fearPre.slot, 1)
  f.strike({ actor: 0 })
  assert.equal(f.api().custom.threats.fearPre, undefined)
  assert.equal(cleanse(f.api(2), true), 'fearPre')
  const victim = f.api(1)
  lycanTurn(victim)
  lycanTurn(victim)
  assert.equal(lostTurn(victim.custom), 'fear')
  f.strike({ actor: 0, mult: 1e5 })
  assert.equal(victim.custom.threats.fearPre, undefined)
  assert.equal(lostTurn(victim.custom), 'fear')
  assert.equal(f.api(3).custom.threats.fearPre, undefined)
})
test('4.2.2 both focus choices begin the moon timer once at the shared opening AV', () => {
  for (const focus of [0, 1]) {
    const f = fight({ key: '4.2.2', focus })
    const log = f.until(139)
    const starts = records(log).filter((e) => e.lycan.kind === 'start')
    assert.equal(starts.length, 1)
    const [start] = starts
    close(start.av, normal)
    assert.equal(start.lycan.position, 1 - focus)
    close(start.lycan.until, normal + 10000 / 60)
    const area = hits(log).at(-1)
    assert.equal(area.enemyMove.id, poison)
    close(area.av, normal + interval)
  }
})
test('the master and a memosprite remove only their own Terror Grip', () => {
  const f = fight()
  const owner = f.api(3)
  summon(owner, 'garmentmaker', 0.4)
  const area = hits(f.until(145)).at(-1)
  assert.ok(area.incoming.some((h) => h.charId === '11402'))
  assert.ok(owner.custom.threats.fearPre)
  const pet = owner.custom.sprite
  assert.ok(pet.threats.fearPre)
  f.strike({ actor: 3, memo: true })
  assert.equal(pet.threats.fearPre, undefined)
  assert.ok(owner.custom.threats.fearPre)
  f.strike({ actor: 3 })
  assert.equal(owner.custom.threats.fearPre, undefined)
})
test('Terror Grip uses 100% base chance, 20% enemy EHR and the victim’s own Effect RES in trials', () => {
  const simulate = (seed) => {
    const f = fight()
    f.api(2).addBuff({ key: 'res', stat: 'effectRes', value: 0.5 })
    f.st.rng = randomState(seed, 0)
    const area = hits(f.until(145)).at(-1)
    const hit = area.incoming.find((e) => e.charId === '1106')
    const roll = hit.effects.find((e) => e.kind === 'fearPre')
    close(roll.chance, 0.6)
    assert.equal(!!f.api(2).custom.threats?.fearPre, roll.success)
    lycanTurn(f.api(2))
    lycanTurn(f.api(2))
    assert.equal(!!f.api(2).custom.threats?.fear, roll.success)
    return roll.success
  }
  const outcomes = Array.from({ length: 10 }, (_, seed) => simulate(seed))
  assert.equal(new Set(outcomes).size, 2)
  assert.deepEqual(
    outcomes,
    outcomes.map((_, seed) => simulate(seed)),
  )
})
test('no Moon Rage in a profile without automatic incoming attacks', () => {
  const f = fight({ auto: false })
  assert.equal(records(f.until(227)).length, 0)
  assert.equal(nextLycan(f.st, f.ctx), Infinity)
})
