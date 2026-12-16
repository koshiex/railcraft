import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  ArrowLeftRight,
  Check,
  ChevronRight,
  LayoutGrid,
  LockKeyhole,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react'
import { rankText } from '../shared/affinitive.js'
import { identity } from '../shared/schema.js'
import {
  elements,
  hero,
  lcName,
  paths,
  type Catalog,
  type Character,
  type ElementKey,
  type Member,
  type Preset,
  type Profile,
} from './domain'
import { roleOf, roles } from './roles'
import { ConeArt, PathArt } from './collection-art'
import { Avatar, Element, Modal, Notice } from './ui'
import './hero-picker.css'

type HeroPickerProps = {
  c: Catalog
  pool: Member[]
  owned?: Member[]
  initial: Member[]
  apply: (team: Member[]) => void
  close: () => void
  single?: boolean
  locked?: string[]
  title?: string
  error?: string
}

const normalize = (s: string) =>
  s
    .toLowerCase()
    .replaceAll('ё', 'е')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

function matches(query: string, text: string) {
  const source = normalize(text)
  return normalize(query)
    .split(' ')
    .every((term) => source.includes(term))
}

const keywords = (h: Character) =>
  [h.name, h.nameEn, elements[h.element], paths[h.path], roles[roleOf(h)], h.id].join(' ')

function SearchField({
  label,
  value,
  update,
  enter,
}: {
  label: string
  value: string
  update: (text: string) => void
  enter?: () => void
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (window.matchMedia('(pointer:fine)').matches) ref.current?.focus()
  }, [])
  return (
    <label className="search picker-search">
      <Search />
      <input
        ref={ref}
        type="search"
        aria-label={label}
        placeholder={label}
        value={value}
        onChange={(e) => update(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) enter?.()
        }}
      />
    </label>
  )
}

// The whole library is one Tab stop. On return, keep the last focused card
// if the user has not filtered it out or picked an incompatible form.
function useTabStop(keys: string[]) {
  const [last, remember] = useState<string>()
  const active = last && keys.includes(last) ? last : keys[0]
  return (id: string) => ({ tabIndex: active === id ? 0 : -1, onFocus: () => remember(id) })
}

// Arrow navigation follows the visible grid, including responsive column changes.
function moveFocus(e: KeyboardEvent<HTMLDivElement>) {
  if (!(e.target instanceof HTMLButtonElement) || !e.key.startsWith('Arrow')) return
  const grid = e.currentTarget
  const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowDown: columns, ArrowUp: -columns }[e.key]
  if (!step) return
  e.preventDefault()
  const buttons = Array.from(grid.querySelectorAll('button'))
  for (let i = buttons.indexOf(e.target) + step; buttons[i]; i += step) {
    if (!buttons[i].disabled) {
      buttons[i].focus()
      break
    }
  }
}

function FilterRow({
  name,
  choices,
  value,
  set,
  icons,
}: {
  name: string
  choices: Record<string, string>
  value: string
  set: (key: string) => void
  icons?: 'elements' | 'paths'
}) {
  return (
    <div
      className={'draft-filters-row' + (icons === 'elements' ? ' by-element' : '')}
      role="group"
      aria-label={name}
    >
      <span className="micro">{name}</span>
      {Object.entries(choices).map(([key, label]) => (
        <button
          type="button"
          key={key}
          aria-label={label}
          title={label}
          aria-pressed={value === key}
          onClick={() => set(key === value ? '' : key)}
        >
          {icons === 'elements' && <Element id={key as ElementKey} />}
          {icons === 'paths' && <PathArt id={key} size={17} />}
          <span>{label}</span>
        </button>
      ))}
    </div>
  )
}

type Intent = number | Member | undefined

function TeamDraft({
  c,
  team,
  intent,
  chooseSlot,
  remove,
  clear,
  cancelIntent,
}: {
  c: Catalog
  team: Member[]
  intent: Intent
  chooseSlot: (i: number) => void
  remove: (i: number) => void
  clear: () => void
  cancelIntent: () => void
}) {
  return (
    <div className="draft-party">
      <div className="draft-party-title">
        <h3>Отряд · {team.length}/4</h3>
        <button type="button" className="link" disabled={!team.length} onClick={clear}>
          Очистить
        </button>
      </div>
      <div className="draft-places" role="group" aria-label="Отряд">
        {[0, 1, 2, 3].map((i) => {
          const m = team[i]
          const n = i + 1
          if (!m)
            return (
              <div className="draft-vacancy" key={i}>
                <span>{n}</span>
                <span>Свободное место</span>
              </div>
            )
          const name = hero(c, m.charId).name
          const rank = 'Ур. ' + (m.level ?? 80) + ' · ' + rankText(m)
          const cone = lcName(c, m) + (m.lightcone ? ' · S' + m.lightcone.superimposition : '')
          const label = 'Место ' + n + ' · ' + name + ' · ' + rank + ' · ' + cone
          return (
            <div className="draft-place" key={i}>
              <button type="button" aria-pressed={intent === i} title={label} onClick={() => chooseSlot(i)}>
                <span className="visually-hidden">{label}</span>
                <Avatar id={m.charId} size={64} />
                <span className="draft-num" aria-hidden="true">
                  {n}
                </span>
                <span className="draft-place-name" aria-hidden="true">
                  {name}
                  <small>{rank}</small>
                  <small className="draft-cone">
                    {m.lightcone && <ConeArt id={m.lightcone.id} size={24} />}
                    <span>{cone}</span>
                  </small>
                </span>
              </button>
              <button
                type="button"
                aria-label={'Убрать из отряда · ' + name}
                title="Убрать из отряда"
                onClick={() => remove(i)}
              >
                <X />
              </button>
            </div>
          )
        })}
      </div>
      <div className="draft-hint" role="status">
        {typeof intent === 'object'
          ? hero(c, intent.charId).name + ' · выберите место для замены'
          : typeof intent === 'number'
            ? 'Место ' + (intent + 1) + ' · выберите героя или другое место для обмена'
            : !team.length
              ? 'Выберите до четырёх героев по портретам'
              : team.length === 4
                ? 'Выберите нового героя или поменяйте два места'
                : 'Для перестановки выберите два места'}
        {intent !== undefined && (
          <button type="button" aria-label="Отменить замену" onClick={cancelIntent}>
            <X />
          </button>
        )}
      </div>
    </div>
  )
}

export function HeroPicker({
  c,
  pool,
  owned,
  initial,
  apply,
  close,
  single,
  locked = [],
  title,
  error,
}: HeroPickerProps) {
  const [account, setAccount] = useState(false)
  const source = account && owned ? owned : pool
  const [team, setTeam] = useState(initial)
  const [intent, setIntent] = useState<Intent>()
  const [query, search] = useState('')
  const [element, setElement] = useState('')
  const [path, setPath] = useState('')
  const [role, setRole] = useState('')
  const [open, show] = useState(false)
  const count = [element, path, role].filter(Boolean).length
  const occupied = new Set(locked.map(identity))
  const used = new Set(team.filter((_, i) => i !== intent).map((m) => identity(m.charId)))
  // Re-selecting from the catalog restores the build that entered the draft.
  // Import only on an explicit pick, never on a tab switch.
  const choices = source
    .map((base) => {
      const h = hero(c, base.charId)
      const m = account ? base : (initial.find((x) => x.charId === h.id) ?? base)
      const index = team.findIndex((x) => x.charId === h.id)
      const reason = occupied.has(identity(h.id))
        ? 'Уже в отряде'
        : !single && index < 0 && used.has(identity(h.id))
          ? 'Другая форма в отряде'
          : ''
      return { h, m, index, reason }
    })
    .filter(
      ({ h }) =>
        (!element || h.element === element) &&
        (!path || h.path === path) &&
        (!role || roleOf(h) === role) &&
        matches(query, keywords(h)),
    )
    .sort((a, b) => a.h.name.localeCompare(b.h.name, 'ru'))

  const tabStop = useTabStop(choices.filter((x) => !x.reason).map((x) => x.h.id))
  function switchSource(next: boolean) {
    if (account !== next && typeof intent === 'object') setIntent(undefined)
    setAccount(next)
  }
  function reset() {
    search('')
    setElement('')
    setPath('')
    setRole('')
  }
  function edit(next: Member[]) {
    setTeam(next)
    setIntent(undefined)
  }
  function remove(i: number) {
    edit(team.filter((_, j) => i !== j))
  }
  function chooseSlot(i: number) {
    if (typeof intent === 'object') edit(team.with(i, intent))
    else if (typeof intent === 'number') edit(team.with(i, team[intent]).with(intent, team[i]))
    else setIntent(i)
  }
  function choose({ m, index, reason }: (typeof choices)[number]) {
    if (reason) return
    if (single) return apply([m])
    if (typeof intent === 'number') {
      if (index >= 0 && index !== intent) chooseSlot(index)
      else edit(team.with(intent, m))
    } else if (index >= 0) remove(index)
    else if (team.length < 4) edit([...team, m])
    else setIntent(intent?.charId === m.charId ? undefined : m)
  }
  return (
    <Modal wide title={title ?? (single ? 'Выбор героя' : 'Выбор отряда')} close={close}>
      <div className={'hero-draft' + (single ? ' is-single' : '')}>
        <div className="draft-library">
          <div className="draft-head">
            {!!owned?.length && (
              <div className="draft-source" role="group" aria-label="Источник сборок">
                <button type="button" aria-pressed={!account} onClick={() => switchSource(false)}>
                  Каталог
                </button>
                <button type="button" aria-pressed={account} onClick={() => switchSource(true)}>
                  С аккаунта
                </button>
              </div>
            )}
            <SearchField
              label="Поиск героя"
              value={query}
              update={search}
              enter={() => {
                if (choices.length === 1) choose(choices[0])
              }}
            />
            <button
              className="draft-toggle ghost"
              type="button"
              aria-label="Фильтры"
              aria-expanded={open}
              onClick={() => show(!open)}
            >
              <SlidersHorizontal /> Фильтры{count > 0 && ' · ' + count}
            </button>
            <span className="micro" aria-live="polite">
              {choices.length} из {source.length}
            </span>
            {(count > 0 || query) && (
              <button type="button" className="link" onClick={reset}>
                Сбросить фильтры
              </button>
            )}
          </div>
          <div className={'draft-filters' + (open ? ' expanded' : '')}>
            <FilterRow name="Стихия" choices={elements} value={element} set={setElement} icons="elements" />
            <FilterRow name="Путь" choices={paths} value={path} set={setPath} icons="paths" />
            <FilterRow name="Роль" choices={roles} value={role} set={setRole} />
          </div>
          <div
            className="draft-grid"
            role="group"
            aria-label="Герои"
            aria-description="Выбор стрелками. Enter, чтобы изменить состав."
            onKeyDown={moveFocus}
          >
            {!choices.length && (
              <p>
                {source.length
                  ? 'Нет совпадений. Попробуйте другое имя или сбросьте фильтры.'
                  : 'Нет доступных героев.'}
              </p>
            )}
            {choices.map(({ h, m, index, reason }) => {
              const chosen = index >= 0
              const pending = typeof intent === 'object' && intent.charId === h.id
              const label = [
                h.name,
                paths[h.path],
                elements[h.element],
                roles[roleOf(h)],
                'Ур. ' + (m.level ?? 80),
                rankText(m),
                reason,
              ]
                .filter(Boolean)
                .join(' · ')
              return (
                <div key={h.id} className={'draft-hero' + (pending ? ' pending' : '')} title={label}>
                  <span className="draft-art" aria-hidden="true">
                    <Avatar id={h.id} size={120} />
                    <Element id={h.element} />
                    {(chosen || reason || pending) && (
                      <span className="draft-badge">
                        {reason ? (
                          <LockKeyhole />
                        ) : pending ? (
                          <ArrowLeftRight />
                        ) : single ? (
                          <Check />
                        ) : (
                          index + 1
                        )}
                      </span>
                    )}
                    <span className="draft-rank">{reason || (m.level ?? 80) + ' · ' + rankText(m)}</span>
                  </span>
                  <button
                    type="button"
                    className="draft-name"
                    data-hero={h.id}
                    {...tabStop(h.id)}
                    aria-description={label}
                    aria-pressed={chosen}
                    disabled={!!reason}
                    onClick={() => choose({ h, m, index, reason })}
                  >
                    {h.name}
                  </button>
                  <small>{paths[h.path]}</small>
                </div>
              )
            })}
          </div>
        </div>
        {!single && (
          <div className="draft-rail">
            <TeamDraft
              c={c}
              team={team}
              intent={intent}
              chooseSlot={chooseSlot}
              remove={remove}
              clear={() => edit([])}
              cancelIntent={() => setIntent(undefined)}
            />
            {error && <Notice alert>{error}</Notice>}
            <div className="draft-commit">
              <button type="button" className="ghost" onClick={close}>
                Отмена
              </button>
              <button
                type="button"
                className="primary"
                disabled={!team.length || intent !== undefined}
                onClick={() => apply(team)}
              >
                Применить отряд
              </button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}

type Squad = { key: string; name: string; team: Member[] }

export function SquadList({
  c,
  teams,
  current,
  title,
  close,
  choose,
  auto,
}: {
  c: Catalog
  teams: Squad[]
  current: string
  title: string
  close: () => void
  choose: (key: string) => void
  auto?: boolean
}) {
  const [query, search] = useState('')
  const found = teams.filter((t) =>
    matches(query, t.name + ' ' + t.team.map((m) => keywords(hero(c, m.charId))).join(' ')),
  )
  const tabStop = useTabStop(found.map((t) => t.key))
  return (
    <Modal wide title={title} close={close}>
      <div className="squad-list">
        <div className="squad-query">
          <SearchField
            label="Поиск отряда"
            value={query}
            update={search}
            enter={() => {
              if (found.length === 1) choose(found[0].key)
            }}
          />
          <small>
            По названию или герою · {found.length} из {teams.length}
          </small>
        </div>
        {auto && (
          <button
            type="button"
            className="squad-auto"
            data-preset="auto"
            aria-pressed={current === 'auto'}
            onClick={() => choose('auto')}
          >
            <ArrowLeftRight /> Подбирать автоматически · {teams.length}
          </button>
        )}
        <div
          className="squad-choices"
          role="group"
          aria-label="Отряды"
          aria-description="Выбор стрелками. Enter, чтобы применить."
          onKeyDown={moveFocus}
        >
          {!found.length && (
            <p>
              {teams.length
                ? 'По вашему запросу нет отрядов.'
                : 'Нет готовых отрядов. Выберите героев вручную.'}
            </p>
          )}
          {found.map((t) => {
            const names = t.team.map((m) => hero(c, m.charId).name).join(', ')
            return (
              <div key={t.key} className="squad-card">
                <button
                  type="button"
                  data-preset={t.key}
                  {...tabStop(t.key)}
                  aria-pressed={t.key === current}
                  aria-description={names}
                  onClick={() => choose(t.key)}
                >
                  <span>
                    {t.name}
                    {t.key === current && <Check />}
                  </span>
                  <span className="squad-faces">
                    {t.team.map((m) => (
                      <Avatar key={m.charId} id={m.charId} size={56} />
                    ))}
                  </span>
                </button>
                <small>{names}</small>
              </div>
            )
          })}
        </div>
      </div>
    </Modal>
  )
}

export function PresetPicker({
  c,
  presets,
  current,
  load,
}: {
  c: Catalog
  presets: Preset[]
  current: number
  load: (p: Profile) => void
}) {
  const [open, show] = useState(false)
  const teams = presets.map((x, i) => ({ key: 'preset' + i, team: x.profile.team, name: x.name }))
  return (
    <>
      <div className="squad-trigger squad-current">
        <LayoutGrid size={17} />
        <span>
          <button
            type="button"
            aria-haspopup="dialog"
            aria-description={presets[current]?.name}
            onClick={() => show(true)}
          >
            Пример отряда
          </button>
          {presets[current] && <small>{presets[current].name}</small>}
        </span>
        <ChevronRight size={17} />
      </div>
      {open && (
        <SquadList
          c={c}
          teams={teams}
          current={'preset' + current}
          title="Примеры отрядов"
          close={() => show(false)}
          choose={(key) => {
            const i = teams.findIndex((t) => t.key === key)
            show(false)
            load(structuredClone(presets[i].profile))
          }}
        />
      )}
    </>
  )
}
