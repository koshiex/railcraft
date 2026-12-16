// Regenerate from a local StarRailRes checkout at 03907e798b46f9eb109a1f882055cdf49ce3d374.
// Pass --check after the checkout path to compare against it without writing files.
import assert from 'node:assert/strict'
import { readFile, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { catalog } from '../server/catalog.js'

const [, , source, mode] = process.argv
if (!source || (mode && mode !== '--check'))
  throw new Error('Usage: node tools/collect-art.mjs <StarRailRes> [--check]')
const table = async (name, locale = 'en') =>
  JSON.parse(await readFile(join(source, 'index_new', locale, name + '.json'), 'utf8'))
const [cones, sets, relics, trees, abilities, paths] = await Promise.all([
  table('light_cones'),
  table('relic_sets'),
  table('relics'),
  table('character_skill_trees', 'ru'),
  table('character_skills', 'ru'),
  table('paths'),
])

const files = new Map()
function add(target, row) {
  assert.ok(target && row, 'Missing catalog key or source entry for ' + target)
  assert.match(row.icon, /^icon\/(light_cone|relic|skill|path)\/[\w-]+\.png$/)
  assert.ok(!files.has(target), 'Duplicate destination ' + target)
  files.set(target, row.icon)
}

for (const path of new Set([...catalog.characters, ...catalog.lightcones].map((c) => c.path))) {
  add('/art/path/' + path + '.png', { icon: paths[path].icon_small })
}
for (const { id } of catalog.lightcones) add(`/art/cone/${id}.png`, cones[id])
const slots = { HEAD: 'head', HAND: 'hands', BODY: 'body', FOOT: 'feet', NECK: 'sphere', OBJECT: 'rope' }
for (const { id, kind } of catalog.relics) {
  add(`/art/relic/${id}.png`, sets[id])
  const pieces = Object.values(relics).filter((p) => p.set_id === id && p.rarity === 5)
  assert.equal(pieces.length, kind === 'cavern' ? 4 : 2, id)
  for (const piece of pieces) {
    assert.ok(Object.hasOwn(slots, piece.type), piece.type)
    add(`/art/relic/${id}-${slots[piece.type]}.png`, piece)
  }
}

// Point IDs stay attached to the levelled node, unlike its multiple enhanced skill IDs.
const points = {
  basic: '001',
  skill: '002',
  ult: '003',
  talent: '004',
  memo: '301',
  memoTalent: '302',
  elation: '420',
  a2: '101',
  a4: '102',
  a6: '103',
  technique: '007',
}
const names = {}
for (const { id, member } of catalog.characters) {
  const keys = [...Object.keys(member.skillLevels), 'a2', 'a4', 'a6', 'technique']
  names[id] = {}
  for (const key of keys) {
    const node = trees[id + points[key]]
    add(`/art/skill/${id}-${key}.png`, node)
    if (key.startsWith('a')) assert.equal(node.levels[0].promotion, Number(key.slice(1)))
    // Memosprites can have multiple abilities under one title. The Elation node
    // itself is named "Навык Радости", so use its first named ability instead.
    const title =
      key === 'elation'
        ? abilities[node.level_up_skills[0].id].name
        : node.name || abilities[node.level_up_skills[0].id].name
    assert.ok(title.trim(), node.id)
    names[id][key] = title
  }
}

for (const [target, icon] of files) {
  const data = await readFile(join(source, icon))
  assert.equal(data.toString('hex', 0, 8), '89504e470d0a1a0a', icon)
  const destination = new URL('../public' + target, import.meta.url)
  if (mode === '--check') {
    assert.ok((await readFile(destination)).equals(data), target + ' differs from ' + icon)
  } else {
    await mkdir(new URL('.', destination), { recursive: true })
    await writeFile(destination, data)
  }
}
const titles = new URL('../web/art-data.titles.json', import.meta.url)
if (mode === '--check') assert.deepEqual(JSON.parse(await readFile(titles, 'utf8')), names)
else await writeFile(titles, JSON.stringify(names, null, 2) + '\n')
console.log(
  mode === '--check' ? 'Checked' : 'Copied',
  files.size,
  'icons and',
  Object.keys(names).length,
  'skill lists',
)
