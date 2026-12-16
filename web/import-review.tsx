import { useState, type ReactNode } from 'react'
import { affinity, rankText } from '../shared/affinitive.js'
import { equipped } from '../shared/inventory.js'
import { identity } from '../shared/schema.js'
import { type Catalog, type Inventory, type Profile, fmt, hero, slots, setName } from './domain'
import { counted, cycleText, objectiveTitle } from './labels'
import { matchesHero } from './hoyo-import'
import { Incomplete, classLabel, coneLabel } from './import-outfit'
import './import.css'

type Props = {
  p: Profile
  c: Catalog
  inv: Inventory
  source: string
  filename: string
  fitting: Record<string, string>
  assign: (next: Record<string, string>) => void
  speedSpread: Map<string, number>
  speed?: ReactNode
  picked: string[]
  select: (ids: string[]) => void
  change: () => void
  close: () => void
  save?: () => void
  openGear: () => void
  openFloor: () => void
  assemble: () => void
  children: ReactNode
}

const plural = new Intl.PluralRules('ru-RU')
function reviewTitle(ready: number, total: number) {
  if (!total) return 'Загружены только вещи'
  if (total === 1) return ready ? '1 герой готов' : 'Герой пока не готов'
  return (
    ready +
    ' из ' +
    total +
    (plural.select(total) === 'one' ? ' героя' : ' героев') +
    (plural.select(ready) === 'one' ? ' готов' : ' готовы')
  )
}

function Roster({
  c,
  inv,
  picked,
  select,
  fitting,
  speedSpread,
  ready,
}: Pick<Props, 'c' | 'inv' | 'picked' | 'select' | 'fitting' | 'speedSpread'> & {
  ready: Inventory['characters']
}) {
  const [query, filter] = useState('')
  const rows = ready.filter((m) => matchesHero(c, m.charId, query))
  const full = picked.length === 4
  return (
    <section className="import-roster" aria-label="Готовые герои">
      <div className="import-head-row">
        <h2>Готовы · {ready.length}</h2>
        <label>
          <span className="micro">Найти</span>
          <input
            type="search"
            aria-label="Найти героя в списке"
            placeholder="имя, ID, стихия, Путь"
            value={query}
            onChange={(e) => filter(e.target.value)}
          />
        </label>
      </div>
      {!rows.length && <p>Совпадений нет. Измените запрос.</p>}
      {rows.map((m, i) => {
        const id = m.charId
        const h = hero(c, id)
        const index = picked.indexOf(id)
        const active = index >= 0
        const duplicate = !active && picked.some((x) => identity(x) === identity(id))
        return (
          <div className="import-row" key={id}>
            <span>{String(i + 1).padStart(2, '0')}</span>
            <details>
              <summary>{h.name}</summary>
              <small>
                {classLabel(c, id)} · ур. {m.level ?? 80} · {rankText(m)} · {coneLabel(c, inv, id)}
              </small>
              <small>Уровни умений · {Object.values(m.skillLevels).join(' / ')}</small>
              {speedSpread.has(id) && <small>Разброс скорости · {fmt(speedSpread.get(id)!, 1)}</small>}
            </details>
            <span>{classLabel(c, id)}</span>
            <span>{fitting[id] ? '5+1' : '6/6'}</span>
            <button
              className="ghost"
              aria-label={
                active
                  ? 'Место ' + (index + 1) + ' · ' + h.name + ' · убрать'
                  : (duplicate ? 'Есть другая форма' : 'В отряд') + ' · ' + h.name
              }
              aria-pressed={active}
              disabled={!active && (full || duplicate)}
              onClick={() => select(active ? picked.filter((x) => x !== id) : [...picked, id])}
            >
              {active ? (
                <>
                  Место {index + 1}
                  <span aria-hidden="true">×</span>
                </>
              ) : duplicate ? (
                'Есть другая форма'
              ) : (
                <>
                  <span aria-hidden="true">+</span>В отряд
                </>
              )}
            </button>
          </div>
        )
      })}
      <small>
        {full
          ? 'Отряд заполнен. Уберите одного героя, чтобы выбрать другого.'
          : 'Места в отряде распределяются в порядке выбора.'}
        {ready.some((m) => affinity(m.charId) && m.affinitive == null) &&
          ' EX? означает, что статус Судьбоносного Эйдолона неизвестен. Он выключен до ручного изменения.'}
      </small>
    </section>
  )
}

function Party({
  p,
  c,
  inv,
  picked,
  select,
  save,
  speed,
  assemble,
  openGear,
}: Pick<Props, 'p' | 'c' | 'inv' | 'picked' | 'select' | 'save' | 'speed' | 'assemble' | 'openGear'>) {
  return (
    <aside id="import-party" tabIndex={-1} className="import-party" aria-labelledby="import-party-title">
      <h2 id="import-party-title">Новый отряд · {picked.length}/4</h2>
      <ol aria-live="polite">
        {[0, 1, 2, 3].map((i) => {
          const id = picked[i]
          const name = id && hero(c, id).name
          return (
            <li key={i}>
              <span>{i + 1}</span>
              {id ? (
                <button
                  aria-label={'Убрать из отряда · ' + name}
                  onClick={() => select(picked.filter((x) => x !== id))}
                >
                  {name}
                  <span aria-hidden="true">×</span>
                </button>
              ) : (
                'свободно'
              )}
            </li>
          )
        })}
      </ol>
      <div>
        <dl>
          <div>
            <dt>Заменится</dt>
            <dd>{p.team.map((m) => hero(c, m.charId).name).join(', ')}</dd>
          </div>
          <div>
            <dt>Останется</dt>
            <dd>
              {p.enemy.name} · {cycleText(p.battle.cycles)} · {objectiveTitle(p)}
            </dd>
          </div>
        </dl>
        {inv.speedBounds && (
          <details>
            <summary>
              Скорость без десятых · {inv.speedBounds.model === 'high' ? 'верхняя' : 'нижняя'} граница ·{' '}
              <u>изменить</u>
            </summary>
            {speed}
          </details>
        )}
        <button className="primary" disabled={!picked.length} onClick={assemble}>
          Собрать отряд и рассчитать
        </button>
        {save && (
          <button className="link" onClick={save}>
            Сначала сохранить текущий отряд
          </button>
        )}
        <button className="link" disabled={!inv.items.length} onClick={openGear}>
          Открыть подбор без смены отряда
        </button>
      </div>
    </aside>
  )
}

export function ImportReview(props: Props) {
  const { c, inv, source, filename, picked, select, change, close, children, fitting, assign, openGear } =
    props
  const rows = inv.characters.map((m) => ({ m, n: equipped(inv.items, m.charId).length }))
  const ready = rows.filter(({ m, n }) => n === 6 || fitting[m.charId]).map((x) => x.m)
  const incomplete = rows
    .filter(({ m, n }) => n < 6 && !fitting[m.charId])
    .sort((a, b) => b.n - a.n)
    .map((x) => x.m)
  const total = inv.hoyo?.cards.length ?? rows.length
  return (
    <div className="import-page">
      <div className="import-title">
        <div>
          <div className="micro">Шаг 2 из 3 · проверка списка</div>
          <h1>{reviewTitle(ready.length, total)}</h1>
          <p>
            {source}
            {filename && ' · ' + filename} · {counted(inv.items.length, 'реликвия', 'реликвии', 'реликвий')} ·{' '}
            {inv.configuredCones
              ? 'настроено конусов ' + Object.keys(inv.configuredCones).length
              : counted(inv.cones.length, 'конус', 'конуса', 'конусов')}{' '}
            · {fmt(inv.skipped)} пропущено реликвий · только в этой вкладке
          </p>
        </div>
        <div className="inline wrap">
          {rows.length > 0 && (
            <button className="ghost" onClick={props.openFloor}>
              Подобрать два отряда
            </button>
          )}
          <button className="link" onClick={change}>
            Другой список
          </button>
          <button className="link" onClick={close}>
            Отменить загрузку
          </button>
        </div>
      </div>
      <div className="import-layout">
        <div className="import-choices">
          {inv.hoyo && children}
          {!!incomplete.length && <Incomplete {...props} incomplete={incomplete} />}
          {Object.entries(fitting).map(([id, piece]) => {
            const item = inv.items.find((x) => x.id === piece)!
            const name = hero(c, id).name
            return (
              <div className="import-fitting" key={id} role="status">
                <span>
                  {name} · примерка · {slots[item.slot]} +{item.level} · {setName(c, item.setId)}
                </span>
                <button
                  className="link"
                  aria-label={'Снять примерку · ' + name}
                  onClick={() => {
                    const next = { ...fitting }
                    delete next[id]
                    assign(next)
                    select(picked.filter((x) => x !== id))
                  }}
                >
                  Снять примерку
                </button>
              </div>
            )
          })}
          {ready.length ? (
            <Roster {...props} ready={ready} />
          ) : (
            <div className="stack">
              <h2>Нет готовых сборок</h2>
              <p>Проверьте, что у героя открыто последнее возвышение и надеты шесть реликвий 5★.</p>
              {!incomplete.length && (
                <button className="primary" disabled={!inv.items.length} onClick={openGear}>
                  Открыть подбор для текущего отряда
                </button>
              )}
            </div>
          )}
          {!inv.hoyo && children}
        </div>
        {!!ready.length && <Party {...props} />}
      </div>
      {!!ready.length && (
        <a href="#import-party" className="import-jump">
          <span>Отряд · {picked.length}/4</span>Перейти к отряду →
        </a>
      )}
    </div>
  )
}
