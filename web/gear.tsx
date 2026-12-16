import { useEffect, useRef, useState, useMemo } from 'react'
import { ArrowRight, Download, PackageOpen, Upload, X } from 'lucide-react'
import { MAINS } from '../shared/inventory.js'
import {
  type Member,
  type Profile,
  type Catalog,
  type Inventory,
  type Ranked,
  type Row,
  type Manual,
  type Weights,
  fmt,
  stats,
  statValue,
  slots,
  hero,
  lethalText,
  dreamWarning,
  writeFile,
  replaceMember,
  request,
  errorText,
} from './domain'
import { Avatar, Check, Notice, guardFields } from './ui'
import { GearMenu, GearHeading, type GearMode } from './gear-menu'
import { GearRanking, percentChange } from './gear-rating'
import './gear.css'
import { farmDefaults, farmVariants, bestBySource, leadingSources } from './farming'
import { FarmSearch, FarmRewards } from './farm-search'
import { scanCandidates, defaults, fileEquipment, type Goals, meets } from './scan'
import { ScreenResult, unrestricted } from './screen-controls'
import { hasLimits, impossible, screenedVariants, type Screened } from './screen'
import { prefilter } from './prefilter'
import { MinimumStats, PanelSummary, ScanFilters } from './scan-filters'
import { PieceList } from './editor'
import { SpeedSetup, SpeedPlot, speedVariants } from './speed'
type Slot = keyof Manual['mainStats']
function RowNotes({ c, row, showDanger = false }: { c: Catalog; row: Row; showDanger?: boolean }) {
  return (
    <>
      {showDanger && row.dreamWipe != null && <small className="bad">{dreamWarning(row.dreamWipe)}</small>}
      {row.enemyEnergy && (
        <small className="energy-brief">
          Энергия за удары +{fmt(row.enemyEnergy.credited, 2)}
          {row.enemyEnergy.overflow > 1e-6 && ' · сверх лимита ' + fmt(row.enemyEnergy.overflow, 2)}
          {!!row.enemyEnergy.drained && ' · потеряно ' + fmt(row.enemyEnergy.drained, 2)} · сверхспособностей{' '}
          {row.ults}
        </small>
      )}
      {showDanger && row.firstLethal && <small className="bad">{lethalText(c, row.firstLethal)}</small>}
      {row.retarget?.map(({ charId, from, to }) => (
        <small key={charId} className="change">
          Автовыбор · {hero(c, charId).name} меняет цель. {hero(c, from).name} → {hero(c, to).name}
        </small>
      ))}
    </>
  )
}
import {
  setVariants,
  setChoices as allSetChoices,
  coneVariants,
  upgradeVariants,
  type UpgradeRange,
  type Variant,
  type SetMode,
  type ConeOptions,
} from './loadouts'
import { SetSearch, ConeSearch, UpgradeSearch } from './set-search'
import { substitute } from '../shared/schema.js'
import type { Stored } from './domain'
import { LineupSearch, teamOptions, allHeroes } from './lineup'
import { rankBatches } from './batch'
import { ratingRows } from './rating'
import { timeLabel } from './objective'
import { defeatGoal, rankingScore } from '../shared/objective.js'
import { Sensitivity } from './sensitivity-view'
import { Paired } from './paired'
import { partyDefaults, partySearch } from './exchange'
import { Exchange, Moves } from './exchange-ui'
type Selection = Record<Slot, string[]>
const alt: Selection = {
  body: ['critRate', 'critDmg'],
  feet: ['spd', 'atkPct'],
  sphere: ['atkPct'],
  rope: ['atkPct', 'energyRegen'],
}
function choicesFor(m: Member) {
  const out = structuredClone(alt)
  const r = m.relics
  if (r && 'mainStats' in r)
    for (const key of Object.keys(out) as Slot[]) out[key] = [...new Set([r.mainStats[key], ...out[key]])]
  return out
}
function makeVariants(m: Member, choices: Selection): Variant[] {
  const r = m.relics
  if (!r || 'items' in r) return []
  const rows: Variant[] = []
  for (const body of choices.body)
    for (const feet of choices.feet)
      for (const sphere of choices.sphere)
        for (const rope of choices.rope) {
          const mainStats = { body, feet, sphere, rope }
          const changed = (Object.keys(mainStats) as Slot[]).filter((k) => mainStats[k] !== r.mainStats[k])
          if (changed.length)
            rows.push({
              m: { ...m, relics: { ...r, mainStats } },
              label: changed.map((k) => slots[k] + ' · ' + stats[mainStats[k]]).join(', '),
            })
        }
  return rows
}
function Selector({
  m,
  c,
  choices,
  set,
}: {
  m: Member
  c: Catalog
  choices: Selection
  set: (c: Selection) => void
}) {
  const r = m.relics
  if (!r || 'items' in r)
    return (
      <Notice>
        Для перебора основных характеристик выберите ручную сборку в настройках героя. Для подбора отдельных
        предметов откройте «Из моих вещей».
      </Notice>
    )
  return (
    <div className="stack">
      <p>
        Сравним сочетания основных характеристик на одинаковых комплектах 5★ +15. Вторичные характеристики
        останутся прежними.
      </p>
      {(Object.keys(choices) as Slot[]).map((k) => {
        const options = MAINS[k].filter(
          (s) =>
            !s.startsWith('dmgBonus_') ||
            s === 'dmgBonus_' + hero(c, m.charId).element ||
            r.mainStats[k] === s,
        )
        return (
          <div key={k} className="choice-row">
            <b>{slots[k]}</b>
            <div className="chips">
              {options.map((s) => (
                <button
                  key={s}
                  aria-pressed={choices[k].includes(s)}
                  onClick={() => {
                    const next = choices[k].includes(s)
                      ? choices[k].filter((x) => x !== s)
                      : [...choices[k], s]
                    set({ ...choices, [k]: next })
                  }}
                >
                  {stats[s]}
                  {r.mainStats[k] === s && <i />}
                </button>
              ))}
            </div>
          </div>
        )
      })}
      <small>Точкой отмечены текущие характеристики. В каждом слоте нужен хотя бы один вариант.</small>
    </div>
  )
}
type Props = {
  p: Profile
  c: Catalog
  saved: Stored[]
  inventory?: Inventory
  importFile: () => void
  apply: (p: Profile) => void
}
export function Gear({ initialSlot, ...props }: Props & { initialSlot: number }) {
  const [slot, setSlot] = useState(initialSlot)
  const [task, setTask] = useState<GearMode>()
  const { p, inventory } = props
  const i = Math.min(slot, p.team.length - 1)
  const r = p.team[i].relics
  const mode = task ?? (inventory ? 'scan' : r && 'mainStats' in r ? 'main' : 'cones')
  return (
    <SearchPanel
      key={JSON.stringify(p) + '-' + i}
      {...props}
      slot={i}
      selectSlot={setSlot}
      mode={mode}
      setMode={setTask}
    />
  )
}
function SearchPanel({
  p,
  c,
  saved,
  inventory,
  apply,
  importFile,
  slot,
  selectSlot,
  mode,
  setMode,
}: Props & {
  slot: number
  selectSlot: (slot: number) => void
  mode: GearMode
  setMode: (value: GearMode) => void
}) {
  const m = p.team[slot]
  const [expanded, setExpanded] = useState(true)
  const [editing, setEditing] = useState(false)
  const [party, configureParty] = useState(() => partyDefaults(p))
  const exchange = useMemo(
    () => (mode === 'party' ? partySearch(c, p, party, inventory) : undefined),
    [p, c, party, mode, inventory],
  )
  const [upgrades, setUpgrades] = useState<UpgradeRange>('next')
  const [farming, setFarming] = useState(() => farmDefaults(c, m))
  const [bySource, setBySource] = useState(true)
  const drops = useMemo(
    () => (mode === 'farm' ? farmVariants(c, p, slot, farming) : []),
    [c, p, slot, mode, farming],
  )
  const [lineup, filterLineup] = useState(allHeroes)
  const [completed, setCompleted] = useState(0)
  const [choices, setChoices] = useState<Selection>(() => choicesFor(m))
  const [sets, filterSets] = useState(() => allSetChoices(c))
  const [setModeKey, setSetMode] = useState<SetMode>('cavern')
  const [coneOptions, setConeOptions] = useState<ConeOptions>({
    source: 'catalog',
    rank: m.lightcone?.superimposition || 1,
    rarity: 0,
  })
  const [constraints, configure] = useState(defaults)
  const [bounds, setBounds] = useState(unrestricted)
  const [screened, setScreened] = useState<Screened>()
  const [goals, changeGoals] = useState<Goals>({})
  const [range, setRange] = useState({ from: 110, to: 170, step: 2 })
  const [rank, setRank] = useState<Ranked>()
  const [safeOnly, setSafeOnly] = useState(false)
  const [weights, setWeights] = useState<Weights>()
  const [progress, setProgress] = useState('')
  const [err, setErr] = useState('')
  const [pageSize, more] = useState(10)
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  const file = useMemo(
    () => (inventory ? fileEquipment(c, p, slot, inventory) : undefined),
    [c, p, slot, inventory],
  )
  const own = file?.own ?? []
  const cone = file?.cone
  const owned = inventory?.characters.find((x) => x.charId === m.charId)
  const source = inventory?.hoyo ? 'HoYoLAB' : 'файла'
  const scan = useMemo(() => {
    if (!inventory || mode !== 'scan') return null
    const extras = constraints.cones
      ? coneVariants(
          c,
          p,
          slot,
          {
            source: 'inventory',
            rank: 1,
            rarity: 0,
            borrow: constraints.taken,
            locked: constraints.locked,
            maxLevel: constraints.maxLevel,
          },
          inventory.cones,
        )
      : []
    return scanCandidates(c, p, slot, inventory, constraints, extras)
  }, [c, p, slot, inventory, mode, constraints])
  const constrained = !!scan && hasLimits(bounds)
  const allVariants: (Variant & { team?: Member[] })[] = exchange
    ? exchange.variants.map((v) => ({ ...v, m: v.team[slot] }))
    : mode === 'farm'
      ? drops
      : mode === 'speed'
        ? speedVariants(m, range)
        : mode === 'main'
          ? makeVariants(m, choices)
          : mode === 'scan'
            ? (scan?.variants ?? [])
            : mode === 'sets'
              ? setVariants(c, m, setModeKey, sets)
              : mode === 'lineup'
                ? teamOptions(c, p, slot, lineup, saved, inventory)
                : mode === 'upgrades'
                  ? upgradeVariants(c, m, upgrades)
                  : mode === 'cones'
                    ? coneVariants(c, p, slot, coneOptions, inventory?.cones)
                    : []
  const variants: typeof allVariants = screened && scan ? screenedVariants(scan, screened) : allVariants
  const clear = () => {
    active.current?.abort()
    active.current = null
    setRank(undefined)
    setEditing(false)
    setWeights(undefined)
    setScreened(undefined)
    setCompleted(0)
    setProgress('')
    setErr('')
    more(10)
  }
  function equip(member?: Member) {
    if (member) apply(replaceMember(p, slot, member))
  }
  async function calculate() {
    clear()
    setExpanded(false)
    const controller = new AbortController()
    active.current = controller
    try {
      setProgress('Расчёт…')
      if (mode === 'weights') {
        const weights = await request<Weights>('weights', { profile: p, slot }, controller.signal)
        if (!controller.signal.aborted) setWeights(weights)
        return
      }
      let jobs = allVariants
      if (constrained && scan) {
        setProgress('Проверка порогов…')
        const result = await prefilter(p, slot, scan, bounds, controller.signal, (n) =>
          setProgress('Проверено панелей · ' + fmt(n)),
        )
        controller.signal.throwIfAborted()
        setScreened(result)
        jobs = screenedVariants(scan, result)
        if (!jobs.length) return
      }
      const started = performance.now()
      const display = (n: number) => {
        const left = n === 0 ? 0 : Math.ceil(((performance.now() - started) * (jobs.length - n)) / n / 1000)
        setProgress(
          'Проверено ' +
            fmt(n) +
            ' из ' +
            fmt(jobs.length) +
            (left > 1 ? ' · около ' + left + ' с осталось' : ''),
        )
        setCompleted(n)
      }
      display(0)
      const merged = await rankBatches(
        p,
        slot,
        exchange ? exchange.variants.map((v) => v.team) : jobs.map((v) => v.m),
        exchange ? 'party' : mode === 'lineup' ? 'lineup' : 'gear',
        controller.signal,
        (input) => request<Ranked>('rank', input, controller.signal),
        display,
      )
      if (
        constrained &&
        merged.rows.some((row) => row.index >= 0 && !meets(row, bounds.minimum, bounds.maximum))
      )
        throw new Error('Характеристики в бою отличаются от предварительной проверки. Повторите подбор.')
      if (!controller.signal.aborted) setRank(merged)
    } catch (e) {
      if (!controller.signal.aborted) {
        controller.abort()
        setErr(errorText(e))
      }
    } finally {
      if (active.current === controller) {
        active.current = null
        setProgress('')
      }
    }
  }
  function resultAt(index: number) {
    const v = variants[index]
    return v.team ? { ...p, team: v.team } : substitute(p, slot, v.m)
  }
  const base = rank?.rows.find((r) => r.index === -1)
  // Filter before grouping by farm. A lower-scoring piece from the same
  // source may be the only one that survives the selected encounter.
  const unsafe = (row: Row) => !!row.firstLethal || row.dreamWipe != null
  const risky = rank?.rows.filter((row) => row.index !== -1 && unsafe(row)).length ?? 0
  const filtered =
    rank?.rows.filter((row) => row.index === -1 || ((!safeOnly || !unsafe(row)) && meets(row, goals))) ?? []
  const routes = mode === 'farm' && !farming.source
  const matching = routes && bySource ? bestBySource(drops, filtered) : filtered
  const lead = routes && bySource ? leadingSources(matching) : null
  const visible = matching.slice(0, pageSize)
  const leaders = matching.filter((row) => row.index !== -1).slice(0, 10)
  if (base && !visible.includes(base)) visible.push(base)
  const compact = mode === 'cones' && !!rank && !editing
  return (
    <div className="gear-layout">
      <GearMenu
        c={c}
        p={p}
        slot={slot}
        mode={mode}
        selectSlot={selectSlot}
        expanded={expanded}
        setExpanded={setExpanded}
        selectMode={(v) => {
          clear()
          changeGoals({})
          setMode(v)
        }}
      />
      <div className="gear-flow">
        <GearHeading
          c={c}
          p={p}
          slot={slot}
          mode={mode}
          options={coneOptions}
          edit={compact ? () => setEditing(true) : undefined}
        />
        {!compact && (
          <section
            className="stack search-panel"
            onClickCapture={(e) => {
              if (e.target instanceof Element && e.target.closest('.primary')) guardFields(e)
            }}
          >
            {exchange && (
              <Exchange
                c={c}
                p={p}
                settings={party}
                change={(v) => {
                  clear()
                  configureParty(v)
                }}
                search={exchange}
                inventory={inventory}
                slot={slot}
                importFile={importFile}
              />
            )}
            {!exchange && mode !== 'lineup' && Object.keys(m.statOverrides).length > 0 && (
              <Notice>Ручные значения в характеристиках могут скрыть разницу между вещами.</Notice>
            )}
            {mode === 'farm' && (
              <FarmSearch
                m={m}
                c={c}
                options={farming}
                onChange={(v) => {
                  clear()
                  setFarming(v)
                }}
              />
            )}
            {mode === 'lineup' && (
              <LineupSearch
                p={p}
                c={c}
                slot={slot}
                options={lineup}
                variants={variants}
                onChange={(v) => {
                  clear()
                  filterLineup(v)
                }}
              />
            )}
            {mode === 'main' && (
              <Selector
                m={m}
                c={c}
                choices={choices}
                set={(v) => {
                  clear()
                  setChoices(v)
                }}
              />
            )}
            {mode === 'speed' && (
              <SpeedSetup
                range={range}
                set={(v) => {
                  clear()
                  setRange(v)
                }}
                valid={!!variants.length}
              />
            )}
            {mode === 'sets' && (
              <SetSearch
                c={c}
                m={m}
                mode={setModeKey}
                setMode={(v) => {
                  clear()
                  setSetMode(v)
                }}
                options={sets}
                onChange={(v) => {
                  clear()
                  filterSets(v)
                }}
              />
            )}
            {mode === 'cones' && (
              <ConeSearch
                c={c}
                m={m}
                available={!!inventory?.cones.length}
                options={coneOptions}
                onChange={(v) => {
                  clear()
                  setConeOptions(v)
                }}
              />
            )}
            {mode === 'upgrades' && (
              <UpgradeSearch
                m={m}
                c={c}
                range={upgrades}
                available={!!variants.length}
                onChange={(v) => {
                  clear()
                  setUpgrades(v)
                }}
              />
            )}
            {mode === 'weights' && (
              <p>
                Добавим по одному среднему усилению реликвии 5★ и заново рассчитаем весь бой. Порядок действий
                может измениться. Это локальная оценка для текущей сборки.
              </p>
            )}
            {mode === 'scan' &&
              (!inventory ? (
                <div className="empty">
                  <PackageOpen />
                  <h3>Реликвии для подбора</h3>
                  <p>
                    Подключите HoYoLAB или загрузите JSON из Fribbels, HSR Scanner или Enka.Network. История и
                    полный инвентарь останутся в браузере.
                  </p>
                  <button className="ghost" onClick={importFile}>
                    <Upload />
                    Импортировать
                  </button>
                </div>
              ) : (
                <>
                  <div className="inline spread">
                    <b>
                      {inventory.hoyo
                        ? 'HoYoLAB · ' + fmt(inventory.items.length) + ' реликвий'
                        : 'В инвентаре ' + fmt(inventory.items.length) + ' вещей'}
                    </b>
                    <button className="link" onClick={importFile}>
                      Заменить
                    </button>
                  </div>
                  {!!file?.retained && (
                    <small>
                      На совпавших вещах сохранена скорость текущего отряда · {file.retained}. Для смены
                      границы у всех вещей обновите текущий отряд при импорте.
                    </small>
                  )}
                  {file?.remapped && (
                    <small>
                      Номера вещей изменились. Совпадающие экземпляры сверены по характеристикам и количеству.
                    </small>
                  )}
                  <details className="expand">
                    <summary>
                      Экипировка героя из {source} · {own.length}/6
                    </summary>
                    {file?.incompleteCard ? (
                      <Notice alert>
                        Сборка неполная. Проверьте карточку через «Заменить». Доступные реликвии можно
                        сравнивать отдельно.
                      </Notice>
                    ) : (
                      <p>
                        {owned
                          ? 'Эйдолоны и следы будут взяты из ' + source + '.'
                          : 'Эйдолоны и следы останутся прежними.'}{' '}
                        {cone
                          ? 'Конус · ' + c.lightcones.find((x) => x.id === cone.id)?.name
                          : 'Подходящего конуса нет, текущий будет снят.'}{' '}
                        Ручные параметры сбросятся.
                      </p>
                    )}
                    <PieceList items={own} c={c} />
                    {file?.piecesBusy && (
                      <Notice alert>
                        Часть этих реликвий уже носит союзник. Сначала освободите их или подберите замену.
                      </Notice>
                    )}
                    {file?.coneBusy && (
                      <Notice alert>Конус из {source} уже носит союзник. Свободной копии нет.</Notice>
                    )}
                    <button className="ghost" disabled={!file?.member} onClick={() => equip(file?.member)}>
                      Надеть из {source}
                    </button>
                    {file?.withoutCone && (
                      <button className="ghost" onClick={() => equip(file.withoutCone)}>
                        Надеть без конуса
                      </button>
                    )}
                  </details>
                  {scan && (
                    <ScanFilters
                      scan={scan}
                      inventory={inventory}
                      own={own}
                      c={c}
                      options={constraints}
                      bounds={bounds}
                      onBounds={(v) => {
                        clear()
                        setBounds(v)
                      }}
                      onChange={(v) => {
                        clear()
                        if (v === defaults) setBounds(unrestricted)
                        configure(v)
                      }}
                    />
                  )}
                </>
              ))}
            {file &&
              file.conflicts.length > 0 &&
              (mode === 'scan' || (mode === 'lineup' && lineup.source === 'inventory')) && (
                <Notice alert>
                  В этом файле не удалось найти все вещи союзников (
                  {file.conflicts.map((id) => hero(c, id).name).join(', ')}). Загрузите исходный файл или
                  заново соберите отряд в окне импорта.
                </Notice>
              )}
            {variants.length > 1024 && (
              <Notice alert>
                Лимит в 1 024 варианта превышен. Уточните фильтры или сравните конусы на уровне 80/80.
              </Notice>
            )}
            {screened && <ScreenResult result={screened} count={variants.length} />}
            {err && <Notice alert>{err}</Notice>}
            {progress && mode !== 'weights' && (
              <progress
                aria-label="Проверено вариантов"
                value={constrained && !screened ? undefined : completed}
                max={Math.max(1, variants.length)}
              />
            )}
            <div className="inline spread wrap">
              <small role="status">
                {progress ||
                  (mode === 'weights'
                    ? 'Одно усиление за прогон'
                    : constrained && !screened
                      ? 'Пороги до отбора'
                      : 'Вариантов · ' + fmt(variants.length))}
              </small>
              {progress ? (
                <button className="ghost" onClick={clear}>
                  <X />
                  Отмена
                </button>
              ) : (
                <button
                  className="primary"
                  disabled={
                    mode !== 'weights' &&
                    (!allVariants.length || allVariants.length > 1024 || (constrained && impossible(bounds)))
                  }
                  onClick={calculate}
                >
                  {mode === 'weights'
                    ? 'Рассчитать веса'
                    : mode === 'speed'
                      ? 'Построить график'
                      : 'Сравнить варианты'}
                  <ArrowRight />
                </button>
              )}
            </div>
          </section>
        )}
        {rank && mode === 'speed' && (
          <SpeedPlot c={c} rank={rank} apply={(i) => apply(replaceMember(p, slot, variants[i].m))} />
        )}
        {rank && mode !== 'speed' && (
          <section className="gear-results">
            {matching.length === 1 && (
              <Notice>
                {safeOnly && risky > 0
                  ? 'С учётом ограничений и выживания замен не осталось. Проверьте условия боя и фильтры.'
                  : 'Ни один вариант не достиг заданных порогов. Смягчите ограничения или расширьте отбор.'}
              </Notice>
            )}
            {base && (
              <GearRanking
                c={c}
                p={p}
                slot={slot}
                mode={mode}
                base={base}
                rows={visible}
                variants={variants}
                profileAt={resultAt}
                apply={apply}
                more={matching.length > pageSize ? () => more(pageSize + 20) : undefined}
                details={(row, v) => (
                  <>
                    {mode === 'lineup' && <Avatar id={v?.m.charId || m.charId} size={32} />}
                    {v?.note && <small>{v.note}</small>}
                    {v?.team && <Moves c={c} p={p} team={v.team} />}
                    {drops[row.index] && <FarmRewards farm={drops[row.index].farm} c={c} />}
                    {mode === 'upgrades' &&
                      v &&
                      row.difference === 0 &&
                      row.reachedAt === base?.reachedAt &&
                      row.spentCycles === base?.spentCycles && (
                        <small>
                          Урон в этой модели не изменился. Проверьте условия срабатывания и выбранную ротацию.
                        </small>
                      )}
                    {exchange && <small>Показатели героя · {hero(c, m.charId).name}</small>}
                    <RowNotes c={c} row={row} />
                    <PanelSummary row={row} />
                    <small>
                      {row.rotation} · Пробитий {row.breaks}
                    </small>
                    {mode !== 'cones' &&
                      !exchange &&
                      v?.m.relics &&
                      'items' in v.m.relics &&
                      (mode === 'farm' ? (
                        <details className="farm-items">
                          <summary>Все шесть предметов</summary>
                          <PieceList items={v.m.relics.items} c={c} />
                        </details>
                      ) : (
                        <PieceList items={v.m.relics.items} c={c} />
                      ))}
                  </>
                )}
              />
            )}
            <div className="stack gear-filters">
              <div className="inline spread wrap">
                <h3>
                  {p.battle.targetDamage || defeatGoal(p.enemy) ? 'Рейтинг по времени' : 'Рейтинг по урону'}
                </h3>
                <button
                  className="ghost small"
                  onClick={() =>
                    writeFile('railcraft-' + mode, {
                      model: c.model,
                      release: c.release,
                      profile: p,
                      mode,
                      ...(mode === 'farm' ? { farming } : {}),
                      ...(exchange ? { party, truncated: exchange.truncated } : {}),
                      slot,
                      goals,
                      ...(scan ? { filters: constraints } : {}),
                      ...(screened
                        ? {
                            limits: bounds,
                            screened: {
                              checked: screened.checked,
                              passed: screened.passed,
                              incomplete: screened.incomplete,
                              byScore: screened.byScore,
                            },
                          }
                        : {}),
                      baseline: rank.baseline,
                      rows: ratingRows(rank.rows, variants, m),
                    })
                  }
                >
                  <Download />
                  Рейтинг JSON
                </button>
              </div>
              <small>
                {rank.rows.some((x) => x.firstLethal) &&
                  (p.battle.stopOnLethal
                    ? 'При нехватке HP учтён урон до остановки боя. '
                    : 'После смертельного удара расчёт продолжился с 1 HP. Урон и время после него условны. ')}
                База · {fmt(base ? rankingScore(base) : rank.baseline)}
                {defeatGoal(p.enemy) ? ' HP' : ''}.{' '}
                {p.battle.targetDamage &&
                  'Сначала идут варианты, которые быстрее достигают цели. При равенстве выигрывает больший урон. '}
                {defeatGoal(p.enemy)
                  ? p.enemy.defeatAll
                    ? 'Сначала по расходу циклов, затем по времени и суммарной потере HP целей. В проценты входят потери при появлении и расход HP боссами. Избыток урона не учитывается.'
                    : 'Сначала по времени до победы, затем по снятым HP. Проценты показывают изменение урона по HP.'
                  : 'Проценты показывают изменение урона за весь бой.'}
              </small>
              {risky > 0 && (
                <div>
                  <Check
                    label="Скрыть замены с нехваткой HP или захватом всего отряда"
                    checked={safeOnly}
                    onChange={(value) => {
                      setSafeOnly(value)
                      more(10)
                    }}
                  />
                  <small>
                    Таких замен · {fmt(risky)} из {fmt(rank.rows.length - 1)}. Исходная сборка остаётся для
                    сравнения. В JSON сохраняются все варианты.
                  </small>
                </div>
              )}
              <MinimumStats
                goals={goals}
                onChange={(v) => {
                  more(10)
                  changeGoals(v)
                }}
                count={filtered.length - 1}
                total={rank.rows.length - 1}
              />
              {routes && (
                <div className="stack">
                  <Check
                    label="Только лучшая замена для каждого места"
                    checked={bySource}
                    onChange={(v) => {
                      more(10)
                      setBySource(v)
                    }}
                  />
                  {lead && (
                    <small>
                      Показано мест добычи · {matching.length - 1}. Выбран лучший вариант по каждой паре
                      наборов среди прошедших фильтр. Прибавки не суммируются.
                    </small>
                  )}
                  {lead &&
                    lead.count > 0 &&
                    (!lead.improves ? (
                      <Notice>Ни одна из показанных замен не превзошла исходную сборку.</Notice>
                    ) : (
                      lead.count > 1 && (
                        <Notice>
                          Мест с одинаковым лучшим результатом · {lead.count}. Можно выбрать по второму
                          комплекту в наградах.
                        </Notice>
                      )
                    ))}
                </div>
              )}
              {scan && inventory?.speedBounds && leaders.length > 0 && (
                <Sensitivity
                  key={matching.map((r) => r.index).join(',')}
                  p={p}
                  c={c}
                  slot={slot}
                  inventory={inventory}
                  limits={bounds}
                  apply={apply}
                  choices={matching.filter((r) => r.index >= 0).map((r) => variants[r.index])}
                />
              )}
              {base && leaders.length > 0 && (
                <Paired
                  key={leaders.map((r) => r.index).join(',')}
                  profile={p}
                  source="gear"
                  apply={apply}
                  entries={[
                    { name: 'Текущая сборка', team: p.team, baseline: base.total },
                    ...leaders.map((row) => {
                      const variant = variants[row.index]
                      return {
                        name: variant.label,
                        team: resultAt(row.index).team,
                        baseline: row.total,
                      }
                    }),
                  ]}
                />
              )}
            </div>
          </section>
        )}
        {weights && (
          <section className="card stack">
            <h3>Прирост от усиления</h3>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Характеристика</th>
                    <th>Добавлено</th>
                    <th>{defeatGoal(p.enemy) ? 'Снято HP' : 'Урон'}</th>
                    <th>Прирост</th>
                    {(p.battle.targetDamage || defeatGoal(p.enemy)) && <th>Время до цели</th>}
                  </tr>
                </thead>
                <tbody>
                  {weights.rows.map((row) => (
                    <tr key={row.stat}>
                      <td>
                        {stats[row.stat]}
                        <RowNotes c={c} row={row} showDanger />
                      </td>
                      <td>{statValue(row.stat, row.value)}</td>
                      <td>{fmt(rankingScore(row))}</td>
                      <td>{percentChange(row.delta)}</td>
                      {row.reachedAt !== undefined && <td>{timeLabel(row.reachedAt, row.spentCycles)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
