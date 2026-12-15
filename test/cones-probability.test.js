import { test } from 'node:test'
import assert from 'node:assert/strict'
import { close, setup } from '../test-support/battle.js'
import { advance, hookApi, logToArray, initialState, startBattle } from '../vendor/engine2/sim.js'
import { randomState, uniform } from '../vendor/engine2/random.js'
import { attempt, trials } from '../server/trials.js'
import { presets, makeMember } from '../server/catalog.js'
import { inspectReport } from '../tools/inspect-report.mjs'

const lc = (id, superimposition = 1) => ({ id: String(id), level: 80, superimposition })
const seed = 273142
function fight(id, ids, cfg = {}, index = 0) {
  const { gear = [], stats = [], rank = 1 } = cfg
  const b = setup(ids, {
    ...cfg,
    stats: [{ effectHitRate: 0, ...stats[0] }, ...stats.slice(1)],
    gear: [{ ...gear[0], lightcone: lc(id, rank) }, ...gear.slice(1)],
    options: { details: true, ignoreConditions: false, critMode: 'never', ...cfg.options },
  })
  if (index !== null) {
    Object.assign(b.st, initialState(b.ctx), { rng: randomState(seed, index) })
    startBattle(b.st, b.ctx)
  }
  return {
    ...b,
    api: (i = 0) => hookApi(b.st, b.ctx, i),
    enemyEntry: () => logToArray(b.st.log).find((e) => e.action === 'enemy'),
  }
}
const checks = (e, label) => (e.checks ?? []).filter((c) => c.kind.includes(label))

// https://www.gamersky.com/handbook/202308/1629775_3.shtml
// https://hsr.keqingmains.com/pela/
test('Resolution checks each Pela hit until success, keeps prior damage unchanged and ignores control RES', () => {
  const observed = new Set()
  for (const locked of [true, false])
    for (let index = 0; index < 45; index++) {
      const { cast, st } = fight(
        21015,
        [1106],
        { stats: [{ effectHitRate: 0.25 }], enemy: { allowBreak: !locked, effectRes: 0.4, controlRes: 1 } },
        index,
      )
      const e = cast('basic')
      const rolls = checks(e, 'Жемчужины')
      assert.ok(rolls.length)
      // Pela grants an extra 10% Effect Hit Rate in combat.
      for (const r of rolls) close(r.chance, 0.6 * 1.35 * 0.6)
      assert.equal(rolls.length, rolls[0].success ? 1 : 2)
      const proc = rolls.findIndex((r) => r.success)
      observed.add(proc)
      const damage = proc === 0 ? 1.2 / 1.88 : proc === 1 ? 0.5 * (0.5 + 1 / 1.88) : 0.5
      close(e.damage, 1000 * 0.9 * damage)
      assert.equal(
        st.enemy.debuffs.some((b) => b.key === 'lc:21015:0'),
        proc !== -1,
      )
      if (proc !== -1) assert.equal(checks(cast('basic'), 'Жемчужины').length, 0)
    }
  assert.deepEqual([...observed].sort(), [-1, 0, 1])
})

test('Pearls uses its current rank and lowered effect RES, regular deterministic results are unchanged', () => {
  for (const [rank, expected] of [
    [1, 0.462],
    [5, 0.77],
  ]) {
    const b = fight(21015, [1106], { rank, enemy: { effectRes: 0.4 } })
    b.api().addDebuff({ key: 'test:res', stat: 'effectResDown', value: 0.1 })
    close(checks(b.cast('basic'), 'Жемчужины')[0].chance, expected)
  }
  const fixed = fight(21015, [1106], { enemy: { effectRes: 1 } }, null)
  close(fixed.cast('basic').hits[0].factors.def, 1 / 1.88)
})

// https://hsr.keqingmains.com/welt/
test('Incessant Rain rolls one Aether Code after attacking, independent of hit count', () => {
  for (const effectRes of [0, 0.5, 1]) {
    const b = fight(23007, [1106], { enemy: { effectRes }, stats: [{ effectHitRate: 0.4 }] })
    const e = b.cast('basic')
    close(e.hits[0].factors.vulnerability, 1)
    const rolls = checks(e, 'Эфирный код')
    assert.equal(rolls.length, 1)
    close(rolls[0].chance, Math.min(1, 1.5 * (1 - effectRes)))
    assert.equal(!!b.api().getBuff('lc:23007:2', 'enemy'), rolls[0].success)
    const next = b.cast('basic')
    if (rolls[0].success) {
      close(next.hits[0].factors.vulnerability, 1.12)
      assert.equal(checks(next, 'Эфирный код').length, 0)
    }
  }
})

// https://hsr.keqingmains.com/acheron/
test('Trend burns only on a successful incoming attack check, Acheron gains a stack once', () => {
  const outcomes = new Set()
  for (let index = 0; index < 20; index++) {
    const b = fight(
      21016,
      [1104, 1308],
      { enemy: { spd: 200, effectRes: 0.5, incoming: { target: 'all', hpLoss: 0, energy: 0 } } },
      index,
    )
    const before = b.st.custom[1308].dreams
    advance(b.st, b.ctx)
    const rolls = checks(b.enemyEntry(), 'Тренд')
    assert.equal(rolls.length, 1)
    close(rolls[0].chance, 0.5)
    const landed = rolls[0].success
    outcomes.add(landed)
    assert.equal(
      b.st.enemy.dots.some((d) => d.key === 'lc:trend:0'),
      landed,
    )
    assert.equal(b.st.custom[1308].dreams, before + Number(landed))
  }
  assert.equal(outcomes.size, 2)
})

// https://hsr.keqingmains.com/q/feixiao-quickguide/
test('Quid Pro Quo samples one eligible ally and counts Flying Aureus as zero Energy', () => {
  const recipients = new Set()
  for (let index = 0; index < 40; index++) {
    const b = fight(
      21021,
      [1301, 1220, 1013, 1003],
      { rank: 5, stats: [{ spd: 150 }, {}, {}, { energyRegen: 0.2 }] },
      index,
    )
    b.api(1).setEnergy(12)
    b.api(2).setEnergy(55)
    const holder = b.st.units[0].energy
    advance(b.st, b.ctx)
    close(b.st.units[0].energy, holder)
    close(b.st.units[1].energy, 12)
    close(b.st.units[2].energy, 55)
    const got = b.st.units[3].energy
    if (got) close(got, 16 * 1.2)
    recipients.add(got)
  }
  assert.equal(recipients.size, 2)
})

test('Carve the Moon samples all three entry stats and both different choices on the next turn', () => {
  const pairs = new Set()
  for (let index = 0; index < 50; index++) {
    const b = fight(21032, [1202, 1013], { stats: [{ spd: 200 }, {}] }, index)
    const before = b.st.shared.moon[0].choice
    for (let i = 0; i < index; i++) uniform(b.st, 'unrelated:other')
    advance(b.st, b.ctx)
    const after = b.st.shared.moon[0].choice
    assert.notEqual(after, before)
    pairs.add(before + ':' + after)
    for (const [i, stat] of ['atkPct', 'critDmg', 'energyRegen'].entries()) {
      close(b.api(1).getBuff('lc:moon:' + stat)?.value ?? 0, i === after ? [0.1, 0.12, 0.06][i] : 0)
    }
  }
  assert.equal(pairs.size, 6)
})

test('Final Victor uses the same individual crit rolls as a bare cone and gains only earned stacks', () => {
  const states = new Set()
  for (let index = 0; index < 24; index++) {
    const cfg = { stats: [{ critRate: 0.5 }], options: { critMode: 'expected' } }
    const b = fight(21037, [1112], cfg, index)
    const reference = fight(21010, [1112], cfg, index)
    const f = b.cast('skill').hits[0].factors
    const raw = reference.cast('skill').hits[0].factors
    assert.equal(raw.critCount, f.critCount)
    states.add(f.critCount)
    const stacks = Math.min(4, f.critCount)
    close(b.stats().critDmg, 0.5 + 0.08 * stacks)
    let extra = 0
    for (let n = 0; n < f.critCount; n++) extra += 0.5 + 0.08 * Math.min(4, n)
    close(f.crit, 1 + extra / 7)
    const next = b.cast('basic').hits[0].factors
    assert.equal(next.critCount, reference.cast('basic').hits[0].factors.critCount)
  }
  assert.ok(states.size >= 4)
})

test('Sleep Like the Dead uses observed crit counts, never a partial crit-rate boost in a trial', () => {
  const states = new Set()
  for (let index = 0; index < 50; index++) {
    const b = fight(23012, [1002], { stats: [{ critRate: 0.5 }], options: { critMode: 'expected' } }, index)
    const f = b.cast('basic').hits[0].factors
    close(b.stats().critRate, f.critCount === 2 ? 0.5 : 0.86)
    states.add(f.critCount)
  }
  assert.equal(states.size, 3)
})

test('Aether Code chooses among unmarked enemies, recording the hit position for Acheron', () => {
  const opening = new Set()
  for (let index = 0; index < 16; index++) {
    const b = fight(23007, [1308], { enemy: { count: 3 } }, index)
    const initial = b.st.custom[1308].knots.slice()
    const selected = []
    for (let n = 0; n < 3; n++) {
      const rolls = checks(b.cast('skill'), 'Эфирный код')
      assert.equal(rolls.length, 1)
      const j = Number(rolls[0].kind.at(-1)) - 1
      selected.push(j)
      if (n === 0) {
        opening.add(j)
        assert.equal(b.st.custom[1308].knots[j], initial[j] + (j === 0 ? 2 : 1))
      }
      for (let p = 0; p < 3; p++)
        assert.equal(
          b
            .api()
            .enemy(p)
            .debuffs.some((b) => b.key === 'lc:23007:2'),
          selected.includes(p),
        )
    }
    assert.equal(new Set(selected).size, 3)
    assert.equal(checks(b.cast('skill'), 'Эфирный код').length, 0)
  }
  assert.equal(opening.size, 3)
})

test('Pearls and Holiday Thermae check each affected target, secondary-only successes still feed Acheron', () => {
  for (const [id, kind, stat] of [
    [21015, 'Жемчужины', 'defShred'],
    [21061, 'Купальня', 'vuln'],
  ]) {
    let secondary = false
    for (let index = 0; index < 36; index++) {
      const b = fight(id, [1308], { enemy: { count: 3, effectRes: 0.6 } }, index)
      const initial = b.st.custom[1308].knots[0]
      const e = b.cast('skill')
      const rolls = checks(e, kind)
      const main = rolls.filter((c) => c.kind.endsWith('1')).some((c) => c.success)
      assert.equal(new Set(rolls.map((r) => r.kind)).size, 3)
      for (let p = 0; p < 3; p++) {
        const landed = rolls.some((c) => c.kind.endsWith(String(p + 1)) && c.success)
        assert.equal(
          b
            .api()
            .enemy(p)
            .debuffs.some((b) => b.stat === stat),
          landed,
        )
      }
      assert.equal(
        b.st.enemy.debuffs.some((b) => b.stat === stat),
        main,
      )
      const any = rolls.some((c) => c.success)
      assert.equal(b.st.custom[1308].dreams, 6 + Number(any))
      if (!main && any) {
        secondary = true
        close(b.st.custom[1308].knots[0], initial + 1)
      }
    }
    assert.ok(secondary)
  }
})

test('Patience Erode makes repeated attempts only while absent, never suppressing SPD', () => {
  const successes = new Set()
  for (let index = 0; index < 40; index++) {
    const b = fight(23006, [1106], { enemy: { effectRes: 0.5 } }, index)
    const first = checks(b.cast('basic'), 'Эрозия')
    assert.ok(first.length)
    close(first[0].chance, 0.55)
    assert.equal(first.length, first[0].success ? 1 : 2)
    const success = first.some((s) => s.success)
    successes.add(first.findIndex((s) => s.success))
    assert.equal(b.st.enemy.dots.length, Number(success))
    close(b.stats().bag.spdPct, 0.048)
    if (success) assert.equal(checks(b.cast('basic'), 'Эрозия').length, 0)
  }
  assert.equal(successes.size, 3)
})

test('Springs on an alternate wearer needs both a successful first roll and their own DoT to upgrade', () => {
  const values = new Set()
  for (let index = 0; index < 40; index++) {
    const b = fight(23029, [1106], { enemy: { effectRes: 0.4 } }, index)
    b.st.enemy.dots.push({ position: 0, owner: 0, hit: { element: 'Fire' } })
    const e = b.cast('basic')
    const checksSpring = checks(e, 'Весенние дни')
    assert.ok(checksSpring.length)
    assert.equal(checksSpring.length, checksSpring[0].success ? 2 : 1)
    for (const c of checksSpring) close(c.chance, 0.6 * 1.1 * 0.6)
    const value = checksSpring[1]?.success ? 0.24 : checksSpring[0].success ? 0.1 : 0
    values.add(value)
    close(b.st.enemy.debuffs.find((d) => d.stat === 'vuln')?.value ?? 0, value)
    if (value === 0.24) assert.equal(checks(b.cast('basic'), 'Весенние дни').length, 0)
  }
  assert.equal(values.size, 3)
})

test('Long Road tests the wearer’s EHR for ally breaks on both Fugue and other wearers', () => {
  for (const holder of [1225, 1106]) {
    const b = fight(23035, [holder, 1013], {
      stats: [{ effectHitRate: 0.2 }, { effectHitRate: 8 }],
      enemy: { allowBreak: true, weak: ['Ice'], toughness: 10, effectRes: 0.6 },
    })
    const r = checks(b.cast('basic', 1), 'Обугливание')
    assert.equal(r.length, 1)
    close(r[0].chance, b.stats(0).effectHitRate * 0.4 + 0.4)
    assert.equal(!!b.api().getBuff('fugue:cone', 'enemy'), r[0].success)
  }
})

test('Lies Dance makes two independent 120% checks per enemy at 170 SPD, on Cipher and other wearers', () => {
  for (const holder of [1406, 1106]) {
    for (const speed of [169.99, 170]) {
      const seen = new Set()
      for (let index = 0; index < 32; index++) {
        const b = fight(
          23043,
          [holder],
          { stats: [{ spd: speed }], enemy: { count: 3, effectRes: 0.5 } },
          index,
        )
        const e = b.cast('basic')
        const rolls = checks(e, 'Ложь')
        assert.equal(rolls.length, speed === 170 ? 6 : 3)
        for (const r of rolls) close(r.chance, 1.2 * 0.5 * (1 + b.stats().effectHitRate))
        const main = rolls.filter((c) => c.kind.endsWith('1'))
        const value = (main[0].success ? 0.16 : 0) + (main[1]?.success ? 0.08 : 0)
        seen.add(value)
        close(
          b.st.enemy.debuffs.filter((d) => d.stat === 'defShred').reduce((n, d) => n + d.value, 0),
          value,
        )
      }
      assert.equal(seen.size, speed === 170 ? 4 : 2)
    }
  }
})

test('Inherently Unjust Destiny tries each follow-up impact until the first success', () => {
  const b = fight(23023, [1001], { enemy: { effectRes: 1 } })
  const api = b.api()
  const e = api.cast(
    {
      ...api.skillOf('basic'),
      slot: 'fua',
      hits: [{ target: 'single', scaling: 'atk', dmgType: 'fua', count: 3, mult: 0.1 }],
    },
    { code: 'F' },
  )
  const rolls = checks(e, 'Судьба')
  assert.equal(rolls.length, 3)
  assert.ok(rolls.every((c) => !c.success))
  assert.ok(!b.api().getBuff('lc:destiny:vuln', 'enemy'))
})

test('Why Does the Ocean Sing needs a successful wearer debuff before Enthrallment and speed', () => {
  const outcomes = new Set()
  for (let index = 0; index < 30; index++) {
    const b = fight(
      23047,
      [1106, 1013],
      { enemy: { effectRes: 0.25 }, stats: [{ effectHitRate: 0.4 }] },
      index,
    )
    assert.equal(checks(b.cast('basic'), 'Очарование').length, 0)
    const r = checks(b.cast('ult'), 'Очарование')
    assert.equal(r.length, 1)
    // 40% EHR from the S1 cone and 10% from Pela
    close(r[0].chance, 0.8 * 1.5 * 0.75)
    outcomes.add(r[0].success)
    b.cast('basic', 1)
    close(b.stats(1).bag.spdPct ?? 0, r[0].success ? 0.1 : 0)
  }
  assert.equal(outcomes.size, 2)
})

test('Fugue and Cipher skill debuffs can be resisted separately from the light cone', () => {
  const fugue = fight(23035, [1225, 1013], { policy: [{ buffTarget: 1 }], enemy: { effectRes: 1 } })
  fugue.cast('skill')
  assert.ok(fugue.api(1).getBuff('fugue:be'))
  const e = fugue.cast('basic', 1)
  assert.equal(checks(e, 'Фуга')[0].success, false)
  assert.equal(fugue.api().getBuff('fugue:def', 'enemy'), null)
  const cipher = fight(23043, [1406], { enemy: { count: 5, effectRes: 1 } })
  const s = cipher.cast('skill')
  assert.equal(checks(s, 'Цифер').length, 3)
  assert.equal(cipher.api().getBuff('cipher:weaken', 'enemy'), null)
  close(cipher.api().getBuff('cipher:atk').value, 0.3)
})

test('A resisted or off-target Trend cannot add Acheron energy, a Jiaoqiu field and Trend cannot double-credit one attack', () => {
  const incoming = { target: 'all', hpLoss: 0.05, energy: 0 }
  for (const effectRes of [0, 1]) {
    const b = fight(21016, [1104, 1308, 1218], {
      enemy: { spd: 200, incoming, effectRes },
      stats: [{}, {}, { effectHitRate: 2 }],
    })
    b.cast('ult', 2)
    const before = b.st.custom[1308].dreams
    advance(b.st, b.ctx)
    assert.equal(checks(b.enemyEntry(), 'Тренд')[0].success, !effectRes)
    close(b.st.custom[1308].dreams, before + Number(!effectRes))
  }
  const b = fight(21016, [1104, 1308])
  const entry = {}
  b.ctx.members[0].hooks.onEnemyAttack({ ...b.api(), entry, targets: [1] })
  assert.equal(checks(entry, 'Тренд').length, 0)
  assert.equal(b.st.enemy.dots.length, 0)
})

test('Random additional damage hits only an attacked target and does not multiply the damage', () => {
  const targets = new Set()
  for (let i = 0; i < 25; i++) {
    const b = fight(21029, [1406], { enemy: { count: 5 } }, i)
    const e = b.cast('skill')
    const rolls = checks(e, 'Мы ещё встретимся')
    assert.equal(rolls.length, 1)
    close(rolls[0].chance, 1 / 3)
    targets.add(rolls[0].kind.at(-1))
    assert.equal(e.hits.filter((h) => h.type === 'additional').length, 1)
  }
  assert.deepEqual([...targets].sort(), ['1', '2', '3'])
})

test('Fugue technique makes one check per target but advances even if every enemy resists', () => {
  const b = fight(23035, [1225], { enemy: { count: 3, effectRes: 1 }, options: { techniques: true } })
  const intro = logToArray(b.st.log).find((e) => checks(e, 'Фуга').length)
  assert.equal(checks(intro, 'Фуга').length, 3)
  close(b.st.units[0].nextAv, 60)
  assert.equal(b.api().getBuff('fugue:def', 'enemy'), null)
})

test('Seeded replay over real attack plans preserves all factors, including grouped crit stacks', () => {
  for (const [actor, cone] of [
    [1112, 21037],
    [1106, 21015],
    [1202, 21032],
    [1301, 21021],
    [1104, 21016],
    [1406, 23043],
  ]) {
    const profile = structuredClone(presets[0].profile)
    profile.team = [actor, 1308, 1013, 1003].map((id) => makeMember(String(id)))
    profile.team[0].lightcone = { id: String(cone), superimposition: 1 }
    profile.team[0].statOverrides = { critRate: 0.5, effectHitRate: 0 }
    Object.assign(profile.options, {
      beamWidth: 1,
      techniques: false,
      critMode: 'expected',
      ignoreConditions: false,
    })
    Object.assign(profile.enemy, {
      effectRes: 0.5,
      count: 3,
      incoming: { target: 'all', hpLoss: 0.1, energy: 5 },
    })
    profile.battle.cycles = 2
    const series = trials({ profile, seed, iterations: 4 })
    const replay = (index) => attempt({ profile, seed, index })
    for (const index of [series.minimum, series.maximum]) {
      const result = replay(index)
      inspectReport(result)
      assert.equal(result.total, series.totals[index])
      assert.deepEqual(result.timeline, replay(index).timeline)
    }
  }
})

test('An ally’s DEF reduction during the wearer’s attack cannot trigger their Ocean cone', () => {
  const b = fight(23047, [1106, 1225], { policy: [{}, { buffTarget: 0 }] })
  b.cast('skill', 1)
  const e = b.cast('basic')
  assert.ok(b.api().getBuff('fugue:def', 'enemy'))
  assert.equal(checks(e, 'Очарование').length, 0)
  assert.equal(b.api().getBuff('hys:cone', 'enemy'), null)
})

test("It's Showtime credits the ally who actually applied a debuff outside their turn", () => {
  for (const [owner, partner, slot] of [
    [1106, 1225, 1],
    [1225, 1106, 0],
  ]) {
    const b = fight(21041, [owner, partner], { policy: [{ buffTarget: 1 }, { buffTarget: 0 }] })
    b.cast('skill', slot)
    b.cast('basic', 1 - slot)
    assert.ok(b.api().getBuff('fugue:def', 'enemy'))
    close(b.api().getBuff('lc:trick')?.value ?? 0, slot === 0 ? 0.06 : 0)
  }
})

test('Resolution preserves the damage of earlier misses independently for both sides of a blast', () => {
  const base = fight(21015, [1308], { enemy: { count: 3, effectRes: 1 } })
  base.cast('skill')
  const plain = base.st.enemy.sides[0].damage
  assert.ok(plain > 0)
  const outcomes = new Set()
  for (let j = 0; j < 60; j++) {
    const b = fight(21015, [1308], { enemy: { count: 3, effectRes: 0.4 } }, j)
    const rolls = checks(b.cast('skill'), 'Жемчужины')
    for (let p = 1; p <= 2; p++) {
      const side = rolls.filter((c) => c.kind.endsWith(String(p + 1)))
      const first = side.findIndex((c) => c.success)
      outcomes.add(first)
      assert.equal(side.length, first < 0 ? 4 : first + 1)
      const before = first < 0 ? 1 : first * 0.1
      close(b.api().enemy(p).damage, plain * (before + ((1 - before) * 2) / 1.88))
    }
  }
  assert.deepEqual([...outcomes].sort(), [-1, 0, 1, 2, 3])
})

test('Long Road stacks on each broken enemy individually, including a first break on a side', () => {
  for (const holder of [1225, 1106]) {
    const b = fight(23035, [holder, 1013], {
      enemy: { count: 3, allowBreak: true, weak: ['Ice'], toughness: 60 },
    })
    b.st.enemy.sides[1].toughness = 10
    const stacks = () =>
      [0, 1, 2].map(
        (p) =>
          b
            .api()
            .enemy(p)
            .debuffs.find((e) => e.key === 'fugue:cone')?.stacks ?? 0,
      )
    const first = b.cast('skill', 1)
    assert.deepEqual(stacks(), [0, 0, 1])
    assert.ok(checks(first, 'Обугливание')[0].kind.endsWith('3'))
    b.cast('skill', 1)
    assert.deepEqual(stacks(), [1, 1, holder === 1225 ? 2 : 1])
  }
})

test('Cosmos needs two actually weak targets. A focus-only implant is insufficient', () => {
  for (const n of [1, 2]) {
    const b = fight(21040, [1003], { enemy: { count: 5 } })
    for (let p = 0; p < n; p++) b.api().addDebuff({ key: 'fire', stat: 'weak_Fire', value: 1 }, p)
    b.cast('ult')
    close(b.stats().critDmg, n === 1 ? 0.5 : 0.7)
  }
})

test('Thermae chooses actual nonconsecutive Welt targets and respects their effect RES modifiers', () => {
  const b = fight(21061, [1004], { enemy: { count: 5, effectRes: 1 } })
  for (let p = 1; p < 5; p++) b.api().addDebuff({ key: 'less', stat: 'effectResDown', value: 1 }, p)
  const e = b.cast('skill')
  const targets = new Set(e.hits.filter((h) => h.type === 'skill').map((h) => h.position ?? 0))
  assert.ok(targets.size > 1)
  const rolls = checks(e, 'Купальня')
  assert.equal(rolls.length, targets.size)
  for (let p = 0; p < 5; p++) {
    assert.equal(
      b
        .api()
        .enemy(p)
        .debuffs.some((b) => b.key === 'lc:thermae'),
      targets.has(p) && p !== 0,
    )
  }
})

test('Showtime grants a Trick for each successful Pela ult target, before damage, no stack for a resisted effect', () => {
  const outcomes = new Set()
  for (let i = 0; i < 90; i++) {
    const b = fight(21041, [1106], { enemy: { count: 3, effectRes: 0.5 } }, i)
    const e = b.cast('ult')
    const masks = checks(e, 'Пела · Универсальное')
    const landed = masks.filter((c) => c.success).length
    assert.equal(masks.length, 3)
    outcomes.add(landed)
    const trick = b.api().getBuff('lc:trick')
    assert.equal(trick?.stacks ?? 0, landed)
    if (landed) {
      assert.equal(trick.remaining, 1)
      const main = b.st.enemy.debuffs.length > 0
      close(e.hits[0].factors.bonus, 1 + landed * 0.06 + (main ? 0.2 : 0))
    }
  }
  assert.deepEqual([...outcomes].sort(), [0, 1, 2, 3])
})
test('Showtime respects grouped aura properties, refresh, expiry and the three stack limit', () => {
  const b = fight(21041, [1410], { gear: [{ eidolon: 4 }], enemy: { count: 1 } }, null)
  const trick = () => b.api().getBuff('lc:trick')
  // Initial HaloDebuff on one enemy, with ATK, DEF and E4 resistance modifiers.
  assert.equal(trick()?.stacks, 1)
  b.cast('skill')
  assert.equal(trick().stacks, 3)
  b.api().addDebuff({ key: 'test:slow', stat: 'slow', value: 0.1 }, 0)
  assert.equal(trick().stacks, 3)
  const pela = fight(21041, [1106], { rank: 5, enemy: { count: 2 }, policy: [{ mode: 'basicOnly' }] }, null)
  pela.cast('ult')
  const first = pela.api().getBuff('lc:trick')
  assert.equal(first.stacks, 2)
  close(first.value, 0.1)
  pela.cast('ult')
  assert.equal(pela.api().getBuff('lc:trick').stacks, 3)
  pela.act('A')
  assert.equal(pela.api().getBuff('lc:trick'), null)
})
test('A single Weightless modifier with three properties adds one Trick for Welt, independent of Imprisonment', () => {
  const b = fight(21041, [1004], { gear: [{ eidolon: 4 }], enemy: { controlRes: 1 } })
  b.cast('ult')
  assert.equal(b.api().getBuff('lc:trick').stacks, 1)
})
