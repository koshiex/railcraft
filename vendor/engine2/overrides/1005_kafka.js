// Novaflare 3.4. https://www.prydwen.gg/star-rail/characters/kafka
// Shock lands before detonation. https://hsr.keqingmains.com/kafka/
import { clearEidolons, clearTraces, skillBySlot } from './_util.js'
import { afflicted, detonate, lands } from './_dot.js'
import { recordDebuff } from './1308_acheron.js'

// PAYN has a separate on-hit check until Erode lands. Kafka's own
// Shock is a once-per-target check for the whole attacking ability.
// https://www.hoyolab.com/article/20796083
// https://honkai-star-rail.fandom.com/wiki/Kafka
function erode(api, position) {
  const slot = api.skill.slot
  const hits = slot === 'fua' ? 6 : slot === 'basic' ? 2 : slot === 'skill' && position === 0 ? 3 : 1
  for (let i = 0; i < hits; i++) if (lands(api, 'Эрозия', 1, position)) return true
  return false
}

function applyDot(api, kind, count) {
  const shock = kind === 'shock'
  const skillSlot = shock ? 'ult' : 'erode'
  const template = api.skillOf(skillSlot)
  if (!template) return
  const hitIdx = shock ? 1 : 0
  const chance = api.skill.slot === 'technique' ? api.skill.params[0] : api.skill.params[1]
  for (let position = 0; position < count; position++) {
    const key = 'kafka:' + kind + ':' + position
    const current = api.enemy().dots.find((d) => d.key === key)
    if (current && !shock) continue // Erode cannot be reapplied while present.
    if (shock ? !lands(api, 'Кафка · Шок', chance, position) : !erode(api, position)) continue
    const remaining = template.hits[hitIdx].duration
    if (current) current.remaining = remaining
    else
      api.enemy().dots.push({
        key,
        owner: api.index,
        skillSlot,
        hitIdx,
        remaining,
        position,
        name: shock ? 'Шок' : 'Эрозия',
      })
    recordDebuff(api, position)
    api.inflicted(position, key)
  }
}

function recharge(api) {
  const [, , , refill, maximum] = api.skillOf('talent').params
  api.custom.charges = Math.min(maximum, api.custom.charges + refill)
}

export const override = {
  patchKit(kit, member) {
    clearTraces(kit)
    clearEidolons(kit)
    const skill = skillBySlot(kit, 'skill')
    const ult = skillBySlot(kit, 'ult')
    const talent = skillBySlot(kit, 'talent')
    // Replace generic unconditional detonation and per-turn follow-ups.
    skill.specials = []
    ult.specials = []
    for (const p of skill.params) p[3] = (p[1] * 2) / 3
    for (const p of ult.params) {
      p[4] += 0.2
      if (member.eidolon >= 6) {
        p[2] += 1
        p[3] += 1.56
      }
    }
    // Skill 1100504 adds a charge recovery and a charge cap.
    talent.params = talent.params.map((row) => [...row, 1, 2])
    talent.hits[0].trigger = 'kafkaFollow'
    Object.assign(ult.hits[1], { target: 'single', trigger: 'kafkaShock' })
    if (String(member.lightcone?.id) === '23006') {
      // Patience Is All You Need's generic effects handle DMG% and SPD.
      // Keep the one-turn Erode distinct from Kafka's personal Shock.
      const rank = member.lightcone.superimposition || 1
      kit.skills.push({
        id: '23006:erode',
        name: 'Эрозия',
        slot: 'erode',
        hits: [{ multiplier: 0.5 + 0.1 * rank, dmgType: 'dot', trigger: 'erode', duration: 1 }],
      })
    }
    return kit
  },
  hooks: {
    onBattleStart(api) {
      api.custom.charges = api.skillOf('talent').params[4]
      for (let i = 0; i < api.teamSize; i++) {
        if (api.stats(i).effectHitRate >= 0.75) {
          api.addBuff({ key: 'kafka:torture', label: 'Пытка', stat: 'atkPct', value: 1 }, i)
        }
      }
      if (api.eidolon >= 2) {
        api.addBuff(
          { key: 'kafka:e2', label: 'Периодический урон', stat: 'dmgBonus_dot', value: 0.33 },
          'team',
        )
      }
    },
    onBattleReady(api) {
      if (api.ctx.openingActor === api.index) api.cast('technique', { code: 'T' })
    },
    onDefeat(api) {
      // Plunder requires Shock, regardless of its owner or the killing hit.
      if (afflicted(api, 'Thunder', api.position)) api.gainEnergy(5, api.index, { regen: true })
    },
    onAnyTurnEnd(api) {
      if (api.actor === api.index) recharge(api)
    },
    onAttackResolved(api) {
      if (api.actor === api.index || api.custom.charges <= 0) return
      api.custom.charges--
      const talent = api.skillOf('talent')
      api.cast({ ...talent, slot: 'fua', hits: [{ ...talent.hits[0], trigger: undefined }] }, { code: 'F' })
    },
    onAction(api) {
      const slot = api.skill.slot
      const all = slot === 'ult' || slot === 'technique'
      const count = all ? api.ctx.enemyCount : slot === 'skill' ? Math.min(3, api.ctx.enemyCount) : 1
      if (api.phase === 'before') {
        if (api.eidolon >= 1)
          for (let position = 0; position < count; position++) {
            if (!lands(api, 'Кафка · уязвимость к периодическому урону E1', 1, position)) continue
            api.addDebuff(
              {
                key: 'kafka:e1',
                stat: 'vuln_dot',
                value: 0.3,
                duration: 2,
                label: 'Уязвимость к периодическому урону',
              },
              position,
            )
            recordDebuff(api, position)
          }
        applyDot(api, 'erode', count)
        return
      }
      if (all || slot === 'fua') applyDot(api, 'shock', count)
      if (slot === 'ult') {
        recharge(api)
        detonate(api, Array(count).fill(api.skill.params[4]))
      } else if (slot === 'skill') {
        const [, main, , side] = api.skill.params
        detonate(api, [main, side, side])
      } else if (slot === 'fua') {
        detonate(api, [0.8])
      }
    },
    onDotDamage(api) {
      const key = api.dot?.key ?? api.hit.dotKey
      // Erode counts as an independent Shock for E4, but does not get
      // E6's duration or multiplier. https://www.miyoushe.com/sr/article/42174893
      if (api.eidolon >= 4 && api.actor === api.index && key?.startsWith('kafka:')) {
        api.gainEnergy(2, api.index, { regen: true })
      }
    },
  },
}
