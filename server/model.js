import { isDeepStrictEqual } from 'node:util'
import { automatic, hasPlannedAttacks, attackPreview } from '../shared/attacks.js'
import { hasNovaflare } from '../shared/progression.js'
import { affinity } from '../shared/affinitive.js'
import { summonPlan } from '../shared/summons.js'
import { legionPlan } from '../shared/legion.js'
import { waveMatch } from '../shared/hall.js'
import { protections, defenseNotes, layers } from '../shared/protection.js'
import names from './skills.json' with { type: 'json' }
import { DATA, OVERRIDES, normalizeConfig, simulate } from '../vendor/engine2/index.js'
import { buildContext } from '../vendor/engine2/sim.js'
import { publicStats, criteria, setModifiers } from '../vendor/engine2/stats.js'
import { catalog, MODEL } from './catalog.js'
import { validateProfile, InputError, substitute } from '../shared/schema.js'
import {
  totalHP,
  hasLegionAttacks,
  hasSamAttacks,
  hasSwarmAttacks,
  hasScriptedAttacks,
} from '../shared/formation.js'
import { spentCycles, rankOrder, rankingScore, firstLethal } from '../shared/objective.js'

const round = (n) => Math.round(n * 100) / 100
import { spiritName } from '../shared/spirits.js'
const heroes = new Map(catalog.characters.map((c) => [c.id, c]))
const damageTypes = { 击破: 'break', 超击破: 'superBreak', DoT: 'dot' }

export function configuration(p, boost, details = false) {
  const { enemy, battle, options } = p
  return {
    team: p.team.map((m, i) => ({
      ...m,
      level: m.level ?? 80,
      extraBuffs: boost?.slot === i ? [{ stat: boost.stat, value: boost.value }] : [],
    })),
    enemy: {
      ...enemy,
      monsterId: null,
      customName: true,
      toughness: enemy.toughness * 3,
      sides: enemy.sides?.map((e) => e && { ...e, toughness: e.toughness * 3 }),
      nextWave: enemy.nextWave && {
        ...enemy.nextWave,
        foes: enemy.nextWave.foes.map((e) => ({ ...e, toughness: e.toughness * 3 })),
      },
      allowBreak: enemy.mode === 'normal',
      alwaysBroken: enemy.mode === 'broken',
    },
    battle,
    options: { ...options, details },
  }
}
function execute(p, boost, details = false) {
  const r = simulate(configuration(p, boost, details))
  if (!Number.isFinite(r.total) || r.total < 0)
    throw new InputError('Некорректный результат для этой команды.')
  return r
}

// Resolve exactly the same kit, cone rules and stat bags as the combat engine.
// Do not start combat, apply techniques or ask the solver for a rotation.
export function preview(input, slot) {
  const p = validateProfile(input, catalog)
  subject(p, slot)
  const ctx = buildContext(DATA, normalizeConfig(configuration(p)), OVERRIDES)
  const { panel, panelComposed } = ctx.members[slot]
  const sources = {}
  for (const field of ['hp', 'atk', 'def', 'spd'])
    sources[field] = {
      base: panel._base[field],
      percent: panel._bag[field + 'Pct'] ?? 0,
      flat: panel._bag[field] ?? 0,
    }
  const stats = (x) => {
    const { name: _, ...result } = publicStats(x)
    return result
  }
  const support = ctx.members[slot].support
  return {
    ...(support ? { support } : {}),
    panel: stats(panel),
    equipped: stats({ ...panel, ...panelComposed }),
    sources,
  }
}

// Compute the sheet without relics once per cone. The client can then try
// many outfits without uploading its inventory or resolving each kit again.
export function bases(input, slot, cones) {
  const p = validateProfile(input, catalog)
  subject(p, slot)
  if (!Array.isArray(cones) || !cones.length || cones.length > 128)
    throw new InputError('Укажите от 1 до 128 вариантов конуса.')
  const seeds = cones.map((lightcone) => {
    const m = { ...p.team[slot], lightcone, coneSource: undefined, relics: null }
    const profile = validateProfile({ ...p, team: p.team.with(slot, m) }, catalog)
    const { panel } = buildContext(DATA, normalizeConfig(configuration(profile)), OVERRIDES).members[slot]
    return { values: criteria(panel), hp: panel._base.hp, spd: panel._base.spd, overrides: panel._overrides }
  })
  const opts = { ignoreConditions: p.options.ignoreConditions }
  const sets = Object.fromEntries(
    catalog.relics.map(({ id }) => [
      id,
      {
        2: setModifiers(DATA, id, 2, opts),
        4: setModifiers(DATA, id, 4, opts),
      },
    ]),
  )
  return { seeds, sets }
}

// Hold the chosen sequence fixed. Sample only attributable, independently
// crittable damage groups. This keeps the optimizer from choosing lucky runs.
function sampleCrit(total, timeline) {
  let seed = 20261214
  const rolls = []
  const n = 4096
  for (const e of timeline)
    for (const h of e.hits) {
      const f = h.factors
      if (!f || f.chance <= 0 || f.chance >= 1 || !f.critDmg || !h.damage) continue
      const count = Math.min(50, Math.max(1, Math.round(f.rolls)))
      const base = h.damage / f.crit
      const size = f.critWeights?.length ?? f.critDamages?.length ?? f.critRates?.length ?? count
      for (let i = 0; i < size; i++) {
        const share = f.critWeights?.[i] ?? 1 / size
        rolls.push([f.critRates?.[i] ?? f.chance, base * (f.critDamages?.[i] ?? f.critDmg) * share])
      }
    }
  if (!rolls.length) return null
  const values = new Float64Array(n)
  let sum = 0
  for (let i = 0; i < n; i++) {
    let d = total
    for (const [chance, swing] of rolls) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      d += ((seed / 4294967296 < chance ? 1 : 0) - chance) * swing
    }
    values[i] = Math.max(0, d)
    sum += values[i]
  }
  values.sort()
  return {
    samples: n,
    seed: 20261214,
    groups: rolls.length,
    mean: round(sum / n),
    p10: round(values[Math.floor(n * 0.1)]),
    p50: round(values[n / 2]),
    p90: round(values[Math.floor(n * 0.9)]),
  }
}
function warnings(r, p) {
  const foes = [p.enemy, ...(p.enemy.sides ?? []).filter(Boolean), ...(p.enemy.nextWave?.foes ?? [])]
  const list = r.warnings.filter((w) => /^[А-ЯЁ]/.test(w) && !/[\u4e00-\u9fff]/.test(w))
  const updated = p.team.filter((m) => hasNovaflare(m.charId)).map((m) => heroes.get(m.charId).name)
  if (updated.length)
    list.push(
      'Обновлённые способности Novaflare — ' + updated.join(', ') + '. Ранние версии не моделируются.',
    )
  const replay = r.search.strategy === 'replay'
  for (const m of p.team) {
    const c = heroes.get(m.charId)
    const warn = (t) => list.push(c.name + ' — ' + t)
    const at = r.byMember.find((x) => x.charId === m.charId)?.received?.firstLethal
    if (at != null)
      warn(
        'не хватило HP на ' +
          round(at) +
          ' AV. ' +
          (p.battle.stopOnLethal
            ? 'Расчёт остановлен после удара.'
            : 'Расчёт продолжается с минимумом 1 HP.'),
      )
    if (m.lightcone && DATA.lightcones[m.lightcone.id].path !== c.path)
      warn('конус другого Пути. Учитываются только базовые характеристики, способность отключена.')
    if (c.support === 'auto')
      warn('модель по автоматическому разбору навыков. Уникальные механики могут отсутствовать.')
    else if (c.support !== 'tested')
      warn('частичная ручная модель. Ротация и условия срабатывания приближённые.')
    if (Object.keys(m.statOverrides).length)
      warn('заданные вручную характеристики заменяют значения от экипировки.')
    if (m.relics?.items?.some((x) => x.id.startsWith('sim-')))
      warn(
        'используются виртуальные вещи из расчёта «Где фармить». Реальных предметов с такими свойствами в инвентаре может не быть.',
      )
    if (m.relics?.items?.some((x) => x.id.startsWith('hand-')))
      warn('часть экипировки задана вручную. Проверьте свойства предметов и дробную часть скорости.')
    if (!replay) {
      if (m.charId === '1101' && m.eidolon >= 1)
        warn('случайный возврат очка навыка E1 проверяется только в серии боёв.')
      if (['1305', '1209'].includes(m.charId))
        warn('бонус-атаки таланта учтены с весом по шансу. В серии боёв они могут не сработать.')
      if (m.charId === '1201')
        warn('в основном расчёте выпадение костей воспроизводит одну последовательность.')
      if (m.charId === '1002' && !p.options.ignoreConditions)
        warn(
          'ускорение принято активным, замедление срабатывает при ненулевом шансе крита навыка. Случайные проверки доступны в серии боёв.',
        )
    }
  }
  if (r.warnings.some((w) => w.includes('强化')))
    list.push('Для части героев автоматическое усиление атак не реализовано.')
  if (r.warnings.some((w) => w.includes('专属资源')))
    list.push('Некоторые особые ресурсы заменены интервалом в три хода.')
  if (r.warnings.some((w) => w.includes('欢愉技')))
    list.push('Некоторые навыки Радости не срабатывают автоматически.')
  if (!replay && p.team.some((m) => ['1501', '1506'].includes(m.charId)))
    list.push(
      'В одиночном расчёте случайные награды Искры и Серебряного Волка ур. 999 оцениваются по фиксированному сценарию.',
    )
  if (p.team.some((m) => m.charId === '1410'))
    list.push(
      replay
        ? 'Гисиленса выбирает тип периодического урона отдельно для каждого противника. Два прохода техники и дополнительный эффект E1 проверяют сопротивление независимо.'
        : 'Типы периодического урона Гисиленсы чередуются. В сериях они выбираются случайно среди недостающих. Техника и E1 рассчитаны по отдельным попыткам в сценарии 4.7.',
    )
  if (p.team.some((m) => m.charId === '1006'))
    list.push(
      replay
        ? 'Серебряный Волк выбирает Баг случайно. Если уязвимость к первому герою уже есть, тип выбирается случайно среди недостающих типов отряда.'
        : 'Серебряный Волк чередует Баги и выбирает первый отсутствующий тип уязвимости по порядку отряда.',
    )
  if (p.team.some((m) => m.charId === '1304'))
    list.push(
      (replay
        ? 'Сверхспособность Авантюрина даёт от 1 до 7 зарядов.'
        : 'Сверхспособность Авантюрина даёт 4 заряда.') +
        (p.options.techniques ? ' Для техники принят бонус защиты 36%.' : ''),
    )
  if (p.team.some((m) => ['1205', '1212'].includes(m.charId)))
    list.push(
      'Расход HP от навыков учтён. Персонажи сохраняют минимум 1 HP. Поддерживается только часть источников лечения.',
    )
  if (
    p.team.some((m) => ['1107', '1001', '1221'].includes(m.charId)) &&
    !p.enemy.incoming &&
    !hasScriptedAttacks(p.enemy)
  )
    list.push('Противник не атакует. В параметрах боя можно включить удары для контратак.')
  if (p.team.some((m) => m.charId === '1211'))
    list.push('Случайные отскоки навыка Байлу направлены на союзника с наименьшей долей HP.')
  if (p.team.some((m) => m.charId === '1208') && p.enemy.incoming?.hpLoss != null)
    list.push('Для Фу Сюань задайте потерю HP уже после перераспределения урона матрицей.')
  const aha = p.team.find((m) => m.charId === '1511')
  if (aha) {
    if (foes.some((f) => !f.maxHp)) list.push('Для расчёта Долга Радости укажите максимум HP каждой цели.')
    if (foes.some((f) => f.maxHp))
      list.push(
        (aha.eidolon >= 6 ? 'Аха E6 занимает 20% HP при появлении врага. Эти HP исключены из урона. ' : '') +
          'Долг Радости занимает ещё 25% фактической потери HP от ударов отряда. На одной полосе без лечения эта часть Долга не отнимает HP повторно. Иммунитет к Долгу и общая полоса не моделируются.',
      )
  }
  if (p.team.some((m) => m.charId === '1013'))
    list.push(
      'Герта проверяет порог 50% отдельно для каждого врага. Для активации таланта нужен максимум HP противника.',
    )
  if (p.team.some((m) => m.charId === '1102'))
    list.push(
      p.enemy.reinforcements || p.enemy.defeatAll
        ? 'Зеле получает дополнительный ход за добивание. Для бесплатного навыка после гибели цели выбирается основная позиция.'
        : p.enemy.maxHp
          ? 'Зеле использует бесплатный навык после атаки по цели с остатком HP до 50%. Условие E1 проверяется от 80% HP и ниже. Противники остаются в бою при нулевом HP.'
          : 'Для бесплатного навыка Зеле при 50% HP и бонусов E1 при 80% укажите максимальное HP противника.',
    )
  if (!p.enemy.maxHp && p.team.some((m) => m.charId === '1407' && m.eidolon >= 1))
    list.push('Для E1 Кастории задайте максимум HP врага. Усиление срабатывает при 80% и 50% HP.')
  if (foes.some((e) => e.maxHp) && p.enemy.count > 1)
    list.push(
      'Полученный урон считается отдельно. Часть бонусов от HP, включая эффекты конусов, зависит от основной цели.',
    )
  const wave = waveMatch(catalog.stages, p.enemy)
  if (p.enemy.nextWave) {
    if (wave?.next)
      list.push(
        'Зал · ' +
          wave.stage.key +
          ' и ' +
          wave.next.key +
          '. ' +
          [...new Set([...wave.stage.notes, ...wave.next.notes])].join(' '),
      )
    list.push(
      'Две волны · сохраняются энергия, очки навыков и действующие усиления. На второй волне очередь ходов начинается заново. Первый интервал каждой волны занимает 150 AV. Часть входных эффектов и отложенных атак не моделируется.',
    )
    if (p.enemy.turbulence)
      list.push(
        'Считаем, что неистраченные заряды «Эха тьмы» переходят во вторую волну. В клиенте перенос не проверен.',
      )
  } else if (wave) list.push('Зал · ' + wave.stage.key + '. Одна волна. ' + wave.stage.notes.join(' '))
  if (p.battle.startHpPct)
    list.push(
      'Начальные HP заданы по местам в отряде до боевых эффектов. Вход в бой включает автоматические бонусы и лечение. Начальный дефицит HP не вызывает реакции на урон. Минимум на старте — 1 HP.',
    )
  if (p.enemy.turbulence)
    list.push(
      '«Эхо тьмы» · Базовые атаки получают +50% к бонусу урона. Отдельный вклад турбулентности включён в итог. ' +
        (replay
          ? 'У каждого удара своя случайная цель.'
          : p.enemy.defeatAll
            ? 'Удар делится между оставшимися целями. Следующий удар пропускает побеждённых.'
            : 'Показано математическое ожидание урона по неизменному составу целей.') +
        ' В разборе урона удар на границе закрывает интервал. В зачёте Зала он уже расходует цикл. Для части врагов пропущены призывы, расход HP и действия между ходами.',
    )
  for (const type of new Set(foes.map((e) => e.protection).filter(Boolean)))
    list.push(protections[type] + '. ' + defenseNotes[type])
  if (foes.some((e) => e.protection in layers))
    list.push(
      'Броня восстанавливается в конце хода врага, если он мог действовать. Энергия за разрушение рассчитана без бонусов. Собственные потери врага считаем по базовым долям от максимума HP. Особые ресурсы исключены. При добивании бронёй энергия за убийство не начисляется. Распределённые доли случайных отскоков сами по себе не снимают слои.',
    )
  if (foes.some((e) => e.prize === 'fortune'))
    list.push(
      p.enemy.defeatAll || p.enemy.reinforcements
        ? 'Торговец удачей · приз начисляем в момент победы, включая конец волны. Для одновременных эффектов учитываем старшую категорию атаки в пределах одного действия. Дух и его хозяин не получают награду дважды.'
        : 'Приз Торговца удачей действует только при добивании целей.',
    )
  if (foes.some((e) => e.gluttony))
    list.push(
      p.enemy.defeatAll
        ? 'Заражение Ненасытности II · после последней полосы цель восстанавливает 40% HP или 72% у двухфазного босса. Каждый удар снимает ещё столько же HP через подавление. Урон и подавление ограничены половиной остатка каждый. Сохранение долга Ахи по доле HP и порядок одновременных событий приближённые.'
        : 'Заражение Ненасытности действует только в режиме «Победить всех».',
    )
  if (foes.some((e) => e.nextPhase))
    list.push(
      p.enemy.defeatAll
        ? 'Смена фазы · обе полосы имеют полные HP и стойкость. Первая не даёт победу. Временные эффекты и контроль снимаются, избыток не переносится. Порядок действий и очистка отдельных эффектов приближённые.'
        : 'В этом режиме боссы остаются в первой фазе.',
    )
  if (p.enemy.incoming?.rawDamage != null || (!p.enemy.incoming && hasScriptedAttacks(p.enemy)))
    list.push(
      (p.battle.stopOnLethal
        ? 'Бой завершается при первой нехватке HP после проверок спасения. Итог включает только события до остановки.'
        : 'После нехватки HP бой продолжается с минимумом 1 HP.') +
        ' Для спасения учтены Гепард, Мидей, Байлу, Хохо E2 и Фу Сюань E2. ' +
        (p.team.some((m) => m.charId === '1407')
          ? 'Кастория в отряде. Учтены защита дракона и Лунный кокон.'
          : p.options.castorice
            ? 'Лунный кокон включён как эффект аккаунта.'
            : 'Лунный кокон выключен.'),
    )
  if (hasPlannedAttacks(p.enemy)) {
    list.push(
      'Противники действуют по собственной скорости. Схема выбора приёмов приближённая. Одиночный расчёт применяет эффекты с ненулевым шансом, в серии учитывается вероятность. Удары расходуют щиты.',
    )
    for (const id of new Set(foes.map((f) => f.attackId).filter(Boolean))) {
      const note = attackPreview(id)?.note
      if (note) list.push(note)
    }
    if (foes.some((f) => f.level > 100 && !(f.level === 120 && f.attackGroup === 'hall')))
      list.push('Сила атаки выше 100 уровня для заданной сложности оценочная.')
    if (foes.some((f) => !f.scriptAttack && !f.attackId)) list.push('У части противников нет сценария атак.')
  }
  if (foes.some((e) => e.behavior === 'sam'))
    list.push(
      'Сэм · особые правила действуют для одиночной цели в режиме «Пробитие». Собственные траты HP исключены из урона команды. При завершении горения за очки навыков не начисляем стихийный урон за пробитие. Время отдельных реакций и источники дополнительного урона приближённые.',
    )
  if (hasSamAttacks(p.enemy))
    list.push(
      (p.enemy.incoming
        ? 'Удары Сэма заменены вручную.'
        : 'Сэм чередует взрывные, одиночные и массовые атаки. На попадание влияет защита каждого героя.') +
        ' Расход HP за горящие очки навыков не вызывает контратаки. Горение длится три хода героя. В серии шанс зависит от сопротивления эффектам, в одиночном расчёте достаточно ненулевого шанса. Удары и Горение расходуют щиты. Очищение и снижение урона поддерживаются частично.',
    )
  if (foes.some((e) => e.burnImmune))
    list.push(
      'Иммунитет блокирует обычное Горение, включая пробитие. «Жаркий пепел» Цзяоцю продолжает наносить урон.',
    )
  if (p.enemy.defeatAll)
    list.push(
      'Победить всех · после атаки поверженные цели выбывают. Уцелевшие смыкаются. В фокусе центральная цель, при равенстве приоритет у прежней. Обычное добивание даёт 10 единиц энергии до бонусов. Призванные цели и урон самих врагов учитываются отдельно. Избыток урона не ускоряет победу. Часть призывов и возрождений пропущена. Часть многоударных умений сохраняет направление до конца атаки.',
    )
  if (foes.some((e) => e.behavior === 'swarm'))
    list.push(
      summonPlan(p.enemy)?.kind === 'swarm'
        ? 'Ужас роя · Репликация генов. Заклятого врага задаёт слот, по умолчанию берём основного героя. Жуки ускоряют босса и заряжают лечение. В зачёте учитываем восстановленные HP. Взрыв жука считаем от его максимальных HP без снижения за стойкость. Формула сверена с одним фрагментом боя. Реакции призывов и контроль воспроизведены частично. Выбор героя в клиенте заменён выбором слота.'
        : 'Ужас роя · жуки, Коррозия и Репликация генов работают в режиме «Победить всех» с пробитием, когда босс один в последней волне с одной полосой HP без Заражения.',
    )
  if (hasSwarmAttacks(p.enemy))
    list.push(
      p.enemy.incoming
        ? 'Удары Роя заменены вручную. Жуки заряжают босса без атак и Выветривания.'
        : 'Жаложуки бьют Заклятого врага. Босс при Репликации старается выбрать другую основную цель. В расчёте провокация важнее метки. Выветривание суммируется до пяти слоёв на три хода. В серии сопротивление эффектам может предотвратить наложение, в одном расчёте достаточно ненулевого шанса. Часть героев снимает Выветривание.',
    )
  if (foes.some((e) => e.behavior === 'zandar'))
    list.push(
      summonPlan(p.enemy)?.kind === 'zandar'
        ? 'Зандар · смена режима после четырёх призывов или десяти поражений, включая появление и уход духов. Прислужники из 11.1.2 дают награды, но в цель боя входит только босс. В одиночном расчёте первым восстанавливаем недостающий топор, в серии проверяем шанс 70%. Порядок команд, контроля и действий прислужников приближённый.'
        : 'Зандар · призывы и смена режима включаются только при игре до победы с пробитием по одиночному боссу в последней волне с одной полосой HP без Заражения.',
    )
  if (hasLegionAttacks(p.enemy))
    list.push(
      p.enemy.incoming
        ? 'Ваши параметры заменяют удары Никадора.'
        : 'Никадор · на обеих полосах учтены зарядка, Слава и распределение удара между героями. Для Тела титана нужна броня Дикого бога. Для десяти отскоков на первом выборе учитывается провокация, дальше цель меняется, если возможно. Урон, щиты, энергия и реакции считаются вместе по каждому герою за атаку. После подготовки интервал до хода увеличивается на 25% по данным навыка. Заключение зависит от Славы и сопротивления в активном режиме.',
    )
  if (legionPlan(p.enemy, p.team.length))
    list.push(
      'Копии · после первого действия босса на каждой полосе. Принят зеркальный порядок героев. Удары по своей копии получают +100% к уязвимости. Уничтожение снимает до 13,5% максимума HP босса, исчезновение при смене полосы ничего не даёт. Копия занимает половину своей оставшейся доли HP у владельца. ' +
        (hasLegionAttacks(p.enemy) && !p.enemy.incoming
          ? 'На второй полосе Страх увеличивает входящий урон на 10% до гибели своей копии. Удар после поглощения зависит от числа уцелевших копий и игнорирует защиту. Расписание повторов восстановлено по скриптам и может отличаться при прерываниях.'
          : 'Без сценарных атак действует один призыв на полосе.'),
    )
  if (p.enemy.reinforcements)
    list.push(
      'Подкрепления повторяют параметры предшественника на каждой позиции. Урон по HP не включает избыток последнего удара и следующих попаданий по поверженной цели. Противники сменяются после атаки. Одновременные победы учитываются целиком. Сезонные правила и очки режима не применяются.',
    )
  if (!replay) {
    if (p.team.some((m) => m.charId === '1107' && m.eidolon === 6))
      list.push('Для дополнительного срабатывания E6 Клары принят каждый второй подходящий удар.')
    if (p.team.some((m) => m.charId === '1001') && !p.options.ignoreConditions)
      list.push(
        (p.enemy.statusRes?.freeze ?? p.enemy.controlRes) === 1
          ? 'Цель невосприимчива к заморозке Март 7.'
          : 'Заморозка Март 7 считается успешной для целей без иммунитета.',
      )
    if (foes.some((e) => e.effectRes || e.controlRes || e.statusRes))
      list.push(
        'В основном расчёте учитывается полный иммунитет к контролю. В серии боёв для поддержанных эффектов проверяется фактический шанс наложения.',
      )
  }
  if (foes.some((e) => (e.bars ?? 1) > 1) && p.enemy.mode === 'normal')
    list.push(
      'Шкала стойкости состоит из равных полос. Промежуточные полосы дают только урон пробития. Избыток переносится, множитель зависит от одной полосы.',
    )
  if (p.enemy.incoming)
    list.push(
      p.enemy.mode === 'broken'
        ? 'Постоянно пробитая цель не атакует.'
        : p.enemy.incoming.rawDamage != null
          ? 'Урон до защиты · у каждого героя своя защита. Ручной удар не выбирает духов памяти.'
          : 'Одно попадание за ход противника. Потеря HP задана после щитов и защиты, минимальный остаток 1 HP. Призывы не получают удар.',
    )
  if (
    (p.enemy.incoming?.rawDamage != null || (!p.enemy.incoming && hasScriptedAttacks(p.enemy))) &&
    p.team.some((m) => m.charId === '1503')
  )
    list.push(
      'Жемчуг · общий запас расходуется после щитов в порядке попаданий. Порядок принят как допущение.',
    )
  if (p.enemy.count > 1)
    list.push(
      'У каждой цели свои HP, стойкость и очередь хода. Часть ослаблений и направления атак отряда зависят от основной цели. Неизвестные направления отскоков отряда усредняются.',
    )
  if (
    (['aggro', 'blast'].includes(p.enemy.incoming?.target) && p.enemy.mode !== 'broken') ||
    (!p.enemy.incoming && hasScriptedAttacks(p.enemy))
  )
    list.push(
      'Агро определяет шанс стать основной целью. В обычном расчёте противник чередует героев по весам. В серии выбор случайный. Парирование Юньли и провокация имеют приоритет.' +
        (automatic(p.enemy)
          ? ' Доступных духов памяти можно атаковать. Полученная ими энергия передаётся владельцу.'
          : ' Духи памяти исключены из выбора.'),
    )
  if (p.options.techniques)
    list.push('Включены поддерживаемые эффекты техник перед боем. Выбрана одна атакующая техника.')
  for (const m of p.team) {
    if (affinity(m.charId) && m.affinitive == null)
      list.push(
        heroes.get(m.charId).name +
          ' · Судьбоносный Эйдолон не указан. Считаем выключенным. Изменить его можно в настройках героя.',
      )
  }
  return list
}
export function run(input) {
  const p = validateProfile(input, catalog)
  return report(p, execute(p, null, true))
}
// Same rotation solver as /simulate. Omit hit receipts when screening
// two formations, so a ranking transfers only the outcomes of each node.
export function clearNode(input) {
  const p = validateProfile(input, catalog)
  if (!p.enemy.nextWave || !p.enemy.defeatAll) throw new InputError('Для расчёта узла выберите обе волны.')
  const r = execute(p)
  const { effective, entryLoss = 0, selfLoss = 0, defeats, goal } = r.reinforcements
  const hp = totalHP(p.enemy) - (r.reinforcements.omittedHP ?? 0)
  const lethal = firstLethal(r.byMember)
  return {
    model: MODEL,
    ...(lethal && { firstLethal: lethal }),
    ...(r.stoppedAt != null ? { stoppedAt: r.stoppedAt } : {}),
    ...(r.dreamWipe != null ? { dreamWipe: r.dreamWipe } : {}),
    rotation: r.rotation,
    transition: r.transition,
    total: r.total,
    spentCycles: r.spentCycles,
    reachedAt: r.reachedAt,
    hp,
    effective,
    entryLoss,
    ...(selfLoss ? { selfLoss } : {}),
    ...(r.reinforcements.healed ? { healed: r.reinforcements.healed } : {}),
    ...(r.reinforcements.minionDamage != null
      ? { minionDamage: r.reinforcements.minionDamage, minionKills: r.reinforcements.minionKills }
      : {}),
    ...(r.reinforcements.copyDamage != null
      ? { copyDamage: r.reinforcements.copyDamage, copyKills: r.reinforcements.copyKills }
      : {}),
    defeats,
    goal,
    progress: r.spentCycles == null ? Math.min(1, rankingScore(r) / hp) : 1,
  }
}
function perTarget(event, mode) {
  if (!event.targetBars) return {}
  const amounts = Array(event.targetBars.length).fill(0)
  for (const hit of event.hits ?? []) {
    if (hit.positions) {
      for (const [j, p] of hit.positions.entries()) amounts[p] += hit.dmg * hit.portions[j]
    } else amounts[hit.position ?? 0] += hit.dmg
  }
  return {
    position: event.position,
    focus: event.focus,
    targetBars: mode === 'broken' ? Array(event.targetBars.length).fill(0) : event.targetBars,
    targetExo: event.targetExo,
    targetDamage: amounts,
  }
}
export function report(p, r) {
  const cycles = Array(p.battle.cycles).fill(0)
  const timeline = r.timeline.map((e) => {
    const cycle = Math.min(cycles.length - 1, spentCycles(e.timestamp ?? e.av, r.transition))
    const mode = e.wave === 2 ? p.enemy.nextWave.mode : p.enemy.mode
    cycles[cycle] += e.damage
    const action =
      e.action === 'enemy' && e.skillName?.includes('恢复')
        ? 'recover'
        : e.action === 'enemy' && e.skillName?.includes('延长')
          ? 'delay'
          : e.action
    const raw = e.skillName?.replace('（持续伤害）', '') ?? ''
    const localized = /[а-яё]/i.test(raw) && !/[\u4e00-\u9fff]/.test(raw) ? raw : null
    const skillName = localized ?? names[e.skillId] ?? null
    return {
      av: e.av,
      ...(e.wave ? { wave: e.wave } : {}),
      cycle,
      snapshot: e.snapshot,
      punchline: e.punchline,
      ...(e.ahaSpeed != null ? { ahaSpeed: e.ahaSpeed, fixedMoment: e.fixedMoment } : {}),
      stageCharge: e.stageCharge,
      warArmor: e.warArmor,
      maxArmor: e.maxArmor,
      armorDelays: e.armorDelays,
      shattered: e.shattered,
      armorEnergy: e.armorEnergy,
      glory: e.glory,
      titanEnergy: e.titanEnergy,
      titanBonus: e.titanBonus,
      armorLoss: e.armorLoss,
      memCharge: e.memCharge,
      memCarry: e.memCarry,
      volley: e.volley,
      checks: e.checks,
      incoming: e.incoming,
      ...(e.antinomy ? { antinomy: e.antinomy } : {}),
      ...(e.enemyMove ? { enemyMove: e.enemyMove } : {}),
      ...(e.environment ? { environment: e.environment, position: e.position } : {}),
      ...(e.waveAdvances ? { waveAdvances: e.waveAdvances } : {}),
      ...(e.choirShield ? { choirShield: e.choirShield } : {}),
      ...(e.beacon ? { beacon: e.beacon } : {}),
      ...(e.lycan ? { lycan: e.lycan } : {}),
      ...(e.hype ? { hype: e.hype } : {}),
      ...(e.duel ? { duel: e.duel } : {}),
      ...(e.corrosion ? { corrosion: e.corrosion } : {}),
      ...(e.potentialHeal ? { potentialHeal: e.potentialHeal } : {}),
      ...(e.bliss ? { bliss: e.bliss } : {}),
      ...(e.devour?.length ? { devour: e.devour } : {}),
      ...(e.brood ? { brood: e.brood } : {}),
      ...(e.barriers ? { barriers: e.barriers } : {}),
      ...(e.stripped ? { stripped: e.stripped } : {}),
      ...(e.dispelled ? { dispelled: e.dispelled } : {}),
      ...(e.dream ? { dream: e.dream } : {}),
      ...(e.lifted ? { lifted: e.lifted } : {}),
      ...(e.expired ? { expired: e.expired } : {}),
      ...(e.outrage ? { outrage: true } : {}),
      ...(e.vessels ? { vessels: e.vessels } : {}),
      ...(e.oven ? { oven: e.oven } : {}),
      ...(e.sanctions ? { sanctions: e.sanctions } : {}),
      ...(e.action === 'enemy' || e.incoming
        ? {
            actor: e.enemyMove?.charmed
              ? (heroes.get(e.enemyMove.charmed)?.name ?? spiritName(e.enemyMove.charmed))
              : e.actor,
            position: e.position ?? 0,
          }
        : {}),
      ...(e.extraAction ? { extraAction: true } : {}),
      ...(e.recovered ? { recovered: true } : {}),
      ...(e.heals?.length ? { heals: e.heals } : {}),
      ...(e.burn ? { burn: e.burn } : {}),
      ...(e.windShear ? { windShear: e.windShear } : {}),
      ...(e.affliction ? { affliction: e.affliction } : {}),
      ...(e.defeat
        ? { defeat: e.defeat, position: e.position, ...(e.leaving?.length && { leaving: e.leaving }) }
        : {}),
      ...(e.sam ? { sam: e.sam } : {}),
      ...(e.swarm ? { swarm: e.swarm, position: e.position } : {}),
      ...(e.followerCost ? { followerCost: e.followerCost, position: e.position } : {}),
      ...(e.rebirth ? { rebirth: e.rebirth, position: e.position } : {}),
      ...(e.invasion ? { invasion: e.invasion, position: e.position } : {}),
      ...(e.phase ? { phase: e.phase, position: e.position } : {}),
      ...(e.arrivals
        ? { arrivals: e.arrivals, position: e.position, zandar: e.zandar, leaving: e.leaving }
        : {}),
      ...(e.summon ? { summon: e.summon, position: e.position, fear: e.fear, replaced: e.replaced } : {}),
      ...(e.hearse ? { hearse: e.hearse, position: e.position } : {}),
      ...(e.resurgence ? { resurgence: true } : {}),
      targeting: e.targeting,
      nikador: e.nikador,
      frozen: e.frozen || undefined,
      controlled: e.controlled || undefined,
      charId: e.charId ?? null,
      action,
      skillId: e.skillId != null ? String(e.skillId) : undefined,
      skillName,
      exo: e.exo,
      ...perTarget(e, mode),
      damage: e.damage,
      sp: e.sp,
      energy: e.energy ?? null,
      broken: mode === 'broken' || e.broken,
      toughness: mode === 'broken' ? 0 : e.toughness,
      hits: (e.hits ?? []).map((h) => ({
        charId: h.charId ?? e.charId ?? null,
        element: h.element ?? null,
        damage: h.dmg,
        ...(h.memo ? { memo: true } : {}),
        ...(h.partial ? { partial: true } : {}),
        ...(h.exo ? { exo: true } : {}),
        ...(r.byTarget.length > 1
          ? {
              positions: h.positions?.filter((_, i) => h.portions[i] > 0) ?? [h.position ?? 0],
              ...(h.positions?.length > 1 ? { shares: h.portions.filter((v) => v > 0) } : {}),
            }
          : {}),
        type: h.type ?? damageTypes[h.note] ?? 'additional',
        factors: h.factors ?? null,
      })),
    }
  })
  const { ms: _, ...search } = r.search
  const lethal = firstLethal(r.byMember)
  return {
    model: MODEL,
    ...(lethal && { firstLethal: lethal }),
    snapshot: catalog.snapshot,
    release: catalog.release,
    total: r.total,
    dpav: round(r.total / r.totalAV),
    totalAV: r.totalAV,
    ...(r.dreamWipe != null ? { dreamWipe: r.dreamWipe } : {}),
    ...(r.stoppedAt != null ? { stoppedAt: r.stoppedAt } : {}),
    ...(p.enemy.defeatAll ? { transition: r.transition, spentCycles: r.spentCycles } : {}),
    ...(p.battle.targetDamage || p.enemy.reinforcements || p.enemy.defeatAll
      ? { reachedAt: r.reachedAt }
      : {}),
    cycles: cycles.map(round),
    byMember: r.byMember.map(({ name: _, ...member }) => member),
    byTarget: r.byTarget,
    ...(r.aha ? { aha: r.aha } : {}),
    ...(r.turbulence ? { turbulence: r.turbulence } : {}),
    ...(r.reinforcements ? { reinforcements: r.reinforcements } : {}),
    byType: r.byType,
    timeline,
    panels: r.finalStats.map(({ name: _, ...s }) => s),
    rotation: r.rotation,
    breaks: r.breaks,
    maxSP: r.maxSP,
    search,
    warnings: warnings(r, p),
    critSample:
      p.options.critMode === 'expected' && search.strategy !== 'replay'
        ? sampleCrit(r.total, timeline)
        : null,
  }
}
function row(baseline, r, slot) {
  const base = rankingScore(baseline)
  const retarget = []
  for (const m of r.byMember) {
    if (!m.support?.auto || !m.support.target) continue
    const before = baseline.byMember.find((x) => x.charId === m.charId)?.support?.target
    if (before && before !== m.support.target)
      retarget.push({ charId: m.charId, from: before, to: m.support.target })
  }
  const total = r.total
  const score = rankingScore(r)
  const { spd, critRate, breakEffect, effectHitRate, hp } = r.finalStats[slot]
  const lethal = firstLethal(r.byMember)
  return {
    total,
    ...(lethal && { firstLethal: lethal }),
    ...(r.stoppedAt != null ? { stoppedAt: r.stoppedAt } : {}),
    ...(r.dreamWipe != null ? { dreamWipe: r.dreamWipe } : {}),
    ...(retarget.length ? { retarget } : {}),
    precise: r.criteria[slot],
    speed: spd,
    critRate,
    breakEffect,
    effectHitRate,
    hp,
    turns: r.byMember[slot].turns,
    ...(r.byMember[slot].enemyEnergy ? { enemyEnergy: r.byMember[slot].enemyEnergy } : {}),
    ults: r.byMember[slot].actions.ult ?? 0,
    damage: r.byMember[slot].damage,
    delta: base ? round((100 * (score - base)) / base) : null,
    ...(r.reachedAt !== undefined ? { reachedAt: r.reachedAt } : {}),
    ...(r.spentCycles !== undefined ? { spentCycles: r.spentCycles } : {}),
    ...(r.reinforcements ? { reinforcements: r.reinforcements } : {}),
    difference: round(score - base),
    breaks: r.breaks,
    rotation: r.rotation[r.byMember[slot].charId],
  }
}
function subject(profile, slot) {
  if (!Number.isInteger(slot) || !profile.team[slot]) throw new InputError('Выберите героя из отряда.')
}
function fixedMember(m) {
  const result = { ...m }
  for (const key of ['relics', 'lightcone', 'coneSource']) delete result[key]
  return result
}
function coneClaims(team) {
  // A fresh export can change the source level or lock on a projected
  // copy without changing any in-combat stats. File ownership is local.
  return team.map((m) => JSON.stringify(m.lightcone)).sort()
}
function partyVariant(p, team) {
  const next = validateProfile({ ...p, team }, catalog).team
  if (
    next.length !== p.team.length ||
    next.some((m, i) => !isDeepStrictEqual(fixedMember(m), fixedMember(p.team[i])))
  )
    throw new InputError('Смена экипировки не должна менять состав, порядок героев или их настройки.')
  if (!isDeepStrictEqual(coneClaims(next), coneClaims(p.team)))
    throw new InputError('Используйте те же экземпляры конусов, что и в исходном отряде.')
  return next
}
export function prepareRank(input, slot, variants, mode = 'gear') {
  const p = validateProfile(input, catalog)
  subject(p, slot)
  if (!['gear', 'lineup', 'party'].includes(mode)) throw new InputError('Неизвестный режим подбора.')
  const limit = Math.min(128, Math.floor(3072 / (p.battle.cycles * p.options.beamWidth)))
  if (!Array.isArray(variants) || !variants.length || variants.length > limit)
    throw new InputError(
      'Для этих настроек допустимо от 1 до ' +
        limit +
        ' вариантов. Уменьшите число циклов или ширину поиска.',
    )
  const candidates = variants.map((m) => {
    if (mode === 'party') return partyVariant(p, m)
    if (mode === 'gear' && m?.charId !== p.team[slot].charId)
      throw new InputError('Сравнивайте экипировку одного героя.')
    return validateProfile(substitute(p, slot, m), catalog).team[slot]
  })
  return { profile: p, slot, variants: candidates, mode }
}
export function rank(input, slot, variants, mode = 'gear') {
  const { profile, variants: members } = prepareRank(input, slot, variants, mode)
  const base = execute(profile)
  const rows = [{ index: -1, ...row(base, base, slot) }]
  for (const [index, m] of members.entries()) {
    const r = execute(mode === 'party' ? { ...profile, team: m } : substitute(profile, slot, m))
    rows.push({ index, ...row(base, r, slot) })
  }
  return { baseline: base.total, rows: rows.sort(rankOrder) }
}
export function weights(input, slot) {
  const profile = validateProfile(input, catalog)
  subject(profile, slot)
  const base = execute(profile)
  const baseline = base.total
  const rows = Object.entries(catalog.rolls).map(([stat, value]) => {
    const r = execute(profile, { slot, stat, value })
    return { stat, value, ...row(base, r, slot) }
  })
  return { baseline, rows: rows.sort(rankOrder) }
}
