import { invasionHP } from '../shared/formation.js'
import { rankText } from '../shared/affinitive.js'
import { Settings2, ChevronDown } from 'lucide-react'
import { identity } from '../shared/schema.js'
import { fmt, hero, levels, type Catalog, type Member, type Stage } from './domain'
import { Avatar, Element, Check } from './ui'
import { HallLineup } from './hall'
import { AhaSettings } from './aha'
import { floorSettings, floorStages, type Candidate, type Half, type Settings } from './floor'
import { ahaEquipped } from '../shared/aha.js'
import type { Inventory } from './domain'

export type Choice = { key: string; ids: string[] }
export const auto = (): Choice => ({ key: 'auto', ids: [] })
export function chosen(
  half: Half,
  pick: Choice,
  teams: Candidate[],
  pool: Member[],
  c: Catalog,
): Candidate[] {
  if (pick.key === 'auto') return teams
  if (pick.key !== 'custom') return teams.filter((t) => t.key === pick.key)
  const team = pick.ids.flatMap((id) => pool.filter((m) => m.charId === id))
  if (!team.length || team.length !== pick.ids.filter(Boolean).length) return []
  return [{ key: 'custom' + half, name: team.map((m) => hero(c, m.charId).name).join(' · '), team }]
}
function FormationBrief({ waves }: { waves: Stage[] }) {
  return (
    <details className="floor-waves">
      <summary>
        <span>Все противники</span>
        <ChevronDown size={15} />
      </summary>
      <div>
        {waves.map((w) => (
          <div key={w.key}>
            <small>
              Волна {w.key.at(-1)} · ур. {w.level}
            </small>
            {w.positions.map(({ foe: f, phases }, i) => (
              <div className="inline spread wrap" key={i}>
                <b>
                  {f.name}
                  {phases > 1 ? ' · ' + phases + ' полосы HP' : ''}
                </b>
                <span className="inline">
                  {f.weak.map((el) => (
                    <Element key={el} id={el} size={16} />
                  ))}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </details>
  )
}

export function SideSelector({
  half,
  c,
  pick,
  change,
  pool,
  teams,
  selected,
  focus,
  waves,
}: {
  half: Half
  c: Catalog
  pick: Choice
  change: (v: Choice) => void
  pool: Member[]
  teams: Candidate[]
  selected: Candidate[]
  focus: number[]
  waves: Stage[]
}) {
  const single = pick.key !== 'auto' ? selected[0] : undefined
  return (
    <section className="card stack floor-choice">
      <div className="inline wrap spread">
        <h3>Узел {half}</h3>
        <small>
          {fmt(
            waves
              .flatMap((w) => w.positions)
              .reduce((s, f) => s + f.foe.maxHp! * f.phases + invasionHP(f.foe), 0),
          )}{' '}
          HP
        </small>
      </div>
      <label className="field">
        Отряд на узел {half}
        <select
          aria-label={'Отряд на узел ' + half}
          value={pick.key}
          onChange={(e) => change({ ...pick, key: e.target.value })}
        >
          <option value="auto">Подобрать · {teams.length} отр.</option>
          <option value="custom">Собрать вручную</option>
          {teams.map((t) => (
            <option key={t.key} value={t.key}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      {pick.key === 'custom' ? (
        <div className="manual-party">
          {[0, 1, 2, 3].map((i) => {
            const current = pick.ids[i]
            return (
              <label key={i} className="inline">
                {current ? <Avatar id={current} size={32} /> : <span>{i + 1}</span>}
                <select
                  aria-label={'Герой ' + (i + 1) + ' · узел ' + half}
                  value={current ?? ''}
                  onChange={(e) => {
                    const ids = pick.ids.slice()
                    ids[i] = e.target.value
                    change({ ...pick, ids })
                  }}
                >
                  <option value="">Свободное место</option>
                  {pool.map((m) => (
                    <option
                      key={m.charId}
                      value={m.charId}
                      disabled={pick.ids.some(
                        (id, j) => j !== i && id && identity(id) === identity(m.charId),
                      )}
                    >
                      {hero(c, m.charId).name} · {rankText(m)}
                    </option>
                  ))}
                </select>
              </label>
            )
          })}
        </div>
      ) : single ? (
        <div className="floor-mini-party">
          {single.team.map((m) => (
            <div key={m.charId}>
              <Avatar id={m.charId} size={36} />
              <small>{hero(c, m.charId).name}</small>
            </div>
          ))}
        </div>
      ) : null}
      <div className="floor-focus">
        {waves.map((w, i) => {
          const { foe, phases } = w.positions[focus[i]]
          return (
            <div key={w.key} className="floor-focus-wave">
              <span>
                Волна {i + 1} · {w.positions.length} цел. {phases > 1 ? ' · ' + phases + ' полосы HP' : ''}
              </span>
              <div className="inline wrap spread">
                <b>{foe.name}</b>
                <span className="inline">
                  {foe.weak.map((v) => (
                    <Element key={v} id={v} size={16} />
                  ))}
                </span>
              </div>
            </div>
          )
        })}
      </div>
      <FormationBrief waves={waves} />
    </section>
  )
}
export function FloorOptions({
  c,
  settings: s,
  update,
  file,
}: {
  c: Catalog
  settings: Settings
  update: (s: Settings) => void
  file?: Inventory
}) {
  const stages = floorStages(s.floor, c.stages)
  const owned = file?.characters.some((m) => m.charId === '1511')
  const cone = file?.cones.find((l) => l.owner === '1511') ?? file?.configuredCones?.['1511']
  return (
    <>
      <div className="fields three floor-select">
        <label className="field">
          Этаж
          <select
            aria-label="Этаж"
            value={s.floor}
            onChange={(e) => {
              const floor = +e.target.value
              update({ ...s, floor, focus: floorSettings(floor, c.stages).focus })
            }}
          >
            {levels(1, 12).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Лимит интервалов
          <select
            aria-label="Лимит интервалов"
            value={s.cycles}
            onChange={(e) => update({ ...s, cycles: +e.target.value })}
          >
            {levels(1, 10).map((n) => (
              <option key={n} value={n}>
                {n} на узел
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          Ширина поиска
          <select
            aria-label="Ширина поиска"
            value={s.beamWidth}
            onChange={(e) => update({ ...s, beamWidth: +e.target.value })}
          >
            {[1, 2, 4, 8, 12, 16, 24].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="inline wrap">
        <Check
          label="Атаки противников"
          checked={s.attacks}
          onChange={(attacks) => update({ ...s, attacks })}
        />
        {s.attacks && (
          <Check
            label="Остановить при нехватке HP"
            checked={!!s.stopOnLethal}
            onChange={(stopOnLethal) => update({ ...s, stopOnLethal })}
          />
        )}
        {s.attacks && (
          <Check
            label="Лунный кокон вне отряда с Касторией"
            checked={!!s.castorice}
            onChange={(castorice) => update({ ...s, castorice })}
          />
        )}
        {s.attacks && s.floor === 12 && (
          <Check
            label="Удары Никадора"
            checked={s.nikador}
            onChange={(nikador) => update({ ...s, nikador })}
          />
        )}
        <Check label="Эхо тьмы" checked={s.echo} onChange={(echo) => update({ ...s, echo })} />
        <Check
          label="Техники отряда"
          checked={s.techniques}
          onChange={(techniques) => update({ ...s, techniques })}
        />
      </div>
      <details className="expand">
        <summary>
          <Settings2 size={15} /> Выбор целей и эффект Ахи
        </summary>
        <div className="stack">
          {file ? (
            <Check
              label="Глобальный эффект Ахи из инвентаря"
              checked={s.aha !== 'off'}
              disabled={!owned}
              onChange={(v) => update({ ...s, aha: v ? ahaEquipped(cone) : 'off' })}
            />
          ) : (
            <AhaSettings choice={s.aha} set={(aha) => update({ ...s, aha })} />
          )}
          <small>
            {file && !owned ? 'Ахи нет среди доступных героев выгрузки. ' : ''}Если эффект включён и Аха в
            одном отряде, второй получает бонус с учётом надетого на Аху конуса.
          </small>
          <div className="fields two floor-sides">
            {[0, 2].map((first) => (
              <div className="stack" key={first}>
                <h3>Узел {first / 2 + 1}</h3>
                {[first, first + 1].map((i) => (
                  <HallLineup
                    key={stages[i].key}
                    selected={stages[i]}
                    focus={s.focus[i]}
                    setFocus={(value) => update({ ...s, focus: s.focus.with(i, value) })}
                    wave={i - first + 1}
                  />
                ))}
              </div>
            ))}
          </div>
        </div>
      </details>
    </>
  )
}
