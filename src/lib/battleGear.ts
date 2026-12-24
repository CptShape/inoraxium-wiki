import {retryEligible} from './talents';
import {systemFor} from './characterSystems';
import {instanceParams,policyFor,withStatus} from './statusCatalog';
import type {CharacterData,CharacterStatus} from '../types/character';
import {gearDisabled,mentalMode} from './combatRules';
import {battleRerolls} from './battleStart';
import {combatSnapshot,initiativeEffects,rollInitiative} from './battleEncounter';

export function activeItems(c:CharacterData){
 return (c.inventory||[]).filter(i=>i.equipped&&i.quantity>0&&!gearDisabled(i,c.statuses));
}
export const sibbirItems=(c:CharacterData)=>activeItems(c).filter(i=>i.magical&&(i.magicLevel==null||i.magicLevel<=5));
export function gearPower(c:CharacterData,key:string){
 return activeItems(c).flatMap(i=>i.actions||[]).find(a=>a.mechanic===key);
}
export function spendUse(c:CharacterData,id:string):CharacterData{
 const action=activeItems(c).flatMap(i=>i.actions||[]).find(a=>a.id===id);
 if(!action||!(Number(action.usageRemaining)>=1))throw Error('Ekipman hakkı yok.');
 return {...c,inventory:c.inventory!.map(i=>i.actions?.includes(action)?{...i,actions:i.actions.map(a=>a===action?{...a,usageRemaining:String(Number(a.usageRemaining)-1)}:a)}:i)};
}
export const mistText='Ölümcül darbe iptal · Beyaz sis 1 tur · 10 m sis yayılır';
export function mistGuard(c:CharacterData,hp:number,loss:number){
 const power=gearPower(c,'mist');
 if(!power||!(Number(power.usageRemaining)>0)||hp<=0||loss<hp)return;
 const status:CharacterStatus={name:'Beyaz sis',id:crypto.randomUUID(),description:'Hasar veremez veya alamaz. 10 m sis.',tags:['Mist','Magic','Buff'],durationType:'round',duration:'1',durationEndBehavior:'delete',active:true,effects:[]};
 const rules=systemFor(c)?.statusRules;
 const applied=instanceParams({...status,appliedBy:{actor:c.name,action:power.name}},rules);
 return {...spendUse(c,power.id),statuses:withStatus(c.statuses||[],applied,policyFor(applied,rules).p)};
}
export function rerollSources(c:CharacterData,experiment?:import('../types/character').CharacterAction['experiment'],passed?:boolean){
 return [{key:'bank',label:'Karakter',count:c.rerolls||0},{key:'battle',label:'Savaş',count:battleRerolls(c.battleResources)},
 ...(c.features||[]).filter(f=>retryEligible(f,experiment,passed)).map(f=>({key:'experiment:'+f.id,label:f.name+' · Başarısız deney zarı · ∞',count:1})),
 ...activeItems(c).flatMap(i=>(i.actions||[]).filter(a=>a.mechanic==='inspiration').map(a=>({key:'item:'+a.id,label:i.name+' · Doğal 1 riski',count:Number(a.usageRemaining)||0})))];
}
export function payReroll(c:CharacterData,key:string,experiment?:import('../types/character').CharacterAction['experiment'],passed?:boolean):CharacterData{
 if(!rerollSources(c,experiment,passed).some(s=>s.key===key&&s.count>=1))throw Error('Bu kaynaktan reroll hakkı kalmadı.');
 if(key.startsWith('experiment:'))return c;
 if(key==='bank')return {...c,rerolls:c.rerolls!-1};
 if(key==='battle')return {...c,battleResources:{...c.battleResources!,spent:c.battleResources!.spent+1}};
 return spendUse(c,key.slice(5));
}
export function ilgenInitiative(c:CharacterData,caster:boolean,die:()=>number){
 const row=combatSnapshot(c);
 const rule=mentalMode(c.statuses,'wis',c.bars,caster||initiativeEffects(c).advantage?'adv':'normal');
 const d4=rule.sides?Math.sign(rule.sides)*Math.ceil(die()/5):0;
 row.initiativeBonus+=rule.bonus+d4+(caster?0:-6);
 return rollInitiative(row,rule.mode,()=>(die()-1)/20);
}
export function elemental(type:string){
 return /^(fire|ates|ateş|ice|cold|soguk|buz|lightning|electricity|electric|elektrik|yildirim|thunder|wind|water|air|earth|lava|su|hava|toprak|ruzgar)$/i.test(type);
}
