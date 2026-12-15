import { store, ownAttack, actionType, debuffNote } from './common.js'
import { affectedPositions, attackPositions } from '../targets.js'
import { countDebuffs, perEnemy, recipientDebuffs } from '../equipment.js'
import { uniform } from '../random.js'
import { springs } from '../overrides/1218_jiaoqiu.js'
import { applyToTargets, eachImpact, liesDance, longRoad, tryStatus } from './statuses.js'

export const debuffRules = {}

// https://www.gamersky.com/handbook/202308/1629775_3.shtml
// Ensnared rolls once per hit, stopping on success. The first roll
// happens early enough to affect traces like Pela's Bash on that attack.
const firstRoll = Symbol('Resolution opening check')
debuffRules[21015] = {
  events: (p) => {
    const key = 'lc:21015:0'
    function proc(api, position) {
      if (api.enemy(position).debuffs.some((b) => b.key === key)) return
      if (tryStatus(api, 'Жемчужины · снижение защиты', p[0], position))
        api.addDebuff({ key, stat: 'defShred', value: p[1], duration: p[2] }, position)
    }
    return {
      onAnyActionStart(api) {
        if (!ownAttack(api)) return
        // A successful initial roll already counts for Pela's Bash.
        const first = api.skill.hits.find(
          (h) => !h.trigger && !h.additional && !['dot', 'break', 'additional'].includes(h.dmgType),
        )
        if (!first) return
        const positions =
          first.positions ?? affectedPositions(api.ctx.enemyCount, first.target, first.position)
        for (const position of positions) proc(api, position)
        api.entry[firstRoll] = new Set(positions)
      },
      onBeforeHit(api) {
        const h = api.hit
        if (h.additional || ['dot', 'break', 'additional'].includes(h.dmgType)) return
        const positions = h.positions ?? affectedPositions(api.ctx.enemyCount, h.target, h.position)
        for (const position of positions) {
          if (api.entry?.[firstRoll]?.delete(position)) continue
          proc(api, position)
        }
      },
      onAction(api) {
        if (api.phase === 'after') delete api.entry[firstRoll]
      },
    }
  },
  note: 'В сериях каждое попадание проверяется до первого успеха. Повторное наложение возможно после окончания эффекта.',
}

// https://www.prydwen.gg/star-rail/light-cones/incessant-rain/
debuffRules[23007] = {
  skip: [2],
  events: (p) => ({
    onAction(api) {
      if (api.phase !== 'after' || !api.isAttack || !actionType(api.skill.slot)) return
      const key = 'lc:23007:2'
      const eligible = attackPositions(api).filter((j) => !api.enemy(j).debuffs.some((b) => b.key === key))
      if (!eligible.length) return
      const j =
        !api.state.rng || eligible.length === 1
          ? eligible[0]
          : eligible[Math.floor(uniform(api.state, 'rain:target') * eligible.length)]
      if (!tryStatus(api, 'Эфирный код', p[1], j)) return
      api.addDebuff({ key, stat: 'vuln', value: p[2], duration: 1 }, j)
    },
  }),
  note: 'В серии «Эфирный код» выбирает случайную задетую цель без кода. В основном расчёте выбирается первая подходящая цель.',
}

// Both engine dots and source-specific effects identify the recipient.
const slow = perEnemy(
  (s, ctx, enemy, i, st, owner, p) => enemy.slow > 0 || recipientDebuffs(st, p).some((b) => b.slow > 0),
)
const dot = (...elements) =>
  perEnemy((s, ctx, enemy, i, st, source, p = 0) => {
    if (st.custom[1307]?.arcana?.[p] > 0) return true
    return st.enemy.dots.some((d) => {
      if ((d.position ?? d.hit?.position ?? 0) !== p) return false
      const owner = ctx.members[d.owner]
      const hit = d.hit ?? owner?.skills[d.skillSlot]?.hits[d.hitIdx]
      return elements.includes(hit?.element ?? owner?.element)
    })
  })
debuffRules[20011] = { live: (p) => [['dmgBonus', p[0], slow]] }
debuffRules[21044] = {
  skip: [1],
  live: (p) => [
    [
      'critDmg',
      p[1],
      perEnemy(
        (s, ctx, enemy, i, st, owner, pos) =>
          slow(s, ctx, enemy, i, st, owner, pos) || enemy.defShred > 0 || ctx.enemyCfg.extraDefShred > 0,
      ),
    ],
  ],
}
debuffRules[21001] = {
  live: (p) => [
    ['dmgBonus', p[0], perEnemy((s, ctx, enemy, i, st, owner, pos) => Math.min(p[1], countDebuffs(st, pos)))],
  ],
}
debuffRules[21022] = { skip: [1], live: (p) => [['dmgBonus', p[1], dot('Thunder', 'Wind')]] }
debuffRules[21026] = { skip: [1], live: (p) => [['dmgBonus', p[1], dot('Fire', 'Physical')]] }

// OnAddModifierSuc checks each successfully applied status on an
// enemy, not the attacker's action. The source can be Fugue's prayer.
debuffRules[21041] = {
  live: (p) => [['atkPct', p[4], (s) => s.effectHitRate + 1e-9 >= p[3], true]],
  events: (p) => ({
    onInflict(api) {
      api.addBuff({ key: 'lc:trick', stat: 'dmgBonus', value: p[0], maxStacks: p[1], duration: p[2] })
    },
  }),
  note: 'Слой за каждое успешное наложение ослабления на цель. В сериях учитываются шанс попадания и сопротивление, в расчёте без серии ослабления обычно успешны.',
}
debuffRules[21061] = {
  skip: [1],
  events: (p) => ({
    onAction(api) {
      if (api.phase !== 'after' || !api.isAttack) return
      applyToTargets(api, attackPositions(api), 'Купальня · уязвимость', p[1], {
        key: 'lc:thermae',
        stat: 'vuln',
        value: p[2],
        duration: p[3],
      })
    },
  }),
  note: debuffNote,
}

// Nihility and Break signatures on alternate wearers.
// https://www.hoyolab.com/article/20796083
debuffRules[23006] = {
  skip: [1],
  events: (p) => {
    function erode(api, position, count) {
      const dots = api.enemy().dots
      const key = 'kafka:erode:' + position
      if (dots.some((d) => d.key === key)) return
      for (let n = 0; n < count; n++) {
        if (!tryStatus(api, 'Эрозия', 1, position)) continue
        const hit = {
          dmgType: 'dot',
          element: 'Thunder',
          target: 'single',
          scaling: 'atk',
          mult: p[0],
          position,
          dotKey: key,
        }
        dots.push({ key, owner: api.index, hit, position, name: 'Эрозия', remaining: p[4] })
        return
      }
    }
    return {
      onHit(api) {
        if (api.state.rng) eachImpact(api, (position, count) => erode(api, position, count))
      },
      onAction(api) {
        if (api.phase !== 'after' || !api.isAttack) return
        api.addBuff({ key: 'lc:patience', stat: 'spdPct', value: p[2], maxStacks: p[3] })
        if (!api.state.rng) for (const i of attackPositions(api)) erode(api, i, 1)
      },
    }
  },
  note: debuffNote,
}

// EquipmemtAbility 23022, OnBeforeHitAll. Each flag belongs to the
// wearer, but its first activation checks the victim of this exact hit.
// Previews can project the hit. Only damage commits flags on a branch.
const ailments = ['Wind', 'Fire', 'Thunder', 'Physical'].map((el) => [el, dot(el)])
const prophetCount = perEnemy((s, ctx, enemy, i, st, owner, pos) => {
  const seen = st.custom[ctx.members[i].charId]?.cone?.prophets ?? []
  if (seen.length === 4) return 4
  return ailments.filter(([el, has]) => seen.includes(el) || has(s, ctx, enemy, i, st, owner, pos)).length
})
debuffRules[23022] = {
  skip: [1, 2],
  live: (p) => [
    ['atkPct', p[1], prophetCount],
    ['defIgnore_dot', p[2], prophetCount],
  ],
  events: () => ({
    onDamage(api) {
      if (api.actor !== api.index) return
      const seen = (store(api).prophets ??= [])
      if (seen.length === 4) return
      const { impact } = api
      const targets = impact?.positions ?? [impact?.position ?? api.hit?.position ?? 0]
      for (const [j, position] of targets.entries()) {
        if (impact?.portions && !(impact.portions[j] > 0)) continue
        for (const [el, has] of ailments) {
          if (!seen.includes(el) && has(null, api.ctx, null, api.index, api.state, api.index, position))
            seen.push(el)
        }
      }
    },
  }),
  note: 'Учитываются четыре разных типа периодического урона на каждой задетой цели. Первый удар уже получает бонус. Одновременные попадания одной группы рассчитаны до объединения усилений.',
}

debuffRules[23024] = {
  skip: [1, 2],
  live: (p) => [
    ['dmgBonus', p[1], (s, ctx, enemy) => enemy.mirageFizzle > 0],
    ['dmgBonus_ult', p[2], (s, ctx, enemy) => enemy.mirageFizzle > 0],
  ],
  events: () => ({
    onAnyActionStart(api) {
      if (ownAttack(api)) api.addDebuff({ key: 'ach:mirage', stat: 'mirageFizzle', value: 1, duration: 1 })
    },
  }),
}
debuffRules[23027] = {
  skip: [2],
  events: (p) => {
    function sailing(api) {
      if (api.stats().breakEffect + 1e-9 >= p[1])
        api.addBuff({ key: 'lc:sailing', stat: 'spdPct', value: p[3] })
      else if (api.getBuff('lc:sailing')) api.removeBuff('lc:sailing')
    }
    return { onBattleReady: sailing, onAnyAction: sailing, onAnyTurnEnd: sailing }
  },
}
debuffRules[23029] = {
  skip: [1],
  events: (p) => ({
    onAction(api) {
      if (api.phase !== 'after' || !api.isAttack || !actionType(api.skill.slot)) return
      for (const i of attackPositions(api)) springs(api, p, i)
    },
  }),
  note: debuffNote,
}
debuffRules[23032] = {
  skip: [1],
  events: (p) => ({
    onAnyAction(api) {
      if (!ownAttack(api) || api.skill.slot !== 'ult') return
      const value = p[1] + (api.stats().breakEffect + 1e-9 >= p[2] ? p[3] : 0)
      api.addDebuff({ key: 'lc:woefree', stat: 'vuln', value, duration: p[4] })
    },
  }),
}
debuffRules[23035] = {
  skip: [1],
  events: (p) => ({
    onBreak(api) {
      longRoad(api, p)
    },
  }),
  note: debuffNote,
}
debuffRules[23043] = {
  skip: [1, 2],
  events: (p) => ({
    onAction(api) {
      if (api.phase === 'after' && api.isAttack) liesDance(api, p)
    },
  }),
  note: debuffNote,
}
// Equip35, MEquip_23047_Main and Sub2. The owner can be another
// Nihility character. Count only statuses they applied to this victim,
// including Enthrallment itself. Multiple copies replace one another.
debuffRules[23047] = {
  skip: [1, 2],
  events: (p) => {
    function active(api, pos) {
      return api.enemy(pos).debuffs.find((b) => b.key === 'hys:cone')
    }
    function refresh(api, pos) {
      const mark = active(api, pos)
      if (mark?.src === api.index) mark.value = p[3] * Math.min(p[4], countDebuffs(api.state, pos, api.index))
    }
    return {
      onInflict(api, { position, key }) {
        if (key === 'hys:cone') return
        if (tryStatus(api, 'Очарование', p[1], position)) {
          api.addDebuff(
            { key: 'hys:cone', stat: 'vuln_dot', value: 0, duration: p[2], label: 'Очарование' },
            position,
          )
          Object.assign(active(api, position), { src: api.index, perStatus: p[3], limit: p[4] })
        }
        refresh(api, position)
      },
      onTargetTurn(api) {
        for (const pos of api.positions) refresh(api, pos)
      },
      onAnyActionStart(api) {
        for (let pos = 0; pos < api.ctx.enemyCount; pos++) refresh(api, pos)
      },
      onAnyAction(api) {
        if (api.isAttack && attackPositions(api).some((pos) => active(api, pos)?.src === api.index))
          api.addBuff({ key: 'hys:speed', stat: 'spdPct', value: p[5], duration: p[6] }, api.actor)
      },
    }
  },
  note: 'Получатель Очарования и число ослаблений владельца определяются по каждой цели. Бонус скорости назначается атакующему после атаки. Время срабатывания внутри первой атаки приближённое.',
}
debuffRules[23050] = {
  skip: [1, 2],
  events: (p) => ({
    onBattleReady(api) {
      const allies = api.ctx.members.filter((m) => m.idx !== api.index)
      const first = allies.find((m) => m.idx === api.ctx.openingActor)
      const ally =
        first ?? allies.sort((a, b) => api.stats(b.idx).breakEffect - api.stats(a.idx).breakEffect)[0]
      api.addBuff(
        { key: 'dahlia:cone', stat: 'dmgBonus_break', value: p[1] },
        ally ? [api.index, ally.idx] : [api.index],
      )
    },
    onWeakness(api, e) {
      if (e.source !== api.index || store(api).used) return
      store(api).used = true
      api.gainSP(1)
    },
    onAction(api) {
      if (api.phase === 'before' && api.skill.slot === 'ult') store(api).used = false
    },
  }),
}
debuffRules[23059] = {
  skip: [1, 2],
  live: (p) => [
    [
      'critDmg',
      p[4],
      (s, ctx, enemy, i, st) => st.enemy.debuffs.some((b) => b.key === 'lc:purgatory' && b.src === i),
    ],
  ],
  events: (p) => ({
    onTurnStart(api) {
      if (api.unit.turns === (api.unit.waveTurn ?? 1)) api.gainEnergy(p[1])
    },
    onAnyAction(api) {
      if (ownAttack(api) && actionType(api.skill.slot) === 'skill')
        api.addDebuff({ key: 'lc:purgatory', stat: 'critDmg', value: p[3], duration: p[2] })
    },
  }),
}
