import { downloadComparison } from './portable'
import { hasNovaflare } from '../shared/progression.js'
import { affinity, rankText } from '../shared/affinitive.js'
import { useEffect, useRef, useState } from 'react'
import { ArrowUpRight, Bookmark, Download, Trash2, Upload } from 'lucide-react'
import { identity, validateProfile } from '../shared/schema.js'
import { equipped, parseInventory, projectSpeed } from '../shared/inventory.js'
import { parseShowcase } from '../shared/showcase.js'
import { isHoYoLab } from '../shared/hoyolab/snapshot.js'
import { parseHoYoLab } from '../shared/hoyolab.js'
import { openPanelConnection, type Invitation } from './hoyo-connection'
import { ImportReview } from './import-review'
import { tryPiece } from './import-outfit'
import { HoyoPreview, HoyoSource, HeroSearch, matchesHero } from './hoyo-import'
import {
  type Catalog,
  type Profile,
  type Stored,
  type Inventory,
  type Report,
  request,
  errorText,
  writeFile,
  fmt,
  percent,
  diff,
  hero,
  fromInventory,
  refreshedTeam,
  lethalText,
  lcName,
} from './domain'
import { Avatar, Check, Modal, Notice, Numeric } from './ui'
import { CompareDetails, Milestone } from './compare-details'
import { type Summary, summarize } from './comparison'
import { Reproduce, RotationPreview, type Benchmark } from './reproduce'
import { timeLabel } from './objective'
import { rankingScore } from '../shared/objective.js'
import { Paired } from './paired'
import { openRating, chosenProfile, type SavedRating } from './rating'

export function Save({
  p,
  c,
  save,
  close,
}: {
  p: Profile
  c: Catalog
  save: (name: string) => void
  close: () => void
}) {
  const [name, setName] = useState(hero(c, p.team[0].charId).name + ' · ' + p.enemy.name)
  return (
    <Modal title="Сохранить сборку" close={close}>
      <form
        className="modal-content stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (name.trim()) save(name.trim())
        }}
      >
        <label className="field">
          Название сборки
          <input maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <p>
          Сохранятся команда, экипировка и условия боя в этом браузере. Для переноса на другое устройство
          экспортируйте профиль.
        </p>
        <button type="submit" disabled={!name.trim()} className="primary">
          <Bookmark />
          Сохранить
        </button>
      </form>
    </Modal>
  )
}
const fribbelsNotes: Record<string, string> = {
  unsupportedCharacter: 'Персонаж вне каталога 4.7',
  duplicateHero: 'Несколько версий одного героя',
  invalidForm: 'Нет корректной формы или эйдолонов',
  oldFormUsesCurrentKit: 'Старые версии с текущими навыками',
  unsupportedEx: 'Неизвестные Судьбоносные Эйдолоны не учтены',
  heroSetTo80: 'Уровень персонажа принят за 80',
  coneSetTo80: 'Уровень конуса принят за 80',
  invalidTrace: 'Неизвестный след',
  obsoleteTrace: 'Устаревший след Вельта',
  invalidCone: 'Конус с неизвестным номером или рангом',
  itemRelabelled: 'Назначен локальный номер реликвии',
  mainRecomputed: 'Основная характеристика восстановлена по уровню',
  initialRollsDisagree: 'Число усилений восстановлено по значениям',
  ignoredPreview: 'Изменения из предпросмотра пропущены',
}
function ImportNotes({ inventory }: { inventory: Inventory }) {
  const dropped = Object.entries(inventory.dropped ?? {}),
    info = Object.entries(inventory.audit ?? {})
  if (!info.length && !dropped.length) return null
  return (
    <details className="import-notes">
      <summary>Причины пропуска и допущения</summary>
      {dropped.map(([name, n]) => (
        <p key={name}>
          {name} · {n}
        </p>
      ))}
      {info.map(([name, n]) => (
        <p key={name}>
          {fribbelsNotes[name]} · {n}
        </p>
      ))}
    </details>
  )
}
export function Importer({
  p,
  c,
  load,
  scan,
  chooseFloor,
  close,
  current,
  forget,
  floor = false,
  page = false,
  saveCurrent,
}: {
  page?: boolean
  saveCurrent?: () => void
  floor?: boolean
  p: Profile
  current?: Inventory
  forget: () => void
  c: Catalog
  load: (p: Profile) => void
  scan: (inv: Inventory) => void
  chooseFloor: (inv: Inventory) => void
  close: () => void
}) {
  const [err, setErr] = useState('')
  const [uid, setUid] = useState('')
  const [busy, setBusy] = useState(false)
  const [cacheTime, setCacheTime] = useState(0)
  const [expanded, expand] = useState(false)
  const [link, invite] = useState<Invitation>()
  const [connectionError, showProblem] = useState('')
  const [query, filter] = useState('')
  const active = useRef<AbortController | null>(null)
  const [inventory, setInventory] = useState<Inventory | undefined>(current)
  const [choosing, showSources] = useState(false)
  const [source, setSource] = useState('Загруженный список')
  const [filename, setFilename] = useState('')
  const [fitting, assign] = useState<Record<string, string>>({})
  const [rating, setRating] = useState<SavedRating>()
  const [row, setRow] = useState(0)
  const [picked, select] = useState<string[]>([])
  const inputSequence = useRef(0)
  useEffect(
    () => () => {
      inputSequence.current++
      active.current?.abort()
    },
    [],
  )
  const valid = /^[1-9][0-9]{8}$/.test(uid)
  function cancelInput() {
    active.current?.abort()
    showProblem('')
    active.current = null
    setBusy(false)
    invite(undefined)
    return ++inputSequence.current
  }
  function beginInput() {
    const seq = cancelInput()
    setErr('')
    setCacheTime(0)
    setRating(undefined)
    setRow(0)
    if (!page) clearPreview()
    return seq
  }
  function clearPreview() {
    setInventory(undefined)
    filter('')
    select([])
    assign({})
  }
  function preview(inv: Inventory, label: string, file = '') {
    setInventory(inv)
    setSource(label)
    setFilename(file)
    showSources(false)
    expand(false)
    setUid('')
    setErr('')
    setRating(undefined)
    setCacheTime(0)
    filter('')
    select([])
    assign({})
  }
  function previewHoyo(value: unknown, file = '') {
    preview(parseHoYoLab(value, c), 'HoYoLAB', file)
  }
  function exitDialog() {
    if (!page) close()
  }
  function connect() {
    const seq = cancelInput()
    setErr('')
    const controller = new AbortController()
    active.current = controller
    openPanelConnection(controller.signal, {
      progress: invite,
      accept(snapshot) {
        if (controller.signal.aborted || seq !== inputSequence.current) throw new Error('Загрузка отменена')
        previewHoyo(snapshot)
        active.current = null
        invite(undefined)
      },
      error(text) {
        if (controller.signal.aborted || seq !== inputSequence.current) return
        showProblem(text)
        invite(undefined)
        active.current = null
      },
    })
  }
  async function lookup() {
    if (!valid || busy) return
    const seq = beginInput()
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    try {
      const { inventory: inv, ttl } = await request<{ inventory: Inventory; ttl: number }>(
        'showcase',
        { uid },
        controller.signal,
      )
      if (seq !== inputSequence.current || controller.signal.aborted) return
      if (!inv.items.length)
        throw new Error(
          'В витрине нет реликвий 5★ на героях с последним возвышением. Проверьте открытых персонажей.',
        )
      preview(inv, 'Enka.Network')
      setCacheTime(ttl)
    } catch (e) {
      if (!controller.signal.aborted) setErr(errorText(e))
    } finally {
      if (seq === inputSequence.current) {
        active.current = null
        setBusy(false)
      }
    }
  }
  const candidates =
    inventory?.characters.filter((m) => equipped(inventory.items, m.charId).length === 6) ?? []
  const visible = candidates.filter((m) => matchesHero(c, m.charId, query))
  const updatedKits = inventory?.characters
    .filter((m) => hasNovaflare(m.charId))
    .map((m) => hero(c, m.charId).name)
  const speedSpread = new Map<string, number>()
  if (inventory?.speedBounds)
    for (const row of inventory.speedBounds.rows) {
      const id = inventory.items[row.index].owner
      if (id) speedSpread.set(id, (speedSpread.get(id) ?? 0) + row.high.spd - row.low.spd)
    }
  const updated = inventory && !floor ? refreshedTeam(inventory, c, p) : undefined
  function makeTeam(reuse = false) {
    if (!inventory) return
    try {
      const team =
        reuse && updated
          ? updated
          : picked.map((id) =>
              tryPiece(fromInventory(inventory, c, hero(c, id).member), inventory, fitting[id]),
            )
      const profile = validateProfile({ ...p, team }, c)
      scan(inventory)
      load(profile)
      exitDialog()
    } catch (e) {
      setErr(errorText(e))
    }
  }
  async function read(file: File) {
    const seq = beginInput()
    setUid('')
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('Размер файла превышает 20 МиБ.')
      const text = await file.text()
      if (seq !== inputSequence.current) return
      const contents = JSON.parse(text.replace(/^\uFEFF/, ''))
      if (isHoYoLab(contents)) {
        previewHoyo(contents, file.name)
        return
      }
      const showcase =
        Array.isArray(contents?.detailInfo?.avatarDetailList) || Array.isArray(contents?.avatarDetailList)
      if (showcase || Array.isArray(contents?.relics)) {
        const inv = showcase ? parseShowcase(contents, c) : parseInventory(contents, c)
        if (!inv.items.length)
          throw new Error('Нет подходящих реликвий 5★. Проверьте формат, язык и уровень.')
        preview(inv, showcase ? 'Enka.Network' : inv.configuredCones ? 'Fribbels' : 'HSR Scanner', file.name)
        return
      }
      if (contents?.profile && contents?.mode && Array.isArray(contents?.rows)) {
        setRating(openRating(contents, c))
        return
      }
      load(validateProfile(contents?.profile ?? contents, c))
      exitDialog()
    } catch (e) {
      if (seq === inputSequence.current)
        setErr(e instanceof SyntaxError ? 'Файл не содержит корректный JSON.' : errorText(e))
    }
  }

  const sources = (
    <>
      <div className={'stack import-sources' + (inventory?.hoyo && !expanded ? ' compact' : '')}>
        <HoyoSource
          open={expanded}
          toggle={() => {
            if (link || connectionError) cancelInput()
            expand(!expanded)
          }}
          connect={connect}
          cancel={cancelInput}
          invitation={link}
          problem={connectionError}
        />
        <label className="file">
          <Upload />
          Выбрать файл JSON
          <input
            aria-label="Файл JSON"
            type="file"
            accept=".json,application/json"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void read(f)
              e.target.value = ''
            }}
          />
        </label>
      </div>
      {!inventory?.hoyo && (
        <small>
          Подходят файлы Railcraft, HoYoLAB, Enka.Network,{' '}
          <a href="https://fribbels.github.io/hsr-optimizer/" target="_blank" rel="noreferrer">
            Fribbels
          </a>{' '}
          и{' '}
          <a href="https://github.com/kel-z/HSR-Scanner" target="_blank" rel="noreferrer">
            HSR Scanner
          </a>{' '}
          на английском. Для боя доступны герои 70–80-го уровня после последнего возвышения и реликвии 5★. На
          расчёт уходят только выбранные сборки без UID. Инвентарь остаётся в памяти вкладки до её обновления.
        </small>
      )}
      {rating && (
        <>
          <label className="field">
            Строка рейтинга
            <select
              aria-label="Строка рейтинга"
              value={row}
              onChange={(e) => {
                setRow(+e.target.value)
                setErr('')
              }}
            >
              {rating.rows.map((x, i) => (
                <option key={x.index} value={i}>
                  {i + 1} · {x.label} ·{' '}
                  {x.reachedAt !== undefined ? timeLabel(x.reachedAt, x.spentCycles) + ' · ' : ''}
                  {fmt(x.total, 1)} урона{x.dreamWipe != null ? ' · Весь отряд захвачен' : ''}
                  {x.firstLethal ? ' · Не хватило HP' : ''}
                </option>
              ))}
            </select>
          </label>
          <small>
            Показаны числа из файла{rating.model ? ' · ' + rating.model : ''}. Выбранную сборку проверим и
            заново рассчитаем текущей версией. Инвентарь в файл рейтинга не входит.
          </small>
          <button
            className="primary"
            onClick={() => {
              try {
                load(chosenProfile(rating, row, c))
                exitDialog()
              } catch (error) {
                setErr(errorText(error))
              }
            }}
          >
            Открыть и пересчитать
          </button>
        </>
      )}
      {c.importByUid ? (
        <details className="expand">
          <summary>Загрузить открытую витрину по UID</summary>
          <p>
            По кнопке «Загрузить» сервер отправит UID в{' '}
            <a href="https://enka.network/" target="_blank" rel="noreferrer">
              Enka.Network
            </a>
            . Логин и пароль не нужны. UID не попадёт в сборку или историю. Временный кэш сервера содержит
            обезличенный инвентарь.
          </p>
          <form
            className="lookup"
            onSubmit={(e) => {
              e.preventDefault()
              void lookup()
            }}
          >
            <label className="field">
              UID Honkai: Star Rail
              <input
                type="text"
                aria-label="UID Honkai: Star Rail"
                placeholder="9 цифр"
                autoComplete="off"
                inputMode="numeric"
                maxLength={9}
                value={uid}
                onChange={(e) => setUid(e.target.value.trim())}
                disabled={busy}
              />
            </label>
            {busy ? (
              <button type="button" className="ghost" onClick={cancelInput}>
                Отмена
              </button>
            ) : (
              <button type="submit" className="primary" disabled={!valid}>
                Загрузить
              </button>
            )}
          </form>
          {busy && <small role="status">Запрос витрины…</small>}
        </details>
      ) : (
        <small>Автономный режим · загрузка по UID отключена.</small>
      )}
    </>
  )
  const alerts = (
    <>
      {cacheTime > 0 && (
        <small role="status">
          Витрина загружена. На момент запроса до обновления кэша Enka оставалось {cacheTime} с.
        </small>
      )}
      {err && <Notice alert>{err}</Notice>}
    </>
  )
  const speed = inventory && inventory.speedBounds && (
    <div className="stack">
      <label className="field">
        Скорость на реликвиях
        <select
          value={inventory.speedBounds.model}
          onChange={(e) => setInventory(projectSpeed(inventory, e.target.value === 'high' ? 'high' : 'low'))}
        >
          <option value="low">Нижняя граница</option>
          <option value="high">Верхняя граница</option>
        </select>
      </label>
      <small>
        В новой команде выбор действует на все вещи из {inventory.hoyo ? 'HoYoLAB' : 'файла'}. При подборе для
        текущего отряда уже надетые предметы сохраняют своё значение. «Влияние скрытой скорости» проверит
        замену с разными значениями для каждой вещи.
      </small>
    </div>
  )
  const details = inventory && (
    <>
      {inventory.hoyo ? (
        <HoyoPreview
          focusOnLoad={!page}
          inventory={inventory}
          c={c}
          previous={current}
          onChange={(fixed) => {
            setInventory(fixed)
            const remaining = picked.filter((id) => fixed.hoyo?.cards.some((m) => m.id === id && m.ready))
            setErr(
              remaining.length === picked.length
                ? ''
                : 'Изменённая карточка больше не готова. Герой убран из нового отряда.',
            )
            select(remaining)
          }}
        />
      ) : (
        !page && (
          <b>
            {inventory.configuredCones ? 'Fribbels · ' : ''}Реликвий {fmt(inventory.items.length)} · Героев{' '}
            {inventory.characters.length} ·{' '}
            {inventory.configuredCones
              ? 'Настроено конусов ' + Object.keys(inventory.configuredCones).length
              : 'Конусов ' + inventory.cones.length}
          </b>
        )
      )}
      <div
        className="import-notes"
        tabIndex={updatedKits?.length || inventory.warnings.length ? 0 : undefined}
      >
        {!!updatedKits?.length && <p>Обновлённые способности Novaflare — {updatedKits.join(', ')}.</p>}
        {inventory.warnings.slice(0, 12).map((w, i) => (
          <p key={i}>{w}</p>
        ))}
      </div>
      {inventory.configuredCones && <ImportNotes inventory={inventory} />}
      {updated && (
        <details className="expand">
          <summary>Обновить текущий отряд из {inventory.hoyo ? 'HoYoLAB' : 'файла'}</summary>
          <p>
            Сохранятся порядок героев, ротации, цели усилений и условия боя. Заменим снаряжение, следы и
            эйдолоны у всех героев. Ручные значения характеристик сбросятся.
          </p>
          <div className="stack">
            {updated.map((m) => (
              <div key={m.charId}>
                <b>
                  {hero(c, m.charId).name} · {m.level ?? 80} ур. · {rankText(m)}
                </b>
                <small>
                  {lcName(c, m)}
                  {m.lightcone ? ' · S' + m.lightcone.superimposition : ''}
                </small>
              </div>
            ))}
            <button className="primary" onClick={() => makeTeam(true)}>
              Обновить отряд и рассчитать
            </button>
          </div>
        </details>
      )}
      {current && (page || (current.hoyo && inventory.hoyo)) && (
        <div className="hoyo-forget">
          <small>Удаление списка сохранит текущий отряд и историю.</small>
          <button
            className="link"
            onClick={() => {
              beginInput()
              clearPreview()
              forget()
            }}
          >
            Убрать список из вкладки
          </button>
        </div>
      )}
    </>
  )
  if (page) {
    function changeSource(show: boolean) {
      cancelInput()
      setErr('')
      setRating(undefined)
      setUid('')
      expand(false)
      showSources(show)
      window.scrollTo(0, 0)
    }
    if (inventory && !choosing) {
      return (
        <ImportReview
          p={p}
          c={c}
          inv={inventory}
          speedSpread={speedSpread}
          source={inventory.hoyo ? 'HoYoLAB' : inventory.configuredCones ? 'Fribbels' : source}
          filename={filename}
          picked={picked}
          select={select}
          fitting={fitting}
          assign={assign}
          speed={speed}
          change={() => changeSource(true)}
          close={close}
          save={saveCurrent}
          openGear={() => scan(inventory)}
          openFloor={() => chooseFloor(inventory)}
          assemble={() => makeTeam()}
        >
          {alerts}
          {current && inventory !== current && (
            <small>После применения этот список заменит предыдущий. Списки не объединяются.</small>
          )}
          {details}
        </ImportReview>
      )
    }
    return (
      <div className="import-page">
        <div className="import-title">
          <div>
            <div className="micro">Шаг 1 из 3 · источник</div>
            <h1>Загрузите героев</h1>
          </div>
          <div className="inline wrap">
            {inventory && (
              <button className="link" onClick={() => changeSource(false)}>
                Вернуться к проверке
              </button>
            )}
            <button className="link" onClick={close}>
              Отменить загрузку
            </button>
          </div>
        </div>
        <div className="import-layout">
          <div className="stack import-inputs">
            {sources}
            {alerts}
          </div>
          <aside className="import-guide">
            <h2>Что попадёт в список</h2>
            <dl>
              <div>
                <dt>HoYoLAB</dt>
                <dd>Персонажи и надетые вещи из вашей Боевой хроники.</dd>
              </div>
              <div>
                <dt>HSR Scanner</dt>
                <dd>Герои и инвентарь, в том числе свободные вещи.</dd>
              </div>
              <div>
                <dt>Fribbels</dt>
                <dd>Сборки оптимизатора. Уровни героя и конуса приняты за 80.</dd>
              </div>
              <div>
                <dt>Enka.Network</dt>
                <dd>Только открытые герои из витрины.</dd>
              </div>
              <div>
                <dt>Railcraft</dt>
                <dd>
                  Профиль или отчёт сразу заменит отряд и условия боя. В рейтинге сначала выберите строку.
                </dd>
              </div>
            </dl>
            <p>Инвентарь хранится в памяти этой вкладки. При применении новый список заменит предыдущий.</p>
          </aside>
        </div>
      </div>
    )
  }
  return (
    <Modal title="Импорт данных" close={close} wide={candidates.length > 0 || !!inventory?.hoyo}>
      <div className={'modal-content stack' + (inventory?.hoyo && !link ? ' hoyo-loaded' : '')}>
        {sources}
        {alerts}
        {inventory && !link && (
          <>
            {details}
            {speed}
            {!!candidates.length && (
              <>
                <h3>Герои с шестью реликвиями · {picked.length} / 4</h3>
                <small>
                  Выберите героев в порядке расстановки. Их снаряжение, эйдолоны и следы берутся из{' '}
                  {inventory.hoyo ? 'хроники' : 'файла'}.
                  {inventory.characters.some((m) => affinity(m.charId) && m.affinitive == null) &&
                    ' EX? означает, что статус Судьбоносного Эйдолона неизвестен. Он выключен до ручного изменения.'}
                  Условия боя сохраняются.
                </small>
                {(inventory.hoyo || candidates.length > 8) && (
                  <HeroSearch label="Найти героя в списке" query={query} filter={filter} />
                )}
                {!visible.length && <small>Совпадений нет. Измените запрос.</small>}
                <div className="roster imported">
                  {visible.map((m) => {
                    const index = picked.indexOf(m.charId)
                    const available =
                      index !== -1 ||
                      (picked.length < 4 && !picked.some((id) => identity(id) === identity(m.charId)))
                    const char = hero(c, m.charId)
                    const cone =
                      inventory.cones.find((l) => l.owner === m.charId) ??
                      inventory.configuredCones?.[m.charId]
                    return (
                      <div className="pick" key={m.charId}>
                        <Avatar id={char.id} />
                        <div>
                          <button
                            aria-label={'В отряд · ' + char.name}
                            aria-describedby={'import-stats-' + m.charId}
                            aria-pressed={index >= 0}
                            disabled={!available}
                            onClick={() =>
                              select(
                                index < 0 ? [...picked, m.charId] : picked.filter((id) => id !== m.charId),
                              )
                            }
                          >
                            {char.name}
                          </button>
                          <div id={'import-stats-' + m.charId}>
                            <small>
                              Ур. {m.level ?? 80} · {rankText(m)} · {Object.values(m.skillLevels).join(' / ')}
                            </small>
                            {speedSpread.has(char.id) && (
                              <small>Разброс скорости · {fmt(speedSpread.get(char.id)!, 1)}</small>
                            )}
                            {!cone && <small>Без конуса</small>}
                          </div>
                        </div>
                        {index >= 0 && <b>{index + 1}</b>}
                      </div>
                    )
                  })}
                </div>
              </>
            )}
            <div className="inline wrap spread import-actions">
              {inventory.hoyo && picked.length > 0 && (
                <div className="hoyo-slots" role="group" aria-label="Выбранные герои">
                  {picked.map((id, i) => {
                    const name = hero(c, id).name
                    return (
                      <button
                        key={id}
                        type="button"
                        aria-label={'Убрать из отряда · ' + (i + 1) + ' ' + name}
                        title={'Убрать из отряда · ' + name}
                        onClick={() => select(picked.filter((value) => value !== id))}
                      >
                        <b>{i + 1}</b>
                        <Avatar id={id} size={29} />
                        <span>{name}</span>
                        <span aria-hidden="true">×</span>
                      </button>
                    )
                  })}
                </div>
              )}
              <button
                className={candidates.length ? 'ghost' : 'primary'}
                disabled={!inventory.items.length}
                onClick={() => {
                  scan(inventory)
                  exitDialog()
                }}
              >
                {floor ? 'Использовать в Зале' : 'Открыть подбор'}
              </button>
              {!floor && inventory.characters.length > 0 && (
                <button className="ghost" onClick={() => chooseFloor(inventory)}>
                  Подобрать два отряда
                </button>
              )}
              {!!candidates.length && (
                <button className="primary" onClick={() => makeTeam()} disabled={!picked.length}>
                  Собрать отряд
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}
type CompareProps = {
  p: Profile
  c: Catalog
  saved: Stored[]
  load: (p: Profile) => void
  remove: (id: string) => void
  save: () => void
}
export function Compare({ p, c, saved, load, remove, save }: CompareProps) {
  const [same, setSame] = useState(true)
  const [rows, setRows] = useState<{ item: Stored; r?: Summary; error?: string }[]>([])
  const [threshold, setThreshold] = useState<number | undefined>(p.battle.targetDamage)
  const [pending, setPending] = useState(false)
  const [confirm, setConfirm] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const items = [{ id: 'current', name: 'Текущая сборка', date: 0, profile: p }, ...saved]
    setRows([])
    setPending(true)
    async function refresh() {
      for (const item of items) {
        const profile = same ? { ...p, team: item.profile.team } : item.profile
        try {
          const r = summarize(await request<Report>('simulate', { profile }, controller.signal))
          if (controller.signal.aborted) return
          setRows((prev) => [...prev, { item, r }])
        } catch (e) {
          if (controller.signal.aborted) return
          setRows((prev) => [...prev, { item, error: errorText(e) }])
        }
      }
    }
    void refresh().finally(() => {
      if (!controller.signal.aborted) setPending(false)
    })
    return () => controller.abort()
  }, [p, same, saved])
  const current = rows[0]?.r
  const base = current ? rankingScore(current) : 0
  const exportRows = () =>
    rows.map(({ item, r, error }) => ({
      name: item.name,
      profile: same ? { ...p, team: item.profile.team } : item.profile,
      report: r,
      error,
    }))
  return (
    <div className="stack">
      <section className="card stack">
        <div className="section-heading">
          <h3>Сохранённые сборки</h3>
          <button className="link" onClick={save}>
            <Bookmark />
            Сохранить текущую
          </button>
        </div>
        <Check label="Использовать текущие условия боя для всех команд" checked={same} onChange={setSame} />
        <small>
          {same
            ? p.enemy.name +
              ' · ур. ' +
              p.enemy.level +
              ' · ' +
              p.battle.cycles +
              ' цикл. · целей ' +
              (p.enemy.count + (p.enemy.nextWave?.foes.length ?? 0))
            : 'Разные условия дают несопоставимые результаты. Процент разницы скрыт.'}
        </small>
        {!saved.length && (
          <Notice>
            Сохраните одну сборку, измените состав или снаряжение и вернитесь сюда. Все варианты будут
            пересчитаны.
          </Notice>
        )}
        <div className="compare-target">
          <Numeric
            label="Порог урона команды"
            min={1}
            max={1e12}
            value={threshold}
            hint="Например, 1000000"
            onChange={setThreshold}
          />
          <small>
            Первое действие, на котором отряд нанесёт заданный суммарный урон по всем целям. Поле меняет
            только отображение. Цель поиска ротации задаётся в параметрах боя.
          </small>
        </div>
        {pending && <small role="status">Пересчёт сборок…</small>}
        {same && !pending && current && rows.length > 1 && (
          <Paired
            profile={p}
            source="saved"
            apply={load}
            entries={rows.flatMap(({ item, r }) =>
              r ? [{ name: item.name, team: item.profile.team, baseline: r.total }] : [],
            )}
          />
        )}
        {!pending && rows.length > 1 && (
          <div className="inline wrap">
            <button className="link" onClick={() => downloadComparison(c, exportRows(), same, threshold)}>
              <Download />
              Скачать сравнение HTML
            </button>
            <button
              className="link"
              onClick={() =>
                writeFile('railcraft-comparison', {
                  model: c.model,
                  release: c.release,
                  same,
                  threshold,
                  rows: exportRows(),
                })
              }
            >
              <Download />
              Скачать сравнение JSON
            </button>
          </div>
        )}
      </section>
      {rows.map(({ item, r, error }, i) => (
        <section className="card stack" key={item.id}>
          <div className="section-heading">
            <h3>{item.name}</h3>
            {i > 0 && (
              <div className="inline">
                <button
                  className="icon"
                  aria-label="Скачать сборку"
                  onClick={() => writeFile('railcraft', item.profile)}
                >
                  <Download />
                </button>
                {confirm === item.id ? (
                  <>
                    <button
                      className="link danger"
                      onClick={() => {
                        remove(item.id)
                        setConfirm('')
                      }}
                    >
                      Удалить
                    </button>
                    <button className="link" onClick={() => setConfirm('')}>
                      Отмена
                    </button>
                  </>
                ) : (
                  <button
                    aria-label="Удалить сборку"
                    className="icon danger"
                    onClick={() => setConfirm(item.id)}
                  >
                    <Trash2 />
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="inline spread wrap">
            <div className="inline">
              {item.profile.team.map((m) => (
                <span key={m.charId} title={hero(c, m.charId).name}>
                  <Avatar id={m.charId} />
                </span>
              ))}
            </div>
            {r && (
              <h2 className="num">
                {fmt(rankingScore(r))}
                {r.reinforcements ? ' HP' : ''}{' '}
                {i > 0 && same && current && (
                  <small className={rankingScore(r) >= base ? 'good' : 'bad'}>
                    {diff(base ? (rankingScore(r) / base - 1) * 100 : null)}
                  </small>
                )}
              </h2>
            )}
          </div>
          {error && <Notice alert>{error}</Notice>}
          {r && (
            <small>
              {r.reinforcements ? (
                <>
                  Побеждено {r.reinforcements.defeats} из {r.reinforcements.goal} ·{' '}
                  {timeLabel(r.reachedAt, r.spentCycles)} · полный урон {fmt(r.total)}
                </>
              ) : (
                <>
                  {fmt(r.totalAV, 2)} AV · {fmt(r.dpav, 2)} урона / AV
                </>
              )}{' '}
              · {r.breaks} пробитий
              {!same ? ' · ' + item.profile.enemy.name : ''}
            </small>
          )}
          {r?.firstLethal && <small className="bad">{lethalText(c, r.firstLethal)}</small>}
          {r && threshold != null && <Milestone r={r} threshold={threshold} />}
          {i > 0 && same && r && current && (
            <CompareDetails p={p} profile={item.profile} a={current} b={r} c={c} />
          )}
          {i > 0 && (
            <div className="inline spread wrap">
              <button className="link" onClick={() => load(structuredClone(item.profile))}>
                Открыть оригинал
                <ArrowUpRight />
              </button>
              {same && (
                <button
                  className="ghost"
                  onClick={() => load({ ...p, team: structuredClone(item.profile.team) })}
                >
                  Применить отряд
                </button>
              )}
            </div>
          )}
        </section>
      ))}
    </div>
  )
}
function FieldChecks({ items }: { items: Catalog['fieldChecks'] }) {
  const values = (ns: number[]) => ns.map((n) => fmt(n, 2)).join(' → ')
  return (
    <details className="expand references">
      <summary>Записи боёв и лечение · {items.length} проверок</summary>
      <p>
        Сопоставляем видимые показатели до и после действий. Каждый фрагмент начинается с собственной исходной
        позиции. Эти наблюдения не входят в число сверок урона.
      </p>
      {items.map((item) => (
        <section key={item.title}>
          <b>{item.title}</b>
          <p>{item.detail}</p>
          <div className="scroll">
            <table aria-label={item.title}>
              <thead>
                <tr>
                  <th>Показатель</th>
                  <th>Источник</th>
                  <th>Расчёт</th>
                </tr>
              </thead>
              <tbody>
                {item.rows.map((row) => (
                  <tr key={row.label}>
                    <th scope="row">{row.label}</th>
                    <td>{values(row.expected)}</td>
                    <td
                      className={
                        row.expected.every((v, i) => Math.abs(v - row.actual[i]) <= row.tolerance)
                          ? 'good'
                          : 'bad'
                      }
                    >
                      {values(row.actual)}
                      {row.tolerance > 0 ? ' (±' + fmt(row.tolerance, 1) + ')' : ''}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            <a href={item.url} target="_blank" rel="noreferrer">
              {item.source ?? (item.clip ? 'Описание на TapTap' : 'Статья на 17173')}
            </a>
            {item.related?.map((link) => (
              <span key={link.url}>
                {' '}
                ·{' '}
                <a href={link.url} target="_blank" rel="noreferrer">
                  {link.title}
                </a>
              </span>
            ))}
            {item.clip && (
              <>
                {' '}
                ·{' '}
                <a href={item.clip} target="_blank" rel="noreferrer">
                  Запись игрока
                </a>
              </>
            )}
          </p>
        </section>
      ))}
    </details>
  )
}
function Benchmarks({
  rows,
  observations,
  play,
}: {
  rows: Catalog['benchmarks']
  observations: Catalog['observations']
  play: (row: Benchmark) => void
}) {
  const matches = (row: (typeof rows)[number]) =>
    Math.abs(row.expected - row.actual) <= row.tolerance &&
    (!row.observedParts ||
      row.observedParts.every((n, i) => Math.abs(n - (row.parts?.[i] ?? NaN)) <= row.tolerance))
  return (
    <details className="expand references">
      <summary>
        Сверка с примерами · {rows.filter(matches).length} из {rows.length} в допуске · отдельно{' '}
        {observations.length} расхождения
      </summary>
      <section aria-label="Расхождение с игрой" className="observation">
        <b>Расхождения со скриншотами</b>
        {observations.map((o) => (
          <div key={o.name}>
            <p>
              <a href={o.screenshot} target="_blank" rel="noreferrer">
                {o.caption}
              </a>{' '}
              показывает {fmt(o.observed)}. Расчёт Railcraft даёт {fmt(o.actual, 2)}, на{' '}
              {fmt(Math.abs(o.observed - o.actual), 2)} {o.actual < o.observed ? 'меньше' : 'больше'} (
              {percent(Math.abs(1 - o.actual / o.observed), 2)}).
            </p>
            <details>
              <summary>{o.name} · исходные данные</summary>
              <p>{o.detail}</p>
              <p>
                В{' '}
                <a href={o.worksheetImage ?? o.url} target="_blank" rel="noreferrer">
                  расчёте автора
                </a>{' '}
                получается {fmt(o.worksheet, o.digits)}. Если панель отбрасывает дроби ({o.sensitivity}),
                верхняя граница урона составит {fmt(o.upper, 2)}.{' '}
                <a href={o.url} target="_blank" rel="noreferrer">
                  Подробнее на {o.source}
                </a>
              </p>
              {o.precision && (
                <p>
                  Пример для проверки чувствительности. {o.precision.detail} · {fmt(o.precision.low, 2)}
                  {o.precision.high ? '–' + fmt(o.precision.high, 2) : ''}. Экипировка автора неизвестна,
                  результат сверки остаётся прежним.{' '}
                  {o.precision.panel && (
                    <a href={o.precision.panel} target="_blank" rel="noreferrer">
                      Характеристики в бою
                    </a>
                  )}
                </p>
              )}
              {o.alternative && (
                <p>
                  Дополнительная гипотеза. {o.alternative.detail} Расчёт ·{' '}
                  {o.alternative.values.map((n) => fmt(n, 3)).join(' / ')}.{' '}
                  {o.alternative.url && (
                    <a href={o.alternative.url} target="_blank" rel="noreferrer">
                      Таблицы 1.0.5
                    </a>
                  )}
                </p>
              )}
            </details>
          </div>
        ))}
        <p>
          Возможные причины — округление характеристик и неизвестные параметры противника. Для проверки нужны
          исходные сборки и точные условия боя. Эти случаи в таблицу ниже не входят.
        </p>
      </section>
      <p>
        Нажмите на название для разбора. В {rows.filter((r) => r.screenshot).length} строках есть ссылки на
        игровые кадры Prydwen, HoYoLAB и Miyoushe. При сверке с экраном допускаем разницу до 1 ед. урона,
        лечения или энергии из-за округления. В двух строках KQM проверяется перенос сферы, в двух примерах
        WIKIWIKI игрок записал числа суперпробития. Остальные строки сверены с таблицами и расчётами по
        описаниям механик. Допуск указан у каждого примера.
      </p>
      <div className="scroll" role="region" aria-label="Примеры расчёта" tabIndex={0}>
        <table aria-label="Проверка механик">
          <thead>
            <tr>
              <th>Сценарий</th>
              <th>Ориентир</th>
              <th>Расчёт</th>
              <th>Δ</th>
              <th>Источник</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name}>
                <td>
                  <details>
                    <summary>{r.name}</summary>
                    <small>{r.detail}</small>
                    <small>Допуск · {r.tolerance ? '±' + fmt(r.tolerance, 8) : 'точное совпадение'}</small>
                    {r.replay && (
                      <button className="link" onClick={() => play(r)}>
                        Воспроизвести
                      </button>
                    )}
                    {r.observedParts && r.parts && (
                      <small>
                        Попадания в игре · {r.observedParts.join(' / ')}. Расчёт ·{' '}
                        {r.parts.map((x) => fmt(x, 2)).join(' / ')}.
                      </small>
                    )}
                    {r.screenshot && (
                      <a target="_blank" rel="noreferrer" href={r.screenshot}>
                        Скриншот боя
                      </a>
                    )}
                  </details>
                </td>
                <td>{fmt(r.expected, 2)}</td>
                <td>{fmt(r.actual, 2)}</td>
                <td className={matches(r) ? 'matched' : 'miss'}>
                  {r.actual > r.expected ? '+' : ''}
                  {fmt(r.actual - r.expected, 2)}
                  {!matches(r) && ' ⚠'}
                </td>
                <td>
                  <a target="_blank" rel="noreferrer" href={r.url}>
                    {r.source}
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

export function Help({ c, close, load }: { c: Catalog; close: () => void; load: (p: Profile) => void }) {
  const [row, play] = useState<Benchmark>()
  const [example, compare] = useState<Catalog['rotations'][number]>()
  if (example)
    return (
      <RotationPreview
        item={example}
        c={c}
        close={close}
        back={() => compare(undefined)}
        load={(profile) => {
          load(profile)
          close()
        }}
      />
    )
  if (row?.replay)
    return (
      <Reproduce
        row={row}
        replay={row.replay}
        c={c}
        close={close}
        back={() => play(undefined)}
        load={(profile) => {
          load(profile)
          close()
        }}
      />
    )
  return (
    <Modal title="Методика и источники" close={close} wide>
      <div className="modal-content prose">
        <p>
          Railcraft · {c.model} · снимок {c.snapshot} с поправками по таблицам {c.release}. Неофициальный
          калькулятор исходящего урона Honkai: Star Rail. Результат относится к выбранным параметрам и версии
          модели.
        </p>
        <h3>Как считается урон</h3>
        <p>
          Для прямого удара перемножаются база навыка, бонусы урона, крит, защита, сопротивление, уязвимость и
          стойкость. До пробития действует множитель 0,9. Для ожидаемого крита используется 1 + вероятность ×
          критический урон. Периодический урон обычно не критует.
        </p>
        <p>
          Пример из{' '}
          <a href="https://www.prydwen.gg/star-rail/guides/damage-formula/" target="_blank" rel="noreferrer">
            Prydwen
          </a>{' '}
          для Тинъюнь уровня 50. При атаке 1062, множителе 60%, бонусе 35,8% и сопротивлении 20% расчёт даёт
          около 312 до пробития и 346 после.
        </p>
        <Benchmarks rows={c.benchmarks} observations={c.observations} play={play} />
        <details className="expand references">
          <summary>Контрольные ротации · урон и энергия</summary>
          <p>
            Первые четыре примера сверены с опубликованными таблицами и тестами. Для Зеле и Светлячка
            ориентиры посчитаны вручную по правилам отрядов. Каждый пример можно пересчитать и открыть
            отдельно. Эффекты союзников в проверках Fribbels заданы в параметрах.
          </p>
          <div className="stack">
            {c.rotations.map((item) => (
              <button className="ghost inline wrap spread" key={item.charId} onClick={() => compare(item)}>
                <span className="inline">
                  <Avatar id={item.charId} size={32} />
                  {item.title}
                </span>
                <small>{item.source} →</small>
              </button>
            ))}
          </div>
        </details>
        <FieldChecks items={c.fieldChecks} />
        <h3>Время и ротация</h3>
        <p>
          Стоимость хода в единицах действия (AV) равна 10 000 / скорость. Первый цикл длится 150 AV, каждый
          следующий 100 AV. Поэтому скорость 134 даёт два хода в первом цикле без продвижения.{' '}
          <a href="https://hsr.keqingmains.com/misc/speed-guide/" target="_blank" rel="noreferrer">
            Разбор KQM
          </a>
          .
        </p>
        <p>
          Поиск сравнивает допустимые ротации по энергии и общим очкам навыков. Он сохраняет ограниченное
          число ветвей на каждом шаге. Результат может уступить полному перебору. Веса характеристик зависят
          от ротации и порогов экипировки.
        </p>
        <p>
          Для поиска по времени задайте целевой урон. Выше окажется вариант, который достиг суммы за меньшее
          число AV. При равенстве или если обе сборки не достигли цели, решает полный урон за бой. Отряд
          продолжает действовать до конца выбранных циклов. При выборе суммы HP порог учитывает весь урон,
          включая урон сверх оставшегося здоровья каждого врага.
        </p>
        <h3>Подкрепления</h3>
        <p>
          Укажите HP одной цели и число противников, которых нужно победить. После атаки каждый побеждённый
          враг сменяется таким же с полным здоровьем и стойкостью. У остальных сохраняются эффекты и очередь
          ходов. Дополнительные атаки могут попасть уже по новому врагу.
        </p>
        <p>
          Герой, нанёсший решающий удар, получает{' '}
          <a href="https://hsr.keqingmains.com/misc/beginner-guide/" target="_blank" rel="noreferrer">
            энергию
          </a>{' '}
          с учётом восстановления. Варианты +10 и +5 за победу позволяют сравнить два сценария. Персонажи с
          особым ресурсом сохраняют свои правила. Срабатывания талантов и конусов зависят от героя, типа
          попадания и цели.
        </p>
        <p>
          Бой заканчивается при достижении цели или по истечении циклов. Если последняя атака победила сразу
          нескольких противников, учитываются все. Выше в рейтинге результат с меньшим временем, затем с
          большим уроном по HP. Проценты в подборе не учитывают избыток урона. График и вклад героев
          показывают весь урон.
        </p>
        <h3>Обе волны Зала</h3>
        <p>
          Победите всех противников первой волны, чтобы появилась вторая. Отряд сохраняет энергию, очки
          навыков и действующие усиления. Порядок действий строится заново. Для второй волны снова доступно
          150 AV до первой границы. Счётчик сохраняет только полностью потраченные циклы. Например, если волны
          заняли 110 и 130 AV, результат — 240 AV и 0 потраченных циклов.
        </p>
        <p>
          При игре до последней победы сначала учитывается расход циклов, затем общее время в AV и снятые HP.
          В зачёт входят потери HP при появлении и собственные траты обязательных целей. В урон отряда эти
          потери не входят. Если последнего врага добивает «Эхо тьмы» в начале цикла, предыдущий цикл уже
          потрачен. На 10-м, 11-м и 12-м этажах у отдельных боссов две полосы HP. Первая не даёт победу.
          Избыток урона сгорает. Босс очищает временные эффекты и восстанавливает стойкость. Состав
          противников и ограничения указаны в окне Зала.
        </p>
        <p>
          Если отряду не хватило HP, на экране «Этаж» такая пара по умолчанию попадает в конец списка. Можно
          отключить приоритет выживания и сравнить время и урон. При включённой остановке после смертельного
          удара расчёт завершится досрочно. Если все герои захвачены Мемом, победа не засчитывается.
        </p>
        <p>
          На 11.1.2 у Зандара одна полоса HP. При смене режима его уязвимость растёт на 50 процентных пунктов.
          Духи памяти могут ускорить переход. Фильтр «Призывы и смена режима» в хронологии показывает, кто
          появился и ушёл. Здоровье призванных врагов и копий на 12.2.2 в цель боя не входит. Прогресс на
          12.2.2 учитывает потерю HP босса из-за гибели копий.
        </p>
        <p>
          На 3.2.1 и 8.2.1 за победу над Торговцем удачей базовой атакой или периодическим уроном отряд
          получает 2 ОН. Навык, бонус-атака и атака духа дают каждому 20 энергии до бонусов, сверхспособность
          даёт обе награды. В хронологии отображается фактический прирост с учётом лимита.
        </p>
        <p>
          На 3.2 и 9.2 при гибели Источника бой продолжается с его дочерними формами. На 5.1 и 11.1 Коррозия
          даёт возможность вернуть часть HP при атаке. В дуэли атаки выбранного героя и его духа уменьшают
          отдельную шкалу. Пробитие Бойца любым союзником тоже приносит победу в дуэли. На 10.1.2 атаками по
          усыпальницам можно освободить захваченных героев.
        </p>
        <p>
          На 10.2.2 Сэм защищён до второго хода. При горении расходуйте очки навыков на атаки или пробейте
          стойкость. Когда шкала опустеет, Сэм восстановит очки отряда и получит +50% уязвимости до
          восстановления стойкости. Расход его HP не включён в урон команды. В хронологии откройте атаку,
          чтобы увидеть энергию и HP каждого задетого героя. Горящие ОН расходуют HP один раз за применение
          умения. Это не даёт энергии за удар. Удары и Горение учитывают защиту и щиты. Часть способов
          снижения урона не моделируется.
        </p>
        <p>
          На 12.1.2 выберите Заклятого врага в параметрах последней волны. При Репликации этот герой ходит
          сразу и получает +200 п. п. эффекта пробития. Жаложуки бьют его и накладывают Выветривание. В
          хронологии откройте «Шорох крыльев», чтобы проверить шанс и число слоёв. Уничтожение последнего жука
          сбрасывает Коррозию и открывает окно пробития босса. Если задать удар вручную, жуки только заряжают
          босса.
        </p>
        <h3>Серия боёв</h3>
        <p>
          Одинаковое начальное число воспроизводит попытки по порядку. Каждая попытка заново разыгрывает криты
          и часть эффектов, а также расход энергии и очков навыков. Стратегия поиска берётся из исходного
          расчёта. Ручные приоритеты проверяются в самом бою. Больше попыток дают более точную оценку
          среднего.
        </p>
        <p>
          В серии{' '}
          <a href="https://honkai-star-rail.fandom.com/wiki/Effect_Hit_Rate" target="_blank" rel="noreferrer">
            шанс попадания
          </a>{' '}
          равен базовому шансу × (1 + шанс попадания эффектов героя) × (1 − сопротивление эффектам цели +
          снижение сопротивления). Для контроля учитывается ещё и сопротивление конкретному статусу.
          Фиксированные шансы от этих параметров не зависят. В журнале случайного выбора показана вероятность
          выпавшего варианта.
        </p>
        <details className="expand">
          <summary>Какие эффекты разыгрываются</summary>
          <p>
            Среди них талант Рацио и Яньцина, E1 Брони, E6 Клары, стойка Сушан, кости и E4 Цинцюэ, ускорение
            Дань Хэна. Март 7 Охоты наносит от 3 до 6 ударов усиленной атакой, после сверхспособности от 5 до
            8.
          </p>
          <p>
            Проверяются ослабления Пелы, Цзяоцю, Серебряного Волка, Вельта и Рацио, заморозка Март 7, Гепарда,
            Яньцина и Миши, эффекты пробития и отдельных конусов. Сампо проверяет каждое попадание. Кафка и
            Чёрный Лебедь могут наложить периодический эффект только на часть целей.
          </p>
          <p>
            Каждый враг ходит по своей шкале. Например, у Пелы снижение защиты проверяется отдельно для каждой
            цели. У Вельта каждая цель может получить до восьми задержек за ход. Усиленный навык Светлячка
            добавляет огненную уязвимость центральной цели и двум соседям, а техника — всей группе.
          </p>
          <p>
            В серии у Асты, Сампо, Миши, Авантюрина и Первопроходца Гармонии урон и стойкость каждого отскока
            относятся к одному и тому же случайному врагу. Повелитель молний задевает соседей выбранной цели.
            У части навыков без разбивки удары по-прежнему распределяются по кругу или по средним долям.
          </p>
        </details>
        <p>
          В одиночном расчёте и подборе доступные ослабления обычно считаются успешными. Полная
          невосприимчивость к конкретному виду контроля блокирует соответствующие эффекты. Серия с частыми
          промахами может дать другой порядок сборок.
        </p>
        <details>
          <summary>Заряд и поддержка Мемо</summary>
          <p>
            В хронологии раскройте действие после призыва Мемо. Каждые 10 ед. энергии, которые получили
            союзники, дают 1% заряда. Например, если союзник получил 30 ед., а на шкале было место для 6, в
            счётчик попадут только 6. Дробный остаток сохраняется до следующего начисления. При 100% Мемо
            продвигает выбранного союзника.
          </p>
          <p>
            Истинный урон привязан к владельцу эффекта. При взрыве Кафкой Выветривания Сампо важна поддержка
            на Сампо. Это работает и на ходу врага. Дополнительный урон Концерта принадлежит Зарянке. С E1
            поддержка распространяется на духа памяти выбранного героя.{' '}
            <a
              href="https://wikiwiki.jp/star-rail/開拓者-記憶#discussion_spirit_skill2"
              target="_blank"
              rel="noreferrer"
            >
              Разбор механики
            </a>
          </p>
        </details>
        <details>
          <summary>Момент Ахи, ящики Волка и подарки Искры</summary>
          <p>
            База Момента Ахи по умолчанию 80. Если Аха в отряде или включён его глобальный эффект, берётся
            база 94. С сигнатурой на Ахе это 106–114 для S1–S5. Настройка доступна в параметрах боя. Для
            участников Радости от быстрого к медленному прибавляется 20%, 10%, 5% и 2,5% скорости каждого.
          </p>
          <p>
            Техники активируются слева направо. Поставьте Яо Гуан перед Ахой, если хотите усилить первый
            бесплатный Момент техникой Яо. Внутри самого Момента умений Радости порядок зависит от персонажей.
            См.{' '}
            <a href="https://www.prydwen.gg/star-rail/characters/aha" target="_blank" rel="noreferrer">
              разбор Ахи в Prydwen
            </a>
            .
          </p>
          <p>
            До 150 AV важны даже скрытые десятые. В примере с E2 Яо Гуан входит с техникой. Её бонус 12%
            применяется к базовым скоростям 101 и 107.
          </p>
          <div className="scroll">
            <table aria-label="Второй Момент Ахи">
              <thead>
                <tr>
                  <th>Яо Гуан</th>
                  <th>Искра</th>
                  <th>Скорость Ахи</th>
                  <th>2-й Момент, AV</th>
                  <th>До 150 AV</th>
                </tr>
              </thead>
              <tbody>
                {c.clocks.map((row) => (
                  <tr key={row.speed}>
                    <th scope="row">
                      {fmt(row.yao, 1)} · E{row.eidolon}
                    </th>
                    <td>{row.spark}</td>
                    <td>{fmt(row.speed, 3)}</td>
                    <td>{fmt(row.second, 2)}</td>
                    <td>{row.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            <a href="https://www.gamersky.com/handbook/202602/2092056.shtml" target="_blank" rel="noreferrer">
              GamerSky
            </a>{' '}
            оценивает прибавку E2 в 4 скорости. Для этой пары прибавка ровно 3,708. Если исходные скорости
            ровно 180 и 136, второго Момента в первом цикле не будет. Пример с 210 и 114 взят из{' '}
            <a href="https://vortexgaming.io/en/postdetail/670167" target="_blank" rel="noreferrer">
              Vortex
            </a>
            .
          </p>
          <p>
            В журнале рядом с Моментом Ахи показан Юмор, с которым он сработал. Усиленная атака Серебряного
            Волка ур. 999 делит финальный урон и урон каждого ящика между оставшимися врагами. Если все
            погибли, Волк продолжает серию на подкреплении при том же значении времени действия.
          </p>
          <p>
            Для 100 отскоков принято четыре равных отрезка. В серии каждая трата очка навыков проверяет шанс
            ящика. После успеха он падает со 100% до 20%, затем до 4% и так далее. Точные веса наград
            неизвестны. Модель чередует меч, возврат очков и Юмор. Эта часть разброса не попадает в
            статистику.
          </p>
          <p>
            У Искры на один стрим принято 28 подарков, из них три возвращают по два очка навыков. В серии
            каждый подарок выбывает из набора до следующего стрима. Перенос и гарантии между стримами не
            подтверждены. В одиночном расчёте выигрыши равномерно разнесены по 28 розыгрышам.
          </p>
          <p>
            Отскоки Эванессы выбирают одну цель для физического урона и урона Радости. Яо Гуан и Искра
            выбирают получателей дополнительного урона среди задетых врагов. Для Жемчуг принято одно усиление
            на каждого задетого противника за атаку.
          </p>
        </details>
        <h3>Границы модели</h3>
        <p>
          Герои 70–80-го уровня после последнего возвышения. У конусов учитываются уровень и возвышение,
          например 20/20 или 20/30. Крупные пассивные следы открыты. Десять малых следов можно задать по
          отдельности. Для старых профилей они открыты по умолчанию. В режиме постоянных целей мишени остаются
          в бою все циклы. В новых профилях именные противники и враги Зала атакуют автоматически. Манекен
          пассивен. У старого сохранения режим сохраняется до явного выбора в параметрах боя.
        </p>
        <h3>Ходы противников и энергия</h3>
        <p>
          Откройте «Все параметры боя», выберите «Кого атакует» и сценарий для каждой позиции. В «Приёмах и
          энергии» показаны базовые значения за прямое попадание. При смене сценария скорость, HP и уязвимости
          можно сохранить или подставить из справочника. Уровень и начальная задержка важны. Например, при
          скорости 160 первый ход с задержкой 50% наступит через 31,25 AV, обычный интервал составит 62,5 AV.
          Пробитие или заморозка могут сорвать подготовку удара.
        </p>
        <p>
          <a href="https://hsr.keqingmains.com/misc/teambuilding-guide/" target="_blank" rel="noreferrer">
            Энергия от атаки
          </a>{' '}
          зависит от конкретного приёма. К базовой величине применяется бонус восстановления получателя. Если
          удар даёт 10, а бонус равен 20%, на шкалу поступит до 12. Щит может поглотить весь урон, сохранив
          энергию за прямое попадание. Перенаправление, периодический урон и расход HP отдельно энергии за
          удар не дают. У особых ресурсов собственные правила. Из нескольких частей одной анимации не следует
          несколько начислений.
        </p>
        <p>
          В «Журнале» выберите «Действия противников». Знак «+» в строке удара показывает прямое пополнение
          отряда. В подробностях видны получатели, переполнение и шкала после реакций. Сверхспособность,
          оплаченную первым ударом, можно успеть применить до второго действия врага. «Сравнить без атак»
          считает тот же профиль повторно и показывает разницу в уроне, времени первой сверхспособности и
          числе применений. В серии откройте бой с минимумом или максимумом энергии.
        </p>
        <details className="expand">
          <summary>Как читать контрольный пример Юньли и Наташи</summary>
          <p>
            На{' '}
            <a
              href="https://news.17173.com/content/08012024/141801597.shtml"
              target="_blank"
              rel="noreferrer"
            >
              опубликованных кадрах
            </a>{' '}
            Наташа получает 382 урона, энергия меняется с 78 до 85. При 35% восстановления базовые 5 дают
            6,75. Юньли получает 381 урона. По кадрам её энергия меняется со 146 до 172. Вместе с 15 за талант
            и 5 за контратаку при 5% восстановления расчёт даёт 26,25. В разделе «Сверка с примерами» эти
            четыре числа можно проверить раздельно. Вариант и уровень противника восстановлены по условиям
            примера.
          </p>
        </details>
        <h3>Входящий урон</h3>
        <p>
          Ручной удар заменяет автоматическую схему. «Потеря HP» задаёт итог после всей защиты. «Урон до
          защиты» подходит для сравнения защитных сборок. Например, от удара силой 3 000 противника 80-го
          уровня у героя с 2 000 защиты останется 1 000 урона до дополнительных эффектов и щитов.
        </p>
        <p>
          Матрица{' '}
          <a href="https://hsr.keqingmains.com/fu-xuan/" target="_blank" rel="noreferrer">
            Фу Сюань
          </a>{' '}
          перераспределяет 65% до применения защиты. Щиты разных источников{' '}
          <a href="https://www.gamersky.com/handbook/202411/1847114.shtml" target="_blank" rel="noreferrer">
            получают урон одновременно
          </a>
          . В расчёте Жемчуг тратит общий запас после щитов, по порядку попаданий. Порядок не подтверждён в
          игре.
        </p>
        <p>
          В «Журнале» раскройте атаку, чтобы увидеть расчёт. В «Защите и HP» указано первое попадание, на
          которое не хватило HP, а в серии можно открыть такой бой. Лечение, снятие эффектов и воскрешения
          учтены частично. Включите «Остановить при нехватке HP», чтобы остановиться на первом
          непредотвращённом смертельном попадании. Иначе расчёт продолжится с минимумом 1 HP, поэтому
          последующий урон отряда условный. Отдельно можно включить глобальный эффект Кастории.
        </p>
        <p>
          При выборе цели по{' '}
          <a href="https://www.hoyolab.com/article/20007275" target="_blank" rel="noreferrer">
            агро
          </a>{' '}
          вес героя делится на сумму весов отряда. В обычном бою противник чередует цели по весам, в серии
          выбор случайный. Провокация и парирование Юньли меняют обычный выбор. При автоматических атаках{' '}
          <a href="https://hsr.keqingmains.com/misc/memosprite-mechanics/" target="_blank" rel="noreferrer">
            доступные духи памяти
          </a>{' '}
          занимают собственное место в ряду. У них свои HP и щиты, полученная энергия идёт владельцу. Ручные
          удары по отряду затрагивают только героев.
        </p>
        <p>
          Для части атак известны{' '}
          <a
            href="https://honkai-star-rail.fandom.com/wiki/Damage#Hit_Split"
            target="_blank"
            rel="noreferrer"
          >
            доли отдельных попаданий
          </a>
          . Когда цель можно пробить внутри такой атаки, стойкость пересчитывается после каждой части. Момент
          попадания по соседним целям оценочный. При фиксированном состоянии стойкости криты могут
          отображаться в общей строке с долями каждого удара.
        </p>
        <p>
          Шаблоны врагов относятся к одной фазе без усилений этапа. Таблицы по уровню доступны в параметрах
          боя. Ввод уровня меняет защиту, а скорость, сопротивления и оценку HP можно применить отдельно.
        </p>
        <p>
          Цель 1 находится в центре, 2 и 3 — её соседи, 4 и 5 — дальние. Для разных врагов в «Параметрах боя»
          выберите позицию и «Задать отдельно» или готовый шаблон. У каждой своя стойкость, время
          восстановления и счётчик пробитий. График урона и стойкости можно переключать между целями.
          Противники с активным сценарием ходят независимо. Ручной удар привязан к основной цели. Часть
          ослаблений и бонусов экипировки рассчитывается по основной цели. Для отскоков без явного направления
          принято равномерное распределение. В серии{' '}
          <a href="https://honkai-star-rail.fandom.com/wiki/Toughness" target="_blank" rel="noreferrer">
            эффект пробития
          </a>{' '}
          имеет базовый шанс 150%. Сопротивление статусу сохраняет урон пробития и задержку на 25%.
        </p>
        <p>
          Для{' '}
          <a
            href="https://honkai-star-rail.fandom.com/wiki/Tutorial/Multi-Layer_Toughness"
            target="_blank"
            rel="noreferrer"
          >
            нескольких полос
          </a>{' '}
          промежуточные пробития дают только урон. Модель считает его по размеру одной полосы и переносит
          избыток снижения на следующую. Дополнительная стойкость Фуги расходуется отдельно.
        </p>
        <p>
          Часть эффектов экипировки принята активной на максимальных слоях. Конусы с одинаковыми эффектами
          могут замещать друг друга.
        </p>
        <p>
          «Есть тесты» означает проверки отдельных механик героя. Взаимодействия всех эйдолонов, духов памяти,
          экипировки и союзников проверены выборочно. Для случайных эффектов модель может использовать средний
          урон или фиксированную последовательность срабатываний. Идеальные криты и включённые техники задают
          особые условия боя.
        </p>
        <p>
          В расчёте используются обновлённые способности{' '}
          <a href="https://www.hoyolab.com/article/44655474" target="_blank" rel="noreferrer">
            Novaflare
          </a>
          . В игре можно вернуться к прежней версии, поэтому проверьте настройки этих героев —{' '}
          {c.characters
            .filter((h) => hasNovaflare(h.id))
            .map((h) => h.name)
            .join(', ')}
          . Выбор усиления в файле может отсутствовать.
        </p>
        <h3>Данные и проверки</h3>
        <p>
          В подборе «Где фармить» сравниваются {c.farms.filter((f) => f.kind === 'cavern').length} пещер и{' '}
          {c.farms.filter((f) => f.kind === 'planar').length} испытаний извлечения. Награды и русские названия
          взяты из{' '}
          <a
            href="https://github.com/DimbreathBot/TurnBasedGameData/tree/957e082a26122ad5a9f41d7b7746a363c7fcef25/ExcelOutput"
            target="_blank"
            rel="noreferrer"
          >
            таблиц HSR 4.7
          </a>
          . Для каждой замены рассчитывается отдельный бой. Энергия указана за одно получение награды.
          Виртуальные предметы не добавляются в инвентарь.
        </p>
        <p>
          В каталоге {c.lightcones.length} конусов. Для{' '}
          {c.lightcones.filter((x) => x.support === 'tested').length} есть расчётные проверки пассивов, у{' '}
          {c.lightcones.filter((x) => x.support === 'partial').length} поддержка частичная.{' '}
          {c.lightcones.some((x) => x.support === 'base') && (
            <>Только базовые характеристики — у {c.lightcones.filter((x) => x.support === 'base').length}.</>
          )}
          У некоторых пар героя и конуса есть отдельная модель. Подробности видны при выборе конуса.
        </p>
        <p>
          Код симулятора основан на{' '}
          <a href="https://github.com/lakeofsky347/hsr_modeling" target="_blank" rel="noreferrer">
            hsr_modeling (MIT)
          </a>{' '}
          с собственными исправлениями. Параметры взяты из снимка Nanoka, названия и миниатюры из{' '}
          <a href="https://github.com/Mar-7th/StarRailRes" target="_blank" rel="noreferrer">
            StarRailRes
          </a>
          . Игровые материалы принадлежат HoYoverse.
        </p>
        <p>
          <a href="https://www.prydwen.gg/star-rail/characters/seele" target="_blank" rel="noreferrer">
            Зеле
          </a>{' '}
          ·{' '}
          <a href="https://www.prydwen.gg/star-rail/characters/firefly" target="_blank" rel="noreferrer">
            Светлячок
          </a>{' '}
          ·{' '}
          <a href="https://hsr.keqingmains.com/ruan-mei/" target="_blank" rel="noreferrer">
            Жуань Мэй
          </a>{' '}
          ·{' '}
          <a href="https://www.prydwen.gg/star-rail/guides/relic-sets/" target="_blank" rel="noreferrer">
            Комплекты реликвий
          </a>
        </p>
        <p>
          Базовые характеристики, суммы бонусов следов и численные параметры исходных навыков и конусов
          сверены с таблицами {c.release}. Поведение эффектов проверено выборочно по открытым описаниям и
          примерам. Сверки с работающим клиентом игры не было.
        </p>
        <h3>Лицензии компонентов</h3>
        <div className="inline wrap">
          {[
            'hsr-modeling',
            'starrailres',
            'react',
            'react-dom',
            'scheduler',
            'zod',
            'lucide-react',
            'ibm-plex',
          ].map((name) => (
            <a key={name} href={'/licenses/' + name + '.txt'} target="_blank" rel="noreferrer">
              {name}
            </a>
          ))}
        </div>
      </div>
    </Modal>
  )
}
