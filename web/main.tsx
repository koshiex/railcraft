import { Activity as KeepState, lazy, Suspense, useRef, useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { X } from 'lucide-react'
import { Header, Ticket, type Tab } from './navigation'
import { cycleText, objectiveTitle } from './labels'
import './fonts.css'
import './style.css'
import './navigation.css'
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
  hero,
} from './domain'
import { Setup } from './editor'
import { Results } from './results'
import type { BattleSnapshot } from './battle-summary'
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

function onlyDurationChanged(previous: Profile, next: Profile) {
  if (previous.battle.cycles === next.battle.cycles) return false
  const adjusted = { ...previous, battle: { ...previous.battle, cycles: next.battle.cycles } }
  return JSON.stringify(adjusted) === JSON.stringify(next)
}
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
  const [findTeams, setFindTeams] = useState(false)
  const [floorNumber, selectFloor] = useState(12)
  const [inventoryRevision, bumpInventory] = useState(0)
  const [result, setResult] = useState<BattleSnapshot & { previous?: BattleSnapshot }>()
  const [editing, setEditing] = useState<'team' | 'fight' | null>(null)
  const [gearSlot, setGearSlot] = useState(0)
  const [fight, setFight] = useState(false)
  const returnTo = useRef<Tab>('sim')
  const [error, setError] = useState('')
  const [message, notify] = useState('')
  const [running, setRunning] = useState(false)
  const active = useRef<AbortController | null>(null)
  const close = () => setModal(null)
  function go(t: Tab, slot = 0) {
    setEditing(null)
    if (t === 'gear') setGearSlot(slot)
    if (t === 'floor') enableFloor(true)
    if (t === 'heroes' && tab !== 'heroes') returnTo.current = tab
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
      if (active.current === controller) {
        setResult((last) => ({
          p: profile,
          r,
          previous: last && onlyDurationChanged(last.p, profile) ? { p: last.p, r: last.r } : undefined,
        }))
      }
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
      notify('Сборка «' + name + '» доступна в разделе «Варианты».')
    close()
  }
  const refreshing = !!result && running && tab === 'sim'
  const stale = !!result && JSON.stringify(p) !== JSON.stringify(result.p)
  const selected = JSON.stringify(p.team)
  const team = presets.find((item) => JSON.stringify(item.profile.team) === selected)
  const name = team?.name ?? p.team.map((m) => hero(c, m.charId).name).join(', ')
  const context =
    tab === 'floor'
      ? 'Воспоминания хаоса · «Эхо тьмы» ' + c.release
      : tab === 'heroes'
        ? 'В бою сейчас · ' + name
        : tab === 'gear'
          ? [
              name,
              p.enemy.name.split(',')[0],
              cycleText(p.battle.cycles),
              objectiveTitle(p).toLowerCase(),
            ].join(' · ')
          : ''
  const openSave = () => setModal('save')
  const openHelp = () => setModal('help')
  const openImport = () => setModal('import')
  const download = () => writeFile('railcraft-profile', p)
  const forget = () => {
    setInventory(undefined)
    bumpInventory((v) => v + 1)
  }
  function chooseFloor(inv: Inventory) {
    setInventory(inv)
    bumpInventory((v) => v + 1)
    setFindTeams(true)
    close()
    go('floor')
  }
  function scan(inv: Inventory) {
    setInventory(inv)
    bumpInventory((v) => v + 1)
    if (tab !== 'floor') go('gear')
  }
  function edit(where: 'team' | 'fight' | 'goal') {
    if (where === 'goal') return setFight(true)
    setEditing(where)
    requestAnimationFrame(() => {
      const target = document.getElementById('setup-' + where)
      target?.focus({ preventScroll: true })
      target?.scrollIntoView({ block: 'nearest' })
    })
  }
  function backToReport() {
    setEditing(null)
    window.scrollTo(0, 0)
    document.querySelector<HTMLButtonElement>('.ticket-' + editing)?.focus({ preventScroll: true })
  }
  function recalculate() {
    go('sim')
    void simulate(p)
  }
  function undoDuration() {
    if (!result?.previous || running || stale) return
    setP(result.previous.p)
    setResult(result.previous)
    go('sim')
  }
  const settings = (
    <section className={editing ? 'configuration editing' : 'configuration'} aria-label="Настройки">
      <div className="config-head">
        <h2>Настройки отряда и боя</h2>
        {editing && (
          <button className="link" onClick={backToReport}>
            К результату
          </button>
        )}
        <div className="inline wrap">
          <button className="ghost" onClick={openImport}>
            Импорт
          </button>
          <button className="ghost" onClick={openSave} disabled={running}>
            Сохранить сборку
          </button>
          <button className="primary" onClick={recalculate} disabled={running}>
            {running ? 'Расчёт…' : 'Рассчитать'}
          </button>
        </div>
      </div>
      <Setup
        inventory={inventory}
        p={p}
        c={c}
        presets={presets}
        update={setP}
        load={load}
        fight={fight}
        setFight={setFight}
      />
    </section>
  )
  return (
    <>
      <Header tab={tab} c={c} go={go} context={context} help={openHelp} download={download} />
      <main className="container">
        {error && <Notice alert>{error}</Notice>}
        {message && (
          <div role="status" className="flash inline spread">
            {message}
            <button className="icon" onClick={() => notify('')} aria-label="Скрыть">
              <X />
            </button>
          </div>
        )}
        {opened && (
          <KeepState mode={tab === 'floor' ? 'visible' : 'hidden'}>
            <Suspense fallback={loading}>
              <FloorBoard
                floorNumber={floorNumber}
                selectFloor={selectFloor}
                findTeams={findTeams}
                setFindTeams={setFindTeams}
                key={inventoryRevision}
                c={c}
                p={p}
                inventory={inventory}
                presets={presets}
                saved={history}
                load={load}
                openFile={openImport}
              />
            </Suspense>
          </KeepState>
        )}
        {tab === 'heroes' && (
          <Importer
            page
            c={c}
            p={p}
            current={inventory}
            floor={false}
            saveCurrent={openSave}
            forget={forget}
            load={load}
            scan={scan}
            chooseFloor={chooseFloor}
            close={() => go(returnTo.current)}
          />
        )}
        {tab !== 'floor' && tab !== 'heroes' && (
          <div className={'workspace ' + tab}>
            {tab !== 'gear' && (
              <Ticket
                c={c}
                p={p}
                demo={!!team}
                running={running}
                stale={stale}
                report={result?.r}
                update={setP}
                edit={edit}
              />
            )}
            {editing && settings}
            <div className="content" aria-busy={refreshing} inert={refreshing}>
              {tab === 'sim' &&
                (result ? (
                  <Results
                    r={result.r}
                    c={c}
                    p={result.p}
                    load={load}
                    stale={stale}
                    busy={running}
                    current={p}
                    previous={result.previous}
                    undo={undoDuration}
                    calculate={recalculate}
                    demo={!!team}
                    improve={(slot) => go('gear', slot)}
                    heroes={() => go('heroes')}
                    save={openSave}
                    help={openHelp}
                  />
                ) : (
                  <section className="card empty">{running ? 'Расчёт…' : 'Нет результата'}</section>
                ))}
              {tab === 'gear' && (
                <Suspense fallback={loading}>
                  <Gear
                    initialSlot={gearSlot}
                    key={inventoryRevision}
                    p={p}
                    c={c}
                    saved={history}
                    inventory={inventory}
                    apply={load}
                    importFile={openImport}
                  />
                </Suspense>
              )}
              {tab === 'compare' && (
                <div className="variants">
                  <h1>Варианты</h1>
                  <Compare
                    p={p}
                    c={c}
                    saved={history}
                    load={load}
                    save={openSave}
                    remove={(id) => persist(history.filter((x) => x.id !== id))}
                  />
                </div>
              )}
            </div>
            {!editing && settings}
          </div>
        )}
        <div className="foot">
          <span>Railcraft · сверка с HSR {c.release} · неофициальная модель</span>
          <button className="link mobile-export" onClick={download}>
            Выгрузить профиль
          </button>
          <button className="link" onClick={openHelp}>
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
          forget={forget}
          floor={tab === 'floor'}
          load={load}
          scan={scan}
          chooseFloor={chooseFloor}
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
