import { Activity as KeepState, lazy, Suspense, useRef, useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Activity,
  ArrowLeftRight,
  Bookmark,
  Castle,
  CircleHelp,
  Download,
  Play,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react'
import '@fontsource-variable/manrope'
import '@fontsource-variable/jetbrains-mono'
import './style.css'
import { validateProfile } from '../shared/schema.js'
import {
  type Catalog,
  type Profile,
  type Preset,
  type Inventory,
  type Report,
  type Stored,
  request,
  writeFile,
  errorText,
} from './domain'
import { Setup } from './editor'
import { Results } from './results'
import { Compare, Save, Importer, Help } from './library'
import { Notice } from './ui'

const Gear = lazy(() => import('./gear').then((m) => ({ default: m.Gear })).catch(tabUnavailable))
const FloorBoard = lazy(() =>
  import('./floor-board').then((m) => ({ default: m.FloorBoard })).catch(tabUnavailable),
)

function tabUnavailable() {
  return { default: Unavailable }
}
function Unavailable() {
  return (
    <Notice alert>
      Не удалось открыть вкладку. Проверьте соединение с Railcraft. Перед обновлением страницы сохраните
      профиль. Файл инвентаря потребуется загрузить заново.
      <div>
        <button className="link" onClick={() => location.reload()}>
          Обновить страницу
        </button>
      </div>
    </Notice>
  )
}
const loading = (
  <section className="card empty" role="status">
    Загрузка вкладки…
  </section>
)

type Data = { catalog: Catalog; presets: Preset[] }
const sections = [
  ['sim', 'Симуляция', Activity],
  ['gear', 'Подбор', SlidersHorizontal],
  ['compare', 'Сравнение', ArrowLeftRight],
  ['floor', 'Зал', Castle],
] as const
type Tab = (typeof sections)[number][0]
const recentKey = 'railcraft.profile.v1',
  savedKey = 'railcraft.saved.v1'
function readProfile(c: Catalog, fallback: Profile) {
  try {
    return validateProfile(JSON.parse(localStorage.getItem(recentKey) || ''), c) as Profile
  } catch {
    return fallback
  }
}
function readSaved(c: Catalog): Stored[] {
  try {
    const records = JSON.parse(localStorage.getItem(savedKey) || '[]')
    if (!Array.isArray(records)) return []
    return records.flatMap((row) => {
      try {
        if (typeof row.id !== 'string' || typeof row.name !== 'string') return []
        return [{ ...row, profile: validateProfile(row.profile, c) }]
      } catch {
        return []
      }
    })
  } catch {
    return []
  }
}
function App({ catalog: c, presets }: Data) {
  const [opened, enableFloor] = useState(false)
  const [tab, setTab] = useState<Tab>('sim')
  const [modal, setModal] = useState<'save' | 'import' | 'help' | null>(null)
  const [p, setP] = useState<Profile>(() => readProfile(c, presets[0].profile))
  const [history, setHistory] = useState<Stored[]>(() => readSaved(c))
  const [inventory, setInventory] = useState<Inventory>()
  const [inventoryRevision, bumpInventory] = useState(0)
  const [result, setResult] = useState<{ p: Profile; r: Report }>()
  const [error, setError] = useState('')
  const [message, notify] = useState('')
  const [running, setRunning] = useState(false)
  const active = useRef<AbortController | null>(null)
  const close = () => setModal(null)
  function go(t: Tab) {
    if (t === 'floor') enableFloor(true)
    setTab(t)
    setError('')
    window.scrollTo(0, 0)
  }
  async function simulate(profile: Profile) {
    active.current?.abort()
    const controller = new AbortController()
    active.current = controller
    setRunning(true)
    setError('')
    try {
      const r = await request<Report>('simulate', { profile }, controller.signal)
      if (active.current === controller) setResult({ p: profile, r })
    } catch (e) {
      if (!controller.signal.aborted) setError(errorText(e))
    } finally {
      if (active.current === controller) {
        active.current = null
        setRunning(false)
      }
    }
  }
  useEffect(() => {
    void simulate(p)
    return () => active.current?.abort()
  }, [])
  useEffect(() => {
    try {
      localStorage.setItem(recentKey, JSON.stringify(p))
    } catch {
      notify('Браузер не сохранил текущую команду. Скачайте JSON для переноса.')
    }
  }, [p])
  function load(value: Profile) {
    const profile = validateProfile(value, c)
    setP(profile)
    go('sim')
    void simulate(profile)
  }
  function persist(rows: Stored[]) {
    try {
      localStorage.setItem(savedKey, JSON.stringify(rows))
      setHistory(rows)
      return true
    } catch {
      setError('В браузере нет места. Сохраните профиль в файл.')
      return false
    }
  }
  function save(name: string) {
    if (persist([{ name, id: crypto.randomUUID(), date: Date.now(), profile: p }, ...history]))
      notify('Сборка «' + name + '» доступна на вкладке «Сравнение».')
    close()
  }
  const refreshing = !!result && running && tab === 'sim'
  const stale = !!result && JSON.stringify(p) !== JSON.stringify(result.p)
  return (
    <>
      <div className="top">
        <div className="container navline">
          <a className="brand" href="/" aria-label="Railcraft">
            <img src="/mark.svg" width={37} alt="" />
            Railcraft
          </a>
          <nav className="mainnav">
            {sections.map(([id, label, Icon]) => (
              <button key={id} aria-pressed={tab === id} onClick={() => go(id)}>
                <Icon />
                {label}
              </button>
            ))}
          </nav>
          <div className="inline tools">
            <button className="ghost" onClick={() => setModal('import')}>
              <Upload />
              Импорт
            </button>
            <button
              className="icon"
              aria-label="Экспорт профиля"
              title="Экспорт профиля"
              onClick={() => writeFile('railcraft-profile', p)}
            >
              <Download />
            </button>
            <button className="icon" aria-label="Справка" title="Справка" onClick={() => setModal('help')}>
              <CircleHelp />
            </button>
          </div>
        </div>
      </div>
      <main className="container">
        {opened && (
          <KeepState mode={tab === 'floor' ? 'visible' : 'hidden'}>
            <Suspense fallback={loading}>
              <FloorBoard
                key={inventoryRevision}
                c={c}
                p={p}
                inventory={inventory}
                presets={presets}
                saved={history}
                load={load}
                openFile={() => setModal('import')}
              />
            </Suspense>
          </KeepState>
        )}
        {tab !== 'floor' && (
          <div className="heading">
            <div>
              <span className="eyebrow micro">Honkai: Star Rail</span>
              <h1>
                {tab === 'sim' ? 'Симуляция отряда' : tab === 'gear' ? 'Подбор сборки' : 'Сравнение сборок'}
              </h1>
            </div>
            <div className="inline">
              <button className="ghost" onClick={() => setModal('save')} aria-label="Сохранить сборку">
                <Bookmark />
                Сохранить сборку
              </button>
              <button
                className="primary"
                disabled={running}
                onClick={() => {
                  go('sim')
                  void simulate(p)
                  if (matchMedia('(max-width:780px)').matches)
                    requestAnimationFrame(() => document.querySelector('.content')?.scrollIntoView())
                }}
              >
                <Play fill="currentColor" />
                {running ? 'Расчёт…' : 'Рассчитать'}
              </button>
            </div>
          </div>
        )}
        {error && <Notice alert>{error}</Notice>}
        {message && (
          <div role="status" className="flash inline spread">
            {message}
            <button className="icon" onClick={() => notify('')} aria-label="Скрыть">
              <X />
            </button>
          </div>
        )}
        {tab !== 'floor' && (
          <div className={'workspace ' + tab}>
            <Setup p={p} c={c} presets={presets} update={setP} load={load} />
            <div className="content" aria-busy={refreshing} inert={refreshing}>
              {tab === 'sim' &&
                (result ? (
                  <Results
                    r={result.r}
                    c={c}
                    p={result.p}
                    load={load}
                    stale={stale && !running}
                    help={() => setModal('help')}
                  />
                ) : (
                  <section className="card empty">{running ? 'Расчёт…' : 'Нет результата'}</section>
                ))}
              {tab === 'gear' && (
                <Suspense fallback={loading}>
                  <Gear
                    key={inventoryRevision}
                    p={p}
                    c={c}
                    saved={history}
                    inventory={inventory}
                    apply={load}
                    importFile={() => setModal('import')}
                  />
                </Suspense>
              )}
              {tab === 'compare' && (
                <Compare
                  p={p}
                  c={c}
                  saved={history}
                  load={load}
                  save={() => setModal('save')}
                  remove={(id) => persist(history.filter((x) => x.id !== id))}
                />
              )}
            </div>
          </div>
        )}
        <div className="foot">
          <span>Railcraft · сверка с HSR {c.release} · неофициальная модель</span>
          <button className="link" onClick={() => setModal('help')}>
            Методика и ограничения
          </button>
        </div>
      </main>
      {modal === 'help' && <Help c={c} close={close} load={load} />}
      {modal === 'save' && <Save c={c} p={p} close={close} save={save} />}
      {modal === 'import' && (
        <Importer
          c={c}
          p={p}
          current={inventory}
          forget={() => {
            setInventory(undefined)
            bumpInventory((v) => v + 1)
          }}
          floor={tab === 'floor'}
          load={load}
          scan={(inv) => {
            setInventory(inv)
            bumpInventory((v) => v + 1)
            if (tab !== 'floor') go('gear')
          }}
          close={close}
        />
      )}
    </>
  )
}
const root = createRoot(document.getElementById('root')!)
root.render(<div className="empty">Загрузка каталога…</div>)
request<Data>('catalog')
  .then((data) => root.render(<App {...data} />))
  .catch(() =>
    root.render(
      <div className="empty" role="alert">
        Не удалось загрузить каталог.{' '}
        <button className="ghost" onClick={() => location.reload()}>
          Повторить
        </button>
      </div>,
    ),
  )
