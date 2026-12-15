// https://hsr.keqingmains.com/misc/memosprite-mechanics/
// https://www.prydwen.gg/star-rail/characters/aglaea/
// https://www.prydwen.gg/star-rail/characters/trailblazer-remembrance/
import test from 'node:test'
import assert from 'node:assert/strict'
import { run } from '../server/model.js'
import { makeMember, presets } from '../server/catalog.js'
import { setup, close } from '../test-support/battle.js'
import { advance, castSkill, cloneState, hitDamage, hookApi } from '../vendor/engine2/sim.js'

const gear = (set2 = null, set4 = null) => ({
  set4,
  set2,
  mainStats: { body: 'critRate', feet: 'spd', sphere: 'dmgBonus_Thunder', rope: 'energyRegen' },
  subStats: { critRate: 8, critDmg: 7, atkPct: 4, spd: 3 },
})
function report({
  set2,
  helper = 8007,
  spd = 90,
  eidolon = 0,
  cast = false,
  skill = false,
  crit = false,
  count = 1,
} = {}) {
  const p = structuredClone(presets[0].profile)
  const stats = {
    hp: 5000,
    atk: 1000,
    critRate: 0,
    critDmg: 0.5,
    elementDmg: 0,
    breakEffect: 0,
    energyRegen: 0,
    effectHitRate: 0,
  }
  p.team = [1402, helper].map((id, i) => {
    const m = makeMember(String(id))
    m.eidolon = i ? eidolon : 0
    m.lightcone = null
    m.relics = !i && set2 ? gear(set2) : null
    m.statOverrides = { ...stats, spd: i ? spd : 150, critRate: crit && !i ? 0.6 : 0 }
    m.policy = {
      ...m.policy,
      mode: i && skill ? 'skillFirst' : 'basicOnly',
      ultMode: !i || cast ? 'asap' : 'off',
    }
    return m
  })
  p.battle = { cycles: 1, startSP: 5, startEnergyPct: 1 }
  p.options = {
    critMode: crit ? 'expected' : 'never',
    beamWidth: 1,
    techniques: false,
    ignoreConditions: false,
  }
  p.enemy = {
    name: 'Тест',
    level: 80,
    count,
    spd: 60,
    toughness: 100,
    weak: [],
    elite: true,
    mode: 'locked',
    res: Object.fromEntries(
      ['Physical', 'Fire', 'Ice', 'Thunder', 'Wind', 'Quantum', 'Imaginary'].map((k) => [k, 0]),
    ),
    extraDefShred: 0,
    extraResShred: 0,
    extraVuln: 0,
  }
  const r = run(p)
  const rows = r.timeline.filter((e) => e.charId === '1402')
  const joint = rows.find((e) => e.action === 'A+')
  const spirit = rows.find((e) => e.action === 'M')
  return { joint, spirit, rows }
}
test('Mem E0 excludes Garmentmaker from the joint attack reference, E1 includes both with no duplication', () => {
  for (const eidolon of [0, 1]) {
    const { joint, spirit } = report({ eidolon, spd: 100, skill: true, cast: true })
    const actual = joint.hits.filter((h) => h.type === 'true')
    assert.equal(actual.length, 1)
    close(actual[0].damage, (2042.1 * (1 + eidolon) + 306.315) * 0.48)
    assert.equal(spirit.hits.filter((h) => h.type === 'true').length, eidolon)
    if (eidolon) close(spirit.hits.find((h) => h.type === 'true').damage, spirit.hits[0].damage * 0.48)
  }
})
test('True damage follows the real victims of each eligible hit in a joint attack', () => {
  for (const eidolon of [0, 1]) {
    const { joint } = report({ eidolon, spd: 100, skill: true, cast: true, count: 3 })
    const base = 2042.1,
      stitch = 306.315
    close(joint.targetDamage[0], 2 * base + stitch + ((1 + eidolon) * base + stitch) * 0.48)
    for (const x of joint.targetDamage.slice(1)) close(x, base * 0.45 * (2 + 0.48 * (1 + eidolon)))
    assert.deepEqual(joint.hits.find((h) => h.type === 'true').positions, [0, 1, 2])
  }
})
test('Cyrene mirrors resolved contributions by position and never mirrors a previous True hit', () => {
  const { cast, st, ctx } = setup([1002, 1415], { enemy: { count: 3 } })
  cast('skill', 1)
  const a = ctx.members[0].skills.basic
  const e = castSkill(
    st,
    ctx,
    0,
    {
      ...a,
      hits: [
        { ...a.hits[0], mult: 2, position: 1 },
        { ...a.hits[0], mult: 1, position: 2 },
        { scaling: 'true', ref: 100, dmgType: 'true', position: 0, mult: 0.5 },
      ],
    },
    'A',
  )
  const fixed = e.hits.at(-1)
  assert.equal(fixed.type, 'true')
  close(fixed.dmg, (e.hits[0].dmg + e.hits[1].dmg) * 0.24)
  close(st.enemy.damage, 50)
  close(st.enemy.sides[0].damage, e.hits[0].dmg * 1.24)
  close(st.enemy.sides[1].damage, e.hits[1].dmg * 1.24)
})
test('Tribbie selects the highest HP among actual recipients only and counts each recipient once', () => {
  const { cast, st, ctx, logs } = setup([1002, 1403], {
    gear: [{}, { eidolon: 1 }],
    enemy: { maxHp: 1e6, count: 3 },
  })
  cast('ult', 1)
  const before = st.units[1].energy
  const a = ctx.members[0].skills.basic
  st.enemy.sides[0].damage += 5000
  const e = castSkill(
    st,
    ctx,
    0,
    { ...a, hits: [1, 1, 2].map((position) => ({ ...a.hits[0], position })) },
    'A',
  )
  const additional = logs().find((x) => x.skillName === 'Территория Трибби')
  const extra = logs().find((x) => x.skillName === 'Первый эйдолон Трибби')
  close(st.units[1].energy - before, 3)
  assert.equal(additional.hits[0].position, 2)
  assert.equal(additional.hits[0].factors.rolls, 2)
  assert.equal(extra.hits[0].position, 2)
  close(extra.damage, 0.24 * e.damage)
})
test('Phainon E6 targets the highest remaining HP for the 36% True hit', () => {
  const { cast, st, ctx, logs } = setup([1408], { gear: [{ eidolon: 6 }], enemy: { count: 3, maxHp: 1e6 } })
  st.enemy.damage = 4e5
  st.enemy.sides[0].damage = 1e5
  cast('ult')
  advance(st, ctx)
  const hits = logs().find((e) => e.action === 'E+').hits
  assert.equal(hits.at(-1).type, 'true')
  assert.equal(hits.at(-1).position, 2)
  close(hits.at(-1).dmg, hits.slice(0, -1).reduce((s, h) => s + h.dmg, 0) * 0.36)
})

test('Banan gives 32 extra CD only to Aglaea, including when the pair attacks together', () => {
  const { joint, spirit } = report({ set2: '318', crit: true })
  const parts = joint.hits.filter((h) => h.damage > 0 && h.type === 'basic')
  close(parts[0].damage, 3046.8132)
  close(parts[1].damage, 2654.73)
  close(parts[0].factors.critDmg, 0.82)
  close(parts[1].factors.critDmg, 0.5)
  assert.equal(parts[1].memo, true)
  close(spirit.hits[0].damage, 1658.40246)
  close(spirit.snapshot.stats.critDmg, 0.5)
  assert.equal(spirit.snapshot.memo, true)
})
test('The 12% Izumo entry effect excludes the sprite. The Bone Collection bonus explicitly includes both', () => {
  for (const [set2, stat, owner, memo] of [
    ['314', 'chance', 0.72, 0.6],
    ['319', 'critDmg', 0.78, 0.78],
  ]) {
    const { joint, spirit } = report({ set2, crit: true })
    const parts = joint.hits.filter((h) => h.damage > 0 && h.type === 'basic')
    close(parts[0].factors[stat], owner)
    close(parts[1].factors[stat], memo)
    close(spirit.hits[0].factors[stat], memo)
  }
})
test('Penacony counts the wearer’s own same-element sprite as another ally', () => {
  const { joint, spirit } = report({ set2: '312', crit: true })
  const parts = joint.hits.filter((h) => h.damage > 0 && h.type === 'basic')
  close(parts[0].factors.bonus, 1)
  close(parts[1].factors.bonus, 1.1)
  close(spirit.hits[0].factors.bonus, 1.1)
})
test('Bronya’s Skill reaches Aglaea alone. Her aura reaches Garmentmaker too', () => {
  const { rows } = report({ helper: 1101, spd: 140, skill: true })
  const parts = rows
    .find((e) => e.action === 'A+' && e.av === 71.43)
    .hits.filter((h) => h.damage > 0 && h.type === 'basic')
  close(parts[0].damage, 5546.59776)
  close(parts[0].factors.bonus, 1.76)
  close(parts[1].damage, 3466.6236)
  close(parts[1].factors.bonus, 1.1)
})
function probe(b, mem = true, st = b.st) {
  const h = b.ctx.members[0].skills.enhancedBasic.hits[mem ? 2 : 0]
  return hitDamage(st, b.ctx, 0, h).factors
}
test('Sunday E1 advances both but their DEF ignore is 16% and 40% respectively, with separate durations', () => {
  const b = setup([1402, 1313], {
    policy: [{}, { buffTarget: '1402' }],
    gear: [{}, { eidolon: 1 }],
    options: { critMode: 'expected', details: true },
  })
  b.cast('ult')
  b.cast('skill', 1)
  const copy = cloneState(b.st)
  const master = probe(b, false)
  close(master.def, 1 / 1.84)
  close(master.bonus, 1.8)
  close(probe(b).def, 1 / 1.6)
  close(probe(b).bonus, 1.8)
  close(probe(b).chance, 0.2)
  const memo = {
    ...b.ctx.members[0].skills.basic,
    slot: 'memo',
    hits: [{ dmgType: 'memo', mult: 1, scaling: 'atk', target: 'single' }],
  }
  for (let i = 0; i < 2; i++) {
    const m = castSkill(b.st, b.ctx, 0, memo, 'M')
    close(m.hits[0].factors.def, 1 / 1.6)
    close(m.hits[0].factors.bonus, 1.8)
  }
  close(probe(b, false).bonus, 1.8)
  close(probe(b).bonus, 1)
  // Talent lasts three turns. Skill and E1 last two.
  close(probe(b).chance, 0.2)
  close(probe(b).def, 0.5)
  castSkill(b.st, b.ctx, 0, memo, 'M')
  close(probe(b).chance, 0)
  close(probe(b, false).chance, 0.2)
  close(probe(b, true, copy).bonus, 1.8)
})
test('A later summon misses Sunday buffs applied while absent, but benefits on a new application', () => {
  const b = setup([1402, 1313], { policy: [{}, { buffTarget: '1402' }], options: { critMode: 'expected' } })
  b.cast('skill', 1)
  b.cast('ult', 1)
  b.cast('ult')
  close(probe(b, false).bonus, 1.3)
  close(probe(b).bonus, 1)
  close(probe(b).critDmg, 0.5)
  close(probe(b).chance, 0)
  b.cast('skill', 1)
  b.cast('ult', 1)
  close(probe(b).bonus, 1.8)
  close(probe(b).critDmg, probe(b, false).critDmg)
})
test('Tingyun grants attack and a Lightning rider to the master, not a separate sprite action', () => {
  const b = setup([1402, 1202], { policy: [{}, { buffTarget: '1402' }] })
  b.cast('ult')
  const base = probe(b).base
  b.cast('skill', 1)
  assert.ok(probe(b, false).base > base)
  close(probe(b).base, base)
  b.act()
  advance(b.st, b.ctx)
  const first = b.logs().find((e) => e.action === 'M')
  assert.equal(
    first.hits.some((h) => h.type === 'additional'),
    false,
  )
})
test('Longevous only grants the wearer crit rate when consuming HP', () => {
  const b = setup([1402, 1407], { gear: [{ relics: gear(null, '113') }], options: { critMode: 'expected' } })
  b.cast('ult')
  b.cast('skill', 1)
  close(probe(b, false).chance, 0.08)
  close(probe(b).chance, 0)
  assert.ok(hookApi(b.st, b.ctx, 0).custom.sprite)
})

test('Sunday E6 converts only the critical chance overflow available to the actual attacker', () => {
  const b = setup([1402, 1313, 8007], {
    policy: [{}, { buffTarget: '1402' }],
    gear: [{ relics: gear('314') }, { eidolon: 6 }],
    options: { critMode: 'expected' },
    stats: [{ critRate: 0.8 }],
  })
  b.cast('ult')
  b.cast('skill', 1)
  // E6 includes the talent level increase. Owner 80+12+22, sprite 80+22.
  close(probe(b, false).critDmg, 0.78)
  close(probe(b).critDmg, 0.54)
  b.cast('skill', 1)
  close(probe(b, false).critDmg, 1.22)
  close(probe(b).critDmg, 0.98)
})
