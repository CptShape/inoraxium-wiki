import {runTalents} from './talents';
import {mechanic as spellMechanic} from './spellBook';
import {systemFor} from './characterSystems';
import {statusMerge,bleedParams,targetParams,policyFor,effectiveTags,classifyStatus} from './statusCatalog';
import {recover,fatigue} from './exhaustion';
import {bladeClone,potionRules,rememberHit,lastHit,writeHit,type Hit} from './polymorph';
import {linkedDamage,sourceDamage} from './damage';
import {equipmentFailure,hasCore,revealMist} from './engineer';
import {interceptMessage} from './gearActions';
import {sameField} from './sheetEdit';
import {matchingImmunities} from './statusImmunity';
import {cleanseDefaultReason,spellLevel,commandTargetMode} from './combatRules';
import {infectionEvent} from './infection';
import {consumeArmed,has,tagged,tagsOf,infer,d20Check,stats,prepareCheck} from './combatRules';
import type {CharacterAction, CharacterData, CharacterStatus} from '../types/character';
import {isBardDamage,type Entry} from './actionBlueprint';
import {actionTitle,fold} from './actionCombos';
import {combatSnapshot,setBattleAp} from './battleEncounter';
import {editVital} from './battleVitals';
import {buildCharacterFormulaContext} from './characterContext';
import {afterResistance} from './resistance';

export * from './battleEventSchema';
import {validGroups,validTemplate,type Operation,type TemplateOp,type EventGroup,type BattleMessage,type CastRoll} from './battleEventSchema';
const damageLabel=(type?:string)=>type==='Sound'?'Ses':type==='Slash'?'Kesme':type;
function damageParts(roll:CastRoll,override?:string) {
  const type=override || roll.type || roll.name.match(/\(([^)]+)\)/)?.[1] || (roll.bonus?'Sound':undefined);
  const extra=roll.bonus?Math.floor(roll.value/2):0;
  return {type,amount:roll.value+extra,...(extra>0&&type&&!/^(sound|ses)$/i.test(type)?{soundBonus:extra}:{})};
}
export function describeOp(op:Operation,breakdown=false) {
  if(op.mechanic==='fieldHit')return 'Alan sahibinin hasar kuralıyla büyü hasarı';
  const amount=op.amount??0;
  const label=op.kind==='status'?op.status!.name+(op.status?.armorSuppressedUntilTurn?' · Zırh 0 (tur başına kadar)':'')+(op.status?.rounds?' · '+op.status.rounds+' tur':'')+
    (op.status?.turnDamage!==undefined?' · Tur başı '+op.status.turnDamage:'')+Object.entries(op.status?.modifiers||{}).map(([k,v])=>' · '+k+' '+(v>=0?'+':'')+v).join('')
    :op.kind==='damage'?('Hasar '+amount+' '+(op.soundBonus&&breakdown?'('+(amount-op.soundBonus)+' '+op.type+', '+op.soundBonus+' Ses)':(damageLabel(op.type)||'')+(op.soundBonus?' / Ses':''))).trim()
    :op.kind==='drainMovement'?'1 MAP çal':op.kind==='gainMovement'?'+'+amount+' MAP':op.kind==='bleed'?(op.rounds??2)+' tur · '+amount+' kanama'
    :op.kind==='healPercent'?'%'+amount+' HP':op.kind==='heal'?'+'+amount+' HP':
    op.kind==='armorPercent'?'Zırh +%'+amount:op.kind==='currentHpDamage'?'Mevcut HP %'+amount+' '+(op.type||''):
    op.kind==='restoreArmor'?'Zırh yenile':op.kind==='armor'?'Armor '+(amount>0?'+':'')+amount:'Armor → '+amount;
  return (op.save?op.save.stat.toUpperCase()+' DC '+op.save.dc+' · ':'')+label;
}
export function eventText(group:EventGroup) {
  const body=(ops:Operation[])=>ops.map(op=>(op.attack!==undefined?'Attack '+op.attack+' · ':'')+describeOp(op)).join(' · ');
  return body(group.effects)+(group.combo?' / '+(group.alternative||'Kombo ise')+' '+group.combo.map(op=>describeOp(op)).join(' · ').replace(/^Hasar /,''):'');
}

export function isInformationalResult(title:string){
  return fold(title.replace(/^Reroll · /i,''))==='detect tainted';
}

export function castMessage(entry:Entry, action:CharacterAction, rolls:CastRoll[], count:number, summary:string, repeat=false,resonant=false):BattleMessage {
  const title=actionTitle(entry,action).replace(/\s*\(Level \d+\)$/i,'');
  const key='magicSchool' in entry?spellMechanic(entry):fold(entry.name);
  if(action.mechanic==='evolution'&&rolls.length===2){
    const [check,risk]=rolls;
    return {title,text:'d20 '+check.value+' · Risk %'+risk.value+' · '+(check.value*5<=risk.value?'DM kalıcı debuff belirler':'Taşma etkisi yok')};
  }
  if(action.mechanic==='detect'||key==='detect tainted'||isInformationalResult(title))return {title,text:'Kullanıldı · DM algılananları bildirir.'};
  const attack=rolls.filter(r=>/^(attack|saldırı|saldiri)\b/i.test(r.name));
  const damage=rolls.filter(r=>r.bonus || /damage|hasar/i.test(r.name));
  const heals=rolls.filter(r=>r.healPercent&&action.category==='Heal' || /^(heal|iyileş)/i.test(r.name));
  const make=(op:TemplateOp):Operation=>{
    const {amountRoll,attackRoll,dcRoll,...value}=op;
    if (amountRoll!==undefined) {
      const roll=rolls[amountRoll];
      if(value.kind==='damage') Object.assign(value,damageParts(roll,value.type));
      else value.amount=roll.value;
    }
    if (attackRoll!==undefined) {Object.assign(value,attackFields(rolls[attackRoll],attackRoll));}
    if (dcRoll!==undefined && value.save) value.save={...value.save,dc:rolls[dcRoll]?.value};
    return value;
  };
  const group=(effects:Operation[],limit:number|undefined=count):EventGroup=>({label:'Hedef',limit,effects});
  const status=(name:string,description:string,rounds?:number):Operation=>({kind:'status',status:{name,description:description.slice(0,1000),rounds}});
  let groups:EventGroup[]=[];
  if(action.mechanic==='overlook'&&action.triggerToken)return {...interceptMessage(action.triggerToken),title,text:'3 tur Reload −1 MAP · Yeni turuna kadar projectile durdurmak için tıkla.'};
  if(action.mechanic==='coilBlock')return {title,text:'2 Reaction AP · Gelen büyüyü sohbetten seç · I.E.C. sonraki tur kapalı',
    groups:[group([{kind:'status',mechanic:'coilBlock',status:{name:'Gelen büyüyü durdur'}}],1)]};
  if(action.instrumentAction==='countermelody'&&rolls[0]){
    return {title,text:'Mental '+rolls[0].value+' · Counterspell ile karşılaştır',groups:[group([{kind:'status',mechanic:'countermelody',amount:rolls[0].value,status:{name:'Counterspell kapışması'}}],1)]};
  }
  if(action.arcaneCatcher&&rolls[0]){
    const success=rolls[0].value>=18;
    const name=success?'Yakalanan büyü':'Depolanan hasar';
    return {title,text:'INT '+rolls[0].value+' · '+(success?'Yakalandı · Fırlat 2 AP':'Enerji · Depolanan hasarı gir'),
      groups:[{label:'Büyüyü yakalayan',limit:1,effects:[{kind:'status',mechanic:'catcher',status:{name,capture:success?'throw':'store'}}]}]};
  }
  let text=summary.split('\n')[0].slice(0,160);
  const checks=rolls.filter(r=>r.dc!==undefined);
  const checkText=checks.map(r=>r.name+' '+r.value+' / DC '+r.dc+' · '+(r.value>=r.dc!?'Başarılı':'Başarısız')).join(' · ');
  const failure=equipmentFailure(action.mechanic,rolls[0],action.failureDamage);
  if(action.mechanic==='speedSyringe')return {title,text:checkText+' · 2 tur DEX ve MAP yenilenmesi +1'+(failure.length?' · Kullanıcıya −'+failure[0].amount+' HP uygula':''),groups:failure.length?[{label:'Kullanıcı',limit:1,effects:failure}]:undefined};
  if(failure.length)return {title,text:checkText+' · '+failure.map(op=>op.status?.name||op.amount+' hasar').join(' · '),groups:[{label:'Kullanıcı',limit:1,effects:failure}]};
  if(action.requireCheck&&(!checks.length||checks.some(r=>r.value<r.dc!)))return {title,text:checkText||'Kontrol zarı eksik.'};
  if (action.battleEvent?.length) {
    if(!validTemplate(action.battleEvent,rolls.length)) return {title,text:'Hedef şablonunu ve zar bağlantılarını kontrol et.'};
    groups=action.battleEvent.map(g=>({...g,effects:g.effects.map(make),combo:g.combo?.map(make)}));
    if (!validGroups(groups)) return {title,text:'Eksik zar veya geçersiz hedef etkisi.'};
    text=(checkText?checkText+' · ':'')+groups.map(g=>g.label+' · '+eventText(g)).join(' / ');
  } else if (damage.length) {
    const variants=damage.filter(r=>/^(Damage|Hasar)\+/i.test(r.name));
    const normal=damage.filter(r=>!variants.includes(r));
    const ops=(list:CastRoll[])=>Array.from({length:Math.max(list.length,attack.length)},(_,i)=>{
      const r=list[i%list.length], hit=attack[i%attack.length];
      return {kind:'damage' as const,...damageParts(r),...attackFields(hit,rolls.indexOf(hit))};
    });
    const g=group(ops(normal.length?normal:variants));
    if (variants.length && normal.length) g.combo=ops(variants);
    if (resonant&&!attack.length&&rolls.length===action.macros?.length) g.effects=g.effects.concat(g.effects);
    text=eventText(g)+(fold(action.name)==='performative fighter'?' · İsabette Silence DC 10 (DM)':'');
    groups=[g];
  } else if (heals.length) {
    groups=[group(heals.map(r=>({kind:r.healPercent?'healPercent':'heal',amount:r.value})))];
    if (resonant&&rolls.length===action.macros?.length) groups[0].effects=groups[0].effects.concat(groups[0].effects);
    text=count+' hedef · '+eventText(groups[0]);
  } else if (key==='magical melodies' && rolls.length) {
    const upgrade=action.description?.match(/\n(SLEEP|TAUNT|FRIEND|HOPELESS)\s*\n/)?.[1];
    groups=[group(rolls.map(r=>({kind:'status' as const,status:{name:action.name,description:action.description?.slice(0,1000),upgrade},save:{stat:'wis' as const,dc:r.value}})))];
    text=rolls.map(r=>'WIS DC '+r.value).join(' · ');
  } else if (key==='unfortissimo') {
    groups=[group([{kind:'status',status:{name:title,armorSuppressedUntilTurn:true,modifiers:{ac:-10}}}])];
    if(rolls[0]) {
      groups[0].alternative='Legendary · CON';
      groups[0].combo=[{...groups[0].effects[0],save:{stat:'con',dc:rolls[0].value}}];
    }
    text='Armor → 0 · AC −10 · Legendary CON karşısında CHA '+rolls[0]?.value;
  } else if (key==='revan-i hayranan' && action.rollResolution && rolls.length) {
    const outcome=action.rollResolution.outcomes.find(o=>o.max===undefined||rolls[0].value<=o.max);
    const percent=summary.match(/%(\d+)/);
    if (outcome?.healBase!==undefined && percent) {
      const tier=action.rollResolution.outcomes.indexOf(outcome);
      const dc=Number(outcome.description.match(/DC\s*(\d+)/i)?.[1]);
      const push=status(tier>1?'Stun · Sahte anılar':'Geri itilme',outcome.description,[1,1,1,3,6][tier]);
      if (dc) push.save={stat:'con',dc};
      const friendly:Operation[]=[{kind:'healPercent',amount:Number(percent[1])}];
      if (tier===4) friendly.push({kind:'restoreArmor'});
      groups=[{label:'Dostlar',effects:[...friendly,push]},{label:'Düşmanlar',effects:[push]}];
      text='Zar '+rolls[0].value+' · Dostlar +%'+percent[1]+' HP · CON DC '+dc;
    }
  } else if (['encouriging speech','encouraging speech','sing the pain away','silent ades','art of ambience'].includes(key)) {
    groups=[group([status(title,summary)])];
    if(key.includes('speech'))groups[0].effects[0].status!.speech=true;
    if (key==='art of ambience') delete groups[0].limit;
  } else if(checkText) text=checkText;
  else if (rolls.length) text=rolls.map(r=>r.name+' '+r.value).join(' · ');
  // A target-bound status must not be installed on the caster as well.
  if(!action.battleEvent?.length) {
    for(const effect of action.effects||[]) {
      const s=effect.statusEntry;
      if(!s?.name || !targetsOthers(action,effect.id) || effect.active===false) continue;
      const modifiers=Object.fromEntries((s.effects||[]).filter(e=>e.active!==false&&(!e.effectType||e.effectType==='attribute')
        &&Number.isSafeInteger(Number(e.value))).map(e=>[e.targetId,Number(e.value)]));
      const op:Operation={kind:'status',onHit:!!attack.length,status:{name:s.name,ruleId:s.ruleId,turnDamage:s.turnDamage,damageType:s.damageType,tags:s.tags,description:s.description?.slice(0,1000),
        rounds:s.durationType==='round'?Number(s.duration):undefined,modifiers,rollModifier:s.rollModifier}};
      if(!groups.length) groups=[group([])];
      groups[0].effects.push(op);
      groups[0].combo?.push(op);
      if(action.battleSettings?.target==='multiple') delete groups[0].limit;
      text=eventText(groups[0]);
    }
  }
  if(action.speech==='heal'||action.storedBonus){
    let bonus=action.storedBonus||0;
    for(const g of groups){
      for(const list of [g.effects,g.combo||[]]){
        if(action.speech==='heal')for(const op of list)if(op.kind==='damage')op.leech=true;
        const damage=list.find(op=>op.kind==='damage');
        if(damage&&bonus)damage.amount=(damage.amount||0)+bonus;
      }
      if(g.effects.some(op=>op.kind==='damage'))bonus=0;
    }
    text=groups.map(eventText).join(' / ')+(action.speech==='heal'?' · Hasar kadar iyileş':'')||text;
  }
  if(action.note&&action.chained)text+=' · Kombo · '+(action.note==='Fa'?6:3)+' m itme';
  for(const g of groups)for(const op of [...g.effects,...g.combo||[]]){
    if(('magicSchool' in entry||'totalUsage' in entry)&&action.isSpellCast!==false){
      op.spell=true;op.level=spellLevel(String('level' in entry?entry.level:''));
    }
    if(action.mechanic==='loveWhip')op.whipHeal=rolls.find(r=>r.name==='BDSM iyileşme')?.value;
    if(action.forcedCritical&&op.attack!==undefined){op.forcedCritical=true;}
    if(action.embeddedSpellLevel){op.spell=true;op.level=action.embeddedSpellLevel;}
    if('quantity' in entry&&!action.embeddedSpellLevel)op.weapon=true;
    if(action.macros?.some(m=>/attack|saldırı/i.test(m.name)&&/@dex_mod/i.test(m.formula)))op.dexAttack=true;
    if(action.automation?.costs?.some(r=>r.targetId==='bar_rap'))op.reaction=true;
    if(action.mechanic)op.mechanic=action.mechanic;
    if(action.mechanic==='infection'){op.spell=true;op.level=3;}
    if(action.note){op.spell=true;op.level=['Si','Re','Fa'].indexOf(action.note)+1;op.projectile=true;}
    if(action.mechanic==='projectile'||/rifle|flintlock|ventrix|a\.e\.g\.i|crossbow|longbow|shortbow|pistol/i.test(entry.name))op.projectile=true;
    if((action.mechanic==='age'||action.mechanic==='ageOutside')&&rolls[0]){op.amount=rolls[0].value;op.natural=rolls[0].natural;}
  }
  if(groups.some(g=>g.effects.some(op=>op.mechanic==='cleanse')))text+=' · Statüleri seç ve arındır';
  if(groups.some(g=>g.effects.some(op=>op.mechanic==='scorch'&&op.kind==='damage'))){
    const damage=groups.flatMap(g=>g.effects).find(op=>op.mechanic==='scorch'&&op.kind==='damage')!;
    text+=' / ×3 '+Math.floor((damage.amount??0)*3)+' '+(damage.type||'')+' · Hedef başına seç · DM: Etkilenen hedefleri zehir/hastalık etkilerinden ve bunları verme yeteneğinden arındır.';
  }
  if(action.mechanic==='poxExtend'){
    for(const g of groups)for(const op of g.effects){op.spell=true;op.level=4;}
    text='Görüş +1 tur · Unknown Disease için hedef seç';
  }
  if(action.forcedCritical)text='Kritik ×2 · '+text;
  if(action.mechanic==='vesselBurst'||action.mechanic==='vesselExit')text='İlk saldırı kritik · Bakan düşmanları seç · WIS 15 altı 1 tur korku ve tur kaybı';
  if(action.mechanic==='loveWhip')text+=' · Daria’ya veya Daria’dan Gideon’a isabette hasar yerine +'+groups[0]?.effects[0]?.whipHeal+' HP';
  if(action.mechanic==='temptingRay')text+=' · 5 m içindeki humanoidleri ayrıca işaretle · 1 tur çekim';
  if(action.mechanic==='curseSave'&&rolls[0])text='WIS '+rolls[0].value+' / 31 · '+(rolls[0].value>=31?'Lanet kalktı':'Lanet sürüyor');
  if(action.mechanic==='sigil')text='Seal görünürken 4 sn kesin etki · Uzun bakış WIS 20+';
  if(action.mechanic==='blightUse')text='Blight Forged · '+entry.description.slice(0,200);
  if(action.mechanic==='grenade')text=(rolls.length?'Atış '+rolls[0].value+' · ':'')+'3 m · Adayları seç · En düşük d100';
  if(action.mechanic==='mirrorcraft')text='CON 10+ · Başarısızsa DM 1 level kaybını işler';
  if(action.mechanic==='resolveWeakness')text+=' · Saldırı −'+groups[0].effects[0].amount;
  if(action.mechanic==='carryBurden')text='Düşen hedef 1 HP · Son hasarı büyü sahibi alır';
  if(groups[0]?.effects[0]?.status?.upkeep)text+=' · Sürdürme '+groups[0].effects[0].status.upkeep+' AP / tur';
  if(action.mechanic==='velocis')text+=' · İsabette mızrak seçenekleri';
  if(action.detailPrompt||action.mechanic==='jump')text=[action.resultText,groups.length||rolls.length?text:''].filter(Boolean).join(' · ');
  if(action.mechanic==='performative'&&!text.includes('Silence'))text+=' · İsabette Silence DC 10';
  return {title:(repeat?'Reroll · ':'')+title,text:text||'Kullanıldı',groups:groups.length?groups:undefined};
}
function attackFields(hit:CastRoll|undefined,index:number){
  return hit?{attack:hit.value,natural:hit.natural,attackId:index,attackDice:hit.attackDice,attackMode:hit.attackMode}:{};
}
type DieStep={label:string;value:number;faces?:number[];cancelled?:boolean};
function d20Fields(steps:DieStep[]){
  const step=steps.find(s=>/🎲 (?:1?d20|2d20k[hl]1)$/i.test(s.label));
  const attackMode:Operation['attackMode']=step?.cancelled?'cancelled':step?.label.includes('kh')?'adv':step?.label.includes('kl')?'disadv':undefined;
  return {natural:step?.value,attackMode,attackDice:step?.faces};
}
export function castRoll(entry:Entry,macro:NonNullable<CharacterAction['macros']>[number],result:{expression?:string;extra?:number;total:number;dc?:number;steps:DieStep[]},bonus:boolean):CastRoll {
  return {expression:result.expression,extra:result.extra,name:macro.name,dc:result.dc,value:Math.floor(result.total),...d20Fields(result.steps),
    bonus:bonus&&isBardDamage(entry,macro),healPercent:macro.resultFormat==='percent'};
}


import {gearPower,spendUse,elemental,mistGuard,mistText} from './battleGear';
export interface Receipt {
  talentChanges?:{id:string;before:import('../types/character').CharacterFeature['progress']|null;after:import('../types/character').CharacterFeature['progress']|null}[];
  goldChange?:{before:number;after:number};
  damageRecord?:{before?:Hit;after?:Hit};
  defeated?:import('./battleEncounter').BattleStatus;
  stock?:{id:string;before:number;after:number}[];
  doses?:{id:string;dose:string;before:number;after:number}[];
  changed?:{before:CharacterStatus;after:CharacterStatus}[];
  spellUses?:{id:string;before:string;after:string}[];
  uses?:{id:string;before:string;after:string}[];
  initiative?:{before:import('./battleEncounter').BattleCombatant['initiative'];after:import('./battleEncounter').BattleCombatant['initiative']};
  down?:{before:import('./battleEncounter').BattleStatus;death?:import('./deathSave').DeathState;after:import('./deathSave').DeathState};
  row:string; createdAt:number;
  bars:{id:string;before:string|null;after:string;delta:number}[];
  removed?:CharacterStatus[];
  statuses:string[];
}

function isFallImpact(op:Operation) {
  const impact=/^(fall|falling|fall damage|fall impact|ground impact|push impact|knockback impact|dusme|dusus|dusme hasari|yere carpma|itilerek yere carpma|itilme carpmasi)$/;
  if(op.kind==='damage'||op.kind==='currentHpDamage')return impact.test(fold(op.type||''));
  if(op.kind==='status'&&op.status)return [op.status.name,...tagsOf(op.status)].some(t=>impact.test(fold(t)));
  return false;
}

function damageResistance(sheet:CharacterData,type?:string) {
  if (!type) return 0;
  const aliases=[type,damageLabel(type)||''].map(fold);
  if(aliases.some(t=>t==='fire'||t==='ates'))aliases.push('fire','ates');
  if(aliases.some(t=>t==='poison'||t==='zehir'))aliases.push('poison','zehir');
  if(aliases.includes('psychic')) aliases.push('psisik','psisik hasar','psychic damage');
  if(aliases.includes('ses')) aliases.push('ses hasari','sound damage','sound');
  const attr=sheet.resistances?.find(a=>aliases.includes(fold(a.name))||aliases.includes(fold(a.id.replace(/^resistance_/,''))));
  const immune=new Set<string>();
  const values=buildCharacterFormulaContext(sheet,immune);
  const general=aliases.some(elemental)?values.resistance_elemental||0:0;
  if(attr)return immune.has(attr.id)||general&&immune.has('resistance_elemental')?100:(values[attr.id]||0)+general;
  if(general)return general;
  return matchingImmunities(sheet,new Set(),[type]).length?100:0;
}

export type EventOrigin={actorSheet?:Partial<CharacterData>;actorValues?:Record<string,number>;askReaction?:(message:string)=>boolean;appliedBy?:CharacterStatus['appliedBy'];rear?:boolean;cloak?:boolean;whipHeal?:number;periodic?:boolean;checkImmunity?:(sheet:CharacterData,status:string,tags:string[])=>string|undefined;commandFatal?:boolean;cleanseIds?:string[];scorchMultiplier?:1|3;shieldDecision?:'keep'|'spend';row?:string;stamp?:number;battle?:string;age?:number;willing?:boolean;extreme?:boolean;actorMod?:number;actorLevel?:number;projectileName?:string;ally?:boolean;actorTags?:string[];actorStatuses?:CharacterStatus[];target?:string};
export function periodicDamage(statuses:CharacterStatus[]=[]):Operation[] {
  return statuses.flatMap(s=>s.active!==false&&Number.isSafeInteger(s.turnDamage)&&s.turnDamage!>0
    ? [{kind:'damage' as const,type:s.damageType,amount:s.turnDamage,spell:s.spellLevel!==undefined,level:s.spellLevel}]:[]);
}
export function applyEffects(original:CharacterData,ops:Operation[],die=()=>Math.floor(Math.random()*20)+1,origin:EventOrigin={}) {
  let sheet=original;
  let lostArmor=0,lostHp=0;
  let converted=false;
  let saves=0;
  let qualifyingHit=false,hit=false,damageDealt=0,spellDamageLevel=-1;
  const spellHits:number[]=[];
  const notices:string[]=[];
  const check=(key:string,modifier:number,roll:()=>number,mode='normal')=>{
    const result=d20Check(sheet,key,modifier,roll,mode);
    sheet=consumeArmed(sheet);
    return result;
  };
  const messages:string[]=[];
  const statuses:string[]=[];
  const prevented:string[]=[];
  const prevent=(name:string,tags:string[])=>{
    const reason=origin.checkImmunity?.(sheet,name,tags);
    if(!reason)return false;
    prevented.push(reason);
    messages.push(reason);
    return true;
  };
  let stolen=0,healing=0,biteBacklash=0;
  const removed:CharacterStatus[]=[];
  const dispelled:CharacterStatus[]=[];
  const statusNotes:string[]=[];
  let restored=0;
  let landed=true;
  let vision=false,usedMixture:string|undefined;
  const legacyMixture=origin.actorStatuses?.find(s=>s.active!==false&&s.mixtureReady&&s.mixtureParts?.length===3);
  let trapped=false;
  const capture=()=>{if(trapped)return;trapped=true;const name=origin.projectileName?.slice(0,90)||'Projectile';
    const id=crypto.randomUUID();
    sheet={...sheet,statuses:[...sheet.statuses||[],classifyStatus({id,name:'Sabitlendi · '+name,tags:['Trapped Projectile'],description:'Envantere al veya düşür.',active:true,effects:[],duration:'1',durationType:'battle',
      actions:[{id:crypto.randomUUID(),name:'Projectile',manualOutcome:true,description:'Envantere al veya düşür.',maxUsage:'1',usageRemaining:'1',cost:'',options:[{label:'Envantere al',creates:name},{label:'Düşür',resultText:'Düşürüldü'}],automation:{conditions:[],costs:[],gains:[],statuses:[]}}]},policies)]};
    statuses.push(id);
  };
  const redirects:Operation[]=[];
  const protector=original.statuses?.find(s=>tagged(s,'Protection')&&s.sourceRow&&s.battleId===origin.battle);
  const remove=(status:CharacterStatus)=>{
    if(original.statuses?.some(s=>s.id===status.id))removed.push(status);
    sheet={...sheet,statuses:sheet.statuses?.filter(s=>s.id!==status.id)};
  };
  const shield=sheet.statuses?.find(s=>tagged(s,'Spell Shield'));
  if(shield&&!origin.periodic&&ops.some(op=>op.spell)){
    if(!origin.shieldDecision)throw Error('Spell Shield kararını seç.');
    if(origin.shieldDecision==='spend'){remove(shield);ops=[];messages.push('Spell Shield harcandı, büyü engellendi.')}
    else messages.push('Spell Shield korundu');
  }
  if(!origin.periodic&&origin.row&&origin.target&&origin.row!==origin.target&&has(sheet.statuses,'Untouchable')){
    ops=[];messages.push('Untouchable Ego · Dış etki engellendi');
  }
  if(has(sheet.statuses,'Phase Run')&&ops.some(o=>o.attack!==undefined)){
    ops=ops.filter(o=>o.attack===undefined&&!o.onHit);
    notices.push('Mâverâ-yı Mekân · Koşarken saldırı isabet etmez');messages.push(notices.at(-1)!);
  }
  const rear=origin.rear&&ops.some(o=>o.attack!==undefined)?gearPower(sheet,'rearArmor'):undefined;
  const protectedBack=rear&&Number(rear.usageRemaining)>0;
  const control=sheet.statuses?.find(s=>tagged(s,'Aerofall Guard'));
  const boosted=control&&ops.some(o=>o.attack!==undefined);
  if(boosted){remove(control);notices.push('Yüksek Kontrol · AC +4');}
  const bad=sheet.tags?.includes('Kanıbozuk');
  const marked=sheet.statuses?.some(s=>tagged(s,'Project Analysis')&&(s.sourceRow===origin.row||origin.ally));
  const field=has(sheet.statuses,'Anti Projectile');
  const risk=origin.actorStatuses?.find(s=>tagged(s,'Risk Analysis')&&s.sourceRow===origin.target&&s.battleId===origin.battle);
  let riskWon=false;
  const clear=(list:string[])=>{
    for(const s of sheet.statuses||[])if(s.active!==false&&tagsOf(s).some(t=>list.includes(t)))remove(s);
  };
  const cleanse=(dispel=false)=>{
    const ids=origin.cleanseIds??(sheet.statuses||[]).filter(cleanseDefaultReason).map(s=>s.id);
    for(const s of sheet.statuses||[])if(ids.includes(s.id)){
      if(dispel?(s.removal?.dispel===false||(s.removal?.minDispel??0)>3):s.removal?.cleanse===false){
        statusNotes.push('Korumalı statü kaldırılamadı');continue;
      }
      dispelled.push(s);remove(s);messages.push(s.name+' kaldırıldı');
      statusNotes.push((s.hidden?'Statü':s.name)+' kaldırıldı');
    }
  };
  const set=(field:'hp'|'armor',value:number)=>{
    const old=combatSnapshot(sheet).vitals[field].current;
    if (old===value) return;
    if(field==='armor'&&sheet.statuses?.some(s=>s.active!==false&&s.armorSuppressedUntilTurn)) throw Error('Zırh geçici olarak devre dışı.');
    sheet=editVital(sheet,{field,input:String(value-old>=0?'+':'')+(value-old)},'');
  };
  const policies=systemFor(original)?.statusRules;
  // Reuse the sheet merge policy before running one-off placement effects.
  const place=(s:CharacterStatus)=>{
    const policy=policyFor(s,policies).p;
    const {entry,replace,reason}=statusMerge(sheet.statuses||[],s,policy);
    const name=s.hidden?'Statü':s.name;
    if(reason){messages.push(reason);statusNotes.push(name+' · '+reason);return false}
    if(entry!==s){
      sheet={...sheet,statuses:sheet.statuses?.map(old=>old===replace[0]?entry:old)};
      statusNotes.push(name+' · Süre uzadı ('+entry.duration+')');
      messages.push(statusNotes.at(-1)!);
      return false;
    }
    for(const old of replace)remove(old);
    if(policy.removal)s.removal=policy.removal;
    if(origin.appliedBy)s.appliedBy=origin.appliedBy;
    statusNotes.push(name+(replace.length?' yenilendi':' uygulandı'));
    return true;
  };
  const queue=[...ops];
  for (const raw of queue) {
    const op={...raw};
    if(op.kind==='status'&&op.status)op.status=targetParams(op.status,policies);
    if(op.onHit&&!landed)continue;
    if(has(sheet.statuses,'Mastercrafted Featherfall')&&isFallImpact(op)){
      messages.push('Featherfall · Düşme veya yere çarpma etkisi önlendi');
      continue;
    }
    if(op.kind==='damage'&&/^(fall|falling|düşme)$/i.test(op.type||'')){
      const kiss=gearPower(sheet,'emergencyKiss');
      if(kiss&&Number(kiss.usageRemaining)>0){
        sheet=spendUse(sheet,kiss.id);messages.push('Emergency Kiss · Düşüş durduruldu');continue;
      }
    }
    if(op.mechanic==='dispel'){cleanse(true);continue;}
    if(op.status){
      const tags=tagsOf(op.status);
      const core=hasCore(sheet);
      if(core&&(tags.includes('Flash')||tags.includes('Disruptor'))){notices.push('PNEUMA Core · Etkilenmedi'+(tags.includes('Flash')?' · Patlama anında görünmezleri görür.':''));continue}
      if(tags.includes('Flash')&&sheet.tags?.includes('Işığa hassas'))queue.push({kind:'damage',type:'Light',amount:linkedDamage(origin.actorSheet??sheet,buildCharacterFormulaContext(sheet),'flash','dex',2,origin.projectileName)});
    }
    if(op.mechanic==='scorch'&&op.kind==='damage'){
      const multiplier=origin.scorchMultiplier??1;
      op.amount=(op.amount??0)*multiplier;
      if(op.soundBonus!==undefined)op.soundBonus*=multiplier;
      messages.push('Purifying Scorch ×'+multiplier);
    }
    if(op.mechanic==='command'){
      const targetMode=commandTargetMode(sheet.tags,origin.commandFatal);
      if(targetMode==='ineligible'){messages.push('Uygun hedef değil');continue}
      if(targetMode==='automatic')delete op.save;
    }
    if(op.mechanic==='detect'&&(!bad||sheet.tags?.includes('Kadim')&&sheet.tags.some(t=>['Vampir','Kurtadam','Cadı'].includes(t)))){messages.push('İz yok');continue}
    if(op.mechanic==='age'||op.mechanic==='ageOutside'){
      if(!Number.isSafeInteger(origin.age)||origin.age!<0)throw Error('Geçerli yaş gir.');
      const con=buildCharacterFormulaContext(sheet).con_mod||0;
      const int=origin.actorMod??0;
      const outside=op.mechanic==='ageOutside', willing=outside&&origin.willing;
      const actor=(op.amount||0)+(!outside&&int>con?2:0);
      const opponent=willing?9:check('con',con+(!outside&&con>int?2:0),die);
      messages.push('INT '+actor+(willing?' / DC ':' / CON ')+opponent);
      if(opponent>actor||sheet.tags?.includes('Yaşlanmaz')||sheet.features?.some(t=>t.active!==false&&t.grantedTraits?.includes('Yaşlanmaz')))continue;

      op.status={ruleId:op.status?.ruleId??policyFor({name:'Age Manipulation'}).id,name:'Age Manipulation · '+origin.age,description:'Yeni yaş '+origin.age+(origin.extreme?' · Çocuk veya yaşlı':''),tags:['Magic','Transformation',...(origin.extreme?['Debuff']:[])],
        modifiers:origin.extreme?Object.fromEntries(stats.filter(k=>k!=='wis').map(k=>[k+'_mod',-3])):{}};
    }
    if(op.projectile&&field&&(!op.spell||(op.level||0)<3)){landed=false;capture();messages.push('Projectile durduruldu');continue}
    if(op.projectile&&op.attack!==undefined&&has(origin.actorStatuses,'Blurred Vision'))op.attack--;
    if(op.projectile&&op.attack!==undefined&&has(origin.actorStatuses,'Kinetic'))op.attack+=3;
    if(op.attack!==undefined&&op.weapon&&op.dexAttack){
      if(has(origin.actorStatuses,'Obscura'))op.attack-=5;
      else if(has(origin.actorStatuses,'Smoke'))op.attack-=4;
    }
    if(op.weapon&&has(origin.actorStatuses,'Rebalance')){
      if(op.attack!==undefined)op.attack-=3;
      if(op.amount!==undefined)op.amount=Math.floor(op.amount/2);
    }
    if(op.status&&origin.actorTags?.includes('Kanıbozuk')&&op.spell&&!sheet.tags?.includes('Poxmaster yemini bozuk')&&sheet.spells?.some(s=>!s.locked&&(spellMechanic(s).startsWith('poxmaster')||(!s.mechanicId&&s.name.includes('Poxmaster'))))&&
      tagsOf(op.status).some(t=>['Acid','Poison','Disease','Mad','Scared'].includes(t))){
      op.kind='healPercent';op.amount=20;delete op.status;delete op.save;messages.push('Poxmaster’s Will');
    }
    const {hp,armor,ac:baseAC,armorType}=combatSnapshot(sheet).vitals;
    const mirror=op.attack!==undefined&&hp.max>0&&hp.current*10<=hp.max&&hp.current>0&&
      (gearPower(sheet,'vordigor')||has(sheet.statuses,'Blade Clone'))?(op.projectile?2:1):0;
    if(mirror)messages.push('Mirror Image · AC +'+mirror);
    const ac=baseAC+(boosted?4:0)+mirror;
    if(op.mechanic==='mirrorcraft'){
      const total=check('con',buildCharacterFormulaContext(sheet).con_mod||0,die);
      messages.push('CON '+total+' / 10 · '+(total>=10?'Başarılı':'DM · 1 level kaybını elle uygula'));continue;
    }
    if(op.mechanic==='carryBurden'){
      const last=lastHit(sheet);
      if(!last||hp.current>0)throw Error('Son hasarı kayıtlı, 0 HP veya altındaki hedefi seç.');
      sheet={...sheet,bars:writeHit(sheet.bars||[])};set('hp',1);messages.push('HP 1');continue;
    }
    if(op.mechanic==='equipmentFailure'&&(op.type==='Health loss'||op.type==='Direct HP loss')){
      // Preserve the old percentage for results already posted to battle chat.
      const loss=op.type==='Health loss'?Math.floor(hp.max/10):Math.max(0,op.amount??0);
      set('hp',hp.current-loss);lostHp+=loss;messages.push('HP −'+loss);continue;
    }
    const whip=origin.whipHeal!==undefined&&op.attack!==undefined&&op.kind==='damage';
    if(whip){
      if(converted)continue;
      op.kind='heal';op.amount=origin.whipHeal;delete op.type;delete op.soundBonus;delete op.leech;
    }
    if((op.kind==='heal'||op.kind==='healPercent')&&has(sheet.statuses,'Decay')){
      if(op.mechanic==='cleanse')cleanse();
      op.amount=op.kind==='healPercent'?Math.floor(hp.max*(op.amount??0)/100):op.amount;
      op.kind='damage';messages.push('Decay · İyileşme hasara dönüştü');
    }
    if(op.attack!==undefined&&origin.actorTags?.includes('Kanıbozuk')&&has(origin.actorStatuses,'Restraint'))throw Error('Chains of Restrainment · Kanıbozuk saldırı yapamaz.');
    if(['damage','currentHpDamage','bleed'].includes(op.kind)&&(has(sheet.statuses,'Mist')||has(origin.actorStatuses,'Mist'))){
      if(op.attack!==undefined)landed=false;
      notices.push('Beyaz sis · Hasar engellendi');messages.push(notices.at(-1)!);continue;
    }
    let factor=1;
    if (op.attack!==undefined) {
      if(risk&&!op.forcedCritical){
        const avoid=check('int',buildCharacterFormulaContext(sheet).int_mod||0,die,'adv');
        messages.push('Risk Analysis INT '+avoid);
        riskWon ||= avoid>15;
        if(avoid>op.attack){landed=false;continue}
      }
      landed=!!op.forcedCritical||op.natural!==1 && (op.natural===20 || op.attack>ac);
      if(landed&&op.attack>=18&&op.attack>ac)qualifyingHit=true;
      if(!op.forcedCritical&&op.mechanic==='grapple'&&op.attack<=ac)landed=false;
      if(landed)hit=true;
      if(landed&&op.pushAbove!==undefined&&op.attack>op.pushAbove)notices.push('Shatter · Hedef ileri itilir.');
      factor=op.forcedCritical||op.natural===20?2:landed?1:op.natural!==1 && (armorType===2||armorType===3)?0.5:0;
      if(marked&&landed)factor=2;
      if(whip){
        factor=landed?1:0;
        if(landed){converted=true;notices.push('BDSM · '+origin.whipHeal+' iyileşme');}
      }
      messages.push(factor===2?'Kritik':factor===0?'Iska':factor===0.5?'Blok':'İsabet');
    }
    if(op.projectile&&op.level===3&&field)factor*=0.5;
    if (!factor || (op.kind==='status'&&op.attack!==undefined&&!landed)) continue;
    if (op.save) {
      saves++;
      const {stat,dc,half}=op.save;
      const mode=op.mechanic==='command'&&!bad?'adv':'normal';
      const values=buildCharacterFormulaContext(sheet);
      let exchange=false;
      const choice=prepareCheck(sheet,values,stat,0,mode,message=>exchange=origin.askReaction?.(message)??false);
      let total=Math.floor(d20Check(sheet,choice.key,choice.attribute,die,mode));
      sheet=choice.sheet;
      if(total<=dc)sheet=runTalents(sheet,'failed-save',{ask:origin.askReaction,announce:n=>messages.push(n.title+' · '+n.text),reroll:()=>{total=Math.floor(d20Check(sheet,choice.key,choice.attribute,die,mode))}});
      if(exchange)messages.push('Stat Exchange');
      messages.push(choice.key.toUpperCase()+' '+total+(total>dc?' kurtardı':' başarısız'));
      if (total>dc) factor*=half?0.5:0;
    }
    if (!factor) continue;
    const amount=Math.floor((op.amount??0)*factor);
    if(op.kind==='drainMovement'||op.kind==='gainMovement'){
      const current=combatSnapshot(sheet).ap.movement.current;
      const delta=op.kind==='drainMovement'?-Math.min(1,Math.max(0,current)):amount;
      if(delta<0)stolen-=delta;
      if(delta)sheet=setBattleAp(sheet,'movement',current+delta);
      messages.push('MAP '+delta);
    } else if(op.kind==='bleed'){
      const tags=effectiveTags(['Bleed','Debuff'],policies?.bleed);
      if(prevent('Kanama',tags))continue;
      const id=crypto.randomUUID();
      const hit=bleedParams(op.rounds,amount,policies?.bleed);
      const bleed:CharacterStatus={id,ruleId:'bleed',name:'Kanama',tags,...(policies?.bleed?.spellLevel!=null?{spellLevel:policies.bleed.spellLevel}:{}),durationType:'round',duration:String(hit.rounds),
        durationEndBehavior:'delete',turnDamage:hit.amount,active:true,description:hit.amount+' hasar.',effects:[]};
      if(!place(bleed))continue;
      sheet={...sheet,statuses:[...sheet.statuses||[],bleed]};
      statuses.push(id);messages.push('Kanama '+hit.amount+' × '+hit.rounds+' tur');
    } else if (op.kind==='damage'||op.kind==='currentHpDamage') {
      const sound=op.soundBonus||0;
      let base=Math.max(0,op.kind==='currentHpDamage'?Math.floor(hp.current*amount/100):Math.floor(((op.amount??0)-sound)*factor));
      let extra=Math.floor(sound*factor);
      if(op.attack!==undefined&&landed&&legacyMixture&&!usedMixture){
        usedMixture=legacyMixture.id;
        const owner=origin.actorSheet??sheet;
        const stats=origin.actorValues??{level:origin.actorLevel??1,int_mod:origin.actorMod??0};
        const infection=owner.spells?.find(s=>s.actions?.some(a=>a.damageEffects?.infection));
        queue.push(...infectionEvent(legacyMixture.mixtureParts!,stats.level,{
          instant:sourceDamage(owner,stats,{stat:'int',base:'@recommended / 2'},2,infection),
          tick:sourceDamage(owner,stats,{stat:'int',base:'@recommended / 4'},2,infection)
        })[0].effects);
      }
      if(protector&&!op.redirect&&(base+extra)>1){
        const half=Math.floor((base+extra)/2),sonic=Math.floor(extra/2);
        redirects.push({kind:'damage',redirect:true,amount:half,type:op.type,soundBonus:sonic||undefined,protectorStamp:protector.sourceStamp});
        base-=half-sonic;extra-=sonic;messages.push('Divert '+half);
      }
      if(protectedBack){base=Math.floor(base*0.8);extra=Math.floor(extra*0.8);}
      const value=(op.mechanic==='boilingBlood'||op.mechanic==='spearExtra'||op.mechanic==='hookBleed'||op.mechanic==='transferredLoss')?base:afterResistance(base,damageResistance(sheet,op.type))+(extra?afterResistance(extra,damageResistance(sheet,'Sound')):0);
      if(op.mechanic==='scorch'){
        messages.push('DM: Zehir/hastalık etkilerinden ve bunları verme yeteneğinden arındır.');
        clear(['Poison','Disease']);
        if(sheet.tags?.some(t=>t==='Zehir taşıyıcı'||t==='Hastalık taşıyıcı'))queue.push({kind:'status',status:{name:'Arındırıldı',description:'Pasif zehir ve hastalık yayma baskılandı.',tags:['Cleansed']}});
      }
      const immunity=sheet.statuses?.find(s=>tagged(s,'Absorb Damage'));
      if(immunity&&value>0&&raw.kind!=='heal'&&raw.kind!=='healPercent'){
        remove(immunity);
        queue.push({kind:'heal',amount:value});messages.push('Narcissistic Immortality · '+value+' hasar engellendi');continue;
      }
      const corrosion=has(sheet.statuses,'Armor Corrosion')&&!sheet.tags?.includes('Cüce metali');
      const block=Math.min(Math.max(0,armor.current),value*(corrosion?2:1));
      const guard=mistGuard(sheet,hp.current,value-Math.ceil(block/(corrosion?2:1)));
      if(guard){
        sheet=guard;
        notices.push(mistText);messages.push(mistText);continue;
      }
      set('armor',armor.current-block);
      set('hp',hp.current-(value-Math.ceil(block/(corrosion?2:1))));
      if(value>0&&has(sheet.statuses,'Disruptor')&&!has(sheet.statuses,'Disarmed')){
        const total=check('str',buildCharacterFormulaContext(sheet).str_mod||0,die);
        messages.push('Disruptor STR '+total);
        if(total<=16)queue.push({kind:'status',status:{name:'Silah düştü',tags:['Disarmed','Debuff'],description:'Koşullu etkilerden 1 AP ile geri al.'}});
      }
      const hpDamage=value-Math.ceil(block/(corrosion?2:1));
      const actual=block+Math.min(Math.max(0,hp.current),Math.max(0,hpDamage));
      if(actual>0)sheet=revealMist(sheet);
      lostArmor+=block;lostHp+=hpDamage;
      damageDealt+=actual;
      if(actual>0&&op.spell){spellDamageLevel=Math.max(spellDamageLevel,op.level||0);spellHits.push(op.level||0);}
      if(op.leech){
        const amount=Math.max(0,block+hpDamage);
        if(op.mechanic==='bite'&&has(sheet.statuses,'Boiling Blood')){
          biteBacklash+=amount;
          if(amount)notices.push('Kan kaynatıcı · Isıran iyileşmek yerine '+amount+' hasar alır');
        }else healing+=amount;
      }
      messages.push(corrosion&&block?'Zırh −'+block+' · HP −'+hpDamage:value+' hasar');
    } else if (op.kind==='heal'||op.kind==='healPercent') {
      if(op.mechanic==='cleanse')cleanse();
      const currentHp=op.mechanic==='cleanse'?combatSnapshot(sheet).vitals.hp:hp;
      const heal=op.kind==='healPercent'?Math.floor(currentHp.max*amount/100):amount;
      const gain=Math.max(0,Math.min(heal,currentHp.max-currentHp.current));
      restored+=gain;
      set('hp',currentHp.current+gain);
      if(op.spell&&amount>0&&fatigue(sheet)&&sheet.bars){
        const before=fatigue(sheet);
        sheet={...sheet,bars:recover(sheet.bars,Math.max(1,op.level||1))};
        if(before!==fatigue(sheet))messages.push('Exhaustion kalktı');
      }
      messages.push('+'+gain+' HP');
    } else if(op.kind==='armorPercent'){
      const gain=Math.max(0,Math.min(armor.max-armor.current,Math.floor(armor.max*amount/100)));
      set('armor',armor.current+gain);messages.push('+'+gain+' Armor');
    } else if (op.kind==='restoreArmor') {
      set('armor',Math.max(armor.current,armor.max));messages.push('Zırh yenilendi');
    } else if (op.kind==='armor'||op.kind==='setArmor') {
      set('armor',op.kind==='setArmor'?amount:op.mechanic==='wrathArmor'?armor.current+amount:Math.min(armor.max,armor.current+amount));
      messages.push('Armor');
    } else if (op.status) {
      const data=op.status;
      if(op.mechanic==='bladeClone'){
        const clone=bladeClone(op.amount??0);
        sheet={...sheet,statuses:[...sheet.statuses||[],classifyStatus(clone,policies)]};
        statuses.push(clone.id);messages.push(clone.name);continue;
      }
      if(data.tags?.includes('Infection Vision Link')){vision=true;messages.push('İki tur duvar arkası görüş');continue;}
      if(data.tags?.includes('Armor Corrosion')&&sheet.tags?.includes('Cüce metali')){messages.push('Cüce metali · Zırh erimesinden etkilenmedi');continue;}
      const prior=data.upgrade?sheet.statuses?.find(s=>s.active!==false&&s.name===data.name):undefined;
      const statusName=prior?data.upgrade!:data.name;
      const placement=prior?{name:statusName}:data;
      const policy=policyFor(placement,policies).p;
      let tags=[...new Set([...(data.tags??infer(statusName)),...(op.spell?['Magic']:[])])];
      if(prior)for(const tag of infer(statusName))if(!tags.includes(tag))tags.push(tag);
      if(op.mechanic==='transform')tags.push('Polymorph');
      if(has(sheet.statuses,'Shape Lock')&&(tags.includes('Transformation')||tags.includes('Polymorph'))){
        notices.push('Şekil değiştirme engellendi');continue;
      }
      tags=effectiveTags(tags,policy);
      if(prevent(statusName,tags))continue;
      if(prior){
        if(original.statuses?.some(s=>s.id===prior.id))removed.push(prior);
        sheet={...sheet,statuses:sheet.statuses?.filter(s=>s.id!==prior.id)};
      }
      const id=crypto.randomUUID();
      const next:CharacterStatus={id,ruleId:policyFor(placement).id,folderId:null,...(data.forceHeavy?{forceHeavy:true}:{}),...(data.armorSuppressedUntilTurn?{armorSuppressedUntilTurn:true}:{}),name:statusName,description:data.description||'',active:true,
        duration:String(data.rounds||1),durationType:data.rounds?'round':'battle',durationEndBehavior:'delete',
        ...(data.speech?{nextAttackSpeech:true}:{}),
        ...(data.capture==='store'&&op.amount?{storedDamage:op.amount,name:'Depolanan hasar +'+op.amount}:{}),
        ...(data.capture==='throw'?{durationType:'custom' as const,actions:[{
          id:crypto.randomUUID(),name:'Fırlat',cost:'2 AP',usageRemaining:'1',maxUsage:'1',description:'Yakalanan büyünün etkisini uygula.',
          automation:{conditions:[],costs:[{kind:'bar' as const,name:'Combat AP',targetId:'bar_cap',amount:2}],gains:[],statuses:[]}
        }]}:{}),
        rollModifier:data.rollModifier||0,effects:Object.entries(data.modifiers||{}).map(([targetId,v])=>({
          id:crypto.randomUUID(),active:true,effectType:'attribute',targetId,value:String(v)}))};
      if(data.grantsImmunity){
        next.effects.push({id:crypto.randomUUID(),active:true,effectType:'attribute',targetId:data.grantsImmunity,value:'immune'});
      }
      if(data.turnDamage!==undefined)next.turnDamage=data.turnDamage;
      if(!place(next))continue;
      if(tags.includes('Shape Lock')){
        clear(['Shape Lock','Transformation','Polymorph']);
        notices.push('Şekil değiştirme kilitlendi');
      }
      if(op.mechanic==='age'||op.mechanic==='ageOutside'){
        for(const old of sheet.statuses||[])if(old.name.startsWith('Age Manipulation · '))remove(old);
      }
      sheet={...sheet,statuses:[...(sheet.statuses||[]),next]};
      next.tags=tags;
      potionRules(next);
      if(data.upkeep)next.sustained=true;
      if(op.mechanic==='resolveWeakness')next.attackPenalty=Math.max(0,op.amount??2);
      if(tagged(next,'Blind Rage'))next.pending='Öldürme gerçekleştiyse öfkeyi bitir';
      if(tagged(next,'Perfection')){
        next.durationType='long-rest';
        next.pool=Math.max(0,op.amount||0);
        next.pending='Sıradaki zar için puan ayır · Kalan '+next.pool;
      }
      if(op.mechanic==='collar')next.durationType='custom';
      if(op.mechanic==='idealSelf')next.durationType='long-rest';
      if(op.mechanic==='muscleWeakness'||op.mechanic==='slowMind'){
        const kind=op.mechanic==='slowMind'?'combat':'movement';
        const meter=combatSnapshot(sheet).ap[kind];
        if(meter.current>meter.max)sheet=setBattleAp(sheet,kind,meter.max);
      }
      if(tagged(next,'Obscura')&&hasCore(sheet)&&origin.cloak){
        const id=crypto.randomUUID();
        sheet={...sheet,statuses:[...sheet.statuses||[],classifyStatus({id,folderId:null,name:'Obscura · Görünmezlik',active:true,
          description:'Hasar alınca veya verince sona erer.',tags:['Invisible','Obscura Cloak'],effects:[],duration:'1',durationType:'battle',durationEndBehavior:'delete'},policies)]};
        statuses.push(id);notices.push('PNEUMA Core · Görünmez');
      }
      if(tagged(next,'Retry'))next.pending='Başarısız sosyal denemeyi tekrarlarken avantajı hazırla';
      if(data.turnDamage!==undefined){if(data.damageType)next.damageType=data.damageType;else if(data.tags?.includes('Poison'))next.damageType='Poison';}
      if(tagged(next,'Hook Needle')){
        next.movementDamage=Math.floor(damageDealt/2);
        next.description=next.duration+' tur · Maksimum MAP yarıya iner. Harcanan MAP başına '+next.movementDamage+' kanama.';
        notices.push(next.description);
      }
      if(tagged(next,'Reduced Movement')||tagged(next,'Hook Needle')){
        const map=combatSnapshot(sheet).ap.movement;
        if(map.current>map.max)sheet=setBattleAp(sheet,'movement',map.max);
      }
      if(op.mechanic==='shield'||tagged(next,'Spell Shield')){
        next.durationType='long-rest';next.duration='1';
        next.description='Üzerinde büyü kullanıldığında kalkanı harcayarak engelleyebilirsin. Long Rest’e kadar sürer.';
      }
      if(policy.spellLevel!==undefined){if(policy.spellLevel!==null)next.spellLevel=policy.spellLevel;}
      else if(op.spell)next.spellLevel=op.level;
      next.folderId=null;
      if(origin.row){next.sourceRow=origin.row;next.sourceStamp=origin.stamp;next.battleId=origin.battle}
      if(data.upgrade)next.mental=prior?(next.name==='FRIEND'?'adv':next.name==='HOPELESS'?'disadv':undefined):
          next.name.startsWith('Happy')?'plus':next.name.startsWith('Sad')?'minus':undefined;

      if(tagged(next,'Anti Magic'))for(const old of sheet.statuses||[])if(old!==next&&tagged(old,'Anti Magic'))remove(old);
      if(op.mechanic==='protect'||op.mechanic==='transform'){
        const tag=op.mechanic==='protect'?'Protection':'Transformation';
        for(const old of sheet.statuses||[])if(old.id!==id&&tagged(old,tag)&&old.name===next.name)remove(old);
        next.tags.push(tag);
      }
      statuses.push(id);messages.push(next.name);
    }
  }
  const bars=(sheet.bars||[]).flatMap(b=>{
    const before=original.bars?.find(x=>x.id===b.id)?.currentValue??null;
    if (before===b.currentValue) return [];
    const base=before===null?0:Number(before);
    return [{id:b.id,before,after:b.currentValue,delta:Number(b.currentValue)-base}];
  });
  sheet=rememberHit(sheet,lostArmor,lostHp,!!origin.battle);
  if(protectedBack&&damageDealt>0){
    sheet=spendUse(sheet,rear.id);
    notices.push('Sırt zırhı · −%20 · Kalan '+(Number(rear.usageRemaining)-1)+'/2');
  }
  return {sheet,saves,dispelled,restored,statusNotes,hit,damageDealt,spellHits,spellDamageLevel,qualifyingHit,notices,bars,statuses,prevented,removed,healing,biteBacklash,stolen,redirects,protector,riskWon,vision,usedMixture,summary:messages.join(' · ')};
}

export function reverseEffects(sheet:CharacterData, receipt:Receipt):CharacterData {
  if(receipt.goldChange){
    if(sheet.economy?.gold!==receipt.goldChange.after)throw Error('Gold değişti.');
    sheet={...sheet,economy:{...sheet.economy,gold:receipt.goldChange.before}};
  }
  for(const ch of receipt.talentChanges||[]){
    const f=sheet.features?.find(t=>t.id===ch.id);
    if(!f||!sameField(f.progress??null,ch.after))throw Error('Talent kullanımı değişti.');
    sheet={...sheet,features:sheet.features!.map(v=>v===f?{...f,progress:ch.before??undefined}:v)};
  }
  for(const change of receipt.stock||[]){
    const item=sheet.inventory?.find(i=>i.id===change.id);
    if(!item||item.quantity!==change.after)throw Error('Mühimmat miktarı sonradan değişti.');
    sheet={...sheet,inventory:sheet.inventory!.map(i=>i===item?{...i,quantity:change.before}:i)};
  }
  for(const d of receipt.doses||[]){
    const item=sheet.inventory?.find(i=>i.id===d.id);
    if(!item?.magazine||(item.magazine.loaded[d.dose]||0)!==d.after)throw Error('Doz sayısı sonradan değişti.');
    const magazine={...item.magazine,loaded:{...item.magazine.loaded,[d.dose]:d.before}};
    sheet={...sheet,inventory:sheet.inventory!.map(i=>i===item?{...i,magazine}:i)};
  }
  for(const {before,after} of receipt.changed||[]){
    const current=sheet.statuses?.find(s=>s.id===after.id);
    if(!current||!sameField(current,after))throw Error('Statü sonradan değişti · '+after.name);
    sheet={...sheet,statuses:sheet.statuses!.map(s=>s===current?before:s)};
  }
  for(const use of receipt.spellUses||[]){
    const spell=sheet.spells?.find(s=>s.id===use.id);
    if(!spell||spell.usageRemaining!==use.after)throw Error('Büyü hakkı sonradan değişti.');
    sheet={...sheet,spells:sheet.spells!.map(s=>s===spell?{...s,usageRemaining:use.before}:s)};
  }
  for(const use of receipt.uses||[]){
    const action=sheet.inventory?.flatMap(i=>i.actions||[]).find(a=>a.id===use.id);
    if(!action||action.usageRemaining!==use.after)throw Error('Eşya hakkı sonradan değişti.');
    sheet={...sheet,inventory:sheet.inventory!.map(i=>i.actions?.includes(action)?{...i,actions:i.actions.map(a=>a===action?{...a,usageRemaining:use.before}:a)}:i)};
  }
  if(receipt.damageRecord&&lastHit(sheet)?.id===receipt.damageRecord.after?.id){
    sheet={...sheet,bars:writeHit(sheet.bars||[],receipt.damageRecord.before)};
  }else if(receipt.damageRecord?.after&&!lastHit(sheet))throw Error('Son hasar zaten geri alındı.');
  const bars=[...(sheet.bars||[])];
  for (const change of receipt.bars) {
    const i=bars.findIndex(b=>b.id===change.id);
    if (i<0) throw Error('Kaynak silinmiş. Geri alma durduruldu.');
    const bar=bars[i];
    if (bar.currentValue===change.after) {
      if (change.before===null) bars.splice(i,1);
      else bars[i]={...bar,currentValue:change.before};
    } else {
      const next=Number(bar.currentValue)-change.delta;
      if (!Number.isFinite(next)) throw Error('Kaynak formülü değişmiş. Geri alma durduruldu.');
      bars[i]={...bar,currentValue:String(next)};
    }
  }
  return {...sheet,bars,statuses:[...(sheet.statuses||[]).filter(s=>!receipt.statuses.includes(s.id)),...receipt.removed||[]]};
}

export function macroMessage(group:{expression?:string;extra?:number;macroName:string;total:number;steps:DieStep[]}[],again:boolean):BattleMessage {
  const title=(again?'Reroll · ':'')+group[0].macroName.replace(/: /g,' · ');
  const rolls=group.map(r=>({expression:r.expression,extra:r.extra,name:r.macroName.split(': ').at(-1)||'',value:Math.floor(r.total),
    ...d20Fields(r.steps)}));
  if (rolls.some(r=>/^(damage|hasar|healing)\b/i.test(r.name))) {
    const entry:CharacterStatus={id:'macro',name:title,description:'',effects:[],duration:'-'};
    const action={id:'macro',name:'Cast',description:'',cost:'',usageRemaining:''};
    const result=castMessage(entry,action,rolls,1,'');
    if(rolls.some(r=>r.expression))result.replay={rolls,cast:{entry,action,count:1,resonant:false}};
    return result;
  }
  return {title,...(rolls.some(r=>r.expression)?{replay:{rolls}}:{}),text:rolls.map(r=>(group.length>1?r.name+' ':'')+r.value).join(' · ')};
}

export function targetsOthers(action:CharacterAction,id?:string) {
  return !!id && !!action.battleSettings?.enabled && action.battleSettings.target!=='self'
    && action.battleSettings.landed.some(op=>op.recipient==='target'&&op.kind==='effect'&&op.effectId===id);
}

export function makeReceipt(row:string,createdAt:number,before:CharacterData,after:CharacterData):Receipt{
 const bars=(after.bars||[]).flatMap(b=>{
  const old=before.bars?.find(x=>x.id===b.id)?.currentValue??null;
  return old===b.currentValue?[]:[{id:b.id,before:old,after:b.currentValue,delta:Number(b.currentValue)-Number(old)}];
 });
 const spellUses=(before.spells||[]).flatMap(s=>{
   const next=after.spells?.find(x=>x.id===s.id);
   return next&&next.usageRemaining!==s.usageRemaining?[{id:s.id,before:s.usageRemaining,after:next.usageRemaining}]:[];
 });
 const uses=(before.inventory||[]).flatMap(i=>(i.actions||[]).flatMap(a=>{
   const updated=after.inventory?.find(x=>x.id===i.id)?.actions?.find(x=>x.id===a.id);
   return !updated||updated.usageRemaining===a.usageRemaining?[]:[{id:a.id,before:a.usageRemaining||'',after:updated.usageRemaining||''}];
 }));
 const stock=(before.inventory||[]).flatMap(i=>{
   const updated=after.inventory?.find(x=>x.id===i.id);
   return updated&&updated.quantity!==i.quantity?[{id:i.id,before:i.quantity,after:updated.quantity}]:[];
 });
 const doses=(before.inventory||[]).flatMap(item=>{
   const next=after.inventory?.find(i=>i.id===item.id)?.magazine;
   if(!item.magazine||!next)return [];
   return Object.entries(item.magazine.loaded).flatMap(([dose,n])=>n===(next.loaded[dose]||0)?[]:[{id:item.id,dose,before:n,after:next.loaded[dose]||0}]);
 });
 const changed=(before.statuses||[]).flatMap(s=>{
   const next=after.statuses?.find(x=>x.id===s.id);
   return next&&!sameField(s,next)?[{before:s,after:next}]:[];
 });
 const hit=lastHit(before)?.id!==lastHit(after)?.id?{before:lastHit(before),after:lastHit(after)}:undefined;
 const talentChanges=(before.features||[]).flatMap(f=>{
   const n=after.features?.find(t=>t.id===f.id);
   return n&&!sameField(f.progress,n.progress)?[{id:f.id,before:f.progress??null,after:n.progress??null}]:[];
 });
 const goldChange=(before.economy?.gold||0)!==(after.economy?.gold||0)?{before:before.economy?.gold||0,after:after.economy?.gold||0}:undefined;
 return {row,createdAt,bars,...(goldChange?{goldChange}:{}),...(talentChanges.length?{talentChanges}:{}),...(spellUses.length?{spellUses}:{}),...(hit?{damageRecord:hit}:{}),...(stock.length?{stock}:{}),...(doses.length?{doses}:{}),...(changed.length?{changed}:{}),...(uses.length?{uses}:{}),statuses:(after.statuses||[]).filter(s=>!before.statuses?.some(x=>x.id===s.id)).map(s=>s.id),
  removed:before.statuses?.filter(s=>!after.statuses?.some(x=>x.id===s.id))};
}
