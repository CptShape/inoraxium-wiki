import { describe, expect, it } from 'vitest';
import { executeAction, previewAction, readBlueprint, targets, type Sheet } from './actionBlueprint';

function fixture(inCombat: boolean) {
  const bars = ['Combat AP', 'Movement AP', 'Reaction AP', 'Mana'].map((name, i) => ({
    id: ['bar_cap','bar_map','bar_rap','mana'][i], name, currentValue: i === 3 ? '2' : '0', maxValue: '5',
  }));
  const { id, name, actions } = readBlueprint(JSON.stringify({
    version: 1, type: 'item', name: 'Wand', actions: [{
      name: 'Use', uses: 2, extraTargetAP: 1,
      costs: bars.map(bar => ({ kind: 'bar', name: bar.name, amount: 1 })),
      conditions: [{kind:'bar', name:'Reaction AP', operator:'>=', amount:1}],
    }],
  }));
  const sheet: Sheet = { inCombat, bars, attributes: [], values: {}, spells: [], inventory: [], statuses: [],
    generalItems: [{ id, name, actions, quantity: 1, macros: [], description: '', status: 'unequipped' }] };
  return { sheet, item: sheet.generalItems[0], action: actions[0] };
}

describe('Play AP costs', () => {
  it('waives all three AP costs and AP requirements outside combat, retaining mana, stock and use checks', () => {
    const {sheet,item,action} = fixture(false);
    const cast = () => executeAction(sheet, 'generalItems', item.id, action.id, 3);
    const result = cast();
    expect(result.bars.map(b => b.currentValue)).toEqual(['0','0','0','1']);
    expect(result.paidCosts.map(r => r.name)).toEqual(['Mana']);
    expect(result.generalItems[0].actions?.[0].usageRemaining).toBe('1');
    expect(action.automation?.costs).toHaveLength(4);
    item.quantity = 0;
    expect(cast).toThrow(/stock/);
    item.quantity = 1;
    sheet.bars[3].currentValue = '0';
    expect(cast).toThrow(/Mana/);
  });

  it('checks the entire cost before committing one use for all targets', () => {
    const {sheet,item,action} = fixture(true);
    for (const bar of sheet.bars) bar.currentValue = '3';
    const cast = (n:number) => executeAction(sheet, 'generalItems', item.id, action.id, n);
    for (const count of [0,-1,1.5,NaN,4]) {
      expect(previewAction(item,action,targets(sheet),true,count).reason).toBeTruthy();
      expect(() => cast(count)).toThrow();
    }
    expect(action.usageRemaining).toBe('2');
    expect(cast(3).bars.map(b => b.currentValue)).toEqual(['0','2','2','2']);
  });
});

it('charges Reaction AP only for extra targets and never partially spends on failure', () => {
  const {sheet,item} = fixture(true);
  const {actions} = readBlueprint(JSON.stringify({
    version:1, type:'item', name:'Horn', actions:[{
      name:'Inspire', extraTargetAP:1, extraTargetAPType:'reaction',
      costs:[{kind:'bar',name:'Combat AP',amount:2}],
    }],
  }));
  item.actions = actions;
  sheet.bars[0].currentValue = '4';
  sheet.bars[2].currentValue = '2';
  const cast = (n:number) => executeAction(sheet,'generalItems',item.id,actions[0].id,n);
  expect(() => cast(4)).toThrow(/Reaction AP/);
  expect(sheet.bars.map(b=>b.currentValue)).toEqual(['4','0','2','2']);
  for (const count of [1,2,3]) {
    expect(cast(count).bars.map(b=>b.currentValue)).toEqual(['2','0',String(3-count),'2']);
  }
  sheet.inCombat = false;
  expect(cast(4).paidCosts).toEqual([]);
  expect(cast(4).bars).toEqual(sheet.bars);
});
