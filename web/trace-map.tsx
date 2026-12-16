import { useState } from 'react'
import {
  Activity,
  Bolt,
  Crosshair,
  Diamond,
  Gauge,
  Heart,
  LockKeyhole,
  Shield,
  ShieldCheck,
  Sparkles,
  Star,
  Zap,
} from 'lucide-react'
import { affinity } from '../shared/affinitive.js'
import { hasNovaflare, inactiveAt, traceLevel, traceCap } from '../shared/progression.js'
import { type Member, type Character, levels, statValue, stats, traceNames } from './domain'
import { Avatar, Check, Element, Numeric } from './ui'
import { skillTitle } from './art-data'
import { SkillArt } from './collection-art'
import './trace-map.css'

type Change = (part: Partial<Member>) => void
type Skill = keyof Member['skillLevels']
type Point = [number, number]
const slots: Record<Skill, Point> = {
  basic: [29, 30],
  skill: [71, 30],
  ult: [29, 70],
  talent: [71, 70],
  memo: [13, 50],
  memoTalent: [87, 50],
  elation: [13, 50],
}
const upper: Point[] = [
  [9, 14],
  [28, 8],
  [50, 13],
  [72, 8],
  [91, 14],
]
const minor: Point[] = [...upper, ...upper.map(([x, y]): Point => [x, 100 - y])]
const at = ([x, y]: Point) => ({ left: x + '%', top: y + '%' })
const symbols: Record<string, typeof Star> = {
  atkPct: Bolt,
  hpPct: Heart,
  defPct: Shield,
  spd: Gauge,
  effectHitRate: Crosshair,
  effectRes: ShieldCheck,
  critRate: Diamond,
  critDmg: Zap,
  breakEffect: Activity,
  elation: Sparkles,
}

export function Progression({ m, change }: { m: Member; change: Change }) {
  const ex = affinity(m.charId)
  return (
    <>
      <div className="hero-progress">
        <Numeric
          label="Уровень героя"
          min={70}
          max={80}
          value={m.level ?? 80}
          onChange={(level) =>
            level !== undefined && change({ level, inactiveTraces: inactiveAt(level, m.inactiveTraces) })
          }
        />
        <div>
          <span className="field">Эйдолон</span>
          <div className="rank-buttons" role="group" aria-label="Эйдолон">
            {levels(0, 6).map((n) => (
              <button key={n} aria-pressed={n === m.eidolon} onClick={() => change({ eidolon: n })}>
                E{n}
              </button>
            ))}
          </div>
        </div>
      </div>
      {ex && (
        <div>
          <Check
            label="Судьбоносный Эйдолон · EX1"
            checked={!!m.affinitive}
            onChange={(on) => change({ affinitive: on })}
          />
          <small>
            {m.affinitive == null ? 'Статус неизвестен, считаем выключенным. ' : ''}Не зависит от E0–E6.{' '}
            {ex.detail}
          </small>
        </div>
      )}
      {hasNovaflare(m.charId) && (
        <small>
          В расчёте действуют способности Novaflare. Проверьте, что в игре включено усиление героя.
        </small>
      )}
    </>
  )
}

export function TraceMap({ m, char, change }: { m: Member; char: Character; change: Change }) {
  const [selected, select] = useState<Skill>('skill')
  const [selectedMinor, focusMinor] = useState<number>()
  const keys = Object.keys(m.skillLevels) as Skill[]
  const closed = inactiveAt(m.level ?? 80, m.inactiveTraces)
  const label = (key: Skill) => {
    const bonus = Object.entries(char.levelBonuses).reduce(
      (sum, [rank, values]) => sum + (+rank <= m.eidolon ? (values[key] ?? 0) : 0),
      0,
    )
    return (m.skillLevels[key] ?? traceCap(key)) + (bonus ? ' + ' + bonus : '')
  }
  const points = char.minor.map(([key, v], i) => {
    const n = i + 1
    const enabled = traceLevel(n) <= (m.level ?? 80)
    const name =
      n + ' · ' + stats[key] + ' +' + statValue(key, v) + (enabled ? '' : ' · с ур. ' + traceLevel(n))
    return { key, n, name, enabled, checked: !closed.includes(n) }
  })
  const toggle = (n: number, on: boolean) => {
    focusMinor(n)
    change({ inactiveTraces: on ? closed.filter((x) => x !== n) : [...closed, n].sort((a, b) => a - b) })
  }
  const cap = traceCap(selected)
  return (
    <section className="trace-panel">
      <div className="trace-board" role="group" aria-label="Карта следов">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <circle cx="50" cy="50" r="28" />
          <circle cx="50" cy="50" r="40" />
          {keys.map((k) => (
            <line key={k} x1="50" y1="50" x2={slots[k][0]} y2={slots[k][1]} />
          ))}
          {minor.map(([x, y], i) => (
            <line
              key={i}
              x1={x === 50 ? 50 : x < 50 ? 29 : 71}
              y1={x === 50 ? 50 : y < 50 ? 30 : 70}
              x2={x}
              y2={y}
            />
          ))}
        </svg>
        <div className="trace-avatar">
          <Avatar id={m.charId} size={52} />
        </div>
        {keys.map((k) => (
          <button
            key={k}
            className="trace-skill"
            style={at(slots[k])}
            aria-label={traceNames[k] + ' · ' + label(k)}
            title={skillTitle(m.charId, k) ?? traceNames[k]}
            aria-pressed={selected === k}
            onClick={() => select(k)}
          >
            <SkillArt id={m.charId} skill={k} size={44} />
            <b>{label(k).replaceAll(' ', '')}</b>
          </button>
        ))}
        {points.map(({ key, n, name, checked, enabled }, i) => {
          const Icon = symbols[key]
          return (
            <label
              className="trace-minor"
              key={n}
              title={name}
              style={at(minor[i])}
              onPointerEnter={() => focusMinor(n)}
            >
              <input
                type="checkbox"
                aria-label={name}
                checked={checked}
                disabled={!enabled}
                onFocus={() => focusMinor(n)}
                onChange={(e) => toggle(n, e.target.checked)}
              />
              <span>
                {!enabled ? (
                  <LockKeyhole size={15} />
                ) : Icon ? (
                  <Icon size={16} />
                ) : (
                  <Element id={char.element} />
                )}
              </span>
            </label>
          )
        })}
      </div>
      <div className="trace-abilities">
        <div className="trace-labels" role="group" aria-label="Уровни следов">
          {keys.map((k) => (
            <button
              key={k}
              onClick={() => select(k)}
              aria-pressed={selected === k}
              value={m.skillLevels[k] ?? traceCap(k)}
            >
              <SkillArt id={m.charId} skill={k} size={30} />
              <span>
                {traceNames[k]}
                <small>{skillTitle(m.charId, k)}</small>
              </span>
              <b>{label(k)}</b>
            </button>
          ))}
        </div>
        <div>
          <p>{traceNames[selected]} · базовый уровень</p>
          <div className="rank-buttons" role="group" aria-label="Уровень навыка">
            {levels(1, cap).map((n) => (
              <button
                key={n}
                aria-label={'Уровень навыка ' + n}
                aria-pressed={n === (m.skillLevels[selected] ?? cap)}
                onClick={() => change({ skillLevels: { ...m.skillLevels, [selected]: n } })}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
        <small>После знака «+» показан бонус эйдолонов. Крупные пассивные следы считаются открытыми.</small>
      </div>
      <details className="trace-unlocked">
        <summary>Техника и крупные следы</summary>
        <div>
          {['technique', 'a2', 'a4', 'a6'].map((key, i) => (
            <div key={key} className="inline">
              <SkillArt id={m.charId} skill={key} size={38} />
              <div>
                <small>{i ? 'Возвышение ' + i * 2 : 'Техника'}</small>
                <b>{skillTitle(m.charId, key)}</b>
              </div>
            </div>
          ))}
        </div>
        <small>
          Крупные следы открыты после последнего возвышения по модели симулятора. Применение поддерживаемых
          техник задаётся в параметрах боя.
        </small>
      </details>
      <div className="trace-passives">
        <div className="inline spread wrap">
          <b>Малые следы · {10 - closed.length} из 10</b>
          <button
            className="link"
            onClick={() =>
              change({ inactiveTraces: (m.level ?? 80) < 80 ? inactiveAt(m.level!) : undefined })
            }
          >
            {(m.level ?? 80) < 80 ? 'Открыть доступные малые следы' : 'Открыть все малые следы'}
          </button>
        </div>
        <p role="status">
          {selectedMinor
            ? points[selectedMinor - 1].name + (closed.includes(selectedMinor) ? ' · закрыт' : ' · открыт')
            : 'Нажмите на малый узел, чтобы изменить бонус.'}
        </p>
        <details>
          <summary>Все бонусы и уровни открытия</summary>
          <div className="trace-bonuses">
            {points.map(({ n, name, enabled, checked }) => (
              <Check
                key={n}
                label={name}
                checked={checked}
                disabled={!enabled}
                onChange={(on) => toggle(n, on)}
              />
            ))}
          </div>
          <small>
            Узлы 201–210 соответствуют stat_1…stat_10 в HSR Scanner. Модель предполагает последнее возвышение.
            При повышении уровня до 75 и 80 новые следы включаются вручную.
          </small>
        </details>
      </div>
    </section>
  )
}
