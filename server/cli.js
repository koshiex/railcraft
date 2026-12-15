import { readFileSync } from 'node:fs'
import { presets, catalog } from './catalog.js'
import { clearNode, run, rank, weights, preview } from './model.js'
import { withNode, withWave } from '../shared/hall.js'
import { validateProfile } from '../shared/schema.js'
import { attempt, trials } from './trials.js'
import { readSet, compareReadings } from '../shared/observations.js'

const [arg, slot = '0'] = process.argv.slice(2)
function output(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + '\n')
}
function read(path) {
  return JSON.parse(readFileSync(path === '-' ? 0 : path, 'utf8'))
}
try {
  if (arg === '--help')
    console.log(`Railcraft · Honkai: Star Rail
node server/cli.js [profile.json|-]
node server/cli.js --catalog
node server/cli.js --preset N
node server/cli.js --wave FLOOR.HALF.WAVE [FOCUS] [--clear] < profile.json
node server/cli.js --node FLOOR.HALF [FOCUS_1 FOCUS_2] < profile.json
node server/cli.js --clear < profile.json
node server/cli.js --weights SLOT < profile.json
node server/cli.js --panel SLOT < profile.json
node server/cli.js --rank < request.json
node server/cli.js --trials < request.json
node server/cli.js --attempt < request.json
node server/cli.js --check [observations.json|-]

Нумерация команд, мест и попыток с нуля. Форматы запросов описаны в README.md.`)
  else if (arg === '--catalog') output(catalog)
  else if (arg === '--wave') {
    const stage = catalog.stages.find((w) => w.key === slot)
    if (!stage) throw new Error('Неизвестная волна Зала. Пример 12.1.1')
    const args = process.argv.slice(4)
    const clear = args.at(-1) === '--clear'
    if (clear) args.pop()
    if (args.length > 1) throw new Error('Укажите одну позицию.')
    const focus = args.length ? Number(args[0]) : undefined
    output(validateProfile(withWave(validateProfile(read('-'), catalog), stage, focus, true, clear), catalog))
  } else if (arg === '--node') {
    const slots = process.argv.slice(4)
    if (slots.length !== 0 && slots.length !== 2)
      throw new Error('Для узла задайте позиции обеих волн или оставьте обе по умолчанию.')
    const [focus, nextFocus] = slots.map(Number)
    const profile = validateProfile(read('-'), catalog)
    output(validateProfile(withNode(profile, catalog.stages, slot, { focus, nextFocus }), catalog))
  } else if (arg === '--check') {
    const data = readSet(read(process.argv[3] ?? '-'), catalog)
    const report = data.attempt ? attempt({ profile: data.profile, ...data.attempt }) : run(data.profile)
    const results = compareReadings(report, data.readings)
    output({ model: report.model, originalModel: data.model, results })
    if (results.some((r) => r.status !== 'pass')) process.exitCode = 2
  } else if (arg === '--preset') {
    if (!presets[Number(slot)]) throw new Error('Неизвестный номер команды')
    output(presets[Number(slot)].profile)
  } else if (arg === '--clear') output(clearNode(read('-')))
  else if (arg === '--weights') output(weights(read('-'), Number(slot)))
  else if (arg === '--panel') output(preview(read('-'), Number(slot)))
  else if (arg === '--trials') output(trials(read('-')))
  else if (arg === '--attempt') output(attempt(read('-')))
  else if (arg === '--rank') {
    const data = read('-')
    output(rank(data.profile, data.slot, data.variants, data.mode))
  } else output(run(arg ? read(arg) : presets[0].profile))
} catch (err) {
  console.error('Railcraft • ' + err.message)
  process.exitCode = 1
}
