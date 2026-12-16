import { fmt, type Profile } from './domain'

const plural = new Intl.PluralRules('ru')
export function counted(value: number, one: string, few: string, many: string) {
  const form = plural.select(value)
  return fmt(value) + ' ' + (form === 'one' ? one : form === 'few' ? few : many)
}

export const cycleText = (n: number) => counted(n, 'цикл', 'цикла', 'циклов')
export const orderText = (n: number) => counted(n, 'расстановку', 'расстановки', 'расстановок')
export const targetText = (n: number) => counted(n, 'цель', 'цели', 'целей')

export function objectiveTitle(p: Profile) {
  if (p.enemy.defeatAll) return p.enemy.nextWave ? 'Пройти две волны' : 'Победить всех'
  if (p.enemy.reinforcements)
    return 'Победить ' + counted(p.enemy.reinforcements.goal, 'противника', 'противников', 'противников')
  if (p.battle.targetDamage) return 'Нанести ' + fmt(p.battle.targetDamage) + ' урона'
  return 'Максимум урона'
}
