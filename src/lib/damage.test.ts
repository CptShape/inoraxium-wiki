import { describe, it, expect, afterEach } from 'vitest';
import { damagePlan, damageAP, damageIssue, resolveDamage } from './damage';
import { newSystem, setSystems, validateSystem } from './characterSystems';
import { prepareAction, type Target } from './actionBlueprint';
import { formulaRange } from './actionPreview';
import type { CharacterAction } from '../types/character';

const values = { level: 20, level_mod: 4, dex_mod: 4, int_mod: 3 };
const choices: Target[] = [
  { kind: 'bar', name: 'HP', id: 'bar_hp', base: 10, value: 10, systemId: 'test', damageValues: values },
];
const attack: CharacterAction = {
  id: 'sword',
  name: 'Hit',
  description: '',
  cost: '2 AP',
  usageRemaining: '',
  macros: [
    { id: 'hit', name: 'Attack', formula: '1d20 + @int_mod' },
    { id: 'amount', name: 'Damage', formula: '999', damage: { stat: 'dex' } },
  ],
  battleEvent: [
    {
      label: 'Target',
      effects: [
        { kind: 'damage', attackRoll: 0, amountRoll: 1 },
        {
          kind: 'status',
          status: { name: 'Burn', turnDamage: 50 },
          damage: { stat: 'int', base: '@recommended / 4' },
        },
        { kind: 'heal', amount: 20 },
      ],
    },
  ],
};
afterEach(() => setSystems([]));
describe('system damage', () => {
  it('uses the recommended budget and independent damage stat, retaining attack rolls and healing', () => {
    const a = prepareAction(attack, choices);
    expect(a.macros![0]).toEqual(attack.macros![0]);
    expect(formulaRange(a.macros![1].formula, values, {})).toEqual([130, 130]);
    const effects = a.battleEvent![0].effects;
    expect(effects[0]).toEqual({ kind: 'damage', attackRoll: 0, amountRoll: 1 });
    expect(effects[1]).toEqual({ kind: 'status', status: { name: 'Burn', turnDamage: 30 } });
    expect(effects[2]).toEqual({ kind: 'heal', amount: 20 });
    expect(resolveDamage(a, 2, { values }).battleEvent).toEqual(a.battleEvent);
    expect(attack.macros![1].formula).toBe('999');
  });
  it('applies changes to all three rules on existing actions, including custom bases', () => {
    const system = newSystem('test', 'Test');
    system.rules.damage_per_ap = '6';
    system.rules.base_damage = 'max(0, @ap * @per_ap - @effect - 2)';
    system.rules.final_damage = '@base * (1 + @stat_mod)';
    setSystems([validateSystem(system)]);
    expect(damagePlan({ stat: 'int' }, 3, { values, rules: system.rules })).toMatchObject({
      per_ap: 6,
      base: 16,
      value: 64,
    });
    const a = prepareAction(attack, choices);
    expect(formulaRange(a.macros![1].formula, values, {})).toEqual([50, 50]);
    expect(a.battleEvent![0].effects[1].status!.turnDamage).toBe(10);
    expect(damagePlan({ stat: 'dex', base: '7' }, 2, { values, rules: system.rules })).toMatchObject({
      base: 7,
      recommended: 10,
      value: 35,
    });
  });
  it('uses nominal combat and reaction costs plus mode costs, ignoring movement and waivers', () => {
    const a: CharacterAction = {
      ...attack,
      automation: {
        conditions: [],
        statuses: [],
        gains: [],
        costs: [
          { kind: 'bar', name: 'Combat AP', amount: 2 },
          { kind: 'bar', name: 'Movement AP', amount: 3 },
        ],
      },
    };
    const option = { label: 'A', costs: [{ kind: 'bar' as const, name: 'Reaction AP', amount: 1 }] };
    expect(damageAP(a, option)).toBe(3);
    expect(damageAP({ ...attack, cost: '0 AP' })).toBe(1);
    expect(damagePlan({ stat: 'dex', effect: 2 }, 3, { values })).toMatchObject({ base: 13, value: 169 });
    expect(damagePlan({ stat: 'dex', effect: 6 }, 1, { values }).value).toBe(0);
    expect(
      damagePlan({ stat: 'dex', ap: 2, base: '@recommended + @per_ap * @units / 2' }, 1, { values, units: 2 }),
    ).toMatchObject({ ap: 2, base: 15, value: 195 });
  });
  it('rejects invalid rules and blocks invalid imported rolls', () => {
    const s = newSystem('test', 'Test');
    for (const bad of ['@base', '@dex_mod', '1 / 0', '-1', '']) {
      s.rules.damage_per_ap = bad;
      expect(() => validateSystem(s)).toThrow();
    }
    const a = structuredClone(attack);
    a.macros![1].damage!.base = '@stat_mod + @invalid';
    expect(damageIssue(a, choices)).toContain('Base DMG');
    expect(prepareAction(a, choices).damageError).toBeTruthy();
  });
});
