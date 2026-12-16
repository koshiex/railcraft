import { cycleEnd, firstLethal } from '../shared/objective.js'
import {
  dreamWarning,
  fmt,
  hero,
  lethalWarning,
  percent,
  type Catalog,
  type Profile,
  type Report,
} from './domain'
import { cycleText, objectiveTitle } from './labels'
import { Notice } from './ui'

export type BattleSnapshot = { p: Profile; r: Report }

type ChangeProps = BattleSnapshot & {
  current: Profile
  previous?: BattleSnapshot
  stale: boolean
  busy: boolean
  calculate: () => void
  undo: () => void
}

export function CalculationNotice({ p, r, current, previous, stale, busy, calculate, undo }: ChangeProps) {
  if (busy || stale) {
    const cycles = current.battle.cycles
    const duration = (n: number, av: number) => (
      <>
        {cycleText(n)}
        {!current.enemy.nextWave && <span className="previous-av"> ({fmt(av, 2)} AV)</span>}
      </>
    )
    return (
      <div className="calculation-state" role="status">
        <strong className="micro">{busy ? 'Считаем' : 'Прошлый расчёт'}</strong>
        <span>
          {busy ? (
            'Идёт расчёт нового боя. Предыдущий отчёт временно заблокирован.'
          ) : (
            <>
              Показан предыдущий расчёт.{' '}
              {p.battle.cycles !== cycles ? (
                <>
                  {duration(p.battle.cycles, r.totalAV)} → {duration(cycles, cycleEnd(cycles - 1))}. Числа
                  ниже для старых условий.
                </>
              ) : (
                'Отряд или условия боя изменились.'
              )}
            </>
          )}
        </span>
        <div className="rerun">
          <button disabled={busy} onClick={calculate}>
            {busy ? 'Расчёт…' : 'Пересчитать'}
            <span> · {cycleText(cycles)}</span>
          </button>
        </div>
      </div>
    )
  }
  if (!previous) return null
  const before = previous.r
  const av = r.totalAV - before.totalAV
  const damage = r.total - before.total
  const rate = before.dpav > 0 ? (r.dpav - before.dpav) / before.dpav : null
  return (
    <div role="status" className="calculation-state compared">
      <strong className="micro">Пересчитано</strong>
      <span>
        {damage === 0
          ? 'Урон не изменился'
          : 'Урона ' + (damage > 0 ? 'больше' : 'меньше') + ' на ' + fmt(Math.abs(damage))}
        {av !== 0 &&
          ', ' +
            (r.reinforcements ? 'лимит ' : 'бой ') +
            (av > 0 ? 'длиннее' : 'короче') +
            ' на ' +
            fmt(Math.abs(av), 2) +
            ' AV'}
        . Экипировка та же.{' '}
        {!r.reinforcements && (
          <>
            Урон за AV{' '}
            <b className="num">
              {fmt(before.dpav, 1)} → {fmt(r.dpav, 1)}
            </b>
            {rate != null && ' (' + (rate > 0 ? '+' : rate < 0 ? '−' : '') + percent(Math.abs(rate)) + ')'}
          </>
        )}
      </span>
      <button className="ghost" onClick={undo}>
        Вернуть {cycleText(previous.p.battle.cycles)}
      </button>
    </div>
  )
}

export function attackTotals(r: Report) {
  return {
    attacks: r.timeline.filter((e) => e.incoming?.length && !e.enemyMove?.charmed).length,
    credits: r.byMember.reduce((sum, m) => sum + (m.enemyEnergy?.credited ?? 0), 0),
  }
}

function Outcome({ r, p }: BattleSnapshot) {
  const timed = !!r.reinforcements || !!p.battle.targetDamage
  const reached = timed && r.reachedAt != null
  const main = reached
    ? r.spentCycles != null
      ? cycleText(r.spentCycles)
      : fmt(r.reachedAt!, 2) + ' AV'
    : r.reinforcements
      ? fmt(r.reinforcements.defeats) + ' / ' + fmt(r.reinforcements.goal)
      : fmt(r.total)
  const caption = reached
    ? 'до цели' + (r.spentCycles != null ? ' · ' + fmt(r.reachedAt!, 2) + ' AV' : '')
    : r.reinforcements
      ? 'побеждено за ' + cycleText(p.battle.cycles)
      : 'урона отряда за ' + cycleText(p.battle.cycles)
  const bigDamage = !reached && !r.reinforcements
  return (
    <div className="score">
      <h1 className="micro">
        {objectiveTitle(p)}
        <span className="crit-mode">
          {' '}
          ·{' '}
          {p.options.critMode === 'expected'
            ? 'криты по вероятности'
            : p.options.critMode === 'always'
              ? 'каждый удар критический'
              : 'без случайных критов'}
        </span>
        <span className="score-clock">
          {' '}
          · {cycleText(p.battle.cycles)} · {fmt(r.totalAV, 2)} AV
        </span>
      </h1>
      <div
        className="total"
        data-digits={main.length > 12 ? 'long' : main.length > 9 ? 'medium' : 'normal'}
        data-testid={bigDamage ? 'total' : undefined}
      >
        {main}
      </div>
      <div className="score-caption">
        {caption}
        {!reached && <span className="num"> · {fmt(r.totalAV, 2)} AV</span>}
      </div>
      {!bigDamage && (
        <span className="score-damage">
          Урон отряда ·{' '}
          <b className="num" data-testid="total">
            {fmt(r.total)}
          </b>
        </span>
      )}
    </div>
  )
}

type SummaryProps = BattleSnapshot & {
  c: Catalog
  inactive: boolean
  compact: boolean
  inspect: () => void
  defense: () => void
}
export function BattleSummary({ r, p, c, inactive, compact, inspect, defense }: SummaryProps) {
  const { attacks, credits } = attackTotals(r)
  const lethal = firstLethal(r.byMember)
  const risk = r.dreamWipe != null || !!lethal
  const survival =
    r.dreamWipe != null
      ? 'Захват отряда'
      : lethal
        ? 'Не хватило HP'
        : attacks
          ? 'Все герои живы'
          : 'Без входящих атак'
  return (
    <section
      aria-label="Итог"
      className={'battle-kpi' + (inactive ? ' previous' : '') + (compact ? ' compact' : '')}
    >
      <Outcome p={p} r={r} />
      <dl className="score-stats">
        {r.reinforcements ? (
          <div>
            <dt>Побеждено</dt>
            <dd>
              {fmt(r.reinforcements.defeats)} / {fmt(r.reinforcements.goal)}
            </dd>
          </div>
        ) : (
          <div>
            <dt>Урон за 1 AV</dt>
            <dd>{fmt(r.dpav, 1)}</dd>
          </div>
        )}
        <div>
          <dt>Пробития</dt>
          <dd>{r.breaks}</dd>
        </div>
        <div>
          <dt>Атаки противника</dt>
          <dd>
            {attacks > 0 ? (
              <button onClick={inspect} aria-label={'Открыть входящие удары · ' + attacks}>
                {attacks}
              </button>
            ) : (
              0
            )}
          </dd>
        </div>
        <div>
          <dt>Энергия от ударов</dt>
          <dd>+{fmt(credits, 2)}</dd>
        </div>
        <div>
          <dt>Выживание</dt>
          <dd className="survival">
            <button className={risk ? 'danger' : ''} onClick={defense}>
              {survival}
            </button>
          </dd>
        </div>
      </dl>
      {r.dreamWipe != null && <Notice alert>{dreamWarning(r.dreamWipe)}</Notice>}
      {lethal && (
        <div data-testid="lethal">
          <Notice alert>{lethalWarning(c, lethal, r.stoppedAt)}</Notice>
        </div>
      )}
    </section>
  )
}

export function Contribution({ r, c, rotation }: { r: Report; c: Catalog; rotation: () => void }) {
  const parts = r.byMember.map((m) => ({ name: hero(c, m.charId).name, damage: m.damage }))
  if (r.turbulence?.damage) parts.push({ name: 'Эхо тьмы', damage: r.turbulence.damage })
  const ranking = [...parts].sort((a, b) => b.damage - a.damage)
  const first = ranking[0]
  const others = parts.filter((m) => m !== first)
  const dominant = r.total > 0 && first.damage / r.total >= 0.9 && others.length > 1
  const visible = dominant
    ? [
        first,
        {
          name: others.map((m) => m.name).join(', '),
          damage: Math.round(r.total) - Math.round(first.damage),
        },
      ]
    : ranking
  return (
    <section className="contribution" aria-labelledby="contribution-title">
      <h2 id="contribution-title">Кто нанёс урон</h2>
      {r.total > 0 && (
        <div className="proportion" aria-hidden="true">
          {visible.map((m, i) => (
            <span key={i} style={{ flexGrow: m.damage }} />
          ))}
        </div>
      )}
      <dl>
        {visible.map(({ name, damage }, i) => (
          <div key={i}>
            <dt>
              {dominant && i > 0 && !r.turbulence?.damage && others.length === 3 ? (
                <>
                  <span className="others-names">{name}</span>
                  <span className="others-brief">Остальные трое</span>
                </>
              ) : (
                name
              )}
            </dt>
            <dd>
              {fmt(damage)} · <b>{r.total > 0 ? percent(damage / r.total) : '—'}</b>
            </dd>
          </div>
        ))}
      </dl>
      <p>
        {r.total === 0
          ? 'За выбранное время урона нет.'
          : dominant
            ? 'Почти весь урон наносит ' + first.name + '.'
            : 'Посмотрите, в каком порядке действовали герои.'}{' '}
        <button className="link" onClick={rotation}>
          Открыть ротацию
        </button>
      </p>
    </section>
  )
}
