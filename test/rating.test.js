import test from 'node:test'
import assert from 'node:assert/strict'
import { presets, catalog, makeMember } from '../server/catalog.js'
import { run } from '../server/model.js'
import { SLOTS } from '../shared/inventory.js'
import { partySearch, partyDefaults } from '../web/exchange.ts'
import { ratingRows, openRating, chosenProfile } from '../web/rating.ts'
import { fileText } from '../web/domain.ts'

const p = presets.find((x) => x.name.startsWith('Обмен снаряжением')).profile
test('large rankings fit the importer with all participants, eight rules, 1024 alternatives and a baseline', () => {
  const profile = structuredClone(p)
  for (const m of profile.team) {
    m.policy = {
      ...m.policy,
      mode: 'priority',
      rules: Array(8).fill({ when: 'minSP', value: 1, action: 'E' }),
      fallback: 'A',
    }
    for (const x of m.relics.items) x.id = x.id.padStart(64, '0')
  }
  const options = { ...partyDefaults(profile), slots: SLOTS, limit: 1024 }
  const entries = partySearch(catalog, profile, options).variants.map((v) => ({ ...v, m: v.team[0] }))
  assert.equal(entries.length, 1024)
  const rows = ratingRows(
    Array.from({ length: 1025 }, (_, i) => ({
      index: i - 1,
      total: 43210,
      reachedAt: null,
      rotation: 'E A '.repeat(80),
    })),
    entries,
    profile.team[0],
  )
  assert.equal(rows[1].m, undefined)
  assert.deepEqual(rows[1].team, entries[0].team)
  const data = fileText({ mode: 'party', slot: 0, profile, rows, party: options })
  assert.ok(Buffer.byteLength(data) < 20 * 1024 * 1024)
  const opened = openRating(JSON.parse(data), catalog)
  assert.deepEqual(chosenProfile(opened, 0, catalog), profile)
  assert.deepEqual(chosenProfile(opened, 1024, catalog).team, JSON.parse(JSON.stringify(entries.at(-1).team)))
})
test('restoring a roster challenger redirects buffs and recomputes damage regardless of numbers in the file', () => {
  const team = structuredClone(p.team)
  const replacement = makeMember('1005')
  const file = openRating(
    {
      profile: { ...p, team },
      slot: 0,
      mode: 'lineup',
      rows: [
        { index: 0, m: replacement, label: 'Альтернатива', total: 1, firstLethal: { charId: '1005', av: 0 } },
        { index: -1, total: 2, label: 'Исходная сборка' },
      ],
    },
    catalog,
  )
  assert.deepEqual(file.rows[0].firstLethal, { charId: '1005', av: 0 })
  const next = chosenProfile(file, 0, catalog)
  assert.equal(next.team[3].policy.buffTarget, '1005')
  assert.ok(run(next).total > 1)
  assert.deepEqual(chosenProfile(file, 1, catalog).team, p.team)
})
test('missing rows, bad indices and conflicting team members fail without modifying the stored baseline', () => {
  const row = { index: 0, team: [p.team[0], p.team[0]], label: 'Повтор', total: 2 }
  const header = { profile: p, slot: 0, mode: 'party', rows: [row, { index: -1, total: 3, label: 'База' }] }
  const opened = openRating(header, catalog)
  assert.throws(() => chosenProfile(opened, 0, catalog))
  assert.throws(() => chosenProfile(opened, 9, catalog))
  assert.deepEqual(chosenProfile(opened, 1, catalog), p)
  for (const patch of [
    { slot: 4 },
    { rows: [] },
    { rows: [row, row] },
    { rows: Array(1026).fill(row) },
    { rows: [{ ...row, index: 20 }, header.rows[1]] },
  ]) {
    assert.throws(() => openRating({ ...header, ...patch }, catalog))
  }
})
