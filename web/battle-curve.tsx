import { useState } from 'react'
import { ArrowDownRight } from 'lucide-react'
import { directCredit } from './inbound-report'
import { fmt, hero, type Catalog, type Report, type Profile } from './domain'
import { reportFoes } from '../shared/legion.js'
import { cycleEnds } from '../shared/objective.js'
import { Segments } from './ui'

const metrics = { damage: 'Урон', sp: 'Очки навыков', toughness: 'Стойкость' }
const waveMetrics = { ...metrics, sp: 'ОН', defeats: 'Победы' }
type Metric = keyof typeof waveMetrics | 'energy'
const labels = {
  damage: 'Накопленный урон',
  energy: 'Энергия от ударов',
  sp: 'Очки навыков',
  toughness: 'Стойкость основной цели',
  defeats: 'Побеждено врагов',
}
const colors = {
  energy: '#f5cf77',
  damage: '#72e8c7',
  sp: '#b9a6ff',
  toughness: '#efad79',
  defeats: '#84bafa',
}

export function BattleCurve({
  r,
  p,
  c,
  inspect,
}: {
  r: Report
  p: Profile
  c: Catalog
  inspect: () => void
}) {
  const [view, select] = useState<Metric>(r.reinforcements ? 'defeats' : 'damage')
  const [recipient, show] = useState('')
  const attacks = r.timeline.filter((e) => e.incoming?.length && !e.enemyMove?.charmed).length
  const metric =
    (view === 'defeats' && !r.reinforcements) || (view === 'energy' && !attacks) ? 'damage' : view
  const energy = metric === 'energy'
  const unit = r.byMember.find((m) => m.charId === recipient)
  const credits = r.byMember.reduce((sum, m) => sum + (m.enemyEnergy?.credited ?? 0), 0)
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
  const color = colors[metric]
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
  return (
    <>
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
              points.findLastIndex((point) => point.av <= ((e.clientX - rect.left) / rect.width) * r.totalAV),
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
          <defs>
            <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity=".35" />
              <stop offset="100%" stopColor={color} stopOpacity=".01" />
            </linearGradient>
          </defs>
          {[13, 54, 95, 136].map((y) => (
            <line
              key={y}
              x1="0"
              x2="800"
              y1={y}
              y2={y}
              stroke="#93a5b5"
              strokeOpacity=".13"
              strokeDasharray="3 5"
            />
          ))}
          {r.transition && (
            <line
              x1={x(r.transition.at)}
              x2={x(r.transition.at)}
              y1="0"
              y2="136"
              stroke="#efad79"
              strokeWidth="1.5"
              strokeDasharray="5 3"
            />
          )}
          {r.cycles.map((_, i) =>
            i === 0 ? null : (
              <line
                key={i}
                x1={x(at[i])}
                x2={x(at[i])}
                y1="0"
                y2="136"
                stroke="#9dadbf"
                strokeOpacity=".32"
                strokeDasharray="4 4"
              />
            ),
          )}
          <path d={line + ' V136 H0 Z'} fill="url(#fill)" />
          <path
            d={line}
            fill="none"
            stroke={color}
            strokeWidth="2.25"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          {!individual && threshold && r.reachedAt != null && (
            <g stroke="#efad79" strokeWidth="1.5" strokeDasharray="5 5">
              <line x1={x(r.reachedAt)} x2={x(r.reachedAt)} y1="0" y2="136" />
              <line x1="0" x2="800" y1={h(threshold)} y2={h(threshold)} />
            </g>
          )}
          {index != null && <line x1={x(selected.av)} x2={x(selected.av)} y1="0" y2="136" stroke="#d6fdf5" />}
        </svg>
        {index != null && (
          <span
            className="chart-tip"
            style={{ left: Math.min(80, Math.max(20, (selected.av * 100) / r.totalAV)) + '%' }}
          >
            {describe(selected)}
          </span>
        )}
        <div className={'axis' + (at.length > 6 ? ' dense' : '')}>
          {at.map((t, i) => (
            <span
              key={t}
              data-last={t === r.totalAV}
              data-even={i % 2 === 0}
              style={{
                left: (100 * t) / r.totalAV + '%',
                transform: 'translateX(' + (t === 0 ? 0 : t === r.totalAV ? -100 : -50) + '%)',
              }}
            >
              {fmt(t)}
              {t === r.totalAV ? ' AV' : ''}
            </span>
          ))}
        </div>
      </div>
      <div className="inline spread wrap legend">
        <span>
          <i style={{ background: color }} />
          {label}
          {energy ? ' · +' + fmt(max, 2) : metric !== 'damage' ? ' · до ' + fmt(max, 1) : ''}
        </span>
        {r.transition && (
          <span>
            <i style={{ background: '#efad79' }} />
            Волна 2 · {fmt(r.transition.at, 2)} AV
          </span>
        )}
        <span>
          {energy
            ? 'Сверх лимита · ' + fmt(overflow, 2)
            : (p.enemy.sides || p.enemy.nextWave) &&
                (metric === 'sp' || (target < 0 && metric !== 'toughness'))
              ? 'Целей · ' + visible.length
              : subject.name + ' · ур. ' + subject.level}
        </span>
      </div>
      <div className="curve-select">
        <Segments
          value={metric}
          choices={attacks ? { ...choices, energy: 'Энергия' } : choices}
          onChange={(v) => {
            select(v)
            focus(null)
          }}
        />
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
        {attacks > 0 && (
          <button className="link inline incoming-jump" onClick={inspect}>
            <span>Атаки противников · {attacks}</span>
            <span>+{fmt(credits, 2)} энергии</span>
            <ArrowDownRight size={15} />
          </button>
        )}
      </div>
    </>
  )
}
