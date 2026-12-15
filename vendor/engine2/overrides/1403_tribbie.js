// https://www.prydwen.gg/star-rail/characters/tribbie
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { cone, directDamage } from './_memory.js'
import { highestHP } from './_erudition.js'
import { attackPositions } from '../targets.js'
import { incapacitated } from '../enemy-effects.js'

function numinosity(api) {
  const [value, duration] = api.skillOf('skill').params
  const timing = { duration, tickOnCaster: true, label: 'Благословение Трибби' }
  api.addBuff({ ...timing, key: 'tri:pen', stat: 'resPen', value }, 'team')
  if (api.eidolon >= 4) api.addBuff({ ...timing, key: 'tri:e4', stat: 'defIgnore', value: 0.18 }, 'team')
}

function presage(api, start) {
  const lc = cone(api, '23038')
  if (!lc) return
  api.gainEnergy(start ? lc[4] : lc[1], api.index, { regen: true })
  api.addBuff(
    {
      key: 'tri:presage',
      stat: 'critDmg',
      value: lc[3],
      duration: start ? lc[5] : lc[2],
      tickOnCaster: true,
      label: 'Предвестие',
    },
    'team',
  )
}

function zone(api) {
  api.custom.fired = {}
  const [, vuln, , duration] = api.skill.params
  const timing = { duration, tickOnCaster: true, label: 'Территория Трибби' }
  // Exclude memosprites. Refreshing a Zone cannot compound its own HP buff.
  api.removeBuff('tri:hp')
  const hp = api.ctx.members.reduce((sum, m) => sum + api.stats(m.idx).hp, 0)
  api.addBuff({ ...timing, key: 'tri:hp', stat: 'hp', value: 0.09 * hp })
  // The aura follows Tribbie, including a new wave. Refreshing the
  // still-active Zone extends the timer without a fresh debuff event.
  const current = api.enemy().debuffs.find((b) => b.key === 'tri:zone')
  if (current) current.remaining = duration
  else api.addDebuff({ ...timing, key: 'tri:zone', stat: 'vuln', value: vuln, persist: true })
}

function follow(api) {
  const talent = api.skillOf('talent')
  api.cast({ ...talent, slot: 'fua', hits: [{ ...talent.hits[0], trigger: undefined }] }, { code: 'F' })
}

export const override = {
  patchKit(kit) {
    clearEidolons(kit)
    clearTraces(kit)
    for (const s of kit.skills) s.effects = []
    skillBySlot(kit, 'ult').hits.length = 1
    skillBySlot(kit, 'talent').hits[0].trigger = 'tribbie'
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.fired = {}
      api.gainEnergy(30, api.index, { regen: true })
      if (api.ctx.opts.techniques) numinosity(api)
      if (api.eidolon >= 6) api.addBuff({ key: 'tri:e6', stat: 'dmgBonus_fua', value: 7.29 })
      presage(api, true)
    },
    onAction(api) {
      if (api.phase === 'before') {
        if (api.skill.slot === 'ult') zone(api)
        if (api.skill.slot === 'skill') numinosity(api)
      } else if (api.skill.slot === 'fua') {
        api.addBuff({ key: 'tri:boost', stat: 'dmgBonus', value: 0.72, duration: 3, maxStacks: 3 })
        presage(api, false)
      }
    },
    onAnyAction(api) {
      if (!api.isAttack) return
      const positions = attackPositions(api)
      const enemies = positions.length
      const own = api.actor === api.index
      if (!own) api.gainEnergy(1.5 * enemies, api.index, { regen: true })
      if (!api.getBuff('tri:zone', 'enemy')) return
      const entry = own ? api.entry : undefined
      const position = highestHP(api, positions)
      if (position == null) return
      const ref = directDamage(api.entry)
      const mult = api.skillOf('ult').params[2] * (api.eidolon >= 2 ? 1.2 : 1)
      const count = enemies + (api.eidolon >= 2 ? 1 : 0) + (own && api.isFua ? api.custom.extra || 0 : 0)
      api.deal({ scaling: 'hp', dmgType: 'additional', mult, count, position }, 'Территория Трибби', entry)
      if (api.eidolon >= 1) {
        api.deal(
          { scaling: 'true', dmgType: 'true', mult: 0.24, ref, position },
          'Первый эйдолон Трибби',
          entry,
        )
      }
    },
    onActionResolved(api) {
      if (api.skill.slot !== 'ult' || (api.actor === api.index && api.eidolon < 6)) return
      if (api.custom.fired[api.actor] || incapacitated(api.custom, api.unit)) return
      api.custom.fired[api.actor] = true
      follow(api)
    },
  },
}
