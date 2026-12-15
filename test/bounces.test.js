// https://www.prydwen.gg/star-rail/characters/trailblazer-harmony/
// https://hsr.keqingmains.com/asta/
// https://www.prydwen.gg/star-rail/characters/sampo/
import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, close } from '../test-support/battle.js'
import { advance, hookApi } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'

const elements = ['Fire', 'Imaginary', 'Wind', 'Ice', 'Thunder', 'Physical', 'Quantum']
function rolls(id, seed, opts = {}) {
  const battle = setup([id], {
    ...opts,
    enemy: { count: 5, weak: elements, spd: 105, toughness: 1000, allowBreak: true, ...opts.enemy },
  })
  const { st, ctx } = battle
  if (seed !== null) st.rng = randomState(seed, 0)
  return { ...battle, enemies: [st.enemy, ...st.enemy.sides], owner: hookApi(st, ctx, 0) }
}

test('Harmony Trailblazer rolls four bounces per seed. Damage, toughness, and log agree', () => {
  const histogram = Array(5).fill(0)
  for (let i = 0; i < 256; i++) {
    const { cast, enemies } = rolls(8005, i)
    const e = cast('skill')
    const positions = e.hits.map((h) => h.position)
    assert.equal(positions.length, 5)
    assert.equal(positions[0], 0)
    for (const p of positions.slice(1)) {
      assert.ok(Number.isInteger(p) && p >= 0 && p < 5)
      histogram[p]++
    }
    for (const [p, t] of enemies.entries()) {
      const n = positions.filter((v) => v === p).length
      close(t.damage, 225 * n)
      close(t.toughness, 1000 - 15 * n - (p === 0 ? 45 : 0))
    }
    close(e.damage, 1125)
    close(e.toughnessReduced, 120)
  }
  for (const count of histogram) assert.ok(Math.abs(count / 1024 - 0.2) < 0.05)
  const trace = (seed) =>
    rolls(8005, seed)
      .cast('skill')
      .hits.map((h) => h.position)
  assert.deepEqual(trace(43), trace(43))
  assert.notDeepEqual(trace(43), trace(2))
  const mean = rolls(8005, null)
  mean.cast('skill')
  assert.deepEqual(
    mean.enemies.map((e) => e.toughness),
    [928, 988, 988, 988, 988],
  )
})

test('Asta gets one charge per actual distinct target plus one if that enemy is Fire weak', () => {
  const stacks = new Set()
  for (let i = 0; i < 96; i++) {
    const { cast, owner } = rolls(1009, i, { enemy: { weak: [] } })
    owner.addDebuff({ key: 'test:fire', value: 1, stat: 'weak_Fire' }, 1)
    const hit = cast('skill')
    const positions = new Set(hit.hits.map((h) => h.position))
    const actual = Math.min(5, positions.size + Number(positions.has(1)))
    close(owner.getBuff('asta:charge').value, actual * owner.skillOf('talent').params[0])
    stacks.add(actual)
  }
  assert.ok(stacks.size >= 3)
})

test('Sampo rolls Wind Shear and reduces the bar of exactly the enemy that received each hit', () => {
  for (let i = 0; i < 16; i++) {
    const { cast, st, enemies } = rolls(1108, i, { stats: [{ effectHitRate: 1 }] })
    const e = cast('skill')
    const positions = e.hits.map((h) => h.position)
    assert.equal(positions.length, 5)
    assert.equal(positions[0], 0)
    for (const [p, t] of enemies.entries()) {
      const n = positions.filter((v) => v === p).length
      close(t.toughness, 1000 - 15 * n - (p === 0 ? 15 : 0))
      assert.equal(st.enemy.dots.find((d) => d.position === p)?.stacks ?? 0, n)
    }
  }
})

// https://hsr.keqingmains.com/misha/
test('Misha rolls Freeze and E2 before each hit on its own target, and skips only their turns', () => {
  let split = false
  for (let i = 0; i < 32; i++) {
    const { st, ctx, cast, enemies } = rolls(1312, i, {
      stats: [{ critRate: 1 }],
      gear: [{ eidolon: 2 }],
      options: { ignoreConditions: false, details: true, critMode: 'expected' },
    })
    const e = cast('ult')
    const frozen = new Set(),
      shred = new Set()
    const cc = e.checks.filter((c) => c.kind === 'misha:freeze')
    const def = e.checks.filter((c) => c.kind === 'misha:e2')
    for (const [j, h] of e.hits.entries()) {
      assert.ok(Number.isInteger(h.position))
      if (cc[j].success) frozen.add(h.position)
      if (def[j].success) shred.add(h.position)
      close(h.factors.critDmg, frozen.has(h.position) ? 0.8 : 0.5)
      close(h.factors.def, 1 / (2 - (shred.has(h.position) ? 0.16 : 0)))
    }
    if (frozen.size > 1 && frozen.size < 5) split = true
    advance(st, ctx)
    for (const [p, t] of enemies.entries()) close(t.nextAv, (frozen.has(p) ? 15000 : 20000) / 105)
  }
  assert.ok(split)
})

// https://www.prydwen.gg/star-rail/characters/lingsha/
test('Fuyuan picks an intact Fire-weak bar after the AoE, including weaknesses on a far target', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const { st, ctx, owner, cast, logs, enemies } = rolls(1222, seed, { enemy: { weak: [], spd: 25 } })
    cast('skill')
    for (const p of [1, 4]) owner.addDebuff({ key: 'test', stat: 'weak_Fire', value: 1, duration: 2 }, p)
    enemies[1].toughness = 30
    st.units[0].nextAv = 125
    advance(st, ctx)
    const fua = logs().find((e) => e.action === 'F')
    assert.ok(fua)
    assert.equal(fua.hits.filter((h) => h.type === 'fua').at(-1).position, 4)
    close(enemies[4].toughness, 940)
    close(enemies[1].toughness, 0)
  }
})

// https://www.prydwen.gg/star-rail/characters/jing-yuan/
test('Lightning-Lord bounces use actual neighbours, do not wrap around the formation and reduce only aimed bars', () => {
  const line = [3, 1, 0, 2, 4]
  const touched = new Set()
  for (let i = 0; i < 32; i++) {
    const { st, ctx, logs, enemies } = rolls(1204, i, { stats: [{ spd: 50 }], enemy: { spd: 25 } })
    advance(st, ctx)
    const f = logs().find((e) => e.action === 'F')
    const main = f.hits.filter((h) => h.target === 'random').map((h) => h.position)
    assert.equal(main.length, 3)
    const expected = Array(5).fill(0)
    for (const p of main) {
      assert.ok(line.includes(p))
      touched.add(p)
      for (const [j, t] of line.entries()) {
        const distance = Math.abs(line.indexOf(p) - j)
        expected[t] += 450 * 0.66 * (distance === 0 ? 1 : distance === 1 ? 0.25 : 0)
      }
    }
    for (const [p, t] of enemies.entries()) {
      close(t.damage, expected[p])
      close(t.toughness, 1000 - 15 * main.filter((v) => v === p).length)
    }
  }
  assert.equal(touched.size, 5)
})

test('Lightning-Lord mean splash weights each enemy by the number of neighbours', () => {
  const { st, ctx, enemies } = rolls(1204, null, { stats: [{ spd: 50 }], enemy: { spd: 25 } })
  advance(st, ctx)
  for (const [p, t] of enemies.entries()) {
    close(t.damage, ((3 * 450 * 0.66) / 5) * (1 + 0.25 * (p <= 2 ? 2 : 1)))
  }
})

test('Lightning-Lord E6 marks and Grand Duke stack on the actual hit sequence', () => {
  const { st, ctx, logs, owner } = rolls(1204, 44, {
    stats: [{ spd: 50 }],
    gear: [{ eidolon: 6, relics: { set4: '115' } }],
    enemy: { spd: 25 },
  })
  advance(st, ctx)
  const f = logs().find((e) => e.action === 'F')
  assert.equal(f.hits.filter((h) => h.target === 'random').length, 3)
  const marks = Array(5).fill(0)
  const base = ctx.members[0].panel._base.atk
  for (const [j, h] of f.hits.entries()) {
    assert.ok(Number.isInteger(h.position))
    close(h.factors.vulnerability, 1 + 0.12 * marks[h.position])
    close(
      h.factors.base,
      (1000 + 0.06 * base * Math.min(8, j + 1)) * 0.726 * (h.target === 'random' ? 1 : 0.5),
    )
    if (h.target === 'random') marks[h.position]++
  }
  close(owner.getBuff('jy:duke').value, 0.06 * Math.min(8, f.hits.length))
  assert.equal(owner.getBuff('jy:e6'), null)
})

test('mean Lightning-Lord splash keeps the same reference recipient with different DR and vulnerabilities', () => {
  const { st, ctx, enemies, owner, logs } = rolls(1204, null, { stats: [{ spd: 50 }], enemy: { spd: 25 } })
  st.enemy.broken = true
  st.enemy.toughness = 0
  owner.addDebuff({ key: 'target', stat: 'vuln', value: 0.1, scope: 'single' })
  advance(st, ctx)
  const attack = logs().find((e) => e.action === 'F')
  for (const { dmg, factors: f } of attack.hits)
    close(f.base * f.bonus * f.crit * f.def * f.res * f.vulnerability * f.toughness * f.rolls * f.final, dmg)
  for (const [p, t] of enemies.entries()) {
    const received = p === 0 ? 500 * 1.1 : 450
    close(t.damage, ((3 * received * 0.66) / 5) * (1 + 0.25 * (p <= 2 ? 2 : 1)))
  }
})

test('Asta mean agrees with all 81 bounce sequences even if only one side is Fire weak', () => {
  const { cast, owner } = rolls(1009, null, { enemy: { weak: [], count: 3 } })
  owner.addDebuff({ key: 'fire', value: 1, stat: 'weak_Fire' }, 1)
  cast('skill')
  let total = 0
  for (let n = 0; n < 81; n++) {
    const positions = new Set([0])
    for (let j = 0; j < 4; j++) positions.add(Math.floor(n / 3 ** j) % 3)
    total += positions.size + Number(positions.has(1))
  }
  close(owner.getBuff('asta:charge').value, (total / 81) * owner.skillOf('talent').params[0])
})

test('The Herta, Silver Wolf E2 and Fugue apply their debuffs only to the enemies hit by Welt', () => {
  for (let seed = 0; seed < 18; seed++) {
    const { st, ctx, cast } = setup([1004, 1401, 1006, 1225], {
      enemy: { count: 5 },
      stats: [{}, {}, { effectHitRate: 1 }, { effectHitRate: 1 }],
      gear: [{}, {}, { eidolon: 2 }],
      policy: [{}, {}, {}, { buffTarget: 0 }],
    })
    st.rng = randomState(seed, 0)
    cast('skill', 3)
    const before = st.custom[1401].interpretation.slice()
    const e = cast('skill')
    const recipients = new Set(e.hits.filter((h) => h.type === 'skill').map((h) => h.position))
    const api = hookApi(st, ctx, 1)
    for (let p = 0; p < 5; p++) {
      const target = api.enemy(p)
      assert.equal(st.custom[1401].interpretation[p], before[p] + Number(recipients.has(p)))
      assert.equal(
        target.debuffs.some((b) => b.key === 'fugue:def'),
        recipients.has(p),
      )
      assert.equal(
        target.debuffs.some((b) => b.key.startsWith('wolf:bug:')),
        recipients.has(p),
      )
    }
    close(st.units[1].energy, 3 * recipients.size)
  }
})

test('Aventurine bounces charge The Herta and only advance Numby when Proof of Debt is struck', () => {
  const observed = new Set()
  for (let seed = 0; seed < 32; seed++) {
    const { st, cast, logs } = setup([1304, 1112, 1401], { enemy: { count: 5 }, gear: [{}, { eidolon: 1 }] })
    st.rng = randomState(seed, 0)
    st.custom[1304].bet = 6
    const before = st.custom[1401].interpretation.slice()
    cast('ult')
    const fua = logs().find((e) => e.action === 'F')
    const targets = new Set(fua.hits.map((h) => h.position))
    const focus = targets.has(0)
    observed.add(focus)
    assert.equal(
      st.enemy.debuffs.some((b) => b.key === 'topaz:debtor'),
      focus,
    )
    close(st.timers.find((t) => t.id === 'topaz:numby').nextAv, focus ? 62.5 : 125)
    for (let p = 0; p < 5; p++)
      assert.equal(st.custom[1401].interpretation[p], before[p] + Number(p === 0) + Number(targets.has(p)))
  }
  assert.equal(observed.size, 2)
})

test('Finite targets redirect every subsequent ordinary bounce onto surviving enemies before formation changes', () => {
  for (const seed of [null, 3, 17, 22, 101, 227])
    for (const [id, slot, type] of [
      [8005, 'skill', 'skill'],
      [1009, 'skill', 'skill'],
      [1108, 'skill', 'skill'],
      [1004, 'skill', 'skill'],
      [1312, 'ult', 'ult'],
    ]) {
      const b = rolls(id, seed, { enemy: { count: 2, defeatAll: true, maxHp: 1, sides: [{ ...side(1e6) }] } })
      const e = b.cast(slot)
      const hits = e.hits.filter((h) => h.type === type)
      assert.ok(hits.length >= 3, String(id))
      assert.equal(hits[0].position ?? 0, 0)
      for (const h of hits.slice(1)) assert.equal(h.position, 1, String(id) + ' ' + seed)
      assert.equal(b.st.enemy.sides.length, 0)
      if (id === 8005) {
        close(b.st.enemy.toughness, 940)
        close(b.st.enemy.damage, 900)
        close(e.damage, 1125)
      }
    }
  function side(maxHp) {
    return {
      level: 80,
      weak: elements,
      spd: 105,
      toughness: 1000,
      res: Object.fromEntries(elements.map((k) => [k, 0])),
      elite: true,
      maxHp,
    }
  }
})
test('A mean bounce excludes all defeated slots, including earlier bounces of the same attack', () => {
  const enemy = {
    count: 3,
    maxHp: 1,
    defeatAll: true,
    sides: [100, 10000].map((maxHp) => ({
      level: 80,
      weak: elements,
      spd: 105,
      toughness: 1000,
      res: { Imaginary: 0 },
      elite: true,
      maxHp,
    })),
  }
  const b = rolls(8005, null, { enemy })
  const e = b.cast('skill')
  assert.deepEqual(e.hits[1].positions, [1, 2])
  assert.deepEqual(e.hits[1].portions, [0.5, 0.5])
  assert.deepEqual(
    e.hits.slice(2).map((h) => h.position),
    [2, 2, 2],
  )
  close(b.st.enemy.damage, 787.5)
  close(b.st.enemy.toughness, 947.5)
  assert.equal(b.st.shared.defeats, 2)
})

test('Lightning-Lord targets the remaining enemy after one lethal splash. There is no splash against a lone survivor', () => {
  for (const seed of [null, 0, 1, 28]) {
    const enemy = {
      count: 2,
      spd: 25,
      maxHp: 1,
      defeatAll: true,
      sides: [{ level: 80, maxHp: 8000, spd: 25, toughness: 1000, res: { Thunder: 0 }, weak: ['Thunder'] }],
    }
    const b = rolls(1204, seed, { enemy, stats: [{ spd: 50 }] })
    advance(b.st, b.ctx)
    const e = b.logs().find((e) => e.action === 'F')
    // Two enemies receive 1.25x on first impact. Only one can take each following hit.
    close(e.damage, 450 * 0.66 * 3.25)
    close(
      b.enemies[1].damage,
      450 *
        0.66 *
        (2 + (seed == null ? 0.625 : e.hits.find((h) => h.target === 'random').position === 1 ? 1 : 0.25)),
    )
    assert.equal(b.st.enemy.sides.length, 0)
    assert.equal(e.hits.at(-1).position, 1)
    close(
      b.enemies[1].toughness,
      1000 -
        15 * (2 + (seed == null ? 0.5 : e.hits.find((h) => h.target === 'random').position === 1 ? 1 : 0)),
    )
  }
})

test('With no lethal hit, finite Lightning-Lord has the same per-target damage, Duke and E6 as the persistent benchmark', () => {
  for (let n = 1; n <= 5; n++)
    for (const seed of [null, 0, 3, 37]) {
      function trace(finite) {
        const b = rolls(1204, seed, {
          stats: [{ spd: 50 }],
          gear: [{ eidolon: 6, relics: { set4: '115' } }],
          enemy: { count: n, spd: 25, maxHp: 1e6, defeatAll: finite },
        })
        advance(b.st, b.ctx)
        return [...b.enemies.map((e) => e.damage), b.owner.getBuff('jy:duke').value, b.st.units[0].energy]
      }
      const expected = trace(false)
      const actual = trace(true)
      for (const [i, value] of expected.entries()) close(actual[i], value)
    }
})

test('Wind Shear follows lazy bounces and the new target, including E2 on the fallen first target', () => {
  for (const seed of [null, 5, 16, 42])
    for (const eidolon of [0, 1, 2, 4]) {
      const b = rolls(1108, seed, {
        gear: [{ eidolon }],
        stats: [{ effectHitRate: 1 }],
        options: { ignoreConditions: false },
        enemy: {
          count: 2,
          maxHp: 1,
          defeatAll: true,
          sides: [{ level: 80, maxHp: 90000, spd: 100, weak: ['Wind'], res: { Wind: 0 }, toughness: 1000 }],
        },
      })
      const e = b.cast('skill')
      assert.equal(b.st.enemy.dots.length, 1)
      const dot = b.st.enemy.dots[0]
      assert.equal(dot.position, 0)
      assert.equal(dot.stacks, eidolon ? 5 : 4)
      assert.equal(b.st.enemy.toughness, eidolon ? 925 : 940)
      assert.equal(e.hits.filter((h) => h.type === 'skill' && h.position === 1).length, eidolon ? 5 : 4)
    }
})
