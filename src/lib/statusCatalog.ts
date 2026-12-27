import type {CharacterData,CharacterStatus} from '../types/character';
import {infer,spellLevel} from './combatRules';
import {infectionEvent} from './infection';
import type {TargetStatus} from './battleEventSchema';

// Undefined inherits the cast, null explicitly removes the spell classification, 0 is a cantrip.
// Tag changes are deltas so that different sources of one status keep their own extra tags.
export const statusEvents={
 'turn-start':'Turn Start','turn-end':'Turn End','round-start':'Round Start','round-end':'Round End',
 hit:'On Hit',damage:'On Damage Taken',heal:'On Heal',cast:'On Cast',kill:'On Kill',death:'On Death',
 'short-rest':'Short Rest','long-rest':'Long Rest',expire:'On Expire',dispel:'On Dispel',
} as const;
export type StatusEvent=keyof typeof statusEvents;
export const categoryOptions=['Passive','Buff','Debuff','Special','Intimacy','Uncategorised'] as const;
export type StatusPolicy={category?:typeof categoryOptions[number];trigger?:StatusEvent;countdown?:Exclude<StatusEvent,'expire'|'dispel'>;removal?:CharacterStatus['removal'];spellLevel?:number|null;addTags?:string[];removeTags?:string[];name?:string;tags?:string[];rounds?:number;damage?:number;roll?:number;modifiers?:Record<string,number>;stack?:'separate'|'refresh'|'extend'|'unique'|'strongest'};
export type SourceLevel=number|'?'|'none';
export type IndexRow={levels?:SourceLevel[];defaults?:StatusPolicy;tunable?:string[];id:string;name:string;locked:boolean;count:number;inputs:string[];uses:string[];tags:string[]};
export type Catalog=Record<string,IndexRow>;
export function checkPolicies(policies:Record<string,StatusPolicy>={}){
  const int=(v:number,min=-1000000)=>Number.isSafeInteger(v)&&v>=min&&v<=1000000;
  for(const [key,p] of Object.entries(policies)){
    if(p?.spellLevel!=null&&!int(p.spellLevel,0))throw Error('Büyü seviyesi sıfır veya pozitif bir tam sayı olmalı.');
    for(const tags of [p?.addTags,p?.removeTags,p?.tags]){
      if(tags!==undefined&&(!Array.isArray(tags)||tags.length>200||new Set(tags).size!==tags.length||
        tags.some(t=>typeof t!=='string'||!t.trim()||t.trim()!==t||t.length>200)))throw Error('Geçersiz veya tekrarlayan statü etiketi.');
    }
    if(p?.removeTags?.some(t=>p.addTags?.includes(t)))throw Error('Bir etiket aynı anda eklenip kaldırılamaz.');
    if(!/^(bleed|st_[a-z0-9]+|custom_[a-f0-9-]+)$/.test(key)||!p||typeof p!=='object'||
      p.name!==undefined&&(!p.name.trim()||p.name.length>100||!(key.startsWith('custom_')||statusKey(p.name)===key))||
      p.rounds!==undefined&&!int(p.rounds,1)||p.damage!==undefined&&!int(p.damage,0)||
      p.roll!==undefined&&!int(p.roll)||p.stack!==undefined&&!['separate','refresh','extend','unique','strongest'].includes(p.stack)||
      p.category!==undefined&&!categoryOptions.includes(p.category)||
      p.trigger!==undefined&&!Object.prototype.hasOwnProperty.call(statusEvents,p.trigger)||
      p.countdown!==undefined&&(!Object.prototype.hasOwnProperty.call(statusEvents,p.countdown)||['expire','dispel'].includes(p.countdown))||
      p.removal!==undefined&&(!p.removal||Array.isArray(p.removal)||typeof p.removal!=='object'||Object.entries(p.removal).some(([k,v])=>k==='minDispel'?!int(Number(v),0)||typeof v!=='number':!['dispel','cleanse','death','battle'].includes(k)||typeof v!=='boolean'))||
      Object.entries(p.modifiers||{}).some(([k,v])=>!/^([a-z][a-z0-9_]{0,69})$/.test(k)||['constructor','prototype'].includes(k)||!int(v)))
      throw Error('Geçersiz statü parametresi. Tur sayısı pozitif, hasar sıfır veya daha büyük olmalı.');
  }
}
const fold=(s:string)=>s.normalize('NFC').trim().toLocaleLowerCase('tr-TR').replace(/\s+/g,' ');
// A generated label may include a target, a weapon, a numeric value or a link count.
// Keep those details on the instance, never in the shared rule or catalog title.
function templateName(name:string){
 for(const prefix of ['Age Manipulation','Terror of Sibbir','Sabitlendi','Yakalandı','Duvar arkası görüş','Spell Shield']){
   if(name.startsWith(prefix+' · '))return prefix==='Spell Shield'?'Spell Shield · Kaynak':prefix;
 }
 if(/^Forced Therianthropy · Bağ ×\d+$|^Dönüşüm ×\d+$/.test(name))return 'Forced Therianthropy · Bağ';
 if(/^Vordigor · Klon \(\d+\)$/.test(name))return 'Vordigor · Klon';
 if(/^Depolanan hasar \+\d+$/.test(name))return 'Depolanan hasar';
 return name;
}
export function statusKey(name:string){
 const n=fold(templateName(name));
 if(n==='kanama'||n==='bleed'||n==='bleeding')return 'bleed';
 let h=2166136261;
 for(let i=0;i<n.length;i++)h=Math.imul(h^n.charCodeAt(i),16777619);
 return 'st_'+(h>>>0).toString(36);
}
export function policyFor(s:{ruleId?:string;name?:string},policies?:Record<string,StatusPolicy>){
 const id=s.ruleId||statusKey(s.name||'');
 return {id,p:policies?.[id]||{}};
}
export function effectiveTags(tags:string[],p:StatusPolicy={}):string[]{
 const set=new Set(tags);
 for(const t of p.addTags||[])set.add(t);
 for(const t of p.removeTags||[])set.delete(t);
 if(p.spellLevel===null)set.delete('Magic');
 else if(p.spellLevel!==undefined)set.add('Magic');
 return [...set];
}
export function classifyStatus(s:CharacterStatus,rules?:Record<string,StatusPolicy>):CharacterStatus{
 const {id,p}=policyFor(s,rules);
 if(p.removal)s={...s,removal:p.removal};
 if(!p.addTags&&!p.removeTags&&p.spellLevel===undefined)return s;
 const result={...s,ruleId:id,tags:effectiveTags(s.tags??infer(s.name),p)};
 if(p.spellLevel===null)delete result.spellLevel;
 else if(p.spellLevel!==undefined)result.spellLevel=p.spellLevel;
 return result;
}
export function targetParams(s:TargetStatus,policies?:Record<string,StatusPolicy>):TargetStatus{
 const {id,p}=policyFor(s,policies);
 return {...s,ruleId:id,...(p.addTags||p.removeTags||p.spellLevel!==undefined?{tags:effectiveTags(s.tags??infer(s.name),p)}:{}),...(p.rounds!==undefined?{rounds:p.rounds}:{}),...(p.damage!==undefined?{turnDamage:p.damage}:{}),
   ...(p.roll!==undefined?{rollModifier:p.roll}:{}),...(p.modifiers?{modifiers:{...s.modifiers,...p.modifiers}}:{})};
}
// Apply the definition once when creating an instance. Already ticking durations and receipts stay immutable.
export function instanceParams(s:CharacterStatus,policies?:Record<string,StatusPolicy>):CharacterStatus{
 const {id,p}=policyFor(s,policies);
 const effects=[...s.effects||[]];
 for(const [k,v] of Object.entries(p.modifiers||{})){
   const i=effects.findIndex(e=>e.targetId===k&&(!e.effectType||e.effectType==='attribute'));
   if(i>=0)effects[i]={...effects[i],value:String(v)};
   else effects.push({id:crypto.randomUUID(),effectType:'attribute',targetId:k,active:true,value:String(v)});
 }
 return classifyStatus({...s,ruleId:id,effects,...(p.rounds!==undefined&&!(id==='bleed'&&s.durationType==='round'&&Number(s.duration)>0)?{duration:String(p.rounds),maxDuration:String(p.rounds),durationType:'round' as const}:{}),
   ...(p.damage!==undefined?{turnDamage:p.damage}:{}),...(p.roll!==undefined?{rollModifier:p.roll}:{})},policies);
}
export function bleedParams(rounds:number|undefined,amount:number,policy?:StatusPolicy){
 return {rounds:rounds??policy?.rounds??2,amount:policy?.damage??amount,stack:policy?.stack||'separate'};
}
export function statusMerge(list:CharacterStatus[],entry:CharacterStatus,policy?:StatusPolicy){
 const mode=policy?.stack||(entry.tags?.includes('Refresh Dose')?'refresh':'separate');
 const id=policyFor(entry).id;
 const matches=mode==='separate'||entry.active===false?[]:list.filter(s=>s.active!==false&&policyFor(s).id===id);
 const old=matches[0];
 if(!old)return {entry,replace:[],reason:''};
 if(mode==='unique'||mode==='strongest'&&matches.some(s=>(s.turnDamage||0)>(entry.turnDamage||0)))
   return {entry,replace:[],reason:mode==='unique'?'Zaten aktif':'Daha güçlü kanama sürüyor'};
 if(mode==='extend'){
   const n=Number(old.duration)+Number(entry.duration);
   if(!old.durationType||old.durationType==='custom'||old.durationType!==entry.durationType||!Number.isFinite(n)||n<=0)
     return {entry,replace:[],reason:'Süreler uyumsuz, uzatılamadı'};
   // Preserve potency, references and original source. Only the clock changes.
   return {entry:{...old,duration:String(n),maxDuration:String(Math.max(n,Number(old.maxDuration)||0))},replace:[old],reason:''};
 }
 return {entry,replace:matches,reason:''};
}
export function withStatus(list:CharacterStatus[],entry:CharacterStatus,policy?:StatusPolicy):CharacterStatus[]{
 const merge=statusMerge(list,entry,policy);
 if(merge.reason)return list;
 if(merge.entry.id===merge.replace[0]?.id)return list.map(s=>s===merge.replace[0]?merge.entry:s);
 return [...list.filter(s=>!merge.replace.includes(s)),merge.entry];
}
export const bloodNames=['Blood Level (Slight weakness)','Blood Level (Dizzy)','Blood Level (Extreme Weakness)','Blood Level (Organ Failure)','Unconscious'];
// Source classifications for statuses emitted directly in code (no stored action template).
const automatic:Record<string,[string[],SourceLevel?]>={
 'Calming Melody':[['Mental','Magic'],3],'Irritating Melody':[['Mental','Magic'],3],
 'Happy Melody':[['Mental','Magic'],3],'Sad Melody':[['Mental','Magic'],3],
 'Unknown Melody':[['Mental','Magic'],3],'SLEEP':[['Sleep','Mental','Control','Magic'],3],
 'TAUNT':[['Taunt','Mental','Magic'],3],'FRIEND':[['Mental','Magic'],3],'HOPELESS':[['Mental','Magic'],3],
 'Encouriging Speech':[['Magic'],2],'Art of Ambience':[['Magic'],2],'Silent Ades':[['Magic'],4],
 'Unfortissimo':[['Magic'],3],'Kadim Tanrıların Laneti':[['Curse','Debuff'],5],
 'Sandevistan · 2 tur Stun':[['Stun','Skip Turn','Debuff']],'Arcanic Psikoz':[['Mental','Debuff']],
 'Aerofall · Arıza':[['Equipment','Debuff']],'Aerofall · Kontrol kaybı':[['Equipment','Debuff']],
 'Marshall’s Overlook':[['Overlook','Magic'],4],'Yeşil mühür':[['Intercept','Magic'],4],
 'Corpse Vessel · İçeride':[['Corpse Vessel','Magic'],4],'Corpse Vessel · Kritik':[['Corpse Critical','Magic'],4],
 'Blight Forged':[['Disease','Debuff']],'Pox-Seer · Uzatma fırsatı':[['Pox Renewal']],
 'Duvar arkası görüş':[['Infection Vision','Vision','Buff']],
 'Vordigor · Klon':[['Blade Clone','Equipment']],'Sabitlendi':[['Trapped Projectile']],
 'Yakalandı':[['Captured Spell']],'Depolanan hasar':[[]],
 'Spell Shield · Kaynak':[['Shield Owner']],'Forced Therianthropy · Bağ':[['Concentration']],

 'Sandevistan':[['Sandevistan','Buff','Equipment']],'Wrath · Ücretsiz saldırı kullanıldı':[['Opportunity Spent']],
 'Tempting Ray':[['Magic','Tempting Ray'],4],'I.E.C. · İlk saldırı yapıldı':[['Coils Used']],
 'Pox-Seer':[['Vision','Pox-Seer','Magic'],4],'Body Elasticity':[['Body Elasticity']],
 'Nefes':[['Breath']],'Ferferi · Reaction tükendi':[['Ring Exhausted']],'C.B.S. · Takip':[['CBS Source']],
 'Tempting Ray · Çekim':[['Ray Pull','Debuff','Magic'],4],'Silence':[['Silence','Debuff']],'Atrophy':[['Debuff','Physical']],
 'Extra Turn':[['Extra Turn']],'Arındırıldı':[['Cleansed']],'Silah düştü':[['Disarmed','Debuff']],
 'Obscura · Görünmezlik':[['Invisible','Obscura Cloak']],'Beyaz sis':[['Mist','Magic','Buff']],
 'Unknown Disease':[['Disease','Debuff','Magic'],4],'Velocis · Açık':[['Velocis','Velocis Open']],
 'Stun':[['Stun','Debuff']],'Sibbir · Korku':[['Scared','Skip Turn','Debuff']],
 'Stun · Sahte anılar':[['Stun','Debuff','Magic'],'?'],'Geri itilme':[['Magic'],'?'],
 'Sonraki zar · Dezavantaj':[['Potion Roll']],'Sonraki zar · Avantaj':[['Potion Roll']]
};
const numeric=(x:unknown)=>typeof x==='number'&&Number.isSafeInteger(x)&&Math.abs(x)<=1000000;
export function catalogOf(sheets:CharacterData[],bind=false,includeRuntime=false){
 const index:Catalog={};
 function row(name:string,id:string){
   if(!Object.hasOwnProperty.call(index,id))index[id]={id,name,locked:false,count:0,inputs:[],uses:[],tags:[]};
   return index[id];
 }
 const bleeding=row('Kanama','bleed');
 bleeding.inputs=['Tur','Tur başı hasarı'];bleeding.tags=['Bleed','Debuff'];
 const add=(a:string[],v:string)=>{if(!a.includes(v))a.push(v)};
 const levelOf=(value:unknown):SourceLevel=>/cantrip/i.test(String(value))?0:spellLevel(String(value))??'?';
 const mark=(r:IndexRow,level:SourceLevel)=>{r.levels??=[];if(!r.levels.includes(level))r.levels.push(level)};
 mark(bleeding,'none');
 const resolutionLevels=new Set<SourceLevel>();
 const walk=(src:unknown,key:string,source:string,mechanic=false,level:SourceLevel='none')=>{
   if(!src||typeof src!=='object')return;
   if(Array.isArray(src)){for(const v of src)walk(v,key,source,mechanic,level);return}
   const x=src as Record<string,unknown>;
   if(key==='spells')level=levelOf(x.level);
   if(x.isSpellCast===false)level='none';
   if(typeof x.embeddedSpellLevel==='number')level=x.embeddedSpellLevel;
   if(x.mechanic==='infection')level=3;
   if(typeof x.note==='string'&&['Si','Re','Fa'].includes(x.note))level=['Si','Re','Fa'].indexOf(x.note)+1;
   if(x.rollResolution&&source==='spells')resolutionLevels.add(level);
   const isBleed=x.kind==='bleed'||x.mechanic==='stab';
   if(isBleed){
     bleeding.count++;add(bleeding.uses,source);
     if(bind){if(x.kind==='bleed')x.ruleId='bleed';else if(!x.bleed)x.bleed={ruleId:'bleed'}}
   }
   const special=mechanic||!!x.mechanic;
   if(['status','statusEntry','statuses','entry'].includes(key)&&typeof x.name==='string'&&x.name.trim()){
     const id=typeof x.ruleId==='string'&&/^(st_[a-z0-9]+|bleed|custom_[a-f0-9-]+)$/.test(x.ruleId)?x.ruleId:statusKey(x.name);
     if(bind)x.ruleId=id;
     const r=row(templateName(x.name),id);
     if(!id.startsWith('custom_')&&statusKey(r.name)!==statusKey(x.name)&&id!=='bleed')throw Error('Statü kimliği çakışıyor');
     r.count++;add(r.uses,source);
     const origin=typeof x.spellLevel==='number'?x.spellLevel:level;
     mark(r,origin);
     for(const t of Array.isArray(x.tags)?x.tags:infer(x.name))if(typeof t==='string')add(r.tags,t);
     if(key==='status'&&origin!=='none')add(r.tags,'Magic');
     const unit=x.unit||x.durationType;
     if(x.rounds||unit==='round')add(r.inputs,'Tur '+(x.rounds||x.duration||''));
     if(unit&&unit!=='round')add(r.inputs,'Süre · '+unit);
     if(x.turnDamage!==undefined)add(r.inputs,'Tur hasarı '+x.turnDamage);
     if(x.rollModifier!==undefined)add(r.inputs,'Zar '+x.rollModifier);
     if(x.modifiers&&!Array.isArray(x.modifiers))for(const [k,v]of Object.entries(x.modifiers))add(r.inputs,k+' '+v);
     for(const e of [...Array.isArray(x.effects)?x.effects:[],...Array.isArray(x.modifiers)?x.modifiers:[]])if(e.targetId)
       add(r.inputs,String(e.targetId).slice(0,70)+' '+(Number.isFinite(Number(e.value??e.amount))?String(e.value??e.amount):'ƒ'));
     // Reuse only unambiguous scalar defaults. Keep dynamic formulas and differences on the source.
     const defaults:StatusPolicy={};
     const rounds=Number(x.rounds??(unit==='round'?x.duration:0));
     if(numeric(rounds)&&rounds>0)defaults.rounds=rounds;
     if(numeric(x.turnDamage))defaults.damage=Number(x.turnDamage);
     if(numeric(x.rollModifier))defaults.roll=Number(x.rollModifier);
     const mods:Record<string,number>={};
     if(x.modifiers&&!Array.isArray(x.modifiers))for(const [k,v]of Object.entries(x.modifiers))
       if(numeric(v)&&/^[a-z][a-z0-9_]{0,69}$/.test(k))mods[k]=v;
     for(const e of [...Array.isArray(x.effects)?x.effects:[],...Array.isArray(x.modifiers)?x.modifiers:[]]){
       const value=Number(e.value??e.amount);
       if(e.targetId&&/^[a-z][a-z0-9_]{0,69}$/.test(e.targetId)&&e.active!==false&&(!e.effectType||e.effectType==='attribute')&&numeric(value))mods[e.targetId]=value;
     }
     if(Object.keys(mods).length)defaults.modifiers=mods;
     if(id!=='bleed'&&source!=='statuses'&&source!=='scripts'&&source!=='Kod'){
       if(!r.defaults)r.defaults=defaults;
       else for(const k of Object.keys(r.defaults) as (keyof StatusPolicy)[])if(JSON.stringify(defaults[k])!==JSON.stringify(r.defaults[k]))delete r.defaults[k];
       if(!x.upgrade&&!x.sustained&&!x.speech&&!x.capture&&!x.upkeep&&!x.grantsImmunity&&!x.deathSave&&!x.linkedStatusSourceId){
         r.tunable??=[];
         for(const k of Object.keys(defaults))add(r.tunable,k);
       }
     }
     r.locked ||= id!=='bleed'&&(special||bloodNames.includes(x.name)||!!x.capture||!!x.upgrade||!!x.forceHeavy||!!x.speech||!!x.armorSuppressedUntilTurn||!!x.sustained||!!x.battleId||!!x.grantsImmunity||!!x.deathSave||!!x.upkeep||!!x.mixtureParts||!!(x.actions as unknown[])?.length||!!x.linkedStatusSourceId);
   }
   for(const [k,v]of Object.entries(x))if(v&&typeof v==='object')walk(v,k,source,special,level);
 };
 for(const c of sheets){
   for(const k of ['spells','inventory','generalItems','features','scripts','statuses'] as const)walk(c[k],k,k);
   if(c.core?.blood)for(const name of bloodNames){const r=row(name,statusKey(name));r.locked=true;add(r.uses,'Blood');mark(r,'none');for(const t of infer(name))add(r.tags,t)}
 }
 if(includeRuntime){
   for(const [name,[tags,level]] of Object.entries(automatic)){
     const r=row(name,statusKey(name));r.locked=true;add(r.uses,'Kod');if(level==='?'&&resolutionLevels.size){for(const n of resolutionLevels)mark(r,n)}else mark(r,level??'none');
     for(const t of tags)add(r.tags,t);
   }
   for(const part of [[1,2,3],[4,5,6],[7,8,9]])for(const op of infectionEvent(part,1)[0].effects){
     if(!op.status)continue;
     const s=op.status,r=row(s.name,statusKey(s.name));r.locked=true;add(r.uses,'Kod');
     mark(r,3);add(r.tags,'Magic');for(const t of s.tags||[])add(r.tags,t);
     if(s.turnDamage!==undefined){add(r.inputs,'Tur hasarı · Base DMG × seviye ve stat çarpanı');r.tunable=['rounds','damage']}
   }
 }
 for(const r of Object.values(index)){
   if(!r.locked||!r.defaults?.modifiers)continue;
   const safe=Object.entries(r.defaults.modifiers).filter(([k])=>/^(ap_combat|ap_reaction|ap_movement|ac|str_mod|dex_mod|con_mod|int_mod|wis_mod|cha_mod)$/.test(k));
   r.defaults.modifiers=Object.fromEntries(safe);
   if(!safe.length&&r.tunable)r.tunable=r.tunable.filter(k=>k!=='modifiers');
 }
 return index;
}
