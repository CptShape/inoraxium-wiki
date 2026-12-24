import type {CharacterData,CharacterStatus,CharacterAction} from '../types/character';
import {consumeArmed,d20Check,has,tagged} from './combatRules';
import {buildCharacterFormulaContext} from './characterContext';
import {combatSnapshot} from './battleEncounter';
import {editVital} from './battleVitals';

export const contests=['Physical Burden','Mental Burden','Enthrall','Fatal Attraction','Blind Rage'] as const;
export function sinTurn(target:CharacterData,owner:CharacterData,status:CharacterStatus,die:()=>number){
  const tag=contests.find(key=>tagged(status,key))!;
  const choices=tag==='Physical Burden'?['str','dex','con']:tag==='Mental Burden'?['int','wis','cha']:
    tag==='Fatal Attraction'?['con','cha']:tag==='Blind Rage'?['wis']:['int'];
  const v=buildCharacterFormulaContext(target),int=buildCharacterFormulaContext(owner).int_mod||0;
  const key=choices.reduce((best,k)=>(v[k+'_mod']||0)>(v[best+'_mod']||0)?k:best);
  const total=d20Check(target,key,v[key+'_mod']||0,die),dc=d20Check(owner,'int',int,die);
  target=consumeArmed(target);owner=consumeArmed(owner);
  const pass=total>dc;
  const successes=(status.contestWins||0)+Number(pass),fails=(status.contestLosses||0)+Number(!pass&&tag!=='Enthrall');
  const burden=tag.endsWith('Burden');
  const done=successes>=(tag==='Blind Rage'?3:2)||burden&&fails>=2;
  let text=key.toUpperCase()+' '+total+' / INT '+dc+' · '+(pass?'Başarı '+successes:tag==='Enthrall'?'Başarısız':'Başarısız '+fails);
  if(!pass){
    if(burden)text+=' · Tur atlandı';
    if(tag==='Fatal Attraction'){
      const loss=Math.floor(combatSnapshot(target).vitals.hp.max*Math.max(0,10+int)/100);
      if(loss)target=editVital(target,{field:'hp',input:'-'+loss},'');
      text+=' · HP −'+loss;
    }
    if(tag==='Blind Rage')text+=' · En yakın kişiye saldır';
    if(tag==='Enthrall')text+=' · Büyü sahibinin emrini uygula';
  }
  target={...target,statuses:target.statuses?.flatMap(s=>s.id!==status.id?[s]:done?[]:[{
    ...s,contestWins:successes,contestLosses:fails,
    ...(tag==='Enthrall'?{pending:pass?'':'Emri uyguladıysan onayla'}:{})
  }])};
  return {target,owner,skip:burden&&!pass,text:text+(done?' · Etki bitti':'')};
}

export const scales:Record<string,[string,number,number,string]>={
  muscleWeakness:['ap_movement',2,1,'MAP'],slowReflexes:['ac',1,1,'AC'],
  resolveWeakness:['attack',2,1,'Saldırı'],slowMind:['ap_combat',1,2,'AP']
};
export function scaleSin(action:CharacterAction,units:number){
  const [key,base,step,label]=scales[action.mechanic!];
  const penalty=base+Math.floor(units/step);
  action.battleEvent=structuredClone(action.battleEvent);
  const status=action.battleEvent?.[0]?.effects[0]?.status;
  if(!status)return;
  status.description=action.resultText=action.previewText=label+' −'+penalty;
  if(key==='attack')action.battleEvent![0].effects[0].amount=penalty;
  else status.modifiers={[key]:-penalty};
}

export function sinCleansing(statuses:CharacterStatus[]){
  return statuses.filter(s=>s.active===false||s.sustain||s.extraTurn||s.resumeAfter||tagged(s,'Ring Exhausted')||
    !s.sourceRow&&!s.tags?.some(t=>['Buff','Debuff','Curse','Control'].includes(t)));
}
export function sinSleep(c:CharacterData){
  const bar=c.bars?.find(b=>b.id==='bar_mutagen');
  if(!bar||!c.spells?.some(s=>!s.locked&&s.actions?.some(a=>a.mechanic==='evolution')))return c;
  const capacity=buildCharacterFormulaContext(c).mutagen_max;
  if(!Number.isFinite(capacity))return c;
  const amount=Math.max(0,Math.floor(capacity/2)-(has(c.statuses,'Hunger')?1:0));
  return {...c,bars:c.bars!.map(b=>b!==bar?b:{...b,currentValue:String(Math.max(0,Number(b.currentValue)-amount))})};
}

export type Payment={id:string;name:string;ap:number};
export class SustainChoice extends Error {
  constructor(readonly caster:string,readonly ap:number,readonly payments:Payment[]){
    super('Sürdürülecek büyüleri seç.');
  }
  get key(){return JSON.stringify([this.caster,this.ap,this.payments]);}
}
