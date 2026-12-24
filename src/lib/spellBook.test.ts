import { it, expect, vi } from 'vitest';
import { applyEffects, castMessage, makeReceipt, reverseEffects } from './battleEvents';
import { quickCharacter } from './battleEncounter';
import { previewAction, executeAction, emptyAutomation } from './actionBlueprint';
import { mechanic, inGroup, spellColor } from './spellBook';
import { runPassives } from './spellTriggers';
import { spellLevel } from './combatRules';
import type { CharacterSpell, CharacterAction } from '../types/character';
const action: CharacterAction = {
  id: 'a',
  name: 'Cast',
  description: '',
  cost: '',
  usageRemaining: '',
  automation: emptyAutomation(),
  manualOutcome: true,
};
const spell: CharacterSpell = {
  name: 'Magical Melodies',
  id: 's',
  description: '',
  level: 'Level 2',
  magicSchool: 'Bard',
  macros: [],
  color: '',
  usageRemaining: '1',
  totalUsage: '1',
  resourceCost: '',
  folderId: 'p',
  actions: [action],
};
const demo = () =>
  quickCharacter(
    {
      name: 'A',
      armor: 0,
      armorType: 1,
      ac: 10,
      hp: 50,
      initiative: 1,
      ap: { reaction: 1, combat: 2, movement: 1 },
    },
    'a',
  );
it('keeps a passive in its school and supports special and default color', () => {
  const s = { ...spell, spellType: 'Passive' as const, special: true };
  const folders = [{ id: 'p', name: 'Poxmaster', color: '#123456', parentId: null }];
  for (const group of [null, 'Passive', 'Special', 'p']) expect(inGroup(s, folders, group)).toBeTruthy();
  expect(inGroup(s, folders, 'Uncategorised')).toBe(false);
  expect(spellColor(s, folders)).toBe('#ffff00');
  expect(spellColor({ ...s, color: '#101010' }, folders)).toBe('#101010');
  expect(spellLevel('Cantrip')).toBe(0);
  expect(spellLevel('Unknown')).toBeUndefined();
});
it('blocks a locked entry at preview and execution', () => {
  const s = { ...spell, locked: true };
  expect(previewAction(s, action, []).reason).toMatch(/locked/);
  expect(() =>
    executeAction(
      { spells: [s], bars: [], inventory: [], generalItems: [], statuses: [], attributes: [], values: {} },
      'spells',
      's',
      'a',
    ),
  ).toThrow(/locked/);
});
it('preserves mechanics on rename', () => {
  const renamed = { ...spell, mechanicId: mechanic(spell), name: 'Song' };
  expect(castMessage(renamed, action, [{ name: 'CHA', value: 19 }], 1, '').groups?.[0].effects[0].save?.dc).toBe(
    19,
  );
});
it('applies a passive only on threshold crossing, with approval and reversible uses', () => {
  const base = demo(),
    bar = { ...base.bars![0], id: 'charge', name: 'Charge', maxValue: '10', currentValue: '2' };
  const s: CharacterSpell = {
    ...spell,
    trigger: { event: 'threshold', threshold: 2, bar: 'charge', amount: 2, confirm: true },
  };
  const c = { ...base, bars: [bar], spells: [s] },
    before = { ...c, bars: [{ ...bar, currentValue: '3' }] };
  expect(runPassives(c, 'threshold', { before })).toBe(c);
  const ask = vi.fn(() => true);
  expect(runPassives(c, 'threshold', { before: c, ask })).toBe(c);
  const next = runPassives(c, 'threshold', { before, ask });
  expect(ask).toHaveBeenCalledOnce();
  expect(next.spells?.[0].usageRemaining).toBe('0');
  expect(next.bars?.[0].currentValue).toBe('4');
  const back = reverseEffects(next, makeReceipt('a', 1, c, next));
  expect(back.spells).toEqual(c.spells);
  expect(back.bars).toEqual(c.bars);
});
it('only offers an active Stat Exchange before an automatic save', () => {
  const c = demo(),
    ask = vi.fn(() => true);
  const roll = () =>
    applyEffects(c, [{ kind: 'damage', amount: 5, save: { stat: 'wis', dc: 10 } }], () => 8, { askReaction: ask });
  roll();
  expect(ask).not.toHaveBeenCalled();
  c.statuses = [
    {
      id: 'exchange',
      description: '',
      name: 'Exchange',
      tags: ['Stat Exchange'],
      effects: [],
      duration: '2',
      active: true,
    },
  ];
  const result = roll();
  expect(ask).toHaveBeenCalledOnce();
  expect(result.sheet.statuses).toHaveLength(0);
});
