import { affinity, rankText } from '../shared/affinitive.js'
import { useState } from 'react'
import {
  hasNovaflare,
  coneLevels,
  coneLevel,
  wornCone,
  inactiveAt,
  traceLevel,
  traceCap,
} from '../shared/progression.js'
import {
  ArrowUp,
  ArrowDown,
  ChevronRight,
  SlidersHorizontal,
  UsersRound,
  Crosshair,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { Priority, firstRule } from './priority'
import { maxSteps, validSequence, sequenceSteps } from '../shared/strategy.js'
import { PieceEditor } from './piece-editor'
import { AhaSettings } from './aha'
import { coneNote } from './loadouts'
import { MAINS, SUB_STATS, mainValue } from '../shared/inventory.js'
import { identity, validateProfile } from '../shared/schema.js'
import { WaveFormation, withHP } from './formation'
import { Hall } from './hall'
import { attackSummary } from '../shared/attack-mode.js'
import { EnemyAttacks } from './incoming'
import { encounter, changeEnemy, resizeFormation } from '../shared/formation.js'
import {
  type Profile,
  type Member,
  type Catalog,
  type Preset,
  supportLabel,
  type Manual,
  type Piece,
  lcName,
  hero,
  elements,
  levels,
  paths,
  traceNames,
  stats,
  flat,
  statValue,
  slots,
  fmt,
  setName,
  replaceMember,
  errorText,
} from './domain'
import { PreviewBar, usePreview, PanelSources } from './preview'
import { Avatar, Element, Numeric, Check, Modal, Notice, Segments } from './ui'

type Props = { p: Profile; c: Catalog; update: (v: Profile) => void }
const levelOptions = (a: number, b: number, prefix = '') =>
  levels(a, b).map((n) => (
    <option key={n} value={n}>
      {prefix}
      {n}
    </option>
  ))
export function PieceList({ items, c }: { items: Piece[]; c: Catalog }) {
  return (
    <div className="pieces">
      {items.map((item) => (
        <details key={item.id}>
          <summary>
            {slots[item.slot]} +{item.level} · {setName(c, item.setId)}
            {item.id.startsWith('sim-') && <small className="good">Виртуальная вещь</small>}
            {item.id.startsWith('hand-') && <small className="good">Ручной ввод</small>}
            <small>
              {stats[item.main]} {statValue(item.main, mainValue(item.main, item.level))}
            </small>
          </summary>
          <small>
            {item.id} ‧{' '}
            {Object.entries(item.subStats)
              .map(([k, v]) => stats[k] + ' ' + statValue(k, v))
              .join(' · ')}
          </small>
        </details>
      ))}
    </div>
  )
}
function ManualEditor({ r, c, edit }: { r: Manual; c: Catalog; edit: (r: Manual) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Check
        label="Два пещерных комплекта по 2 предмета"
        checked={!!r.pair}
        onChange={(v) => {
          const { pair, ...other } = r
          const ids = c.relics.filter((s) => s.kind === 'cavern').map((s) => s.id)
          const first = r.set4 ?? ids[0]
          edit(
            v
              ? { ...other, set4: null, pair: [first, ids.find((id) => id !== first)!] }
              : { ...other, set4: pair?.[0] ?? null },
          )
        }}
      />
      {r.pair ? (
        <div className="fields two">
          {([0, 1] as const).map((i) => (
            <label key={i} className="field">
              Комплект {i + 1} · 2 предмета
              <select
                aria-label={'Пещерный комплект ' + (i + 1)}
                value={r.pair![i]}
                onChange={(e) => {
                  const pair: [string, string] = [...r.pair!]
                  pair[i] = e.target.value
                  edit({ ...r, pair })
                }}
              >
                {c.relics
                  .filter((s) => s.kind === 'cavern' && s.id !== r.pair![1 - i])
                  .map((s) => (
                    <option value={s.id} key={s.id}>
                      {s.name}
                    </option>
                  ))}
              </select>
            </label>
          ))}
        </div>
      ) : (
        <label className="field">
          Пещерные реликвии · 4 предмета
          <select value={r.set4 ?? ''} onChange={(e) => edit({ ...r, set4: e.target.value || null })}>
            <option value="">Без бонуса комплекта</option>
            {c.relics
              .filter((s) => s.kind === 'cavern')
              .map((s) => (
                <option value={s.id} key={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
        </label>
      )}
      <label className="field">
        Планарные украшения · 2 предмета
        <select value={r.set2 ?? ''} onChange={(e) => edit({ ...r, set2: e.target.value || null })}>
          <option value="">Без бонуса комплекта</option>
          {c.relics
            .filter((s) => s.kind === 'planar')
            .map((s) => (
              <option value={s.id} key={s.id}>
                {s.name}
              </option>
            ))}
        </select>
      </label>
      <div className="fields two">
        {(Object.keys(r.mainStats) as (keyof Manual['mainStats'])[]).map((k) => (
          <label className="field" key={k}>
            {slots[k]}
            <select
              value={r.mainStats[k]}
              onChange={(e) => edit({ ...r, mainStats: { ...r.mainStats, [k]: e.target.value } })}
            >
              {MAINS[k].map((s) => (
                <option key={s} value={s}>
                  {stats[s]}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <details className="expand" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>Дополнительные характеристики</summary>
        <p>
          Укажите число усилений. Каждый шаг равен среднему значению для реликвии 5★. Вручную можно задать
          теоретическую сборку без привязки к отдельным вещам.
        </p>
        <div className="fields two">
          {SUB_STATS.map((k) => (
            <Numeric
              key={k}
              label={stats[k]}
              unit={'× ' + statValue(k, c.rolls[k])}
              min={0}
              max={36}
              value={r.subStats[k] ?? 0}
              onChange={(n) => edit({ ...r, subStats: { ...r.subStats, [k]: n || 0 } })}
            />
          ))}
        </div>
      </details>
    </>
  )
}
function UnitEditor({
  c,
  p,
  i,
  update,
  close,
}: {
  c: Catalog
  p: Profile
  i: number
  update: Props['update']
  close: () => void
}) {
  const [m, setM] = useState<Member | undefined>(p.team[i])
  const [picker, setPicker] = useState(!m)
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<'gear' | 'panel' | 'policy'>('gear')
  const [fine, editFine] = useState(false)
  const preview = usePreview(p, i, fine || picker ? undefined : m)
  const [error, setError] = useState('')
  const [move, setMove] = useState(i)
  const char = m && hero(c, m.charId)
  const choose = (id: string) => {
    setM(structuredClone(hero(c, id).member))
    setPicker(false)
    setQuery('')
    setError('')
    setTab('gear')
  }
  const match = (s: string) => s.toLowerCase().replaceAll('ё', 'е').trim()
  const occupied = new Set(p.team.filter((_, index) => i !== index).map((x) => identity(x.charId)))
  const choices = c.characters.filter(
    (h) =>
      !occupied.has(identity(h.id)) &&
      match([h.name, h.nameEn, elements[h.element], paths[h.path], h.id].join(' ')).includes(match(query)),
  )
  function save() {
    try {
      const next = replaceMember(p, i, m)
      if (move !== i) {
        const [member] = next.team.splice(i, 1)
        next.team.splice(move, 0, member)
      }
      update(validateProfile(next, c))
      close()
    } catch (e) {
      setError(errorText(e))
    }
  }
  if (picker || !m || !char)
    return (
      <Modal title="Выбор героя" close={close} wide>
        <div className="modal-content stack">
          <label className="search">
            <Search />
            <input
              placeholder="Имя, стихия или путь"
              aria-label="Поиск героя"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          {!choices.length && (
            <Notice>
              Героев не найдено. Проверьте имя или путь. Участники отряда и их другие формы скрыты.
            </Notice>
          )}
          <div className="roster">
            {choices.map((h) => (
              <button className="pick" key={h.id} onClick={() => choose(h.id)}>
                <Avatar id={h.id} size={48} />
                <span>
                  {h.name}
                  <small>
                    {paths[h.path]} ·{' '}
                    {h.support === 'tested'
                      ? 'есть тесты'
                      : h.support === 'custom'
                        ? 'частично'
                        : 'авторазбор'}
                  </small>
                </span>
              </button>
            ))}
          </div>
        </div>
      </Modal>
    )
  const change = (part: Partial<Member>) => {
    setError('')
    setM({ ...m, ...part, ...('lightcone' in part ? { coneSource: undefined } : {}) })
  }
  const policy = (changePolicy: Partial<Member['policy']>) =>
    change({ policy: { ...m.policy, ...changePolicy } })
  const ex = affinity(m.charId)
  const stages = m.charId === '1213'
  const validSteps = validSequence(m.policy.sequence, stages)
  const basePanel = preview?.data?.equipped
  const clearGear = () => change({ relics: structuredClone(char.member.relics) })
  const statsKeys = Object.keys(m.statOverrides)
  const equipped = c.lightcones.find((l) => l.id === m.lightcone?.id)
  if (fine)
    return (
      <PieceEditor
        c={c}
        p={p}
        m={m}
        i={i}
        cancel={() => editFine(false)}
        apply={(items) => {
          change({ relics: { items } })
          editFine(false)
        }}
      />
    )
  return (
    <Modal title="Настройка героя" close={close} wide>
      <div className="modal-content stack">
        <div className="inline intro">
          <Avatar id={char.id} size={60} />
          <div>
            <h2>{char.name}</h2>
            <small>
              {paths[char.path]} · {elements[char.element]} · ур. {m.level ?? 80}
            </small>
            {char.guide && (
              <a className="link" href={char.guide} rel="noreferrer" target="_blank">
                Гайд Prydwen ↗
              </a>
            )}
          </div>
          <button className="ghost" onClick={() => setPicker(true)}>
            Заменить
          </button>
        </div>
        {char.support !== 'tested' && (
          <Notice>
            {char.support === 'auto'
              ? 'Навыки разобраны автоматически. Уникальные механики могут отсутствовать.'
              : 'Частичная модель. Ротация и условия срабатывания приближённые.'}
          </Notice>
        )}
        <Segments
          choices={{ gear: 'Сборка', panel: 'Характеристики', policy: 'Ротация' }}
          value={tab}
          onChange={setTab}
        />
        {tab !== 'policy' && <PreviewBar value={preview} />}
        {statsKeys.length > 0 && (
          <Notice>
            Значения вручную имеют приоритет над экипировкой. Задано полей — {statsKeys.length}.{' '}
            <button className="link" onClick={() => change({ statOverrides: {} })}>
              Сбросить
            </button>
          </Notice>
        )}
        {tab === 'gear' && (
          <>
            <div className="inline wrap">
              <label className="field">
                Уровень героя
                <select
                  aria-label="Уровень героя"
                  value={m.level ?? 80}
                  onChange={(e) =>
                    change({
                      level: +e.target.value,
                      inactiveTraces: inactiveAt(+e.target.value, m.inactiveTraces),
                    })
                  }
                >
                  {levelOptions(70, 80)}
                </select>
              </label>
              <small>После последнего возвышения. Следы с 75-го и 80-го уровня открываются вручную.</small>
            </div>
            {hasNovaflare(m.charId) && (
              <small>
                В расчёте используются обновлённые способности Novaflare. Проверьте, что в игре включено
                усиление персонажа.
              </small>
            )}
            {ex && (
              <div className="stack">
                <Check
                  label="Судьбоносный Эйдолон · EX1"
                  checked={!!m.affinitive}
                  onChange={(on) => change({ affinitive: on })}
                />
                <small>
                  {m.affinitive == null ? 'Статус неизвестен, считаем выключенным. ' : ''}Не зависит от E0–E6.{' '}
                  {ex.detail}
                </small>
              </div>
            )}
            <div className="fields gear-fields">
              <label className="field">
                Эйдолон
                <select
                  aria-label="Эйдолон"
                  value={m.eidolon}
                  onChange={(e) => change({ eidolon: +e.target.value })}
                >
                  {levelOptions(0, 6, 'E')}
                </select>
              </label>
              <label className="field">
                Световой конус
                <select
                  aria-label="Световой конус"
                  value={m.lightcone?.id ?? ''}
                  onChange={(e) =>
                    change({ lightcone: e.target.value ? { id: e.target.value, superimposition: 1 } : null })
                  }
                >
                  <option value="">Без конуса</option>
                  {[true, false].map((active) => (
                    <optgroup
                      key={Number(active)}
                      label={active ? 'Подходят по Пути' : 'Другие Пути · только базовые характеристики'}
                    >
                      {c.lightcones
                        .filter((x) => (x.path === char.path) === active)
                        .sort((a, b) => b.rarity - a.rarity)
                        .map((l) => (
                          <option key={l.id} value={l.id}>
                            {l.rarity}★ {l.name}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label className="field">
                Наложение
                <select
                  value={m.lightcone?.superimposition ?? 1}
                  disabled={!m.lightcone}
                  onChange={(e) =>
                    change({ lightcone: { ...m.lightcone!, superimposition: +e.target.value } })
                  }
                >
                  {levelOptions(1, 5, 'S')}
                </select>
              </label>
              <label className="field">
                Уровень конуса
                <select
                  aria-label="Уровень конуса"
                  disabled={!m.lightcone}
                  value={m.lightcone ? coneLevel(m.lightcone) : '80/80'}
                  onChange={(e) =>
                    change({
                      lightcone: wornCone({
                        ...m.lightcone!,
                        ...coneLevels.find((x) => x.label === e.target.value)!,
                      }),
                    })
                  }
                >
                  {coneLevels.map(({ label }) => (
                    <option key={label}>{label}</option>
                  ))}
                </select>
              </label>
            </div>
            {equipped &&
              (equipped.path !== char.path ? (
                <Notice>
                  Конус другого Пути. Работают только базовые HP, сила атаки и защита. Способность отключена
                  при любом наложении.
                </Notice>
              ) : (
                <small>{coneNote(equipped, m.charId)}</small>
              ))}
            <details className="expand">
              <summary>Уровни следов · {Object.values(m.skillLevels).join(' / ')}</summary>
              <p>Уровни задаются без бонусов эйдолонов. Крупные пассивные следы считаются открытыми.</p>
              <div className="fields two">
                {(Object.keys(m.skillLevels) as (keyof Member['skillLevels'])[]).map((k) => (
                  <label key={k} className="field">
                    {traceNames[k]}
                    <select
                      aria-label={traceNames[k]}
                      value={m.skillLevels[k]}
                      onChange={(e) => change({ skillLevels: { ...m.skillLevels, [k]: +e.target.value } })}
                    >
                      {levelOptions(1, traceCap(k))}
                    </select>
                  </label>
                ))}
              </div>
            </details>
            <details className="expand scan-fields">
              <summary>Малые следы · {10 - (m.inactiveTraces?.length ?? 0)} из 10</summary>
              <small>
                Включите полученные бонусы. Номера соответствуют узлам 201–210. Для HSR Scanner принята
                нумерация stat_1…stat_10, сверьте её с игрой.
              </small>
              <div className="fields two">
                {char.minor.map(([key, value], i) => {
                  const n = i + 1
                  const inactive = m.inactiveTraces ?? []
                  return (
                    <Check
                      key={n}
                      label={
                        n +
                        ' · ' +
                        stats[key] +
                        ' +' +
                        statValue(key, value) +
                        (traceLevel(n) > (m.level ?? 80) ? ' · с ур. ' + traceLevel(n) : '')
                      }
                      disabled={traceLevel(n) > (m.level ?? 80)}
                      checked={!inactive.includes(n)}
                      onChange={(checked) =>
                        change({
                          inactiveTraces: checked
                            ? inactive.filter((x) => x !== n)
                            : [...inactive, n].sort((a, b) => a - b),
                        })
                      }
                    />
                  )
                })}
              </div>
              <button
                className="link"
                onClick={() =>
                  change({ inactiveTraces: (m.level ?? 80) < 80 ? inactiveAt(m.level!) : undefined })
                }
              >
                {(m.level ?? 80) < 80 ? 'Открыть доступные малые следы' : 'Открыть все малые следы'}
              </button>
            </details>
            <div className="section-heading">
              <h3>Реликвии</h3>
              <button className="link" onClick={() => (m.relics ? change({ relics: null }) : clearGear())}>
                {m.relics ? 'Снять все' : 'Надеть пример'}
              </button>
            </div>
            <button className="ghost full" onClick={() => editFine(true)}>
              {m.relics && 'items' in m.relics ? 'Редактировать по слотам' : 'Собрать по предметам'}
            </button>
            {m.relics &&
              ('items' in m.relics ? (
                <>
                  <PieceList items={m.relics.items} c={c} />
                  <button className="ghost" onClick={clearGear}>
                    Заменить на пример ручной сборки
                  </button>
                </>
              ) : (
                <ManualEditor c={c} r={m.relics} edit={(r) => change({ relics: r })} />
              ))}
          </>
        )}
        {tab === 'panel' && (
          <>
            <p>
              Для точного ввода укажите характеристики до боя. В пустых полях серым показаны значения текущей
              экипировки. Восстановление энергии указывается сверх базовых 100%.
            </p>
            {preview?.data && <PanelSources data={preview.data} />}
            <div className="fields two">
              {(
                [
                  'atk',
                  'hp',
                  'def',
                  'spd',
                  'critRate',
                  'critDmg',
                  'breakEffect',
                  'elementDmg',
                  'effectHitRate',
                  'effectRes',
                  'energyRegen',
                  'elation',
                ] as const
              ).map((k) => {
                const scale = flat(k) ? 1 : 100
                const max =
                  (
                    {
                      spd: 500,
                      atk: 20000,
                      hp: 50000,
                      def: 20000,
                      critRate: 300,
                      energyRegen: 200,
                      effectHitRate: 500,
                      effectRes: 500,
                    } as Record<string, number>
                  )[k] || 1000
                return (
                  <Numeric
                    label={stats[k]}
                    key={k}
                    step={0.01}
                    value={m.statOverrides[k] != null ? m.statOverrides[k]! * scale : undefined}
                    min={flat(k) ? 1 : k === 'elementDmg' ? -90 : 0}
                    max={max}
                    hint={basePanel ? fmt(basePanel[k] * scale, 2) : 'Авто'}
                    unit={scale === 100 ? '%' : ''}
                    onChange={(n) => {
                      const so = { ...m.statOverrides }
                      if (n === undefined) delete so[k]
                      else so[k] = n / scale
                      change({ statOverrides: so })
                    }}
                  />
                )
              })}
            </div>
          </>
        )}
        {tab === 'policy' && (
          <>
            <label className="field">
              Стратегия
              <select
                aria-label="Стратегия"
                value={m.policy.mode}
                onChange={(e) => {
                  const mode = e.target.value as Member['policy']['mode']
                  policy({
                    mode,
                    ...(!validSteps && { sequence: 'EAA' }),
                    ...(mode === 'priority' &&
                      !m.policy.rules && { rules: [firstRule], fallback: 'A' as const }),
                  })
                }}
              >
                <option value="auto">Автоматический поиск</option>
                <option value="basicOnly">Базовая атака</option>
                <option value="skillFirst">
                  {stages ? 'Максимальное доступное усиление' : 'Навык при наличии очков'}
                </option>
                <option value="sequence">Своя цепочка</option>
                <option value="priority">Правила приоритета</option>
              </select>
            </label>
            {m.policy.mode === 'priority' && <Priority value={m.policy} edit={policy} stages={stages} />}
            {m.policy.mode === 'sequence' && (
              <>
                <label className="field">
                  Цепочка действий
                  <input
                    value={m.policy.sequence}
                    maxLength={maxSteps * 4 + 1}
                    aria-invalid={!validSteps}
                    spellCheck={false}
                    onChange={(e) =>
                      policy({
                        sequence: e.target.value
                          .toUpperCase()
                          .replace(/\s/g, '')
                          .replaceAll('А', 'A')
                          .replaceAll('Е', 'E'),
                      })
                    }
                  />
                </label>
                {!validSteps ? (
                  <small role="alert">
                    Введите от 1 до {maxSteps} действий.{' '}
                    {stages ? 'Доступны A, A+, A++, A+++ и E.' : 'Доступны A и E.'}
                  </small>
                ) : (
                  <small>
                    {sequenceSteps(m.policy.sequence).length} / {maxSteps} · Повтор по кругу
                  </small>
                )}
                <small>
                  A — базовая атака, E — {stages ? 'максимальное доступное усиление' : 'навык'}. Без очков
                  вместо E используется A. Каждый выбор внутри хода сдвигает цепочку. Сверхспособности и
                  автоматические атаки её не сдвигают.
                </small>
              </>
            )}
            {stages && (m.policy.mode === 'priority' || m.policy.mode === 'sequence') && (
              <small>
                A+, A++ и A+++ задают точную ступень усиления. Если очков навыков и Чешуй дракона не хватит,
                герой использует A.
              </small>
            )}
            <label className="field">
              Сверхспособность
              <select
                value={m.policy.ultMode}
                onChange={(e) => policy({ ultMode: e.target.value as Member['policy']['ultMode'] })}
              >
                <option value="asap">При готовности</option>
                <option value="auto">Подобрать момент</option>
                <option value="beforeEnemy">Перед ходом противника</option>
                <option value="afterTurn">После своего хода</option>
                <option value="off">Не использовать</option>
              </select>
            </label>
            {m.policy.ultMode === 'beforeEnemy' && (
              <small>
                Один раз непосредственно перед запланированным ходом цели. Если противник задержан, новый
                момент зависит от обновлённой шкалы. Для контратак включите входящие атаки.
              </small>
            )}
            {m.policy.ultMode === 'asap' && (
              <small>
                Если энергия заполнилась от действия героя, сверхспособность можно вставить до окончания его
                усилений и дополнительного хода Зеле.
              </small>
            )}
            {m.policy.ultMode === 'afterTurn' && (
              <small>
                После завершения собственного хода, если хватает энергии. Между ходами ресурс сохраняется.
              </small>
            )}
            <label className="field">
              Цель усилений
              <select
                value={m.policy.buffTarget || ''}
                onChange={(e) => policy({ buffTarget: e.target.value || null })}
              >
                <option value="">Автоматически</option>
                {p.team
                  .filter((_, j) => j !== i)
                  .map((t) => (
                    <option key={t.charId} value={t.charId}>
                      {hero(c, t.charId).name}
                    </option>
                  ))}
              </select>
            </label>
            {preview?.data?.support && (
              <small>
                {supportLabel(c, preview.data.support)}.{' '}
                {preview.data.support.kind === 'preference'
                  ? 'Кирена также учитывает уже выданные Оды.'
                  : preview.data.support.auto
                    ? 'Экипировка может изменить выбор. Чтобы сохранить цель при подборе, выберите союзника вручную.'
                    : null}
              </small>
            )}
            {char.support !== 'tested' && (
              <label className="field">
                Бонус-атаки за ход при авторазборе
                <select
                  value={m.policy.fuaPerTurn ?? ''}
                  onChange={(e) =>
                    policy({ fuaPerTurn: e.target.value === '' ? null : Number(e.target.value) })
                  }
                >
                  <option value="">По умолчанию</option>
                  {levelOptions(0, 3)}
                </select>
              </label>
            )}
            <div className="inline spread">
              <b>Место в отряде · {move + 1}</b>
              <div className="inline">
                <button
                  disabled={!move}
                  className="ghost"
                  aria-label="Передвинуть выше"
                  onClick={() => setMove(move - 1)}
                >
                  <ArrowUp />
                </button>
                <button
                  className="ghost"
                  disabled={move >= Math.max(p.team.length - 1, i)}
                  aria-label="Передвинуть ниже"
                  onClick={() => setMove(move + 1)}
                >
                  <ArrowDown />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
      <footer>
        {error && <Notice alert>{error}</Notice>}
        <div className="inline spread">
          {p.team.length > 1 && p.team[i] ? (
            <button
              className="link danger"
              onClick={() => {
                update(replaceMember(p, i))
                close()
              }}
            >
              <Trash2 />
              Убрать из отряда
            </button>
          ) : (
            <span />
          )}
          <button className="primary" disabled={!validSteps} onClick={save}>
            Готово
          </button>
        </div>
      </footer>
    </Modal>
  )
}
function FightEditor({ p, c, close, update }: Props & { close: () => void }) {
  const [enemy, set] = useState(p.enemy)
  const [b, setB] = useState(p.battle)
  const [o, setO] = useState(p.options)
  const [team, setTeam] = useState(p.team)
  const waves = enemy.reinforcements
  const next = enemy.nextWave
  function selectGoal(mode: string, energy: 5 | 10 = 10) {
    const active = mode === 'waves'
    setB({ ...b, targetDamage: mode === 'time' ? (b.targetDamage ?? 1000000) : undefined })
    set({
      ...(active || mode === 'all' ? withHP(c, enemy) : enemy),
      defeatAll: mode === 'all' || undefined,
      nextWave: mode === 'all' ? next : undefined,
      turbulence: active ? undefined : enemy.turbulence,
      reinforcements: active ? { energy, goal: waves?.goal ?? 30 } : undefined,
    })
  }
  const invalid = encounter(enemy).findIndex(
    (f) => !f.name.trim() || ((waves || enemy.defeatAll || enemy.turbulence) && !f.maxHp),
  )
  return (
    <Modal title="Параметры боя" close={close} wide>
      <div className="modal-content stack">
        <WaveFormation
          group={enemy}
          apply={set}
          c={c}
          threshold={(targetDamage) => setB({ ...b, targetDamage })}
        />
        {(enemy.count > 1 || next) && <h3>Общие условия боя</h3>}
        <div className="fields two">
          <label className="field">
            Подкрепления
            <select
              aria-label="Подкрепления"
              value={enemy.defeatAll ? 'all' : (waves?.energy ?? 'off')}
              onChange={(e) =>
                selectGoal(
                  e.target.value === 'off' ? 'total' : e.target.value === 'all' ? 'all' : 'waves',
                  e.target.value === '5' ? 5 : 10,
                )
              }
            >
              <option value="off">Постоянные цели</option>
              <option value="all">До победы · +10 энергии</option>
              <option value="10">Замена · +10 энергии</option>
              <option value="5">Замена · +5 энергии</option>
            </select>
          </label>
          {!waves && (
            <label className="field">
              Турбулентность памяти
              <select
                value={enemy.turbulence ?? 'off'}
                onChange={(e) =>
                  set({ ...enemy, turbulence: e.target.value === 'echo' ? 'echo' : undefined })
                }
              >
                <option value="off">Нет</option>
                <option value="echo">Эхо тьмы · 4.7</option>
              </select>
            </label>
          )}
          {waves && (
            <Numeric
              label="Сколько врагов победить"
              min={1}
              max={100}
              value={waves.goal}
              onChange={(goal) => set({ ...enemy, reinforcements: { ...waves, goal: goal! } })}
            />
          )}
        </div>
        <small>
          {waves
            ? 'После атаки на место каждого поверженного противника выходит такой же с полным HP и стойкостью. За победу герой получает энергию с учётом восстановления. +5 соответствует «Чистому вымыслу». Сезонные правила не применяются.'
            : enemy.defeatAll
              ? 'После атаки побеждённые цели выбывают. Уцелевшие смыкаются. Следующая атака направлена в центр. Добивание даёт герою 10 единиц энергии с учётом восстановления.'
              : 'Постоянные цели остаются на поле при нулевом HP. Чтобы учесть добивания, выберите «До победы» или замену.'}
        </small>
        {enemy.turbulence && (
          <small>
            Урон базовых атак +50%. Каждая базовая атака даёт один заряд из 15. На 150, 250, 350 AV каждой
            волны и далее каждый заряд наносит случайной цели истинный урон. Обычный противник получает 12%
            своего максимума HP, элита 2%, босс 1,2%. При включении подкреплений эффект отключается.
          </small>
        )}
        <div className="fields three">
          {(['extraDefShred', 'extraResShred', 'extraVuln'] as const).map((k, i) => (
            <Numeric
              key={k}
              label={['Снижение защиты', 'Снижение сопр.', 'Входящий урон'][i]}
              min={0}
              max={[100, 200, 500][i]}
              step={0.1}
              value={100 * enemy[k]}
              unit="%"
              onChange={(n) => set({ ...enemy, [k]: n! / 100 })}
            />
          ))}
        </div>
        <EnemyAttacks c={c} enemy={enemy} set={set} />
        {(enemy.incoming ? enemy.incoming.rawDamage != null : enemy.attacks !== 'off') && (
          <>
            <Check
              label="Остановить при нехватке HP"
              checked={!!b.stopOnLethal}
              onChange={(value) => setB({ ...b, stopOnLethal: value || undefined })}
            />
            <small>
              {b.stopOnLethal
                ? 'Бой завершится на первом ударе или периодическом уроне, после которого персонажа не удалось спасти.'
                : 'Если персонажа не удалось спасти, бой продолжится с 1 HP. В отчёте появится предупреждение.'}
            </small>
          </>
        )}
        <h3>Старт и расчёт</h3>
        <div className="fields two">
          <label className="field">
            Цель поиска
            <select
              aria-label="Цель поиска"
              value={waves ? 'waves' : enemy.defeatAll ? 'all' : b.targetDamage ? 'time' : 'total'}
              onChange={(e) => selectGoal(e.target.value)}
            >
              <option value="total">Максимум урона</option>
              <option value="time">Быстрее достичь порога</option>
              <option value="all">Победить всех</option>
              <option value="waves">Победить с подкреплениями</option>
            </select>
          </label>
          {b.targetDamage && (
            <Numeric
              label="Целевой урон"
              value={b.targetDamage}
              min={1}
              max={1e12}
              onChange={(targetDamage) => setB({ ...b, targetDamage })}
            />
          )}
        </div>
        {enemy.defeatAll && (
          <small>
            {next
              ? 'Сначала сравниваем расход полных циклов, затем время до победы.'
              : 'Ищем самое быстрое добивание последней цели.'}{' '}
            При равенстве и для незавершённых боёв сравниваем снятые HP. У выбранных боссов учитываем обе
            полосы HP. В волнах 11.1.2, 12.1.2 и 12.2.2 при подходящих условиях учитываем призывы.
          </small>
        )}
        {waves && (
          <small>
            Считаем время до победы над {fmt(waves.goal)} противниками или до конца выбранных циклов. При
            равном времени и для незавершённых боёв сравниваем снятые HP. Последняя атака засчитывается
            целиком. Другие цели поиска отключат подкрепления.
          </small>
        )}
        {b.targetDamage && (
          <small>
            Ищем ротацию, которая раньше наберёт {fmt(b.targetDamage)} суммарного урона. При равном времени
            или недостижимой цели сравниваем урон за бой. Противники остаются на поле до конца.
          </small>
        )}
        <div className="fields two">
          <Numeric
            label="Очки навыков"
            min={0}
            max={5}
            value={b.startSP}
            onChange={(n) => setB({ ...b, startSP: n! })}
          />
          <Numeric
            label="Начальная энергия"
            step={0.1}
            min={0}
            max={100}
            value={b.startEnergyPct * 100}
            unit="%"
            onChange={(n) => setB({ ...b, startEnergyPct: n! / 100 })}
          />
          <label className="field">
            Критические удары
            <select
              value={o.critMode}
              onChange={(e) => setO({ ...o, critMode: e.target.value as Profile['options']['critMode'] })}
            >
              <option value="expected">По вероятности</option>
              <option value="always">Максимум</option>
              <option value="never">Без случайных критов</option>
            </select>
          </label>
          <Numeric
            label="Ширина поиска"
            min={1}
            max={24}
            value={o.beamWidth}
            onChange={(n) => setO({ ...o, beamWidth: n! })}
          />
        </div>
        {team.some((m) => hero(c, m.charId).energyMax != null) && (
          <details className="expand" open={p.team.some((m) => m.startEnergy != null) || undefined}>
            <summary>
              Энергия по героям{team.some((m) => m.startEnergy != null) ? ' · задана вручную' : ''}
            </summary>
            <div className="fields two">
              {team.map((m, i) => {
                const unit = hero(c, m.charId)
                if (unit.energyMax == null) return null
                return (
                  <Numeric
                    key={m.charId}
                    label={'Энергия · ' + (i + 1) + ' · ' + unit.name}
                    min={0}
                    max={unit.energyMax}
                    value={m.startEnergy}
                    step={0.01}
                    unit={'/ ' + unit.energyMax}
                    hint={fmt(unit.energyMax * b.startEnergyPct, 2)}
                    onChange={(startEnergy) => setTeam(team.with(i, { ...m, startEnergy }))}
                  />
                )
              })}
            </div>
            <small>
              В единицах до стартовых бонусов. Пустое поле использует общий процент. Значение сохраняется за
              героем при перестановке.
            </small>
          </details>
        )}
        <Check
          label="Задать начальные HP отряда"
          checked={!!b.startHpPct}
          onChange={(enabled) => setB({ ...b, startHpPct: enabled ? p.team.map(() => 1) : undefined })}
        />
        {b.startHpPct && (
          <>
            <div className="fields two">
              {p.team.map((m, i) => (
                <Numeric
                  key={i}
                  label={'HP · ' + (i + 1) + ' · ' + hero(c, m.charId).name}
                  min={0}
                  max={100}
                  step={0.01}
                  unit="%"
                  value={(b.startHpPct?.[i] ?? 1) * 100}
                  onChange={(n) =>
                    setB({
                      ...b,
                      startHpPct: Array.from(
                        { length: Math.max(b.startHpPct?.length ?? 0, p.team.length) },
                        (_, j) => (i === j ? n! / 100 : (b.startHpPct?.[j] ?? 1)),
                      ),
                    })
                  }
                />
              ))}
            </div>
            <small>
              Процент от максимума до боевых эффектов. 0% оставляет 1 HP. Значения закреплены за местами в
              отряде. На следующую волну переходит остаток HP.
            </small>
          </>
        )}
        {p.team.some((m) => m.charId === '1407') ? (
          <small>Кастория в отряде. Защита Лунного кокона действует автоматически.</small>
        ) : (
          <Check
            label="Кастория есть на аккаунте, Лунный кокон включён"
            checked={!!o.castorice}
            onChange={(castorice) => setO({ ...o, castorice: castorice || undefined })}
          />
        )}
        <AhaSettings team={p.team} choice={o.aha} set={(aha) => setO({ ...o, aha })} />
        <Check
          label="Использовать техники перед боем"
          checked={o.techniques}
          onChange={(techniques) => setO({ ...o, techniques })}
        />
        <Check
          label="Выключить эффекты с непроверяемым условием"
          checked={o.ignoreConditions}
          onChange={(ignoreConditions) => setO({ ...o, ignoreConditions })}
        />
        <small>
          Чем шире поиск, тем больше вариантов действий сохраняется на каждом ходу. Для героев на авто
          дополнительно проверяются все сочетания приоритетов навыка и базовой атаки. Глобальный максимум не
          гарантирован.
        </small>
      </div>
      <footer>
        {invalid >= 0 && (
          <small role="alert">
            Цель {invalid + 1} · укажите{' '}
            {encounter(enemy)[invalid].name.trim()
              ? enemy.turbulence || enemy.defeatAll
                ? 'максимум HP цели'
                : 'максимум HP для подкреплений'
              : 'название'}
            .
          </small>
        )}
        <button
          className="primary"
          disabled={invalid >= 0}
          onClick={() => {
            update({ ...p, team, enemy, battle: b, options: o })
            close()
          }}
        >
          Готово
        </button>
      </footer>
    </Modal>
  )
}
export function Setup({
  p,
  c,
  presets,
  update,
  load,
}: { presets: Preset[]; load: (p: Profile) => void } & Props) {
  const [edit, setEdit] = useState<number | null>(null)
  const [fight, setFight] = useState(false)
  const [expand, expandFight] = useState(false)
  const current = presets.findIndex((x) => JSON.stringify(x.profile) === JSON.stringify(p))
  return (
    <aside className="stack setup">
      <section className="card">
        <div className="section-heading">
          <h3>
            <UsersRound />
            Отряд
          </h3>
          <small>{p.team.length} / 4</small>
        </div>
        <select
          className="preset"
          aria-label="Пример отряда"
          value={current}
          onChange={(e) => load(structuredClone(presets[+e.target.value].profile))}
        >
          <option disabled value={-1}>
            Свой отряд
          </option>
          {presets.map((x, i) => (
            <option value={i} key={x.name}>
              {x.name}
            </option>
          ))}
        </select>
        {presets[current]?.note && (
          <details className="preset-help" key={current}>
            <summary>Как работает отряд</summary>
            <p>{presets[current].note}</p>
            <div className="inline wrap">
              <small>Гайды Prydwen</small>
              {p.team.map((t) => {
                const h = hero(c, t.charId)
                return h.guide ? (
                  <a className="link" href={h.guide} key={t.charId} rel="noreferrer" target="_blank">
                    {h.name}
                  </a>
                ) : null
              })}
            </div>
          </details>
        )}
        <div className="party">
          {p.team.map((m, i) => {
            const h = hero(c, m.charId)
            return (
              <button className="party-row" key={m.charId} onClick={() => setEdit(i)}>
                <Avatar id={m.charId} size={49} />
                <span className="unit-name">
                  <b>
                    <span className="visually-hidden">Настроить </span>
                    {h.name}{' '}
                    <span aria-hidden="true">
                      <Element id={h.element} />
                    </span>
                  </b>
                  <small>
                    {m.level && m.level < 80 ? 'Ур. ' + m.level + ' · ' : ''}
                    {lcName(c, m)}
                  </small>
                </span>
                <span className="rank">
                  {rankText(m)}
                  {m.lightcone ? ' S' + m.lightcone.superimposition : ''}
                </span>
                <ChevronRight />
              </button>
            )
          })}
        </div>
        {p.team.length < 4 && (
          <button className="ghost full" onClick={() => setEdit(p.team.length)}>
            <Plus />
            Добавить героя
          </button>
        )}
      </section>
      <button className="mobile-fight ghost" aria-expanded={expand} onClick={() => expandFight(!expand)}>
        <Crosshair />
        Условия боя{' '}
        <span>
          {p.battle.cycles} цикл. · {encounter(p.enemy).length} цел.
        </span>
        <SlidersHorizontal />
      </button>
      <section className={'card stack fight' + (expand ? ' show' : '')}>
        <div className="section-heading">
          <h3>
            <Crosshair />
            Условия боя
          </h3>
          <button
            className="icon"
            title="Параметры боя"
            aria-label="Параметры боя"
            onClick={() => setFight(true)}
          >
            <SlidersHorizontal />
          </button>
        </div>
        <Hall p={p} stages={c.stages} update={update} />
        <label className="field">
          {p.enemy.nextWave ? 'Волна 1 · противник' : 'Противник'}
          <select
            aria-label="Противник"
            value={c.enemies.findIndex((v) => v.name === p.enemy.name)}
            onChange={(e) => {
              const template = c.enemies[+e.target.value]
              if (!template) return
              const enemy = changeEnemy(p.enemy, 0, template)
              update({
                ...p,
                enemy:
                  p.enemy.reinforcements || p.enemy.turbulence || p.enemy.defeatAll
                    ? withHP(c, enemy)
                    : enemy,
              })
            }}
          >
            <option value={-1} disabled>
              {p.enemy.name}
            </option>
            {c.enemies.map((v, i) => (
              <option key={i} value={i}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        <button className="inline spread foe" onClick={() => setFight(true)}>
          <span>
            Ур. {p.enemy.level} · {(p.enemy.bars ?? 1) > 1 ? p.enemy.bars + '×' : ''}
            {fmt(p.enemy.toughness, 1)} стойкости
          </span>
          <span className="inline">
            {p.enemy.weak.map((k) => (
              <Element id={k} key={k} size={17} />
            ))}
          </span>
        </button>
        <div className="fields two">
          <label className="field">
            Циклы
            <select
              aria-label="Циклы"
              value={p.battle.cycles}
              onChange={(e) => update({ ...p, battle: { ...p.battle, cycles: +e.target.value } })}
            >
              {levelOptions(1, 10)}
            </select>
          </label>
          <label className="field">
            Цели
            <select
              aria-label="Цели"
              value={p.enemy.count}
              onChange={(e) => update({ ...p, enemy: resizeFormation(p.enemy, +e.target.value) })}
            >
              {levelOptions(1, 5)}
            </select>
          </label>
        </div>
        {p.enemy.sides?.map(
          (foe, i) =>
            foe && (
              <small key={i}>
                {i + 2} · {foe.name} · ур. {foe.level}
              </small>
            ),
        )}
        {p.enemy.nextWave && (
          <button className="link" onClick={() => setFight(true)}>
            Волна 2 · {p.enemy.nextWave.foes.map((f) => f.name).join(', ')}
          </button>
        )}
        {(p.options.castorice || p.team.some((m) => m.charId === '1407')) && (
          <small>Защита Лунного кокона</small>
        )}
        {p.options.aha && p.options.aha !== 'off' && !p.team.some((m) => m.charId === '1511') && (
          <small>Глобальный эффект Ахи · {p.options.aha === 'owned' ? 'без сигнатуры' : p.options.aha}</small>
        )}
        {p.enemy.turbulence && <small>Эхо тьмы · +50% урона базовых атак</small>}
        {!p.enemy.incoming && <small>{attackSummary(p.enemy)}</small>}
        {p.enemy.incoming &&
          (p.enemy.mode !== 'broken' || (p.enemy.nextWave && p.enemy.nextWave.mode !== 'broken')) && (
            <small>
              Атака по{' '}
              {
                { all: 'отряду', first: 'первому герою', aggro: 'агро', blast: 'агро и соседям' }[
                  p.enemy.incoming.target
                ]
              }{' '}
              ·{' '}
              {p.enemy.incoming.rawDamage == null
                ? '−' + fmt((p.enemy.incoming.hpLoss ?? 0) * 100, 1) + '% HP'
                : fmt(p.enemy.incoming.rawDamage, 1) + ' до защиты'}{' '}
              · +{fmt(p.enemy.incoming.energy, 1)} эн.
            </small>
          )}
        <button className="ghost full" onClick={() => setFight(true)}>
          Все параметры боя
          <ChevronRight />
        </button>
        {p.enemy.defeatAll && (
          <button className="link" onClick={() => setFight(true)}>
            Цель · победить всех{p.enemy.nextWave ? ' в двух волнах' : ''}
          </button>
        )}
        {p.enemy.reinforcements && (
          <button className="link" onClick={() => setFight(true)}>
            Подкрепления · победить {fmt(p.enemy.reinforcements.goal)}
          </button>
        )}
        {p.battle.targetDamage && (
          <button className="link" onClick={() => setFight(true)}>
            Цель · быстрее нанести {fmt(p.battle.targetDamage)}
          </button>
        )}
      </section>
      {edit !== null && <UnitEditor p={p} c={c} i={edit} update={update} close={() => setEdit(null)} />}
      {fight && <FightEditor p={p} c={c} update={update} close={() => setFight(false)} />}
    </aside>
  )
}
