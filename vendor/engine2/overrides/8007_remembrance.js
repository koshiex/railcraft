// Both Trailblazers share Mem's skill records, charge meter and timing.
// https://www.prydwen.gg/star-rail/characters/trailblazer-remembrance
// https://www.gamersky.com/handbook/202501/1871690.shtml
import { skillBySlot } from './_util.js'
import { incapacitated } from '../enemy-effects.js'
import {
  cone,
  dismiss,
  recall,
  mirrorDamage,
  memoAction,
  party,
  prepare,
  restore,
  summon,
} from './_memory.js'

function timer(api) {
  return 'mem:' + api.index
}

function charge(api, amount) {
  if (!api.custom.sprite) return
  api.custom.charge = Math.min(100, api.custom.charge + amount)
  // Servant_PlayerBoyServant_30_Passive sets the delay to zero, even
  // when an earlier enemy skill delayed Mem by more than one full turn.
  if (api.custom.charge === 100 && api.shared.territory == null) {
    const clock = api.state.timers.find((t) => t.id === timer(api))
    if (clock) clock.nextAv = api.av()
  }
}

function nextTurn(api) {
  api.addTimer({ id: timer(api), spd: api.skillOf('talent').params[0], name: 'Мемо' })
}

function callMem(api) {
  const [, percent, , flat] = api.skillOf('talent').params
  const memory = api.member.ch.memory
  summon(api, 'mem', percent, flat)
  const value = memory[3][0] * api.stats().critDmg + memory[3][1]
  api.addBuff({ key: 'mem:crit', stat: 'critDmg', value, label: 'Мемо' }, 'team')
  charge(api, 100 * memory[5][0] + (api.custom.called ? 0 : 40))
  api.custom.called = true
  nextTurn(api)
}

function support(api) {
  const { sprite, charge } = api.custom
  if (!sprite || charge < 100 || incapacitated(sprite, sprite)) return false
  api.custom.charge = 0
  const j = api.member.allyTarget
  const ally = api.ctx.members[j]
  const max = ally.ultResource === 'custom' ? 0 : ally.energyMax
  const [base, duration, advance] = api.member.ch.memory[7]
  const extra = Math.min(0.2, 0.02 * Math.max(0, Math.floor((max - 100) / 10)))
  const value = base + extra + (api.eidolon >= 4 && max === 0 ? 0.06 : 0)
  api.addBuff({ key: 'mem:support', stat: 'memSupport', value, duration, label: 'Поддержка Мемо' }, j)
  if (api.eidolon >= 1) api.addBuff({ key: 'mem:e1', stat: 'critRate', value: 0.1, duration }, j)
  const lc = cone(api, '21050')
  if (lc) api.addBuff({ key: 'mem:cone', stat: 'dmgBonus', value: lc[1], duration: lc[2] }, 'team')
  api.advance(advance, j)
  nextTurn(api)
  memoAction(api, 'Поддержка Мемо', [], 10, {}, 'help')
  return true
}

export const override = {
  patchKit(kit, member) {
    prepare(kit, member, [1, 7])
    skillBySlot(kit, 'enhancedBasic').hits = [0, 1].map((param) => ({
      scaling: 'atk',
      param,
      target: 'aoe',
      dmgType: 'basic',
      asMemo: param === 1,
    }))
    skillBySlot(kit, 'ult').hits[0].asMemo = true
    if (member.eidolon >= 6) skillBySlot(kit, 'ult').hits[0].fixedCrit = { rate: 1 }
    return kit
  },
  hooks: {
    onSpriteDefeated(api) {
      dismiss(api)
      api.removeTimer(timer(api))
      api.removeBuff('mem:crit', 'team')
      api.custom.charge = api.custom.rem = 0
      api.advance(api.member.ch.memory[6][0])
    },
    onBattleStart(api) {
      Object.assign(api.custom, { sprite: null, charge: 0, rem: 0, epic: 0 })
      api.advance(0.3)
    },
    onBattleReady(api) {
      if (api.ctx.opts.techniques && api.findMember('1415') < 0) {
        api.advance(api.skillOf('technique').params[1], 'enemy', 'all')
        api.cast('technique', { code: 'T' })
      }
    },
    onTurnStart(api) {
      api.custom.e2 = false
    },
    actions(api) {
      return api.defaults.map((a) =>
        a.slot === 'basic' && api.custom.epic && api.custom.sprite
          ? { slot: 'enhancedBasic', code: 'A+' }
          : a,
      )
    },
    onEnergyGain(api) {
      if (!api.custom.sprite) return
      const n = api.skillOf('talent').params[2]
      api.custom.rem += api.creditedEnergy
      const full = Math.floor((api.custom.rem + 1e-8) / n)
      api.custom.rem -= full * n
      charge(api, full)
    },
    onAction(api) {
      const c = api.custom
      const { slot, params } = api.skill
      if (api.phase === 'before') {
        if (slot !== 'ult' && slot !== 'skill') return
        recall(api)
        if (!c.sprite) callMem(api)
        else if (slot === 'skill') {
          const pet = party(api).find((t) => t.i === api.index && t.kind === 'mem')
          restore(api, pet, params[0] * pet.max)
          charge(api, 100 * params[1])
        }
        if (slot === 'ult') charge(api, params[1] * 100)
      } else if (slot === 'ult') c.epic = Math.min(2, c.epic + 1)
      else if (slot === 'enhancedBasic') {
        c.epic--
        charge(api, 100 * params[2])
      }
    },
    // https://wikiwiki.jp/star-rail/開拓者-記憶#discussion_spirit_skill2
    // A detonator does not own every DoT. Robin's additional DMG also
    // belongs to Robin, even during another ally's action.
    onDamageEvent(api) {
      for (const { idx: actor, charId } of api.ctx.members) {
        const buff = api.getBuff('mem:support', actor)
        if (!buff) continue
        const spriteActed = api.entry.action === 'M' && api.entry.charId === charId
        mirrorDamage(
          { ...api, actor },
          buff.value,
          'Поддержка Мемо',
          (hit) => hit.charId === charId && (api.eidolon >= 1 || (!hit.memo && !spriteActed)),
        )
      }
    },
    onEnemyAttack: support,
    onActionResolved(api) {
      if (api.eidolon >= 2 && api.code === 'M' && api.actor !== api.index && !api.custom.e2) {
        api.custom.e2 = true
        api.gainEnergy(8, api.index, { regen: true })
      }
      // Memosprite skills are independent actions, including the Odes
      // following Cyrene's Q. Consecutive breaths count as one action.
      if (
        api.eidolon >= 4 &&
        api.ctx.members[api.actor].ultResource === 'custom' &&
        ['basic', 'enhancedBasic', 'skill', 'enhancedSkill', 'ult', 'memo'].includes(api.skill.slot)
      )
        charge(api, 3)
      support(api)
    },
    onTimer(api) {
      if (api.timer.id !== timer(api) || !api.custom.sprite || support(api)) return
      const [bounce, count, area] = api.member.ch.memory[1]
      charge(api, 5)
      memoAction(
        api,
        'Мемо · Плохие ребята!',
        [
          { scaling: 'atk', mult: bounce, count, target: 'random' },
          { scaling: 'atk', mult: area, target: 'aoe' },
        ],
        10,
        [{ random: count * 15 }, { aoe: 30 }],
        'trouble',
      )
    },
  },
}
