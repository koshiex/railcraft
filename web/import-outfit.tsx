import { useState } from 'react'
import { equipped, SLOTS } from '../shared/inventory.js'
import {
  type Catalog,
  type Inventory,
  type Member,
  type Piece,
  elements,
  hero,
  paths,
  setName,
  slots,
  stats,
  statValue,
} from './domain'
import { Modal } from './ui'

type Slot = Piece['slot']
type Unit = Inventory['characters'][number]
type Fitting = Record<string, string>
const fullName = { ...slots, sphere: 'Планарная сфера', rope: 'Соединительная верёвка' } as Record<
  Slot,
  string
>
const missingName = {
  head: 'предмета для головы',
  hands: 'предмета для рук',
  body: 'предмета для тела',
  feet: 'предмета для ног',
  sphere: 'сферы',
  rope: 'верёвки',
}
const chooseName = {
  head: 'предмет для головы',
  hands: 'предмет для рук',
  body: 'предмет для тела',
  feet: 'предмет для ног',
  sphere: 'сферу',
  rope: 'верёвку',
}

export function classLabel(c: Catalog, id: string) {
  const h = hero(c, id)
  return paths[h.path] + ' · ' + elements[h.element]
}

export function coneLabel(c: Catalog, inventory: Inventory, id: string) {
  const cone = inventory.cones.find((x) => x.owner === id) ?? inventory.configuredCones?.[id]
  if (!cone) return 'Без конуса'
  return '«' + c.lightcones.find((x) => x.id === cone.id)?.name + '» S' + cone.superimposition
}

// A fitting is local to the draft. Read the same copy from the selected speed
// projection and preserve its real, unequipped owner in the resulting profile.
export function tryPiece(m: Member, inv: Inventory, id?: string): Member {
  if (!id) return m
  const item = inv.items.find((x) => x.id === id)
  const worn = m.relics && 'items' in m.relics ? m.relics.items : []
  if (!item || item.owner || item.locked || worn.length !== 5 || worn.some((x) => x.slot === item.slot)) {
    throw new Error('Вещь больше не подходит для примерки. Заново выберите свободную вещь.')
  }
  const items = [...worn, item].sort((a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot))
  return { ...m, relics: { items } }
}

type Props = {
  c: Catalog
  inv: Inventory
  incomplete: Unit[]
  fitting: Fitting
  assign: (fitting: Fitting) => void
  picked: string[]
  source: string
  openGear: () => void
  change: () => void
}

function FittingPicker({
  c,
  items,
  name,
  apply,
  cancel,
}: {
  c: Catalog
  items: Piece[]
  name: string
  apply: (id: string) => void
  cancel: () => void
}) {
  const [id, setId] = useState(items[0].id)
  const current = items.find((item) => item.id === id) ?? items[0]
  return (
    <div className="import-picker">
      <label className="field">
        Свободная вещь для {name}
        <select autoFocus value={current.id} onChange={(e) => setId(e.target.value)}>
          {items.map((item, i) => (
            <option value={item.id} key={item.id}>
              {i + 1} · {setName(c, item.setId)} +{item.level} · {stats[item.main]}
            </option>
          ))}
        </select>
      </label>
      <p>
        {Object.entries(current.subStats)
          .map(([k, v]) => stats[k] + ' ' + statValue(k, v))
          .join(' · ')}
      </p>
      <small>Только для нового отряда. Список из файла останется без изменений.</small>
      <div className="inline wrap">
        <button className="primary" onClick={() => apply(current.id)}>
          Примерить для {name}
        </button>
        <button className="link" onClick={cancel}>
          Отменить примерку
        </button>
      </div>
    </div>
  )
}

function Outfit({
  c,
  inv,
  unit,
  fitting,
  assign,
  change,
  openGear,
  back,
}: Props & { unit: Unit; back?: () => void }) {
  const [trying, showPicker] = useState(false)
  const id = unit.charId
  const char = hero(c, id)
  const worn = equipped(inv.items, id)
  const missing = SLOTS.filter((slot) => !worn.some((item) => item.slot === slot))
  const gap = missing.length === 1 ? missing[0] : undefined
  const reserved = new Set(Object.values(fitting))
  const free = gap
    ? inv.items.filter((item) => item.slot === gap && !item.owner && !item.locked && !reserved.has(item.id))
    : []
  const canFill = gap && free.length > 0
  return (
    <section className="import-outfit" aria-label={'Неполная сборка · ' + char.name}>
      <div>
        {back && <div className="micro">Нужно внимание</div>}
        <h2>
          {char.name} — {worn.length}
          {back ? '/6' : ' из 6 вещей'}
        </h2>
        <p>
          {classLabel(c, id)} · ур. {unit.level ?? 80} · {coneLabel(c, inv, id)}
        </p>
      </div>
      <section className="import-pieces" aria-label="Реликвии из файла">
        {SLOTS.map((slot) => {
          const item = worn.find((x) => x.slot === slot)
          return (
            <div key={slot} className={item ? '' : 'missing'}>
              <span className={back ? '' : 'micro'}>{back ? fullName[slot] : slots[slot]}</span>
              <b>{item ? item.rarity + '★' : back ? 'нет' : 'нет в списке'}</b>
            </div>
          )
        })}
      </section>
      <p>
        {gap ? 'Без ' + missingName[gap] + ' сборка неполная. ' : 'Для сборки нужны шесть реликвий 5★. '}
        {char.name} пока нельзя поставить в отряд.
        {worn.length > 0 && ' Найденные вещи можно использовать в разделе «Улучшить».'}
        {gap && !canFill && ' Нет свободной незаблокированной вещи для этого слота.'}
      </p>
      {back && <p>Текущий отряд не изменится, пока вы не соберёте новый.</p>}
      {trying && canFill ? (
        <FittingPicker
          c={c}
          items={free}
          name={char.name}
          apply={(piece) => {
            assign({ ...fitting, [id]: piece })
            back?.()
          }}
          cancel={() => showPicker(false)}
        />
      ) : (
        <div className="import-outfit-actions">
          {canFill ? (
            <button className="primary" onClick={() => showPicker(true)}>
              Подобрать {chooseName[gap]} {back ? 'для ' + char.name : 'из свободных'}
            </button>
          ) : (
            <button className="primary" onClick={openGear} disabled={!inv.items.length}>
              Открыть подбор для текущего отряда
            </button>
          )}
          {back ? (
            <button className="ghost" onClick={back}>
              Назад к списку
            </button>
          ) : (
            <button className="link" onClick={change}>
              Надеть в игре и загрузить заново
            </button>
          )}
        </div>
      )}
    </section>
  )
}

export function Incomplete(props: Props) {
  const { c, inv, incomplete, picked, source } = props
  const [current, choose] = useState('')
  const [show, open] = useState(false)
  const unit = incomplete.find((m) => m.charId === current) ?? incomplete[0]
  const label = (m: Unit) => hero(c, m.charId).name + ' · ' + equipped(inv.items, m.charId).length + '/6'
  return (
    <div className="import-incomplete">
      {incomplete.length > 1 && (
        <label className="field">
          Неполные сборки · {incomplete.length}
          <select value={unit.charId} onChange={(event) => choose(event.target.value)}>
            {incomplete.map((m) => (
              <option value={m.charId} key={m.charId}>
                {label(m)}
              </option>
            ))}
          </select>
        </label>
      )}
      <Outfit {...props} unit={unit} key={unit.charId} />
      <button className="import-mobile-open" onClick={() => open(true)}>
        <span className="micro">Проверить сборку</span>
        <b>
          {label(unit)} <span aria-hidden="true">→</span>
        </b>
      </button>
      {show && (
        <Modal title={'02 Мои герои / ' + source} close={() => open(false)}>
          <div className="import-detail-view">
            <div className="import-picked">
              <span className="micro">Отряд {picked.length}/4</span>
              {picked.length ? picked.map((id) => hero(c, id).name).join(' · ') : 'Нет выбранных героев'}
            </div>
            <Outfit {...props} unit={unit} back={() => open(false)} />
          </div>
        </Modal>
      )}
    </div>
  )
}
