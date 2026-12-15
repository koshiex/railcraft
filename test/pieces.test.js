import { test } from 'node:test'
import assert from 'node:assert/strict'
import { catalog, makeMember, presets } from '../server/catalog.js'
import { validateProfile } from '../shared/schema.js'
import { MAINS, SLOTS, SUB_STATS, subValue, validateItems } from '../shared/inventory.js'
import { parseShowcase } from '../shared/showcase.js'
import { preview, run } from '../server/model.js'
import { avatar, output } from '../test-support/showcase.js'
import { fromInventory } from '../web/domain.ts'
import { farmDefaults, farmVariants } from '../web/farming.ts'
import {
  rollMenu,
  draftItems,
  finalItems,
  rollTotals,
  resetLines,
  changeMain,
  changeLine,
  issue,
  changeLevel,
} from '../web/pieces.ts'
import { relicBonuses } from '../vendor/engine2/effects.js'

const m = makeMember('1102')
const profile = (member) => ({ ...presets[0].profile, team: [member] })
test('all character templates can open the six-slot editor without an inventory', () => {
  for (const { member } of catalog.characters) {
    const source = structuredClone(member)
    const items = draftItems(catalog, member)
    assert.equal(validateItems(items, catalog), true)
    assert.deepEqual(
      items.map((x) => x.slot),
      SLOTS,
    )
    assert.deepEqual(
      items.map((x) => x.main),
      ['hp', 'atk', ...['body', 'feet', 'sphere', 'rope'].map((s) => member.relics.mainStats[s])],
    )
    assert.ok(items.every((t) => t.id.startsWith('hand-') && t.owner === null && !t.locked))
    assert.deepEqual(
      relicBonuses({ items })
        .map((b) => b.id)
        .toSorted(),
      relicBonuses(member.relics)
        .map((b) => b.id)
        .toSorted(),
    )
    assert.deepEqual(member, source)
  }
  for (const [relics, n] of [
    [null, 0],
    [{ ...m.relics, set4: null, set2: null }, 0],
    [{ ...m.relics, set4: null, pair: ['101', '106'] }, 3],
  ]) {
    const items = draftItems(catalog, { ...m, relics })
    if (relics) assert.equal(relicBonuses({ items }).length, n)
    assert.ok(validateItems(items, catalog))
  }
})
test('the visible selector includes every roll tier, truncated percentages and fractional SPD', () => {
  for (const key of SUB_STATS) {
    const choices = rollMenu(key)
    assert.equal(new Set(choices.map((x) => x.value)).size, choices.length)
    for (let n = 1; n <= 6; n++)
      for (let tier = 0; tier <= 2 * n; tier++) {
        const amt = subValue(key, n, tier)
        assert.ok(choices.find((x) => x.value === amt)?.counts.includes(n))
      }
  }
  assert.equal(rollMenu('critRate').find((x) => x.value === 0.0324).visible, 3.2)
  assert.equal(rollMenu('spd').find((x) => x.value === 2.6).visible, 2)
  assert.equal(rollMenu('spd', 5).find((x) => x.value === 5).visible, 5)
})
test('all levels admit exactly three or four opening lines and reject impossible totals', () => {
  const head = draftItems(catalog, m)[0]
  for (let level = 0; level <= 15; level++)
    for (const start of [3, 4]) {
      const v = resetLines(changeLevel(head, level), start)
      assert.equal(issue(v, catalog), undefined)
      assert.equal(Object.keys(v.subStats).length, level < 3 ? start : 4)
      assert.ok(rollTotals(v).includes(start + Math.floor(level / 3)))
    }
  const low = resetLines(changeLevel(head, 0), 3)
  const stepped = changeLevel(low, 3)
  assert.equal(Object.keys(stepped.subStats).length, 4)
  assert.equal(issue(stepped, catalog), undefined)
  assert.ok(issue(changeLevel(stepped, 15), catalog))
  const large = {
    ...head,
    subStats: {
      critRate: subValue('critRate', 6, 0),
      critDmg: subValue('critDmg', 6, 0),
      spd: 2,
      atk: subValue('atk', 1, 0),
    },
  }
  assert.ok(issue(large, catalog))
})
test('changing main or a substat never duplicates the main or overwrites another property', () => {
  const items = draftItems(catalog, m)
  for (const old of items)
    for (const main of MAINS[old.slot]) {
      const swapped = changeMain(old, main)
      assert.equal(swapped.main, main)
      assert.ok(!(main in swapped.subStats))
      assert.equal(issue(swapped, catalog), undefined)
      for (const key of SUB_STATS.filter((k) => k !== main && !(k in swapped.subStats))) {
        const v = changeLine(swapped, 0, key)
        assert.equal(Object.keys(v.subStats)[0], key)
        assert.equal(issue(v, catalog), undefined)
      }
    }
})
test('copy on edit preserves exact Enka values and only replaces the changed object', () => {
  const inv = parseShowcase(output(avatar()), catalog)
  const source = fromInventory(inv, catalog, m)
  const saved = structuredClone(inv)
  const items = draftItems(catalog, source)
  const p = profile(source)
  assert.deepEqual(finalItems(p, 0, source, items), source.relics.items)
  const changed = items.with(5, changeMain(items[5], 'breakEffect'))
  const next = finalItems(p, 0, source, changed)
  assert.deepEqual(next.slice(0, 5), source.relics.items.slice(0, 5))
  assert.match(next[5].id, /^hand-/)
  assert.equal(next[5].owner, null)
  const other = { ...source, relics: { items: next } }
  const q = profile(other)
  validateProfile(q, catalog)
  assert.deepEqual(inv, saved)
  assert.deepEqual(draftItems(catalog, other), next)
  assert.notEqual(preview(p, 0).panel.breakEffect, preview(q, 0).panel.breakEffect)
  assert.ok(run(q).warnings.some((x) => x.includes('вручную')))
  const options = farmDefaults(catalog, other)
  assert.equal(options.mode, 'piece')
  assert.equal(farmVariants(catalog, q, 0, options).length, 196)
})
