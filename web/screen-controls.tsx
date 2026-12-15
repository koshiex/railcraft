import { fmt } from './domain'
import { Numeric, Notice } from './ui'
import { hasLimits, impossible, type Limits, type Screened } from './screen'

export const unrestricted: Limits = { minimum: {}, maximum: {} }
export function Bounds({ value, onChange }: { value: Limits; onChange: (v: Limits) => void }) {
  const fields = [
    ['speed', 'скорость', 500, 1],
    ['critRate', 'шанс крита', 300, 100],
    ['breakEffect', 'пробитие', 1000, 100],
    ['effectHitRate', 'ШПЭ', 500, 100],
    ['hp', 'HP', 50000, 1],
  ] as const
  return (
    <>
      <details className="expand scan-fields">
        <summary>Ограничения до отбора{hasLimits(value) && ' · включены'}</summary>
        <small>
          Задайте диапазон характеристик героя вне боя. Пустое поле не ограничивает поиск. Учитываются уровни,
          комплекты и постоянные бонусы. Временные усиления в бою сюда не входят.
        </small>
        <div className="fields two" style={{ gridTemplateColumns: 'repeat(2,minmax(0,1fr))' }}>
          {fields.flatMap(([key, label, max, k]) =>
            (['minimum', 'maximum'] as const).map((side) => {
              const v = value[side][key]
              return (
                <Numeric
                  key={side + key}
                  label={(side === 'minimum' ? 'Мин. ' : 'Макс. ') + label}
                  min={0}
                  max={max}
                  step={0.01}
                  unit={k === 100 ? '%' : undefined}
                  hint="Любое"
                  value={v === undefined ? undefined : v * k}
                  onChange={(n) =>
                    onChange({
                      ...value,
                      [side]: { ...value[side], [key]: n === undefined ? undefined : n / k },
                    })
                  }
                />
              )
            }),
          )}
        </div>
        <small>
          ШПЭ — шанс попадания эффектов. Пороги проверяются без округления. Для скрытых десятых скорости
          используется выбранное при импорте значение.
        </small>
        <button className="link" onClick={() => onChange(unrestricted)}>
          Сбросить пороги
        </button>
      </details>
      {impossible(value) && <Notice alert>Минимум больше максимума. Уточните границы перед поиском.</Notice>}
    </>
  )
}
export function ScreenResult({ result, count }: { result: Screened; count: number }) {
  const { checked, passed, incomplete, byScore } = result
  return (
    <Notice alert={incomplete}>
      <div data-testid="screen-result">
        <b>
          Проверено {fmt(checked)} сборок · подходит {fmt(passed)} · в симуляции {fmt(count)}
        </b>
        <div>
          {incomplete
            ? 'Проверена только часть сочетаний. Поиск остановлен на лимите браузера. Уточните наборы или закрепите слоты.'
            : !count
              ? 'Нет сборок в заданных пределах. Измените диапазон или фильтры.'
              : byScore || passed > count
                ? 'Для боя отобраны лучшие по весам. Более сильная в бою сборка может остаться за пределами списка.'
                : 'Все подходящие альтернативы включены.'}
        </div>
        {byScore && (
          <small>Число подходящих показано среди проверенных. Ветки с меньшей суммой весов пропущены.</small>
        )}
      </div>
    </Notice>
  )
}
