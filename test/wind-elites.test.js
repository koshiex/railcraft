import test from 'node:test'
import assert from 'node:assert/strict'
import { close, setup } from '../test-support/battle.js'
import { advance, hookApi, logToArray } from '../vendor/engine2/sim.js'
import { cleanse } from '../vendor/engine2/enemy-effects.js'
import { interruptEnemy } from '../vendor/engine2/enemy-actions.js'
import { recoverable } from '../vendor/engine2/health.js'

function fight(attackId, cycles = 2, res = 0, spd = 10) {
  const ids = [1105, 1106, 1002]
  const f = setup(ids, {
    cycles,
    enemy: { attackId, attacks: 'auto', spd: 100, level: 80 },
    stats: ids.map(() => ({ hp: 60000, def: 2000, atk: 1000, energyRegen: 0, spd, effectRes: res })),
  })
  return {
    ...f,
    play() {
      advance(f.st, f.ctx)
      return logToArray(f.st.log).filter((e) => e.enemyMove)
    },
  }
}

test('Stormbringer buffs only subsequent actions using the number of already wind-sheared recipients', () => {
  const f = fight(8003050, 4)
  const [slash, charge, storm, first, second] = f.play()
  assert.equal(slash.enemyMove.id, 800305002)
  const n = slash.incoming.length
  assert.equal(slash.incoming[0].effects[0].chance, 1)
  assert.equal(storm.enemyMove.id, 800305004)
  close(storm.enemyMove.strength, slash.enemyMove.strength)
  assert.deepEqual(
    charge.enemyMove.aimed,
    slash.incoming.map((x) => x.charId),
  )
  assert.equal(storm.enemyMove.windStacks, n)
  close(first.enemyMove.strength, slash.enemyMove.strength * (1 + 0.08 * n))
  close(second.enemyMove.strength, slash.enemyMove.strength * (1 + 0.08 * first.enemyMove.windStacks))
  assert.ok(second.enemyMove.windStacks <= 5)
  interruptEnemy(f.st.enemy, f.ctx.foes[0].cfg)
  assert.equal(f.st.enemy.windStacks, undefined)
})

test('a cleansed storm lock cannot be passed to a freshly wind-sheared neighbour', () => {
  const f = fight(8003050, 2, 0, 80)
  const [, lock] = f.play()
  assert.ok(lock.enemyMove.aimed.length > 0)
  for (const c of Object.values(f.st.custom)) if (c.threats) delete c.threats.wind
  f.st.custom[1105].threats = { wind: { level: 80, raw: 1, left: 3, stacks: 1 } }
  // This wind is new. Dispel must have removed the old aim along with
  // the original effect, even when reapplied to the same character.
  const target = f.st.custom[1105]
  delete target.windAim
  for (const unit of f.st.units) unit.nextAv = 500
  const storm = f.play().at(-1)
  assert.equal(storm.enemyMove.id, 800305006)
  assert.equal(storm.enemyMove.energy, 0)
  assert.equal(storm.incoming, undefined)
})

test('Black Prana restricts recovery for two turns without SPHitBase, damage, or the return of lost HP on cleanse', () => {
  const f = fight(2023030, 1)
  f.st.enemy.attackTurn = 2
  const [ritual, thorn] = f.play()
  assert.equal(ritual.enemyMove.id, 202303005)
  assert.equal(ritual.enemyMove.energy, 0)
  assert.equal(ritual.incoming, undefined)
  assert.equal(ritual.enemyMove.afflicted.length, 3)
  assert.equal(ritual.enemyMove.afflicted[0].effects[0].amount, 0.3)
  const i = f.ctx.members.findIndex((m) => m.charId !== thorn.incoming[0].charId)
  const api = hookApi(f.st, f.ctx, i)
  close(api.custom.hpRatio, 0.7)
  close(api.custom.hpLimit, 0.7)
  close(recoverable(api.custom, 1), 0)
  assert.equal(api.unit.energy, 0)
  assert.equal(cleanse(api), 'prana')
  assert.equal(api.custom.hpLimit, undefined)
  close(api.custom.hpRatio, 0.7)
  close(recoverable(api.custom, 1), 0.3)
})

test('Prana expires with the victim, respects Effect RES, and is cancelled while the caster is broken', () => {
  const f = fight(2023030, 3, 0, 90)
  f.st.enemy.attackTurn = 2
  f.play()
  f.st.enemy.nextAv = 1000
  assert.equal(f.st.custom[1105].hpLimit, 0.7)
  for (let i = 0; i < 4; i++) f.act()
  assert.equal(f.st.custom[1105].hpLimit, undefined)
  const immune = fight(2023030, 1, 1)
  immune.st.enemy.attackTurn = 2
  for (const c of immune.play()[0].enemyMove.afflicted) assert.equal(c.effects[0].success, false)
  const broken = fight(2023030, 1)
  Object.assign(broken.st.enemy, { charging: true, attackTurn: 2 })
  interruptEnemy(broken.st.enemy, broken.ctx.foes[0].cfg)
  assert.ok(!broken.play().some((e) => e.enemyMove.id === 202303005))
})
