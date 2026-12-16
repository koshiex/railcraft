import { hasScriptedAttacks } from '../shared/formation.js'
import { useState, useEffect, useRef } from 'react'
import { ChevronDown, Play } from 'lucide-react'
import { fmt, errorText, percent, request, type Catalog, type Report } from './domain'
import { guardFields, Notice, Numeric, Segments } from './ui'
import { Replay } from './results'
import { checkReplay, type Series } from './series'
import type { RankedPair } from './floor'
import { evaluateRepeats, seriesJobs, repeatDefaults, type Repeats } from './floor-series'

export type Samples = Map<RankedPair, Repeats>
const plural = new Intl.PluralRules('ru')
export function FloorRepeats({
  rows,
  selected,
  account,
  update,
}: {
  rows: RankedPair[]
  selected?: Repeats
  account?: { row: RankedPair; shortlist: RankedPair[]; onSingle: (result: Repeats) => void }
  update: (result?: Samples) => void
}) {
  const [seed, setSeed] = useState(repeatDefaults.seed)
  const [iterations, setIterations] = useState(repeatDefaults.iterations)
  const [done, progress] = useState<number | null>(null)
  const [error, fail] = useState('')
  const current = useRef<AbortController | null>(null)
  useEffect(() => () => stop(), [])
  const busy = done != null
  const limited = account && account.shortlist.length < rows.length
  const [scope, setScope] = useState<'one' | 'leaders' | 'all'>(limited ? 'leaders' : 'all')
  const single = scope === 'one' ? account?.row : undefined
  const targets = single ? [single] : scope === 'leaders' && account ? account.shortlist : rows
  useEffect(
    () => () => {
      if (single) stop()
    },
    [single],
  )
  const jobs = seriesJobs(targets)
  const count = jobs.length
  const survival = jobs.every((t) => hasScriptedAttacks(t.profile.enemy))
  const controls = useRef<HTMLDetailsElement>(null)
  function stop() {
    current.current?.abort()
    current.current = null
    progress(null)
  }
  function clear() {
    fail('')
    // An account ranking stays visible until the replacement run succeeds.
    if (selected && !account) update()
  }
  async function run() {
    clear()
    const controller = new AbortController()
    current.current = controller
    progress(0)
    try {
      const result = await evaluateRepeats(
        targets,
        { seed, iterations },
        controller.signal,
        (q) => request<Series>('trials', q, controller.signal),
        (n) => {
          if (current.current === controller) progress(n)
        },
      )
      if (current.current === controller) {
        if (single && account) account.onSingle(result.get(single)!)
        else update(result)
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
        <span>Проверка стабильности</span>
        <span>
          {busy
            ? done + ' / ' + count
            : account && rows.length > 1
              ? '· Выбрать пары'
              : selected
                ? '· Настройки'
                : '· ' +
                  iterations +
                  (plural.select(iterations) === 'few' ? ' повтора' : ' повторов') +
                  ' на каждую пару'}
          <ChevronDown />
        </span>
      </summary>
      <div className="prose">
        <p>
          Разыграем криты, выбор целей и часть случайных эффектов.{' '}
          {survival
            ? 'Попытка засчитывается, если оба отряда успели и избежали потерь и полного захвата.'
            : 'Оценим только прохождение обоих узлов в срок. Для оценки выживания включите атаки врагов.'}
        </p>
        {account && rows.length > 1 && (
          <fieldset className="stack" disabled={busy}>
            <legend className="micro">Какие варианты проверить</legend>
            <Segments
              value={scope}
              onChange={(v) => {
                clear()
                setScope(v)
              }}
              choices={{
                one: 'Эта пара',
                ...(limited ? { leaders: 'Финалисты' } : {}),
                all: 'Все пары',
              }}
            />
            <small>
              {single
                ? 'Проверим выбранную пару отдельно. Общий рейтинг сохранится.'
                : (scope === 'leaders'
                    ? 'Финалисты исходного поиска со всеми проверенными расстановками. '
                    : 'Все варианты из рейтинга. ') + 'Новая серия заменит предыдущую после расчёта.'}
            </small>
          </fieldset>
        )}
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
        <small data-testid="series-size">
          На узле 2 начальное число на единицу больше. Попытки объединяются по номеру. Пар для проверки ·{' '}
          {fmt(targets.length)}. Узлов × повторов · {fmt(count)} × {fmt(iterations)} ={' '}
          {fmt(count * iterations)} боёв.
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
              {single ? 'Проверить пару' : 'Проверить пары'}
            </button>
          )}
        </div>
        {error && <Notice alert>{error}</Notice>}
      </div>
    </details>
  )
}

export function PairStatistics({ sample: s }: { sample: Repeats }) {
  const survival = !!s.left.series.lethal && !!s.right.series.lethal
  return (
    <section className="pair-sample stack" aria-live="polite" data-testid="pair-sample">
      <div className="floor-kpis">
        <div>
          {survival ? 'Оба узла без потерь' : 'Оба узла в срок'}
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
        {!survival
          ? 'Без проверки выживания.'
          : s.captured
            ? `Не хватило HP или захвачен весь отряд · ${s.unsafe}. Из них с захватом · ${s.captured}.`
            : `Не хватило HP · ${s.unsafe}.`}{' '}
        {survival ? 'Не успели при достаточных HP' : 'Не успели'} · {s.incomplete}. Каждый повтор учтён один
        раз. Небольшая разница между парами может быть случайной.
      </small>
    </section>
  )
}

type AttemptProps = {
  c: Catalog
  job: RankedPair['left']
  sample: Repeats['left']
}

function OpenAttempt({
  c,
  job,
  sample: s,
  number,
  success = false,
}: AttemptProps & { number: number; success?: boolean }) {
  const [fight, show] = useState<Report>()
  const [error, fail] = useState('')
  const [busy, loading] = useState(false)
  const current = useRef<AbortController | null>(null)
  useEffect(() => () => current.current?.abort(), [])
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
    <>
      <button className="link" disabled={busy} onClick={open}>
        <Play size={14} />
        {busy ? 'Загрузка…' : success ? 'Успешный бой · узел ' + job.half : title}
      </button>
      {error && <Notice alert>{error}</Notice>}
      {fight && <Replay title={title} fight={fight} p={job.profile} c={c} close={() => show(undefined)} />}
    </>
  )
}

export function WinningReplays({ row, sample, c }: { row: RankedPair; sample: Repeats; c: Catalog }) {
  const number = sample.firstSuccess
  if (!number) return null
  const i = number - 1
  return (
    <div className="inline wrap" data-testid="winning-replays">
      <b>
        Попытка №{number} · циклов {sample.left.cycles[i]! + sample.right.cycles[i]!}
      </b>
      <OpenAttempt number={number} job={row.left} c={c} sample={sample.left} success />
      <OpenAttempt number={number} job={row.right} c={c} sample={sample.right} success />
    </div>
  )
}

export function NodeReplay({ c, job, sample: s }: AttemptProps) {
  const number = s.firstLethal ?? s.firstCapture ?? s.firstTimeout ?? 1
  return (
    <div className="node-sample">
      <b>
        Успешно · {s.success} из {s.cycles.length}
      </b>
      <small>
        {s.series.lethal ? 'Не хватило HP · ' + s.series.lethal.length : 'Без проверки выживания'}{' '}
        {s.captured.size > 0 && '· Захват · ' + s.captured.size} · Не успели · {s.timeouts}
      </small>
      {s.series.fallback > 0 && (
        <small>Попыток с заменой автоматических действий · {s.series.fallback}</small>
      )}
      <small>Начальное число {s.seed}</small>
      <div className="inline wrap">
        <OpenAttempt number={number} job={job} c={c} sample={s} />
        <small>
          {s.firstLethal
            ? 'Не хватило HP'
            : s.firstCapture
              ? 'Полный захват'
              : s.firstTimeout
                ? 'Не успели'
                : 'Первый бой'}
        </small>
      </div>
    </div>
  )
}
