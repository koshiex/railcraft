import { FloorRepeats, PairStatistics, NodeReplay, type Samples } from './floor-repeats'
import { compareRepeats, type Repeats } from './floor-series'
import { rankText } from '../shared/affinitive.js'
import { useState } from 'react'
import { ArrowRight, Download } from 'lucide-react'
import { fmt, hero, lcName, lethalText, percent, writeFile, type Catalog, type Profile } from './domain'
import { Avatar, Check, Notice } from './ui'
import { timeLabel } from './objective'
import { comparePerformance, type RankedPair } from './floor'

function Side({
  job,
  c,
  load,
  sample,
}: {
  sample?: Repeats['left']
  job: RankedPair['left']
  c: Catalog
  load: (p: Profile) => void
}) {
  const { half, candidate, profile, result: r } = job
  return (
    <section className="card stack floor-side">
      <div className="inline wrap spread">
        <div>
          <div className="eyebrow">Узел {half}</div>
          <h3>{candidate.name}</h3>
        </div>
        <button
          className="icon"
          aria-label={'Скачать узел ' + half}
          title="Скачать профиль для повтора"
          onClick={() => writeFile('railcraft-node-' + half, profile)}
        >
          <Download />
        </button>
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
        <strong data-testid={'pair-av-' + half}>{timeLabel(r.reachedAt, r.spentCycles)}</strong>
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
      <button className="ghost" onClick={() => load(profile)}>
        Открыть узел {half}
        <ArrowRight size={16} />
      </button>
    </section>
  )
}

export function FloorResults({
  rows,
  c,
  load,
  floor,
}: {
  rows: RankedPair[]
  c: Catalog
  load: (p: Profile) => void
  floor: number
}) {
  const [selection, select] = useState(0)
  const [visible, show] = useState(10)
  const [protect, setProtect] = useState(true)
  const [samples, setSamples] = useState<Samples>()
  const [rankSeries, setRankSeries] = useState(false)
  const ordered =
    samples && rankSeries
      ? rows.toSorted((a, b) => compareRepeats(samples.get(a)!, samples.get(b)!))
      : protect
        ? rows
        : rows.toSorted((a, b) => comparePerformance(a.score, b.score))
  const selected = ordered[selection]
  const sample = samples?.get(selected)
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
  return (
    <div className="stack" data-testid="pair-result">
      <div className="card floor-highlight stack">
        <div className="inline spread wrap">
          <span className="eyebrow">
            Этаж {floor} · Пара №{selection + 1}
          </span>
          <small>
            {rankSeries
              ? 'Хотя бы один успех в серии'
              : risky
                ? 'Оба узла без нехватки HP'
                : 'Прошли оба узла'}{' '}
            · {fmt(done)} из {fmt(rows.length)}
          </small>
        </div>
        {samples && rows.length > 1 && (
          <Check label="Сначала по результатам серии" checked={rankSeries} onChange={sortSeries} />
        )}
        {risky > 0 && !rankSeries && (
          <div className="inline spread wrap">
            {rows.length > 1 && (
              <Check
                label="Сначала пары без нехватки HP"
                checked={protect}
                onChange={(v) => {
                  setProtect(v)
                  select(0)
                  show(10)
                }}
              />
            )}
            <small>
              Нехватка HP хотя бы в одном узле · {fmt(risky)} из {fmt(rows.length)}
            </small>
          </div>
        )}
        {sample && <b className="eyebrow">Одиночный расчёт</b>}
        {score.unsafe > 0 && (
          <div data-testid="pair-risk">
            <Notice alert>
              {left.profile.battle.stopOnLethal
                ? 'Расчёт остановлен при нехватке HP.'
                : 'Расчёт продолжился с 1 HP после смертельного удара.'}{' '}
              Такую пару не засчитываем как прошедшую этаж.
            </Notice>
          </div>
        )}
        {score.time ? (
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
        ) : (
          <div>
            <h2>
              {score.unsafe ? 'Узлов с достаточным уроном' : 'Узлов пройдено'} · {score.completed} из 2
            </h2>
            <p>Один или оба отряда не успели. Увеличьте лимит интервалов или смените состав.</p>
          </div>
        )}
        <small>
          {score.time && !score.unsafe
            ? 'Осталось циклов ' +
              score.time.remaining +
              '. Пороги для целей по времени — 20 и 10 оставшихся циклов. '
            : ''}
          Учтены только указанные враги и фазы. Выживание отряда и получение звёзд в игре не проверяются.
        </small>
        <FloorRepeats
          rows={rows}
          selected={sample}
          update={(data) => {
            setSamples(data)
            sortSeries(!!data)
          }}
        />
        {sample && <PairStatistics sample={sample} />}
      </div>
      <div className="fields two floor-sides">
        <Side sample={sample?.left} job={left} c={c} load={load} />
        <Side sample={sample?.right} job={right} c={c} load={load} />
      </div>
      {rows.length > 1 && (
        <section className="card stack">
          <h3>Рейтинг пар</h3>
          <small>
            {rankSeries
              ? 'Сначала больше успешных попыток, затем больше прохождений за 10 циклов или быстрее, после этого меньше средний расход циклов. При равенстве сохраняется исходный рейтинг. Показатели одного боя и серии могут различаться.'
              : 'При двух победах сравниваем сумму потраченных циклов, затем общее время в AV. У остальных пар выше число пройденных узлов, затем средняя доля снятых HP.'}
          </small>
          <div className="pair-list" role="group" aria-label="Рейтинг пар">
            {ordered.slice(0, visible).map((row, i) => (
              <button
                key={i}
                aria-pressed={selection === i}
                onClick={(e) => {
                  select(i)
                  const wrap = e.currentTarget.closest('[data-testid="pair-result"]')
                  if (wrap && wrap.getBoundingClientRect().top < 0) wrap.scrollIntoView({ block: 'start' })
                }}
              >
                <span>
                  {i + 1} · {row.left.candidate.name}
                </span>
                <span>{row.right.candidate.name}</span>
                <strong>
                  {samples && (
                    <span className="series-count">
                      Серия · {samples.get(row)!.success} из {sample!.iterations}
                      <br />
                    </span>
                  )}
                  {!!row.score.unsafe && (
                    <span className="bad">
                      {samples ? 'В одном расчёте не хватило HP' : 'Не хватило HP'}
                      <br />
                    </span>
                  )}
                  {row.score.av != null
                    ? row.score.cycles + ' цикл. · ' + fmt(row.score.av, 2) + ' AV'
                    : row.score.completed + '/2 · ' + percent(row.score.progress, 1) + ' HP'}
                </strong>
              </button>
            ))}
          </div>
          {visible < rows.length && (
            <button className="ghost" onClick={() => show(visible + 20)}>
              Показать ещё
            </button>
          )}
        </section>
      )}
    </div>
  )
}
