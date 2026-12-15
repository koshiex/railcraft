// These examples are ordinary profiles, with no privileged engine controls.
// Only the measured component of the first matching action is compared.
import { makeEnemy } from './enemies.js'
import { ELEMENTS, profileSchema } from '../shared/schema.js'

function member(id, stats = {}, mode = 'basicOnly', ultMode = 'off', overrides = {}) {
  return {
    charId: String(id),
    level: 80,
    eidolon: 0,
    inactiveTraces: [],
    lightcone: null,
    relics: null,
    skillLevels: { basic: 6, skill: 10, talent: 10, ult: 10 },
    statOverrides: { atk: 1000, spd: 100, critRate: 0, elementDmg: 0, ...stats },
    policy: { mode, ultMode, sequence: 'EAA', buffTarget: null, fuaPerTurn: null },
    ...overrides,
  }
}
function fight(team, enemy = {}, cycles = 1) {
  return {
    version: 1,
    team,
    enemy: {
      name: 'Контрольная цель',
      level: 80,
      spd: 50,
      count: 1,
      toughness: 120,
      weak: [],
      mode: 'locked',
      extraDefShred: 0,
      extraResShred: 0,
      extraVuln: 0,
      ...enemy,
      res: Object.fromEntries(ELEMENTS.map((e) => [e, enemy.res?.[e] ?? 0])),
    },
    battle: { cycles, startSP: 3, startEnergyPct: 1 },
    options: { critMode: 'never', beamWidth: 2, techniques: false, ignoreConditions: false },
  }
}
export const scenarios = {
  gatekeeper() {
    const p = fight(
      [
        member(1105, { hp: 7000, def: 1167, spd: 110, energyRegen: 0.35 }, 'basicOnly', 'off', {
          startEnergy: 78,
        }),
        member(1221, { hp: 3885, def: 1172, spd: 131, energyRegen: 0.05 }, 'basicOnly', 'off', {
          startEnergy: 146,
        }),
      ],
      { ...makeEnemy('2013010'), level: 80, spd: 120, effectRes: 0.2, initialAVRatio: 0.5, mode: 'locked' },
    )
    p.battle.startHpPct = [6618 / 7000, 2818 / 3885]
    return profileSchema.parse(p)
  },
  fuRestore() {
    // Net HP loss is an input from the frame before the reversal. No claim
    // about the boss's raw ATK, DEF, or the damage to the other allies.
    const p = fight(
      [
        member(1208, { hp: 9146, def: 1209, spd: 104 }, 'basicOnly', 'off', {
          skillLevels: { basic: 6, skill: 8, ult: 8, talent: 8 },
          lightcone: { id: '24002', superimposition: 5 },
          relics: {
            set4: null,
            set2: '310',
            pair: ['101', '113'],
            mainStats: { body: 'hpPct', feet: 'hpPct', sphere: 'hpPct', rope: 'hpPct' },
            subStats: {},
          },
        }),
      ],
      {
        name: 'Попадание перед талантом',
        spd: 125,
        incoming: { target: 'all', energy: 0, hpLoss: 1 - 569 / (9146 * 1.0525) },
      },
    )
    p.options.techniques = true
    return profileSchema.parse(p)
  },
  yanqing(matrix = false, def = 1135, cone = null) {
    const group = [member(1202, { hp: 6000, def: 900 })]
    if (matrix)
      group.push(
        member(1208, { hp: 10000, def }, 'basicOnly', 'off', {
          lightcone: cone ? { id: String(cone), superimposition: 1 } : null,
          relics: {
            set4: null,
            set2: null,
            pair: ['106', '113'],
            mainStats: { body: 'hpPct', feet: 'hpPct', sphere: 'hpPct', rope: 'hpPct' },
            subStats: {},
          },
        }),
        member(1002, { hp: 6000, def: 850 }),
        member(1009, { hp: 6000, def: 1000 }),
      )
    const p = fight(group, {
      name: 'Яньцин · контрольный удар',
      level: 90,
      spd: 130,
      incoming: { target: 'all', rawDamage: 697 * 6.25, energy: 0 },
    })
    p.options.techniques = matrix
    return profileSchema.parse(p)
  },
  evanescia: () => fight([member(1505, { critDmg: 0, elation: 0 }, 'basicOnly', 'afterTurn')]),
  wolf: () => fight([member(1506, { critDmg: 0, elation: 0 }, 'skillFirst', 'asap')], { count: 3 }, 3),
  speed: (spd, cycles) => fight([member(1105, { spd })], {}, cycles),
  rings: () => fight([member(1401, {}, 'skillFirst')], { count: 5 }),
  spins: () =>
    fight([member(1105, { spd: 120 }), member(1013, { spd: 50 }, 'skillFirst')], { count: 3, maxHp: 300 }),
  fire: () =>
    fight([member(1009, { breakEffect: 2, spd: 160 }, 'skillFirst')], { mode: 'normal', weak: ['Fire'] }, 4),
  dancer: () =>
    fight(
      [
        member(1203, { breakEffect: 0.694 }, 'basicOnly', 'off', { level: 70 }),
        member(8005, { breakEffect: 2.442 }, 'basicOnly', 'asap'),
      ],
      { count: 5, level: 70, res: { Imaginary: 0.2 }, mode: 'broken' },
    ),
  xueyi: () =>
    fight(
      [
        member(1214, { spd: 90, breakEffect: 1.5 }, 'basicOnly', 'afterTurn', {
          relics: {
            set4: '108',
            set2: null,
            mainStats: { body: 'atkPct', feet: 'atkPct', sphere: 'dmgBonus_Quantum', rope: 'atkPct' },
            subStats: {},
          },
        }),
        member(1303, { spd: 120 }, 'skillFirst', 'asap'),
        member(8005, { spd: 100 }, 'basicOnly', 'asap'),
      ],
      { level: 95, weak: ['Quantum'], mode: 'broken' },
    ),
}
