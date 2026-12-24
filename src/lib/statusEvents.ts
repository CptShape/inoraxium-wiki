import {runTalents} from './talents';
import {runPassives} from './spellTriggers';
import type {CharacterData,CharacterStatus} from '../types/character';
import {systemFor} from './characterSystems';
import {policyFor,statusEvents,type StatusEvent} from './statusCatalog';
import {applyEffects,periodicDamage,type Operation} from './battleEvents';
import {absorb} from './battleLinks';

export type StatusNotice={title:string;text:string};
type Options={
  ask?:(message:string)=>boolean;
  die?:()=>number; battle?:string; eligible?:CharacterStatus[];
  announce?:(note:StatusNotice)=>void;
  redirect?:(ops:Operation[])=>void;
};
const visibleName=(s:CharacterStatus)=>s.hidden?'Statü':s.name;
// Outside the tracker End Turn advances one complete personal cycle.
export function personalTurn(sheet:CharacterData,options:Options={}){
  for(const event of ['round-start','turn-start','turn-end','round-end'] as const)sheet=runStatusEvent(sheet,event,options);
  return sheet;
}

export function expiredStatuses(before:CharacterStatus[]=[],after:CharacterStatus[]=[]){
  return before.filter(s=>s.active!==false&&!after.some(a=>a.id===s.id&&a.active!==false));
}

// Only the triggering instance fires on expiry/dispel. Generated damage is terminal:
// it uses normal armor, resistance and shield rules without emitting a recursive event.
export function runStatusEvent(initial:CharacterData,event:StatusEvent,options:Options={}):CharacterData {
  if(event==='turn-start'||event==='turn-end'||event==='damage'||event==='cast')initial=runPassives(initial,event,options);
  if(event==='turn-start'||event==='turn-end'||event==='damage'||event==='cast'||event==='kill'||event==='long-rest')initial=runTalents(initial,event,options);
  const policies=systemFor(initial)?.statusRules;
  const ending=event==='expire'||event==='dispel';
  const candidates=ending?options.eligible||[]:(initial.statuses||[]).filter(s=>
    !options.eligible||options.eligible.some(old=>old.id===s.id&&old.active!==false));
  const active=candidates.filter(s=>s.active!==false);
  if(!active.length)return initial;
  let sheet=initial;
  const rule=(s:CharacterStatus)=>policyFor(s,policies).p;
  const triggers=active.filter(s=>s.turnDamage&&s.turnDamage>0&&(rule(s).trigger??'turn-start')===event);
  const damage=periodicDamage(triggers);
  if(damage.length){
    const hit=applyEffects(sheet,damage,options.die,{battle:options.battle,periodic:true});
    const notes:string[]=[];
    sheet=hit.spellHits.reduce((c,level)=>absorb(c,level,notes),hit.sheet);
    const names=[...new Set(triggers.map(visibleName))];
    options.announce?.({title:names.join(' · '),text:[statusEvents[event],hit.summary,...notes].join(' · ')});
    if(hit.redirects.length)options.redirect?.(hit.redirects);
  }
  if(ending)return sheet;
  // The existing time progression owns ordinary end-of-turn counters and minute durations.
  const due=new Set(active.filter(s=>event==='death'&&s.removal?.death||
    event!=='turn-end'&&s.durationType==='round'&&rule(s).countdown===event).map(s=>s.id));
  if(!due.size)return sheet;
  const ended:CharacterStatus[]=[];
  const statuses=(sheet.statuses||[]).flatMap(s=>{
    if(!due.has(s.id)||s.active===false)return [s];
    const remove=event==='death'&&s.removal?.death;
    if(!remove&&Number(s.duration)>1)return [{...s,duration:String(Number(s.duration)-1)}];
    ended.push(s);
    return !remove&&s.durationEndBehavior==='deactivate'?[{...s,active:false,duration:'0'}]:[];
  });
  return announceExpiry({...sheet,statuses},ended,options);
}
export function announceExpiry(sheet:CharacterData,ended:CharacterStatus[],options:Options={}){
  if(!ended.length)return sheet;
  options.announce?.({title:'Süre doldu',text:ended.map(visibleName).join(' · ')});
  return runStatusEvent(sheet,'expire',{...options,eligible:ended});
}
