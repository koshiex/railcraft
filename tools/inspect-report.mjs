import { spirits } from '../shared/spirits.js'
import assert from 'node:assert/strict'
import { reportFoes, legionCopy } from '../shared/legion.js'
import { cycleEnd, spentCycles, firstLethal } from '../shared/objective.js'

export function inspectReport(r, profile) {
  if (r.model) {
    assert.deepEqual(r.firstLethal, firstLethal(r.byMember))
    if (r.stoppedAt != null) {
      assert.equal(r.stoppedAt, r.firstLethal?.av)
      assert.ok(r.timeline.every((e) => e.av <= r.stoppedAt + 0.0051))
    }
  }
  if (profile) {
    const { enemy } = profile
    const foes = reportFoes(profile)
    assert.equal(r.byTarget.length, foes.length)
    if (enemy.nextWave) {
      const waves = r.timeline.filter((t) => t.action === 'wave')
      assert.equal(waves.length, r.transition ? 1 : 0)
      const index = spentCycles(r.reachedAt, r.transition)
      const atEdge = index != null && Math.abs(cycleEnd(index, r.transition) - r.reachedAt) < 1e-9
      const volley =
        atEdge &&
        r.timeline.some(
          (e) => e.wave === 2 && e.action === 'turbulence' && Math.abs(e.av - r.reachedAt) < 0.0051,
        )
      assert.equal(r.spentCycles, volley ? index + 1 : index)
      assert.equal(r.totalAV, cycleEnd(profile.battle.cycles - 1, r.transition))
      for (const e of r.timeline) {
        const first = e.wave === 1
        assert.ok(first || e.wave === 2, 'wave number')
        assert.ok((foes[e.focus]?.escortOf ?? e.focus) < enemy.count === first, 'active focus')
        for (const [i, amount] of e.targetDamage.entries())
          if ((foes[i].escortOf ?? i) < enemy.count !== first)
            assert.equal(amount, 0, 'damage to an inactive wave')
      }
    }
    for (const [p, t] of r.byTarget.entries()) {
      const foe = t.copy ? legionCopy(foes[p].copyOf, t.copy.phase) : foes[p]
      assert.equal(!!t.copy, foes[p].copyOf != null)
      assert.equal(t.minion?.kind, foe.minion)
      if (t.minion) {
        const history = r.timeline.flatMap((e) => e.arrivals?.filter((t) => t.position === p) ?? [])
        assert.equal(history.length * foe.maxHp, t.minion.spawnHP)
        assert.equal(history.length === 0, !!t.waiting)
        assert.ok(
          history.every(
            (e) => e.hp === foe.maxHp && e.name === foe.name && e.bar <= foe.toughness && e.paid <= foe.maxHp,
          ),
        )
        assert.ok(t.minion.dismissedHP <= t.minion.spawnHP)
        if (t.minion.dismissed || t.waiting) assert.equal(t.hpLeft, 0)
        if (r.reachedAt != null) assert.equal(t.hpLeft, 0)
      }
      if (t.copy) {
        const entries = r.timeline.flatMap((e) => e.summon?.filter((t) => t.position === p) ?? [])
        assert.equal(
          entries.reduce((n, t) => n + t.hp, 0),
          t.copy.spawnHP,
        )
        assert.equal(t.copy.owner, profile.team[foes[p].copyOf].charId)
        if (entries.length) {
          assert.ok(entries.every((x) => x.owner === t.copy.owner))
          assert.equal(entries.at(-1).hp, foe.maxHp)
        }
        if (t.copy.dismissed || !entries.length) assert.equal(t.hpLeft, 0)
      }
      const mode = (foe.escortOf ?? p) < enemy.count || !enemy.nextWave ? enemy.mode : enemy.nextWave.mode
      if (t.name) assert.equal(t.name, foe.name)
      if (enemy.defeatAll && foe.nextPhase) {
        const changes = r.timeline.filter((x) => x.action === 'phase' && x.position === p)
        assert.equal(t.phase, 1 + changes.length)
        assert.ok(changes.length <= 1)
        if (t.defeats) assert.equal(t.phase, 2)
        if (changes.length) assert.equal(changes[0].phase.kind, foe.nextPhase)
      }
      const infections = r.timeline.filter((e) => e.action === 'invasion' && e.position === p)
      assert.equal(infections.length, t.invasion ? 1 : 0)
      if (t.invasion) {
        assert.ok(enemy.defeatAll && foe.gluttony)
        if (foe.nextPhase) assert.equal(t.phase, 2)
        assert.equal(infections[0].invasion.hp, t.invasion.hp)
        assert.ok(Math.abs(foe.maxHp * (foe.nextPhase ? 0.72 : 0.4) - t.invasion.hp) < 1e-6)
        // Absorbing a charged vessel can return paid HP on the new
        // bar. Only healing *after* the replacement increases its budget.
        const after = r.timeline.slice(r.timeline.indexOf(infections[0]) + 1)
        const restored = after.reduce((n, e) => n + (e.position === p ? (e.vessels?.healed ?? 0) : 0), 0)
        assert.ok(
          t.invasion.suppressed >= 0 && t.invasion.suppressed <= (t.invasion.hp + restored) / 2 + 0.051,
        )
      } else if (enemy.defeatAll && foe.gluttony) assert.equal(t.defeats, 0)
      if (t.sharedWith != null) {
        assert.equal(t.sharedWith, foe.sharedWith)
        assert.equal(t.hpLeft, r.byTarget[t.sharedWith].hpLeft)
        assert.equal(t.defeats, 0)
      } else if (foe.maxHp) {
        const linked = r.byTarget.filter((x) => x.sharedWith === p)
        const add = t.copy ?? t.minion
        const left = Math.max(
          0,
          (add
            ? add.spawnHP - add.dismissedHP
            : foe.maxHp * (enemy.defeatAll ? (t.phase ?? 1) : 1 + (t.defeats ?? 0))) +
            (t.invasion?.hp ?? 0) +
            (t.healed ?? 0) -
            (t.effective ?? t.damage) -
            linked.reduce((n, x) => n + x.effective, 0) -
            (t.debt?.entryLoss ?? 0) -
            (t.selfLoss ?? 0),
        )
        if (t.debt) {
          assert.ok(t.debt.occupied >= 0 && t.debt.occupied <= foe.maxHp + 0.051)
          assert.ok(t.hpLeft + t.debt.occupied <= foe.maxHp + 0.11)
        }
        assert.ok(
          Math.abs(t.hpLeft - left) <
            0.11 +
              linked.length * 0.05 +
              (t.healed ? 0.05 : 0) +
              (add?.dismissedHP ? 0.05 : 0) +
              (t.debt?.entryLoss ? 0.05 : 0) +
              (t.selfLoss ? 0.05 : 0),
          'remaining HP at position ' + p,
        )
      } else assert.equal(t.hpLeft, undefined)
      const bar = mode === 'broken' ? 0 : foe.toughness * (foe.bars ?? 1)
      for (const a of r.timeline)
        assert.ok((a.targetBars?.[p] ?? a.toughness) <= bar + 0.0051, 'gauge of target ' + p)
    }
  }
  let maxDrift = 0
  const serialized = JSON.stringify(r, (key, x) => {
    if (typeof x === 'number') assert.ok(Number.isFinite(x), 'non-finite ' + key)
    return x
  })
  assert.ok(!/[\u4e00-\u9fff]/.test(serialized), 'unlocalized report')
  assert.equal(r.panels.length, r.byMember.length)
  for (const member of r.byMember) {
    if (profile)
      for (const key of ['initialHpRatio', 'openingHpRatio']) {
        assert.ok(
          profile.battle.startHpPct ? member[key] > 0 && member[key] <= 1 : member[key] == null,
          key + ' ' + member.charId,
        )
      }
    let recorded = 0
    let returned = 0
    for (const event of r.timeline)
      for (const h of event.heals ?? []) {
        if (h.source !== member.charId) continue
        assert.ok(
          r.byMember.some((t) => t.charId === h.target),
          'healing beneficiary',
        )
        assert.ok(h.before >= 0 && h.after >= h.before && h.after <= h.max + 1e-7, 'healing HP range')
        assert.ok(h.restored >= 0 && h.restored <= h.healing + 1e-7, 'actual HP cannot exceed healing')
        assert.ok(Math.abs(h.after - h.before - h.restored) < 1e-6, 'healing accounts for HP change')
        recorded += h.healing
        returned += h.restored
      }
    assert.ok(
      recorded <= member.healing + 0.051 && returned <= member.restored + 0.051,
      'healing counted twice or not credited',
    )
    const limit = member.hpLimit ?? 1
    assert.ok(
      member.hpRatio >= 0 && member.hpRatio <= limit + 1e-9 && limit >= 0.5 && limit <= 1,
      'recoverable HP ' + member.charId,
    )
    if (profile) {
      const source = r.byTarget.find((t) => t.copy?.owner === member.charId)
      const used = source?.hpLeft ?? 0
      const stolen = r.timeline
        .findLast((e) => e.devour?.some((d) => d.victim === member.charId))
        ?.devour.findLast((d) => d.victim === member.charId)
      const fixed = used
        ? 1 - (0.5 * used) / legionCopy(0, source.copy.phase).maxHp
        : 1 - (stolen?.left ?? 0) / 12
      const expected = Math.min(fixed, member.prana ? 0.7 : 1)
      assert.ok(Math.abs(limit - expected) < 1e-6, 'copy/devour HP link ' + member.charId)
    }
  }
  assert.ok(r.total >= 0)
  const deaths = r.timeline.filter((e) => e.defeat)
  if (r.reinforcements) {
    const { goal, defeats, effective, overkill } = r.reinforcements
    // The required HP budget excludes adds. A single Automaton Hound
    // can heal both kinds on the same action, including later summons.
    const healedAdd = new Map()
    let healing = 0
    function addHealing(position, hp) {
      const target = r.byTarget[position]
      assert.ok(target && hp > 0)
      if (target.minion && target.minion.kind !== 'joy')
        healedAdd.set(position, (healedAdd.get(position) ?? 0) + hp)
      else healing += hp
    }
    for (const entry of r.timeline) {
      if (entry.potentialHeal) addHealing(entry.position, entry.potentialHeal)
      const move = entry.enemyMove
      healing += (entry.rebirth?.healed ?? 0) + (entry.swarm?.healed ?? 0) + (entry.vessels?.healed ?? 0)
      if (!move?.healing) continue
      const items = move.restored ?? [{ position: entry.position, hp: move.healing }]
      assert.ok(Math.abs(move.healing - items.reduce((n, t) => n + t.hp, 0)) < 1e-6, 'healing allocation')
      for (const { position, hp } of items) addHealing(position, hp)
    }
    for (const t of r.byTarget.filter((t) => t.minion && t.minion.kind !== 'joy'))
      assert.ok(Math.abs((healedAdd.get(t.position) ?? 0) - (t.healed ?? 0)) < 0.051, 'summon healing')
    assert.ok(Math.abs(healing - (r.reinforcements.healed ?? 0)) < 0.051, 'healing receipts')
    const continuing = deaths.filter((e) => e.defeat.division?.last === false)
    assert.equal(continuing.length, r.reinforcements.continuations ?? 0)
    const required = deaths.filter(
      (e) => !e.defeat.copy && !e.defeat.minion && e.defeat.division?.last !== false,
    )
    assert.equal(required.length, defeats)
    assert.equal(
      deaths.length - required.length - continuing.length,
      (r.reinforcements.copyKills ?? 0) + (r.reinforcements.minionKills ?? 0),
    )
    const adds = r.byTarget.filter((t) => t.copy || (t.minion && t.minion.kind !== 'joy'))
    if (adds.length) {
      const d = r.reinforcements
      const indirect = (d.copyDamage ?? 0) + (d.minionDamage ?? 0)
      assert.ok(
        Math.abs(indirect - adds.reduce((a, t) => a + (t.sharedWith != null ? 0 : t.effective), 0)) <
          (adds.length + 1) * 0.051,
      )
      for (const t of adds)
        assert.equal(
          t.defeats,
          deaths.filter((e) => e.position === t.position && !!e.defeat.minion === !!t.minion).length,
        )
      assert.ok(
        Math.abs(
          d.removedHP - (d.effective - indirect + (d.entryLoss ?? 0) + (d.selfLoss ?? 0) - (d.healed ?? 0)),
        ) < (d.healed ? 0.31 : 0.26),
      )
    }
    assert.ok(Math.abs(effective + overkill - r.total) < 0.11)
    assert.ok(effective >= 0 && overkill >= 0)
    const last = required[goal - 1]
    assert.equal(r.reachedAt != null, !!last)
    if (last) {
      assert.ok(Math.abs(r.reachedAt - last.av) <= 0.0051)
      assert.equal(r.timeline.at(-1).av, last.av)
      assert.equal(r.timeline.at(-1).action, 'defeat')
    }
    for (const t of r.byTarget) {
      assert.ok(Math.abs(t.effective + t.overkill - t.damage) < 0.11)
      assert.ok(t.effective >= 0 && t.overkill >= 0)
      const perTarget = deaths.filter((e) => e.position === t.position)
      assert.equal(perTarget.length, t.defeats)
      for (const [n, e] of perTarget.entries()) {
        assert.equal(e.defeat.number, n + 1)
        assert.ok(e.defeat.energy >= 0 && e.defeat.overkill >= 0)
        if (e.defeat.code === 'turbulence') {
          assert.ok(r.turbulence && r.reinforcements.finite)
          assert.equal(e.charId, null)
          assert.equal(e.defeat.energy, 0)
        } else if (e.defeat.code === 'copy') {
          assert.ok(
            !t.copy && t.selfLoss > 0 && deaths.some((a) => a.av === e.av && a.defeat.copy?.amount > 0),
          )
          assert.equal(e.charId, null)
          assert.equal(e.defeat.energy, 0)
        } else if (['soda', 'reflection'].includes(e.defeat.code)) {
          assert.ok(
            t.selfLoss > 0 &&
              r.timeline.some(
                (a) =>
                  a.av === e.av &&
                  a.environment?.kind === e.defeat.code &&
                  a.environment?.position === e.position &&
                  a.environment?.paid > 0,
              ),
          )
          assert.equal(e.charId, null)
          assert.equal(e.defeat.energy, 0)
        } else if (['sting', 'fish', 'spear', 'brood', 'foam', 'hound'].includes(e.defeat.code)) {
          assert.ok(
            t.selfLoss > 0 &&
              deaths.some(
                (a) => a.av === e.av && a.defeat.burst?.some((x) => x.position === e.position && x.paid > 0),
              ),
          )
          assert.equal(e.charId, null)
          assert.equal(e.defeat.energy, 0)
        } else if (e.defeat.code === 'hype') {
          const event = r.timeline.find(
            (a) =>
              a.av === e.av &&
              a.hype?.kind === 'elation' &&
              a.hype.impacts.some((x) => x.position === e.position && x.paid > 0),
          )
          assert.ok(t.selfLoss > 0 && event, 'defeated by the Rebel')
          assert.equal(event.damage, 0)
          assert.equal(e.charId, null)
          assert.equal(e.defeat.energy, 0)
        } else if (e.defeat.code === 'oven') {
          assert.ok(
            t.selfLoss > 0 &&
              r.timeline.some(
                (a) =>
                  a.av === e.av &&
                  a.oven?.stage === 'explosion' &&
                  a.oven.loss?.some((x) => x.position === e.position && x.amount > 0),
              ),
          )
          assert.equal(e.charId, null)
          assert.equal(e.defeat.energy, 0)
        } else if (e.defeat.code === 'vessel') {
          assert.ok(
            t.selfLoss > 0 &&
              deaths.some(
                (a) =>
                  a.av === e.av &&
                  a.defeat.vesselLoss?.owner === e.position &&
                  a.defeat.vesselLoss.amount > 0,
              ),
          )
          assert.equal(e.charId, null)
          assert.equal(e.defeat.energy, 0)
        } else if (e.defeat.code === 'archer') {
          assert.ok(
            t.selfLoss > 0 &&
              deaths.some(
                (a) =>
                  a.av === e.av &&
                  a.defeat.archerLoss?.owner === e.position &&
                  a.defeat.archerLoss.amount > 0,
              ),
          )
          assert.equal(e.charId, null)
          assert.equal(e.defeat.energy, 0)
        } else if (e.defeat.code === 'armor') {
          assert.ok(
            t.selfLoss > 0 &&
              r.timeline.some(
                (h) => h.armorLoss?.some((x) => x.position === e.position && x.amount > 0) && h.av === e.av,
              ),
          )
          assert.equal(e.charId, null)
          assert.equal(e.defeat.energy, 0)
        } else assert.ok(r.byMember.some((m) => m.charId === e.charId))
      }
    }
    assert.equal(
      r.byTarget
        .filter((t) => !t.copy && (!t.minion || t.minion.kind === 'joy'))
        .reduce((n, t) => n + t.defeats, 0) - continuing.length,
      defeats,
    )
  } else assert.equal(deaths.length, 0)
  const sums = {
    type: Object.values(r.byType),
    member: [...r.byMember.map((m) => m.damage), ...(r.turbulence ? [r.turbulence.damage] : [])],
    target: r.byTarget.map((t) => t.damage),
    cycle: r.cycles,
    action: r.timeline.map((x) => x.damage),
  }
  for (const [name, values] of Object.entries(sums)) {
    const diff = Math.abs(values.reduce((a, b) => a + b, 0) - r.total)
    maxDrift = Math.max(maxDrift, diff)
    // Published type, target and member totals are rounded to tenths.
    const tolerance = 0.051 + values.length * (name === 'action' ? 0 : name === 'cycle' ? 0.005 : 0.05)
    assert.ok(diff < tolerance, name + ' drift ' + diff)
  }
  assert.equal(
    r.byTarget.reduce((n, t) => n + t.breaks, 0),
    r.breaks,
  )
  const minions = r.byTarget.filter((t) => t.minion)
  const live = new Set()
  const copies = new Map()
  const marked = new Set()
  const targets = r.byTarget.map(() => 0)
  const incomingTotals = new Map()
  const spriteOwners = new Map(
    r.byMember.map((m) => m.charId).flatMap((k) => (spirits[k] ? [[spirits[k].id, k]] : [])),
  )
  const energyTotals = new Map()
  const credits = new Map(r.byMember.map((m) => [m.charId, { damage: 0, count: 0 }]))
  const stage = { damage: 0, count: 0 }
  let previous = 0,
    collective = 0
  for (const event of r.timeline) {
    if (event.duel) {
      const { charId, limit, left, enemyStacks, stacks } = event.duel
      assert.ok(credits.has(charId))
      assert.ok(limit == null ? left == null : left >= 0 && left <= limit)
      assert.ok(enemyStacks >= 0 && enemyStacks <= 3 && stacks >= 0)
    }
    if (event.enemyMove?.filth != null) {
      const { filth, id, absorbed } = event.enemyMove
      assert.ok(Number.isInteger(filth) && filth >= 0 && filth <= 3)
      if (id === 403301007) assert.equal(absorbed, 0)
      if (id === 403301003) assert.ok(absorbed > 0)
      if (id === 403301005) assert.equal(filth, 3)
    }
    if (event.corrosion) {
      const { targets, before, after, restored, renewal, bonus } = event.corrosion
      if (renewal) assert.ok(bonus === 0.3 || bonus === 0.5)
      else assert.equal(bonus, undefined)
      assert.ok(targets >= 1 && targets <= 5 && restored >= 0 && before >= 0 && after >= 0)
    }
    for (const h of event.incoming ?? [])
      if (h.corrosion) {
        const { before, after, cost } = h.corrosion
        assert.ok(before >= 0 && before <= 1 && after >= 0 && after <= 1)
        if (cost) {
          assert.equal(event.enemyMove?.id, 403301005)
          assert.ok(cost <= h.maxHp * 0.2 + 1e-7)
        }
      }
    if (event.choirShield) {
      const { before, after, layers, added } = event.choirShield
      assert.ok(Math.abs(before - collective) < 1e-6 && layers > 0 && added > 0)
      assert.ok(Math.abs(before + added - after) < 1e-6)
      collective = after
    }
    assert.ok(event.av >= previous - 0.001 && event.av <= r.totalAV + 0.0051, 'event order at ' + event.av)
    assert.ok(event.sp >= 0 && event.sp <= r.maxSP, 'skill points ' + event.sp)
    assert.ok(event.damage >= 0 && event.toughness >= 0, 'negative target values')
    if (event.warArmor)
      for (const [i, value] of event.warArmor.entries()) {
        if (value == null) continue
        assert.ok(Number.isInteger(value) && value >= 0 && value <= event.maxArmor[i])
        assert.ok([3, 6, 7, 12].includes(event.maxArmor[i]))
      }
    if (event.glory != null) assert.ok([0, 1, 2].includes(event.glory))
    if (event.titanBonus != null) assert.equal(event.nikador, 6)
    if (event.phase?.kind === 'legion') {
      copies.clear()
      marked.clear()
    }
    if (event.summon) {
      assert.deepEqual(event.replaced ?? [], [...copies.keys()])
      copies.clear()
      marked.clear()
      for (const { position, owner } of event.summon) {
        assert.ok(!copies.has(position) && r.byTarget[position].copy.owner === owner)
        copies.set(position, owner)
        if (event.fear) marked.add(owner)
      }
    }
    if (event.defeat?.copy) {
      marked.delete(copies.get(event.position))
      assert.ok(copies.delete(event.position), 'defeat requires a living copy')
    }
    if (event.hearse) {
      assert.deepEqual(event.hearse.absorbed, [...copies.keys()])
      assert.equal(event.hearse.ratio, [0.3, 0.45, 0.6, 0.75, 1.2][copies.size])
      assert.ok(event.incoming.length > 0 && event.incoming.every((h) => h.damage.defense === 1))
      copies.clear()
    }
    for (const h of event.incoming ?? [])
      assert.equal(!!h.damage?.fear, marked.has(h.charId), 'Fear follows the living copy')
    if (event.hearse) marked.clear()
    if (event.titanEnergy) {
      assert.ok(event.shattered?.length)
      assert.equal(event.armorEnergy, undefined)
      const paid = new Set()
      for (const { charId, amount } of event.titanEnergy) {
        assert.ok(credits.has(charId) && !paid.has(charId) && amount >= 0)
        paid.add(charId)
      }
    }
    for (const h of event.heals ?? []) assert.ok(credits.has(h.source), 'healing credit')
    if (event.environment) {
      const { damage, paid, count, position } = event.environment
      assert.ok(damage >= paid && paid >= 0 && count > 0 && r.byTarget[position])
    }
    for (const t of event.defeat?.burst ?? [])
      assert.ok(t.paid >= 0 && t.paid <= t.damage + 0.051, 'environmental damage limit')
    if (minions.length) {
      for (const p of event.leaving ?? []) assert.ok(live.delete(p), 'departing from live position')
      for (const { position: p } of event.arrivals ?? []) {
        assert.ok(!live.has(p) && r.byTarget[p].minion, 'summon requires a free position')
        live.add(p)
      }
      assert.ok(live.size <= (r.byTarget[event.focus]?.minion?.kind === 'joy' ? 5 : 4))
      if (event.followerCost) {
        const c = event.followerCost
        assert.ok(live.has(event.position) && c.hpLeft >= 1 && c.paid >= 0)
        assert.equal(event.damage, 0)
      }
      if (
        event.defeat?.minion ||
        (event.defeat?.division && r.byTarget[event.position]?.minion?.kind === 'joy')
      )
        assert.ok(live.delete(event.position), 'dead minion not on field')
      for (const t of minions)
        if (!live.has(t.position)) {
          assert.equal(event.targetDamage[t.position], 0, 'damage outside summon interval')
          assert.equal(event.targetBars[t.position], 0, 'toughness outside summon interval')
        }
    }
    if (targets.length > 1) {
      assert.equal(event.targetBars.length, targets.length)
      assert.equal(event.targetBars[0], event.toughness)
      assert.equal(event.targetDamage.length, targets.length)
      const subtotal = targets.map(() => 0)
      for (const hit of event.hits) {
        if (hit.positions.length > 1) {
          assert.equal(hit.shares.length, hit.positions.length)
          assert.ok(Math.abs(hit.shares.reduce((a, b) => a + b, 0) - 1) < 1e-7)
        }
        for (const [i, p] of hit.positions.entries()) subtotal[p] += hit.damage * (hit.shares?.[i] ?? 1)
      }
      for (const [p, d] of event.targetDamage.entries()) {
        assert.ok(Math.abs(d - subtotal[p]) < 1e-5, 'damage share of each component')
        targets[p] += d
        assert.ok(d >= 0 && event.targetBars[p] >= 0, 'negative damage or bar')
      }
      assert.ok(
        Math.abs(event.targetDamage.reduce((n, v) => n + v, 0) - event.damage) < 1e-5,
        'event damage by target',
      )
    }
    assert.ok(event.energy == null || event.energy >= 0, 'negative energy')
    if (event.targeting) {
      assert.equal(event.incoming[0].charId, event.targeting.focus)
      const odds = event.targeting.odds
      assert.equal(new Set(odds.map((t) => t.charId)).size, odds.length)
      assert.ok([...credits.keys()].every((k) => odds.some((t) => t.charId === k)))
      assert.ok(
        odds.every(
          (t) => (credits.has(t.charId) || spriteOwners.has(t.charId)) && t.chance >= 0 && t.chance <= 1,
        ),
      )
      assert.ok(Math.abs(odds.reduce((n, t) => n + t.chance, 0) - 1) < 1e-10)
      assert.ok(odds.find((t) => t.charId === event.targeting.focus).chance > 0)
      assert.equal(new Set(event.incoming.map((h) => h.charId)).size, event.incoming.length)
      const path = event.targeting.path
      if (path) {
        if (!event.enemyMove) assert.equal(event.nikador, 14)
        assert.equal(path.length, event.enemyMove?.bounces ?? 10)
        assert.equal(path[0], event.targeting.focus)
        assert.deepEqual(
          [...new Set(path)],
          event.incoming.filter((x) => !x.indirect).map((x) => x.charId),
        )
        if (odds.length > 1 && event.targeting.reason !== 'territory' && !event.enemyMove?.repeat)
          assert.ok(path.every((id, i) => !i || id !== path[i - 1]))
      }
    }
    if (event.expired && !event.expired.rescue) {
      const victim = incomingTotals.get(event.expired.charId)
      assert.ok(victim, 'Cocoon requires a prior lethal hit')
      victim.firstLethal ??= event.av
    }
    let transferred = 0
    const packets =
      event.incoming ?? event.burn?.incoming ?? event.windShear?.incoming ?? event.affliction?.incoming ?? []
    const secondary = packets.flatMap((h) => (h.mark?.damage ? [h.mark, ...(h.mark.transfers ?? [])] : []))
    for (const receipt of secondary.length ? [...packets, ...secondary] : packets) {
      const { charId, damage: d } = receipt
      assert.equal(receipt.owner, spriteOwners.get(charId))
      const hero = receipt.owner ?? charId
      assert.ok(credits.has(hero))
      if (event.incoming && !receipt.indirect && !secondary.includes(receipt)) {
        const energy = receipt.regeneration
        assert.ok(energy && energy.base >= 0 && energy.credited >= 0 && energy.overflow >= 0)
        assert.ok(Math.abs(energy.generated - energy.credited - energy.overflow) < 1e-7)
        if (energy.special) assert.equal(energy.generated, 0)
        const sums = energyTotals.get(hero) ?? { attacks: 0, base: 0, generated: 0, credited: 0, overflow: 0 }
        sums.attacks++
        for (const key of ['base', 'generated', 'credited', 'overflow']) sums[key] += energy[key]
        if (receipt.mark?.shared) {
          const i = event.incoming.indexOf(receipt)
          const others = event.incoming.slice(i + 1).filter((h) => h.owner === hero)
          assert.ok(others.length)
          assert.ok(
            Math.abs(others.reduce((n, h) => n + h.regeneration.credited, 0) - receipt.mark.shared) < 1e-7,
            'shared energy before drain',
          )
        }
        if (receipt.mark?.drained) sums.drained = (sums.drained ?? 0) + receipt.mark.drained
        if (receipt.owner) sums.sprite = (sums.sprite ?? 0) + energy.credited
        energyTotals.set(hero, sums)
      } else assert.equal(receipt.regeneration, undefined)
      assert.ok(
        (receipt.hpAfter > 0 || (receipt.owner && receipt.hpAfter === 0)) && receipt.hpAfter <= 1,
        'HP range',
      )
      if (!d) continue
      const { raw, taken, defense, mitigation, absorbed = 0, blocked = 0 } = d
      assert.ok(
        [raw, taken, defense, mitigation, absorbed, blocked].every((n) => Number.isFinite(n) && n >= 0),
      )
      assert.ok(
        defense <= 1 && Math.abs(raw * defense * mitigation - absorbed - blocked - taken) < 1e-7,
        'incoming accounting',
      )
      if (d.collective) {
        const { before, after, absorbed: cost } = d.collective
        assert.ok(cost >= 0 && cost <= absorbed + 1e-7 && after >= 0)
        assert.ok(
          Math.abs(before - collective) < 1e-6 && Math.abs(before - cost - after) < 1e-6,
          'shared shield conservation',
        )
        collective = after
      }
      if (d.shieldBefore != null) assert.ok(Math.abs(d.shieldBefore - d.shieldAfter - absorbed) < 1e-7)
      transferred += (d.diverted ?? 0) - (d.transferred ?? 0)
      if (receipt.indirect) assert.equal(receipt.energyAfter, receipt.energyBefore)
      const row = incomingTotals.get(charId) ?? { raw: 0, taken: 0, absorbed: 0, blocked: 0 }
      if (d.lethal && receipt.owner) row.defeats = (row.defeats ?? 0) + 1
      else if (receipt.rescue) {
        const save = receipt.rescue
        assert.ok(d.lethal && save.hpRatio > 0 && save.hpRatio <= 1 && save.hp > 0)
        assert.ok(
          r.byMember.some((m) => m.charId === save.source) ||
            (save.cocoon && save.source === '1407' && (!profile || profile.options.castorice)),
        )
      } else if (d.lethal) row.firstLethal ??= event.av
      row.raw += raw
      row.taken += taken
      row.absorbed += absorbed
      row.blocked += blocked
      incomingTotals.set(charId, row)
    }
    assert.ok(Math.abs(transferred) < 1e-7, 'matrix conservation')
    if (event.action === 'turbulence') {
      assert.ok(r.turbulence && event.charId === null && event.stageCharge === 0)
      assert.ok(event.hits.length > 0 && event.hits.length <= 15)
      assert.ok(event.hits.every((h) => h.type === 'true' && h.charId === null))
    }
    for (const h of event.hits) {
      const credit = event.action === 'turbulence' ? stage : credits.get(h.charId)
      assert.ok(credit, 'unknown participant ' + h.charId)
      credit.damage += h.damage
      credit.count++
      if (h.factors) {
        const f = h.factors
        if (f.critWeights) {
          assert.ok(
            f.critWeights.every((x) => x >= 0 && x <= 1),
            'critical probability weight',
          )
          assert.ok(
            Math.abs(f.critWeights.reduce((a, b) => a + b, 0) - 1) < 1e-7,
            'critical weights do not sum to 1',
          )
        }
        const amount =
          f.base * f.bonus * f.crit * f.def * f.res * f.vulnerability * f.toughness * f.rolls * f.final
        assert.ok(
          Math.abs(amount - h.damage) <= 0.0001,
          'multipliers ' + h.charId + ' ' + event.action + ' ' + amount + ' vs ' + h.damage,
        )
      }
    }
    previous = event.av
  }
  if (targets.length > 1)
    for (const [i, sum] of targets.entries())
      assert.ok(
        Math.abs(sum - r.byTarget[i].damage) < 0.051,
        'target ' + i + ' total ' + sum + ' vs ' + r.byTarget[i].damage,
      )
  for (const m of r.byMember) {
    const c = credits.get(m.charId)
    assert.ok(
      Math.abs(m.damage - c.damage) < 0.051,
      'attribution ' + m.charId + ' ' + m.damage + ' vs ' + c.damage,
    )
  }
  for (const m of r.byMember) {
    assert.deepEqual(m.enemyEnergy, energyTotals.get(m.charId), 'attack energy on ' + m.charId)
    assert.deepEqual(m.spriteReceived, incomingTotals.get(spirits[m.charId]?.id), 'spirit HP on ' + m.charId)
    const row = incomingTotals.get(m.charId)
    if (!row) assert.equal(m.received, undefined)
    else {
      for (const key of ['raw', 'taken', 'absorbed', 'blocked'])
        assert.ok(Math.abs(row[key] - m.received[key]) < 1e-6, key + ' on ' + m.charId)
      if (row.firstLethal != null) assert.ok(Math.abs(row.firstLethal - m.received.firstLethal) < 0.0051)
      else assert.equal(m.received.firstLethal, undefined)
    }
  }
  assert.equal(stage.count, r.turbulence?.hits ?? 0)
  assert.ok(Math.abs(stage.damage - (r.turbulence?.damage ?? 0)) < 0.051)
  return maxDrift
}
