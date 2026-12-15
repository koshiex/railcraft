import { AttackPlan } from './attack-plan'
import { automatic } from '../shared/attacks.js'
import { useState } from 'react'
import { ELEMENTS } from '../shared/schema.js'
import { enemyStats } from '../shared/enemies.js'
import { lineup, opponent, changeEnemy, totalHP, resizeFormation, enemyCopy } from '../shared/formation.js'
import { type Enemy, type Catalog, fmt, elements } from './domain'
import { Check, Numeric, Element, Segments } from './ui'
import { protections, defenseNotes, layers } from '../shared/protection.js'

type Foe = NonNullable<NonNullable<Enemy['sides']>[number]>
function sourceOf(c: Catalog, enemy: Foe) {
  return Object.hasOwn(c.enemySources, enemy.name) ? c.enemySources[enemy.name] : undefined
}
export function withHP(c: Catalog, enemy: Enemy) {
  const fill = (foe: Foe) => foe.maxHp ?? enemyStats(sourceOf(c, foe), foe.level)?.maxHp ?? 100000
  return {
    ...enemy,
    maxHp: fill(enemy),
    sides: enemy.sides?.map((f) => f && { ...f, maxHp: fill(f) }),
  }
}
const names = ['Основная', 'Слева', 'Справа', 'Дальняя слева', 'Дальняя справа']
type FormationProps = { group: Enemy; apply: (e: Enemy) => void; c: Catalog; threshold: (n: number) => void }
export function WaveFormation({ group: enemy, apply, ...props }: FormationProps) {
  const [wave, selectWave] = useState<'first' | 'next'>('first')
  const next = enemy.nextWave
  const second = wave === 'next' && next
  const group = second
    ? {
        ...enemy,
        ...enemyCopy(second.foes[0]),
        count: second.foes.length,
        mode: second.mode,
        sides: second.foes.slice(1),
        nextWave: undefined,
      }
    : enemy
  function editGroup(value: Enemy) {
    if (second) apply({ ...enemy, nextWave: { mode: value.mode, foes: lineup(value).map(enemyCopy) } })
    else apply(value)
  }
  return (
    <>
      {enemy.defeatAll && (
        <div className="stack">
          <Check
            label="Вторая волна"
            checked={!!next}
            onChange={(enabled) => {
              apply({
                ...enemy,
                nextWave: enabled ? { mode: enemy.mode, foes: lineup(enemy).map(enemyCopy) } : undefined,
              })
              selectWave(enabled ? 'next' : 'first')
            }}
          />
          {next && (
            <>
              <Segments value={wave} choices={{ first: 'Волна 1', next: 'Волна 2' }} onChange={selectWave} />
              <label className="field">
                Цели в волне
                <select
                  aria-label="Цели в волне"
                  value={group.count}
                  onChange={(e) => editGroup(resizeFormation(group, +e.target.value))}
                >
                  {[1, 2, 3, 4, 5].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
              <small>
                {second
                  ? 'Во второй волне у каждой цели свои настройки. '
                  : 'При создании второй волны копируются настройки первой. '}
                Смена цели поиска отключит вторую волну.
              </small>
            </>
          )}
        </div>
      )}
      <Formation
        key={second ? 'next' : 'first'}
        {...props}
        group={group}
        independent={!!second}
        apply={editGroup}
      />
      <Segments
        value={group.mode}
        choices={{ normal: 'Пробитие', locked: 'Без пробития', broken: 'Уже пробит' }}
        onChange={(mode) => editGroup({ ...group, mode })}
      />
    </>
  )
}
function Formation({ group, apply, c, threshold, independent }: FormationProps & { independent: boolean }) {
  const [selected, select] = useState(0)
  const position = selected < group.count ? selected : 0
  const enemy: Foe = opponent(group, position)
  const source = sourceOf(c, enemy)
  const ref = enemyStats(source, enemy.level)
  const sum = totalHP(group, ref?.maxHp)
  const waves = group.reinforcements || group.defeatAll
  const canSummon =
    group.defeatAll &&
    group.mode === 'normal' &&
    !group.nextWave &&
    group.count === 1 &&
    !enemy.nextPhase &&
    !enemy.gluttony
  const swarm = enemy.behavior === 'swarm'
  const legion =
    !enemy.behavior &&
    enemy.nextPhase === 'legion' &&
    group.defeatAll &&
    group.mode === 'normal' &&
    group.count === 1 &&
    !group.nextWave
  const scripted =
    legion ||
    (swarm && canSummon) ||
    (enemy.behavior === 'sam' && group.mode === 'normal' && group.count === 1)
  const scriptName = legion ? 'Никадора' : swarm ? 'Роя' : 'Сэма'
  const needsSolo =
    'Нужны «Победить всех» и «Пробитие». Босс один в последней волне, с одной полосой HP без Заражения.'
  const mirror = position > 0 && !group.sides?.[position - 1]
  function set(next: Foe) {
    apply(changeEnemy(group, position, next))
  }
  function changeScript(behavior?: Foe['behavior']) {
    set({
      ...enemy,
      behavior,
      attackId:
        behavior === 'zandar'
          ? 4044010
          : behavior
            ? undefined
            : enemy.behavior === 'zandar'
              ? undefined
              : enemy.attackId,
      scriptAttack: undefined,
      nemesis: undefined,
    })
  }
  function setTemplate(value: string) {
    if (value === 'main') apply(changeEnemy(group, position, null))
    else if (value === 'manual') set(enemy)
    else {
      const template = c.enemies[+value]
      set(waves || group.turbulence ? withHP(c, template) : template)
    }
  }
  return (
    <>
      {(group.count > 1 || independent) && (
        <>
          <div className="fields two">
            <label className="field">
              Позиция противника
              <select
                aria-label="Позиция противника"
                value={position}
                onChange={(e) => select(+e.target.value)}
              >
                {lineup(group).map((foe, i) => (
                  <option key={i} value={i}>
                    {i + 1} · {names[i]} · {foe.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              Параметры цели
              <select
                aria-label="Параметры цели"
                value={mirror ? 'main' : 'manual'}
                onChange={(e) => setTemplate(e.target.value)}
              >
                {position > 0 && !independent && <option value="main">Как у основной</option>}
                <option value="manual">Задать отдельно</option>
                <optgroup label="Взять за основу">
                  {c.enemies.map((foe, i) => (
                    <option key={i} value={i}>
                      {foe.name}
                    </option>
                  ))}
                </optgroup>
              </select>
            </label>
          </div>
          <small>
            {mirror
              ? 'Изменения основной цели применяются и к этой позиции. Для редактирования выберите «Задать отдельно» или противника из списка.'
              : 'Взрывные атаки по основной цели задевают ближайших соседей слева и справа. Каждой позиции можно задать свой сценарий атак.'}
          </small>
        </>
      )}
      {mirror ? (
        <div className="inline wrap">
          <b>
            {enemy.name} · ур. {enemy.level}
          </b>
          {enemy.weak.map((k: Enemy['weak'][number]) => (
            <Element key={k} id={k} size={17} />
          ))}
          <small>
            {fmt(enemy.spd, 2)} скорости · {fmt(enemy.toughness * (enemy.bars ?? 1), 2)} стойкости
          </small>
        </div>
      ) : (
        <div className="stack" key={position}>
          <label className="field">
            Название противника
            <input
              value={enemy.name}
              maxLength={60}
              onChange={(e) => set({ ...enemy, name: e.target.value })}
            />
          </label>
          <div className="fields two">
            {(['level', 'spd', 'toughness'] as const).map((k, i) => (
              <Numeric
                key={k}
                label={['Уровень', 'Скорость', 'Стойкость полосы'][i]}
                min={1}
                max={[120, 500, 1000][i]}
                step={k === 'level' ? 1 : 0.1}
                value={enemy[k]}
                onChange={(n) => set({ ...enemy, [k]: n })}
              />
            ))}
            <Numeric
              label="Число полос"
              min={1}
              max={9}
              value={enemy.bars ?? 1}
              onChange={(bars) => set({ ...enemy, bars: bars === 1 ? undefined : bars })}
            />
          </div>
          <div className="fields two">
            <Numeric
              label="Первая шкала, %"
              min={0}
              max={200}
              step={0.1}
              value={(enemy.initialAVRatio ?? 1) * 100}
              onChange={(n) => set({ ...enemy, initialAVRatio: n === 100 ? undefined : n! / 100 })}
            />
            <label className="field">
              Защита цели
              <select
                aria-label="Защита цели"
                value={enemy.protection ?? 'off'}
                onChange={(e) =>
                  set({
                    ...enemy,
                    protection: e.target.value === 'off' ? undefined : (e.target.value as Foe['protection']),
                  })
                }
              >
                <option value="off">Нет</option>
                {Object.entries(protections).map(([id, name]) => (
                  <option value={id} key={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <small>
            Первый ход через {fmt((10000 * (enemy.initialAVRatio ?? 1)) / enemy.spd, 2)} AV, следующие каждые{' '}
            {fmt(10000 / enemy.spd, 2)} AV без учёта сдвигов и контроля.
          </small>
          {enemy.protection && (
            <small>
              {defenseNotes[enemy.protection]}
              {enemy.protection in layers &&
                ' Броня восстанавливается в конце хода врага, если он смог действовать. Для учёта потерь укажите HP.'}
            </small>
          )}
          {(enemy.bars ?? 1) > 1 && (
            <small>
              Всего {fmt(enemy.toughness * enemy.bars!, 2)} стойкости. Каждая полоса даёт урон пробития.
              Задержка хода и эффекты срабатывают только на последней. Модель переносит избыток снижения на
              следующую полосу и считает множитель урона по одной полосе.
            </small>
          )}
          <div className="fields two">
            <label className="field">
              Тип противника
              <select
                value={enemy.boss ? 'boss' : enemy.elite === false ? 'normal' : 'elite'}
                onChange={(e) =>
                  set({
                    ...enemy,
                    elite: e.target.value !== 'normal',
                    boss: e.target.value === 'boss' || undefined,
                  })
                }
              >
                <option value="elite">Элита</option>
                <option value="boss">Босс</option>
                <option value="normal">Обычный</option>
              </select>
            </label>
            <Numeric
              label="Макс. HP цели"
              min={1}
              max={1e10}
              hint={waves || group.turbulence ? 'Обязательно' : 'Без ограничения'}
              value={enemy.maxHp}
              onChange={(maxHp) => set({ ...enemy, maxHp })}
            />
          </div>
          {!enemy.scriptAttack &&
            enemy.behavior !== 'sam' &&
            enemy.behavior !== 'swarm' &&
            enemy.nextPhase !== 'legion' && (
              <AttackPlan foe={enemy} set={set} active={automatic(group) && group.mode !== 'broken'} />
            )}
          {(enemy.prize || (waves && enemy.elite === false)) && (
            <>
              <Check
                label="Приз Торговца удачей"
                checked={enemy.prize === 'fortune'}
                onChange={(on) => set({ ...enemy, prize: on ? 'fortune' : undefined })}
              />
              {enemy.prize && (
                <small>
                  {waves
                    ? 'Награда за добивание зависит от типа атаки. Ульта даёт до 2 ОН и 20 энергии каждому до бонусов.'
                    : 'Приз доступен в режиме с добиванием целей.'}
                </small>
              )}
            </>
          )}
          {(enemy.nextPhase || group.defeatAll) && (
            <label className="field">
              Смена фазы
              <select
                value={enemy.nextPhase ?? ''}
                onChange={(e) =>
                  set({
                    ...enemy,
                    attackId: e.target.value === 'legion' ? undefined : enemy.attackId,
                    nextPhase: (e.target.value || undefined) as Foe['nextPhase'],
                    scriptAttack:
                      !enemy.behavior && enemy.nextPhase === 'legion' ? undefined : enemy.scriptAttack,
                    copies: e.target.value === 'legion' ? true : undefined,
                  })
                }
              >
                <option value="">Одна полоса HP</option>
                <option value="dream">Две полосы · энергия отряду</option>
                <option value="embers">Две полосы · Похититель пламени</option>
                <option value="legion">Две полосы · общее тело</option>
              </select>
              <small>
                {group.defeatAll
                  ? 'HP и стойкость задаются для каждой полосы. На второй босс действует сразу.'
                  : 'Вторая полоса доступна в режиме «Победить всех».'}
              </small>
            </label>
          )}
          {(group.defeatAll || enemy.gluttony) && (
            <div>
              <Check
                label="Заражение Ненасытности II"
                checked={!!enemy.gluttony}
                onChange={(on) => set({ ...enemy, gluttony: on || undefined })}
              />
              <small>
                {group.defeatAll
                  ? 'После последней полосы появится ещё ' +
                    (enemy.nextPhase ? '72' : '40') +
                    '% HP. Половину снимет подавление.'
                  : 'Доступно в режиме «Победить всех».'}
              </small>
            </div>
          )}
          {enemy.nextPhase === 'legion' &&
            group.defeatAll &&
            (group.count === 1 && !group.nextWave ? (
              <div>
                <Check
                  label="Призыв копий"
                  checked={!!enemy.copies}
                  onChange={(on) => set({ ...enemy, copies: on })}
                />
                <small>
                  После первого хода на каждой полосе. За уничтоженную копию босс теряет до 13,5% HP. При
                  включённых ударах есть повторные призывы, на второй полосе ещё Страх и поглощение. Интервал
                  повторов приблизительный.
                </small>
              </div>
            ) : (
              <small>Копии доступны, когда босс один в последней волне.</small>
            ))}
          {(enemy.boss || enemy.behavior || legion) && (
            <>
              <Check
                label="Репликация генов Ужаса роя"
                checked={enemy.behavior === 'swarm'}
                onChange={(on) => changeScript(on ? 'swarm' : undefined)}
              />
              {enemy.behavior === 'swarm' &&
                (canSummon ? (
                  <>
                    <label className="field">
                      <span>Заклятый враг</span>
                      <select
                        aria-label="Заклятый враг"
                        value={enemy.nemesis ?? ''}
                        onChange={(e) => set({ ...enemy, nemesis: +e.target.value || undefined })}
                      >
                        <option value="">Основной герой</option>
                        {[1, 2, 3, 4].map((n) => (
                          <option key={n} value={n}>
                            Герой в слоте {n}
                          </option>
                        ))}
                      </select>
                    </label>
                    <small>
                      Герой получает ход и +200 п. п. эффекта пробития. Только он и его призыв могут критовать
                      по жукам. Если слот пуст или занят недоступным героем, выберем основного. Параметры
                      жуков из 12.1.2.
                    </small>
                  </>
                ) : (
                  <small>{needsSolo}</small>
                ))}
              <Check
                label="Смена режима Зандара"
                checked={enemy.behavior === 'zandar'}
                onChange={(on) => changeScript(on ? 'zandar' : undefined)}
              />
              {enemy.behavior === 'zandar' && (
                <small>
                  {canSummon
                    ? 'Пара воинов через 41,18 AV. Каждая смена режима даёт ещё +50% уязвимости. Прислужники как на 11.1.2.'
                    : needsSolo}
                </small>
              )}
              <Check
                label="Вторичное сгорание Сэма"
                checked={enemy.behavior === 'sam'}
                onChange={(on) => changeScript(on ? 'sam' : undefined)}
              />
              {scripted && (
                <>
                  <Check
                    label={'Удары ' + scriptName + ' по отряду'}
                    checked={!!enemy.scriptAttack}
                    onChange={(on) =>
                      set({
                        ...enemy,
                        attackId: on ? undefined : enemy.attackId,
                        scriptAttack: on
                          ? (c.stages.find((w) => w.key === (legion ? '12.2.2' : swarm ? '12.1.2' : '10.2.2'))
                              ?.positions[0].foe.scriptAttack ?? (swarm || legion ? 625.5117 : 610.10575))
                          : undefined,
                      })
                    }
                  />
                  {enemy.scriptAttack ? (
                    <Numeric
                      label={'Сила атаки ' + scriptName}
                      value={enemy.scriptAttack}
                      min={1}
                      max={1000000}
                      step={0.01}
                      onChange={(scriptAttack) => set({ ...enemy, scriptAttack })}
                    />
                  ) : (
                    <small>
                      {legion
                        ? 'Удары Никадора, Слава и Тело титана отключены.'
                        : swarm
                          ? 'Жуки заряжают босса. Удары Роя и Выветривание отключены.'
                          : 'Без сценарных ударов и потери HP за горящие очки навыков.'}
                    </small>
                  )}
                </>
              )}
              {enemy.behavior === 'sam' && (
                <small>
                  {group.mode === 'normal' && group.count === 1
                    ? 'Стойкость защищена до второго хода. Затем Сэм теряет HP, ускоряется на 50% и получает пять единиц Энергии плавления.'
                    : 'Эффект работает у одиночной цели в режиме «Пробитие».'}
                </small>
              )}
            </>
          )}
          <small>
            Тип влияет на выветривание и кровотечение. HP задаёт предел кровотечения и пороги здоровья для
            талантов, например у Герты.
          </small>
          {source && (
            <details className="expand">
              <summary>Справочные параметры · ур. {enemy.level}</summary>
              {ref ? (
                <div className="stack">
                  <small>
                    Скорость {fmt(ref.spd, 2)} · Сопротивление эффектам {fmt(100 * ref.effectRes, 1)}% · HP ≈{' '}
                    {fmt(ref.maxHp)}
                  </small>
                  <div className="inline wrap">
                    <button
                      className="ghost small"
                      onClick={() =>
                        set({
                          ...enemy,
                          spd: ref.spd,
                          effectRes: ref.effectRes,
                          controlRes: source.controlRes,
                          statusRes: source.statusRes,
                        })
                      }
                    >
                      Взять скорость и сопротивления эффектам
                    </button>
                    <button className="ghost small" onClick={() => set({ ...enemy, maxHp: ref.maxHp })}>
                      Подставить HP
                    </button>
                    {!position && (
                      <button
                        className="ghost small"
                        disabled={!!waves || !sum}
                        onClick={() => threshold(sum!)}
                      >
                        Искать по сумме HP
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <small>Для уровней с 101 по 119 в таблице нет данных. Укажите значения вручную.</small>
              )}
              <small>
                Обычная версия противника, одна фаза, без усилений конкретного этапа. HP рассчитано по
                базовому значению и уровню. От уровня зависят защита до 100-го уровня и сила атаки, если она
                не задана вручную. Скорость, сопротивления и HP применяются кнопками.
              </small>
              <a href={source.url} target="_blank" rel="noreferrer">
                Таблица на HSR Wiki
              </a>
            </details>
          )}
          <h3>Уязвимости и сопротивления</h3>
          <small>Значок переключает уязвимость. Сопротивление задаётся отдельно.</small>
          <div className="weak-grid">
            {ELEMENTS.map((k) => (
              <div key={k} className="inline">
                <button
                  className="weak-btn"
                  aria-pressed={enemy.weak.includes(k)}
                  aria-label={'Уязвимость · ' + elements[k]}
                  onClick={() =>
                    set({
                      ...enemy,
                      weak: enemy.weak.includes(k) ? enemy.weak.filter((x) => x !== k) : [...enemy.weak, k],
                    })
                  }
                >
                  <Element id={k} size={20} />
                </button>
                <Numeric
                  label={elements[k]}
                  min={-100}
                  max={90}
                  value={100 * enemy.res[k]}
                  unit="%"
                  onChange={(n) => set({ ...enemy, res: { ...enemy.res, [k]: n! / 100 } })}
                />
              </div>
            ))}
          </div>
          <h3>Сопротивление ослаблениям</h3>
          <Check
            label="Иммунитет к Горению"
            checked={!!enemy.burnImmune}
            onChange={(v) => set({ ...enemy, burnImmune: v || undefined })}
          />
          <div className="fields two">
            <Numeric
              label="Сопротивление эффектам"
              min={0}
              max={100}
              value={(enemy.effectRes ?? 0) * 100}
              unit="%"
              step={0.1}
              onChange={(n) => set({ ...enemy, effectRes: n! / 100 })}
            />
            <Numeric
              label="Сопротивление контролю"
              min={0}
              max={100}
              value={(enemy.controlRes ?? 0) * 100}
              unit="%"
              step={0.1}
              onChange={(n) => set({ ...enemy, controlRes: n! / 100 })}
            />
          </div>
          <div className="fields three">
            {(['freeze', 'entanglement', 'imprisonment'] as const).map((key, i) => (
              <Numeric
                key={key}
                label={['Заморозка', 'Связывание', 'Заключение'][i]}
                unit="%"
                min={0}
                max={100}
                step={0.1}
                value={enemy.statusRes?.[key] != null ? 100 * enemy.statusRes[key] : undefined}
                hint={fmt((enemy.controlRes ?? 0) * 100, 1)}
                onChange={(n) =>
                  set({
                    ...enemy,
                    statusRes: { ...enemy.statusRes, [key]: n === undefined ? undefined : n / 100 },
                  })
                }
              />
            ))}
          </div>
          <small>
            Значение для конкретного статуса заменяет общее сопротивление контролю. Очистите поле для возврата
            к общему значению. Шанс проверяется в серии боёв для поддерживаемых умений и пробития. Полная
            невосприимчивость к контролю действует и в основном расчёте.
          </small>
        </div>
      )}
    </>
  )
}
