import { useState } from 'react'
import { MAINS, SUB_STATS, mainValue } from '../shared/inventory.js'
import {
  type Piece,
  type Member,
  type Catalog,
  type Profile,
  slots,
  stats,
  levels,
  flat,
  fmt,
  statValue,
  setName,
  hero,
} from './domain'
import { slotKind } from './farming'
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
import { Modal, Notice } from './ui'
import { PreviewBar, usePreview } from './preview'

type Props = {
  c: Catalog
  p: Profile
  m: Member
  i: number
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
          <div className="fields two" key={index}>
            <select
              aria-label={'Свойство ' + (index + 1)}
              value={key}
              onChange={(e) => edit(changeLine(item, index, e.target.value))}
            >
              {SUB_STATS.filter((k) => k === key || (k !== item.main && !(k in item.subStats))).map((k) => (
                <option key={k} value={k}>
                  {stats[k]}
                </option>
              ))}
            </select>
            <select
              aria-label={'Значение ' + (index + 1)}
              value={amount}
              onChange={(e) => edit({ ...item, subStats: { ...item.subStats, [key]: +e.target.value } })}
            >
              {rollMenu(key, amount).map(({ value, visible, counts }) => (
                <option key={value} value={value}>
                  {fmt(visible, 1)}
                  {flat(key) ? '' : '%'}
                  {key === 'spd' && value !== visible ? ' (' + fmt(value, 1) + ')' : ''} · ×{counts.join('/')}
                </option>
              ))}
            </select>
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
export function PieceEditor({ c, p, m, i, cancel, apply }: Props) {
  const [initial] = useState(() => draftItems(c, m))
  const [items, setItems] = useState(initial)
  const [index, select] = useState(0)
  const item = items[index]
  const edit = (next: Piece) => setItems(items.with(index, next))
  const errors = items.map((x) => issue(x, c))
  const invalid = errors.findIndex(Boolean)
  const result = invalid < 0 ? finalItems(p, i, m, items) : null
  const preview = usePreview(p, i, result ? { ...m, relics: { items: result } } : undefined)
  const fromItems = m.relics && 'items' in m.relics
  return (
    <Modal title="Реликвии по слотам" close={cancel} wide>
      <div className="modal-content stack">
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
        <div className="piece-slots" role="group" aria-label="Слоты реликвий">
          {items.map((x, t) => (
            <button
              key={x.slot}
              aria-label={'Слот · ' + slots[x.slot]}
              aria-pressed={index === t}
              className={errors[t] ? 'bad' : ''}
              onClick={() => select(t)}
            >
              <span>
                {slots[x.slot]} <span className="num">{errors[t] ? '!' : '+' + x.level}</span>
              </span>
              <small>{stats[x.main]}</small>
            </button>
          ))}
        </div>
        <label className="field">
          Набор предмета
          <select
            aria-label="Набор предмета"
            value={item.setId}
            onChange={(e) => edit({ ...item, setId: e.target.value })}
          >
            {c.relics
              .filter((s) => s.kind === slotKind(item.slot))
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {setName(c, s.id)}
                </option>
              ))}
          </select>
        </label>
        <div className="fields piece-main">
          <label className="field">
            Уровень
            <select
              aria-label="Уровень реликвии"
              value={item.level}
              onChange={(e) => edit(changeLevel(item, +e.target.value))}
            >
              {levels(0, 15).map((n) => (
                <option key={n} value={n}>
                  +{n}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            Основное свойство
            <select
              aria-label="Основное свойство"
              disabled={MAINS[item.slot].length === 1}
              value={item.main}
              onChange={(e) => edit(changeMain(item, e.target.value))}
            >
              {MAINS[item.slot].map((k) => (
                <option key={k} value={k}>
                  {stats[k]} · {statValue(k, mainValue(k, item.level))}
                </option>
              ))}
            </select>
          </label>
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
