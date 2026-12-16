import { useState, type ReactNode } from 'react'
import { ChevronRight, CircleSlash, Search } from 'lucide-react'
import { MAINS, mainValue } from '../shared/inventory.js'
import { type Catalog, type Piece, hero, setName, slots, stats, statValue } from './domain'
import { slotKind } from './farming'
import { Modal } from './ui'
import { RelicArt } from './collection-art'
import './equipment-editor.css'

export type Slot = Piece['slot']

export function matches(query: string, ...fields: string[]) {
  const normal = (s: string) => s.toLowerCase().replaceAll('ё', 'е')
  const text = normal(fields.join(' '))
  return normal(query)
    .trim()
    .split(/\s+/)
    .every((term) => text.includes(term))
}

export function GearSearch({
  label,
  query,
  edit,
}: {
  label: string
  query: string
  edit: (text: string) => void
}) {
  return (
    <label className="search">
      <Search aria-hidden="true" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        value={query}
        onChange={(e) => edit(e.target.value)}
      />
    </label>
  )
}

type Option<T> = { value: T; label: string; note?: string }
type Options<T extends string | number> = {
  value: T
  label: string
  options: Option<T>[]
  choose: (value: T) => void
  compact?: boolean
}

export function OptionSheet<T extends string | number>({
  value,
  label,
  options,
  choose,
  compact,
  close,
  children,
}: Options<T> & { close: () => void; children?: ReactNode }) {
  return (
    <Modal title={label} close={close}>
      <div className="modal-content stack">
        {children}
        <div className={'equipment-options' + (compact ? ' compact' : '')}>
          {options.map((opt) => (
            <button
              key={opt.value}
              aria-pressed={opt.value === value}
              value={opt.value}
              onClick={() => {
                choose(opt.value)
                close()
              }}
            >
              {opt.label}
              {opt.note && <small>{opt.note}</small>}
            </button>
          ))}
        </div>
      </div>
    </Modal>
  )
}

export function OptionField<T extends string | number>(props: Options<T>) {
  const [open, show] = useState(false)
  const selected = props.options.find((v) => v.value === props.value)
  return (
    <>
      <button
        className="equipment-field"
        value={props.value}
        aria-haspopup="dialog"
        disabled={props.options.length < 2}
        onClick={() => show(true)}
      >
        <span>
          <small>{props.label}</small>
          <b>{selected?.label}</b> {selected?.note && <span>{selected.note}</span>}
        </span>
        {props.options.length > 1 && <ChevronRight />}
      </button>
      {open && <OptionSheet {...props} close={() => show(false)} />}
    </>
  )
}

export function mainOptions(slot: Slot, level: number) {
  return MAINS[slot].map((value) => ({
    value,
    label: stats[value],
    note: statValue(value, mainValue(value, level)),
  }))
}

export function origin(c: Catalog, item: Piece) {
  if (item.id.startsWith('hand-')) return 'Ручной ввод'
  if (item.id.startsWith('sim-')) return 'Виртуальная вещь'
  return item.owner ? (hero(c, item.owner)?.name ?? 'Другой герой') : 'Свободна'
}

export function RelicTile({
  c,
  slot,
  setId,
  main,
  item,
  active,
  invalid,
  open,
}: {
  c: Catalog
  slot: Slot
  setId: string | null
  main: string
  item?: Piece
  active?: boolean
  invalid?: string
  open: () => void
}) {
  const level = item?.level ?? 15
  const owner = item && origin(c, item)
  const detail = [setName(c, setId), stats[main], statValue(main, mainValue(main, level)), owner, invalid]
    .filter(Boolean)
    .join(' · ')
  return (
    <button
      className="equipment-slot"
      aria-description={detail}
      title={detail}
      aria-pressed={active}
      aria-invalid={invalid ? true : undefined}
      aria-haspopup={active === undefined ? 'dialog' : undefined}
      onClick={open}
    >
      <span className="equipment-tile-image">
        {setId ? <RelicArt id={setId} slot={slot} size={52} /> : <CircleSlash />}
      </span>
      <span className="equipment-tile-copy">
        <span className="visually-hidden">{active === undefined ? 'Реликвия · ' : 'Слот · '}</span>
        <b>{slots[slot]}</b>
        <span className="num">{invalid ? '!' : '+' + level}</span>
        <small>{stats[main]}</small>
        {owner && <small className="equipment-origin">{owner}</small>}
      </span>
    </button>
  )
}

export function SetPicker({
  title,
  c,
  id,
  slot,
  exclude,
  canClear,
  choose,
  close,
}: {
  title: string
  c: Catalog
  id: string | null
  slot: Slot
  exclude?: string
  canClear?: boolean
  choose: (id: string) => void
  close: () => void
}) {
  const [query, edit] = useState('')
  const sets = c.relics.filter(
    (s) => s.kind === slotKind(slot) && s.id !== exclude && matches(query, s.name, s.nameEn, s.id),
  )
  const select = (id: string) => {
    choose(id)
    close()
  }
  return (
    <Modal title={title} close={close} wide>
      <div className="equipment-library">
        <div className="equipment-search">
          <GearSearch label="Найти комплект" query={query} edit={edit} />
          {canClear && (
            <button className="link" aria-pressed={!id} onClick={() => select('')}>
              Без бонуса комплекта
            </button>
          )}
        </div>
        <div className="equipment-cards">
          {sets.map((s) => (
            <button key={s.id} value={s.id} aria-pressed={id === s.id} onClick={() => select(s.id)}>
              <span className="equipment-art">
                <RelicArt id={s.id} slot={canClear || exclude ? undefined : slot} size={68} />
              </span>
              <b>{s.name}</b>
            </button>
          ))}
        </div>
        {!sets.length && <p role="status">Ничего не найдено. Попробуйте другое название.</p>}
      </div>
    </Modal>
  )
}
