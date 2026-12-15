import { test } from 'node:test'
import assert from 'node:assert/strict'
import { presets, makeMember } from '../server/catalog.js'
import { rank, run } from '../server/model.js'

test('explicit lineup comparison reroutes targeted buffs and reproduces an independent full-team run', () => {
  const p = structuredClone(presets[0].profile)
  p.team[1].policy.buffTarget = p.team[0].charId
  p.team[2].policy.buffTarget = p.team[3].charId
  const original = JSON.stringify(p)
  const replacement = makeMember('1220')
  assert.throws(() => rank(p, 0, [replacement]))
  const result = rank(p, 0, [replacement], 'lineup')
  assert.equal(result.baseline, run(p).total)
  assert.equal(JSON.stringify(p), original)
  p.team[0] = replacement
  p.team[1].policy.buffTarget = replacement.charId
  const r = run(p)
  const row = result.rows.find((v) => v.index === 0)
  assert.equal(row.total, r.total)
  assert.equal(row.damage, r.byMember[0].damage)
  assert.equal(row.rotation, r.rotation[replacement.charId])
})
test('lineup comparison guards duplicate forms, missing targets, bad input and unknown light cones', () => {
  const p = structuredClone(presets[0].profile)
  p.team[3] = makeMember('8001')
  const m = makeMember('1220')
  for (const invalid of [
    null,
    {},
    makeMember('8008'),
    p.team[2],
    { ...m, lightcone: { id: '99999', superimposition: 1 } },
    { ...m, policy: { ...m.policy, buffTarget: '1102' } },
    { ...m, policy: { ...m.policy, buffTarget: m.charId } },
  ]) {
    assert.throws(
      () => rank(p, 0, [invalid], 'lineup'),
      (e) => e.constructor.name === 'InputError',
    )
  }
  assert.doesNotThrow(() => rank(p, 0, [{ ...m, lightcone: p.team[1].lightcone }], 'lineup'))
  assert.throws(() => rank(p, 0, [m], 'unknown'))
})
