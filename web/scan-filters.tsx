import { type Catalog, type Piece, type Inventory, type Row, fmt, percent, slots, stats } from './domain'
import { Check, Numeric, Notice } from './ui'
import { SLOTS, MAINS } from '../shared/inventory.js'
import { Bounds } from './screen-controls'
import { hasLimits, type Limits } from './screen'
import { defaults, type ScanOptions, type Goals, type scanCandidates } from './scan'

type Props = {
  c: Catalog
  inventory: Inventory
  own: Piece[]
  options: ScanOptions
  bounds: Limits
  onBounds: (v: Limits) => void
  scan: ReturnType<typeof scanCandidates>
  onChange: (o: ScanOptions) => void
}
export function QualityOptions() {
  return (
    <>
      <option value="crit">Криты и атака</option>
      <option value="hp">Криты и здоровье</option>
      <option value="def">Криты и защита</option>
      <option value="dot">Атака и попадание эффектов</option>
      <option value="break">Пробитие и скорость</option>
      <option value="speed">Скорость и энергия</option>
      <option value="equipped">Надетые, затем уровень</option>
    </>
  )
}
const toggle = <T,>(values: T[], key: T) =>
  values.includes(key) ? values.filter((x) => x !== key) : [...values, key]
export function ScanFilters({ c, inventory, own, options: o, scan, onChange, bounds, onBounds }: Props) {
  function change(delta: Partial<ScanOptions>) {
    onChange({ ...o, ...delta })
  }
  const ids = new Set(inventory.items.map((x) => x.setId))
  const choices = (kind: string) =>
    c.relics
      .filter((r) => r.kind === kind && ids.has(r.id))
      .map((r) => (
        <option value={r.id} key={r.id}>
          {r.name}
        </option>
      ))
  const fixed = own.map((i) => i.slot)
  return (
    <>
      <div className="fields two">
        <label className="field">
          Предварительный отбор
          <select value={o.quality} onChange={(e) => change({ quality: e.target.value })}>
            <QualityOptions />
          </select>
        </label>
        <label className="field">
          Лимит отбора
          <select value={o.limit} onChange={(e) => change({ limit: +e.target.value })}>
            {[16, 32, 64, 128, 256, 512, 1024].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <label className="field">
          Минимальный уровень
          <select value={o.minLevel} onChange={(e) => change({ minLevel: +e.target.value })}>
            {[0, 3, 6, 9, 12, 15].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      {inventory.configuredCones && (
        <small>
          Fribbels не сообщает о блокировках. Чтобы использовать свободные вещи и менять снаряжение, включите
          заблокированные.
        </small>
      )}
      {inventory.hoyo ? (
        <small>
          В HoYoLAB видны только надетые вещи. Отметки о блокировке недоступны. Вещи других героев можно
          разрешить ниже.
        </small>
      ) : (
        <Check
          label="Включить заблокированные"
          checked={o.locked}
          onChange={(locked) => change({ locked })}
        />
      )}
      <Check
        label="Включить надетые на других героев"
        checked={o.taken}
        onChange={(taken) => change({ taken })}
      />
      {inventory.cones.length > 0 && (
        <Check
          label="Сравнить также конусы из инвентаря"
          checked={o.cones}
          onChange={(cones) => change({ cones })}
        />
      )}
      {o.cones && inventory.cones.some((l) => l.level) && (
        <Check
          label="Считать конусы из инвентаря на уровне 80/80"
          checked={!!o.maxLevel}
          onChange={(maxLevel) => change({ maxLevel })}
        />
      )}
      <Bounds value={bounds} onChange={onBounds} />
      <details className="expand scan-fields">
        <summary>Комплекты и закрепление слотов</summary>
        <small>
          Выберите один набор дважды, чтобы собрать четыре части. Оставьте вторую пару свободной, если
          достаточно двух.
        </small>
        <div className="fields two">
          <label className="field">
            Первая пара
            <select value={o.caves[0]} onChange={(e) => change({ caves: [e.target.value, o.caves[1]] })}>
              <option value="">Любые</option>
              {choices('cavern')}
            </select>
          </label>
          <label className="field">
            Вторая пара
            <select value={o.caves[1]} onChange={(e) => change({ caves: [o.caves[0], e.target.value] })}>
              <option value="">Любые</option>
              {choices('cavern')}
            </select>
          </label>
          <label className="field">
            Планарная пара
            <select value={o.planar} onChange={(e) => change({ planar: e.target.value })}>
              <option value="">Любые</option>
              {choices('planar')}
            </select>
          </label>
        </div>
        {fixed.length > 0 && (
          <>
            <b>Оставить вещи героя из файла</b>
            <div className="chips">
              {fixed.map((slot) => (
                <button
                  key={slot}
                  aria-label={'Закрепить · ' + slots[slot]}
                  aria-pressed={o.pinned.includes(slot)}
                  onClick={() => change({ pinned: toggle(o.pinned, slot) })}
                >
                  {slots[slot]}
                </button>
              ))}
            </div>
          </>
        )}
        <b>Основные характеристики</b>
        <small>Пустой выбор разрешает любые значения для слота.</small>
        {(['body', 'feet', 'sphere', 'rope'] as const).map((k) => (
          <div className="choice-row" key={k}>
            <b>{slots[k]}</b>
            <div className="chips">
              {MAINS[k].map((s) => (
                <button
                  key={s}
                  aria-label={slots[k] + ' · ' + stats[s]}
                  aria-pressed={o.mains[k]?.includes(s) ?? false}
                  onClick={() => change({ mains: { ...o.mains, [k]: toggle(o.mains[k] ?? [], s) } })}
                >
                  {stats[s]}
                </button>
              ))}
            </div>
          </div>
        ))}
        <button className="link" onClick={() => onChange(defaults)}>
          Сбросить фильтры
        </button>
      </details>
      <small>{SLOTS.map((k) => slots[k] + ' ' + scan.bySlot[k]).join(' · ')}</small>
      <Notice>
        Комбинаций после фильтров · {fmt(scan.total)}.{' '}
        {scan.conflicts.length
          ? 'Подбор приостановлен до сверки снаряжения.'
          : scan.total === 0
            ? 'Проверьте наличие вещей для каждого слота и требования к комплектам.'
            : !scan.cones
              ? 'Нет свободной копии подходящего конуса. Измените фильтры или отключите сравнение конусов.'
              : scan.cones > 1024
                ? 'Конусов больше 1 024. Сократите выбор или сравните их на уровне 80/80.'
                : !scan.variants.length
                  ? 'Подходит только текущая сборка. Измените фильтры, чтобы найти альтернативы.'
                  : hasLimits(bounds)
                    ? 'Сначала проверим пороги, затем выберем до ' +
                      scan.pool.limit +
                      ' комплектов по весам. На больших инвентарях поиск ограничен.'
                    : scan.truncated
                      ? 'В бой попадут первые ' +
                        scan.shortlist +
                        ' по сумме выбранных характеристик. Лучший комплект за пределами выборки возможен.'
                      : 'Все альтернативы пройдут симуляцию.'}{' '}
        Исходная сборка считается отдельно. Уже надетые на этого героя доступны независимо от блокировки. Вещи
        остальных участников отряда исключены.
      </Notice>
      {o.cones && (
        <small>
          Комплектов {hasLimits(bounds) ? 'до ' : ''}
          {hasLimits(bounds) ? Math.min(scan.pool.limit, scan.total) : scan.shortlist} × конусов {scan.cones}
          {scan.currentAvailable
            ? ', включая текущий.'
            : '. Текущий конус недоступен с этими фильтрами и оставлен только в исходной сборке.'}{' '}
          Копии союзников зарезервированы. Лимит для всего подбора — 1 024 боя.
          {o.maxLevel &&
            scan.currentAvailable &&
            ' Текущий конус дополнительно сравнивается на надетом уровне.'}
        </small>
      )}
    </>
  )
}

export function MinimumStats({
  goals,
  onChange,
  count,
  total,
}: {
  goals: Goals
  onChange: (g: Goals) => void
  count: number
  total: number
}) {
  const fields = [
    ['speed', 'Скорость от', 500, 1],
    ['critRate', 'Крит. шанс от', 300, 100],
    ['breakEffect', 'Эффект пробития от', 1000, 100],
    ['effectHitRate', 'Шанс попадания от', 500, 100],
    ['hp', 'HP от', 50000, 1],
  ] as const
  return (
    <details className="expand scan-fields">
      <summary>Минимум характеристик до боя</summary>
      <small>
        Фильтр уже рассчитанных вариантов. Сравниваются точные характеристики до боевых усилений. Исходная
        сборка остаётся для сравнения.
      </small>
      <div className="fields three">
        {fields.map(([key, label, max, k]) => (
          <Numeric
            key={key}
            label={label}
            min={0}
            max={max}
            step={0.01}
            unit={k === 100 ? '%' : undefined}
            hint="Любое"
            value={goals[key] === undefined ? undefined : goals[key] * k}
            onChange={(n) => onChange({ ...goals, [key]: n === undefined ? undefined : n / k })}
          />
        ))}
      </div>
      <b role="status">
        Подходит {count} из {total} вариантов
      </b>
    </details>
  )
}
export function PanelSummary({ row }: { row: Row }) {
  return (
    <small>
      Скорость {fmt(row.speed, 2)} · Крит {percent(row.critRate, 2)} · Пробитие {percent(row.breakEffect, 2)}{' '}
      · ШПЭ {percent(row.effectHitRate, 2)} · HP {fmt(row.hp)}
    </small>
  )
}
