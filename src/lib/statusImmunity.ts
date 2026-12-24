import type {CharacterData} from '../types/character';
import {buildCharacterFormulaContext} from './characterContext';
import {suppressed} from './combatRules';
import {immune} from './resistance';
import {fold} from './actionCombos';

const aliases:Record<string,string>={
  zehir:'poison',zehirlenme:'poison',hastalik:'disease',lanet:'curse',asit:'acid',
  korku:'fear',scared:'fear',scare:'fear',kiskirtma:'taunt',kanama:'bleed',
  sersemleme:'stun',uyku:'sleep',sessizlik:'silence',korluk:'blind',blindness:'blind'
};
function key(name:string){
  const normalized=fold(name.replace(/^resistance_/i,'').replace(/_/g,' '));
  return aliases[normalized]??normalized;
}

export type ImmunityWarning={reaction?:boolean;target:string;status:string;reasons:string[]};
export type AskImmunity=(warning:ImmunityWarning)=>Promise<boolean|undefined>;
export function immunityReason(warning:ImmunityWarning){
  return warning.status+' engellendi ('+warning.reasons.join(', ')+' bağışıklığı)';
}

type ImmunitySource=Pick<CharacterData,'resistances'|'statuses'|'inventory'|'tags'>;
export function matchingImmunities(sheet:ImmunitySource,active:Set<string>,tags:string[]){
  const resistances=sheet.resistances||[];
  const keys=new Set(tags.map(key));
  const reasons=resistances.filter(r=>active.has(r.id)&&(keys.has(key(r.name))||keys.has(key(r.id)))).map(r=>r.name);
  // A temporary grant can arrive on a sheet with no matching resistance row.
  for(const status of sheet.statuses||[]){
    if(suppressed(status,sheet.statuses||[],sheet.tags,sheet.inventory))continue;
    for(const effect of status.effects||[]){
      if(effect.active===false||!effect.targetId?.startsWith('resistance_')||!immune(effect.value))continue;
      if(!resistances.some(r=>r.id===effect.targetId)&&keys.has(key(effect.targetId))){
        reasons.push(effect.targetId.slice(11).replace(/_/g,' '));
      }
    }
  }
  return [...new Set(reasons)];
}

// Abort the transaction before asking. Retry against fresh sheets using the same rolls.
export class ImmunityDecisionNeeded extends Error {
  constructor(readonly id:string,readonly warning:ImmunityWarning){
    super(warning.target+' · '+warning.status+' için bağışıklık kararı gerekiyor.');
  }
}
export function immunityCheck(decisions:Map<string,boolean>,row:string,target:string){
  let occurrence=0;
  return (sheet:CharacterData,status:string,tags:string[])=>{
    if(!tags.length)return;
    const active=new Set<string>();
    buildCharacterFormulaContext(sheet,active);
    const reasons=matchingImmunities(sheet,active,tags);
    if(!reasons.length)return;
    const warning={target,status,reasons};
    const id=JSON.stringify([row,occurrence++,warning]);
    if(!decisions.has(id))throw new ImmunityDecisionNeeded(id,warning);
    if(decisions.get(id))return immunityReason(warning);
  };
}
