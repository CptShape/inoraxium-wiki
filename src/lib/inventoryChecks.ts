import type {CharacterInventoryItem as Item,CharacterAction as Action,CharacterData,CharacterSpell} from '../types/character';
import {isAutomation,prepareAction,validatePlan,type Target,rules} from './actionBlueprint';
import {validTemplate} from './battleEventSchema';
import {slots,slotFor} from './inventoryFolders';
export function slotUsage(items:Item[],folders:NonNullable<CharacterData['inventoryFolders']>,config=slots){
 return config.map(s=>{
   const used=items.filter(i=>i.equipped&&i.quantity>0&&slotFor(i,folders)===s.name).length;
   return {...s,used,over:s.limit!==null&&used>s.limit};
 });
}
export function itemDependencies(data:Partial<CharacterData>,ids:Set<string>){
 const names=new Set<string>();
 const has=(v:unknown)=>typeof v==='string'&&ids.has(v);
 function linked(input:unknown):boolean{
   if(!input||typeof input!=='object')return false;
   return Object.entries(input).some(([key,v])=>{
     if(key==='id')return false;
     if(has(v))return true;
     if(key==='loaded'&&v&&typeof v==='object'&&Object.keys(v).some(has))return true;
     if(typeof v==='string'&&[...ids].some(id=>v.includes('@'+id)))return true;
     return linked(v);
   });
 }
 for(const group of [data.inventory,data.generalItems,data.spells,data.features,data.statuses,data.scripts,data.combos,data.bars]){
   for(const row of group||[])if(!has(row.id)&&linked(row))names.add(row.name||row.id);
 }
 for(const pin of data.favoriteActions||[])try{if(has(JSON.parse(pin)[1]))names.add('Play · Favorites')}catch{/* non-action favorite */}
 return [...names];
}
export function actionHealth(item:Item|CharacterSpell,a:Action,choices:Target[],values?:Record<string,number>){
 if(!a.automation)return {state:'Manual',note:a.cost||'Manual outcome'};
 const bad=(note:string)=>({state:'Broken',note});
 if(!isAutomation(a.automation))return bad('Invalid automation');
 try{
  const issue=validatePlan(a.automation,choices,!!(a.maxUsage||a.usageRemaining),!!(a.manualOutcome||a.options?.length||a.macros?.length||a.effects?.length||a.rollResolution||a.battleEvent?.length||a.resultText||("consumable" in item&&item.consumable)));
  if(issue)return bad(issue);
  if(a.battleEvent&&!validTemplate(a.battleEvent,a.macros?.length||0))return bad('Invalid target or roll');
  for(const [index,o] of (a.options||[]).entries()){
   const prepared=prepareAction(a,choices,index,undefined,undefined,item);
   const issue=validatePlan(prepared.automation!,choices,false,true);
   if(issue)return bad(o.label+' · '+issue);
   if(o.battleEvent&&!validTemplate(o.battleEvent,prepared.macros?.length||0))return bad(o.label+' · Invalid target');
  }
  if(a.requiresGearId&&!choices.some(t=>t.gear&&t.id===a.requiresGearId))return bad('Missing linked gear');
  if(a.magazine&&(!("magazine" in item)||!item.magazine))return bad('Missing magazine');
  if(a.spend&&!a.magazine&&a.mechanic!=='craftAmmo'&&!choices.some(t=>t.id===a.spend?.bar))return bad('Missing resource');
  if(a.rechargeActionId&&!item.actions?.some(x=>x.id===a.rechargeActionId&&x.id!==a.id&&Number(x.maxUsage)>0))return bad('Missing recharge action');
  for(const m of [...a.macros||[],...(a.options||[]).flatMap(o=>o.macros||[])]){
   if(!m.formula?.trim()||m.formula.split('(').length!==m.formula.split(')').length)return bad('Invalid formula');
   for(const [ref] of m.formula.matchAll(/@@?[a-zA-Z0-9_-]+/g)){
     if(ref.startsWith('@@')?!item.localVariables?.some(v=>v.id===ref.slice(2)):values&&!(ref.slice(1) in values))return bad('Missing '+ref);
   }
  }
  const manual=a.manualOutcome&&!!(a.resultText||a.options?.some(o=>o.resultText)||!a.battleEvent?.length&&!a.effects?.length&&!a.mechanic&&!a.spend&&!a.automation.gains.length&&!a.automation.statuses.length);
  if(manual||a.battleEvent?.length||a.options?.some(o=>o.battleEvent?.length)||a.mechanic==='grenade')return {state:'Partial',note:'Requires a choice, target or confirmation'};
  return {state:'Automated',note:'Configured automation'};
 }catch{return bad('Check action bindings')}
}
export function remapItem(item:Item,priorId?:string){
 if(!priorId)return item;
 for(const a of item.actions||[]){
  if(!isAutomation(a.automation))continue;
  for(const r of [...rules(a.automation),...(a.options||[]).flatMap(o=>[...o.costs||[],...o.gains||[],...o.conditions||[]])]){
    if(r.kind==='item'&&r.targetId===priorId)r.targetId=item.id;
  }
 }
 return item;
}
