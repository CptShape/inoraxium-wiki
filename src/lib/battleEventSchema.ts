import {STATS} from './battleEncounter';
export type Stat = typeof STATS[number];
export type TargetStatus = {ruleId?:string;upkeep?:number;damageType?:string;grantsImmunity?:string;turnDamage?:number;tags?:string[];speech?:boolean; upgrade?:string; capture?:'store'|'throw';forceHeavy?:boolean;armorSuppressedUntilTurn?:boolean; name:string; description?:string; rounds?:number; modifiers?:Record<string,number>; rollModifier?:number};
export type Operation = {
  ruleId?:'bleed';rounds?:number;
  kind:'drainMovement'|'gainMovement'|'bleed'|'damage'|'heal'|'healPercent'|'armorPercent'|'currentHpDamage'|'armor'|'setArmor'|'restoreArmor'|'status';
  reaction?:boolean;pushAbove?:number;
  whipHeal?:number;forcedCritical?:boolean;
  mechanic?:string;
  spell?:boolean; level?:number; weapon?:boolean; projectile?:boolean;dexAttack?:boolean;
  actorMod?:number; actorTags?:string[]; advantageRoll?:number; disadvantageRoll?:number;
  redirect?:boolean; protectorStamp?:number; ignoreAC?:boolean;
  leech?:boolean; amount?:number; type?:string; soundBonus?:number; status?:TargetStatus;
  attackId?:number; attackMode?:'adv'|'disadv'|'cancelled'; attackDice?:number[];
  attack?:number; natural?:number; onHit?:boolean;
  save?:{stat:Stat;dc:number;half?:boolean};
};
export type AttackResult={name:string;before:number;total:number;detail:string};
export type EventGroup = {token?:string;attempt?:{row:string;stamp:number;effects:Operation[]};resumed?:boolean;throwLink?:{id:string;stamp:number};fixed?:{row:string;stamp:number;sourceStamp:number;link?:string};suggestTag?:string;attackResults?:AttackResult[];label:string;alternative?:string;alternativeTargetTag?:string;limit?:number;effects:Operation[];combo?:Operation[]};
export type EventTemplate = Omit<EventGroup,'effects'|'combo'> & {effects:TemplateOp[];combo?:TemplateOp[]};
export type TemplateOp = Operation & {damage?:import('./damage').DamageSpec;amountRoll?:number;attackRoll?:number;dcRoll?:number};
export type BattleMessage = {replay?:import("./battleReplay").Replay;title:string;text:string;groups?:EventGroup[]};
export type ShieldChoice={row:string;shieldId:string;decision:'spend'|'keep'};
export type ScorchChoice = {row:string;multiplier:1|3;automatic?:boolean};
export type CleanseChoice = {row:string;statusIds:string[];knownIds?:string[]};
export type AlternativeChoice = {row:string;automatic:boolean};
export type TargetDecision={row:string;rear?:boolean;cloak?:boolean;longLook?:boolean;advantage?:boolean;beam?:boolean;pull?:boolean;manual?:boolean};
export type Selection = {ideal?:string[];decisions?:TargetDecision[];casterClass?:'sorcerer'|'wizard'|'other';spear?:'activate'|'inject'|'remove'|'leave';sourceMessage?:{id:string;revision:number};dose?:string;statusId?:string;itemId?:string;skip?:boolean;alternativeChoice?:AlternativeChoice;commandFatal?:string[];cleanse?:CleanseChoice[];scorch?:ScorchChoice[];shields?:ShieldChoice[];age?:number;extreme?:boolean;willing?:boolean;stored?:number;targets:string[];combo:boolean};
export type Proposal = {author:string; choices:Selection[]};
export type CastRoll = Pick<Operation,'attackMode'|'attackDice'> & {expression?:string;extra?:number;dc?:number;name:string;value:number;natural?:number;type?:string;healPercent?:boolean;bonus?:boolean};
const number = (v:unknown)=>typeof v==='number' && Number.isSafeInteger(v) && Math.abs(v)<=1e9;
const short = (v:unknown,n=120)=>typeof v==='string' && v.length>0 && v.length<=n;
export function alternativeTargetTag(group:Pick<EventGroup,'alternativeTargetTag'|'alternative'|'limit'|'combo'>){
 if(group.limit!==1||!group.combo?.length)return;
 return group.alternativeTargetTag||(group.alternative==='Kanıbozuk ×2'?'Kanıbozuk':undefined);
}
function validAlternativeTag(group:Pick<EventGroup,'alternativeTargetTag'|'alternative'|'limit'|'combo'>){
 return group.alternativeTargetTag===undefined||short(group.alternativeTargetTag)&&group.limit===1&&Array.isArray(group.combo)&&group.combo.length>0;
}
function validOp(op:Operation) {
  if (!op || (op.leech!==undefined&&typeof op.leech!=='boolean') || !['drainMovement','gainMovement','bleed','damage','heal','healPercent','armorPercent','currentHpDamage','armor','setArmor','restoreArmor','status'].includes(op.kind)) return false;
  if(op.rounds!==undefined&&(op.kind!=='bleed'||!number(op.rounds)||op.rounds<1||op.rounds>1000000))return false;
  if(op.ruleId!==undefined&&(op.kind!=='bleed'||op.ruleId!=='bleed'))return false;
  if(op.status?.ruleId!==undefined&&(typeof op.status.ruleId!=='string'||!/^(bleed|st_[a-z0-9]+|custom_[a-f0-9-]+)$/.test(op.status.ruleId)))return false;
  if(op.whipHeal!==undefined&&(!number(op.whipHeal)||op.whipHeal<0))return false;
  if(op.attackId!==undefined&&(!number(op.attackId)||op.attackId<0||op.attackId>999))return false;
  if(op.attackMode!==undefined&&!['adv','disadv','cancelled'].includes(op.attackMode))return false;
  if(op.attackDice!==undefined&&(!Array.isArray(op.attackDice)||!op.attackDice.length||op.attackDice.length>2||op.attackDice.some(x=>!number(x)||x<1||x>20)))return false;
  if(op.mechanic!==undefined&&!short(op.mechanic,60))return false;
  if([op.forcedCritical,op.spell,op.weapon,op.projectile,op.dexAttack,op.redirect,op.ignoreAC].some(v=>v!==undefined&&typeof v!=='boolean'))return false;
  if([op.level,op.pushAbove,op.actorMod,op.advantageRoll,op.disadvantageRoll,op.protectorStamp].some(v=>v!==undefined&&!Number.isSafeInteger(v)))return false;
  for(const tags of [op.actorTags,op.status?.tags])if(tags!==undefined&&(!Array.isArray(tags)||!tags.every(t=>short(t))))return false;
  if (op.natural!==undefined&&!number(op.natural) || op.attack!==undefined && !number(op.attack) || op.type!==undefined && !short(op.type,50)) return false;
  if (op.save && (!STATS.includes(op.save.stat)||!number(op.save.dc))) return false;
  if (op.soundBonus!==undefined && (op.kind!=='damage'||!number(op.soundBonus)||op.soundBonus<0||op.soundBonus>(op.amount??0))) return false;
  if(op.kind==='drainMovement')return op.amount===1;
  if(op.kind==='gainMovement'||op.kind==='bleed')return number(op.amount)&&op.amount!>=0;
  if (op.kind==='restoreArmor') return true;
  if (op.kind!=='status') return number(op.amount);
  const s=op.status;
  if(s?.upkeep!==undefined&&![1,2].includes(s.upkeep))return false;
  if(s?.grantsImmunity!==undefined&&(!short(s.grantsImmunity,60)||!/^resistance_[a-z0-9_]+$/.test(s.grantsImmunity)))return false;
  return !!s && (!s.upgrade||short(s.upgrade)) && (s.speech===undefined||s.speech===true) && (s.capture===undefined||s.capture==='store'||s.capture==='throw') && (s.forceHeavy===undefined||s.forceHeavy===true) && (!s.armorSuppressedUntilTurn||s.armorSuppressedUntilTurn===true) && short(s.name) && (!s.description || short(s.description,1000)) &&
    (s.rounds===undefined || (number(s.rounds)&&s.rounds>0)) && (s.damageType===undefined||short(s.damageType,50)) && (s.turnDamage===undefined||number(s.turnDamage)&&s.turnDamage>=0) && (s.rollModifier===undefined || number(s.rollModifier)) &&
    Object.entries(s.modifiers||{}).every(([key,v])=>/^[a-zA-Z0-9_-]{1,80}$/.test(key)&&number(v));
}
// Only declarative, bounded effects can cross the player → DM boundary.
export function validGroups(list:unknown):list is EventGroup[] {
  const ops=(v:unknown)=>Array.isArray(v)&&v.length>0&&v.length<=40&&v.every(validOp);
  return Array.isArray(list)&&list.length>0&&list.length<=12&&list.every(g=>g&&
    (!g.token||short(g.token,150))&&(!g.attempt||short(g.attempt.row,500)&&Number.isSafeInteger(g.attempt.stamp)&&ops(g.attempt.effects))&&
    (g.resumed===undefined||g.resumed===true)&&
    (!g.throwLink||short(g.throwLink.id,200)&&Number.isSafeInteger(g.throwLink.stamp))&&
    (!g.fixed||short(g.fixed.row,500)&&Number.isSafeInteger(g.fixed.stamp)&&Number.isSafeInteger(g.fixed.sourceStamp)&&(!g.fixed.link||short(g.fixed.link,500)))&&
    (!g.suggestTag||short(g.suggestTag))&&(!g.attackResults||Array.isArray(g.attackResults)&&g.attackResults.every((r:AttackResult)=>r&&short(r.name,160)&&number(r.before)&&number(r.total)&&short(r.detail,20000)))&&short(g.label)&&(!g.alternative||short(g.alternative))&&validAlternativeTag(g)&&
    (g.limit===undefined||number(g.limit)&&g.limit>=1)&&ops(g.effects)&&(!g.combo||ops(g.combo)));
}
export function validSelection(groups:EventGroup[],choices:Selection[]) {
  if (!Array.isArray(choices)||choices.length!==groups.length) return false;
  const seen=new Set<string>();
  return groups.every((g,i)=>{
    const c=choices[i];
    if(g.effects[0].mechanic==='idealSelf'&&(!Array.isArray(c?.ideal)||c.ideal.length!==3||c.ideal.some(k=>!(STATS as readonly string[]).includes(k))))return false;
    if(c?.casterClass!==undefined&&!['sorcerer','wizard','other'].includes(c.casterClass))return false;
    if(c?.decisions!==undefined&&(!Array.isArray(c.decisions)||!Array.isArray(c.targets)||c.decisions.length>c.targets.length||
      new Set(c.decisions.map(d=>d?.row)).size!==c.decisions.length||
      c.decisions.some(d=>!d||!c.targets.includes(d.row)||[d.rear,d.cloak,d.longLook,d.advantage,d.beam,d.pull,d.manual].some(v=>v!==undefined&&typeof v!=='boolean'))))return false;
    if(c?.spear!==undefined&&(!g.fixed||g.effects[0].mechanic!=='spear'||!['inject','activate','remove','leave'].includes(c.spear)))return false;
    if(c?.sourceMessage&&(!short(c.sourceMessage.id,200)||c.sourceMessage.id.includes('/')||!number(c.sourceMessage.revision)))return false;
    if([c?.dose,c?.statusId].some(x=>x!==undefined&&!short(x,500)))return false;
    if(c?.skip!==undefined&&(typeof c.skip!=='boolean'||!g.fixed)||c?.itemId!==undefined&&(!short(c.itemId,500)||!g.fixed&&g.effects[0].mechanic!=='intercept'))return false;
    if(g.fixed&&(c?.targets?.length!==1||c.targets[0]!==g.fixed.row))return false;
    if(c?.shields!==undefined&&(!Array.isArray(c.shields)||!Array.isArray(c.targets)||c.shields.length>c.targets.length||
      new Set(c.shields.map(s=>s?.row)).size!==c.shields.length||
      !c.shields.every(s=>s&&c.targets.includes(s.row)&&short(s.shieldId,500)&&['spend','keep'].includes(s.decision))))return false;
    if(c?.alternativeChoice!==undefined&&(!c.alternativeChoice||!alternativeTargetTag(g)||!Array.isArray(c.targets)||c.targets.length!==1||
      c.alternativeChoice.row!==c.targets[0]||typeof c.alternativeChoice.automatic!=='boolean'))return false;
    if(c?.commandFatal!==undefined){
      if(!(c.combo?g.combo:g.effects)?.some(op=>op.mechanic==='command')||!Array.isArray(c.targets)||!Array.isArray(c.commandFatal)||
        new Set(c.commandFatal).size!==c.commandFatal.length||!c.commandFatal.every(row=>short(row,500)&&c.targets.includes(row)))return false;
    }
    if(c?.cleanse!==undefined){
      const allowsCleanse=(c.combo?g.combo:g.effects)?.some(op=>op.mechanic==='cleanse');
      if(!allowsCleanse||!Array.isArray(c.targets)||!Array.isArray(c.cleanse)||c.cleanse.length>c.targets.length||
         new Set(c.cleanse.map(s=>s?.row)).size!==c.cleanse.length||
         !c.cleanse.every(s=>s&&c.targets.includes(s.row)&&Array.isArray(s.statusIds)&&new Set(s.statusIds).size===s.statusIds.length&&s.statusIds.every(id=>short(id,500))&&
           (s.knownIds===undefined||Array.isArray(s.knownIds)&&new Set(s.knownIds).size===s.knownIds.length&&s.knownIds.every(id=>short(id,500))&&s.statusIds.every(id=>s.knownIds!.includes(id)))))return false;
    }
    const scorchRequired=(c?.combo?g.combo:g.effects)?.some(op=>op.mechanic==='scorch'&&op.kind==='damage');
    if(scorchRequired||c?.scorch!==undefined){
      if(!Array.isArray(c?.targets)||!Array.isArray(c.scorch)||c.scorch.length!==(scorchRequired?c.targets.length:0)||
        new Set(c.scorch.map(s=>s?.row)).size!==c.scorch.length||
        !c.scorch.every(s=>s&&c.targets.includes(s.row)&&(s.multiplier===1||s.multiplier===3)&&(s.automatic===undefined||typeof s.automatic==='boolean')))return false;
    }
    return c && (c.age===undefined||number(c.age)&&c.age>=0) && [c.extreme,c.willing].every(x=>x===undefined||typeof x==='boolean') && Array.isArray(c.targets) && typeof c.combo==='boolean' && (!c.combo || !!g.combo)
      && c.targets.length<=(g.limit??Infinity) && c.targets.every(id=>{
        if (!short(id,500)||id.includes('/')||seen.has(id)) return false;
        seen.add(id); return true;
      });
  }) && seen.size>0;
}

export function validTemplate(list:EventTemplate[],rolls:number) {
  const valid=(i:number|undefined)=>i===undefined||Number.isInteger(i)&&i>=0&&i<rolls;
  const check=(op:TemplateOp)=>{
    if (!op || !valid(op.amountRoll)||!valid(op.attackRoll)||!valid(op.dcRoll)) return false;
    return validOp({...op,amount:op.amountRoll===undefined?op.amount:0});
  };
  return Array.isArray(list)&&list.length>0&&list.length<=12&&list.every(g=>g&&short(g.label)&&validAlternativeTag(g)&&
    (g.limit===undefined||number(g.limit)&&g.limit>=1)&&Array.isArray(g.effects)&&g.effects.length>0&&g.effects.length<=40&&g.effects.every(check)
    &&(!g.combo||Array.isArray(g.combo)&&g.combo.length>0&&g.combo.length<=40&&g.combo.every(check)));
}
