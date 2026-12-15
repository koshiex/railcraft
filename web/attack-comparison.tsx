import { useEffect, useRef, useState } from 'react'
import {
  request,
  fmt,
  percent,
  hero,
  errorText,
  lethalText,
  type Catalog,
  type Profile,
  type Report,
} from './domain'
import { attackMode, setAttackMode } from '../shared/attack-mode.js'
import { hasScriptedAttacks } from '../shared/formation.js'
import { firstLethal, rankingScore } from '../shared/objective.js'
import { Notice } from './ui'

const count = (r: Report, id?: string) =>
  r.timeline.filter((e) => e.action === 'Q' && (!id || e.charId === id)).length
const first = (r: Report, id: string) => {
  const ult = r.timeline.find((e) => e.action === 'Q' && e.charId === id)
  return ult ? fmt(ult.av, 2) + ' AV' : '—'
}
const pair = (a: string | number, b: string | number) => a + ' → ' + b

function Comparison({ c, on, off }: { c: Catalog; on: Report; off: Report }) {
  const score = rankingScore(on),
    baseline = rankingScore(off)
  const delta = baseline ? (score - baseline) / baseline : null
  const fatal = firstLethal(on.byMember)
  return (
    <>
      <small>
        Без атак → с атаками. Ротация пересчитана для тех же героев, сборок и правил. Разница включает
        контроль, вызов подкреплений и реакции.
      </small>
      <div className="attack-grid">
        <div className="attack-row">
          <small>
            {on.reinforcements?.finite
              ? 'Снято HP основных целей'
              : on.reinforcements
                ? 'Полезный урон'
                : 'Урон отряда'}
          </small>
          <strong>{pair(fmt(baseline), fmt(score))}</strong>
          {delta != null && (
            <small>
              {delta > 0 ? '+' : ''}
              {percent(delta, 2)}
            </small>
          )}
          {(on.reachedAt != null || off.reachedAt != null) && (
            <small>
              Цель ·{' '}
              {pair(
                off.reachedAt == null ? '—' : fmt(off.reachedAt, 2) + ' AV',
                on.reachedAt == null ? '—' : fmt(on.reachedAt, 2) + ' AV',
              )}
            </small>
          )}
        </div>
        <div className="attack-row">
          <small>Сверхспособности отряда</small>
          <strong data-testid="compare-ult">{pair(count(off), count(on))}</strong>
          <small>
            Бонус-атаки ·{' '}
            {pair(
              off.timeline.filter((e) => e.action === 'F').length,
              on.timeline.filter((e) => e.action === 'F').length,
            )}
          </small>
        </div>
        {on.byMember.map((m) => (
          <div className="attack-row" key={m.charId}>
            <div className="inline spread">
              <b>{hero(c, m.charId).name}</b>
              <span className="num">{pair(count(off, m.charId), count(on, m.charId))}</span>
            </div>
            <small>Первая сверхспособность · {pair(first(off, m.charId), first(on, m.charId))}</small>
            <small>Ходы · {pair(off.byMember.find((x) => x.charId === m.charId)?.turns ?? 0, m.turns)}</small>
          </div>
        ))}
      </div>
      {fatal && (
        <small className="bad">
          {lethalText(c, fatal)}.{' '}
          {on.stoppedAt != null ? 'Бой завершён на этом ударе.' : 'После этого результат условный.'}
        </small>
      )}
    </>
  )
}

export function AttackComparison({ p, c, r, stale }: { p: Profile; c: Catalog; r: Report; stale: boolean }) {
  const [other, setOther] = useState<Report>()
  const [busy, setBusy] = useState(false)
  const [shown, show] = useState(false)
  const [error, fail] = useState('')
  const active = useRef<AbortController | null>(null)
  useEffect(() => () => active.current?.abort(), [])
  const enabled = attackMode(p.enemy) !== 'off'
  const enemy = setAttackMode(p.enemy, c, enabled ? 'off' : 'auto')
  if (!p.enemy.incoming && !hasScriptedAttacks(enabled ? p.enemy : enemy)) return null
  async function compare() {
    if (other) {
      show(!shown)
      return
    }
    const controller = new AbortController()
    active.current = controller
    setBusy(true)
    fail('')
    try {
      const result = await request<Report>('simulate', { profile: { ...p, enemy } }, controller.signal)
      if (controller.signal.aborted) return
      if (result.model !== r.model) throw new Error('Версия расчёта изменилась. Обновите основной результат.')
      setOther(result)
      show(true)
    } catch (e) {
      if (!controller.signal.aborted) fail(errorText(e))
    } finally {
      if (!controller.signal.aborted) setBusy(false)
    }
  }
  return (
    <section className="attack-ledger" aria-label="Влияние атак">
      <div className="inline wrap spread">
        <h3>Влияние атак</h3>
        <button className="link" disabled={busy || stale} aria-expanded={shown} onClick={compare}>
          {busy
            ? 'Расчёт…'
            : shown
              ? 'Скрыть сравнение'
              : enabled
                ? 'Сравнить без атак'
                : 'Сравнить с атаками'}
        </button>
      </div>
      {error && <Notice>{error}</Notice>}
      {other && shown && <Comparison c={c} on={enabled ? r : other} off={enabled ? other : r} />}
    </section>
  )
}
