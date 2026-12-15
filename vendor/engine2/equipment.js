import { character, lowest, party, restore } from './health.js'
import { configureRelics, champion } from './relic-events.js'
import { targetAt, extraState } from './targets.js'
import { spriteGear } from './sprite-buffs.js'

// Railcraft additions. The data parser knows effect magnitudes but assumes
// conditions are always met. These predicates use live stats on each hit.
// https://www.prydwen.gg/star-rail/guides/relic-sets/
// https://hsr.keqingmains.com/misc/relics-overview/
function storedDebuffs(st, position) {
  const common = st.enemy.debuffs
  if (!position || !st.shared.localModifiers) return common
  const local = targetAt(st, position).debuffs.filter((b) => b.local)
  return common.filter((b) => !b.local).concat(local)
}
// Refreshes roll only on application. A status may expire between turns,
// so damage uses the current number even during nested reactions.
export function recipientDebuffs(st, position) {
  const stored = storedDebuffs(st, position)
  const index = stored.findIndex((b) => b.perStatus)
  if (index < 0) return stored
  const b = stored[index]
  const value = b.perStatus * Math.min(b.limit, countDebuffs(st, position, b.src))
  if (value === b.value) return stored
  const current = stored.slice()
  current[index] = { ...b, value }
  return current
}
export function frozenAt(st, position = 0) {
  return !!(
    extraState(st, position).breakControl?.hit.element === 'Ice' ||
    st.custom[1001]?.frozen?.[position] ||
    st.custom[1212]?.frozen?.[position] ||
    st.custom[1312]?.frozen?.[position] ||
    (!position && (st.custom[1104]?.freeze || st.custom[1209]?.freeze))
  )
}
export function countDebuffs(st, position = 0, owner) {
  const keys = new Set()
  for (const b of storedDebuffs(st, position)) {
    // Inherent modifiers such as the brood's -DEF are not player debuffs.
    if (b.passive) continue
    if (owner != null && b.src !== owner) continue
    keys.add(b.group ?? b.key)
  }
  for (const dot of st.enemy.dots) {
    if (owner != null && dot.owner !== owner) continue
    if ((dot.position ?? dot.hit?.position ?? 0) === position)
      keys.add(dot.key?.startsWith('jq:burn:') ? 'jq:ash' : dot.key)
  }
  // Breaking always empties the gauge. A resisted secondary effect
  // leaves no debuff. Multiple sources of freeze describe one status.
  const control = extraState(st, position).breakControl
  if (owner != null && control?.owner !== owner) return keys.size
  if (frozenAt(st, position)) keys.add('freeze')
  if (extraState(st, position).breakControl?.hit.element === 'Quantum') keys.add('entanglement')
  if (owner == null && targetAt(st, position).rmMarked) keys.add('rm:rebloom')
  return keys.size
}
export function debuffed(api) {
  const cfg = api.ctx.enemyCfg
  return countDebuffs(api.state) > 0 || cfg.extraDefShred > 0 || cfg.extraResShred > 0 || cfg.extraVuln > 0
}
// These effects have turn/target-specific logic in the individual overrides.
const handled = {
  1504: ['lc:23056:1', 'lc:23056:2'],
  1404: ['lc:23039:1', 'lc:23039:2'],
  1408: ['lc:23044:1', 'lc:23044:2'],
  1412: ['lc:23048:1', 'lc:23048:2'],
  1414: ['lc:23051:1', 'lc:23051:2'],
  1510: ['lc:23060:1', 'lc:23060:2', 'lc:23060:3'],
  1507: ['lc:23059:1', 'lc:23059:2'],
  1109: ['lc:21005:0'],
  1406: ['lc:23043:1', 'lc:23043:2'],
  1305: ['lc:23020:1', 'lc:23020:2', 'lc:23020:3'],
  1224: ['lc:23012:1'],
  1317: ['lc:23033:2'],
  1321: ['lc:23050:1', 'lc:23050:2'],
  8009: ['lc:23054:1', 'lc:23054:2', 'lc:23054:3', 'lc:23054:4'],
  8010: ['lc:23054:1', 'lc:23054:2', 'lc:23054:3', 'lc:23054:4'],
  1502: ['lc:23054:1', 'lc:23054:2', 'lc:23054:3', 'lc:23054:4'],
  1505: ['lc:23058:2', 'lc:23058:3'],
  1402: ['lc:23036:1', 'lc:23036:2'],
  1413: ['lc:23049:1', 'lc:23049:2', 'lc:23049:3'],
  1415: ['lc:23052:1', 'lc:23052:2'],
  1512: ['lc:23063:1', 'lc:23063:2'],
  1225: ['lc:23035:1'],
  1315: ['lc:23027:2'],
  1222: ['lc:23032:1'],
  1407: ['lc:23040:1', 'lc:23040:2'],
  8007: ['lc:21050:1'],
  8008: ['lc:21050:1'],
  1403: ['lc:23038:1', 'lc:23038:2', 'lc:23038:3'],
  1220: ['lc:23031:1'],
  1112: ['lc:23016:2'],
  1309: ['lc:23026:0', 'lc:23026:1', 'lc:23026:2'],
  1304: ['lc:23023:1', 'lc:23023:2'],
  1501: ['lc:23053:2', 'lc:23053:3'],
  1506: ['lc:23057:1'],
  1503: ['lc:23055:1', 'lc:23055:2'],
  1511: ['lc:23065:1'],
  1308: ['lc:23024:1', 'lc:23024:2'],
  1218: ['lc:23029:1'],
}
const elationGear = new Set([
  'relic:129:set4:0',
  'relic:129:set4:1',
  'relic:133:set4:0',
  'relic:133:set4:1',
  'relic:324:set2:1',
  'relic:325:set2:1',
  'relic:329:set2:1',
])
// A recipient-specific predicate receives its own debuffs and position.
// Other effects can share one snapshot for the whole group.
export function perEnemy(factor) {
  return Object.assign(factor, { perEnemy: true })
}
const againstDebuff = perEnemy((_, ctx, enemy, i, st, owner, p) => countDebuffs(st, p) > 0)
const rules = {
  'relic:128:set4:0': (_, ctx, enemy, i, st, owner) =>
    st.units[i].buffs.some((b) => b.src === owner && (b.stat === 'shield' || b.key === 'avent:wager')),
  'relic:318:set2:1': (_, ctx, enemy, i, st) =>
    !!st.custom[ctx.members[i].charId]?.sprite ||
    st.custom['1414']?.bondmate === i ||
    st.timers.some((t) => t.owner === i && ['jy:lord', 'fuyuan', 'topaz:numby'].includes(t.id)),
  'relic:321:set2:0': (_, ctx, enemy, i, st) => {
    const n =
      st.shared.territory != null
        ? 1
        : ctx.members.length +
          Object.values(st.custom).filter((c) => c.sprite && c.sprite.kind !== 'demiurge').length
    return n >= 4 ? Math.min(n - 4, 4) : ((4 - n) * 4) / 3
  },
  'relic:112:set4:0': againstDebuff,
  'relic:112:set4:1': perEnemy((_, ctx, enemy, i, st, owner, p) =>
    recipientDebuffs(st, p).some((b) => b.key?.endsWith(':prison')),
  ),
  'relic:132:set4:0': perEnemy((_, ctx, enemy) => enemy.defShred > 0 || ctx.enemyCfg.extraDefShred > 0),
  'lc:23004:0': againstDebuff,
  'lc:23007:1': perEnemy((_, ctx, enemy, i, st, owner, p) => countDebuffs(st, p) >= 3),
  'relic:315:set2:0': (_, ctx, enemy, i, st) => st.shared.duran === 5,
  'relic:315:set2:1': (_, ctx, enemy, i, st) => st.shared.duran || 0,
  'relic:117:set2:0': againstDebuff,
  'relic:117:set4:1': perEnemy((_, ctx, enemy, i, st, owner, p) => {
    const count = countDebuffs(st, p)
    const doubled = st.units[i].buffs.some((b) => b.key === 'pioneer')
    return (count >= 3 ? 1.5 : Number(count === 2)) * (doubled ? 2 : 1)
  }),
  'relic:322:set2:1': (s) => (s.atk >= 3600 ? 2 : Number(s.atk >= 2400)),
  'relic:116:set4:0': perEnemy((_, ctx, enemy, i, st, owner, p) =>
    Math.min(
      3,
      st.enemy.dots.filter((d) => (d.position ?? d.hit?.position ?? 0) === p).length +
        (st.custom[1307]?.arcana?.[p] > 0 || enemy.arcana ? 1 : 0),
    ),
  ),
  'relic:108:set4:0': () => 1,
  'relic:108:set4:1': perEnemy(
    (_, ctx, enemy, i, st, owner, p) => !!(ctx.foes[p].weak.Quantum || enemy.weak_Quantum),
  ),
  'relic:119:set4:0': (s) => s.breakEffect >= 1.5,
  'relic:119:set4:1': (s) => s.breakEffect >= 2.5,
  'relic:301:set2:1': (s) => s.spd >= 120,
  'relic:302:set2:1': (s) => s.spd >= 120,
  'relic:304:set2:1': (s) => s.effectHitRate >= 0.5,
  'relic:306:set2:1': (s) => s.critRate >= 0.5,
  'relic:306:set2:2': (s) => s.critRate >= 0.5,
  'relic:307:set2:1': (s) => s.spd >= 145,
  'relic:309:set2:1': (s) => s.critRate >= 0.7,
  'relic:309:set2:2': (s) => s.critRate >= 0.7,
  'relic:310:set2:1': (s) => s.effectRes >= 0.3,
  'relic:311:set2:1': (s) => (s.spd >= 160 ? 1.5 : s.spd >= 135),
  'relic:319:set2:1': (s) => s.hp >= 5000,
  'relic:320:set2:1': (s) => (s.spd >= 180 ? 5 / 3 : s.spd >= 135),
}
for (const n of [1, 2, 3]) {
  rules['lc:23001:' + n] = (s) => Math.max(0, Math.min(6, Math.floor((s.spd - 100) / 10)))
}

export function configureGear(ctx) {
  ctx.scaling = []
  ctx.nightOwners = ctx.members.filter((m) => m.member.lightcone?.id === '23017').map((m) => m.idx)
  for (const [index, m] of ctx.members.entries()) {
    configureRelics(m, ctx.data.relicSets)
    m.effects = m.effects.filter((e) => {
      if (
        ['1407', '1409', '8007', '8008', '1402', '1413', '1415', '1512'].includes(m.charId) &&
        /^relic:12[35]:set4:/.test(e.key)
      )
        return false
      if (m.charId === '1513' && e.key.startsWith('lc:23064:') && e.key !== 'lc:23064:0') return false
      if (handled[m.charId]?.includes(e.key)) return false
      if (elationGear.has(e.key)) return false
      if (e.key === 'relic:117:set4:1') m.pioneer = true
      const factor = rules[e.key]
      if (factor) {
        if (factor.perEnemy) m.targetGear = true
        ctx.scaling.push({
          key: e.key,
          index,
          factor,
          afterStats: e.stat.startsWith('defIgnore_') || e.key === 'relic:322:set2:1',
          stat: e.stat,
          value: e.value,
          team: ['128', '302', '310'].includes(e.key.split(':')[1]),
        })
        return false
      }
      switch (e.key) {
        case 'relic:131:set4:0':
        case 'relic:131:set4:1':
          m.navigator = true
          return false
        case 'relic:132:set4:1':
          m.smith = true
          return false
        case 'relic:327:set2:1':
          return companion(m.charId) && ctx.members.some((other) => other !== m && companion(other.charId))
        case 'relic:111:set4:1':
          m.thief = true
          return false
        case 'relic:124:set4:0':
          e.value = m.panel.spd < 95 ? 0.32 : m.panel.spd < 110 ? 0.2 : 0
          break
        case 'lc:23017:1':
        case 'lc:23025:1':
        case 'lc:21000:1':
        case 'lc:23008:1':
        case 'lc:23011:2':
        case 'lc:23005:2':
        case 'lc:23030:1':
          return false
        case 'lc:23004:1':
        case 'lc:23004:2':
          m.worldCone = true
          break
        case 'relic:312:set2:1':
          e.target = ctx.members.filter((a) => a !== m && a.element === m.element).map((a) => a.idx)
          if (m.ch.memory)
            m.spriteAura = {
              key: e.key,
              stat: e.stat,
              value: e.value,
              stacks: 1,
              src: index,
              remaining: null,
            }
          break
        case 'relic:314:set2:1':
          return ctx.members.some((a) => a !== m && a.ch.path === m.ch.path)
        case 'relic:317:set2:1':
          e.target = [0]
          return index !== 0
        case 'relic:316:set2:1':
          m.kalpagni = { ...e, duration: 1 }
          return false
        case 'lc:23019:3':
          e.fixedEnergy = true
          break
      }
      return true
    })
  }
}

export function liveGear(st, ctx, index, base, baseStats, enemy, position = 0, memo = false) {
  let bag
  let own = memo ? undefined : base
  for (const e of ctx.scaling) {
    if (!e.team && e.index !== index) continue
    if (memo && !spriteGear(e)) continue
    // Read a non-recursive snapshot for each aura owner. Talia is applied
    // before Iron Cavalry in a second pass below.
    if (e.afterStats) continue
    const s = e.index === index ? (own ??= baseStats(st, ctx, index)) : baseStats(st, ctx, e.index)
    const bonus = e.value * Number(e.factor(s, ctx, enemy, index, st, e.index, position))
    if (bonus) {
      bag ??= { ...base.bag }
      if (e.key === 'relic:306:set2:1') bag.salsotto = bonus
      bag[e.stat] = (bag[e.stat] || 0) + bonus
    }
  }
  for (const e of ctx.scaling) {
    if (e.index !== index || !e.afterStats) continue
    if (memo && !spriteGear(e)) continue
    const s = bag ? baseStats(st, ctx, index, bag) : base
    const bonus = e.value * Number(e.factor(s, ctx, enemy, index, st, e.index, position))
    if (bonus) {
      bag ??= { ...base.bag }
      if (e.key === 'relic:306:set2:1') bag.salsotto = bonus
      bag[e.stat] = (bag[e.stat] || 0) + bonus
    }
  }
  return bag
}

// Light cone rank parameters from StarRailRes / light_cone_ranks.
export function incomingGear(api) {
  champion(api)
  const lc = api.member.member.lightcone
  if (!lc) return
  const p = api.ctx.data.lightcones[lc.id].params[lc.superimposition - 1]
  if (lc.id === '23005') api.addBuff({ key: 'victory:hit', stat: 'defPct', value: p[2], duration: 1 })
  if (lc.id === '23002' && api.member.ch.path === api.ctx.data.lightcones[lc.id].path)
    activateIrreplaceable(api, p)
}
// Incoming hits must still grant the bonus before the party's counters.
// A defeat in that counter shares the same once-per-wearer-turn trigger.
export function activateIrreplaceable(api, p) {
  if (api.custom.irreplaceable === api.unit.turns) return
  api.custom.irreplaceable = api.unit.turns
  restore(api, character(api), p[1] * api.stats().atk)
  api.addBuff({ key: 'irreplaceable:hit', stat: 'dmgBonus', value: p[2], duration: 1 })
}
export function ultimateGear(api) {
  const lc = api.member.member.lightcone
  const p = api.ctx.data.lightcones[lc.id].params[lc.superimposition - 1]
  api.addBuff({ key: 'dance:fire', stat: 'dmgBonus_fua', value: p[2], duration: p[1], maxStacks: p[1] })
}
export function gearAfterCast(api, skill, attack) {
  const slot = skill.slot
  if (api.member.navigator && slot === 'ult') navigatorCharge(api, -1)
  if (api.member.smith && attack) api.unit.custom.smithReady = true
  if (slot === 'ult')
    for (const j of api.ctx.nightOwners) {
      const healer = api.forUnit(j)
      const cone = healer.member.member.lightcone
      const p = api.ctx.data.lightcones[cone.id].params[cone.superimposition - 1]
      const t = lowest(party(healer))
      restore(healer, t, p[1] * t.max)
    }
  const lc = api.member.member.lightcone
  if (!lc) return
  const p = api.ctx.data.lightcones[lc.id].params[lc.superimposition - 1]
  const basic = slot === 'basic' || slot === 'enhancedBasic'
  if (lc.id === '21035' && basic) {
    const self = character(api)
    restore(api, self, self.max * p[1] + p[2])
  }
  if (lc.id === '21028' && (basic || slot === 'skill' || slot === 'enhancedSkill')) {
    for (const t of party(api)) restore(api, t, t.max * p[1])
  }
  if (lc.id === '23008' && attack) {
    const targets = skill.hits.some((h) => h.target === 'aoe')
      ? api.ctx.enemyCount
      : skill.hits.some((h) => h.target === 'adjacent')
        ? Math.min(api.ctx.enemyCount, 3)
        : 1
    api.gainEnergy(Math.min(p[3], targets) * p[2], api.index, { regen: true })
  }
}

// In-game glossary attached to Himeko • Nova's support ability, 151022.
// Both selectable March paths are the same companion.
const express = new Set(['1001', '1002', '1003', '1004', '1213', '1224', '1313', '1413', '1414', '1510'])
export function companion(id) {
  return String(id).startsWith('80') || express.has(String(id))
}
export function navigatorCharge(api, change) {
  const [value, max] = api.ctx.data.relicSets[131].set4.params
  const count = Math.max(0, Math.min(max, (api.unit.custom.navigator ?? 0) + change))
  api.unit.custom.navigator = count
  for (const slot of ['skill', 'ult']) {
    const key = 'navigator:' + slot
    if (!count) api.removeBuff(key)
    else api.addBuff({ key, stat: 'dmgBonus_' + slot, value: count * value })
  }
}
export function smithShred(api) {
  if (api.unit.custom.smithReady === false) return
  api.unit.custom.smithReady = false
  const [, duration, value] = api.ctx.data.relicSets[132].set4.params
  api.addBuff({ key: 'smith:flame', stat: 'dmgBonus', duration, value }, 'team')
}
