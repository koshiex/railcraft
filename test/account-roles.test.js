import test from 'node:test'
import assert from 'node:assert/strict'
import { catalog } from '../server/catalog.js'
import { roleOf, roles } from '../web/roles.ts'

test('roster hints distinguish damage and sustain in the same path', () => {
  const byId = Object.fromEntries(catalog.characters.map((t) => [t.id, roleOf(t)]))
  for (const role of Object.values(byId)) assert.ok(Object.hasOwn(roles, role))
  for (const id of ['1407', '1506', '1308', '1102', '8001']) assert.equal(byId[id], 'damage')
  for (const id of ['1409', '1503', '1304', '1105', '8004']) assert.equal(byId[id], 'sustain')
  for (const id of ['1415', '1502', '1106', '8007', '8005']) assert.equal(byId[id], 'support')
})
