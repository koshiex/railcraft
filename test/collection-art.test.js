import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { catalog } from '../server/catalog.js'
import { coneArt, pathArt, relicArt, skillArt, skillTitle } from '../web/art-data.ts'

function checkIcons(paths, expected, size = 128) {
  assert.equal(paths.length, expected)
  assert.equal(new Set(paths).size, expected)
  for (const path of paths) {
    assert.match(path, /^\/art\/(?:(cone|relic|skill)\/\d+(-[A-Za-z0-9]+)?|path\/[A-Z][a-z]+)\.png$/)
    const png = readFileSync(new URL('../public' + path, import.meta.url))
    assert.equal(png.toString('hex', 0, 8), '89504e470d0a1a0a', path)
    assert.equal(png.readUInt32BE(16), size, path)
    assert.equal(png.readUInt32BE(20), size, path)
  }
}

test('every cone, set, and usable relic slot has its own local image', () => {
  checkIcons(
    catalog.lightcones.map((c) => coneArt(c.id)),
    172,
  )
  checkIcons(
    catalog.relics.map((r) => relicArt(r.id)),
    64,
  )
  checkIcons(
    catalog.relics.flatMap(({ id, kind }) =>
      (kind === 'cavern' ? ['head', 'hands', 'body', 'feet'] : ['sphere', 'rope']).map((slot) =>
        relicArt(id, slot),
      ),
    ),
    196,
  )
})

test('the skill map includes all upgradable traces, including Elation and both memosprite nodes', () => {
  checkIcons(
    catalog.characters.flatMap((c) =>
      Object.keys(c.member.skillLevels).map((skill) => skillArt(c.id, skill)),
    ),
    421,
  )
})

test('the art resolver uses catalog keys, not arbitrary URL fragments', () => {
  assert.equal(coneArt('https://example.org'), undefined)
  assert.equal(skillArt('1001', '../1002'), undefined)
  assert.equal(relicArt('../101', 'body'), undefined)
  assert.equal(relicArt('101', 'sphere'), undefined)
  assert.equal(relicArt('301', 'head'), undefined)
})

test('selected icons match the pinned StarRailRes files byte for byte', () => {
  const examples = [
    [coneArt('20000'), 'b469ec62b8d815c1f077994add5d5a44e715aa7ee5f85158650d4cc198b87aa5'],
    [relicArt('101'), '0e7ca13b4aab8aa7dca57454135308c80d9b0d27f5cf0c8a5f940dd15d860f9c'],
    [relicArt('101', 'head'), '14abd9bfbed8cb032d650ac1c2b93252eae1243b07cd99b215f98cf3d7d8d613'],
    [skillArt('1001', 'basic'), 'c8cf9af8af62344b604cd85c51d969cc64cedbb48399eb24e539d36a720c36d5'],
  ]
  for (const [path, expected] of examples) {
    const png = readFileSync(new URL('../public' + path, import.meta.url))
    assert.equal(createHash('sha256').update(png).digest('hex'), expected, path)
  }
})

test('every character has all three major traces, a technique and localized skill names', () => {
  const extra = ['a2', 'a4', 'a6', 'technique']
  checkIcons(
    catalog.characters.flatMap((c) => extra.map((key) => skillArt(c.id, key))),
    396,
  )
  for (const { id, member } of catalog.characters) {
    for (const key of [...Object.keys(member.skillLevels), ...extra]) {
      assert.ok(skillTitle(id, key)?.trim(), id + ' ' + key)
    }
  }
  assert.equal(skillTitle('1001', 'skill'), 'Сила милоты')
  assert.equal(skillTitle('1001', 'a6'), 'Ледяные чары')
  assert.equal(skillTitle('1407', 'memoTalent'), 'Опаляющее тьму дыханье')
  assert.equal(skillTitle('1513', 'elation'), 'Поднимем бокалы! За жаркое лето')
  assert.equal(skillTitle('1001', 'memo'), undefined)
  assert.equal(skillTitle('1001', 'constructor'), undefined)
  assert.equal(skillTitle('9999', 'skill'), undefined)
})

test('all nine paths have compact icons shared by heroes and cones', () => {
  const paths = [...new Set([...catalog.characters, ...catalog.lightcones].map((item) => item.path))]
  checkIcons(paths.map(pathArt), 9, 64)
  assert.equal(pathArt('Warrior/something'), undefined)
})
