import { downloadCombat } from './portable'
import { eventActor, eventLabel } from './domain'
import { AttackComparison } from './attack-comparison'
import { AttackLedger } from './attack-energy'
import { hitLines, moveLines, rescueLine, burstName, incomingSummary, incomingNote } from './inbound-report'
import { recipientName } from './domain'
import { setAttackMode } from '../shared/attack-mode.js'
import { hasPlannedAttacks } from '../shared/attacks.js'
import { hasLegionAttacks, hasSamAttacks, hasSwarmAttacks } from '../shared/formation.js'
import { cycleEnds, firstLethal } from '../shared/objective.js'
import { useRef, useState, type ReactNode } from 'react'
import { Activity, ChevronDown, CircleHelp, Download, ArrowUpRight, Info } from 'lucide-react'
import {
  fmt,
  percent,
  actions,
  skills,
  stats,
  statValue,
  hero,
  teamColors,
  supportLabel,
  dreamWarning,
  lethalWarning,
  writeFile,
  type Report,
  type Catalog,
  type Profile,
  type Action,
  type IncomingDamage,
  type Factors,
} from './domain'
import { Avatar, Element, Modal, Notice, Segments } from './ui'

import { AhaSummary } from './aha'
import { BattleCurve } from './battle-curve'
import {
  attackTotals,
  CalculationNotice,
  BattleSummary,
  Contribution,
  type BattleSnapshot,
} from './battle-summary'
import './battle.css'
import { ActionStats } from './action-stats'
import { Trials } from './trials'
import { Goal } from './objective'
import { ObservationBook } from './observations'
const procNames: Record<string, string> = {
  'sw999:box': 'Ящик Волка за очко навыков',
  'sparxie:gift': 'Подарок Искры «Хи-хи»',
  'march:freeze': 'Заморозка Март 7',
  'jingliu:freeze': 'Заморозка Цзинлю',
  'gepard:freeze': 'Заморозка Гепарда',
  'yanqing:talent': 'Бонус-атака Яньцина',
  'yanqing:freeze': 'Заморозка Яньцина',
  'dan:slow': 'Замедление Дань Хэна',
  'dan:a4': 'Ускорение Дань Хэна',
  'misha:freeze': 'Заморозка Миши',
  'misha:e2': 'Снижение защиты Миши E2',
  'asta:burn': 'Горение Асты',
  'bronya:e1': 'Возврат очка навыка Брони E1',
  'ratio:talent': 'Бонус-атака Рацио',
  'ratio:res': 'Снижение сопротивления эффектам Рацио',
  'qingque:e4': 'Бонус-атака Цинцюэ E4',
  'sushang:stance': 'Стойка меча Сушан',
}
const factors = {
  base: 'Базовый урон',
  bonus: 'Бонус урона',
  crit: 'Критический множитель',
  def: 'Множитель защиты',
  res: 'Сопротивление',
  vulnerability: 'Уязвимость',
  toughness: 'Стойкость',
  rolls: 'Сегменты × цели',
  final: 'Итоговый бонус',
} satisfies Partial<Record<keyof Factors, string>>
function IncomingBreakdown({ d, saved }: { d: IncomingDamage; saved?: string }) {
  return (
    <small className="incoming-math">
      {d.diverted != null && <>В матрицу {fmt(d.diverted, 1)} · </>}
      {d.transferred != null && <>Из матрицы {fmt(d.transferred, 1)} · </>}
      До защиты {fmt(d.raw, 1)} × {fmt(d.defense, 4)}
      {d.mitigation !== 1 && <> × {fmt(d.mitigation, 4)} с эффектами</>}
      {d.fear && <> · учтён Страх +10%</>}
      {d.absorbed != null && (
        <>
          {' '}
          · щиты −{fmt(d.absorbed, 1)} ({fmt(d.shieldBefore!, 1)} → {fmt(d.shieldAfter!, 1)})
        </>
      )}
      {d.collective && (
        <>
          {' '}
          · из общего щита {fmt(d.collective.absorbed, 1)} ({fmt(d.collective.before, 1)} →{' '}
          {fmt(d.collective.after, 1)})
        </>
      )}
      {d.blocked != null && <> · Жемчуг −{fmt(d.blocked, 1)}</>}
      {' · '}Урон по HP {fmt(d.taken, 1)}
      {saved ? <strong> · {saved}</strong> : d.lethal && <strong className="bad"> · Недостаточно HP</strong>}
    </small>
  )
}
export function Receipt({ event, c, targets }: { event: Action; c: Catalog; targets?: Report['byTarget'] }) {
  const dot = event.burn ?? event.windShear ?? event.affliction
  return (
    <div className="receipt">
      {!event.incoming && !dot && event.focus != null && targets && targets.length > 1 && (
        <small>
          Основная цель · {event.focus + 1}
          {targets[event.focus]?.name ? ' · ' + targets[event.focus].name : ''}
        </small>
      )}
      {event.stageCharge != null && (
        <small>
          {event.action === 'turbulence' ? 'Ударов турбулентности · ' + event.hits.length + ' · ' : ''}Заряд
          после действия · {event.stageCharge} / 15
        </small>
      )}
      {event.ahaSpeed != null && (
        <small>
          {event.fixedMoment ? 'Дополнительный Момент' : 'Момент по шкале действий'} · скорость Ахи{' '}
          {fmt(event.ahaSpeed, 2)}
        </small>
      )}
      {event.warArmor && (
        <div className="factor-list">
          {event.warArmor.map(
            (n, i) =>
              n != null && (
                <span key={i}>
                  {event.maxArmor?.[i] === 12 ? 'Тело титана' : 'Боевая броня'} · цель {i + 1}
                  <b>
                    {n} / {event.maxArmor?.[i]}
                  </b>
                </span>
              ),
          )}
          {event.nikador === 5 && (
            <span>
              Зарядка Никадора<b>Слава · 1</b>
            </span>
          )}
          {event.titanBonus != null && (
            <span>
              Удар по отряду<b>{event.titanBonus ? 'Усилен на 20%' : 'Без усиления'}</b>
            </span>
          )}
          {!!event.glory && (
            <span>
              Слава · {event.glory}
              <b>
                Урон +{30 * event.glory}% · ВЭ +{10 * event.glory}%
              </b>
            </span>
          )}
          {event.titanEnergy?.map((t) => (
            <span key={t.charId}>
              Тело титана · {hero(c, t.charId).name}
              <b>Энергия +{fmt(t.amount, 2)}</b>
            </span>
          ))}
          {event.shattered?.map((target, j) => (
            <span key={target}>
              Задержка за разрушение · цель {target + 1}
              <b>{percent(event.armorDelays![j])}</b>
            </span>
          ))}
          {event.armorLoss?.map(({ position, amount }) => (
            <span key={'loss' + position}>
              Потеря HP за броню · цель {position + 1}
              <b>−{fmt(amount, 1)} HP</b>
            </span>
          ))}
          {event.armorEnergy != null && (
            <span>
              Получено энергии за броню<b>+{fmt(event.armorEnergy, 2)}</b>
            </span>
          )}
        </div>
      )}
      {event.memCharge != null && (
        <div className="factor-list">
          <span>
            Заряд Мемо после действия<b>{fmt(event.memCharge, 2)}%</b>
          </span>
          <span>
            Энергия для следующего 1%<b>{fmt(event.memCarry ?? 0, 4)} / 10</b>
          </span>
        </div>
      )}
      {event.swarm && (
        <div className="factor-list" data-testid="swarm-mode">
          {event.swarm.selected && (
            <span>
              Заклятый враг<b>{hero(c, event.swarm.selected).name}</b>
            </span>
          )}
          <span>
            Скорость босса<b>{fmt(event.swarm.spd, 2)}</b>
          </span>
          <span>
            Заряд<b>{event.swarm.charges} / 5</b>
          </span>
          <span>
            Коррозия<b>{fmt(event.swarm.corrosion, 1)} HP</b>
          </span>
          {event.swarm.healed != null && (
            <span>
              Лечение<b>+{fmt(event.swarm.healed, 1)} HP</b>
            </span>
          )}
          {event.swarm.open && (
            <span>
              Уязвимость босса<b>+50% до восстановления</b>
            </span>
          )}
          {event.swarm.enhanced && event.arrivals && (
            <span>
              Эффект пробития<b>+200 п. п. герою</b>
            </span>
          )}
        </div>
      )}
      {event.sam && (
        <div className="factor-list">
          <span>
            Сэм
            <b>
              {{ guard: 'Защищён', burning: 'Вторичное сгорание', open: 'Уязвимость +50%' }[event.sam.mode]}
            </b>
          </span>
          <span>
            Скорость босса<b>{fmt(event.sam.spd, 2)}</b>
          </span>
          {event.sam.mode === 'burning' && (
            <span>
              Энергия плавления<b>{event.sam.energy} / 5</b>
            </span>
          )}
          {event.sam.skills && (
            <span>
              Действия босса<b>{event.sam.skills.map((id) => '№' + id).join(' + ')}</b>
            </span>
          )}
          {!!event.sam.spent && (
            <span>
              Потрачено на атаку<b>{event.sam.spent} ОН</b>
            </span>
          )}
          {!!event.sam.cost && (
            <div>
              Потеря HP за горящие ОН<b>{fmt(event.sam.cost, 1)}</b>
            </div>
          )}
          {!!event.sam.fire && (
            <span>
              Добавочный огненный урон<b>{fmt(event.sam.fire, 1)}</b>
            </span>
          )}
          {event.sam.end && (
            <span>
              {event.sam.end === 'break' ? 'Стойкость пробита' : 'Энергия исчерпана'}
              <b>+{fmt(event.sam.restored!)} ОН отряду</b>
            </span>
          )}
          {!!event.sam.selfLoss && (
            <span>
              Босс потратил за бой<b>{fmt(event.sam.selfLoss, 1)} HP</b>
            </span>
          )}
        </div>
      )}
      {event.followerCost && (
        <div className="factor-list">
          <span>
            Действие<b>{event.followerCost.extra ? 'Повторное' : 'Обычное'}</b>
          </span>
          <span>
            Потеря вне урона<b>{fmt(event.followerCost.paid, 1)} HP</b>
          </span>
          <span>
            Осталось<b>{fmt(event.followerCost.hpLeft, 1)} HP</b>
          </span>
        </div>
      )}
      {event.arrivals && (
        <>
          {event.zandar && (
            <div className="factor-list" data-testid="zandar-mode">
              <span>
                Режим Зандара<b>{event.zandar.mode === 'disputation' ? 'Обсуждение' : 'Эволюция'}</b>
              </span>
              <span>
                {event.zandar.mode === 'disputation' ? 'Поражения и уход духов' : 'Призывы'}
                <b>
                  {event.zandar.count} / {event.zandar.threshold}
                </b>
              </span>
              <span>
                Уязвимость босса<b>+{fmt(event.zandar.vulnerability * 100)}%</b>
                {event.zandar.reload != null && (
                  <>
                    {' '}
                    · усилений <b>{event.zandar.reload}</b>
                  </>
                )}
              </span>
            </div>
          )}
          {event.leaving?.length ? (
            <small>Уход без награды · {event.leaving.map((n) => n + 1).join(', ')}</small>
          ) : null}
          <div className="factor-list">
            {event.arrivals.map((t) => (
              <span key={t.position}>
                {t.position + 1} · {t.name}
                <b>
                  {t.sharedWith != null
                    ? 'Общие HP с целью ' + (t.sharedWith + 1)
                    : fmt(t.hp - t.paid, 1) + ' HP'}{' '}
                  · {fmt(t.bar, 2)} стойкости
                </b>
              </span>
            ))}
          </div>
          {event.arrivals.some((t) => t.paid > 0) && (
            <small>При появлении теряют 40% максимума HP. Вклад отряда от этого не растёт.</small>
          )}
        </>
      )}
      {event.summon && (
        <>
          <strong>Копии героев</strong>
          {event.replaced?.length ? (
            <small>
              Старые копии на местах {event.replaced.map((n) => n + 1).join(', ')} исчезли без награды и
              потери HP босса.
            </small>
          ) : null}
          {event.fear && (
            <small>
              Дарованный раздором страх. Герой получает на 10% больше урона, пока жива его копия. Страх
              действует и при ударе после поглощения.
            </small>
          )}
          <small>
            Своя копия получает +100% к уязвимости от ударов героя и его духа. Пока она цела, герою доступно
            50% HP. При потере HP копии предел растёт без автоматического лечения. При смене фазы уцелевшие
            копии исчезают без награды.
          </small>
          <div className="factor-list">
            {event.summon.map(({ owner, position, hp }) => (
              <span key={position}>
                {position + 1} · {hero(c, owner).name}
                <b>{fmt(hp)} HP</b>
              </span>
            ))}
          </div>
        </>
      )}
      {event.hearse && (
        <>
          <strong>Поглощено копий · {event.hearse.absorbed.length}</strong>
          <small>
            Базовый урон по каждому герою · {percent(event.hearse.ratio, 0)} от его максимальных HP. Защита
            игнорируется. Щиты и эффекты учитываются.
          </small>
          <small>
            Поглощение не даёт награды за убийство. После удара Страх и ограничение на лечение снимаются.
            Получение Заключения проверяется для носителей метки в активном режиме.
          </small>
        </>
      )}
      {event.invasion && (
        <>
          <strong>Дополнительная шкала · {fmt(event.invasion.hp, 2)} HP</strong>
          <small>
            Урон сверх последней полосы · {fmt(event.invasion.overkill, 1)}. Избыток сгорает. Стойкость и
            эффекты сохраняются. Энергия за убийство появится только при добивании героем.
          </small>
          <small>
            Подавление снимает столько же HP, сколько и сам удар. Вклад каждого ограничен половиной
            оставшегося здоровья.
          </small>
        </>
      )}
      {event.phase && (
        <>
          <strong>Вторая полоса · {fmt(event.phase.hp)} HP</strong>
          <small>
            Сверх первой полосы · {fmt(event.phase.overkill, 1)}. Избыток не переносится. Энергии за победу
            нет.
          </small>
          {event.phase.kind === 'dream' && (
            <div className="factor-list">
              {event.phase.energy.map(({ charId, amount }) => (
                <span key={charId}>
                  {hero(c, charId).name}
                  <b>+{fmt(amount, 2)} энергии</b>
                </span>
              ))}
            </div>
          )}
        </>
      )}
      {event.defeat && (
        <>
          <strong>
            Позиция {(event.position ?? 0) + 1} · победа №{event.defeat.number}
          </strong>
          <small>
            Последнее попадание ·{' '}
            {burstName(event.defeat.code) ??
              (event.defeat.code === 'copy'
                ? 'Гибель копии'
                : event.defeat.code === 'armor'
                  ? 'Потеря HP из-за брони'
                  : (actions[event.defeat.code] ?? skills[event.defeat.type] ?? 'Дополнительный урон'))}
            {' · '}сверх HP {fmt(event.defeat.overkill, 1)}
          </small>
          <small>
            Энергия за победу · +{fmt(event.defeat.energy, 2)} с учётом восстановления, до ограничения ресурса
            и дополнительных эффектов.
          </small>
          {event.defeat.burst?.length ? (
            <>
              <strong>{burstName(event.defeat.burst[0].kind)}</strong>
              <small>
                Урон по противникам ·{' '}
                {fmt(
                  event.defeat.burst.reduce((n, t) => n + t.damage, 0),
                  2,
                )}
                . В урон отряда не входит. Потеря HP ограничена остатком цели.
              </small>
              <div className="factor-list" data-testid="burst-receipt">
                {event.defeat.burst.map((t) => (
                  <span key={t.position}>
                    {t.position + 1} · {targets?.[t.position]?.name ?? 'Цель'}
                    <b>
                      {t.damage > t.paid + 0.051 && fmt(t.damage, 1) + ' урона · '}−{fmt(t.paid, 1)} HP{' '}
                      {t.blocked && ' · барьер'}
                      {!!t.speed && ' · скорость +' + percent(t.speed)}
                      {!!t.bleed && ' · кровотечение ×' + t.bleed}
                      {!!t.bar && ' · −' + fmt(t.bar, 1) + ' стойкости'}{' '}
                      {!!t.defDown && ' · защита −' + percent(t.defDown)}
                      {!!t.stacks && ' · уязвимость +' + 10 * t.stacks + '%'}
                    </b>
                  </span>
                ))}
              </div>
            </>
          ) : null}
          {event.defeat.copy && <strong>Потеря HP босса · {fmt(event.defeat.copy.amount, 1)}</strong>}
          {!!event.leaving?.length && (
            <small>Уход без награды · {event.leaving.map((n) => n + 1).join(', ')}</small>
          )}
          {event.defeat.vesselLoss && (
            <strong>
              Сосуд · осталось слоёв защиты {event.defeat.vesselLoss.layers} · сила бедствий{' '}
              {event.defeat.vesselLoss.power}
              {event.defeat.vesselLoss.amount > 0
                ? ' · потеря HP босса ' + fmt(event.defeat.vesselLoss.amount, 1)
                : ''}
              {event.defeat.vesselLoss.restored ? ' · восстановлен' : ''}
            </strong>
          )}
          {event.defeat.archerLoss && (
            <strong>Потеря HP грифона · {fmt(event.defeat.archerLoss.amount, 1)}</strong>
          )}
          {event.defeat.lotusSP != null && <strong>Лотос Изобилия · +{event.defeat.lotusSP} ОН</strong>}
          {event.defeat.prize && (
            <>
              <strong>Приз Торговца удачей</strong>
              <small>Прибавка к ресурсам после ограничения максимумом</small>
              <div className="target-receipt">
                {event.defeat.prize.kind !== 'energy' && (
                  <span>
                    Отряду<b>+{event.defeat.prize.sp} ОН</b>
                  </span>
                )}
                {event.defeat.prize.energy.map(({ charId, amount }) => (
                  <span key={charId}>
                    {hero(c, charId).name}
                    <b>+{fmt(amount, 2)} энергии</b>
                  </span>
                ))}
                {event.defeat.prize.kind !== 'sp' && !event.defeat.prize.energy.length && (
                  <small>Нет героев с обычной энергией</small>
                )}
              </div>
            </>
          )}
        </>
      )}
      {event.targetBars ? (
        <div className="target-receipt">
          {event.targetBars.map(
            (bar, p) =>
              (!event.wave || !targets?.[p].wave || event.wave === targets[p].wave) && (
                <div key={p}>
                  <b>Цель {p + 1}</b>
                  {targets?.[p].name && <small>{targets[p].name}</small>}
                  <span>Урон {fmt(event.targetDamage![p], 1)}</span>
                  <small>
                    {bar > 0 ? 'Стойкость ' + fmt(bar, 2) : 'Пробита'}
                    {event.targetExo?.[p] ? ' · доп. ' + fmt(event.targetExo[p], 2) : ''}
                  </small>
                </div>
              ),
          )}
        </div>
      ) : (
        <p>
          Стойкость после действия · {event.broken ? 'пробита' : fmt(event.toughness, 2)}
          {event.exo ? ' · доп. стойкость ' + fmt(event.exo, 2) : ''}
        </p>
      )}
      {moveLines(c, event).map((line, i) => (
        <small key={i} className="incoming-math">
          {line}
        </small>
      ))}
      {event.targeting && (
        <>
          <strong>{event.targeting.path ? 'Шанс первого попадания' : 'Шанс стать основной целью'}</strong>
          <small>
            {
              {
                weighted: 'Чередование по весам',
                hpRatio: 'Наибольшая доля оставшегося HP',
                uniform: 'Равные шансы',
                draw: 'Случайный выбор',
                taunt: 'Провокация',
                territory: 'Территория Фаенона',
                nemesis: 'Заклятый враг',
                locked: 'Выбранная цель',
              }[event.targeting.reason]
            }{' '}
            · {recipientName(c, event.targeting.focus)}
          </small>
          {event.targeting.path && (
            <small data-testid="bounce-path">
              Порядок попаданий · {event.targeting.path.map((id) => recipientName(c, id)).join(' → ')}
            </small>
          )}
          <div className="target-receipt">
            {event.targeting.odds.map((t) => (
              <div key={t.charId}>
                <span>{recipientName(c, t.charId)}</span>
                <b>{percent(t.chance, 2)}</b>
              </div>
            ))}
          </div>
        </>
      )}
      {dot && (
        <div className="inline wrap">
          <strong>{dot.healed ? '+' + fmt(dot.healed, 1) : '−' + fmt(dot.amount, 1)} HP</strong>
          {dot.trigger != null && <small>Подрыв · {percent(dot.trigger)}</small>}
          {event.windShear && <small>Слоёв · {event.windShear.stacks}</small>}
          <small>
            {percent(dot.before, 2)} → {percent(dot.after, 2)}
          </small>
          <small>Осталось ходов · {dot.left}</small>
        </div>
      )}
      {dot?.incoming?.map((h) => (
        <div key={h.charId} className="inline wrap">
          <strong>{recipientName(c, h.charId)}</strong>
          <small>
            HP {percent(h.hpBefore, 2)} → {percent(h.hpAfter, 2)}
          </small>
          <IncomingBreakdown d={h.damage} saved={h.rescue && rescueLine(c, h.rescue)} />
        </div>
      ))}
      {event.incoming?.map((h) => (
        <div className="inline wrap" key={h.charId}>
          <Avatar size={30} id={h.owner ?? h.charId} />
          <strong>{recipientName(c, h.charId)}</strong>
          {h.indirect ? (
            <small>Только матрица</small>
          ) : event.targeting?.path ? (
            <small>Попаданий · {event.targeting.path.filter((id) => id === h.charId).length}</small>
          ) : (
            event.targeting && <small>{h.charId === event.targeting.focus ? 'Основная цель' : 'Сосед'}</small>
          )}
          <small>
            HP {percent(h.hpBefore, 2)} → {percent(h.hpAfter, 2)}
          </small>
          <small>
            {h.regeneration?.special ? 'Особый ресурс' : 'Энергия'} {fmt(h.energyBefore, 2)} →{' '}
            {fmt(h.energyAfter, 2)}
          </small>
          {hitLines(c, h).map((line, i) => (
            <small className="incoming-math" key={i}>
              {line}
            </small>
          ))}
          {h.damage && <IncomingBreakdown d={h.damage} saved={h.rescue && rescueLine(c, h.rescue)} />}
          {h.windShear && (
            <small>
              Выветривание · {percent(h.windShear.chance, 2)} ·{' '}
              {h.windShear.success ? '3 хода' : 'сопротивление'} · слоёв · {h.windShear.stacks}
            </small>
          )}
          {h.burn && (
            <small>
              Горение · {percent(h.burn.chance, 2)} · {h.burn.success ? '3 хода' : 'сопротивление'}
            </small>
          )}
        </div>
      ))}
      {event.heals?.map((h, i) => (
        <div key={i} className="inline wrap" data-testid="heal-receipt">
          <strong>
            {hero(c, h.source).name}
            {(h.target !== h.source || h.memo) && ' → ' + (h.memo ? 'дух · ' : '') + hero(c, h.target).name}
          </strong>
          <b className="good">Лечение +{fmt(h.healing, 2)}</b>
          <small>
            HP {fmt(h.before, 2)} → {fmt(h.after, 2)} из {fmt(h.max, 3)}
          </small>
          {h.healing - h.restored > 0.005 && (
            <small>
              Восстановлено {fmt(h.restored, 2)} HP · избыток {fmt(h.healing - h.restored, 2)}
            </small>
          )}
        </div>
      ))}
      <ActionStats event={event} c={c} />
      {event.checks?.map(({ kind, chance, success }, i) => (
        <div key={i} className="inline wrap spread">
          <small>
            {procNames[kind] ?? (/[а-яё]/i.test(kind) ? kind : 'Случайный эффект')} · {percent(chance, 2)}
          </small>
          <b className={success ? 'good' : 'muted'}>{success ? 'Успех' : 'Не сработало'}</b>
        </div>
      ))}
      {event.hits.map((hit, i) => (
        <div key={i}>
          <div className="inline wrap">
            {hit.element && <Element id={hit.element} />}
            <strong>
              {hit.charId && hit.charId !== event.charId ? hero(c, hit.charId).name + ' · ' : ''}
              {hit.memo && hit.type !== 'memo' && 'Дух памяти · '}
              {hit.partial
                ? 'Промежуточная полоса'
                : hit.exo
                  ? 'Пробитие доп. стойкости'
                  : skills[hit.type] || 'Другое'}{' '}
              · {fmt(hit.damage, 1)}
            </strong>
            {hit.positions && (
              <small>
                {hit.positions.length > 1 ? 'Цели ' : 'Цель '}
                {hit.positions.map((p) => p + 1).join(', ')}
              </small>
            )}
            {hit.factors && hit.factors.chance > 0 && (
              <small>
                Крит. шанс {percent(hit.factors.chance)} · Крит. урон {percent(hit.factors.critDmg)}
              </small>
            )}
          </div>
          {hit.factors && (
            <div className="factor-list">
              {(Object.keys(factors) as (keyof typeof factors)[])
                .filter((k) => k !== 'final' || hit.factors?.final !== 1)
                .map((k) => (
                  <span key={k}>
                    {factors[k]}
                    <b>
                      {k === 'base' ? '' : '×'}
                      {fmt(hit.factors![k], 4)}
                    </b>
                  </span>
                ))}
            </div>
          )}
          {hit.factors?.critWeights && (
            <small>
              Доли ударов с отдельной проверкой крита ·{' '}
              {hit.factors.critWeights.map((n) => percent(n, 1)).join(' / ')}
            </small>
          )}
          {hit.factors?.critCount != null && (
            <small>
              Критических попаданий · {hit.factors.critCount} из{' '}
              {hit.factors.critWeights?.length ?? hit.factors.rolls}
            </small>
          )}
          {hit.factors?.critRates && (
            <small>
              Шанс крита по попаданиям · {hit.factors.critRates.map((n) => percent(n, 1)).join(' / ')}
            </small>
          )}
          {hit.factors?.critDamages && (
            <small>
              Крит. урон по попаданиям · {hit.factors.critDamages.map((n) => percent(n, 1)).join(' / ')}
            </small>
          )}
        </div>
      ))}
      {event.hits.length > 0 && (
        <small>Отдельные удары могут быть объединены. Для группы целей показаны взвешенные множители.</small>
      )}
      {event.incoming && (
        <small>
          На шкале показаны значения до и сразу после попадания. Если ответные действия изменили запас
          энергии, приведён и итог до следующей сверхспособности. Особые ресурсы показаны в собственных
          единицах.
        </small>
      )}
    </div>
  )
}
function EventRow({
  targets,
  event,
  c,
  children,
  check,
}: {
  event: Action
  c: Catalog
  children: ReactNode
  targets: Report['byTarget']
  check: () => void
}) {
  // A long report can have hundreds of detailed receipts. Only render the
  // tables for rows the player actually opened.
  const [open, toggle] = useState(false)
  return (
    <details onToggle={(e) => toggle(e.currentTarget.open)}>
      <summary className="event" data-testid={event.hits.some((h) => h.factors) ? 'hit-detail' : undefined}>
        {children}
      </summary>
      {open && (
        <>
          <Receipt event={event} c={c} targets={targets} />
          <button className="link check-action" onClick={check}>
            Сверить это действие
          </button>
        </>
      )}
    </details>
  )
}
function Timeline({ r, c, p, incoming = false }: { r: Report; c: Catalog; p: Profile; incoming?: boolean }) {
  const [wave, setWave] = useState('')
  const [who, setWho] = useState(incoming ? 'incoming' : '')
  const [cycle, setCycle] = useState('')
  const [checking, setChecking] = useState<number | null>(null)
  const matches = (e: Action) =>
    (!wave || !p.enemy.nextWave || Number(wave) === e.wave) &&
    (!who ||
      (who === 'minions' &&
        (e.arrivals ||
          e.defeat?.minion ||
          e.swarm?.enhanced ||
          e.swarm?.open ||
          e.windShear ||
          e.followerCost)) ||
      (who === 'stage' && (e.action === 'turbulence' || e.defeat?.code === 'turbulence')) ||
      e.charId === who ||
      (who === 'incoming' &&
        (e.incoming ||
          e.enemyMove ||
          e.hype ||
          e.duel ||
          e.corrosion ||
          e.action === 'enemy' ||
          e.dream ||
          e.environment ||
          e.expired ||
          e.defeat?.awakened ||
          e.burn ||
          e.windShear ||
          e.affliction)) ||
      e.incoming?.some((t) => t.charId === who || t.owner === who) ||
      e.duel?.charId === who ||
      e.enemyMove?.afflicted?.some((t) => t.charId === who || t.owner === who) ||
      (e.burn ?? e.windShear ?? e.affliction)?.incoming?.some((t) => t.charId === who || t.owner === who) ||
      e.summon?.some((t) => t.owner === who) ||
      e.phase?.energy.some((t) => t.charId === who) ||
      e.hits.some((t) => t.charId === who)) &&
    (cycle === '' || e.cycle === Number(cycle))
  return (
    <div>
      <div className="inline spread wrap check-head">
        <small>Есть число из боя?</small>
        <button
          className="link"
          disabled={!r.timeline.some(matches)}
          onClick={() => {
            const first = r.timeline.findIndex(
              (e) =>
                matches(e) && (who === 'incoming' ? e.incoming?.some((h) => h.regeneration) : e.damage > 0),
            )
            setChecking(first < 0 ? r.timeline.findIndex(matches) : first)
          }}
        >
          Сверить с игрой
        </button>
      </div>
      {checking != null && (
        <ObservationBook
          c={c}
          p={p}
          report={r}
          start={checking}
          close={() => setChecking(null)}
          receipt={(event) => <Receipt c={c} event={event} />}
        />
      )}
      <div className="inline wrap filters">
        {p.enemy.nextWave && (
          <select aria-label="Фильтр волны" value={wave} onChange={(e) => setWave(e.target.value)}>
            <option value="">Обе волны</option>
            <option value="1">Волна 1</option>
            <option value="2">Волна 2</option>
          </select>
        )}
        <select aria-label="Фильтр героя" value={who} onChange={(e) => setWho(e.target.value)}>
          <option value="">Все участники</option>
          <option value="incoming">Действия противников</option>
          {r.reinforcements?.minionDamage != null && <option value="minions">Призывы и смена режима</option>}
          {r.turbulence && <option value="stage">Турбулентность памяти</option>}
          {r.byMember.map((m) => (
            <option key={m.charId} value={m.charId}>
              {hero(c, m.charId).name}
            </option>
          ))}
        </select>
        <select aria-label="Фильтр цикла" value={cycle} onChange={(e) => setCycle(e.target.value)}>
          <option value="">Все циклы</option>
          {r.cycles.map((_, i) => (
            <option key={i} value={i}>
              Цикл {i + 1}
            </option>
          ))}
        </select>
      </div>
      {r.timeline.some((e) => e.incoming) && (
        <small>{incomingNote} Раскройте строку для разбивки по целям.</small>
      )}
      <div className="timeline scroll">
        <div className="event head">
          <span>AV</span>
          <span>Действие</span>
          <span>Очки навыков</span>
          <span>Энергия</span>
          <span>Урон</span>
        </div>
        {r.timeline.map((e, i) => {
          if (!matches(e)) return null
          const expand =
            e.stageCharge != null ||
            !!e.warArmor ||
            e.memCharge != null ||
            !!e.defeat ||
            !!e.invasion ||
            !!e.phase ||
            !!e.arrivals ||
            !!e.summon ||
            !!e.sam ||
            !!e.swarm ||
            !!e.followerCost ||
            !!e.ahaSpeed ||
            e.hits.length > 0 ||
            !!e.incoming ||
            !!e.enemyMove ||
            !!e.duel ||
            !!e.corrosion ||
            !!e.rebirth ||
            !!e.hype ||
            !!e.lycan ||
            !!e.devour ||
            !!e.brood ||
            !!e.beacon ||
            !!e.environment ||
            !!e.antinomy ||
            !!e.affliction ||
            !!e.expired ||
            !!e.lifted ||
            !!e.dream ||
            !!e.burn ||
            !!e.windShear ||
            !!e.snapshot ||
            !!e.checks?.length ||
            !!e.targetBars
          const label = eventLabel(e)
          const { credited, taken } = incomingSummary(e)
          const victory = e.duel?.kind === 'won' || e.duel?.kind === 'break'
          const line = (
            <>
              <span>{fmt(e.av, 2)}</span>
              <span>
                {e.charId && <Avatar id={e.charId} size={30} />}
                <span>
                  <b>{eventActor(c, r, e)}</b>
                  <small>
                    {label}
                    {e.defeat
                      ? ' · позиция ' + ((e.position ?? 0) + 1) + ' · +' + fmt(e.defeat.energy, 2) + ' эн.'
                      : ''}
                    {e.defeat?.code === 'armor' ? ' · от брони' : ''}
                    {e.defeat?.minion ? ' · прислужник' : ''}
                    {e.defeat?.burst?.length
                      ? ' · ' + burstName(e.defeat.burst[0].kind).toLocaleLowerCase('ru')
                      : ''}
                    {e.defeat?.code === 'sting' || e.defeat?.code === 'fish' ? ' · от взрыва' : ''}
                    {e.zandar?.switched ? ' · уязвимость +' + fmt(e.zandar.vulnerability * 100) + '%' : ''}
                    {e.defeat?.copy ? ' · копия' : ''}
                    {e.defeat?.code === 'copy' ? ' · от гибели копии' : ''}
                    {e.defeat?.prize ? ' · приз Торговца' : ''}
                    {e.sam?.end
                      ? ' · Сгорание снято'
                      : e.sam?.spent
                        ? ' · Плавление ' + e.sam.energy + '/5'
                        : ''}
                    {e.titanEnergy
                      ? ' · Тело титана разрушено'
                      : e.shattered?.length
                        ? ' · броня разрушена'
                        : ''}
                    {e.resurgence ? ' · дополнительный ход' : ''}
                    {victory ? ' · Дуэль выиграна' : e.duel?.kind === 'lost' ? ' · Дуэль проиграна' : ''}
                    {e.fear ? ' · Дарованный раздором страх' : ''}
                    {e.action === 'turbulence' ? ' · ' + e.hits.length + ' уд.' : ''}
                    {e.targetBars &&
                    e.action !== 'wave' &&
                    !e.defeat &&
                    !e.invasion &&
                    !e.phase &&
                    !e.summon &&
                    !e.arrivals &&
                    !e.charId &&
                    e.action !== 'AHA' &&
                    e.action !== 'turbulence'
                      ? (e.incoming ? ' · позиция ' : ' · цель ') + ((e.position ?? 0) + 1)
                      : ''}
                    {e.incoming && e.action !== 'enemy' ? ' · атака' : ''}
                    {e.frozen ? ' · заморозка' : e.controlled ? ' · контроль' : ''}
                    {e.skillName && e.skillName !== label ? ' · ' + e.skillName : ''}
                    {e.punchline != null && ' · Юмор ' + fmt(e.punchline, 1)}
                    {e.volley && (
                      <>
                        {e.volley.last >= e.volley.first &&
                          ' · отскоки ' + e.volley.first + '–' + e.volley.last}
                        {e.volley.boxes > 0 && ' · ящики ' + e.volley.boxes}
                        {e.volley.final ? ' · финальный удар' : ' · серия прервана'}
                      </>
                    )}
                  </small>
                </span>
              </span>
              <span title="Очки навыков">{e.sp}</span>
              <span
                className={credited != null ? 'received-credit' : undefined}
                title={credited != null ? 'Прямая энергия всего отряда за удар до реакций' : undefined}
              >
                {credited != null
                  ? '+' + fmt(credited, 2)
                  : e.charId && e.energy != null
                    ? fmt(e.energy, 1)
                    : '—'}
              </span>
              <span
                className={taken != null ? 'received-damage' : undefined}
                title={taken != null ? 'Прямой урон по HP отряда после защиты и щитов' : undefined}
              >
                {taken != null ? (taken ? '−' + fmt(taken) : '0') : e.damage ? fmt(e.damage) : '—'}
                {expand && <ChevronDown size={13} />}
              </span>
            </>
          )
          return expand ? (
            <EventRow targets={r.byTarget} key={i} event={e} c={c} check={() => setChecking(i)}>
              {line}
            </EventRow>
          ) : (
            <div key={i} className="event">
              {line}
            </div>
          )
        })}
        {!r.timeline.some(matches) && <p>Действий с такими условиями нет.</p>}
      </div>
    </div>
  )
}
function Meter({ fraction, color }: { fraction: number; color: string }) {
  return (
    <div className="meter">
      <span style={{ backgroundColor: color, width: Math.min(100, fraction * 100) + '%' }} />
    </div>
  )
}
function Breakdown({ r, c }: { r: Report; c: Catalog }) {
  const ends = cycleEnds(r.cycles.length, r.transition)
  const [mode, setMode] = useState<'member' | 'type' | 'cycle' | 'targets'>('member')
  return (
    <>
      <div className="section-heading">
        <h3>Вклад в урон</h3>
        <Segments
          value={mode}
          choices={{ member: 'Герои', type: 'Типы', cycle: 'Циклы', targets: 'Цели' }}
          onChange={setMode}
        />
      </div>
      {mode === 'targets'
        ? r.byTarget.map(
            ({
              position: i,
              name,
              damage,
              breaks,
              hpLeft,
              selfLoss,
              healed,
              phase,
              invasion,
              defeats,
              effective,
              overkill,
              debt,
              wave,
              waiting,
              copy,
              minion,
              sharedWith,
              storyBlocked,
            }) => {
              if (minion && waiting) return null
              const fraction = damage / (r.total || 1)
              return (
                <div key={i} className="other-meter target-meter" data-testid="target-row">
                  <div className="inline spread wrap">
                    <b>
                      {wave && 'Волна ' + wave + ' · '}
                      {i + 1} · {name ?? (i === 0 ? 'Основная' : i <= 2 ? 'Соседняя' : 'Дальняя')}
                    </b>
                    <span className="num">
                      {fmt(damage)} <em>{percent(fraction)}</em>
                    </span>
                  </div>
                  <Meter
                    color={i === 0 ? teamColors[0] : i <= 2 ? teamColors[1] : teamColors[2]}
                    fraction={fraction}
                  />
                  <small>
                    {waiting ? 'Не вступил в бой' : 'Пробития · ' + breaks}
                    {defeats != null
                      ? ' · Побеждено ' +
                        defeats +
                        ' · Снято HP ' +
                        fmt(effective!) +
                        ' · Сверх HP ' +
                        fmt(overkill!)
                      : ''}
                    {phase && !waiting ? ' · Фаза ' + phase + ' из 2' : ''}
                    {hpLeft != null ? (phase ? ' · На полосе HP ' : ' · Осталось HP ') + fmt(hpLeft) : ''}
                  </small>
                  {!!storyBlocked && (
                    <small>
                      Из общего избытка сюжетная защита удержала {fmt(storyBlocked, 1)} ед. урона. До первой
                      атаки босса по площади оставалось минимум 30% HP.
                    </small>
                  )}
                  {sharedWith != null && (
                    <small>Общие HP с целью {sharedWith + 1} · урон входит в результат по боссу</small>
                  )}
                  {minion && sharedWith == null && (
                    <small>
                      {minion.kind === 'joy' ? 'Форма Источника · максимум' : 'Прислужник · суммарно'}{' '}
                      {fmt(minion.spawnHP)} HP при появлении
                      {minion.dismissedHP > 0
                        ? ' · Ушло без награды ' + fmt(minion.dismissedHP, 1) + ' HP'
                        : ''}
                    </small>
                  )}
                  {copy && (
                    <small>
                      {hero(c, copy.owner).name}
                      {!waiting ? ' · Фаза ' + copy.phase : ''}
                      {copy.dismissed ? ' · Снята без награды' : ''}
                    </small>
                  )}
                  {invasion && (
                    <small>
                      Ненасытность II · шкала {fmt(invasion.hp, 2)} HP · подавление{' '}
                      {fmt(invasion.suppressed, 1)} HP
                    </small>
                  )}
                  {!!healed && <small>Восстановлено · {fmt(healed, 1)} HP</small>}
                  {!!selfLoss && (
                    <small>
                      Потеря вне урона · {fmt(selfLoss, 1)} HP
                      {invasion?.suppressed ? ' с учётом подавления' : ''}
                    </small>
                  )}
                  {debt && (
                    <small>
                      Долг Радости · занято {fmt(debt.occupied, 1)} HP
                      {debt.entryLoss > 0 &&
                        ' · При появлении потеряно ' +
                          fmt(debt.entryLoss, 1) +
                          ' HP' +
                          (defeats && !r.reinforcements?.finite ? ' за все выходы' : '')}
                    </small>
                  )}
                </div>
              )
            },
          )
        : mode === 'member'
          ? r.byMember.map((m, i) => (
              <div key={m.charId} className="member-meter">
                <Avatar id={m.charId} size={36} />
                <div>
                  <div className="inline spread">
                    <b>{hero(c, m.charId).name}</b>
                    <span className="num">
                      {fmt(m.damage)} <em>{percent(m.share)}</em>
                    </span>
                  </div>
                  <Meter color={teamColors[i]} fraction={m.share} />
                </div>
              </div>
            ))
          : (mode === 'type'
              ? Object.entries(r.byType)
                  .filter(([, x]) => x > 0)
                  .sort((a, b) => b[1] - a[1])
                  .map(([k, v]) => [skills[k] || 'Прочее', v] as const)
              : r.cycles.map(
                  (v, i) =>
                    ['Цикл ' + (i + 1) + ' · ' + fmt(ends[i] - (ends[i - 1] ?? 0), 2) + ' AV', v] as const,
                )
            ).map(([k, v], i) => (
              <div className="other-meter" key={k}>
                <div className="inline spread">
                  <b>{k}</b>
                  <span className="num">
                    {fmt(v)} <em>{percent(v / (r.total || 1))}</em>
                  </span>
                </div>
                <Meter color={teamColors[i % 4]} fraction={v / (r.total || 1)} />
              </div>
            ))}
      {mode === 'member' && r.turbulence && (
        <div className="other-meter">
          <div className="inline spread">
            <b>Эхо тьмы · {r.turbulence.hits} уд.</b>
            <span className="num">
              {fmt(r.turbulence.damage)} <em>{percent(r.turbulence.share)}</em>
            </span>
          </div>
          <Meter color="var(--gravel)" fraction={r.turbulence.share} />
        </div>
      )}
      {mode === 'member' && <AttackLedger c={c} rows={r.byMember} />}
      {r.total === 0 && (
        <Notice>За выбранное время отряд не нанёс урон. Проверьте скорость, стратегию и таланты.</Notice>
      )}
    </>
  )
}
function Rotation({ r, c }: { r: Report; c: Catalog }) {
  return (
    <>
      <h3>Последовательность действий</h3>
      <p>
        А — базовая атака, E — навык, {r.rotation['1102']?.includes('E*') && 'E* — бесплатный навык Зеле, '}Q
        — сверхспособность, F — бонус-атака, M — действие духа, X — навык Радости, AS — помощь, + — усиление.
      </p>
      {r.byMember.map((m) => (
        <div key={m.charId} className="rotation">
          <Avatar id={m.charId} size={36} />
          <div>
            <b>{hero(c, m.charId).name}</b>
            {m.support && <small className="resource">{supportLabel(c, m.support)}</small>}
            <small className="resource">
              {m.resource.special ? 'Особый ресурс' : 'Энергия'} · цена {fmt(m.resource.cost, 1)}
              {m.resource.nextCost ? ' / затем ' + fmt(m.resource.nextCost, 1) : ''} ·{' '}
              {m.resource.max == null ? 'без лимита' : 'лимит ' + fmt(m.resource.max, 1)}
            </small>
            <div>
              {r.rotation[m.charId].split(' ').map((a, j) => (
                <span className={'token ' + a[0]} key={j} title={actions[a]}>
                  {a || '—'}
                </span>
              ))}
            </div>
          </div>
        </div>
      ))}
      {r.search.expanded !== undefined && (
        <p>
          Поиск рассмотрел {fmt(r.search.expanded)} переходов.
          {!!r.search.fixedPriorities && (
            <>
              {' '}
              Проверено сочетаний приоритетов · {r.search.fixedPriorities}. При приоритете навыка у всех
              героев на авто отряд нанёс бы {fmt(r.search.baseline_skillFirst ?? 0)}, при приоритете базовой
              атаки — {fmt(r.search.baseline_basicOnly ?? 0)}.
              {r.search.priorities && (
                <>
                  {' '}
                  Выбранные приоритеты по порядку отряда ·{' '}
                  {r.search.priorities
                    .map((x) => (x === 'A' ? 'базовая' : x === 'E' ? 'навык' : 'вручную'))
                    .join(' / ')}
                  .
                </>
              )}
            </>
          )}{' '}
          Явно заданные стратегии сохраняются.
        </p>
      )}
      <Defense r={r} c={c} />
      <h3>Характеристики до боя</h3>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              <th>Герой</th>
              {(['hp', 'atk', 'def', 'spd', 'critRate', 'critDmg', 'breakEffect', 'elementDmg'] as const).map(
                (k) => (
                  <th key={k}>{stats[k]}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {r.panels.map((p, i) => (
              <tr key={i}>
                <td>{hero(c, r.byMember[i].charId).name}</td>
                {(
                  ['hp', 'atk', 'def', 'spd', 'critRate', 'critDmg', 'breakEffect', 'elementDmg'] as const
                ).map((k) => (
                  <td key={k}>{statValue(k, p[k])}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  )
}
function Defense({ r, c }: { r: Report; c: Catalog }) {
  return (
    <>
      {r.byMember.some((m) => m.received) && (
        <>
          <h3>Входящий урон</h3>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Герой</th>
                  <th>До защиты</th>
                  <th>Щиты</th>
                  {r.byMember.some((x) => x.received?.blocked) && <th>Жемчуг</th>}
                  <th>Урон по HP</th>
                  <th>Не хватило HP</th>
                </tr>
              </thead>
              <tbody>
                {r.byMember.map((m) => (
                  <tr key={m.charId}>
                    <td>{hero(c, m.charId).name}</td>
                    <td>{fmt(m.received?.raw ?? 0)}</td>
                    <td>{fmt(m.received?.absorbed ?? 0)}</td>
                    {r.byMember.some((x) => x.received?.blocked) && <td>{fmt(m.received?.blocked ?? 0)}</td>}
                    <td>{fmt(m.received?.taken ?? 0)}</td>
                    <td>
                      {m.received?.firstLethal != null ? (
                        <strong className="danger">{fmt(m.received.firstLethal, 2)} AV</strong>
                      ) : (
                        '—'
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            «До защиты» — доля удара после перераспределения. «Щиты» — сколько они поглотили. В урон по HP
            включён избыток сверх остатка. Указано первое попадание, после которого герою не хватило HP с
            учётом доступных спасений.
            {r.stoppedAt != null ? ' Расчёт остановлен на этом ударе.' : ''}
          </p>
        </>
      )}
      {r.byMember.some((m) => m.healing || m.hpRatio < 1 || m.initialHpRatio != null) && (
        <>
          <h3>HP и лечение</h3>
          <div className="scroll">
            <table data-testid="opening-hp">
              <thead>
                <tr>
                  <th>Герой</th>
                  {r.byMember[0]?.initialHpRatio != null && (
                    <>
                      <th>На старте</th>
                      <th>После входа</th>
                    </>
                  )}
                  <th>HP в конце</th>
                  <th>Лечение</th>
                  <th>Восстановлено</th>
                </tr>
              </thead>
              <tbody>
                {r.byMember.map((m) => (
                  <tr key={m.charId}>
                    <td>{hero(c, m.charId).name}</td>
                    {m.initialHpRatio != null && (
                      <>
                        <td>{percent(m.initialHpRatio, 2)}</td>
                        <td>{percent(m.openingHpRatio!, 2)}</td>
                      </>
                    )}
                    <td>
                      {percent(m.hpRatio, 2)}
                      {m.hpLimit != null && <small> · предел {percent(m.hpLimit, 2)}</small>}
                    </td>
                    <td>{fmt(m.healing)}</td>
                    <td>{fmt(m.restored)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            Лечение показано по источнику. Восстановлено — сколько HP вернулось целям в пределах их максимума.
            Учитываются только поддерживаемые эффекты, без оценки выживаемости.
          </p>
        </>
      )}
    </>
  )
}

export function Replay({
  c,
  p,
  fight,
  close,
  title,
}: {
  c: Catalog
  p: Profile
  fight: Report
  close: () => void
  title?: string
}) {
  const number = (fight.search.index ?? 0) + 1
  const lethal = firstLethal(fight.byMember)
  return (
    <Modal title={title ?? 'Бой №' + number} close={close} wide>
      <div className="modal-content prose">
        <div className="inline spread wrap">
          <b className="num">{fmt(fight.total, 2)} урона</b>
          <div className="inline wrap">
            <button
              className="ghost"
              aria-label="Скачать попытку HTML"
              onClick={() => downloadCombat(c, p, fight)}
            >
              <Download />
              HTML
            </button>
            <button
              className="ghost"
              aria-label="Скачать попытку JSON"
              onClick={() => writeFile('railcraft-attempt-' + number, { profile: p, report: fight })}
            >
              <Download />
              JSON
            </button>
          </div>
        </div>
        <small>
          Начальное число {fight.search.seed} · Замен автоматических действий {fight.search.fallback}
        </small>
        {fight.dreamWipe != null && <Notice alert>{dreamWarning(fight.dreamWipe)}</Notice>}
        {lethal && <Notice alert>{lethalWarning(c, lethal, fight.stoppedAt)}</Notice>}
        <Goal r={fight} target={p.battle.targetDamage} />
        <Breakdown r={fight} c={c} />
        <h3>Хронология</h3>
        <Timeline r={fight} c={c} p={p} />
        <Rotation r={fight} c={c} />

        {fight.warnings.map((w, i) => (
          <p key={i}>{w}</p>
        ))}
      </div>
    </Modal>
  )
}

type ResultsProps = BattleSnapshot & {
  c: Catalog
  load: (profile: Profile) => void
  current: Profile
  previous?: BattleSnapshot
  busy: boolean
  stale: boolean
  demo: boolean
  undo: () => void
  calculate: () => void
  improve: (slot: number) => void
  heroes: () => void
  save: () => void
  help: () => void
}

const tabs = {
  summary: 'Итог',
  timeline: 'Журнал',
  rotation: 'Ротация',
  defense: 'Защита и HP',
  trials: 'Серия боёв',
}
type View = keyof typeof tabs

export function Results({
  r,
  p,
  c,
  load,
  current,
  previous,
  busy,
  stale,
  demo,
  undo,
  calculate,
  improve,
  heroes,
  save,
  help,
}: ResultsProps) {
  const [tab, setTab] = useState<View>('summary')
  const navigation = useRef<HTMLElement>(null)
  const summary = useRef<HTMLDivElement>(null)
  const [jump, setJump] = useState(0)
  const { attacks, credits } = attackTotals(r)
  function show(view: View, incoming = false) {
    setTab(view)
    setJump((n) => (incoming ? n + 1 : 0))
    requestAnimationFrame(() => {
      if (view === 'summary') {
        summary.current?.focus({ preventScroll: true })
        window.scrollTo(0, 0)
        return
      }
      const selected = navigation.current?.querySelector<HTMLButtonElement>('button[aria-pressed="true"]')
      selected?.focus({ preventScroll: true })
      navigation.current?.scrollIntoView({ block: 'start' })
    })
  }
  function inspectAttacks() {
    show('timeline', true)
  }
  const upgrade = !p.enemy.attacks && !p.enemy.incoming && setAttackMode(p.enemy, c, 'auto')
  const mc = r.critSample
  const lead = r.byMember.reduce((a, b) => (a.damage >= b.damage ? a : b))
  const slot = Math.max(
    0,
    current.team.findIndex((m) => m.charId === lead.charId),
  )
  const subject = hero(c, current.team[slot].charId).name
  const analysis = tab !== 'summary'
  return (
    <div className={'results' + (analysis ? ' analysis' : '')}>
      <nav className="report-nav" ref={navigation} aria-label="Разбор боя">
        {(Object.keys(tabs) as View[]).map((key) => (
          <button key={key} aria-pressed={tab === key} onClick={() => show(key)}>
            {tabs[key]}
          </button>
        ))}
        {demo && (
          <span>
            Демо-отряд.{' '}
            <button onClick={heroes} className="link">
              Загрузить своих героев →
            </button>
          </span>
        )}
      </nav>
      <div className="battle-lead" tabIndex={-1} ref={summary}>
        <CalculationNotice
          p={p}
          r={r}
          current={current}
          previous={previous}
          stale={stale}
          busy={busy}
          calculate={calculate}
          undo={undo}
        />
        <BattleSummary
          r={r}
          c={c}
          p={p}
          inactive={busy || stale}
          compact={analysis}
          defense={() => show('defense')}
          inspect={inspectAttacks}
        />
        {upgrade && hasPlannedAttacks(upgrade) && (
          <Notice>
            Это сохранение использует прежние правила боя. Для противников доступны сценарии атак.{' '}
            <button className="link" disabled={stale} onClick={() => load({ ...p, enemy: upgrade })}>
              Включить атаки и пересчитать
            </button>
          </Notice>
        )}
        <Goal r={r} target={p.battle.targetDamage} />
        <AhaSummary r={r} />
      </div>
      {tab === 'summary' && (
        <>
          <div className="battle-charts">
            <BattleCurve key={JSON.stringify(p)} r={r} p={p} c={c} />
            <Contribution r={r} c={c} rotation={() => show('rotation')} />
          </div>
          <nav className="battle-next" aria-label="Что дальше">
            <button
              className="to-graph"
              onClick={() => {
                const el = document.getElementById('battle-plot')
                el?.focus({ preventScroll: true })
                el?.scrollIntoView({ block: 'start' })
              }}
            >
              <b>Ход боя</b>
            </button>
            <button onClick={() => show('timeline')}>
              <span className="micro">Дальше</span>
              <b>Почему так вышло</b>
              <span>Каждое действие, попадание и источник энергии</span>
            </button>
            <button onClick={() => improve(slot)}>
              <span className="micro">Дальше</span>
              <b>
                Что улучшить<em> · {subject}</em>
              </b>
              <span>
                {stale ? 'Подбор для новых условий' : 'Вещь, конус или союзник'} · {subject}
              </span>
            </button>
            <button onClick={save} disabled={stale}>
              <span className="micro">Дальше</span>
              <b>Сохранить вариант</b>
              <span>{stale ? 'Сначала пересчитайте бой' : 'Запомнить отряд и условия для сравнения'}</span>
            </button>
          </nav>
        </>
      )}
      <div className="detail-pane">
        {tab === 'summary' && <Breakdown r={r} c={c} />}
        {tab === 'timeline' && (
          <Timeline key={JSON.stringify(p) + jump} r={r} c={c} p={p} incoming={jump > 0 && attacks > 0} />
        )}
        {tab === 'rotation' && <Rotation r={r} c={c} />}
        {tab === 'defense' && (
          <>
            <h2>Защита и HP</h2>
            <Defense r={r} c={c} />
            {!r.byMember.some((m) => m.received) && <p>Герои не получили урона от противников.</p>}
            <AttackLedger c={c} rows={r.byMember} />
          </>
        )}
        {(tab === 'summary' || tab === 'defense') && (
          <AttackComparison key={JSON.stringify(p)} p={p} c={c} r={r} stale={stale} />
        )}
        <div hidden={tab !== 'trials'}>
          <Trials
            c={c}
            key={JSON.stringify(p)}
            p={p}
            baseline={r.total}
            renderFight={(fight, close) => <Replay c={c} p={p} fight={fight} close={close} />}
          />
        </div>
      </div>
      <div className="battle-tools">
        {attacks > 0 && (
          <button className="link incoming-jump" onClick={inspectAttacks}>
            <span>Атаки противников · {attacks}</span>
            <span>+{fmt(credits, 2)} энергии</span>
          </button>
        )}
        <div className="inline wrap">
          <span className="micro">{stale ? 'Старый отчёт' : 'Отчёт'}</span>
          <button
            className="link"
            title="Скачать отчёт для просмотра без приложения"
            aria-label="Скачать отчёт HTML"
            onClick={() => downloadCombat(c, p, r)}
          >
            HTML
          </button>
          <button
            className="link"
            title="Выгрузить отчёт JSON"
            aria-label="Выгрузить отчёт JSON"
            onClick={() => writeFile('railcraft-report', { profile: p, report: r })}
          >
            JSON
          </button>
        </div>
      </div>
      {mc && (
        <details className="card disclosure">
          <summary>
            <span>
              <Activity />
              Разброс критов
            </span>
            <span className="num">
              {fmt(mc.p10)} – {fmt(mc.p90)} <ChevronDown />
            </span>
          </summary>
          <div className="prose">
            <p>
              Средние 80% из {fmt(mc.samples)} повторов лежат в этом диапазоне. Медиана {fmt(mc.p50)}, среднее{' '}
              {fmt(mc.mean)}.
            </p>
            <p>
              Для найденной ротации разыгрываются только криты попаданий с известными множителями, включая
              урон Радости. Порядок, статусы и остальные эффекты фиксированы. Объединённые попадания могут
              завышать разброс.
            </p>
          </div>
        </details>
      )}
      <details className="card disclosure" open={r.warnings.length > 0}>
        <summary>
          <span>
            <Info />
            Допущения модели {r.warnings.length > 0 && ' · ' + r.warnings.length}
          </span>
          <ChevronDown />
        </summary>
        <div className="prose">
          <p>
            {p.enemy.nextWave
              ? p.enemy.attacks === 'off'
                ? 'В обеих волнах атаки выключены.'
                : p.enemy.incoming
                  ? 'В обеих волнах задан контрольный удар.'
                  : 'У каждой волны свои параметры противников.'
              : p.enemy.incoming && p.enemy.mode !== 'broken'
                ? 'Противник атакует ' +
                  {
                    all: 'отряд',
                    first: 'первого героя',
                    aggro: 'одного героя по агро',
                    blast: 'героя по агро и его соседей',
                  }[p.enemy.incoming.target] +
                  ' один раз за ход.'
                : hasLegionAttacks(p.enemy)
                  ? 'Включены атаки Никадора со Славой и распределением урона.'
                  : hasSwarmAttacks(p.enemy)
                    ? 'Ужас роя атакует отряд. Жаложуки накладывают Выветривание.'
                    : hasSamAttacks(p.enemy)
                      ? 'Сэм чередует атаки по сценарию.'
                      : hasPlannedAttacks(p.enemy)
                        ? 'У противников свои приёмы и очередность ходов.'
                        : 'Противник не атакует.'}{' '}
            {p.enemy.defeatAll
              ? p.enemy.nextWave
                ? 'Бой до победы над обеими группами.'
                : 'Бой до победы над исходной группой.'
              : r.reinforcements
                ? 'Поверженных врагов заменяют подкрепления.'
                : 'Замены поверженных врагов выключены.'}{' '}
            Условные эффекты{' '}
            {p.options.ignoreConditions
              ? 'с пометкой условия выключены'
              : 'без отдельной проверки приняты активными'}
            .
          </p>
          {r.warnings.map((w, i) => (
            <p key={i}>{w}</p>
          ))}
          <button className="link" onClick={help}>
            <CircleHelp />
            Методика и источники
            <ArrowUpRight />
          </button>
        </div>
      </details>
    </div>
  )
}
