import test from 'node:test'
import assert from 'node:assert/strict'
import { run } from '../server/model.js'
import { trials, attempt } from '../server/trials.js'
import { presets } from '../server/catalog.js'
import { ELEMENTS } from '../shared/schema.js'
import { inspectReport } from '../tools/inspect-report.mjs'

// https://wikiwiki.jp/star-rail/速度/行動値
// https://www.prydwen.gg/star-rail/characters/seele/
// No sources of random damage apart from the known critical distribution.
function timing(mode = 'asap', energy = 0.75, cone = false, kill = false) {
  const ally = (charId, sequence, statOverrides, ultMode, buffTarget = null) => ({
    charId,
    eidolon: 0,
    skillLevels: { basic: 6, skill: 10, ult: 10, talent: 10 },
    lightcone: cone && buffTarget ? { id: '23003', superimposition: 1 } : null,
    relics: null,
    statOverrides,
    policy: { mode: 'sequence', sequence, ultMode, buffTarget, fuaPerTurn: null },
  })
  const team = [
    ally('1102', 'EEE', { atk: 2800, spd: 135, elementDmg: 0.3, critRate: 0.75, critDmg: 1.5 }, mode),
    ally('1101', 'EAA', { spd: 150 }, 'off', '1102'),
  ]
  const foe = {
    name: 'Цель',
    level: 95,
    spd: 50,
    weak: ['Quantum'],
    res: Object.fromEntries(ELEMENTS.map((k) => [k, k === 'Quantum' ? 0 : 0.2])),
    effectRes: 0,
    toughness: 180,
  }
  const enemy = { ...foe, mode: 'normal', extraDefShred: 0, extraResShred: 0, extraVuln: 0, count: 1 }
  if (kill) Object.assign(enemy, { defeatAll: true, maxHp: 12000, count: 2, sides: [{ ...foe, maxHp: 1e6 }] })
  return {
    version: 1,
    team,
    enemy,
    battle: { cycles: 1, startSP: 5, startEnergyPct: energy },
    options: { critMode: 'expected', beamWidth: 1, techniques: false, ignoreConditions: false },
  }
}
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, a + ' vs ' + b)
const base = (2800 * 0.9 * (1 + 0.75 * 1.5) * 100) / 215
const seele = (r) => r.timeline.filter((x) => x.charId === '1102')
for (const cone of [false, true]) {
  for (const [mode, charge, boosted] of [
    ['asap', 0.75, true],
    ['afterTurn', 0.75, false],
    ['asap', 0.5, false],
  ]) {
    test('E → Q under Bronya E, S' + Number(cone) + ' ' + mode + ' ' + charge, () => {
      const p = timing(mode, charge, cone)
      const r = run(p)
      const first = seele(r)
      const [e, next] = first.filter((x) => x.action === 'E')
      const q = first.find((x) => x.action === 'Q')
      assert.equal(e.av, 66.67)
      assert.equal(q.av === e.av, charge === 0.75)
      const bonus = 0.66 + (cone ? 0.3 : 0)
      close(e.damage, 3.6 * base * (1 + 0.3 + 0.1 + bonus))
      close(q.damage, 7.2 * base * (1 + 0.3 + 0.1 + 0.8 + (boosted ? bonus : 0)) * 1.25)
      close(next.hits[0].factors.bonus, 1 + 0.3 + 0.1 + (charge === 0.75 ? 0.8 : 0))
    })
  }
}
test('An immediate Q from the published Seele/Bronya preset keeps both turn-scoped effects', () => {
  const profile = structuredClone(presets.find((p) => p.name === 'Зеле и Броня').profile)
  profile.enemy.attacks = 'off' // Reference cast before any external energy gain.
  const first = seele(run(profile)).find((e) => e.action === 'Q')
  assert.equal(first.av, 68.46)
  assert.equal(Math.round(first.damage), 125778)
})
test('The original E, automatic skill and paid Resurgence share the same turn, and buffs then expire', () => {
  const p = timing('off', 0, false, true)
  const events = seele(run(p))
  const free = events.find((e) => e.action === 'E*')
  const again = events.find((e) => e.resurgence)
  const regular = events.filter((e) => e.action === 'E' && !e.resurgence)[1]
  const enhanced = base * 3.6 * 1.25
  close(free.damage, enhanced * (1 + 0.3 + 0.1 + 0.66 + 0.8 + 0.5))
  close(again.damage, enhanced * (1 + 0.3 + 0.1 + 0.66 + 0.8 + 0.5))
  close(regular.damage, enhanced * (1 + 0.3 + 0.1 + 0.8 + 0.5))
})
test('An immediate Q is inserted before Resurgence, a delayed Q waits for all extras', () => {
  for (const mode of ['asap', 'afterTurn']) {
    const p = timing(mode, 0.75, true, true)
    const r = run(p)
    const events = seele(r)
    const q = events.findIndex((e) => e.action === 'Q')
    const again = events.findIndex((e) => e.resurgence)
    assert.ok(q >= 0 && again >= 0)
    assert.equal(q < again, mode === 'asap')
    assert.equal(events.filter((e) => e.av === 66.67).at(-1).energy, mode === 'asap' ? 35 : 5)
    const input = { profile: p, seed: 3111 }
    const t = trials({ ...input, iterations: 5 })
    for (let index = 0; index < 5; index++) {
      const replay = attempt({ ...input, index })
      inspectReport(replay, p)
      assert.equal(t.totals[index], replay.total)
    }
  }
})
