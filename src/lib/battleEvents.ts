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
  const amount=op.amount??0;
  const label=op.kind==='status'?op.status!.name+(op.status?.armorSuppressedUntilTurn?' · Zırh 0 (tur başına kadar)':'')+(op.status?.rounds?' · '+op.status.rounds+' tur':'')+
    Object.entries(op.status?.modifiers||{}).map(([k,v])=>' · '+k+' '+(v>=0?'+':'')+v).join('')
    :op.kind==='damage'?('Hasar '+amount+' '+(op.soundBonus&&breakdown?'('+(amount-op.soundBonus)+' '+op.type+', '+op.soundBonus+' Ses)':(damageLabel(op.type)||'')+(op.soundBonus?' / Ses':''))).trim()
    :op.kind==='drainMovement'?'1 MAP çal':op.kind==='gainMovement'?'+'+amount+' MAP':op.kind==='bleed'?'2 tur · '+amount+' kanama'
    :op.kind==='healPercent'?'%'+amount+' HP':op.kind==='heal'?'+'+amount+' HP':
    op.kind==='armorPercent'?'Zırh +%'+amount:op.kind==='currentHpDamage'?'Mevcut HP %'+amount+' '+(op.type||''):
    op.kind==='restoreArmor'?'Zırh yenile':op.kind==='armor'?'Armor '+(amount>0?'+':'')+amount:'Armor → '+amount;
  return (op.save?op.save.stat.toUpperCase()+' DC '+op.save.dc+' · ':'')+label;
}
export function eventText(group:EventGroup) {
  const body=(ops:Operation[])=>ops.map(op=>(op.attack!==undefined?'Attack '+op.attack+' · ':'')+describeOp(op)).join(' · ');
  return body(group.effects)+(group.combo?' / '+(group.alternative||'Kombo ise')+' '+group.combo.map(op=>describeOp(op)).join(' · ').replace(/^Hasar /,''):'');
}

export function castMessage(entry:Entry, action:CharacterAction, rolls:CastRoll[], count:number, summary:string, repeat=false,resonant=false):BattleMessage {
  const title=actionTitle(entry,action).replace(/\s*\(Level \d+\)$/i,'');
  const key=fold(entry.name);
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
    if (attackRoll!==undefined) {value.attack=rolls[attackRoll]?.value;value.natural=rolls[attackRoll]?.natural;}
    if (dcRoll!==undefined && value.save) value.save={...value.save,dc:rolls[dcRoll]?.value};
    return value;
  };
  const group=(effects:Operation[],limit:number|undefined=count):EventGroup=>({label:'Hedef',limit,effects});
  const status=(name:string,description:string,rounds?:number):Operation=>({kind:'status',status:{name,description:description.slice(0,1000),rounds}});
  let groups:EventGroup[]=[];
  if(action.arcaneCatcher&&rolls[0]){
    const success=rolls[0].value>=18;
    const name=success?'Yakalanan büyü':'Depolanan hasar';
    return {title,text:'INT '+rolls[0].value+' · '+(success?'Yakalandı · Fırlat 2 AP':'Enerji · Miktarı DM belirler'),
      groups:[{label:'Büyüyü yakalayan',limit:1,effects:[{kind:'status',status:{name,capture:success?'throw':'store'}}]}]};
  }
  let text=summary.split('\n')[0].slice(0,160);
  const checks=rolls.filter(r=>r.dc!==undefined);
  const checkText=checks.map(r=>r.name+' '+r.value+' / DC '+r.dc+' · '+(r.value>=r.dc!?'Başarılı':'Başarısız')).join(' · ');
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
      return {kind:'damage' as const,...damageParts(r),attack:hit?.value,natural:hit?.natural};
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
      const op:Operation={kind:'status',onHit:!!attack.length,status:{name:s.name,description:s.description?.slice(0,1000),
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
  return {title:(repeat?'Reroll · ':'')+title,text:text||'Kullanıldı',groups:groups.length?groups:undefined};
}
export function castRoll(entry:Entry,macro:NonNullable<CharacterAction['macros']>[number],result:{total:number;dc?:number;steps:{label:string;value:number}[]},bonus:boolean):CastRoll {
  return {name:macro.name,dc:result.dc,value:Math.floor(result.total),natural:result.steps.find(s=>/🎲 (?:1?d20|2d20k[hl]1)$/i.test(s.label))?.value,
    bonus:bonus&&isBardDamage(entry,macro),healPercent:macro.resultFormat==='percent'};
}


export interface Receipt {
  row:string; createdAt:number;
  bars:{id:string;before:string|null;after:string;delta:number}[];
  removed?:CharacterStatus[];
  statuses:string[];
}

function damageResistance(sheet:CharacterData,type?:string) {
  if (!type) return 0;
  const aliases=[type,damageLabel(type)||''].map(fold);
  if(aliases.includes('psychic')) aliases.push('psisik','psisik hasar','psychic damage');
  if(aliases.includes('ses')) aliases.push('ses hasari','sound damage','sound');
  const attr=sheet.resistances?.find(a=>aliases.includes(fold(a.name))||aliases.includes(fold(a.id.replace(/^resistance_/,''))));
  return attr ? buildCharacterFormulaContext(sheet)[attr.id]??0 : 0;
}

export function applyEffects(original:CharacterData,ops:Operation[],die=()=>Math.floor(Math.random()*20)+1) {
  let sheet=original;
  const messages:string[]=[];
  const statuses:string[]=[];
  let stolen=0,healing=0;
  const removed:CharacterStatus[]=[];
  let landed=true;
  const set=(field:'hp'|'armor',value:number)=>{
    const old=combatSnapshot(sheet).vitals[field].current;
    if (old===value) return;
    if(field==='armor'&&sheet.statuses?.some(s=>s.active!==false&&s.armorSuppressedUntilTurn)) throw Error('Zırh geçici olarak devre dışı.');
    sheet=editVital(sheet,{field,input:String(value-old>=0?'+':'')+(value-old)},'');
  };
  for (const op of ops) {
    const {hp,armor,ac,armorType}=combatSnapshot(sheet).vitals;
    if (op.onHit && !landed) continue;
    let factor=1;
    if (op.attack!==undefined) {
      landed=op.natural!==1 && (op.natural===20 || op.attack>ac);
      factor=op.natural===20?2:landed?1:op.natural!==1 && (armorType===2||armorType===3)?0.5:0;
      messages.push(factor===2?'Kritik':factor===0?'Iska':factor===0.5?'Blok':'İsabet');
    }
    if (!factor || (op.kind==='status'&&op.attack!==undefined&&!landed)) continue;
    if (op.save) {
      const {stat,dc,half}=op.save;
      const mod=buildCharacterFormulaContext(sheet)[stat+'_mod']??0;
      const total=Math.floor(die()+mod+(sheet.statuses||[]).reduce((n,s)=>n+(s.active===false?0:s.rollModifier||0),0));
      messages.push(stat.toUpperCase()+' '+total+(total>dc?' kurtardı':' başarısız'));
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
      const id=crypto.randomUUID();
      sheet={...sheet,statuses:[...sheet.statuses||[],{id,name:'Kanama',durationType:'round',duration:'2',
        durationEndBehavior:'delete',turnDamage:amount,active:true,description:'Tur başı '+amount+' hasar.',effects:[]}]};
      statuses.push(id);messages.push('Kanama '+amount);
    } else if (op.kind==='damage'||op.kind==='currentHpDamage') {
      const sound=op.soundBonus||0;
      const base=Math.max(0,op.kind==='currentHpDamage'?Math.floor(hp.current*amount/100):Math.floor(((op.amount??0)-sound)*factor));
      const value=afterResistance(base,damageResistance(sheet,op.type))+
        (sound?afterResistance(Math.floor(sound*factor),damageResistance(sheet,'Sound')):0);
      const block=Math.min(Math.max(0,armor.current),value);
      set('armor',armor.current-block);
      set('hp',hp.current-(value-block));
      if(op.leech)healing+=Math.max(0,value);
      messages.push(value+' hasar');
    } else if (op.kind==='heal'||op.kind==='healPercent') {
      const heal=op.kind==='healPercent'?Math.floor(hp.max*amount/100):amount;
      const gain=Math.max(0,Math.min(heal,hp.max-hp.current));
      set('hp',hp.current+gain);
      messages.push('+'+gain+' HP');
    } else if(op.kind==='armorPercent'){
      const gain=Math.max(0,Math.min(armor.max-armor.current,Math.floor(armor.max*amount/100)));
      set('armor',armor.current+gain);messages.push('+'+gain+' Armor');
    } else if (op.kind==='restoreArmor') {
      set('armor',Math.max(armor.current,armor.max));messages.push('Zırh yenilendi');
    } else if (op.kind==='armor'||op.kind==='setArmor') {
      set('armor',op.kind==='setArmor'?amount:Math.min(armor.max,armor.current+amount));
      messages.push('Armor');
    } else if (op.status) {
      const data=op.status;
      const prior=data.upgrade?sheet.statuses?.find(s=>s.active!==false&&s.name===data.name):undefined;
      if(prior){
        if(original.statuses?.some(s=>s.id===prior.id))removed.push(prior);
        sheet={...sheet,statuses:sheet.statuses?.filter(s=>s.id!==prior.id)};
      }
      const id=crypto.randomUUID();
      const next:CharacterStatus={id,...(data.forceHeavy?{forceHeavy:true}:{}),...(data.armorSuppressedUntilTurn?{armorSuppressedUntilTurn:true}:{}),name:prior?data.upgrade!:data.name,description:data.description||'',active:true,
        duration:String(data.rounds||1),durationType:data.rounds?'round':'battle',durationEndBehavior:'delete',
        ...(data.speech?{nextAttackSpeech:true}:{}),
        ...(data.capture==='store'&&op.amount?{storedDamage:op.amount,name:'Depolanan hasar +'+op.amount}:{}),
        ...(data.capture==='throw'?{durationType:'custom' as const,actions:[{
          id:crypto.randomUUID(),name:'Fırlat',cost:'2 AP',usageRemaining:'1',maxUsage:'1',description:'Yakalanan büyünün etkisini uygula.',
          automation:{conditions:[],costs:[{kind:'bar' as const,name:'Combat AP',targetId:'bar_cap',amount:2}],gains:[],statuses:[]}
        }]}:{}),
        rollModifier:data.rollModifier||0,effects:Object.entries(data.modifiers||{}).map(([targetId,v])=>({
          id:crypto.randomUUID(),active:true,effectType:'attribute',targetId,value:String(v)}))};
      sheet={...sheet,statuses:[...(sheet.statuses||[]),next]};
      statuses.push(id);
      messages.push(next.name);
    }
  }
  const bars=(sheet.bars||[]).flatMap(b=>{
    const before=original.bars?.find(x=>x.id===b.id)?.currentValue??null;
    if (before===b.currentValue) return [];
    const base=before===null?0:Number(before);
    return [{id:b.id,before,after:b.currentValue,delta:Number(b.currentValue)-base}];
  });
  return {sheet,bars,statuses,removed,healing,stolen,summary:messages.join(' · ')};
}

export function reverseEffects(sheet:CharacterData, receipt:Receipt):CharacterData {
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

export function macroMessage(group:{macroName:string;total:number;steps:{label:string;value:number}[]}[],again:boolean):BattleMessage {
  const title=(again?'Reroll · ':'')+group[0].macroName.replace(/: /g,' · ');
  const rolls=group.map(r=>({name:r.macroName.split(': ').at(-1)||'',value:Math.floor(r.total),
    natural:r.steps.find(s=>/🎲 (?:1?d20|2d20k[hl]1)$/i.test(s.label))?.value}));
  if (rolls.some(r=>/^(damage|hasar|healing)\b/i.test(r.name))) {
    const entry:CharacterStatus={id:'macro',name:title,description:'',effects:[],duration:'-'};
    return castMessage(entry,{id:'macro',name:'Cast',description:'',cost:'',usageRemaining:''},rolls,1,'');
  }
  return {title,text:rolls.map(r=>(group.length>1?r.name+' ':'')+r.value).join(' · ')};
}

export function targetsOthers(action:CharacterAction,id?:string) {
  return !!id && !!action.battleSettings?.enabled && action.battleSettings.target!=='self'
    && action.battleSettings.landed.some(op=>op.recipient==='target'&&op.kind==='effect'&&op.effectId===id);
}
