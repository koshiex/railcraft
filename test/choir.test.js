import assert from 'node:assert/strict'
import test from 'node:test'
import { setup, close, base } from '../test-support/battle.js'
import { advance, buildResult, castSkill, cloneState, logToArray } from '../vendor/engine2/sim.js'
import { addChoirLayer } from '../vendor/engine2/choir.js'
import { combatView } from '../vendor/engine2/elimination.js'
import { report, run } from '../server/model.js'
import { catalog, presets } from '../server/catalog.js'
import { validateProfile } from '../shared/schema.js'
import { inspectReport } from '../tools/inspect-report.mjs'
import { attempt } from '../server/trials.js'
// https://news.17173.com/z/xqtd/content/05172024/221532674.shtml
// 302501014 and Monster_W3_Sunday_00 OnEnterBattle, Skill05.
function concert(changes = {}, ids = [1105]) {
  const f = setup(ids, {
    cycles: 8,
    stats: ids.map(() => ({ spd: 10, hp: 500000, def: 1000, effectRes: 0, energyRegen: 0.2 })),
    enemy: {
      mode: 'normal',
      name: 'Хор',
      attackId: 3025010,
      attacks: 'auto',
      level: 80,
      spd: 100,
      weak: ['Thunder', 'Imaginary', 'Fire'],
      maxHp: 1e7,
      toughness: 180,
      bars: 3,
      allowBreak: true,
      defeatAll: true,
      ...changes,
    },
    options: { details: true },
  })
  function until(t, st = f.st) {
    st.pending = null
    st.done = false
    advance(st, { ...f.ctx, totalAV: t })
    return logToArray(st.log)
  }
  function hit(p, mult = 1, gauge = 0) {
    const aoe = p == null
    const h = {
      dmgType: 'basic',
      element: 'Thunder',
      scaling: 'atk',
      mult,
      target: aoe ? 'aoe' : 'single',
      ...(!aoe && { position: p }),
    }
    const skill = {
      ...f.ctx.members[0].skills.basic,
      element: 'Thunder',
      hits: [h],
      toughness: aoe ? { aoe: gauge } : { main: gauge, focus: p },
    }
    return castSkill(f.st, f.ctx, 0, skill, 'A', { noEnergy: true, noSP: true })
  }
  function read() {
    const r = report(f.ctx.cfg, { ...buildResult(f.st, f.ctx), search: {} })
    inspectReport(r)
    return r
  }
  return { ...f, until, hit, read, view: () => combatView(f.st, f.ctx) }
}
test('four echoes with separate opening times attack and fill energy. The 5-hit performance gives none', () => {
  const f = concert({ spd: 150 })
  const actions = f.until(137)
  assert.deepEqual(
    actions[0].arrivals.map((a) => a.position),
    [1, 2, 3, 4],
  )
  const echoes = actions.filter((a) => a.enemyMove?.id === 302201001)
  assert.equal(echoes.length, 4)
  for (const [i, e] of echoes.entries()) {
    close(e.av, (10000 / (144 * 1.2)) * (1.5 + 0.25 * i))
    const h = e.incoming[0]
    close(h.regeneration.credited, 12)
    close(h.damage.raw, 3 * 552.320784)
    close(h.effects[0].delay, 50)
  }
  const joint = actions.find((a) => a.enemyMove?.id === 302501006)
  assert.equal(joint.enemyMove.singers, 4)
  assert.equal(joint.enemyMove.hits, 5)
  assert.equal(joint.incoming[0].regeneration.base, 0)
  close(joint.incoming[0].damage.raw, 9.6 * 600.34863557)
  f.read()
})
test('an interrupted echo weakens Volteggiando. Four disabled voices cancel it', () => {
  for (const muted of [1, 3, 4]) {
    const f = concert()
    f.until(185)
    for (const en of f.st.enemy.sides.slice(0, muted)) {
      en.toughness = 0
      en.broken = true
      en.nextAv = 390
    }
    const log = f.until(201)
    const joint = log.find((a) => [302501006, 302501007].includes(a.enemyMove?.id))
    assert.equal(joint.enemyMove.singers, 4 - muted)
    if (muted === 4) {
      assert.equal(joint.enemyMove.id, 302501007)
      assert.equal(joint.incoming, undefined)
    } else {
      close(joint.incoming[0].damage.raw, (4 - muted) * 2.4 * 600.34863557)
      assert.equal(joint.enemyMove.hits, 5 - muted)
      assert.ok(f.st.enemy.sides.every((e) => !e.broken && e.nextAv > 200))
    }
  }
})
test('attacking an echo removes the boss HP, while retaining its own target label and no kill energy', () => {
  const f = concert({ maxHp: 3000 })
  assert.equal(f.view().enemyCount, 5)
  const e = f.hit(1)
  close(e.damage, base)
  const r = f.read()
  assert.deepEqual(
    r.byTarget.map((t) => t.hpLeft),
    [2550, 2550, 2550, 2550, 2550],
  )
  assert.deepEqual(
    r.byTarget.map((t) => t.effective),
    [0, 450, 0, 0, 0],
  )
  assert.equal(r.reinforcements.removedHP, 450)
  assert.equal(r.reinforcements.minionDamage, 0)
  assert.equal(r.reinforcements.minionKills, 0)
  assert.equal(r.byTarget[1].sharedWith, 0)
  assert.equal(f.st.units[0].energy, 0)
  f.hit(null, 2)
  const done = f.read()
  assert.equal(done.reinforcements.effective, 3000)
  assert.equal(done.reinforcements.overkill, 1950)
  assert.equal(done.reinforcements.removedHP, 3000)
  for (const [i, t] of done.byTarget.entries()) {
    assert.equal(t.hpLeft, 0)
    assert.equal(t.defeats, i === 0 ? 1 : 0)
    close(t.effective, i === 1 ? 960 : 510)
  }
  assert.equal(done.timeline.filter((e) => e.action === 'defeat').length, 1)
  assert.equal(done.reachedAt, 0)
})
test('the third turn can put a hero to sleep with a 200% base chance for two turns', () => {
  const f = concert()
  const e = f.until(301).find((e) => e.enemyMove?.id === 302501003)
  const status = e.enemyMove.afflicted[0].effects[0]
  assert.equal(status.kind, 'sleep')
  assert.equal(status.turns, 2)
  assert.equal(status.success, true)
  close(f.st.custom['1105'].threats.sleep.heal, 0.05)
  assert.ok(f.until(305).some((e) => e.incoming?.[0].woke && e.av > 301))
})
test('echo HP and gauges are isolated between branches', () => {
  const f = concert()
  const original = cloneState(f.st)
  f.hit(3, 2)
  assert.equal(original.enemy.sides.length, 4)
  assert.equal(original.enemy.sides[2].damage, 0)
  assert.equal(original.enemy.poolDamage, 0)
  assert.equal(f.st.enemy.poolDamage, 900)
})
test('a fixed dummy never creates four invisible attackers', () => {
  const f = concert({ defeatAll: false })
  assert.equal(f.view().enemyCount, 1)
  const log = f.until(205)
  assert.ok(!log.some((e) => e.arrivals || e.enemyMove?.id === 302201001))
  assert.equal(log.find((e) => e.enemyMove?.id === 302501006).enemyMove.scale, 9.6)
})

// Community screenshot at https://news.17173.com/z/xqtd/content/05172024/221532674.shtml
test('published collective shield per layer at six difficulties, precision to one decimal', () => {
  for (const [level, expected] of [
    [82, 2497.4],
    [75, 2148.1],
    [66, 1725.2],
    [56, 1289.5],
    [46, 880.8],
    [35, 550.8],
  ]) {
    const st = { shared: {} }
    addChoirLayer(st, { attackId: 3025010, level })
    close(st.shared.collectiveShield, expected)
  }
})
// 17 layers accumulated across multiple recoveries, displayed as 42456 at Lv.82.
test('the visible collective shield value at level 82 matches the published 17-layer panel', () => {
  const f = concert({ level: 82, toughness: 30, weak: ['Physical'], defeatAll: false })
  for (let n = 0; n < 17; n++) {
    if (f.st.enemy.broken) {
      f.st.enemy.broken = false
      f.st.enemy.toughness = 90
    }
    const e = f.cast('basic')
    assert.equal(e.choirShield.layers, 1)
    close(e.choirShield.before, n * 2497.45028328)
    close(e.choirShield.added, 2497.45028328)
    close(e.choirShield.after, (n + 1) * 2497.45028328)
  }
  assert.equal(Math.floor(f.st.shared.collectiveShield), 42456)
})
test('only natural layers give a shield, Echoes and the final layer have distinct extra delays', () => {
  const f = concert({ toughness: 10, weak: ['Physical'] })
  f.st.shared.exoMax = 20
  const e = f.cast('basic')
  close(f.st.enemy.nextAv, 200)
  assert.equal(e.choirShield.layers, 3)
  close(e.choirShield.added, 600.34863557 * 12)
  assert.equal(f.cast('basic').choirShield, undefined)
  const g = concert({}, [1103])
  const next = g.st.enemy.sides[0].nextAv
  const strike = g.hit(1, 1, 90)
  assert.equal(strike.choirShield, undefined)
  close(g.st.enemy.sides[0].nextAv, next + (1.25 * 10000) / 172.8)
})
test('a shared shield spends each HP once, still grants hit energy and stacks on the leftover', () => {
  const f = concert({ toughness: 30, weak: ['Physical'], defeatAll: false }, [1105, 1001])
  const amount = 4 * 600.34863557
  f.cast('basic')
  const log = f.until(202)
  const solo = log.find((e) => e.enemyMove?.id === 302501001).incoming[0]
  close(solo.damage.collective.before, amount)
  close(solo.damage.collective.absorbed, solo.damage.raw * 0.5)
  close(solo.regeneration.credited, 12)
  const next = log.find((e) => e.enemyMove?.id === 302501006).incoming[0]
  close(next.damage.collective.before, solo.damage.collective.after)
  assert.ok(next.damage.taken > 0)
  assert.equal(next.damage.collective.after, 0)
  assert.equal(next.regeneration.base, 0)
  assert.ok(log.find((e) => e.enemyMove?.id === 302501002).incoming.every((h) => h.damage.absorbed == null))
  f.read()
  const g = concert({ toughness: 30, weak: ['Physical'], defeatAll: false })
  g.cast('basic')
  g.until(101)
  const topup = g.cast('basic')
  close(topup.choirShield.after, amount * 2 - 1.5 * 600.34863557)
})
test('a full break after the charge keeps the choir performance pending', () => {
  const f = concert({ toughness: 10, weak: ['Physical'], defeatAll: false })
  assert.equal(f.until(105).at(-1).enemyMove.id, 302501004)
  f.cast('basic')
  assert.equal(f.st.enemy.broken, true)
  const skills = f
    .until(305)
    .filter((e) => e.av >= 300 && e.enemyMove)
    .map((e) => e.enemyMove.id)
  assert.deepEqual(skills, [302501006, 302501002])
})
test('Himeko paid by the first strike interrupts the second. The pair starts over after recovery', () => {
  const f = concert({ toughness: 10, weak: ['Fire'], defeatAll: false }, [1003])
  f.ctx.members[0].policy.ultMode = 'asap'
  f.st.units[0].energy = 119
  f.st.enemy.attackTurn = 2
  assert.deepEqual(
    f.until(108).map((e) => e.enemyMove?.id ?? e.action),
    [302501001, 'Q', 'F'],
  )
  assert.equal(f.st.enemy.broken, true)
  const skills = f
    .until(305)
    .filter((e) => e.av >= 300 && e.enemyMove)
    .map((e) => e.enemyMove.id)
  assert.deepEqual(skills, [302501001, 302501003])
})
test('the passive comparison gives no shield or extra delay', () => {
  const f = concert({ attacks: 'off', toughness: 10, weak: ['Physical'] })
  const e = f.cast('basic')
  assert.equal(e.choirShield, undefined)
  close(f.st.enemy.nextAv, 125)
})
function profile() {
  const p = structuredClone(presets[19].profile)
  Object.assign(p.enemy, { count: 1, maxHp: 3000000, defeatAll: true })
  p.options.beamWidth = 1
  p.battle.cycles = 6
  return p
}
test('public Choir and replay share one total even with early breaks and action continuations', () => {
  const p = validateProfile(profile(), catalog)
  for (const r of [run(p), attempt({ profile: p, seed: 73001, index: 2 })]) {
    assert.equal(r.byTarget.length, 5)
    assert.ok(r.byTarget.slice(1).some((t) => t.effective > 0))
    inspectReport(r, p)
  }
})
