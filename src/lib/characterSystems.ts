import { rarities, rarityDefaults, rarityMultiplier, type Rarity } from './rarity';
import {validateTalents,syncTalents} from './talents';
import {checkPolicies,type StatusPolicy} from './statusCatalog';
import type {CharacterData, CharacterBar, CustomAttribute} from '../types/character';

export const mainIds = ['str','dex','con','int','wis','cha'];
export type Race = {id:string;name:string;hp:number|'custom';archived?:boolean};
export type HeroClass = {id:string;name:string;multiplier:number};
export type CoreProfile = import('./personalRules').Personal & {
  raceId:string; customName:string; customHP:number;
  classes:{id:string;level:number}[];
  bonusPoints:number;
  legacyClasses?:string[];
};
export const damageDefaults = {
  damage_per_ap:'5',
  base_damage:'max(0, @ap * @per_ap - @effect)',
  final_damage:'@base * (1 + 2 * @level_mod + @stat_mod)',
};
export type DamageRules=typeof damageDefaults & {rarityMultipliers?: Partial<Record<Rarity, number>>};
const damageRefs={
  damage_per_ap:[],
  base_damage:['ap','per_ap','effect'],
  final_damage:['base','level_mod','stat_mod','level'],
  damage_override:['recommended','ap','per_ap','effect','units','pressure'],
};
type FormulaKey=RuleKey|keyof typeof damageRefs;
export const defaults = {
  modifier:'rounddown(@value / 5)',
  level_mod:'rounddown(@level / 5)',
  hp_max:'rounddown(@hp_base * (@level + 2 * @con_mod) * @hp_class_multiplier)',
  ac:'10 + @dex_mod', ap_combat:'4', ap_movement:'2 + @dex_mod',
  ap_reaction:'max(0, rounddown(@level / 5) - 1)',
  proficiency:'0', armor_base:'0', initiative_base:'@wis_mod'
};
export type RuleKey=keyof typeof defaults;
export type CharacterSystem = {
  id:string;name:string;dmIds:string[];revision:number;
  startLevel:number;startPoints:number;pointsPerLevel:number;
  talentLibrary?:import('./talents').TalentTemplate[];
  sessions?:import('./talents').GameSession[];
  spellSchools?:string[];
  equipmentSlots?:{name:string;limit:number|null}[];
  statusRules?:Record<string,StatusPolicy>;
  rules:typeof defaults & Partial<DamageRules>;races:Race[];classes:HeroClass[];
};
export const ruleNames:Record<RuleKey,string>={
  modifier:'Stat MOD',level_mod:'Level MOD',hp_max:'Max HP',ac:'Armor Class',
  ap_combat:'Combat AP',ap_movement:'Movement AP',ap_reaction:'Reaction AP',
  proficiency:'Proficiency',armor_base:'Ek temel zırh',initiative_base:'Initiative • d20 bonusu'
};
const key=(v:string)=>v.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
export function newSystem(id:string,name:string):CharacterSystem {
  const hp:Record<string,number|'custom'>={Custom:'custom',Human:100,Goliath:200,Orc:150,'Dark Elf':80,'High Elf':70,
    Treemen:350,Minotaur:275,Ogre:250,Dwarf:150,Centaur:125,'Wood Elf':90,Hobbit:80,Tabaxi:60,Goblin:40,Kobold:40,Demon:100,Patron:'custom'};
  const classes=['Artificer','Barbarian','Bard','Cleric','Druid','Fighter','Monk','Paladin','Ranger','Rogue','Sorcerer','Warlock','Wizard'];
  return {id,name,dmIds:[],revision:1,startLevel:1,startPoints:9,pointsPerLevel:3,rules:{...defaults,...damageDefaults,rarityMultipliers:{...rarityDefaults}},
    races:Object.entries(hp).map(([name,hp])=>({id:key(name),name,hp})),
    classes:classes.map(name=>({id:key(name),name,multiplier:1}))};
}
export const raceOf=(s:CharacterSystem,p:CoreProfile)=>s.races.find(r=>r.id===p.raceId);
export const levelOf=(c:Partial<CharacterData>,fallback=1)=>{
  const raw=[...c.secondaryAttributes||[],...c.otherAttributes||[],...c.mainAttributes||[]].find(a=>a.id==='level')?.value;
  return Math.max(1,Math.trunc(Number(raw)||c.level||fallback));
};
export function budget(s:CharacterSystem,level:number,bonus=0){
  return s.startPoints+(level-1)*s.pointsPerLevel+bonus;
}
export function allocated(stats:CustomAttribute[]){
  return stats.reduce((sum,a)=>sum+(mainIds.includes(a.id)?Number(a.value)||0:0),0);
}
export function classMultiplier(s:CharacterSystem,p:CoreProfile){
  const top=Math.max(0,...p.classes.map(c=>c.level));
  if(!top)return 1;
  const tied=p.classes.filter(c=>c.level===top);
  return tied.reduce((sum,c)=>sum+(s.classes.find(k=>k.id===c.id)?.multiplier??1),0)/tied.length;
}
export function classLabel(s:CharacterSystem,p:CoreProfile){
  return [...p.classes.map(c=>s.classes.find(k=>k.id===c.id)?.name||c.id),...p.legacyClasses||[]].join(' + ');
}
const classParts=(label:string)=>label.split(/\s*\+\s*|\s*\/\s*/).map(v=>v.trim().replace(/^Artificier$/i,'Artificer')).filter(Boolean);
export function includeLegacyClasses(s:CharacterSystem,sheets:CharacterData[]){
  for(const c of sheets)for(const name of classParts(c.className||'')){
    if(!s.classes.some(x=>x.name.toLowerCase()===name.toLowerCase()))s.classes.push({id:key(name)||'legacy-'+s.classes.length,name,multiplier:1});
  }
}
export function profileFor(c:CharacterData,s:CharacterSystem):CoreProfile {
  const race=s.races.find(r=>r.name.toLowerCase()===c.race?.trim().toLowerCase());
  const names=classParts(c.className||'');
  const classes=names.flatMap(name=>{
    const found=s.classes.find(k=>k.name.toLowerCase()===name.toLowerCase());
    return found?[{id:found.id,level:names.length===1?levelOf(c,s.startLevel):0}]:[];
  });
  const unknown=names.filter(name=>!s.classes.some(k=>k.name.toLowerCase()===name.toLowerCase()));
  const hp=[...c.secondaryAttributes||[],...c.otherAttributes||[]].find(a=>a.id==='hp_base');
  return {raceId:race?.id||'custom',customName:race?'':c.race||'',customHP:Number(hp?.value)||100,classes,bonusPoints:0,...(unknown.length?{legacyClasses:unknown}:{})};
}

// Only arithmetic, numeric references and the named math functions may enter a shared rule.
// Parse the entire input, including inactive branches. No JS literals, properties or calls.
export function ruleRefs(k:FormulaKey):string[]{
  if(k in damageRefs)return damageRefs[k as keyof typeof damageRefs];
  if(k==='modifier')return ['value'];
  if(k==='level_mod')return ['level'];
  return ['level','level_mod',...mainIds,...mainIds.map(x=>x+'_mod'),'hp_base','hp_class_multiplier'];
}
export function parseRule(k:FormulaKey,source:string,ctx:Record<string,number>={}){
  const label=({...ruleNames,damage_per_ap:'DMG / AP',base_damage:'Base DMG',final_damage:'Final DMG',damage_override:'Base DMG'})[k];
  if(typeof source!=='string'||source.length>260)throw Error(label+' • En fazla 260 karakter.');
  const tokens=source.match(/@[a-z_]+|[a-z]+|\d+(?:\.\d+)?|>=|<=|==|!=|\S/g)||[];
  const refs=ruleRefs(k);
  let i=0;
  function error():never{throw Error(label+' • Geçersiz ifade veya değişken ('+(tokens[i-1]||'boş')+').');}
  function atom():number{
    const t=tokens[i++];
    if(!t)error();
    if(t==='-')return -atom();
    if(t==='('){const n=expr(0);if(tokens[i++]!==')')error();return n;}
    if(t[0]==='@'){if(!refs.includes(t.slice(1)))error();return ctx[t.slice(1)]??1;}
    if(/^(0|[1-9]\d*)(\.\d+)?$/.test(t))return Number(t);
    if(!['max','min','rounddown','roundup','round','if'].includes(t)||tokens[i++]!=='(')error();
    const args=[expr(0)];
    while(tokens[i]===','){i++;args.push(expr(0));}
    if(tokens[i++]!==')'||args.length!==(t==='if'?3:t==='min'||t==='max'?2:1))error();
    const [a,b,c]=args;
    return t==='max'?Math.max(a,b):t==='min'?Math.min(a,b):t==='if'?(a?b:c):t==='round'?Math.round(a):t==='roundup'?Math.ceil(a):Math.floor(a);
  }
  function expr(min:number):number{
    let a=atom();
    while(i<tokens.length){
      const op=tokens[i];
      const priority=['<','>','<=','>=','==','!='].includes(op)?1:op==='+'||op==='-'?2:op==='*'||op==='/'?3:0;
      if(priority<=min)break;
      i++;const b=expr(priority);
      a=op==='+'?a+b:op==='-'?a-b:op==='*'?a*b:op==='/'?a/b:Number(op==='<'?a<b:op==='>'?a>b:op==='<='?a<=b:op==='>='?a>=b:op==='=='?a===b:a!==b);
    }
    return a;
  }
  const value=expr(0);
  if(i!==tokens.length||!Number.isFinite(value))error();
  return {value,text:tokens.join(' ').replace(/([a-z]) \(/g,'$1(')};
}
export function validateSystem(s:CharacterSystem){
  validateTalents(s);
  const damage={...damageDefaults,...s.rules};
  const per_ap=parseRule('damage_per_ap',damage.damage_per_ap).value;
  if(!(per_ap>0)||per_ap>100000)throw Error('DMG / AP pozitif ve en çok 100000 olmalı.');
  const overrides=damage.rarityMultipliers;
  if(overrides!==undefined&&(!overrides||typeof overrides!=='object'||Array.isArray(overrides)
    ||Object.keys(overrides).some(k=>!rarities.includes(k as Rarity)||!Number.isFinite(overrides[k as Rarity]))))
    throw Error('Geçersiz rarity çarpanı.');
  for(const rarity of [undefined,...rarities])for(const ap of [0,1,2,3,4,5,6]){
    const base=parseRule('base_damage',damage.base_damage,{ap,per_ap:per_ap*rarityMultiplier(rarity,overrides),effect:0}).value;
    if(base<0||base>1000000)throw Error('Base DMG 0 ile 1.000.000 arasında olmalı.');
    for(const level of [1,5,20,50]){
      const level_mod=parseRule('level_mod',s.rules.level_mod,{level}).value;
      for(const stat_mod of [0,4]){
        const result=parseRule('final_damage',damage.final_damage,{base,level,level_mod,stat_mod}).value;
        if(!Number.isSafeInteger(Math.floor(result)))throw Error('Final DMG geçersiz.');
      }
    }
  }
  if(s.spellSchools&&(!Array.isArray(s.spellSchools)||s.spellSchools.some(x=>typeof x!=='string'||!x.trim()||x.length>80)))throw Error('Geçersiz büyü okulu');
  if(s.equipmentSlots){
    const names=new Set<string>();
    for(const slot of s.equipmentSlots){
      const key=slot.name.trim().toLowerCase();
      if(!key||names.has(key)||slot.limit!==null&&(!Number.isSafeInteger(slot.limit)||slot.limit<0))throw Error('Slot adı benzersiz ve kapasite negatif olmayan tam sayı olmalı.');
      names.add(key);
    }
  }
  checkPolicies(s.statusRules);
  if(!s.name.trim()||s.name.length>80||!Array.isArray(s.dmIds)||!s.dmIds.every(x=>typeof x==='string')||
    ![s.revision,s.startLevel,s.startPoints,s.pointsPerLevel].every(n=>Number.isSafeInteger(n)&&n>=0)||!s.startLevel||!s.revision)throw Error('Sistem bilgilerini ve tam sayı alanlarını kontrol et.');
  if(s.races[0]?.id!=='custom'||s.races[0].hp!=='custom'||s.races[0].name!=='Custom'||s.races[0].archived)throw Error('Custom ilk ırk olarak kalmalı.');
  for(const rows of [s.classes,s.races]){
    if(rows.some(r=>!r.name.trim()||r.name.length>100||!/^[\w-]+$/.test(r.id))||new Set(rows.map(r=>r.name.trim().toLowerCase())).size!==rows.length||
      new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('Ad ve kimlikler benzersiz ve dolu olmalı.');
  }
  if(s.races.some(r=>r.hp!=='custom'&&(!Number.isSafeInteger(r.hp)||r.hp<=0))||s.classes.some(c=>!Number.isFinite(c.multiplier)||c.multiplier<=0))throw Error('Base HP ve sınıf çarpanı pozitif olmalı.');
  for(const k of Object.keys(defaults) as RuleKey[]){
    for(const level of [1,5,10,20,30])parseRule(k,s.rules[k],{level,level_mod:Math.floor(level/5),value:0,dex_mod:0,con_mod:0,hp_base:100});
  }
  return s;
}
const compiled=new WeakMap<CharacterSystem,typeof defaults>();
function formulas(s:CharacterSystem){
  let rules=compiled.get(s);
  if(!rules){
    rules={...defaults};
    for(const k of Object.keys(defaults) as RuleKey[])rules[k]=parseRule(k,s.rules[k]).text;
    compiled.set(s,rules);
  }
  return rules;
}
const armorTypes=['No Armor','Light Armor','Medium Armor','Heavy Armor','Encumbered'].map((label,i)=>({label,value:String(i)}));
const barDefs=[
  ['bar_hp','HP','@hp_max','#dc3636'],['bar_armor','Armor','@armor_max','#8397b9'],
  ['bar_cap','Combat AP','@ap_combat','#46bb73'],['bar_map','Movement AP','@ap_movement','#da9321'],['bar_rap','Reaction AP','@ap_reaction','#5685d2'],
  ['bar_xp','XP (%)','100','#a78bfa'],['bar_exhaustion','Exhaustion','4','#e1bf33'],
  ['bar_death_success','Death Save Success','3','#31b18e'],['bar_death_fail','Death Save Fail','3','#bd5252']
];
export const coreBars=new Set(barDefs.map(x=>x[0]));
export const coreIds=new Set([...mainIds,'level','hp_base','hp_class_multiplier','armor_type','armor_max','armor_base','initiative_base','bonus_points','gold',
  ...Object.keys(defaults).filter(k=>k!=='modifier')]);
export function isExhaustionScript(script:NonNullable<CharacterData['scripts']>[number]){
  return script.name==='Exhaustion'&&script.conditions?.length===4&&script.conditions.every(c=>c.leftId==='bar_exhaustion_current'&&c.operator==='eq'&&
    c.statusEntries?.length===1&&/^Exhaustion I{1,3}$|^Exhaustion IV$/.test(c.statusEntries[0].entry.name||''));
}
export function bindCore(c:CharacterData,s:CharacterSystem,profile=c.core??profileFor(c,s),level=levelOf(c,s.startLevel)):CharacterData{
  const f=formulas(s);
  const race=raceOf(s,profile);
  const hp=race?.hp==='custom'||!race?profile.customHP:race.hp;
  const values:Record<string,[string,string]>={
    level:['Level',String(level)],level_mod:['Level MOD',f.level_mod],hp_base:['Base HP',String(hp)],
    hp_class_multiplier:['Class HP Multiplier',String(classMultiplier(s,profile))],hp_max:['Max HP',f.hp_max],
    armor_type:['Armor Type','0'],armor_max:['Max Armor','0'],armor_base:['Armor Bonus',f.armor_base],ac:['AC',f.ac],
    ap_combat:['C.AP',f.ap_combat],ap_movement:['M.AP',f.ap_movement],ap_reaction:['R.AP',f.ap_reaction],
    proficiency:['Proficiency',f.proficiency],initiative_base:['Initiative MOD',f.initiative_base],bonus_points:['Bonus Stat Points',String(profile.bonusPoints)]
  };
  const all=[...c.mainAttributes||[],...c.secondaryAttributes||[],...c.otherAttributes||[]];
  const get=(id:string)=>all.find(a=>a.id===id);
  const main=[...c.mainAttributes||[]].filter(a=>!Object.prototype.hasOwnProperty.call(values,a.id));
  // Older templates sometimes use full English keys. Keep their macro references as aliases.
  const aliases:Record<string,string>={strength:'str',dexterity:'dex',constitution:'con',intelligence:'int',wisdom:'wis',charisma:'cha'};
  const linked:CustomAttribute[]=[];
  for(const [i,a]of main.entries()){
    const id=Object.prototype.hasOwnProperty.call(aliases,a.id.toLowerCase())?aliases[a.id.toLowerCase()]:undefined;
    if(!id||get(id)||main.some(x=>x.id===id))continue;
    main[i]={...a,id};
    linked.push({id:a.id,name:a.name,value:'@'+id},{id:a.id+'_mod',name:a.name+' MOD',value:'@'+id+'_mod'});
  }
  for(const id of mainIds)if(!main.some(a=>a.id===id))main.push(get(id)??{id,name:id.toUpperCase(),value:'0'});
  function row(id:string):CustomAttribute{
    const [name,value]=values[id],a=get(id);
    if(id==='armor_type')return {id,name,value,calculationType:'override-highest',valueOptions:armorTypes,...a};
    if(id==='armor_max'&&a)return a;
    return {...a,id,name,value};
  }
  const secondary=(c.secondaryAttributes||[]).filter(a=>!mainIds.includes(a.id)).map(a=>Object.prototype.hasOwnProperty.call(values,a.id)?row(a.id):a);
  const other=(c.otherAttributes||[]).filter(a=>!mainIds.includes(a.id)).map(a=>Object.prototype.hasOwnProperty.call(values,a.id)?row(a.id):a);
  other.push(...linked.filter(a=>![...main,...secondary,...other].some(x=>x.id===a.id)));
  for(const id of Object.keys(values))if(![...secondary,...other].some(a=>a.id===id))secondary.push(row(id));
  const bars:CharacterBar[]=[...c.bars||[]];
  if(profile.ring)for(const [i,b] of bars.entries())if(b.id==='bar_ferferi')bars[i]={...b,maxValue:String(profile.ring.charges),resetValue:String(profile.ring.charges)};
  const economy=c.economy??{gold:Number(get('gold')?.value)||0};
  for(const attrs of [secondary,other])for(let i=attrs.length-1;i>=0;i--)if(attrs[i].id==='gold')attrs.splice(i,1);
  for(const a of secondary.filter(a=>a.id==='mutagen_max')){secondary.splice(secondary.indexOf(a),1);other.push(a)}
  for(const [id,name,maxValue,color] of barDefs){
    const pos=bars.findIndex(b=>b.id===id);
    const ap=maxValue.startsWith('@ap_');
    const b:CharacterBar={...(bars[pos]??{id,name,color,currentValue:'0'}),maxValue,...(ap?{mode:'resource' as const,resetTrigger:id==='bar_rap'?'battle-end' as const:'turn-end' as const,resetValue:maxValue}:{mode:'default' as const})};
    if(pos<0)bars.push(b);else bars[pos]=b;
  }
  return {...c,economy,systemId:s.id,level,core:profile,
    ...(s.talentLibrary?.length||c.features?.length?{features:syncTalents({...c,level,core:profile},s)}:{}),race:race?.id==='custom'?profile.customName:race?.name??c.race,
    className:classLabel(s,profile)||(!c.core&&!profile.classes.length?c.className:''),
    mainAttributes:main,secondaryAttributes:secondary,otherAttributes:other,bars,modifierFormula:f.modifier,
    scripts:(c.scripts||[]).filter(x=>!isExhaustionScript(x))};
}

let active:CharacterSystem[]=[];
const listeners=new Set<()=>void>();
export const systemSnapshot=()=>active;
export function setSystems(systems:CharacterSystem[]){active=systems;listeners.forEach(fn=>fn());}
export function subscribeSystems(fn:()=>void){listeners.add(fn);return ()=>{listeners.delete(fn)};}
export function systemFor(c?:Partial<CharacterData>|null){return c?.systemId?active.find(s=>s.id===c.systemId):undefined;}
export function withRules(c:CharacterData,s=systemFor(c)){return s&&c.systemId===s.id?bindCore(c,s):c;}
