import { useState, useEffect, useRef } from 'react'
import { Dices, ChevronDown, Play } from 'lucide-react'
import { fmt, errorText, percent, request, type Catalog, type Report } from './domain'
import { guardFields, Notice, Numeric } from './ui'
import { Replay } from './results'
import { checkReplay, type Series } from './series'
import type { RankedPair } from './floor'
import { evaluateRepeats, seriesJobs, type Repeats } from './floor-series'

export type Samples = Map<RankedPair, Repeats>
export function FloorRepeats({
  rows,
  selected,
  update,
}: {
  rows: RankedPair[]
  selected?: Repeats
  update: (result?: Samples) => void
}) {
  const [seed, setSeed] = useState(73101)
  const [iterations, setIterations] = useState(32)
  const [done, progress] = useState<number | null>(null)
  const [error, fail] = useState('')
  const current = useRef<AbortController | null>(null)
  useEffect(() => () => current.current?.abort(), [])
  const busy = done != null
  const count = seriesJobs(rows).length
  const controls = useRef<HTMLDetailsElement>(null)
  function stop() {
    current.current?.abort()
    current.current = null
    progress(null)
  }
  function clear() {
    fail('')
    if (selected) update()
  }
  async function run() {
    clear()
    const controller = new AbortController()
    current.current = controller
    progress(0)
    try {
      const result = await evaluateRepeats(
        rows,
        { seed, iterations },
        controller.signal,
        (q) => request<Series>('trials', q, controller.signal),
        (n) => {
          if (current.current === controller) progress(n)
        },
      )
      if (current.current === controller) {
        update(result)
        if (controls.current) {
          controls.current.open = false
          controls.current.querySelector('summary')?.focus({ preventScroll: true })
          if (controls.current.getBoundingClientRect().top < 0)
            controls.current.scrollIntoView({ block: 'start' })
        }
      }
    } catch (e) {
      if (!controller.signal.aborted) fail(errorText(e))
    } finally {
      if (current.current === controller) stop()
    }
  }
  return (
    <details ref={controls} className="disclosure pair-check" onClickCapture={guardFields}>
      <summary>
        <span>
          <Dices />
          Проверка стабильности
        </span>
        <span>
          {busy ? done + ' / ' + count : selected ? 'Настройки' : 'Серия боёв'} <ChevronDown />
        </span>
      </summary>
      <div className="prose">
        <p>
          Разыграем криты, выбор целей и часть случайных эффектов. Попытка засчитывается, если оба отряда
          успели и всем героям хватило HP.
        </p>
        <fieldset className="fields two trial-controls" disabled={busy}>
          <Numeric
            label="Начальное число для узла 1"
            min={0}
            max={4294967294}
            value={seed}
            onChange={(n) => {
              clear()
              setSeed(n!)
            }}
          />
          <label className="field">
            Попыток на узел
            <select
              value={iterations}
              onChange={(e) => {
                clear()
                setIterations(+e.target.value)
              }}
            >
              {[8, 16, 32, 64, 128, 256, 512].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        </fieldset>
        <small>
          На узле 2 начальное число на единицу больше. Попытки объединяются по номеру. Пар в рейтинге ·{' '}
          {fmt(rows.length)}. Всего боёв · {fmt(count * iterations)}.
        </small>
        <div className="inline wrap">
          {busy ? (
            <>
              <progress aria-label="Серии рассчитаны" value={done} max={count} />
              <span role="status">
                Серий · {done} из {count}
              </span>
              <button className="ghost" onClick={stop}>
                Остановить серии
              </button>
            </>
          ) : (
            <button className="primary" onClick={run}>
              Проверить пары
            </button>
          )}
        </div>
        {error && <Notice alert>{error}</Notice>}
      </div>
    </details>
  )
}

export function PairStatistics({ sample: s }: { sample: Repeats }) {
  return (
    <section className="pair-sample stack" aria-live="polite" data-testid="pair-sample">
      <div className="floor-kpis">
        <div>
          Оба узла без нехватки HP
          <b>
            {s.success}{' '}
            <small>
              из {s.iterations} · {percent(s.success / s.iterations, 1)}
            </small>
          </b>
        </div>
        <div>
          За 10 циклов или быстрее
          <b>
            {s.fast} <small>из {s.iterations}</small>
          </b>
        </div>
        <div>
          В среднем при успехе
          <b>
            {s.meanCycles == null ? '—' : fmt(s.meanCycles, 2)} <small>цикл.</small>
          </b>
        </div>
      </div>
      <small>
        Не хватило HP · {s.unsafe}. Не успели при достаточных HP · {s.incomplete}. Каждый повтор учтён один
        раз. Небольшая разница между парами может быть случайной.
      </small>
    </section>
  )
}

export function NodeReplay({
  c,
  job,
  sample: s,
}: {
  c: Catalog
  job: RankedPair['left']
  sample: Repeats['left']
}) {
  const [fight, show] = useState<Report>()
  const [error, fail] = useState('')
  const [busy, loading] = useState(false)
  const current = useRef<AbortController | null>(null)
  useEffect(() => () => current.current?.abort(), [])
  const number = s.firstLethal ?? s.firstTimeout ?? 1
  const title = 'Узел ' + job.half + ' · бой №' + number
  async function open() {
    const controller = new AbortController()
    current.current = controller
    loading(true)
    fail('')
    try {
      const index = number - 1
      const data = await request<Report>(
        'attempt',
        { profile: job.profile, seed: s.seed, index },
        controller.signal,
      )
      checkReplay(data, s.series, index)
      if (!controller.signal.aborted) show(data)
    } catch (e) {
      if (!controller.signal.aborted) fail(errorText(e))
    } finally {
      if (!controller.signal.aborted) loading(false)
    }
  }
  return (
    <div className="node-sample">
      <b>
        Успешно · {s.success} из {s.cycles.length}
      </b>
      <small>
        Не хватило HP · {s.unsafe.size} · Не успели · {s.timeouts}
      </small>
      {s.series.fallback > 0 && (
        <small>Попыток с заменой автоматических действий · {s.series.fallback}</small>
      )}
      <small>Начальное число {s.seed}</small>
      <div className="inline wrap">
        <button className="link" disabled={busy} onClick={open}>
          <Play size={14} />
          {busy ? 'Загрузка…' : title}
        </button>
        <small>{s.firstLethal ? 'Не хватило HP' : s.firstTimeout ? 'Не успели' : 'Первый бой'}</small>
      </div>
      {error && <Notice alert>{error}</Notice>}
      {fight && <Replay title={title} fight={fight} p={job.profile} c={c} close={() => show(undefined)} />}
    </div>
  )
}
