import type {CharacterData} from '../types/character';
import type {InitiativeMode} from './battleEncounter';
import {fold} from './actionCombos';

export type DeathMode = InitiativeMode|'success'|'fail';
export interface DeathRule {
  bonus?:number; mode?:DeathMode; initialSuccess?:number; initialFail?:number;
}
export interface DeathState {
  successes:number; failures:number; mode:DeathMode|'auto'; bonus:number; dc:number;
}
const valid=(n:number)=>Number.isSafeInteger(n)&&n>=0&&n<=3;
export function validateDeath(state:DeathState) {
  if (!state || !valid(state.successes)||!valid(state.failures)||!Number.isSafeInteger(state.bonus)
    || !Number.isSafeInteger(state.dc)||Math.abs(state.bonus)>10000||Math.abs(state.dc)>10000
    || !['auto','normal','adv','disadv','success','fail'].includes(state.mode)) throw Error('Geçersiz death save ayarı.');
}
import {gearDisabled,suppressed} from './combatRules';
export function deathRules(sheet:CharacterData) {
  const sources=[
    ...(sheet.statuses||[]).filter(s=>!suppressed(s,sheet.statuses!,sheet.tags,sheet.inventory)),
    ...[...(sheet.inventory||[]),...(sheet.generalItems||[])].filter(i=>i.equipped&&i.quantity>0&&!gearDisabled(i,sheet.statuses))
  ];
  const rules=sources.flatMap(source=>{
    if (source.actions?.some(a=>a.mechanic==='sim'))return [];
    if (source.deathSave) return [{...source.deathSave,name:source.name}];
    const text=fold(source.name+' '+(source.description||''));
    if (!/death sav|olum kurtarma/.test(text)) return [];
    const rule:DeathRule={};
    if (/auto(?:matic)? success|otomatik basari|otomatik success/.test(text)) {
      if (/dustug|duser|when downed|basla|start|ilk |bir |1 /.test(text)) rule.initialSuccess=1;
      else rule.mode='success';
    } else if (/disadvantage|dezavantaj/.test(text)) rule.mode='disadv';
    else if (/advantage|avantaj/.test(text)) rule.mode='adv';
    const bonus=text.match(/(?:death sav\w*|olum kurtarma)[^.!?]{0,32}?([+-]\d+)/);
    if (bonus) rule.bonus=Number(bonus[1]);
    return Object.keys(rule).length?[{name:source.name,...rule}]:[];
  });
  const has=(mode:DeathMode)=>rules.some(r=>r.mode===mode);
  const mode:DeathMode=has('success')?'success':has('fail')?'fail':has('adv')===has('disadv')?'normal':has('adv')?'adv':'disadv';
  const general=(sheet.statuses||[]).reduce((n,s)=>n+(s.active===false?0:s.rollModifier||0),0);
  return {rules,mode,bonus:general+rules.reduce((n,r)=>n+(r.bonus||0),0)};
}
export function initialDeath(sheet:CharacterData):DeathState {
  const {rules}=deathRules(sheet);
  return {successes:Math.min(3,rules.reduce((n,r)=>n+(r.initialSuccess||0),0)),
    failures:Math.min(3,rules.reduce((n,r)=>n+(r.initialFail||0),0)),mode:'auto',bonus:0,dc:10};
}
export function deathBars(sheet:CharacterData,state:DeathState) {
  validateDeath(state);
  const bars=[...(sheet.bars||[])];
  for(const [id,name,value] of [['bar_death_success','Death Save Success',state.successes],['bar_death_fail','Death Save Fail',state.failures]] as const){
    const index=bars.findIndex(b=>b.id===id||fold(b.name)===fold(name));
    if(index<0) bars.push({id,name,currentValue:String(value),maxValue:'3'});
    else bars[index]={...bars[index],currentValue:String(value)};
  }
  return {...sheet,bars};
}
export const fullDeath=(s:DeathState)=>s.successes===3||s.failures===3;
export function rollDeath(sheet:CharacterData,state:DeathState,dice:number[]) {
  validateDeath(state);
  const rule=deathRules(sheet);
  const mode=state.mode==='auto'?rule.mode:state.mode;
  const kept=mode==='adv'?Math.max(...dice):mode==='disadv'?Math.min(...dice):dice[0];
  const total=Math.floor(kept+rule.bonus+state.bonus);
  const automatic=mode==='success'||mode==='fail';
  const success=automatic?mode==='success':kept===20||(kept!==1&&total>=state.dc);
  const amount=!automatic&&(kept===1||kept===20)?2:1;
  const next={...state};
  if(!fullDeath(state)){
    if(success) next.successes=Math.min(3,state.successes+amount);
    else next.failures=Math.min(3,state.failures+amount);
  }
  const detail=automatic?'Otomatik':(mode==='normal'?'':dice.join(' / ')+' → ')+total+' vs DC '+state.dc;
  return {next,text:detail+' · '+(success?'Başarı':'Başarısızlık')+' +'+amount+' · ✓ '+next.successes+'/3 · ✕ '+next.failures+'/3'};
}
