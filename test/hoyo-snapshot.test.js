import { test } from 'node:test'
import assert from 'node:assert/strict'
import { card, records } from '../test-support/hoyolab.js'
import { isHoYoLab, hoyoSnapshot } from '../shared/hoyolab/snapshot.js'

test('HoYoLAB copies only fields needed for a build, including nested relics, traces and bonus ranks', () => {
  const m = card(1204)
  m.ex_ranks = [{ id: 120401, is_unlocked: true, desc: 'test-private' }]
  m.skills[0].anchor = 'test-private'
  m.servant_detail.servant_skills = [{ point_id: '1204302', level: 4, remake: 'test-private' }]
  m.ornaments[0].properties[0].info = { name: 'test-private' }
  const raw = records(m)
  const s = hoyoSnapshot(raw)
  assert.doesNotMatch(JSON.stringify(s), /test-private|985761234|anchor|nickname|uid|"info"|"remake"/)
  assert.deepEqual(s.avatar_list[0].ex_ranks, [{ id: 120401, is_unlocked: true }])
  assert.equal(s.avatar_list[0].servant_detail.servant_skills[0].point_id, 1204302)
  assert.equal(s.avatar_list[0].ornaments[1].main_property.property_type, 54)
  assert.equal(s.avatar_list[0].skills.length, m.skills.length)
  for (const source of [raw, raw.data, [m], m, s, JSON.parse(JSON.stringify(s))]) {
    assert.equal(isHoYoLab(source), true)
    assert.deepEqual(hoyoSnapshot(source), s)
  }
})

test('invalid numeric fields cannot carry metadata in the snapshot or diagnostics', () => {
  const m = card()
  m.equip.id = 985761234
  m.relics[0].properties[0].value = 'test-private'
  m.relics[1].main_property.property_type = '985761234'
  m.skills[0].point_id = '985761234'
  m.skills[1].level = 985761234
  m.relics[0].properties[1].value = '985761234'
  const reduced = hoyoSnapshot(records(m))
  assert.doesNotMatch(JSON.stringify(reduced), /test-private|985761234/)
  assert.deepEqual(hoyoSnapshot(reduced), reduced)
  assert.throws(
    () => hoyoSnapshot({ ...records(m), retcode: -100 }),
    (e) => /HoYoLAB/.test(e.message) && !/test-private/.test(e.message),
  )
})
test('recognition does not consume existing imports, requests, error dumps or partial public data as full records', () => {
  for (const src of [
    null,
    {},
    [],
    { profile: {} },
    { avatarDetailList: [] },
    { characters: [], relics: [] },
    { data: { avatars: [] } },
    { log: { entries: [] } },
  ]) {
    assert.equal(isHoYoLab(src), false)
    assert.throws(() => hoyoSnapshot(src), /HoYoLAB/)
  }
  assert.throws(() => hoyoSnapshot(records()), /пуст|нет персонажей/i)
  assert.throws(() => hoyoSnapshot({ avatar_list: Array(501).fill(card()) }), /размер|много/i)
  assert.throws(
    () => hoyoSnapshot({ source: 'Railcraft-HoYoLAB', version: 2, avatar_list: [card()] }),
    /верси/i,
  )
  assert.throws(
    () => hoyoSnapshot({ avatar_list: [{ ...card(), skills: Array(5000).fill({}) }] }),
    /размер|много/i,
  )
})
test('a decimal comma, whitespace, string IDs and native numbers produce the same snapshot', () => {
  const m = card()
  m.equip.id = '23001'
  m.id = '1102'
  m.skills[0].level = '1'
  m.relics[0].properties[2].value = '+16,2\u00a0%'
  m.relics[0].properties[0].value = 4
  const normal = hoyoSnapshot(records(card()))
  assert.deepEqual(hoyoSnapshot(records(m)), normal)
})

test('raw records cannot override progression, local corrections include only numeric choices', () => {
  const m = card()
  m.adjustments = { hero: 6, cone: 0, ranks: 1, notes: 'test-private' }
  const clean = hoyoSnapshot(records(m))
  assert.equal(clean.avatar_list[0].adjustments, undefined)
  clean.avatar_list[0].adjustments = m.adjustments
  const revised = hoyoSnapshot(clean)
  assert.deepEqual(revised.avatar_list[0].adjustments, { hero: 6, cone: 0, ranks: 1 })
  assert.doesNotMatch(JSON.stringify(revised), /test-private/)
  clean.avatar_list[0].adjustments = { hero: 5, cone: 7, ranks: 56 }
  assert.equal(hoyoSnapshot(clean).avatar_list[0].adjustments, undefined)
})
