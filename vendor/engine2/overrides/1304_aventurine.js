// https://www.prydwen.gg/star-rail/characters/aventurine
// https://news.17173.com/content/04112024/171802075.shtml
import { incapacitated } from '../enemy-effects.js'
import { strength, barrierHP, shieldTargets, shieldsAt } from '../barriers.js'
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { debuff, uniform } from '../random.js'
import { recordDebuff } from './1308_acheron.js'

function signature(api) {
  const lc = api.member.member.lightcone
  if (String(lc?.id) === '23023') return api.ctx.data.lightcones[lc.id].params[(lc.superimposition || 1) - 1]
}

function updateStats(api) {
  const count = Math.min(24, Math.max(0, Math.floor((api.stats().def - 1600) / 100)))
  if (count > 0) api.addBuff({ key: 'avent:crit', stat: 'critRate', value: count * 0.02, label: 'Рычаг' })
  else api.removeBuff('avent:crit')
  if (api.eidolon >= 6) {
    let active = 0
    for (let j = 0; j < api.teamSize; j++) {
      if (j !== api.index && api.getBuff('avent:wager', j)) active++
    }
    if (active) api.addBuff({ key: 'avent:e6', stat: 'dmgBonus', value: Math.min(1.5, active * 0.5) })
    else api.removeBuff('avent:e6')
  }
}

function shield(api, follow = false) {
  const [ratio, flat, duration, cap] = api.skillOf('skill').params
  const def = api.stats().def
  const full = ratio * def + flat
  const grant = follow ? 0.072 * def + 96 : full
  const targets = shieldTargets(api)
  const hp = (i) => barrierHP({ buffs: shieldsAt(api, i) })
  const lowest = follow ? targets.reduce((best, i) => (hp(i) < hp(best) ? i : best)) : -1
  function grantTo(i) {
    const current = shieldsAt(api, i).find((b) => b.key === 'avent:wager')?.value ?? 0
    return Math.min(cap * full, current + strength(api, grant * (i === lowest ? 2 : 1)))
  }
  for (const i of targets) {
    if (i >= 4) continue
    const value = grantTo(i)
    const spriteValue = targets.includes(i + 4) ? grantTo(i + 4) : undefined
    api.addBuff(
      { key: 'avent:wager', stat: 'shield', value, spriteValue, duration, label: 'Укреплённая ставка' },
      i,
    )
  }
  api.addBuff(
    {
      key: 'avent:res',
      stat: 'effectRes',
      value: api.skillOf('talent').params[3],
      duration,
      label: 'Укреплённая ставка',
    },
    'team',
  )
  if (api.eidolon >= 1) api.addBuff({ key: 'avent:e1', stat: 'critDmg', value: 0.2, duration }, 'team')
  const cone = signature(api)
  if (cone)
    api.addBuff({ key: 'avent:cone', stat: 'critDmg', value: cone[1], duration: cone[2], label: 'Судьба' })
  updateStats(api)
}

function addBet(api, n) {
  api.custom.bet = Math.min(10, api.custom.bet + n)
}

function vulnerability(api, cone, position) {
  api.addDebuff(
    {
      key: 'avent:coneVuln',
      stat: 'vuln',
      value: cone[4],
      duration: cone[5],
      label: 'Уязвимость',
    },
    position,
  )
}

// https://news.17173.com/z/xqtd/content/04112024/142819083.shtml
// A resisted application can be retried on the next bounce. Any success
// already affects the corresponding hit. Repeated successes on one enemy
// during this attack could neither stack nor extend the effect.
function bounces(hits, cone) {
  const applied = new Set()
  return hits.map((hit) => (api, entry) => {
    const i = hit.position
    if (
      cone &&
      !applied.has(i) &&
      debuff(api, 'Авантюрин · уязвимость от конуса', cone[3], false, entry, i)
    ) {
      applied.add(i)
      recordDebuff(api, i, entry)
      vulnerability(api, cone, i)
    }
    return {
      position: i,
      hits: [hit],
      ...(i === 0 ? { main: 10 } : { other: 10 }),
    }
  })
}

function trigger(api) {
  if (incapacitated(api.custom, api.unit)) return
  const talent = api.skillOf('talent')
  const cost = talent.params[1]
  if (api.custom.bet < cost) return
  api.custom.bet -= cost
  const hit = { ...talent.hits[0], trigger: undefined }
  const cone = signature(api)
  const hits = api.state.rng
    ? Array.from({ length: hit.count }, () => ({
        ...hit,
        count: 1,
        position: Math.floor(uniform(api.state, 'avent:bounce') * api.ctx.enemyCount),
      }))
    : [hit]
  const toughness = api.state.rng ? { parts: bounces(hits, cone) } : talent.toughness
  api.cast({ ...talent, slot: 'fua', hits, toughness }, { code: 'F' })
}

export const override = {
  patchKit(kit, member) {
    clearTraces(kit)
    clearEidolons(kit)
    for (const s of kit.skills) s.effects = []
    const talent = skillBySlot(kit, 'talent')
    const count = 7 + (member.eidolon >= 4 ? 3 : 0)
    // Both energy and the 10 internal toughness units are per bounce.
    // The exported countParam also sets the Blind Bet cost. Only the
    // number of bounces changes at E4, so decouple the two fields.
    Object.assign(talent.hits[0], { trigger: 'blindBet', countParam: null, count })
    talent.energyGain *= count
    talent.toughness = { random: talent.toughness.main * count }
    skillBySlot(kit, 'ult').hits[0].target = 'single'
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.bet = 0
      api.custom.bingo = 0
      if (api.ctx.opts.techniques) {
        // Use the most likely of the three rolls (+36% DEF).
        const p = api.skillOf('technique').params
        api.addBuff(
          { key: 'avent:tech', stat: 'defPct', value: p[1], duration: p[3], label: 'Красное или чёрное' },
          'team',
        )
      }
      shield(api)
    },
    onTurnStart(api) {
      api.custom.bingo = 0
    },
    onAnyTurnEnd: updateStats,
    onAction(api) {
      const slot = api.skill.slot
      if (api.phase === 'before') {
        if (slot === 'ult') {
          const [high, , value, duration] = api.skill.params
          addBet(api, api.state.rng ? 1 + Math.floor(uniform(api.state, 'avent:bet') * high) : (1 + high) / 2)
          api.addDebuff({
            key: 'avent:unnerved',
            stat: 'critDmg',
            value,
            duration,
            label: 'Паника',
            scope: 'single',
          })
        }
        if (slot === 'basic' && api.eidolon >= 2) {
          api.addDebuff({ key: 'avent:e2', stat: 'resShred', value: 0.12, duration: 3, scope: 'single' })
        }
        if (slot === 'fua') {
          if (api.eidolon >= 4) api.addBuff({ key: 'avent:e4', stat: 'defPct', value: 0.4, duration: 2 })
          const cone = signature(api)
          if (cone && !api.state.rng) vulnerability(api, cone)
        }
        updateStats(api)
      } else if (slot === 'skill' || slot === 'fua' || (slot === 'ult' && api.eidolon >= 1)) {
        shield(api, slot === 'fua')
      }
    },
    onAnyAction(api) {
      if (api.actor === api.index || !api.isFua || api.custom.bingo >= 3) return
      if (api.getBuff('avent:wager', api.actor)) {
        api.custom.bingo++
        addBet(api, 1)
      }
    },
    onAttackResolved: trigger,
    onControlReleased: trigger,
    onEnemyAttack(api) {
      for (const j of api.recipients ?? api.targets) {
        if (api.wagerBefore?.includes(j) ?? api.getBuff('avent:wager', j))
          addBet(api, j === api.index ? 2 : 1)
      }
      updateStats(api)
      trigger(api)
    },
  },
}
