import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, close } from '../test-support/battle.js'
import { advance, actionCandidates, hookApi, buildResult, logToArray } from '../vendor/engine2/sim.js'
import { randomState } from '../vendor/engine2/random.js'
import { gainJoke, gainGR, runMoment } from '../vendor/engine2/overrides/_elation.js'
import { run } from '../server/model.js'
import { presets, makeMember } from '../server/catalog.js'
import { inspectReport } from '../tools/inspect-report.mjs'

const owner = (b, i = 0) => hookApi(b.st, b.ctx, i)
const play = (b) => actionCandidates(b.st, b.ctx, 0)[0].run(owner(b))
function wolf({ banger = 20, count = 3, allies = [], enemy = {}, index } = {}) {
  const b = setup([1506, ...allies], {
    stats: [{ elation: 0, critDmg: 0 }],
    enemy: { count, ...enemy },
    options: { details: true },
  })
  if (index != null) b.st.rng = randomState(42, index)
  gainJoke(owner(b), 60)
  if (banger) gainGR(owner(b), 0, banger)
  b.cast('ult')
  return b
}
const parts = (hits, n) =>
  Array.from({ length: n }, (_, p) =>
    hits.reduce(
      (d, h) =>
        d +
        (h.positions ? (h.portions[h.positions.indexOf(p)] ?? 0) : Number((h.position ?? 0) === p)) * h.dmg,
      0,
    ),
  )

test('Wolf divides the Enhanced Basic finisher evenly even without Certified Banger', () => {
  const b = wolf({ banger: 0 })
  play(b)
  const hits = b
    .logs()
    .at(-1)
    .hits.filter((h) => h.type === 'basic')
  const final = parts(hits.slice(-1), 3)
  for (const n of final) close(n, (1000 * 1.15 * 0.5 * 0.9) / 3)
  for (const n of parts(hits, 3)) close(n, (1000 * 3.4 * 1.15 * 0.5 * 0.9) / 3)
})
test('Wolf deals the distributed 610% plus a Talent hit on every recipient and a single Sword', () => {
  for (const count of [1, 2, 3, 5]) {
    const b = wolf({ count })
    play(b)
    const { hits } = b.logs().at(-1)
    const boxes = hits.filter((h) => h.note === 'Ящик с припасами')
    const base = 7535.107 * 0.45 * (1 + (5 * 20) / (20 + 240))
    assert.equal(boxes.length, 3)
    for (const n of parts(boxes, count)) close(n, (3 * base * 0.9 * 1.15) / count)
    for (const n of parts(
      hits.filter((h) => h.type === 'elation'),
      count,
    ))
      close(n, base * ((6.1 * 1.15) / count + 0.4))
    close(hits.find((h) => h.type === 'true').dmg, 0.2 * 0.9 * 1.15 * base)
  }
})
test('Sword chooses the survivor with most HP, Technique distributes a single box over all enemies', () => {
  const b = wolf({ count: 3, enemy: { maxHp: 100000 }, allies: [8010] })
  b.cast('basic', 1)
  play(b)
  assert.equal(
    b
      .logs()
      .at(-1)
      .hits.find((h) => h.type === 'true').position,
    1,
  )
  const t = setup([1506], { enemy: { count: 3 }, options: { techniques: true } })
  const { hits, damage } = t.logs()[0]
  for (const n of parts(hits, 3)) close(n, damage / 3)
})
test('After eight hits kill the first target Wolf continues her 100 bounces on fresh enemies at the same AV', () => {
  const b = wolf({ count: 1, enemy: { maxHp: 1000, reinforcements: { energy: 5, goal: 10 } } })
  const a = owner(b)
  a.addBuff({ key: 'test-duration', stat: 'effectHitRate', value: 0.1, duration: 3 })
  const before = a.custom.batches[0].end
  b.act()
  assert.equal(a.shared.defeats, 1)
  assert.equal(a.custom.left, 3)
  assert.equal(a.custom.boxes, 0)
  assert.equal(b.logs().find((e) => e.action === 'A+').hits.length, 8)
  assert.equal(a.custom.batches[0].end, before + 1)
  advance(b.st, b.ctx)
  assert.equal(a.shared.defeats, 10)
  assert.equal(b.st.av, 0)
  assert.equal(b.st.done, true)
  assert.equal(a.unit.turns, 1)
  assert.equal(a.getBuff('test-duration').remaining, 3)
  assert.equal(a.custom.batches[0].end, before + 1)
  assert.equal(logToArray(b.st.log).at(-1).action, 'defeat')
})
test('One complete volley spans 100 bounces, three boxes and one final hit when wipes recur', () => {
  const b = wolf({ count: 1, enemy: { maxHp: 1, reinforcements: { energy: 5, goal: 104 } } })
  const a = owner(b)
  b.act()
  advance(b.st, b.ctx)
  assert.equal(a.shared.defeats, 104)
  assert.equal(a.custom.boxes, 3)
  assert.equal(a.custom.left, 2)
  assert.equal(b.st.av, 0)
  assert.equal(a.unit.turns, 1)
})
test('Seeded SP proc checks decay only on success and replay the same outcomes', () => {
  let second = 0,
    single = 0
  const trial = (index) => {
    const b = wolf({ index, allies: [8010], count: 1 })
    const boxes = () => owner(b).custom.boxes
    const spend = () => b.cast('skill', 1).checks.find((c) => c.kind === 'sw999:box')
    assert.deepEqual(spend(), { kind: 'sw999:box', chance: 1, success: true })
    const a = spend()
    close(a.chance, 0.2)
    const n = boxes()
    const c = spend()
    close(c.chance, a.success ? 0.04 : 0.2)
    spend()
    return [n, boxes()]
  }
  for (let i = 0; i < 512; i++) {
    const result = trial(i)
    if (i < 16) assert.deepEqual(result, trial(i))
    if (result[0] === 2) second++
    if (result[1] === 1) single++
  }
  assert.ok(Math.abs(second / 512 - 0.2) < 0.065)
  assert.ok(Math.abs(single / 512 - 0.8 ** 3) < 0.07)
})
test('Aha log honours a completed objective during an earlier opening technique', () => {
  const p = structuredClone(presets[5].profile)
  p.team = [1511, 8003, 1504, 1501].map((id) => makeMember(String(id)))
  p.enemy = { ...p.enemy, count: 5, maxHp: 500, reinforcements: { energy: 10, goal: 3 } }
  p.options.techniques = true
  const r = run(p)
  assert.equal(r.timeline.at(-1).action, 'defeat')
  inspectReport(r)
})
test('Aha Instants retain the Punchline value including zero, Wolf reports her live resource ceiling', () => {
  const p = structuredClone(presets[5].profile)
  const r = run(p)
  assert.deepEqual(
    r.timeline.filter((t) => t.action === 'AHA').map((t) => typeof t.punchline),
    r.timeline.filter((t) => t.action === 'AHA').map(() => 'number'),
  )
  for (const [tier, max] of [
    [0, 300],
    [1, 360],
    [2, 999],
  ]) {
    const b = wolf({ allies: [1511] })
    const a = owner(b)
    a.shared.faces = tier
    gainJoke(a, 1000)
    const { resource } = buildResult(b.st, b.ctx).byMember[0]
    assert.equal(resource.cost, 60)
    assert.equal(resource.max, max)
    assert.equal(a.unit.energy, max)
  }
})

test('A new ready ultimate cannot interrupt a Wolf continuation at the same AV', () => {
  const b = wolf({ count: 1, allies: [1106], enemy: { maxHp: 1000, reinforcements: { energy: 5, goal: 4 } } })
  b.act()
  const friend = owner(b, 1)
  friend.member.policy.ultMode = 'asap'
  friend.setEnergy(friend.member.energyMax)
  assert.ok(friend.ultReady())
  advance(b.st, b.ctx)
  assert.equal(b.logs().filter((e) => e.charId === '1106').length, 0)
  assert.deepEqual(
    b
      .logs()
      .filter((e) => e.volley)
      .map((e) => [e.volley.first, e.volley.last]),
    [
      [1, 8],
      [9, 16],
      [17, 24],
      [25, 25],
    ],
  )
})
test('Zero Punchline stays visible in an uncharged Aha Instant', () => {
  const p = structuredClone(presets[5].profile)
  p.team = [makeMember('1506')]
  p.team[0].policy = { ...p.team[0].policy, mode: 'basicOnly', ultMode: 'off' }
  p.options.techniques = false
  const r = run(p)
  assert.equal(r.timeline.find((e) => e.action === 'AHA').punchline, 0)
})

test('Great Boon always follows the real recipient, including a single off-centre attack', () => {
  for (const position of [0, 2, 4])
    for (const sample of [false, true]) {
      const b = setup([1502, 8010], { enemy: { count: 5 }, options: { details: true } })
      if (sample) b.st.rng = randomState(99, position)
      gainGR(owner(b), 0, 20)
      const a = owner(b, 1)
      const basic = a.skillOf('basic')
      const event = a.cast({ ...basic, hits: basic.hits.map((h) => ({ ...h, position })) })
      const hits = event.hits.filter((h) => h.note.includes('Яо Гуан'))
      const damage = parts(hits, 5)
      assert.ok(damage[position] > 0)
      close(
        damage[position],
        hits.reduce((d, h) => d + h.dmg, 0),
      )
    }
})
test('Engagement Farming and Great Boon stay inside a Blast, each extra hit rolls independently', () => {
  const seen = new Set()
  for (let i = -1; i < 32; i++) {
    const b = setup([1501, 1502], { enemy: { count: 5 }, sp: 3, options: { details: true } })
    if (i >= 0) b.st.rng = randomState(41, i)
    gainGR(owner(b), 0, 20)
    gainGR(owner(b), 1, 20)
    play(b)
    const e = b.logs().find((t) => t.action === 'A+')
    const dmg = parts(e.hits, 5)
    assert.deepEqual(dmg.slice(3), [0, 0])
    const bonus = e.hits.filter(
      (h) => h.type === 'elation' && h.target.startsWith('random') && !h.note.includes('Яо Гуан'),
    )
    if (i < 0) {
      const shares = parts(bonus, 5)
      assert.ok(shares[0] > 0)
      close(shares[0], shares[1])
      close(shares[0], shares[2])
    } else {
      assert.equal(bonus.length, owner(b).custom.traps)
      for (const h of bonus) seen.add(h.position ?? 0)
    }
  }
  assert.deepEqual([...seen].sort(), [0, 1, 2])
})
test('Evanescia deals Physical and Elation bounces at matching positions, six draws on three enemies', () => {
  const seen = new Set()
  for (let i = 0; i < 32; i++) {
    const b = setup([1505], {
      enemy: { count: 3, toughness: 900, weak: ['Physical'], allowBreak: true },
      options: { details: true },
    })
    b.st.rng = randomState(42, i)
    gainGR(owner(b), 0, 20)
    const event = b.cast('ult')
    const bounces = (type) =>
      event.hits.filter((h) => h.type === type && h.target.startsWith('random')).map((h) => h.position ?? 0)
    assert.equal(bounces('ult').length, 6)
    assert.deepEqual(bounces('ult'), bounces('elation'))
    const bars = event.targetBars
    seen.add(bars.join())
    for (let p = 0; p < 3; p++) close(bars[p], 280 - 5 * bounces('ult').filter((j) => j === p).length)
  }
  assert.ok(seen.size >= 8)
})
test('Sampled Aha attacks pair each bounce with its own Toughness hit', () => {
  for (const [id, element, n, area, per] of [
    [1501, 'Fire', 20, 20, 5],
    [1502, 'Physical', 5, 60, 15],
    [1506, 'Imaginary', 6, 0, 30],
    [8009, 'Thunder', 8, 60, 0],
    [1513, 'Quantum', 10, 30, 10],
  ]) {
    const seen = new Set()
    for (let i = 0; i < 24; i++) {
      const b = setup([id], {
        enemy: { count: 3, toughness: 900, allowBreak: true, weak: [element] },
        options: { details: true },
      })
      const a = owner(b)
      b.st.rng = randomState(103, i)
      if (id === 1506) {
        gainJoke(a, 60)
        b.cast('ult')
      }
      runMoment(a, 20)
      const e = b.logs().find((t) => t.action === 'X')
      const hits = e.hits.filter((h) => h.target.startsWith('random'))
      assert.equal(hits.length, n, String(id))
      const counts = Array.from({ length: 3 }, (_, p) => hits.filter((h) => (h.position ?? 0) === p).length)
      seen.add(counts.join())
      counts.forEach((count, p) => close(e.targetBars[p], (900 - area - count * per) / 3))
    }
    assert.ok(seen.size >= 4, String(id))
  }
})
test('Pearl enhances every distinct enemy touched by six Wolf bounces once', () => {
  for (let i = 0; i < 32; i++) {
    const b = wolf({ count: 5, index: i, allies: [1503] })
    runMoment(owner(b), 20)
    const e = b.logs().find((t) => t.action === 'X' && t.charId === '1506')
    const hit = [
      ...new Set(
        e.hits
          .filter((h) => h.type === 'elation' && h.target.startsWith('random'))
          .map((h) => h.position ?? 0),
      ),
    ]
    const bonus = parts(
      e.hits.filter((h) => h.note === 'Навык Радости Жемчуг'),
      5,
    )
    assert.deepEqual(
      bonus.flatMap((d, p) => (d > 0 ? [p] : [])),
      hit.sort(),
    )
    for (const p of hit) close(bonus[p], bonus[hit[0]])
  }
})
test('Sparxie samples her gift pool without replacement and uses the winning SP during the same turn', () => {
  const seen = new Set()
  for (let i = 0; i < 80; i++) {
    const b = setup([1501], { sp: 4, options: { details: true } })
    b.st.rng = randomState(42, i)
    play(b)
    const gift = b
      .logs()
      .find((e) => e.action === 'E')
      .checks.filter((q) => q.kind === 'sparxie:gift')
    let prizes = 3,
      left = 28,
      sp = 4
    for (const g of gift) {
      assert.ok(sp > 0)
      close(g.chance, prizes / left)
      left--
      sp = Math.min(5, sp - 1 + (g.success ? 2 : 0))
      if (g.success) prizes--
    }
    assert.ok(prizes >= 0)
    assert.equal(sp, 0)
    assert.equal(b.logs().find((e) => e.action === 'E').sp, 0)
    assert.equal(b.st.sp, 1)
    assert.equal(owner(b).shared.joke, gift.length + 3 - prizes)
    seen.add(gift.length)
  }
  assert.ok(seen.has(4) && seen.has(6) && seen.size >= 3)
})
