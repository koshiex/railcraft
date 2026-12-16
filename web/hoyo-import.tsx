import {
  ChevronDown,
  Download,
  ExternalLink,
  FolderSync,
  Link2,
  Search,
  ShieldCheck,
  Unplug,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { caps, coneLevel } from '../shared/progression.js'
import { adjustHoYoLab, rosterChanges } from '../shared/hoyolab.js'
import { chronicleURL } from '../shared/hoyolab/protocol.js'
import { hero, elements, paths, writeFile, type Inventory, type Catalog } from './domain'
import type { Invitation } from './hoyo-connection'
import { Avatar } from './ui'
import './hoyo.css'

type SourceProps = {
  open: boolean
  toggle: () => void
  connect: () => void
  cancel: () => void
  invitation?: Invitation
  problem?: string
}

export function HoyoSource({ open, toggle, connect, cancel, invitation, problem }: SourceProps) {
  return (
    <section className="hoyo-source">
      <button
        type="button"
        className="hoyo-toggle"
        onClick={toggle}
        aria-expanded={open}
        aria-controls="hoyo-steps"
      >
        <span className="hoyo-icon">
          <FolderSync size={20} />
        </span>
        <span>
          <b>HoYoLAB</b>
          <small>Герои и надетые предметы</small>
        </span>
        <ChevronDown aria-hidden />
      </button>
      <div hidden={!open} id="hoyo-steps">
        <p>Перенесите героев из своей Боевой хроники, в том числе тех, кого нет в витрине.</p>
        <ol>
          <li>
            <a href="/railcraft-hoyolab.zip" download="railcraft-hoyolab.zip">
              <Download />
              Скачать расширение
            </a>
            <details>
              <summary>Как установить в Chrome</summary>
              <p>
                Распакуйте ZIP. На странице <code>chrome://extensions</code> включите режим разработчика и
                нажмите «Загрузить распакованное расширение». Выберите папку с <code>manifest.json</code>.
                Обновите вкладку Railcraft.
              </p>
            </details>
          </li>
          <li>
            <a href={chronicleURL} target="_blank" rel="noreferrer">
              <ExternalLink />
              Открыть HoYoLAB
            </a>
            <p>
              Войдите на сайте HoYoLAB и выберите сервер. Откройте инструменты разработчика клавишей{' '}
              <kbd>F12</kbd> или <kbd>⌥⌘I</kbd> на Mac.
            </p>
            <p>
              На панели <b>Railcraft</b> нажмите «Загрузить персонажей». Если панели нет в ряду вкладок,
              откройте меню <b>»</b>.
            </p>
          </li>
          <li>
            Вернитесь сюда и подключите вкладку.
            {invitation ? (
              <div className="hoyo-wait" role="status">
                <small>{invitation.ready ? 'Панель подключена' : 'Ожидание панели · до 3 мин'}</small>
                <strong>{invitation.code}</strong>
                <p>
                  В панели HoYoLAB сверьте номер и адрес <b>{location.origin}</b>. Нажмите «Передать в
                  Railcraft».
                </p>
                <button className="ghost" onClick={cancel}>
                  <Unplug />
                  Отменить подключение
                </button>
              </div>
            ) : (
              <button className="primary" onClick={connect}>
                <Link2 />
                Подключить вкладку
              </button>
            )}
            {problem && (
              <p role="alert" className="hoyo-attention">
                {problem}
              </p>
            )}
          </li>
        </ol>
        <p className="hoyo-privacy">
          <ShieldCheck />
          <span>
            Вход остаётся у HoYoLAB. Панель читает только список персонажей при обновлении хроники по кнопке.
            Никаких паролей или cookies вводить в Railcraft не нужно.
          </span>
        </p>
        <small>
          В другом браузере или на телефоне выберите ниже файл JSON, скачанный из панели. Свободные вещи
          доступны через полный экспорт Scanner или Fribbels.
        </small>
      </div>
    </section>
  )
}
export function matchesHero(c: Catalog, id: string, query: string) {
  const h = hero(c, id)
  const normalize = (key: string) => key.trim().toLowerCase().replaceAll('ё', 'е')
  const q = normalize(query)
  return (
    !q ||
    [h?.name, h?.nameEn, id, h && elements[h.element], h && paths[h.path]].some(
      (key) => key && normalize(key).includes(q),
    )
  )
}
export function HeroSearch({
  label,
  query,
  filter,
}: {
  label: string
  query: string
  filter: (query: string) => void
}) {
  return (
    <label className="hoyo-search">
      <Search />
      <input
        type="search"
        aria-label={label}
        placeholder="Имя на русском, английском или ID"
        value={query}
        onChange={(e) => filter(e.currentTarget.value)}
      />
    </label>
  )
}
type HoyoPreviewProps = {
  inventory: Inventory
  c: Catalog
  previous?: Inventory
  focusOnLoad?: boolean
  onChange: (v: Inventory) => void
}
export function HoyoPreview({ inventory, c, previous, onChange, focusOnLoad = true }: HoyoPreviewProps) {
  const h = inventory.hoyo
  const old = previous?.hoyo?.snapshot
  const latest = h?.snapshot
  const changed = useMemo(
    () => (old && latest && old !== latest ? rosterChanges(old, latest) : null),
    [old, latest],
  )
  const [all, showAll] = useState(false)
  const [query, filter] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)
  const focusPreview = useRef(focusOnLoad && inventory.hoyo?.snapshot !== previous?.hoyo?.snapshot)
  useEffect(() => {
    if (!focusPreview.current) return
    heading.current?.focus({ preventScroll: true })
    heading.current?.scrollIntoView({ block: 'start' })
  }, [])
  if (!h) return null
  const { cards, snapshot } = h
  const ready = cards.filter((card) => card.ready).length
  const indexed = cards.map((m, index) => ({ ...m, index }))
  const flagged = indexed.filter(
    (card) =>
      card.issues.length > 0 || card.confirmHero || card.coneCaps || card.confirmRanks || card.confirmEx,
  )
  const display = (all || !flagged.length || query.trim() ? indexed : flagged).filter((m) =>
    matchesHero(c, m.id, query),
  )
  const correct = (i: number, k: 'hero' | 'ranks' | 'cone' | 'ex', v: number | null) =>
    onChange(adjustHoYoLab(inventory, c, i, k, v))
  return (
    <section className="hoyo-result">
      <div className="hoyo-heading">
        <h3 ref={heading} tabIndex={-1}>
          Герои из HoYoLAB
        </h3>
        <p role="status">
          Готовы к расчёту · {ready} из {cards.length}
        </p>
      </div>
      <div className="hoyo-metrics">
        <div>
          <small>Реликвии</small>
          <b>{inventory.items.length}</b>
        </div>
        <div>
          <small>Конусы</small>
          <b>{inventory.cones.length}</b>
        </div>
        <div>
          <small>Пропущено реликвий</small>
          <b>{inventory.skipped}</b>
        </div>
      </div>
      {changed && (
        <p className="hoyo-delta">
          С прошлой загрузки · новых {changed.added}, изменилось {changed.updated}, отсутствует {changed.gone}
          .
        </p>
      )}
      <small>
        Хроника передаёт только надетые вещи без отметок о блокировке.{' '}
        {previous ? 'Применение заменит прошлый инвентарь. ' : ''}Список хранится во вкладке до перезагрузки.
      </small>
      {!ready && (
        <p className="hoyo-attention">
          Для боя нужны шесть реликвий 5★ с характеристиками, следы и последнее возвышение. Откройте
          «Проверить карточки», чтобы уточнить данные.
        </p>
      )}
      <details className="hoyo-review">
        <summary>Проверить карточки{flagged.length ? ' · ' + flagged.length : ''}</summary>
        {cards.length > 5 && <HeroSearch label="Поиск по карточкам" query={query} filter={filter} />}
        {!query.trim() && !!flagged.length && flagged.length < cards.length && (
          <label className="check">
            <input type="checkbox" checked={all} onChange={(e) => showAll(e.target.checked)} />
            Показать всех
          </label>
        )}
        {!display.length && <small>Карточек с этим именем или ID нет.</small>}
        <ul tabIndex={0} aria-label="Карточки HoYoLAB">
          {display.map((m) => {
            const i = m.index
            const ch = hero(c, m.id)
            const row = snapshot.avatar_list[i]
            const edits = row.adjustments
            const cone = inventory.cones.find((x) => x.owner === m.id)
            const coneName = c.lightcones.find((x) => x.id === String(row.equip?.id))?.name
            const unit = inventory.characters.find((x) => x.charId === m.id)
            return (
              <li key={m.id + '_' + i}>
                {ch && <Avatar id={ch.id} size={32} />}
                <div>
                  <b>
                    {ch?.name ?? 'Неизвестный герой'} · {m.level ?? '—'} ур. · E{m.rank ?? '?'}
                  </b>
                  <small>
                    Реликвии {m.pieces}/6 · {m.ready ? 'Можно выбрать' : 'Нет сборки'}
                  </small>
                  {row.equip ? (
                    <small>
                      {coneName ?? 'Конус'} · {cone ? coneLevel(cone) : (row.equip.level ?? '—') + ' ур.'} · S
                      {row.equip.rank ?? '?'}
                    </small>
                  ) : (
                    <small>Без конуса</small>
                  )}
                  {unit && <small>Базовые уровни · {Object.values(unit.skillLevels).join(' / ')}</small>}
                  {m.issues.map((line) => (
                    <small key={line}>{line}</small>
                  ))}
                  {m.confirmHero && (
                    <label className="check">
                      <input
                        type="checkbox"
                        aria-label={'Последнее возвышение · ' + ch.name}
                        checked={edits?.hero === 6}
                        onChange={(e) => correct(i, 'hero', e.target.checked ? 6 : null)}
                      />
                      Герой прошёл возвышение до 70/80
                    </label>
                  )}
                  {m.coneCaps && (
                    <label className="field">
                      Возвышение конуса
                      <select
                        aria-label={'Возвышение конуса · ' + ch.name}
                        value={edits?.cone ?? ''}
                        onChange={(e) =>
                          correct(i, 'cone', e.target.value === '' ? null : Number(e.target.value))
                        }
                      >
                        <option value="">Уточнить</option>
                        {m.coneCaps.map((tier) => (
                          <option key={tier} value={tier}>
                            {row.equip?.level}/{caps[tier]}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {m.confirmRanks && (
                    <label className="check">
                      <input
                        type="checkbox"
                        aria-label={'Уровни уже включают эйдолоны · ' + ch.name}
                        checked={edits?.ranks === 1}
                        onChange={(e) => correct(i, 'ranks', e.target.checked ? 1 : null)}
                      />
                      Уровни уже включают бонусы эйдолонов
                    </label>
                  )}
                  {m.confirmEx && (
                    <label className="field">
                      Судьбоносный Эйдолон
                      <select
                        aria-label={'Судьбоносный Эйдолон · ' + ch.name}
                        value={edits?.ex ?? ''}
                        onChange={(e) =>
                          correct(i, 'ex', e.target.value === '' ? null : Number(e.target.value))
                        }
                      >
                        <option value="">Неизвестно · EX?</option>
                        <option value="0">Не открыт</option>
                        <option value="1">Открыт · EX1</option>
                      </select>
                    </label>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      </details>
      <button className="ghost" onClick={() => writeFile('railcraft-hoyolab', snapshot)}>
        <Download />
        Скачать копию JSON
      </button>
    </section>
  )
}
