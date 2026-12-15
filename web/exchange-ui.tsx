import { SLOTS } from '../shared/inventory.js'
import { coneLevel } from '../shared/progression.js'
import {
  hero,
  setName,
  lcName,
  fmt,
  slots,
  type Member,
  type Profile,
  type Inventory,
  type Catalog,
} from './domain'
import { Avatar, Check, Notice, Segments } from './ui'
import { PieceList } from './editor'
import { QualityOptions } from './scan-filters'
import { coneKey } from './loadouts'
import type { PartyOptions, partySearch } from './exchange'

type Props = {
  c: Catalog
  p: Profile
  inventory?: Inventory
  slot: number
  importFile: () => void
  settings: PartyOptions
  change: (options: PartyOptions) => void
  search: ReturnType<typeof partySearch>
}
const select = <T,>(values: T[], v: T) =>
  values.includes(v) ? values.filter((k) => k !== v) : [...values, v]
export function Exchange({ p, c, inventory, settings: o, change, search, slot, importFile }: Props) {
  const update = (patch: Partial<PartyOptions>) => change({ ...o, ...patch })
  const file = o.source === 'inventory'
  const pieces = p.team.filter((m) => m.relics && 'items' in m.relics)
  const setIds = new Set(
    (file
      ? (inventory?.items ?? [])
      : pieces.flatMap((m) => (m.relics && 'items' in m.relics ? m.relics.items : []))
    ).map((x) => x.setId),
  )
  const available = c.relics.filter((r) => setIds.has(r.id))
  return (
    <>
      <h3>Обмен в отряде</h3>
      <small>
        Выберите участников и слоты. Каждый предмет достанется только одному герою. Порядок отряда, ротации и
        цели усилений сохранятся. В рейтинге показываем характеристики героя «
        {hero(c, p.team[slot].charId).name}» и результат всего отряда.
      </small>
      <div className="subject">
        {p.team.map((m, i) => (
          <button
            key={m.charId}
            aria-pressed={o.players.includes(i)}
            aria-label={'Включить в обмен · ' + hero(c, m.charId).name}
            onClick={() => update({ players: select(o.players, i).sort() })}
          >
            <Avatar id={m.charId} size={28} />
            {hero(c, m.charId).name}
          </button>
        ))}
      </div>
      <div className="chips">
        {SLOTS.map((k) => (
          <button
            key={k}
            aria-pressed={o.slots.includes(k)}
            onClick={() => update({ slots: select(o.slots, k) })}
          >
            {slots[k]}
          </button>
        ))}
      </div>
      {file && inventory?.configuredCones ? (
        <small>
          Конусы Fribbels остаются в заданных сборках. Блокировки реликвий неизвестны, поэтому по умолчанию
          передача отключена.
        </small>
      ) : (
        <>
          <Check
            label="Обменять также надетые конусы"
            checked={o.cones}
            onChange={(cones) => update({ cones })}
          />
          <small>Конусы меняются между героями одного Пути. Герои без конуса сохраняют пустой слот.</small>
        </>
      )}
      <Segments
        choices={{ equipped: 'Только надетые', inventory: 'Добавить из файла' }}
        value={o.source}
        onChange={(source) => update({ source })}
      />
      {file && !inventory && (
        <button className="ghost" onClick={importFile}>
          Загрузить инвентарь
        </button>
      )}
      {file && (
        <Check
          label="Разрешить реликвии с других героев"
          checked={o.taken}
          onChange={(taken) => update({ taken })}
        />
      )}
      <Check
        label="Разрешить передачу заблокированных вещей"
        checked={o.locked}
        onChange={(locked) => update({ locked })}
      />
      {pieces.length < p.team.length && (
        <Notice>
          Для обмена реликвиями нужны отдельные предметы. Соберите шесть вещей в карточке каждого героя или
          загрузите инвентарь. Для знакомства есть шаблон «Обмен снаряжением · учебный отряд».
        </Notice>
      )}
      {o.players.some((i) => Object.keys(p.team[i].statOverrides).length > 0) && (
        <Notice>Итоговые характеристики заданы вручную и могут скрывать эффект перестановок.</Notice>
      )}
      <div className="fields two">
        <label className="field">
          Лимит распределений
          <select value={o.limit} onChange={(e) => update({ limit: +e.target.value })}>
            {[16, 32, 64, 128, 256, 512, 1024].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        {!!o.slots.length && (
          <label className="field">
            Мин. уровень реликвий
            <select value={o.minLevel} onChange={(e) => update({ minLevel: +e.target.value })}>
              {[0, 3, 6, 9, 12, 15].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      {!!o.slots.length && (
        <details className="expand scan-fields">
          <summary>Комплекты и отбор по героям</summary>
          <small>
            Выберите один пещерный комплект дважды для четырёх частей. Ограничения действуют на все шесть
            предметов. Минимальный уровень относится только к выбранным слотам.
          </small>
          {o.players.map((i) => {
            const name = hero(c, p.team[i].charId).name
            return (
              <div className="stack" key={i}>
                <b>{name}</b>
                <div className="fields two">
                  <label className="field">
                    Отбор
                    <select
                      aria-label={'Отбор · ' + name}
                      value={o.quality[i]}
                      onChange={(e) => update({ quality: o.quality.with(i, e.target.value) })}
                    >
                      <QualityOptions />
                    </select>
                  </label>
                  {['Первая пара', 'Вторая пара', 'Украшения'].map((label, j) => (
                    <label className="field" key={j}>
                      {label}
                      <select
                        aria-label={label + ' · ' + name}
                        value={o.sets[i][j]}
                        onChange={(e) => update({ sets: o.sets.with(i, o.sets[i].with(j, e.target.value)) })}
                      >
                        <option value="">Без ограничения</option>
                        {available
                          .filter((s) => s.kind === (j === 2 ? 'planar' : 'cavern') || s.id === o.sets[i][j])
                          .map((s) => (
                            <option value={s.id} key={s.id}>
                              {s.name}
                            </option>
                          ))}
                        {o.sets[i][j] && !setIds.has(o.sets[i][j]) && (
                          <option value={o.sets[i][j]}>{setName(c, o.sets[i][j])} · нет вещей</option>
                        )}
                      </select>
                    </label>
                  ))}
                </div>
              </div>
            )
          })}
        </details>
      )}
      <Notice>
        {search.error ||
          (search.truncated
            ? 'Проверим первые ' +
              fmt(search.variants.length) +
              ' распределений по сумме весов всех героев. Для каждого проверяем обмены конусов до лимита. За пределами выборки возможен лучший результат.'
            : 'Полный перебор при выбранных условиях. Альтернативы · ' +
              fmt(search.variants.length) +
              '. Исходная команда считается отдельно.')}
      </Notice>
    </>
  )
}

const items = (m: Member) => (m.relics && 'items' in m.relics ? m.relics.items : [])
const key = (m: Member) => m.lightcone && coneKey(m.lightcone)
export function Moves({ c, p, team }: { c: Catalog; p: Profile; team: Member[] }) {
  return (
    <>
      {team.map((m, i) => {
        const next = items(m)
        const moved = next.filter((x) => !items(p.team[i]).some((v) => v.id === x.id))
        const cone = key(m) !== key(p.team[i])
        if (!cone && !moved.length) return null
        return (
          <details className="exchange-step" key={m.charId}>
            <summary>
              {hero(c, m.charId).name} ·{' '}
              {[...moved.map((x) => slots[x.slot]), ...(cone ? ['Конус'] : [])].join(', ')}
            </summary>
            {moved.map((x) => {
              const was = p.team.find((t) => items(t).some((v) => v.id === x.id))
              const from = was?.charId ?? x.owner
              return (
                <small key={x.id}>
                  {slots[x.slot]} · {from ? (hero(c, from)?.name ?? 'Владелец ' + from) : 'Инвентарь'} →{' '}
                  {hero(c, m.charId).name} · {x.id}
                </small>
              )
            })}
            {cone && (
              <small>
                Конус · {lcName(c, p.team[i])} → {lcName(c, m)} S{m.lightcone!.superimposition}
                {m.coneSource?.level && m.coneSource.level !== m.lightcone?.level
                  ? ' · в файле ' + coneLevel(m.coneSource)
                  : ''}
              </small>
            )}
            {!!moved.length && <PieceList items={moved} c={c} />}
          </details>
        )
      })}
    </>
  )
}
