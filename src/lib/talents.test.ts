import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { TalentRules } from '../components/TalentRules';
import { describe, it, expect, vi } from 'vitest';
import { newSystem } from './characterSystems';
import { quickCharacter } from './battleEncounter';
import { buildCharacterFormulaContext, evalCharacterFormula } from './characterContext';
import {
  emptyAutomation,
  executeAction,
  prepareAction,
  previewAction,
  targets,
  type Sheet,
} from './actionBlueprint';
import { startRewards } from './engineer';
import { applyCharacterTimeProgression } from './characterTime';
import {
  blankTalent,
  syncTalentLevel,
  discountCost,
  experimentResult,
  importTalent,
  lowestStats,
  operate,
  retryEligible,
  runTalents,
  syncTalents,
  type TalentTrigger,
} from './talents';
import type { CharacterAction, CharacterData, CharacterFeature } from '../types/character';
const talent = (p: Partial<CharacterFeature> = {}) => ({ ...blankTalent('Racial'), ...p });
function build() {
  const c = quickCharacter(
    {
      name: 'Test',
      ac: 10,
      hp: 100,
      armor: 0,
      armorType: 1,
      initiative: 0,
      ap: { movement: 4, combat: 4, reaction: 1 },
    },
    'a',
  );
  c.inventory = [
    {
      id: 'kit',
      quantity: 3,
      name: 'Kit',
      status: 'unequipped',
      macros: [],
      equipped: false,
      actions: [],
      effects: [],
      description: '',
    },
  ];
  c.inCombat = false;
  c.level = 2;
  return c;
}
const trigger = (p: Partial<TalentTrigger> = {}): TalentTrigger => ({
  id: 'x',
  event: 'battle-start',
  kind: 'item',
  target: 'kit',
  amount: 1,
  ...p,
});
const action = (v: Partial<CharacterAction>): CharacterAction => ({
  id: 'a',
  name: 'test',
  description: '',
  cost: '',
  usageRemaining: '',
  manualOutcome: true,
  automation: emptyAutomation(),
  ...v,
});
function book(c: CharacterData): Sheet {
  return {
    ...c,
    bars: c.bars!,
    attributes: c.otherAttributes!,
    values: buildCharacterFormulaContext(c),
    inventory: c.inventory!,
    generalItems: [],
    statuses: c.statuses || [],
    spells: c.spells || [],
  };
}
describe('Talents', () => {
  it('shows the talent library and still awards level increases exactly once', () => {
    const c = build(), draft = newSystem('s', 'Test');
    const html = renderToStaticMarkup(createElement(TalentRules, { assigned: [c], draft, update: () => {} }));
    expect(html).toContain('Talent Library');
    expect(html).not.toContain('Start session');
    c.features = [talent({ triggers: [trigger({ event: 'level' })] })];
    c.talentState = { credit: { kit: 20 } };
    const before = syncTalentLevel(c);
    expect(before.inventory![0].quantity).toBe(3);
    const after = syncTalentLevel({ ...before, level: 3 });
    expect(syncTalentLevel(after).inventory![0].quantity).toBe(4);
    expect(after.talentState).toEqual({ credit: { kit: 20 }, level: 3 });
  });
  it('grants once and keeps local overrides across central updates and lost requirements', () => {
    const s = newSystem('s', 'Test'),
      c = build();
    const t = { talent: talent({ name: 'first' }), id: 'one', raceId: 'elf', level: 1 };
    s.talentLibrary = [t];
    c.core = { ...c.core!, raceId: 'elf', classes: [] };
    c.features = syncTalents(c, s);
    expect(c.features).toHaveLength(1);
    c.features[0].name = 'mine';
    t.talent = { ...t.talent, name: 'changed', description: 'new' };
    c.features = syncTalents(c, s);
    expect(c.features[0]).toMatchObject({ name: 'mine', description: 'new', active: true });
    c.core.raceId = 'other';
    c.features = syncTalents(c, s);
    expect(c.features[0].active).toBe(false);
    c.core.raceId = 'elf';
    expect(syncTalents(c, s)[0].active).toBe(true);
  });
  it('grants once per battle boundary', () => {
    const c = build();
    c.features = [talent({ triggers: [trigger(), trigger({ id: 'y', event: 'battle-end', amount: 2 })] })];
    const started = startRewards(startRewards(c));
    expect(started.inventory![0].quantity).toBe(4);
    const ended = applyCharacterTimeProgression(started, 'end-battle');
    expect(applyCharacterTimeProgression(ended, 'end-battle').inventory![0].quantity).toBe(6);
  });
  it.each([undefined, 'sessionIncome'])('allows repeated income including legacy actions (%s)', (mechanic) => {
    const c = build();
    const pay = action({
      mechanic,
      automation: { ...emptyAutomation(), gains: [
        { name: 'Kit', targetId: 'kit', kind: 'item', amount: 5 },
        { name: 'Gold', targetId: 'gold', kind: 'attribute', amount: 2000 },
      ] },
    });
    const income = talent({ id: 't', actions: [pay] });
    c.features = [income];
    const previous = { claims: ['s1'], events: ['s1/session-start'], credit: { kit: 40 } };
    const sheet = book(c);
    sheet.talentState = previous;
    sheet.attributes = [{ id: 'gold', name: 'Gold', value: '17' }];
    for (const count of [1, 2]) {
      expect(previewAction(income, pay, targets(sheet)).reason).toBe('');
      const next = executeAction(sheet, 'features', 't', 'a');
      const gold = next.attributeChanges.get('attribute:gold');
      expect(gold).toBe(17 + count * 2000);
      expect(next.inventory[0].quantity).toBe(3 + count * 5);
      expect(next.talentState).toEqual(previous);
      sheet.attributes[0].value = String(gold);
      sheet.inventory = next.inventory;
      sheet.features = next.features;
      sheet.talentState = next.talentState;
    }
    expect(() => executeAction(sheet, 'features', 't', 'a', 2)).toThrow();
    sheet.features = [{ ...income, active: false }];
    expect(() => executeAction(sheet, 'features', 't', 'a')).toThrow();
  });
  it('uses raw values and resolves only a boundary tie', () => {
    const c = build();
    c.mainAttributes = ['str', 'int', 'con', 'wis', 'dex', 'cha'].map((id, i) => ({
      id,
      name: id,
      value: String([1, 2, 3, 3, 6, 8][i]),
    }));
    expect(lowestStats(c, ['wis'])).toMatchObject({ chosen: ['str', 'int', 'wis'], slots: 1 });
    c.features = [talent({ rule: 'lowestThree', lowest: ['wis'] })];
    c.features = syncTalents(c);
    expect(syncTalents(c)[0].effects).toHaveLength(3);
    expect(evalCharacterFormula('floor(@level / 5)', { level: 14 })).toBe(2);
    expect(operate(8, 3, 'multiply')).toBe(24);
    expect(operate(8, 4, 'maximum')).toBe(4);
  });
  it('requires matching failed experiment', () => {
    const f = talent({ experimentRetry: true, retryType: 'magic' });
    expect(retryEligible(f, 'magic', false)).toBe(true);
    expect(retryEligible(f, 'flammable')).toBe(false);
    expect(retryEligible(f, 'magic', experimentResult(action({ experimentDC: 15 }), 15))).toBe(false);
  });
  it('discounts material only and previews without changing costs', () => {
    const c = build();
    c.features = [talent({ rule: 'toolDiscipline' })];
    const a = action({
      craftType: 'basic',
      automation: { ...emptyAutomation(), costs: [{ name: 'Kit', kind: 'item', targetId: 'kit', amount: 10 }] },
    });
    const prepared = prepareAction(a, targets(book(c)));
    expect(prepared.automation!.costs[0].amount).toBe(9);
    expect(a.automation!.costs[0].amount).toBe(10);
    expect(discountCost(1, 10, 90)).toEqual({ amount: 0, credit: 0 });
  });
  it('handles optional triggers, limits and threshold crossings without recursion', () => {
    const c = build(),
      announce = vi.fn();
    c.features = [talent({ triggers: [trigger({ confirm: true, limit: 1, reset: 'turn-start', event: 'hit' })] })];
    expect(runTalents(c, 'hit')).toBe(c);
    const opts = { announce, ask: () => true };
    const hit = runTalents(c, 'hit', opts);
    expect(runTalents(hit, 'hit', opts).inventory![0].quantity).toBe(4);
    expect(announce).toHaveBeenCalledOnce();
    expect(runTalents(runTalents(hit, 'turn-start'), 'hit', opts).inventory![0].quantity).toBe(5);
    const before = { ...c, bars: [{ ...c.bars![0], currentValue: '10' }] };
    c.bars![0].currentValue = '5';
    c.features = [talent({ triggers: [trigger({ event: 'threshold', watch: c.bars![0].id, threshold: 5 })] })];
    expect(runTalents(c, 'threshold', { before }).inventory![0].quantity).toBe(4);
    expect(runTalents(c, 'threshold', { before: c })).toBe(c);
  });
  it('imports only talent entries and strips local counters', () => {
    const t = talent({ progress: { x: { count: 1, cooldown: 0 } } });
    const data = { schema: 'inoraxium-character-entry', entry: t, version: 1 };
    expect(() => importTalent(JSON.stringify({ ...data, kind: 'spell' }))).toThrow();
    expect(importTalent(JSON.stringify({ ...data, kind: 'talent' })).progress).toBeUndefined();
  });
});
