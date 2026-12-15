import { cycleIndex, rankingScore } from '../shared/objective.js'
import { actions, fmt, percent, type Report } from './domain'

export function timeLabel(av: number | null | undefined, spent?: number | null) {
  return av == null
    ? 'Цель не достигнута'
    : fmt(av, 2) + ' AV · ' + (spent != null ? 'потрачено циклов ' + spent : 'цикл ' + (cycleIndex(av) + 1))
}

export function Goal({ target, r }: { target?: number; r: Report }) {
  const waves = r.reinforcements
  if (waves)
    return (
      <div
        className="goal-result stack"
        role="group"
        aria-label={waves.finite ? 'До последнего добивания' : 'Победы над подкреплениями'}
      >
        <div className="inline spread wrap">
          <span>
            Побеждено · {waves.defeats} из {waves.goal}
          </span>
          <b>{timeLabel(r.reachedAt, r.spentCycles)}</b>
        </div>
        <div className="inline spread wrap">
          <b>Снято HP · {fmt(waves.effective, 1)}</b>
          <small>Сверх HP · {fmt(waves.overkill, 1)}</small>
        </div>
        {waves.continuations != null && (
          <small>
            Дополнительно побеждено форм · {waves.continuations}. Источник отрады засчитан после гибели
            последней формы.
            {waves.omittedHP
              ? ' Из-за нехватки мест запас врагов меньше на ' + fmt(waves.omittedHP, 1) + ' HP.'
              : ''}
          </small>
        )}
        {waves.minionDamage != null &&
          (!waves.continuations || !!waves.minionDamage || !!waves.minionKills) && (
            <small data-testid="minion-score">
              По прислужникам · {fmt(waves.minionDamage, 1)} HP. Побеждено · {waves.minionKills}. Их HP и
              победы не входят в цель боя.
            </small>
          )}
        {waves.copyDamage != null && (
          <small data-testid="copy-score">
            Из них по копиям · {fmt(waves.copyDamage, 1)} HP. Уничтожено · {waves.copyKills}. В зачёт идут
            только потери HP обязательных целей.
          </small>
        )}
        {!!waves.healed && (
          <small data-testid="enemy-healing">
            Восстановлено боссом · {fmt(waves.healed, 1)} HP. Вычтено из зачёта.
          </small>
        )}
        {!!waves.selfLoss && (
          <small>Другие потери противника · {fmt(waves.selfLoss, 1)} HP. В урон отряда не включено.</small>
        )}
        {!!waves.entryLoss && (
          <small>Долг Радости при появлении · ещё {fmt(waves.entryLoss, 1)} HP вне урона.</small>
        )}
        {waves.finite && rankingScore(r) !== waves.effective && (
          <strong>Всего в зачёт · {fmt(rankingScore(r), 1)} HP</strong>
        )}
        {r.byTarget.some((t) => t.wave === 2) && (
          <small data-testid="wave-switch">
            {r.transition
              ? 'Волна 2 · ' +
                fmt(r.transition.at, 2) +
                ' AV · к началу потрачено циклов ' +
                r.transition.spent +
                '. До следующей границы снова 150 AV.'
              : 'Волна 2 · отряд не дошёл до второй группы.'}
          </small>
        )}
        <small>
          Суммарный урон включает избыток.{' '}
          {waves.finite
            ? 'При подборе сначала учитываются потраченные циклы, затем время в AV и потери HP обязательных целей.'
            : 'При подборе важнее время до цели, затем снятые HP.'}
        </small>
      </div>
    )
  if (!target) return null
  let damage = 0
  const crossing = r.timeline.find((e) => (damage += e.damage) >= target)
  return (
    <div className="inline spread wrap goal-result" role="group" aria-label="Время до цели">
      <span>Цель · {fmt(target)} урона</span>
      <b>{timeLabel(r.reachedAt, r.spentCycles)}</b>
      {crossing && (
        <small>
          {crossing.skillName || actions[crossing.action] || 'Действие'} · накоплено {fmt(damage, 1)}
        </small>
      )}
    </div>
  )
}

type Props = {
  times: (number | null)[]
  spent?: (number | null)[]
  cycles: number
  target?: number
  victories?: number
  open: (index: number) => void
  busy: boolean
}
export function GoalSeries({ times, spent, cycles, target, victories, open, busy }: Props) {
  const success = times.filter((t) => t != null).toSorted((a, b) => a - b)
  const median = success[Math.ceil(success.length / 2) - 1]
  const counts = spent
    ? Array.from({ length: cycles + 1 }, (_, i) => spent.filter((v) => v != null && v <= i).length)
    : Array.from({ length: cycles }, (_, i) => success.filter((t) => cycleIndex(t) <= i).length)
  return (
    <div className="stack">
      <b>Цель · {victories ? 'победить ' + fmt(victories) + ' противников' : fmt(target!) + ' урона'}</b>
      <div className="scroll">
        <table aria-label="Достижение цели по циклам">
          <thead>
            <tr>
              <th>{spent ? 'Потрачено циклов' : 'К концу цикла'}</th>
              <th>Бои</th>
              <th>Доля</th>
            </tr>
          </thead>
          <tbody>
            {counts.map((count, i) => (
              <tr key={i}>
                <td>{spent ? '≤ ' + i : i + 1 + ' · ' + (150 + i * 100) + ' AV'}</td>
                <td>
                  {count} из {times.length}
                </td>
                <td>{percent(count / times.length, 2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {success.length > 0 ? (
        <div className="inline spread wrap">
          <small>Медиана успешных боёв · {fmt(median, 2)} AV</small>
          <button className="ghost" disabled={busy} onClick={() => open(times.indexOf(success[0]))}>
            Самый быстрый бой
          </button>
        </div>
      ) : (
        <small>В этой серии ни одна попытка не достигла цели.</small>
      )}
    </div>
  )
}
