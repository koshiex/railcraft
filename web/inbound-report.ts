import {
  fmt,
  percent,
  recipientName,
  enemyEffects,
  type Catalog,
  type EnemyEffect,
  type Action,
  type Incoming,
  type Rescue,
} from './domain'
import { attackInfo } from '../shared/attacks.js'

// Only count direct receipts here. DoTs, secondary marks and HP costs
// remain itemized in the expanded event and the battle totals.
export function directCredit(rows: Incoming[], id?: string) {
  return rows.reduce(
    (sum, h) => (!id || (h.owner ?? h.charId) === id ? sum + (h.regeneration?.credited ?? 0) : sum),
    0,
  )
}
export function incomingSummary(e: Action) {
  const rows = e.incoming
  const credited = rows && directCredit(rows)
  const taken = rows?.some((h) => h.damage)
    ? rows.reduce((sum, h) => sum + (h.damage?.taken ?? 0), 0)
    : undefined
  return { credited, taken }
}
export const incomingNote =
  '«+» в энергии — сколько получил отряд за прямой удар до реакций. «−» в уроне — удар по HP отряда после защиты и щитов. Расход HP, метки и периодический урон показаны отдельно.'

export function statusLine(c: Catalog, e: EnemyEffect) {
  const parts = [enemyEffects[e.kind] ?? e.kind]
  if (e.blocked) parts.push('защита · ' + (e.blocked === 'glory' ? 'Слава 2' : recipientName(c, e.blocked)))
  else {
    if (e.chance < 1) parts.push('шанс ' + percent(e.chance, 1))
    if (e.attempts) parts.push(e.landed + ' из ' + e.attempts)
    if (!e.success) parts.push('сопротивление')
    else {
      if (e.amount) parts.push(percent(e.amount))
      if (e.clipped) parts.push('−' + fmt(e.clipped, 1) + ' HP')
      if (e.delay) parts.push('+' + fmt(e.delay, 2) + ' AV')
      if (e.turns) parts.push(e.turns + ' ход.')
      if (e.stacks) parts.push('слоёв ' + e.stacks)
    }
  }
  if (e.advanced != null) parts.push('продвижение на ' + fmt(e.advanced, 2) + ' AV')
  return parts.join(' · ')
}
export function burstName(kind = 'sting') {
  return (
    {
      sting: 'Взрыв жаложука',
      fish: 'Взрыв рыбы-дракона',
      spear: 'Гибель Копья',
      brood: 'Гибель детёныша',
      foam: 'Гибель служанки',
      hound: 'Гибель гончей',
      soda: 'Кровотечение от гончей',
      reflection: 'Отражённый напиток',
      hype: '«На хайпе!» · удар по союзнику',
      vessel: 'Гибель сосуда',
      archer: 'Гибель лучника',
      oven: 'Взрыв при перегреве',
    } as Record<string, string>
  )[kind]
}

export function moveLines(c: Catalog, e: Action) {
  const lines: string[] = []
  if (e.corrosion) {
    const x = e.corrosion
    if (x.renewal) lines.push('Обновление · на эту атаку +' + percent(x.bonus ?? 0.5) + ' урона')
    if (x.before)
      lines.push(
        'Коррозия' +
          (x.memo ? ' духа' : '') +
          ' · целей ' +
          x.targets +
          ' · восстановлено ' +
          fmt(x.restored, 1) +
          ' HP · осталось ' +
          percent(x.after, 2) +
          ' от макс. HP',
      )
  }
  if (e.duel) {
    const x = e.duel
    const kind = {
      start: 'вызов · обоим +50% скорости',
      strike: 'удар бойца',
      progress: 'урон участника',
      won: 'победа по урону',
      break: 'победа пробитием',
      lost: 'поражение',
      defeated: 'противник побеждён',
    }[x.kind]
    lines.push('Дуэль · ' + recipientName(c, x.charId) + ' · ' + kind)
    if (x.kind === 'won' || x.kind === 'break') lines.push('Честь · +20% урона отряду на 2 хода')
    else if (x.kind !== 'lost' && x.kind !== 'defeated') {
      if (x.limit != null && x.left != null)
        lines.push('До победы в дуэли · ' + fmt(x.left, 1) + ' из ' + fmt(x.limit, 1) + ' HP')
      lines.push(
        'Боевой дух после действия · герой +' +
          percent(0.2 * x.stacks) +
          ' · боец +' +
          percent(0.2 * x.enemyStacks),
      )
    }
  }
  if (e.hype) {
    const x = e.hype
    const label = {
      rehearsal: 'Момент Ахи прервал Репетицию',
      speed: 'На хайпе!',
      elation: 'Атака по союзникам',
      enjoy: 'Наслаждение · ход пропущен',
      sweep: 'Внеочередной удар',
    }[x.kind]
    lines.push(label + ' · противник ' + (x.position + 1) + (x.punchline ? ' · Юмор +' + x.punchline : ''))
    if (x.vuln) lines.push('Уязвимость +' + percent(x.vuln) + ' · ходов ' + x.turns)
    if (x.haste && x.targets?.length)
      lines.push(
        'Ускорение на ' + percent(x.haste) + ' на ход · цели ' + x.targets.map((i) => i + 1).join(', '),
      )
    if (x.enjoyed?.length) lines.push('Наслаждение · цели ' + x.enjoyed.map((i) => i + 1).join(', '))
    for (const a of x.impacts ?? [])
      lines.push(
        'Цель ' + (a.position + 1) + ' · −' + fmt(a.paid, 1) + ' HP · −' + fmt(a.bar, 1) + ' стойкости',
      )
  }
  if (e.lycan) {
    const l = e.lycan
    lines.push(
      'Лунное озверение · враг ' +
        (l.position + 1) +
        ' · ' +
        {
          stack: 'атак ' + l.count + ' из ' + l.max,
          start: 'начало',
          end: 'окончание',
          break: 'прервано пробитием',
        }[l.kind] +
        (l.haste ? ' · +' + percent(l.haste) + ' скорости' : '') +
        (l.until ? ' · до ' + fmt(l.until, 2) + ' AV' : ''),
    )
  }
  if (e.potentialHeal) lines.push('Сотворение · восстановлено ' + fmt(e.potentialHeal, 1) + ' HP')
  if (e.bliss)
    lines.push(
      'Блаженство снято · ' +
        (e.bliss.success ? '+' + e.bliss.restored + ' ОН' : 'без возврата ОН') +
        ' · шанс ' +
        percent(e.bliss.chance),
    )
  if (e.defeat?.division) {
    const d = e.defeat.division
    lines.push(
      (d.last
        ? 'Последняя форма побеждена'
        : d.children.length
          ? 'Разделение · новые цели ' + d.children.map((s) => s + 1).join(', ')
          : 'Сражение с остальными формами продолжается') +
        (d.punchline ? ' · Юмор +' + d.punchline : '') +
        (d.omitted ? ' · не хватило мест, −' + fmt(d.omitted, 1) + ' HP к цели' : ''),
    )
  }
  if (e.rebirth) {
    const b = e.rebirth
    lines.push(
      'Возрождение · +' +
        fmt(b.healed, 1) +
        ' HP · скорость ' +
        fmt(b.spd, 2) +
        ' (+' +
        percent(b.haste) +
        ') · без энергии за победу',
    )
  }
  if (e.recovered) lines.push('Стойкость восстановлена')
  if (e.antinomy)
    lines.push(
      'Антиномия · потрачено ' + fmt(e.antinomy.paid, 1) + ' HP · щит ' + fmt(e.antinomy.absorbed, 1),
    )
  if (e.environment) {
    const { kind, paid, count, position, defDown } = e.environment
    lines.push(
      burstName(kind) +
        ' · ' +
        count +
        ' × · цель ' +
        (position + 1) +
        ' · −' +
        fmt(paid, 1) +
        ' HP' +
        (defDown ? ' · защита −' + percent(defDown) : ''),
    )
  }
  if (e.choirShield) {
    const b = e.choirShield
    lines.push(
      'Общий щит отряда · +' +
        fmt(b.added, 1) +
        ' HP за ' +
        b.layers +
        ' ур. стойкости · ' +
        fmt(b.before, 1) +
        ' → ' +
        fmt(b.after, 1),
    )
  }
  if (e.barriers?.length)
    lines.push('Барьер блокирует атаку · цели ' + e.barriers.map((n) => n + 1).join(', '))
  for (const d of e.stripped ?? [])
    lines.push(
      'Снят эффект «' +
        (d.effect === 'power'
          ? 'Избавление души'
          : d.effect === 'rebirth'
            ? 'Возрождение'
            : 'Повышение урона') +
        '» · цель ' +
        (d.slot + 1),
    )
  if (e.dispelled?.length) lines.push('Барьер снят · цели ' + e.dispelled.map((n) => n + 1).join(', '))
  for (const d of e.devour ?? []) {
    const verb = {
      take: 'Пожирание',
      return: 'Возврат',
      break: 'Пробитие',
      death: 'Гибель',
      release: 'Освобождение',
    }[d.kind]
    const details = [
      verb + ' · враг ' + (d.position + 1),
      recipientName(c, d.victim),
      'предел HP ' + percent(d.limit, 2),
    ]
    if (d.left)
      details.push(
        '−' + fmt(d.stolen, 1) + ' АТК',
        'враг +' + percent(d.bonus, 1) + ' АТК',
        'осталось ' + d.left + ' атак',
      )
    if (d.healed) details.push('+' + fmt(d.healed, 1) + ' HP')
    if (d.clipped) details.push('−' + fmt(d.clipped, 1) + ' HP')
    if (d.beneficiary)
      details.push(
        recipientName(c, d.beneficiary) + ' +' + fmt(d.reward ?? 0, 1) + ' АТК на ' + d.turns + ' ход.',
      )
    lines.push(details.join(' · '))
  }
  if (e.brood) {
    const { kind, count, eggs, paid, at, early, broken } = e.brood
    const parts = [
      {
        incubate: 'Инкубация',
        hatch: 'Вылупление',
        rush: 'Натиск роя',
        follow: 'Совместная атака',
        rain: 'Ливень',
      }[kind],
    ]
    if (at != null) parts.push(fmt(at, 2) + ' AV')
    if (count != null) parts.push('призвано ' + count)
    if (eggs != null) parts.push('осталось яиц ' + eggs)
    if (paid) parts.push('−' + fmt(paid, 1) + ' HP матери')
    if (early) parts.push('досрочно')
    if (broken) parts.push('стойкость пробита')
    lines.push(parts.join(' · '))
  }
  if (e.beacon)
    lines.push(
      'Маяк · ' +
        (e.beacon.disrupted ? 'атака сорвана, уязвимость 2 хода' : 'заряд ' + e.beacon.levels + ' из 12'),
    )
  if (e.defeat?.statue) {
    const a = e.defeat.statue
    lines.push(
      (a.kind === 'barrier' ? 'Барьер' : 'Бонус урона +' + percent(a.bonus ?? 0)) +
        ' · ' +
        a.targets.map((id) => recipientName(c, id)).join(', '),
    )
  }
  for (const v of e.waveAdvances ?? [])
    lines.push('Цель ' + (v.position + 1) + ' · немедленный ход после ' + v.limit + ' атак')
  if (e.dream) {
    const d = e.dream
    lines.push(
      {
        hunt: 'Закат · захват после третьего действия',
        night: 'Ночь · отметки за первые два действия разных героев',
        buff: 'Усиление атаки Мема',
        sleep: 'Захват · ' + (d.captives ?? []).map((id) => recipientName(c, id)).join(', '),
      }[d.kind],
    )
    if (d.reverted) lines.push(recipientName(c, d.reverted) + ' · территория прервана без финальной атаки')
    for (const item of d.energy ?? [])
      lines.push(recipientName(c, item.charId) + ' · +' + fmt(item.amount, 2) + ' ед. энергии')
  }
  if (e.defeat?.awakened) {
    const a = e.defeat.awakened
    lines.push(
      'Пробуждение · ' +
        recipientName(c, a.charId) +
        ' · +' +
        fmt(a.healing, 1) +
        ' HP · +' +
        fmt(a.energy, 2) +
        ' ед. энергии',
    )
  }
  if (e.expired)
    lines.push(
      e.expired.rescue ? rescueLine(c, e.expired.rescue) : 'Отряд не успел вылечить героя или дать ему щит',
    )
  if (e.defeat?.lifted) lines.push('Снята метка Аквилы · ' + recipientName(c, e.defeat.lifted))
  if (e.lifted) lines.push('Снята метка Ороникс')
  if (e.outrage) lines.push('Ярость · принудительная базовая атака')
  if (e.vessels) {
    const { kind, count, power, paid, healed } = e.vessels
    lines.push(
      {
        summon: 'Призыв сосудов',
        assist: 'Поддержка сосудов',
        charge: 'Зарядка',
        release: 'Расход силы бедствий',
      }[kind] +
        ' · сосуды ' +
        count +
        ' · сила бедствий ' +
        power,
    )
    if (paid) lines.push('Потеря HP босса · ' + fmt(paid, 1))
    if (healed) lines.push('Восстановление HP босса · ' + fmt(healed, 1))
  }
  if (e.oven) {
    lines.push(
      {
        charge: 'Перегрев · ещё 6 атак до следующего хода',
        discharge: 'Перегрев · атака по отряду',
        explosion: 'Перегрев · взрыв на стороне противника',
      }[e.oven.stage],
    )
    for (const v of e.oven.loss ?? [])
      lines.push('Цель ' + (v.position + 1) + ' · −' + fmt(v.amount, 1) + ' HP')
  }
  for (const item of e.sanctions ?? [])
    lines.push('Привратник · позиция ' + (item.position + 1) + ' · заряд ' + item.charge + ' из 3')
  const a = e.enemyMove
  if (!a) return lines
  lines.push(
    (e.extraAction ? 'Доп. действие · ' : '') +
      (attackInfo(a.attackId)?.name ?? 'Противник') +
      ' · № ' +
      a.id,
  )
  if (a.filth != null)
    lines.push(
      'Скверна · ' +
        a.filth +
        ' из 3' +
        (a.absorbed == null
          ? ''
          : a.absorbed
            ? ' · поглощено целей с Коррозией ' + a.absorbed
            : ' · нет Коррозии, защита −30% на ход'),
    )
  if (a.id === 404401002 && a.helping != null)
    lines.push('Сотворение · +30% урона и восстановление до 50% HP в начале хода')
  if (a.feixiaoAt)
    lines.push('Небесные узы · удары на ' + a.feixiaoAt.map((t) => fmt(t, 2)).join(' и ') + ' AV до пробития')
  if (a.joy)
    lines.push(
      'Основных попаданий · ' +
        a.joy.main +
        (a.joy.assistants
          ? ' · после каждого ещё ' + a.joy.assistants + ' по ' + percent(a.joy.factor) + ' урона и энергии'
          : ''),
    )
  if (a.windStacks)
    lines.push(
      'Выветривание · ' +
        a.windStacks +
        ' из 5 · +' +
        percent(0.08 * a.windStacks) +
        ' АТК к следующим ударам',
    )
  if (a.reload != null)
    lines.push(
      'Зандар · завершение Обсуждения · усилений ' + a.reload + ' · +' + percent(0.4 * a.reload) + ' урона',
    )
  if (a.charmed)
    lines.push(
      'Подчинение · ' +
        recipientName(c, a.charmed) +
        ' пропускает обычный ход' +
        (a.missed ? '' : ' и атакует союзника без начисления энергии и ОН'),
    )
  if (a.stormride) lines.push('Движение шторма · внеочередной ход')
  if (a.power) lines.push('Статуя усилена')
  if (a.statueBonus) lines.push('Урон Аргенти +' + percent(a.statueBonus))
  if (a.singers != null)
    lines.push(
      a.singers
        ? 'Отголосков в совместной атаке · ' + a.singers + ' из 4. Стойкость Отголосков восстановлена.'
        : 'Ни один Отголосок не может действовать. Совместный удар отменён.',
    )
  if (a.barriers) lines.push('Барьер · цели ' + a.barriers.map((n) => n + 1).join(', '))
  if (a.soda) lines.push('Усиление гончей · ' + a.soda + ' из 4')
  if (a.charge) lines.push('Заряд · ' + a.charge + ' из 3')
  if (a.sanction)
    lines.push(
      'Режим наказания · осталось ходов ' + a.sanction + (a.advanced ? ' · немедленное действие' : ''),
    )
  if (a.captive) lines.push('Захват · ' + recipientName(c, a.captive) + ' · ходы и лечение недоступны')
  if (a.released) lines.push('Освобождение · ' + recipientName(c, a.released))
  if (a.hpScale) lines.push('База урона · ' + percent(a.hpScale) + ' от максимума HP цели')
  if (a.missed) lines.push('Нет подходящих целей')
  if (a.aimed || a.aim)
    lines.push('Цель · ' + (a.aimed ?? [a.aim!]).map((id) => recipientName(c, id)).join(', '))
  if (a.scale != null) {
    const parts = [fmt(a.strength, 2) + ' АТК × ' + fmt(a.scale, 3)]
    if (a.morale) parts.push('Боевой дух × ' + fmt(1 + 0.2 * a.morale, 1))
    if (a.adjacent != null) parts.push('соседи × ' + fmt(a.adjacent, 3))
    if (a.bounces) parts.push('отскоков ' + a.bounces)
    if (a.hits) parts.push('попаданий ' + a.hits)
    if (a.split && a.split > 1) parts.push('учтено деление на ' + a.split)
    if (a.levels != null) parts.push('зарядов ' + a.levels)
    lines.push(parts.join(' · '))
  }
  if (a.delay != null) lines.push('До следующего хода · ' + percent(a.delay, 1) + ' шкалы')
  if (a.spLost != null) lines.push('Потеряно очков навыков · ' + a.spLost)
  if (a.restored?.length)
    for (const amount of a.restored)
      lines.push('Цель ' + (amount.position + 1) + ' · восстановлено ' + fmt(amount.hp, 1) + ' HP')
  else if (a.healing != null) lines.push('Восстановлено противникам · ' + fmt(a.healing, 1) + ' HP')
  if (a.helping != null) lines.push('Поддержка цели · ' + (a.helping + 1))
  for (const h of a.afflicted ?? [])
    for (const effect of h.effects) lines.push(recipientName(c, h.charId) + ' · ' + statusLine(c, effect))
  return lines
}
export function rescueLine(c: Catalog, r: Rescue) {
  return (
    (r.cocoon
      ? 'Лунный кокон · '
      : r.dragonLoss != null
        ? 'Крылья Смерти потеряли ' + fmt(r.dragonLoss, 1) + ' HP · '
        : 'Спасение · ') +
    recipientName(c, r.source) +
    ' · HP ' +
    fmt(r.hp, 1) +
    ' (' +
    percent(r.hpRatio, 1) +
    ')' +
    (r.energy ? ' · энергия +' + fmt(r.energy, 2) : '')
  )
}
export function hitLines(c: Catalog, hit: Incoming) {
  const lines: string[] = []
  if (hit.corrosion) {
    const x = hit.corrosion
    if (x.extra) lines.push('Поглощение Коррозии · ≈' + fmt(x.extra, 1) + ' дополнительного урона до защиты')
    if (x.cost) lines.push('Дополнительный расход · ' + fmt(x.cost, 1) + ' HP без энергии')
    lines.push('Коррозия · ' + percent(x.before, 2) + ' → ' + percent(x.after, 2) + ' от макс. HP')
  }
  if (hit.damage?.statue) lines.push('Щит статуи заблокировал урон')
  if (hit.damage?.ward) lines.push('Арлан · первый удар заблокирован')
  const en = hit.regeneration
  if (en) {
    if (en.special) lines.push('Особый ресурс · обычная энергия не зачисляется')
    else {
      const parts = [hit.owner ? 'Энергия владельцу · ' + recipientName(c, hit.owner) : 'Энергия за удар']
      parts.push('база ' + fmt(en.base, 2))
      if (Math.abs(en.generated - en.base) > 1e-6) parts.push('с восстановлением ' + fmt(en.generated, 2))
      parts.push('зачтено +' + fmt(en.credited, 2))
      if (en.overflow > 1e-6) parts.push('сверх лимита ' + fmt(en.overflow, 2))
      lines.push(parts.join(' · '))
    }
  }
  if (hit.mark) {
    const m = hit.mark
    const label = { aquila: 'Метка Аквилы', oronyx: 'Метка Ороникс', mixed: 'Метки Аквилы и Ороникс' }[m.kind]
    if (m.shared) lines.push('До списания за попадание по духу +' + fmt(m.shared, 2) + ' ед. энергии')
    lines.push(
      label +
        (m.triggered ? ' · срабатывание' : ' · наложение') +
        (m.drained != null ? ' · −' + fmt(m.drained, 2) + ' ед. энергии' : ''),
    )
    for (const a of [m, ...(m.transfers ?? [])]) {
      if (!a.damage) continue
      const d = a.damage
      const name = 'charId' in a ? recipientName(c, a.charId) + ' · ' : ''
      lines.push(
        name +
          'Дополнительный урон · ' +
          fmt(d.taken, 1) +
          ' HP' +
          (d.absorbed ? ' · в щит ' + fmt(d.absorbed, 1) : '') +
          (d.lethal && !a.rescue ? ' · недостаточно HP' : ''),
      )
      if (a.rescue) lines.push(rescueLine(c, a.rescue))
    }
    for (const effect of m.effects ?? []) lines.push(statusLine(c, effect))
  }
  if (hit.antinomy) lines.push('Антиномия · временно +' + fmt(hit.antinomy.added, 2))
  if (hit.energyAfterReactions != null && Math.abs(hit.energyAfterReactions - hit.energyAfter) > 1e-6)
    lines.push('После реакций · ' + fmt(hit.energyAfterReactions, 2))
  if (hit.bonus) lines.push('Дополнительный урон · ' + (enemyEffects[hit.bonus] ?? hit.bonus))
  if (hit.woke) lines.push('Сон прерван')
  for (const effect of hit.effects ?? []) lines.push(statusLine(c, effect))
  return lines
}
