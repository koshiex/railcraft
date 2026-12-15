// https://www.prydwen.gg/star-rail/characters/qingque/
// https://srl.keqingmains.com/characters/qingque/
import { erudition } from './_erudition.js'
import { uniform, check } from '../random.js'

// Reproducible scenario, not a claim about the game's private RNG. Distinct
// streams keep the same tile draws when comparing the E4 unlock.
function random(c, stream) {
  c[stream] = (Math.imul(c[stream], 1664525) + 1013904223) >>> 0
  return c[stream] / 2 ** 32
}

function discard(tiles) {
  if (!tiles.length) return
  const counts = [0, 0, 0]
  for (const suit of tiles) counts[suit]++
  const min = Math.min(...counts.filter(Boolean))
  tiles.splice(
    tiles.findIndex((t) => counts[t] === min),
    1,
  )
}

function hidden(api) {
  api.custom.hidden = true
  api.custom.tiles = []
  api.addBuff({ key: 'qq:hand', stat: 'atkPct', value: api.skillOf('talent').params[0] })
}

function draw(api, count) {
  const c = api.custom
  if (c.hidden) return
  if (api.eidolon >= 2) api.gainEnergy(1, api.index, { regen: true })
  for (let i = 0; i < count; i++) {
    const u = api.state.rng ? uniform(api.state, 'qingque:tile') : random(c, 'drawSeed')
    c.tiles.push(Math.floor(3 * u))
    if (c.tiles.length > 4) discard(c.tiles)
    if (c.tiles.length === 4 && new Set(c.tiles).size === 1) {
      hidden(api)
      break
    }
  }
}

export const override = erudition({
  hooks: {
    onBattleStart(api) {
      Object.assign(api.custom, { tiles: [], drawSeed: 20261214, procSeed: 0x9e3779b9, uses: 0 })
      if (api.ctx.opts.techniques) draw(api, api.skillOf('technique').params[0])
      if (api.eidolon >= 1) api.addBuff({ key: 'qq:e1', stat: 'dmgBonus_ult', value: 0.1 })
    },
    onAnyTurnStart(api) {
      draw(api, 1)
    },
    actions(api) {
      if (api.custom.hidden) return [{ slot: 'enhancedBasic', code: 'A+' }]
      if (api.custom.uses >= 4 && api.mode === 'auto') return [{ slot: 'basic', code: 'A' }]
    },
    onAction(api) {
      if (api.phase !== 'after') return
      const c = api.custom
      const { slot, params } = api.skill
      if (slot === 'skill') {
        if (!c.refunded) {
          api.gainSP(1)
          c.refunded = true
        }
        api.addBuff({ key: 'qq:skill', stat: 'dmgBonus', value: params[1] + 0.1, maxStacks: params[2] })
        c.uses++
        draw(api, params[0])
        if (
          api.eidolon >= 4 &&
          (api.state.rng ? check(api, 'qingque:e4', 0.24) : random(c, 'procSeed') < 0.24)
        )
          c.autarky = true
        api.extraTurn()
      }
      if (slot === 'ult') hidden(api)
      if (slot === 'basic') discard(c.tiles)
      if (slot === 'enhancedBasic') {
        if (api.eidolon >= 6) api.gainSP(1)
        api.addBuff({ key: 'qq:a6', stat: 'spdPct', value: 0.1, duration: 1 })
      }
    },
    onAttackResolved(api) {
      if (api.actor !== api.index || !['basic', 'enhancedBasic'].includes(api.skill.slot)) return
      const c = api.custom
      const enhanced = api.skill.slot === 'enhancedBasic'
      if (c.autarky) {
        c.autarky = false
        const hits = api.skill.hits.map((h) => ({ ...h, dmgType: 'fua' }))
        api.cast(
          { ...api.skillOf('talent'), slot: 'fua', hits, toughness: api.skill.toughness },
          { code: 'F' },
        )
      }
      if (enhanced) {
        c.hidden = false
        api.removeBuff('qq:hand')
      }
      if (api.member.policy.ultMode === 'asap') api.castUlt()
    },
    onAnyTurnEnd(api) {
      if (api.actor !== api.index) return
      api.custom.uses = 0
      api.custom.autarky = false
      api.removeBuff('qq:skill')
    },
  },
})
