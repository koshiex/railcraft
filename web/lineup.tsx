import { rankText } from '../shared/affinitive.js'
import { identity } from '../shared/schema.js'
import { equipped } from '../shared/inventory.js'
import {
  type Catalog,
  type Member,
  type Profile,
  type Inventory,
  type Stored,
  paths,
  elements,
  hero,
  lcName,
  fromInventory,
} from './domain'
import { availableCones, matchingCopy, type Variant } from './loadouts'
import { reconcile } from './ownership'
import { Avatar, Notice } from './ui'

export type Filter = {
  source: 'catalog' | 'inventory' | 'saved'
  name: string
  path: string
  element: string
}
export const allHeroes: Filter = { source: 'catalog', name: '', path: '', element: '' }

export function teamOptions(
  c: Catalog,
  p: Profile,
  slot: number,
  opt: Filter,
  saved: Stored[],
  inventory?: Inventory,
): Variant[] {
  const others = p.team.filter((_, i) => i !== slot)
  const identities = new Set(others.map((t) => identity(t.charId)))
  const worn = new Set(
    others.flatMap((t) => (t.relics && 'items' in t.relics ? t.relics.items.map((x) => x.id) : [])),
  )
  const name = opt.name.toLowerCase().trim().replaceAll('ё', 'е')
  const seen = new Set<string>()
  const variants: Variant[] = []
  function add(member: Member, tag = '') {
    const id = member.charId
    if (identities.has(identity(id)) || p.team[slot].charId === id) return
    const h = hero(c, id)
    if ((opt.path && h.path !== opt.path) || (opt.element && h.element !== opt.element)) return
    if (name && !(h.name + ' ' + h.nameEn + ' ' + tag).toLowerCase().replaceAll('ё', 'е').includes(name))
      return
    if (member.relics && 'items' in member.relics && member.relics.items.some((x) => worn.has(x.id))) return
    if (member.coneSource?.copyId && others.some((o) => o.coneSource?.copyId === member.coneSource?.copyId))
      return
    const target = member.policy.buffTarget
    const buffTarget =
      target && others.some((o) => o.charId === target) ? target : p.team[slot].policy.buffTarget
    const m = { ...member, policy: { ...member.policy, buffTarget } }
    const key = JSON.stringify(m)
    if (seen.has(key)) return
    seen.add(key)
    const rank = m.lightcone ? ' S' + m.lightcone.superimposition : ''
    variants.push({
      m,
      label: h.name + (m.level && m.level < 80 ? ' · ур. ' + m.level : '') + ' · ' + rankText(m) + rank,
      note: [tag, paths[h.path], lcName(c, m)].filter(Boolean).join(' · '),
    })
  }
  if (opt.source === 'catalog') {
    for (const h of c.characters) add(h.member)
  } else if (opt.source === 'saved') {
    for (const row of saved) for (const member of row.profile.team) add(member, row.name)
  } else if (inventory) {
    const { items, conflicts } = reconcile(p, slot, inventory)
    if (conflicts.length) return []
    const cones = availableCones(p, slot, inventory.cones)
    for (const h of inventory.characters) {
      if (equipped(items, h.charId).length !== 6) continue
      const m = fromInventory({ ...inventory, items }, c, hero(c, h.charId).member)
      const copy = matchingCopy(m, cones)
      if (m.lightcone && !copy && !inventory.configuredCones?.[h.charId]) continue
      add({ ...m, coneSource: copy })
    }
  }
  return variants
}

type Props = {
  p: Profile
  c: Catalog
  slot: number
  options: Filter
  variants: Variant[]
  onChange: (v: Filter) => void
}
export function LineupSearch({ p, c, slot, options: o, variants, onChange }: Props) {
  return (
    <div className="stack">
      <p>
        Меняем место № {slot + 1} в отряде ({hero(c, p.team[slot].charId).name}). Сравниваем урон всей
        команды. Усиления, направленные на это место, перейдут к новому герою.
      </p>
      <div className="fields two">
        <label className="field">
          Источник героев
          <select
            value={o.source}
            onChange={(e) => onChange({ ...o, source: e.target.value as Filter['source'] })}
          >
            <option value="catalog">Примеры из каталога</option>
            <option value="saved">Сохранённые сборки</option>
            <option value="inventory">Инвентарь из файла</option>
          </select>
        </label>
        <label className="field">
          Имя для замены
          <input
            type="search"
            value={o.name}
            placeholder="Русское или английское"
            onChange={(e) => onChange({ ...o, name: e.target.value })}
          />
        </label>
        <label className="field">
          Путь кандидата
          <select value={o.path} onChange={(e) => onChange({ ...o, path: e.target.value })}>
            <option value="">Все пути</option>
            {Object.entries(paths).map(([v, s]) => (
              <option key={v} value={v}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Тип урона кандидата
          <select value={o.element} onChange={(e) => onChange({ ...o, element: e.target.value })}>
            <option value="">Все типы</option>
            {Object.entries(elements).map(([v, s]) => (
              <option key={v} value={v}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>
      <small>
        {o.source === 'catalog'
          ? 'У каждого кандидата своя примерная сборка из каталога. Результат зависит от заданного конуса, следов и реликвий.'
          : o.source === 'saved'
            ? 'Берём экипировку и ротацию героя из сохранения. Если прежняя цель отсутствует в отряде, используем цель заменяемого героя.'
            : 'Берём героев с шестью реликвиями из файла. Исключаем занятые предметы и конусы. Учитываются одинаковые копии.'}{' '}
        Другие участники отряда сохраняют снаряжение. Выживаемость команды не оценивается.
      </small>
      {variants.length ? (
        <div className="inline wrap lineup-preview">
          {variants.slice(0, 10).map((v, i) => (
            <span key={i} title={v.label}>
              <Avatar id={v.m.charId} size={34} />
            </span>
          ))}
          {variants.length > 10 && <small>+{variants.length - 10}</small>}
        </div>
      ) : (
        <Notice>
          Подходящих замен нет. Проверьте фильтры и источник героев. Два пути одного персонажа рядом не
          допускаются.
        </Notice>
      )}
    </div>
  )
}
