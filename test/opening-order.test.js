import assert from 'node:assert/strict'
import test from 'node:test'
import { close, setup } from '../test-support/battle.js'

for (const source of [0, 1]) {
  test('Ruan Mei technique after Black Swan E2 initialization, caster slot ' + source, () => {
    const ids = source ? [1307, 1303] : [1303, 1307]
    const { st, stats, logs } = setup(ids, {
      gear: ids.map((id) => ({ eidolon: id === 1307 ? 2 : 6 })),
      options: { techniques: true, ignoreConditions: false },
    })
    assert.deepEqual(
      logs().map((l) => [l.charId, l.action]),
      [['1303', 'T']],
    )
    assert.equal(st.units[source].energy, 30)
    assert.equal(st.sp, 5)
    assert.ok(st.custom['1307'].arcana[0] > 30)
    close(stats(1 - source).dmgBonus.all, 0.412)
  })

  test('Castorice receives Newbud from Mydei E6 entry heal, healer slot ' + source, () => {
    const ids = source ? [1407, 1404] : [1404, 1407]
    const { st, stats } = setup(ids, {
      gear: ids.map((id) => ({ eidolon: id === 1404 ? 6 : 0 })),
    })
    const heal = stats(source).hp * 0.27
    close(st.units[1 - source].energy, 34000 * 0.3 + Math.min(4080, heal))
    close(st.custom['1407'].restored[source], heal)
    assert.equal(st.units[source].nextAv, 0)
  })
}
