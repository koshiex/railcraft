import { rankText } from '../shared/affinitive.js'
import { type Catalog, type Member, hero } from './domain'
import { type ConeOptions, type SetMode, type SetOptions, type UpgradeRange, setChoices } from './loadouts'
import { Check, Notice, Segments } from './ui'

type UpgradeProps = {
  m: Member
  c: Catalog
  range: UpgradeRange
  available: boolean
  onChange: (v: UpgradeRange) => void
}
export function UpgradeSearch({ m, c, range, available, onChange }: UpgradeProps) {
  const char = hero(c, m.charId)
  return (
    <>
      <p>
        За один бой меняем один параметр героя. Сравним доступные уровни умений, отдельные малые следы,
        эйдолоны и наложения текущего конуса. Для конуса ниже 80-го уровня отдельно проверим полную прокачку.
      </p>
      <Segments choices={{ next: 'На один уровень', all: 'Все уровни' }} value={range} onChange={onChange} />
      <small>
        {char.name} · Ур. {m.level ?? 80} · {rankText(m)} ·{' '}
        {m.lightcone ? 'S' + m.lightcone.superimposition : 'Без конуса'} · Умения{' '}
        {Object.values(m.skillLevels).join(' / ')} · Малые следы {10 - (m.inactiveTraces?.length ?? 0)}/10
      </small>
      {range === 'all' && (
        <small>
          Каждый результат сравнивается с текущим уровнем. Например, переход от E0 до E3 включает E1 и E2.
        </small>
      )}
      {!available && (
        <Notice>
          Все доступные уровни уже открыты. Можно проверить другой конус в разделе «Световой конус».
        </Notice>
      )}
      <small>
        Рейтинг учитывает урон отряда. Защитные эффекты, добивания и часть особых условий могут не повлиять на
        результат.{' '}
        {char.guide && (
          <a href={char.guide} target="_blank" rel="noreferrer">
            Условия умений на Prydwen
          </a>
        )}
      </small>
    </>
  )
}

type SetProps = {
  m: Member
  c: Catalog
  mode: SetMode
  setMode: (mode: SetMode) => void
  options: SetOptions
  onChange: (next: SetOptions) => void
}
export function SetSearch({ m, c, mode, setMode, options, onChange }: SetProps) {
  const r = m.relics
  if (!r || 'items' in r)
    return (
      <Notice>
        Для проверки бонусов выберите ручную сборку в настройках героя. Подбор реальных предметов доступен на
        вкладке «Из моих вещей».
      </Notice>
    )
  const all = setChoices(c)
  const groups = (['cavern', 'planar'] as const).filter((k) =>
    k === 'cavern' ? mode !== 'planar' : ['planar', 'both'].includes(mode),
  )
  return (
    <div className="stack">
      <p>
        Меняем только бонусы комплектов. Уровни, основные и дополнительные характеристики во всех вариантах
        одинаковые.
      </p>
      <label className="field">
        Что сравнить
        <select aria-label="Что сравнить" value={mode} onChange={(e) => setMode(e.target.value as SetMode)}>
          <option value="cavern">Пещерные · 4 предмета</option>
          <option value="split">Пещерные · 2 + 2</option>
          <option value="planar">Планарные украшения</option>
          <option value="both">Пещерные и планарные · 4 + 2</option>
        </select>
      </label>
      {groups.map((k) => {
        const ids = options[k]
        const set = (v: string[]) => onChange({ ...options, [k]: v })
        return (
          <details key={k} className="expand">
            <summary>
              {k === 'cavern' ? 'Пещерные' : 'Планарные'} · {ids.length} из {all[k].length}
            </summary>
            <div className="inline wrap">
              <button className="link" onClick={() => set(all[k])}>
                Выбрать все
              </button>
              <button className="link" onClick={() => set([])}>
                Снять выбор
              </button>
            </div>
            <div className="fields two set-list">
              {c.relics
                .filter((s) => s.kind === k)
                .map((s) => (
                  <Check
                    key={s.id}
                    label={s.name}
                    checked={ids.includes(s.id)}
                    onChange={(v) => set(v ? [...ids, s.id] : ids.filter((id) => id !== s.id))}
                  />
                ))}
            </div>
          </details>
        )
      })}
      {mode === 'split' && options.cavern.length < 2 && (
        <Notice>Для сочетания 2 + 2 выберите хотя бы два разных комплекта.</Notice>
      )}
      <small>
        Учитываем срабатывания в бою. Эффекты на победу над противником не срабатывают на бессмертной цели.
        Для щитов и контратак задайте атаки противника.
      </small>
    </div>
  )
}
type ConeProps = {
  m: Member
  c: Catalog
  available: boolean
  options: ConeOptions
  onChange: (o: ConeOptions) => void
}
export function ConeSearch({ m, c, available, options, onChange }: ConeProps) {
  const mine = options.source === 'inventory'
  function change(next: Partial<ConeOptions>) {
    onChange({ ...options, ...next })
  }
  return (
    <>
      <Segments
        choices={{ catalog: 'Все конусы', inventory: 'Из инвентаря' }}
        value={options.source}
        onChange={(source) => change({ source })}
      />
      <p>
        Исходный конус сохраняет свой уровень и наложение.{' '}
        {mine
          ? 'Наложения и уровни берутся из файла. Копии союзников зарезервированы.'
          : 'У конусов из каталога уровень 80/80. Наложение можно выбрать.'}
      </p>
      {mine && !available ? (
        <Notice>Загрузите JSON инвентаря с конусами через «Импорт».</Notice>
      ) : (
        <>
          <div className="fields two">
            <label className="field">
              Редкость
              <select
                aria-label="Редкость"
                value={options.rarity}
                onChange={(e) => change({ rarity: +e.target.value })}
              >
                <option value={0}>Любая</option>
                {[5, 4, 3].map((n) => (
                  <option key={n} value={n}>
                    {n}★
                  </option>
                ))}
              </select>
            </label>
            {!mine && (
              <label className="field">
                Наложение для сравнения
                <select
                  aria-label="Наложение для сравнения"
                  value={options.rank}
                  onChange={(e) => change({ rank: +e.target.value })}
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n} value={n}>
                      S{n}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {mine && (
            <>
              <Check
                label="Считать конусы из инвентаря на уровне 80/80"
                checked={!!options.maxLevel}
                onChange={(maxLevel) => change({ maxLevel })}
              />
              <Check
                label="Включить заблокированные конусы"
                checked={!!options.locked}
                onChange={(locked) => change({ locked })}
              />
              <Check
                label="Взять конусы у других героев"
                checked={!!options.borrow}
                onChange={(borrow) => change({ borrow })}
              />
              <small>
                Конусы, надетые на героя «{hero(c, m.charId).name}», доступны независимо от блокировки. Копии
                с одинаковым наложением и уровнем считаются один раз. Неоднозначные привязки считаются
                занятыми у других героев.
              </small>
            </>
          )}
        </>
      )}
      <small>Условия части пассивов приближённые. В рейтинге приведены пояснения по каждому конусу.</small>
    </>
  )
}
