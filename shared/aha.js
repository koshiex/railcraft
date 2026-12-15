// 4.7, AvatarPromotionConfig (1511) and EquipmentSkillConfig (23065).
// Outside the party the global ability only changes the timer's base.
// https://www.prydwen.gg/star-rail/characters/aha
export const ahaBases = Object.freeze({ off: 80, owned: 94, S1: 106, S2: 108, S3: 110, S4: 112, S5: 114 })
export const ahaChoices = /** @type {const} */ (['off', 'owned', 'S1', 'S2', 'S3', 'S4', 'S5'])

/** @param {{id:string,superimposition:number}|null|undefined} cone */
export function ahaEquipped(cone) {
  return cone?.id === '23065' ? ahaChoices[cone.superimposition + 1] : 'owned'
}
