import {
  type Catalog,
  type Profile,
  type Member,
  fmt,
  lcName,
  setName,
  slots,
  stats,
  hero,
  statValue,
  traceNames,
} from './domain'
import { compareMembers, reach, type Summary } from './comparison'
import { Avatar } from './ui'

const signed = (x: number) => (x > 0 ? '+' : '') + fmt(x)
const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y)

function changes(c: Catalog, a?: Member, b?: Member) {
  if (!a || !b) return [a ? 'Ушёл из отряда' : 'Добавлен в отряд']
  const out: string[] = []
  if ((a.level ?? 80) !== (b.level ?? 80)) out.push('Уровень ' + (a.level ?? 80) + ' → ' + (b.level ?? 80))
  if (a.eidolon !== b.eidolon) out.push('E' + a.eidolon + ' → E' + b.eidolon)
  if (a.affinitive !== b.affinitive) {
    const status = (v?: boolean) => (v == null ? 'неизвестно' : v ? 'вкл.' : 'выкл.')
    out.push('Судьбоносный Эйдолон · ' + status(a.affinitive) + ' → ' + status(b.affinitive))
  }
  const cone = (m: Member) => lcName(c, m) + (m.lightcone ? ' S' + m.lightcone.superimposition : '')
  if (!same(a.lightcone, b.lightcone)) out.push(cone(a) + ' → ' + cone(b))
  for (const k of Object.keys(a.skillLevels) as (keyof Member['skillLevels'])[]) {
    if (a.skillLevels[k] !== b.skillLevels[k])
      out.push(traceNames[k] + ' ' + a.skillLevels[k] + ' → ' + b.skillLevels[k])
  }
  const x = a.relics,
    y = b.relics
  for (const [i, [key, value]] of hero(c, a.charId).minor.entries()) {
    const before = !!a.inactiveTraces?.includes(i + 1)
    const after = !!b.inactiveTraces?.includes(i + 1)
    if (before !== after)
      out.push('След ' + (i + 1) + ' · ' + stats[key] + (after ? ' −' : ' +') + statValue(key, value))
  }
  if (x && y && 'mainStats' in x && 'mainStats' in y) {
    const sets = (r: typeof x) => [...(r.pair || [r.set4]), r.set2].map((id) => setName(c, id)).join(' + ')
    if (sets(x) !== sets(y)) out.push(sets(x) + ' → ' + sets(y))
    for (const k of Object.keys(x.mainStats) as (keyof typeof x.mainStats)[]) {
      if (x.mainStats[k] !== y.mainStats[k])
        out.push(slots[k] + ' · ' + stats[x.mainStats[k]] + ' → ' + stats[y.mainStats[k]])
    }
    for (const k of new Set([...Object.keys(x.subStats), ...Object.keys(y.subStats)])) {
      const d = (y.subStats[k] || 0) - (x.subStats[k] || 0)
      if (d) out.push(stats[k] + ' · ' + signed(d) + ' усил.')
    }
  } else if (x && y && 'items' in x && 'items' in y) {
    for (const old of x.items) {
      const item = y.items.find((t) => t.slot === old.slot)!
      if (!same(old, item)) {
        const lines = [...new Set([...Object.keys(old.subStats), ...Object.keys(item.subStats)])]
          .filter((k) => old.subStats[k] !== item.subStats[k])
          .map(
            (k) =>
              stats[k] +
              ' ' +
              statValue(k, old.subStats[k] ?? 0) +
              ' → ' +
              statValue(k, item.subStats[k] ?? 0),
          )
        const main = (old.main !== item.main ? stats[old.main] + ' → ' : '') + stats[item.main]
        out.push([slots[old.slot], setName(c, item.setId) + ' +' + item.level, main, ...lines].join(' · '))
      }
    }
  } else if (!same(x, y)) {
    out.push(
      !x
        ? 'Добавлены реликвии'
        : !y
          ? 'Реликвии сняты'
          : 'items' in y
            ? 'Выбраны отдельные предметы'
            : 'Выбрана ручная сборка',
    )
  }
  for (const key of new Set([...Object.keys(a.statOverrides), ...Object.keys(b.statOverrides)]) as Set<
    keyof Member['statOverrides']
  >) {
    const value = (n?: number) => (n == null ? 'авто' : statValue(key, n))
    if (a.statOverrides[key] !== b.statOverrides[key])
      out.push(stats[key] + ' · ' + value(a.statOverrides[key]) + ' → ' + value(b.statOverrides[key]))
  }
  if (a.policy.buffTarget !== b.policy.buffTarget) {
    const target = (id: string | null) => (id ? hero(c, id).name : 'авто')
    out.push('Цель усиления · ' + target(a.policy.buffTarget) + ' → ' + target(b.policy.buffTarget))
  }
  const rotation = (m: Member) => ({ ...m.policy, buffTarget: null })
  if (!same(rotation(a), rotation(b))) out.push('Изменена стратегия')
  return out
}

export function Milestone({ r, threshold }: { r: Summary; threshold: number }) {
  const hit = reach(r, threshold)
  return (
    <small>
      {hit ? 'Порог достигнут · ' + fmt(hit.av, 2) + ' AV · цикл ' + (hit.cycle + 1) : 'Порог не достигнут'}
    </small>
  )
}

export function CompareDetails({
  p,
  profile,
  a,
  b,
  c,
}: {
  p: Profile
  profile: Profile
  a: Summary
  b: Summary
  c: Catalog
}) {
  return (
    <details className="expand compare-detail">
      <summary>Разобрать отличия</summary>
      <div className="stack">
        <small>
          Слева текущая сборка, справа сохранённая. В последнем столбце показана разница за отдельный цикл.
        </small>
        <div className="scroll" tabIndex={0} role="region" aria-label="Сравнение урона">
          <table aria-label="Урон по циклам">
            <thead>
              <tr>
                <th>Цикл</th>
                <th>Текущая</th>
                <th>Сохранённая</th>
                <th>Δ</th>
              </tr>
            </thead>
            <tbody>
              {b.cycles.map((value, i) => (
                <tr key={i}>
                  <td>
                    {i + 1} · {i ? 100 : 150} AV
                  </td>
                  <td>{fmt(a.cycles[i])}</td>
                  <td>{fmt(value)}</td>
                  <td className={value >= a.cycles[i] ? 'good' : 'bad'}>{signed(value - a.cycles[i])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {(a.turbulence || b.turbulence) && (
          <div className="inline wrap spread">
            <b>Турбулентность памяти</b>
            <span>
              Урон {fmt(a.turbulence?.damage ?? 0)} → {fmt(b.turbulence?.damage ?? 0)} · Удары{' '}
              {a.turbulence?.hits ?? 0} → {b.turbulence?.hits ?? 0}
            </span>
          </div>
        )}
        <h3>Вклад героев</h3>
        {compareMembers(a, b).map(({ charId, before, after, beforeIndex: i, afterIndex: j, delta }) => {
          const differences = changes(c, p.team[i], profile.team[j])
          const left = before?.support,
            right = after?.support
          if (left?.auto && right?.auto && left.target && right.target && left.target !== right.target) {
            differences.unshift(
              'Автовыбор · ' + hero(c, left.target).name + ' → ' + hero(c, right.target).name,
            )
          }
          if (i !== j && i >= 0 && j >= 0) differences.unshift('Позиция ' + (i + 1) + ' → ' + (j + 1))
          return (
            <div className="member-change" key={charId}>
              <Avatar size={32} id={charId} />
              <div>
                <div className="inline wrap spread">
                  <strong>{hero(c, charId).name}</strong>
                  <span className={'num ' + (delta >= 0 ? 'good' : 'bad')}>{signed(delta)}</span>
                </div>
                <small>
                  Урон {fmt(before?.damage ?? 0)} → {fmt(after?.damage ?? 0)} · Ходы {before?.turns ?? 0} →{' '}
                  {after?.turns ?? 0} · Сверхспособности {before?.actions.ult ?? 0} →{' '}
                  {after?.actions.ult ?? 0}
                </small>
                {differences.map((v, k) => (
                  <small className="change" key={k}>
                    {v}
                  </small>
                ))}
                {before && after && a.rotation[charId] !== b.rotation[charId] && (
                  <small className="num">
                    {a.rotation[charId] || '—'} → {b.rotation[charId] || '—'}
                  </small>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </details>
  )
}
