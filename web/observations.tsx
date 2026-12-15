import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Download, Upload, Trash2, Plus, RotateCcw } from 'lucide-react'
import type { z } from 'zod'
import {
  capture,
  healingFields,
  incomingFields,
  incomingValue,
  compareReadings,
  observationSet,
  readSet,
  type readingSchema,
  type setSchema,
} from '../shared/observations.js'
import { validateProfile } from '../shared/schema.js'
import {
  actions,
  recipientName,
  errorText,
  fmt,
  hero,
  request,
  skills,
  writeFile,
  type Action,
  type Catalog,
  type Profile,
  type Report,
} from './domain'
import { Modal, Notice } from './ui'
import example from '../shared/dancer-readings.json'

type SetFile = z.infer<typeof setSchema>
type Reading = z.infer<typeof readingSchema>
type Field = Reading['at']['field']
type Outcome = ReturnType<typeof compareReadings>[number]
type Receipt = (event: Action) => ReactNode
const key = 'railcraft.observations.v1'
const labels: Record<Field, string> = {
  damage: 'Урон действия',
  healing: 'Лечение',
  restored: 'Восстановлено HP',
  hpBefore: 'HP до лечения',
  hpAfter: 'HP после лечения',
  beforeHit: 'HP до удара',
  afterHit: 'HP после удара',
  received: 'Урон по HP',
  shieldLoss: 'Поглощено щитом',
  energyBefore: 'Энергия до удара',
  energyAfter: 'Энергия после удара до реакций',
  energyAfterReactions: 'Энергия после реакций',
  hitCredit: 'Получено энергии за удар',
  hitOverflow: 'Потеряно энергии сверх максимума',
  maxHp: 'Максимум HP',
  hit: 'Часть урона',
  energy: 'Энергия или особый ресурс',
  sp: 'Очки навыков',
  av: 'Время действия (AV)',
  toughness: 'Остаток стойкости',
  punchline: 'Юмор в Моменте Ахи',
  stageCharge: 'Заряды турбулентности',
  memCharge: 'Заряд Мемо, %',
}
function actor(c: Catalog, id: string | null, action: string) {
  if (!id)
    return action === 'wave'
      ? 'Зал'
      : action === 'AHA'
        ? 'Аха'
        : action === 'turbulence'
          ? 'Эхо тьмы'
          : 'Противник'
  return hero(c, id)?.name ?? id
}
function recipient(c: Catalog, h: { source: string; target: string; memo?: boolean }) {
  const source = hero(c, h.source)?.name ?? h.source
  const target = hero(c, h.target)?.name ?? h.target
  return !h.memo && h.source === h.target ? source : source + ' → ' + (h.memo ? 'дух · ' : '') + target
}
function display(c: Catalog, at: Reading['at']) {
  const part = at.hit
    ? '№' + (at.hit.index + 1) + ' · ' + (skills[at.hit.type] ?? labels.hit)
    : labels[at.field]
  return [
    at.wave ? 'Волна ' + at.wave : '',
    actor(c, at.charId, at.action),
    actions[at.action] || 'Действие',
    fmt(at.av, 2) + ' AV',
    part,
    at.incoming ? recipientName(c, at.incoming.charId) + (at.incoming.indirect ? ' · перенос' : '') : '',
    at.heal ? '№' + (at.heal.index + 1) + ' · ' + recipient(c, at.heal) : '',
    at.target != null ? 'цель ' + (at.target + 1) : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
function number(text: string) {
  if (!/^(?:\d+|\d{1,3}(?:[ \u00a0\u202f]\d{3})+)(?:[.,]\d+)?$/u.test(text.trim())) return null
  const n = Number(text.replace(/\s/g, '').replace(',', '.'))
  return Number.isFinite(n) ? n : null
}
function valueLabel(value: number) {
  return value !== 0 && Math.abs(value) < 0.0001 ? value.toExponential(2).replace('.', ',') : fmt(value, 4)
}
function Difference({ result }: { result: Outcome }) {
  const { status, delta, relative } = result
  if (status === 'missing') return <b className="bad">Действие или показатель отсутствует</b>
  if (delta == null) return <b className="bad">Момент или состав действия изменился</b>
  return (
    <div className="inline wrap spread">
      <strong className={status === 'pass' ? 'good' : 'bad'}>
        {status === 'pass' ? 'В пределах допуска' : 'За пределами допуска'}
      </strong>
      <span className="num">
        {delta > 0 ? '+' : ''}
        {valueLabel(delta)}
        {relative != null && Number.isFinite(relative * 100)
          ? ' (' + (relative > 0 ? '+' : '') + valueLabel(relative * 100) + '%)'
          : ''}
      </span>
    </div>
  )
}
function Form({
  c,
  r,
  start,
  add,
  receipt,
}: {
  c: Catalog
  r: Report
  start: number
  add: (item: Reading) => void
  receipt: Receipt
}) {
  const [index, pick] = useState(start)
  const defaultField = (index: number) =>
    r.timeline[index]?.incoming?.[0]?.energyAfter != null ? 'incoming-0-energyAfter' : 'damage'
  const [measure, select] = useState(() => defaultField(start))
  const [position, choose] = useState('')
  const [text, setText] = useState('')
  const [limit, setLimit] = useState('1')
  const [note, setNote] = useState('')
  const event = r.timeline[index]
  const observed = number(text)
  const tolerance = number(limit)
  const input = useRef<HTMLInputElement>(null)
  if (!event)
    return (
      <Notice>
        В этом бою пока нет действий. Увеличьте длительность расчёта или проверьте готовый файл ниже.
      </Notice>
    )
  const hit = measure.startsWith('hit-') ? Number(measure.slice(4)) : undefined
  const recovery = measure.startsWith('heal-') ? measure.split('-') : null
  const heal = recovery ? Number(recovery[1]) : undefined
  const victim = measure.startsWith('incoming-') ? measure.split('-') : null
  const incoming = victim ? Number(victim[1]) : undefined
  const field = hit != null ? 'hit' : ((recovery?.[2] ?? victim?.[2] ?? measure) as Field)
  const targetable = field === 'hit' || field === 'damage' || field === 'toughness'
  const target = targetable && position !== '' ? Number(position) : undefined
  const at = capture(r, index, { field, target, hit, heal, incoming }) as Reading['at']
  const reading = {
    at,
    observed: observed ?? 0,
    tolerance: tolerance ?? 0,
    ...(note.trim() ? { note: note.trim() } : {}),
  }
  const [result] = compareReadings(r, [reading])
  const valid = observed != null && tolerance != null && result.value != null
  function metric(next: string) {
    select(next)
    setLimit(
      next === 'damage' || next.startsWith('hit-') || next.startsWith('heal-') || next.startsWith('incoming-')
        ? '1'
        : '0',
    )
    setText('')
    choose('')
  }
  const invalid = (s: string) => !!s && number(s) == null
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        if (!valid) return
        add(reading)
        setText('')
        setNote('')
        input.current?.focus()
      }}
    >
      <label>
        Действие в хронологии
        <select
          aria-label="Действие в хронологии"
          value={index}
          onChange={(e) => {
            pick(+e.target.value)
            metric(defaultField(+e.target.value))
          }}
        >
          {r.timeline.map((e, i) => (
            <option key={i} value={i}>
              {i + 1} · {e.wave && 'Волна ' + e.wave + ' · '}
              {fmt(e.av, 2)} AV · {e.incoming && e.actor ? e.actor : actor(c, e.charId, e.action)} ·{' '}
              {e.incoming && e.skillName ? e.skillName : (actions[e.action] ?? e.skillName ?? 'Действие')}
            </option>
          ))}
        </select>
      </label>
      <label>
        Показатель
        <select aria-label="Показатель" value={measure} onChange={(e) => metric(e.target.value)}>
          {(
            ['damage', 'av', 'energy', 'sp', 'toughness', 'punchline', 'memCharge', 'stageCharge'] as const
          ).map(
            (m) =>
              event[m] != null && (
                <option key={m} value={m}>
                  {labels[m]}
                </option>
              ),
          )}
          {event.incoming?.map((h, i) => (
            <optgroup
              key={'incoming-' + i}
              label={'Получатель · ' + recipientName(c, h.charId) + (h.indirect ? ' · перенос' : '')}
            >
              {incomingFields.map((field) =>
                incomingValue(h, field) == null ? null : (
                  <option key={field} value={'incoming-' + i + '-' + field}>
                    {labels[field]} · {recipientName(c, h.charId)}
                    {h.indirect ? ' · перенос' : ''}
                  </option>
                ),
              )}
            </optgroup>
          ))}
          {event.heals?.map((h, i) => (
            <optgroup key={i} label={'Лечение №' + (i + 1) + ' · ' + recipient(c, h)}>
              {healingFields.map((field) => (
                <option key={field} value={'heal-' + i + '-' + field}>
                  {labels[field]} · {recipient(c, h)} · №{i + 1}
                </option>
              ))}
            </optgroup>
          ))}
          {event.hits.length > 0 && (
            <optgroup label="Состав урона">
              {event.hits.map((h, i) => (
                <option key={i} value={'hit-' + i}>
                  №{i + 1} · {h.charId ? actor(c, h.charId, event.action) + ' · ' : ''}
                  {skills[h.type] ?? labels.hit} · {fmt(h.damage, 1)}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      {targetable && event.targetDamage && (
        <label>
          Цель замера
          <select
            value={position}
            onChange={(e) => {
              choose(e.target.value)
              setText('')
            }}
          >
            <option value="">{field === 'toughness' ? 'Основная цель' : 'Все цели'}</option>
            {event.targetDamage.map(
              (_, i) =>
                (!event.wave || event.wave === r.byTarget[i].wave) && (
                  <option key={i} value={i}>
                    Цель {i + 1}
                    {r.byTarget[i].name ? ' · ' + r.byTarget[i].name : ''}
                  </option>
                ),
            )}
          </select>
        </label>
      )}
      <div className="reading-inputs">
        <label>
          Число в игре
          <input
            ref={input}
            inputMode="decimal"
            placeholder="Например, 2546"
            value={text}
            maxLength={40}
            aria-invalid={invalid(text)}
            onChange={(e) => setText(e.target.value)}
          />
        </label>
        <label>
          Допуск ±
          <input
            inputMode="decimal"
            value={limit}
            maxLength={40}
            aria-invalid={invalid(limit)}
            onChange={(e) => setLimit(e.target.value)}
          />
        </label>
      </div>
      {(invalid(text) || invalid(limit)) && (
        <small className="bad">Введите число от нуля. Дробную часть отделите запятой или точкой.</small>
      )}
      <div className="reading-outcome" aria-live="polite">
        <div className="inline spread wrap">
          <span>Расчёт</span>
          <b className="num" data-testid="reading-value">
            {result.value != null ? valueLabel(result.value) : '—'}
          </b>
        </div>
        {valid && <Difference result={result} />}
        <small>Разница = расчёт − игра, до округления.</small>
      </div>
      {r.critSample && r.search.index == null && (field === 'hit' || field === 'damage') && (
        <small>Урон усреднён по критам. Для проверки одного удара выберите подходящий режим критов.</small>
      )}
      <details className="reading-receipt" key={index}>
        <summary>Раскрыть действие</summary>
        {receipt(event)}
      </details>
      <label>
        Комментарий
        <input
          placeholder="Условия, источник или номер кадра"
          value={note}
          maxLength={240}
          onChange={(e) => setNote(e.target.value)}
        />
      </label>
      <button className="primary" disabled={!valid}>
        <Plus />
        Добавить замер
      </button>
    </form>
  )
}

function loadLibrary(c: Catalog): SetFile[] {
  try {
    const records: unknown = JSON.parse(localStorage.getItem(key) || '[]')
    if (!Array.isArray(records)) return []
    return records.flatMap((file) => {
      try {
        return [readSet(file, c)]
      } catch {
        return []
      }
    })
  } catch {
    return []
  }
}
function bookId(data: Pick<SetFile, 'model' | 'profile' | 'attempt'>) {
  return JSON.stringify([data.model, data.profile, data.attempt])
}
function readingsName(file: SetFile, c: Catalog) {
  const owner = hero(c, file.profile.team[0].charId).name
  return (
    owner +
    ' · ' +
    file.profile.enemy.name +
    ' · ' +
    file.model +
    (file.attempt ? ' · бой №' + (file.attempt.index + 1) + ' / ' + file.attempt.seed : '')
  )
}
function download(data: SetFile) {
  writeFile('railcraft-observations-' + data.profile.team[0].charId, data)
}
type Props = {
  c: Catalog
  p: Profile
  report: Report
  start: number
  close: () => void
  receipt: Receipt
}
export function ObservationBook({ c, p, report, start, close, receipt }: Props) {
  const [library, setLibrary] = useState(() => loadLibrary(c))
  const [preview, view] = useState<{ file: SetFile; r: Report }>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const task = useRef<AbortController | null>(null)
  const upload = useRef<HTMLInputElement>(null)
  useEffect(() => () => task.current?.abort(), [])
  const id = useMemo(
    () =>
      bookId({
        model: report.model,
        profile: validateProfile(p, c),
        attempt:
          report.search.index != null ? { seed: report.search.seed!, index: report.search.index } : undefined,
      }),
    [report, p, c],
  )
  const current = library.find((f) => bookId(f) === id)
  const others = library.filter((f) => f !== current)
  const data = preview?.file ?? current
  const r = preview?.r ?? report
  const items = data?.readings ?? []
  const results = useMemo(() => compareReadings(r, items), [r, data])
  function persist(files: SetFile[]) {
    setLibrary(files)
    try {
      localStorage.setItem(key, JSON.stringify(files))
      setError('')
    } catch {
      setError('Хранилище браузера недоступно. Скачайте замеры перед закрытием.')
    }
  }
  function change(next: Reading[]) {
    persist(next.length ? [observationSet(report, validateProfile(p, c), next), ...others] : others)
  }
  async function rerun(source: SetFile | File) {
    const controller = new AbortController()
    task.current?.abort()
    task.current = controller
    setBusy(true)
    setError('')
    try {
      let file: SetFile
      if (source instanceof File) {
        if (source.size > 8 * 1024 * 1024) throw new Error('Файл замеров превышает 8 МБ.')
        file = readSet(JSON.parse((await source.text()).replace(/^\uFEFF/, '')), c)
      } else file = source
      if (controller.signal.aborted) return
      const r = file.attempt
        ? await request<Report>('attempt', { profile: file.profile, ...file.attempt }, controller.signal)
        : await request<Report>('simulate', { profile: file.profile }, controller.signal)
      if (!controller.signal.aborted) view({ file, r })
    } catch (e) {
      if (!controller.signal.aborted)
        setError(
          e instanceof SyntaxError ? 'Не удалось прочитать JSON. Проверьте файл замеров.' : errorText(e),
        )
    } finally {
      if (task.current === controller) {
        task.current = null
        setBusy(false)
      }
    }
  }
  return (
    <Modal title="Сверка с игрой" close={close} wide>
      <div className="modal-content stack observations">
        <div className="inline spread wrap">
          <b>
            {preview
              ? 'Повторный расчёт'
              : r.search.index != null
                ? 'Бой №' + (r.search.index + 1) + ' · ' + r.search.seed
                : 'Текущий расчёт'}
          </b>
          {preview ? (
            <button
              className="link"
              onClick={() => {
                view(undefined)
                setError('')
              }}
            >
              К своим замерам
            </button>
          ) : (
            <button className="link" disabled={busy} onClick={() => upload.current?.click()}>
              <Upload />
              Открыть замеры
            </button>
          )}
          <input
            hidden
            ref={upload}
            type="file"
            accept=".json,application/json"
            aria-label="Файл замеров"
            onChange={(e) => {
              const file = e.target.files?.[0]
              e.target.value = ''
              if (file) void rerun(file)
            }}
          />
        </div>
        {error && <Notice alert>{error}</Notice>}
        {busy && <small role="status">Повторяем бой из файла…</small>}
        {preview ? (
          <>
            <span>{readingsName(preview.file, c)}</span>
            {r.model !== preview.file.model && (
              <Notice>
                Файл создан в модели {preview.file.model}. Пересчёт выполнен в {r.model}.
              </Notice>
            )}
            <small>Данные введены вручную. Файл не меняет текущий отряд и ваши замеры.</small>
          </>
        ) : (
          <>
            <div>
              <small>Перенесите число с экрана боя. Замеры остаются в этом браузере.</small>
              <div className="inline wrap spread check-example">
                <button className="link" disabled={busy} onClick={() => void rerun(readSet(example, c))}>
                  Проверить пример Лочи
                </button>
                <a
                  className="link"
                  href="https://wikiwiki.jp/star-rail/コメント/ダメージ計算式"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Замеры игрока
                </a>
              </div>
            </div>
            {others.length > 0 && (
              <details className="reading-archive">
                <summary>Другие бои с замерами · {others.length}</summary>
                {others.map((f, i) => (
                  <div key={i} className="inline wrap spread">
                    <button className="link" disabled={busy} onClick={() => void rerun(f)}>
                      <RotateCcw />
                      {readingsName(f, c)}
                    </button>
                    <button
                      className="icon"
                      aria-label={'Удалить набор ' + (i + 1)}
                      onClick={() => persist(library.filter((item) => item !== f))}
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))}
              </details>
            )}
            <Form c={c} r={r} start={start} receipt={receipt} add={(row) => change([...items, row])} />
          </>
        )}
        {data && (
          <section className="reading-list stack" aria-label="Список замеров">
            <div className="inline spread wrap">
              <h3>
                Совпало {results.filter((x) => x.status === 'pass').length} из {results.length}
              </h3>
              <button className="link" onClick={() => download(data)}>
                <Download />
                Скачать замеры
              </button>
            </div>
            {items.map((item, i) => {
              const result = results[i]
              const event = result.index != null ? r.timeline[result.index] : null
              return (
                <article key={i} className="reading-outcome">
                  <div className="reading-head">
                    <b>
                      {i + 1}. {display(c, item.at)}
                    </b>
                    {!preview && (
                      <button
                        className="icon"
                        aria-label={'Удалить замер ' + (i + 1)}
                        onClick={() => change(items.filter((_, j) => i !== j))}
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                  <span>
                    В игре {valueLabel(item.observed)} ± {valueLabel(item.tolerance)}
                    {result.value != null ? ' · расчёт ' + valueLabel(result.value) : ''}
                  </span>
                  <Difference result={result} />
                  {item.note && <small>{item.note}</small>}
                  {event && (
                    <details className="reading-receipt">
                      <summary>Действие в расчёте · {fmt(event.av, 2)} AV</summary>
                      {receipt(event)}
                    </details>
                  )}
                </article>
              )
            })}
            <small>
              В JSON есть профиль отряда, условия боя и ваши комментарии. Для повтора в расчёт передаются
              только профиль и параметры попытки.
            </small>
          </section>
        )}
      </div>
    </Modal>
  )
}
