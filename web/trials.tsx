import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Dices, Download } from 'lucide-react'
import {
  errorText,
  fmt,
  percent,
  request,
  writeFile,
  type Catalog,
  type Profile,
  type Report,
} from './domain'
import { guardFields, Notice, Numeric } from './ui'
import { EnergySeries } from './energy-series'
import { AttackLedger } from './attack-energy'
import { recipientName } from './domain'
import { GoalSeries } from './objective'

import { type Series, withoutLethal, checkReplay } from './series'
function Distribution({ s }: { s: Series }) {
  const [goal, setGoal] = useState<number | undefined>()
  const counts = s.histogram.map((b) => b.count)
  const peak = Math.max(...counts)
  const [selected, setSelected] = useState(counts.indexOf(peak))
  const range = (b: Series['histogram'][number]) =>
    b.from === b.to ? fmt(b.to, 2) : fmt(b.from, 2) + ' – ' + fmt(b.to, 2)
  const bin = s.histogram[selected]
  const achieved = goal === undefined ? null : s.totals.filter((t) => t >= goal).length
  return (
    <>
      <div className="trial-stats">
        {Object.entries({
          Среднее: s.mean,
          Медиана: s.p50,
          'Разброс (σ)': s.deviation,
          'Нижние 10%': s.p10,
          'Верхние 10%': s.p90,
          'Ошибка среднего': s.standardError,
        }).map(([label, n]) => (
          <div key={label}>
            <small>{label}</small>
            <b className="num">{fmt(n, 1)}</b>
          </div>
        ))}
      </div>
      <div>
        <div className="inline spread wrap">
          <b className="num">{range(bin)}</b>
          <small>
            {bin.count} из {s.iterations} · {percent(bin.count / s.iterations)}
          </small>
        </div>
        <div role="group" aria-label="Распределение урона" className="histogram">
          {s.histogram.map((b, i) => (
            <button
              key={i}
              aria-label={range(b) + ' урона, боёв ' + b.count}
              aria-pressed={selected === i}
              onClick={() => setSelected(i)}
              onFocus={() => setSelected(i)}
              onPointerEnter={() => setSelected(i)}
            >
              <span style={{ height: (100 * b.count) / peak + '%' }} />
            </button>
          ))}
        </div>
        <div className="inline spread wrap">
          <small>Мин. {fmt(s.totals[s.minimum])}</small>
          <small>Макс. {fmt(s.totals[s.maximum])}</small>
        </div>
      </div>
      <div className="trial-goal">
        <Numeric
          label="Порог урона в серии"
          hint="Введите урон"
          value={goal}
          min={0}
          max={1e12}
          step={0.01}
          onChange={setGoal}
        />
        <div>
          <small>Не ниже порога</small>
          <strong className="good" aria-live="polite">
            {achieved === null
              ? '—'
              : achieved + ' из ' + s.iterations + ' · ' + percent(achieved / s.iterations, 2)}
          </strong>
        </div>
      </div>
      <p>
        Вариантов ротации — {s.rotations}. В {s.fallback} из {s.iterations} боёв пришлось заменить или
        дополнить запланированное автоматическое действие. Границы средних 80% зависят от числа боёв. Ошибка
        среднего оценивает только шум выборки.
      </p>
    </>
  )
}

function HitCounts({ s, c }: { s: Series; c: Catalog }) {
  const total = s.incoming?.reduce((n, t) => n + t.direct, 0)
  if (!total) return <small>За серию не было прямых атак с выбором цели.</small>
  return (
    <section aria-label="Входящие удары в серии">
      <h4>Атаки противника · {fmt(total)}</h4>
      <p>
        Доля прямых попаданий за все бои. Каждый отскок учитывается отдельно. Удары по всему отряду сюда не
        входят.
      </p>
      <div className="target-receipt">
        {s.incoming!.map((row) => (
          <div key={row.charId}>
            <b>{recipientName(c, row.charId)}</b>
            <span>
              {percent(row.direct / total)} · {fmt(row.direct)} прямых
            </span>
            <small>По соседству · {fmt(row.adjacent)}</small>
          </div>
        ))}
      </div>
    </section>
  )
}
type Props = {
  c: Catalog
  p: Profile
  baseline: number
  renderFight: (r: Report, close: () => void) => ReactNode
}
export function Trials({ c, p, baseline, renderFight }: Props) {
  const [iterations, setIterations] = useState(256)
  const [seed, setSeed] = useState(20261214)
  const [series, setSeries] = useState<Series>()
  const [number, setNumber] = useState(1)
  const [fight, setFight] = useState<Report>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const task = useRef<AbortController | null>(null)
  useEffect(() => () => task.current?.abort(), [])
  function cancel() {
    task.current?.abort()
    task.current = null
    setBusy(false)
  }
  async function start(index?: number) {
    const controller = new AbortController()
    task.current?.abort()
    task.current = controller
    setError('')
    setBusy(true)
    try {
      if (index === undefined) {
        setSeries(undefined)
        const data = await request<Series>('trials', { profile: p, seed, iterations }, controller.signal)
        if (data.baseline !== baseline)
          throw new Error('Модель изменилась. Обновите основной расчёт и повторите серию.')
        if (!controller.signal.aborted) {
          setSeries(data)
          setNumber(1)
        }
      } else if (series) {
        const data = await request<Report>(
          'attempt',
          { profile: p, seed: series.seed, index },
          controller.signal,
        )
        checkReplay(data, series, index)
        if (!controller.signal.aborted) {
          setNumber(index + 1)
          setFight(data)
        }
      }
    } catch (e) {
      if (!controller.signal.aborted) setError(errorText(e))
    } finally {
      if (task.current === controller) {
        task.current = null
        setBusy(false)
      }
    }
  }
  return (
    <details className="card disclosure">
      <summary>
        <span>
          <Dices />
          Серия боёв
        </span>
        <span className="muted">
          {series ? fmt(series.iterations) + ' боёв' : 'Монте-Карло'}
          <ChevronDown />
        </span>
      </summary>
      <div className="prose">
        <p>
          Каждый бой заново расходует энергию и очки навыков. Автоматическая стратегия берёт за основу ротацию
          из отчёта, ручные правила учитывают ситуацию в бою.
        </p>
        <p>
          {p.options.critMode === 'expected'
            ? 'Критические попадания разыгрываются отдельно.'
            : 'Сохранён выбранный режим фиксированных критов.'}{' '}
          Модель разыгрывает некоторые случайные эффекты, среди них бонус-атаки Доктора Рацио и Яньцина,
          возврат очка Брони E1, кости Цинцюэ, подарки Искры и шанс ящика Волка. Остальные условия могут быть
          фиксированными. Начальное число позволяет повторить серию в этой версии Railcraft.
        </p>
        <div className="prose" onClickCapture={guardFields}>
          <fieldset disabled={busy} className="fields two trial-controls">
            <Numeric
              label="Начальное число"
              value={seed}
              min={0}
              max={4294967295}
              onChange={(v) => {
                setSeed(v!)
                setSeries(undefined)
              }}
            />
            <label className="field">
              Число боёв
              <select
                value={iterations}
                onChange={(e) => {
                  setIterations(+e.target.value)
                  setSeries(undefined)
                }}
              >
                {[8, 16, 32, 64, 128, 256, 512].map((n) => (
                  <option value={n} key={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          </fieldset>
          <div className="inline wrap">
            {busy ? (
              <>
                <button className="ghost" onClick={cancel}>
                  Отмена
                </button>
                <span role="status">Расчёт…</span>
              </>
            ) : (
              <button className="primary" onClick={() => start()}>
                Запустить серию
              </button>
            )}
            {series && (
              <button className="link" onClick={() => writeFile('railcraft-series', { profile: p, series })}>
                <Download />
                Серия JSON
              </button>
            )}
          </div>
        </div>
        {error && <Notice alert>{error}</Notice>}
        {series && (
          <>
            {series.reinforcements && (
              <div className="stack">
                <strong>Побеждено в среднем · {fmt(series.reinforcements.meanDefeats, 2)}</strong>
                <span>Снято HP в среднем · {fmt(series.reinforcements.meanEffective, 1)}</span>
                {series.reinforcements.meanRemovedHP != null &&
                  series.reinforcements.meanRemovedHP !== series.reinforcements.meanEffective && (
                    <small>
                      В зачёт с учётом прочих потерь · {fmt(series.reinforcements.meanRemovedHP, 1)} HP в
                      среднем
                    </small>
                  )}
                <small>Распределение ниже показывает полный урон до окончания боя, включая избыток.</small>
              </div>
            )}
            <Distribution s={series} />
            {series.enemyEnergy && (
              <AttackLedger
                iterations={series.iterations}
                c={c}
                rows={series.enemyEnergy.map((t) => ({ charId: t.charId, enemyEnergy: t }))}
              />
            )}
            {!!series.energyRuns?.length && (
              <EnergySeries c={c} runs={series.energyRuns} busy={busy} open={start} />
            )}
            {series.incoming && <HitCounts s={series} c={c} />}
            {series.dreamWipe && (
              <Notice alert>
                Мем захватил весь отряд в {series.dreamWipe.length} из {series.iterations} боёв.
                <button className="ghost" disabled={busy} onClick={() => start(series.dreamWipe![0])}>
                  Показать захват
                </button>
              </Notice>
            )}
            {series.lethal && (
              <div className="stack">
                <strong>
                  Не хватило HP · {series.lethal.length} из {series.iterations} (
                  {percent(series.lethal.length / series.iterations)})
                </strong>
                {!!series.lethal.length && series.reachedAt && (
                  <b>
                    Цель без нехватки HP · {withoutLethal(series)} из {series.iterations}
                  </b>
                )}
                <small>
                  Хотя бы у одного героя закончились HP после учтённых способов спасения. Доля зависит от
                  модели защиты и не равна вероятности поражения.
                </small>
                {!!series.lethal.length && (
                  <button className="ghost" disabled={busy} onClick={() => start(series.lethal![0])}>
                    Показать бой с нехваткой HP
                  </button>
                )}
              </div>
            )}
            {series.reachedAt && (
              <GoalSeries
                times={series.reachedAt}
                spent={series.spentCycles}
                victories={series.reinforcements?.goal}
                target={series.targetDamage}
                cycles={p.battle.cycles}
                open={(index) => start(index)}
                busy={busy}
              />
            )}
            <div className="inline wrap">
              <button className="ghost" disabled={busy} onClick={() => start(series.minimum)}>
                {series.reinforcements ? 'Минимум урона' : 'Худший бой'}
              </button>
              <button className="ghost" disabled={busy} onClick={() => start(series.maximum)}>
                {series.reinforcements ? 'Максимум урона' : 'Лучший бой'}
              </button>
            </div>
            <div className="inline wrap trial-replay" onClickCapture={guardFields}>
              <Numeric
                key={fight?.search.index}
                label="Номер попытки"
                min={1}
                max={series.iterations}
                value={number}
                onChange={(v) => setNumber(v!)}
              />
              <button className="primary" disabled={busy} onClick={() => start(number - 1)}>
                Открыть бой
              </button>
            </div>
            {fight && renderFight(fight, () => setFight(undefined))}
          </>
        )}
      </div>
    </details>
  )
}
