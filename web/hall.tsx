import { useState } from 'react'
import { Castle, ChevronRight, Crosshair, ExternalLink } from 'lucide-react'
import { focusOf, waveMatch, withWave, withNode } from '../shared/hall.js'
import { invasionHP } from '../shared/formation.js'
import { protections } from '../shared/protection.js'
import { type Profile, type Stage, fmt, percent } from './domain'
import { Check, Element, Modal } from './ui'

type Props = { stages: Stage[]; p: Profile; update: (p: Profile) => void }
export function Hall({ stages, p, update }: Props) {
  const [open, show] = useState(false)
  const match = waveMatch(stages, p.enemy)
  return (
    <>
      <button className="ghost full hall-open" onClick={() => show(true)}>
        <Castle />
        Волны Зала{' '}
        <span>
          {match?.next
            ? match.stage.key.slice(0, -2) + ' · обе'
            : (match?.stage.key ?? (p.enemy.nextWave ? 'две волны' : '4.7'))}
        </span>
        <ChevronRight />
      </button>
      {open && (
        <WaveEditor
          stages={stages}
          p={p}
          update={update}
          stage={match?.stage}
          initialFocus={match?.focus}
          nextFocus={match?.nextFocus}
          close={() => show(false)}
        />
      )}
    </>
  )
}
function WaveEditor({
  stages,
  p,
  update,
  stage,
  initialFocus,
  nextFocus,
  close,
}: Props & { stage?: Stage; initialFocus?: number; nextFocus?: number; close: () => void }) {
  const [selected, choose] = useState<Stage>(() => stage ?? stages.find((w) => w.key === '12.1.1')!)
  const [focus, setFocus] = useState(initialFocus ?? focusOf(selected))
  const [attacks, setAttacks] = useState(p.enemy.attacks !== 'off')
  const [echo, setEcho] = useState(stage ? !!p.enemy.turbulence : true)
  const [finite, eliminate] = useState(!!p.enemy.defeatAll)
  const indexes = selected.key.split('.')
  const node = indexes.slice(0, 2).join('.')
  const next = stages.find((w) => w.key === node + '.2')!
  const [second, setSecond] = useState(nextFocus ?? focusOf(next))
  const [both, setBoth] = useState(!!p.enemy.nextWave)
  function jump(i: number, value: string) {
    const full = i === 2 ? value === 'both' : both
    const key = indexes.map((v, k) => (full && k === 2 ? '1' : k === i ? value : v)).join('.')
    if (i === 2) setBoth(full)
    if (key === selected.key) return
    const wave = stages.find((w) => w.key === key)!
    choose(wave)
    setFocus(focusOf(wave))
    const nextGroup = stages.find((w) => w.key === key.slice(0, -1) + '2')!
    setSecond(selected.key === nextGroup.key ? focus : focusOf(nextGroup))
  }
  return (
    <Modal title="Волны Зала" close={close} wide>
      <div className="modal-content stack hall">
        <div className="inline spread wrap">
          <div>
            <h3>Эхо тьмы</h3>
            <small>14 декабря 2026 — 25 января 2027</small>
          </div>
          <a
            className="inline"
            target="_blank"
            rel="noreferrer"
            href={'https://www.hsrarchive.cc/endgame/moc/1037/?encounter=' + selected.encounter}
          >
            HSR Archive <ExternalLink size={14} />
          </a>
        </div>
        <div className="fields three hall-select">
          {['Этаж', 'Узел', 'Волна'].map((name, i) => (
            <label className="field" key={name}>
              {name}
              <select
                value={i === 2 && both ? 'both' : indexes[i]}
                aria-label={name + ' Зала'}
                onChange={(e) => jump(i, e.target.value)}
              >
                {i === 2 && <option value="both">Обе</option>}
                {Array.from({ length: i === 0 ? 12 : 2 }, (_, j) => (
                  <option value={j + 1} key={j}>
                    {j + 1}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
        <HallLineup
          finite={both || finite}
          selected={selected}
          focus={focus}
          setFocus={setFocus}
          wave={both ? 1 : undefined}
        />
        {both && <HallLineup selected={next} focus={second} setFocus={setSecond} wave={2} />}
        {both ? (
          <div className="notice">
            Победа над обеими группами. Первая неполная часть цикла не переносится. В каждой волне сначала
            доступны 150 AV. Учитываем потраченные циклы, затем время до победы и снятые HP.
          </div>
        ) : (
          <div>
            <Check label="Победить всех" checked={finite} onChange={eliminate} />
            <small>
              {finite
                ? 'Поверженные цели выбывают. Сравниваем время до последнего добивания, затем снятые HP.'
                : 'Сравниваем урон за заданное число циклов. Все цели остаются на поле при нулевом HP.'}
            </small>
          </div>
        )}
        <div>
          <Check label="Атаки противников" checked={attacks} onChange={setAttacks} />
          <Check label="Турбулентность «Эхо тьмы»" checked={echo} onChange={setEcho} />
          {echo && (
            <small>
              Урон базовых атак +50%. Каждая атака этого типа даёт заряд для удара в начале следующего цикла,
              до 15 зарядов.
            </small>
          )}
        </div>
        <small>
          {both
            ? 'Переносим энергию, очки навыков и усиления. У новых противников свои HP и стойкость. '
            : 'Одна волна с начала боя. '}
          Сохранятся отряд, циклы и стартовые ресурсы. Параметры противников, ручной удар и цель по урону
          сбросятся. Обе полосы HP у боссов доступны в режиме «Победить всех». Большинство призывов и условия
          получения звёзд не моделируются.
        </small>
      </div>
      <footer className="inline spread wrap">
        <span className="eyebrow">{both ? 'Узел ' + node : 'Волна ' + selected.key}</span>
        <button
          className="primary"
          onClick={() => {
            const fight = both
              ? withNode(p, stages, node, { focus, nextFocus: second, echo })
              : withWave(p, selected, focus, echo, finite)
            fight.enemy.attacks = attacks ? 'auto' : 'off'
            update(fight)
            close()
          }}
        >
          {both ? 'Применить узел' : 'Применить волну'}
        </button>
      </footer>
    </Modal>
  )
}

export function HallLineup({
  finite = true,
  selected,
  focus,
  setFocus,
  wave,
}: {
  selected: Stage
  focus: number
  setFocus: (n: number) => void
  finite?: boolean
  wave?: number
}) {
  const pair = selected.positions.length === 2
  return (
    <div
      className="stack"
      role="group"
      aria-label={wave ? 'Волна ' + wave + ' · ' + selected.key : 'Противники волны'}
    >
      <div className="hall-lineup">
        <div className="inline wrap spread">
          <h3>
            {wave ? 'Волна ' + wave + ' · ' : ''}Ур. {selected.level}
          </h3>
          <small>{pair ? 'Выберите основную цель' : focus ? 'Основная цель в центре' : 'Одна цель'}</small>
        </div>
        {selected.positions.map(({ foe: f, phases }, i) => {
          const active = focus === i
          const body = (
            <>
              <span className="inline spread wrap">
                <span className="inline">
                  {active && <Crosshair size={15} />}
                  <b>{f.name}</b>
                </span>
                <span className="inline">
                  {f.weak.map((k) => (
                    <Element key={k} id={k} size={17} />
                  ))}
                </span>
              </span>
              <span className="hall-metrics">
                <span>
                  {fmt(f.maxHp!)} HP {phases > 1 ? (finite ? '× ' + phases : '· фаза 1 из ' + phases) : ''}
                </span>
                {finite && f.gluttony && <span>Ещё {fmt(invasionHP(f), 1)} HP · Ненасытность II</span>}
                <span>{fmt(f.toughness)} стойкости</span>
                <span>{fmt(f.spd, 2)} ск.</span>
                <span>{fmt((10000 * (f.initialAVRatio ?? 1)) / f.spd, 2)} AV до хода</span>
              </span>
              <small>
                {f.boss ? 'Босс' : f.elite ? 'Элита' : 'Обычный'} · сопротивление эффектам{' '}
                {percent(f.effectRes ?? 0)}
                {f.burnImmune ? ' · иммунитет к Горению' : ''}
                {f.protection ? ' · ' + protections[f.protection] : ''}
              </small>
            </>
          )
          const cls = 'hall-target' + (active ? ' active' : '')
          return pair ? (
            <button className={cls} key={i} onClick={() => setFocus(i)} aria-pressed={active}>
              <span className="visually-hidden">Основная цель {i + 1} · </span>
              {body}
            </button>
          ) : (
            <div className={cls} key={i}>
              {body}
            </div>
          )
        })}
      </div>
      {selected.notes.map((note) => (
        <div key={note} className="notice">
          {note}
        </div>
      ))}
    </div>
  )
}
