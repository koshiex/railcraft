// https://www.prydwen.gg/star-rail/characters/acheron/
// https://www.prydwen.gg/star-rail/characters/black-swan/
// https://hsr.keqingmains.com/q/jiaoqiu-quickguide/
import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'
import { randomState } from '../vendor/engine2/random.js'
import { replaceDefeated } from '../vendor/engine2/reinforcements.js'
import { advance, cloneState, hookApi } from '../vendor/engine2/sim.js'

function battle(ids, ranks = [], { count = 3, hp = 10_000_000, ...cfg } = {}) {
  const b = setup(ids, {
    ...cfg,
    options: { details: true, ...cfg.options },
    gear: ids.map((_, i) => ({ eidolon: ranks[i] ?? 0, ...cfg.gear?.[i] })),
    enemy: { count, maxHp: hp, reinforcements: { energy: 10 }, ...cfg.enemy },
  })
  const api = (i = 0) => hookApi(b.st, b.ctx, i)
  const status = (key, p = 0) =>
    api()
      .enemy(p)
      .debuffs.find((d) => d.key === key)
  return { ...b, api, status }
}

// Exercise exact ties, simultaneous deaths and expired stacks in isolation.
// Normal attacks, energy attribution and DoT turns are covered below.
function replace(b, positions) {
  const batch = positions.map((position) => ({
    position,
    actor: 0,
    code: 'A',
    type: 'basic',
    defeated: positions,
    entry: { action: 'defeat', hits: [], defeat: { number: (b.api().enemy(position).defeats ?? 0) + 1 } },
  }))
  const trigger = (name) => {
    for (const event of batch) for (const m of b.ctx.members) m.hooks[name]?.({ ...b.api(m.idx), ...event })
  }
  b.st._replacing = true
  trigger('onDefeat')
  replaceDefeated(b.st, b.ctx, batch)
  trigger('onReinforcement')
  delete b.st._replacing
  return batch.flatMap(({ entry }) => entry.checks ?? [])
}

test('Acheron moves all Knots to the strongest survivor, keeping Dreams, overflow and E4 unchanged', () => {
  const b = battle([1308], [4], { count: 5 })
  const c = b.api().custom
  c.knots = [3, 1, 2, 3, 0]
  c.dreams = 9
  c.overflow = 2
  b.api().setEnergy(9)
  c.dreamTurns = [2, 3, 4, 5, 6]
  replace(b, [0, 3])
  assert.deepEqual(c.knots, [0, 1, 8, 0, 0])
  assert.equal(c.dreams, 9)
  assert.equal(b.api().unit.energy, 9)
  assert.equal(c.overflow, 2)
  assert.equal(c.dreamTurns[3], undefined)
  assert.equal(c.dreamTurns[2], 4)
  close(b.status('1308:e4:0')?.value, 0.08)
})

// https://news.17173.com/z/xqtd/content/03282024/185329628.shtml
test('A full wipe carries Knots into one seeded replacement without granting a new Dream or recasting Technique', () => {
  const b = battle([1308], [], { options: { techniques: true } })
  const initial = b.api().custom.dreams
  const recipients = new Set()
  for (let i = 0; i < 24; i++) {
    const st = cloneState(b.st)
    st.rng = randomState(789, i)
    const api = (index) => hookApi(st, b.ctx, index ?? 0)
    replace({ ...b, st, api }, [1, 0, 2])
    const c = api().custom
    assert.equal(c.knots.filter(Boolean).length, 1)
    assert.equal(c.dreams, initial)
    assert.equal(c.overflow, 1)
    recipients.add(c.knots.indexOf(initial))
  }
  assert.equal(recipients.size, 3)
  assert.deepEqual(b.api().custom.knots, [initial, 0, 0])
})

// https://www.prydwen.gg/star-rail/characters/silver-wolf/
test('Silver Wolf transfers only her implant and its matching shred to one living target', () => {
  const b = battle([1006], [2])
  b.cast('skill')
  b.status('wolf:weak').remaining = 2
  b.status('wolf:type').remaining = 2
  replace(b, [0, 1])
  assert.equal(b.status('wolf:weak'), undefined)
  assert.equal(b.status('wolf:weak', 1), undefined)
  assert.equal(b.status('wolf:weak', 2)?.stat, 'weak_Quantum')
  assert.equal(b.status('wolf:type', 2)?.stat, 'resShred_Quantum')
  assert.equal(b.status('wolf:weak', 2)?.remaining, 2)
  assert.equal(b.status('wolf:res', 2), undefined)
  close(b.status('wolf:e2')?.value, 0.2)
  assert.equal(b.api().custom.bugs[0], 0)
  b.cast('skill')
  assert.ok(b.status('wolf:weak', 2))
  replace(b, [0])
  assert.ok(b.status('wolf:weak', 1))
  replace(b, [0, 1, 2])
  assert.equal(b.status('wolf:weak'), undefined)
})

test('Black Swan rolls entry traces only for new targets, with no further Technique or inherited Epiphany', () => {
  const b = battle([1307], [6], { options: { techniques: true }, stats: [{ energyRegen: 0.25 }] })
  b.cast('ult')
  const s = b.api()
  const before = s.custom.arcana[1]
  const energy = s.unit.energy
  assert.ok(before > 62)
  replace(b, [2, 0])
  assert.deepEqual(s.custom.arcana, [62, before, 62])
  close(s.unit.energy, energy + 2 * 8 * 1.25)
  assert.ok(b.status('swan:epiphany', 1))
  assert.equal(b.status('swan:epiphany'), undefined)
  assert.equal(b.status('swan:def', 2)?.remaining, 3)
  close(b.status('swan:res:Wind')?.value, 0.25)
  b.ctx.enemyCfg.effectRes = 1
  b.st.rng = randomState(123, 55)
  const rolls = replace(b, [2])
  assert.equal(rolls.length, 3)
  for (const r of rolls) assert.ok(!r.success && r.chance === 0 && r.kind.endsWith('цель 3'))
  assert.deepEqual(s.custom.arcana, [62, before, 0])
  assert.equal(b.status('swan:def', 2), undefined)
  assert.equal(b.status('swan:arcana', 2), undefined)
  close(s.unit.energy, energy + 20)
})

// https://www.prydwen.gg/star-rail/characters/kafka/
// https://hsr.keqingmains.com/pela/
test('Kafka A4 counts shocked enemies, Pela E1 counts all deaths, each once with the owner’s own ERR', () => {
  const b = battle([1005, 1106, 1307], [0, 1, 0], { stats: [{ energyRegen: 0.2 }, { energyRegen: 0.1 }] })
  b.api(2).custom.arcana[1] = 0
  b.api().removeBuff('swan:arcana', 'enemy', 1)
  const k = b.api().unit.energy,
    p = b.api(1).unit.energy
  replace(b, [0, 1, 2])
  close(b.api().unit.energy, k + 2 * 5 * 1.2)
  close(b.api(1).unit.energy, p + 3 * 5 * 1.1)
})

// https://www.prydwen.gg/star-rail/characters/sampo/
test('Sampo E2 spreads one Wind Shear per fallen Wind Shear target to survivors only, never detonating E4', () => {
  const b = battle([1108, 1307], [6, 0], { count: 5 })
  const dmg = b.st.dmg
  replace(b, [0, 2])
  const dots = b.st.enemy.dots
  assert.deepEqual(
    dots.map((d) => [d.position, d.stacks, d.remaining]),
    [
      [1, 2, 4],
      [3, 2, 4],
      [4, 2, 4],
    ],
  )
  close(dots[0].hit.mult, (b.api().skillOf('talent').params[1] + 0.15) * 2)
  close(b.st.dmg, dmg)
  b.st.rng = randomState(888, 7)
  b.ctx.enemyCfg.effectRes = 1
  const rolls = replace(b, [1]).filter((r) => r.kind.includes('Сампо'))
  assert.equal(rolls.length, 4)
  assert.ok(rolls.every((r) => !r.success))
  assert.deepEqual(
    b.st.enemy.dots.map((d) => d.stacks),
    [2, 2],
  )
})

test('Jiaoqiu transfers E6 stacks to a survivor with the fewest stacks. Zone inheritance does not spend charges', () => {
  const b = battle([1218], [6], { count: 4 })
  const counts = () =>
    Array.from({ length: 4 }, (_, p) => b.st.enemy.dots.find((d) => d.position === p)?.stacks ?? 0)
  b.cast('skill')
  assert.deepEqual(counts(), [3, 2, 2, 0])
  replace(b, [0])
  assert.deepEqual(counts(), [0, 2, 2, 3])
  b.cast('ult')
  assert.deepEqual(counts(), [5, 5, 5, 5])
  b.status('jq:zone').remaining = 2
  const charges = b.api().custom.charges
  replace(b, [0, 1])
  assert.deepEqual(counts(), [9, 9, 9, 9])
  assert.equal(b.api().custom.charges, charges)
  assert.equal(b.status('jq:zone')?.remaining, 2)
  assert.equal(b.status('jq:e4')?.value, 0.15)
  close(b.status('jq:res')?.value, 9 * 0.03)
})

test('Jiaoqiu Zone retains its peak on a wipe, grants at least one even after resistance and stops when expired', () => {
  const b = battle([1218], [], { count: 1 })
  b.cast('skill')
  b.cast('ult')
  assert.equal(b.st.enemy.dots[0].stacks, 3)
  replace(b, [0])
  assert.equal(b.st.enemy.dots[0]?.stacks, 3)
  b.api().removeBuff('jq:zone', 'enemy')
  replace(b, [0])
  assert.equal(b.st.enemy.dots.length, 0)
  b.st.rng = randomState(555, 11)
  b.ctx.enemyCfg.effectRes = 1
  b.cast('ult')
  assert.equal(b.st.enemy.dots.length, 0)
  replace(b, [0])
  assert.equal(b.st.enemy.dots[0]?.stacks, 1)
})

test('Hysilens keeps her Zone duration without an SP refund. The fresh enemy has no DoT history', () => {
  const b = battle([1410], [4], { sp: 0, options: { techniques: true } })
  b.cast('skill')
  const sp = b.st.sp
  b.status('hys:zone').remaining = 1
  const prev = b.api().custom.next[1]
  b.api().custom.triggers = { 0: 4, 1: 5, 2: 5 }
  replace(b, [0])
  assert.equal(b.st.sp, sp)
  assert.equal(b.status('hys:zone')?.remaining, 1)
  assert.equal(b.status('hys:e4')?.value, 0.2)
  assert.equal(b.status('hys:skill'), undefined)
  assert.ok(b.status('hys:skill', 1))
  assert.equal(b.st.enemy.dots.filter((d) => d.position === 0).length, 0)
  assert.deepEqual(b.api().custom.next, [0, prev, prev])
  assert.equal(b.api().custom.triggers[0] ?? 0, 0)
  assert.equal(b.api().custom.triggers[1], 5)
})

test('Anaxa E2 replaces all old implants with just one, retaining the original skill refund state', () => {
  const b = battle([1405], [2], { options: { techniques: true } })
  b.cast('skill')
  b.cast('ult')
  const a = b.api()
  const survivor = structuredClone(a.custom.implants[2])
  assert.ok(Object.keys(survivor).length > 1)
  replace(b, [0, 1])
  assert.equal(a.custom.refunded, true)
  assert.deepEqual(a.custom.implants[2], survivor)
  for (const p of [0, 1]) {
    assert.equal(Object.keys(a.custom.implants[p]).length, 1)
    assert.equal(a.enemy(p).debuffs.filter((d) => d.group === 'anaxa:sub').length, 0)
    assert.equal(a.enemy(p).debuffs.filter((d) => d.key.startsWith('anaxa:implant:')).length, 1)
  }
  assert.equal(a.custom.sublimation, false)
  assert.ok(b.status('anaxa:e1', 2))
  close(b.status('anaxa:e2')?.value, 0.2)
})

// https://www.prydwen.gg/star-rail/characters/the-dahlia/
test('Dahlia E2 gives only replacements 3 turns of Wilt and leaves the survivors’ Ultimate duration intact', () => {
  const b = battle([1321, 1218], [2, 0])
  b.cast('ult')
  assert.equal(b.status('dahlia:wilt', 1)?.remaining, 4)
  replace(b, [0, 2])
  for (const p of [0, 1, 2]) {
    assert.equal(b.status('dahlia:wilt', p)?.remaining, p === 1 ? 4 : 3)
    assert.ok(b.status('dahlia:weak:Fire', p))
  }
  assert.ok(b.status('dahlia:e2'))
  assert.deepEqual(b.st.shared.extraToughness?.[0] ?? [], [])
})

// https://www.prydwen.gg/star-rail/characters/blade-mortenax/
test('Mortenax Blade E1 aura stays active, while the binding expires only for the replaced enemy', () => {
  const b = battle([1507], [1])
  b.cast('ult')
  replace(b, [0])
  assert.ok(b.status('mortenax:e1'))
  assert.equal(b.status('mortenax:def'), undefined)
  assert.ok(b.status('mortenax:def', 1))
  assert.ok(b.api().custom.fury)
})

// https://www.prydwen.gg/star-rail/characters/cipher/
test('Cipher excludes overkill from both rates and carries the valid tally across replacements', () => {
  const b = battle([1406])
  const c = b.api().custom
  b.ctx.members[0].hooks.onDamage({
    ...b.api(),
    actor: 0,
    type: 'skill',
    damage: 3000,
    mainShare: 0.5,
    effectiveDamage: 600,
    effectiveMain: 100,
  })
  close(c.tally, 100 * 0.12 + 500 * 0.08)
  replace(b, [0])
  close(c.tally, 52)
  assert.ok(b.status('cipher:patron'))
  close(b.status('cipher:vuln')?.value, 0.4)
})

test('Last Shock tick credits one kill to Kafka, including Plunder and an independent Pela E1', () => {
  const b = battle([1005, 1106], [0, 1], {
    count: 1,
    hp: 4000,
    enemy: { spd: 240 },
    stats: [{ energyRegen: 0.2 }, { energyRegen: 0.15 }],
  })
  const q = b.cast('ult')
  // 80% direct + 120% of the 290% Shock. Only tick two is lethal.
  close(q.damage, 450 * (0.8 + 1.2 * 2.9))
  assert.equal(b.api().enemy().defeats, undefined)
  advance(b.st, b.ctx)
  const deaths = b.logs().filter((e) => e.action === 'defeat')
  assert.equal(deaths.length, 1)
  assert.equal(deaths[0].charId, '1005')
  assert.equal(deaths[0].defeat.type, 'dot')
  close(deaths[0].defeat.energy, 12)
  close(b.api().unit.energy, (5 + 10 + 5) * 1.2)
  close(b.api(1).unit.energy, 5 * 1.15)
  assert.equal(b.st.enemy.dots.length, 0)
  close(b.st.dmg, 450 * (0.8 + 3.2 * 2.9))
})

test('A lethal Wolf Skill grants one Dream. Its Weakness and all six Knots move to the same survivor', () => {
  const b = battle([1308, 1006], [4, 2], { hp: 100 })
  b.cast('skill', 1)
  assert.deepEqual(b.api().custom.knots, [0, 6, 0])
  assert.equal(b.api().unit.energy, 6)
  assert.equal(b.status('wolf:weak', 1)?.stat, 'weak_Thunder')
  assert.equal(b.status('wolf:weak'), undefined)
  assert.equal(b.status('wolf:res'), undefined)
  close(b.status('1308:e4:0').value, 0.08)
})

test('Cipher credits only the remaining HP on each target across two lethal six-hit skills', () => {
  const b = battle([1406], [], { hp: 600 })
  for (let cast = 1; cast <= 2; cast++) {
    b.cast('skill')
    close(b.api().custom.tally, cast * 600 * (0.12 + 0.08 * 2))
    assert.equal(b.logs().filter((e) => e.action === 'defeat').length, cast * 3)
  }
})

test('Guinaifen loses her focus Burn bonus on defeat while both nearby enemies keep their own Burns', () => {
  const b = battle([1210], [], { count: 5, hp: 300 })
  b.cast('skill')
  assert.equal(b.st.enemy.defeats, 1)
  assert.deepEqual(
    b.st.enemy.dots.map((d) => d.position),
    [1, 2],
  )
  assert.equal(b.api().getBuff('gui:fire'), null)
})

test('Fugue grants a new bar to every entrant, without carrying over DEF reduction or consuming her prayer', () => {
  const b = battle([1225], [], { hp: 50, enemy: { allowBreak: true, weak: ['Fire'], toughness: 30 } })
  b.cast('skill')
  const turns = b.api().getBuff('fugue:scorch').remaining
  b.cast('enhancedBasic')
  for (let p = 0; p < 3; p++) {
    const enemy = b.api().enemy(p)
    assert.equal(enemy.defeats, 1)
    assert.equal(enemy.toughness, 30)
    assert.equal(enemy.broken, false)
    assert.equal((p ? enemy : b.st.shared).exo, 0)
    assert.equal(b.status('fugue:def', p), undefined)
  }
  close(b.st.shared.exoMax, 30 * 0.4)
  assert.equal(b.api().getBuff('fugue:scorch').remaining, turns)
})

test('Welt’s Slow, Weightless and Imprisonment disappear with their owners. Luka retains personal Fighting Will', () => {
  const b = battle([1004, 1111], [], { hp: 1 })
  b.cast('ult')
  for (let p = 0; p < 3; p++) {
    assert.equal(b.api().enemy(p).defeats, 1)
    assert.equal(b.api().enemy(p).debuffs.length, 0)
    close(b.api().enemy(p).spdCur, 20)
  }
  b.cast('skill', 1)
  assert.equal(b.st.enemy.dots.length, 0)
  assert.equal(b.api(1).custom.will, 2)
  assert.equal(b.st.enemy.defeats, 2)
})

test('Dahlia E1 spends the fixed reduction once per target and resets only on a killing blow at that position', () => {
  const b = battle([1321], [1], { enemy: { allowBreak: true, weak: ['Fire'], toughness: 600 } })
  const bars = () => [b.st.enemy, ...b.st.enemy.sides].map((e) => e.toughness)
  b.cast('skill')
  assert.deepEqual(bars(), [405, 405, 405]) // 600 − 30 × 1.5 − 25% × 600
  b.cast('skill')
  assert.deepEqual(bars(), [360, 360, 360])
  replace(b, [2])
  b.cast('skill')
  assert.deepEqual(bars(), [315, 315, 405])
})

test('Dahlia Ultimate shares one damage pool between targets. No premature death from assigning it all to the focus', () => {
  const b = battle([1321], [], { hp: 600 })
  const e = b.cast('ult')
  const share = (3000 * 0.9) / 1.82 / 3
  close(e.damage, share * 3)
  for (let p = 0; p < 3; p++) {
    close(b.api().enemy(p).damage, share)
    assert.equal(b.api().enemy(p).defeats, undefined)
  }
})

test('Anaxa E+ draws a new starting enemy after a lethal Basic and still hits every enemy once before repeating', () => {
  const seen = new Set()
  for (let i = 0; i < 36; i++) {
    const b = battle([1405], [], {
      count: 5,
      hp: 100,
      enemy: { weak: ['Wind', 'Quantum', 'Physical', 'Thunder', 'Fire'] },
    })
    b.st.rng = randomState(321, i)
    b.cast('basic')
    const extra = b.logs().find((e) => e.action === 'E+')
    const order = extra.hits.map((h) => h.position ?? 0)
    assert.equal(order.length, 5)
    assert.equal(new Set(order).size, 5)
    seen.add(order[0])
  }
  assert.equal(seen.size, 5)
})

test('A fresh Jiaoqiu Zone burn enables Black Swan E1 even when Arcana misses, in either slot order', () => {
  for (const ids of [
    [1307, 1218],
    [1218, 1307],
  ]) {
    const b = battle(
      ids,
      ids.map((id) => (id === 1307 ? 1 : 0)),
    )
    b.cast('ult', ids.indexOf(1218))
    b.st.rng = randomState(19, 1)
    b.ctx.enemyCfg.effectRes = 1
    replace(b, [0, 2])
    for (const p of [0, 2]) {
      assert.equal(b.status('swan:arcana', p), undefined)
      assert.equal(b.status('swan:res:Thunder', p), undefined)
      close(b.status('swan:res:Fire', p)?.value, 0.25)
    }
  }
})

test('Acheron can select a successful Hysilens Skill debuff when that target resisted her Talent', () => {
  let isolated = 0
  for (let index = 0; index < 56; index++) {
    const b = battle([1308, 1410], [], { enemy: { effectRes: 0.5 } })
    b.st.rng = randomState(952, index)
    b.cast('skill', 1)
    if (b.status('hys:skill') && !b.st.enemy.dots.some((d) => !d.position) && b.st.enemy.dots.length) {
      isolated++
      assert.deepEqual(b.api().custom.knots, [6, 0, 0])
    }
  }
  assert.ok(isolated > 0)
})

test('Dahlia E4 only leaves damage vulnerability on targets actually hit by a seeded follow-up', () => {
  const b = battle([1321, 1111], [4, 0], { count: 5 })
  b.st.rng = randomState(94, 0)
  b.cast('basic', 1)
  const hits = b.logs().find((e) => e.action === 'F').hits
  const targeted = new Set(hits.filter((h) => h.type === 'fua').map((h) => h.position ?? 0))
  assert.ok(targeted.size > 1)
  for (let p = 0; p < 5; p++) assert.equal(!!b.status('dahlia:e4', p), targeted.has(p))
  const [p] = targeted
  replace(b, [p])
  for (let j = 0; j < 5; j++) assert.equal(!!b.status('dahlia:e4', j), j !== p && targeted.has(j))
})
