import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

export const revision = '957e082a26122ad5a9f41d7b7746a363c7fcef25'
const base = 'https://raw.githubusercontent.com/DimbreathBot/TurnBasedGameData/' + revision + '/'
// The table omits a zero scalar, whereas a unit's normal first turn
// is explicitly 1. Lighthouse #8033020 lists First Turn Delay 0%.
// https://starrail.honeyhunterworld.com/lighthouse-enemy/?lang=EN
export function initialAVRatio(template) {
  const first = template.InitialDelayRatio?.Value
  if (first != null) return first
  if (template.MonsterTemplateID === 8033020) return 0
  throw new Error('Уточните первый ход противника ' + template.MonsterTemplateID)
}
const dir = process.argv[2]
export const table = (key) => readTable(key, base)
export const ability = (name) =>
  readTable('Avatar_' + name + '_00_Ability', base, 'Config/ConfigAbility/Avatar/')
export async function readTable(key, root = base, folder) {
  const text = key.startsWith('TextMap')
  const file = key + '.json'
  const get = async () => {
    const r = await fetch(root + (folder ?? (text ? 'TextMap/' : 'ExcelOutput/')) + file, {
      signal: AbortSignal.timeout(120000),
    })
    if (!r.ok) throw new Error(file + ': HTTP ' + r.status)
    return r.text()
  }
  const body = dir ? await readFile(join(dir, file), 'utf8') : await get()
  // TextMap keys are unsigned 64-bit hashes. Preserve the original digits.
  return text ? JSON.parse(body) : JSON.parse(body, (k, v, ctx) => (k === 'Hash' ? ctx.source : v))
}
