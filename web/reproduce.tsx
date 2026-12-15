import { useEffect, useState } from 'react'
import { measure, checkRotation } from '../shared/measure.js'
import {
  actions,
  errorText,
  fmt,
  hero,
  request,
  skills,
  type Catalog,
  type Profile,
  type Report,
  type RotationExample,
} from './domain'
import { Modal, Notice, Avatar } from './ui'
import { Receipt } from './results'

export type Benchmark = Catalog['benchmarks'][number]
type Props = {
  row: Benchmark
  replay: NonNullable<Benchmark['replay']>
  c: Catalog
  back: () => void
  close: () => void
  load: (p: Profile) => void
}

function useReport(profile: Profile) {
  const [r, set] = useState<Report>()
  const [error, fail] = useState('')
  useEffect(() => {
    const job = new AbortController()
    void request<Report>('simulate', { profile }, job.signal)
      .then((data) => {
        if (!job.signal.aborted) set(data)
      })
      .catch((e) => {
        if (!job.signal.aborted) fail(errorText(e))
      })
    return () => job.abort()
  }, [profile])
  return { r, error }
}

export function Reproduce({ row, replay, c, back, close, load }: Props) {
  const { profile } = replay
  const { r, error } = useReport(profile)
  const check = r && measure(r, replay)
  const matched = !!check && Math.abs(check.value - row.expected) <= row.tolerance
  const unit = hero(c, replay.charId)
  const digits = row.tolerance === 0 ? 0 : 4
  return (
    <Modal title="Повтор контрольного боя" close={close} wide>
      <div className="modal-content stack">
        <div className="inline wrap spread">
          <h3>{row.name}</h3>
          <a href={row.url} target="_blank" rel="noreferrer">
            {row.source} ↗
          </a>
        </div>
        <p>{row.detail}</p>
        {row.related && (
          <div className="inline wrap">
            {row.related.map((item) => (
              <a key={item.url} target="_blank" rel="noreferrer" href={item.url}>
                {item.title}
              </a>
            ))}
            {row.screenshot && (
              <a target="_blank" rel="noreferrer" href={row.screenshot}>
                Результат
              </a>
            )}
          </div>
        )}
        <div className="inline wrap">
          {profile.team.map((m) => (
            <span key={m.charId} className="inline">
              <Avatar id={m.charId} size={32} />
              {hero(c, m.charId).name} · ур. {m.level ?? 80}
            </span>
          ))}
        </div>
        {error ? (
          <Notice alert>{error}</Notice>
        ) : !r ? (
          <small role="status">Идёт расчёт…</small>
        ) : !check ? (
          <Notice alert>В журнале нет искомого действия.</Notice>
        ) : (
          <>
            <div className="stack" role="region" aria-label="Сверка журнала">
              <div className="inline spread wrap">
                <strong className={matched ? 'good' : 'bad'}>
                  {matched ? 'В пределах допуска' : 'Есть расхождение'}
                </strong>
                <small>Допуск ±{fmt(row.tolerance, 6)}</small>
              </div>
              <div className="trial-stats">
                <div>
                  <small>Ориентир</small>
                  <b>{fmt(row.expected, digits)}</b>
                </div>
                <div>
                  <small>В журнале</small>
                  <b>{fmt(check.value, digits)}</b>
                </div>
                <div>
                  <small>Отклонение</small>
                  <b>{fmt(check.value - row.expected, digits)}</b>
                </div>
              </div>
              <small>
                {replay.recovery
                  ? 'Сверяем лечение таланта после попадания. В хронологии виден и фактический прирост HP'
                  : replay.incoming
                    ? {
                        energy:
                          'Сверяем прирост энергии за попадание и немедленные реакции до сверхспособности',
                        taken: 'Сверяем урон по герою после защиты',
                        raw: 'Сверяем сумму, которая приходится на героя после переноса, до защиты и снижений',
                        mitigated:
                          'Умножаем входящий урон после переноса на общий множитель снижений без защиты',
                      }[replay.incoming]
                    : replay.count
                      ? 'Считаем базовые атаки'
                      : replay.type
                        ? 'Выделяем только урон типа «' + skills[replay.type] + '»'
                        : 'Суммируем попадания указанной атаки'}
                . Остальной урон команды в сверку не входит.
              </small>
            </div>
            {check.events.map(({ index, av }) => (
              <details key={index} className="expand">
                <summary>
                  {unit.name} · {actions[replay.action]} · {fmt(av, 2)} AV
                </summary>
                <Receipt event={r.timeline[index]} c={c} />
              </details>
            ))}
          </>
        )}
        <small>
          Это отдельный расчёт. Исходный отряд сохранится, пока вы не откроете пример в симуляторе. Параметры,
          не влияющие на проверяемое число, выбраны для воспроизведения.
        </small>
      </div>
      <footer>
        <div className="inline spread wrap">
          <button className="ghost" onClick={back}>
            К справке
          </button>
          <button className="primary" onClick={() => load(profile)}>
            Открыть в симуляторе
          </button>
        </div>
      </footer>
    </Modal>
  )
}

type RotationProps = Pick<Props, 'c' | 'back' | 'close' | 'load'> & { item: RotationExample }
export function RotationPreview({ item, c, close, back, load }: RotationProps) {
  const { profile } = item
  const { r, error } = useReport(profile)
  const check = r && checkRotation(r, item)
  const energy = item.metric === 'energy'
  return (
    <Modal title="Повтор ротации" close={close} wide>
      <div className="modal-content stack">
        <div className="inline spread wrap">
          <h3>{item.title}</h3>
          <a href={item.url} target="_blank" rel="noreferrer">
            {item.source} ↗
          </a>
        </div>
        <p>{item.detail}</p>
        {error ? (
          <Notice alert>{error}</Notice>
        ) : !r ? (
          <small role="status">Идёт расчёт…</small>
        ) : !check ? (
          <Notice alert>Порядок действий изменился. Сравнение недоступно.</Notice>
        ) : (
          <>
            <section aria-label="Результаты ротации" className="stack">
              <div className="inline spread wrap">
                <strong className={check.ok ? 'good' : 'bad'}>
                  {check.ok ? 'Все значения в допуске' : 'Есть расхождение'}
                </strong>
                <small>{energy ? 'Энергия · точность журнала 0,1' : 'Урон · средний крит'}</small>
              </div>
              <div className="scroll">
                <table aria-label="Сравнение по действиям">
                  <thead>
                    <tr>
                      <th>Действие</th>
                      <th>Ориентир</th>
                      <th>Расчёт</th>
                      <th>Разница</th>
                      <th>Допуск</th>
                    </tr>
                  </thead>
                  <tbody>
                    {check.rows.map((row) => (
                      <tr key={row.label}>
                        <th scope="row">{row.label}</th>
                        <td>{fmt(row.expected, energy ? 6 : 4)}</td>
                        <td>{fmt(row.actual, 4)}</td>
                        <td className={row.ok ? 'good' : 'bad'}>
                          {row.delta > 0 ? '+' : ''}
                          {fmt(row.delta, 4)}
                        </td>
                        <td>±{fmt(row.tolerance, 2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
            <h3>Порядок действий</h3>
            <small>Показаны события героя. Точкой отмечены строки, вошедшие в проверку.</small>
            {check.events.map((e, i) => (
              <details className="expand" key={i}>
                <summary>
                  {item.checks.some((row) => row.at.includes(i)) ? '• ' : ''}
                  {fmt(e.av, 2)} AV · {e.action} ·{' '}
                  {energy ? fmt(e.energy ?? 0, 1) + ' энергии' : fmt(e.damage, 2) + ' урона'}
                </summary>
                <Receipt event={e} c={c} />
              </details>
            ))}
          </>
        )}
        <small>Текущая сборка останется без изменений до открытия примера в симуляторе.</small>
      </div>
      <footer>
        <div className="inline spread wrap">
          <button className="ghost" onClick={back}>
            К справке
          </button>
          <button className="primary" onClick={() => load(profile)}>
            Открыть в симуляторе
          </button>
        </div>
      </footer>
    </Modal>
  )
}
