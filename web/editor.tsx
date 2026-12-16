import { rankText } from '../shared/affinitive.js'
import { lazy, Suspense, useMemo, useState } from 'react'
import { HeroPicker, PresetPicker } from './hero-picker'
import { scanTeams } from './floor-teams'
import { ChevronRight, SlidersHorizontal, UsersRound, Crosshair, Plus } from 'lucide-react'
import { AhaSettings } from './aha'
import { mainValue } from '../shared/inventory.js'
import { validateProfile } from '../shared/schema.js'
import { WaveFormation, withHP } from './formation'
import { Hall } from './hall'
import { attackSummary } from '../shared/attack-mode.js'
import { EnemyAttacks } from './incoming'
import { encounter, changeEnemy, resizeFormation } from '../shared/formation.js'
import {
  type Profile,
  type Member,
  type Catalog,
  type Preset,
  type Inventory,
  type Piece,
  lcName,
  hero,
  levels,
  stats,
  statValue,
  slots,
  fmt,
  setName,
  withTeam,
  errorText,
} from './domain'
import { Avatar, Element, Numeric, Check, Modal, Notice } from './ui'

const UnitEditor = lazy(() =>
  import('./unit-editor').catch(() => ({
    default: ({ close }: { close: () => void }) => (
      <Modal title="Настройка героя" close={close}>
        <div className="modal-content">
          <Notice alert>
            Не удалось загрузить редактор. Проверьте соединение. Сохраните профиль перед обновлением страницы.
          </Notice>
        </div>
      </Modal>
    ),
  })),
)
type Props = { inventory?: Inventory; p: Profile; c: Catalog; update: (v: Profile) => void }
const levelOptions = (a: number, b: number, prefix = '') =>
  levels(a, b).map((n) => (
    <option key={n} value={n}>
      {prefix}
      {n}
    </option>
  ))
export function PieceList({ items, c }: { items: Piece[]; c: Catalog }) {
  return (
    <div className="pieces">
      {items.map((item) => (
        <details key={item.id}>
          <summary>
            {slots[item.slot]} +{item.level} · {setName(c, item.setId)}
            {item.id.startsWith('sim-') && <small className="good">Виртуальная вещь</small>}
            {item.id.startsWith('hand-') && <small className="good">Ручной ввод</small>}
            <small>
              {stats[item.main]} {statValue(item.main, mainValue(item.main, item.level))}
            </small>
          </summary>
          <small>
            {item.id} ‧{' '}
            {Object.entries(item.subStats)
              .map(([k, v]) => stats[k] + ' ' + statValue(k, v))
              .join(' · ')}
          </small>
        </details>
      ))}
    </div>
  )
}
function FightEditor({ p, c, close, update }: Props & { close: () => void }) {
  const [enemy, set] = useState(p.enemy)
  const [b, setB] = useState(p.battle)
  const [o, setO] = useState(p.options)
  const [team, setTeam] = useState(p.team)
  const waves = enemy.reinforcements
  const next = enemy.nextWave
  function selectGoal(mode: string, energy: 5 | 10 = 10) {
    const active = mode === 'waves'
    setB({ ...b, targetDamage: mode === 'time' ? (b.targetDamage ?? 1000000) : undefined })
    set({
      ...(active || mode === 'all' ? withHP(c, enemy) : enemy),
      defeatAll: mode === 'all' || undefined,
      nextWave: mode === 'all' ? next : undefined,
      turbulence: active ? undefined : enemy.turbulence,
      reinforcements: active ? { energy, goal: waves?.goal ?? 30 } : undefined,
    })
  }
  const invalid = encounter(enemy).findIndex(
    (f) => !f.name.trim() || ((waves || enemy.defeatAll || enemy.turbulence) && !f.maxHp),
  )
  return (
    <Modal title="Параметры боя" close={close} wide>
      <div className="modal-content stack">
        <WaveFormation
          group={enemy}
          apply={set}
          c={c}
          threshold={(targetDamage) => setB({ ...b, targetDamage })}
        />
        {(enemy.count > 1 || next) && <h3>Общие условия боя</h3>}
        <div className="fields two">
          <label className="field">
            Подкрепления
            <select
              aria-label="Подкрепления"
              value={enemy.defeatAll ? 'all' : (waves?.energy ?? 'off')}
              onChange={(e) =>
                selectGoal(
                  e.target.value === 'off' ? 'total' : e.target.value === 'all' ? 'all' : 'waves',
                  e.target.value === '5' ? 5 : 10,
                )
              }
            >
              <option value="off">Постоянные цели</option>
              <option value="all">До победы · +10 энергии</option>
              <option value="10">Замена · +10 энергии</option>
              <option value="5">Замена · +5 энергии</option>
            </select>
          </label>
          {!waves && (
            <label className="field">
              Турбулентность памяти
              <select
                value={enemy.turbulence ?? 'off'}
                onChange={(e) =>
                  set({ ...enemy, turbulence: e.target.value === 'echo' ? 'echo' : undefined })
                }
              >
                <option value="off">Нет</option>
                <option value="echo">Эхо тьмы · 4.7</option>
              </select>
            </label>
          )}
          {waves && (
            <Numeric
              label="Сколько врагов победить"
              min={1}
              max={100}
              value={waves.goal}
              onChange={(goal) => set({ ...enemy, reinforcements: { ...waves, goal: goal! } })}
            />
          )}
        </div>
        <small>
          {waves
            ? 'После атаки на место каждого поверженного противника выходит такой же с полным HP и стойкостью. За победу герой получает энергию с учётом восстановления. +5 соответствует «Чистому вымыслу». Сезонные правила не применяются.'
            : enemy.defeatAll
              ? 'После атаки побеждённые цели выбывают. Уцелевшие смыкаются. Следующая атака направлена в центр. Добивание даёт герою 10 единиц энергии с учётом восстановления.'
              : 'Постоянные цели остаются на поле при нулевом HP. Чтобы учесть добивания, выберите «До победы» или замену.'}
        </small>
        {enemy.turbulence && (
          <small>
            Урон базовых атак +50%. Каждая базовая атака даёт один заряд из 15. На 150, 250, 350 AV каждой
            волны и далее каждый заряд наносит случайной цели истинный урон. Обычный противник получает 12%
            своего максимума HP, элита 2%, босс 1,2%. При включении подкреплений эффект отключается.
          </small>
        )}
        <div className="fields three">
          {(['extraDefShred', 'extraResShred', 'extraVuln'] as const).map((k, i) => (
            <Numeric
              key={k}
              label={['Снижение защиты', 'Снижение сопр.', 'Входящий урон'][i]}
              min={0}
              max={[100, 200, 500][i]}
              step={0.1}
              value={100 * enemy[k]}
              unit="%"
              onChange={(n) => set({ ...enemy, [k]: n! / 100 })}
            />
          ))}
        </div>
        <EnemyAttacks c={c} enemy={enemy} set={set} />
        {(enemy.incoming ? enemy.incoming.rawDamage != null : enemy.attacks !== 'off') && (
          <>
            <Check
              label="Остановить при нехватке HP"
              checked={!!b.stopOnLethal}
              onChange={(value) => setB({ ...b, stopOnLethal: value || undefined })}
            />
            <small>
              {b.stopOnLethal
                ? 'Бой завершится на первом ударе или периодическом уроне, после которого персонажа не удалось спасти.'
                : 'Если персонажа не удалось спасти, бой продолжится с 1 HP. В отчёте появится предупреждение.'}
            </small>
          </>
        )}
        <h3>Старт и расчёт</h3>
        <div className="fields two">
          <label className="field">
            Цель поиска
            <select
              aria-label="Цель поиска"
              value={waves ? 'waves' : enemy.defeatAll ? 'all' : b.targetDamage ? 'time' : 'total'}
              onChange={(e) => selectGoal(e.target.value)}
            >
              <option value="total">Максимум урона</option>
              <option value="time">Быстрее достичь порога</option>
              <option value="all">Победить всех</option>
              <option value="waves">Победить с подкреплениями</option>
            </select>
          </label>
          {b.targetDamage && (
            <Numeric
              label="Целевой урон"
              value={b.targetDamage}
              min={1}
              max={1e12}
              onChange={(targetDamage) => setB({ ...b, targetDamage })}
            />
          )}
        </div>
        {enemy.defeatAll && (
          <small>
            {next
              ? 'Сначала сравниваем расход полных циклов, затем время до победы.'
              : 'Ищем самое быстрое добивание последней цели.'}{' '}
            При равенстве и для незавершённых боёв сравниваем снятые HP. У выбранных боссов учитываем обе
            полосы HP. В волнах 11.1.2, 12.1.2 и 12.2.2 при подходящих условиях учитываем призывы.
          </small>
        )}
        {waves && (
          <small>
            Считаем время до победы над {fmt(waves.goal)} противниками или до конца выбранных циклов. При
            равном времени и для незавершённых боёв сравниваем снятые HP. Последняя атака засчитывается
            целиком. Другие цели поиска отключат подкрепления.
          </small>
        )}
        {b.targetDamage && (
          <small>
            Ищем ротацию, которая раньше наберёт {fmt(b.targetDamage)} суммарного урона. При равном времени
            или недостижимой цели сравниваем урон за бой. Противники остаются на поле до конца.
          </small>
        )}
        <div className="fields two">
          <Numeric
            label="Очки навыков"
            min={0}
            max={5}
            value={b.startSP}
            onChange={(n) => setB({ ...b, startSP: n! })}
          />
          <Numeric
            label="Начальная энергия"
            step={0.1}
            min={0}
            max={100}
            value={b.startEnergyPct * 100}
            unit="%"
            onChange={(n) => setB({ ...b, startEnergyPct: n! / 100 })}
          />
          <label className="field">
            Критические удары
            <select
              value={o.critMode}
              onChange={(e) => setO({ ...o, critMode: e.target.value as Profile['options']['critMode'] })}
            >
              <option value="expected">По вероятности</option>
              <option value="always">Максимум</option>
              <option value="never">Без случайных критов</option>
            </select>
          </label>
          <Numeric
            label="Ширина поиска"
            min={1}
            max={24}
            value={o.beamWidth}
            onChange={(n) => setO({ ...o, beamWidth: n! })}
          />
        </div>
        {team.some((m) => hero(c, m.charId).energyMax != null) && (
          <details className="expand" open={p.team.some((m) => m.startEnergy != null) || undefined}>
            <summary>
              Энергия по героям{team.some((m) => m.startEnergy != null) ? ' · задана вручную' : ''}
            </summary>
            <div className="fields two">
              {team.map((m, i) => {
                const unit = hero(c, m.charId)
                if (unit.energyMax == null) return null
                return (
                  <Numeric
                    key={m.charId}
                    label={'Энергия · ' + (i + 1) + ' · ' + unit.name}
                    min={0}
                    max={unit.energyMax}
                    value={m.startEnergy}
                    step={0.01}
                    unit={'/ ' + unit.energyMax}
                    hint={fmt(unit.energyMax * b.startEnergyPct, 2)}
                    onChange={(startEnergy) => setTeam(team.with(i, { ...m, startEnergy }))}
                  />
                )
              })}
            </div>
            <small>
              В единицах до стартовых бонусов. Пустое поле использует общий процент. Значение сохраняется за
              героем при перестановке.
            </small>
          </details>
        )}
        <Check
          label="Задать начальные HP отряда"
          checked={!!b.startHpPct}
          onChange={(enabled) => setB({ ...b, startHpPct: enabled ? p.team.map(() => 1) : undefined })}
        />
        {b.startHpPct && (
          <>
            <div className="fields two">
              {p.team.map((m, i) => (
                <Numeric
                  key={i}
                  label={'HP · ' + (i + 1) + ' · ' + hero(c, m.charId).name}
                  min={0}
                  max={100}
                  step={0.01}
                  unit="%"
                  value={(b.startHpPct?.[i] ?? 1) * 100}
                  onChange={(n) =>
                    setB({
                      ...b,
                      startHpPct: Array.from(
                        { length: Math.max(b.startHpPct?.length ?? 0, p.team.length) },
                        (_, j) => (i === j ? n! / 100 : (b.startHpPct?.[j] ?? 1)),
                      ),
                    })
                  }
                />
              ))}
            </div>
            <small>
              Процент от максимума до боевых эффектов. 0% оставляет 1 HP. Значения закреплены за местами в
              отряде. На следующую волну переходит остаток HP.
            </small>
          </>
        )}
        {p.team.some((m) => m.charId === '1407') ? (
          <small>Кастория в отряде. Защита Лунного кокона действует автоматически.</small>
        ) : (
          <Check
            label="Кастория есть на аккаунте, Лунный кокон включён"
            checked={!!o.castorice}
            onChange={(castorice) => setO({ ...o, castorice: castorice || undefined })}
          />
        )}
        <AhaSettings team={p.team} choice={o.aha} set={(aha) => setO({ ...o, aha })} />
        <Check
          label="Использовать техники перед боем"
          checked={o.techniques}
          onChange={(techniques) => setO({ ...o, techniques })}
        />
        <Check
          label="Выключить эффекты с непроверяемым условием"
          checked={o.ignoreConditions}
          onChange={(ignoreConditions) => setO({ ...o, ignoreConditions })}
        />
        <small>
          Чем шире поиск, тем больше вариантов действий сохраняется на каждом ходу. Для героев на авто
          дополнительно проверяются все сочетания приоритетов навыка и базовой атаки. Глобальный максимум не
          гарантирован.
        </small>
      </div>
      <footer>
        {invalid >= 0 && (
          <small role="alert">
            Цель {invalid + 1} · укажите{' '}
            {encounter(enemy)[invalid].name.trim()
              ? enemy.turbulence || enemy.defeatAll
                ? 'максимум HP цели'
                : 'максимум HP для подкреплений'
              : 'название'}
            .
          </small>
        )}
        <button
          className="primary"
          disabled={invalid >= 0}
          onClick={() => {
            update({ ...p, team, enemy, battle: b, options: o })
            close()
          }}
        >
          Готово
        </button>
      </footer>
    </Modal>
  )
}
export function Setup({
  inventory,
  p,
  c,
  presets,
  update,
  load,
  fight,
  setFight,
}: {
  presets: Preset[]
  load: (p: Profile) => void
  fight: boolean
  setFight: (open: boolean) => void
} & Props) {
  const [edit, setEdit] = useState<number | null>(null)
  const [picking, setPicking] = useState(false)
  const [pickError, setPickError] = useState('')
  const pool = useMemo(() => c.characters.map((h) => h.member), [c])
  const owned = useMemo(() => (inventory ? scanTeams(c, inventory).available : undefined), [c, inventory])
  function pick(team: Member[]) {
    try {
      update(validateProfile(withTeam(p, team), c))
      setPicking(false)
    } catch (e) {
      setPickError(errorText(e))
    }
  }
  const [expand, expandFight] = useState(false)
  const current = presets.findIndex((x) => JSON.stringify(x.profile) === JSON.stringify(p))
  return (
    <div className="setup">
      <section className="card" id="setup-team" tabIndex={-1}>
        <div className="section-heading">
          <h3>
            <UsersRound />
            Отряд
          </h3>
          <small>{p.team.length} / 4</small>
        </div>
        <div className="setup-pickers">
          <button
            className="primary"
            onClick={() => {
              setPickError('')
              setPicking(true)
            }}
          >
            <UsersRound size={17} />
            Выбрать героев
          </button>
          <PresetPicker c={c} presets={presets} current={current} load={load} />
        </div>
        {picking && (
          <HeroPicker
            c={c}
            pool={pool}
            initial={p.team}
            owned={owned}
            error={pickError}
            apply={pick}
            close={() => setPicking(false)}
          />
        )}
        {presets[current]?.note && (
          <details className="preset-help" key={current}>
            <summary>Как работает отряд</summary>
            <p>{presets[current].note}</p>
            <div className="inline wrap">
              <small>Гайды Prydwen</small>
              {p.team.map((t) => {
                const h = hero(c, t.charId)
                return h.guide ? (
                  <a className="link" href={h.guide} key={t.charId} rel="noreferrer" target="_blank">
                    {h.name}
                  </a>
                ) : null
              })}
            </div>
          </details>
        )}
        <div className="party">
          {p.team.map((m, i) => {
            const h = hero(c, m.charId)
            return (
              <button className="party-row" key={m.charId} onClick={() => setEdit(i)}>
                <Avatar id={m.charId} size={49} />
                <span className="unit-name">
                  <b>
                    <span className="visually-hidden">Настроить </span>
                    {h.name}{' '}
                    <span aria-hidden="true">
                      <Element id={h.element} />
                    </span>
                  </b>
                  <small>
                    {m.level && m.level < 80 ? 'Ур. ' + m.level + ' · ' : ''}
                    {lcName(c, m)}
                  </small>
                </span>
                <span className="rank">
                  {rankText(m)}
                  {m.lightcone ? ' S' + m.lightcone.superimposition : ''}
                </span>
                <ChevronRight />
              </button>
            )
          })}
        </div>
        {p.team.length < 4 && (
          <button className="ghost full" onClick={() => setEdit(p.team.length)}>
            <Plus />
            Добавить героя
          </button>
        )}
      </section>
      <button className="mobile-fight ghost" aria-expanded={expand} onClick={() => expandFight(!expand)}>
        <Crosshair />
        Условия боя{' '}
        <span>
          {p.battle.cycles} цикл. · {encounter(p.enemy).length} цел.
        </span>
        <SlidersHorizontal />
      </button>
      <section id="setup-fight" tabIndex={-1} className={'card stack fight' + (expand ? ' show' : '')}>
        <div className="section-heading">
          <h3>
            <Crosshair />
            Условия боя
          </h3>
          <button
            className="icon"
            title="Параметры боя"
            aria-label="Параметры боя"
            onClick={() => setFight(true)}
          >
            <SlidersHorizontal />
          </button>
        </div>
        <Hall p={p} stages={c.stages} update={update} />
        <label className="field">
          {p.enemy.nextWave ? 'Волна 1 · противник' : 'Противник'}
          <select
            aria-label="Противник"
            value={c.enemies.findIndex((v) => v.name === p.enemy.name)}
            onChange={(e) => {
              const template = c.enemies[+e.target.value]
              if (!template) return
              const enemy = changeEnemy(p.enemy, 0, template)
              update({
                ...p,
                enemy:
                  p.enemy.reinforcements || p.enemy.turbulence || p.enemy.defeatAll
                    ? withHP(c, enemy)
                    : enemy,
              })
            }}
          >
            <option value={-1} disabled>
              {p.enemy.name}
            </option>
            {c.enemies.map((v, i) => (
              <option key={i} value={i}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        <button className="inline spread foe" onClick={() => setFight(true)}>
          <span>
            Ур. {p.enemy.level} · {(p.enemy.bars ?? 1) > 1 ? p.enemy.bars + '×' : ''}
            {fmt(p.enemy.toughness, 1)} стойкости
          </span>
          <span className="inline">
            {p.enemy.weak.map((k) => (
              <Element id={k} key={k} size={17} />
            ))}
          </span>
        </button>
        <div className="fields two">
          <label className="field">
            Циклы
            <select
              aria-label="Циклы"
              value={p.battle.cycles}
              onChange={(e) => update({ ...p, battle: { ...p.battle, cycles: +e.target.value } })}
            >
              {levelOptions(1, 10)}
            </select>
          </label>
          <label className="field">
            Цели
            <select
              aria-label="Цели"
              value={p.enemy.count}
              onChange={(e) => update({ ...p, enemy: resizeFormation(p.enemy, +e.target.value) })}
            >
              {levelOptions(1, 5)}
            </select>
          </label>
        </div>
        {p.enemy.sides?.map(
          (foe, i) =>
            foe && (
              <small key={i}>
                {i + 2} · {foe.name} · ур. {foe.level}
              </small>
            ),
        )}
        {p.enemy.nextWave && (
          <button className="link" onClick={() => setFight(true)}>
            Волна 2 · {p.enemy.nextWave.foes.map((f) => f.name).join(', ')}
          </button>
        )}
        {(p.options.castorice || p.team.some((m) => m.charId === '1407')) && (
          <small>Защита Лунного кокона</small>
        )}
        {p.options.aha && p.options.aha !== 'off' && !p.team.some((m) => m.charId === '1511') && (
          <small>Глобальный эффект Ахи · {p.options.aha === 'owned' ? 'без сигнатуры' : p.options.aha}</small>
        )}
        {p.enemy.turbulence && <small>Эхо тьмы · +50% урона базовых атак</small>}
        {!p.enemy.incoming && <small>{attackSummary(p.enemy)}</small>}
        {p.enemy.incoming &&
          (p.enemy.mode !== 'broken' || (p.enemy.nextWave && p.enemy.nextWave.mode !== 'broken')) && (
            <small>
              Атака по{' '}
              {
                { all: 'отряду', first: 'первому герою', aggro: 'агро', blast: 'агро и соседям' }[
                  p.enemy.incoming.target
                ]
              }{' '}
              ·{' '}
              {p.enemy.incoming.rawDamage == null
                ? '−' + fmt((p.enemy.incoming.hpLoss ?? 0) * 100, 1) + '% HP'
                : fmt(p.enemy.incoming.rawDamage, 1) + ' до защиты'}{' '}
              · +{fmt(p.enemy.incoming.energy, 1)} эн.
            </small>
          )}
        <button className="ghost full" onClick={() => setFight(true)}>
          Все параметры боя
          <ChevronRight />
        </button>
        {p.enemy.defeatAll && (
          <button className="link" onClick={() => setFight(true)}>
            Цель · победить всех{p.enemy.nextWave ? ' в двух волнах' : ''}
          </button>
        )}
        {p.enemy.reinforcements && (
          <button className="link" onClick={() => setFight(true)}>
            Подкрепления · победить {fmt(p.enemy.reinforcements.goal)}
          </button>
        )}
        {p.battle.targetDamage && (
          <button className="link" onClick={() => setFight(true)}>
            Цель · быстрее нанести {fmt(p.battle.targetDamage)}
          </button>
        )}
      </section>
      {edit !== null && (
        <Suspense
          fallback={
            <Modal title="Настройка героя" close={() => setEdit(null)} wide>
              <div className="modal-content" role="status">
                Загрузка редактора…
              </div>
            </Modal>
          }
        >
          <UnitEditor
            inventory={inventory}
            pool={pool}
            owned={owned}
            p={p}
            c={c}
            i={edit}
            update={update}
            close={() => setEdit(null)}
          />
        </Suspense>
      )}
      {fight && <FightEditor p={p} c={c} update={update} close={() => setFight(false)} />}
    </div>
  )
}
