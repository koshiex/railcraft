import { ArrowUp, Trash2, Plus } from 'lucide-react'
import { conditions } from '../shared/strategy.js'
import { type Member } from './domain'
import { Numeric } from './ui'

type Policy = Member['policy']
type Rule = NonNullable<Policy['rules']>[number]
type When = keyof typeof conditions
export const firstRule: Rule = { when: 'minSP', value: 3, action: 'E' }
export function Priority({
  value,
  edit,
  stages,
}: {
  value: Policy
  edit: (v: Partial<Policy>) => void
  stages: boolean
}) {
  const actions = (
    <>
      <option value="E">{stages ? 'Макс. усиление' : 'Навык'}</option>
      <option value="A">Базовая атака</option>
      {stages &&
        ['A+', 'A++', 'A+++'].map((a, i) => (
          <option key={a} value={a}>
            {a} · {i + 1} ур.
          </option>
        ))}
    </>
  )
  const rules = value.rules ?? [firstRule]
  function change(i: number, v: Partial<Rule>) {
    edit({ rules: rules.with(i, { ...rules[i], ...v }) })
  }
  return (
    <>
      <small>
        На каждом ходу срабатывает первое подходящее правило. Если очков не хватает, герой использует базовую
        атаку. Усиленные формы могут заменить выбранное действие.
      </small>
      <div className="priority-list">
        {rules.map((rule, i) => {
          const condition = conditions[rule.when as When]
          return (
            <div key={i + ':' + rule.when} className="rule">
              <label className="field">
                Правило {i + 1}
                <select
                  aria-label={'Условие ' + (i + 1)}
                  value={rule.when}
                  onChange={(e) => {
                    const when = e.target.value as When
                    change(i, { when, value: conditions[when].start })
                  }}
                >
                  {Object.entries(conditions).map(([key, r]) => (
                    <option value={key} key={key}>
                      {r.label}
                    </option>
                  ))}
                </select>
              </label>
              {condition.max > 0 ? (
                <Numeric
                  label={'Порог ' + (i + 1)}
                  value={rule.value}
                  min={rule.when === 'turn' ? 1 : 0}
                  max={condition.max}
                  onChange={(n) => change(i, { value: n! })}
                />
              ) : (
                <span />
              )}
              <label className="field">
                Действие
                <select
                  aria-label={'Действие ' + (i + 1)}
                  value={rule.action}
                  onChange={(e) => change(i, { action: e.target.value as Rule['action'] })}
                >
                  {actions}
                </select>
              </label>
              <div className="inline">
                <button
                  className="icon"
                  aria-label={'Поднять правило ' + (i + 1)}
                  disabled={!i}
                  onClick={() => edit({ rules: rules.with(i - 1, rule).with(i, rules[i - 1]) })}
                >
                  <ArrowUp />
                </button>
                <button
                  className="icon"
                  aria-label={'Удалить правило ' + (i + 1)}
                  disabled={rules.length === 1}
                  onClick={() => edit({ rules: rules.filter((_, n) => n !== i) })}
                >
                  <Trash2 />
                </button>
              </div>
            </div>
          )
        })}
      </div>
      <div className="fields two">
        <label className="field">
          В остальных случаях
          <select
            value={value.fallback ?? 'A'}
            onChange={(e) => edit({ fallback: e.target.value as Rule['action'] })}
          >
            {actions}
          </select>
        </label>
        <button
          className="ghost add-rule"
          disabled={rules.length >= 8}
          onClick={() => edit({ rules: [...rules, firstRule] })}
        >
          <Plus />
          Добавить правило
        </button>
      </div>
      {rules.some((r) => r.when === 'noBuff') && (
        <small>
          Проверяется союзник из поля «Цель усилений». Учитываются временные эффекты этого героя с
          положительным значением и ограниченным сроком. Они могут исходить и от экипировки.
        </small>
      )}
    </>
  )
}
