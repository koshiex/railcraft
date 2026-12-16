import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronRight, Layers, Plus } from 'lucide-react'
import { caps, coneLevel, coneLevels, wornCone } from '../shared/progression.js'
import { SLOTS, SUB_STATS } from '../shared/inventory.js'
import {
  type Catalog,
  type Inventory,
  type Member,
  type Profile,
  type Manual,
  hero,
  levels,
  paths,
  setName,
  slots,
  stats,
  statValue,
} from './domain'
import { availableCones, canWear, coneNote, copyNote, sameSource } from './loadouts'
import { Check, Modal, Numeric, Notice, Segments } from './ui'
import { ConeArt, RelicArt } from './collection-art'
import {
  type Slot,
  GearSearch,
  mainOptions,
  matches,
  OptionSheet,
  RelicTile,
  SetPicker,
} from './equipment-picker'

type Props = {
  c: Catalog
  p: Profile
  m: Member
  i: number
  inventory?: Inventory
  change: (part: Partial<Member>) => void
  editFine: (slot?: Slot) => void
}
type Copy = Inventory['cones'][number]
type Cone = Catalog['lightcones'][number]
type Entry = { cone: Cone; copy?: Copy }

function ConePicker({
  c,
  p,
  i,
  m,
  inventory,
  change,
  close,
}: Omit<Props, 'editFine'> & { close: () => void }) {
  const [source, setSource] = useState<'catalog' | 'inventory'>('catalog')
  const [all, showAll] = useState(false)
  const [rarity, setRarity] = useState(0)
  const [borrow, setBorrow] = useState(false)
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(48)
  const path = hero(c, m.charId).path
  const owned = source === 'inventory'
  const entries = useMemo<Entry[]>(() => {
    if (!owned || !inventory) return c.lightcones.map((cone) => ({ cone }))
    const catalog = new Map(c.lightcones.map((x) => [x.id, x]))
    const allies = p.team.filter((_, slot) => slot !== i)
    const reserved = new Set(allies.flatMap((ally) => [ally.charId, ally.coneSource?.owner]))
    return availableCones(p, i, inventory.cones).flatMap((copy) => {
      const cone = catalog.get(copy.id)
      if (
        !cone ||
        copy.ambiguous ||
        (copy.owner && reserved.has(copy.owner)) ||
        !canWear(copy, m.charId, { borrow })
      )
        return []
      return [{ cone, copy }]
    })
  }, [owned, inventory, c, p, i, m.charId, borrow])
  const list = entries
    .filter(
      ({ cone, copy }) =>
        (all || cone.path === path) &&
        (!rarity || rarity === cone.rarity) &&
        matches(
          query,
          cone.id,
          cone.name,
          cone.nameEn,
          paths[cone.path],
          copy?.copyId ?? '',
          copy?.owner ? (hero(c, copy.owner)?.name ?? '') : '',
        ),
    )
    .sort(
      (a, b) =>
        Number(b.cone.path === path) - Number(a.cone.path === path) ||
        b.cone.rarity - a.cone.rarity ||
        Number(b.copy?.owner === m.charId) - Number(a.copy?.owner === m.charId) ||
        a.cone.name.localeCompare(b.cone.name, 'ru'),
    )
  const selected = list.find(({ cone, copy }) =>
    copy ? m.coneSource && sameSource(m.coneSource, copy) : cone.id === m.lightcone?.id,
  )
  function choose({ cone, copy }: Entry) {
    if (copy) change({ lightcone: wornCone(copy), coneSource: copy })
    else if (m.lightcone?.id !== cone.id) change({ lightcone: { id: cone.id, superimposition: 1 } })
    close()
  }
  return (
    <Modal title="Световой конус" close={close} wide>
      <div className="equipment-library">
        <div className="equipment-search">
          {!!inventory?.cones.length && (
            <Segments
              value={source}
              choices={{ catalog: 'Из каталога', inventory: 'Из инвентаря' }}
              onChange={setSource}
            />
          )}
          <GearSearch label="Найти конус" query={query} edit={setQuery} />
          <div className="equipment-filters">
            <button aria-pressed={!all} onClick={() => showAll(false)}>
              {paths[path]}
            </button>
            <button aria-pressed={all} onClick={() => showAll(true)}>
              Все Пути
            </button>
            <span aria-hidden="true" />
            {[5, 4, 3].map((n) => (
              <button key={n} aria-pressed={rarity === n} onClick={() => setRarity(rarity === n ? 0 : n)}>
                {n}★
              </button>
            ))}
          </div>
        </div>
        {owned && (
          <>
            <Check label="Разрешить снятие с героев вне отряда" checked={borrow} onChange={setBorrow} />
            <small>
              Конусы союзников, чужие заблокированные копии и копии с неизвестным владельцем скрыты.
            </small>
          </>
        )}
        {all && <small>На другом Пути учитываются только базовые характеристики.</small>}
        <div className="equipment-cards">
          {list.slice(0, limit).map((entry, index) => {
            const { cone, copy } = entry
            return (
              <button
                key={copy?.copyId ?? cone.id + '-' + index}
                value={cone.id}
                aria-pressed={entry === selected}
                onClick={() => choose(entry)}
              >
                <span className="equipment-art">
                  <ConeArt id={cone.id} size={82} />
                  <span>{cone.rarity}★</span>
                </span>
                <b>{cone.name}</b>
                <small>
                  {paths[cone.path]}
                  {cone.path !== path && ' · без эффекта'}
                </small>
                {copy && (
                  <small>
                    {copyNote(c, copy, copy)}
                    {copy.copyId && ' · ' + copy.copyId}
                  </small>
                )}
              </button>
            )
          })}
        </div>
        {list.length > limit && (
          <button className="ghost" onClick={() => setLimit(limit + 48)}>
            Показать ещё · {limit} из {list.length}
          </button>
        )}
        {list.length === 0 && <p role="status">Ничего не найдено. Проверьте название, Путь и редкость.</p>}
      </div>
    </Modal>
  )
}

function ConeLevels({
  value,
  choose,
  close,
}: {
  value: string
  choose: (level: (typeof coneLevels)[number]) => void
  close: () => void
}) {
  const active = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    active.current?.focus()
  }, [])
  return (
    <Modal title="Уровень конуса" close={close} wide>
      <div className="modal-content stack" role="group" aria-label="Варианты уровня">
        <small>
          Выберите уровень с учётом возвышения. Например, 20/30 означает, что первое возвышение уже открыто.
        </small>
        {caps.map((cap, index) => (
          <div className="equipment-bands" key={cap}>
            <b>Возвышение {index}</b>
            <div className="equipment-options compact">
              {coneLevels
                .filter((l) => l.ascension === index)
                .map((l) => (
                  <button
                    className="num"
                    value={l.label}
                    key={l.label}
                    ref={value === l.label ? active : null}
                    aria-pressed={value === l.label}
                    onClick={() => {
                      choose(l)
                      close()
                    }}
                  >
                    {l.label}
                  </button>
                ))}
            </div>
          </div>
        ))}
      </div>
    </Modal>
  )
}

function LightCone(props: Omit<Props, 'editFine'>) {
  const { c, m, change } = props
  const [open, show] = useState<'cone' | 'level'>()
  const close = () => show(undefined)
  const current = m.lightcone
  const cone = c.lightcones.find((l) => l.id === current?.id)
  const path = hero(c, m.charId).path
  return (
    <>
      <div className="section-heading">
        <h3>Световой конус</h3>
        {current && (
          <button className="link" onClick={() => change({ lightcone: null })}>
            Снять конус
          </button>
        )}
      </div>
      <div className="equipment-cone">
        <button
          className="equipment-worn"
          value={cone?.id ?? ''}
          aria-haspopup="dialog"
          onClick={() => show('cone')}
        >
          <span className="visually-hidden">Световой конус · </span>
          {cone ? (
            <>
              <span className="equipment-art">
                <ConeArt id={cone.id} size={80} />
              </span>
              <span>
                <small>
                  {cone.rarity}★ · {paths[cone.path]}
                </small>
                <b>{cone.name}</b>
              </span>
              <ChevronRight />
            </>
          ) : (
            <>
              <Plus />
              Выбрать конус
            </>
          )}
        </button>
        {current && (
          <div className="equipment-growth">
            <button
              className="equipment-field"
              aria-haspopup="dialog"
              value={coneLevel(current)}
              onClick={() => show('level')}
            >
              Уровень конуса <b className="num">{coneLevel(current)}</b>
              <ChevronRight />
            </button>
            <div role="group" aria-label="Наложение" className="equipment-ranks">
              {levels(1, 5).map((n) => (
                <button
                  key={n}
                  className="num"
                  value={n}
                  aria-pressed={n === current.superimposition}
                  onClick={() => {
                    if (n !== current.superimposition)
                      change({ lightcone: { ...current, superimposition: n } })
                  }}
                >
                  S{n}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {m.coneSource && current && (
        <small>
          {copyNote(c, m.coneSource, current)}
          {m.coneSource.copyId && ' · ' + m.coneSource.copyId}. Изменение уровня или наложения создаст ручную
          копию в сборке.
        </small>
      )}
      {cone &&
        (path === cone.path ? (
          <small>{coneNote(cone, m.charId)}</small>
        ) : (
          <Notice>
            Конус другого Пути. Работают только базовые HP, сила атаки и защита. Способность отключена при
            любом наложении.
          </Notice>
        ))}
      {open === 'cone' && <ConePicker {...props} close={close} />}
      {open === 'level' && current && (
        <ConeLevels
          value={coneLevel(current)}
          close={close}
          choose={(level) => {
            if (level.label !== coneLevel(current)) change({ lightcone: wornCone({ ...current, ...level }) })
          }}
        />
      )}
    </>
  )
}

function ManualEditor({ r, c, edit }: { r: Manual; c: Catalog; edit: (r: Manual) => void }) {
  const [selectSet, showSet] = useState<Slot>()
  const [selectMain, showMain] = useState<keyof Manual['mainStats']>()
  const { pair, ...other } = r
  const count = Object.values(r.subStats).reduce((a, b) => a + b, 0)
  const groups = [
    ...(pair
      ? pair.map((id, index) => ({
          title: 'Пещерный комплект ' + (index + 1),
          id,
          exclude: pair[1 - index],
          slots: SLOTS.slice(index * 2, index * 2 + 2),
          choose: (next: string) => {
            const values: [string, string] = [...pair]
            values[index] = next
            edit({ ...r, pair: values })
          },
        }))
      : [
          {
            title: 'Пещерный комплект',
            id: r.set4,
            exclude: undefined,
            slots: SLOTS.slice(0, 4),
            choose: (id: string) => edit({ ...r, set4: id || null }),
          },
        ]),
    {
      title: 'Планарный комплект',
      id: r.set2,
      exclude: undefined,
      slots: SLOTS.slice(4),
      choose: (id: string) => edit({ ...r, set2: id || null }),
    },
  ]
  const group = (slot: Slot) => groups.find((x) => x.slots.includes(slot))!
  const selected = selectSet && group(selectSet)
  return (
    <>
      <div className="equipment-slots" role="group" aria-label="Слоты реликвий">
        {SLOTS.map((slot) => (
          <RelicTile
            key={slot}
            c={c}
            slot={slot}
            setId={group(slot).id}
            main={slot === 'head' ? 'hp' : slot === 'hands' ? 'atk' : r.mainStats[slot]}
            open={() => (slot === 'head' || slot === 'hands' ? showSet(slot) : showMain(slot))}
          />
        ))}
      </div>
      <Check
        label="Два пещерных комплекта по 2 предмета"
        checked={!!pair}
        onChange={(split) => {
          const ids = c.relics.filter((s) => s.kind === 'cavern').map((s) => s.id)
          const first = r.set4 ?? ids[0]
          edit(
            split
              ? { ...other, set4: null, pair: [first, ids.find((id) => id !== first)!] }
              : { ...other, set4: pair?.[0] ?? null },
          )
        }}
      />
      <div className="equipment-sets">
        {groups.map(({ title, id, slots }) => (
          <button
            className="equipment-field"
            key={title}
            aria-label={title + ' · ' + slots.length + ' шт. ' + setName(c, id)}
            aria-haspopup="dialog"
            value={id ?? ''}
            onClick={() => showSet(slots[0])}
          >
            {id ? <RelicArt id={id} size={40} /> : <Layers />}
            <span>
              <small>
                {title} · {slots.length} шт.
              </small>
              {setName(c, id)}
            </span>
            <ChevronRight />
          </button>
        ))}
      </div>
      <details className="expand">
        <summary>Дополнительные характеристики · {count}/54</summary>
        <p>Каждое усиление даёт среднее значение для реликвии 5★. Сумма применяется ко всей сборке.</p>
        {count > 54 && <Notice alert>Уберите лишние усиления. Максимум для шести реликвий — 54.</Notice>}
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
      {selected && (
        <SetPicker
          title={selected.title}
          c={c}
          id={selected.id}
          slot={selected.slots[0]}
          exclude={selected.exclude}
          canClear={!selected.exclude}
          choose={selected.choose}
          close={() => showSet(undefined)}
        />
      )}
      {selectMain && (
        <OptionSheet
          label={'Основное свойство · ' + slots[selectMain]}
          options={mainOptions(selectMain, 15)}
          value={r.mainStats[selectMain]}
          choose={(value) => edit({ ...r, mainStats: { ...r.mainStats, [selectMain]: value } })}
          close={() => showMain(undefined)}
        >
          <div className="inline">
            {group(selectMain).id && <RelicArt id={group(selectMain).id!} slot={selectMain} size={60} />}
            <b>{setName(c, group(selectMain).id)} · +15</b>
          </div>
        </OptionSheet>
      )}
    </>
  )
}

export function EquipmentEditor({ editFine, ...props }: Props) {
  const { c, m, change } = props
  const example = () => change({ relics: structuredClone(hero(c, m.charId).member.relics) })
  const items = m.relics && 'items' in m.relics ? m.relics.items : undefined
  return (
    <section className="equipment-editor" aria-label="Экипировка">
      <LightCone {...props} />
      <div className="section-heading">
        <h3>Реликвии</h3>
        <button className="link" onClick={() => (m.relics ? change({ relics: null }) : example())}>
          {m.relics ? 'Снять все' : 'Надеть пример'}
        </button>
      </div>
      {items ? (
        <>
          <div className="equipment-slots" role="group" aria-label="Слоты реликвий">
            {items.map((item) => (
              <RelicTile
                key={item.slot}
                c={c}
                slot={item.slot}
                setId={item.setId}
                main={item.main}
                item={item}
                open={() => editFine(item.slot)}
              />
            ))}
          </div>
          <div className="equipment-worn-sets">
            {[...new Set(items.map((x) => x.setId))].map((id) => (
              <span key={id}>
                <RelicArt id={id} size={32} />
                {setName(c, id)} ×{items.filter((x) => x.setId === id).length}
              </span>
            ))}
          </div>
          <button className="link" onClick={example}>
            Заменить на пример ручной сборки
          </button>
        </>
      ) : (
        m.relics &&
        'set4' in m.relics && <ManualEditor r={m.relics} c={c} edit={(relics) => change({ relics })} />
      )}
      <button className="ghost full" onClick={() => editFine()}>
        {items ? 'Редактировать по слотам' : 'Собрать по предметам'}
      </button>
    </section>
  )
}
