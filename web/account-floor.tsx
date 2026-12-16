import { useEffect, useMemo, useRef, useState } from 'react'
import { Play, Settings2, Upload } from 'lucide-react'
import { ahaEquipped } from '../shared/aha.js'
import { parseHoYoLab } from '../shared/hoyolab.js'
import { SLOTS } from '../shared/affixes.js'
import { counted } from './labels'
import { slots, type Catalog, type Profile, type Inventory, type Preset } from './domain'
import { Notice } from './ui'
import { floorSettings, floorStages, type Settings } from './floor'
import { FloorOptions, FloorTicket, FloorWaves, auto } from './floor-setup'
import { FloorResults } from './floor-results'
import { accountInventory, type AccountStock } from './account-inventory'
import { lineupCount } from './account-teams'
import { searchDefaults, type SearchOptions, type AccountResult, type SearchProgress } from './account-search'
import { AccountSummary, Assignments, SearchControls } from './account-controls'
import type { SearchInput, SearchResponse } from './account-worker'
import './account-floor.css'

type Props = {
  floorNumber: number
  selectFloor: (floor: number) => void
  c: Catalog
  presets: Preset[]
  inventory?: Inventory
  load: (p: Profile) => void
  openFile: () => void
}

function constraints(stock: AccountStock, space: number) {
  const eligible = stock.heroes.filter((t) => t.possible)
  const n = new Set(eligible.map((t) => t.unit)).size
  if (n < 8)
    return 'Нужны 8 разных героев. Сейчас доступно ' + n + '. Проверьте импорт, пустые слоты и исключения.'
  if (!space) return 'Проверьте закреплённых героев и доступность их экипировки.'
  const low = SLOTS.filter((_, i) => {
    const fixed = new Set(eligible.filter((t) => !t.demand[i]).map((t) => t.unit))
    return fixed.size + stock.limits[i] < 8
  })
  if (low.length) return 'Не хватает вещей для восьми героев · ' + low.map((k) => slots[k]).join(', ') + '.'
}
function init(c: Catalog, file: Inventory, floorNumber: number): Settings {
  const owned = (id: string) => file.characters.some((t) => t.charId === id)
  return {
    ...floorSettings(floorNumber, c.stages),
    castorice: owned('1407'),
    aha: owned('1511') ? ahaEquipped(file.cones.find((t) => t.owner === '1511')) : 'off',
  }
}

export function AccountFloor(props: Props) {
  const [example, setExample] = useState<Inventory>()
  const [pending, pause] = useState(false)
  const [error, fail] = useState(false)
  async function demo() {
    pause(true)
    fail(false)
    try {
      const data = await import('../examples/rc-1.27/demo-8.json')
      setExample(parseHoYoLab(data.default, props.c))
    } catch {
      fail(true)
    } finally {
      pause(false)
    }
  }
  if (props.inventory) return <AccountSearch {...props} file={props.inventory} />
  if (example)
    return (
      <AccountSearch {...props} floorNumber={10} file={example} closeDemo={() => setExample(undefined)} />
    )
  return (
    <div className="floor-board">
      <section className="account-empty">
        <span className="micro">Воспоминания хаоса</span>
        <h1>Подбор по аккаунту</h1>
        <p>
          Загрузите персонажей, конусы и реликвии. Railcraft проверит обе половины этажа и предложит два
          отряда без общих героев и вещей.
        </p>
        <div className="inline wrap">
          <button className="primary" onClick={props.openFile} disabled={pending}>
            <Upload />
            Загрузить инвентарь
          </button>
          <button className="ghost" disabled={pending} onClick={demo}>
            {pending ? 'Открываем пример…' : 'Пример на 10-м этаже'}
          </button>
        </div>
        {error && <Notice alert>Пример не загрузился. Обновите страницу или выберите свой файл.</Notice>}
        <small>
          Для поиска по складу используйте полный JSON HSR Scanner. HoYoLAB и витрина Enka.Network показывают
          надетые вещи. Нужны восемь героев после последнего возвышения.
        </small>
      </section>
    </div>
  )
}

function AccountSearch({
  c,
  presets,
  file,
  load,
  openFile,
  floorNumber,
  selectFloor,
  closeDemo,
}: Props & { file: Inventory; closeDemo?: () => void }) {
  const [settings, configure] = useState(() => init(c, file, floorNumber))
  const [options, choose] = useState(searchDefaults)
  const stock = useMemo(() => accountInventory(c, file, options), [c, file, options])
  const space = lineupCount(stock.heroes, options.assign)
  const issue = constraints(stock, space)
  const [error, fail] = useState('')
  const [result, show] = useState<AccountResult>()
  const [editing, edit] = useState(false)
  const [progress, track] = useState<SearchProgress>()
  const active = useRef<Worker | null>(null)
  const box = useRef<HTMLDivElement>(null)
  const stages = floorStages(settings.floor, c.stages)
  const busy = !!progress
  function stop() {
    active.current?.terminate()
    active.current = null
    track(undefined)
  }
  useEffect(() => () => stop(), [])
  function reset() {
    stop()
    show(undefined)
    fail('')
  }
  function update(value: Settings) {
    reset()
    selectFloor(value.floor)
    configure(value)
  }
  function change(value: SearchOptions) {
    reset()
    choose(value)
  }
  function run() {
    reset()
    track({ round: 0, done: 0, total: 0 })
    try {
      const worker = new Worker(new URL('./account-worker.ts', import.meta.url), { type: 'module' })
      active.current = worker
      worker.onerror = worker.onmessageerror = () => {
        if (active.current !== worker) return
        stop()
        fail('Не удалось запустить подбор. Обновите страницу и повторите расчёт.')
      }
      worker.onmessage = ({ data }: MessageEvent<SearchResponse>) => {
        if (active.current !== worker) return
        if ('progress' in data) return track(data.progress)
        stop()
        if ('error' in data) return fail(data.error)
        show(data.result)
        edit(false)
        requestAnimationFrame(() => {
          if (!box.current?.getClientRects().length) return
          window.scrollTo(0, 0)
          box.current.querySelector<HTMLElement>('.floor-result')?.focus({ preventScroll: true })
        })
      }
      const data: SearchInput = {
        c,
        presets,
        settings,
        options,
        file: {
          characters: file.characters,
          items: file.items,
          cones: file.cones,
          warnings: [],
          skipped: file.skipped,
        },
      }
      worker.postMessage(data)
    } catch {
      stop()
      fail('Браузер не запустил фоновый расчёт. Перезагрузите вкладку и попробуйте снова.')
    }
  }
  const controls = { c, file, stock, options, change }
  return (
    <div className="floor-board account-floor" ref={box}>
      <FloorTicket
        c={c}
        settings={settings}
        file={file}
        ready={new Set(stock.heroes.filter((t) => t.possible).map((t) => t.unit)).size}
        picks={[auto(), auto()]}
        search="По аккаунту · два отряда"
        demo={!!closeDemo}
        hasResults={!!result}
        busy={busy}
        editing={editing}
        toggle={() => edit(!editing)}
        update={update}
      />
      <div id="floor-settings" hidden={!!result && !editing}>
        <div className="stack">
          <div className="heading inline wrap spread">
            <div>
              <span className="eyebrow micro">Воспоминания хаоса · две половины</span>
              {result ? <h2>Подбор по аккаунту</h2> : <h1>Подбор по аккаунту</h1>}
            </div>
            <div className="inline wrap">
              {closeDemo && (
                <button className="link" disabled={busy} onClick={closeDemo}>
                  Закрыть пример
                </button>
              )}
              <button className="ghost" disabled={busy} onClick={openFile}>
                <Upload />
                Загрузить инвентарь
              </button>
            </div>
          </div>
          <AccountSummary demo={!!closeDemo} c={c} file={file} stock={stock} issue={issue} />
          <div className="floor-inputs account-inputs">
            <div className="card stack floor-controls">
              <fieldset className="stack" disabled={busy}>
                <SearchControls {...controls} attacks={settings.attacks} />
                <details className="account-battle">
                  <summary>
                    <Settings2 />
                    Параметры боя
                  </summary>
                  <div className="stack">
                    <FloorOptions c={c} settings={settings} update={update} file={file} strict />
                  </div>
                </details>
              </fieldset>
              <small>
                Сначала проверяем выживание, затем число пройденных узлов и расход циклов. В итог попадают
                только рассчитанные варианты.
              </small>
            </div>
            <div className="stack">
              <div className="fields two floor-sides">
                {([0, 2] as const).map((i) => (
                  <section className="card stack floor-choice" key={i}>
                    <h3>Узел {i / 2 + 1}</h3>
                    <FloorWaves waves={stages.slice(i, i + 2)} focus={settings.focus.slice(i, i + 2)} />
                  </section>
                ))}
              </div>
              <fieldset disabled={busy}>
                <Assignments {...controls} />
              </fieldset>
            </div>
          </div>
          <div className="account-actions">
            {error && <Notice alert>{error}</Notice>}
            {progress ? (
              <>
                <div role="status">
                  {!progress.total
                    ? 'Подбираем составы…'
                    : (progress.series
                        ? 'Проверяем стабильность'
                        : progress.positioning
                          ? 'Расстановка'
                          : progress.round
                            ? 'Примерка ' + progress.round
                            : 'Составы') +
                      ' · ' +
                      progress.done +
                      ' из ' +
                      progress.total}
                  <progress aria-label="Узлы рассчитаны" max={progress.total || 1} value={progress.done} />
                </div>
                <button className="ghost" onClick={stop}>
                  Остановить
                </button>
              </>
            ) : (
              <>
                <p data-testid="composition-space">
                  <b>{counted(space, 'пара', 'пары', 'пар')}</b> до проверки общих вещей
                </p>
                <button className="primary" onClick={run} disabled={!!issue}>
                  <Play fill="currentColor" />
                  Подобрать отряды
                </button>
              </>
            )}
          </div>
        </div>
      </div>
      {result && (
        <FloorResults c={c} load={load} rows={result.rows} floor={settings.floor} coverage={result} />
      )}
    </div>
  )
}
