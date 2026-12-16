import { useState, useEffect, useMemo, useRef } from 'react'
import { ArrowLeftRight, Castle, Play, Upload } from 'lucide-react'
import {
  fmt,
  errorText,
  request,
  type Profile,
  type Catalog,
  type Preset,
  type Stored,
  type Inventory,
} from './domain'
import { Notice, Check } from './ui'
import { floorCandidates } from './floor-teams'
import { planFloor, floorSettings, floorStages, evaluateFloor, type RankedPair, type Clear } from './floor'
import { FloorOptions, FloorTicket, SideSelector, auto, chosen, type Choice } from './floor-setup'
import { FloorResults } from './floor-results'
import './floor.css'
import { AccountFloor } from './account-floor'

type Props = {
  floorNumber: number
  selectFloor: (floor: number) => void
  findTeams: boolean
  setFindTeams: (v: boolean) => void
  c: Catalog
  p: Profile
  presets: Preset[]
  saved: Stored[]
  inventory?: Inventory
  load: (p: Profile) => void
  openFile: () => void
}
export function FloorBoard(props: Props) {
  const { findTeams, setFindTeams } = props
  return (
    <>
      <div className="floor-modes" role="group" aria-label="Режим подбора этажа">
        <button aria-pressed={!findTeams} onClick={() => setFindTeams(false)}>
          Готовые и ручные
        </button>
        <button aria-pressed={findTeams} onClick={() => setFindTeams(true)}>
          По аккаунту
        </button>
      </div>
      {findTeams ? <AccountFloor {...props} /> : <QuickFloor {...props} />}
    </>
  )
}
function QuickFloor({ c, p, presets, saved, inventory, load, openFile, floorNumber, selectFloor }: Props) {
  // Keep a snapshot while inspecting one winning side in the simulator.
  const [base, setBase] = useState(p)
  const [s, configure] = useState(() => floorSettings(floorNumber, c.stages))
  const [examples, setExamples] = useState(true)
  const [account, setAccount] = useState(!!inventory)
  const [picks, setPicks] = useState<Choice[]>(() => [auto(), auto()])
  const [rows, setRows] = useState<RankedPair[]>()
  const [completed, progress] = useState<number | null>(null)
  const [error, fail] = useState('')
  const [editing, setEditing] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const active = useRef<AbortController | null>(null)
  function stop() {
    active.current?.abort()
    active.current = null
    progress(null)
  }
  useEffect(() => () => stop(), [])
  const file = account ? inventory : undefined
  const inputs = useMemo(
    () => floorCandidates(c, presets, saved, base, file, examples),
    [c, presets, saved, base, file, examples],
  )
  const pool = useMemo(
    () =>
      inputs.roster?.available ??
      c.characters.toSorted((a, b) => a.name.localeCompare(b.name, 'ru')).map((t) => t.member),
    [inputs, c],
  )
  const stages = floorStages(s.floor, c.stages)
  const { left, right, plan } = useMemo(() => {
    const left = chosen(1, picks[0], inputs.list, pool, c)
    const right = chosen(2, picks[1], inputs.list, pool, c)
    return { left, right, plan: planFloor(c, left, right, s) }
  }, [c, s, picks, inputs, pool])
  const busy = completed != null
  function clear() {
    stop()
    setRows(undefined)
    fail('')
  }
  function updateSettings(value: typeof s) {
    selectFloor(value.floor)
    configure(value)
    clear()
  }
  function resetTeams() {
    setPicks([auto(), auto()])
    clear()
  }
  async function run() {
    clear()
    progress(0)
    const controller = new AbortController()
    active.current = controller
    try {
      const results = await evaluateFloor(
        plan,
        controller.signal,
        async (job) => {
          const result = await request<Clear>('clear', { profile: job.profile }, controller.signal)
          if (result.model !== c.model)
            throw new Error('Сервер обновился. Обновите страницу для повторного расчёта.')
          return result
        },
        (n) => {
          if (active.current === controller) progress(n)
        },
      )
      if (active.current === controller) {
        setRows(results)
        setEditing(false)
        requestAnimationFrame(() => {
          if (!ref.current?.getClientRects().length) return
          window.scrollTo(0, 0)
          ref.current.querySelector<HTMLElement>('.floor-result')?.focus({ preventScroll: true })
        })
      }
    } catch (e) {
      if (!controller.signal.aborted) fail(errorText(e))
    } finally {
      if (active.current === controller) stop()
    }
  }
  const { blocked } = plan
  const reasons = [
    blocked.hero ? 'общий герой · ' + fmt(blocked.hero) : '',
    blocked.relic ? 'общая реликвия · ' + fmt(blocked.relic) : '',
    blocked.cone ? 'общая копия конуса · ' + fmt(blocked.cone) : '',
  ].filter(Boolean)
  return (
    <div className="floor-board" ref={ref}>
      <FloorTicket
        c={c}
        settings={s}
        file={file}
        ready={pool.length}
        picks={picks}
        busy={busy}
        hasResults={!!rows}
        editing={editing}
        toggle={() => setEditing(!editing)}
        update={updateSettings}
      />
      <div id="floor-settings" hidden={!!rows && !editing}>
        <div className="stack">
          <div className="heading inline wrap spread">
            <div>
              <span className="eyebrow micro">Воспоминания хаоса · 4.7</span>
              {rows ? <h2>Два отряда на этаж</h2> : <h1>Два отряда на этаж</h1>}
            </div>
            <button className="ghost" onClick={openFile} disabled={busy}>
              <Upload size={17} />
              Загрузить инвентарь
            </button>
          </div>
          <fieldset disabled={busy} className="floor-inputs">
            <div className="card stack floor-controls">
              <div className="inline spread wrap">
                <h3>
                  <Castle size={19} /> Эхо тьмы
                </h3>
                <a
                  href={'https://www.hsrarchive.cc/endgame/moc/1037/?encounter=' + (5600 + s.floor)}
                  target="_blank"
                  rel="noreferrer"
                >
                  HSR Archive ↗
                </a>
              </div>
              <FloorOptions c={c} settings={s} file={file} update={updateSettings} />
              <h3>Составы для сравнения</h3>
              {inventory && (
                <Check
                  checked={account}
                  label={inventory.hoyo ? 'Только экипировка из HoYoLAB' : 'Только экипировка из файла'}
                  onChange={(v) => {
                    setAccount(v)
                    configure({ ...s, aha: 'off' })
                    resetTeams()
                  }}
                />
              )}
              <Check
                checked={examples}
                label="Включить готовые отряды"
                onChange={(v) => {
                  setExamples(v)
                  resetTeams()
                }}
              />
              {inputs.roster ? (
                <div className="stack">
                  <b>
                    {file?.hoyo ? 'HoYoLAB' : 'Из файла'} · {pool.length} героев
                  </b>
                  {file?.configuredCones && (
                    <small>
                      Сборки Fribbels. Уровни 80, навыки максимальны. Перед применением проверьте, что все
                      выбранные конусы есть в нужном количестве.
                    </small>
                  )}
                  <small>
                    На каждом герое его экипировка, эйдолоны и уровни следов. У шаблонов сохраняется порядок
                    действий. При ручной сборке доступны герои с шестью реликвиями.{' '}
                    {file?.hoyo
                      ? 'Карточки с неопределённым возвышением или нераспознанным конусом можно проверить при загрузке.'
                      : 'Если конус не распознан, герой сражается без него.'}
                  </small>
                  {!!inputs.excluded.length && (
                    <details>
                      <summary>Не собраны · {inputs.excluded.length}</summary>
                      <div className="floor-excluded">
                        {inputs.excluded.map((v, i) => (
                          <p key={i}>
                            <b>{v.name}</b> · {v.reason}
                          </p>
                        ))}
                      </div>
                    </details>
                  )}
                </div>
              ) : (
                <small>
                  Текущая и сохранённые сборки{examples ? ', а также примеры' : ''}. Совпадения героев и
                  экземпляров вещей исключены. Наличие снаряжения на аккаунте не проверяется.
                </small>
              )}
              <small>
                Смена источника, шаблонов или исходного отряда сбросит выбор обоих узлов и рейтинг.
              </small>
              {base !== p && (
                <button
                  className="link"
                  onClick={() => {
                    setBase(p)
                    resetTeams()
                  }}
                >
                  Взять текущий отряд из симуляции
                </button>
              )}
            </div>
            <div className="stack">
              <div className="fields two floor-sides">
                {([1, 2] as const).map((half, i) => (
                  <SideSelector
                    key={half}
                    c={c}
                    half={half}
                    waves={stages.slice(2 * i, 2 * i + 2)}
                    focus={s.focus.slice(2 * i, 2 * i + 2)}
                    pick={picks[i]}
                    pool={pool}
                    teams={inputs.list}
                    selected={i ? right : left}
                    change={(value) => {
                      clear()
                      setPicks(picks.with(i, value))
                    }}
                  />
                ))}
              </div>
              <div className="card stack floor-plan" data-testid="floor-plan">
                <div className="inline wrap spread">
                  <b>
                    Пар · {fmt(plan.pairs.length)} <span> / </span> боёв · {fmt(plan.jobs.length)}
                  </b>
                  <button
                    className="link"
                    onClick={() => {
                      clear()
                      setPicks(picks.toReversed())
                    }}
                  >
                    <ArrowLeftRight size={15} />
                    Поменять местами
                  </button>
                </div>
                {!!reasons.length && <small>Исключены пары · {reasons.join(', ')}.</small>}
                {!plan.pairs.length && (
                  <Notice>
                    {!left.length || !right.length
                      ? 'Для каждого узла выберите доступный отряд или соберите его вручную.'
                      : 'Отряды пересекаются. Замените героя или выберите другой состав.'}
                  </Notice>
                )}
                <small>
                  В начале каждого узла у отряда 3 очка навыков и 50% энергии до бонусов. Криты учитываются по
                  вероятности.{' '}
                  {s.attacks ? (
                    <>
                      Противники атакуют в обеих волнах.{' '}
                      {s.floor === 12 &&
                        (s.nikador
                          ? 'Учтены Ужас роя и жаложуки, атаки Никадора, Слава, Тело титана, Страх и поглощение копий. Интервал повторных призывов приблизительный. '
                          : 'Атаки Никадора отключены. ')}
                      {s.stopOnLethal
                        ? 'При нехватке HP расчёт узла завершается досрочно.'
                        : 'Если у героя закончились бы HP, расчёт продолжается с 1 HP.'}{' '}
                      Такие пары опускаются в рейтинге.
                    </>
                  ) : (
                    'Входящие атаки противников выключены.'
                  )}
                </small>
                {stages.some((w) => w.positions.some((x) => x.phases > 1)) && (
                  <small className="floor-limit">
                    Для босса учтены обе полосы HP.{' '}
                    {stages.some((w) => w.positions.some((x) => x.foe.gluttony)) &&
                      'Узел 2 включает две дополнительные шкалы Ненасытности. '}
                    Ограничения его механик указаны в разделе «Выбор целей и эффект Ахи».
                  </small>
                )}
              </div>
            </div>
          </fieldset>
          <div className="inline wrap floor-run">
            {busy ? (
              <>
                <progress aria-label="Узлы рассчитаны" value={completed} max={plan.jobs.length} />
                <span role="status">
                  {completed} из {plan.jobs.length}
                </span>
                <button className="ghost" onClick={stop}>
                  Остановить
                </button>
              </>
            ) : (
              <button className="primary" disabled={!plan.pairs.length} onClick={run}>
                <Play size={16} fill="currentColor" />
                Сравнить пары
              </button>
            )}
          </div>
          {error && <Notice alert>{error}</Notice>}
        </div>
      </div>
      {rows && <FloorResults rows={rows} c={c} load={load} floor={s.floor} />}
    </div>
  )
}
