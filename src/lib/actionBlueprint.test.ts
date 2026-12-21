import { describe, expect, it } from 'vitest';
import { instrumentEffects, bardDamageText, replenishNatural20, executeAction, expireFollowUps, previewAction, readBlueprint, targets, type Sheet } from './actionBlueprint';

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

describe('equipment attacks after a spell', () => {
  function weaponSheet() {
    const {sheet} = fixture(true);
    sheet.bars[0].currentValue = '8';
    const attack = (id:string, amount:number) => ({
      id, name:id, description:'', cost:'', usageRemaining:'',
      automation:{conditions:[], gains:[], statuses:[], costs:[{kind:'bar' as const,name:'Combat AP',amount}]},
    });
    sheet.inventory = [{id:'blade',name:'Blade',equipped:true,quantity:1,status:'equipped',description:'',macros:[],
      actions:[attack('normal',2),{...attack('special',1),requiresSpellSchool:'Bard'}]}];
    sheet.spells = [{id:'song',name:'Song',magicSchool:'Bard',macros:[],description:'',resourceCost:'',
      usageRemaining:'',totalUsage:'',level:'1',color:'',actions:[attack('cast',2),{...attack('redirect',1),isSpellCast:false}]}];
    return sheet;
  }
  const use = (s:Sheet,id:string) => ({...s,...executeAction(s,'inventory','blade',id)});
  const cast = (s:Sheet,id='cast') => ({...s,...executeAction(s,'spells','song',id)});
  it('requires the correct school and an equipped weapon, even outside combat', () => {
    const s = weaponSheet();
    s.inCombat = false;
    expect(() => use(s,'special')).toThrow(/Bard/);
    expect(() => use(cast(s,'redirect'),'special')).toThrow(/Bard/);
    s.spells[0].magicSchool = 'Other';
    expect(() => use(cast(s),'special')).toThrow(/Bard/);
    s.spells[0].magicSchool = 'Bard';
    s.inventory[0].equipped = false;
    expect(() => use(cast(s),'special')).toThrow(/kuşan/);
  });
  it('grants one non-stacking use, cleared by a different action or passing time', () => {
    const s = cast(cast(weaponSheet()));
    const used = use(s,'special');
    expect(used.bars[0].currentValue).toBe('3');
    expect(() => use(used,'special')).toThrow(/Bard/);
    expect(() => use(use(s,'normal'),'special')).toThrow(/Bard/);
    expect(() => use({...s,inventory:expireFollowUps(s.inventory)},'special')).toThrow(/Bard/);
    expect(s.inventory[0].actions?.[1].followUpReady).toBe(true);
  });
});

describe('equipped instrument', () => {
  const makeSheet = () => {
    const {sheet} = fixture(true);
    sheet.bars[0].currentValue = '4';
    const action = (id:string) => ({
      id,name:id,cost:'',description:'',usageRemaining:'',
      automation:{conditions:[],statuses:[],gains:[],costs:[{kind:'bar' as const,name:'Combat AP',amount:1}]},
    });
    sheet.inventory = [{id:'violin',name:'Violin',equipped:true,quantity:1,status:'equipped',description:'',macros:[],
      actions:[
        {...action('prepare'),instrumentAction:'resonance'},
        {...action('counter'),instrumentAction:'countermelody',maxUsage:'1',usageRemaining:'0',replenishOnNatural20:true},
        {...action('bonus'),instrumentAction:'bonus-damage'},
      ]}];
    sheet.spells = [{id:'song',name:'Song',magicSchool:'Bard',macros:[],description:'',resourceCost:'',
      usageRemaining:'',totalUsage:'',level:'Level 3',color:'',actions:[action('cast'),{...action('redirect'),isSpellCast:false}]}];
    return sheet;
  };
  it('holds resonance for one eligible cast without charging twice', () => {
    const s = makeSheet();
    const ready = {...s,...executeAction(s,'inventory','violin','prepare')};
    expect(() => executeAction(ready,'inventory','violin','prepare')).toThrow(/hazır/);
    const cast = () => executeAction(ready,'spells','song','cast');
    expect(executeAction(ready,'spells','song','redirect').resonating).toBe(false);
    ready.spells[0].level = 'Level 5';
    expect(cast().resonating).toBe(false);
    ready.spells[0].level = '2';
    ready.spells[0].magicSchool = 'Other';
    expect(cast().resonating).toBe(false);
    ready.spells[0].magicSchool = 'Bard';
    const result = cast();
    expect(result.resonating).toBe(true);
    expect(result.bars[0].currentValue).toBe('2');
    expect(instrumentEffects(result.inventory).resonance).toBe(false);
  });
  it('requires equipped gear for the passive and natural 20 refill', () => {
    const s = makeSheet();
    expect(bardDamageText(455)).toBe('682 Ses');
    expect(instrumentEffects(s.inventory).bonus).toBe(true);
    const inventory = replenishNatural20(s.inventory);
    expect(inventory[0].actions?.[1].usageRemaining).toBe('1');
    expect(() => executeAction({...s,inventory,inCombat:false},'inventory','violin','counter')).toThrow(/savaşta/);
    s.inventory[0].equipped = false;
    expect(instrumentEffects(s.inventory).bonus).toBe(false);
    expect(replenishNatural20(s.inventory)).toBe(s.inventory);
    expect(() => executeAction(s,'inventory','violin','prepare')).toThrow(/kuşan/);
  });
});

describe('equipment resource choices',()=>{
  it('shares one AP cost, consumes only selected ammunition, keeps the template and rejects stale selections',()=>{
    const {sheet,item,action}=fixture(true);
    sheet.bars[0].currentValue='4';
    const ammo={...item,id:'ammo',quantity:2,actions:[]};
    sheet.generalItems.push(ammo);
    action.automation={conditions:[],costs:[{kind:'bar',targetId:'bar_cap',name:'AP',amount:2}],gains:[],statuses:[]};
    action.options=[{label:'Empty',costs:[{kind:'item',name:'Unavailable',targetId:'none',amount:1}]},
      {label:'Needle',costs:[{kind:'item',name:'Needle',targetId:'ammo',amount:1}],macros:[{id:'m',name:'Hit',formula:'1d20'}]}];
    const cast=(index:number)=>executeAction(sheet,'generalItems',item.id,action.id,1,index);
    expect(()=>cast(0)).toThrow();
    expect(()=>cast(2)).toThrow();
    const paid=cast(1);
    expect(paid.bars[0].currentValue).toBe('2');
    expect(paid.generalItems[1].quantity).toBe(1);
    expect(paid.resolvedAction.macros?.[0].formula).toBe('1d20');
    expect(paid.generalItems[0].actions?.[0].options).toHaveLength(2);
    expect(ammo.quantity).toBe(2);
    ammo.quantity=0;
    expect(()=>cast(1)).toThrow();
  });
  it('permits crafting from zero stock and calculates variable costs once',()=>{
    const {sheet,action,item}=fixture(true);
    item.quantity=0;
    action.automation={conditions:[],costs:[],gains:[{kind:'item',targetId:item.id,name:'Wand',amount:1}],statuses:[]};
    action.spend={bar:'mana',label:'Mana',min:1};
    action.macros=[{name:'Damage',id:'m',formula:'150 * $units'}];
    const cast=(n:number)=>executeAction(sheet,'generalItems',item.id,action.id,1,0,n);
    for(const n of [0,-1,0.5,3,NaN])expect(()=>cast(n)).toThrow();
    const paid=cast(2);
    expect(paid.generalItems[0].quantity).toBe(1);
    expect(paid.bars[3].currentValue).toBe('0');
    expect(paid.resolvedAction.macros?.[0].formula).toBe('150 * 2');
  });
});

it('loads mixed doses once, refuses overflow, and fires only the chosen supply',()=>{
  const {sheet,item,action}=fixture(true);
  const options=['red','blue'].map((label,i)=>({label,doseId:label,costs:[{name:'Mana',kind:'bar' as const,targetId:'mana',amount:i+1}]}));
  const plan={conditions:[],gains:[],costs:[],statuses:[]};
  const load={...action,usageRemaining:'',maxUsage:'',automation:plan,options,manualOutcome:true,magazine:'load' as const,spend:{min:1,label:'Doses',bar:'mana'}};
  const fire={...load,id:'fire',spend:undefined,magazine:'fire' as const,options:options.map(o=>({...o,costs:[]}))};
  sheet.inventory=[{...item,id:'launcher',equipped:true,actions:[load,fire],magazine:{capacity:4,loaded:{}}}];
  sheet.bars[3].currentValue='10';
  const use=(id:string,index:number,n:number)=>{
    const next=executeAction(sheet,'inventory','launcher',id,1,index,n);
    sheet.inventory=next.inventory;sheet.bars=next.bars;
  };
  use(action.id,1,2);
  expect(sheet.bars[3].currentValue).toBe('6');
  expect(()=>use('fire',0,1)).toThrow();
  expect(()=>use(action.id,0,3)).toThrow();
  use(action.id,0,2);
  use('fire',1,1);
  expect(sheet.inventory[0].magazine?.loaded).toEqual({red:2,blue:1});
  expect(sheet.bars[3].currentValue).toBe('4');
});

it('recharges only an available slot and charges the material exactly once',()=>{
  const {sheet,item,action}=fixture(true);
  const refill={...action,id:'refill',rechargeActionId:action.id,usageRemaining:'',maxUsage:'',
    automation:{conditions:[],gains:[],statuses:[],costs:[{kind:'bar' as const,targetId:'mana',name:'Mana',amount:1}]}};
  item.actions=[action,refill];
  const use=()=>executeAction(sheet,'generalItems',item.id,'refill');
  expect(use).toThrow(/dolu/);
  action.usageRemaining='0';
  const result=use();
  expect(result.generalItems[0].actions?.[0].usageRemaining).toBe('2');
  expect(result.bars[3].currentValue).toBe('1');
  refill.rechargeActionId='missing';
  expect(use).toThrow(/bulunamadı/);
});

it('applies Speech to the next attack once and preserves the original cost',()=>{
  const {sheet,item,action}=fixture(true);
  sheet.statuses.push({id:'buff',active:true,name:'Speech',duration:'1',effects:[],description:'',nextAttackSpeech:true});
  sheet.bars.push({id:'bar_hp',name:'HP',currentValue:'100',maxValue:'100'});
  action.automation={conditions:[],costs:[{kind:'bar',targetId:'bar_cap',amount:2,name:'AP'}],gains:[],statuses:[]};
  action.macros=[{id:'attack',name:'Attack',formula:'1d20'}];
  const cast=()=>executeAction(sheet,'generalItems',item.id,action.id);
  expect(cast().resolvedAction.speech).toBe('discount');
  expect(cast().statuses).toHaveLength(0);
  sheet.bars.at(-1)!.currentValue='97';
  expect(cast).toThrow();
  sheet.bars[0].currentValue='2';
  expect(cast().resolvedAction.speech).toBe('heal');
  expect(action.automation.costs[0].amount).toBe(2);
});

it('requires distinct ingredients and saves only the selected mixture',()=>{
  const {sheet,item,action}=fixture(false);
  action.mixture={count:3,effects:['a','b','c','d']};
  const mix=(inputs:number[])=>executeAction(sheet,'generalItems',item.id,action.id,1,0,0,inputs);
  expect(()=>mix([1,1,2])).toThrow();
  expect(()=>mix([1,2])).toThrow();
  expect(mix([1,2,0]).statuses[0].description).toBe('b · c · a');
  expect(action.automation?.statuses).toHaveLength(0);
});

it('produces a direct targeted infection and spends exactly one production right',()=>{
  const {sheet}=fixture(false);
  sheet.values.level=5;
  const {actions,id,name}=readBlueprint(JSON.stringify({version:1,type:'spell',name:'Infecto',school:'Poxmaster',level:'3',actions:[{name:'Cast',costs:[{kind:'bar',name:'Combat AP',amount:2}]}]}));
  const action=actions[0];
  Object.assign(action,{mechanic:'infection',mixture:{count:3,effects:Array.from({length:10},(_,i)=>'Effect '+i)}});
  sheet.spells=[{id,name,description:'',level:'3',magicSchool:'Poxmaster',color:'',resourceCost:'2 AP',totalUsage:'3',usageRemaining:'2',macros:[],actions}];
  const result=executeAction(sheet,'spells',id,action.id,1,0,0,[0,2,6]);
  expect(result.spells[0].usageRemaining).toBe('1');
  expect(result.statuses).toEqual([]);
  expect(result.resolvedAction.battleEvent?.[0]).toMatchObject({limit:1,effects:[
    {kind:'status',status:{tags:['Infection','Reduced Movement','Debuff']}},
    {kind:'status',status:{turnDamage:50,rounds:2}},
    {kind:'damage',type:'Poison',amount:100},
  ]});
  expect(()=>executeAction({...sheet,spells:[{...sheet.spells[0],usageRemaining:'0'}]},'spells',id,action.id,1,0,0,[0,2,6])).toThrow(/uses left/);
});

it('turns an automated HP gain into damage under Decay, without charging extra consumable uses',()=>{
  const {sheet,item,action}=fixture(false);
  sheet.bars.push({id:'bar_hp',name:'HP',currentValue:'100',maxValue:'100'},{id:'bar_armor',name:'Armor',currentValue:'10',maxValue:'10'});
  sheet.statuses=[{id:'decay',name:'Decay',tags:['Decay'],active:true,duration:'1',description:'',effects:[]}];
  action.automation={conditions:[],costs:[],gains:[{kind:'bar',name:'HP',targetId:'bar_hp',amount:30}],statuses:[]};
  const result=executeAction(sheet,'generalItems',item.id,action.id);
  expect(result.bars.find(b=>b.id==='bar_hp')?.currentValue).toBe('80');
  expect(result.bars.find(b=>b.id==='bar_armor')?.currentValue).toBe('0');
  expect(result.generalItems[0].actions?.[0].usageRemaining).toBe('1');
});

it('records the actual source spell level on created caster statuses',()=>{
  const {sheet}=fixture(false);
  const {name,id,actions}=readBlueprint(JSON.stringify({version:1,type:'spell',name:'Ward',school:'Magic',level:'Level 3',actions:[{name:'Cast',statuses:[{name:'Ward',description:'',duration:2,unit:'round',modifiers:[]}]}]}));
  sheet.spells=[{name,id,magicSchool:'Magic',level:'Level 3',resourceCost:'',usageRemaining:'',totalUsage:'',description:'',color:'',macros:[],actions}];
  expect(executeAction(sheet,'spells',id,actions[0].id).statuses[0].spellLevel).toBe(3);
});
