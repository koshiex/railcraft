import { all, aim, blast, cycle, rest, solo } from './moves.js'
import { hallAttacks } from './hall-attacks.js'
// Echo of War 1005012. In story encounter 1005010 the same skill key
// has a different multiplier and energy award.
const chill = 100501201
const lock = { id: 100501208, target: 'aim' }
const coldstream = { id: 100501202, hits: 4, locked: true, effect: { kind: 'freeze', scale: 1 } }
const lances = rest(100501204, { summon: 'lances' })

const shear = { kind: 'wind', chance: 1, turns: 3, scale: 0.7, stacks: 1 }
const slash = { id: 102301001, effect: { kind: 'burn', scale: 0.5, turns: 3 } }
const blood = { kind: 'bleed', hp: 0.05, turns: 2, stacks: 1, max: 10 }
const fury = rest(202302003, { buff: 'fury' })
const pounce = { id: 202302001, locked: true, keepAim: true }
const chills = { kind: 'slow', chance: 0.5, amount: 0.2, turns: 2 }
const stir = { id: 300301001, effect: chills }
const toss = blast(300301002, { effect: chills })
const iceMark = aim(100501008)
const iceSpear = { id: 100501002, locked: true, hits: 4 }
const storySpears = rest(100501004, { summon: 'storyLances' })
const dream = (chance) => ({ kind: 'sleep', heal: 0.35, amount: 0.5, turns: 2, chance })
const toxins = ['presentWind', 'presentShock'].map((kind) => ({
  kind,
  chance: 1,
  turns: 2,
  stacks: 1,
  max: 3,
  scale: 1.2,
}))
const banquet = rest(300305002, { curse: 'all', choose: true, effect: toxins })
const wine = rest(300305001, { curse: 'aggro', choose: true, effect: toxins })
const shake = { kind: 'reverberation', turns: 2, chance: 0.7 }
const submission = { id: 201302002, effect: shake }
const shock = { kind: 'shock', scale: 0.75, chance: 1, turns: 3 }
const lightning = { id: 200401001, shockTrigger: true, hits: 2, effect: shock }
const thunder = blast(200401002, {
  shockTrigger: true,
  prefer: 'shock',
  effect: { ...shock, adjacentOnly: true },
})
const argentiGuard = rest(302401003, { summon: 'statues' })
const argentiRise = rest(302401004, { buff: 'statue' })
const argentiAOE = all(302401005, { hits: 2 })
const backhand = blast(302401002)
const sprout = rest(801502004, { summon: 'lotus' })
const tempest = all(801502002)
const sweepAside = { id: 801502003, effect: 'delay' }
export const plans = {
  1005010: cycle(
    [
      [100501001, 100501001],
      [100501001, iceMark],
      [iceSpear, storySpears],
    ],
    {
      opening: [[100501001, iceMark], [iceSpear], [storySpears]],
      breakAim: 0,
      note: 'Сюжетный бой, первая фаза. Прицельный удар без заморозки. Сюжетный порог 50% HP и Двигатель созидания не учитываются.',
    },
  ),
  1002013: solo(all(100201301)),
  1002014: solo(all(100201401)),
  1002017: solo({ id: 100201701, target: 'all' }),
  1002018: solo({ id: 100201801, target: 'all' }),
  1005012: cycle(
    [
      [chill, chill],
      [chill, lock],
      [coldstream, lances],
    ],
    {
      opening: [
        [chill, lock],
        [coldstream, lances],
      ],
      breakAim: 0,
      note: '«Эхо войны», первая фаза. Учтены захват цели и заморозка. Копья появляются в бою до победы над одиночным боссом. Без Двигателя созидания.',
    },
  ),
  1002030: solo(blast(100203001), {
    reaction: blast(100203003, { reaction: true }),
    support: rest(100203002),
  }),
  1002040: solo({ id: 100204001, effect: 'defDown' }),
  1002050: solo({ id: 100205001, effect: 'bleed' }),
  1003010: cycle(
    [
      [100301001],
      [rest(100301004, { summon: 'soldiers' }), rest(100301003, { guard: true })],
      [{ id: 100301002, counter: true, locked: true }],
    ],
    {
      note: 'Первый удар, затем подкрепление и стойка. При полном строе вызов пропускается.',
    },
  ),
  1004020: cycle(
    [
      [
        { id: 100402001, prefer: 'gepardSign' },
        { id: 100402002, prefer: 'gepardSign' },
      ],
      [
        rest(100402005, {
          summon: 'guards',
          curse: 'aggro',
          effect: { kind: 'gepardSign', turns: 2, fixed: true },
        }),
        rest(100402003),
      ],
      [all(100402004)],
    ],
    {
      breakReset: true,
      note: 'Гепард вызывает подкрепление в одиночной конечной волне. Его барьер защищает союзников от одной атаки, кроме периодического урона.',
    },
  ),
  1012010: cycle([[101201001], [rest(101201002, { heal: true })]]),
  1013020: cycle(
    [
      [{ id: 101302003, effect: blood }, aim(101302002)],
      [
        { id: 101302001, scale: 4, hits: 10, locked: true, effect: { ...blood, chance: 0.5, attempts: 10 } },
        { id: 101302004, ifUnshielded: true, highest: 'hpRatio', effect: blood },
      ],
    ],
    {
      breakAim: 0,
      note: '«Приказ на вырубку» наносит 10 ударов по 40%. Если перед первым ударом у цели нет щита, «Демонтаж» выбирает наибольшую долю оставшегося HP. При равенстве шансы приняты равными. По правилам ИИ повтор возможен и по единственному герою.',
    },
  ),
  1012040: solo(rest(101204003), {
    alternatives: [{ id: 101204004 }, { id: 101204005, scale: 0.5 }, rest(101204007), 101204006],
    note: 'Вспомогательный манипулятор захватывает только в паре со Сварогом, если доступны минимум два героя.',
  }),
  1014010: cycle(
    [
      [101401001, { id: 101401002, effect: 'delay' }],
      [
        rest(101401007, { summon: 'arm' }),
        all(101401004, {
          scale: 2.4,
          hits: 12,
          energy: 24,
          effect: { kind: 'defDown', amount: 0.3, turns: 2 },
        }),
      ],
    ],
    {
      note: 'Залп по всем героям восстанавливает по 2 энергии за каждый из 12 снарядов. В одиночной конечной волне манипулятор изолирует героя до пробития, гибели или перегрузки. Отсчёт и защита при сжатии оценочные.',
    },
  ),
  1022010: solo({ id: 102201001, effect: 'delay' }),
  1023010: cycle([[all(102301005, { bonus: 'burn' })], [slash]], {
    opening: [[slash], [blast(102301002, { prefer: 'burn' })], [rest(102301004, { buff: 'heat' })]],
    note: 'Перегрев повышает скорость на 100 и силу атаки на 20% до пробития. Отдельные стаки таланта «Таяние» не учитываются.',
  }),
  2004010: cycle(
    [
      [lightning, rest(200401004, { domination: true })],
      [thunder, lightning],
      [thunder, all(200401003, { shockTrigger: true })],
    ],
    {
      retaliate: { id: 200401006, scale: 1, hits: 6, shockTrigger: true, reaction: true },
      passives: [rest(200401005)],
      note: 'Однофазная Кафка. Шёпот продвигает цель на 100%. Принято два вынужденных действия без ОН и энергии. Жестокость по союзнику под Шоком даёт 10 базовой энергии.',
    },
  ),
  2005010: cycle(
    [
      [{ id: 200501002, effect: { kind: 'fatigue', amount: 0.2, turns: 2 } }, rest(200501003)],
      [all(200501006), { id: 200501001, hits: 2 }],
    ],
    {
      passives: [rest(200501008)],
      note: 'Первый акт сюжетного боя. Небесные узы вызывают два удара по 10 базовой энергии через 50% и 100% интервала. Пробитие отменяет оставшиеся удары.',
    },
  ),
  2013020: cycle(
    [
      [201302001, submission],
      [submission, all(201302003, { effect: { ...shake, chance: 0.35 } })],
    ],
    {
      alternatives: [{ id: 201302004, scale: 6 }, 201302006],
      note: 'После перехода к сильной реверберации «Небесный мандат» заменяет следующее действие. При нескольких метках приоритет у первой.',
    },
  ),
  2022010: solo(
    { id: 202201001, effect: 'wind' },
    {
      passives: [rest(202201002)],
      note: 'Первое добивание не даёт награду. Солдат восстанавливает 50% HP и получает +50% скорости. Пела, Лука и Лоча могут заранее снять эффект.',
    },
  ),
  2023020: cycle(
    [
      [aim(202302004, { watch: true })],
      [fury, pounce],
      [fury, pounce],
      [fury, { id: 202302002, locked: true }],
    ],
    {
      note: 'Метка переходит на последнего героя, применившего навык. Без начального подкрепления.',
    },
  ),
  2023030: cycle(
    [
      [{ id: 202303003, effect: shear }, blast(202303002, { adjacent: 2, adjacentEnergy: 5, effect: shear })],
      [
        { id: 202303001, bounces: 5, repeat: true, effect: { ...shear, perContact: true } },
        rest(202303004, { charge: true }),
      ],
      [
        rest(202303005, { curse: 'all', effect: { kind: 'prana', amount: 0.3, chance: 1, turns: 2 } }),
        { id: 202303003, effect: shear },
      ],
    ],
    {
      note: 'Пять попаданий отскакивающей атаки. Поглощение чёрной праны снижает доступное для восстановления HP до 70% на два хода. Обычная очередь без специальных команд этапа.',
    },
  ),
  2012010: solo(
    all(201201001, { fish: true, effect: { kind: 'defDown', chance: 0.8, amount: 0.3, turns: 2 } }),
    {
      alternatives: [rest(201201002)],
      note: 'Взрыв при гибели задевает союзников рыбы. Энергию за попадание игроки при этом не получают.',
    },
  ),
  2013010: cycle([[all(201301002, { effect: { kind: 'fatigue', chance: 0.6, amount: 0.2, turns: 2 } })]], {
    sanction: rest(201301001, { summon: 'fish' }),
    second: cycle([
      [
        201301003,
        {
          id: 201301004,
          hits: 2,
          avoid: 'imprisonment',
          effect: { kind: 'imprisonment', amount: 0, delay: 0.5, turns: 1, chance: 1 },
        },
      ],
    ]),
    note: 'Три заряда запускают Режим наказания на два хода. В бою до победы с одним привратником появляются драконовые рыбы.',
  }),
  2022070: solo({ id: 202207001, effect: { kind: 'outrage', chance: 1, turns: 2 } }),
  2022080: cycle([[rest(202208001, { grow: true })]], {
    opening: [[rest(202208002, { stance: true })]],
    breakReset: true,
    retaliate: { id: 202208003, reaction: true },
    alternatives: [202208003],
  }),
  2024010: cycle(
    [
      [rest(202401001, { summon: 'branches' }), 202401005],
      [rest(202401002, { summon: 'branches' }), 202401005],
      [202401005, all(202401006)],
    ],
    {
      note: 'В первой фазе в бою до победы появляются ветви. Для контрудара ветви принято 10 энергии, как за обычный удар. В тренировке призыв не добавляет целей.',
    },
  ),
  2033010: cycle([[203301001, blast(203301002)]], {
    alternatives: [rest(203301003), all(203301004, { scale: 1.2 }), blast(203301005)],
    passives: [rest(203301006)],
    note: 'Счётчик атак противников вызывает Лунное озверение. Вторая форма получает +30% скорости и меняет порядок действий до пробития или истечения времени.',
  }),
  3002020: solo(300202001),
  3003010: cycle(
    [
      [stir, toss],
      [toss, stir],
    ],
    {
      passives: [rest(300301006), rest(300301007)],
      alternatives: [rest(300301003), all(300301004), rest(300301005)],
      note: 'Шесть атак запускают Перегрев. Ещё шесть до его хода вызывают взрыв по врагам. Иначе динозавр атакует отряд и даёт 20 энергии каждому.',
    },
  ),
  ...hallAttacks,
  3003040: cycle(
    [
      [{ id: 300304001, prefer: 'sleep' }],
      [rest(300304002, { curse: 'aggro', effect: dream(1.2) })],
      [{ id: 300304003, prefer: 'sleep' }],
      [rest(300304004, { charge: true })],
      [rest(300304005, { curse: 'all', effect: dream(0.5) })],
      [{ id: 300304001, prefer: 'sleep' }],
    ],
    { note: 'Индивидуальная последовательность, без совместной атаки марионеток.' },
  ),
  3003050: cycle(
    [
      [banquet],
      [rest(300305004, { charge: true, curse: 'all', effect: toxins, needsDot: true })],
      [rest(300305005, { detonate: 1.25 })],
      [wine],
    ],
    { note: 'Последовательность с активными периодическими эффектами, без совместной атаки.' },
  ),
  3021020: solo(rest(302102001), { passives: [rest(302102002)] }),
  3021030: solo(all(302103001), { passives: [rest(302103002)] }),
  3021040: solo(rest(302104001), { passives: [rest(302104002)] }),
  3024010: cycle(
    [
      [argentiGuard, 302401001],
      [argentiRise, argentiAOE],
      [302401001, backhand],
      [argentiGuard, 302401001],
      [argentiRise, backhand],
      [302401001, argentiAOE],
    ],
    {
      note: 'Первая фаза с местом для призыва. В тренировке самостоятельные эффекты статуй пропущены.',
    },
  ),
  3022010: solo({ id: 302201001, effect: 'delay' }, { passives: [rest(302201002)] }),
  3025010: cycle(
    [
      [302501001, rest(302501004, { charge: true })],
      [{ id: 302501006, scale: 9.6, hits: 5, choir: true }, all(302501002)],
      [302501001, rest(302501003, { curse: 'aggro', effect: { ...dream(2), heal: 0.05 } })],
    ],
    {
      breakCharge: 1,
      alternatives: [rest(302501007)],
      passives: [rest(302501014)],
      note: 'Первая фаза без помощи Звёздного экспресса. В одиночной конечной волне четыре Отголоска делят HP с Хором, действуют отдельно и усиливают совместный удар, пока способны действовать. В тренировке учитывается совместный удар четырёх голосов без их собственных ходов.',
    },
  ),
  8012010: cycle([[{ id: 801201001, hits: 3 }], [blast(801201002, { adjacent: 1.5, hits: 4 })]]),
  8012200: solo(rest(801220001, { drain: true }), { alternatives: [rest(801220002), rest(801220003)] }),
  8012202: solo(rest(801220201, { drain: true }), { alternatives: [rest(801220202), rest(801220203)] }),
  8015021: cycle(
    [
      [801502101, rest(801502104, { summon: 'lotus' })],
      [all(801502102), { id: 801502103, effect: 'delay' }],
    ],
    {
      breakReset: true,
      note: 'Эхо войны, первая фаза. В одиночной конечной волне лотосы отнимают ОН, при гибели возвращают до 3 ОН. Внешней помощи Дань Хэна нет.',
    },
  ),
  8015020: cycle(
    [
      [801502001, sprout],
      [tempest, sweepAside],
    ],
    {
      opening: [
        [sprout, 801502001],
        [tempest, 801502001],
        [{ ...sweepAside, priority: '1204' }, 801502001],
      ],
      note: 'Первая фаза, сюжетный бой. В одиночной конечной волне лотосы отнимают ОН. До первой атаки по площади в бою до победы остаётся минимум 30% HP. Без внешней помощи Дань Хэна.',
    },
  ),
}
export function stepsOf(plan) {
  return [
    ...(plan.opening ?? []).flat(),
    ...plan.loop.flat(),
    ...(plan.second ? stepsOf(plan.second) : []),
    plan.support,
    plan.reaction,
    plan.retaliate,
    plan.sanction,
    ...(plan.alternatives ?? []),
  ]
    .filter(Boolean)
    .map((step) => (typeof step === 'number' ? { id: step } : step))
}
