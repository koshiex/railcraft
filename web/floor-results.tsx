import { FloorRepeats, PairStatistics, NodeReplay, WinningReplays, type Samples } from './floor-repeats'
import { orderWithSamples, type Repeats } from './floor-series'
import { rankText } from '../shared/affinitive.js'
import { Fragment, useState, useRef } from 'react'
import { Download } from 'lucide-react'
import { fmt, hero, lcName, lethalText, percent, writeFile, type Catalog, type Profile } from './domain'
import { Avatar, Check, Notice } from './ui'
import { cycleText } from './labels'
import { hasScriptedAttacks } from '../shared/formation.js'
import { AccountLineups, AccountRecommendation, type AccountCoverage } from './account-outfit'
import { FloorImpact } from './floor-impact'
import { comparePerformance, type RankedPair } from './floor'

function Side({ job, c, sample }: { sample?: Repeats['left']; job: RankedPair['left']; c: Catalog }) {
  const { half, candidate, profile, result: r } = job
  return (
    <section className="card stack floor-side">
      <div>
        <div className="micro">Узел {half}</div>
        <h3>{candidate.name}</h3>
      </div>
      <div className="floor-party">
        {profile.team.map((m) => (
          <div key={m.charId} className="inline">
            <Avatar id={m.charId} size={38} />
            <div>
              <b>
                {hero(c, m.charId).name} · {rankText(m)}
              </b>
              <small>
                {lcName(c, m)}
                {m.lightcone ? ' S' + m.lightcone.superimposition : ''}
              </small>
            </div>
          </div>
        ))}
      </div>
      <div className="floor-score">
        {r.dreamWipe != null && (
          <strong className="bad">Весь отряд захвачен · {fmt(r.dreamWipe, 2)} AV</strong>
        )}
        {r.firstLethal && <strong className="bad">{lethalText(c, r.firstLethal)}</strong>}
        <strong>{sideTime(job)}</strong>
        <progress aria-label={'Пройдено HP в узле ' + half} max={1} value={r.progress} />
        <small>
          Побеждено {r.defeats} из {r.goal} · снято {percent(r.progress, 1)} HP
        </small>
        <small>
          Урон по HP · {fmt(r.effective)}
          {!!r.minionDamage && ' · Из них по прислужникам ' + fmt(r.minionDamage)}
          {!!r.copyDamage && ' · Из них по копиям ' + fmt(r.copyDamage)}
          {!!r.healed && ' · Лечение босса ' + fmt(r.healed) + ' HP'}
          {!!r.selfLoss && ' · Потери вне урона ' + fmt(r.selfLoss) + ' HP'}
          {r.entryLoss > 0 && ' · Долг при входе ' + fmt(r.entryLoss)}
        </small>
        {r.transition && <small>Переход во вторую волну · {fmt(r.transition.at, 2)} AV</small>}
        {(profile.options.castorice || profile.team.some((m) => m.charId === '1407')) && (
          <small>Защита Лунного кокона</small>
        )}
        {profile.options.aha && profile.options.aha !== 'off' && (
          <small>
            Внешний эффект Ахи · {profile.options.aha === 'owned' ? 'без сигнатуры' : profile.options.aha}
          </small>
        )}
      </div>
      {sample && <NodeReplay key={job.index} c={c} job={job} sample={sample} />}
    </section>
  )
}

type FloorNode = RankedPair['left']
function team(c: Catalog, node: FloorNode) {
  return node.profile.team.map((m) => hero(c, m.charId).name).join(', ')
}
function sideTime({ result: r }: FloorNode) {
  return r.spentCycles == null || r.reachedAt == null
    ? 'Цель не достигнута'
    : cycleText(r.spentCycles) + ' · ' + fmt(r.reachedAt, 2) + ' AV'
}
function RiskFlag({ node, c }: { node: FloorNode; c: Catalog }) {
  const { firstLethal, dreamWipe } = node.result
  return (
    <>
      {firstLethal && <span className="floor-flag">Не хватило HP · {hero(c, firstLethal.charId).name}</span>}
      {dreamWipe != null && <span className="floor-flag">Захвачен весь отряд · {fmt(dreamWipe, 2)} AV</span>}
    </>
  )
}

function CycleBar({ row }: { row: RankedPair }) {
  const first = row.left.result.spentCycles!
  const total = row.score.cycles!
  return (
    <>
      <div role="img" className="floor-cycle-bar" aria-label={'Потрачено ' + total + ' из 30 циклов'}>
        {Array.from({ length: 30 }, (_, i) => (
          <span key={i} className={i < first ? 'node-one' : i < total ? 'node-two' : ''} />
        ))}
      </div>
      <div className="floor-legend" aria-hidden="true">
        <span>Узел 1</span>
        <span>Узел 2</span>
      </div>
    </>
  )
}

function Summary({
  row,
  recommended,
  c,
  load,
  title,
  openImpact,
}: {
  row: RankedPair
  recommended: boolean
  c: Catalog
  load: (p: Profile) => void
  title: string
  openImpact: () => void
}) {
  const { left, right, score } = row
  const nodes = [left, right]
  const attacks = nodes.every((node) => hasScriptedAttacks(node.profile.enemy))
  const captured = nodes.some((node) => node.result.dreamWipe != null)
  const stopped = nodes.some((node) => node.result.stoppedAt != null)
  const insufficient = nodes.some((node) => !!node.result.firstLethal)
  return (
    <section className="floor-summary" aria-label="Итог пары">
      <div>
        <div className="micro">{recommended && attacks ? 'Рекомендуем' : title}</div>
        {score.time ? (
          <>
            <div className="floor-total" aria-live="polite">
              {score.cycles} <span>/ 30 циклов</span>
            </div>
            <h1>
              {insufficient
                ? 'Условное время. Прохождение не засчитано.'
                : (attacks ? 'Оба отряда выживают. ' : 'Оба узла пройдены. ') +
                  'Осталось ' +
                  cycleText(score.time.remaining) +
                  '.'}
            </h1>
            <CycleBar row={row} />
          </>
        ) : (
          <>
            <div className="floor-total">
              {score.completed} <span>из 2 узлов</span>
            </div>
            <h1>
              {insufficient || captured ? 'Этаж не пройден' : 'Не хватило времени'} · снято в среднем{' '}
              {percent(score.progress, 1)} HP
            </h1>
            <p>
              {insufficient || captured
                ? 'Проверьте состав и защиту отрядов.'
                : 'Увеличьте лимит интервалов или смените состав.'}
            </p>
          </>
        )}
        {!attacks && (
          <p>
            {left.profile.enemy.attacks === 'off' ? 'Атаки отключены.' : 'Не все атаки учтены.'} Выживание не
            проверялось.
          </p>
        )}
        {insufficient && (
          <div role="note" data-testid="pair-risk" className="floor-danger">
            {nodes.map(
              ({ half, result }) =>
                result.firstLethal && (
                  <strong key={half}>
                    Узел {half} · {lethalText(c, result.firstLethal)}
                  </strong>
                ),
            )}
            {stopped
              ? 'Расчёт остановлен при нехватке HP.'
              : 'После смертельного удара расчёт продолжился с 1 HP. Последующий урон условный.'}
            <button className="link" onClick={openImpact}>
              Разобрать удар
            </button>
          </div>
        )}
      </div>
      <div>
        {nodes.map((node) => (
          <div className="floor-node" key={node.index}>
            <div className="inline spread wrap">
              <span className="micro">Узел {node.half}</span>
              <span className="num" data-testid={'pair-av-' + node.half}>
                {sideTime(node)}
              </span>
            </div>
            <div>{team(c, node)}</div>
            <RiskFlag node={node} c={c} />
          </div>
        ))}
        <div className="floor-node-links">
          {nodes.map(({ half, profile }) => (
            <div key={half}>
              <button className="link" onClick={() => load(profile)}>
                Открыть узел {half}
              </button>
              <button
                className="icon"
                aria-label={'Скачать узел ' + half}
                title="Скачать профиль для повтора"
                onClick={() => writeFile('railcraft-node-' + half, profile)}
              >
                <Download />
              </button>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}

function hasLethal(row: RankedPair) {
  return !!(row.left.result.firstLethal || row.right.result.firstLethal)
}
function PairRow({
  c,
  row,
  index,
  active,
  sample,
  choose,
  account,
}: {
  c: Catalog
  row: RankedPair
  index: number
  active: boolean
  sample?: Repeats
  choose: () => void
  account: boolean
}) {
  const { score, left, right } = row
  const captured = left.result.dreamWipe != null || right.result.dreamWipe != null
  const risky = !!score.unsafe || captured
  const check = hasScriptedAttacks(left.profile.enemy) && hasScriptedAttacks(right.profile.enemy)
  const hint = captured
    ? 'захват'
    : score.unsafe
      ? score.time
        ? 'условно'
        : 'не хватило HP'
      : !score.time
        ? 'не успели'
        : check
          ? 'все выжили'
          : 'без проверки HP'
  const scoreText =
    score.cycles != null
      ? cycleText(score.cycles)
      : score.completed + '/2 · ' + percent(score.progress, 1) + ' HP'
  const action = account ? 'Составы' : hasLethal(row) ? 'Показать удар' : 'Разобрать'
  return (
    <button className={'pair-row' + (risky ? ' at-risk' : '')} aria-pressed={active} onClick={choose}>
      <span className="pair-index">
        {index + 1}
        <span className="visually-hidden"> · </span>
      </span>
      {[left, right].map((node) => (
        <span className="pair-team" key={node.index}>
          <span className="micro">Узел {node.half}</span>
          {team(c, node)}
          <RiskFlag node={node} c={c} />
        </span>
      ))}
      <span className="pair-score">
        <strong>{scoreText}</strong>
        <span>{hint}</span>
        {sample && (
          <span>
            Серия · {sample.success} из {sample.iterations}
          </span>
        )}
      </span>
      <span className="pair-action">{action}</span>
    </button>
  )
}

export function FloorResults({
  coverage,
  rows,
  c,
  load,
  floor,
}: {
  coverage?: AccountCoverage
  rows: RankedPair[]
  c: Catalog
  load: (p: Profile) => void
  floor: number
}) {
  const [cursor, setCursor] = useState(0)
  const [personal, setPersonal] = useState<{ row: RankedPair; sample: Repeats }>()
  function select(i: number) {
    setPersonal(undefined)
    setCursor(i)
  }
  const [visible, show] = useState(10)
  const [protect, setProtect] = useState(true)
  const [samples, setSamples] = useState<Samples | undefined>(coverage?.samples)
  const [rankSeries, setRankSeries] = useState(!!coverage?.samples)
  const [impact, setImpact] = useState<RankedPair>()
  const details = useRef<HTMLDetailsElement>(null)
  const result = useRef<HTMLDivElement>(null)
  const ordered =
    samples && rankSeries
      ? orderWithSamples(rows, samples)
      : protect
        ? rows
        : rows.toSorted((a, b) => comparePerformance(a.score, b.score))
  const selection = personal ? ordered.indexOf(personal.row) : cursor
  const selected = ordered[selection]
  const sample = personal?.sample ?? samples?.get(selected)
  const { score, left, right } = selected
  function sortSeries(on: boolean) {
    setRankSeries(on)
    select(0)
    show(10)
  }
  const done =
    samples && rankSeries
      ? [...samples.values()].filter((x) => x.success).length
      : rows.filter((x) => x.score.completed === 2 && !x.score.unsafe).length
  const risky = rows.filter((x) => x.score.unsafe > 0).length
  const captures = rows.some((r) => r.left.result.dreamWipe != null || r.right.result.dreamWipe != null)
  const better = rows[0].score
  const first = ordered[0].score
  const saved = better.cycles != null && first.cycles != null ? better.cycles - first.cycles : 0
  const recommended =
    !sample && !rankSeries && selected === rows[0] && score.unsafe === 0 && score.completed === 2
  const title =
    rankSeries || (coverage && sample)
      ? 'Одиночный расчёт · Пара №' + (selection + 1)
      : 'Этаж ' + floor + ' · Пара №' + (selection + 1)
  function showLineup() {
    if (!coverage) return
    result.current?.focus({ preventScroll: true })
    result.current?.scrollIntoView({ block: 'start' })
  }
  function choose(index: number) {
    select(index)
    if (coverage) showLineup()
    else if (hasLethal(ordered[index])) {
      setImpact(ordered[index])
    } else if (details.current) {
      details.current.open = true
      details.current.querySelector('summary')?.focus({ preventScroll: true })
      details.current.scrollIntoView({ block: 'start' })
    }
  }
  const repeats = (
    <FloorRepeats
      rows={rows}
      selected={sample}
      account={
        coverage && {
          row: selected,
          shortlist: coverage.shortlist,
          onSingle: (one) => {
            setPersonal({ row: selected, sample: one })
            requestAnimationFrame(showLineup)
          },
        }
      }
      update={(data) => {
        setSamples(data)
        sortSeries(!!data)
        if (data && coverage) requestAnimationFrame(showLineup)
      }}
    />
  )
  return (
    <div ref={result} className="floor-result" data-testid="pair-result" tabIndex={-1}>
      {coverage && (
        <section className="account-stability stack" aria-label="Предложенные отряды">
          <div className="inline spread wrap">
            <h2>
              {personal
                ? 'Отдельная проверка пары'
                : !samples
                  ? 'Подобранные отряды'
                  : sample
                    ? !sample.success
                      ? 'Нет побед в серии'
                      : rankSeries && !selection
                        ? 'Лучший результат серии'
                        : 'Результат серии'
                    : 'Для этой пары рассчитан один бой'}
            </h2>
            {samples && (
              <small data-testid="account-sampled">
                {personal ? 'В рейтинге' : 'Серия проведена'} · {fmt(samples.size)} из {fmt(rows.length)}{' '}
                вариантов
              </small>
            )}
          </div>
          <AccountLineups row={selected} c={c} />
          <small>Расставьте героев слева направо. Нажмите портрет, чтобы увидеть сборку.</small>
          {personal && (
            <div className="inline wrap">
              <small>
                Начальные числа {personal.sample.left.seed} и {personal.sample.right.seed}. Рейтинг не
                изменился.
              </small>
              <button
                className="link"
                onClick={() => {
                  select(selection)
                  showLineup()
                }}
              >
                Вернуть результат рейтинга
              </button>
            </div>
          )}
          {sample && (
            <>
              <PairStatistics sample={sample} />
              <WinningReplays
                key={left.index + '-' + right.index + '-' + sample.left.seed}
                c={c}
                row={selected}
                sample={sample}
              />
            </>
          )}
          {repeats}
        </section>
      )}
      {coverage?.sampleError && !samples && !personal && (
        <Notice alert>
          Не удалось завершить проверку стабильности. Показан одиночный расчёт. {coverage.sampleError}
        </Notice>
      )}
      <Summary
        row={selected}
        title={title}
        recommended={recommended}
        c={c}
        load={load}
        openImpact={() => setImpact(selected)}
      />
      {coverage && <AccountRecommendation c={c} row={selected} coverage={coverage} />}
      <details ref={details} className="floor-details" open={(!coverage && !!sample) || rows.length === 1}>
        <summary>Составы и время · Пара №{selection + 1}</summary>
        <div className="stack">
          {score.time && (
            <div className="floor-kpis">
              <div>
                Циклов потрачено
                <b>
                  {score.cycles} <small>из 30</small>
                </b>
              </div>
              <div>
                {score.unsafe ? 'Условное время' : 'Время команд'}
                <b>
                  {fmt(score.av!, 2)} <small>AV</small>
                </b>
              </div>
              <div>
                {score.unsafe ? 'Узлов с нехваткой HP' : 'Цели по времени'}
                <b>
                  {score.unsafe || score.time.met} <small>из 2</small>
                </b>
              </div>
            </div>
          )}
          <div className="fields two floor-sides">
            <Side sample={sample?.left} job={left} c={c} />
            <Side sample={sample?.right} job={right} c={c} />
          </div>
          <small>
            {score.time && !score.unsafe ? 'Пороги для целей по времени — 20 и 10 оставшихся циклов. ' : ''}
            Учтены только указанные враги и фазы. Симулятор не гарантирует выживание и получение звёзд в игре.
          </small>
        </div>
      </details>
      <section className="floor-ranking" aria-labelledby="all-pairs">
        <div className="floor-order">
          <h2 id="all-pairs">{coverage ? 'Проверенные варианты' : 'Все пары'}</h2>
          {rows.length > 1 && <span>Первая и обратная расстановка — разные пары</span>}
          {samples && rows.length > 1 && (
            <Check
              label="Сначала по результатам серии"
              checked={rankSeries}
              onChange={(on) => {
                sortSeries(on)
                showLineup()
              }}
            />
          )}
          {risky > 0 && rows.length > 1 && !rankSeries && (
            <label className="check">
              <input
                type="checkbox"
                role="switch"
                checked={protect}
                onChange={(e) => {
                  setProtect(e.target.checked)
                  showLineup()
                  select(0)
                  show(10)
                }}
              />
              <span className="floor-wide-label">Сначала пары, где все выжили</span>
              <span className="floor-narrow-label">Безопасные выше</span>
            </label>
          )}
        </div>
        {samples && rankSeries && samples.size < rows.length && (
          <small>Первыми идут варианты с серией боёв. Остальные идут по результату одного боя.</small>
        )}
        <div className="pair-list" role="group" aria-label="Рейтинг пар">
          {ordered.slice(0, visible).map((row, i) => (
            <Fragment key={row.left.index + '-' + row.right.index}>
              <PairRow
                row={row}
                c={c}
                index={i}
                sample={samples?.get(row)}
                active={selection === i}
                account={!!coverage}
                choose={() => choose(i)}
              />
              {i === 0 && !rankSeries && !protect && !!first.unsafe && !better.unsafe && (
                <p role="note" className="floor-why">
                  <span className="micro">Почему рискованная пара выше</span>
                  {saved > 0
                    ? 'Первая пара быстрее на ' + cycleText(saved) + '. '
                    : 'Пары отсортированы по результату без учёта риска. '}
                  {first.time
                    ? 'После смертельного удара расчёт продолжен с 1 HP. В игре отряд мог проиграть.'
                    : hasLethal(ordered[0])
                      ? 'Одному из отрядов не хватило HP. Этаж не пройден.'
                      : 'Весь отряд захвачен. Этаж не пройден.'}
                </p>
              )}
            </Fragment>
          ))}
        </div>
        {visible < rows.length && (
          <button className="ghost" onClick={() => show(visible + 20)}>
            Показать ещё
          </button>
        )}
        {!coverage && repeats}
        {!coverage && sample && <PairStatistics sample={sample} />}
        <details className="floor-details">
          <summary>
            {rankSeries
              ? 'Хотя бы один успех в серии'
              : captures
                ? 'Без нехватки HP и полного захвата'
                : risky
                  ? 'Оба узла без нехватки HP'
                  : 'Прошли оба узла'}{' '}
            · {fmt(done)} из {fmt(samples && rankSeries ? samples.size : rows.length)}
          </summary>
          {!!risky && (
            <p>
              {captures ? 'Нехватка HP или полный захват' : 'Нехватка HP хотя бы в одном узле'} · {fmt(risky)}{' '}
              из {fmt(rows.length)}
            </p>
          )}
          <p>
            {rankSeries
              ? 'Сначала больше успешных попыток, затем больше прохождений за 10 циклов или быстрее, после этого меньше средний расход циклов. При равенстве сохраняется исходный рейтинг. Показатели одного боя и серии могут различаться.'
              : 'При двух победах сравниваем сумму потраченных циклов, затем общее время в AV. У остальных пар выше число пройденных узлов, затем средняя доля снятых HP.'}
          </p>
        </details>
      </section>
      {impact && <FloorImpact row={impact} c={c} close={() => setImpact(undefined)} />}
    </div>
  )
}
