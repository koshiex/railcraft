// https://www.prydwen.gg/star-rail/characters/himeko-nova
// Per-hit Toughness and Assist Energy use the raw sub-skills 151008/9/14/22.
// All allies share one Assist pool. The cast, its damage and its 18 Energy
// belong to Nova, while the ally calling her receives 4 Energy and may act again.
import { companion } from '../equipment.js'
import { cone } from './_memory.js'
import { dropEffects, paramsOf, skillById, skillBySlot } from './_util.js'

const semaphore = 'nova:semaphore'
const sail = 'nova:sail'
const verdict = new Set(['1002', '1213', '1414', '1313'])

function protocol(api, id) {
  const c = api.custom
  const name = id.startsWith('80') || verdict.has(id) ? 'verdict' : 'decimation'
  if (c.protocol === name) return
  c.protocol = name
  api.removeBuff('nova:verdict')
  api.removeBuff('nova:verdictUlt')
  api.removeBuff('nova:decimation', 'team')
  api.removeBuff('nova:decimationSkill', 'team')
  const p = api.member.ch[name]
  if (name === 'verdict') {
    api.addBuff({ key: 'nova:verdict', stat: 'dmgBonus', value: p[7] })
    api.addBuff({ key: 'nova:verdictUlt', stat: 'dmgBonus_ult', value: p[9] })
  } else {
    api.addBuff({ key: 'nova:decimation', stat: 'critDmg', value: p[7] }, 'team')
    api.addBuff({ key: 'nova:decimationSkill', stat: 'critDmg_skill', value: p[9] }, 'team')
  }
}

function starblazer(api, skill, dmgType) {
  const parts = []
  const hit = (target, mult, toughness, count = 1) => {
    const h = { target, mult, count: 1, element: 'Fire', dmgType, scaling: 'atk' }
    if (api.eidolon >= 2) h.finalMultiplier = 1.3
    if (api.shared.ultsAsFua && dmgType === 'ult') h.asFua = true
    // Random damage is fully accounted for. Toughness uses its expected
    // share on the focus target, so five enemies do not take five bounces.
    const bar = target === 'aoe' ? { aoe: toughness } : { random: toughness }
    for (let i = 0; i < count; i++) parts.push({ ...bar, hits: [h] })
  }
  const attack = () => ({ ...skill, hits: parts.map((p) => p.hits[0]), toughness: { parts } })
  return { hit, attack }
}

function pilot(api) {
  const s = api.skill
  if (s.slot !== 'ult') return
  const p = s.params
  const { beam, pulse, final } = api.member.ch.orbit
  const { hit, attack } = starblazer(api, s, 'ult')
  const e6 = api.eidolon >= 6
  let source = Math.min(e6 ? 6 : 3, api.custom.source + 3)
  // Open with A6's full Pulse. Recharge using exactly three beams before
  // each new Pulse. The last one is forced when the sixth beam is spent.
  for (let wave = 0; wave < 3; ++wave) {
    if (wave) {
      hit('aoe', p[0], beam.aoe, 3)
      source = p[1] * 3 * (e6 ? 2 : 1)
    }
    hit('aoe', p[2], pulse.aoe)
    hit('random', p[4] + 0.3, pulse.main, source)
    if (e6 && source === 6) hit('aoe', 1.6, 0)
  }
  hit('random', p[6], final.main, p[5])
  api.custom.source = 0
  return attack()
}

function assist(api, actor, free = false) {
  const c = api.custom
  const self = api.index === actor
  if (!self) {
    const id = api.ctx.members[actor].charId
    if (companion(id)) protocol(api, id)
    c.uses--
    api.gainEnergy(api.skillOf('talent').params[2], actor, { regen: true })
    const turn = api.state.units[actor].turns
    if ((companion(id) || api.eidolon >= 2) && c.granted[actor] !== turn) {
      api.extraTurn(actor)
      c.granted[actor] = turn
    }
  }
  if (api.eidolon >= 6) c.source = Math.min(6, c.source + 1)
  const s = api.member.ch.assist
  const p = s.params
  const bounces = self ? p[4] + Number(api.eidolon >= 1) : p[1]
  const { hit, attack } = starblazer(api, s, 'skill')
  hit('aoe', self ? p[3] : p[0], s.toughness.aoe)
  hit('random', self ? p[5] : p[2], s.toughness.main, bounces)
  api.cast({ ...attack(), caller: actor, free }, { code: 'AS' })
}

function runAssist(caller) {
  assist(caller.forUnit(caller.ctx.novaIndex), caller.index)
}

function assistOptions(api) {
  const c = api.custom
  const use = { code: 'AS', run: runAssist }
  if (api.actor !== api.index) {
    if (!c.uses || api.mode === 'basicOnly') return
    const id = api.ctx.members[api.actor].charId
    // Forced attacks have no ordinary action to exchange for an Assist.
    if (api.defaults.length === 1 && api.defaults[0].code === 'A+') return
    const extra =
      (companion(id) || api.eidolon >= 2) && c.granted[api.actor] !== api.state.units[api.actor].turns
    if (api.mode === 'skillFirst') return extra ? [use] : api.defaults
    return extra ? [use, ...api.defaults] : [...api.defaults, use]
  }
  const basic = { code: 'A', slot: 'basic' }
  if (api.mode === 'basicOnly') return [basic]
  const options = []
  if (!api.getBuff(semaphore) && api.sp() >= api.skillOf('skill').spCost)
    options.push({ code: 'E', slot: 'skill' })
  if (c.uses) options.push(use)
  options.push(basic)
  return api.mode === 'skillFirst' ? [options[0]] : options
}

function targets(api) {
  const hits = api.skill.hits
  if (hits.some((h) => h.target === 'aoe')) return api.ctx.enemyCount
  if (hits.some((h) => h.target === 'adjacent')) return Math.min(3, api.ctx.enemyCount)
  // The simulator uses a single focus for attacks without explicit AoE.
  return 1
}

function checkProtocol(api) {
  const c = api.custom
  if (!c.protocol || !c.free || api.skill.free) return
  const p = api.member.ch[c.protocol]
  const isVerdict = c.protocol === 'verdict'
  if (isVerdict) {
    if (api.actor === api.index || api.skill.slot !== 'ult') return
    c.verdict++
  } else {
    if (!api.isAttack) return
    c.decimation += targets(api)
  }
  const cost = p[8] - (api.eidolon >= 1 ? (isVerdict ? 1 : 3) : 0)
  if (c[c.protocol] < cost) return
  c[c.protocol] = 0
  c.free--
  assist(api, api.index, true)
}

function onAction(api) {
  const s = api.skill
  const c = api.custom
  const p = cone(api, '23060')
  if (api.phase === 'before') {
    if (s.caller != null && p) {
      api.gainEnergy(p[1], api.index, { regen: true })
      api.addBuff({ key: sail, stat: 'dmgBonus_skill', value: p[3], duration: 2, maxStacks: p[2] })
    }
    if (s.slot === 'ult' && p) {
      const stacks = api.getBuff(sail)?.stacks || 0
      if (stacks >= p[4]) api.addBuff({ key: 'nova:sailUlt', stat: 'dmgBonus_ult', value: p[5] * stacks })
    }
    return
  }
  if (s.slot === 'ult') {
    c.free = c.maxFree
    api.removeBuff('nova:sailUlt')
  }
  if (s.slot === 'skill' && s.caller == null) {
    c.uses = c.maxUses
    api.addBuff(
      { key: semaphore, stat: 'dmgBonus', value: s.params[0], duration: s.params[1], tickOnCaster: true },
      'team',
    )
  }
}

function opening(api) {
  if (api.index === api.ctx.openingActor) api.cast('skill', { code: 'T', noSP: true })
}

export const override = {
  name: 'Himeko • Nova',
  patchKit(kit, member) {
    dropEffects(kit, () => true)
    const { id, name, toughness, energyGain } = skillById(kit, '151022')
    // Cast type is Skill, but the three Assist abilities level with
    // Talent (AvatarSkillTreeConfig 1510004). Semaphore levels with Skill.
    kit.assist = {
      id,
      name,
      params: paramsOf(kit, member, id, 'talent'),
      slot: 'skill',
      spCost: 0,
      spGain: 0,
      energyGain,
      toughness,
    }
    kit.verdict = paramsOf(kit, member, '151025', 'talent')
    kit.decimation = paramsOf(kit, member, '151026', 'talent')
    kit.orbit = {
      beam: skillById(kit, '151008').toughness,
      pulse: skillById(kit, '151009').toughness,
      final: skillById(kit, '151014').toughness,
    }
    // The heuristic used to select a primary damage dealer sees the actual
    // aggregate, not six repetitions of the full Ultimate panel amount.
    const q = skillBySlot(kit, 'ult')
    const p = paramsOf(kit, member, q.id)
    q.hits = [
      { param: 9, target: 'aoe' },
      { multiplier: p[8] - p[9] + 9 * 0.3, target: 'random' },
    ]
    return kit
  },
  hooks: {
    resolveCast: pilot,
    assistOptions,
    onAction,
    onActionResolved: checkProtocol,
    onBattleStart(api) {
      const [crit, pen] = api.skillOf('talent').params
      const maxUses = api.eidolon >= 2 ? 2 : 1
      const maxFree = api.member.ch.assist.params[7] + Number(api.eidolon >= 1)
      Object.assign(api.custom, {
        maxUses,
        maxFree,
        free: maxFree,
        uses: maxUses,
        granted: {},
        source: 0,
        verdict: 0,
        decimation: 0,
      })
      api.addBuff({ key: 'nova:ignore', stat: 'ignoreWeakness', value: 1 })
      api.addBuff({ key: 'nova:crit', stat: 'critDmg', value: crit })
      api.addBuff({ key: 'nova:pen', stat: 'resPen', value: pen }, api.eidolon >= 4 ? 'team' : 'self')
      if (api.eidolon >= 4) api.addBuff({ key: 'nova:e4', stat: 'resPen', value: 0.1 })
      if (api.eidolon >= 6) {
        api.addBuff({ key: 'nova:e6', stat: 'resPen_Fire', value: 0.2 })
        api.addBuff({ key: 'nova:e6skill', stat: 'dmgBonus_skill', value: 0.75 })
      }
    },
    onWaveReady: opening,
    onBattleReady: opening,
    onTurnStart(api) {
      const c = api.custom
      if (api.getBuff(semaphore)) c.uses = c.maxUses
      if (c.uses === c.maxUses) api.gainEnergy(5, api.index, { regen: true })
    },
  },
}
