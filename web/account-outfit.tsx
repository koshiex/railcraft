import { useMemo, useState } from 'react'
import { ArrowRight, LockKeyhole } from 'lucide-react'
import { mainValue } from '../shared/affixes.js'
import { coneLevel } from '../shared/progression.js'
import { rankText } from '../shared/affinitive.js'
import {
  type Catalog,
  type Inventory,
  type Member,
  type Piece,
  fmt,
  hero,
  slots,
  stats,
  statValue,
  setName,
} from './domain'
import { Avatar, Modal, Segments } from './ui'
import { ConeArt, RelicArt } from './collection-art'
import { accountMoves, piecesOf } from './account-inventory'
import type { RankedPair } from './floor'
import { orderText } from './labels'
import type { AccountResult } from './account-search'

type Cone = Inventory['cones'][number]
type Item = Piece | Cone
const ownerName = (c: Catalog, id: string | null) => (id ? (hero(c, id)?.name ?? 'Герой ' + id) : 'Со склада')
function describe(c: Catalog, item: Item) {
  if ('slot' in item)
    return [
      slots[item.slot] + ' +' + item.level + ' · ' + setName(c, item.setId),
      stats[item.main] + ' ' + statValue(item.main, mainValue(item.main, item.level)),
    ]
  return [
    c.lightcones.find((l) => l.id === item.id)?.name ?? item.id,
    'S' + item.superimposition + ' · ур. ' + coneLevel(item),
  ]
}
function EquipmentRow({ c, item, to }: { c: Catalog; item: Item; to?: string }) {
  const [label, main] = describe(c, item)
  const origin = 'ambiguous' in item && item.ambiguous ? 'Владелец неизвестен' : ownerName(c, item.owner)
  return (
    <div className="stock-row">
      {'slot' in item ? (
        <RelicArt id={item.setId} slot={item.slot} size={46} />
      ) : (
        <ConeArt id={item.id} size={46} />
      )}
      <div>
        <b>{label}</b>
        <small>{main}</small>
        {'slot' in item && (
          <small>
            {Object.entries(item.subStats)
              .map(([k, v]) => stats[k] + ' ' + statValue(k, v))
              .join(' · ')}
          </small>
        )}
        <small className="stock-item-id">{'slot' in item ? item.id : item.copyId}</small>
      </div>
      <div className="stock-origin">
        <span>{origin}</span>
        {to && (
          <b>
            <ArrowRight size={14} aria-hidden="true" /> {ownerName(c, to)}
          </b>
        )}
        {item.locked && (
          <small>
            <LockKeyhole size={13} /> Заблокировано
          </small>
        )}
      </div>
    </div>
  )
}

export function AccountInventory({ c, file, close }: { c: Catalog; file: Inventory; close: () => void }) {
  const [mode, choose] = useState<'all' | 'free' | 'worn' | 'locked'>('all')
  const [type, show] = useState<'both' | 'cones' | 'relics'>('both')
  const [query, filter] = useState('')
  const [count, display] = useState(32)
  const items = useMemo(() => {
    const source: Item[] =
      type === 'relics' ? file.items : type === 'cones' ? file.cones : [...file.cones, ...file.items]
    const search = query.toLowerCase().replaceAll('ё', 'е').trim()
    return source.filter((t) => {
      if (mode === 'free' && (t.owner || ('ambiguous' in t && t.ambiguous))) return false
      if (mode === 'worn' && !t.owner) return false
      if (mode === 'locked' && !t.locked) return false
      return (
        !search ||
        [...describe(c, t), ownerName(c, t.owner), t.id, 'copyId' in t ? t.copyId : '']
          .join(' ')
          .toLowerCase()
          .replaceAll('ё', 'е')
          .includes(search)
      )
    })
  }, [file, c, type, mode, query])
  return (
    <Modal title="Инвентарь аккаунта" close={close} wide>
      <div className="modal-content stack stock-dialog">
        <input
          type="search"
          aria-label="Поиск по инвентарю"
          placeholder="Предмет, свойство или владелец"
          value={query}
          onChange={(e) => {
            filter(e.target.value)
            display(32)
          }}
        />
        <Segments
          value={mode}
          choices={{ all: 'Всё', free: 'Свободно', worn: 'Надето', locked: 'Под замком' }}
          onChange={(v) => {
            choose(v)
            display(32)
          }}
        />
        <Segments
          value={type}
          choices={{ both: 'Все типы', cones: 'Конусы', relics: 'Реликвии' }}
          onChange={(v) => {
            show(v)
            display(32)
          }}
        />
        <small role="status">
          Найдено · {fmt(items.length)}. Блокировки и владельцы показаны по выгрузке.
        </small>
        <div>
          {items.slice(0, count).map((item, i) => (
            <EquipmentRow c={c} item={item} key={i} />
          ))}
        </div>
        {items.length > count && (
          <button className="ghost" onClick={() => display(count + 32)}>
            Показать ещё
          </button>
        )}
      </div>
    </Modal>
  )
}

function Build({ c, m }: { c: Catalog; m: Member }) {
  const char = hero(c, m.charId)
  return (
    <details className="account-member" id={'outfit-' + m.charId}>
      <summary>
        <Avatar id={m.charId} size={43} />
        <span>
          <b>{char.name}</b>
          <small>
            Ур. {m.level ?? 80} · {rankText(m)} · {m.lightcone ? describe(c, m.coneSource!)[0] : 'Без конуса'}
          </small>
        </span>
        <span className="account-icons">
          {m.lightcone && <ConeArt id={m.lightcone.id} size={34} />}
          {piecesOf(m).map((t) => (
            <RelicArt key={t.slot} slot={t.slot} id={t.setId} size={30} />
          ))}
        </span>
      </summary>
      <div>
        <small>
          Уровни следов · {Object.values(m.skillLevels).join(' / ')} · малых{' '}
          {10 - (m.inactiveTraces?.length ?? 0)}/10
        </small>
        {m.coneSource && <EquipmentRow c={c} item={m.coneSource} />}
        {piecesOf(m).map((t) => (
          <EquipmentRow c={c} key={t.id} item={t} />
        ))}
      </div>
    </details>
  )
}

export function AccountLineups({ row, c }: { row: RankedPair; c: Catalog }) {
  function show(id: string) {
    const panel = document.getElementById('outfit-' + id)
    if (!(panel instanceof HTMLDetailsElement)) return
    panel.open = true
    panel.querySelector('summary')?.focus({ preventScroll: true })
    panel.scrollIntoView({ block: 'start' })
  }
  return (
    <div className="account-lineups" role="group" aria-label="Составы и экипировка">
      {[row.left, row.right].map((node) => (
        <div key={node.half}>
          <b>Узел {node.half}</b>
          {node.profile.team.map(({ charId }) => {
            const name = hero(c, charId).name
            const label = name + ' · экипировка'
            return (
              <button
                key={charId}
                aria-controls={'outfit-' + charId}
                aria-label={label}
                title={label}
                onClick={() => show(charId)}
              >
                <Avatar id={charId} size={44} />
                <span>{name}</span>
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

export type AccountCoverage = Omit<AccountResult, 'rows'>
export function AccountRecommendation({
  c,
  row,
  coverage,
}: {
  c: Catalog
  row: RankedPair
  coverage: AccountCoverage
}) {
  const { space, compositions, jobs } = coverage
  const changes = accountMoves([...row.left.profile.team, ...row.right.profile.team])
  return (
    <section className="account-recommendation">
      <div className="account-coverage" data-testid="account-coverage">
        <div>
          <b>{compositions === space ? 'Проверены все составы' : 'Частичный поиск'}</b>
          <small>
            Пар составов · {fmt(compositions)} из {fmt(space)} до проверки общих вещей. Отдельных боёв ·{' '}
            {fmt(jobs)}.
          </small>
        </div>
        <small>
          {coverage.placements
            ? 'У лидеров проверили по ' +
              orderText(coverage.orders) +
              ' на узел. Дополнительных сочетаний · ' +
              fmt(coverage.placements) +
              '. '
            : 'По одному порядку героев в каждом отряде. '}
          Сравниваются только проверенные варианты экипировки и ротации.
        </small>
      </div>
      <div className="account-loadouts">
        {[row.left, row.right].map((j) => (
          <section key={j.half}>
            <h3>Узел {j.half} · экипировка</h3>
            {j.profile.team.map((m) => (
              <Build key={m.charId} m={m} c={c} />
            ))}
          </section>
        ))}
      </div>
      <details
        className="account-moves"
        data-testid="account-moves"
        open={changes.length > 0}
        key={row.left.index + '-' + row.right.index}
      >
        <summary>{changes.length ? 'Перестановки · ' + changes.length : 'Перестановки не нужны'}</summary>
        <small>Исходные владельцы взяты из выгрузки. Изменения в игре выполняются вручную.</small>
        {changes.map(({ piece, cone, to }, i) => (
          <EquipmentRow key={i} item={piece ?? cone!} c={c} to={to} />
        ))}
      </details>
    </section>
  )
}
