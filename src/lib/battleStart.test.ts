import { describe, expect, it } from 'vitest';
import { battlePrompts, battleRerolls, endBattleBars, startPlan, type StartQuestion } from './battleStart';

const light: StartQuestion = { id:'light', label:'Light', kind:'choice', options:[
  {label:'Night',bonus:{advantage:true,reaction:2,perKill:1}},
  {label:'Day',bonus:{initiative:2,reaction:1}},
]};
const count: StartQuestion = { id:'charges', label:'Charges', kind:'number', max:3, perUnit:{rerolls:1,initiative:2} };
const item = {id:'coat',name:'Coat',equipped:true,quantity:1,description:'',status:'',macros:[],battleStart:[light]};
const prompts = battlePrompts([item,{...item,id:'ring',name:'Ring',battleStart:[count]}]);
const bars = [{id:'bar_rap',name:'Reaction AP',currentValue:'3',maxValue:'3'}];
const answers = (choice:string, n:string) => ({[prompts[0].key]:choice,[prompts[1].key]:n});

describe('battle setup',()=>{
  it('ignores equipment without stock or not worn',()=>{
    expect(battlePrompts([{...item,quantity:0},{...item,equipped:false}])).toEqual([]);
  });
  it('blocks incomplete plans and unresolved resources before applying anything',()=>{
    for (const v of ['', '-1','3.1','4']) expect(startPlan(prompts,answers('0',v),bars,2)).toBeUndefined();
    expect(startPlan(prompts,answers('2','0'),bars,2)).toBeUndefined();
    expect(startPlan(prompts,answers('1','0'),[],2)?.error).toContain('Reaction AP');
    expect(startPlan(prompts,answers('1','0'),bars)?.error).toContain('WIS');
    expect(bars[0].currentValue).toBe('3');
  });
  it('combines choice and quantity, spends battle credits and removes only unused excess',()=>{
    const plan = startPlan(prompts,answers('0','2'),bars,2)!;
    expect(plan.formula).toBe('2d20kh1 + @wis_mod + 4');
    expect(plan.bars[0].currentValue).toBe('5');
    expect(battleRerolls({...plan.battle,kills:3,spent:1})).toBe(4);
    expect(endBattleBars(plan.bars,plan.battle)).toEqual(bars);
    expect(endBattleBars([{...bars[0],currentValue:'1'}],plan.battle)[0].currentValue).toBe('1');
    const day = startPlan(prompts,answers('1','0'),bars,2)!;
    expect(day.formula).toBe('1d20 + @wis_mod + 2');
    expect(day.bars[0].currentValue).toBe('4');
    expect(battleRerolls({...day.battle,kills:3})).toBe(0);
  });
});
