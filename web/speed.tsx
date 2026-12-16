import { rankingScore } from '../shared/objective.js'
import { useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import { type Ranked, type Member, fmt, diff, writeFile, type Catalog, lethalText } from './domain'
import { Numeric, Notice } from './ui'

export type Sweep = { from: number; to: number; step: number }
export function speedVariants(m: Member, { from, to, step }: Sweep) {
  const n = Math.floor((to - from) / step + 1e-8) + 1
  if (n < 2 || n > 240) return []
  return Array.from({ length: n }, (_, i) => {
    const spd = Number((from + step * i).toFixed(4))
    return { m: { ...m, statOverrides: { ...m.statOverrides, spd } }, label: fmt(spd, 2) }
  })
}

export function SpeedSetup({ range, set, valid }: { range: Sweep; set: (v: Sweep) => void; valid: boolean }) {
  return (
    <>
      <p>
        Меняем только скорость героя до боя. На каждой точке заново подбираем ротацию при заданных стратегиях.
        Другие характеристики остаются прежними.
      </p>
      <div className="fields three">
        <Numeric
          label="От скорости"
          value={range.from}
          step={0.1}
          min={1}
          max={500}
          onChange={(v) => set({ ...range, from: v! })}
        />
        <Numeric
          label="До скорости"
          value={range.to}
          step={0.1}
          min={1}
          max={500}
          onChange={(v) => set({ ...range, to: v! })}
        />
        <label className="field">
          Шаг скорости
          <select value={range.step} onChange={(e) => set({ ...range, step: +e.target.value })}>
            {[0.1, 0.5, 1, 2, 5].map((s) => (
              <option key={s} value={s}>
                {fmt(s, 1)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!valid && (
        <Notice alert>
          Выберите возрастающий диапазон от 2 до 240 точек. Для широкого диапазона увеличьте шаг.
        </Notice>
      )}
      <small>
        Пороги без продвижения — 133,34 для двух ходов за 150 AV и 160 для четырёх за 250 AV. Фактическое
        число ходов зависит от отряда.
      </small>
    </>
  )
}

import { timeLabel } from './objective'
export function SpeedPlot({ c, rank, apply }: { c: Catalog; rank: Ranked; apply: (i: number) => void }) {
  const points = rank.rows.filter((x) => x.index >= 0).sort((a, b) => a.index - b.index)
  const best = rank.rows.find((x) => x.index >= 0)!
  const cur = rank.rows.find((x) => x.index === -1)!
  const [index, focus] = useState(best.index)
  const selected = points[index]
  const min = Math.min(...rank.rows.map((p) => rankingScore(p))),
    max = Math.max(...rank.rows.map((p) => rankingScore(p)))
  const x = (i: number) => (i * 800) / (points.length - 1)
  const y = (v: number) => (max === min ? 78 : 146 - ((v - min) / (max - min)) * 132)
  const markers = points.filter(
    (p, i) => i === 0 || p.turns !== points[i - 1].turns || p.ults !== points[i - 1].ults,
  )
  return (
    <section className="card stack">
      <div className="inline spread">
        <h3>{cur.reinforcements ? 'Снятые HP по скорости' : 'Урон отряда по скорости'}</h3>
        <button
          className="icon"
          aria-label="Скачать точки графика"
          onClick={() => writeFile('railcraft-speed', { baseline: cur, points })}
        >
          <Download />
        </button>
      </div>
      <small>
        Исходная сборка · {fmt(cur.speed, 2)} скорости · {fmt(rankingScore(cur))}{' '}
        {cur.reinforcements ? 'HP' : 'урона'}. Пунктир показывает её результат.{' '}
        {cur.reachedAt !== undefined && (
          <>
            Цель · {timeLabel(cur.reachedAt, cur.spentCycles)}.{' '}
            {cur.spentCycles !== undefined
              ? 'Сначала учитываются потраченные циклы, затем время.'
              : 'Лучший вариант выбран по времени.'}
          </>
        )}
      </small>
      {cur.firstLethal && <small className="bad">Исходная сборка · {lethalText(c, cur.firstLethal)}</small>}
      <div className="speed-plot">
        <svg
          viewBox="0 0 800 160"
          preserveAspectRatio="none"
          aria-label="Урон отряда по скорости"
          role="img"
          onPointerMove={(e) => {
            if (e.pointerType === 'touch' && e.buttons === 0) return
            const rect = e.currentTarget.getBoundingClientRect()
            focus(
              Math.max(
                0,
                Math.min(
                  points.length - 1,
                  Math.round(((e.clientX - rect.left) * (points.length - 1)) / rect.width),
                ),
              ),
            )
          }}
        >
          {[14, 58, 102, 146].map((h) => (
            <line key={h} x1={0} y1={h} x2={800} y2={h} stroke="var(--track)" />
          ))}
          <line
            x1={0}
            x2={800}
            y1={y(rankingScore(cur))}
            y2={y(rankingScore(cur))}
            stroke="var(--gravel)"
            strokeDasharray="5 4"
          />
          <polyline
            points={points.map((p) => x(p.index) + ',' + y(rankingScore(p))).join(' ')}
            stroke="var(--fg)"
            strokeWidth={2.2}
            fill="none"
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
          />
          <line x1={x(index)} x2={x(index)} y1={0} y2={160} stroke="var(--muted)" strokeOpacity=".6" />
        </svg>
        <i style={{ left: x(index) / 8 + '%', top: y(rankingScore(selected)) / 1.6 + '%' }} />
      </div>
      <input
        type="range"
        min={0}
        max={points.length - 1}
        step={1}
        value={index}
        aria-label="Точка графика"
        aria-valuetext={
          fmt(selected.speed, 2) +
          ' скорости, ' +
          fmt(rankingScore(selected)) +
          (selected.reinforcements ? ' HP' : ' урона')
        }
        onChange={(e) => focus(+e.target.value)}
      />
      <div className="inline spread">
        <small>{fmt(points[0].speed, 2)}</small>
        <button className="link" onClick={() => focus(best.index)}>
          Лучший из проверенных · {fmt(best.speed, 2)}
        </button>
        <small>{fmt(points.at(-1)!.speed, 2)}</small>
      </div>
      <div className="inline spread wrap" aria-live="polite">
        <div>
          <h3 data-testid="selected-spd">{fmt(selected.speed, 2)} скорости</h3>
          <small>
            Ходов · {selected.turns} &nbsp; Сверхспособностей · {selected.ults}
          </small>
          {selected.reachedAt !== undefined && (
            <small>{timeLabel(selected.reachedAt, selected.spentCycles)}</small>
          )}
        </div>
        <div className="num">
          {fmt(rankingScore(selected))}{' '}
          <b className={selected.difference < 0 ? 'bad' : 'good'}>{diff(selected.delta)}</b>
        </div>
      </div>
      {selected.firstLethal && <small className="bad">{lethalText(c, selected.firstLethal)}</small>}
      <p className="num">{selected.rotation || 'Нет действий'}</p>
      <details className="expand">
        <summary>Где меняется число ходов или сверхспособностей</summary>
        <div className="scroll">
          <table>
            <thead>
              <tr>
                <th>Скорость</th>
                <th>Ходы</th>
                <th>Сверхсп.</th>
                <th>Урон</th>
              </tr>
            </thead>
            <tbody>
              {markers.map((p) => (
                <tr key={p.index}>
                  <td>
                    <button className="link" onClick={() => focus(p.index)}>
                      {fmt(p.speed, 2)}
                    </button>
                  </td>
                  <td>{p.turns}</td>
                  <td>{p.ults}</td>
                  <td>
                    {fmt(rankingScore(p))}
                    {p.firstLethal && <small className="bad">{lethalText(c, p.firstLethal)}</small>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <small>Первая строка задаёт начало диапазона. Для уточнения порога уменьшите шаг.</small>
      </details>
      <small>
        При применении выбранное значение будет задано вручную до сброса в настройках героя. Наличие таких
        реликвий не проверяется.
      </small>
      <button className="primary" onClick={() => apply(selected.index)}>
        Применить скорость <ArrowRight />
      </button>
    </section>
  )
}
