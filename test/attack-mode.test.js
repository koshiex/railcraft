import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog, presets } from '../server/catalog.js'
import { withNode, waveMatch } from '../shared/hall.js'
import { attackMode, setAttackMode, attackSummary } from '../shared/attack-mode.js'
import { encounter } from '../shared/formation.js'
import { validateProfile } from '../shared/schema.js'
import { run } from '../server/model.js'

test('Attack selector can disable a manual override, restore the active foe, or preserve an explicitly passive slot', () => {
  const p = structuredClone(presets[0].profile)
  assert.equal(attackMode(p.enemy), 'auto')
  const original = structuredClone(p.enemy)
  p.enemy.incoming = { target: 'first', hpLoss: 0, energy: 0 }
  assert.equal(attackMode(p.enemy), 'first')
  const off = setAttackMode(p.enemy, catalog, 'off')
  assert.equal(attackMode(off), 'off')
  assert.equal(off.incoming, undefined)
  assert.equal(p.enemy.incoming.target, 'first')
  const on = setAttackMode(off, catalog, 'auto')
  assert.deepEqual(on, original)
  delete on.attackId
  assert.equal(attackMode(on), 'auto')
  assert.match(attackSummary(on), /нет сценария/i)
  assert.equal(setAttackMode(setAttackMode(on, catalog, 'off'), catalog, 'auto').attackId, undefined)
})
test('Old named profiles are unchanged on load and only gain a model on explicit activation', () => {
  const p = structuredClone(presets[0].profile)
  delete p.enemy.attacks
  delete p.enemy.attackId
  assert.equal(attackMode(p.enemy), 'off')
  assert.equal(attackSummary(p.enemy), 'Без атак')
  const enemy = setAttackMode(p.enemy, catalog, 'auto')
  assert.equal(enemy.attackId, 1005012)
  assert.equal(p.enemy.attackId, undefined)
  assert.ok(run(validateProfile({ ...p, enemy }, catalog)).timeline.some((e) => e.incoming))
})
test('legacy activation preserves edited first intervals on the second wave', () => {
  const p = withNode(presets[0].profile, catalog.stages, '7.2')
  const f = p.enemy.nextWave.foes.find((e) => e.attackId === 8033020)
  delete p.enemy.attacks
  delete f.attackId
  delete f.attackGroup
  f.initialAVRatio = 0.3
  const activated = setAttackMode(p.enemy, catalog, 'auto')
  assert.equal(activated.nextWave.foes.find((e) => e.attackId === 8033020).initialAVRatio, 0.3)
})
test('Legacy Hall opponents match exact level, HP and name before activation across two waves', () => {
  for (const node of ['3.1', '7.2', '9.2', '10.2', '11.1', '12.1', '12.2']) {
    const p = withNode(presets[0].profile, catalog.stages, node)
    const saved = structuredClone(p.enemy)
    delete saved.attacks
    for (const f of encounter(saved)) {
      // This old export predated the 0 AV opening.
      if (f.attackId === 8033020) delete f.initialAVRatio
      delete f.attackId
      delete f.attackGroup
    }
    const activated = setAttackMode(saved, catalog, 'auto')
    assert.equal(waveMatch(catalog.stages, activated)?.stage.key, node + '.1')
    assert.deepEqual(activated, p.enemy)
    assert.ok(validateProfile({ ...p, enemy: activated }, catalog))
    const disabled = setAttackMode(saved, catalog, 'off')
    assert.equal(attackMode(disabled), 'off')
    assert.deepEqual(setAttackMode(disabled, catalog, 'auto'), p.enemy)
  }
})
