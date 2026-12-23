import {it,expect} from 'vitest';
import {quickCharacter,combatSnapshot,initiativeEffects} from './battleEncounter';
import {applyEffects,castMessage,validSelection,makeReceipt,reverseEffects} from './battleEvents';
import {applyCharacterTimeProgression as progress} from './characterTime';
import {d20Check,mentalMode} from './combatRules';
import {bladeClone,lastHit,nextBlade} from './polymorph';
import {sinTurn} from './sinomorph';
import {replayMessage} from './battleReplay';
import type {CharacterStatus} from '../types/character';

const base=()=>quickCharacter({name:'Example',hp:100,armor:25,ac:10,initiative:10,armorType:1,ap:{combat:4,movement:5,reaction:2}},'example');
const marker=(tag:string):CharacterStatus=>({name:tag,id:tag,description:'',duration:'1',durationType:'battle',effects:[],tags:[tag]});

it('records one combined last hit across damage components, restores the previous hit on undo and forgets it at battle end',()=>{
 const c=base();
 const hit=applyEffects(c,[{kind:'damage',amount:20},{kind:'damage',amount:8}],()=>1,{battle:'b'}).sheet;
 expect(lastHit(hit)).toMatchObject({armor:25,hp:3});
 const next=applyEffects(hit,[{kind:'damage',amount:4}],()=>1,{battle:'b'}).sheet;
 expect(lastHit(reverseEffects(next,makeReceipt('r',1,hit,next)))).toEqual(lastHit(hit));
 expect(lastHit(progress(next,'end-battle'))).toBeUndefined();
});

it('compares close/ranged Mirror Image AC and stops the clone chain',()=>{
 const c=base();c.bars![0].currentValue='10';c.statuses=[bladeClone(50)];
 expect(applyEffects(c,[{kind:'damage',attack:12,amount:20,projectile:true}]).damageDealt).toBe(0);
 expect(applyEffects(c,[{kind:'damage',attack:12,amount:20}]).damageDealt).toBe(20);
 expect(['vordigor','vordigor50','vordigor40','vordigor30','vordigor20','vordigor10'].map(nextBlade)).toEqual([50,40,30,20,10,0]);
 expect(()=>bladeClone(0)).toThrow();
});

it('uses Constitution roll bonuses without changing HP and expires Focus once',()=>{
 const c=applyEffects(base(),[{kind:'status',status:{name:'Focus',tags:['Heightened Focus']}},{kind:'status',status:{name:'Iron Blood',tags:['Iron Blood','Short Rest Potion']}}]).sheet;
 c.bars!.push({id:'bar_exhaustion',name:'Exhaustion',currentValue:'0',maxValue:'10'});
 expect(initiativeEffects(c).advantage).toBe(true);
 expect(d20Check(c,'con',1,()=>10)).toBe(14);
 const after=progress(progress(c,'skip-minute',{minutes:15}),'short-rest');
 expect(initiativeEffects(after).advantage).toBe(false);
 expect(d20Check(after,'con',1,()=>10)).toBe(11);
 expect(after.bars!.at(-1)?.currentValue).toBe('1');
});

it('ties fail, two stuns end the burden and mental disadvantage does not affect DEX',()=>{
 const s=marker('Physical Burden');
 const c={...base(),statuses:[s]};
 const first=sinTurn(c,base(),s,()=>10);
 expect(first.skip).toBe(true);
 const second=sinTurn(first.target,base(),first.target.statuses![0],()=>10);
 expect(second.skip).toBe(true);expect(second.target.statuses).toEqual([]);
 const penalty={...marker('Mental'),tags:['Mental','Disadvantage']};
 expect(mentalMode([penalty],'dex').mode).toBe('normal');
 expect(mentalMode([penalty],'wis').mode).toBe('disadv');
 expect(mentalMode([marker('Berserker'),marker('Next Attack')],'dex',[],'normal',true).cancelled).toBe(true);
});

it('stacks absorption, rejects invalid MOD allocations and keeps one d20 result with Vanity',()=>{
 const c=base();c.bars![0].currentValue='50';c.statuses=[marker('Absorb Damage'),{...marker('Absorb Damage'),id:'two'}];
 const hit=applyEffects(c,[{kind:'damage',amount:10},{kind:'damage',amount:20}]).sheet;
 expect(combatSnapshot(hit).vitals.hp.current).toBe(80);expect(hit.statuses).toHaveLength(0);
 const groups=[{label:'Target',limit:1,effects:[{kind:'status' as const,mechanic:'idealSelf',status:{name:'Ideal'}}]}];
 const choice={targets:['a'],combo:false};
 expect(validSelection(groups,[{...choice,ideal:['dex','dex','str']}])).toBe(true);
 expect(validSelection(groups,[{...choice,ideal:['dex','ac','hp']}])).toBe(false);
 const data={rolls:[{name:'DEX',value:12,expression:'1d20'},{name:'Damage',value:45}]};
 expect(replayMessage(data,()=>0,'confidence').rolls[0].value).toBe(12);
 expect(replayMessage(data,()=>0,'doubt').rolls.map(r=>r.value)).toEqual([1,45]);
});

it('uses a raw d20 and a capped percentage for Evolution',()=>{
 const msg=castMessage(marker('Check'),{name:'Risk',mechanic:'evolution',id:'e',cost:'',usageRemaining:'',description:''},[{name:'d20',value:2},{name:'Risk',value:10}],1,'');
 expect(msg.text).toContain('DM');
});

it('locks forms on a hit, ends an active form and leaves a glancing blow alone',()=>{
 const c=base();
 c.statuses=[marker('Polymorph'),marker('Buff')];
 const lock={kind:'status' as const,onHit:true,status:{name:'Lock',tags:['Shape Lock'],rounds:3}};
 const attack={kind:'damage' as const,amount:10,attack:9};
 expect(applyEffects(c,[attack,lock]).sheet.statuses).toEqual(c.statuses);
 const hit=applyEffects(c,[{...attack,attack:18},lock]);
 expect(hit.sheet.statuses?.map(s=>s.name)).toEqual(['Buff','Lock']);
 const form={kind:'status' as const,mechanic:'transform',status:{name:'Form'}};
 expect(applyEffects(hit.sheet,[form]).statuses).toEqual([]);
 const second=progress(progress(hit.sheet,'end-turn'),'end-turn');
 expect(applyEffects(second,[form]).statuses).toEqual([]);
 expect(applyEffects(progress(second,'end-turn'),[form]).statuses).toHaveLength(1);
 expect(reverseEffects(hit.sheet,makeReceipt('hit',1,c,hit.sheet)).statuses).toContainEqual(marker('Polymorph'));
});

it('charges exhaustion once when the two-turn speed potion expires',()=>{
 const c=base();
 c.bars!.push({id:'bar_exhaustion',name:'Exhaustion',currentValue:'3',maxValue:'100'});
 c.statuses=[{...marker('Speed Potion'),duration:'2',durationType:'round'}];
 const next=progress(c,'end-turn'),end=progress(next,'end-turn');
 const exhaustion=(x:typeof c)=>x.bars!.find(b=>b.id==='bar_exhaustion')?.currentValue;
 expect(exhaustion(next)).toBe('3');
 expect(exhaustion(end)).toBe('4');
 expect(exhaustion(progress(end,'end-turn'))).toBe('4');
});

it('reverses only bite healing, after actual damage, and never heals on a miss',()=>{
 const c=base();
 c.statuses=[marker('Boiling Blood')];
 const bite={kind:'damage' as const,amount:40,leech:true,mechanic:'bite',attack:17};
 expect(applyEffects(c,[bite])).toMatchObject({healing:0,biteBacklash:40});
 expect(applyEffects(c,[{...bite,attack:2}])).toMatchObject({healing:0,biteBacklash:0});
 expect(applyEffects(c,[{...bite,mechanic:'other'}])).toMatchObject({healing:40,biteBacklash:0});
 expect(applyEffects(progress(c,'end-battle'),[bite])).toMatchObject({healing:40,biteBacklash:0});
});
