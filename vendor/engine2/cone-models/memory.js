import { store, ownAttack, actionType, regen, timed } from './common.js'
import { hitPositions } from '../targets.js'
import { drainParty, thisLove, endThisLove } from '../overrides/_memory.js'

export const memoryRules = {}

// Remembrance: owner and sprite share an equipment slot, but only the
// sprite's components receive a typed bonus ending in _memo.
function spriteHit(api) {
  return ownAttack(api) && (api.skill.slot === 'memo' || api.skill.hits.some((h) => h.asMemo))
}
memoryRules[20021] = {
  events: (p) => ({
    onSummonSprite(api) {
      const c = store(api)
      if (c.firstCall) return
      c.firstCall = true
      api.gainSP(p[0])
      regen(api, p[1])
    },
  }),
}
memoryRules[20022] = {
  events: (p) => ({
    onAnyActionStart(api) {
      if (api.actor === api.index && api.skill.slot === 'memo' && api.custom.sprite) {
        api.addBuff({ key: 'lc:commemoration', stat: 'dmgBonus', value: p[0], maxStacks: p[1] })
      }
    },
    onDismissSprite(api) {
      api.removeBuff('lc:commemoration')
    },
  }),
  note: 'Ходы духа памяти оцениваются по его самостоятельным действиям. При исчезновении стаки сбрасываются.',
}
memoryRules[21051] = { skip: [1], events: timed('ult', 'dmgBonus_basic') }
memoryRules[21052] = {
  skip: [1],
  live: (p) => [['dmgBonus', p[1], (s, ctx, enemy, i, st) => !!st.custom[ctx.members[i].charId]?.sprite]],
}
memoryRules[21054] = {
  skip: [1],
  events: (p) => ({
    onAnyAction(api) {
      if (spriteHit(api)) api.addBuff({ key: 'lc:story', stat: 'outgoingHeal', value: p[1], duration: p[2] })
    },
  }),
}
memoryRules[21057] = {
  skip: [1],
  events: (p) => ({
    onBattleStart(api) {
      api.addBuff({ key: 'lc:flower', stat: 'critDmg_memo', value: p[1] })
    },
  }),
}
memoryRules[22006] = {
  skip: [1, 2],
  events: (p) => {
    const active = (api) => ['8007', '8008'].includes(api.member.charId)
    return {
      onBattleStart(api) {
        if (active(api)) api.addBuff({ key: 'lc:pink', stat: 'dmgBonus', value: p[1] }, 'team')
      },
      onAction(api) {
        if (!active(api) || api.skill.slot !== 'enhancedBasic') return
        if (api.phase === 'before') api.addBuff({ key: 'lc:tomorrow', stat: 'dmgBonus_basic', value: p[2] })
        else api.removeBuff('lc:tomorrow')
      },
    }
  },
}
memoryRules[23036] = {
  skip: [1, 2],
  events: (p) => ({
    onAnyAction(api) {
      if (!ownAttack(api)) return
      const joint = spriteHit(api) && api.skill.hits.some((h) => !h.asMemo) && api.skill.slot !== 'memo'
      for (let i = 0; i < (joint ? 2 : 1); i++)
        api.addBuff({ key: 'lc:brocade', stat: 'critDmg', value: p[3], maxStacks: p[1] })
      if (api.getBuff('lc:brocade').stacks === p[1])
        api.addBuff({ key: 'lc:brocade:basic', stat: 'dmgBonus_basic', value: p[1] * p[2] })
    },
  }),
}
memoryRules[24005] = { skip: [1], events: timed('skill', 'dmgBonus', 'after', 'team') }

const memoSupport = (api) =>
  api.actor === api.index && api.skill.slot === 'memo' && ['help', 'ode'].includes(api.skill.tag)
memoryRules[21050] = {
  skip: [1],
  events: (p) => ({
    onAnyActionStart(api) {
      if (memoSupport(api))
        api.addBuff({ key: 'mem:cone', stat: 'dmgBonus', value: p[1], duration: p[2] }, 'team')
    },
  }),
  note: 'Учтены направленные на союзника действия Мемо и Демиурга.',
}
memoryRules[23040] = {
  skip: [1, 2],
  events: (p) => {
    function flower(api, e) {
      if (e.target !== api.index || (!api.unit.inTurn && !store(api).spriteAction)) return
      api.addBuff({ key: 'lc:death-flower', stat: 'defIgnore', value: p[1], duration: p[2] })
    }
    return {
      onHpLoss: flower,
      onSpriteHpLoss: flower,
      onAnyActionStart(api) {
        if (api.actor === api.index && api.skill.slot === 'memo') store(api).spriteAction = true
      },
      onAction(api) {
        if (api.phase === 'before' && api.skill.slot === 'ult') store(api).used = false
        if (api.phase === 'after' && api.skill.slot === 'memo') store(api).spriteAction = false
      },
      onDismissSprite(api) {
        if (!store(api).used) {
          store(api).used = true
          api.advance(p[3])
        }
      },
    }
  },
  note: 'Учитываются траты HP в свой ход и при отдельном действии духа. Исчезновение продвигает владельца один раз.',
}
memoryRules[23042] = {
  skip: [1],
  events: (p) => ({
    onAnyActionStart(api) {
      if (api.actor !== api.index) return
      if (actionType(api.skill.slot))
        api.custom.consumed = (api.custom.consumed ?? 0) + drainParty(api, p[1], undefined, 1)
      if (api.skill.slot === 'memo') {
        api.removeBuff('hya:cone', 'enemy')
        api.addDebuff({
          key: 'hya:cone',
          stat: 'vuln',
          value: p[3],
          duration: p[4],
          scope: 'aoe',
          label: 'Радуга',
        })
      }
    },
    onAnyAction(api) {
      if (!spriteHit(api) || !api.custom.consumed) return
      // MEquip_23042_Sub.OnAfterAttack uses AttackTargetList, including
      // only the sprite's hits, once per target, after bar reductions.
      const positions = hitPositions(
        { hits: api.entry.hits.filter((h) => h.memo && h.dmg > 0) },
        api.member.charId,
      )
      if (!positions.length) return
      const mult = (api.custom.consumed * p[5]) / api.stats(undefined, true).hp
      api.custom.consumed = 0
      api.deal({ positions, mult, scaling: 'hp', dmgType: 'memo', additional: true }, 'Радуга', api.entry)
    },
  }),
  note: 'Запас потраченных HP расходуется после атаки духа, один раз по каждой задетой им цели. Для отскоков без точного адресата набор целей приближённый.',
}
memoryRules[23049] = {
  skip: [1, 2, 3],
  events: (p) => ({
    onAnyActionStart(api) {
      if (api.actor !== api.index || api.skill.slot !== 'memo') return
      api.addBuff({ key: 'eve:coneDefense', stat: 'defIgnore_memo', value: p[1] }, 'team')
      api.addBuff({ key: 'eve:coneDamage', stat: 'dmgBonus', value: p[2] })
    },
    onDismissSprite(api) {
      regen(api, p[3])
    },
  }),
}
memoryRules[23052] = {
  skip: [1, 2],
  events: (p) => ({
    onAnyActionStart(api) {
      if (api.actor !== api.index || api.skill.slot !== 'memo') return
      if (api.isAttack || memoSupport(api)) thisLove(api, p, api.isAttack)
    },
    onDismissSprite: endThisLove,
  }),
  note: 'Для одиночной поддержки учтены действия Мемо и Демиурга. Атакующий эффект привязан к навыкам духа.',
}
memoryRules[23063] = {
  skip: [1, 2],
  events: (p) => ({
    onBattleStart(api) {
      api.addBuff(
        { key: 'summer:cone', stat: 'spdPct', value: p[2], duration: p[3], tickOnCaster: true },
        'team',
      )
      api.advance(p[1])
    },
    onAction(api) {
      if (api.phase === 'after' && api.skill.slot === 'ult') api.gainSP(1)
    },
  }),
}
