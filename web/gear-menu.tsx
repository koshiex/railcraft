import { defeatGoal } from '../shared/objective.js'
import { type Catalog, type Profile, fmt, hero, paths } from './domain'
import { counted } from './labels'
import { Avatar } from './ui'
import type { ConeOptions } from './loadouts'

const names = {
  scan: 'Из моих вещей',
  party: 'Обмен в отряде',
  cones: 'Световой конус',
  upgrades: 'Уровни и эйдолоны',
  farm: 'Где фармить',
  weights: 'Вес характеристик',
  main: 'Основные свойства',
  sets: 'Комплекты',
  speed: 'Скорость',
  lineup: 'Другой союзник',
}
export type GearMode = keyof typeof names
const groups = [
  ['Надеть сейчас', ['scan', 'party', 'cones']],
  ['Вложиться', ['upgrades', 'farm', 'weights']],
  ['Проверить идею', ['main', 'sets', 'speed', 'lineup']],
] as const

type Context = { c: Catalog; p: Profile; slot: number; mode: GearMode }

export function GearMenu({
  c,
  p,
  slot,
  mode,
  selectSlot,
  selectMode,
  expanded,
  setExpanded,
}: Context & {
  selectSlot: (slot: number) => void
  selectMode: (mode: GearMode) => void
  expanded: boolean
  setExpanded: (expanded: boolean) => void
}) {
  return (
    <nav className="gear-menu" aria-label="Что улучшаем">
      <button
        className="gear-back"
        aria-expanded={expanded}
        aria-controls="gear-modes"
        onClick={() => setExpanded(!expanded)}
      >
        <span aria-hidden="true">{expanded ? '↑' : '←'}</span>
        {expanded ? 'Свернуть задачи' : 'Назад к выбору задачи'}
      </button>
      <div id="gear-modes" className={expanded ? '' : 'gear-folded'}>
        <div className="gear-members">
          <span className="micro">Герой · {hero(c, p.team[slot].charId).name}</span>
          <div className="gear-portraits" role="group" aria-label="Место в отряде">
            {p.team.map((m, i) => {
              const label = hero(c, m.charId).name + ' · место ' + (i + 1)
              return (
                <button
                  key={m.charId}
                  type="button"
                  value={i}
                  aria-label={label}
                  title={label}
                  aria-pressed={i === slot}
                  onClick={() => {
                    if (i === slot) return
                    selectSlot(i)
                    // SearchPanel is keyed by slot and remounts on every change.
                    requestAnimationFrame(() => {
                      if (document.activeElement === document.body)
                        document
                          .querySelector<HTMLButtonElement>('.gear-portraits [aria-pressed="true"]')
                          ?.focus({ preventScroll: true })
                    })
                  }}
                >
                  <Avatar id={m.charId} size={56} />
                  <span aria-hidden="true">{i + 1}</span>
                </button>
              )
            })}
          </div>
        </div>
        {groups.map(([title, members]) => (
          <div key={title} role="group" aria-label={title}>
            <span className="micro">{title}</span>
            {members.map((key) => (
              <button
                key={key}
                aria-pressed={mode === key}
                onClick={() => {
                  if (key !== mode) selectMode(key)
                  setExpanded(false)
                }}
              >
                {names[key]}
              </button>
            ))}
          </div>
        ))}
      </div>
    </nav>
  )
}

export function GearHeading({
  c,
  p,
  slot,
  mode,
  options,
  edit,
}: Context & { options: ConeOptions; edit?: () => void }) {
  const char = hero(c, p.team[slot].charId)
  const goal = defeatGoal(p.enemy)
  const titles: Record<GearMode, string> = {
    scan: 'Что надеть из своих вещей?',
    party: 'Как распределить вещи?',
    cones: /[иеоуыэю]$/i.test(char.name) ? 'Какой конус дать ' + char.name + '?' : 'Какой конус выбрать?',
    upgrades: 'Что прокачать в первую очередь?',
    farm: 'Где искать реликвии?',
    weights: 'Какие характеристики важнее?',
    main: 'Какие свойства выбрать?',
    sets: 'Какие комплекты собрать?',
    speed: 'Сколько скорости нужно?',
    lineup: 'Кого поставить в отряд?',
  }
  return (
    <header className="gear-heading">
      <div className="micro">
        03 Улучшить · {names[mode]} · {char.name}
      </div>
      <h1>{titles[mode]}</h1>
      {goal ? (
        <p>Цель · победить {counted(goal, 'противника', 'противников', 'противников')}</p>
      ) : p.battle.targetDamage ? (
        <p>Цель · время до {fmt(p.battle.targetDamage)} урона</p>
      ) : null}
      {edit && (
        <p>
          {paths[char.path]} · {options.rarity ? options.rarity + '★' : 'любая редкость'} ·{' '}
          {options.source === 'catalog'
            ? 'S' + options.rank + ' · 80/80 · наличие не проверяется'
            : 'из инвентаря · ' + (options.maxLevel ? 'сравнение на 80/80' : 'уровни из файла')}{' '}
          ·{' '}
          <button className="link" onClick={edit}>
            Изменить поиск
          </button>
        </p>
      )}
    </header>
  )
}
