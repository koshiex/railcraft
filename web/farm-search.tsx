import { MAINS, SLOTS, SUB_STATS } from '../shared/inventory.js'
import { type Member, type Catalog, setName, slots, stats } from './domain'
import { type FarmOptions, type Farm, slotKind, patterns, distributions } from './farming'
import { Notice, Segments } from './ui'

type Props = { m: Member; c: Catalog; options: FarmOptions; onChange: (v: FarmOptions) => void }
const names = {
  crit: 'Крит и атака',
  break: 'Пробитие',
  dot: 'Периодический урон',
  support: 'Поддержка',
  hp: 'Урон от HP',
  def: 'Урон от защиты',
}

export function FarmRewards({ farm, c }: { farm: Farm; c: Catalog }) {
  return (
    <small className="farm-rewards">
      {farm.kind === 'cavern' ? 'Пещера коррозии' : 'Извлечение украшений'} · {farm.power} ед. энергии
      Освоения
      <span>Оба набора · {farm.sets.map((id) => setName(c, id)).join(' / ')}</span>
    </small>
  )
}

export function FarmSearch({ m, c, options: o, onChange }: Props) {
  const r = m.relics
  if (!r) return <Notice>Сначала наденьте реликвии в настройках героя или загрузите инвентарь.</Notice>
  const hasItems = 'items' in r
  const change = (v: Partial<FarmOptions>) => onChange({ ...o, ...v })
  const list = c.farms.filter((f) => o.kind === 'all' || o.kind === f.kind)
  const source = list.find((f) => f.id === o.source)
  const kind = source?.kind ?? o.kind
  const available = SLOTS.filter((k) => kind === 'all' || slotKind(k) === kind)
  const priority = (i: number, next: string) => {
    const values = o.priority.slice()
    const origin = values.indexOf(next)
    if (origin >= 0) values[origin] = values[i]
    values[i] = next
    change({ priority: values })
  }
  const preset = Object.entries(patterns).find(([, v]) => v.join() === o.priority.join())?.[0] ?? ''
  const slot = o.slot
  const single = o.mode === 'piece'
  return (
    <>
      <div>
        <h3>{single ? 'Замена одной реликвии' : 'Смена бонуса комплекта'}</h3>
        <p>
          {single
            ? 'В каждом варианте меняем одну вещь на виртуальную 5★ +15. Пять других остаются прежними.'
            : 'Сравним четыре пещерные реликвии или пару украшений. Меняется только комплект, характеристики предметов сохраняются.'}
        </p>
        {!hasItems && (
          <small>
            Для сравнения по одной вещи нужны шесть отдельных реликвий. Нажмите «Собрать по предметам» в
            настройках героя или загрузите вещи из Scanner или витрины.
          </small>
        )}
      </div>
      {hasItems && (
        <Segments
          choices={{ set: 'Комплект', piece: 'Одна вещь' }}
          value={o.mode}
          onChange={(mode) => change({ mode })}
        />
      )}
      <Segments
        choices={{ all: 'Все', cavern: 'Пещеры', planar: 'Извлечение' }}
        value={o.kind}
        onChange={(kind) => change({ kind, source: '', slot: '', main: '' })}
      />
      <div className="fields farm-fields">
        <label className="field">
          Место добычи
          <select value={o.source} onChange={(e) => change({ source: e.target.value, slot: '', main: '' })}>
            <option value="">Все места · {list.length}</option>
            {list.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
        {single && (
          <>
            <label className="field">
              Слот реликвии
              <select
                value={slot}
                onChange={(e) => change({ slot: e.target.value as FarmOptions['slot'], main: '' })}
              >
                <option value="">Все слоты</option>
                {available.map((k) => (
                  <option key={k} value={k}>
                    {slots[k]}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Основное свойство
              <select disabled={!slot} value={o.main} onChange={(e) => change({ main: e.target.value })}>
                <option value="">Как сейчас</option>
                {slot &&
                  MAINS[slot].map((k) => (
                    <option key={k} value={k}>
                      {stats[k]}
                    </option>
                  ))}
              </select>
            </label>
          </>
        )}
      </div>
      {source && <FarmRewards farm={source} c={c} />}
      {single && (
        <details className="expand scan-fields">
          <summary>Приоритет свойств и усиления</summary>
          <small>
            Берём первые четыре свойства, пропуская основное. Если выбранное свойство уже есть в списке,
            строки поменяются местами.
          </small>
          <div className="fields farm-fields">
            <label className="field">
              Шаблон
              <select
                value={preset}
                onChange={(e) => change({ priority: [...patterns[e.target.value as keyof typeof patterns]] })}
              >
                <option disabled value="">
                  Свой порядок
                </option>
                {Object.entries(names).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Распределение усилений
              <select
                value={o.distribution}
                onChange={(e) => change({ distribution: e.target.value as FarmOptions['distribution'] })}
              >
                {distributions.map((d) => (
                  <option key={d} value={d}>
                    {d.split('').join(' + ')} · {d.split('').reduce((a, n) => a + Number(n), 0)} знач.
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="fields farm-priority">
            {o.priority.map((v, i) => (
              <label className="field" key={i}>
                Приоритет {i + 1}
                <select
                  aria-label={'Приоритет ' + (i + 1)}
                  value={v}
                  onChange={(e) => priority(i, e.target.value)}
                >
                  {SUB_STATS.map((k) => (
                    <option key={k} value={k}>
                      {stats[k]}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          <small>
            Число в каждой позиции включает начальное значение свойства. У реликвии с тремя стартовыми
            свойствами на +15 получается восемь значений, с четырьмя — девять. Каждое значение среднего
            качества.
          </small>
        </details>
      )}
      <small>
        Показан прирост при заданных свойствах. Вероятность выпадения и число заходов не оцениваются.{' '}
        <a href="https://www.prydwen.gg/star-rail/guides/relic-stats/" target="_blank" rel="noreferrer">
          Правила реликвий на Prydwen
        </a>
      </small>
    </>
  )
}
