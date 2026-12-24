import {mechanic as spellMechanic} from './spellBook';
import {classifyStatus} from './statusCatalog';
import {systemFor} from './characterSystems';
import {checkCurse} from './gearActions';
import {replenishNatural20} from './actionBlueprint';
import type {CharacterData,CharacterInventoryItem,CharacterStatus,CharacterAction} from '../types/character';
import type {Entry} from './actionBlueprint';
import {castMessage,targetsOthers,type CastRoll} from './battleEvents';

export interface Replay {
  rolls:CastRoll[];
  state?:{blade?:{id:string;bound:boolean};restored:{id:string;before:string;after:string}[];curse?:{key:string;amount:number}};
  cast?:{entry:Entry;action:CharacterAction;count:number;resonant:boolean;modifier?:number};
}

export function rememberRefresh(before:(CharacterInventoryItem|CharacterStatus)[],after:(CharacterInventoryItem|CharacterStatus)[]){
 return before.flatMap(item=>(item.actions||[]).flatMap(a=>{
   if(!a.replenishOnNatural20)return [];
   const next=after.find(i=>i.id===item.id)?.actions?.find(x=>x.id===a.id);
   return next&&next.usageRemaining!==a.usageRemaining?[{id:a.id,before:a.usageRemaining,after:next.usageRemaining}]:[];
 }));
}

export function replayConsequences(sheet:CharacterData,replay:Replay,result:ReturnType<typeof replayMessage>,check:(s:CharacterData,name:string,tags:string[])=>string|undefined){
 const state=replay.state;
 const prior=state?.curse;
 let statuses=sheet.statuses||[];
 if(prior){
   const s=statuses.find(s=>s.rollModifierKey===prior.key);
   if(!s||!Number.isSafeInteger(prior.amount))throw Error('Lanet değişti. Yeniden atılamıyor.');
   const value=(s.rollModifier||0)-prior.amount;
   statuses=statuses.flatMap(x=>x!==s?[x]:value?[{...s,rollModifier:value}]:[]);
 }
 const restore=<T extends CharacterStatus|CharacterInventoryItem>(items:T[]):T[]=>items.map(item=>{
   if(!item.actions?.some(a=>a.replenishOnNatural20))return item;
   return {...item,actions:item.actions.map(a=>{
     const change=state?.restored?.find(r=>a.replenishOnNatural20&&r.id===a.id);
     if(!change)return a;
     if(a.usageRemaining!==change.after||!(Number(change.before)>=0&&Number(change.before)<Number(a.maxUsage)))throw Error('Yenilenen hak sonradan değişmiş.');
     return {...a,usageRemaining:change.before};
   })};
 });
 const items=restore(sheet.inventory||[]);
 statuses=restore(statuses);
 const inventory=sheet.inCombat&&result.nat20?replenishNatural20(items):items;
 const active=sheet.inCombat&&result.nat20?replenishNatural20(statuses):statuses;
 const next:CharacterData={...sheet,inventory,statuses:active};
 const restored=rememberRefresh([...items,...statuses],[...inventory,...active]);
 const curse=result.curse;
 let reason:string|undefined;
 if(curse){
   if(!Number.isSafeInteger(curse.amount)||Math.abs(curse.amount)>100||typeof curse.name!=='string'||typeof curse.key!=='string')throw Error('Geçersiz lanet.');
   reason=check(next,curse.name,['Curse']);
   if(!reason){
     const old=active.find(s=>s.rollModifierKey===curse.key);
     next.statuses=old?active.map(s=>s===old?{...s,active:true,rollModifier:(s.rollModifier||0)+curse.amount}:s):
       [...active,classifyStatus({id:crypto.randomUUID(),name:curse.name,description:curse.name,active:true,duration:'-',durationType:'custom',tags:['Curse','Debuff'],effects:[],rollModifierKey:curse.key,rollModifier:curse.amount},systemFor(sheet)?.statusRules)];
   }
 }
 let blade=state?.blade;
 if(blade&&result.bladeScore!==undefined){
   const sword=inventory.find(i=>i.id===blade?.id&&i.equipped&&i.loveHurts);
   if(!sword||sword.loveHurts!.bound!==blade.bound||!sword.actions?.some(a=>a.mechanic==='curseSave'&&a.id===replay.cast?.action.id))
     throw Error('Kılıç veya lanet değişti. Yeniden atılamıyor.');
   next.inventory=checkCurse(inventory,sword.id,result.bladeScore);
   blade={...blade,bound:result.bladeScore<31};
 }
 return {next,state:{restored,...(blade?{blade}:{}),...(curse&&!reason?{curse:{key:curse.key,amount:curse.amount}}:{})},reason};
}

export function castReplay(entry:Entry,a:CharacterAction,rolls:CastRoll[],count:number,resonant:boolean,modifier?:number):Replay|undefined{
 if(!rolls.some(r=>r.expression))return;
 // Never embed the source sheet, item, costs or unrelated macros in a public chat document.
 const source={name:entry.name,...('magicSchool' in entry?{magicSchool:'',level:entry.level,mechanicId:spellMechanic(entry)}:'quantity' in entry?{quantity:1}:{})} as Entry;
 const {id,name,category,forcedCritical,embeddedSpellLevel,instrumentAction,arcaneCatcher,requireCheck,battleEvent,battleSettings,mechanic,isSpellCast,note,chained,speech,storedBonus,rollResolution}=a;
 const action:CharacterAction={id,name,experiment:a.experiment,experimentDC:a.experimentDC,description:spellMechanic(entry)==='magical melodies'?a.description:'',cost:'',usageRemaining:'',category,forcedCritical,embeddedSpellLevel,instrumentAction,
  arcaneCatcher,requireCheck,battleEvent,battleSettings,mechanic,isSpellCast,note,chained,speech,storedBonus,rollResolution,
  ...(a.automation?.costs.some(r=>r.targetId==='bar_rap')?{automation:{costs:a.automation.costs.filter(r=>r.targetId==='bar_rap'),statuses:[],gains:[],conditions:[]}}:{}),
  macros:a.macros?.map(m=>({id:m.id,name:m.name,formula:/@dex_mod/i.test(m.formula)?'@dex_mod':''})),
  effects:a.effects?.filter(e=>targetsOthers(a,e.id)&&e.statusEntry).map(e=>({...e,statusEntry:{...e.statusEntry!,actions:[],localVariables:[]}}))};
 return {rolls,cast:{entry:source,action,count,resonant,modifier}};
}

// Chat data is untrusted. Parse only numeric arithmetic and bounded dice. Never execute formulas.
export function rerollValue(old:CastRoll,random:()=>number):CastRoll{
 if(!old.expression)return old;
 const expr=old.expression.toLowerCase().replace(/\s/g,'');
 if(expr.length>500)throw Error('Zar ifadesi çok uzun.');
 let pos=0,natural:number|undefined,attackDice:number[]|undefined;
 const take=(s:string)=>expr.startsWith(s,pos)?(pos+=s.length,true):false;
 function atom():number{
  if(take('-'))return -atom();
  if(take('+'))return atom();
  const die=/^(\d*)d(\d+)(?:k([lh])(\d+))?/.exec(expr.slice(pos));
  if(die){
    pos+=die[0].length;
    const n=Number(die[1]||1),sides=Number(die[2]),keep=Number(die[4]||n);
    if(n>100||!n||!sides||sides>100000||keep>n||!keep)throw Error('Geçersiz zar.');
    const faces=Array.from({length:n},()=>1+Math.floor(random()*sides));
    const value=[...faces].sort((a,b)=>die[3]==='l'?a-b:b-a).slice(0,keep).reduce((a,b)=>a+b,0);
    if(natural===undefined&&sides===20&&keep===1&&n<=2){natural=value;attackDice=faces;}
    return value;
  }
  const num=/^\d+(?:\.\d+)?/.exec(expr.slice(pos));
  if(num){pos+=num[0].length;return Number(num[0]);}
  const fn=/^(rounddown|roundup|round|max|min|dc)?\(/.exec(expr.slice(pos));
  if(!fn)throw Error('Bu zar yeniden hesaplanamıyor.');
  pos+=fn[0].length;
  const args=[sum()];while(take(','))args.push(sum());
  if(!take(')'))throw Error('Hatalı zar ifadesi.');
  switch(fn[1]){
   case 'rounddown':return Math.floor(args[0]);
   case 'roundup':return Math.ceil(args[0]);
   case 'round':return Math.round(args[0]);
   case 'max':return Math.max(...args);
   case 'min':return Math.min(...args);
   case 'dc':return args[1];
   default:return args[0];
  }
 }
 function product(){let v=atom();while(true){if(take('*'))v*=atom();else if(take('/'))v/=atom();else return v;}}
 function sum(){let v=product();while(true){if(take('+'))v+=product();else if(take('-'))v-=product();else return v;}}
 const value=Math.floor(sum()+(old.extra||0));
 if(pos!==expr.length||!Number.isSafeInteger(value))throw Error('Zar hesaplanamadı.');
 return {...old,value,natural,attackDice};
}

export function replayMessage(replay:Replay,random=Math.random,comparison?:'doubt'|'confidence'){
 if(!Array.isArray(replay.rolls)||replay.rolls.length>80||!replay.rolls.some(r=>r.expression))throw Error('Yenilenecek zar yok.');
 const index=replay.rolls.findIndex(r=>r.expression);
 let comparisonText='';
 const rolls=replay.rolls.map((r,i)=>{
   if(!comparison)return rerollValue(r,random);
   if(i!==index)return r;
   const second=rerollValue(r,random);
   const keep=comparison==='confidence'?second.value>r.value:second.value<r.value;
   comparisonText=r.value+' / '+second.value+' → '+(keep?second.value:r.value);
   return keep?second:r;
 });
 const {cast}=replay;
 let summary='',curse;
 if(cast?.action.rollResolution){
  const branch=cast.action.rollResolution.outcomes.find(b=>b.max===undefined||rolls[0].value<=b.max);
  curse=branch?.curse;
  if(branch)summary=branch.label;
  if(branch?.healBase!==undefined)summary='%'+(branch.healBase+(cast.modifier||0));
 }
 const result=cast?castMessage(cast.entry,cast.action,rolls,cast.count,summary,false,cast.resonant):
   {text:rolls.map(r=>r.name+' '+r.value).join(' · '),groups:undefined};
 return {rolls,comparisonText,text:result.text,groups:result.groups,curse,bladeScore:cast?.action.mechanic==='curseSave'?rolls[0].value:undefined,nat20:rolls.some(r=>r.attackDice?.includes(20)),nat1:rolls.some(r=>r.expression&&r.natural===1)};
}
