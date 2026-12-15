import { attackInfo, attackPreview, attackStrength } from '../shared/attacks.js'
import { opponentProfile } from '../shared/opponent-profile.js'
import { plans } from '../shared/enemy-plans.js'
import { fmt, type Enemy } from './domain'

type Foe = NonNullable<NonNullable<Enemy['sides']>[number]>
const choices = Object.keys(plans)
  .map(Number)
  .map((id) => ({
    id,
    text:
      attackInfo(id).name +
      ([1005012, 8015021].includes(id) ? ' · Эхо войны' : [1005010, 8015020].includes(id) ? ' · сюжет' : '') +
      ' · ' +
      id,
  }))
  .sort((a, b) => a.text.localeCompare(b.text, 'ru'))

export const targets: Record<string, string> = {
  prepare: 'Подготовка',
  aim: 'Захват цели',
  aggro: 'Одна цель',
  blast: 'Взрыв',
  all: 'По площади',
  first: 'Первый герой',
}
export function AttackPlan({ foe, set, active }: { foe: Foe; set: (v: Foe) => void; active: boolean }) {
  const plan = attackPreview(foe.attackId)
  const base = plan ? opponentProfile(foe) : null
  const average = foe.level > 100 && !(foe.attackGroup === 'hall' && foe.level === 120)
  return (
    <>
      <div className="fields two">
        <label className="field">
          Сценарий противника
          <select
            value={foe.attackId ?? ''}
            aria-label="Сценарий противника"
            onChange={(e) => set({ ...foe, attackId: e.target.value ? +e.target.value : undefined })}
          >
            <option value="">Не атакует</option>
            {choices.map(({ id, text }) => (
              <option key={id} value={id}>
                {text}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Сила атаки
          <select
            disabled={!plan}
            value={foe.attackGroup ?? 'normal'}
            onChange={(e) => set({ ...foe, attackGroup: e.target.value === 'hall' ? 'hall' : undefined })}
          >
            <option value="normal">Обычная сложность</option>
            <option value="hall">Зал забвения</option>
          </select>
        </label>
      </div>
      {base && (
        <div className="stack">
          <small>
            {base.name} · ур. {foe.level} · {fmt(base.spd, 2)} скорости · {fmt(base.maxHp!)} HP · первый ход
            на {fmt(((base.initialAVRatio ?? 1) * 10000) / base.spd, 2)} AV до сдвигов.
          </small>
          <button type="button" className="ghost small" onClick={() => set(base)}>
            Подставить характеристики противника
          </button>
          <small>
            Кнопка заменит параметры выбранной цели, включая HP, уязвимости и защиту. Множители конкретного
            этажа применяются при загрузке волны из Зала.
          </small>
        </div>
      )}
      {plan && !base && <small>Справочные характеристики доступны для уровней 1–100 и 120.</small>}
      {plan && (
        <details className="expand">
          <summary>
            Приёмы и энергия · {average ? '≈ ' : ''}
            {fmt(attackStrength(foe), 2)} АТК{!active ? ' · неактивно' : ''}
          </summary>
          <div className="stack">
            {!active && (
              <small>
                Этот сценарий сработает, если включить атаки по сценарию и снять постоянное пробитие.
              </small>
            )}
            <div className="scroll" role="region" aria-label="Атаки выбранного противника" tabIndex={0}>
              <table aria-label="Приёмы противника">
                <thead>
                  <tr>
                    <th>Приём</th>
                    <th>Цель</th>
                    <th>Энергия</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.moves.map((move, i) => (
                    <tr key={i}>
                      <td>{move.name}</td>
                      <td>
                        {move.bounces
                          ? (move.variable ? 'До ' : '') + move.bounces + ' отск.'
                          : move.split
                            ? 'Делится'
                            : (targets[move.target] ?? 'Особая')}
                      </td>
                      <td>
                        {move.energy ? '+' + fmt(move.energy, 2) : '—'}
                        {move.adjacent != null ? ' / +' + fmt(move.adjacent, 2) : ''}
                        {move.bonus ? ' ×1–2' : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <small>
              Энергия за приём на каждую цель до бонусов восстановления. Для отскоков указан один контакт,
              через дробь — значение для соседей. При смене сценария вручную характеристики сохраняются, пока
              вы не нажали кнопку подстановки.
            </small>
            {plan.note && <small>{plan.note}</small>}
            {average && <small>На этом уровне сила атаки рассчитана приблизительно.</small>}
          </div>
        </details>
      )}
    </>
  )
}
