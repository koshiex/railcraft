// https://www.prydwen.gg/star-rail/characters/aglaea
// https://news.17173.com/content/02082025/101504613.shtml
import { skillBySlot } from './_util.js'
import {
  cone,
  dismiss,
  recall,
  memoAction,
  prepare,
  restore,
  spirit,
  spriteAttack,
  summon,
} from './_memory.js'

const doll = 'aglaea:garmentmaker'
const timer = 'aglaea:countdown'

function limit(api) {
  return api.member.ch.memory[3][2] + Number(api.eidolon >= 4)
}

function dollSpeed(api) {
  return (
    api.member.panel.spd * api.skillOf('talent').params[3] + api.member.ch.memory[3][0] * api.custom.stacks
  )
}

function refresh(api) {
  const c = api.custom
  if (!c.sprite) return
  const spd = dollSpeed(api)
  api.setTimerSpd(doll, spd)
  if (!c.stance) return
  api.addBuff({ key: 'agl:spd', stat: 'spdPct', value: c.stacks * api.skillOf('ult').params[0] })
  api.addBuff({ key: 'agl:atk', stat: 'atk', value: 7.2 * api.stats().spd + 3.6 * spd })
}

function callDoll(api) {
  const p = api.skillOf('talent').params
  summon(api, 'garmentmaker', p[4], p[5])
  api.addTimer({ id: doll, name: 'Портниха', spd: dollSpeed(api), av: api.av() })
}

function expire(api) {
  const c = api.custom
  c.stance = false
  c.stacks = Math.min(1, c.stacks)
  c.mark = false
  c.romance = false
  api.removeTimer(timer)
  api.removeTimer(doll)
  dismiss(api)
  api.removeBuff('agl:stitch', 'enemy')
  for (const key of ['agl:atk', 'agl:spd', 'agl:e6', 'cy:love', 'cy:def']) api.removeBuff(key)
  api.gainEnergy(api.member.ch.memory[6][0], api.index, { regen: true })
}

function marked(api) {
  api.custom.mark = true
  api.addDebuff({ key: 'agl:stitch', stat: 'vuln', value: api.eidolon >= 1 ? 0.15 : 0, label: 'Стежок' })
}

function attack(api) {
  const c = api.custom
  const slot = api.skill.slot
  const joint = slot === 'enhancedBasic'
  const memo = slot === 'memo'
  const count = joint ? 2 : 1
  if (slot === 'technique') {
    marked(api)
    api.gainEnergy(api.skill.params[1], api.index, { regen: true })
  } else if (c.mark) {
    if (!memo) {
      api.deal(
        { scaling: 'atk', mult: api.skillOf('talent').params[0], dmgType: 'additional' },
        'Стежок',
        api.entry,
      )
    }
    if (api.eidolon >= 1) api.gainEnergy(20 * count, api.index, { regen: true })
    c.stacks = Math.min(limit(api), c.stacks + Number(memo || joint) + Number(api.eidolon >= 4 && !memo))
  }
  const lc = cone(api, '23036')
  if (lc) {
    for (let j = 0; j < count; j++) {
      api.addBuff({ key: 'agl:weave', stat: 'critDmg', value: lc[2], maxStacks: lc[1] })
    }
    if (api.getBuff('agl:weave')?.stacks === lc[1]) {
      api.addBuff({ key: 'agl:silk', stat: 'dmgBonus_basic', value: lc[1] * lc[3] })
    }
  }
  if (c.romance) {
    api.gainEnergy(c.romance, api.index, { regen: true })
    c.romance = false
  }
  refresh(api)
}

export const override = {
  patchKit(kit, member) {
    prepare(kit, member, [1])
    const enhanced = skillBySlot(kit, 'enhancedBasic')
    enhanced.hits = [0, 1, 2, 3].map((param) => ({
      param,
      scaling: 'atk',
      target: param % 2 ? 'adjacent' : 'single',
      dmgType: 'basic',
      asMemo: param >= 2,
    }))
    skillBySlot(kit, 'talent').hits = []
    return kit
  },
  hooks: {
    onSpriteDefeated: expire,
    onBattleStart(api) {
      Object.assign(api.custom, { stacks: 0, sprite: null, stance: false, mark: false })
      api.setEnergy(Math.max(api.unit.energy, api.member.energyMax * 0.5))
    },
    onBattleReady(api) {
      if (api.ctx.opts.techniques && api.ctx.openingActor === api.index) api.cast('technique', { code: 'T' })
    },
    actions(api) {
      if (api.custom.stance) return [{ code: 'A+', slot: 'enhancedBasic' }]
      return api.defaults
    },
    onAnyActionStart(api) {
      if (api.eidolon < 2) return
      if (api.actor === api.index)
        api.addBuff({ key: 'agl:e2', stat: 'defIgnore', value: 0.14, maxStacks: 3 })
      else if (!api.isFua) api.removeBuff('agl:e2')
    },
    onAction(api) {
      const c = api.custom
      const { slot, params } = api.skill
      if (api.phase === 'after') {
        if (['technique', 'basic', 'enhancedBasic', 'memo'].includes(slot)) attack(api)
        return
      }
      if (slot === 'technique') callDoll(api)
      if (slot === 'skill' || slot === 'ult') {
        recall(api)
        const present = !!c.sprite
        if (!present) callDoll(api)
        else {
          const target = spirit(api)
          restore(api, target, target.max * (slot === 'ult' ? 1 : params[0]))
        }
        if (slot === 'ult') {
          c.stance = true
          api.addTimer({ id: timer, name: 'Высшая форма', spd: params[3] })
          if (api.eidolon >= 6) api.addBuff({ key: 'agl:e6', stat: 'resPen_Thunder', value: 0.2 })
        }
        if (!present || slot === 'ult') api.advance(1)
      }
      if (slot === 'enhancedBasic') spriteAttack(api)
      if (c.sprite && (slot === 'basic' || slot === 'enhancedBasic')) marked(api)
      refresh(api)
    },
    onTimer(api) {
      if (api.timer.id === timer) expire(api)
      if (api.timer.id !== doll || !api.custom.sprite) return
      const [main, side] = api.member.ch.memory[1]
      memoAction(
        api,
        'Портниха · Шипы',
        [
          { scaling: 'atk', mult: main },
          { scaling: 'atk', mult: side, target: 'adjacent' },
        ],
        10,
        { main: 30, adjacent: 15 },
        'garmentmaker',
      )
    },
    onOde(api, p) {
      api.custom.stacks = limit(api)
      api.custom.romance = p[0]
      api.addBuff({ key: 'cy:love', stat: 'dmgBonus', value: p[1] })
      api.addBuff({ key: 'cy:def', stat: 'defIgnore', value: p[2] })
      refresh(api)
    },
  },
}
