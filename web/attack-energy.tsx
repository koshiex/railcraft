import { fmt, hero, type Catalog, type AttackEnergy, type Report } from './domain'
import { Avatar } from './ui'

export function AttackLedger({
  c,
  rows,
  iterations,
}: {
  c: Catalog
  rows: Pick<Report['byMember'][number], 'charId' | 'enemyEnergy' | 'spriteReceived' | 'antinomy'>[]
  iterations?: number
}) {
  const n = iterations ?? 1
  if (!rows.some((r) => r.enemyEnergy)) return null
  const sum = (key: keyof AttackEnergy) => rows.reduce((s, m) => s + (m.enemyEnergy?.[key] ?? 0), 0) / n
  const mean = iterations != null
  const title = mean ? 'Энергия от атак за бой' : 'Энергия от атак'
  return (
    <section className="attack-ledger" aria-label={title}>
      <div className="inline wrap spread">
        <h3>{title}</h3>
        <b>
          +{fmt(sum('credited'), 2)} ед.{sum('drained') > 0 && ' · потеряно ' + fmt(sum('drained'), 2)}
        </b>
      </div>
      <small>
        {mean ? 'Среднее за ' + fmt(n) + ' боёв. ' : ''}Зачислено за прямые попадания, включая атаки по
        площади и по щитам. Энергия от талантов и контратак не входит в сумму.
      </small>
      <div className="attack-grid">
        {rows.map(({ charId, enemyEnergy: t, spriteReceived: pet, antinomy }) => {
          const unit = hero(c, charId)
          return (
            <div className="attack-row" key={charId}>
              <div className="inline spread">
                <span className="inline">
                  <Avatar size={28} id={charId} />
                  <strong>{unit.name}</strong>
                </span>
                <b>{unit.energyMax == null ? 'Особая шкала' : '+' + fmt((t?.credited ?? 0) / n, 2)}</b>
              </div>
              <small>
                {fmt((t?.attacks ?? 0) / n, mean ? 2 : 0)} получ. атак
                {unit.energyMax != null && (
                  <>
                    {' '}
                    · база {fmt((t?.base ?? 0) / n, 2)} · с бонусами {fmt((t?.generated ?? 0) / n, 2)}
                  </>
                )}
              </small>
              {t && t.overflow > 1e-6 && (
                <small className="energy-excess">Сверх лимита · {fmt(t.overflow / n, 2)}</small>
              )}
              {!!t?.drained && (
                <small className="energy-excess">Метка Аквилы · −{fmt(t.drained / n, 2)} ед.</small>
              )}
              {!!t?.sprite && <small>Из них за духа · +{fmt(t.sprite / n, 2)}</small>}
              {pet && (
                <small>
                  Дух · урон {fmt(pet.taken, 1)} HP · щит {fmt(pet.absorbed, 1)} · поражений{' '}
                  {pet.defeats ?? 0}
                </small>
              )}
              {antinomy && (
                <small>
                  Антиномия · использовано {antinomy.used} из {antinomy.grants}
                </small>
              )}
            </div>
          )
        })}
      </div>
    </section>
  )
}
