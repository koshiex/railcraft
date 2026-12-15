import { useEffect, useState } from 'react'
import {
  type Member,
  type Support,
  type Panel,
  type Profile,
  replaceMember,
  request,
  fmt,
  stats,
  percent,
  errorText,
} from './domain'
import { Notice } from './ui'

const fields = ['hp', 'atk', 'def', 'spd'] as const
type Preview = {
  support?: Support
  panel: Panel
  equipped: Panel
  sources: Record<(typeof fields)[number], { base: number; percent: number; flat: number }>
}
type Result = { key: string; data?: Preview; error?: string }
export function usePreview(p: Profile, slot: number, m?: Member) {
  const key = m ? JSON.stringify(replaceMember(p, slot, m)) : null
  const [response, set] = useState<Result>()
  useEffect(() => {
    if (!key) return
    const controller = new AbortController()
    const { signal } = controller
    const timer = setTimeout(async () => {
      try {
        const data = await request<Preview>('panel', { profile: JSON.parse(key), slot }, signal)
        if (!signal.aborted) set({ key, data })
      } catch (e) {
        if (!signal.aborted) set({ key, error: errorText(e) })
      }
    }, 130)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [key, slot])
  return response?.key === key ? response : undefined
}
export function PreviewBar({ value }: { value?: Result }) {
  if (value?.error) return <Notice>{value.error}</Notice>
  const p = value?.data?.panel
  return (
    <div className="preview-stats" aria-label="До начала боя" aria-busy={!p}>
      {fields.map((k) => (
        <span key={k}>
          <small>{stats[k]}</small>
          <b className="num">{p ? fmt(p[k], k === 'spd' ? 3 : 1) : '…'}</b>
        </span>
      ))}
    </div>
  )
}
export function PanelSources({ data }: { data: Preview }) {
  return (
    <details className="expand">
      <summary>Из чего складываются характеристики</summary>
      <p>
        База включает персонажа и конус. Сначала прибавляются проценты от базы, затем фиксированные значения.
        Следы и постоянные бонусы комплектов уже учтены. Последний столбец показывает расчёт до ручного ввода.
      </p>
      <div className="scroll" role="region" aria-label="Источники параметров" tabIndex={0}>
        <table aria-label="Статы от экипировки">
          <thead>
            <tr>
              <th>Стат</th>
              <th>База</th>
              <th>Бонус</th>
              <th>Прибавка</th>
              <th>Итого</th>
            </tr>
          </thead>
          <tbody>
            {fields.map((k) => {
              const row = data.sources[k]
              return (
                <tr key={k}>
                  <td>{stats[k]}</td>
                  <td>{fmt(row.base, 3)}</td>
                  <td>{percent(row.percent, 3)}</td>
                  <td>{fmt(row.flat, 3)}</td>
                  <td>{fmt(data.equipped[k], 3)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </details>
  )
}
