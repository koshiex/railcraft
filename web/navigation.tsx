import { cycleEnd } from '../shared/objective.js'
import { type Catalog, type Profile, type Report, fmt, hero } from './domain'
import { cycleText, objectiveTitle, targetText } from './labels'

export const sections = [
  ['sim', 'Бой'],
  ['heroes', 'Мои герои'],
  ['gear', 'Улучшить'],
  ['compare', 'Варианты'],
  ['floor', 'Этаж'],
] as const
export type Tab = (typeof sections)[number][0]

type HeaderProps = {
  tab: Tab
  c: Catalog
  go: (next: Tab) => void
  help: () => void
  download: () => void
  context: string
}

export function Header({ tab, c, go, help, download, context }: HeaderProps) {
  const index = sections.findIndex(([key]) => key === tab)
  return (
    <header className="top">
      <div className="navline">
        <button onClick={() => go('sim')} className="brand">
          Railcraft
        </button>
        <span className="current-stop" aria-hidden="true">
          / 0{index + 1} {sections[index][1]}
        </span>
        <nav className="mainnav" aria-label="Разделы">
          {sections.map(([key, label], i) => (
            <button key={key} aria-current={tab === key ? 'page' : undefined} onClick={() => go(key)}>
              <span aria-hidden="true">0{i + 1}</span>
              {label}
            </button>
          ))}
        </nav>
        <div className="tools">
          <span className="nav-context" title={context}>
            {context || c.model + ' · HSR ' + c.release}
          </span>
          <button className="export-action" onClick={download}>
            Выгрузить<span className="visually-hidden"> профиль</span>
          </button>
          <button onClick={help}>Справка</button>
        </div>
      </div>
    </header>
  )
}

type TicketProps = {
  c: Catalog
  p: Profile
  demo: boolean
  running: boolean
  stale: boolean
  report?: Report
  update: (next: Profile) => void
  edit: (what: 'team' | 'fight' | 'goal') => void
}

export function Ticket({ c, p, demo, report, running, stale, update, edit }: TicketProps) {
  const n = p.battle.cycles
  const status = running ? 'Считаем…' : !report ? 'Нет расчёта' : stale ? 'Устарел' : 'Актуален'
  const objective = objectiveTitle(p)
  const foes = p.enemy.count + (p.enemy.nextWave?.foes.length ?? 0)
  const change = (delta: number) => update({ ...p, battle: { ...p.battle, cycles: n + delta } })
  // After the wave transition the first interval is reset to 150 AV.
  const budget = !stale && report ? report.totalAV : cycleEnd(n - 1)
  return (
    <section className="ticket" aria-label="Отряд и условия">
      <button className="ticket-team" onClick={() => edit('team')}>
        <span className="micro">Отряд{demo && ' · демо'}</span>
        <span>{p.team.map((m) => hero(c, m.charId).name).join(', ')}</span>
        <span className="brief-fight">
          {p.enemy.name.split(',')[0]} · ур. {p.enemy.level} · {targetText(foes)} · {objective.toLowerCase()}
        </span>
      </button>
      <button className="ticket-fight" onClick={() => edit('fight')}>
        <span className="micro">Бой</span>
        <span>
          {p.enemy.name} · ур. {p.enemy.level}
          {foes > 1 && ' · ' + targetText(foes)}
        </span>
      </button>
      <div className="ticket-limit">
        <span className="micro" id="duration-label">
          Длительность
        </span>
        <div role="group" aria-labelledby="duration-label" className="counter">
          <button aria-label="Меньше циклов" disabled={n <= 1 || running} onClick={() => change(-1)}>
            −
          </button>
          <span>{cycleText(n)}</span>
          <button aria-label="Больше циклов" disabled={n >= 10 || running} onClick={() => change(1)}>
            +
          </button>
          <small>
            {p.enemy.nextWave && (stale || !report) ? 'от ' : ''}
            {fmt(budget, 2)} AV
          </small>
        </div>
      </div>
      <button className="ticket-goal" onClick={() => edit('goal')}>
        <span className="micro">Цель</span>
        <span>{objective}</span>
      </button>
      <div
        role="status"
        className={'ticket-result ' + (running || !report ? 'pending' : stale ? 'obsolete' : 'current')}
      >
        <span className="micro">Результат</span>
        <b>{status}</b>
      </div>
    </section>
  )
}
