import { useState } from 'react'
import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import { validateProfile } from '../shared/schema.js'
import { maxSteps, validSequence, sequenceSteps } from '../shared/strategy.js'
import { Progression, TraceMap } from './trace-map'
import { HeroPicker } from './hero-picker'
import { EquipmentEditor } from './equipment-editor'
import { PieceEditor } from './piece-editor'
import { Priority, firstRule } from './priority'
import {
  type Profile,
  type Member,
  type Catalog,
  type Inventory,
  type Piece,
  supportLabel,
  hero,
  elements,
  paths,
  stats,
  flat,
  fmt,
  replaceMember,
  errorText,
} from './domain'
import { PreviewBar, usePreview, PanelSources } from './preview'
import { Avatar, Numeric, Modal, Notice, Segments } from './ui'

function PolicyButtons<T extends string>({
  name,
  labels,
  value,
  select,
}: {
  name: string
  labels: Record<T, string>
  value: T
  select: (v: T) => void
}) {
  return (
    <div className="field">
      {name}
      <div role="group" aria-label={name} className="policy-choices">
        {(Object.keys(labels) as T[]).map((key) => (
          <button key={key} value={key} aria-pressed={value === key} onClick={() => select(key)}>
            {labels[key]}
          </button>
        ))}
      </div>
    </div>
  )
}

export default function UnitEditor({
  inventory,
  pool,
  owned,
  c,
  p,
  i,
  update,
  close,
}: {
  c: Catalog
  p: Profile
  i: number
  pool: Member[]
  owned?: Member[]
  inventory?: Inventory
  update: (v: Profile) => void
  close: () => void
}) {
  const [m, setM] = useState<Member | undefined>(p.team[i])
  const [picker, setPicker] = useState(!m)
  const [tab, setTab] = useState<'gear' | 'traces' | 'panel' | 'policy'>('gear')
  const [fine, editFine] = useState<Piece['slot']>()
  const preview = usePreview(p, i, fine || picker ? undefined : m)
  const [error, setError] = useState('')
  const [move, setMove] = useState(i)
  const char = m && hero(c, m.charId)
  function save() {
    try {
      const next = replaceMember(p, i, m)
      if (move !== i) {
        const [member] = next.team.splice(i, 1)
        next.team.splice(move, 0, member)
      }
      update(validateProfile(next, c))
      close()
    } catch (e) {
      setError(errorText(e))
    }
  }
  if (picker || !m || !char)
    return (
      <HeroPicker
        c={c}
        single
        pool={pool}
        owned={owned}
        initial={m ? [m] : []}
        locked={p.team.filter((_, j) => i !== j).map((t) => t.charId)}
        apply={([next]) => {
          setM(structuredClone(next))
          setPicker(false)
          setError('')
          setTab('gear')
        }}
        close={m ? () => setPicker(false) : close}
      />
    )
  const change = (part: Partial<Member>) => {
    setError('')
    setM({
      ...m,
      ...part,
      ...('lightcone' in part && !('coneSource' in part) ? { coneSource: undefined } : {}),
    })
  }
  const policy = (changePolicy: Partial<Member['policy']>) =>
    change({ policy: { ...m.policy, ...changePolicy } })
  const stages = m.charId === '1213'
  const validSteps = validSequence(m.policy.sequence, stages)
  const basePanel = preview?.data?.equipped
  const statsKeys = Object.keys(m.statOverrides)
  if (fine)
    return (
      <PieceEditor
        c={c}
        p={p}
        m={m}
        i={i}
        inventory={inventory}
        initialSlot={fine}
        cancel={() => editFine(undefined)}
        apply={(items) => {
          change({ relics: { items } })
          editFine(undefined)
        }}
      />
    )
  return (
    <Modal title="Настройка героя" close={close} wide>
      <div className="modal-content hero-editor stack">
        <div className="inline intro">
          <Avatar id={char.id} size={60} />
          <div>
            <h2>{char.name}</h2>
            <small>
              {paths[char.path]} · {elements[char.element]} · ур. {m.level ?? 80}
            </small>
            {char.guide && (
              <a className="link" href={char.guide} rel="noreferrer" target="_blank">
                Гайд Prydwen ↗
              </a>
            )}
          </div>
          <button className="ghost" onClick={() => setPicker(true)}>
            Заменить
          </button>
        </div>
        {char.support !== 'tested' && (
          <Notice>
            {char.support === 'auto'
              ? 'Навыки разобраны автоматически. Уникальные механики могут отсутствовать.'
              : 'Частичная модель. Ротация и условия срабатывания приближённые.'}
          </Notice>
        )}
        <Segments
          choices={{ gear: 'Сборка', traces: 'Следы', panel: 'Характеристики', policy: 'Ротация' }}
          value={tab}
          onChange={setTab}
        />
        {tab !== 'policy' && <PreviewBar value={preview} />}
        {statsKeys.length > 0 && (
          <Notice>
            Значения вручную имеют приоритет над экипировкой. Задано полей — {statsKeys.length}.{' '}
            <button className="link" onClick={() => change({ statOverrides: {} })}>
              Сбросить
            </button>
          </Notice>
        )}
        {(tab === 'traces' || tab === 'gear') && <Progression m={m} change={change} />}
        {tab === 'traces' && <TraceMap m={m} char={char} change={change} />}
        {tab === 'gear' && (
          <EquipmentEditor
            c={c}
            m={m}
            p={p}
            i={i}
            inventory={inventory}
            change={change}
            editFine={(slot = 'head') => editFine(slot)}
          />
        )}
        {tab === 'panel' && (
          <>
            <p>
              Для точного ввода укажите характеристики до боя. В пустых полях серым показаны значения текущей
              экипировки. Восстановление энергии указывается сверх базовых 100%.
            </p>
            {preview?.data && <PanelSources data={preview.data} />}
            <div className="fields two">
              {(
                [
                  'atk',
                  'hp',
                  'def',
                  'spd',
                  'critRate',
                  'critDmg',
                  'breakEffect',
                  'elementDmg',
                  'effectHitRate',
                  'effectRes',
                  'energyRegen',
                  'elation',
                ] as const
              ).map((k) => {
                const scale = flat(k) ? 1 : 100
                const max =
                  (
                    {
                      spd: 500,
                      atk: 20000,
                      hp: 50000,
                      def: 20000,
                      critRate: 300,
                      energyRegen: 200,
                      effectHitRate: 500,
                      effectRes: 500,
                    } as Record<string, number>
                  )[k] || 1000
                return (
                  <Numeric
                    label={stats[k]}
                    key={k}
                    step={0.01}
                    value={m.statOverrides[k] != null ? m.statOverrides[k]! * scale : undefined}
                    min={flat(k) ? 1 : k === 'elementDmg' ? -90 : 0}
                    max={max}
                    hint={basePanel ? fmt(basePanel[k] * scale, 2) : 'Авто'}
                    unit={scale === 100 ? '%' : ''}
                    onChange={(n) => {
                      const so = { ...m.statOverrides }
                      if (n === undefined) delete so[k]
                      else so[k] = n / scale
                      change({ statOverrides: so })
                    }}
                  />
                )
              })}
            </div>
          </>
        )}
        {tab === 'policy' && (
          <>
            <PolicyButtons
              name="Стратегия"
              labels={{
                auto: 'Автоматический поиск',
                basicOnly: 'Базовая атака',
                skillFirst: stages ? 'Максимальное доступное усиление' : 'Навык при наличии очков',
                sequence: 'Своя цепочка',
                priority: 'Правила приоритета',
              }}
              value={m.policy.mode}
              select={(mode) =>
                policy({
                  mode,
                  ...(!validSteps && { sequence: 'EAA' }),
                  ...(mode === 'priority' &&
                    !m.policy.rules && { rules: [firstRule], fallback: 'A' as const }),
                })
              }
            />
            {m.policy.mode === 'priority' && <Priority value={m.policy} edit={policy} stages={stages} />}
            {m.policy.mode === 'sequence' && (
              <>
                <label className="field">
                  Цепочка действий
                  <input
                    value={m.policy.sequence}
                    maxLength={maxSteps * 4 + 1}
                    aria-invalid={!validSteps}
                    spellCheck={false}
                    onChange={(e) =>
                      policy({
                        sequence: e.target.value
                          .toUpperCase()
                          .replace(/\s/g, '')
                          .replaceAll('А', 'A')
                          .replaceAll('Е', 'E'),
                      })
                    }
                  />
                </label>
                {!validSteps ? (
                  <small role="alert">
                    Введите от 1 до {maxSteps} действий.{' '}
                    {stages ? 'Доступны A, A+, A++, A+++ и E.' : 'Доступны A и E.'}
                  </small>
                ) : (
                  <small>
                    {sequenceSteps(m.policy.sequence).length} / {maxSteps} · Повтор по кругу
                  </small>
                )}
                <small>
                  A — базовая атака, E — {stages ? 'максимальное доступное усиление' : 'навык'}. Без очков
                  вместо E используется A. Каждый выбор внутри хода сдвигает цепочку. Сверхспособности и
                  автоматические атаки её не сдвигают.
                </small>
              </>
            )}
            {stages && (m.policy.mode === 'priority' || m.policy.mode === 'sequence') && (
              <small>
                A+, A++ и A+++ задают точную ступень усиления. Если очков навыков и Чешуй дракона не хватит,
                герой использует A.
              </small>
            )}
            <PolicyButtons
              name="Сверхспособность"
              labels={{
                asap: 'При готовности',
                auto: 'Подобрать момент',
                beforeEnemy: 'Перед ходом противника',
                afterTurn: 'После своего хода',
                off: 'Не использовать',
              }}
              value={m.policy.ultMode}
              select={(ultMode) => policy({ ultMode })}
            />
            {m.policy.ultMode === 'beforeEnemy' && (
              <small>
                Один раз непосредственно перед запланированным ходом цели. Если противник задержан, новый
                момент зависит от обновлённой шкалы. Для контратак включите входящие атаки.
              </small>
            )}
            {m.policy.ultMode === 'asap' && (
              <small>
                Если энергия заполнилась от действия героя, сверхспособность можно вставить до окончания его
                усилений и дополнительного хода Зеле.
              </small>
            )}
            {m.policy.ultMode === 'afterTurn' && (
              <small>
                После завершения собственного хода, если хватает энергии. Между ходами ресурс сохраняется.
              </small>
            )}
            <div className="field">
              Цель усилений
              <div className="target-heroes" role="group" aria-label="Цель усилений">
                <button
                  value=""
                  aria-pressed={!m.policy.buffTarget}
                  onClick={() => policy({ buffTarget: null })}
                >
                  Автоматически
                </button>
                {p.team
                  .filter((_, j) => j !== i)
                  .map((t) => (
                    <button
                      key={t.charId}
                      value={t.charId}
                      aria-pressed={m.policy.buffTarget === t.charId}
                      onClick={() => policy({ buffTarget: t.charId })}
                    >
                      <Avatar id={t.charId} size={34} />
                      {hero(c, t.charId).name}
                    </button>
                  ))}
              </div>
            </div>
            {preview?.data?.support && (
              <small>
                {supportLabel(c, preview.data.support)}.{' '}
                {preview.data.support.kind === 'preference'
                  ? 'Кирена также учитывает уже выданные Оды.'
                  : preview.data.support.auto
                    ? 'Экипировка может изменить выбор. Чтобы сохранить цель при подборе, выберите союзника вручную.'
                    : null}
              </small>
            )}
            {char.support !== 'tested' && (
              <PolicyButtons
                name="Бонус-атаки за ход при авторазборе"
                labels={{ default: 'По умолчанию', '0': '0', '1': '1', '2': '2', '3': '3' }}
                value={m.policy.fuaPerTurn == null ? 'default' : String(m.policy.fuaPerTurn)}
                select={(v) => policy({ fuaPerTurn: v === 'default' ? null : Number(v) })}
              />
            )}
            <div className="inline spread">
              <b>Место в отряде · {move + 1}</b>
              <div className="inline">
                <button
                  disabled={!move}
                  className="ghost"
                  aria-label="Передвинуть выше"
                  onClick={() => setMove(move - 1)}
                >
                  <ArrowUp />
                </button>
                <button
                  className="ghost"
                  disabled={move >= Math.max(p.team.length - 1, i)}
                  aria-label="Передвинуть ниже"
                  onClick={() => setMove(move + 1)}
                >
                  <ArrowDown />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
      <footer>
        {error && <Notice alert>{error}</Notice>}
        <div className="inline spread">
          {p.team.length > 1 && p.team[i] ? (
            <button
              className="link danger"
              onClick={() => {
                update(replaceMember(p, i))
                close()
              }}
            >
              <Trash2 />
              Убрать из отряда
            </button>
          ) : (
            <span />
          )}
          <button className="primary" disabled={!validSteps} onClick={save}>
            Готово
          </button>
        </div>
      </footer>
    </Modal>
  )
}
