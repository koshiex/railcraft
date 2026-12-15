import assert from 'node:assert/strict'
import test from 'node:test'
import { report } from '../server/model.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { close, setup } from '../test-support/battle.js'
import {
  amplifyEntangle,
  applyMark,
  clearAquila,
  clearOronyx,
  markAim,
  resetMarks,
} from '../vendor/engine2/aquila.js'
import { cleanse, incapacitated } from '../vendor/engine2/enemy-effects.js'
import { randomState } from '../vendor/engine2/random.js'
import { advance, buildResult, hookApi, logToArray, specialResources } from '../vendor/engine2/sim.js'

const gryphon = 402301001
const pegasus = 402302001
const atk = 552.320784 // level 80, normal curve, 18 × 30.684488
const party = [1102, 1105, 1209, 1306]

function setupFlight(id = gryphon, ids = [1102], res = 0, cycles = 3, options = {}) {
  const f = setup(ids, {
    enemy: {
      name: 'Цель',
      toughness: 500,
      attackId: id,
      attacks: 'auto',
      level: 80,
      spd: 100,
      ...(options.duo && {
        count: 2,
        sides: [{ name: 'Пегас', attackId: pegasus, level: 80, spd: 110, weak: [], res: {}, toughness: 500 }],
      }),
    },
    options: { details: true, techniques: options.matrix },
    cycles,
    stats: ids.map((_, i) => ({
      def: 1000,
      hp: options.hp ?? 50000,
      spd: options.speed?.[i] ?? 10,
      effectRes: i && options.immune ? 1 : res,
      energyRegen: 0.2,
    })),
  })
  function api(i = 0) {
    return hookApi(f.st, f.ctx, i)
  }
  function mark(skill, i = 0, position = 0) {
    const a = api(i)
    return applyMark(a, { id: skill, position, strength: atk }, specialResources.has(a.member.charId))
  }
  function fight() {
    advance(f.st, f.ctx)
    return logToArray(f.st.log).filter((e) => e.enemyMove)
  }
  return { ...f, api, mark, fight }
}

// 402301005, 402302005 and 402301006, 402302006 in MonsterSkillConfig.
// https://honkai-star-rail.fandom.com/wiki/Noontide_Gryphon#Skills
test('the first mark is guaranteed, cannot be cleansed, and ordinary attacks never apply a second mark', () => {
  const f = setupFlight(gryphon, [1102], 1)
  assert.equal(f.mark(402301001), undefined)
  assert.equal(f.mark(402301003), undefined)
  assert.deepEqual(f.mark(402301002), { kind: 'aquila', source: 0, triggered: false })
  assert.equal(cleanse(f.api()), undefined)
  assert.equal(f.mark(402301001), undefined)
  assert.equal(f.api().custom.aquila, 0)
  assert.equal(f.mark(402301004).triggered, true)
  assert.equal(f.api().custom.aquila, undefined)
})

test('a full gauge overflows before Aquila drains 40 flat. A shield absorbs the additional Fire hit', () => {
  const f = setupFlight()
  const u = f.st.units[0]
  u.energy = f.ctx.members[0].energyMax
  u.buffs.push({ key: 'large', stat: 'shield', value: 20000, stacks: 1 })
  const events = f.fight()
  const opening = events.find((e) => e.enemyMove.id === 402301002).incoming[0]
  assert.equal(opening.mark.triggered, false)
  const blast = events.find((e) => e.enemyMove.id === 402301004).incoming[0]
  assert.equal(blast.regeneration.base, 20)
  assert.equal(blast.regeneration.generated, 24)
  assert.equal(blast.regeneration.overflow, 24)
  assert.equal(blast.regeneration.credited, 0)
  assert.equal(blast.mark.drained, 40)
  assert.equal(blast.energyAfter, f.ctx.members[0].energyMax - 40)
  assert.equal(u.custom.enemyEnergy.drained, 40)
  close(blast.mark.damage.raw, 1.5 * atk)
  close(blast.mark.damage.absorbed, 0.75 * atk)
  close(blast.mark.damage.taken, 0)
  close(blast.hpAfter, 1)
})

test('the drain floors at zero and does not consume a replacement resource', () => {
  for (const [hero, energy, drained] of [
    [1102, 17.5, 17.5],
    [1102, 0, 0],
    [1308, 5, 0],
    [1220, 6, 0],
  ]) {
    const f = setupFlight(gryphon, [hero])
    const a = f.api()
    a.unit.energy = energy
    // Direct calls here start at the same point as receiveHit, after the primary attack.
    a.unit.custom.enemyEnergy = { attacks: 1, base: 10, generated: 0, credited: 0, overflow: 0 }
    f.mark(402301004)
    const m = f.mark(402301002)
    assert.equal(m.drained, drained)
    assert.equal(a.unit.energy, energy - drained)
    assert.equal(a.unit.custom.enemyEnergy?.drained, drained || undefined)
    close(m.damage.raw, 1.5 * atk)
  }
})

test('the reverse sweep and the charged pair apply Oronyx. An Ultimate clears only the caster', () => {
  const f = setupFlight(pegasus, party)
  f.mark(402302002, 0)
  f.mark(402302004, 1)
  assert.equal(clearOronyx(f.st, f.ctx, 2), false)
  f.cast('ult', 0)
  assert.equal(f.api().custom.oronyx, undefined)
  assert.equal(f.api(1).custom.oronyx, 0)
  assert.equal(clearOronyx(f.st, f.ctx, 1), true)
  assert.equal(f.api(1).custom.oronyx, undefined)
})

test('Oronyx repeats for 150% ATK, with no energy loss. Delay is 40% of a full interval, capped at five stacks', () => {
  const f = setupFlight(pegasus)
  const a = f.api()
  const before = a.unit.nextAv
  a.unit.energy = 50
  f.mark(402302004)
  const m = f.mark(402302002)
  assert.equal(m.kind, 'oronyx')
  assert.equal(a.unit.energy, 50)
  close(m.damage.raw, atk * 1.5)
  close(m.damage.taken, atk * 0.75)
  assert.equal(m.effects[0].kind, 'entangle')
  assert.equal(m.effects[0].success, true)
  assert.ok(incapacitated(a.custom, a.unit))
  close(a.unit.nextAv - before, 4000 / a.unit.spdCur)
  close(a.custom.threats.entangle.raw, atk)
  assert.equal(a.custom.threats.entangle.stacks, 1)
  for (let i = 0; i < 8; i++) amplifyEntangle(a)
  assert.equal(a.custom.threats.entangle.stacks, 5)
  assert.equal(cleanse(a), 'entangle')
  assert.equal(incapacitated(a.custom, a.unit), false)
})

test('either mixed order replaces the single-element proc with 25% true damage, drain and a resistible delay', () => {
  for (const [first, second] of [
    [402301002, 402302004],
    [402302002, 402301004],
  ]) {
    const f = setupFlight(gryphon, [1102], 1)
    const a = f.api()
    a.unit.energy = 80
    a.unit.buffs.push({ stat: 'dmgReduction', key: 'guard', stacks: 1, value: 0.5 })
    f.mark(first)
    const m = f.mark(second)
    assert.equal(m.kind, 'mixed')
    assert.equal(m.drained, 40)
    assert.equal(a.unit.energy, 40)
    close(m.damage.raw, a.stats().hp / 4)
    close(m.damage.taken, a.stats().hp / 4)
    close(m.hpAfter, 0.75)
    assert.equal(m.effects[0].success, false)
    assert.equal(a.custom.aquila, undefined)
    assert.equal(a.custom.oronyx, undefined)
    assert.equal(incapacitated(a.custom, a.unit), false)
  }
})

test('aim prioritizes the corresponding marks, then fills remaining seats uniformly without replacement', () => {
  const f = setupFlight(gryphon, party)
  f.mark(402301002, 3)
  f.mark(402302002, 2)
  const others = new Set()
  for (let i = 0; i < 64; i++) {
    f.st.rng = randomState(382, i)
    assert.deepEqual(markAim(f.st, f.ctx, 0, 402301003), [3])
    const [first, second] = markAim(f.st, f.ctx, 0, 402302003)
    assert.equal(first, 2)
    assert.notEqual(second, 2)
    others.add(second)
  }
  assert.deepEqual(others, new Set([0, 1, 3]))
  f.st.shared.territory = 1
  assert.deepEqual(markAim(f.st, f.ctx, 0, 402302003), [1])
  assert.equal(markAim(f.st, f.ctx, 0, 101302002), undefined)
})

test('a defeat removes the killer’s Aquila first, then a random ally’s. Source identity survives a change in formation', () => {
  const f = setupFlight(gryphon, party)
  f.mark(402301002, 0)
  f.mark(402301002, 1)
  f.mark(402302002, 2)
  assert.equal(clearAquila(f.st, f.ctx, 1, 2), 1)
  assert.equal(f.api().custom.aquila, 0)
  assert.equal(f.api(1).custom.aquila, undefined)
  assert.equal(clearAquila(f.st, f.ctx, 3, 2), 0)
  assert.equal(f.api(2).custom.oronyx, 0)
  f.st.field = { slots: [4, 0] }
  clearAquila(f.st, f.ctx, undefined, 0)
  assert.equal(f.api(2).custom.oronyx, 0)
  clearAquila(f.st, f.ctx, undefined, 1)
  assert.equal(f.api(2).custom.oronyx, undefined)
  f.mark(402302004, 3)
  f.mark(402301004, 2)
  resetMarks(f.st)
  assert.equal(f.api(2).custom.aquila, undefined)
  assert.equal(f.api(3).custom.oronyx, undefined)
})

function checked(f) {
  const result = report(f.ctx.cfg, { ...buildResult(f.st, f.ctx), search: {} })
  inspectReport(result)
  return result
}

test('a mark preserves the separate Ica and Hyacine credits before draining their shared gauge', () => {
  const f = setupFlight(gryphon, [1409], 1, 3)
  if (!f.st.custom[1409].sprite) f.cast('skill')
  for (const t of f.st.timers) t.nextAv = 900
  f.st.units[0].energy = 0
  f.st.enemy.debuffs.push({ stat: 'taunt', src: 0 })
  f.fight()
  const r = checked(f)
  const [first, last] = r.timeline.filter((e) => e.incoming?.length === 2)
  const [hero, ica] = first.incoming
  assert.deepEqual([hero.energyBefore, hero.energyAfter, ica.energyBefore, ica.energyAfter], [6, 18, 18, 30])
  assert.equal(hero.energyAfterReactions, 30)
  assert.equal(hero.mark.shared, undefined)
  const [again, other] = last.incoming
  assert.deepEqual(
    [again.energyBefore, again.regeneration.credited, other.energyBefore, other.energyAfter],
    [36, 24, 60, 84],
  )
  assert.equal(again.mark.shared, 24)
  assert.equal(again.mark.drained, 40)
  assert.equal(again.energyAfter, 44)
  assert.equal(other.energyAfterReactions, 44)
  assert.equal(r.byMember[0].enemyEnergy.credited, 84)
  assert.equal(r.byMember[0].enemyEnergy.sprite, 36)
})

test('Gryphon direct and redirected damage balance separately. Matrix transfers never award the recipient energy', () => {
  const f = setupFlight(gryphon, [1102, 1208], 0, 3, { matrix: true })
  f.st.enemy.debuffs.push({ stat: 'taunt', src: 0 })
  f.fight()
  const r = checked(f)
  const blast = r.timeline.find((e) => e.enemyMove?.id === 402301004)
  const [seele, fu] = blast.incoming
  assert.equal(seele.mark.transfers.length, 1)
  const transfer = seele.mark.transfers[0]
  assert.equal(transfer.charId, '1208')
  close(transfer.damage.transferred, atk * 1.5 * 0.65)
  close(transfer.damage.taken, atk * 1.5 * 0.65 * 0.5 * 0.82)
  close(seele.mark.damage.taken, atk * 1.5 * 0.35 * 0.5 * 0.82)
  assert.equal(transfer.regeneration, undefined)
  assert.equal(seele.energyAfter, 8)
  assert.equal(fu.energyAfter, 0)
  const [first, second] = r.byMember.map((m) => m.enemyEnergy)
  assert.deepEqual([first.attacks, first.credited, first.drained], [4, 48, 40])
  assert.deepEqual([second.attacks, second.credited, second.drained], [2, 36, 36])
})

test('only the additional Fire packet crosses the HP threshold at 300 AV', () => {
  const f = setupFlight(gryphon, [1102], 0, 3, { hp: 3650 })
  f.fight()
  const r = checked(f)
  const blast = r.timeline.find((e) => e.enemyMove?.id === 402301004)
  const h = blast.incoming[0]
  close(h.mark.hpBefore * 3650, 3650 - (3 + 2.6 + 3 + 4) * atk * 0.5)
  assert.equal(h.damage.lethal, undefined)
  assert.equal(h.mark.damage.lethal, true)
  close(h.mark.damage.taken, 1.5 * atk * 0.5)
  assert.equal(r.byMember[0].received.firstLethal, 300)
  assert.equal(r.byMember[0].enemyEnergy.drained, 40)
})

test('a full mixed rotation consumes both pairs of marks, with two true packets and no extra regeneration', () => {
  const f = setupFlight(gryphon, [1102], 0, 3, { duo: true })
  f.fight()
  const r = checked(f)
  const marked = r.timeline.filter((e) => e.incoming?.[0].mark)
  assert.deepEqual(
    marked.map((e) => [e.av, e.enemyMove.id, e.incoming[0].mark.kind]),
    [
      [100, 402301002, 'aquila'],
      [181.82, 402302004, 'mixed'],
      [272.73, 402302002, 'oronyx'],
      [300, 402301004, 'mixed'],
    ],
  )
  assert.deepEqual(
    marked.map((e) => e.incoming[0].energyAfter),
    [24, 8, 32, 16],
  )
  for (const e of [marked[1], marked[3]]) {
    const m = e.incoming[0].mark
    close(m.damage.taken, 12500)
    close(m.effects[0].delay, 400)
    assert.equal(m.drained, 40)
  }
  const t = r.byMember[0].enemyEnergy
  assert.deepEqual([t.attacks, t.credited, t.drained], [8, 96, 80])
  assert.equal(f.api().custom.threats.entangle.stacks, 1)
  assert.equal(f.api().custom.oronyx, undefined)
  assert.equal(f.api().custom.aquila, undefined)
})

test('a later hit adds one stack. The delayed turn deals 2 × 100% ATK before acting, unless Natasha cleanses it first', () => {
  for (const clean of [false, true]) {
    const f = setupFlight(pegasus, clean ? [1102, 1105] : [1102], 0, 5, { speed: [31, 10], immune: true })
    f.st.enemy.debuffs.push({ stat: 'taunt', src: 0 })
    if (clean) {
      f.st.units[1].nextAv = 310
      advance(f.st, f.ctx)
      assert.equal(f.api().custom.threats.entangle.stacks, 1)
      assert.equal(f.ctx.members[1].allyTarget, 0)
      f.act('E')
      assert.equal(f.api().custom.threats.entangle, undefined)
    }
    f.act('E')
    f.fight()
    const r = checked(f)
    const action = r.timeline.find((e) => e.charId === '1102' && e.action === 'E')
    close(action.av, 14000 / 31)
    const tick = r.timeline.find((e) => e.affliction?.kind === 'entangle')
    if (clean) assert.equal(tick, undefined)
    else {
      assert.equal(tick.av, action.av)
      assert.ok(r.timeline.indexOf(tick) < r.timeline.indexOf(action))
      close(tick.affliction.amount, 2 * atk * 0.5)
      assert.equal(tick.affliction.stacks, 2)
      assert.equal(tick.affliction.incoming[0].regeneration, undefined)
    }
  }
})
