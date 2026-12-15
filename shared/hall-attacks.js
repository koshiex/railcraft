import { all, aim, blast, bounce, charge, cycle, rest, sweep } from './moves.js'

const cleave = blast(300303002, { adjacent: 3 })
const crush = all(406301004, { perLevel: 2 })
const gale = { kind: 'wind', scale: 0.75, chance: 1, stacks: 1, turns: 2 }
const slash = blast(800305002, { adjacent: 2.2, effect: gale })
function joy(id) {
  const k = id * 100
  const spiral = bounce(k + 2, 4, { joy: true })
  const bloom = [spiral, charge(k + 3)]
  return cycle([[all(k + 4, { bliss: true }), k + 1], bloom], {
    opening: id === 5023010 ? [[k + 1, spiral], bloom] : [bloom],
    passives: [rest(k + 5)],
    breakCharge: id === 5023010 ? 1 : 0,
    note: 'Блаженство снимается обычной атакой. В боях до победы Источник и Прелюдия делятся при гибели, если есть свободные места. Остальные формы помогают совместной атаке.',
  })
}
const wrath = (a, b, c) => [
  [301301001, bounce(301301004, a)],
  [all(301301003), bounce(301301004, b)],
  [rest(301301002), bounce(301301004, c)],
]
const duel = { id: 403302003, locked: true, keepAim: true }
const fracture = { kind: 'defDown', amount: 0.15, turns: 2 }
const rain = all(301402002)
const fading = all(403401002)
const stir = rest(403401003)
const grave = rest(403401005, { levels: 8, charge: true, delay: 2.5 })
const burst = all(403401007, { scale: 3, perLevel: 1.6 })
const flameBlast = blast(403401004, { scale: 4, adjacent: 2 })
const flameWave = all(403401004, { scale: 3 })
const disputation = blast(404401006)
const volley = bounce(404401004, 10)
const displace = { id: 404401008, pair: true, release: true, heroesOnly: true }
export const hallAttacks = {
  3012030: cycle([[rest(301203002)]], { passives: [rest(301203001), rest(301203003)] }),
  3014020: cycle(
    [
      [rain, 301402001],
      [301402001, rest(301402004)],
      [rain, 301402001],
    ],
    {
      second: cycle([[rest(301402006)], [rest(301402007), 301402001], [301402001, rain], [rain, 301402001]]),
      alternatives: [rest(301402003), rest(301402005)],
      passives: [rest(301402008, { name: 'Призыв усыпальницы' }), rest(301402009)],
      note: 'В бою до победы Мем захватывает героев. Усыпальницы получают сегментный урон. В начале Ночи восстанавливается обычная энергия.',
    },
  ),
  4034010: cycle(
    [
      [blast(403401001), fading],
      [stir, flameBlast],
      [flameWave, all(403401006)],
    ],
    {
      second: cycle([
        [fading, stir],
        [flameWave, grave],
        [burst],
        [blast(403401001), stir],
        [flameBlast, grave],
        [burst],
      ]),
      passives: [
        rest(403401008),
        rest(403401009),
        rest(403401010),
        ...[403202001, 403202002, 403202003, 403202004].map((id) => rest(id, { source: 403202001 })),
      ],
      note: 'В бою до победы живые сосуды усиливают совместные атаки и дают по 5 энергии за помощь. Поглощение усиливает заряженный удар. Массовая атака с призывом сосудов превращает 60% потери HP в Коррозию в первой фазе, 80% во второй. Полное восстановление этой полосы даёт +30% к урону следующей атаки.',
    },
  ),
  4044010: cycle(
    [
      [blast(404401001), rest(404401002, { advanceAlly: true })],
      [volley, { id: 404401003, release: true, heroesOnly: true }],
    ],
    {
      second: cycle(
        [
          [disputation, bounce(404401009, 10)],
          [disputation, displace],
        ],
        { opening: [[rest(404401007), displace]] },
      ),
      alternatives: [rest(404401005), all(404401010, { split: true, hits: 5 })],
      note: 'Первый режим в тренировке, смена режимов с призывами в конечном бою. При выходе из Обсуждения урон делится между целями и зависит от числа усилений. Без принудительных команд героям.',
    },
  ),
  4012010: cycle([[401201001]], { alternatives: [rest(401201002)] }),
  403205002: cycle([[all(403205001)]], { retaliate: all(403205001, { reaction: true }) }),
  401201015: cycle([[401201001]]),
  403201002: cycle([[blast(403201001, { hits: 4 })]], { passives: [rest(403201002)] }),
  403203002: cycle([[403203001]], { alternatives: [all(403203002, { split: true })] }),
  402201001: cycle([[402201001]], { alternatives: [rest(402201002)] }),
  4052010: cycle([[all(405201001)]], {
    passives: [rest(405201002), rest(405201003), rest(405201004, { name: 'Наслаждение Разрушением' })],
  }),
  3002030: cycle([[300203001]], { passives: [rest(300203002), rest(300203003)] }),
  3003020: cycle(
    [
      [300302001, rest(300302003, { summon: 'hounds' })],
      [300302001, charge(300302004)],
      [bounce(300302002, 4, { repeat: true })],
    ],
    {
      note: 'В бою до победы гончие вступают с задержкой 25% и 75% от своего интервала.',
    },
  ),
  3003030: cycle(
    [
      [300303001],
      [cleave],
      [cleave],
      [aim(300303003, { chain: true })],
      [all(300303004, { chain: true, split: true })],
      [300303001],
    ],
    {
      breakAim: 0,
      note: 'Отмечены первая цель и атаковавшие при подготовке. Урон между ними делится поровну.',
    },
  ),
  3013010: cycle(wrath(8, 8, 8), {
    opening: wrath(4, 5, 8),
    breakReset: true,
    note: 'К трём отскокам добавляются 1, 2 и 5 уровней гнева, затем 5 до пробития.',
  }),
  4013010: cycle(
    [
      [sweep(401301001, 'left', 2.8), rest(401301005, { summon: 'warriors' })],
      [sweep(401301002, 'right', 2.8), charge(401301003)],
      [all(401301004, { split: true })],
    ],
    {
      note: 'Урон последнего удара делится между всеми. В бою до победы над волной Авангард призывает воинов и поглощает их для усиления.',
    },
  ),
  4033010: cycle([[rest(403301003), charge(403301004)], [all(403301005)]], {
    opening: [[403301001, bounce(403301002, 5)]],
    passives: [rest(403301006)],
    alternatives: [rest(403301007)],
    note: 'Поглощает Коррозию с каждой поражённой цели. При неудаче теряет 30% защиты на ход. При трёх уровнях Скверны готовит общий удар с потерей до 20% макс. HP.',
  }),
  4033020: cycle(
    [
      [blast(403302001)],
      [aim(403302002, { highest: 'buffs', heroesOnly: true }), duel],
      [duel],
      [{ ...duel, keepAim: false }],
      [all(403302004)],
    ],
    {
      passives: [rest(403302005)],
      note: 'Дуэль ускоряет обоих участников на 50%. До трёх прицельных атак, затем удар по всем. Пробейте бойца или снимите участником дуэли 30% макс. HP. На бесконечной цели доступно только пробитие. Число усилений оценивается по активным эффектам.',
    },
  ),
  4033030: cycle(
    [
      [all(403303001), rest(403303002, { summon: 'archers' })],
      [all(403303001), charge(403303003)],
      [all(403303004)],
    ],
    {
      note: 'В бою до победы над волной грифон призывает до двух лучников за раз. После каждой его атаки каждый активный лучник стреляет по отряду. За попадание стрелы начисляем 10 базовой энергии. Собственной очереди у лучников нет. Для первого попадания усиленной атаки грифона принято 55% от остатка Коррозии до защиты.',
    },
  ),
  4053010: cycle([[all(405301005)]], {
    opening: [
      [
        blast(405301001),
        all(405301002, { effect: [fracture, { kind: 'vulnerable', amount: 0.15, turns: 2 }] }),
      ],
      [rest(405301003, { summon: 'foam' }), rest(405301004)],
    ],
    passives: [rest(405301006), rest(405301007, { name: 'Наслаждение Разрушением' })],
    breakReset: true,
    note: 'После призыва служанки действуют отдельно. Длительность усиления зависит от пробития.',
  }),
  4052020: cycle([[405202001]], {
    alternatives: [aim(405202002)],
    passives: [rest(405202003), rest(405202004)],
  }),
  4053020: cycle([[all(405302004)]], {
    opening: [
      [405302001, blast(405302002, { adjacent: 3 })],
      [405302001, rest(405302003, { delay: 1.5 })],
    ],
    alternatives: [rest(405302005, { summon: 'brood' })],
    passives: [rest(405302006)],
    breakReset: true,
    note: 'Во время Инкубации действия роя меняют очередь. Появление детей доступно в бою до победы.',
  }),
  4063010: cycle(
    [[blast(406301002), charge(406301003, 5)], [crush], [406301001, charge(406301003, 5)], [crush]],
    {
      retaliate: all(406301005, { reaction: true }),
      note: 'Раз в ход для каждого героя учитывается контрудар и снимается один заряд. Потеря HP от контрудара и общего удара частично переходит в Коррозию.',
    },
  ),
  5013010: cycle(
    [
      [sweep(501301001, 'left', 2.8), charge(501301003)],
      [all(501301004)],
      [sweep(501301002, 'right', 2.8), rest(501301005)],
    ],
    {
      breakCharge: 2,
      passives: [rest(501301006)],
      note: 'Момент Ахи прерывает Репетицию. Обычно «На хайпе!» ускоряет союзников на 50% на ход. После Момента Ахи боец может ударить по своей стороне.',
    },
  ),
  5023010: joy(5023010),
  5023011: joy(5023011),
  5023012: joy(5023012),
  5023020: cycle(
    [[{ id: 502302001, effect: { kind: 'defDown', chance: 0.8, amount: 0.2, turns: 1 } }, all(502302004)]],
    {
      opening: [
        [{ id: 502302001, effect: { kind: 'defDown', chance: 0.8, amount: 0.2, turns: 1 } }, rest(502302002)],
      ],
      passives: [rest(502302003), rest(502302005)],
      note: 'Пожирание уменьшает доступное HP до 50% и отнимает до 1000 АТК. Шесть атак, пробитие или гибель врага возвращают характеристики. Завершивший освобождение получает бонус на 3 хода.',
    },
  ),
  8003010: cycle(
    [
      [
        all(800301003, { effect: { kind: 'freeze', scale: 1, chance: 0.6 } }),
        { id: 800301001, bonus: 'freeze' },
      ],
    ],
    {
      opening: [[800301001, rest(800301002)]],
      breakReset: true,
      note: 'После поглощения считается усиленная форма до пробития. Замороженная цель получает дополнительный удар с энергией.',
    },
  ),
  8003050: cycle(
    [
      [all(800305004, { only: 'wind' })],
      [
        { id: 800305001, effect: gale },
        { id: 800305001, effect: gale },
      ],
      [slash, charge(800305003)],
    ],
    {
      opening: [[slash, charge(800305003)]],
      alternatives: [rest(800305006)],
      passives: [rest(800305005)],
      note: 'Шторм поражает отмеченные цели до снятия Выветривания. За удар по уже выветренной цели Буревестник получает 8% АТК на два хода, до пяти уровней. Пробитие снимает усиление.',
    },
  ),
  8032040: cycle([[803204001, { id: 803204002, hits: 2, followFocus: true }]], {
    opening: [[{ id: 803204004, scale: 1.5 }]],
    breakReset: true,
    passives: [rest(803204003)],
  }),
  8033020: cycle(
    [
      [rest(803302002, { summon: 'beacons' }), charge(803302003, 12)],
      [all(803302004, { perLevel: 0.72, effect: { kind: 'delay', delay: 0.5 } }), blast(803302001)],
    ],
    {
      passives: [rest(803302005)],
      note: 'Маяк усиливает удар за каждый оставшийся уровень. В бою до победы он вызывает помощь на свободные позиции.',
    },
  ),
  402301001: cycle(
    [
      [402301001, { ...sweep(402301002, 'left', 2.6), summon: 'eagles' }],
      [402301001, aim(402301003)],
      [blast(402301004, { locked: true })],
    ],
    {
      passives: [rest(402301005, { name: 'Метка Аквилы' }), rest(402301006, { name: 'Метка Ороникс' })],
      breakAim: 0,
      note: 'Две метки Аквилы отнимают до 40 энергии. Орлы занимают свободные позиции.',
    },
  ),
  402302001: cycle(
    [
      [402302001, aim(402302003, { pair: true })],
      [{ id: 402302004, pair: true, locked: true }],
      [402302001, sweep(402302002, 'right', 2.6)],
    ],
    {
      passives: [rest(402302005, { name: 'Метка Аквилы' }), rest(402302006, { name: 'Метка Ороникс' })],
      breakAim: 0,
      note: 'Метка Ороникс снимается сверхспособностью. При повторном наложении возможно Связывание.',
    },
  ),
  800304016: cycle(
    [
      [800304002],
      [800304003],
      [charge(800304004, 9)],
      [bounce(800304005, 9, { perCharge: true, empty: 800304007 })],
      [800304003],
    ],
    {
      alternatives: [rest(800304007)],
      breakReset: true,
      note: 'Снимается один заряд за атаку. После полного разряда отскоков нет.',
    },
  ),
}
