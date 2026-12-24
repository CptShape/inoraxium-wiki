import { describe, expect, it } from 'vitest';
import { readBlueprint, targets, type Sheet } from './actionBlueprint';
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
