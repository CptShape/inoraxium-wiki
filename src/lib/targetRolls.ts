import type {CharacterData, CharacterStatus} from '../types/character';
import type {Operation} from './battleEventSchema';
import {combatSnapshot} from './battleEncounter';
import {races, traits, tagged, suppressed, hasTargetTrait} from './combatRules';

type Rule=NonNullable<CharacterStatus['targetRolls']>[number];
export const armorTags=['No Armor','Light Armor','Medium Armor','Heavy Armor','Encumbered'];
export const targetTags=[...new Set([...races,...armorTags,...traits])];
export function rulesFor(s:CharacterStatus):Rule[]{
  if(Array.isArray(s.targetRolls))return s.targetRolls.filter(r=>r&&typeof r.tag==='string'&&
    ['normal','adv','disadv'].includes(r.mode)&&Number.isSafeInteger(r.bonus)&&Math.abs(r.bonus)<=1000);
  return tagged(s,'Tools of Banishment')?[{tag:'Kanıbozuk',mode:'adv',bonus:0}]:[];
}
export function targetRules(actor:CharacterData,target?:CharacterData){
  const ss=actor.statuses||[];
  return ss.flatMap(s=>suppressed(s,ss,actor.tags,actor.inventory)?[]:rulesFor(s).flatMap(r=>{
    if(target&&!hasTargetTrait(target,r.tag)&&
      !(armorTags.includes(r.tag)&&armorTags[combatSnapshot(target).vitals.armorType]===r.tag))return [];
    return [{...r,name:s.hidden?'Statü':s.name}];
  }));
}
export function attackPlan(op:Operation,rules:ReturnType<typeof targetRules>){
  if(op.forcedCritical||op.attack===undefined||!rules.length)return;
  const initial=op.attackMode||'normal';
  const plus=initial==='adv'||rules.some(r=>r.mode==='adv');
  const minus=initial==='disadv'||rules.some(r=>r.mode==='disadv');
  const mode=initial==='cancelled'||plus===minus?'normal':plus?'adv':'disadv';
  const bonus=rules.reduce((n,r)=>n+r.bonus,0);
  const extra=initial==='normal'&&mode!=='normal'&&!!op.natural;
  const label=mode==='normal'?'Normal':mode==='adv'?'Avantaj':'Dezavantaj';
  const reason=rules.map(r=>r.name+' · '+r.tag).join(' / ');
  const note=extra?'Uygula ile ikinci d20 atılır':initial==='normal'||initial==='cancelled'?'Ek zar yok':mode==='normal'?'İlk d20 geçerli':'Ek zar yok';
  return {mode,extra,bonus,reason,label,preview:reason+' · Attack '+op.attack+' · '+label+(bonus?' '+signed(bonus):'')+' · '+note};
}
function signed(n:number){return (n<0?'− ':'+ ')+Math.abs(n)}
export function resolveAttack(op:Operation,plan:NonNullable<ReturnType<typeof attackPlan>>,second:()=>number){
  const before=op.attack!;
  const dice=op.attackDice?.slice()??(op.natural?[op.natural]:[]);
  if(plan.extra)dice.push(second());
  const kept=plan.mode==='normal'?dice[0]:plan.mode==='adv'?Math.max(...dice):Math.min(...dice);
  const modifier=before-(op.natural||0)+plan.bonus;
  if(dice.length&&op.natural)op.natural=kept;
  op.attack=(op.natural||0)+modifier;
  const detail=plan.reason+' · '+plan.label+' · '+(dice.length?'['+dice.join(', ')+'] ':'')+signed(modifier);
  return {before,total:op.attack,detail};
}
