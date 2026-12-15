import { ahaBases, ahaChoices, ahaEquipped } from '../shared/aha.js'
import { fmt, type Profile, type Report } from './domain'
export type Aha = NonNullable<Profile['options']['aha']>

export function AhaSettings({
  team,
  choice = 'off',
  set,
}: {
  team?: Profile['team']
  choice?: Aha
  set: (v: Aha) => void
}) {
  const member = team?.find((m) => m.charId === '1511')
  const value = member ? ahaEquipped(member.lightcone) : choice
  return (
    <div className="stack">
      <label className="field">
        Глобальный эффект Ахи
        <select
          value={value}
          aria-label="Глобальный эффект Ахи"
          disabled={!!member}
          onChange={(e) => set(e.target.value as Aha)}
        >
          {ahaChoices.map((v) => (
            <option value={v} key={v}>
              {v === 'off'
                ? 'Выкл. или нет героя'
                : v === 'owned'
                  ? 'Активен без сигнатуры'
                  : 'Активен с сигнатурой ' + v}{' '}
              · {ahaBases[v]} ск.
            </option>
          ))}
        </select>
      </label>
      <small>
        {member
          ? 'Аха в команде. Базовая скорость Момента определяется его конусом. Настройка вне отряда сохраняется.'
          : 'Для отряда Радости без Ахи. Укажите ранг сигнатуры, надетой на Аху. Сканер и витрина не сообщают, включён ли глобальный эффект в игре.'}
      </small>
    </div>
  )
}
export function AhaSummary({ r }: { r: Report }) {
  if (!r.aha) return null
  const { base, speed, source } = r.aha
  const regular = r.timeline.filter((e) => e.action === 'AHA' && !e.fixedMoment)
  const extra = r.timeline.filter((e) => e.action === 'AHA' && e.fixedMoment)
  return (
    <details className="expand" data-testid="aha-speed">
      <summary>Момент Ахи · {fmt(speed, 2)} ск. на старте</summary>
      <p>
        База {base} ·{' '}
        {{ account: 'глобальный эффект', default: 'без глобального эффекта', party: 'Аха в отряде' }[source]}.
        Прибавка от героев и эффектов · {fmt(speed - base, 2)}. Скорость может меняться в бою.
      </p>
      <p>
        По шкале действий · {regular.length}
        {regular.length > 0 ? ' · первый на ' + fmt(regular[0].av, 2) + ' AV' : ''}. Дополнительных ·{' '}
        {extra.length}.
      </p>
    </details>
  )
}
