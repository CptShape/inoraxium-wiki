import {afterEach,expect,it} from 'vitest';
import {dispellable} from './battleLinks';
import {cleanseDefaultReason} from './combatRules';
import {newSystem,bindCore,setSystems,validateSystem} from './characterSystems';
import {bloodDefaults,bloodCheck,bloodState,validBlood,collapsed} from './personalRules';
import {catalogOf,statusKey,instanceParams,withStatus} from './statusCatalog';
import {buildCharacterFormulaContext as values} from './characterContext';
import {periodicDamage,applyEffects,castMessage,makeReceipt,reverseEffects} from './battleEvents';
import {applyCharacterTimeProgression} from './characterTime';
import {validGroups,validTemplate} from './battleEventSchema';
import {executeAction,emptyAutomation,targets,weaponChoices} from './actionBlueprint';
import type {CharacterData,CharacterAction} from '../types/character';
import {upgradeSheet} from './sheetUpgrade';

const system=newSystem('test-realm','Test');
const base=bindCore({id:'demo',name:'Example',race:'Human',className:'Rogue',level:10,mainAttributes:[{id:'dex',value:'35',name:'DEX'}],
 secondaryAttributes:[{id:'gold',value:'201',name:'Gold'}],
 bars:[{id:'bar_hp',name:'HP',currentValue:'690',maxValue:'1000'},{id:'bar_cap',name:'Combat AP',currentValue:'4',maxValue:'4'}]},system);
const hit={kind:'bleed' as const,amount:25};
afterEach(()=>setSystems([]));

it('keeps the economy balance once, including XP and bonus references through another binding',()=>{
 const next=upgradeSheet(base,system);
 expect(next.secondaryAttributes?.some(a=>a.id==='gold')).toBe(false);
 expect(next.economy).toEqual({gold:201});
 expect(values(next).gold).toBe(201);
 expect(upgradeSheet(next,system)).toEqual(next);
 const action={name:'Income',id:'receive',usageRemaining:'',cost:'',description:'',automation:{...emptyAutomation(),gains:[{kind:'attribute' as const,targetId:'gold',amount:20,name:'Gold'}]}};
 const paid=executeAction({attributes:[{id:'gold',name:'Gold',value:'201'}],generalItems:[],spells:[],inventory:[],statuses:[],features:[{name:'Contracts',id:'contract',group:'Economy',description:'',effects:[],actions:[action]}] as CharacterData['features'],bars:next.bars!,values:values(next)},'features','contract','receive');
 expect(paid.attributeChanges.get('attribute:gold')).toBe(221);
});
it('applies independent bleed amounts, single expiry per turn and immunity before refresh',()=>{
 const a=applyEffects(base,[hit,{...hit,amount:10,rounds:3}]).sheet;
 expect(a.statuses?.map(s=>[s.ruleId,s.duration,s.turnDamage])).toEqual([['bleed','2',25],['bleed','3',10]]);
 const b=applyCharacterTimeProgression(applyCharacterTimeProgression(a,'end-turn'),'end-turn');
 expect(b.statuses?.map(s=>s.duration)).toEqual(['1']);
 expect(applyCharacterTimeProgression(b,'end-turn').statuses).toHaveLength(0);
 const denied=applyEffects(a,[hit],()=>1,{checkImmunity:()=> 'Kanama bağışıklığı'});
 expect(denied.sheet.statuses).toEqual(a.statuses);
 expect(denied.prevented).toHaveLength(1);
});
it('uses the system stacking policy without rewriting old instances and reverses replacements',()=>{
 const a=applyEffects(base,[hit]).sheet;
 setSystems([{...system,statusRules:{bleed:{stack:'strongest',rounds:4}}}]);
 expect(applyEffects(a,[{...hit,amount:5}]).sheet.statuses).toEqual(a.statuses);
 const b=applyEffects(a,[{...hit,amount:60}]).sheet;
 expect(b.statuses).toHaveLength(1);expect(b.statuses![0]).toMatchObject({turnDamage:60,duration:'4'});
 expect(reverseEffects(b,makeReceipt('test',1,a,b)).statuses).toEqual(a.statuses);
 setSystems([{...system,statusRules:{bleed:{stack:'refresh',rounds:4}}}]);
 expect(applyEffects(a,[{...hit,rounds:3,amount:1}]).sheet.statuses![0]).toMatchObject({turnDamage:1,duration:'3'});
 expect(applyEffects({...base,systemId:'other'},[hit]).sheet.statuses![0].duration).toBe('2');
});
it('keeps movement-based hook damage separate and keeps names and descriptions private in the index',()=>{
 const action={id:'spell',name:'Test',battleEvent:[{label:'target',effects:[{kind:'status',status:{name:'Hook Needle',tags:['Hook Needle','Bleed'],description:'private string'}}]}],automation:{...emptyAutomation(),statuses:[{name:'Example',unit:'round',duration:3,description:'private string',modifiers:[]}]}};
 const c={...base,name:'Secret Hero',spells:[{name:'Secret spell',actions:[action]}]} as unknown as CharacterData;
 const catalog=catalogOf([c],true);
 expect(catalog[statusKey('Hook Needle')].count).toBe(1);expect(catalog.bleed.count).toBe(0);
 expect(JSON.stringify(catalog)).not.toMatch(/Secret|private string/);
 expect(c.spells?.[0].actions?.[0].automation?.statuses[0].ruleId).toBe(statusKey('Example'));
});
it('applies allowed system parameters to self, linked and target effects without changing the definition',()=>{
 const id=statusKey('Slow');
 const rules={[id]:{roll:-2,modifiers:{ac:-1},rounds:3,damage:8}};
 setSystems([{...system,statusRules:rules}]);
 const b=applyEffects(base,[{kind:'status',status:{name:'Slow',rounds:1}}]).sheet;
 expect(b.statuses![0]).toMatchObject({duration:'3',ruleId:id,turnDamage:8,rollModifier:-2});
 expect(values(b).ac).toBe(values(base).ac-1);
 const s=instanceParams({id:'1',name:'Slow',duration:'1',description:'',effects:[],active:true},rules);
 expect(s.effects[0]).toMatchObject({targetId:'ac',value:'-1'});
 expect(()=>validateSystem({...system,statusRules:{[id]:{damage:-1}}})).toThrow();
});
it('binds only the second roll to the stab DOT, preserves armor type and rejects invalid rounds',()=>{
 const a:CharacterAction={name:'Stab',mechanic:'stab',id:'a',usageRemaining:'',cost:'',description:'',bleed:{ruleId:'bleed',rounds:4},macros:[{id:'b',name:'Bleed',formula:'20'}]};
 const choices=targets({bars:base.bars!,values:values(base),attributes:[],spells:[],statuses:[],generalItems:[],inventory:[{id:'blade',name:'Blade',quantity:1,equipped:true,actions:[{name:'Attack',macros:[{id:'hit',name:'Damage',formula:'50'}]}]}] as CharacterData['inventory']&{}});
 const op=weaponChoices(a,choices).options![0];
 expect(op?.battleEvent).toHaveLength(1);
 const message=castMessage({name:'Stab'} as NonNullable<CharacterData['spells']>[number],{...a,...op},[{name:'Damage',value:50},{name:'Bleed',value:20}],1,'');
 expect(message.groups![0].effects[1]).toMatchObject({kind:'bleed',amount:20,rounds:4});
 expect(validGroups([{label:'test',effects:[{...hit,rounds:0}]}])).toBe(false);
 expect(validTemplate([{label:'test',effects:[{...hit,rounds:2.5}]}],0)).toBe(false);
});
it('indexes the code-driven infection even on sheets with no active infections',()=>{
 const catalog=catalogOf([],false,true);
 const poison=catalog[statusKey('Enfeksiyon · Zehir')];
 expect(poison).toMatchObject({locked:true,tunable:['rounds','damage'],count:0});
 expect(poison.tags).toContain('Poison');
 expect(catalog[statusKey('Nefes')].locked).toBe(true);
});
it('uses identical per-turn damage for manual and tracked status instances and preserves explicit rounds',()=>{
 const rule={bleed:{rounds:4,stack:'strongest' as const}};
 const original=applyEffects(base,[hit]).sheet.statuses!;
 const s=instanceParams({...original[0],duration:'3',turnDamage:9},rule);
 expect(s.duration).toBe('3');
 expect(withStatus(original,s,rule.bleed)).toEqual(original);
 const next=withStatus(original,{...s,turnDamage:32},rule.bleed);
 expect(next).toHaveLength(1);
 expect(periodicDamage([...next,{...s,active:false}])).toMatchObject([{amount:32,kind:'damage'}]);
});
it('Blood has mutually exclusive ranges, optional carry and a single conditional end-turn check',()=>{
 const card=(n:number)=>({...base,core:{...base.core!,blood:{...bloodDefaults}},bars:[...base.bars!,{id:'bar_blood',name:'Blood',currentValue:String(n),maxValue:'40'}]});
 for(const [n,stage] of [[40,0],[32,0],[31,1],[23,1],[22,2],[16,2],[15,3],[9,3],[8,4],[1,4],[0,5]]){
   const c=card(n);expect(bloodState(c.core,c.bars)?.stage).toBe(stage);
 }
 const c=card(18);
 expect(values(c)).toMatchObject({dex_mod:7,ap_combat:3,ap_movement:6,bar_cap_current:3});
 c.core.blood.carry=true;expect(values(c).dex_mod).toBe(6);
 c.core.blood.enabled=false;expect(values(c)).toMatchObject({dex_mod:7,ap_combat:4,ap_movement:9});
 expect(values(card(12))).toMatchObject({dex_mod:5,ap_combat:2,ap_movement:3});
 const d=card(4);expect(bloodCheck(d.core,d.bars,[],()=>7)?.status).toBeUndefined();
 expect(bloodCheck(d.core,d.bars,[],()=>6)?.status?.tags).toContain('Unconscious');
 expect(collapsed(card(0))).toBe(true);
 expect(validBlood({...bloodDefaults,dizzy:32},40)).toBe(false);
});
it('derives all cast levels and inferred tags without merging source-specific tags at runtime',()=>{
 const spells=['Level 1','Level 4','Cantrip'].map(level=>({level,actions:[{battleEvent:[{effects:[{kind:'status',status:{name:'Poison'}}]}]}]}));
 const index=catalogOf([{spells} as unknown as CharacterData]);
 expect(index[statusKey('Poison')]).toMatchObject({levels:[1,4,0],tags:['Poison','Debuff','Magic']});
});
it('applies the policy before immunity checks, with independent physical and spell flags and immutable receipts',()=>{
 const id=statusKey('Test effect');
 const spell={kind:'status' as const,spell:true,level:4,status:{name:'Test effect',tags:['Mental','Buff'],rounds:1}};
 const prior=applyEffects(base,[spell]).sheet;
 expect(prior.statuses![0].spellLevel).toBe(4);
 setSystems([{...system,statusRules:{[id]:{spellLevel:2,addTags:['Physical','Poison'],removeTags:['Mental']}}}]);
 const immune=applyEffects(base,[spell],()=>10,{checkImmunity:(_,__,tags)=>tags.includes('Poison')?'immune':undefined});
 expect(immune.prevented).toEqual(['immune']);
 const added=applyEffects(prior,[spell]).sheet;
 const s=added.statuses![1];
 expect(s.spellLevel).toBe(2);
 expect(s.tags).toEqual(['Buff','Physical','Poison','Magic']);
 expect(dispellable(s)).toBe(true);
 expect(cleanseDefaultReason(s)).toMatch(/Seviye 2/);
 expect(added.statuses![0]).toEqual(prior.statuses![0]);
 expect(reverseEffects(added,makeReceipt('row',2,prior,added)).statuses).toEqual(prior.statuses);
 setSystems([{...system,statusRules:{[id]:{spellLevel:null,removeTags:['Buff']}}}]);
 const noMagic=applyEffects(base,[spell]).sheet.statuses![0];
 expect(noMagic.spellLevel).toBeUndefined();expect(noMagic.tags).toEqual(['Mental']);
 expect(dispellable(noMagic)).toBe(false);
 expect(spell.status.tags).toEqual(['Mental','Buff']);
});
it('handles bleed classification, self casts and linked items while respecting explicit zero and default scope',()=>{
 const id=statusKey('Form');
 const policy={bleed:{spellLevel:0,addTags:['Physical']},[id]:{spellLevel:null,addTags:['Physical'],removeTags:['Buff']}};
 setSystems([{...system,statusRules:policy}]);
 const bleed=applyEffects(base,[hit]).sheet.statuses![0];
 expect(bleed.spellLevel).toBe(0);expect(bleed.tags).toContain('Physical');expect(dispellable(bleed)).toBe(false);
 const action={id:'a',name:'Test',description:'',usageRemaining:'',cost:'',automation:{...emptyAutomation(),statuses:[{name:'Form',tags:['Buff','Magic','Caster'],unit:'round',duration:1,description:'',modifiers:[]}]}};
 const spells=[{id:'test',name:'Arc',level:'Level 4',totalUsage:'',actions:[action]}] as unknown as NonNullable<CharacterData['spells']>;
 const paid=executeAction({...base,systemId:system.id,attributes:[],statuses:[],bars:base.bars!,inventory:[],generalItems:[],spells,values:values(base)},'spells','test','a');
 expect(paid.statuses[0].spellLevel).toBeUndefined();expect(paid.statuses[0].tags).toEqual(['Caster','Physical']);
 const item=instanceParams({...paid.statuses[0],spellLevel:1,tags:['Magic','Item']},policy);
 expect(item.tags).toEqual(['Item','Physical']);expect(item.spellLevel).toBeUndefined();
 expect(()=>validateSystem({...system,statusRules:{[id]:{spellLevel:-1}}})).toThrow();
 expect(()=>validateSystem({...system,statusRules:{[id]:{spellLevel:1.5}}})).toThrow();
 expect(()=>validateSystem({...system,statusRules:{[id]:{addTags:['Buff'],removeTags:['Buff']}}})).toThrow();
});
