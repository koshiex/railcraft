// https://hsr.keqingmains.com/q/jiaoqiu-quickguide/
// Ashen Roast and its damage taken modifiers belong to the same enemy.
import { clearEidolons, skillBySlot } from './_util.js'
import { gainEnemyDream, recordDebuff } from './1308_acheron.js'
import { debuff } from '../random.js'

function convertHitRate(api) {
  const ehr = api.stats().effectHitRate
  const steps = Math.max(0, Math.min(4, Math.floor((ehr - 0.8 + 1e-9) / 0.15)))
  if (steps === api.custom.steps) return
  api.custom.steps = steps
  api.removeBuff('jq:hearth')
  if (steps) api.addBuff({ key: 'jq:hearth', stat: 'atkPct', value: 0.6 * steps })
}

function ashDots(api) {
  return api.enemy().dots.filter((d) => d.owner === api.index && d.skillSlot === 'talent')
}

// Ashen Roast bypasses ordinary Burn immunity.
// https://www.prydwen.gg/star-rail/characters/jiaoqiu
function applyRoast(api, position, count, equalized) {
  const [, first, extra, limit, duration] = api.skillOf('talent').params
  let dot = ashDots(api).find((d) => d.position === position)
  if (!count && (equalized ?? 0) <= (dot?.stacks ?? 0)) return
  if (api.skill) recordDebuff(api, position)
  if (!dot) {
    dot = {
      key: 'jq:burn:' + position,
      owner: api.index,
      position,
      stacks: 0,
      skillSlot: 'talent',
      hitIdx: position,
      name: 'Жаркий пепел',
    }
    api.enemy().dots.push(dot)
  }
  dot.remaining = duration
  dot.stacks = Math.min(api.eidolon >= 6 ? 9 : limit, (equalized ?? dot.stacks) + count)
  if (api.getBuff('jq:zone', 'enemy')) api.custom.zonePeak = Math.max(api.custom.zonePeak, dot.stacks)
  api.addDebuff(
    {
      key: 'jq:ash',
      label: dot.name,
      stat: 'vuln',
      duration,
      value: first + (dot.stacks - 1) * extra,
    },
    position,
  )
  if (api.eidolon >= 1)
    api.addDebuff({ key: 'jq:e1', group: 'jq:ash', stat: 'dmgBonus', value: 0.4, duration }, position)
  if (api.eidolon >= 6)
    api.addDebuff(
      { key: 'jq:res', group: 'jq:ash', stat: 'resShred', value: 0.03 * dot.stacks, duration },
      position,
    )
}

// E6 moves the old stacks before A6 creates new stacks on the incoming
// enemies. With a tie, choose the first remaining position.
function transferRoast(api) {
  if (api.eidolon < 6) return
  const dots = ashDots(api)
  const count = (p) => dots.find((d) => d.position === p)?.stacks ?? 0
  const incoming = count(api.position)
  if (!incoming) return
  let recipient = -1
  for (let p = 0; p < api.ctx.enemyCount; p++) {
    if (api.defeated.includes(p)) continue
    if (recipient < 0 || count(p) < count(recipient)) recipient = p
  }
  if (recipient >= 0) applyRoast(api, recipient, incoming)
}

function coneStatus(api, position) {
  const prefix = api.member.charId === '1218' ? 'jq:' : 'springs:' + api.index + ':'
  const active = api
    .enemy(position)
    .debuffs.find((b) => b.key === prefix + 'cornered' || b.key === prefix + 'unarmored')
  return active && { upgraded: active.key === prefix + 'cornered' }
}

export function springs(api, p, position = 0) {
  const current = coneStatus(api, position)
  if (current?.upgraded) return
  const first = debuff(api, 'Весенние дни · снятие брони', p[1], false, api.entry, position)
  if (!first && !current) return
  const dot =
    api.custom.arcana?.[position] > 0 ||
    api.enemy().dots.some((d) => d.owner === api.index && (d.position ?? 0) === position)
  const upgraded = dot && debuff(api, 'Весенние дни · усиление уязвимости', p[4], false, api.entry, position)
  if (!first && !upgraded) return
  recordDebuff(api, position)
  const value = p[2] + (upgraded ? p[5] : 0)
  const duration = p[3]
  const prefix = api.member.charId === '1218' ? 'jq:' : 'springs:' + api.index + ':'
  const key = prefix + (upgraded ? 'cornered' : 'unarmored')
  if (upgraded) api.removeBuff(prefix + 'unarmored', 'enemy', position)
  api.addDebuff({ key, stat: 'vuln', value, duration }, position)
}

function afterAttack(api) {
  const cone = api.member.member.lightcone
  if (cone?.id !== '23029' || api.skill.slot === 'technique') return
  const p = api.ctx.data.lightcones[cone.id].params[(cone.superimposition || 1) - 1]
  const n =
    api.skill.slot === 'basic'
      ? 1
      : api.skill.slot === 'skill'
        ? Math.min(3, api.ctx.enemyCount)
        : api.ctx.enemyCount
  for (let i = 0; i < n; i++) springs(api, p, i)
}

export const override = {
  name: 'Jiaoqiu',
  patchKit(kit, member) {
    clearEidolons(kit)
    skillBySlot(kit, 'ult').effects = []
    skillBySlot(kit, 'technique').hits[0].dmgType = 'technique'
    const talent = skillBySlot(kit, 'talent')
    talent.effects = []
    if (member.eidolon >= 2) for (const p of talent.params) p[5] += 3
    // The engine resolves a DoT by its skill and hit index. One index per
    // possible enemy preserves the original target through ticks/detonations.
    talent.hits = Array.from({ length: 5 }, () => ({ ...talent.hits[0] }))
    return kit
  },
  hooks: {
    onBattleStart: convertHitRate,
    onDefeat: transferRoast,
    onReinforcement(api) {
      // Seared Scent is guaranteed and does not consume a Zone charge.
      if (api.getBuff('jq:zone', 'enemy')) applyRoast(api, api.position, api.custom.zonePeak)
    },
    onBattleReady(api) {
      // Special Dimensions cannot coexist. Prioritize Aha's opening Instant.
      if (api.ctx.opts.techniques && api.findMember('1511') < 0)
        api.cast('technique', { code: 'T', noSP: true })
    },
    onAction(api) {
      if (api.phase === 'after') return afterAttack(api)
      convertHitRate(api)
      const { slot, params } = api.skill
      const n = api.ctx.enemyCount
      const talent = (p = 0) =>
        debuff(api, 'Цзяоцю · Жаркий пепел от таланта', api.skillOf('talent').params[0], false, api.entry, p)
          ? api.eidolon >= 1
            ? 2
            : 1
          : 0
      if (slot === 'ult') {
        api.custom.charges = params[4]
        const highest = Math.max(0, ...ashDots(api).map((d) => d.stacks))
        api.custom.zonePeak = Math.max(1, highest)
        api.addDebuff({
          key: 'jq:zone',
          persist: true,
          stat: 'vuln_ult',
          value: params[2],
          duration: params[3],
          tickOnCaster: true,
          label: 'Поле Цзяоцю',
        })
        if (api.eidolon >= 4)
          api.addDebuff({
            key: 'jq:e4',
            persist: true,
            stat: 'atkReduction',
            value: 0.15,
            duration: params[3],
            tickOnCaster: true,
          })
        for (let i = 0; i < n; i++) {
          // The Zone applies to all enemies. Equalization doesn't require
          // another roll, only the additional stack from the Talent does.
          recordDebuff(api, i)
          applyRoast(api, i, talent(i), highest)
        }
      } else if (slot === 'skill') {
        const extra = debuff(api, 'Цзяоцю · Жаркий пепел от навыка', 1) ? params[2] : 0
        applyRoast(api, 0, talent() + extra)
        for (let i = 1; i < Math.min(3, n); i++) applyRoast(api, i, talent(i))
      } else if (slot === 'technique') {
        for (let i = 0; i < n; i++) {
          if (debuff(api, 'Цзяоцю · Жаркий пепел от техники', 1, false, api.entry, i))
            applyRoast(api, i, params[2])
        }
      } else if (slot === 'basic') applyRoast(api, 0, talent())
    },
    onTargetAction(api) {
      if (!api.getBuff('jq:zone', 'enemy')) return
      const chance = api.skillOf('ult').params[1]
      for (const i of api.positions) {
        if (api.custom.charges <= 0) break
        if (!debuff(api, 'Цзяоцю · Жаркий пепел от поля', chance, false, api.entry, i)) continue
        applyRoast(api, i, 1)
        gainEnemyDream(api, i)
        api.custom.charges--
      }
    },
  },
}
