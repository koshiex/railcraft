import { useState, type ReactNode } from 'react'
import { ArrowUpRight } from 'lucide-react'
import { cycleEnd, compareOutcomes, rankingScore } from '../shared/objective.js'
import { coneLevel } from '../shared/progression.js'
import { hasScriptedAttacks } from '../shared/formation.js'
import {
  type Catalog,
  type Member,
  type Profile,
  type Ranked,
  type Row,
  fmt,
  hero,
  dreamWarning,
  lethalText,
} from './domain'
import { cycleText } from './labels'
import { timeLabel } from './objective'
import { Paired } from './paired'
import type { Variant } from './loadouts'
import type { GearMode } from './gear-menu'

type Candidate = Ranked['rows'][number]
type Option = Variant & { team?: Member[] }
type Props = {
  c: Catalog
  p: Profile
  slot: number
  mode: GearMode
  base: Candidate
  rows: Candidate[]
  variants: Option[]
  details: (row: Candidate, variant?: Option) => ReactNode
  profileAt: (index: number) => Profile
  apply: (profile: Profile) => void
  more?: () => void
}

function signed(value: number, digits = 1) {
  return (value < 0 ? '−' : value > 0 ? '+' : '') + fmt(Math.abs(value), digits)
}

export function percentChange(delta: number | null) {
  return delta == null ? '—' : signed(delta, 2) + '%'
}

function Difference({ row, base }: { row: Row; base: Row }) {
  const { delta, difference } = row
  const width = Math.min(50, Math.abs(delta ?? 0) * 2) + '%'
  return (
    <div className="gear-change">
      <span className="gear-gauge" aria-hidden="true">
        <i style={difference < 0 ? { right: '50%', width } : { left: '50%', width }} />
      </span>
      <b>
        {difference > 0 ? '▲ ' : difference < 0 ? '▼ ' : ''}
        {percentChange(delta)}
      </b>
      <span className="gear-delta">
        {signed(difference)}
        {row.reinforcements && ' HP'}
      </span>
      {row.reachedAt != null && base.reachedAt != null && (
        <span className="gear-time">{signed(row.reachedAt - base.reachedAt, 2)} AV</span>
      )}
    </div>
  )
}

function danger(c: Catalog, row: Row) {
  return row.dreamWipe != null
    ? dreamWarning(row.dreamWipe)
    : row.firstLethal
      ? lethalText(c, row.firstLethal)
      : null
}

function coneName(c: Catalog, m: Member) {
  const cone = m.lightcone
  if (!cone) return 'Без конуса'
  const level = m.coneSource || cone.level ? ' · ' + coneLevel(cone) : ''
  return '«' + c.lightcones.find((l) => l.id === cone.id)!.name + '» S' + cone.superimposition + level
}

function Summary({
  c,
  winner,
  base,
  title,
  attacks,
}: {
  c: Catalog
  attacks: boolean
  winner: Candidate
  base: Candidate
  title: string
}) {
  const risk = danger(c, winner)
  const time = winner.reachedAt
  const left =
    time == null
      ? percentChange(winner.delta)
      : winner.spentCycles != null
        ? cycleText(winner.spentCycles)
        : fmt(time, 2) + ' AV'
  return (
    <section className="gear-verdict" aria-label="Вывод">
      <strong>{left}</strong>
      <div>
        <b>{winner.index < 0 ? 'Текущая сборка остаётся первой' : title + ' — лучший вариант'}</b>
        <p>
          {time === null && 'Цель не достигнута. '}
          {winner.index >= 0 &&
            (winner.rotation === base.rotation ? 'Ротация не меняется. ' : 'Ротация меняется. ')}
          {risk ? (
            <span className="gear-danger">{risk}</span>
          ) : attacks ? (
            'Все герои живы.'
          ) : (
            'Выживание не проверялось.'
          )}
        </p>
      </div>
    </section>
  )
}

function compareCount(current: number, value: number) {
  return current === value ? fmt(value) + ' · как сейчас' : fmt(current) + ' → ' + fmt(value)
}

// Count actual casts, including bonus and enhanced skills. Turns can include basics.
function skills(row: Row) {
  return row.rotation.split(' ').filter((token) => token.startsWith('E')).length
}

export function GearRanking({
  c,
  p,
  slot,
  mode,
  base,
  rows,
  variants,
  details,
  profileAt,
  apply,
  more,
}: Props) {
  const [choice, select] = useState<number>()
  const member = p.team[slot]
  const name = hero(c, member.charId).name
  const isCone = mode === 'cones'
  const winner = rows[0]
  // A filter can remove the selected candidate. Do not silently arm a different replacement.
  const current = choice == null ? winner : (rows.find((r) => r.index === choice) ?? base)
  const attacks = p.enemy.incoming
    ? p.enemy.mode !== 'broken' || (!!p.enemy.nextWave && p.enemy.nextWave.mode !== 'broken')
    : hasScriptedAttacks(p.enemy)
  const selected = variants[current.index]
  const title = (row: Candidate) => {
    const v = variants[row.index]
    return isCone ? coneName(c, v?.m ?? member) : (v?.label ?? 'Исходная сборка')
  }
  const limit = cycleEnd(p.battle.cycles - 1)
  const risk = danger(c, current)
  const worse =
    compareOutcomes(
      current.reachedAt,
      base.reachedAt,
      rankingScore(current),
      rankingScore(base),
      current.spentCycles,
      base.spentCycles,
    ) > 0
  const active = selected?.m.lightcone
  const before = member.lightcone
  const sameCone = active && before && active.id === before.id && coneLevel(active) === coneLevel(before)
  const coneChange = sameCone
    ? 'S' + before.superimposition + ' → S' + active.superimposition
    : selected
      ? title(base) + ' → ' + title(current)
      : title(base)
  const applyText =
    worse || risk
      ? 'Применить всё равно'
      : sameCone
        ? 'Применить: конус ' + name + ' → S' + active.superimposition
        : 'Применить: ' + title(current)
  return (
    <div className="gear-ranking" data-cones={isCone}>
      {rows.length > 1 && (
        <Summary c={c} winner={winner} title={title(winner)} base={base} attacks={attacks} />
      )}
      <div className="gear-table-container" tabIndex={isCone && rows.length > 4 ? 0 : undefined}>
        <table className="gear-table" aria-label={isCone ? 'Сравнение конусов' : 'Сравнение вариантов'}>
          <thead>
            <tr>
              <th scope="col">{isCone ? 'Конус · ' + name : 'Вариант'}</th>
              <th scope="col">
                {base.reinforcements
                  ? 'Снято HP'
                  : base.reachedAt !== undefined
                    ? 'Время и урон'
                    : 'Урон отряда, ' + fmt(limit) + ' AV'}
              </th>
              <th scope="col">Разница с текущей</th>
              <th scope="col" aria-label="Действия" />
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const v = variants[row.index]
              const chosen = current === row
              const warning = danger(c, row)
              const label = title(row)
              return (
                <tr
                  key={row.index}
                  className="candidate"
                  data-base={!v}
                  data-selected={chosen}
                  data-risk={!!warning}
                  data-loss={row.difference < 0}
                  style={{ order: v ? i : -2 }}
                >
                  <th scope="row">
                    <b>{label}</b>
                    {!v && <span className="micro"> · сейчас</span>}
                    {warning && <small className="gear-danger">{warning}</small>}
                    {!isCone && details(row, v)}
                  </th>
                  <td className="num">
                    {row.reachedAt !== undefined && (
                      <strong data-testid="target-av">{timeLabel(row.reachedAt, row.spentCycles)}</strong>
                    )}
                    <b>
                      {fmt(rankingScore(row), isCone ? 1 : 0)}
                      {row.reinforcements ? ' HP' : ''}
                    </b>
                    {row.reinforcements && (
                      <small>
                        Побеждено {row.reinforcements.defeats} · полный урон {fmt(row.total)}
                      </small>
                    )}
                  </td>
                  <td>
                    {v ? (
                      <Difference row={row} base={base} />
                    ) : (
                      <span className="gear-reference">База для сравнения</span>
                    )}
                  </td>
                  <td className="gear-buttons">
                    <button
                      className="gear-pick"
                      aria-pressed={chosen}
                      aria-label={(chosen ? 'Выбрано' : 'Выбрать') + ' · ' + label}
                      aria-controls="gear-selected"
                      onClick={(event) => {
                        select(row.index)
                        const target = event.currentTarget.closest('tr')
                        if (matchMedia('(max-width: 760px)').matches && v) {
                          requestAnimationFrame(() => target?.scrollIntoView({ block: 'center' }))
                        }
                      }}
                    >
                      {chosen ? 'Выбрано' : 'Выбрать'}
                    </button>
                    {!isCone && v && (
                      <button className="link" onClick={() => apply(profileAt(row.index))}>
                        Применить
                      </button>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {more && (
        <button className="link gear-more" onClick={more}>
          Показать ещё <ArrowUpRight />
        </button>
      )}
      <section className="gear-selection" id="gear-selected" aria-label="Выбранная сборка">
        <div className="gear-selected" style={{ order: selected ? rows.indexOf(current) : -2 }}>
          <div className="gear-explain">
            <div className="micro">Выбрано</div>
            <h2 aria-live="polite">
              {selected
                ? isCone && sameCone
                  ? title(base) + ' → S' + active.superimposition
                  : title(current)
                : 'Текущая сборка'}
            </h2>
            <p>
              {selected
                ? signed(current.difference) +
                  (current.reinforcements ? ' HP' : ' урона отряда') +
                  (current.delta == null ? '' : ', ' + percentChange(current.delta) + ' к текущей сборке') +
                  '.'
                : fmt(rankingScore(base), 1) +
                  (base.reinforcements ? ' HP' : ' урона') +
                  '. От этой сборки считаются все разницы.'}
              {current.reachedAt !== undefined && ' ' + timeLabel(current.reachedAt, current.spentCycles)}
            </p>
            {isCone && (
              <details key={current.index} className="gear-facts">
                <summary>{selected?.label ?? 'Исходная сборка'} · детали</summary>
                {details(current, selected)}
              </details>
            )}
          </div>
          <dl className="gear-stats">
            {isCone && (
              <div>
                <dt>Конус · {name}</dt>
                <dd>{coneChange}</dd>
              </div>
            )}
            <div>
              <dt>Навыки · {hero(c, selected?.m.charId ?? member.charId).name}</dt>
              <dd>{compareCount(skills(base), skills(current))}</dd>
            </div>
            <div>
              <dt>Сверхспособности</dt>
              <dd>{compareCount(base.ults, current.ults)}</dd>
            </div>
            <div>
              <dt>Выживание</dt>
              <dd className={risk ? 'gear-danger' : ''}>{risk ?? (attacks ? 'все живы' : 'без атак')}</dd>
            </div>
          </dl>
          {selected && (
            <Paired
              key={current.index}
              profile={p}
              source="picked"
              apply={apply}
              entries={[
                { name: 'Текущая сборка', team: p.team, baseline: base.total },
                { name: selected.label, team: profileAt(current.index).team, baseline: current.total },
              ]}
            />
          )}
        </div>
        {isCone && selected && (
          <div className="gear-apply">
            <button className="primary" onClick={() => apply(profileAt(current.index))}>
              {applyText}
            </button>
            <small>
              {risk ? 'Есть риск для отряда. ' : worse ? 'Вариант уступает текущему. ' : ''}
              Заменит конус и пересчитает бой. Сохранить вариант можно отдельно.
            </small>
          </div>
        )}
      </section>
    </div>
  )
}
