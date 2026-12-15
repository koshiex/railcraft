import assert from 'node:assert/strict'
import test from 'node:test'
import { catalog } from '../server/catalog.js'
import { run } from '../server/model.js'
import { checkRotation } from '../shared/measure.js'
import { asta, guinaifen } from '../server/rotations.js'

test('Public replays keep the author’s ordering, target values and explicit numerical tolerances', () => {
  const cases = catalog.rotations
  assert.deepEqual(
    cases.map((r) => r.charId),
    ['1405', '1308', '1210', '1009', '1102', '1310'],
  )
  assert.deepEqual(
    cases.map((r) => r.checks.length),
    [4, 4, 5, 1, 2, 4],
  )
  for (const item of cases) {
    const report = run(item.profile)
    const checked = checkRotation(report, item)
    assert.ok(checked?.ok, JSON.stringify(checked))
    assert.ok(checked.rows.every((row) => Number.isFinite(row.actual)))
    const pos = report.timeline.findIndex((e) => e.charId === item.charId)
    report.timeline.splice(pos, 1)
    assert.ok(!checkRotation(report, item)?.ok)
  }
  const [ana, ach, gui] = cases
  const a = checkRotation(run(ana.profile), ana)
  assert.deepEqual(
    a.rows.at(-1).events.map((e) => e.action),
    ['Q', 'E', 'E+', 'E', 'E+'],
  )
  assert.ok(Math.abs(a.rows.at(-1).actual - 5858482.8126597) < 0.2)
  const c = checkRotation(run(ach.profile), ach)
  assert.equal(c.rows.at(-1).actual, c.rows[2].actual * 3 + c.rows[1].actual)
  assert.ok(Math.abs(c.rows.at(-1).actual - 8603753.758238) < 0.05)
  const g = checkRotation(run(gui.profile), gui)
  assert.deepEqual(
    g.rows.map((r) => r.actual),
    [8.4, 46.6, 72.9, 111.1, 120],
  )
  assert.deepEqual(
    g.rows.map((r) => r.events[0].action),
    ['Q', 'DoT', 'DoT', 'DoT', 'A'],
  )
})
test('JAMayo13240, Support Energy Sheet C140:F141 and C144:F145 · charge after the second action following Q', () => {
  for (const [seq, s5, ...cells] of [
    ['EA', false, 55, 57.75, 65.67, 68.42],
    ['EE', false, 65, 68.25, 77.61, 80.86],
    ['EA', true, 71, 74.55, 84.774, 88.324],
    ['EE', true, 81, 85.05, 96.714, 100.764],
  ]) {
    for (const [i, err] of [0, 0.05, 0.194, 0.244].entries()) {
      const profile = asta(seq, s5, err)
      const a = run(profile).timeline.filter((e) => e.charId === '1009')
      assert.equal(a.map((e) => e.action).join(''), 'Q' + seq)
      assert.ok(Math.abs(a[2].energy - cells[i]) <= 0.050001)
    }
  }
})
test('Camaraderia · every turn in all 24 one-target columns until Q refills', () => {
  let n = 0
  for (const pattern of ['E', 'EA', 'A', 'AE'])
    for (const eidolon of [0, 4])
      for (const err of [0, 0.194394, 0.244394]) {
        let sum = 0,
          seq = '',
          expected = []
        for (let i = 0; sum < 120; i++) {
          const code = i ? pattern[(i - 1) % pattern.length] : 'Q'
          sum += ({ Q: 5, A: 20, E: 30 }[code] + (eidolon ? 2 : 0)) * (1 + err)
          if (i) seq += code
          expected.push(Math.min(sum, 120))
        }
        const report = run(guinaifen(seq, eidolon, err))
        const stream = report.timeline.filter((e) => e.charId === '1210')
        assert.equal(
          stream
            .filter((e) => e.action !== 'DoT')
            .map((e) => e.action)
            .join(''),
          (eidolon ? 'E' : '') + 'Q' + seq + 'Q',
        )
        const charge = []
        for (const e of stream.slice(stream.findIndex((e) => e.action === 'Q'))) {
          if (e.action === 'Q' && charge.length) break
          if (e.action === 'DoT') charge[charge.length - 1] = e.energy
          else charge.push(e.energy)
        }
        assert.equal(charge.length, expected.length)
        for (const [i, value] of charge.entries()) {
          assert.ok(Math.abs(value - expected[i]) < 0.050001)
          n++
        }
      }
  assert.equal(n, 130)
})

test('Firefly full party at 299.9%, 300%, and with E1 Fugue. Direct and Super Break are checked separately', () => {
  const item = catalog.rotations.find((x) => x.charId === '1310')
  for (const [panel, e1] of [
    [1.769, false],
    [1.77, false],
    [1.77, true],
  ]) {
    const p = structuredClone(item.profile)
    p.team[0].statOverrides.breakEffect = panel
    p.team[1].eidolon = Number(e1)
    const check = checkRotation(run(p), item)
    const before = panel + 0.48 + 0.3 + 0.2
    const after = before + 0.25
    const factor = (100 / (100 + 115 * 0.82)) * 1.25
    const direct = 2400 * (1 + 0.36 + 0.32) * (1 + 0.2 * 0.9) * factor
    const sb = 3767.5533 * factor
    const efficiency = e1 ? 2 : 1.5
    const expected = [
      2 * direct,
      sb * 2 * efficiency * (1 + before) * 1.12,
      (2 + 0.2 * after) * direct,
      sb * 3 * (efficiency + 0.5) * (after >= 3 ? 2.5 : 2) * (1 + after) * 1.32,
    ]
    assert.equal(check.ok, panel === 1.77 && !e1)
    const actual = check.rows.map((r) => r.actual)
    assert.equal(actual.length, 4)
    for (const [i, value] of expected.entries())
      assert.ok(Math.abs(actual[i] - value) < 1e-5, actual[i] + ' vs ' + value)
  }
})
test('Seele four-person replay contains the two allied ultimates, Pela shred and a turn-limited cone', () => {
  const item = catalog.rotations.find((x) => x.charId === '1102')
  const r = run(item.profile)
  const base = 296.208 + 79 * 4.356 + 269.28 + 79 * 3.96
  const atk = 3000 + (0.55 + 0.4) * base
  const cd = 1.6 + 0.16 * 2 + 0.2
  const bonus = 1 + 0.3888 + 0.1 + 0.66 + 0.3
  const def = (0.9 * 100) / (100 + 115 * 0.6)
  const expected = [
    atk * 3.6 * (bonus + 0.06 * 6) * (1 + 0.8 * cd) * def,
    atk * 7.2 * (bonus + 0.8) * (1 + 0.8 * (cd + 0.12 * 6)) * def * 1.25,
  ]
  const check = checkRotation(r, item)
  assert.equal(check.ok, true)
  for (const [i, row] of check.rows.entries()) assert.ok(Math.abs(row.actual - expected[i]) < 1e-5)
})
