import { useMemo, useState } from 'react'
import { Backpack, ChevronRight, Lock } from 'lucide-react'
import { SLOTS, SUB_STATS, mainValue } from '../shared/inventory.js'
import {
  type Piece,
  type Member,
  type Catalog,
  type Inventory,
  type Profile,
  slots,
  stats,
  levels,
  flat,
  fmt,
  statValue,
  setName,
  hero,
  replaceMember,
} from './domain'
import {
  draftItems,
  finalItems,
  rollMenu,
  changeLevel,
  changeMain,
  changeLine,
  resetLines,
  rollTotals,
  issue,
} from './pieces'
import {
  GearSearch,
  mainOptions,
  matches,
  OptionField,
  origin,
  RelicTile,
  SetPicker,
} from './equipment-picker'
import { RelicArt } from './collection-art'
import { reconcile } from './ownership'
import { Check, Modal, Notice } from './ui'
import { PreviewBar, usePreview } from './preview'

type Props = {
  c: Catalog
  p: Profile
  m: Member
  i: number
  initialSlot?: Piece['slot']
  inventory?: Inventory
  cancel: () => void
  apply: (items: Piece[]) => void
}

function Lines({ item, edit }: { item: Piece; edit: (item: Piece) => void }) {
  const count = 3 + Math.floor(item.level / 3)
  return (
    <>
      <div className="section-heading">
        <h3>Дополнительные свойства</h3>
        <small className="num piece-total">
          {rollTotals(item).join(' / ')} из {count}–{count + 1}
        </small>
      </div>
      <div className="piece-lines">
        {Object.entries(item.subStats).map(([key, amount], index) => (
          <div className="equipment-affixes" key={index}>
            <OptionField
              label={'Свойство ' + (index + 1)}
              value={key}
              choose={(name) => edit(changeLine(item, index, name))}
              options={SUB_STATS.filter((k) => k === key || (k !== item.main && !(k in item.subStats))).map(
                (value) => ({ value, label: stats[value] }),
              )}
            />
            <OptionField
              label={'Значение ' + (index + 1)}
              value={amount}
              compact
              choose={(n) => edit({ ...item, subStats: { ...item.subStats, [key]: n } })}
              options={rollMenu(key, amount).map(({ value, visible, counts }) => ({
                value,
                label:
                  fmt(visible, 1) +
                  (flat(key) ? '' : '%') +
                  (key === 'spd' && value !== visible ? ' (' + fmt(value, 1) + ')' : ''),
                note: '×' + counts.join('/'),
              }))}
            />
          </div>
        ))}
      </div>
      <small>
        ×N учитывает первое появление свойства и все его усиления. В скобках указана точная скорость, если
        известна её дробная часть. Если основное свойство совпадёт с дополнительным, дополнительное заменится.
      </small>
      <div className="inline wrap">
        <b>Распределить поровну</b>
        {([3, 4] as const).map((start) => (
          <button key={start} className="ghost" onClick={() => edit(resetLines(item, start))}>
            {start} исходных
          </button>
        ))}
        <small>
          Кнопки заново распределяют усиления для трёх или четырёх начальных свойств и ставят средние
          значения.
        </small>
      </div>
    </>
  )
}

function PiecePicker({
  c,
  m,
  available,
  item,
  choose,
  close,
}: {
  c: Catalog
  m: Member
  available: Piece[]
  item: Piece
  choose: (piece: Piece) => void
  close: () => void
}) {
  const [query, setQuery] = useState('')
  const [borrow, setBorrow] = useState(false)
  const [limit, setLimit] = useState(48)
  const candidates = available.filter((x) => x.slot === item.slot)
  const list = candidates
    .filter(
      (x) =>
        (!x.owner || x.owner === m.charId || borrow) &&
        matches(
          query,
          setName(c, x.setId),
          x.setId,
          stats[x.main],
          origin(c, x),
          ...Object.keys(x.subStats).map((key) => stats[key]),
        ),
    )
    .sort((a, b) => Number(b.owner === m.charId) - Number(a.owner === m.charId) || b.level - a.level)
  return (
    <Modal title={slots[item.slot] + ' · инвентарь'} close={close} wide>
      <div className="equipment-library">
        <div className="equipment-search">
          <GearSearch label="Найти по набору, свойству или владельцу" query={query} edit={setQuery} />
          {candidates.some((x) => x.owner && x.owner !== m.charId) && (
            <Check label="Разрешить снятие с героев вне отряда" checked={borrow} onChange={setBorrow} />
          )}
        </div>
        <small>Вещи союзников и чужие предметы под замком скрыты.</small>
        {list.length === 0 && (
          <p role="status">Ничего не найдено. Попробуйте другое название или проверьте инвентарь.</p>
        )}
        <div className="equipment-inventory">
          {list.slice(0, limit).map((x) => (
            <button
              key={x.id}
              value={x.id}
              aria-pressed={item.id === x.id}
              onClick={() => {
                choose(x)
                close()
              }}
            >
              <span className="equipment-inventory-header">
                <RelicArt id={x.setId} slot={x.slot} size={48} />
                <span>
                  <b>
                    {setName(c, x.setId)} +{x.level}
                  </b>
                  <small>
                    {origin(c, x)}
                    {x.locked && <Lock aria-label="Заблокировано" />} · {x.id}
                  </small>
                </span>
              </span>
              <b>
                {stats[x.main]} {statValue(x.main, mainValue(x.main, x.level))}
              </b>
              <small>
                {Object.entries(x.subStats)
                  .map(([k, v]) => stats[k] + ' ' + statValue(k, v))
                  .join(' · ')}
              </small>
            </button>
          ))}
        </div>
        {list.length > limit && (
          <button className="ghost" onClick={() => setLimit(limit + 48)}>
            Показать ещё · {limit} из {list.length}
          </button>
        )}
      </div>
    </Modal>
  )
}

export function PieceEditor({ c, p, m, i, inventory, initialSlot, cancel, apply }: Props) {
  const [initial] = useState(() => draftItems(c, m))
  const [items, setItems] = useState(initial)
  const [index, select] = useState(() =>
    Math.max(
      0,
      initial.findIndex((x) => x.slot === initialSlot),
    ),
  )
  const [picker, show] = useState<'inventory' | 'set'>()
  const close = () => show(undefined)
  const item = items[index]
  const edit = (next: Piece) => setItems(items.with(index, next))
  const sources = useMemo(() => {
    if (!inventory?.items.length) return
    const { items, occupied, conflicts } = reconcile(replaceMember(p, i, m), i, inventory)
    const others = new Set(p.team.filter((_, slot) => slot !== i).map((x) => x.charId))
    const available = conflicts.length
      ? []
      : items.filter(
          (x) =>
            !occupied.has(x.id) &&
            (x.owner === m.charId || (!x.locked && (!x.owner || !others.has(x.owner)))),
        )
    const owned = available
      .filter((x) => x.owner === m.charId)
      .sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot))
    return { available, owned, conflicts, byId: new Map(available.map((piece) => [piece.id, piece])) }
  }, [p, i, m, inventory])
  const errors = items.map((x) => issue(x, c))
  const invalid = errors.findIndex(Boolean)
  const result = invalid < 0 ? finalItems(p, i, m, items, sources?.byId) : null
  const preview = usePreview(p, i, result ? { ...m, relics: { items: result } } : undefined)
  const fromItems = m.relics && 'items' in m.relics
  const visible = result?.[index] ?? item
  return (
    <Modal title="Реликвии по слотам" close={cancel} wide>
      <div className="modal-content stack equipment-piece-editor">
        <div className="section-heading">
          <h3>{hero(c, m.charId).name} · 5★</h3>
          <button className="link" onClick={() => edit(initial[index])}>
            Сбросить слот
          </button>
        </div>
        {!fromItems && (
          <Notice>
            {m.relics
              ? 'Наборы и основные свойства сохранены. Общие суммы усилений нельзя точно разложить по слотам. '
              : ''}
            Подставлен пример для шести реликвий. Введите значения со своих предметов.
          </Notice>
        )}
        {fromItems && (
          <small>
            Изменённая вещь сохранится как копия в этой сборке. Исходный инвентарь останется без изменений.
          </small>
        )}
        <div className="equipment-slots" role="group" aria-label="Слоты реликвий">
          {items.map((x, t) => (
            <RelicTile
              key={x.slot}
              c={c}
              slot={x.slot}
              setId={x.setId}
              main={x.main}
              item={result?.[t] ?? x}
              active={t === index}
              invalid={errors[t]}
              open={() => select(t)}
            />
          ))}
        </div>
        {sources &&
          (sources.conflicts.length ? (
            <Notice>
              Часть вещей союзников не найдена в этом файле. Загрузите актуальный список, чтобы избежать
              повторного использования.
            </Notice>
          ) : (
            <div className="inline wrap">
              <button className="ghost" onClick={() => show('inventory')}>
                <Backpack /> Выбрать из инвентаря
              </button>
              {sources.owned.length === 6 && (
                <button className="link" onClick={() => setItems(sources.owned)}>
                  Вернуть 6 вещей из файла
                </button>
              )}
            </div>
          ))}
        <button
          className="equipment-field"
          value={item.setId}
          aria-haspopup="dialog"
          onClick={() => show('set')}
        >
          <span className="visually-hidden">Набор предмета · </span>
          <RelicArt id={item.setId} slot={item.slot} size={60} />
          <span>
            <small>
              {slots[item.slot]} · {origin(c, visible)}
              {visible.locked && ' · заблокировано'}
            </small>
            <b>{setName(c, item.setId)}</b>
            {!/^(hand|sim)-/.test(visible.id) && <small>{visible.id}</small>}
          </span>
          <ChevronRight />
        </button>
        <div className="equipment-main">
          <OptionField
            label="Уровень реликвии"
            value={item.level}
            compact
            options={levels(0, 15).map((value) => ({ value, label: '+' + value }))}
            choose={(level) => edit(changeLevel(item, level))}
          />
          <OptionField
            label="Основное свойство"
            value={item.main}
            options={mainOptions(item.slot, item.level)}
            choose={(key) => edit(changeMain(item, key))}
          />
        </div>
        {invalid >= 0 && (
          <Notice alert>
            {slots[items[invalid].slot]} · {errors[invalid]}. Проверьте значения или распределите усиления
            заново.
          </Notice>
        )}
        <Lines item={item} edit={edit} />
        {Object.keys(m.statOverrides).length > 0 && (
          <Notice>Введённые вручную характеристики героя имеют приоритет над экипировкой.</Notice>
        )}
        {result && <PreviewBar value={preview} />}
        {picker === 'inventory' && sources && (
          <PiecePicker c={c} m={m} item={item} available={sources.available} choose={edit} close={close} />
        )}
        {picker === 'set' && (
          <SetPicker
            title="Набор предмета"
            c={c}
            slot={item.slot}
            id={item.setId}
            choose={(setId) => edit({ ...item, setId })}
            close={close}
          />
        )}
      </div>
      <footer className="piece-footer">
        <div className="inline spread wrap">
          <button className="link" onClick={cancel}>
            Отменить
          </button>
          <button className="primary" disabled={!result} onClick={() => result && apply(result)}>
            Применить 6 предметов
          </button>
        </div>
      </footer>
    </Modal>
  )
}
