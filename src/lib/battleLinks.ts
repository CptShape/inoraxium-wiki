import {linkedDamage} from './damage';
import {systemFor} from './characterSystems';
import {classifyStatus} from './statusCatalog';
import type {CharacterData,CharacterStatus} from '../types/character';
import type {BattleMessage,EventGroup,Operation,Selection} from './battleEvents';
import {activeItems,gearPower} from './battleGear';
import {combatSnapshot,setBattleAp} from './battleEncounter';
import {buildCharacterFormulaContext,evalCharacterFormula} from './characterContext';
import {consumeArmed,d20Check,has,hasTargetTrait,tagged} from './combatRules';
import {editVital} from './battleVitals';

export const dmDecision=(key?:string)=>['ferferie','silenceCheck','ashes','killCheck'].includes(key||'');
export const dispellable=(s:CharacterStatus)=>s.active!==false&&s.removal?.dispel!==false&&(s.removal?.minDispel??0)<=3&&s.spellLevel!=null&&s.spellLevel>=1&&s.spellLevel<=3;
export const isCandidate=(c:CharacterData,tag:string)=>tag.startsWith('Apocryphal')?
  (tag==='Apocryphal'||c.tags?.includes('Humanoid'))&&c.inventory?.some(i=>i.magical&&i.quantity>0):
  hasTargetTrait(c,tag);
export function lowestRoll(rows:string[],die:()=>number){
 let pool=rows;
 const log:{row:string;score:number}[]=[];
 for(let i=0;i<32&&pool.length;i++){
   const scores=pool.map(row=>({row,score:((die()-1)%10)*10+(die()-1)%10+1}));
   log.push(...scores);
   const min=Math.min(...scores.map(s=>s.score));
   pool=scores.filter(s=>s.score===min).map(s=>s.row);
   if(pool.length===1)return {row:pool[0],log};
 }
 throw Error('d100 eşitliği çözülemedi.');
}
export function spendCombat(c:CharacterData,n:number){
 const ap=combatSnapshot(c).ap.combat.current;
 if(ap<n)throw Error(n+' Combat AP gerekli.');
 return setBattleAp(c,'combat',ap-n);
}
export function ability(c:CharacterData,stat:string,die:()=>number){
 return d20Check(c,stat,buildCharacterFormulaContext(c)[stat+'_mod']||0,die);
}
export function cbsLinks(c:CharacterData,battle:string){
 return (c.statuses||[]).filter(s=>tagged(s,'CBS')&&s.sourceRow&&s.battleId===battle);
}
export function rewardReaction(c:CharacterData){
 if(!gearPower(c,'cbs')||['Blind','Silence','Stun','Dazed'].some(t=>has(c.statuses,t)))return c;
 return setBattleAp(c,'reaction',combatSnapshot(c).ap.reaction.current+1);
}
export function absorb(c:CharacterData,level:number,notices:string[]){
 const bar=c.bars?.find(b=>b.id==='bar_pressure');
 if(level<0||!bar||!gearPower(c,'afa'))return c;
 const before=evalCharacterFormula(bar.currentValue,buildCharacterFormulaContext(c));
 const gain=Math.max(0,Math.min(20-before,level>=4?10:2));
 notices.push('A.F.A. · +'+gain+' Pressure');
 if(!gain)return c;
 return {...c,bars:c.bars?.map(b=>b===bar?{...bar,currentValue:String(before+gain)}:b)};
}
export function marker(name:string,tag:string,rounds=1):CharacterStatus{
 return {id:crypto.randomUUID(),folderId:null,name,description:name,active:true,tags:[tag],durationType:'round',duration:String(rounds),durationEndBehavior:'delete',effects:[]};
}
export const without=(c:CharacterData,s:CharacterStatus):CharacterData=>({...c,statuses:c.statuses?.filter(x=>x.id!==s.id)});
export function expireVision(before:CharacterData,after:CharacterData,row:string,stamp:number){
 if(!has(before.statuses,'Pox-Seer')||has(after.statuses,'Pox-Seer'))return;
 const token=marker('Pox-Seer · Uzatma fırsatı','Pox Renewal');
 const message:BattleMessage={title:'Pox-Seer · 1 tur uzat',text:'Maksimum HP’nin %10’unu harca ve Unknown Disease için yeni hedef seç.',
  groups:[{label:'Uzat',limit:1,fixed:{row,stamp,sourceStamp:stamp,link:token.id},effects:[{kind:'status',mechanic:'poxRenew',status:{name:'Pox-Seer'}}]}]};
 return {sheet:{...after,statuses:[...after.statuses||[],classifyStatus(token,systemFor(after)?.statusRules)]},message};
}
export function renewVision(c:CharacterData,token:CharacterStatus){
 const hp=combatSnapshot(c).vitals.hp,cost=Math.floor(hp.max/10);
 if(hp.current<cost||cost<=0)throw Error('Yeterli HP yok.');
 const vision={...marker('Pox-Seer','Pox-Seer'),description:'Bakteriler görünür.',tags:['Vision','Pox-Seer','Magic'],spellLevel:4};
 const sheet=editVital(without(c,token),{field:'hp',input:'-'+cost,direct:true},'');
 const message:BattleMessage={title:'Pox-Seer · Unknown Disease',text:'Görüş +1 tur · −'+cost+' HP · Hedef seç',
  groups:[{label:'Hedef',limit:1,effects:[{kind:'status',spell:true,level:4,status:{name:'Unknown Disease',description:'Pox-Seer ile bakteri toplandı.',tags:['Disease','Debuff']}}]}]};
 return {sheet:{...sheet,statuses:[...sheet.statuses||[],classifyStatus(vision,systemFor(c)?.statusRules)]},message,cost};
}
export function ammunition(c:CharacterData){
 const spear=activeItems(c).find(i=>i.magazine&&i.actions?.some(a=>a.mechanic==='velocis'));
 return {spear,options:(spear?.actions||[]).flatMap(a=>a.options||[]).filter(o=>o.doseId&&o.battleEvent?.length&&Number(spear?.magazine?.loaded[o.doseId])>0)};
}
export function useSpear(actor:CharacterData,target:CharacterData,link:CharacterStatus,choice:Selection,amount:number,die:()=>number){
 const {spear,options}=ammunition(actor);
 const open=tagged(link,'Velocis Open');
 let ops:Operation[]=[],note='';
 if(choice.spear==='leave')return {actor,target:without(target,link),ops,note:'Mızrak bırakıldı'};
 if(!spear)throw Error('Velocis aktif değil.');
 if(choice.spear==='inject'){
   const dose=options.find(o=>o.doseId===choice.dose);
   if(!dose?.doseId||!dose.battleEvent)throw Error('Dolu bir doz seç.');
   actor=spendCombat(actor,1);
   const loaded={...spear.magazine!.loaded};
   loaded[dose.doseId]--;
   actor={...actor,inventory:actor.inventory?.map(i=>i===spear?{...spear,magazine:{...spear.magazine!,loaded}}:i)};
   ops=structuredClone(dose.battleEvent[0].effects);
   note=dose.label+' · −1 AP';
 }else if(choice.spear==='activate'&&!open){
   actor=spendCombat(actor,1);
   const score=ability(target,'con',die);
   target=consumeArmed(target);
   target={...target,statuses:target.statuses?.map(s=>s.id===link.id?
    classifyStatus({...s,ruleId:undefined,tags:['Velocis','Velocis Open'],name:'Velocis · Açık',durationType:'round',duration:'1'},systemFor(target)?.statusRules):s)};
   note='CON '+score+' · −1 AP';
   if(score<=14&&amount)ops.push({kind:'damage',amount,type:'Piercing',mechanic:'spearExtra'});
   if(score<=7)ops.push({kind:'status',status:{name:'Stun',tags:['Stun','Debuff'],rounds:1}});
 }else if(choice.spear==='remove'&&open){
   actor=spendCombat(actor,2);
   const score=ability(actor,'str',die);
   actor=consumeArmed(actor);
   note='STR '+score+' · −2 AP · '+(score>=18?'Çıkarıldı':'Saplı kaldı');
   if(score>=18){
     target=without(target,link);
     ops=[{kind:'damage',amount:linkedDamage(actor,buildCharacterFormulaContext(target),'extract','con',2),type:'Piercing'}];
   }
 }else throw Error('Geçerli bir mızrak işlemi seç.');
 return {actor,target,ops,note};
}
export function incoming(groups?:EventGroup[],unlimited=false){
 return !!groups?.length&&groups.every(g=>!g.fixed&&!g.throwLink&&[...g.effects,...g.combo||[]].every(o=>o.spell&&(unlimited||o.level!=null&&o.level>=1&&o.level<=4)));
}
