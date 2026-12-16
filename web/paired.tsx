import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { errorText, fmt, percent, request, writeFile, type Profile } from './domain'
import { guardFields, Numeric, Notice } from './ui'
import {
  comparisonMean,
  runComparison,
  withoutLethal,
  type Challenger,
  type ComparisonRow,
  type Series,
} from './series'

type Props = {
  profile: Profile
  entries: Challenger[]
  source: 'gear' | 'saved' | 'picked'
  apply: (p: Profile) => void
}

function Ranking({ rows, apply }: { rows: ComparisonRow[]; apply: Props['apply'] }) {
  const base = rows.find((row) => !row.index)!.series
  const p10 = (s: Series) => s.reinforcements?.removedP10 ?? s.reinforcements?.p10 ?? s.p10
  const p90 = (s: Series) => s.reinforcements?.removedP90 ?? s.reinforcements?.p90 ?? s.p90
  const cap = Math.max(1, ...rows.map(({ series: s }) => Math.max(p90(s), comparisonMean(s))))
  const pos = (n: number) => (100 * n) / cap + '%'
  return (
    <div className="stack" aria-label="Результаты серий" role="region">
      <strong>
        {base.reinforcements
          ? 'Шанс победить ' + fmt(base.reinforcements.goal) + ' противников'
          : base.targetDamage
            ? 'Шанс достичь ' + fmt(base.targetDamage) + ' урона'
            : 'Средний урон за бой'}
      </strong>
      <small>
        {base.spentCycles
          ? 'Сначала по доле побед, затем по средним затратам циклов и AV при победе. При равенстве учитываем все потери HP целей, включая расход при входе и действиях босса. '
          : base.reinforcements
            ? 'Сначала по доле побед, затем по среднему AV успешных попыток и снятым HP. '
            : base.targetDamage
              ? 'Сначала по доле успешных попыток, затем по среднему AV среди успешных и полному урону. '
              : ''}
        {rows.some((row) => row.series.lethal?.length) &&
          'Сортировка учитывает все бои, включая те, в которых не хватило HP. '}
        Полоса охватывает средние 80% результатов. Точка показывает среднее, черта — среднее текущей сборки.
      </small>
      {rows.map(({ index, name, series: s, comparison: r, profile }) => (
        <div className="paired-row" key={index}>
          <div className="inline spread wrap">
            <b>{name}</b>
            <strong className="num">
              {fmt(comparisonMean(s), 1)}
              {s.reinforcements ? ' HP' : ''}
            </strong>
          </div>
          {r.reached !== undefined && (
            <b>
              {percent(r.reached / s.iterations)} ·{' '}
              {r.averageCycles != null && 'в среднем циклов ' + fmt(r.averageCycles, 2) + ' · '}
              {r.averageAV == null ? 'цель не достигнута' : fmt(r.averageAV, 2) + ' AV'}
            </b>
          )}
          {!!s.lethal?.length && (
            <small className="bad">
              Не хватило HP · {s.lethal.length} из {s.iterations}
              {s.reachedAt && (
                <>
                  {' '}
                  · Цель без нехватки HP · {withoutLethal(s)} из {s.iterations}
                </>
              )}
            </small>
          )}
          <div className="paired-range" aria-hidden="true">
            <span style={{ left: pos(p10(s)), width: pos(p90(s) - p10(s)) }} />
            <i style={{ left: pos(comparisonMean(base)) }} />
            <b style={{ left: pos(comparisonMean(s)) }} />
          </div>
          <small>
            От {fmt(p10(s))} до {fmt(p90(s))} · ротаций {s.rotations}
          </small>
          {index !== 0 && (
            <>
              <small>
                {s.reinforcements ? 'Разница по HP' : 'Разница урона'}{' '}
                <b className={r.delta > 0 ? 'good' : r.delta < 0 ? 'bad' : ''}>
                  {r.delta > 0 ? '+' : ''}
                  {fmt(r.delta, 2)}
                </b>{' '}
                · ошибка среднего {fmt(r.error, 2)}
              </small>
              <div className="inline spread wrap">
                <small>
                  Лучше в {r.wins} из {s.iterations} · поровну {r.ties}
                </small>
                <button className="link" onClick={() => apply(profile)}>
                  Взять сборку
                </button>
              </div>
            </>
          )}
        </div>
      ))}
      <small>
        В каждой паре сравнивается один номер попытки.{' '}
        {base.spentCycles
          ? 'Сначала сравниваем затраты циклов, затем время и снятые HP. '
          : base.reinforcements
            ? 'При равном времени решают снятые HP. '
            : base.targetDamage
              ? 'Приоритет у более раннего достижения цели, при равенстве решает урон. '
              : ''}
        Ошибка среднего отражает только шум выборки парных разниц. Точность самой модели она не оценивает.
      </small>
      <button
        className="link"
        onClick={() =>
          writeFile('railcraft-paired', {
            profile: rows.find((r) => !r.index)!.profile,
            seed: base.seed,
            iterations: base.iterations,
            rows,
          })
        }
      >
        <Download />
        Скачать серии JSON
      </button>
    </div>
  )
}

export function Paired({ profile, entries, source, apply }: Props) {
  const maximum = Math.min(10, entries.length - 1)
  const [limit, setLimit] = useState(Math.min(3, maximum))
  const [seed, setSeed] = useState(20261214)
  const [iterations, setIterations] = useState(128)
  const [rows, setRows] = useState<ComparisonRow[]>()
  const [error, setError] = useState('')
  const [progress, setProgress] = useState<number>()
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  function clear() {
    active.current?.abort()
    active.current = null
    setProgress(undefined)
    setError('')
    setRows(undefined)
  }
  async function run() {
    clear()
    const job = new AbortController()
    active.current = job
    setProgress(0)
    try {
      const result = await runComparison(
        profile,
        entries.slice(0, limit + 1),
        iterations,
        seed,
        job.signal,
        (input) => request<Series>('trials', input, job.signal),
        setProgress,
      )
      if (!job.signal.aborted) setRows(result)
    } catch (e) {
      if (!job.signal.aborted) {
        job.abort()
        setError(errorText(e))
      }
    } finally {
      if (active.current === job) {
        active.current = null
        setProgress(undefined)
      }
    }
  }
  if (maximum < 1) return null
  if (source === 'picked') {
    return (
      <div className="stack picked-series">
        {progress === undefined ? (
          <button className="link" onClick={run}>
            Проверить серией из {iterations} боёв
          </button>
        ) : (
          <div className="inline wrap">
            <button className="ghost" onClick={clear}>
              Отмена
            </button>
            <small role="status">Сравниваем с текущей сборкой · готово {progress} из 2</small>
          </div>
        )}
        {error && <Notice alert>{error}</Notice>}
        {rows && <Ranking rows={rows} apply={apply} />}
      </div>
    )
  }
  return (
    <details
      className="expand"
      onToggle={(e) => {
        if (!e.currentTarget.open && active.current) clear()
      }}
    >
      <summary>{source === 'gear' ? 'Проверить лидеров в серии' : 'Сравнить в серии боёв'}</summary>
      <div className="stack" onClickCapture={guardFields}>
        <small>
          Текущая сборка и{' '}
          {source === 'gear'
            ? 'первые варианты из рейтинга с учётом фильтров'
            : 'последние сохранённые отряды'}{' '}
          получат одинаковые условия боя, начальное число и количество попыток. У каждой команды своя ротация.
        </small>
        <fieldset disabled={progress !== undefined} className="fields three trial-controls">
          <label className="field">
            Альтернатив
            <select
              aria-label="Альтернатив"
              value={limit}
              onChange={(e) => {
                clear()
                setLimit(+e.target.value)
              }}
            >
              {Array.from({ length: maximum }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i + 1}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Боёв на сборку
            <select
              aria-label="Боёв на сборку"
              value={iterations}
              onChange={(e) => {
                clear()
                setIterations(+e.target.value)
              }}
            >
              {[64, 128, 256, 512].map((n) => (
                <option value={n} key={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <Numeric
            label="Начальное число"
            value={seed}
            min={0}
            max={4294967295}
            onChange={(v) => {
              clear()
              setSeed(v!)
            }}
          />
        </fieldset>
        <div className="inline wrap">
          {progress === undefined ? (
            <button className="primary" onClick={run}>
              Сравнить в серии
            </button>
          ) : (
            <>
              <button className="ghost" onClick={clear}>
                Отмена
              </button>
              <small role="status">
                Готово сборок · {progress} из {limit + 1}
              </small>
            </>
          )}
          <small>Всего боёв · {fmt((limit + 1) * iterations)}</small>
        </div>
        {error && <Notice alert>{error}</Notice>}
        {rows && <Ranking rows={rows} apply={apply} />}
      </div>
    </details>
  )
}
