import { useEffect, useMemo, useRef, useState } from 'react'
import {
  type Profile,
  type Catalog,
  type Inventory,
  type Ranked,
  type Row,
  request,
  lethalText,
  slots,
  fmt,
  hero,
  writeFile,
  errorText,
  diff,
} from './domain'
import type { Variant } from './loadouts'
import type { Limits } from './screen'
import { meets } from './sheets'
import { rankingScore } from '../shared/objective.js'
import { Notice } from './ui'
import { timeLabel } from './objective'
import {
  scenarioPlan,
  resolvePair,
  evaluateSensitivity,
  summarize,
  outcome,
  difference,
  type Observation,
} from './sensitivity'

type Props = {
  p: Profile
  c: Catalog
  slot: number
  inventory: Inventory
  choices: Variant[]
  limits: Limits
  apply: (p: Profile) => void
}
type Plan = ReturnType<typeof scenarioPlan>
function resultsLabel(c: Catalog, row: Row) {
  return (
    fmt(rankingScore(row), 1) +
    (row.reinforcements ? ' HP' : '') +
    (row.reachedAt !== undefined ? ' · ' + timeLabel(row.reachedAt, row.spentCycles) : '') +
    (row.firstLethal ? ' · ' + lethalText(c, row.firstLethal) : '')
  )
}
function Cases({
  p,
  c,
  slot,
  plan,
  choice,
  rows,
  limits,
  apply,
}: Omit<Props, 'choices' | 'inventory'> & { plan: Plan; choice: Variant; rows: Observation[] }) {
  const [index, setIndex] = useState(0)
  const selected = rows[index]
  const { profile, variant } = resolvePair(p, slot, choice.m, plan, selected.scenario)
  const swapped = { ...profile, team: profile.team.with(slot, variant) }
  const { wins, ties, losses, flips } = summarize(rows)
  const unsafe = rows.filter((row) => row.base.firstLethal || row.swap.firstLethal).length
  const failed = rows.filter((row) => !meets(row.swap, limits.minimum, limits.maximum)).length
  const winner = (row: Observation) =>
    outcome(row) > 0 ? 'выигрывает замена' : outcome(row) < 0 ? 'выигрывает исходная' : 'ничья'
  const delta = (row: Observation) =>
    diff(rankingScore(row.base) ? (difference(row) * 100) / rankingScore(row.base) : null)
  return (
    <div className="stack" data-testid="speed-result">
      <Notice alert={flips}>
        <b>
          {flips
            ? 'При другой скорости лидер меняется.'
            : (wins && ties) || (losses && ties)
              ? 'В части сценариев сборки равны.'
              : ties === rows.length
                ? 'Во всех проверенных сценариях ничья.'
                : wins
                  ? 'Во всех проверенных сценариях выигрывает замена.'
                  : 'Во всех проверенных сценариях выигрывает исходная сборка.'}
        </b>
        <div>
          {plan.exhaustive
            ? 'Все ' +
              rows.length +
              ' ' +
              (new Intl.PluralRules('ru').select(rows.length) === 'few' ? 'сценария' : 'сценариев')
            : 'Выборка из ' + rows.length + ' сценариев'}
          . Победы замены · {wins}, исходной · {losses}, ничьи · {ties}.
        </div>
      </Notice>
      {unsafe > 0 && (
        <small className="bad">
          Нехватка HP хотя бы у одной сборки · {unsafe} из {rows.length} сценариев. Такие бои участвуют в
          сравнении.
        </small>
      )}
      {failed > 0 && (
        <Notice alert>
          При скрытой скорости замена выходит за указанные пороги. Таких сценариев · {failed}.
        </Notice>
      )}
      <small>
        Сравнение по цели боя. Разница в процентах относится к урону
        {selected.swap.reinforcements ? ' по HP' : ''}. Число побед в выборке не оценивает вероятность исхода.
      </small>
      <label className="field">
        Сценарий для разбора
        <select value={index} onChange={(e) => setIndex(+e.target.value)}>
          {rows.map((r, i) => (
            <option key={i} value={i}>
              {i + 1} · {winner(r)} · {delta(r)}
            </option>
          ))}
        </select>
      </label>
      {flips && (
        <div className="inline wrap">
          <button className="link" onClick={() => setIndex(rows.findIndex((r) => outcome(r) > 0))}>
            Где лучше замена
          </button>
          <button className="link" onClick={() => setIndex(rows.findIndex((r) => outcome(r) < 0))}>
            Где лучше исходная
          </button>
        </div>
      )}
      <div>
        {plan.variables.map((v, i) => {
          const x = v.values[selected.scenario[i]].spd
          const old = v.values[v.current].spd
          return (
            <small key={v.id} className="inline spread wrap">
              <span>
                {hero(c, v.hero).name} · {slots[v.slot]}
                {!v.inSwap ? ' · исходная' : !v.inBase ? ' · замена' : ''}
              </span>
              <b className={x !== old ? 'num good' : 'num'}>
                {x !== old ? '+' + fmt(old, 1) + ' → ' : ''}+{fmt(x, 1)}
              </b>
            </small>
          )
        })}
      </div>
      <div className="stack">
        <b>Исходная · {resultsLabel(c, selected.base)}</b>
        <b>С заменой · {resultsLabel(c, selected.swap)}</b>
        <small>
          Скачайте обе сборки с выбранными значениями для повтора боя. Кнопка разбора заменит текущий отряд.
        </small>
        <div className="inline wrap">
          <button className="ghost small" onClick={() => writeFile('railcraft-speed-original', profile)}>
            Исходная · JSON
          </button>
          <button className="ghost small" onClick={() => writeFile('railcraft-speed-swap', swapped)}>
            С заменой · JSON
          </button>
          <button className="link" onClick={() => apply(swapped)}>
            Разобрать бой с заменой
          </button>
        </div>
      </div>
    </div>
  )
}
export function Sensitivity({ p, c, slot, inventory, choices, limits, apply }: Props) {
  const [index, select] = useState(0)
  const [budget, setBudget] = useState(64)
  const [answers, setAnswers] = useState<Observation[]>()
  const [progress, setProgress] = useState<number>()
  const [error, setError] = useState('')
  const current = useRef<AbortController | null>(null)
  useEffect(() => () => current.current?.abort(), [])
  const choice = choices[index]
  const plan = useMemo(
    () => scenarioPlan(p, slot, choice.m, inventory, budget),
    [p, slot, choice.m, inventory, budget],
  )
  function clear() {
    current.current?.abort()
    current.current = null
    setAnswers(undefined)
    setProgress(undefined)
    setError('')
  }
  async function compare() {
    clear()
    const control = new AbortController()
    current.current = control
    setProgress(0)
    try {
      const rows = await evaluateSensitivity(
        p,
        slot,
        choice.m,
        plan,
        control.signal,
        (input) => request<Ranked>('rank', input, control.signal),
        setProgress,
      )
      if (!control.signal.aborted) setAnswers(rows)
    } catch (e) {
      if (!control.signal.aborted) {
        control.abort()
        setError(errorText(e))
      }
    } finally {
      if (current.current === control) {
        current.current = null
        setProgress(undefined)
      }
    }
  }
  return (
    <details className="expand">
      <summary>Влияние скрытой скорости</summary>
      <div className="stack">
        <small>
          Сканер сохраняет целую часть скорости. Проверим, может ли из-за десятых измениться выбор между двумя
          сборками. Одна вещь получает одинаковое значение в обеих.
        </small>
        <label className="field">
          Альтернатива из рейтинга
          <select
            value={index}
            onChange={(e) => {
              clear()
              select(+e.target.value)
            }}
          >
            {choices.map((v, i) => (
              <option key={i} value={i}>
                {i + 1} · {v.label}
              </option>
            ))}
          </select>
        </label>
        {!plan.variables.length ? (
          <small>
            На выбранных вещах и у союзников нет неоднозначных значений скорости из файла, влияющих на панель.
          </small>
        ) : (
          <>
            <div className="inline spread wrap">
              <label className="field">
                Лимит сценариев
                <select
                  value={budget}
                  onChange={(e) => {
                    clear()
                    setBudget(+e.target.value)
                  }}
                >
                  {[16, 32, 64, 128, 256].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <small>
                Вещей с разбросом · {plan.variables.length} · сценариев {plan.scenarios.length} из{' '}
                {BigInt(plan.total).toLocaleString('ru-RU')}
              </small>
            </div>
            {!plan.exhaustive && (
              <small>
                Проверим исходные значения, обе границы и часть смешанных сочетаний. Лидер может измениться за
                пределами выборки.
              </small>
            )}
            <div className="inline wrap">
              {progress === undefined ? (
                <button className="ghost" onClick={compare}>
                  Проверить замену
                </button>
              ) : (
                <>
                  <button className="ghost" onClick={clear}>
                    Отмена
                  </button>
                  <small role="status">
                    Готово пар · {progress} из {plan.scenarios.length}
                  </small>
                </>
              )}
            </div>
            {error && <Notice alert>{error}</Notice>}
            {answers && (
              <Cases
                p={p}
                c={c}
                slot={slot}
                choice={choice}
                plan={plan}
                rows={answers}
                limits={limits}
                apply={apply}
              />
            )}
          </>
        )}
      </div>
    </details>
  )
}
