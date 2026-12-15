import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DATA } from '../vendor/engine2/index.js'
import { advance, hookApi } from '../vendor/engine2/sim.js'
import { character, consumeHp, restore } from '../vendor/engine2/health.js'
import { coneScope, prepareCone } from '../vendor/engine2/cones.js'
import { runMoment } from '../vendor/engine2/overrides/_elation.js'
import { dismiss, summon, memoAction } from '../vendor/engine2/overrides/_memory.js'
import { setup, close } from '../test-support/battle.js'

const lightcone = (id, superimposition = 1) => ({ id: String(id), level: 80, superimposition })
function equipped(id, ids, cfg = {}) {
  const { gear = [], rank = 1 } = cfg
  const battle = setup(ids, {
    ...cfg,
    gear: [{ ...gear[0], lightcone: lightcone(id, rank) }, ...gear.slice(1)],
  })
  const api = (i = 0) => hookApi(battle.st, battle.ctx, i)
  return { ...battle, api }
}
const incoming = (hpLoss = 0) => ({ spd: 120, incoming: { target: 'all', hpLoss, energy: 0 } })

test('Coverage is serializable for every released cone, and wrong Path or no cone leaves the hook table untouched', () => {
  const hooks = { onTurnStart() {} }
  for (const c of Object.values(DATA.lightcones)) {
    const scope = coneScope(c)
    assert.ok(['base', 'auto', 'owner', 'partial', 'tested'].includes(scope.support))
    assert.ok(scope.note.length > 0)
    for (const id of scope.owners) assert.equal(DATA.characters[id].path, c.path)
    assert.deepEqual(JSON.parse(JSON.stringify(scope)), scope)
    const wrong = Object.values(DATA.characters).find((m) => m.path !== c.path)
    const m = { charId: wrong.id, lightcone: lightcone(c.id) }
    const result = prepareCone(DATA, wrong, m, hooks)
    assert.equal(result.member, m)
    assert.equal(result.hooks, hooks)
  }
  assert.equal(prepareCone(DATA, DATA.characters[1014], {}, hooks).hooks, hooks)
})

test('Unreachable Side triggers only for own HP payment or an enemy attack, including zero HP loss', () => {
  for (const rank of [1, 5]) {
    const { cast, stats, api, logs, st, ctx } = equipped(23009, [1014, 1013], { rank, enemy: incoming() })
    const bonus = rank === 1 ? 0.24 : 0.4
    consumeHp(api(1), 0, 0.05)
    close(stats().bag.dmgBonus ?? 0, 0)
    consumeHp(api(), 0, 0.05)
    close(stats().bag.dmgBonus, bonus)
    cast('basic')
    close(logs().at(-1).hits[0].factors.bonus, 1 + bonus)
    close(stats().bag.dmgBonus ?? 0, 0)
    advance(st, ctx)
    close(stats().bag.dmgBonus, bonus)
  }
})

test('I Shall Be My Own Sword works on any Destruction unit, excluding its own HP loss, capped at three', () => {
  const { api, stats, cast, logs } = equipped(23014, [1014, 1013])
  consumeHp(api(), 0, 0.1)
  close(stats().bag.dmgBonus ?? 0, 0)
  for (let i = 1; i <= 4; i++) {
    consumeHp(api(), 1, 0.05)
    close(stats().bag.dmgBonus, 0.14 * Math.min(i, 3))
  }
  close(stats().bag.defIgnore, 0.12)
  cast('basic')
  close(logs()[0].hits[0].factors.def, 1 / (2 - 0.12))
  close(stats().bag.defIgnore ?? 0, 0)
  close(stats().bag.dmgBonus ?? 0, 0)
})

test('Sword counts one incoming hit per teammate, regardless of actual HP lost', () => {
  for (const hpLoss of [0, 0.2]) {
    const { stats, st, ctx } = equipped(23014, [1014, 1013, 1003], { enemy: incoming(hpLoss) })
    advance(st, ctx)
    close(stats().bag.dmgBonus, 0.28)
    close(stats().bag.defIgnore ?? 0, 0)
  }
})

test('She Already Shut Her Eyes grants team DMG only after a real reduction of wearer HP', () => {
  const { api, stats } = equipped(23011, [1104, 1013])
  close(stats().energyRegen, 0.12)
  consumeHp(api(), 1, 0.1)
  close(stats(1).bag.dmgBonus ?? 0, 0)
  consumeHp(api(1), 0, 0.1)
  close(stats(1).bag.dmgBonus, 0.09)
  assert.equal(api().getBuff('eyes:loss', 1).remaining, 2)
})

test('Flames Afar requires more than 25% at once, restores 15%, starts a three-turn cooldown', () => {
  const { api, stats, st } = equipped(21038, [1014])
  consumeHp(api(), 0, 0.25)
  close(st.custom[1014].hpRatio, 0.75)
  consumeHp(api(), 0, 0.3)
  close(st.custom[1014].hpRatio, 0.6)
  close(stats().bag.dmgBonus, 0.25)
  consumeHp(api(), 0, 0.3)
  close(st.custom[1014].hpRatio, 0.3)
})

test('Mutual Demise is live below 80% HP, disappears on healing and never adds a permanent bonus', () => {
  const { api, stats, cast } = equipped(20016, [1014])
  close(stats().critRate, 0.2)
  consumeHp(api(), 0, 0.2)
  close(stats().critRate, 0.2)
  consumeHp(api(), 0, 0.01)
  close(stats().critRate, 0.32)
  cast('basic')
  close(stats().critRate, 0.32)
  restore(api(), character(api()), api().stats().hp)
  close(stats().critRate, 0.2)
})

// https://hsr.keqingmains.com/bronya/ and https://hsr.keqingmains.com/q/sunday-quickguide/
test('But the Battle Isn’t Over refunds a whole SP on first and third ally ults, never fractional SP', () => {
  const { cast, st, stats } = equipped(23003, [1101, 1013], { sp: 0 })
  close(stats().energyRegen, 0.1)
  for (const expected of [1, 1, 2]) {
    cast('ult')
    close(st.sp, expected)
  }
})

test('But the Battle Isn’t Over excludes an ultimate which targets the enemy', () => {
  const { cast, st } = equipped(23003, [1403, 1013], { sp: 0 })
  cast('ult')
  close(st.sp, 0)
})

test('Bronya signature and Past and Future buff just the next acting ally for one turn', () => {
  for (const [id, value] of [
    [23003, 0.3],
    [21025, 0.16],
  ]) {
    const { act, stats, logs } = equipped(id, [1101, 1013], {
      policy: [{ buffTarget: 1 }],
      stats: [{ spd: 120 }, {}],
    })
    const baseline = setup([1101, 1013], { policy: [{ buffTarget: 1 }], stats: [{ spd: 120 }, {}] })
    act('E')
    baseline.act('E')
    close(stats().bag.dmgBonus ?? 0, baseline.stats().bag.dmgBonus ?? 0)
    act('E')
    baseline.act('E')
    close(logs()[1].hits[0].factors.bonus - baseline.logs()[1].hits[0].factors.bonus, value)
    close(stats(1).bag.dmgBonus ?? 0, baseline.stats(1).bag.dmgBonus ?? 0)
  }
})

test('A Grounded Ascent stacks Hymn on the selected ally, only single-target abilities restore Energy and SP', () => {
  const { cast, st, stats } = equipped(23034, [1202, 1013], { sp: 3 })
  const baseline = setup([1202, 1013], { sp: 3 })
  cast('skill')
  baseline.cast('skill')
  close(st.units[0].energy - baseline.st.units[0].energy, 6)
  cast('ult')
  baseline.cast('ult')
  close(st.sp - baseline.st.sp, 1)
  close(stats(1).bag.dmgBonus - baseline.stats(1).bag.dmgBonus, 0.3)
  close(st.units[0].energy - baseline.st.units[0].energy, 6)
  const aoe = equipped(23034, [1009, 1013], { sp: 3 })
  aoe.cast('skill')
  aoe.cast('ult')
  close(aoe.st.sp, 2)
})

test('Sparkle mask is allies only, expires and renews from SP recovery over the cap', () => {
  const { api, act, stats, st } = equipped(23021, [1009, 1013], {
    policy: [{ mode: 'basicOnly' }],
    stats: [{}, { spd: 1 }],
    cycles: 6,
  })
  close(st.sp, 5)
  close(stats().critRate, 0)
  close(stats(1).critRate, 0.1)
  close(stats(1).critDmg, 0.78)
  act()
  act()
  act()
  close(stats(1).critRate, 0)
  api().gainSP(1)
  close(st.sp, 5)
  close(stats(1).critRate, 0.1)
  close(stats(1).critDmg, 0.78)
})

test('Planetary Rendezvous grants only matching-element DMG, including the holder', () => {
  const { stats } = equipped(21011, [1009, 1003, 1013])
  const baseline = setup([1009, 1003, 1013])
  for (const i of [0, 1]) close(stats(i).elementDmg - baseline.stats(i).elementDmg, 0.12)
  close(stats(2).elementDmg - baseline.stats(2).elementDmg, 0)
})

test('Carve the Moon selects only one team buff at a time and never repeats on consecutive turns', () => {
  const { stats, act } = equipped(21032, [1101, 1013], {
    stats: [{}, { spd: 1 }],
    policy: [{ mode: 'basicOnly' }],
  })
  const prev = setup([1101, 1013]).stats(1)
  const snapshot = () =>
    [
      (stats(1).bag.atkPct ?? 0) - (prev.bag.atkPct ?? 0),
      stats(1).critDmg - prev.critDmg,
      stats(1).energyRegen - prev.energyRegen,
    ].map((x) => Math.round(x * 100))
  const a = snapshot()
  act()
  const b = snapshot()
  act()
  const c = snapshot()
  for (const values of [a, b, c]) assert.equal(values.filter((v) => v > 0).length, 1)
  assert.notDeepEqual(a, b)
  assert.notDeepEqual(b, c)
})

test('Poised to Bloom only applies to members with a matching Path', () => {
  const { stats } = equipped(21046, [1009, 1013, 1003, 1014])
  const baseline = setup([1009, 1013, 1003, 1014])
  for (const [i, n] of [0, 0.16, 0.16, 0].entries()) close(stats(i).critDmg - baseline.stats(i).critDmg, n)
})

test('Dance! Dance! Dance! advances all allies, including the wearer, even in strict conditions mode', () => {
  const { st, cast } = equipped(21018, [1202, 1013], { rank: 5 })
  cast('ult')
  for (const ally of st.units) close(ally.nextAv, 76)
})

test('Quid Pro Quo never awards the holder, excludes exactly 50% and selects a valid ally on turn start', () => {
  const { st, ctx, api } = equipped(21021, [1217, 1013, 1003], {
    rank: 5,
    stats: [{ spd: 120 }, {}, { energyRegen: 0.2 }],
  })
  api(1).setEnergy(55)
  advance(st, ctx)
  close(st.units[1].energy, 55)
  close(st.units[2].energy, 16 * 1.2)
})

test('Meshing Cogs returns Energy only once per attacking turn and separately for an enemy hit', () => {
  const { cast, ctx, st } = equipped(20012, [1009], { rank: 5, enemy: incoming() })
  cast('skill')
  close(st.units[0].energy, 38)
  advance(st, ctx)
  close(st.units[0].energy, 46)
})

test('Passkey grants Energy once per turn even when Qingque repeatedly draws', () => {
  const { act, st } = equipped(20013, [1201])
  act('E')
  act('E')
  close(st.units[0].energy, 8)
})

test('Before the Tutorial Mission Starts grants Energy after a DEF-reducing attack but not unconditionally at start', () => {
  const { st, cast } = equipped(22000, [1106])
  const baseline = setup([1106])
  close(st.units[0].energy, baseline.st.units[0].energy)
  cast('ult')
  baseline.cast('ult')
  close(st.units[0].energy - baseline.st.units[0].energy, 4)
})

test('Amber increases DEF below 50% HP only, the increase is reversible', () => {
  const { api, stats } = equipped(20003, [1104])
  const before = stats().bag.defPct
  consumeHp(api(), 0, 0.5)
  close(stats().bag.defPct, before)
  consumeHp(api(), 0, 0.01)
  close(stats().bag.defPct, before + 0.16)
  restore(api(), character(api()), api().stats().hp)
  close(stats().bag.defPct, before)
})

test('Epoch Etched in Golden Blood targets skill DMG to the recipient only, refunds SP on an attacking ult only', () => {
  const { cast, stats, st } = equipped(23048, [1202, 1013], { sp: 3 })
  cast('skill')
  cast('ult')
  close(st.sp, 2)
  close(stats().bag.dmgBonus_skill ?? 0, 0)
  close(stats(1).bag.dmgBonus_skill, 0.54)
  const other = equipped(23048, [1403, 1013], { sp: 3 })
  other.cast('ult')
  close(other.st.sp, 4)
})

test('If Time Were a Flower grants entry energy and team CRIT DMG, the aura follows its wearer', () => {
  const { act, stats, st } = equipped(23038, [1009, 1013], { stats: [{}, { spd: 1 }] })
  close(st.units[0].energy, 21)
  close(stats().critDmg, 0.98)
  close(stats(1).critDmg, 0.98)
  act()
  act()
  close(stats(1).critDmg, 0.5)
})

test('Dreamville replaces the previous damage type, including the wearer and excluding FUA', () => {
  const { cast, stats } = equipped(21036, [1009, 1013])
  for (const type of ['skill', 'ult', 'basic']) {
    cast(type)
    for (let j = 0; j < 2; j++)
      for (const t of ['skill', 'ult', 'basic', 'fua'])
        close(stats(j).bag['dmgBonus_' + t] ?? 0, t === type ? 0.12 : 0)
  }
})

test('Multiplication advances the next wearer turn after a basic only', () => {
  const { act, st } = equipped(20015, [1301], { policy: [{ mode: 'auto' }] })
  act('A')
  close(st.units[0].nextAv, 188)
  act('E')
  close(st.units[0].nextAv, 288)
})

test('Memories on Asta and Dream’s Montage on Gallagher distinguish tracked attacks, ERR and turn caps', () => {
  const support = equipped(21004, [1009], { rank: 5, stats: [{ energyRegen: 0.2 }] })
  support.cast('skill')
  support.cast('basic')
  close(support.st.units[0].energy, (30 + 20 + 8) * 1.2)
  for (const broken of [false, true]) {
    const healer = equipped(21048, [1301], { enemy: { alwaysBroken: broken } })
    const reference = setup([1301], { enemy: { alwaysBroken: broken } })
    for (let j = 1; j <= 3; j++) {
      healer.cast('basic')
      reference.cast('basic')
      close(healer.st.units[0].energy - reference.st.units[0].energy, broken ? 3 * Math.min(j, 2) : 0)
    }
  }
})

test('Secret Vow and Shattered Home compare live HP fractions. A wounded neighbour does not change the focus', () => {
  for (const [id, base] of [
    [21012, 0.2],
    [20009, 0],
  ]) {
    const { stats, st, api } = equipped(id, [1014], { enemy: { count: 2, maxHp: 1000 } })
    const bonus = () => stats().bag.dmgBonus ?? 0
    close(bonus(), base + 0.2)
    st.enemy.sides[0].damage = 1000
    close(bonus(), base + 0.2)
    st.enemy.damage = 500
    close(bonus(), base)
    consumeHp(api(), 0, 0.5)
    close(bonus(), base + (id === 21012 ? 0.2 : 0))
    st.enemy.damage++
    close(bonus(), base)
    const dummy = equipped(id, [1014])
    dummy.st.dmg = 50000
    close(dummy.stats().bag.dmgBonus, base + 0.2)
  }
})

test('Cruising in the Stellar Sea and Birth of the Self apply additional bonuses at 50% HP and below', () => {
  for (const [id, ch, key, base, bonus] of [
    [24001, 1002, 'critRate', 0.08, 0.08],
    [21006, 1003, 'dmgBonus_fua', 0, 0.24],
  ]) {
    const { stats, st } = equipped(id, [ch], { enemy: { maxHp: 2000 } })
    const start = stats().bag[key] ?? 0
    const reference = setup([ch])
    close(start - (reference.stats().bag[key] ?? 0), base || bonus)
    st.dmg = 999
    close(stats().bag[key], start)
    st.dmg++
    close(stats().bag[key], start + bonus)
    if (id === 24001) close(stats().bag.atkPct, reference.stats().bag.atkPct)
  }
})

test('Only Silence Remains uses enemy count and Subscribe for More checks full energy for Basic and Skill', () => {
  for (const count of [1, 2, 3, 5]) {
    const { stats } = equipped(21003, [1002], { enemy: { count } })
    close(stats().critRate, count <= 2 ? 0.12 : 0)
  }
  const { stats, api } = equipped(21017, [1002])
  for (const n of [0, 99, 100, 30]) {
    api().setEnergy(n)
    for (const type of ['basic', 'skill']) close(stats().bag['dmgBonus_' + type], n === 100 ? 0.48 : 0.24)
  }
})

test('Without simulated kills, no defeat effects are silently granted even in optimistic conditions mode', () => {
  for (const [id, ch, key] of [
    [20007, 1002, 'atkPct'],
    [20014, 1002, 'spdPct'],
    [21019, 1014, 'critRate'],
    [21020, 1003, 'critDmg'],
    [21027, 1003, 'atkPct'],
  ]) {
    const opts = { options: { ignoreConditions: false } }
    const { stats, cast } = equipped(id, [ch], opts)
    const reference = setup([ch], opts)
    cast('basic')
    reference.cast('basic')
    close(stats().bag[key] ?? 0, reference.stats().bag[key] ?? 0)
  }
})

test('Good Night and Sleep Well is dynamic and caps at three distinct debuffs, even in strict mode', () => {
  const { stats, st, api } = equipped(21001, [1106], { rank: 5 })
  const bonus = () => stats().bag.dmgBonus ?? 0
  close(bonus(), 0)
  api().addDebuff({ key: 'one', stat: 'slow', value: 0.1 })
  close(bonus(), 0.24)
  api().addDebuff({ key: 'one', stat: 'slow', value: 0.1 })
  close(bonus(), 0.24)
  st.enemy.dots.push({ key: 'two', position: 0, hit: { element: 'Thunder' } })
  close(bonus(), 0.48)
  for (const key of ['three', 'four']) api().addDebuff({ key, stat: 'vuln', value: 0.1 })
  close(bonus(), 0.72)
  api().removeBuff('three', 'enemy')
  api().removeBuff('four', 'enemy')
  close(bonus(), 0.48)
})

test('Fermata, Woof! Walk Time! require matching DoTs, including live Arcana counts', () => {
  for (const [id, ch, elements] of [
    [21022, 1106, ['Wind', 'Thunder']],
    [21026, 1014, ['Fire', 'Physical']],
  ]) {
    const { stats, st } = equipped(id, [ch])
    for (const element of ['Fire', 'Wind', 'Thunder', 'Physical']) {
      st.enemy.dots = [{ position: 0, owner: 0, hit: { element } }]
      close(stats().bag.dmgBonus ?? 0, elements.includes(element) ? 0.16 : 0)
    }
    st.enemy.dots = []
    st.custom[1307] = { arcana: [2] }
    close(stats().bag.dmgBonus, 0.16)
  }
})

test('Loop needs a slow, Boundless Choreo works on slowed or DEF-reduced enemies, never double counts', () => {
  for (const [id, key, value] of [
    [20011, 'dmgBonus', 0.24],
    [21044, 'critDmg', 0.24],
  ]) {
    const { stats, api } = equipped(id, [1106])
    const bonus = () => stats().bag[key] ?? 0
    close(bonus(), 0)
    api().addDebuff({ key: 'one', stat: 'defShred', value: 0.1 })
    close(bonus(), id === 21044 ? value : 0)
    api().addDebuff({ key: 'two', stat: 'slow', value: 0.1 })
    close(bonus(), value)
    api().removeBuff('one', 'enemy')
    close(bonus(), value)
  }
})

test('On the Fall of an Aeon stacks once per attacking action, capped at 4 and requires an actual break', () => {
  const { cast, stats } = equipped(24000, [1014], { rank: 5, options: { ignoreConditions: false } })
  close(stats().bag.atkPct ?? 0, 0)
  close(stats().bag.dmgBonus ?? 0, 0)
  for (let j = 1; j <= 5; j++) {
    cast('basic')
    close(stats().bag.atkPct, Math.min(4, j) * 0.16)
  }
  const breaker = equipped(24000, [1014], { enemy: { allowBreak: true, weak: ['Wind'], toughness: 10 } })
  breaker.cast('basic')
  assert.ok(breaker.st.enemy.broken)
  close(breaker.stats().bag.dmgBonus, 0.12)
})

test('Brighter Than the Sun starts without Dragon’s Call, stacks on Basic only and boosts energy for the activating attack', () => {
  const { cast, stats, st } = equipped(23015, [8001])
  const reference = setup([8001])
  const check = (n) => {
    close((stats().bag.atkPct ?? 0) - (reference.stats().bag.atkPct ?? 0), 0.18 * n)
    close(stats().energyRegen, 0.06 * n)
  }
  check(0)
  cast('skill')
  reference.cast('skill')
  check(0)
  cast('basic')
  reference.cast('basic')
  check(1)
  close(st.units[0].energy - reference.st.units[0].energy, 20 * 0.06)
  cast('basic')
  reference.cast('basic')
  check(2)
  cast('basic')
  reference.cast('basic')
  check(2)
})

test('Indelible Promise and Solitary Healing activate on Ultimate only', () => {
  for (const [id, ch, key, value] of [
    [21042, 1014, 'critRate', 0.15],
    [24003, 1106, 'dmgBonus_dot', 0.24],
  ]) {
    const { stats, cast } = equipped(id, [ch])
    const reference = setup([ch])
    const bonus = () => (stats().bag[key] ?? 0) - (reference.stats().bag[key] ?? 0)
    close(bonus(), 0)
    cast('ult')
    reference.cast('ult')
    close(bonus(), value)
  }
})

test('Eternal Calculus replaces target count per attack, Cosmos needs two corresponding weaknesses', () => {
  for (const n of [1, 2, 3, 5]) {
    const cfg = { enemy: { count: n, weak: ['Fire'] } }
    const { stats, cast } = equipped(24004, [1003], cfg)
    const start = stats().bag.atkPct
    cast('ult')
    close(stats().bag.atkPct, start + 0.04 * n)
    close(stats().bag.spdPct ?? 0, n >= 3 ? 0.08 : 0)
    cast('basic')
    close(stats().bag.atkPct, start + 0.04)
    const other = equipped(21040, [1003], cfg)
    other.cast('ult')
    close(other.stats().critDmg, n >= 2 ? 0.7 : 0.5)
  }
})

// Exact rank endpoints from the English StarRailRes rows. The tests inspect
// the resolved combat bag, including the generic typed bonus path.
test('Unconditional bonuses at S1 and S5 are assigned once, to the correct damage types', () => {
  const rows = [
    [20000, 1002, ['critRate', 0.12, 0.24]],
    [20002, 1014, ['dmgBonus_basic', 0.2, 0.4], ['dmgBonus_skill', 0.2, 0.4]],
    [20004, 1106, ['effectHitRate', 0.2, 0.4]],
    [20005, 1009, ['atkPct', 0.08, 0.12]],
    [20006, 1003, ['dmgBonus_ult', 0.28, 0.56]],
    [20019, 1009, ['spd', 12, 20]],
    [21002, 1104, ['defPct', 0.16, 0.24]],
    [21007, 1301, ['outgoingHeal', 0.1, 0.2]],
    [21008, 1106, ['effectHitRate', 0.2, 0.4], ['dmgBonus_dot', 0.24, 0.48]],
    [21013, 1003, ['dmgBonus_ult', 0.32, 0.64]],
    [21028, 1301, ['hpPct', 0.16, 0.32]],
    [21031, 1002, ['critRate', 0.12, 0.24]],
    [21035, 1301, ['breakEffect', 0.24, 0.48]],
    [21056, 1009, ['dmgBonus_break', 0.16, 0.24]],
    [21058, 1014, ['critRate', 0.12, 0.2], ['dmgBonus_skill', 0.24, 0.4], ['dmgBonus_ult', 0.24, 0.4]],
    [21060, 1003, ['critRate', 0.12, 0.2], ['dmgBonus_ult', 0.24, 0.4], ['dmgBonus_fua', 0.24, 0.4]],
    [21062, 1002, ['critDmg', 0.24, 0.4], ['dmgBonus_skill', 0.24, 0.4], ['dmgBonus_fua', 0.24, 0.4]],
  ]
  for (const [id, ch, ...checks] of rows) {
    for (const rank of [1, 5]) {
      const { stats } = equipped(id, [ch, 1013], { rank })
      const baseline = setup([ch, 1013])
      for (const [key, a, b] of checks)
        for (const i of [0, 1]) {
          const team = [20005, 20019, 21056].includes(id)
          const value = (stats(i).bag[key] ?? 0) - (baseline.stats(i).bag[key] ?? 0)
          close(value, i === 1 && !team ? 0 : rank === 5 ? b : a)
        }
    }
  }
})

test('Fine Fruit, Make the World Clamor, Shared Feeling distinguish start from skill, energy grants scale with ERR', () => {
  for (const rank of [1, 5]) {
    for (const [id, ch, v] of [
      [20008, 1301, rank === 5 ? 12 : 6],
      [21013, 1003, rank === 5 ? 32 : 20],
      [21007, 1301, rank === 5 ? 4 : 2],
    ]) {
      const opts = { rank, stats: [{ energyRegen: 0.2 }, { energyRegen: 0.1 }] }
      const { cast, st } = equipped(id, [ch, 1013], opts)
      const baseline = setup([ch, 1013], opts)
      if (id === 21007) {
        cast('skill')
        baseline.cast('skill')
      }
      for (const i of [0, 1]) {
        const diff = st.units[i].energy - baseline.st.units[i].energy
        close(diff, i === 1 && id === 21013 ? 0 : v * (i === 0 ? 1.2 : 1.1))
      }
    }
  }
})

test('Arrows, Void and Mediation expire precisely at end of the affected unit’s turn', () => {
  for (const [id, ch, key, n] of [
    [20000, 1002, 'critRate', 3],
    [20004, 1106, 'effectHitRate', 3],
    [20019, 1009, 'spd', 1],
  ]) {
    const cfg = { policy: [{ mode: 'basicOnly' }] }
    const { stats, act } = equipped(id, [ch], cfg)
    const baseline = setup([ch], cfg)
    const bonus = () => (stats().bag[key] ?? 0) - (baseline.stats().bag[key] ?? 0)
    for (let j = 0; j < n; j++) {
      assert.ok(bonus() > 0)
      act()
      baseline.act()
    }
    close(bonus(), 0)
  }
})

test('Strict mode retains In the Night speed thresholds and Past Self SP condition', () => {
  for (const spd of [100, 109, 110, 130, 159, 180]) {
    const { stats } = equipped(23001, [1002], { stats: [{ spd }] })
    const n = Math.min(6, Math.floor((spd - 100) / 10))
    close(stats().bag.dmgBonus_basic ?? 0, 0.06 * n)
    close(stats().bag.dmgBonus_skill ?? 0, 0.06 * n)
    close(stats().bag.critDmg_ult ?? 0, 0.12 * n)
    close(stats().critDmg, 0.5)
  }
  for (const be of [1.49, 1.5]) {
    const { cast, st, stats } = equipped(23019, [1009, 1013], {
      sp: 1,
      stats: [{ breakEffect: be, energyRegen: 0.2 }],
    })
    close(st.units[0].energy, 10)
    close(st.units[1].energy, 10)
    cast('ult')
    close(st.sp, be === 1.5 ? 2 : 1)
    close(stats(1).bag.dmgBonus, 0.24)
  }
})

test('In the Name of the World applies ATK only to Skill, Incessant Rain requires three debuffs for CRIT Rate', () => {
  const { cast, stats, st, ctx } = equipped(23004, [1106])
  const baseline = setup([1106])
  cast('skill')
  baseline.cast('skill')
  close(st.units[0].dmg / baseline.st.units[0].dmg, 1 + (0.24 * ctx.members[0].panel._base.atk) / 1000)
  close(stats().atk, 1000)
  const rain = equipped(23007, [1106])
  close(rain.stats().critRate, 0)
  for (let j = 0; j < 3; j++) rain.api().addDebuff({ key: 'rain' + j, stat: 'vuln', value: 0.01 })
  close(rain.stats().critRate, 0.12)
})

test('Echoes of the Coffin grants attack energy by targets hit, and a flat party SPD boost on ultimate', () => {
  for (const count of [1, 3, 5]) {
    const opts = { enemy: { count } }
    const { cast, st, stats } = equipped(23008, [1203, 1013], opts)
    const reference = setup([1203, 1013], opts)
    cast('ult')
    reference.cast('ult')
    close(st.units[0].energy - reference.st.units[0].energy, 3 * Math.min(count, 3))
    close(stats(1).spd, 112)
  }
})

test('Sagacity and event cones separate Ultimate, Skill, and capped stacking events', () => {
  for (const [id, ch, type, key, value] of [
    [20020, 1003, 'ult', 'atkPct', 0.24],
    [21045, 1003, 'ult', 'spdPct', 0.08],
    [22001, 1301, 'skill', 'outgoingHeal', 0.16],
    [22002, 1009, 'ult', 'dmgBonus', 0.18],
  ]) {
    const { cast, stats } = equipped(id, [ch])
    const base = stats().bag[key] ?? 0
    cast(type)
    close(stats().bag[key], base + value)
  }
  const { cast, stats } = equipped(22005, [1202, 1013])
  const start = stats().bag.atkPct
  for (let i = 1; i <= 4; i++) {
    cast('skill')
    close(stats().bag.atkPct, start + 0.08 * Math.min(i, 3))
  }
})

test('The Great Cosmic Enterprise counts distinct native and implanted weaknesses, respecting removal', () => {
  const { api, stats } = equipped(22004, [1003], { enemy: { weak: ['Fire', 'Wind'] } })
  close(stats().bag.dmgBonus, 0.08)
  api().addDebuff({ key: 'fire', stat: 'weak_Fire', value: 1 })
  close(stats().bag.dmgBonus, 0.08)
  api().addDebuff({ key: 'thunder', stat: 'weak_Thunder', value: 1 })
  close(stats().bag.dmgBonus, 0.12)
  api().removeBuff('thunder', 'enemy')
  close(stats().bag.dmgBonus, 0.08)
})

test('Ninja Record starts with Max HP only, receives a two-turn Crit DMG buff on loss or restoration', () => {
  const { api, stats, act } = equipped(22003, [1014])
  const reference = setup([1014])
  const before = stats().critDmg
  close(before, reference.stats().critDmg)
  consumeHp(api(), 0, 0.1)
  close(stats().critDmg, before + 0.18)
  act()
  act()
  reference.act()
  reference.act()
  close(stats().critDmg, reference.stats().critDmg)
  restore(api(), character(api()), 100)
  close(stats().critDmg, reference.stats().critDmg + 0.18)
  close(stats().bag.hpPct, 0.22)
})

test('Time Waits for No One records total outgoing healing once, consumed by the next attack only', () => {
  const { api, cast, st, act } = equipped(23013, [1211, 1002], { stats: [{ spd: 1 }, {}] })
  restore(api(), character(api(), 0), 1000)
  restore(api(), character(api(), 1), 500)
  cast('basic', 1)
  const extra = 1500 * 1.12 * 0.36
  close(st.units[0].dmg, extra)
  cast('basic', 1)
  close(st.units[0].dmg, extra)
  restore(api(), character(api(), 1), 100)
  cast('basic', 1)
  close(st.units[0].dmg, extra)
  act('E')
  close(st.units[0].dmg, extra + 100 * 1.12 * 0.36)
})

test('Healing cones scale with live Effect RES and only eligible action types', () => {
  for (const [res, pct] of [
    [0.2, 0.066],
    [0.5, 0.15],
    [0.9, 0.15],
  ]) {
    const { stats } = equipped(21014, [1301], { stats: [{ effectRes: res }] })
    const ref = setup([1301], { stats: [{ effectRes: res }] })
    close(stats().outgoingHeal - ref.stats().outgoingHeal, pct)
  }
  for (const [id, skillBonus, ultBonus] of [
    [20001, 0.12, 0.12],
    [21000, 0, 0.12],
  ]) {
    const { cast, api, stats, st } = equipped(id, [1211], { stats: [{ hp: 5000 }] })
    close(stats().outgoingHeal, 0)
    const s = api().skillOf('skill').params
    cast('skill')
    const healed = st.units[0].custom.healing
    // Bailu snapshots Max HP on cast. Overhealing buffs the next action.
    const hp = stats().hp
    const base = (5000 * s[0] + s[1]) * (1 + (1 - s[2]) + (1 - s[2]) ** 2)
    close(healed, base * (1 + skillBonus))
    const u = api().skillOf('ult').params
    cast('ult')
    close(st.units[0].custom.healing - healed, (hp * u[0] + u[1]) * (1 + ultBonus))
    close(stats().outgoingHeal, 0)
  }
})

test('Unto Tomorrow’s Morrow checks 50% for each target separately', () => {
  const { api, stats } = equipped(21055, [1301, 1002, 1013])
  consumeHp(api(), 1, 0.5)
  consumeHp(api(), 2, 0.51)
  for (const [i, value] of [0.12, 0.12, 0].entries()) close(stats(i).bag.dmgBonus ?? 0, value)
  restore(api(), character(api(), 2), 1000)
  close(stats(2).bag.dmgBonus, 0.12)
})

test('Defense and Pioneering recover HP on their stated triggers only, excluding another character’s break', () => {
  const defense = equipped(20010, [1104])
  consumeHp(defense.api(), 0, 0.5)
  defense.cast('ult')
  close(defense.st.custom[1104].hpRatio, 0.68)
  for (const actor of [0, 1]) {
    const { api, cast, st } = equipped(20017, [1104, 1013], {
      enemy: { weak: ['Ice'], allowBreak: true, toughness: 10 },
    })
    consumeHp(api(), 0, 0.5)
    cast('basic', actor)
    close(st.custom[1104].hpRatio, actor === 0 ? 0.62 : 0.5)
  }
})

test('What Is Real, Warmth, Night of Fright use the wearer’s or the recipient’s actual HP as specified', () => {
  const what = equipped(21035, [1301], { stats: [{ hp: 4000 }] })
  consumeHp(what.api(), 0, 0.5)
  what.cast('basic')
  close(what.st.custom[1301].hpRatio, 0.5 + 0.02 + 800 / 4000)
  const { api, cast, st } = equipped(21028, [1301, 1002])
  for (let j = 0; j < 2; j++) consumeHp(api(), j, 0.5)
  cast('basic')
  for (const id of [1301, 1002]) close(st.custom[id].hpRatio, 0.52)
  const night = equipped(23017, [1301, 1002])
  consumeHp(night.api(), 1, 0.8)
  night.cast('ult', 1)
  close(night.st.custom[1002].hpRatio, 0.3)
  close(night.stats(1).bag.atkPct, 0.18 + 0.024)
})

test('Concert for Two counts shielded characters, not independent shields. Journey checks the recipient', () => {
  for (const id of [21043, 21053]) {
    const { api, stats } = equipped(id, [1104, 1002])
    const damage = (i) => stats(i).bag.dmgBonus ?? 0
    close(damage(0), 0)
    api().addBuff({ key: 'barrier', stat: 'shield', value: 1 }, 1)
    api().addBuff({ key: 'second', stat: 'shield', value: 1 }, 1)
    close(damage(0), id === 21043 ? 0.04 : 0)
    close(damage(1), id === 21053 ? 0.12 : 0)
    api().addBuff({ key: 'avent:wager', stat: 'effectRes', value: 0.5 })
    close(damage(0), id === 21043 ? 0.08 : 0.12)
  }
})

test('Texture of Memories grants a shield after being attacked without one and respects cooldown', () => {
  const { api, ctx, st, stats } = equipped(24002, [1104], { enemy: incoming() })
  const event = () => ctx.members[0].hooks.onEnemyAttack({ ...api(), targets: [0] })
  advance(st, ctx)
  const shield = st.units[0].buffs.find((b) => b.stat === 'shield')
  assert.ok(shield)
  close(shield.value, 0.16 * stats().hp)
  assert.equal(shield.remaining, 2)
  api().removeBuff(shield.key)
  event()
  assert.ok(!st.units[0].buffs.some((b) => b.stat === 'shield'))
  st.units[0].turns += 3
  event()
  assert.ok(st.units[0].buffs.some((b) => b.stat === 'shield'))
})

test('Destiny’s Threads uses completed DEF hundreds and caps the bonus at 32%', () => {
  for (const [def, value] of [
    [99, 0],
    [100, 0.008],
    [2350, 0.184],
    [4500, 0.32],
  ]) {
    const { stats } = equipped(21039, [1104], { stats: [{ def }] })
    close(stats().bag.dmgBonus ?? 0, value)
  }
})

test('This Is Me adds the DEF component once per attacked target, including a multi-component AoE ult', () => {
  for (const ch of [1001, 8003]) {
    const cfg = { enemy: { count: 3 }, stats: [{ def: 1500 }] }
    const { cast, st } = equipped(21030, [ch], cfg)
    const reference = setup([ch], cfg)
    cast('ult')
    reference.cast('ult')
    close(st.units[0].dmg - reference.st.units[0].dmg, 3 * 1500 * 0.6 * 0.5 * 0.9)
  }
})

test('Hidden Shadow primes exactly the next Basic. We Will Meet Again adds one instance per Basic or Skill', () => {
  for (const id of [20018, 21029]) {
    const { cast, st } = equipped(id, [1106], { enemy: { count: 3 } })
    const reference = setup([1106], { enemy: { count: 3 } })
    const seq = ['basic', 'skill', 'ult', 'basic', 'basic']
    const counts = id === 20018 ? [0, 0, 0, 1, 1] : [1, 2, 2, 3, 4]
    for (const [i, type] of seq.entries()) {
      cast(type)
      reference.cast(type)
      const added = st.units[0].dmg - reference.st.units[0].dmg
      // The first two actions have no DEF shred, Pela's Ult adds 40%.
      const before = id === 20018 ? 0 : Math.min(2, counts[i])
      const after = counts[i] - before
      close(added, 1000 * (id === 20018 ? 0.6 : 0.48) * 0.9 * (before * 0.5 + after / 1.6))
    }
  }
})

test('Trend applies a single, two-turn DEF-scaling Burn on an actual hit, refreshes instead of stacking', () => {
  const { api, st, ctx } = equipped(21016, [1104], { enemy: incoming(), stats: [{ def: 2000 }] })
  assert.equal(st.enemy.dots.length, 0)
  advance(st, ctx)
  const d = st.enemy.dots[0]
  assert.equal(d.hit.scaling, 'def')
  assert.equal(d.hit.element, 'Fire')
  assert.equal(d.remaining, 2)
  close(d.hit.mult, 0.4)
  ctx.members[0].hooks.onEnemyAttack({ ...api(), targets: [0] })
  assert.equal(st.enemy.dots.length, 1)
})

test('River Flows in Spring suppresses both bonuses through the turn following damage', () => {
  const { stats, st, ctx, act } = equipped(21024, [1002], { enemy: incoming(0.1) })
  close(stats().bag.spdPct, 0.08)
  close(stats().bag.dmgBonus, 0.12)
  advance(st, ctx)
  close(stats().bag.spdPct ?? 0, 0)
  close(stats().bag.dmgBonus ?? 0, 0)
  act()
  close(stats().bag.spdPct, 0.08)
  close(stats().bag.dmgBonus, 0.12)
})

test('Shadowed by Night has two opening turns, then a Break DMG event refreshes it', () => {
  const { stats, act, ctx, api } = equipped(21047, [1002])
  close(stats().bag.spdPct, 0.08)
  act()
  act()
  close(stats().bag.spdPct ?? 0, 0)
  ctx.members[0].hooks.onDamage({ ...api(), actor: 0, type: 'superBreak', damage: 300 })
  close(stats().bag.spdPct, 0.08)
})

test('Swordplay awards a stack after each real hit, never five pre-combat stacks', () => {
  const { cast, stats } = equipped(21010, [1223], { options: { ignoreConditions: false } })
  close(stats().bag.dmgBonus ?? 0, 0)
  for (let i = 1; i <= 6; i++) {
    cast('basic')
    close(stats().bag.dmgBonus, 0.08 * Math.min(i, 5))
  }
})

test('Moles Welcome You counts each attacking ability type only once', () => {
  const { stats, cast } = equipped(21005, [8001])
  const reference = setup([8001])
  for (const [slot, n] of [
    ['basic', 1],
    ['basic', 1],
    ['skill', 2],
    ['ult', 3],
  ]) {
    cast(slot)
    reference.cast(slot)
    close(stats().bag.atkPct - reference.stats().bag.atkPct, n * 0.12)
  }
})

function synthetic(api, slot, count = 1) {
  const s = api.skillOf('basic')
  const hits = Array.from({ length: count }, () => ({
    scaling: 'atk',
    dmgType: slot,
    mult: 0.1,
    target: 'single',
  }))
  return api.cast(
    { ...s, slot, spCost: 0, spGain: 0, energyGain: 0, hits, toughness: {} },
    { code: slot === 'fua' ? 'F' : 'test' },
  )
}

test('Final Victor stacks only on critical hits, clears after the wearer’s turn. Sleep Like the Dead does the reverse', () => {
  for (const mode of ['never', 'always']) {
    const { api, stats, act } = equipped(21037, [1002], { options: { critMode: mode } })
    close(stats().critDmg, 0.5)
    synthetic(api(), 'basic', 5)
    close(stats().critDmg, mode === 'always' ? 0.82 : 0.5)
    act()
    close(stats().critDmg, 0.5)
    const other = equipped(23012, [1002], { options: { critMode: mode } })
    other.cast('basic')
    close(other.stats().critRate, mode === 'always' ? 0 : 0.36)
  }
})

test('Worrisome, Blissful and Race to the Horizon gain one stack per follow-up, independent of hit count', () => {
  for (const [id, cap, value] of [
    [23016, 2, 0.12],
    [22008, 10, 0.03],
  ]) {
    const { api, stats, st } = equipped(id, [1002])
    const bonus = () =>
      id === 23016
        ? st.enemy.debuffs.reduce((n, b) => n + (b.stat === 'critDmg' ? b.value * b.stacks : 0), 0)
        : stats().critDmg - 0.5
    close(bonus(), 0)
    for (let j = 1; j <= cap + 1; j++) {
      synthetic(api(), 'fua', 2)
      close(bonus(), value * Math.min(j, cap))
    }
  }
})

test('Baptism scales with actual debuffs and requires an attacking Ultimate to grant Disputation', () => {
  const { api, stats, cast } = equipped(23020, [1002])
  close(stats().critDmg, 0.5)
  for (let i = 0; i < 4; i++) api().addDebuff({ key: 'v' + i, stat: 'vuln', value: 0.1 })
  close(stats().critDmg, 0.5 + 0.08 * 3)
  close(stats().bag.defIgnore_fua ?? 0, 0)
  cast('ult')
  close(stats().bag.defIgnore_fua, 0.24)
  close(stats().bag.dmgBonus, 0.36)
})

test('Shadowburn and Sweat Now follow memosprite presence across summon, dismissal and a second summon', () => {
  for (const id of [20021, 21052]) {
    const { api, cast, st, stats } = equipped(id, [8007, 1013], { sp: 3 })
    const bonus = () => stats().bag.dmgBonus ?? 0
    close(bonus(), 0)
    cast('skill')
    close(st.sp, id === 20021 ? 3 : 2)
    close(st.units[0].energy, id === 20021 ? 42 : 30)
    close(bonus(), id === 21052 ? 0.24 : 0)
    dismiss(api())
    close(bonus(), 0)
    summon(api(), 'mem', 0.5)
    close(st.sp, id === 20021 ? 3 : 2)
    close(st.units[0].energy, id === 20021 ? 42 : 30)
    close(bonus(), id === 21052 ? 0.24 : 0)
  }
})

test('Reminiscence counts memosprite actions up to four, clears on dismissal, The Story’s Next Page requires a sprite attack', () => {
  for (const id of [20022, 21054]) {
    const { api, stats, cast } = equipped(id, [8007, 1013])
    cast('skill')
    cast('basic')
    const value = () => (id === 20022 ? (stats().bag.dmgBonus ?? 0) : stats().outgoingHeal)
    close(value(), 0)
    for (let i = 1; i <= 5; i++) {
      memoAction(api(), 'Memo', [{ scaling: 'atk', mult: 0.1 }], 0, {}, 'test')
      close(value(), id === 20022 ? 0.08 * Math.min(4, i) : 0.12)
    }
    dismiss(api())
    if (id === 20022) close(value(), 0)
  }
})

test('The Flower Remembers distinguishes owner and memo CRIT DMG, and Geniuses’ Greetings boosts Basic only', () => {
  const flower = equipped(21057, [8007])
  const bare = setup([8007])
  close(flower.stats().bag.critDmg - bare.stats().bag.critDmg, 0.24)
  close(flower.stats().bag.critDmg_memo, 0.24)
  const { stats, cast } = equipped(21051, [8007])
  close(stats().bag.dmgBonus_basic ?? 0, 0)
  cast('ult')
  close(stats().bag.dmgBonus_basic, 0.2)
  close(stats().bag.dmgBonus_ult ?? 0, 0)
})

test('Memory’s Curtain Never Falls grants team damage on Skill. Fly Into a Pink Tomorrow is exclusive to the Remembrance Trailblazer', () => {
  const party = equipped(24005, [8007, 1013])
  close(party.stats(1).bag.dmgBonus ?? 0, 0)
  party.cast('skill')
  close(party.stats(1).bag.dmgBonus, 0.08)
  for (const id of [8007, 8008, 1402]) {
    const { stats, cast } = equipped(22006, [id, 1013], { options: { ignoreConditions: false } })
    const baseline = setup([id, 1013], { options: { ignoreConditions: false } })
    const value = id === 1402 ? 0 : 0.08
    for (let i = 0; i < 2; i++)
      close((stats(i).bag.dmgBonus ?? 0) - (baseline.stats(i).bag.dmgBonus ?? 0), value)
    if (id === 1402) continue
    cast('ult')
    baseline.cast('ult')
    const enhanced = cast('enhancedBasic')
    const plain = baseline.cast('enhancedBasic')
    close(enhanced.hits[0].factors.bonus - plain.hits[0].factors.bonus, 0.68)
    close(stats().bag.dmgBonus_basic ?? 0, 0)
  }
})

test('Time Woven Into Gold gains Brocade from attacks, not a non-attacking Skill, and unlocks Basic bonus only at six', () => {
  const { stats, api, cast } = equipped(23036, [8007, 1013])
  cast('skill')
  const start = stats().critDmg
  for (let n = 1; n <= 7; n++) {
    if (n % 2 === 1) cast('basic')
    else memoAction(api(), 'Memo', [{ scaling: 'atk', mult: 0.1 }], 0, {}, 'test')
    close(stats().critDmg - start, 0.09 * Math.min(6, n))
    close(stats().bag.dmgBonus_basic ?? 0, n < 6 ? 0 : 0.54)
  }
})

test('Lingering Tear and See You at the World’s End use the current Punchline count, Elation team size and Aeon presence', () => {
  const { stats, st } = equipped(20024, [1502, 1013])
  const before = stats().critDmg
  for (const n of [9, 10, 11, 0]) {
    st.shared.joke = n
    close(stats().critDmg - before, n >= 10 ? 0.2 : 0)
  }
  for (const [ids, bonus] of [
    [[1502, 1013], 0.06],
    [[1502, 1501], 0.12],
    [[1502, 1501, 1511], 0.3],
  ]) {
    const item = equipped(22009, ids)
    const base = setup(ids)
    close(item.stats().bag.critDmg - base.stats().bag.critDmg, bonus)
  }
})

test('Sneering applies only in the Aha Instant, A Little Getaway ignores DEF only during the Elation Skill', () => {
  for (const id of [20023, 21066]) {
    const { api, logs, stats } = equipped(id, [1502, 1013])
    const before = stats().elation
    close(stats().bag.defIgnore ?? 0, 0)
    runMoment(api(), 10)
    const x = logs().find((e) => e.action === 'X').hits[0].factors
    close(x.bonus, (1 + before + (id === 20023 ? 0.16 : 0)) * 1.2)
    close(x.def, 1 / (2 - (id === 21066 ? 0.08 : 0)))
    close(stats().elation, before)
    close(stats().bag.defIgnore ?? 0, 0)
  }
})

test('Mushy Shroomy adds a timed vulnerability. Today’s Good Luck gains one stack each Elation Skill and caps at two', () => {
  const mush = equipped(21064, [1502, 1013])
  runMoment(mush.api(), 10)
  const debuff = mush.st.enemy.debuffs.find((d) => d.stat === 'vuln_elation')
  close(debuff.value, 0.06)
  assert.equal(debuff.remaining, 2)
  const { api, stats } = equipped(21065, [1502, 1013])
  const reference = equipped(20024, [1502, 1013])
  close(stats().elation - reference.stats().elation, 0)
  for (let n = 1; n <= 3; n++) {
    runMoment(api(), 10)
    runMoment(reference.api(), 10)
    close(stats().elation - reference.stats().elation, 0.12 * Math.min(2, n))
  }
})

test('Tomorrow, Together grants a short team buff, Elation Brimming With Blessings needs a single recipient', () => {
  const together = equipped(22007, [1502, 1013])
  together.cast('ult')
  close(together.stats(1).elation, 0.08)
  for (const id of [1502, 1511]) {
    const { stats, cast } = equipped(24006, [id, 1013], { policy: [{ buffTarget: 1 }] })
    const reference = setup([id, 1013], { policy: [{ buffTarget: 1 }] })
    cast('skill')
    reference.cast('skill')
    close(stats(1).elation - reference.stats(1).elation, id === 1511 ? 0.12 : 0)
  }
})

test('Elation signatures on other Elation characters activate only under the intended event', () => {
  const { stats, st, api } = equipped(23053, [1502, 1501, 1013])
  close(st.sp, 5)
  close(stats().bag.defIgnore_elation ?? 0, 0)
  api().gainSP(-4)
  close(stats().bag.defIgnore_elation, 0.2)
  close(stats(2).elation, 0.2)
  const fortune = equipped(23054, [1501, 1013])
  close(fortune.stats(1).critRate, 0.1)
  close(fortune.stats(1).critDmg, 0.8)
  close(fortune.st.units[0].energy, 15)
})

test('Holiday Thermae Escapade applies vulnerability only after the wearer attacks', () => {
  const { st, cast } = equipped(21061, [1106])
  const first = cast('basic')
  close(first.hits[0].factors.vulnerability, 1)
  const second = cast('basic')
  close(second.hits[0].factors.vulnerability, 1.1)
  assert.equal(st.enemy.debuffs.filter((b) => b.stat === 'vuln').length, 1)
})

test('It’s Showtime stacks only from an actual debuff and tracks EHR ≥ 80%', () => {
  // Pela's trace adds 10% to the entire team.
  const { api, cast, stats } = equipped(21041, [1106], { stats: [{ effectHitRate: 0.69 }] })
  close(stats().effectHitRate, 0.79)
  const before = stats().bag.atkPct
  close(stats().bag.dmgBonus ?? 0, 0)
  cast('basic')
  close(stats().bag.dmgBonus ?? 0, 0)
  api().addBuff({ key: 'test:ehr', stat: 'effectHitRate', value: 0.01 })
  close(stats().bag.atkPct - before, 0.2)
  cast('ult')
  close(stats().bag.dmgBonus, 0.06)
})

// Alternate wearers must not inherit a signature user's special conditions.
test('Jing Yuan can equip Peaceful Day, Gaze and Milky Way with his actual Energy cap and enemy count', () => {
  const day = equipped(21034, [1204])
  close(day.stats().bag.dmgBonus, 0.002 * 130)
  const gaze = equipped(23018, [1204])
  close(gaze.stats().bag.dmgBonus_ult, 0.0036 * 130)
  const milky = equipped(23000, [1204], {
    enemy: { count: 2, weak: ['Thunder'], allowBreak: true, toughness: 30 },
  })
  close(milky.stats().bag.atkPct, 0.28 + 0.09 * 2)
  close(milky.stats().bag.dmgBonus ?? 0, 0)
  milky.cast('basic')
  close(milky.stats().bag.dmgBonus, 0.3)
})

test('Before Dawn on Herta consumes exactly one follow-up, generated by Skill or Ultimate only', () => {
  const { api, cast, stats } = equipped(23010, [1013])
  const follow = () => synthetic(api(), 'fua').hits[0].factors.bonus
  close(follow(), 1)
  cast('skill')
  close(follow(), 1.48)
  close(follow(), 1)
  cast('ult')
  close(follow(), 1.48)
  close(stats().bag.dmgBonus_fua ?? 0, 0)
})

test('Yet Hope is Priceless on Jing Yuan uses live crit damage and grants both typed DEF ignores', () => {
  const { stats, api, act } = equipped(23028, [1204], { sp: 2, stats: [{ critDmg: 1.6 }] })
  close(stats().bag.defIgnore_fua, 0.2)
  close(stats().bag.defIgnore_ult, 0.2)
  close(stats().bag.dmgBonus_fua, 0.24)
  api().addBuff({ key: 'test:bonus', stat: 'critDmg', value: 1 })
  close(stats().bag.dmgBonus_fua, 0.48)
  act('E')
  act('E')
  close(stats().bag.defIgnore_ult ?? 0, 0)
  act('A')
  close(stats().bag.defIgnore_ult, 0.2)
  close(stats().bag.defIgnore_fua, 0.2)
})

test('Into the Unreachable Veil requires 140 Energy consumed. Raiton grants no opening advance', () => {
  for (const id of [1204, 1317]) {
    const { cast, st } = equipped(23037, [id], { sp: 2 })
    const reference = setup([id], { sp: 2 })
    cast('ult')
    reference.cast('ult')
    close(st.sp - reference.st.sp, id === 1317 ? 1 : 0)
  }
  const { cast, st } = equipped(23033, [1003])
  close(st.units[0].nextAv, 100)
  close(st.units[0].energy, 30)
  cast('ult')
  cast('basic')
  close(st.units[0].nextAv, 100)
  cast('basic')
  close(st.units[0].nextAv, 50)
  cast('basic')
  cast('basic')
  close(st.units[0].nextAv, 50)
})

test('Life Should Be Cast to Flames on non-implanters grants turn Energy and DEF shred without the 60% bonus', () => {
  for (const id of [1204, 1003]) {
    const { api, act, st, stats } = equipped(23041, [id])
    const reference = setup([id])
    close(st.units[0].energy - reference.st.units[0].energy, 0)
    act()
    reference.act()
    close(st.units[0].energy - reference.st.units[0].energy, 10)
    close(
      st.enemy.debuffs.filter((b) => b.stat === 'defShred').reduce((n, b) => n + b.value, 0),
      0.12,
    )
    close(stats().bag.dmgBonus ?? 0, 0)
    api().addDebuff({ key: 'test:implant', stat: 'weak_Fire', value: 1 })
    close(stats().bag.dmgBonus, 0.6)
  }
})

test('A Star That Lights the Night does not fabricate an Assist. Flickering Stars uses per-actor SP totals in one turn', () => {
  const star = equipped(23060, [1003], { options: { ignoreConditions: false } })
  close(star.stats().bag.defIgnore, 0.32)
  close(star.stats().bag.dmgBonus_skill ?? 0, 0)
  close(star.st.units[0].energy, 0)
  const { api, stats } = equipped(23061, [1003, 1002], { sp: 5 })
  api(1).gainSP(-3)
  api(0).gainSP(-1)
  close(stats(1).bag.defIgnore ?? 0, 0)
  api(1).gainSP(-1)
  close(stats(1).bag.defIgnore, 0.2)
  close(stats().bag.dmgBonus_skill, 0.72)
})

test('Flowing Nightglow gains Cantillation on teammate attacks and spends it on the wearer’s Ultimate', () => {
  const { cast, stats } = equipped(23026, [1009, 1013])
  for (let i = 0; i < 6; i++) cast('basic', 1)
  close(stats().energyRegen, 0.15)
  const before = stats().bag.atkPct ?? 0
  cast('ult')
  close(stats().energyRegen, 0)
  close(stats().bag.atkPct - before, 0.48)
  close(stats(1).bag.dmgBonus, 0.24)
})

test('The Hunt signature stacks Luminflux on follow-ups and loses one stack per own turn. Umbra Devourer refreshes every four', () => {
  const { api, stats, act } = equipped(23031, [1002])
  close(stats().bag.defIgnore ?? 0, 0)
  for (let i = 0; i < 3; i++) synthetic(api(), 'fua')
  close(stats().bag.defIgnore_ult, 0.54)
  act()
  close(stats().bag.defIgnore_ult, 0.27)
  act()
  close(stats().bag.defIgnore_ult ?? 0, 0)
  const finale = equipped(23056, [1002])
  close(finale.stats().bag.atkPct, 0.18 + 0.4)
  finale.act()
  finale.act()
  finale.act()
  close(finale.stats().bag.atkPct, 0.18)
  for (let i = 0; i < 4; i++) synthetic(finale.api(), 'fua')
  close(finale.stats().bag.atkPct, 0.18 + 0.4)
  close(finale.st.enemy.debuffs.find((b) => b.stat === 'vuln').value, 0.2)
})

test('The Hell Where Ideals Burn checks SP limit then adds 10% after each skill to a cap of 4', () => {
  for (const ids of [[1002], [1002, 1306]]) {
    const { stats, cast, ctx } = equipped(23046, ids)
    const reference = setup(ids)
    const start = ctx.battle.maxSP >= 6 ? 0.4 : 0
    close(stats().bag.atkPct - (reference.stats().bag.atkPct ?? 0), start)
    for (let i = 1; i <= 5; i++) {
      cast('skill')
      reference.cast('skill')
      close(stats().bag.atkPct - reference.stats().bag.atkPct, start + 0.1 * Math.min(i, 4))
    }
  }
})

test('Flame of Blood consumes 6% once, caps at 1 HP and uses actual payment for the second bonus', () => {
  for (const hp of [8000, 9000]) {
    const opts = { stats: [{ hp }] }
    const { cast, st, api } = equipped(23039, [8001], opts)
    const reference = setup([8001], opts)
    const a = cast('skill')
    const b = reference.cast('skill')
    close(st.custom[8001].hpRatio, 0.94)
    close(a.hits[0].factors.bonus - b.hits[0].factors.bonus, hp === 8000 ? 0.3 : 0.6)
    consumeHp(api(), 0, 1)
    const c = cast('skill')
    close(st.custom[8001].hpRatio, 1 / hp)
    close(c.hits[0].factors.bonus - b.hits[0].factors.bonus, 0.3)
  }
})

test('Thus Burns the Dawn gives unconditional DEF ignore, Blazing Sun starts after Ultimate and expires next turn', () => {
  const { cast, stats, st, ctx } = equipped(23044, [8001])
  close(stats().bag.defIgnore, 0.18)
  close(stats().bag.dmgBonus ?? 0, 0)
  cast('ult')
  close(stats().bag.dmgBonus, 0.6)
  advance(st, ctx)
  close(stats().bag.dmgBonus ?? 0, 0)
})

test('Fate signatures on a 120-Energy alternate wearer use actual Ultimate cost and never refund fictitious Energy', () => {
  const crown = equipped(23045, [8001])
  const baseline = setup([8001])
  crown.cast('ult')
  baseline.cast('ult')
  close(crown.stats().bag.atkPct - baseline.stats().bag.atkPct, 0.4)
  close(crown.st.units[0].energy, baseline.st.units[0].energy)
  const king = equipped(23062, [8001, 1013])
  close(king.stats(1).critDmg, 0.74)
  close(king.cast('ult').hits[0].factors.bonus, 1 + 0.002 * 120)
  close(king.stats().bag.dmgBonus_ult ?? 0, 0)
})

test('Patience Is All You Need grants speed after each attack, Erode lands per attacked position and does not stack', () => {
  const { cast, stats, st } = equipped(23006, [1106], { enemy: { count: 3 } })
  close(stats().bag.spdPct ?? 0, 0)
  cast('basic')
  close(stats().bag.spdPct, 0.048)
  assert.equal(st.enemy.dots.length, 1)
  cast('ult')
  cast('ult')
  cast('skill')
  close(stats().bag.spdPct, 0.144)
  assert.equal(st.enemy.dots.length, 3)
  assert.equal(st.enemy.dots[0].hit.element, 'Thunder')
  close(st.enemy.dots[0].hit.mult, 0.6)
})

test('Reforged Remembrance counts distinct DoT elements, retaining stacks when those effects expire', () => {
  const { cast, stats, st } = equipped(23022, [1106])
  st.enemy.dots = ['Fire', 'Fire', 'Thunder'].map((element, i) => ({
    key: 'test:' + i,
    position: 0,
    owner: 0,
    hit: { element },
  }))
  cast('basic')
  close(stats().bag.defIgnore_dot, 0.072 * 2)
  st.enemy.dots = []
  close(stats().bag.defIgnore_dot, 0.072 * 2)
})

test('Along the Passing Shore applies a single Mirage Fizzle, its damage and Ultimate portions are separated', () => {
  const { cast, stats, st } = equipped(23024, [1106])
  close(stats().bag.dmgBonus ?? 0, 0)
  const a = cast('basic')
  // Pela has a separate 20% bonus against debuffed targets.
  close(a.hits[0].factors.bonus, 1 + 0.2 + 0.24)
  const q = cast('ult')
  close(q.hits[0].factors.bonus, 1 + 0.2 + 0.24 + 0.24)
  assert.equal(st.enemy.debuffs.filter((b) => b.stat === 'mirageFizzle').length, 1)
})

test('Those Many Springs upgrades only on a wearer-applied DoT, cannot downgrade an active Cornered', () => {
  const { cast, st } = equipped(23029, [1106, 1013])
  const dot = { owner: 1, position: 0, hit: { element: 'Fire' } }
  st.enemy.dots.push(dot)
  cast('basic')
  const vuln = () => st.enemy.debuffs.reduce((v, b) => v + (b.stat === 'vuln' ? b.value : 0), 0)
  close(vuln(), 0.1)
  st.enemy.dots.push({ ...dot, owner: 0 })
  cast('basic')
  close(vuln(), 0.24)
  st.enemy.dots = []
  cast('basic')
  close(vuln(), 0.24)
})

test('Sword and scent signatures check 150% Break Effect, Target vulnerability requires an attacking Ultimate', () => {
  for (const be of [1.499, 1.5]) {
    const hunt = equipped(23027, [1002], { stats: [{ breakEffect: be }] })
    close(hunt.stats().bag.spdPct ?? 0, be < 1.5 ? 0 : 0.12)
    const drink = equipped(23032, [1301], { stats: [{ breakEffect: be }] })
    assert.equal(drink.st.enemy.debuffs.length, 0)
    drink.cast('ult')
    close(drink.st.enemy.debuffs.find((b) => b.stat === 'vuln').value, be < 1.5 ? 0.1 : 0.18)
  }
  const support = equipped(23032, [1105])
  support.cast('ult')
  assert.equal(support.st.enemy.debuffs.length, 0)
})

test('Long Road Leads Home activates on an ally break. Lies Dance on the Breeze only applies the second debuff at 170 SPD', () => {
  const home = equipped(23035, [1106, 1013], { enemy: { allowBreak: true, weak: ['Ice'], toughness: 10 } })
  home.cast('basic', 1)
  close(home.st.enemy.debuffs.find((b) => b.stat === 'vuln_break').value, 0.18)
  for (const spd of [169.99, 170]) {
    const { cast, st } = equipped(23043, [1106], { stats: [{ spd }] })
    close(cast('basic').hits[0].factors.def, 0.5)
    const total = st.enemy.debuffs.reduce((d, b) => d + (b.stat === 'defShred' ? b.value : 0), 0)
    close(total, spd < 170 ? 0.16 : 0.24)
  }
})

test('Why Does the Ocean Sing activates with a debuff, grants speed to attackers only', () => {
  const { cast, stats, st } = equipped(23047, [1106, 1013])
  cast('basic', 1)
  close(stats(1).bag.spdPct ?? 0, 0)
  cast('ult')
  const effect = st.enemy.debuffs.find((b) => b.stat === 'vuln_dot')
  close(effect.value, 0.1)
  cast('basic', 1)
  close(stats(1).bag.spdPct, 0.1)
})

test('Never Forget Her Flame chooses highest Break Effect if no opening actor and grants one SP per implant window', () => {
  const { api, cast, stats, st } = equipped(23050, [1106, 1013, 1002], {
    sp: 0,
    stats: [{}, { breakEffect: 0.6 }, { breakEffect: 0.9 }],
  })
  for (const [i, v] of [0.32, 0, 0.32].entries()) close(stats(i).bag.dmgBonus_break ?? 0, v)
  const implant = (key) => api().addDebuff({ key, stat: 'weak_Ice', value: 1 })
  implant('one')
  implant('two')
  close(st.sp, 1)
  cast('ult')
  implant('three')
  close(st.sp, 2)
})

test('Reforged in Hellfire grants fixed Energy once on the first turn and separates the two critical damage bonuses', () => {
  const opts = { stats: [{ energyRegen: 0.5 }] }
  const { st, ctx, stats, act } = equipped(23059, [1106, 1013], opts)
  const reference = setup([1106, 1013], opts)
  close(st.units[0].energy, 0)
  advance(st, ctx)
  close(st.units[0].energy, 20)
  act('E')
  reference.act('E')
  close(stats().critDmg - reference.stats().critDmg, 0.3)
  close(st.enemy.debuffs.find((b) => b.stat === 'critDmg').value, 0.3)
  close(stats(1).critDmg, reference.stats(1).critDmg)
  const before = st.units[0].energy
  act('E')
  advance(st, ctx)
  close(st.units[0].energy, before)
})

test('Inherently Unjust Destiny reacts to a provided shield and a follow-up, Moment of Victory only to being attacked', () => {
  const { cast, stats, st, ctx } = equipped(23023, [1001, 1013], { enemy: incoming() })
  close(stats().critDmg, 0.5)
  cast('skill')
  close(stats().critDmg, 0.9)
  advance(st, ctx)
  close(st.enemy.debuffs.find((b) => b.stat === 'vuln').value, 0.1)
  const victory = equipped(23005, [1104], { enemy: incoming() })
  const before = victory.stats().bag.defPct
  advance(victory.st, victory.ctx)
  close(victory.stats().bag.defPct - before, 0.24)
})

test('Though Worlds Apart restores a second time to the lowest-HP character and buffs summoners differently', () => {
  const { api, cast, stats, st } = equipped(23051, [1104, 1204], { stats: [{ hp: 5000 }, { hp: 5000 }] })
  consumeHp(api(), 0, 0.3)
  consumeHp(api(), 1, 0.5)
  cast('ult')
  // Gepard converts DEF to additional ATK in battle.
  const heal = (0.1 * stats().atk) / 5000
  close(st.custom[1104].hpRatio, 0.7 + heal)
  close(st.custom[1204].hpRatio, 0.5 + 2 * heal)
  close(stats().bag.dmgBonus, 0.24)
  close(stats(1).bag.dmgBonus, 0.36)
})

test('Make Farewells More Beautiful needs in-turn HP loss and advances only once until another Ultimate', () => {
  const { api, cast, st, stats } = equipped(23040, [8007])
  cast('skill')
  consumeHp(api(), 0, 0.1)
  close(stats().bag.defIgnore ?? 0, 0)
  st.units[0].inTurn = true
  consumeHp(api(), 0, 0.1)
  st.units[0].inTurn = false
  close(stats().bag.defIgnore, 0.3)
  const before = st.units[0].nextAv
  dismiss(api())
  close(st.units[0].nextAv, before - 12)
  summon(api(), 'mem', 0.5)
  dismiss(api())
  close(st.units[0].nextAv, before - 12)
  cast('ult')
  // Mem may have advanced its owner immediately. Restore a measurable distance.
  st.units[0].nextAv = 100
  dismiss(api())
  close(st.units[0].nextAv, 88)
})

test('Long May Rainbows accumulates current HP payments and consumes them on the next sprite attack only', () => {
  const { api, cast, st } = equipped(23042, [8007, 1013], { stats: [{ hp: 4000 }, { hp: 5000 }] })
  const attack = () => memoAction(api(), 'Memo', [{ scaling: 'atk', mult: 0.1 }], 0, {}, 'test')
  cast('skill')
  close(st.custom[8007].hpRatio, 0.99)
  close(st.custom[1013].hpRatio, 0.99)
  const before = st.units[0].dmg
  attack()
  const after = st.units[0].dmg
  // One recorded 1% drain of 4000+5000, plus the explicit sprite hit.
  close(after - before, (100 + 90 * 2.5) * 0.5 * 0.9 * 1.18)
  attack()
  close(st.units[0].dmg - after, 100 * 0.5 * 0.9 * 1.18)
})

test('To Evernight’s Stars activates only on sprite use, grants typed DEF ignore and dismissal energy', () => {
  const { api, cast, stats, st } = equipped(23049, [8007, 1013])
  cast('skill')
  close(stats().bag.dmgBonus ?? 0, 0)
  memoAction(api(), 'Memo', [{ scaling: 'atk', mult: 0.1 }], 0, {}, 'test')
  close(stats().bag.dmgBonus, 0.3)
  close(stats(1).bag.defIgnore_memo, 0.2)
  close(stats(1).bag.defIgnore ?? 0, 0)
  const before = st.units[0].energy
  dismiss(api())
  close(st.units[0].energy - before, 8)
})

test('Victory in a Blink and This Love, Forever distinguish sprite support from sprite attacks, Rise and Sing refunds SP', () => {
  const support = equipped(21050, [1415, 1013])
  const initial = support.stats(1).bag.dmgBonus ?? 0
  memoAction(support.api(), 'Ode', [], 0, {}, 'ode')
  close(support.stats(1).bag.dmgBonus - initial, 0.08)
  const { api, st, stats } = equipped(23052, [8007, 1013])
  close(stats(1).critDmg, 0.5)
  memoAction(api(), 'Help', [], 0, {}, 'help')
  close(st.enemy.debuffs.find((b) => b.stat === 'vuln').value, 0.1)
  memoAction(api(), 'Memo', [{ scaling: 'atk', mult: 0.1 }], 0, {}, 'test')
  close(st.enemy.debuffs.find((b) => b.stat === 'vuln').value, 0.16)
  close(stats(1).critDmg, 0.5 + 0.16 * 1.6)
  const melody = equipped(23063, [8007, 1013], { sp: 1 })
  close(melody.stats(1).bag.spdPct, 0.2)
  melody.cast('ult')
  close(melody.st.sp, 2)
})

test('Unrelated Elation signatures do not create an ally-targeted Elation Skill or single-ally support action', () => {
  for (const id of [23055, 23065]) {
    const { cast, st, stats } = equipped(id, [1502, 1013])
    const reference = setup([1502, 1013])
    close(st.units[0].energy, reference.st.units[0].energy)
    assert.equal(st.enemy.debuffs.filter((b) => b.stat === 'vuln').length, 0)
    cast('skill')
    close(stats(1).bag.defIgnore ?? 0, 0)
  }
  const city = equipped(23057, [1502])
  close(city.stats().bag.defIgnore ?? 0, 0)
  close(city.stats().bag.defIgnore_elation, 0.2)
})

test('Until the Flowers Bloom Again checks excess Max Energy and grants vulnerability only when the wearer uses Elation Skill', () => {
  const { api, ctx, stats, st } = equipped(23058, [1502, 1013])
  const ref = setup([1502, 1013])
  const n = Math.max(0, Math.floor((ctx.members[0].energyMax - 120) / 10))
  close(stats().energyRegen - ref.stats().energyRegen, 0.1 + 0.003 * n)
  assert.equal(st.enemy.debuffs.filter((b) => b.stat === 'vuln').length, 0)
  runMoment(api(), 10)
  close(st.enemy.debuffs.find((b) => b.key === 'lc:flowers:vuln').value, 0.15)
})

test('Summer Rides the Surf opens with one SP and grants another every third Elation Skill, not every ordinary attack', () => {
  const { api, stats, st } = equipped(23064, [1502, 1013], { sp: 0 })
  close(st.sp, 1)
  close(stats().bag.spdPct ?? 0, 0)
  for (let i = 1; i <= 3; i++) {
    runMoment(api(), 10)
    close(stats().bag.spdPct, 0.24)
    // Yao Guang also grants 1 SP per Elation Skill.
    close(st.sp, 1 + i + (i === 3 ? 1 : 0))
  }
})

test('Catalog distinguishes base stats, tested defeat effects and dedicated owners', () => {
  const base = []
  for (const c of Object.values(DATA.lightcones)) {
    const scope = coneScope(c, 'generic')
    assert.ok(['base', 'partial', 'tested'].includes(scope.support), c.id)
    if (scope.support === 'base') base.push(Number(c.id))
    for (const id of scope.owners) assert.equal(coneScope(c, id).support, 'owner')
  }
  assert.deepEqual(base, [])
  assert.equal(coneScope(DATA.lightcones[21023], 'generic').support, 'partial')
})

test('Unstackable combat entry effects use one copy and resolve different ranks independently of team order', () => {
  for (const [rank, second] of [
    [1, 5],
    [5, 1],
    [5, 5],
  ]) {
    const pair = (id) =>
      equipped(id, [1009, 1202, 1013], { rank, gear: [{}, { lightcone: lightcone(id, second) }] })
    close(pair(20005).stats(2).bag.atkPct, 0.12)
    close(pair(21046).stats(0).bag.critDmg, 0.32)
    close(pair(21056).stats(2).bag.dmgBonus_break, 0.24)
    const mirror = pair(23019)
    for (const u of mirror.st.units) close(u.energy, 20)
  }
})

test('Two copies of Carve the Moon cannot cancel a different holder’s still-active effect', () => {
  const { st, ctx, stats } = equipped(21032, [1009, 1202, 1013], {
    rank: 5,
    gear: [{}, { lightcone: lightcone(21032) }],
    stats: [{ spd: 120 }, {}, {}],
  })
  close(stats(2).bag.atkPct, 0.2)
  advance(st, ctx)
  close(stats(2).bag.atkPct, 0.1)
  close(stats(2).bag.critDmg, 0.24)
})

// https://hsr.keqingmains.com/topaz-and-numby/
// Numby has seven hits, eight with Windfall. Individual damage shares
// come from followUpHit, including any per-hit Duke ATK changes.
test('Swordplay updates grouped Numby hits one at a time and preserves Windfall and Duke scaling', () => {
  for (const [windfall, duke] of [
    [false, false],
    [true, false],
    [true, true],
  ]) {
    const gear = [duke ? { relics: { set4: '115' } } : {}]
    const b = equipped(21010, [1112], { gear })
    if (windfall) b.cast('ult')
    const h = b.cast('skill').hits[0]
    const step = duke ? 0.06 * b.ctx.members[0].panel._base.atk : 0
    const shares = windfall ? [0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.1, 0.3] : Array(7).fill(1 / 7)
    const hits = shares.map(
      (weight, n) =>
        weight * (1000 + (n + 1) * step) * (windfall ? 3 : 1.5) * ((duke ? 1.2 : 1) + 0.08 * Math.min(n, 5)),
    )
    const total = hits.reduce((a, b) => a + b, 0)
    close(h.factors.base * h.factors.bonus, total)
    close(h.dmg, total * 0.5 * 0.9 * 1.5)
    for (const [i, v] of hits.entries()) close(h.factors.critWeights[i], v / total)
    close(b.stats().bag.dmgBonus, 0.4)
  }
})

test('Final Victor uses the capped binomial distribution over all seven Numby crit rolls', () => {
  for (const [mode, r, expectBefore, expectAfter] of [
    ['always', 1, 18 / 7, 4],
    ['expected', 0.5, 10.34375 / 7, 410 / 128],
  ]) {
    const b = equipped(21037, [1112], { options: { critMode: mode }, stats: [{ critRate: 0.5 }] })
    const h = b.cast('skill').hits[0]
    const cd = 0.5 + 0.08 * expectBefore
    close(h.factors.crit, 1 + r * cd)
    close(h.factors.critDmg, cd)
    close(h.dmg, 1500 * 0.5 * 0.9 * 1.5 * (1 + r * cd))
    close(h.factors.critWeights[0], 0.5 / (7 * cd))
    close(b.stats().critDmg, 0.5 + 0.08 * expectAfter)
  }
})

test('Sleep Like the Dead on a grouped Skill checks the probability of all seven crits', () => {
  const b = equipped(23012, [1112], { options: { critMode: 'expected' }, stats: [{ critRate: 0.5 }] })
  b.cast('skill')
  close(b.stats().critRate, 0.5 + 0.36 * (1 - 0.5 ** 7))
})

test('Great Fortune expires on the wearer’s turn and refreshes only on ally-targeting Ultimates', () => {
  for (const id of [1501, 1503]) {
    const b = equipped(23054, [id, 1013], {
      policy: [{ mode: 'basicOnly', buffTarget: 1 }],
      stats: [{ spd: 300 }, { spd: 1 }],
    })
    const bonus = () => b.api().getBuff('lc:fortune:critDmg', 1)?.value ?? 0
    b.act('A')
    b.act('A')
    close(bonus(), 0.3)
    b.act('A')
    close(bonus(), 0)
    b.cast('ult')
    close(bonus(), id === 1503 ? 0.3 : 0)
  }
})

test('Long May Rainbows Adorn the Sky pays for each distinct recipient of a sprite attack, after the break, once per target', () => {
  const b = equipped(23042, [8007, 1013], {
    stats: [{ hp: 4000 }, { hp: 5000 }],
    enemy: { count: 5, allowBreak: true, weak: ['Ice'], toughness: 30 },
  })
  b.cast('basic', 1)
  b.cast('skill')
  const before = [b.st.enemy, ...b.st.enemy.sides].map((s) => s.damage)
  const e = memoAction(
    b.api(),
    'Мемо',
    [
      { scaling: 'atk', mult: 0.1 },
      { scaling: 'atk', mult: 0.2 },
      { target: 'adjacent', scaling: 'atk', mult: 0.1 },
    ],
    0,
    { main: 30 },
    'rain',
  )
  const bonus = e.hits.filter((h) => h.note === 'Радуга')
  assert.equal(bonus.length, 1)
  const first = bonus[0]
  assert.deepEqual(first.positions, [0, 1, 2])
  close(first.factors.base, 90 * 2.5)
  close(first.dmg, 90 * 2.5 * 0.5 * 1.18 * (1 + 0.9 + 0.9))
  for (const [i, t] of [b.st.enemy, ...b.st.enemy.sides].entries()) {
    assert.equal(t.debuffs.find((d) => d.key === 'hya:cone').remaining, 2)
    if (i > 2) close(t.damage, before[i])
  }
  const next = memoAction(b.api(), 'Мемо', [{ scaling: 'atk', mult: 0.1 }], 0, {}, 'rain')
  assert.ok(next.hits.every((h) => h.note !== 'Радуга'))
})
test('Payment for the Rainbow cannot spend the last HP of a character or a sprite and uses current HP', () => {
  const b = equipped(23042, [8007, 1013], { stats: [{ hp: 4000 }, { hp: 5000 }] })
  b.api().custom.hpRatio = 0.5
  b.api(1).custom.hpRatio = 1 / 5000
  summon(b.api(), 'mem', 0.25)
  const pet = b.api().custom.sprite
  pet.hpRatio = 1 / 1000
  b.cast('basic')
  close(pet.hpRatio * 1000, 1)
  close(b.api().custom.hpRatio * 4000, 1980)
  close(b.api(1).custom.hpRatio * 5000, 1)
  memoAction(b.api(), 'Поддержка', [], 0, {}, 'help')
  const e = memoAction(b.api(), 'Мемо', [{ mult: 0.1, position: 0 }], 0, {}, 'rain')
  close(e.hits.find((h) => h.note === 'Радуга').factors.base, 20 * 2.5)
})
test('Ica triggers the cone downstream of all individual Toughness reductions and applies a separate debuff per target', () => {
  const b = equipped(23042, [1409], {
    enemy: { count: 3, weak: ['Wind'], allowBreak: true, toughness: 30 },
    stats: [{ hp: 4000 }],
  })
  b.cast('ult')
  const ica = b.logs().find((e) => e.action === 'M')
  const last = ica.hits.at(-1)
  assert.equal(last.note, 'Радуга')
  assert.equal(last.type, 'memo')
  assert.deepEqual(last.positions, [0, 1, 2])
  close(last.factors.toughness, 1)
  for (const t of [b.st.enemy, ...b.st.enemy.sides])
    close(t.debuffs.find((d) => d.key === 'hya:cone')?.value, 0.18)
})

test('Aglaea spends stored costs from two actions in a joint attack, without granting Servant-skill vulnerability', () => {
  const b = equipped(23042, [1402], { stats: [{ hp: 4000, spd: 140 }], enemy: { count: 4 } })
  b.cast('ult')
  close(b.api().custom.consumed, 40)
  const strike = b.cast('enhancedBasic')
  const hits = strike.hits.filter((h) => h.note === 'Радуга')
  assert.equal(hits.length, 1)
  assert.deepEqual(hits[0].positions, [0, 1, 2])
  // 40 at full HP. Then 1% of 3960 HP on Aglaea and of 3360 on Garmentmaker.
  close(hits[0].factors.base, 2.5 * (40 + 39.6 + 33.6))
  assert.equal(b.api().custom.consumed, 0)
  assert.equal(b.api().getBuff('hya:cone', 'enemy'), null)
})
test('The two turn Rainbow vulnerability runs on each enemy clock, even when a support sprite does no damage', () => {
  const b = equipped(23042, [8007], {
    stats: [{ spd: 40 }],
    enemy: { count: 2, spd: 160, sides: [{ level: 80, spd: 60, weak: [], res: {}, toughness: 90 }] },
  })
  memoAction(b.api(), 'Дополнительная поддержка', [], 0, {}, 'help')
  const mark = (p) =>
    b
      .api()
      .enemy(p)
      .debuffs.find((d) => d.key === 'hya:cone')
  assert.equal(mark(0).remaining, 2)
  assert.equal(mark(1).remaining, 2)
  b.st.units[0].nextAv = 130
  advance(b.st, b.ctx)
  assert.equal(mark(0), undefined)
  assert.equal(mark(1).remaining, 2)
})

test('Two Rainbow carriers replace the prior vulnerability on every enemy, including attribution and duration', () => {
  const b = equipped(23042, [8007, 1409], {
    enemy: { count: 3 },
    rank: 5,
    gear: [{}, { lightcone: lightcone(23042) }],
  })
  const mark = (p) =>
    b
      .api()
      .enemy(p)
      .debuffs.filter((d) => d.key === 'hya:cone')
  memoAction(b.api(), 'Мемо', [], 0, {}, 'help')
  for (const p of [0, 1, 2]) {
    assert.equal(mark(p).length, 1)
    close(mark(p)[0].value, DATA.lightcones['23042'].params[4][3])
    assert.equal(mark(p)[0].src, 0)
    mark(p)[0].remaining = 1
  }
  memoAction(b.api(1), 'Ика', [{ mult: 1, target: 'aoe' }], 0, {}, 'ica')
  for (const p of [0, 1, 2]) {
    assert.equal(mark(p).length, 1)
    assert.equal(mark(p)[0].remaining, 2)
    close(mark(p)[0].value, 0.18)
    assert.equal(mark(p)[0].src, 1)
  }
})
