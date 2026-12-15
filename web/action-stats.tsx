import { fmt, hero, percent, skills, statValue, stats, type Action, type Catalog } from './domain'

type Details = NonNullable<Action['snapshot']>
const extraStats: Record<string, string> = {
  spdPct: 'Скорость %',
  dmgBonus: 'Бонус урона',
  defIgnore: 'Игнорирование защиты',
  defShred: 'Снижение защиты',
  resShred: 'Снижение сопротивления',
  vuln: 'Уязвимость к урону',
  slow: 'Замедление',
  breakEfficiency: 'Эффективность пробития',
  superBreak: 'Сверхпробитие',
  amplification: 'Усиление',
  trueRatio: 'Доля истинного урона',
}
const label = (stat: string) => {
  if (stats[stat] || extraStats[stat]) return stats[stat] || extraStats[stat]
  const [base, tag] = stat.split('_')
  const name = extraStats[base] || stats[base]
  const target = skills[tag] || stats['dmgBonus_' + tag]
  return target ? name + ' · ' + target : name
}
export function ActionStats({ event, c }: { event: Action; c: Catalog }) {
  const s = event.snapshot
  if (!s) return null
  const keys = (Object.keys(s.stats) as (keyof Details['stats'])[]).filter(
    (k) => ['atk', 'hp', 'def', 'critRate', 'critDmg', 'spd'].includes(k) || s.stats[k] !== 0,
  )
  return (
    <>
      <div>
        <b>{s.memo ? 'Расчёт урона духа памяти' : 'Характеристики в бою'}</b>
        <div className="factor-list">
          <span>
            Очки навыков
            <b>
              {s.sp} → {event.sp}
            </b>
          </span>
          {!!s.squamaUsed && (
            <span>
              Потрачено Чешуй дракона<b>{s.squamaUsed}</b>
            </span>
          )}
          <span>
            Энергия или ресурс
            <b>
              {fmt(s.energy, 2)} → {fmt(event.energy ?? s.energy, 2)}
            </b>
          </span>
          <span>
            Цена сверхспособности<b>{fmt(s.cost, 1)}</b>
          </span>
          <span>
            {s.memo ? 'HP владельца' : 'Текущее HP'}
            <b>
              {percent(s.hpRatio, 1)}
              {s.hpLimit != null && ' · предел ' + percent(s.hpLimit, 1)}
            </b>
          </span>
          {keys.map((k) => (
            <span key={k}>
              {stats[k]}
              <b>{statValue(k, s.stats[k])}</b>
            </span>
          ))}
        </div>
        <small>
          {s.memo
            ? 'В расчёте учтены усиления духа. Энергия, скорость и базовое HP относятся к владельцу. Масштабирование от HP духа учтено в множителях попадания.'
            : 'Характеристики героя перед расчётом действия. Участники совместной атаки могут получать разные бонусы.'}
        </small>
      </div>
      {!!s.effects.length && (
        <details className="modifiers">
          <summary>Активные эффекты · {s.effects.length}</summary>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Источник</th>
                  <th>Эффект</th>
                  <th>Сумма</th>
                  <th>Ходы</th>
                </tr>
              </thead>
              <tbody>
                {s.effects.map((b, i) => (
                  <tr key={i}>
                    <td>{b.source ? hero(c, b.source).name : 'Бой'}</td>
                    <td>
                      {b.enemy ? 'На цели · ' : ''}
                      {label(b.stat)}
                      {b.stacks > 1 ? ' ×' + b.stacks : ''}
                    </td>
                    <td>{statValue(b.stat, b.value)}</td>
                    <td>{b.remaining ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <small>
            Показаны числовые эффекты на герое и цели. Отдельные пассивы включены в характеристики и множители
            ударов.
          </small>
        </details>
      )}
    </>
  )
}
