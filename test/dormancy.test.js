import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { catalog, presets } from '../server/catalog.js'
import { configuration } from '../server/model.js'
import { withNode, withWave } from '../shared/hall.js'
import { advance, buildResult, castSkill, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { targetAt } from '../vendor/engine2/targets.js'
import { seats } from '../vendor/engine2/recipients.js'
import { randomState } from '../vendor/engine2/random.js'

// MoC 1037, level 90. Regular Death and DeathPart variants.
// https://honkai-star-rail.fandom.com/wiki/Sombrous_Sepulcher
const hp = 70082
const period = 10000 / 190.08
const nap = 10000 / 264
const moves = (log) => log.filter((e) => e.enemyMove?.attackId === 3014020)
const asleep = (st) =>
  Object.keys(st.custom)
    .filter((id) => st.custom[id].abducted)
    .sort()
function field({ ids = [1002, 1211, 1105, 1106], node = false, extra = {}, echo = false } = {}) {
  const stage = catalog.stages.find((s) => s.key === '10.1.2')
  const profile = node
    ? withNode(presets[0].profile, catalog.stages, '10.1', { echo })
    : withWave(presets[0].profile, stage, 0, echo, true)
  const enemy = { ...configuration(profile).enemy, ...extra }
  const { st, ctx } = setup(ids, {
    enemy,
    stats: ids.map(() => ({ hp: 60000, def: 1200, energyRegen: 0 })),
    options: { details: true },
  })
  const view = () => combatView(st, ctx)
  function until(av, state = st) {
    state.pending = null
    for (const m of ctx.members) if (!state.custom[m.charId].abducted) state.units[m.idx].nextAv = av
    advance(state, ctx)
    return logToArray(state.log)
  }
  function cast(i, slot = 'basic', hits = [], toughness = {}, state = st) {
    const m = ctx.members[i]
    const skill = { ...m.skills.basic, slot, hits, toughness, spGain: 0, spCost: 0 }
    const code = { basic: 'A', skill: 'E', ult: 'Q', fua: 'F', enhancedBasic: 'A+' }[slot]
    return castSkill(state, ctx, i, skill, code, { noSP: true, noEnergy: true })
  }
  function hit(position, { multi = 1, mult = 0.1, bar = 0, i = 0 } = {}) {
    const attack = {
      dmgType: 'basic',
      element: 'Wind',
      scaling: 'atk',
      mult,
      ...(position === 'all' ? { target: 'aoe' } : { target: 'single', position }),
    }
    return cast(i, 'basic', Array(multi).fill(attack), {
      main: bar,
      focus: position === 'all' ? 0 : position,
    })
  }
  function hunt() {
    until(110)
    cast(1, 'skill')
    cast(0, 'basic')
    cast(2, 'ult')
    return until(112)
  }
  return { st, ctx, view, until, cast, hit, hunt }
}

test('Sunset counts the third Basic/Skill/Ultimate, including support turns, with no hit or energy from capture', () => {
  const f = field()
  const opening = f.until(110)
  assert.deepEqual(
    moves(opening).map((e) => e.enemyMove.id),
    [301402002, 301402001, 301402001, 301402004],
  )
  f.cast(0, 'fua')
  f.cast(1, 'skill')
  f.cast(0, 'enhancedBasic')
  f.until(111)
  assert.equal(f.view().enemyCount, 1)
  f.cast(2, 'ult')
  const log = f.until(112)
  const last = moves(log).at(-1)
  assert.equal(last.enemyMove.id, 301402005)
  assert.equal(last.av, 111)
  assert.deepEqual(last.dream.captives, ['1105'])
  assert.equal(last.incoming, undefined)
  assert.equal(f.st.units[2].energy, 0)
  close(f.st.enemy.nextAv, 3 * period)
  close(f.st.custom['1105'].hpRatio, 1 / 60000)
  assert.deepEqual(seats(f.st, f.view()), [0, 1, 3])
  const { cfg } = f.view().foes[1]
  assert.equal(cfg.attackId, 3012030)
  assert.equal(cfg.maxHp, hp)
  assert.equal(cfg.toughness, 90)
  assert.equal(cfg.spd, 264)
  close(targetAt(f.st, 1).nextAv, 111 + nap)
  const next = moves(f.until(159)).slice(-2)
  assert.deepEqual(
    next.map((e) => e.enemyMove.id),
    [301402002, 301402001],
  )
  assert.equal(next[0].incoming.length, 3)
})

test('one direct action removes one segment even across multiple hits. Break and a DoT each remove another', () => {
  const f = field()
  f.hunt()
  const part = targetAt(f.st, 1)
  const attack = f.hit(1, { multi: 6, mult: 1e5 })
  close(attack.damage, hp / 5)
  close(part.damage, hp / 5)
  assert.ok(attack.hits.every((h) => !h.factors))
  const splash = f.hit('all', { multi: 2 })
  const boss = f.st.enemy.damage
  close(part.damage, (2 * hp) / 5)
  close(splash.damage, boss + hp / 5)
  for (const h of splash.hits)
    close(
      h.portions.reduce((a, b) => a + b),
      1,
    )
  f.hit(1, { bar: 90 })
  assert.equal(part.broken, true)
  close(part.damage, (4 * hp) / 5)
  f.st.enemy.dots.push({
    name: 'Burn',
    owner: 0,
    remaining: 1,
    position: 1,
    hit: { dmgType: 'dot', element: 'Fire', scaling: 'atk', mult: 0.1, position: 1, target: 'single' },
  })
  const log = f.until(part.nextAv + 0.01)
  assert.equal(f.view().enemyCount, 1)
  assert.deepEqual(asleep(f.st), [])
  const wake = log.find((e) => e.defeat?.awakened).defeat.awakened
  assert.equal(wake.charId, '1105')
  close(wake.healing, 30000)
  close(wake.energy, 90)
  close(f.st.custom['1105'].hpRatio, 0.5 + 1 / 60000)
  assert.equal(f.st.units[2].energy, 90)
})

test('breaking the hunter before cast 3 cancels the insertion, then it recasts Sunset', () => {
  const f = field()
  f.until(110)
  f.cast(1)
  f.cast(1)
  f.hit(0, { bar: 720 })
  assert.equal(f.st.enemy.broken, true)
  assert.deepEqual(
    moves(f.until(195)).map((e) => e.enemyMove.id),
    [301402002, 301402001, 301402001, 301402004, 301402001, 301402004],
  )
  assert.deepEqual(asleep(f.st), [])
})

test('without an escort, the third turn grants one turn of double damage. No bonus on the following turn', () => {
  const f = field()
  const log = f.until(270)
  const attacks = moves(log)
  assert.equal(attacks[5].enemyMove.id, 301402003)
  assert.equal(attacks[5].dream.bonus, 1)
  assert.deepEqual(
    attacks.slice(6, 9).map((e) => e.enemyMove.scale),
    [5, 8, 4],
  )
  assert.equal(attacks[9].enemyMove.id, 301402001)
})

test('phase change frees living tombs. The immediate Nightfall fills energy and marks the first two distinct actors', () => {
  const f = field()
  f.hunt()
  f.hit(0, { mult: 1e5 })
  assert.equal(f.st.enemy.phase, 2)
  assert.equal(f.view().enemyCount, 1)
  assert.deepEqual(asleep(f.st), [])
  close(f.st.enemy.nextAv, 112 + period)
  for (const m of f.ctx.members) assert.equal(f.st.units[m.idx].energy, m.energyMax)
  f.cast(3)
  const fork = cloneState(f.st)
  f.cast(3, 'ult')
  f.cast(1)
  f.cast(0)
  f.cast(2, 'skill', [], {}, fork)
  const log = f.until(170)
  f.until(170, fork)
  assert.deepEqual(asleep(f.st), ['1106', '1211'])
  assert.deepEqual(asleep(fork), ['1105', '1106'])
  assert.deepEqual(
    moves(log)
      .slice(-2)
      .map((e) => e.enemyMove.id),
    [301402007, 301402001],
  )
  assert.equal(f.view().enemyCount, 3)
  f.hit(0, { mult: 1e5 })
  assert.deepEqual(asleep(f.st), [])
  assert.equal(f.st.field.slots.length, 0)
})

test('one marked character yields one tomb. A later Nightfall charges normal energy only', () => {
  const f = field({ ids: [1002, 1211, 1105, 1308] })
  const initial = f.st.units[3].energy
  f.hit(0, { mult: 1e5 })
  assert.equal(f.st.units[3].energy, initial)
  f.cast(1)
  f.cast(1)
  f.until(54)
  assert.deepEqual(asleep(f.st), ['1211'])
  f.st.units[2].energy = 0
  const log = f.until(212)
  const event = moves(log).at(-1)
  assert.equal(event.enemyMove.id, 301402006)
  assert.equal(event.dream.kind, 'night')
  assert.equal(f.st.units[2].energy, 90)
  assert.equal(f.st.units[3].energy, initial)
})

test('all active heroes captured ends the fight as a loss at the capture AV, no victory time', () => {
  const f = field({ ids: [1002, 1211] })
  f.hit(0, { mult: 1e5 })
  f.until(80)
  assert.deepEqual(asleep(f.st), ['1002', '1211'])
  assert.ok(f.st.done)
  const result = buildResult(f.st, f.ctx)
  close(result.dreamWipe, period)
  assert.equal(f.st.reachedAt, undefined)
})

test('seeded random targets and their tomb linkage are repeatable. A dead tomb releases only its linked hero', () => {
  const f = field()
  f.hit(0, { mult: 1e5 })
  f.st.rng = randomState(121, 1)
  const copy = cloneState(f.st)
  const log = f.until(54)
  assert.deepEqual(f.until(54, copy), log)
  const [first, second] = moves(log).find((e) => e.dream?.kind === 'sleep').dream.captives
  assert.notEqual(first, second)
  const i = f.ctx.members.find((m) => !f.st.custom[m.charId].abducted).idx
  for (let k = 0; k < 5; k++) f.hit(1, { i })
  assert.deepEqual(asleep(f.st), [second])
  assert.deepEqual(asleep(copy), [first, second].sort())
})

test('Khaslana loses the Territory without a Final Blow. The team can act and free the base Phainon', () => {
  // https://www.reddit.com/r/HonkaiStarRail/comments/1m7rza9/
  const f = field({ ids: [1002, 1211, 1408, 1106] })
  f.until(110)
  f.cast(0)
  f.cast(1)
  const { st, ctx } = f
  st.units[2].energy = 12
  const ult = ctx.members[2].skills.ult
  castSkill(st, ctx, 2, ult, 'Q')
  assert.equal(st.shared.territory, 2)
  assert.ok(st.timers.some((t) => t.id === 'phainon:khaslana'))
  advance(st, ctx)
  const log = logToArray(st.log)
  assert.equal(moves(log).at(-1).dream.reverted, '1408')
  assert.equal(st.shared.territory, undefined)
  assert.ok(!st.timers.some((t) => t.id === 'phainon:khaslana'))
  assert.ok(!log.some((e) => e.action === 'Q+'))
  assert.deepEqual(asleep(st), ['1408'])
  assert.equal(f.view().enemyCount, 2)
  assert.equal(st.pending.unit, 1)
  assert.ok(st.units.slice(0, 2).every((u) => u.nextAv < 200))
  const energy = st.units[2].energy
  for (let n = 0; n < 5; n++) f.hit(1)
  assert.deepEqual(asleep(st), [])
  assert.equal(st.units[2].energy, energy)
  const wake = logToArray(st.log).find((e) => e.defeat?.awakened).defeat.awakened
  assert.equal(wake.charId, '1408')
  assert.equal(wake.energy, 0)
  close(wake.healing, 30000)
  assert.ok(st.units[2].nextAv < 200)
  assert.deepEqual(seats(st, f.view()), [0, 1, 2, 3])
})

test('the forced mortal lock bypasses Vendetta and does not use its resurrection. Waking removes an active cocoon', () => {
  // https://wiki.biligame.com/sr/忆域迷因「何物朝向死亡」
  const f = field({ ids: [1002, 1211, 1404, 1106] })
  f.until(110)
  f.st.custom['1404'].vendetta = true
  f.cast(1)
  f.cast(1)
  f.cast(2)
  f.until(112)
  assert.deepEqual(asleep(f.st), ['1404'])
  const hero = f.st.custom['1404']
  assert.equal(hero.vendetta, true)
  hero.cocoon = true
  for (let n = 0; n < 5; n++) f.hit(1)
  assert.equal(hero.abducted, undefined)
  assert.equal(hero.cocoon, undefined)
  assert.equal(hero.vendetta, true)
})

test('Lightning-Lord and the sleeping hero retain their remaining action distance', () => {
  const f = field({ ids: [1002, 1211, 1204, 1106] })
  f.until(110)
  f.cast(1)
  f.cast(1)
  f.cast(2)
  const timer = f.st.timers.find((t) => t.id === 'jy:lord')
  const remaining = timer.nextAv - f.st.av
  assert.ok(remaining > 0)
  f.st.units[2].nextAv = 160
  for (const i of [0, 1, 3]) f.st.units[i].nextAv = 180
  advance(f.st, f.ctx)
  assert.deepEqual(asleep(f.st), ['1204'])
  assert.ok(timer.nextAv > 1e12)
  for (let n = 0; n < 5; n++) f.hit(1)
  close(timer.nextAv, 180 + remaining)
  close(f.st.units[2].nextAv, 230)
  assert.deepEqual(asleep(f.st), [])
})

test('two waves preserve owner slots. Simultaneous tomb releases award two separate wakeups', () => {
  const f = field({ node: true })
  f.hit('all', { mult: 1e5 })
  f.until(2)
  assert.deepEqual(f.st.field.slots, [2])
  f.hit(0, { mult: 1e5 })
  f.cast(1)
  f.cast(2)
  f.until(f.st.enemy.nextAv + 1)
  assert.deepEqual(asleep(f.st), ['1105', '1211'])
  assert.deepEqual(f.st.field.slots, [2, 3, 4])
  assert.equal(f.st.custom['1211'].abducted.owner, 2)
  for (let n = 0; n < 5; n++) f.hit('all')
  assert.deepEqual(asleep(f.st), [])
  assert.deepEqual(f.st.field.slots, [2])
  const events = logToArray(f.st.log).filter((e) => e.defeat?.awakened)
  assert.deepEqual(events.map((e) => e.defeat.awakened.charId).sort(), ['1105', '1211'])
  assert.deepEqual(f.st.shared.awakened.slice().sort(), [1, 2])
})

test('a Gluttony invasion prolongs the same fight and only the last HP bar releases the sleepers', () => {
  const f = field({ extra: { gluttony: true } })
  f.hit(0, { mult: 1e5 })
  f.cast(1)
  f.until(54)
  f.hit(0, { mult: 1e5 })
  assert.ok(f.st.enemy.extraHP > 0)
  assert.deepEqual(asleep(f.st), ['1211'])
  assert.equal(f.view().enemyCount, 2)
  f.hit(0, { mult: 1e5 })
  assert.deepEqual(asleep(f.st), [])
  assert.equal(f.st.field.slots.length, 0)
  assert.equal(logToArray(f.st.log).filter((e) => e.defeat).length, 1)
})

test('the averaged stage Echo shares one segment across eligible targets and preserves the normal target share', () => {
  const f = field({ echo: true })
  f.hunt()
  f.st.echo.charge = 1
  const log = f.until(151)
  const echo = log.find((e) => e.action === 'turbulence')
  close(targetAt(f.st, 1).damage, hp / 5 / 2)
  close(f.st.enemy.damage, (770907 * 0.012) / 2)
  close(echo.damage, (770907 * 0.012 + hp / 5) / 2)
  close(echo.hits[0].portions[1] * echo.damage, hp / 5 / 2)
})

test('an ally rescued by Khaslana stays off the field until the Territory ends, with its original summon progress', () => {
  const f = field({ ids: [1002, 1211, 1204, 1408] })
  const { st, ctx } = f
  f.until(110)
  f.cast(1)
  f.cast(1)
  f.cast(2)
  const timer = st.timers.find((t) => t.id === 'jy:lord')
  const remaining = timer.nextAv - st.av
  f.until(125)
  assert.deepEqual(asleep(st), ['1204'])
  st.units[3].energy = 12
  castSkill(st, ctx, 3, ctx.members[3].skills.ult, 'Q')
  assert.equal(st.shared.territory, 3)
  for (let i = 0; i < 5; i++) f.hit(1, { i: 3 })
  assert.deepEqual(asleep(st), [])
  assert.ok(timer.nextAv > 1e12)
  close(st.custom['1408'].frozen[timer.id], remaining)
  close(st.custom['1408'].clocks[2], 15)
  advance(st, ctx)
  assert.equal(st.shared.territory, undefined)
  assert.ok(timer.nextAv < 1e12)
})
