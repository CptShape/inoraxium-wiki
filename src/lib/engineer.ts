import {runTalents} from './talents';
import type {Operation,CastRoll} from './battleEventSchema';
import type {CharacterAction,CharacterSpell} from '../types/character';
import type {CharacterData,CharacterInventoryItem,CharacterBar,CharacterStatus,CharacterFeature} from '../types/character';
import {gearDisabled,has,tagged} from './combatRules';

export function rewardStock(items:CharacterInventoryItem[],features:CharacterFeature[]|undefined,phase:'start'|'end'){
 const rewards=new Map<string,number>();
 for(const feature of features||[]){
   const id=feature.rewards?.[phase];
   if(id&&feature.active!==false)rewards.set(id,(rewards.get(id)||0)+1);
 }
 if(!rewards.size)return items;
 return items.map(i=>rewards.has(i.id)?{...i,quantity:i.quantity+rewards.get(i.id)!}:i);
}
export function startRewards(sheet:CharacterData,opts?:Parameters<typeof runTalents>[2]){
 if(sheet.inCombat||!sheet.features?.some(f=>f.active!==false&&(f.rewards?.start||f.rewards?.end||f.triggers?.length)))return sheet;
 return runTalents({...sheet,inCombat:true,inventory:rewardStock(sheet.inventory||[],sheet.features,'start')},'battle-start',opts);
}
export function hasCore(c:Pick<CharacterData,'inventory'|'statuses'|'tags'>){
 return c.tags?.includes('PNEUMA Core')||c.inventory?.some(i=>i.equipped&&i.quantity>0&&!gearDisabled(i,c.statuses)&&
 (i.grantedTraits?.includes('PNEUMA Core')||i.name.includes('P.N.E.U.M.A.')));
}
export function movementSpend(before:CharacterBar[],after:CharacterBar[]){
 const value=(bars:CharacterBar[])=>Number(bars.find(b=>b.id==='bar_map')?.currentValue);
 return Math.max(0,value(before)-value(after))||0;
}
export function gainPressure(bars:CharacterBar[],amount:number){
 if(!amount)return bars;
 return bars.map(b=>b.id==='bar_pressure'?{...b,currentValue:String(Math.min(20,Number(b.currentValue)+amount))}:b);
}
export function hookDamage(statuses:CharacterStatus[]=[],spent:number){
 return Math.floor(statuses.reduce((v,s)=>v+(tagged(s,'Hook Needle')?s.movementDamage||0:0),0)*spent);
}
export function revealMist(c:CharacterData){
 if(!has(c.statuses,'Obscura Cloak'))return c;
 return {...c,statuses:c.statuses!.filter(s=>!tagged(s,'Obscura Cloak'))};
}
export function resetDay<T extends CharacterInventoryItem|CharacterSpell>(entries:T[]):T[]{
 return entries.map(item=>!item.actions?.some(a=>a.activations||a.triedObjects?.length)?item:{...item,actions:item.actions.map(a=>
   a.activations?{...a,activations:0}:a.triedObjects?{...a,triedObjects:[]}:a)});
}

export function equipmentFailure(mechanic:CharacterAction['mechanic'],roll?:CastRoll,failureDamage?:number):Operation[] {
 if(!roll?.dc||roll.value>=roll.dc)return [];
 const status=(name:string,tags:string[],rounds?:number):Operation=>({kind:'status',mechanic:'equipmentFailure',status:{name,tags,rounds}});
 if(mechanic==='sandevistan')return [roll.dc===15?status('Sandevistan · 2 tur Stun',['Stun','Skip Turn','Debuff'],2):status('Arcanic Psikoz',['Mental','Debuff'])];
 if(mechanic==='speedSyringe')return [{kind:'damage',mechanic:'equipmentFailure',type:'Direct HP loss',amount:failureDamage??5}];
 if(mechanic==='weather')return [status('Aerofall · Arıza',['Equipment','Debuff'])];
 if(mechanic==='endurance')return [{kind:'damage',mechanic:'equipmentFailure',type:'Physical',amount:failureDamage??5},status('Aerofall · Kontrol kaybı',['Equipment','Debuff'])];
 return [];
}

export function endEngineerBattle(statuses:CharacterStatus[]){
 return statuses.filter(s=>!s.tags?.some(t=>['Hook Needle','Burning','Obscura Cloak','Aerofall Guard'].includes(t)));
}
