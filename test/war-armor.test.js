import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, close } from '../test-support/battle.js'
import { hookApi, advance, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { foeSchema } from '../shared/schema.js'
import { enemyCopy } from '../shared/formation.js'
import { presets } from '../server/catalog.js'

const spd = 174.24
const period = 10000 / spd
const foe = {
  name: 'Авангард ярости',
  level: 95,
  weak: ['Thunder'],
  res: { Thunder: 0 },
  spd,
  elite: true,
  toughness: 480,
  maxHp: 4650782,
  protection: 'praetor',
}
const driver = (enemy = {}, extra = {}) => {
  const b = setup([1105], {
    enemy: { ...foe, ...enemy },
    stats: [{ atk: 2150, spd: 60 }],
    options: { details: true },
    ...extra,
  })
  const a = hookApi(b.st, b.ctx, 0)
  const cast = (hit = {}, bar = 0) =>
    a.cast(
      {
        ...a.skillOf('basic'),
        hits: [{ target: 'aoe', dmgType: 'basic', scaling: 'atk', element: 'Thunder', mult: 1, ...hit }],
        toughness: { aoe: bar },
        spCost: 0,
      },
      { code: 'A', noSP: true, noEnergy: true },
    )
  return { ...b, a, cast }
}

test('Initial delay changes only the opening clock, including on side positions and new enemies', () => {
  const rush = { ...foe, initialAVRatio: 0.25, protection: undefined }
  for (const i of [0, 1]) {
    const b = driver({ ...(i ? foe : rush), count: 2, sides: [i ? rush : foe] })
    close(b.a.enemy(i).nextAv, period / 4)
    close(b.a.enemy(1 - i).nextAv, period)
    advance(b.st, b.ctx)
    const starts = logToArray(b.st.log).filter((e) => e.action === 'enemy' && (e.position ?? 0) === i)
    assert.deepEqual(
      starts.map((e) => e.av),
      [14.35, 71.74, 129.13],
    )
    close(b.a.enemy(i).nextAv, period * 3.25)
  }
  const b = driver({ ...rush, maxHp: 1, protection: 'praetor', reinforcements: { goal: 2, energy: 5 } })
  b.st.av = 10
  b.cast()
  close(b.st.enemy.nextAv, 10 + period / 4)
  assert.equal(b.st.enemy.armor, 6)
})

test('The sixth attack is reduced, the seventh is not. Every independent enemy has its own layers', () => {
  const b = driver({ count: 2, extraVuln: 0.2 })
  for (let j = 1; j <= 6; j++) {
    const row = b.cast({ target: 'single', position: 1, count: 4 })
    close(row.damage, 4 * 900 * 0.9 * 1.2)
    assert.deepEqual(row.warArmor, [6, 6 - j])
  }
  close(b.a.enemy(0).nextAv, period)
  close(b.a.enemy(1).nextAv, period * 1.2)
  close(b.a.unit.energy, b.a.member.energyMax * 0.15)
  const c = cloneState(b.st)
  const event = b.cast()
  assert.deepEqual(event.warArmor, [5, 0])
  close(event.damage, (900 * 0.9 + 900) * 1.2)
  close(event.hits[0].factors.final, 0.95)
  close(b.a.enemy(1).nextAv, period * 1.2)
  close(b.a.unit.energy, b.a.member.energyMax * 0.15)
  assert.equal(c.enemy.armor, 6)
  advance(b.st, b.ctx)
  assert.equal(b.a.enemy(1).armor, 6)
})

test('An independent armor multiplier is used for normal, DoT, Break and Super Break hits, never for True DMG', () => {
  for (const reverse of [false, true]) {
    const b = driver({
      protection: reverse ? undefined : 'praetor',
      count: 2,
      sides: [{ ...foe, protection: reverse ? 'praetor' : undefined }],
      allowBreak: true,
      weak: ['Physical'],
      toughness: 30,
    })
    const aoe = { scaling: 'atk', dmgType: 'dot', mult: 1, element: 'Thunder', target: 'aoe' }
    close(b.a.deal(aoe), 900 * 1.9)
    assert.equal(b.a.enemy(+reverse).armor, 6)
    close(b.a.deal({ scaling: 'true', dmgType: 'true', mult: 0.25, ref: 2400, position: +reverse }), 600)
    close(b.cast({ target: 'single', position: 1 - +reverse }).damage, 900)
    assert.equal(b.a.enemy(+reverse).armor, 6)
  }
  const rolls = [false, true].map((warArmor) => {
    const b = driver({
      protection: warArmor ? 'praetor' : undefined,
      weak: ['Physical'],
      res: { Physical: 0 },
      toughness: 30,
      allowBreak: true,
    })
    b.a.addBuff({ key: 'sb', stat: 'superBreak', value: 1 })
    const e = b.cast({ element: 'Physical' }, 30)
    const e2 = b.cast({ element: 'Physical' }, 30)
    return [e.hits.find((h) => h.type === 'break')?.dmg, e2.hits.find((h) => h.type === 'superBreak')?.dmg]
  })
  for (let i = 0; i < 2; i++) close(rolls[1][i], rolls[0][i] * 0.9)
})

test('Control and frozen skipped turns cannot replenish War Armor. Recovery occurs at the end of a real turn', () => {
  for (const flag of ['skipFrozenTurn', 'skipControlledTurn']) {
    const b = driver({ spd: 80 })
    b.cast()
    b.st.shared[flag] = true
    advance(b.st, b.ctx)
    assert.equal(b.st.enemy.turns, 1)
    assert.equal(b.st.enemy.armor, 5)
    b.act()
    advance(b.st, b.ctx)
    assert.ok(b.st.enemy.turns >= 2)
    assert.equal(b.st.enemy.armor, 6)
  }
})

test('Local foe settings survive profile copy. The endpoint rejects invalid ratios and layer flags', () => {
  const custom = { ...enemyCopy(presets[0].profile.enemy), initialAVRatio: 0.25, protection: 'praetor' }
  assert.deepEqual(foeSchema.parse(custom), custom)
  assert.deepEqual(enemyCopy(custom), custom)
  for (const x of [-0.1, NaN, Infinity, 501, '1'])
    assert.equal(foeSchema.safeParse({ ...custom, initialAVRatio: x }).success, false)
  assert.equal(foeSchema.safeParse({ ...custom, protection: 'false' }).success, false)
})

test('The linked boss body uses seven instead of six armor stacks and a 10% delay', () => {
  const b = driver({ protection: 'titan' })
  for (let i = 0; i < 7; i++) {
    const row = b.cast()
    assert.deepEqual(row.warArmor, [6 - i])
    close(row.damage, 810)
  }
  close(b.st.enemy.nextAv, 1.1 * period)
  close(b.cast().damage, 900)
  advance(b.st, b.ctx)
  assert.equal(b.st.enemy.armor, 7)
})

test('Shell of Faded Rage applies 60% DR through the initial break, then additive vulnerability until recovery', () => {
  const b = driver({
    protection: 'shell',
    weak: ['Physical'],
    res: { Physical: 0 },
    toughness: 30,
    allowBreak: true,
    extraVuln: 0.2,
  })
  const hit = { element: 'Physical' }
  const initial = b.cast(hit, 30)
  close(initial.hits[0].dmg, 900 * 1.2 * 0.4)
  const breaking = ((3767.5533 * 2 * 0.75 * 100) / 215) * 0.9 * 1.2
  close(initial.hits.find((h) => h.type === 'break').dmg, breaking * 0.4)
  close(b.st.enemy.nextAv, 2 * period)
  close(b.cast(hit).damage, 1000 * 1.7)
  b.a.addBuff({ key: 'sb', stat: 'superBreak', value: 1 })
  const sb = b.cast(hit, 30)
  close(sb.hits.find((h) => h.type === 'superBreak').dmg, ((3767.5533 * 100) / 215) * 1.7)
  advance(b.st, b.ctx)
  close(b.cast(hit).damage, 900 * 1.2 * 0.4)
})
test('Static mitigation per enemy. Decaying Shadow only protects against direct attacks', () => {
  const b = driver({
    protection: 'shade',
    count: 3,
    sides: [
      { ...foe, protection: 'shell' },
      { ...foe, protection: 'embers' },
    ],
  })
  const first = b.cast()
  close(first.damage, 900 * (0.9 + 0.4 + 0.6))
  close(first.hits[0].factors.final, 1.9 / 3)
  const dot = { scaling: 'atk', dmgType: 'dot', mult: 1, element: 'Thunder', target: 'aoe' }
  close(b.a.deal(dot), 900 * (1 + 0.4 + 0.6))
  close(b.a.deal({ scaling: 'true', dmgType: 'true', mult: 1, ref: 1000, target: 'aoe' }), 1000)
  b.st.enemy.sides[0].broken = true
  close(b.cast().damage, 900 * (0.9 + 0.6) + 1500)
  close(b.a.deal(dot), 900 * (1 + 0.6) + 1500)
})

test('Burn immunity is target-local and does not block other debuffs, including Jiaoqiu’s Ashen Roast', () => {
  for (const id of [1210, 1003, 1009, 1109, 1218]) {
    const b = setup([id], {
      enemy: {
        count: 2,
        burnImmune: true,
        weak: ['Fire'],
        toughness: 1,
        allowBreak: true,
        sides: [{ ...foe, weak: ['Fire'], toughness: 1 }],
      },
      options: { ignoreConditions: false },
    })
    b.cast(id === 1009 ? 'basic' : 'skill')
    const main = b.st.enemy.dots.filter((d) => !d.position)
    assert.equal(main.length, Number(id === 1218), String(id))
    if (id === 1218) assert.equal(main[0].name, 'Жаркий пепел')
    if (id === 1210 || id === 1003)
      assert.ok(b.st.enemy.dots.some((d) => d.position === 1 && d.name === 'Горение'))
  }
})

test('A retaliation that defeats the last required neighbour ends combat before the main target regenerates armour', () => {
  const b = driver({
    count: 2,
    sides: [{ ...foe, maxHp: 1, spd: 1 }],
    reinforcements: { goal: 1, energy: 5 },
    incoming: { target: 'all', hpLoss: 0.05, energy: 10 },
  })
  b.cast({ target: 'single', position: 0 })
  assert.equal(b.st.enemy.armor, 5)
  b.ctx.members[0].hooks = {
    ...b.ctx.members[0].hooks,
    onEnemyAttack: () => b.cast({ target: 'single', position: 1 }),
  }
  advance(b.st, b.ctx)
  const end = logToArray(b.st.log)
  assert.equal(b.st.shared.defeats, 1)
  assert.equal(end.at(-1).action, 'defeat')
  assert.equal(b.st.enemy.armor, 5)
})

test('Shattering armor and the next attack consume enemy HP without changing party damage', () => {
  for (const [protection, maxHp, n, a, b] of [
    ['praetor', 4650782, 6, 697617.3, 139523.46],
    ['titan', 15502607, 7, 1550260.7, 155026.07],
  ]) {
    const f = driver({ protection, maxHp, count: 2 })
    for (let i = 0; i < n - 1; i++) f.cast({ target: 'single', count: 3 })
    close(f.st.enemy.selfLoss ?? 0, 0)
    const final = f.cast({ target: 'single', count: 3 })
    close(final.damage, 3 * 810)
    close(final.armorLoss[0].amount, a)
    close(f.st.enemy.selfLoss, a)
    const { st, ctx } = f
    const cloned = cloneState(st)
    const next = f.cast()
    close(next.armorLoss[0].amount, b)
    assert.equal(next.armorLoss[0].position, 0)
    close(st.enemy.selfLoss, a + b)
    close(st.enemy.sides[0].selfLoss ?? 0, 0)
    close(cloned.enemy.selfLoss, a)
    close(st.dmg, 810 * 3 * n + 810 + 900)
    advance(st, ctx)
    assert.equal(st.enemy.armor, n)
    assert.equal(f.cast().armorLoss, undefined)
  }
})
test('Armor costs can clear a finite target or a phase without a player kill or a second armor trigger', () => {
  const f = driver({ defeatAll: true, maxHp: 5500 })
  for (let j = 0; j < 6; j++) f.cast()
  const last = logToArray(f.st.log).at(-1)
  assert.equal(last.action, 'defeat')
  assert.equal(last.defeat.code, 'armor')
  assert.equal(last.charId, null)
  assert.equal(last.defeat.energy, 0)
  assert.equal(f.st.reachedAt, 0)
  assert.equal(f.st.field.retired[0].allSelfLoss, 640)
  close(f.st.dmg, 4860)
  close(f.a.unit.energy, 0.15 * f.a.member.energyMax)
  const p = driver({ protection: 'titan', nextPhase: 'legion', defeatAll: true, maxHp: 6000 })
  for (let j = 0; j < 7; j++) p.cast()
  assert.equal(p.st.enemy.phase, 2)
  close(p.st.enemy.selfLoss, 0)
  close(p.st.enemy.allSelfLoss, 330)
  assert.equal(p.st.enemy.armor, 7)
  assert.equal(p.st.shared.defeats ?? 0, 0)
})
test('A replacement never inherits the lost HP. An armor cost cannot re-kill an enemy', () => {
  const f = driver({ reinforcements: { energy: 10, goal: 2 }, maxHp: 5500 })
  for (let j = 0; j < 6; j++) f.cast()
  assert.equal(f.st.enemy.defeats, 1)
  close(f.st.enemy.selfLoss, 0)
  close(f.st.enemy.allSelfLoss, 640)
  f.cast({ mult: 10 })
  const victims = logToArray(f.st.log).filter((e) => e.defeat)
  assert.deepEqual(
    victims.map((e) => e.defeat.code),
    ['armor', 'A'],
  )
  close(f.st.enemy.allSelfLoss, 640)
  const g = driver({ maxHp: 4859, defeatAll: true })
  for (let j = 0; j < 6; j++) g.cast()
  const death = logToArray(g.st.log).filter((e) => e.defeat)
  assert.equal(death.length, 1)
  assert.equal(death[0].defeat.code, 'A')
  assert.equal(death[0].defeat.overkill, 1)
})
