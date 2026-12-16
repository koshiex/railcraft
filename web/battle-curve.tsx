import { useState } from 'react'
import { attackTotals } from './battle-summary'
import { directCredit } from './inbound-report'
import { fmt, hero, type Catalog, type Report, type Profile } from './domain'
import { reportFoes } from '../shared/legion.js'
import { cycleEnds } from '../shared/objective.js'
import { Segments } from './ui'

const metrics = { damage: 'Урон', sp: 'ОН', toughness: 'Стойкость' }
const waveMetrics = { ...metrics, defeats: 'Победы' }
type Metric = keyof typeof waveMetrics | 'energy'
const labels = {
  damage: 'Накопленный урон',
  energy: 'Энергия от ударов',
  sp: 'Очки навыков',
  toughness: 'Стойкость основной цели',
  defeats: 'Побеждено врагов',
}
export function BattleCurve({ r, p, c }: { r: Report; p: Profile; c: Catalog }) {
  const [table, setTable] = useState(false)
  const [view, select] = useState<Metric>(r.reinforcements ? 'defeats' : 'damage')
  const [recipient, show] = useState('')
  const { attacks, credits } = attackTotals(r)
  const metric =
    (view === 'defeats' && !r.reinforcements) || (view === 'energy' && !attacks) ? 'damage' : view
  const energy = metric === 'energy'
  const unit = r.byMember.find((m) => m.charId === recipient)
  const overflow = energy
    ? r.byMember.reduce((sum, m) => (unit && m !== unit ? sum : sum + (m.enemyEnergy?.overflow ?? 0)), 0)
    : 0
  const choices = r.reinforcements ? waveMetrics : metrics
  const [index, focus] = useState<number | null>(null)
  const [choice, choose] = useState(-1)
  const visible = r.byTarget.filter((t) => !t.minion || !t.waiting)
  const many = visible.length > 1
  const target = many && visible.some((t) => t.position === choice) ? choice : -1
  const individual = (metric === 'damage' || metric === 'defeats') && target >= 0
  const selectedTarget = Math.max(0, target)
  const label = individual
    ? (metric === 'defeats' ? 'Победы на позиции ' : 'Урон по цели ') + (target + 1)
    : metric === 'toughness' && many
      ? 'Стойкость цели ' + (selectedTarget + 1)
      : labels[metric]
  const subject = reportFoes(p)[selectedTarget]
  const pool = subject.toughness * (subject.bars ?? 1)
  const limit = {
    damage: individual ? r.byTarget[target].damage : r.total,
    defeats: individual
      ? (r.byTarget[target].defeats ?? 0)
      : Math.max(r.reinforcements?.defeats ?? 0, r.reinforcements?.goal ?? 0),
    energy: unit ? (unit.enemyEnergy?.credited ?? 0) : credits,
    sp: r.maxSP,
    toughness: pool,
  }
  const max = limit[metric]
  const initial =
    metric === 'sp'
      ? p.battle.startSP
      : metric === 'toughness' && selectedTarget < p.enemy.count && p.enemy.mode !== 'broken'
        ? pool
        : 0
  const points = [{ av: 0, y: initial }]
  let running = 0
  for (const e of r.timeline) {
    let y: number
    switch (metric) {
      case 'defeats':
        if (
          e.defeat &&
          (individual
            ? target === e.position
            : !e.defeat.copy && !e.defeat.minion && e.defeat.division?.last !== false)
        )
          running++
        y = running
        break
      case 'damage':
        running += individual ? e.targetDamage![target] : e.damage
        y = running
        break
      case 'energy':
        if (e.incoming) running += directCredit(e.incoming, unit?.charId)
        y = running
        break
      case 'toughness':
        y = many ? e.targetBars![selectedTarget] : e.toughness
        break
      case 'sp':
        y = e.sp
        break
    }
    if (Math.abs(points.at(-1)!.y - y) > 1e-8) points.push({ av: e.av, y })
  }
  const horizon = r.reinforcements && r.reachedAt != null ? r.timeline.at(-1)!.av : r.totalAV
  if (points.at(-1)!.av < horizon)
    points.push({ av: horizon, y: metric === 'damage' ? max : points.at(-1)!.y })
  const threshold =
    metric === 'defeats' ? r.reinforcements!.goal : metric === 'damage' ? p.battle.targetDamage : undefined
  const x = (v: number) => (v / r.totalAV) * 800
  const h = (n: number) => 136 - Math.min(n / Math.max(1, max), 1) * 125
  const line = 'M0 ' + h(initial) + points.map((p) => ' H' + x(p.av) + ' V' + h(p.y)).join('')
  const cursor = Math.min(index ?? 0, points.length - 1)
  const selected = points[cursor]
  const describe = (pos: typeof selected) =>
    fmt(pos.av, 2) + ' AV · ' + fmt(pos.y, metric === 'toughness' || energy ? 2 : 0)
  const at = [0, ...cycleEnds(r.cycles.length, r.transition)]
  const scale =
    max >= 1e6 ? fmt(max / 1e6, 2) + ' млн' : max >= 1e4 ? fmt(max / 1000, 1) + ' тыс.' : fmt(max, 2)
  return (
    <section className="battle-plot" id="battle-plot" tabIndex={-1} aria-labelledby="plot-title">
      <div className="plot-head">
        <h2 id="plot-title">Ход боя</h2>
        <div role="group" aria-label="Показатель графика">
          <Segments
            value={metric}
            choices={attacks ? { ...choices, energy: 'Энергия' } : choices}
            onChange={(v) => {
              select(v)
              focus(null)
            }}
          />
        </div>
        <button
          className="link"
          onClick={() => {
            setTable(!table)
            focus(null)
          }}
        >
          {table ? 'Графиком' : 'Таблицей'}
        </button>
      </div>
      <div className="curve-select">
        {energy && (
          <select
            aria-label="Получатель энергии"
            value={unit?.charId ?? ''}
            onChange={(e) => {
              show(e.target.value)
              focus(null)
            }}
          >
            <option value="">Весь отряд</option>
            {r.byMember.map(({ charId }) => (
              <option key={charId} value={charId}>
                {hero(c, charId).name}
              </option>
            ))}
          </select>
        )}
        {many && metric !== 'sp' && !energy && (
          <select
            aria-label="Цель графика"
            value={metric === 'toughness' ? selectedTarget : target}
            onChange={(e) => {
              choose(Number(e.target.value))
              focus(null)
            }}
          >
            {metric !== 'toughness' && <option value="-1">Все цели</option>}
            {visible.map(({ position: i }) => (
              <option key={i} value={i}>
                Цель {i + 1} ·{' '}
                {r.byTarget[i].name ?? (i === 0 ? 'основная' : i <= 2 ? 'соседняя' : 'дальняя')}
              </option>
            ))}
          </select>
        )}
      </div>
      {table ? (
        <div className="scroll curve-data" tabIndex={0} role="region" aria-label="Точки графика">
          <table aria-label={label + ' по времени'}>
            <thead>
              <tr>
                <th>Время, AV</th>
                <th>{label}</th>
              </tr>
            </thead>
            <tbody>
              {points.map(({ av, y }, i) => (
                <tr key={i}>
                  <td>{fmt(av, 2)}</td>
                  <td>{fmt(y, metric === 'toughness' || energy ? 2 : 0)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="curve-wrap">
          <div className="plot-scale" aria-hidden="true">
            <span>{scale}</span>
            <span>0</span>
          </div>
          <div
            className="curve"
            role="slider"
            tabIndex={0}
            aria-label={label + ' по времени'}
            aria-valuenow={cursor}
            aria-valuemin={0}
            aria-valuemax={points.length - 1}
            aria-valuetext={describe(selected)}
            onFocus={() => focus((i) => i ?? 0)}
            onBlur={() => focus(null)}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse' && document.activeElement !== e.currentTarget) focus(null)
            }}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              const av = Math.min(r.totalAV, Math.max(0, ((e.clientX - rect.left) / rect.width) * r.totalAV))
              focus(points.findLastIndex((point) => point.av <= av))
            }}
            onPointerDown={(e) => {
              const rect = e.currentTarget.getBoundingClientRect()
              focus(
                Math.max(
                  0,
                  points.findLastIndex(
                    (point) => point.av <= ((e.clientX - rect.left) / rect.width) * r.totalAV,
                  ),
                ),
              )
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') focus(Math.max(0, cursor - 1))
              else if (e.key === 'ArrowRight' || e.key === 'ArrowUp')
                focus(Math.min(points.length - 1, cursor + 1))
              else if (e.key === 'Home') focus(0)
              else if (e.key === 'End') focus(points.length - 1)
              else return
              e.preventDefault()
            }}
          >
            <svg viewBox="0 0 800 142" preserveAspectRatio="none" aria-hidden="true">
              {r.cycles.map(
                (_, i) =>
                  i % 2 === 1 && (
                    <rect
                      x={x(at[i])}
                      key={i}
                      width={x(at[i + 1] - at[i])}
                      height="136"
                      fill="var(--track)"
                    />
                  ),
              )}
              {r.transition && (
                <line
                  x1={x(r.transition.at)}
                  x2={x(r.transition.at)}
                  y1="0"
                  y2="136"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeDasharray="5 3"
                />
              )}
              <path d={line + ' V136 H0 Z'} fill="currentColor" fillOpacity=".06" />
              <path
                d="M0 136 H800"
                stroke="currentColor"
                strokeWidth="1.5"
                vectorEffect="non-scaling-stroke"
              />
              <path
                d={line}
                fill="none"
                stroke="currentColor"
                strokeWidth="2.25"
                strokeLinejoin="miter"
                vectorEffect="non-scaling-stroke"
              />
              {!individual && threshold && r.reachedAt != null && (
                <g stroke="var(--gravel)" strokeWidth="1.5" strokeDasharray="5 5">
                  <line x1={x(r.reachedAt)} x2={x(r.reachedAt)} y1="0" y2="136" />
                  <line x1="0" x2="800" y1={h(threshold)} y2={h(threshold)} />
                </g>
              )}
              {index != null && (
                <line
                  x1={x(selected.av)}
                  x2={x(selected.av)}
                  y1="0"
                  y2="136"
                  stroke="currentColor"
                  strokeDasharray="2 2"
                />
              )}
            </svg>
            {index != null && (
              <span
                className="chart-tip"
                style={{ left: Math.min(66, Math.max(34, (selected.av * 100) / r.totalAV)) + '%' }}
              >
                {describe(selected)}
              </span>
            )}
            <div aria-hidden="true" className={'axis' + (r.cycles.length > 5 ? ' dense' : '')}>
              {r.cycles.map((_, i) => (
                <span
                  key={i}
                  style={{
                    left: (at[i] / r.totalAV) * 100 + '%',
                    width: ((at[i + 1] - at[i]) / r.totalAV) * 100 + '%',
                  }}
                >
                  <span className="axis-name">Цикл </span>
                  {i + 1}
                  <span className="axis-range">
                    {' '}
                    · {fmt(at[i], 2)}–{fmt(at[i + 1], 2)}
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
      <div className="inline spread wrap legend">
        <span>
          {label}
          {energy ? ' · +' + fmt(max, 2) : metric !== 'damage' ? ' · до ' + fmt(max, 1) : ''}
        </span>
        {r.transition && <span>Волна 2 · {fmt(r.transition.at, 2)} AV</span>}
        <span>
          {energy
            ? 'Сверх лимита · ' + fmt(overflow, 2)
            : (p.enemy.sides || p.enemy.nextWave) &&
                (metric === 'sp' || (target < 0 && metric !== 'toughness'))
              ? 'Целей · ' + visible.length
              : subject.name + ' · ур. ' + subject.level}
        </span>
      </div>
    </section>
  )
}
