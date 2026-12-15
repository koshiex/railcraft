import { fieldChecks } from '../server/field-checks.js'
import { scenarios } from '../server/scenarios.js'
import { references, observations, yanqingHit } from '../server/references.js'
import { run } from '../server/model.js'
import { catalog } from '../server/catalog.js'
import { checkRotation, measure } from '../shared/measure.js'
for (const { name, actual, expected, tolerance, source, parts, observedParts, replay } of references()) {
  if (replay) {
    const measured = measure(run(replay.profile), replay)
    if (!measured || Math.abs(measured.value - actual) > 1e-6) {
      console.error('FAIL · публичный расчёт', name, measured?.value, 'vs', actual)
      process.exitCode = 1
    }
  }
  const pass =
    Math.abs(actual - expected) <= tolerance &&
    (!observedParts ||
      (parts.length === observedParts.length &&
        parts.every((d, i) => Math.abs(d - observedParts[i]) <= tolerance)))
  console.log(pass ? 'OK' : 'FAIL', name, actual.toFixed(4), '/', expected, '±', tolerance, source)
  if (observedParts)
    console.log('   ', parts.map((n) => n.toFixed(2)).join(' + '), '/', observedParts.join(' + '))
  if (!pass) process.exitCode = 1
}
// Community worksheet, not a live-game HP target. Retain discrepancies
// without changing any multiplier or the acceptance tolerance above.
const ranges = [
  [1135, 9006, 7563, 8285],
  [1200, 8751, 7351, 8052],
  [1300, 8386, 7044, 7714],
  [1400, 8050, 6761, 7406],
  [1500, 7741, 6503, 7122],
  [1600, 7453, 6262, 6858],
]
const columns = [null, 21009, 21002]
const residuals = []
for (const [def, ...worksheet] of ranges) {
  const values = columns.map((id, i) => {
    const [, d] = yanqingHit(scenarios.yanqing(true, def, id))
    const hp = Math.ceil((2 * d.taken) / 1.06)
    const reference = 697 * 6.25 * 2.95 * 0.82 * 0.92 * (1100 / (def + 1100)) * [1, 0.84, 0.92][i]
    if (!Number.isFinite(d.taken) || Math.abs(d.taken - reference) > 1e-6)
      throw new Error('Урон матрицы при защите ' + def)
    residuals.push(Math.abs(hp - worksheet[i]))
    return hp
  })
  console.log('Матрица, DEF', def, '· расчёт HP', values, '· таблица сообщества', worksheet)
}
console.log(
  'Точные совпадения порогов HP',
  residuals.filter((d) => d === 0).length,
  'из',
  residuals.length,
  '· максимальное отклонение',
  Math.max(...residuals),
)
for (const o of observations()) {
  if (o.precision)
    console.log(
      'Пример чувствительности ·',
      o.precision.detail,
      o.precision.low.toFixed(2),
      o.precision.high?.toFixed(2) ?? '',
    )
  console.log(
    'Наблюдаемое расхождение ·',
    o.name,
    '·',
    o.source,
    o.actual.toFixed(4),
    '/',
    o.observed,
    'Δ',
    (o.actual - o.observed).toFixed(4),
  )
  console.log(
    '  Расчёт автора',
    o.worksheet,
    '· при отсечении дробей расчёт мог бы достигать',
    o.upper.toFixed(4),
  )
  if (!o.roundedWorksheet && Number(o.actual.toFixed(o.digits)) !== o.worksheet) process.exitCode = 1
  if (!Number.isFinite(o.actual) || Math.abs(o.actual - o.observed) <= 1) process.exitCode = 1
}

for (const group of fieldChecks()) {
  for (const r of group.rows) {
    const ok =
      r.expected.length === r.actual.length &&
      r.expected.every((v, i) => Math.abs(v - r.actual[i]) <= r.tolerance)
    console.log(ok ? 'OK' : 'FAIL', group.title, r.label, r.actual.join(' → '), '/', r.expected.join(' → '))
    if (!ok) process.exitCode = 1
  }
}

for (const item of catalog.rotations) {
  const check = checkRotation(run(item.profile), item)
  if (!check?.ok) process.exitCode = 1
  if (!check) console.error('FAIL · изменилась ротация', item.title)
  for (const { label, actual, expected, tolerance, ok } of check?.rows ?? []) {
    console.log(
      ok ? 'OK' : 'FAIL',
      item.title,
      label,
      actual.toFixed(5),
      '/',
      expected,
      '±',
      tolerance,
      item.source,
    )
  }
}
