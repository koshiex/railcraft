import { attackMode, setAttackMode } from '../shared/attack-mode.js'
import { hasPlannedAttacks } from '../shared/attacks.js'
import type { Enemy, Catalog } from './domain'
import { hasLegionAttacks, hasSamAttacks, hasSwarmAttacks } from '../shared/formation.js'
import { Numeric } from './ui'

type Attack = NonNullable<Enemy['incoming']>
type Amount = NonNullable<Attack['adjacent']>

function fields({ hpLoss, rawDamage, energy }: Amount) {
  return rawDamage == null ? { hpLoss: hpLoss ?? 0, energy } : { rawDamage, energy }
}
function DamageFields({
  value,
  side = false,
  update,
}: {
  value: Amount
  side?: boolean
  update: (next: Amount) => void
}) {
  const { energy, rawDamage, hpLoss } = value
  return (
    <>
      {rawDamage != null ? (
        <Numeric
          key="raw"
          label={side ? 'Урон по соседям' : 'Урон до защиты'}
          min={0}
          max={1000000}
          step={0.1}
          value={rawDamage}
          onChange={(n) => update({ energy, rawDamage: n! })}
        />
      ) : (
        <Numeric
          key="net"
          label={side ? 'Потеря HP соседями' : 'Потеря HP'}
          min={0}
          max={100}
          step={0.1}
          unit="%"
          value={(hpLoss ?? 0) * 100}
          onChange={(n) => update({ energy, hpLoss: n! / 100 })}
        />
      )}
      <Numeric
        label={side ? 'Энергия соседям' : 'Энергия за удар'}
        min={0}
        max={100}
        step={0.1}
        value={energy}
        onChange={(n) => update({ ...fields(value), energy: n! })}
      />
    </>
  )
}
export function EnemyAttacks({ enemy, set, c }: { enemy: Enemy; set: (enemy: Enemy) => void; c: Catalog }) {
  const mode = attackMode(enemy)
  function onChange(incoming: Attack) {
    set({ ...setAttackMode(enemy, c, 'auto'), incoming })
  }
  const { incoming: hit, nextWave } = enemy
  const legion = hasLegionAttacks(enemy)
  const sam = hasSamAttacks(enemy)
  const swarm = hasSwarmAttacks(enemy)
  const off = enemy.mode === 'broken' && (!nextWave || nextWave.mode === 'broken')
  const main = fields(hit ?? { hpLoss: 0, energy: 0 })
  const side = hit?.adjacent ?? main
  function setTarget(value: string) {
    if (value === 'off' || value === 'auto') return set(setAttackMode(enemy, c, value))
    const target = value as Attack['target']
    onChange({ target, ...main, ...(target === 'blast' ? { adjacent: side } : {}) })
  }
  function setUnits(raw: boolean) {
    if (!hit) return
    const units = (energy: number, start: number) =>
      raw ? { rawDamage: start, energy } : { hpLoss: 0, energy }
    onChange({
      target: hit.target,
      ...units(hit.energy, 2000),
      ...(hit.target === 'blast' ? { adjacent: units(side.energy, 1000) } : {}),
    })
  }
  return (
    <>
      <h3>Атаки противников</h3>
      <div className="fields two">
        <label className="field">
          Кого атакует
          <select
            aria-label="Кого атакует"
            disabled={off}
            value={mode}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="auto">
              {legion && !sam
                ? 'По сценарию Никадора'
                : swarm && !sam
                  ? 'По сценарию Роя'
                  : sam && !swarm && !legion
                    ? 'По сценарию Сэма'
                    : 'По сценарию противников'}
            </option>
            <option value="off">Без атак</option>
            {mode === 'legacy' && (
              <option disabled value="legacy">
                Прежний сценарий босса
              </option>
            )}
            <optgroup label="Контрольный удар вручную">
              <option value="first">Первого героя</option>
              <option value="aggro">Одного по агро</option>
              <option value="blast">По агро и соседям</option>
              <option value="all">Весь отряд</option>
            </optgroup>
          </select>
        </label>
        {hit && !off && (
          <label className="field">
            Как задать удар
            <select
              aria-label="Как задать удар"
              value={hit.rawDamage == null ? 'net' : 'raw'}
              onChange={(e) => setUnits(e.target.value === 'raw')}
            >
              <option value="net">Потеря HP в процентах</option>
              <option value="raw">Урон до защиты</option>
            </select>
          </label>
        )}
      </div>
      {hit && !off && (
        <>
          <div className="fields two">
            <DamageFields
              value={main}
              update={(next) =>
                onChange({ target: hit.target, ...next, ...(hit.adjacent ? { adjacent: hit.adjacent } : {}) })
              }
            />
            {hit.target === 'blast' && (
              <DamageFields value={side} side update={(adjacent) => onChange({ ...hit, adjacent })} />
            )}
          </div>
          {(hit.target === 'blast' || hit.target === 'aggro') && (
            <small>
              Агро — вес героя при выборе цели. Противник чередует героев по весам, в серии выбирает случайно.
              Провокация и парирование Юньли важнее весов. Духи памяти не участвуют.
              {hit.target === 'blast'
                ? ' Взрыв задевает героев слева и справа от цели. Расстановку можно менять стрелками в карточке героя.'
                : ''}
            </small>
          )}
          {legion && <small>Ваши параметры заменяют удары Никадора.</small>}
          {swarm && (
            <small>
              Ваши параметры заменяют удары Роя. Жуки продолжают заряжать босса и не накладывают Выветривание.
            </small>
          )}
          {sam && (
            <small>
              Ваши параметры заменяют удары Сэма. Расход HP за горящие очки навыков по-прежнему зависит от
              силы атаки босса.
            </small>
          )}
        </>
      )}
      {!off && mode === 'auto' && (
        <small>
          {hasPlannedAttacks(enemy) || legion || swarm || sam
            ? 'Каждый активный противник действует по своей скорости. Удары дают энергию даже под щитом. При выборе цели учитываются агро, провокация и доступные духи памяти. В серии боёв цели и эффекты разыгрываются заново.'
            : 'Нет сценария атак. Выберите его в параметрах противника или задайте контрольный удар.'}
        </small>
      )}
      {!off && mode === 'off' && (
        <small>
          Противники пропускают атаки. Их ходы для восстановления стойкости и периодического урона
          сохраняются.
        </small>
      )}
      {off ? (
        <small>Постоянно пробитая цель не атакует.</small>
      ) : !hit && (sam || swarm || legion) ? (
        <small>
          {legion &&
            'У Никадора есть атаки по агро, по соседям, по всему отряду и с десятью отскоками. При зарядке герои получают Славу. '}
          {sam && 'Сэм бьёт по агро, по соседям и по всему отряду. '}
          {swarm &&
            'Жаложуки атакуют Заклятого врага и накладывают до пяти слоёв Выветривания. При Репликации босс выбирает другую основную цель, если может. '}{' '}
        </small>
      ) : (
        hit && (
          <small>
            Одно попадание за ход основной цели.{' '}
            {hit.rawDamage == null
              ? 'Задайте потерю от максимума HP после защиты и щитов. Даже при 0% потери возможны контратаки.'
              : 'Укажите урон до защиты, эффектов и щитов. В хронологии виден расчёт удара, в ротации — на какой удар не хватило HP.'}{' '}
            Энергия задана до бонуса восстановления.{' '}
            {hit.rawDamage == null && 'Фиксированная потеря оставляет минимум 1 HP.'}
          </small>
        )
      )}
    </>
  )
}
