import { useState } from 'react'
import { fmt, hero, percent, type Catalog } from './domain'
import type { EnergyRuns } from './series'

// Use nearest rank with zeros included. The first-ultimate distribution
// is conditional on a cast. A missing cast is different from AV zero.
const order = (a: number, b: number) => a - b
export function EnergySeries({
  c,
  runs,
  busy,
  open,
}: {
  c: Catalog
  runs: EnergyRuns[]
  busy: boolean
  open: (index: number) => void
}) {
  const [selected, select] = useState(0)
  const row = runs[selected] ?? runs[0]
  const character = hero(c, row.charId)
  const n = row.count.length
  const sorted = row.credits.toSorted(order)
  const quantile = (q: number) => sorted[Math.ceil(q * n) - 1]
  const first = row.first.filter((t): t is number => t != null).sort(order)
  const counts = [...new Set(row.count)].sort(order)
  const min = first[0],
    max = first.at(-1)
  function example(label: string, index: number) {
    const name = label + ' · бой №' + (index + 1)
    return (
      <button key={label} disabled={busy} className="link" onClick={() => open(index)}>
        {name}
      </button>
    )
  }
  return (
    <section className="attack-ledger" aria-label="Разброс по попыткам">
      <div className="inline wrap spread">
        <h3>Разброс по попыткам</h3>
        <select
          aria-label="Герой в серии"
          disabled={busy}
          value={row.charId}
          onChange={(e) => select(e.target.selectedIndex)}
        >
          {runs.map((t) => (
            <option key={t.charId} value={t.charId}>
              {hero(c, t.charId).name}
            </option>
          ))}
        </select>
      </div>
      <small>
        Во всех попытках меняются цели ударов и случайные эффекты. Откройте бой, чтобы проверить, хватило ли
        энергии к нужному ходу.
      </small>
      <div className="attack-grid">
        {character.energyMax != null && (
          <div className="attack-row">
            <b>Энергия от ударов</b>
            <strong className="num">
              {fmt(quantile(0.1), 2)} · {fmt(quantile(0.5), 2)} · {fmt(quantile(0.9), 2)}
            </strong>
            <small>10-й, 50-й и 90-й процентили зачисленной энергии, включая бои без попаданий.</small>
            {row.drained.some((d) => d > 0) && (
              <small>
                Списание энергии происходило в {row.drained.filter((d) => d > 0).length} из {n} боёв.
              </small>
            )}
            {sorted[0] !== sorted.at(-1) && (
              <div className="inline wrap">
                {example('Минимум', row.credits.indexOf(sorted[0]))}
                {example('Максимум', row.credits.indexOf(sorted.at(-1)!))}
              </div>
            )}
          </div>
        )}
        <div className="attack-row">
          <b>Первая сверхспособность</b>
          <strong>
            {!first.length
              ? 'Не применялась'
              : (min === max ? fmt(min, 2) : fmt(min, 2) + ' – ' + fmt(max!, 2)) + ' AV'}
          </strong>
          <small>
            Применена хотя бы раз в {first.length} из {n} боёв · {percent(first.length / n, 1)}
          </small>
          {first.length > 0 && (
            <div className="inline wrap">
              {example(min === max ? 'Пример' : 'Раньше всего', row.first.indexOf(min))}
              {min !== max && example('Позже всего', row.first.indexOf(max!))}
            </div>
          )}
        </div>
        <div className="attack-row">
          <b>Сверхспособностей за бой</b>
          {counts.map((k) => {
            const amount = row.count.filter((x) => x === k).length
            return (
              <div className="inline wrap spread" key={k}>
                <span className="num">
                  {k} × · {amount} из {n}
                </span>
                {example(percent(amount / n, 1), row.count.indexOf(k))}
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
