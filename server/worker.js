import { parentPort } from 'node:worker_threads'
import { bases, clearNode, run, rank, weights, preview } from './model.js'
import { InputError } from '../shared/schema.js'
import { attempt, trials } from './trials.js'

const operations = {
  simulate: ({ profile }) => run(profile),
  clear: ({ profile }) => clearNode(profile),
  weights: ({ profile, slot }) => weights(profile, slot),
  rank: ({ profile, slot, variants, mode }) => rank(profile, slot, variants, mode),
  bases: ({ profile, slot, cones }) => bases(profile, slot, cones),
  panel: ({ profile, slot }) => preview(profile, slot),
  trials,
  attempt,
}
parentPort.on('message', ({ operation, payload }) => {
  try {
    const result = operations[operation](payload)
    parentPort.postMessage({ result })
  } catch (err) {
    if (!(err instanceof InputError)) console.error('Model failed', err.name)
    parentPort.postMessage({
      error: err instanceof InputError ? err.message : 'Ошибка модели при этой конфигурации.',
      status: err instanceof InputError ? 400 : 500,
    })
  }
})
