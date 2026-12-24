import type {CharacterStatus as Status,CharacterData,CharacterSpell,CharacterBar} from '../types/character';
export const races=['Horaghfus toprakları','Gideon','Daria','Cleric','Paladin','Cüce','Hexenkommissar','Sorcerer','Wizard','Witch','Airborne','Undead','Humanoid','Kanıbozuk','Kadim','Vampir','Kurtadam','Cadı','Ölümcül hasta','Zehir taşıyıcı','Hastalık taşıyıcı','Legendary Armor','Su altında','İmparatorluk toprakları','Büyülü alan','Şekil değiştiren','Yaşlanmaz','Metal','Cüce metali','Işığa hassas','PNEUMA Core','Poxmaster yemini bozuk'];
export const traits=['Boiling Blood','Speed Potion','Shape Lock','Phase Run','Situational Advantage','Situational Disadvantage','Potion Roll','No Howl','Opportunity Spent','Physical Burden','Mental Burden','Enthrall','Fatal Attraction','Blind Rage','Insatiable','Hunger','Untouchable','Absorb Damage','Perfection','Opportunity','Extra Turn','Extra Active','Age Affinity','Form Affinity','Ring Exhausted','Berserker','Blade Clone','Phasing','Heightened Focus','Iron Blood','Hour Potion','Short Rest Potion','Day Potion','Sandevistan','Hook Needle','Burning','Obscura Cloak','Aerofall Guard','Overlook','Intercept','Corpse Vessel','Corpse Critical','Ray Pull','Tempting Ray','Charm','Hypnosis','Mind Control','Illusion','CBS Source','Pox Renewal','CBS','Dazed','Coils Used','Coils Offline','Velocis','Velocis Open','Captured Spell','Ash','Restraint','Airborne','Wayfinder','Wayfinder Recharge','Ilgen','Grappled','Mist','Sibbir','Skip Turn','Understand All Languages','Taunt','Blind','Premature Ejaculation','Sexual Disease','Succubus','Buff','Debuff','Mental','Physical','Magic','Silence','Poison','Disease','Curse','Acid','Scared','Mad','Bleed','Stun','Invisible','Sleep','Unconscious','Advantage','Disadvantage','Passive','Transformation','Spell Shield','Anti Projectile','Risk Analysis','Project Analysis','Kinetic','Rebalance','Tools of Banishment','Disguise','Stat Exchange','Protection','Anti Magic','Body Elasticity','Concentration','Reroll','Immune','Resource','Equipment','Vision','Skill','Knowledge','Social','Control','Inspiration','Stamina','Pain','Blurred Vision','Decay','Infection','Trapped Projectile','Darkvision','Breath','Polymorph','Shield Owner','Disruptor','Flash','Obscura','Smoke','Cage','Disarmed','Retry','Next Attack','Pox-Seer','Cleansed','Reduced Movement','Infection Vision','Infection Vision Link','Infection Preparation','No Darkvision','Strength Weakness','Armor Corrosion'];
const defaults:[RegExp,string][]=[
 [/\bfear\b/i,'Scared Mental Debuff'],[/\bcharm(ed)?\b/i,'Charm Mental'],[/hypnosis|hipnoz/i,'Hypnosis Mental'],[/mind control|zihin kontrol/i,'Mind Control Mental'],
 [/silence|sustur|sessizlik/i,'Silence Debuff'],[/poison|zehir/i,'Poison Debuff'],[/disease|hastalık/i,'Disease Debuff'],[/curse|lanet/i,'Curse Debuff'],[/acid|asit/i,'Acid'],[/stun|sersem/i,'Stun Debuff'],[/scared|korku/i,'Scared Mental Debuff'],[/^taunt$/i,'Taunt'],[/^mad$|delilik/i,'Mad Mental Debuff'],[/kanama|bleed/i,'Bleed Physical Debuff'],[/^sleep$|uyku/i,'Sleep Mental Control'],[/unconscious|baygın/i,'Unconscious Debuff'],[/melody|^taunt$|^friend$|^hopeless$/i,'Mental Magic'],[/exhaustion|blood level|hipoksi|zayıflık/i,'Debuff Physical'],[/immunity/i,'Immune'],[/disguise/i,'Invisible Buff Disguise'],[/^react|inspiration/i,'Inspiration Buff'],[/reroll/i,'Reroll'],[/invisible|görünmez/i,'Invisible'],[/therianthropy/i,'Transformation Control Magic'],[/^spell shield$/i,'Magic Buff']
];
export function infer(name:string){
 const tags=defaults.flatMap(([p,t])=>p.test(name)?t.split(' '):[]);
 if(traits.includes(name))tags.push(name);
 return [...new Set(tags)];
}
export const tagsOf=(s:Partial<Status>)=>Array.isArray(s.tags)?s.tags.filter(t=>typeof t==='string'):infer(s.name||'');
export const tagged=(s:Status,key:string)=>s.active!==false&&tagsOf(s).includes(key);
export const has=(ss:Status[]|undefined,key:string)=>!!ss?.some(s=>tagged(s,key));
export function spellLevel(value:string|number|undefined):number|undefined {
 if(/^cantrip$/i.test(String(value).trim()))return 0;
 const match=String(value??'').match(/\d+/);
 return match?Number(match[0]):undefined;
}
export function commandTargetMode(tags:string[]=[],fatalOverride=false){
 if(tags.includes('Kanıbozuk'))return tags.includes('Kadim')?'contest':'automatic';
 return tags.includes('Ölümcül hasta')||fatalOverride?'advantage':'ineligible';
}
export function cleanseDefaultReason(status:Status):string|undefined {
 if(status.active===false)return;
 if(status.spellLevel!==undefined&&status.spellLevel>=1&&status.spellLevel<=3)return 'Seviye '+status.spellLevel+' büyüsü';
 if(tagsOf(status).some(tag=>['Poison','Curse','Disease'].includes(tag)))return 'Zehir / lanet / hastalık';
}
export function scorchSuggestedMultiplier(character:CharacterData):1|3 {
 const statuses=character.statuses||[];
 if(has(statuses,'Poison')||has(statuses,'Disease'))return 3;
 return !has(statuses,'Cleansed')&&character.tags?.some(tag=>tag==='Zehir taşıyıcı'||tag==='Hastalık taşıyıcı')?3:1;
}
export function gearDisabled(i:{id:string;magical?:boolean},ss:Status[]=[]){
 return !!i.magical&&has(ss,'Anti Magic')||ss.some(s=>s.active!==false&&s.disabledItemId===i.id);
}
// Passive traits belong to their source item. Never persist them as permanent character tags.
export function equipmentTraits(inventory:CharacterData['inventory'],statuses:Status[]=[]){
 return (inventory||[]).flatMap(item=>{
   if(!Array.isArray(item.grantedTraits)||!item.grantedTraits.length)return [];
   const active=!!item.equipped&&item.quantity>0&&!gearDisabled(item,statuses);
   return [{item,active,tags:item.grantedTraits}];
 });
}
export function hasTargetTrait(c:CharacterData,tag:string){
 return !!c.tags?.includes(tag)||has(c.statuses,tag)||
   equipmentTraits(c.inventory,c.statuses).some(t=>t.active&&t.tags.includes(tag));
}
export function suppressed(s:Status,ss:Status[],tags:string[]=[],inventory:CharacterData['inventory']=[]){
 return s.active===false||tagged(s,'Darkvision')&&has(ss,'No Darkvision')||s.disabledBy?.some(t=>tags.includes(t)||has(ss,t))||
   (s.linkedStatusSourceId&&inventory.some(i=>i.id===s.linkedStatusSourceId&&gearDisabled(i,ss)));
}
export const stats=['str','dex','con','int','wis','cha'];
export function oxygen(bars:CharacterBar[]=[]){return Number(bars.find(b=>b.id==='bar_oxygen')?.currentValue??Infinity)}
export const immobilized=(ss:Status[])=>has(ss,'Ilgen')||has(ss,'Restraint')&&has(ss,'Poison');
export function movementPenalty(statuses:Status[]=[]){
 return immobilized(statuses)||has(statuses,'Reduced Movement')||has(statuses,'Hook Needle');
}
export function movementContext(values:Record<string,number>,bars:CharacterBar[],statuses:Status[]=[]){
 if(!movementPenalty(statuses))return;
 const penalty=immobilized(statuses)?Infinity:statuses.filter(s=>tagged(s,'Reduced Movement')).length*2;
 const cap=(value:number)=>Math.max(0,Math.floor((value-penalty)/(has(statuses,'Hook Needle')?2:1)));
 if('ap_movement' in values)values.ap_movement=cap(values.ap_movement);
 const bar=bars.find(b=>b.id==='bar_map'||b.name.trim().toLowerCase()==='movement ap');
 if(!bar)return;
 if(immobilized(statuses)){
   values[bar.id+'_current']=0;
   for(const suffix of ['_reset','_max'])if(bar.id+suffix in values)values[bar.id+suffix+'_free']=values[bar.id+suffix];
 }
 for(const suffix of ['_max','_reset']){const key=bar.id+suffix;if(key in values)values[key]=cap(values[key]);}
}
export function oxygenContext(v:Record<string,number>,bars:CharacterBar[]){
 if(oxygen(bars)<=400) for(const s of stats)if(s+'_mod' in v)v[s+'_mod']--;
}
export function mentalMode(ss:Status[]=[],stat:string,bars:CharacterBar[]=[],initial='normal',attack=false){
 const mental=['wis','int','cha'].includes(stat);
 let plus=initial==='adv',minus=initial==='disadv'||oxygen(bars)<=300;
 let sides=0,bonus=stat==='int'&&has(ss,'Sandevistan')?5:0;
 for(const s of ss)if(s.active!==false){
   if(attack){
     if(tagged(s,'Berserker'))plus=true;
     if(tagged(s,'Next Attack'))minus=true;
     bonus-=s.attackPenalty||0;
   }
   plus ||= s.armedMode==='adv'||(mental&&s.mental==='adv');
   minus ||= s.armedMode==='disadv'||(mental&&s.mental==='disadv');
   if(stat&&stats.includes(stat)&&tagged(s,'Disadvantage')&&tagged(s,mental?'Mental':'Physical'))minus=true;
   if(stat==='con'&&tagged(s,'Iron Blood'))bonus+=3;
   bonus+=s.armedBonus||0;
   if(stat==='str'&&tagged(s,'Strength Weakness'))bonus--;
   if(stat.toLowerCase()==='perception'&&tagged(s,'Blurred Vision'))bonus--;
   if(mental)sides+=s.mental==='plus'?1:s.mental==='minus'?-1:0;
 }
 return {cancelled:plus&&minus,mode:plus===minus?'normal' as const:plus?'adv' as const:'disadv' as const,sides,bonus};
}
export function d20Check(c:CharacterData,stat:string,modifier:number,die:()=>number,initial='normal'){
 const {mode,sides,bonus}=mentalMode(c.statuses,stat,c.bars,initial);
 const first=die();
 return (mode==='adv'?Math.max(first,die()):mode==='disadv'?Math.min(first,die()):first)+modifier+bonus+
 (sides?Math.sign(sides)*Math.ceil(die()/5):0)+(c.statuses||[]).reduce((n,s)=>n+(s.active!==false?s.rollModifier||0:0),0);
}
export function bestStat(values:Record<string,number>){
 return stats.reduce((a,b)=>(values[b+'_mod']??-Infinity)>(values[a+'_mod']??-Infinity)?b:a);
}
export function expireNotes(spells:CharacterSpell[],all=false){
 return spells.map(s=>!s.actions?.some(a=>a.note)?s:{...s,actions:s.actions.map(a=>{
  if(!a.note)return a.grantNotes&&all?{...a,sequence:[]}:a;
  const turns=all?[]:(a.noteTurns||[]).map(t=>t-1).filter(t=>t>0);
  return {...a,noteTurns:turns,usageRemaining:String(turns.length)};
 })});
}
export const thresholds:Record<string,[number,string][]>={
 bar_oxygen:[[400,'Tüm MOD değerleri −1'],[300,'Tüm zarlarda dezavantaj'],[200,'Yalnızca nefes alabilirsin'],[100,'Baygınlık ve beyin hasarı riski']],
 bar_blood:[[31,'Tüm MOD değerleri −1'],[22,'MAP −¼, AP −1'],[15,'MAP −½, AP −2 ve MOD −2'],[8,'Aşırı zayıflık'],[0,'Baygınlık']]
};
export function warning(before:CharacterBar[],after:CharacterBar[],blood?:[number,string][]){
 return before.flatMap(b=>{
   const next=Number(after.find(x=>x.id===b.id)?.currentValue);
   return ((b.id==='bar_blood'?blood:undefined)??thresholds[b.id]??[]).filter(([n])=>Number(b.currentValue)>n&&next<=n).map(([n,title])=>b.name+' '+b.currentValue+' → '+next+' · '+n+' · '+title);
 });
}


export function consumeArmed(c:CharacterData,exchangeId?:string){
 const statuses=c.statuses?.filter(s=>s.active===false||!(s.armedMode||s.armedBonus||exchangeId&&exchangeId===s.id));
 return statuses?.length===c.statuses?.length?c:{...c,statuses};
}

// Offer the choice only on a user-initiated check. A transaction retry reuses the answer.
export function prepareCheck(sheet:CharacterData,values:Record<string,number>,stat:string,offset:number,initial:string,ask?:(message:string)=>boolean){
 const exchange=sheet.statuses?.find(s=>tagged(s,'Stat Exchange'));
 const choice=(key:string)=>{
   const rule=mentalMode(sheet.statuses,key,sheet.bars,initial);
   const attribute=values[key+'_mod']||0,mod=attribute+offset+rule.bonus;
   const low=1+mod+(rule.sides<0?-4:rule.sides>0?1:0);
   const high=20+mod+(rule.sides<0?-1:rule.sides>0?4:0);
   return {key,attribute,rule,label:key.toUpperCase()+' '+low+'–'+high+' ('+rule.mode+')'};
 };
 const original=choice(stat),alternative=choice(bestStat(values));
 if(exchange&&ask?.('Stat Exchange · '+original.label+' → '+alternative.label+'\nTek hakkı kullan?')){
   return {...alternative,sheet:consumeArmed(sheet,exchange.id)};
 }
 return {...original,sheet:consumeArmed(sheet)};
}
