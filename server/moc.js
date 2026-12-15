import { traits, specificResistances } from '../shared/opponent-profile.js'
import { knownAttack } from '../shared/attacks.js'
import season from './moc.json' with { type: 'json' }

// ConfigCharacter + ConfigAbility, see verify-moc and the limitations in README.
const notes = {
  3002020:
    'Торговец удачей при добивании выдаёт отряду 2 ОН за базовую атаку или периодический урон, 20 энергии за навык, бонус-атаку или духа, обе награды за сверхспособность.',
  5023010:
    'В бою до победы Источник делится дважды при наличии мест. При включённых атаках дочерние формы помогают друг другу.',
  2022010:
    'Солдат Мары может вернуться с 50% HP. Первый смертельный удар в таком случае не приносит энергии.',
  8033020: 'Маяк вступает в бой на 0 AV волны. Пока сохраняется заряд, союзники Маяка защищены от пробития.',
  3024020:
    'Сэм защищён до второго хода. В горении учитываются пять единиц Энергии плавления, расход HP и уязвимость при выходе. Атаки дают энергию и могут вызвать ответные удары. Для остановки после первого смертельного удара включите ограничение по выживанию.',
  3014020:
    'На второй полосе босс заполняет обычную энергию отряда. В бою до победы с атаками Мем выводит героев из боя до разрушения усыпальниц.',
  4034010:
    'Две полосы HP, на каждой 8 слоёв защиты. В режиме «Победить всех» с атаками учтены призывы, поглощение и потеря HP при восстановлении сосудов.',
  4044010:
    'Призывы Зандара действуют в режиме «Победить всех». Удары и Антиномия учитываются при включённых атаках. Порядок действий приближённый.',
  3024030:
    'Для Ужаса роя выберите «Победить всех», чтобы учитывать Репликацию генов, жуков и их влияние на босса.',
  4014020:
    'У носителя и боевого тела общие HP. Обе полосы учитываются на одной цели. Доступны удары Никадора, Слава и Тело титана. С копиями на второй полосе включаются Страх и поглощение. Интервал повторных призывов приблизительный. Заключение зависит от сопротивления и Славы.',
}
function position(raw, level, stageId) {
  const { id, spd, hp, bar, effectRes } = raw.body ?? raw
  const { name, rank, weak, res, initial, debuffs } = season.foes[id]
  const passive = traits(id, raw.id)
  return {
    id,
    phases: passive.nextPhase ? 2 : 1,
    foe: {
      name,
      ...(knownAttack(id) ? { attackId: id, attackGroup: 'hall' } : {}),
      ...(stageId === 30127112 && [1003010, 4034010].includes(id) ? { gluttony: true } : {}),
      ...(id === 3024030 ? { behavior: 'swarm', scriptAttack: raw.attack } : {}),
      ...passive,
      ...(id === 3024020 ? { behavior: 'sam', scriptAttack: raw.attack } : {}),
      ...(raw.id === 4014020 ? { copies: true, scriptAttack: raw.body.attack } : {}),
      level,
      spd,
      maxHp: hp,
      toughness: bar,
      effectRes,
      weak,
      res,
      elite: rank !== 'MinionLv2',
      ...(rank === 'LittleBoss' ? { boss: true } : {}),
      ...(initial !== 1 ? { initialAVRatio: initial } : {}),
      ...specificResistances(debuffs),
    },
  }
}

export const stages = season.waves.map(({ positions, ...wave }) => {
  const limits = [...new Set(positions.map(({ id }) => notes[id]).filter(Boolean))]
  if (wave.stageId === 30127112)
    limits.push(
      'Заражение Ненасытности II · в режиме «Победить всех» Лейтенанта и Похитителя нужно добить. Второй раз стойкость не восстанавливается.',
    )
  return {
    ...wave,
    mode: 'normal',
    notes: limits,
    positions: positions.map((p) => position(p, wave.level, wave.stageId)),
  }
})
