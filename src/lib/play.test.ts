import { describe, expect, it } from 'vitest';
import { actionPreview } from './actionPreview';
import { spendPreview } from './play';
import { readBlueprint, targets, executeAction, type Sheet } from './actionBlueprint';
import { copyLayouts, newStep, type ActionRow } from './actionCombos';
import { inspectPlay, planCombo } from './play';
import { practice, simulate, defaults, advancePractice } from './playTest';
import { combatSnapshot } from './battleEncounter';
import type { Operation } from './battleEvents';

function build() {
  const { id, name, actions } = readBlueprint(
    JSON.stringify({
      version: 1,
      type: 'item',
      name: 'Test',
      actions: [{ name: 'Use', uses: 3, costs: [{ kind: 'bar', name: 'Combat AP', amount: 2 }] }],
    }),
  );
  const bars = ['Combat AP', 'Reaction AP'].map((name, i) => ({
    id: i ? 'bar_rap' : 'bar_cap',
    name,
    currentValue: i ? '0' : '3',
    maxValue: '4',
  }));
  const sheet: Sheet = {
    inCombat: true,
    bars,
    attributes: [],
    values: {},
    inventory: [],
    generalItems: [{ id, name, actions, quantity: 1, macros: [], description: '', status: 'unequipped' }],
    statuses: [],
    spells: [],
  };
  const row: ActionRow = { source: 'generalItems', entry: sheet.generalItems[0], action: actions[0] };
  return { sheet, row };
}

function movementFixture() {
  const { sheet, row } = build();
  sheet.bars.push({ id: 'bar_map', name: 'Movement AP', currentValue: '9', maxValue: '12' });
  sheet.values = { bar_map_current: 9, level: 17, level_mod: 3, dex_mod: 8 };
  row.action.macros = [
    { id: 'a', name: 'Attack', formula: '1d20 + @dex_mod' },
    { id: 'd', name: 'Damage', formula: '1000', damage: { stat: 'movement_ap' } },
  ];
  const cast = (units?: number, movement?: number) =>
    executeAction(sheet, row.source, row.entry.id, row.action.id, 1, 0, units, [], '', movement);
  return { sheet, row, cast };
}
it('applies the weapon tier and fractional barrel bonus once in the compact preview', () => {
  const {sheet,row}=build();
  sheet.values={level_mod:3,dex_mod:10};
  sheet.generalItems[0].rarity='epic';
  row.entry.localVariables=[{id:'local_damage_mult',value:'1.25',description:'Barrel'}];
  row.action.macros=[{id:'d',name:'Damage',formula:'0',damage:{stat:'dex',adjust:'local'}}];
  const check=inspectPlay(row.entry,row.action,targets(sheet),true);
  expect(actionPreview(row.entry,check.action,sheet.values,0)).toEqual(['Hasar 1062']);
});

describe('Movement AP damage', () => {
  it('uses the same weapon rarity in the closed preview and actual attack without changing MAP cost', () => {
    const { sheet, row, cast } = movementFixture();
    sheet.generalItems[0].rarity = 'epic';
    row.action.spend = { bar: 'bar_map', min: 0, label: 'Movement AP' };
    const ts = targets(sheet);
    const check = inspectPlay(row.entry, row.action, ts, true);
    const [low, high] = spendPreview(check, ts)!;
    expect(actionPreview(row.entry, low, sheet.values, 0, false, high)).toEqual(['Saldırı 9–28', 'Hasar 350–800']);
    const paid = cast(4);
    expect(actionPreview(row.entry, paid.resolvedAction, sheet.values, 0)).toEqual(['Saldırı 9–28', 'Hasar 550']);
    expect(paid.bars[2].currentValue).toBe('5');
  });
  it('uses the current balance, leaves attack on DEX and clears stale values instead of overdrawing', () => {
    const { sheet, row, cast } = movementFixture();
    row.action.spend = { bar: 'bar_map', min: 0, label: 'Harcanacak Movement AP' };
    const read = () => {
      const ts = targets(sheet),
        check = inspectPlay(row.entry, row.action, ts, true);
      const [low, high] = spendPreview(check, ts)!;
      expect(check.state).toBe('Input Required');
      return actionPreview(row.entry, low, sheet.values, 0, false, high);
    };
    expect(read()).toEqual(['Saldırı 9–28', 'Hasar 70–160']);
    expect(() => cast()).toThrow(/Movement AP/);
    for (const v of [-1, 1.5, NaN, 10]) expect(() => cast(v)).toThrow(/Movement AP/);
    const paid = cast(4);
    expect(actionPreview(row.entry, paid.resolvedAction, sheet.values, 0)).toEqual(['Saldırı 9–28', 'Hasar 110']);
    expect(paid.bars[0].currentValue).toBe('1');
    expect(paid.bars[2].currentValue).toBe('5');
    expect(sheet.bars[2].currentValue).toBe('9');
    sheet.bars[2].currentValue = '5';
    sheet.values.bar_map_current = 5;
    expect(read()[1]).toBe('Hasar 70–120');
    expect(() => cast(9)).toThrow(/Movement AP/);
    sheet.bars[2].currentValue = '0';
    sheet.values.bar_map_current = 0;
    expect(read()[1]).toBe('Hasar 70');
    expect(cast(0).bars[2].currentValue).toBe('0');
  });
  it('adds one implicit MAP cost for a new action and respects AP waivers', () => {
    const { sheet, row, cast } = movementFixture();
    expect(cast(9).bars[2].currentValue).toBe('0');
    sheet.inCombat = false;
    expect(cast(9).bars[2].currentValue).toBe('9');
    expect(() => cast(10)).toThrow(/Movement AP/);
    expect(inspectPlay(row.entry, row.action, targets(sheet), false).costs).toEqual([]);
  });
  it('keeps a separate amount for other resources, and only charges movement on the selected option', () => {
    const { sheet, row, cast } = movementFixture();
    row.action.macros = [];
    row.action.options = [
      {
        label: 'Attack',
        battleEvent: [
          { label: 'Hedef', effects: [{ kind: 'damage', amount: 5, damage: { stat: 'movement_ap' } }] },
        ],
      },
      { label: 'Other', macros: [] },
    ];
    row.action.spend = { bar: 'bar_rap', min: 0, label: 'Reaction AP' };
    sheet.bars[1].currentValue = '1';
    expect(inspectPlay(row.entry, row.action, targets(sheet), true, { index: 1 }).movement).toBeUndefined();
    const paid = cast(1, 3);
    expect(paid.resolvedAction.battleEvent![0].effects[0].amount).toBe(100);
    expect(paid.bars.map((b) => b.currentValue)).toEqual(['1', '0', '6']);
  });
});

describe('Play readiness and simulation', () => {
  it('chooses an affordable payment unless the player has chosen a specific option', () => {
    const {
      sheet,
      row: { entry, action },
    } = build();
    action.options = [
      { label: 'Reaction', costs: [{ kind: 'bar', targetId: 'bar_rap', name: 'Reaction AP', amount: 1 }] },
      { label: 'Normal', costs: [] },
    ];
    const choices = targets(sheet);
    expect(inspectPlay(entry, action, choices, true)).toMatchObject({
      index: 1,
      state: 'Ready',
      costs: [{ amount: 2, name: 'CAP' }],
    });
    expect(inspectPlay(entry, action, choices, true, { index: 0 }).state).toBe('Unavailable');
    expect(inspectPlay(entry, action, choices, false).costs).toEqual([]);
    action.detailPrompt = 'Name';
    expect(inspectPlay(entry, action, choices, true, { text: '  ' }).state).toBe('Input Required');
    expect(inspectPlay(entry, action, choices, true, { text: 'Item' }).state).toBe('Ready');
  });
  it('checks later steps against the projected sheet without spending on the real one', () => {
    const { sheet, row } = build(),
      original = structuredClone(sheet);
    const combo = { id: 'c', name: 'Twice', steps: [newStep(row), newStep(row)] };
    const plan = planCombo(combo, [row], sheet);
    expect(plan.total).toBe('4 CAP');
    expect(plan.steps[0].note).toContain('CAP 1');
    expect(plan.steps[1].reason).toBeTruthy();
    expect(planCombo(combo, [row], sheet, [combo.steps[0].id]).steps[1].reason).toBe('');
    expect(sheet).toEqual(original);
  });
  it('keeps separate choices for repeated steps and remaps quick slots on character copy', () => {
    const { sheet, row } = build();
    row.action.spend = { bar: 'bar_cap', min: 0, label: 'Extra' };
    const combo = { id: 'c', name: 'Twice', steps: [newStep(row), newStep(row)] };
    const plan = planCombo(combo, [row], sheet, [], { [combo.steps[0].id]: { units: 1 } });
    expect(plan.total).toBe('5 CAP');
    expect(plan.steps[0].note).toContain('CAP 0');
    const original = {
      ...practice(sheet).target,
      generalItems: sheet.generalItems,
      combos: [combo],
      playLayouts: { combat: ['combo:c', JSON.stringify([row.source, row.entry.id, row.action.id])], peace: [] },
    };
    const copy = structuredClone(original);
    copy.combos[0].id = 'other';
    copy.generalItems[0].id = 'tool';
    expect(copyLayouts(original, copy)).toEqual({
      combat: ['combo:other', JSON.stringify([row.source, 'tool', row.action.id])],
      peace: [],
    });
  });
  it('runs forced hits, criticals, misses and saves on an isolated target', () => {
    const { sheet } = build(),
      start = practice(sheet, { ...defaults, armor: 50 });
    const attack: Operation = { kind: 'damage', type: 'Fire', amount: 100, attack: 1 };
    const hit = (hit: string, op = attack, save = 'auto') =>
      simulate({ ...start, config: { ...start.config, hit, save } }, sheet, {
        title: 'Test',
        text: '',
        groups: [{ label: 'Target', limit: 1, effects: [op] }],
      });
    const hp = (result: typeof start) => combatSnapshot(result.target).vitals.hp.current;
    expect(hp(hit('hit'))).toBe(950);
    expect(hp(hit('critical'))).toBe(850);
    expect(hp(hit('miss'))).toBe(1000);
    const save: Operation = {
      kind: 'damage',
      type: 'Fire',
      amount: 100,
      save: { stat: 'dex', dc: 10, half: false },
    };
    expect(hp(hit('auto', save, 'success'))).toBe(1000);
    expect(hp(hit('auto', save, 'failure'))).toBe(950);
    expect(hp(start)).toBe(1000);
    expect(advancePractice(start, start.target).round).toBe(2);
    expect(start.round).toBe(1);
  });
});
