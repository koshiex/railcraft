import { test } from 'node:test'
import assert from 'node:assert/strict'
import { close, setup } from '../test-support/battle.js'
import { advance } from '../vendor/engine2/sim.js'

// https://wikiwiki.jp/star-rail/開拓者-記憶#discussion_spirit_skill2
test('Mem mirroring is active for natural ticks on the enemy turn and attributed to the DoT owner', () => {
  for (const [id, base] of [
    [1005, 1305],
    [1108, 1521],
  ]) {
    const b = setup([8007, id], {
      start: 1,
      policy: [{ buffTarget: String(id) }, { mode: 'basicOnly' }],
      enemy: { spd: 200 },
    })
    b.cast('ult', 0)
    b.cast('ult', 1)
    b.act()
    advance(b.st, b.ctx)
    const tick = b.logs().find((e) => e.action === 'DoT')
    assert.equal(tick.av, 50)
    close(tick.hits[0].dmg, base)
    close(tick.damage, base * 1.32)
    assert.equal(tick.hits[1].charId, String(id))
    assert.equal(tick.hits[1].type, 'true')
    close(tick.hits[1].dmg, base * 0.32)
  }
})

test('Kafka detonates two sources on three targets. Only the supported owner is mirrored once', () => {
  for (const team of [
    [8007, 1005, 1108],
    [1108, 1005, 8007],
  ])
    for (const id of ['1005', '1108']) {
      const b = setup(team, { start: 1, policy: team.map(() => ({ buffTarget: id })), enemy: { count: 3 } })
      b.cast('ult', team.indexOf(8007))
      b.cast('ult', team.indexOf(1108))
      const entry = b.cast('ult', team.indexOf(1005))
      const hits = entry.hits.filter((h) => h.type !== 'true' && h.charId === id)
      assert.equal(hits.filter((h) => h.type === 'dot').length, 3)
      const trueHits = entry.hits.filter((h) => h.type === 'true')
      assert.equal(trueHits.length, 1)
      assert.equal(trueHits[0].charId, id)
      assert.deepEqual(trueHits[0].positions, [0, 1, 2])
      close(trueHits[0].dmg, hits.reduce((s, h) => s + h.dmg, 0) * 0.32)
    }
})

test('Concerto belongs to Robin. Mem never mirrors the other ally’s damage', () => {
  for (const id of ['1309', '1001']) {
    const b = setup([8007, 1309, 1001], { start: 1, policy: [{ buffTarget: id }] })
    b.cast('ult', 0)
    b.cast('ult', 1)
    const direct = b.cast('basic', 2)
    const concerto = b
      .logs()
      .filter((e) => e.action === 'custom' && e.charId === '1309')
      .at(-1)
    for (const e of [direct, concerto]) {
      assert.equal(e.hits.filter((h) => h.type === 'true').length, Number(e.charId === id))
      close(e.damage, e.hits[0].dmg * (e.charId !== id ? 1 : id === '1001' ? 1.32 : 1.4))
    }
  }
})

test('Mem hits 100% during an incoming attack and responds before the next scheduled player action', () => {
  for (const id of [8007, 8008])
    for (const incoming of [undefined, { target: 'all', hpLoss: 0.1, energy: 10 }]) {
      const p = setup([id, 1002, 1009, 1103], {
        stats: [150, 180, 171, 165].map((spd) => ({ spd })),
        policy: [{ buffTarget: '1002' }, ...Array(3).fill({ mode: 'basicOnly' })],
        enemy: { spd: 150, incoming },
        options: { details: true },
      })
      for (let n = 0; n < 4; n++) p.act()
      assert.equal(p.st.custom[id].charge, 99)
      advance(p.st, p.ctx)
      const support = p.logs().filter((e) => e.charId === String(id) && e.action === 'M')
      assert.equal(support.length, incoming ? 1 : 0)
      if (incoming) close(support[0].av, 10000 / 150)
      assert.equal(p.st.pending.unit, 1)
      close(p.st.av, 10000 / (incoming ? 150 : 90))
    }
})
