import test from 'node:test'
import assert from 'node:assert/strict'
import { close, setup } from '../test-support/battle.js'
import { randomState } from '../vendor/engine2/random.js'
import { countDebuffs } from '../vendor/engine2/equipment.js'
import { cloneState, hookApi, initialState, startBattle } from '../vendor/engine2/sim.js'
import { apply } from '../vendor/engine2/overrides/_dot.js'

function battle(id = 23022, team = [1106, 1105], enemy = {}, gear = []) {
  const f = setup(team, {
    gear: [{ lightcone: { id: String(id), superimposition: 1 } }, ...gear],
    enemy: { count: 3, ...enemy },
    options: { details: true, ignoreConditions: false },
  })
  return { ...f, api: (i = 0, st = f.st) => hookApi(st, f.ctx, i) }
}
const hit = (api, position = 0, dmgType = 'basic', target = 'single') =>
  api.deal({ position, dmgType, element: 'Ice', scaling: 'atk', mult: 1, target }, 'test')
const ignore = (a) => a.stats().bag.defIgnore_dot ?? 0

test('Prophet uses the actual target on the first damaging hit, then retains those types on the wearer', () => {
  const { api, st, ctx } = battle()
  const owner = api()
  apply(api(1), 'Fire', 0, 1, 3)
  apply(api(1), 'Physical', 1, 1, 3)
  apply(api(1), 'Wind', 1, 1, 3)
  const before = cloneState(st)
  const base = ctx.members[0].panel._base.atk
  hit(owner, 1)
  close(owner.enemy(1).damage, (1000 + base * 0.1) * 0.45)
  st.enemy.dots = []
  close(ignore(owner), 0.072 * 2)
  before.enemy.dots = []
  close(ignore(api(0, before)), 0)
  close(owner.stats().atk, 1000 + base * 0.1)
})

test('Prophet ignores unrelated targets and allied attacks. One set of flags is shared by all targets', () => {
  const { api, st } = battle()
  for (const [element, pos] of [
    ['Thunder', 0],
    ['Wind', 1],
    ['Fire', 1],
    ['Fire', 2],
    ['Physical', 2],
  ])
    apply(api(1), element, pos, 1, 2)
  hit(api(1), 0)
  hit(api(), 2, 'dot')
  hit(api(), 1)
  st.enemy.dots = []
  close(ignore(api()), 3 * 0.072)
})

test('an AoE gives distinct stacks from each recipient once and future arrivals do not reset them', () => {
  const { api, st, cast } = battle(23022, [1106, 1105], {
    reinforcements: { goal: 10, energy: 10 },
    maxHp: 100,
  })
  for (const [i, el] of ['Fire', 'Physical', 'Thunder'].entries()) apply(api(1), el, i, 1, 1)
  cast('ult')
  assert.equal(st.enemy.dots.length, 0)
  close(ignore(api()), 0.072 * 3)
  apply(api(1), 'Fire', 2, 1, 2)
  apply(api(1), 'Wind', 2, 1, 2)
  hit(api(), 2)
  st.enemy.dots = []
  close(ignore(api()), 0.072 * 4)
})

test('an Arcana on just one secondary enemy counts as all four types exclusively when hitting that target', () => {
  const { api, st } = battle()
  st.custom[1307] = { arcana: [0, 0, 1] }
  hit(api(), 1)
  close(ignore(api()), 0)
  hit(api(), 2, 'dot')
  st.custom[1307].arcana[2] = 0
  close(ignore(api()), 0.288)
})

const mark = (a, p) => a.enemy(p).debuffs.find((b) => b.key === 'hys:cone')
const speed = (a) => a.stats().bag.spdPct ?? 0
function sampledOcean(team, rank = 0) {
  const side = (effectRes) => ({
    name: 'side',
    level: 80,
    spd: 30,
    weak: [],
    res: {},
    effectRes,
    toughness: 180,
  })
  const f = battle(23047, team, { count: 3, effectRes: 1, sides: [side(0), side(1)] })
  f.ctx.members[0].eidolon = rank
  Object.assign(f.st, initialState(f.ctx), { rng: randomState(97, 1) })
  startBattle(f.st, f.ctx)
  return f
}
test('Hysilens field rolls for each enemy independently, E4 is a property of the same debuff', () => {
  const { api, st, cast } = sampledOcean([1410, 1105], 4)
  const h = api()
  assert.ok(h.getBuff('hys:e4', 'enemy'))
  assert.equal(mark(h, 0), undefined)
  assert.equal(mark(h, 2), undefined)
  close(mark(h, 1).value, 0.1)
  assert.deepEqual(
    [0, 1, 2].map((i) => countDebuffs(st, i)),
    [1, 2, 1],
  )
  cast('basic', 1)
  close(speed(api(1)), 0)
  const e = cast('skill')
  assert.equal(e.checks.filter((c) => c.kind.includes('Очарование')).length, 3)
  close(mark(h, 1).value, 0.25)
  close(speed(h), 0.1)
  close(speed(api(1)), 0)
})

test('only an attack on an enthralled target grants the actor speed, including a non-owner area attack', () => {
  const { api, cast } = sampledOcean([1106, 1105, 1003])
  const h = api()
  const ult = cast('ult')
  assert.equal(ult.checks.filter((x) => x.kind.includes('Очарование')).length, 1)
  close(mark(h, 1).value, 0.1)
  assert.equal(mark(h, 0), undefined)
  cast('basic', 1)
  close(speed(api(1)), 0)
  cast('ult', 2)
  close(speed(api(2)), 0.1)
})

test('Ocean independently counts the wearer’s active debuffs up to six and refreshes without stacking the same key', () => {
  const { api } = battle(23047)
  const a = api()
  const add = (caster, key, i) => caster.addDebuff({ key, stat: 'defShred', value: 0.01, duration: 2 }, i)
  add(a, 'first', 1)
  close(mark(a, 1).value, 0.1)
  add(a, 'first', 1)
  close(mark(a, 1).value, 0.1)
  add(api(1), 'alien', 1)
  add(a, 'second', 1)
  close(mark(a, 1).value, 0.15)
  for (let i = 0; i < 7; i++) add(a, 'other' + i, 2)
  close(mark(a, 1).value, 0.15)
  close(mark(a, 2).value, 0.3)
  assert.equal(mark(a, 0), undefined)
  assert.equal(a.enemy(1).debuffs.filter((x) => x.key === 'hys:cone').length, 1)
})

test('Kafka can trigger Ocean by landing Shock on a side before detonating it', () => {
  const { api, cast } = sampledOcean([1005, 1105])
  const q = cast('ult')
  assert.equal(q.checks.filter((c) => c.kind.includes('Очарование')).length, 1)
  close(mark(api(), 1).value, 0.1)
  assert.equal(mark(api(), 0), undefined)
  const shock = q.hits.find((x) => x.type === 'dot')
  close(shock.factors.vulnerability ?? shock.factors.vuln, 1.1)
})

test('a fresh unit entering Hysilens Zone is individually checked and has neither its predecessor’s DoT nor spent time', () => {
  const { api, cast } = battle(23047, [1410, 1105], {
    count: 2,
    reinforcements: { goal: 5, energy: 10 },
    maxHp: 50,
  })
  const h = api()
  const original = mark(h, 1)
  assert.ok(original)
  original.remaining = 1
  cast('basic', 1)
  close(mark(h, 0).value, 0.1)
  assert.equal(mark(h, 0).remaining, 3)
  assert.equal(mark(h, 1).remaining, 1)
  assert.equal(h.enemy().dots.length, 0)
})

test('each side has its own Hysilens Zone limit even when its first action precedes the focus', () => {
  const { st, api } = battle(23047, [1410, 1105])
  const h = api()
  for (const position of [1, 2]) {
    const target = h.enemy(position)
    h.custom.triggers[position] = 8
    Object.assign(target, { turns: 1, inTurn: true })
    hit(api(1), position, 'dot')
    assert.equal(h.custom.triggers[position], 1)
    hit(api(1), position, 'dot')
    assert.equal(h.custom.triggers[position], 2)
  }
  assert.equal(st.enemy.turns, 0)
})

test('removing a status updates the current hit without refreshing or rerolling Ocean', () => {
  const { api } = battle(23047)
  const h = api()
  h.addDebuff({ key: 'short', stat: 'slow', value: 0.1, duration: 1 }, 1)
  const mark1 = mark(h, 1)
  mark1.remaining = 2
  h.removeBuff('short', 'enemy', 1)
  hit(api(1), 1, 'dot')
  close(h.enemy(1).damage, 450 * 1.05)
  assert.equal(mark(h, 1).remaining, 2)
})
test('two Ocean wearers do not duplicate the mark or pool debuffs, and only the last successful source grants speed', () => {
  const { api, cast } = battle(23047, [1106, 1005, 1105], {}, [
    { lightcone: { id: '23047', superimposition: 5 } },
  ])
  const debuff = (key) => ({ key, stat: 'slow', value: 0.1, duration: 2 })
  api().addDebuff(debuff('a'), 0)
  api().addDebuff(debuff('b'), 0)
  close(mark(api(), 0).value, 0.15)
  api(1).addDebuff(debuff('c'), 0)
  assert.equal(
    api()
      .enemy()
      .debuffs.filter((d) => d.key === 'hys:cone').length,
    1,
  )
  assert.equal(mark(api(), 0).src, 1)
  close(mark(api(), 0).value, 0.2)
  cast('basic', 2)
  close(speed(api(2)), 0.2)
})
