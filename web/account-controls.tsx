import { useState } from 'react'
import { Backpack, LockKeyhole, UserRoundX, Search } from 'lucide-react'
import { rankText } from '../shared/affinitive.js'
import { identity } from '../shared/schema.js'
import { fmt, hero, slots, type Catalog, type Inventory } from './domain'
import { Avatar, Element, Notice, Segments, Check } from './ui'
import { ConeArt } from './collection-art'
import { matchesHero } from './hoyo-import'
import { AccountInventory } from './account-outfit'
import { type AccountStock, type GearMode } from './account-inventory'
import { depths, type SearchOptions } from './account-search'
import { roles } from './roles'
import { orderText } from './labels'

type Config = {
  c: Catalog
  file: Inventory
  stock: AccountStock
  options: SearchOptions
  change: (o: SearchOptions) => void
}
const modes: Record<GearMode, string> = {
  worn: 'Только надетое',
  spares: 'Со склада',
  borrow: 'С перестановками',
}
const guidance: Record<GearMode, string> = {
  worn: 'У каждого героя остаются его вещи. Нужны все шесть реликвий. Пустой слот конуса останется пустым.',
  spares:
    'Подбор заполняет пустые слоты свободными вещами и примеряет улучшения лидерам. Остальные герои сохраняют своё снаряжение.',
  borrow:
    'Разрешены вещи со склада, снятие с других героев и обмен внутри двух отрядов. Экипировка исключённых героев остаётся у них.',
}

export function SearchControls({ file, options, change, attacks }: Config & { attacks: boolean }) {
  const { gear, depth } = options
  return (
    <>
      <div className="stack account-options">
        <h3>Экипировка</h3>
        <Segments value={gear} onChange={(v) => change({ ...options, gear: v })} choices={modes} />
        <small>{guidance[gear]}</small>
        {gear !== 'worn' && (
          <small>
            <LockKeyhole size={14} /> Предметы под замком не перемещаются.
          </small>
        )}
        {file.configuredCones && (
          <Notice>
            Fribbels хранит планы сборок. В этом режиме герои идут без запланированных конусов. Для учёта
            реальных копий загрузите HSR Scanner. Уровень героев принят за 80, навыки максимальны.
          </Notice>
        )}
        {file.hoyo && (
          <small>В HoYoLAB видны только надетые вещи. Проверьте блокировки в игре перед перестановкой.</small>
        )}
        {file.origin === 'enka' && (
          <small>Витрина Enka.Network показывает только опубликованных героев и надетые вещи.</small>
        )}
      </div>
      <div className="stack account-options">
        <h3>Глубина подбора</h3>
        <Segments
          value={depth}
          onChange={(v) => change({ ...options, depth: v })}
          choices={{ quick: depths.quick.label, normal: depths.normal.label, deep: depths.deep.label }}
        />
        <small>
          До {depths[depth].perSide} составов на узел.{' '}
          {gear !== 'worn' && 'Затем проверка других вещей у лидеров. '}
          {depths[depth].orders > 1 &&
            'Для лучших пар сравним по ' + orderText(depths[depth].orders) + ' на каждом узле. '}
          Ширина поиска в параметрах боя влияет на ротацию каждого отряда.
        </small>
        <Check
          label="Проверить лидеров в 32 боях"
          checked={attacks && options.stability}
          disabled={!attacks}
          onChange={(stability) => change({ ...options, stability })}
        />
        <small>
          {!attacks
            ? 'Для проверки выживания включите атаки врагов.'
            : options.stability
              ? 'До ' +
                depths[depth].finalists +
                ' пар' +
                (depths[depth].orders > 1 ? ' и все дополнительные расстановки' : '') +
                '. Вперёд выйдет та, что чаще проходит оба узла без потерь.'
              : 'Один расчёт на вариант. Серию можно запустить после подбора.'}
        </small>
      </div>
    </>
  )
}

export function AccountSummary({
  demo,
  c,
  stock,
  file,
  issue,
}: {
  c: Catalog
  stock: AccountStock
  file: Inventory
  issue?: string
  demo: boolean
}) {
  const [open, setOpen] = useState(false)
  const n = new Set(stock.heroes.filter((x) => x.possible).map((t) => t.unit)).size
  const title = file.hoyo
    ? 'HoYoLAB'
    : file.configuredCones
      ? 'Fribbels'
      : file.origin === 'enka'
        ? 'Enka.Network'
        : 'HSR Scanner'
  const locked = file.items.filter((t) => t.locked).length + file.cones.filter((t) => t.locked).length
  return (
    <section className="account-stock" data-testid="account-stock">
      <div className="inline spread wrap">
        <span className="micro">
          {demo ? 'Учебный аккаунт' : 'Снимок'} · {title}
        </span>
        <button className="link" onClick={() => setOpen(true)}>
          <Backpack size={16} />
          Инвентарь аккаунта
        </button>
      </div>
      <div className="stock-meters">
        <div>
          <b>
            {n} <span>/ {file.characters.length}</span>
          </b>
          <small>Доступно героев</small>
        </div>
        <div>
          <b>{fmt(file.cones.length)}</b>
          <small>Конусы · свободно {file.cones.filter((t) => !t.owner && !t.ambiguous).length}</small>
        </div>
        <div>
          <b>{fmt(file.items.length)}</b>
          <small>Реликвии · свободно {file.items.filter((t) => !t.owner).length}</small>
        </div>
      </div>
      {issue && <Notice>{issue}</Notice>}
      <details>
        <summary>
          Что учтено · под замком {locked} · пропущено реликвий {fmt(file.skipped)}
        </summary>
        <p>
          Учтены поддерживаемые герои после последнего возвышения, реликвии 5★ и распознанные конусы. Формы
          Первопроходца и Март 7 занимают по одному месту. В выгрузке может быть несколько форм.
        </p>
        {file.warnings.map((w, i) => (
          <p key={i}>{w}</p>
        ))}
        {file.hoyo?.cards
          .filter((t) => !t.ready)
          .map((t, i) => (
            <p key={'h' + i}>
              {hero(c, t.id)?.name ?? t.id} · {t.issues.join(', ')}
            </p>
          ))}
      </details>
      {open && <AccountInventory file={file} c={c} close={() => setOpen(false)} />}
    </section>
  )
}

export function Assignments({ c, stock, options, change }: Config) {
  const [query, filter] = useState('')
  const [limit, show] = useState(12)
  const { assign } = options
  const active = Object.entries(assign)
  const rows = stock.heroes.filter((t) => matchesHero(c, t.char.id, query))
  const full = (node: number) => active.filter(([, v]) => v === node).length >= 4
  function set(id: string, value: 1 | 2 | 'skip') {
    const updated = { ...assign }
    if (updated[id] === value) delete updated[id]
    else updated[id] = value
    change({ ...options, assign: updated })
  }
  return (
    <section className="account-select stack">
      <div className="inline wrap spread">
        <h3>Кого взять в бой</h3>
        <button className="link" disabled={!active.length} onClick={() => change({ ...options, assign: {} })}>
          Сбросить выбор
        </button>
      </div>
      <small>
        По умолчанию участвуют все доступные герои. Закрепите нужных за узлом или исключите вместе с
        экипировкой. Нажмите ещё раз для отмены.
      </small>
      <label className="search">
        <Search size={17} />
        <input
          type="search"
          value={query}
          onChange={(e) => {
            filter(e.target.value)
            show(12)
          }}
          aria-label="Поиск по героям аккаунта"
          placeholder="Имя, стихия или Путь"
        />
      </label>
      {!!active.length && (
        <div className="inline wrap account-pins">
          {active.map(([id, node]) => (
            <button className="link" key={id} onClick={() => set(id, node)}>
              {hero(c, id).name} · {node === 'skip' ? 'исключён' : 'узел ' + node} ×
            </button>
          ))}
        </div>
      )}
      <div className="account-roster">
        {rows.slice(0, limit).map(({ char, member: m, possible, missing, role }) => {
          const id = char.id
          const pin = assign[id]
          const reserved = active.find(
            ([otherId, chosen]) => chosen !== 'skip' && otherId !== id && identity(id) === identity(otherId),
          )
          return (
            <div className="account-unit" key={id} data-state={pin ?? (!possible ? 'missing' : 'free')}>
              <div className="account-hero">
                <Avatar id={id} size={50} />
                <div>
                  <b>
                    <Element id={char.element} size={13} /> {char.name}
                  </b>
                  <small>
                    Ур. {m.level ?? 80} · {rankText(m)} · {roles[role]}
                  </small>
                </div>
                {m.lightcone && <ConeArt id={m.lightcone.id} size={36} />}
              </div>
              <small>
                {reserved
                  ? 'Занят другой Путь'
                  : missing.length
                    ? (possible ? 'Нужно подобрать · ' : 'Не хватает · ') +
                      missing.map((k) => slots[k]).join(', ')
                    : '6 из 6 реликвий'}
                {!m.lightcone && ' · без конуса'}
              </small>
              <div className="assign-buttons">
                {([1, 2] as const).map((n) => (
                  <button
                    key={n}
                    aria-pressed={pin === n}
                    aria-label={char.name + ' · узел ' + n}
                    disabled={pin !== n && (!possible || !!reserved || full(n))}
                    onClick={() => set(id, n)}
                  >
                    Узел {n}
                  </button>
                ))}
                <button
                  aria-label={char.name + ' · исключить'}
                  title="Исключить из поиска"
                  aria-pressed={pin === 'skip'}
                  onClick={() => set(id, 'skip')}
                >
                  <UserRoundX size={16} aria-hidden="true" />
                </button>
              </div>
            </div>
          )
        })}
      </div>
      {!rows.length && <p>Нет героев по этому запросу.</p>}
      {rows.length > limit && (
        <button className="ghost" onClick={() => show(limit + 24)}>
          Показать ещё · осталось {rows.length - limit}
        </button>
      )}
    </section>
  )
}
