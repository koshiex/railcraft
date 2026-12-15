import { recipientName } from './domain'
import { hitLines, moveLines, rescueLine, burstName, incomingSummary, incomingNote } from './inbound-report'
import { attackSummary } from '../shared/attack-mode.js'
import { rankText } from '../shared/affinitive.js'
import { rankingScore, firstLethal } from '../shared/objective.js'
import { reach, summarize, type Summary } from './comparison'
import {
  type Catalog,
  type Profile,
  type Report,
  type Member,
  diff,
  download,
  eventActor,
  eventLabel,
  fmt,
  hero,
  lcName,
  dreamWarning,
  lethalWarning,
  percent,
  setName,
  slots,
  stats,
  statValue,
  supportLabel,
  traceNames,
} from './domain'
import { timeLabel } from './objective'
import css from './portable.css?inline'

// Detached document. Only trusted styles go into a raw-text element.
// Render all labels (including imported text) as text in normal HTML elements.
function add<K extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement,
  tag: K,
  text?: string,
  className?: string,
) {
  const el = parent.ownerDocument.createElement(tag)
  if (text != null) el.textContent = text
  if (className) el.className = className
  parent.append(el)
  return el
}
function sheet(c: Pick<Catalog, 'model' | 'snapshot' | 'release'>, title: string) {
  const d = document.implementation.createHTMLDocument('Railcraft · ' + title)
  d.documentElement.lang = 'ru'
  const charset = add(d.head, 'meta')
  charset.setAttribute('charset', 'utf-8')
  d.head.prepend(charset)
  const security = add(d.head, 'meta')
  security.httpEquiv = 'Content-Security-Policy'
  security.content = "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"
  const viewport = add(d.head, 'meta')
  viewport.name = 'viewport'
  viewport.content = 'width=device-width, initial-scale=1'
  add(d.head, 'style', css)
  const head = add(d.body, 'header')
  add(head, 'span', 'Railcraft', 'brand')
  add(head, 'span', 'Honkai: Star Rail ' + c.release + ' · ' + c.model)
  const main = add(d.body, 'main')
  add(main, 'h1', title)
  add(
    d.body,
    'footer',
    'Railcraft · снимок ' +
      c.snapshot +
      ' с поправками по таблицам ' +
      c.release +
      '. Итог может отличаться от боя в игре. Показанные числа округлены.',
  )
  return main
}
function save(main: HTMLElement, name: string) {
  const html = '<!doctype html>\n' + main.ownerDocument.documentElement.outerHTML
  download('railcraft-' + name + '.html', new Blob([html], { type: 'text/html;charset=utf-8' }))
}
function metric(parent: HTMLElement, label: string, value: string) {
  const item = add(parent, 'div')
  add(item, 'small', label)
  add(item, 'b', value)
}
function table(parent: HTMLElement, name: string, headers: string[]) {
  const el = add(add(parent, 'div', undefined, 'scroll'), 'table')
  el.setAttribute('aria-label', name)
  const head = add(add(el, 'thead'), 'tr')
  for (const label of headers) add(head, 'th', label).scope = 'col'
  const body = add(el, 'tbody')
  return (...cells: string[]) => {
    const line = add(body, 'tr')
    for (const text of cells) add(line, 'td', text)
  }
}
function conditions(parent: HTMLElement, p: Profile, sampled = false) {
  const { enemy: e, battle: b, options: o } = p
  const targetCount = e.count + (e.nextWave?.foes.length ?? 0)
  const crit = sampled
    ? 'Случайные криты'
    : o.critMode === 'always'
      ? 'Все криты'
      : o.critMode === 'never'
        ? 'Без случайных критов'
        : 'Ожидаемый урон'
  const box = add(parent, 'div', undefined, 'conditions')
  add(box, 'b', e.name + ' · ур. ' + e.level)
  add(
    box,
    'p',
    'Целей · ' +
      targetCount +
      (e.nextWave ? ' за две волны' : '') +
      '   /   Лимит циклов · ' +
      b.cycles +
      '   /   ' +
      crit,
  )
  add(
    box,
    'p',
    'Старт · ' +
      b.startSP +
      ' ОН · ' +
      percent(b.startEnergyPct) +
      ' энергии · ' +
      (o.techniques ? 'с техниками' : 'без техник') +
      ' · ширина поиска ' +
      o.beamWidth,
  )
  if (o.ignoreConditions) add(box, 'p', 'Эффекты с непроверяемыми условиями отключены.', 'notice')
}
function equipment(parent: HTMLElement, c: Catalog, m: Member) {
  const r = m.relics
  const full = add(parent, 'details')
  add(full, 'summary', 'Навыки и снаряжение')
  add(
    full,
    'p',
    Object.entries(m.skillLevels)
      .map(([k, n]) => traceNames[k] + ' ' + n)
      .join(' · '),
  )
  if (m.inactiveTraces?.length) add(full, 'p', 'Неактивные малые следы · ' + m.inactiveTraces.join(', '))
  if (Object.keys(m.statOverrides).length)
    add(
      full,
      'p',
      'Вручную · ' +
        Object.entries(m.statOverrides)
          .map(([k, n]) => stats[k] + ' ' + statValue(k, n!))
          .join(' · '),
      'notice',
    )
  if (!r) {
    add(full, 'p', 'Без реликвий')
    return
  }
  if ('items' in r) {
    for (const item of r.items) {
      add(
        full,
        'p',
        slots[item.slot] + ' · ' + setName(c, item.setId) + ' +' + item.level + ' · ' + stats[item.main],
      )
      add(
        full,
        'small',
        Object.entries(item.subStats)
          .map(([k, n]) => stats[k] + ' ' + statValue(k, n))
          .join(' · '),
      )
    }
  } else {
    add(full, 'p', [...(r.pair ?? [r.set4]), r.set2].map((id) => setName(c, id)).join(' + '))
    add(
      full,
      'p',
      Object.entries(r.mainStats)
        .map(([slot, k]) => slots[slot] + ' · ' + stats[k])
        .join(', '),
    )
    const subs = Object.entries(r.subStats).filter(([, n]) => n)
    if (subs.length) add(full, 'small', 'Усиления · ' + subs.map(([k, n]) => stats[k] + ' × ' + n).join(', '))
  }
}
function meter(parent: HTMLElement, share: number) {
  const bar = add(parent, 'div', undefined, 'track')
  bar.setAttribute('aria-hidden', 'true')
  add(bar, 'div').style.width = Math.max(0, Math.min(100, 100 * share)) + '%'
}
function result(parent: HTMLElement, c: Catalog, p: Profile, r: Summary) {
  const lethal = firstLethal(r.byMember)
  if (r.dreamWipe != null) add(parent, 'p', dreamWarning(r.dreamWipe), 'notice')
  if (lethal) add(parent, 'p', lethalWarning(c, lethal, r.stoppedAt), 'notice')
  const waves = r.reinforcements
  const metrics = add(parent, 'section', undefined, 'metrics')
  metric(metrics, 'Урон команды', fmt(r.total))
  metric(metrics, 'Урон / AV', fmt(r.dpav, 2))
  metric(metrics, 'Лимит AV', fmt(r.totalAV, 2))
  metric(metrics, 'Пробития', fmt(r.breaks))
  if (waves) {
    metric(metrics, 'В зачёт · HP', fmt(rankingScore(r)))
    metric(metrics, 'Сверх HP', fmt(waves.overkill))
    metric(metrics, 'Побеждено', waves.defeats + ' из ' + waves.goal)
    metric(metrics, 'Время до цели', timeLabel(r.reachedAt, r.spentCycles))
    if (waves.healed) metric(metrics, 'Лечение босса', fmt(waves.healed))
  } else if (p.battle.targetDamage)
    metric(metrics, 'До ' + fmt(p.battle.targetDamage) + ' урона', timeLabel(r.reachedAt))
  add(parent, 'h3', 'Урон по циклам')
  const bars = add(parent, 'div', undefined, 'cycles')
  const max = Math.max(1, ...r.cycles)
  for (const [i, value] of r.cycles.entries()) {
    add(bars, 'span', String(i + 1))
    meter(bars, value / max)
    add(bars, 'b', fmt(value))
  }
  add(parent, 'h3', attackSummary(p.enemy))
  if (r.byMember.some((m) => m.enemyEnergy))
    add(
      parent,
      'p',
      'Энергия от атак · +' +
        fmt(
          r.byMember.reduce((sum, m) => sum + (m.enemyEnergy?.credited ?? 0), 0),
          2,
        ) +
        ' ед. за прямые попадания до реакций.',
    )
  add(parent, 'h3', 'Вклад отряда')
  const grid = add(parent, 'div', undefined, 'party')
  for (const [i, m] of p.team.entries()) {
    const rec = r.byMember[i]
    const panel = r.panels[i]
    const card = add(grid, 'article')
    add(card, 'b', hero(c, m.charId).name + ' · ' + rankText(m) + ' · ур. ' + (m.level ?? 80))
    add(card, 'p', lcName(c, m) + (m.lightcone ? ' · S' + m.lightcone.superimposition : ''))
    const line = add(card, 'div', undefined, 'share')
    add(line, 'strong', fmt(rec.damage))
    add(line, 'b', percent(rec.share))
    meter(card, rec.share)
    if (m.startEnergy != null) add(card, 'p', 'В начале · ' + fmt(m.startEnergy, 2) + ' энергии до бонусов')
    const en = rec.enemyEnergy
    if (en)
      add(
        card,
        'p',
        'Получено атак · ' +
          en.attacks +
          ' · энергия +' +
          fmt(en.credited, 2) +
          ' из ' +
          fmt(en.generated, 2) +
          ' · сверх лимита ' +
          fmt(en.overflow, 2) +
          (en.sprite ? ' · за духа +' + fmt(en.sprite, 2) : ''),
      )
    if (en?.drained) add(card, 'p', 'Метка Аквилы · −' + fmt(en.drained, 2) + ' ед. энергии')
    if (rec.spriteReceived)
      add(
        card,
        'p',
        'Дух · урон по HP ' +
          fmt(rec.spriteReceived.taken, 1) +
          ' · потерь ' +
          (rec.spriteReceived.defeats ?? 0),
      )
    const fields = add(card, 'div', undefined, 'fields')
    for (const k of [
      'hp',
      'atk',
      'def',
      'spd',
      'critRate',
      'critDmg',
      'breakEffect',
      'energyRegen',
      'effectHitRate',
      'elementDmg',
      'effectRes',
      'outgoingHeal',
      'elation',
    ] as const) {
      if (panel[k] || k === 'critRate') metric(fields, stats[k], statValue(k, panel[k]))
    }
    add(
      card,
      'p',
      'Ходов · ' +
        rec.turns +
        '   /   HP · ' +
        percent(rec.initialHpRatio ?? 1, 2) +
        ' → ' +
        percent(rec.hpRatio, 2),
    )
    if (rec.healing)
      add(card, 'p', 'Лечение · ' + fmt(rec.healing) + '   /   Восстановлено · ' + fmt(rec.restored))
    if (rec.received)
      add(
        card,
        'p',
        'Получено · ' +
          fmt(rec.received.taken) +
          (rec.received.firstLethal != null
            ? ' · смертельный удар на ' + fmt(rec.received.firstLethal, 2) + ' AV'
            : ''),
      )
    if (rec.support) add(card, 'p', supportLabel(c, rec.support))
    if (r.rotation[m.charId]) add(card, 'code', r.rotation[m.charId])
    equipment(card, c, m)
  }
  if (r.turbulence)
    add(parent, 'p', 'Эхо тьмы · ' + fmt(r.turbulence.damage) + ' урона · ' + percent(r.turbulence.share))
}
function timeline(parent: HTMLElement, c: Catalog, r: Report) {
  add(parent, 'h3', 'Цели')
  const target = table(parent, 'Цели', [
    'Противник',
    'Урон',
    'Пробития',
    'Осталось HP',
    'Лечение',
    'Сверх HP',
  ])
  for (const t of r.byTarget) {
    target(
      (t.wave ? 'В' + t.wave + ' · ' : '') +
        (t.position + 1) +
        '. ' +
        (t.name ?? 'Противник') +
        (t.waiting ? ' · ожидание' : ''),
      fmt(t.damage),
      String(t.breaks),
      t.hpLeft != null ? fmt(t.hpLeft) : '—',
      t.healed ? fmt(t.healed) : '—',
      t.overkill != null ? fmt(t.overkill) : '—',
    )
  }
  const full = add(parent, 'details', undefined, 'timeline')
  add(full, 'summary', 'Хронология · ' + r.timeline.length + ' событий')
  if (r.timeline.some((e) => e.incoming)) add(full, 'p', incomingNote)
  const event = table(full, 'Хронология боя', [
    'Цикл',
    'AV',
    'Участник',
    'Действие',
    'ОН',
    'Энергия',
    'Стойкость',
    'Урон',
  ])
  for (const e of r.timeline) {
    const label = eventLabel(e)
    const description = [label]
    if (e.skillName && label !== e.skillName) description.push(e.skillName)
    description.push(...moveLines(c, e))
    if (e.leaving?.length)
      description.push('Уход без награды · места ' + e.leaving.map((n) => n + 1).join(', '))
    if (e.defeat?.archerLoss) description.push('Грифон · −' + fmt(e.defeat.archerLoss.amount, 1) + ' HP')
    if (e.defeat?.lotusSP != null) description.push('Лотос Изобилия · +' + e.defeat.lotusSP + ' ОН')
    for (const blast of e.defeat?.burst ?? [])
      description.push(
        burstName(blast.kind) +
          ' · цель ' +
          (blast.position + 1) +
          ' · −' +
          fmt(blast.paid, 2) +
          ' HP' +
          (blast.defDown ? ' · защита −' + percent(blast.defDown) : ''),
      )
    if (e.affliction)
      description.push(
        'Осталось ходов · ' +
          e.affliction.left +
          (e.affliction.healed ? ' · лечение ' + fmt(e.affliction.healed, 1) : ''),
      )
    if (e.replaced?.length) description.push('Без награды · места ' + e.replaced.map((n) => n + 1).join(', '))
    if (e.fear) description.push('Дарованный раздором страх · входящий урон +10% до гибели своей копии')
    if (e.hearse)
      description.push(
        'Поглощено копий · ' +
          e.hearse.absorbed.length +
          ' · ' +
          percent(e.hearse.ratio, 0) +
          ' от максимальных HP · защита игнорируется',
      )
    if (e.nikador === 5) description.push('Зарядка · Слава 1')
    if (e.titanBonus != null) description.push(e.titanBonus ? 'Тело титана · урон +20%' : 'Удар без усиления')
    if (e.glory)
      description.push(
        'Слава · ' +
          e.glory +
          ' · урон +' +
          30 * e.glory +
          '% · восстановление энергии +' +
          10 * e.glory +
          '%',
      )
    for (const [i, n] of (e.warArmor ?? []).entries())
      if (n != null)
        description.push(
          (e.maxArmor?.[i] === 12 ? 'Тело титана' : 'Боевая броня') +
            ' · цель ' +
            (i + 1) +
            ' · ' +
            n +
            '/' +
            e.maxArmor?.[i],
        )
    for (const t of e.titanEnergy ?? [])
      description.push('Тело титана · ' + hero(c, t.charId).name + ' · энергия +' + fmt(t.amount, 2))
    if (e.armorEnergy != null) description.push('Боевая броня · энергия +' + fmt(e.armorEnergy, 2))
    for (const t of e.armorLoss ?? [])
      description.push('Цель ' + (t.position + 1) + ' · потеря HP за броню · ' + fmt(t.amount, 1))
    if (e.targeting?.path)
      description.push(
        'Порядок попаданий · ' + e.targeting.path.map((id) => recipientName(c, id)).join(' → '),
      )
    if (e.hits.length > 1)
      description.push('Урон по частям · ' + e.hits.map((h) => fmt(h.damage, 1)).join(' + '))
    if (e.windShear)
      description.push('Слоёв · ' + e.windShear.stacks + ' · осталось ходов · ' + e.windShear.left)
    if (e.burn) description.push('Осталось ходов · ' + e.burn.left)
    for (const h of e.incoming ?? []) {
      const status = h.burn ?? h.windShear
      if (status)
        description.push(
          (h.burn ? 'Горение' : 'Выветривание') +
            ' · ' +
            percent(status.chance, 2) +
            ' · ' +
            (status.success ? '3 хода' : 'сопротивление') +
            (h.windShear ? ' · слоёв · ' + h.windShear.stacks : ''),
        )
      description.push(
        recipientName(c, h.charId) + ' · энергия ' + fmt(h.energyBefore, 2) + ' → ' + fmt(h.energyAfter, 2),
      )
      description.push(...hitLines(c, h))
    }
    for (const h of e.incoming ?? e.affliction?.incoming ?? e.windShear?.incoming ?? e.burn?.incoming ?? [])
      description.push(
        'Входящий урон · ' +
          recipientName(c, h.charId) +
          ' · HP ' +
          percent(h.hpBefore, 2) +
          ' → ' +
          percent(h.hpAfter, 2) +
          (h.damage
            ? ' · по HP ' +
              fmt(h.damage.taken, 1) +
              (h.damage.fear ? ' · учтён Страх +10%' : '') +
              (h.damage.absorbed ? ' · щиты ' + fmt(h.damage.absorbed, 1) : '') +
              (h.rescue ? ' · ' + rescueLine(c, h.rescue) : h.damage.lethal ? ' · недостаточно HP' : '')
            : ''),
      )
    for (const h of e.heals ?? [])
      description.push(
        'Лечение · ' +
          hero(c, h.source).name +
          ' → ' +
          (h.memo ? 'дух · ' : '') +
          hero(c, h.target).name +
          ' +' +
          fmt(h.restored, 1) +
          ' HP из ' +
          fmt(h.healing, 1),
      )
    const { credited, taken } = incomingSummary(e)
    event(
      String(e.cycle + 1),
      fmt(e.av, 2),
      eventActor(c, r, e),
      description.join('\n'),
      String(e.sp),
      credited != null ? '+' + fmt(credited, 2) : e.energy != null ? fmt(e.energy, 2) : '—',
      fmt(e.toughness, 1),
      taken != null ? (taken ? '−' + fmt(taken, 2) : '0') : fmt(e.damage, 2),
    )
  }
}
export function downloadCombat(c: Catalog, p: Profile, r: Report) {
  const index = r.search.index
  const main = sheet(r, index == null ? 'Отчёт о бое' : 'Бой №' + (index + 1))
  if (index != null)
    add(
      main,
      'p',
      'Начальное число ' + r.search.seed + ' · замен автоматических действий ' + (r.search.fallback ?? 0),
    )
  conditions(main, p, index != null)
  result(main, c, p, summarize(r))
  timeline(main, c, r)
  if (r.warnings.length) {
    add(main, 'h3', 'Допущения модели')
    const notes = add(main, 'ul')
    for (const w of r.warnings) add(notes, 'li', w)
  }
  save(main, index == null ? 'combat' : 'attempt-' + (index + 1))
}
type Variant = { name: string; profile: Profile; report?: Summary; error?: string }
export function downloadComparison(c: Catalog, rows: Variant[], same: boolean, threshold?: number) {
  const main = sheet(c, 'Сравнение сборок')
  const current = rows[0].report
  const base = current ? rankingScore(current) : 0
  if (same) conditions(main, rows[0].profile)
  else add(main, 'p', 'У каждой сборки свои условия. Прямая разница в процентах не рассчитывается.', 'notice')
  const delta = same && !!current
  const line = table(main, 'Итог сравнения', [
    'Сборка',
    'Урон',
    'Зачёт',
    ...(delta ? ['Разница с текущей'] : []),
    ...(threshold ? ['До порога ' + fmt(threshold)] : []),
  ])
  for (const [i, { name, report: r }] of rows.entries()) {
    const t = threshold && r ? reach(r, threshold) : null
    line(
      name,
      r ? fmt(r.total) : '—',
      r ? fmt(rankingScore(r)) + (r.reinforcements ? ' HP' : '') : '—',
      ...(delta ? [r && i && base ? diff((rankingScore(r) / base - 1) * 100) : '—'] : []),
      ...(threshold ? [t ? fmt(t.av, 2) + ' AV · цикл ' + (t.cycle + 1) : '—'] : []),
    )
  }
  add(
    main,
    'small',
    'Для боёв с конечным запасом HP зачёт отражает прогресс по цели.' +
      (delta ? ' Разница рассчитана по зачёту.' : '') +
      (threshold ? ' Порог измеряется по суммарному урону.' : ''),
  )
  for (const row of rows) {
    const section = add(main, 'section', undefined, 'variant')
    add(section, 'h2', row.name)
    if (!same) conditions(section, row.profile)
    if (row.report) result(section, c, row.profile, row.report)
    else add(section, 'p', row.error ?? 'Расчёт недоступен', 'notice')
  }
  save(main, 'comparison')
}
