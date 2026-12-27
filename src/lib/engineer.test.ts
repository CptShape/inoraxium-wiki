import {describe,expect,it} from 'vitest';
import {emptyAutomation,executeAction,prepareAction,targets,castPlan,type Sheet} from './actionBlueprint';
import {quickCharacter} from './battleEncounter';
import {buildCharacterFormulaContext} from './characterContext';
import {applyCharacterTimeProgression} from './characterTime';
import {equipmentFailure,startRewards} from './engineer';
import {applyEffects,castMessage} from './battleEvents';
import {mentalMode} from './combatRules';
import {deathRules} from './deathSave';
import {payReroll} from './battleGear';
import type {CharacterAction,CharacterData,CharacterInventoryItem} from '../types/character';
import {ensurePotionFolders,destination} from './inventoryFolders';

const ability=(mechanic:string):CharacterAction=>({id:mechanic,name:mechanic,mechanic,cost:'',description:'',usageRemaining:'',manualOutcome:true,automation:emptyAutomation()});
const gear=(id:string,actions:CharacterAction[]=[]):CharacterInventoryItem=>({id,name:id,status:'equipped',macros:[],equipped:true,quantity:1,actions,effects:[],description:''});
function engineer(){
 const c=quickCharacter({name:'Engineer',ac:10,hp:200,armor:0,armorType:1,initiative:0,ap:{movement:4,combat:4,reaction:1}},'a');
 c.inCombat=true;
 c.bars!.push({id:'bar_pressure',name:'Pressure',currentValue:'6',maxValue:'20',color:'yellow'});
 c.otherAttributes!.push({id:'ap_movement',name:'Movement AP',value:'4'});
 const core=gear('core',[ability('sandevistan')]);
 core.grantedTraits=['PNEUMA Core'];
 c.inventory=[core];
 c.inventoryFolders=ensurePotionFolders();
 return c;
}
function book(c:CharacterData):Sheet{
 return {...c,bars:c.bars!,attributes:c.otherAttributes!,values:buildCharacterFormulaContext(c),inventory:c.inventory!,generalItems:[],statuses:c.statuses||[],spells:c.spells||[]};
}
function cast(c:CharacterData,entry:string,action:string,source:'inventory'|'spells'='inventory',text=''){
 const {inventory,spells,bars,statuses,resolvedAction}=executeAction(book(c),source,entry,action,1,0,undefined,[],text);
 return {...c,inventory,spells,bars,statuses,resolvedAction};
}
const value=(c:CharacterData,id:string)=>Number(c.bars!.find(b=>b.id==='bar_'+id)!.currentValue);

describe('Travel supplies',()=>{
 it('produces water on complete game hours and keeps the partial hour across rests and turns',()=>{
   const c=engineer();
   c.inventory!.push({...gear('heart'),equipped:false,hourlyProduction:{resourceId:'water',amount:2},
     localVariables:[{id:'water',kind:'resource',description:'tbsp',value:'0'}]});
   const water=(s:CharacterData)=>s.inventory!.at(-1)!.localVariables![0].value;
   const before=applyCharacterTimeProgression(c,'skip-minute',{minutes:59.8});
   expect(water(before)).toBe('0');
   const after=applyCharacterTimeProgression(before,'end-turn');
   expect(water(after)).toBe('2');
   expect(water(applyCharacterTimeProgression(after,'end-battle'))).toBe('2');
   expect(water(applyCharacterTimeProgression(after,'long-rest',{minutes:120}))).toBe('6');
 });

 it('uses the same percentage and temporary modifier for drinking and injecting a dose',()=>{
   const c=engineer(), drink=ability('drink');
   drink.automation!.statuses.push({name:'Vitality',tags:['Refresh Dose','Superior Vitality'],description:'',duration:1,unit:'round',modifiers:[]});
   const p=gear('p',[drink]);
   p.folderId=destination(c.inventoryFolders!,'Potions');
   p.injection={kind:'healPercent',amount:60};
   p.quantity=2;
   c.inventory!.push(gear('sim',[ability('sim'),ability('inject')]),p);
   c.bars![0].currentValue='50';
   const ready=cast(c,'sim','sim');
   expect(ready.inventory.at(-1)!.quantity).toBe(2);
   for(const result of [cast(ready,'sim','inject'),cast(c,'p','drink')]){
     expect(value(result,'hp')).toBe(170);
     expect(result.inventory.at(-1)!.quantity).toBe(1);
     expect(result.statuses[0].effects).toMatchObject([{targetId:'con_mod',value:'1'}]);
     const again=cast(result,'p','drink');
     expect(again.statuses).toHaveLength(1);
     expect(applyCharacterTimeProgression(again,'end-turn').statuses).toHaveLength(0);
   }
 });

 it('wakes the drinker only on consumption, resetting daily uses without spending game hours',()=>{
   const c=engineer(), drink=ability('use'), daily=ability('daily');
   daily.usageRemaining='0';daily.maxUsage='3';daily.replenishTrigger='long-rest';daily.replenishAmount='3';
   drink.automation!.costs.push({kind:'item',targetId:'p',name:'p',amount:1});
   c.inventory!.push(gear('sim',[ability('sim'),ability('inject'),daily]),{
     ...gear('p',[drink]),onConsume:'wakeAndRest',folderId:destination(c.inventoryFolders!,'Potions')});
   c.statuses=['Sleep','Unconscious'].map(name=>({name,id:name,description:'',duration:'1',tags:[name],effects:[],active:true}));
   const ready=cast(c,'sim','sim');
   expect(ready.statuses).toHaveLength(2);
   for(const result of [cast(ready,'sim','inject'),cast(c,'p','use')]){
     expect(result.statuses.map(s=>s.name)).toEqual(['Unconscious']);
     expect(result.inventory[1].actions![2].usageRemaining).toBe('3');
     expect(result.inventory[2].quantity).toBe(0);
     expect(value(result,'pressure')).toBe(20);
   }
 });

 it('boosts jump distance without granting AP and prevents impact only until battle end',()=>{
   const c=engineer();
   c.statuses=['Cricket Jump','Mastercrafted Featherfall'].map(name=>({name,id:name,description:'',duration:'1',
     durationType:'battle',durationEndBehavior:'delete',tags:[name],effects:[],active:true}));
   expect(prepareAction(ability('jump'),targets(book(c))).resultText).toContain('34 m');
   const hit=(s:CharacterData,type:string)=>value(applyEffects(s,[{kind:'damage',type,amount:50}]).sheet,'hp');
   expect(hit(c,'Fall')).toBe(200);
   expect(hit(c,'Push Impact')).toBe(200);
   expect(hit(c,'Physical')).toBe(150);
   expect(hit(applyCharacterTimeProgression(c,'end-battle'),'Fall')).toBe(150);
 });
});

describe('Engineer features and equipment',()=>{
 it('pays once on each combat transition and never charges for experiment rerolls',()=>{
   const c=engineer();
   c.inCombat=false;
   c.inventory!.push(gear('tools'),gear('kit'));
   c.features=[{name:'Salvage',description:'',id:'salvage',group:'Engineer',effects:[],rewards:{start:'tools',end:'kit'}},
     {name:'Safety',description:'',id:'safety',group:'Engineer',effects:[],experimentRetry:true}];
   const start=startRewards(startRewards(c));
   expect(start.inventory!.map(i=>i.quantity)).toEqual([1,2,1]);
   const end=applyCharacterTimeProgression(applyCharacterTimeProgression(start,'end-battle'),'end-battle');
   expect(end.inventory!.map(i=>i.quantity)).toEqual([1,2,2]);
   expect(payReroll(c,'experiment:safety')).toBe(c);
   expect(()=>payReroll(c,'experiment:wrong')).toThrow();
 });
 it('refreshes limited talent actions on the right rest and keeps passive traits out of statuses',()=>{
   const c=engineer();
   c.features=[{id:'age',name:'Immortal',group:'Special',description:'',effects:[],grantedTraits:['Yaşlanmaz'],
     actions:[{...ability('check'),usageRemaining:'0',maxUsage:'2',replenishTrigger:'long-rest',replenishAmount:'2'}]}];
   const age=[{kind:'status' as const,mechanic:'age',amount:40,status:{name:'Age'}}];
   expect(applyEffects(c,age,()=>1,{age:80,extreme:true}).statuses).toHaveLength(0);
   c.features[0].active=false;
   expect(applyEffects(c,age,()=>1,{age:80,extreme:true}).statuses).toHaveLength(1);
   const short=applyCharacterTimeProgression(c,'short-rest');
   expect(short.features![0].actions![0].usageRemaining).toBe('0');
   const long=applyCharacterTimeProgression(short,'long-rest');
   expect(long.features![0].actions![0].usageRemaining).toBe('2');
   expect(long.features![0].active).toBe(false);
 });
 it('collects end-only rewards once per enabled talent',()=>{
   const c=engineer();c.inCombat=false;
   c.inventory!.push(gear('kit'));
   c.features=['one','two','disabled'].map(id=>({id,name:id,group:'Craft',description:'',effects:[],active:id!=='disabled',rewards:{end:'kit'}}));
   const end=applyCharacterTimeProgression(startRewards(c),'end-battle');
   expect(end.inventory![1].quantity).toBe(3);
 });
 it('grants Pressure only for paid movement, with a floor during Sandevistan and checks on repeated starts',()=>{
   const c=engineer();
   const plan={...emptyAutomation(),costs:[{kind:'bar' as const,targetId:'bar_map',amount:2,name:'Movement AP'}]};
   expect(castPlan(plan,targets(book(c)),true).gains[0].amount).toBe(2);
   expect(castPlan(plan,targets(book(c)),false).gains).toEqual([]);
   c.inventory![0].actions!.push({...ability('drain'),automation:{...emptyAutomation(),costs:[{kind:'bar',targetId:'bar_pressure',name:'Pressure',amount:1}]}});
   const toggle=(s:CharacterData)=>cast(s,'core','sandevistan');
   const first=toggle(c);
   expect(value(first,'map')).toBe(9);
   expect(value(first,'pressure')).toBe(10);
   expect(mentalMode(first.statuses,'int').bonus).toBe(5);
   expect(()=>cast(first,'core','drain')).toThrow(/10 Pressure/);
   const second=toggle(toggle(first));
   expect(second.resolvedAction.macros![0].formula).toContain('DC(15');
   const third=toggle(toggle(second));
   expect(third.resolvedAction.macros![0].formula).toContain('DC(18');
   const rest=applyCharacterTimeProgression(third,'long-rest');
   expect(value(rest,'pressure')).toBe(20);
   expect(value(rest,'map')).toBe(4);
   expect(toggle(rest).resolvedAction.macros?.length||0).toBe(0);
 });
 it('allows a manually injected dose once and never derives an automatic death save from prose',()=>{
   const c=engineer();
   const pot=gear('potion');pot.folderId=destination(c.inventoryFolders!,'Potions');pot.injection={kind:'heal',amount:100};
   const prepare=ability('sim');
   prepare.automation!.costs.push({kind:'bar',name:'Combat AP',targetId:'bar_cap',amount:1});
   const device=gear('device',[prepare,ability('inject')]);device.description='death save otomatik başarılı';
   c.inventory!.push(device,pot);
   c.bars![0].currentValue='50';
   const ready=cast(c,'device','sim');
   expect(value(ready,'cap')).toBe(3);
   expect(ready.inventory.at(-1)!.quantity).toBe(1);
   expect(deathRules(ready).mode).toBe('normal');
   expect(()=>cast(ready,'device','sim')).toThrow();
   const after=cast(ready,'device','inject');
   expect(value(after,'hp')).toBe(150);
   expect(value(after,'cap')).toBe(3);
   expect(after.inventory.at(-1)!.quantity).toBe(0);
   expect(()=>cast(after,'device','inject')).toThrow();
 });
 it('maps failed equipment checks to self-only consequences, preserving DC equality',()=>{
   const die={name:'CON',value:14,dc:15};
   const event=castMessage(gear('core'),ability('sandevistan'),[die],1,'');
   expect(event.groups![0].effects[0]).toMatchObject({mechanic:'equipmentFailure',status:{rounds:2}});
   expect(equipmentFailure('sandevistan',{...die,value:15})).toEqual([]);
   expect(equipmentFailure('endurance',die,65)[0].amount).toBe(65);
 });
 it('ignores Flash and Disruptor, loses Obscura invisibility on actual damage, and catches falls once',()=>{
   const c=engineer();
   c.inventory!.push(gear('legs',[{...ability('emergencyKiss'),usageRemaining:'1',maxUsage:'1'}]));
   const mist=applyEffects(c,['Flash','Disruptor','Obscura'].map(name=>({kind:'status',status:{name,tags:[name]}})),()=>1,{cloak:true}).sheet;
   expect(mist.statuses!.map(s=>s.name)).toEqual(['Obscura','Obscura · Görünmezlik']);
   const fall=[{kind:'damage' as const,type:'Fall',amount:15}];
   const protectedSheet=applyEffects(mist,fall).sheet;
   expect(value(protectedSheet,'hp')).toBe(200);
   const injured=applyEffects(protectedSheet,fall).sheet;
   expect(value(injured,'hp')).toBe(185);
   expect(injured.statuses!.map(s=>s.name)).toEqual(['Obscura']);
 });
});
