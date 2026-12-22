import {attackPlan,resolveAttack,targetRules} from './targetRolls';
import {immunityCheck,ImmunityDecisionNeeded,type AskImmunity} from './statusImmunity';
import {alternativeTargetTag,type AttackResult} from './battleEventSchema';
import {consumeArmed,prepareCheck,has,tagged,d20Check} from './combatRules';
import {buildCharacterFormulaContext} from './characterContext';
import {instrumentEffects} from './actionBlueprint';
import {makeReceipt,type Operation} from './battleEvents';
import { battleHistory } from './battleHistory';
import { saveVersion } from './sheetVersions';
import { applySheetEdit, type SheetEdit } from './sheetEdit';
import type { Firestore, Transaction } from 'firebase/firestore';
import { getFirestore, stripUndefinedDeep } from './firestore';
import { AP_BAR_IDS, AP_LABELS, DEFAULT_VISIBILITY, VITALS, initiativeEffects, type Vital, type ApVisibility, combatSnapshot, nextEncounterTurn, quickCharacter, rollInitiative, setBattleAp, temporaryCharacter, withBattleAp, type QuickCharacterInput, type ApType, type BattleCombatant, type BattleViewer, type BattleStatus, type CombatSnapshot, type Encounter, type InitiativeMode } from './battleEncounter';
import { applyCharacterTimeProgression } from './characterTime';
import type { CharacterData } from '../types/character';

import { editVital, manualDivert, type VitalEdit } from './battleVitals';
import { battlePrompts, startPlan } from './battleStart';
import { expireFollowUps, replenishNatural20 } from './actionBlueprint';

import {applyEffects,reverseEffects,validGroups,validSelection,type BattleMessage,type Proposal,type Receipt,type Selection,type EventGroup} from './battleEvents';
import {deathBars,rollDeath,fullDeath,type DeathState} from './deathSave';

export interface BattleResult extends BattleMessage {row:string;proposal?:Proposal;applied?:string;revision:number;id:string; name:string; text:string; time:number; private:boolean}
export interface BattleAccount { uid: string; name: string }
type OnError = (error: Error) => void;
export const VIEWER_LIFETIME = 55_000;
export const VIEWER_HEARTBEAT = 18_000;

export async function openEncounterStore(dbOverride?: Firestore) {
  const sdk = await import('firebase/firestore');
  const db: Firestore = dbOverride ?? (await getFirestore())?.db;
  if (!db) throw Error('Firestore is unavailable.');
  const { collection, doc, onSnapshot, query, where, orderBy, limit, setDoc, deleteDoc, runTransaction, serverTimestamp, getDocFromServer, getDocsFromServer, writeBatch, deleteField } = sdk;
  const battles = collection(db, 'trackedBattles');
  const battleRef = (id: string) => doc(battles,id);
  const combatants = (id: string) => collection(battleRef(id),'combatants');
  const rowRef = (id: string, row: string) => doc(combatants(id),row);
  const linkedRef = (id: string) => doc(db,'characters',id);
  const sequenceRef = (id: string) => doc(battleRef(id),'internal','sequence');
  const apRef = (id: string, row: string) => doc(db,'trackedBattles',id,'combatants',row,'details','ap');
  const vitalRef = (id:string,row:string,key:Vital) => doc(rowRef(id,row),'details',key);
  const results = (id:string, secret:boolean) => collection(battleRef(id),secret?'dmResults':'results');
  const receipts = (id:string)=>collection(battleRef(id),'receipts');
  const log = (id:string,uid:string,row:BattleCombatant,message:BattleMessage,tx?:Transaction) => {
    const ref = doc(results(id,row.status==='unknown'));
    const data = {author:uid,row:row.id,name:row.name,title:message.title.slice(0,160),revision:0,
      ...(validGroups(message.groups)?{groups:stripUndefinedDeep(message.groups)}:{}),text:message.text.replace(/\s+/g,' ').trim().slice(0,240),time:serverTimestamp()};
    if (tx) tx.set(ref,data);
    else return setDoc(ref,data).then(()=>ref.id);
  };
  const sheetRef = (id: string, row: string) => doc(db,'trackedBattles',id,'combatants',row,'details','sheet');
  const viewers = (id: string) => collection(db,'trackedBattles',id,'viewers');
  // After DM transfer the old listeners can still be shutting down. Check
  // default visibility outside the watch stream before attaching as a viewer.
  const watchField = <T>(ref: ReturnType<typeof apRef>, checkAccess:boolean, field:string, receive:(value:T|undefined)=>void) => {
    const listen = () => onSnapshot(ref,{includeMetadataChanges:true},snap=>{
      if (!snap.metadata.fromCache) receive(snap.data()?.[field]);
    },()=>receive(undefined));
    if (!checkAccess) return listen();
    let active = true;
    let stop: (()=>void) | undefined;
    void runTransaction(db,async tx=>{await tx.get(ref);})
      .then(()=>{ if (active) stop=listen(); })
      .catch(()=>{ if (active) receive(undefined); });
    return ()=>{ active=false; stop?.(); };
  };
  const dm = async (tx: Transaction, id: string, uid: string, allowClosing = false) => {
    const battle = (await tx.get(battleRef(id))).data() as Encounter | undefined;
    if (!battle || battle.dmId !== uid) throw Error('Only the current DM can make this change.');
    if (battle.closing && !allowClosing) throw Error('This battle is being deleted.');
    return battle;
  };
  const writeVitals = (tx:Transaction,id:string,row:string,vitals:CombatSnapshot['vitals']) => {
    for (const key of VITALS) tx.set(vitalRef(id,row,key),{value:vitals[key]});
  };
  const writeStats = (tx: Transaction, id: string, row: string, snapshot: CombatSnapshot) => {
    const {ap,vitals,...stats} = snapshot;
    writeVitals(tx,id,row,vitals);
    tx.update(rowRef(id,row),stats);
    tx.set(apRef(id,row),{ap});
  };
  const journal=battleHistory(db,sdk,(tx,id,row,c)=>writeStats(tx,id,row,combatSnapshot(c)));
  const writeTemporary = (tx: Transaction, id: string, row: string, sheet: CharacterData) => {
    tx.set(sheetRef(id,row),{character:stripUndefinedDeep(sheet)});
    writeStats(tx,id,row,combatSnapshot(sheet));
  };
  const readSheet = async (tx: Transaction, id: string, row: BattleCombatant, uid: string) => {
    const linked = row.instance === null && !!row.characterId;
    if (!linked) return {character:(await tx.get(sheetRef(id,row.id))).data()?.character as CharacterData | undefined,linked};
    try {
      const ref = linkedRef(row.characterId);
      const snapshot = await tx.get(ref);
      if (!snapshot.exists()) return {linked};
      const character = {...snapshot.data(), id:ref.id} as CharacterData;
      const enrolled = row.addedOwner === character.userId && !!row.addedBy &&
        (row.addedBy === character.userId || character.controlUserIds?.includes(row.addedBy));
      const editable = enrolled || character.userId === uid || character.controlUserIds?.includes(uid)
        || (await tx.get(doc(db,'adminUsers',uid))).exists();
      return {character:editable ? character : undefined, readable:character,linked};
    } catch (error) {
      if ((error as {code?:string}).code !== 'permission-denied') throw error;
      return {linked};
    }
  };
  const progressSheet = (character: CharacterData, action: 'end-turn' | 'end-battle') => {
    const names = Object.values(AP_LABELS).map(name => name.toLowerCase());
    const legacyTurnBarIds = (character.bars || []).filter(bar =>
      Object.values(AP_BAR_IDS).includes(bar.id) || names.includes(bar.name.trim().toLowerCase())).map(bar => bar.id);
    return applyCharacterTimeProgression(character,action,{legacyTurnBarIds});
  };
  const writeLinkedProgress = (tx:Transaction, sheet:CharacterData) => {
    const {bars,statuses,spells,inventory,generalItems,scripts} = sheet;
    tx.update(linkedRef(sheet.id),{...stripUndefinedDeep({bars,statuses,spells,inventory,generalItems,scripts,inCombat:sheet.inCombat,updatedAt:Date.now()}) as Record<string,unknown>,battleResources:sheet.battleResources ?? deleteField()});
  };
  const remove = (id: string, uid: string, row: string) => runTransaction(db,async tx => {
    const battle = await dm(tx,id,uid,true);
    const snapshot = await tx.get(rowRef(id,row));
    if (!snapshot.exists()) return;
    const combatant = {...snapshot.data(),id:row} as BattleCombatant;
    const {character,linked} = await readSheet(tx,id,combatant,uid);
    if (character) {
      const finished = progressSheet(character,'end-battle');
      if (linked) {
        saveVersion(tx,doc(collection(linkedRef(character.id),'versions')),character,['End Battle']);
        writeLinkedProgress(tx,finished);
      }
    }
    tx.delete(rowRef(id,row));
    for (const key of VITALS) tx.delete(vitalRef(id,row,key));
    tx.delete(apRef(id,row));
    tx.delete(sheetRef(id,row));
    if (battle.turnId === row) tx.update(battleRef(id),{turnId:null});
    return linked && !character ? combatant.name : undefined;
  });
  return {
    history:journal.listen,
    undo:journal.undo,
    relation:(id:string,uid:string,row:string,target:string,value:string,isDm:boolean)=>{
      const change=async(tx:Transaction)=>{
        if(isDm)await dm(tx,id,uid);
        const ref=rowRef(id,row);
        const data=(await tx.get(ref)).data();
        if(!data || row===target)throw Error('Karakter bulunamadı.');
        const relations={...data.relations};
        if(value==='neutral')delete relations[target];else relations[target]=value;
        tx.update(ref,{relations});
      };
      return isDm?journal.record(id,'İlişki',change):runTransaction(db,change);
    },
    saveLinked:(id:string,uid:string,row:string,edit:SheetEdit)=>journal.record(id,'Sheet',async tx=>{
      await dm(tx,id,uid);
      const data=(await tx.get(rowRef(id,row))).data() as BattleCombatant;
      const {character,linked}=await readSheet(tx,id,{...data,id:row},uid);
      if(!character||!linked)throw Error('Sheet unavailable');
      const result=applySheetEdit(character,edit);
      const patch=Object.fromEntries((Object.keys(edit.after) as (keyof CharacterData)[]).map(k=>
        [k,result[k]===undefined?deleteField():stripUndefinedDeep(result[k])]));
      tx.update(linkedRef(character.id),patch);
      writeStats(tx,id,row,combatSnapshot(result));
      return result;
    }),
    define:(id:string,uid:string,entry:BattleResult,groups:EventGroup[])=>runTransaction(db,async tx=>{
      await dm(tx,id,uid);
      const ref=doc(results(id,entry.private),entry.id);
      const data=(await tx.get(ref)).data();
      if (!data||data.revision!==entry.revision||data.applied||data.proposal) throw Error('Mesaj güncellendi.');
      if(!validGroups(groups)) throw Error('Geçersiz etki.');
      tx.update(ref,{revision:entry.revision+1,groups:stripUndefinedDeep(groups)});
    }),
    async resolve(id:string,uid:string,entry:Pick<BattleResult,'id'|'private'|'revision'|'name'|'title'>,action:'apply'|'undo'|'request'|'reject',choices:Selection[]=[],ask?:AskImmunity) {
      const ref=doc(results(id,entry.private),entry.id);
      const receiptRef=doc(receipts(id),entry.id);
      const rolls:number[]=[],newDice:Record<string,number>={};
      const decisions=new Map<string,boolean>();
      const attempt=()=>runTransaction(db,async tx=>{
        if (action!=='request') await dm(tx,id,uid);
        const record=(await tx.get(ref)).data();
        if (!record || record.revision!==entry.revision) throw Error('Mesaj güncellendi. Yeniden aç.');
        const revision=entry.revision+1;
        if (action==='reject') {
          tx.update(ref,{proposal:deleteField(),revision});
          return '';
        }
        const undo=action==='undo';
        if (!!record.applied!==undo) throw Error('Bu işlem zaten tamamlandı.');
        const groups=record.groups;
        if (!validGroups(groups) || (!undo&&!validSelection(groups,choices))) throw Error('Hedef seçimini kontrol et.');
        if (action==='request') {
          if(choices.some(c=>c.commandFatal?.length))throw Error('Ölümcül hasta olarak uygulama seçimi DM’e ait.');
          if (record.proposal) throw Error('DM onayı zaten bekleniyor.');
          tx.update(ref,{proposal:{author:uid,choices},revision});
          return '';
        }
        const receipt=(await tx.get(receiptRef)).data();
        const dice:Record<string,number>={...receipt?.attackDice};
        const reports:AttackResult[]=[];
        const reported=new Set<string>();
        const previous:Receipt[]=undo?receipt?.changes:[];
        if(!previous)throw Error('İşlem geçmişi bulunamadı.');
        const ids:string[]=undo?previous.map(p=>p.row):choices.flatMap(c=>c.targets);
        const cache=new Map<string,{row:string;data:BattleCombatant;character:CharacterData;next:CharacterData;linked:boolean}>();
        const load=async(row:string,optional=false)=>{
          if(!row||row.includes('/'))throw Error('Geçersiz savaş bağlantısı.');
          if(cache.has(row))return cache.get(row)!;
          const data=(await tx.get(rowRef(id,row))).data() as BattleCombatant|undefined;
          if(!data){if(optional)return;throw Error('Hedef artık savaşta değil.')}
          const source=await readSheet(tx,id,{...data,id:row},uid);
          if(!source.character){if(optional)return;throw Error(data.name+' · Karakteri savaşa bağla.')}
          const state={row,data,character:source.character,next:source.character,linked:source.linked};
          cache.set(row,state);return state;
        };
        const actor=undo?undefined:await load(record.row,true);
        const changes:Receipt[]=[], children:{id:string;private:boolean}[]=[];
        const pending:{row:BattleCombatant;message:BattleMessage;secret:boolean}[]=[];
        const applied:string[]=[],details:string[]=[];
        const checkFor=(state:NonNullable<Awaited<ReturnType<typeof load>>>)=>
          immunityCheck(decisions,state.row+'-'+state.data.createdAt,state.data.name);
        let index=0;
        const die=()=>{const i=index++;return rolls[i]??(rolls[i]=Math.floor(Math.random()*20)+1)};
        if(undo){
          for(const before of previous){
            const state=(await load(before.row))!;
            if(state.data.createdAt!==before.createdAt)throw Error('Hedef değişti.');
            state.next=reverseEffects(state.character,before);
          }
          const deps=await Promise.all((receipt?.children||[]).map((child:{id:string;private:boolean})=>tx.get(doc(results(id,child.private),child.id))));
          for(const child of deps){
            if(child.data()?.applied||child.data()?.proposal)throw Error('Önce bağlı Divert sonucunu geri al veya öneriyi reddet.');
            if(child.exists())tx.delete(child.ref);
          }
        }else for(const row of ids){
          const target=(await load(row))!;
          const {data}=target;
          const i=choices.findIndex(c=>c.targets.includes(row)),choice=choices[i];
          const ops=structuredClone(choice.combo?groups[i].combo!:groups[i].effects);
          const commandFatal=choice.commandFatal?.includes(row);
          const cleanseChoice=choice.cleanse?.find(s=>s.row===row);
          const scorchMultiplier=choice.scorch?.find(s=>s.row===row)?.multiplier;
          const decision=choice.shields?.find(s=>s.row===row);
          const shield=ops.some(op=>op.spell)&&target.next.statuses?.find(s=>tagged(s,'Spell Shield'));
          if((shield?shield.id:undefined)!==decision?.shieldId)throw Error(data.name+' · Spell Shield değişti. Hedefi ve kalkan kararını kontrol et.');
          const blocked=decision?.decision==='spend';
          const mechanic=blocked?undefined:ops[0].mechanic;
          if(!blocked&&ops.some(op=>op.mechanic==='cleanse')){
            if(!cleanseChoice)throw Error(data.name+' · Kaldırılacak statüleri onayla.');
            if(cleanseChoice.statusIds.some(id=>!target.next.statuses?.some(s=>s.id===id)))throw Error(data.name+' · Statü listesi değişti. Seçimini tekrar kontrol et.');
          }
          const who=actor?.row;
          const actorStats=actor?buildCharacterFormulaContext(actor.next):{};
          const actorStatus=actor?.next.statuses||[];
          if(mechanic==='fieldHit'){
            if(!actor||row!==who)throw Error('Alan hasarı büyüyü deneyen kişiye uygulanır.');
            const field=actorStatus.find(s=>tagged(s,'Anti Magic')&&s.battleId===id);
            const caster=field?.sourceRow?await load(field.sourceRow,true):undefined;
            if(!caster||caster.data.createdAt!==field?.sourceStamp)throw Error('Alan bağlantısı sona erdi. Alan hasarını kaynak karakterden uygula.');
            const base=Math.max(0,100*((buildCharacterFormulaContext(caster.next).int_mod||0)+1));
            const sound=instrumentEffects((caster.next.inventory||[]).filter(i=>!i.magical||!has(caster.next.statuses,'Anti Magic'))).bonus?Math.floor(base/2):0;
            Object.assign(ops[0],{amount:base+sound,soundBonus:sound,type:'Magic'});
          }
          if(!blocked&&ops.some(op=>op.redirect)){
            if(!actor||actor.data.createdAt!==ops[0].protectorStamp)throw Error('Koruyucu artık savaşta değil.');
            if(row!==who){
              const ap=combatSnapshot(actor.next).ap.reaction.current;
              if(ap<1)throw Error('Koruyucu için 1 Reaction AP gerekli.');
              actor.next=setBattleAp(actor.next,'reaction',ap-1);
              details.push(actor.data.name+' −1 Reaction AP');
            }
          }
          const rules=!blocked&&actor&&ops.some(op=>op.attack!==undefined)?targetRules(actor.next,target.next):[];
          for(const [index,op] of (blocked?[]:ops).entries()){
            if(op.status?.capture){
              if(row!==record.row)throw Error('Büyüyü yakalayan karakteri seç.');
              if(op.status.capture==='store'){
                const v=choice.stored;
                if(v===undefined||!Number.isSafeInteger(v)||v<0||v>1000000)throw Error('Depolanacak hasarı gir.');
                op.amount=v;
              }
            }
            const plan=attackPlan(op,rules);
            if(plan){
              // Shared damage components, transaction retries and undo reuse this attack's die.
              const key=op.attackId===undefined?'legacy-'+i+'-'+index:'roll-'+op.attackId;
              const report=resolveAttack(op,plan,()=>dice[key]??=(newDice[key]??=1+Math.floor(Math.random()*20)));
              if(!reported.has(row+':'+key)){
                reported.add(row+':'+key);
                details.push(data.name+' · Attack '+report.total+' · '+report.detail);
                if(data.status!=='unknown'||entry.private)reports.push({...report,name:data.name});
              }
            }
          }
          if(mechanic==='disguise'){
            if(!actor||row===who||!has(actorStatus,'Disguise'))throw Error('Disguise aktif olmalı ve başka bir hedef seçilmeli.');
            const mine=d20Check(actor.next,'dex',actorStats.dex_mod||0,die),other=d20Check(target.next,'dex',buildCharacterFormulaContext(target.next).dex_mod||0,die);
            actor.next=consumeArmed(actor.next);target.next=consumeArmed(target.next);
            if(mine<other)actor.next={...actor.next,statuses:actor.next.statuses?.filter(s=>!tagged(s,'Disguise'))};
            details.push('DEX '+mine+' / '+other+(mine<other?' · Görünmezlik bozuldu':' · Görünmezlik sürüyor'));
            applied.push(data.name+' · '+details.at(-1));continue;
          }
          if(['transform','protect','shield'].includes(mechanic||'')&&!actor)throw Error('Büyü sahibi savaşta değil.');
          if(mechanic==='transform'&&(row===who||has(target.next.statuses,'Polymorph')))throw Error('Dönüşüm için başka bir hedef seç.');
          if(mechanic==='ageOutside'&&ops[0].natural===1&&actor){
            const years=(c:CharacterData)=>Number(c.statuses?.find(s=>s.name.startsWith('Age Manipulation · '))?.name.split(' · ')[1]||c.bodyAge||c.age||NaN);
            const age=years(actor.next)+Number(choice.age)-years(target.next);
            if(!Number.isSafeInteger(age)||age<0)throw Error('Doğal 1 · İki karakterin yaşını kontrol edip farkı büyü sahibine uygula.');
            const backlash=applyEffects(actor.next,[{kind:'status',mechanic:'ageOutside',amount:9}],die,{willing:true,age,checkImmunity:checkFor(actor)});
            actor.next=backlash.sheet;
            if(backlash.prevented.length)applied.push(actor.data.status==='unknown'&&!entry.private?'Gizli hedef':actor.data.name+' · '+backlash.prevented.join(' · '));
            details.push('Doğal 1 · '+actor.data.name+' · '+backlash.summary);continue;
          }
          const guard=target.next.statuses?.find(s=>tagged(s,'Protection')&&s.battleId===id&&s.sourceRow);
          const provider=guard?.sourceRow?await load(guard.sourceRow,true):undefined;
          if(guard&&(!provider||provider.data.createdAt!==guard.sourceStamp))target.next={...target.next,statuses:target.next.statuses?.filter(s=>s.id!==guard.id)};
          const kinetic=actorStatus.find(s=>tagged(s,'Kinetic')&&s.battleId===id);
          const speaker=kinetic?.sourceRow?await load(kinetic.sourceRow,true):undefined;
          const effective=kinetic&&(!speaker||speaker.data.createdAt!==kinetic.sourceStamp||has(speaker.next.statuses,'Silence')||has(speaker.next.statuses,'Unconscious'))?actorStatus.filter(s=>!tagged(s,'Kinetic')):actorStatus;
          const result=applyEffects(target.next,ops,die,{checkImmunity:checkFor(target),commandFatal,cleanseIds:cleanseChoice?.statusIds,scorchMultiplier,shieldDecision:decision?.decision,battle:id,row:who,stamp:actor?.data.createdAt,age:choice.age,willing:choice.willing,extreme:choice.extreme,
            actorMod:actorStats.int_mod,actorLevel:actorStats.level,projectileName:entry.title,actorTags:actor?.next.tags,actorStatuses:effective,target:row,
            ally:target.next.statuses?.some(s=>tagged(s,'Project Analysis')&&s.sourceRow&&actor?.data.relations?.[s.sourceRow]==='ally')});
          target.next=result.sheet;
          for(const old of result.removed)if(tagged(old,'Spell Shield')&&old.sourceRow&&old.battleId===id){
            const owner=await load(old.sourceRow,true);
            if(owner&&owner.data.createdAt===old.sourceStamp)owner.next={...owner.next,statuses:owner.next.statuses?.filter(s=>!(tagged(s,'Shield Owner')&&s.battleId===id&&s.linkedRows?.includes(row)))};
          }
          if(result.redirects.length&&provider){
            const amount=result.redirects.reduce((n,o)=>n+(o.amount||0),0);
            pending.push({row:{...provider.data,id:provider.row},secret:provider.data.status==='unknown',
              message:{title:'Divert',text:(data.status==='unknown'||entry.private?'Korunan hedef':data.name)+' · '+amount+' hasar · Koruyucu ücretsiz / yönlendir 1 Reaction AP',
              groups:[{label:'Divert',limit:1,effects:result.redirects}]}});
          }
          if(actor){
            const extras:Operation[]=[];
            if(result.usedMixture)actor.next={...actor.next,statuses:actor.next.statuses?.filter(s=>s.id!==result.usedMixture)};
            if(result.vision)extras.push({kind:'status',status:{name:'Duvar arkası görüş · '+(data.status==='unknown'?'Gizli hedef':data.name),description:(data.status==='unknown'?'Gizli hedefi':data.name)+' duvar arkasından görebilirsin.',rounds:2,tags:['Infection Vision','Vision','Buff']}});
            if(result.healing)extras.push({kind:'heal',amount:result.healing});
            if(result.stolen&&who!==row)extras.push({kind:'gainMovement',amount:result.stolen});
            if(result.riskWon)extras.push({kind:'status',status:{name:'Atrophy',rounds:2,tags:['Debuff','Physical']}});
            if(extras.length){
              const credit=applyEffects(actor.next,extras,die,{checkImmunity:checkFor(actor)});
              if(credit.prevented.length)applied.push(actor.data.status==='unknown'&&!entry.private?'Gizli hedef':actor.data.name+' · '+credit.prevented.join(' · '));
              actor.next=credit.sheet;details.push(actor.data.name+' · '+credit.summary);
            }
            if(result.statuses.length&&(mechanic==='transform'||mechanic==='shield')){
              const protectedName=data.status==='unknown'?'Gizli hedef':data.name;
              const link=mechanic==='shield'?'Shield Owner':'Concentration';
              const active=actor.next.statuses?.find(s=>tagged(s,link)&&s.battleId===id);
              if(link==='Shield Owner')for(const prev of active?.linkedRows||[]){
                const former=await load(prev,true);
                if(former)former.next={...former.next,statuses:former.next.statuses?.filter(s=>!(tagged(s,'Spell Shield')&&s.sourceRow===who&&s.battleId===id&&s.sourceStamp===actor.data.createdAt&&!result.statuses.includes(s.id)))};
              }
              const linkedRows=[...new Set([...(link==='Shield Owner'?[]:active?.linkedRows||[]),row])];
              actor.next={...actor.next,statuses:[...(actor.next.statuses||[]).filter(s=>!active||s.id!==active.id),
                {id:crypto.randomUUID(),folderId:null,name:link==='Shield Owner'?'Spell Shield · '+protectedName:'Forced Therianthropy · Bağ ×'+linkedRows.length,
                description:link==='Shield Owner'?protectedName+' korunuyor. Yeni kalkan önceki korumayı kaldırır.':'Bağlı hedefler',active:true,durationEndBehavior:'delete',
                tags:[link],battleId:id,linkedRows,effects:[],duration:'1',durationType:link==='Shield Owner'?'long-rest':'battle'}]};
            }
          }
          details.push(data.name+' · '+result.summary);
          const commandResult=mechanic==='command'&&!result.prevented.length?(' · '+(result.statuses.length?'Diz çöktü':result.summary.includes('Uygun hedef değil')?'Uygun hedef değil':'Direndi')):'';
          const alternativeResult=alternativeTargetTag(groups[i])?' · '+(choice.combo?groups[i].alternative||'Alternatif':'Normal'):'';
          applied.push(data.status==='unknown'&&!entry.private?'Gizli hedef':data.name+commandResult+result.prevented.map(reason=>' · '+reason).join('')+(blocked?' · Spell Shield harcandı, büyü engellendi':alternativeResult+(cleanseChoice?' · '+result.removed.length+' statü kaldırıldı':'')+(scorchMultiplier?' · ×'+scorchMultiplier:'')+(shield?' · Kalkan korundu':'')));
        }
        for(const {row,message,secret} of pending){
          const ref=doc(results(id,secret));
          tx.set(ref,{...(stripUndefinedDeep(message) as BattleMessage),row:row.id,name:row.name,author:uid,revision:0,time:serverTimestamp()});
          children.push({id:ref.id,private:secret});
        }
        for(const {row,data,character,next:updated,linked} of cache.values()){
          if(character===updated)continue;
          if(!undo)changes.push(makeReceipt(row,data.createdAt,character,updated));
          if (linked) {
            saveVersion(tx,doc(collection(linkedRef(character.id),'versions')),character,['bars','statuses']);
            tx.update(linkedRef(character.id),stripUndefinedDeep({bars:updated.bars,statuses:updated.statuses,updatedAt:Date.now()}) as Record<string,unknown>);
            writeStats(tx,id,row,combatSnapshot(updated));
          } else writeTemporary(tx,id,row,updated);
        }
        const historyRef=doc(journal.log(id),'chat-'+entry.id);
        if(undo) tx.set(historyRef,{undone:true},{merge:true});
        else tx.set(historyRef,{time:serverTimestamp(),label:entry.name+' · '+entry.title,detail:details.join(' / '),payload:'',chat:{id:entry.id,private:entry.private,revision}});
        if(undo&&!Object.keys(dice).length)tx.delete(receiptRef);
        else tx.set(receiptRef,stripUndefinedDeep(undo?{attackDice:dice}:{changes,children,attackDice:dice}));
        const updatedGroups=groups.map((g:EventGroup,i:number)=>{
          const {attackResults:previousReports,...base}=g;
          return i===0&&reports.length?{...base,attackResults:reports}:base;
        });
        tx.update(ref,{groups:updatedGroups,revision,proposal:deleteField(),applied:undo?deleteField():applied.join(', ')});
        return undo?'Etki geri alındı.':details.join(' / ');
      });
      while(true){
        try{return await attempt()}
        catch(error){
          if(!(error instanceof ImmunityDecisionNeeded)||!ask)throw error;
          const block=await ask(error.warning);
          if(block===undefined)throw Error('Uygulama iptal edildi.');
          decisions.set(error.id,block);
        }
      }
    },
    post: (id:string,uid:string,row:BattleCombatant,message:BattleMessage) => log(id,uid,row,message)!,
    results: (id:string,secret:boolean,receive:(entries:BattleResult[])=>void,fail:OnError) =>
      onSnapshot(query(results(id,secret),orderBy('time','desc'),limit(60)),{includeMetadataChanges:true},snap=>{
        if (!snap.metadata.fromCache) receive(snap.docs.map(d=>{
          const data=d.data({serverTimestamps:'estimate'});
          const groups=validGroups(data.groups)?data.groups:undefined;
          const proposal=groups&&data.proposal&&validSelection(groups,data.proposal.choices)?data.proposal:undefined;
          return {id:d.id,row:data.row,name:data.name,title:typeof data.title==='string'?data.title:'',text:data.text,
            time:data.time.toMillis(),private:secret,revision:data.revision??0,groups,proposal,applied:data.applied};
        }));
      },fail),
    vital: (id:string,row:string,key:Vital,receive:(value:CombatSnapshot['vitals'][Vital]|undefined)=>void,checkAccess=false) =>
      watchField(vitalRef(id,row,key),checkAccess,'value',receive),
    ap: (id:string,row:string,receive:(ap:CombatSnapshot['ap']|undefined)=>void,checkAccess=false) =>
      watchField(apRef(id,row),checkAccess,'ap',receive),
    linkedSheet: (characterId: string, receive: (sheet: CharacterData | undefined) => void, fail: OnError, grant?: {id:string;uid:string}) => {
      const listen = () => onSnapshot(doc(db,'characters',characterId),{includeMetadataChanges:true},snapshot => {
        if (!snapshot.metadata.fromCache)
          receive(snapshot.exists() ? {...snapshot.data(),id:snapshot.id} as CharacterData : undefined);
      },fail);
      if (!grant) return listen();
      let active = true;
      let stop: (()=>void) | undefined;
      void setDoc(doc(linkedRef(characterId),'battleGrants',grant.uid),{battleId:grant.id})
        .then(()=>{ if (active) stop = listen(); })
        .catch(error=>{ if (active) fail(error); });
      return () => { active = false; stop?.(); };
    },
    temporarySheet: (id: string, row: string, receive: (sheet: CharacterData | undefined) => void, fail: OnError) =>
      onSnapshot(sheetRef(id,row),{includeMetadataChanges:true},snapshot => {
        if (!snapshot.metadata.fromCache) receive(snapshot.data()?.character);
      },fail),
    battles: (receive: (list: Encounter[]) => void, fail: OnError) => onSnapshot(battles,
      snapshot => receive(snapshot.docs.map(d => ({...d.data(),id:d.id} as Encounter)).sort((a,b) => b.createdAt - a.createdAt)), fail),
    battle: (id: string, receive: (battle: Encounter | null) => void, fail: OnError) => onSnapshot(battleRef(id),
      snapshot => receive(snapshot.exists() ? {...snapshot.data(),id:snapshot.id} as Encounter : null), fail),
    rows: (id: string, all: boolean, receive: (rows: BattleCombatant[]) => void, fail: OnError) => {
      const rows = combatants(id);
      return onSnapshot(all ? rows : query(rows,where('publicRow','==',true),where('schemaVersion','==',3)),
        snapshot => receive(snapshot.docs.map(d => ({...d.data(),id:d.id} as BattleCombatant))), fail);
    },
    viewers: (id: string, receive: (viewers: BattleViewer[]) => void, fail: OnError) =>
      onSnapshot(query(viewers(id),orderBy('seenAt','desc'),limit(150)), snapshot =>
        receive(snapshot.docs.flatMap(d => {
          const data = d.data();
          const seenAt = data.seenAt?.toMillis?.();
          return typeof seenAt === 'number' && typeof data.uid === 'string' && typeof data.name === 'string'
            ? [{ id:d.id, uid:data.uid, name:data.name, seenAt }] : [];
        })), fail),
    ping: (id: string, session: string, account: BattleAccount) => setDoc(doc(viewers(id),session),{
      uid:account.uid, name:account.name, seenAt:serverTimestamp(),
    }),
    leave: (id: string, session: string) => deleteDoc(doc(viewers(id),session)),
    async create(name: string, account: BattleAccount) {
      const ref = doc(battles);
      const clean = name.trim();
      if (!clean || clean.length > 100) throw Error('Enter a battle name with 1–100 characters.');
      await setDoc(ref,{
        name:clean, dmId:account.uid, dmName:account.name, dmPresenceId:'',
        turnId:null, round:0, createdAt:Date.now(), openedAt:serverTimestamp(),
      });
      return ref.id;
    },
    enrollment: async (id:string, characterId:string) => {
      const row = await getDocFromServer(rowRef(id,'character-'+characterId));
      return row.exists() ? row.data().addedBy ? 'linked' : 'pending' : 'new';
    },
    revoke: (id:string, characterId:string) => sdk.updateDoc(rowRef(id,'character-'+characterId),{
      addedBy:deleteField(),addedOwner:deleteField(),authorizedAt:deleteField()
    }),
    add: (id: string, uid: string, character: CharacterData, count?: number) => {
      if (count !== undefined && (!Number.isInteger(count) || count < 1 || count > 20)) throw Error('Choose 1–20 instances.');
      const rows = collection(db,'trackedBattles',id,'combatants');
      const sequence = sequenceRef(id);

      return runTransaction(db,async tx => {
        const battle = (await tx.get(battleRef(id))).data();
        if (!battle || battle.closing) throw Error('Battle unavailable.');
        const isDm = battle.dmId === uid;
        if (!isDm && count !== undefined) throw Error('Only the DM can add instances.');
        const source = (await tx.get(linkedRef(character.id))).data() as CharacterData | undefined;
        if (!source || !(source.userId === uid || source.controlUserIds?.includes(uid)))
          throw Error('Sadece kendi karakterini veya kontrol yetkin olan bir karakteri ekleyebilirsin.');
        const current = {...source,id:character.id};
        const directRef = rowRef(id,'character-' + character.id);
        const enrollment = {addedBy:uid,addedOwner:current.userId,authorizedAt:serverTimestamp()};
        if (count === undefined) {
          const existing = (await tx.get(directRef)).data();
          if (existing) {
            if (existing.addedBy === uid && existing.addedOwner === current.userId)
              throw Error('This character is already linked.');
            tx.update(directRef,enrollment);
            return;
          }
        }
        const counts = count === undefined ? {} : (await tx.get(sequence)).data() || {};
        const first = Number(counts[character.id] || 0) + 1;
        const createdAt = Date.now();
        for (let offset=0; offset < (count ?? 1); offset++) {
          const instance = count === undefined ? null : first + offset;
          const ref = instance === null ? directRef : doc(rows);
          const name = instance === null ? current.name : current.name + ' ' + instance;
          const sheet = instance === null ? current : temporaryCharacter(current,ref.id,name);
          const {ap,vitals,...stats} = combatSnapshot(sheet);
          tx.set(ref,{
            ...stats, visibility:DEFAULT_VISIBILITY, schemaVersion:3, publicRow:false, apVisibility:'default', characterId:character.id, name, instance,
            status:'unknown', initiative:null, createdAt:createdAt+offset,
            ...(instance === null ? enrollment : {}),
          });
          if (!isDm) continue; // The DM's listener publishes private stats.
          writeVitals(tx,id,ref.id,vitals);
          tx.set(apRef(id,ref.id),{ap});
          if (instance !== null) tx.set(sheetRef(id,ref.id),{character:stripUndefinedDeep(sheet)});
        }
        if (count !== undefined) tx.set(sequence,{ ...counts, [character.id]:first+count-1 });
      });
    },
    addQuick: (id: string, uid: string, input: QuickCharacterInput) => {
      const ref = doc(combatants(id));
      const sheet = quickCharacter(input,ref.id);
      const {ap,vitals,...stats} = combatSnapshot(sheet);
      return runTransaction(db,async tx => {
        await dm(tx,id,uid);
        tx.set(ref,{...stats, visibility:DEFAULT_VISIBILITY, schemaVersion:3, publicRow:false, apVisibility:'default', characterId:'', name:sheet.name,
          instance:null, status:'unknown', initiative:null, createdAt:Date.now()});
        writeVitals(tx,id,ref.id,vitals);
        tx.set(apRef(id,ref.id),{ap});
        tx.set(sheetRef(id,ref.id),{character:sheet});
      });
    },
    migrate: async (id: string, uid: string, row: BattleCombatant) => {
      if (row.schemaVersion===2) {
        await runTransaction(db,async tx=>{
          await dm(tx,id,uid);
          const current=(await tx.get(rowRef(id,row.id))).data() as BattleCombatant|undefined;
          if (!current?.vitals || current.visibility) return;
          writeVitals(tx,id,row.id,current.vitals);
          tx.update(rowRef(id,row.id),{schemaVersion:3,vitals:deleteField(),visibility:DEFAULT_VISIBILITY});
        });
        return;
      }
      let source: CharacterData | undefined;
      try {
        const snapshot = await getDocFromServer(doc(db,'characters',row.characterId));
        if (snapshot.exists()) source = {...snapshot.data(),id:snapshot.id} as CharacterData;
      } catch (error) {
        if ((error as {code?:string}).code !== 'permission-denied') throw error;
      }
      await runTransaction(db,async tx => {
        await dm(tx,id,uid);
        const current = (await tx.get(rowRef(id,row.id))).data() as BattleCombatant | undefined;
        if (!current?.ap || current.schemaVersion === 2) return;
        const ap = current.ap;
        const fallback: CharacterData = {id:row.id,name:current.name,race:'',className:'',visibility:'private',
          sendToSpreadsheet:false,otherAttributes:[{id:'initiative',name:'Initiative',value:String(current.initiativeBonus)}]};
        const sheet = source ? temporaryCharacter(source,row.id,current.name) : fallback;
        tx.update(rowRef(id,row.id),{schemaVersion:3,publicRow:current.status !== 'unknown',apVisibility:'default',ap:deleteField(),
          visibility:DEFAULT_VISIBILITY,vitals:deleteField()});
        writeVitals(tx,id,row.id,combatSnapshot(sheet).vitals);
        tx.set(apRef(id,row.id),{ap});
        if (current.instance !== null) tx.set(sheetRef(id,row.id),{character:stripUndefinedDeep(withBattleAp(sheet,ap))});
      });
    },
    visibility: (id:string,uid:string,row:string,key:Vital|'ap',mode:ApVisibility) => journal.record(id,'Visibility',async tx=>{
      await dm(tx,id,uid);
      const data=(await tx.get(rowRef(id,row))).data();
      tx.update(rowRef(id,row),key==='ap'?{apVisibility:mode}:{visibility:{...data?.visibility,[key]:mode}});
    }),
    updateVital: (id:string,uid:string,row:string,edit:VitalEdit) => journal.record(id,'field' in edit?edit.field.toUpperCase():'AC',async tx=>{
      await dm(tx,id,uid);
      const record=(await tx.get(rowRef(id,row))).data() as BattleCombatant|undefined;
      if (!record) throw Error('This combatant was removed.');
      const {character,linked}=await readSheet(tx,id,{...record,id:row},uid);
      if (!character) throw Error('This sheet is read-only or unavailable.');
      let adjusted=edit;
      const split=manualDivert(character,edit);
      if(split&&'field' in edit&&split.guard.battleId===id){
        const owner=(await tx.get(rowRef(id,split.guard.sourceRow!))).data() as BattleCombatant|undefined;
        if(!owner||owner.createdAt!==split.guard.sourceStamp)throw Error('Koruyucu artık savaşta değil. Divert işaretini kaldır.');
        log(id,uid,{...owner,id:split.guard.sourceRow!},{title:'Divert',text:(record.status==='unknown'?'Korunan hedef':record.name)+' · '+split.amount+' hasar · Koruyucu ücretsiz / yönlendir 1 Reaction AP',
          groups:[{label:'Divert',limit:1,effects:[{kind:'damage',amount:split.amount,redirect:true,protectorStamp:owner.createdAt}]}]},tx);
        adjusted={...edit,input:String(Number(edit.input)+split.amount)};
      }
      const updated=editVital(character,adjusted,crypto.randomUUID());
      if (linked) {
        tx.update(linkedRef(character.id),stripUndefinedDeep({bars:updated.bars,statuses:updated.statuses,
          otherAttributes:updated.otherAttributes,updatedAt:Date.now()}) as Record<string,unknown>);
        writeStats(tx,id,row,combatSnapshot(updated));
      } else writeTemporary(tx,id,row,updated);
    }),
    saveTemporary: (id: string, uid: string, row: string, edit: SheetEdit) => journal.record(id,'Sheet',async tx => {
      await dm(tx,id,uid);
      const record = (await tx.get(rowRef(id,row))).data() as BattleCombatant | undefined;
      if (!record || (record.instance === null && record.characterId)) throw Error('Temporary combatant is unavailable.');
      const current = (await tx.get(sheetRef(id,row))).data()?.character as CharacterData | undefined;
      if (!current) throw Error('Temporary sheet is unavailable.');
      const character = applySheetEdit(current,edit);
      const sheet = temporaryCharacter(character,row,character.name);
      writeTemporary(tx,id,row,sheet);
      tx.update(rowRef(id,row),{name:sheet.name});
      return sheet;
    }),
    async status(id: string, uid: string, row: string, status: BattleStatus, death?:DeathState, expected?:DeathState) {
      await journal.record(id,'Status', async tx => {
        const battle = await dm(tx,id,uid);
        const record=(await tx.get(rowRef(id,row))).data() as BattleCombatant;
        if (status==='downed') {
          if (!record || !death || record.death?.successes!==expected?.successes || record.death?.failures!==expected?.failures)
            throw Error('Death save değişti. Ayarları yeniden aç.');
          const source=await readSheet(tx,id,{...record,id:row},uid);
          if (!source.character) throw Error('Death save için karakteri düzenleme yetkisi gerekiyor.');
          const updated=deathBars(source.character,death);
          if (source.linked) writeLinkedProgress(tx,updated);
          else writeTemporary(tx,id,row,updated);
        }
        tx.update(rowRef(id,row),{status,publicRow:status !== 'unknown',death:death??deleteField()});
        if (battle.turnId === row && status !== 'fighting' && status !== 'downed') tx.update(battleRef(id),{turnId:null});
      });
    },
    remove,
    async deleteBattle(id: string, uid: string) {
      await runTransaction(db,async tx => {
        const battle = await dm(tx,id,uid,true);
        if (!battle.closing) tx.update(battleRef(id),{closing:true,turnId:null});
      });
      const roster = await getDocsFromServer(combatants(id));
      const skipped: string[] = [];
      for (const row of roster.docs) {
        const name = await remove(id,uid,row.id);
        if (name) skipped.push(name);
      }
      const audience = (await Promise.all([viewers(id),results(id,true),results(id,false),receipts(id),journal.log(id)]
        .map(ref=>getDocsFromServer(ref)))).flatMap(s=>s.docs);
      for (let index=0;index<audience.length;index+=400) {
        const batch = writeBatch(db);
        for (const viewer of audience.slice(index,index+400)) batch.delete(viewer.ref);
        await batch.commit();
      }
      await runTransaction(db,async tx => {
        await dm(tx,id,uid,true);
        tx.delete(sequenceRef(id));
        tx.delete(battleRef(id));
      });
      return skipped;
    },
    initiative: (id: string, uid: string, row: string, mode: InitiativeMode | "auto", answers?:Record<string,string>,ask?:(message:string)=>boolean) => {
      const randomness = [Math.random(), Math.random(),Math.random()];
      const decisions=new Map<string,boolean>();
      return journal.record(id,'Initiative',async tx => {
        await dm(tx,id,uid);
        const record = (await tx.get(rowRef(id,row))).data() as BattleCombatant | undefined;
        if (!record) throw Error('This combatant was removed.');
        const combatant = {...record,id:row};
        const source = await readSheet(tx,id,combatant,uid);
        let sheet = source.character ?? source.readable;
        if (!sheet) throw Error('Character sheet unavailable.');
        const prompts = battlePrompts(sheet.inventory || []);
        const start = !sheet.inCombat && prompts.length > 0;
        if (start) {
          if (!source.character) throw Error('Ask the sheet owner to start combat and choose equipment effects.');
          const stats = combatSnapshot(sheet);
          if (!answers) return {prompts,bars:sheet.bars || [],wis:stats.wis,modifier:stats.initiativeBonus};
          const plan = startPlan(prompts,answers,sheet.bars || [],stats.wis);
          if (!plan || plan.error) throw Error(plan?.error || 'Equipment changed. Roll again.');
          sheet = {...sheet,bars:plan.bars,inCombat:true,battleResources:plan.battle,inventory:expireFollowUps(sheet.inventory || [])};
        }
        let index = 0;
        const resolved = mode==='auto' ? (initiativeEffects(sheet).advantage?'adv':'normal') : mode;
        const snapshot=combatSnapshot(sheet);
        const prompt=ask&&source.character?(message:string)=>{
          if(!decisions.has(message))decisions.set(message,ask(message));
          return decisions.get(message)!;
        }:undefined;
        const check=prepareCheck(sheet,buildCharacterFormulaContext(sheet),'wis',snapshot.initiativeBonus,resolved,prompt);
        const {rule}=check;
        const extra=Math.sign(rule.sides)*(1+Math.floor(4*randomness[2]));
        const initiative=rollInitiative({wis:check.attribute,initiativeBonus:snapshot.initiativeBonus+extra+rule.bonus},rule.mode,()=>randomness[index++]);
        if (source.character && (sheet.inCombat && sheet.battleResources||check.sheet!==sheet)) {
          sheet=check.sheet;
          if(sheet.battleResources)sheet = {...sheet,battleResources:{...sheet.battleResources,initiative:initiative.total}};
          if (initiative.kept===20) sheet = {...sheet,inventory:replenishNatural20(sheet.inventory || []),statuses:replenishNatural20(sheet.statuses || [])};
          if (source.linked) {
            writeLinkedProgress(tx,sheet);
            writeStats(tx,id,row,combatSnapshot(sheet));
          } else writeTemporary(tx,id,row,sheet);
        }
        log(id,uid,combatant,{title:'Initiative',text:String(initiative.total)},tx);
        tx.update(rowRef(id,row),{initiative});
      });
    },
    advance: (id: string, uid: string, rowIds: string[], expected: Pick<Encounter,'turnId'|'round'>) => {
      const dice=[1,2].map(()=>Math.floor(Math.random()*20)+1);
      return journal.record(id,'Turn',async tx => {
        const battle = await dm(tx,id,uid);
        if (battle.turnId !== expected.turnId || battle.round !== expected.round)
          throw Error('The turn changed in another tab. Try again on the current turn.');
        const snapshots = await Promise.all(rowIds.map(row => tx.get(rowRef(id,row))));
        const rows = snapshots.flatMap(d => d.exists() ? [{...d.data(),id:d.id} as BattleCombatant] : []);
        const target = battle.turnId ? rows.find(row => row.id === battle.turnId) : undefined;
        const states=new Map<string,{row:BattleCombatant;original:CharacterData;sheet:CharacterData;linked:boolean}>();
        const read=async(row?:BattleCombatant)=>{
          if(!row)return;
          const present=states.get(row.id);
          if(present)return present;
          const source=await readSheet(tx,id,row,uid);
          if(!source.character)return;
          const state={row,original:source.character,sheet:source.character,linked:source.linked};
          states.set(row.id,state);return state;
        };
        const outgoing=await read(target);
        if(outgoing)outgoing.sheet=progressSheet(outgoing.sheet,'end-turn');
        let next=nextEncounterTurn(rows,battle.turnId,battle.round);
        let n=0;
        const die=()=>{const i=n++;return dice[i]??(dice[i]=1+Math.floor(Math.random()*20))};
        const messages:{row:BattleCombatant;message:BattleMessage}[]=[];
        let deathPatch:{id:string;death:DeathState}|undefined;
        const purge=(state:NonNullable<typeof outgoing>,s:NonNullable<CharacterData['statuses']>[number])=>{
          state.sheet={...state.sheet,statuses:state.sheet.statuses?.filter(x=>x.id!==s.id)};
        };
        const seen=new Set<string>();
        while(next.turnId&&!seen.has(next.turnId)){
          seen.add(next.turnId);
          const row=rows.find(r=>r.id===next.turnId)!;
          const state=await read(row);
          if(!state){
            if(row.status==='downed')throw Error(row.name+' · Death save için düzenleme yetkisi gerekiyor.');
            break;
          }
          const announce=(title:string,text:string)=>messages.push({row,message:{title,text}});
          const roll=(key:string)=>{
            const total=d20Check(state.sheet,key,buildCharacterFormulaContext(state.sheet)[key+'_mod']||0,die);
            state.sheet=consumeArmed(state.sheet);return total;
          };
          let skip=false;
          for(const s of state.sheet.statuses||[]){
            if(s.armorSuppressedUntilTurn)purge(state,s);
            if(s.active===false||s.battleId!==id)continue;
            if(tagged(s,'Concentration')){
              const links:{to:NonNullable<typeof outgoing>;form:NonNullable<CharacterData['statuses']>[number]}[]=[];
              for(const key of s.linkedRows||[]){
                const to=await read(rows.find(r=>r.id===key));
                const form=to?.sheet.statuses?.find(x=>tagged(x,'Polymorph')&&x.battleId===id&&x.sourceRow===row.id&&x.sourceStamp===row.createdAt);
                if(form&&to)links.push({to,form});
              }
              const total=links.length>1?roll('int'):Infinity;
              if(links.length>1)announce('Forced Therianthropy','INT '+total+(total<=12?' · Tüm dönüşümler bitti.':' · Dönüşümler sürüyor.'));
              if(total<=12)for(const {to,form} of links)purge(to,form);
              if(!links.length||total<=12)purge(state,s);
              else if(links.length!==s.linkedRows?.length)state.sheet={...state.sheet,statuses:state.sheet.statuses?.map(x=>x===s?{...s,linkedRows:links.map(l=>l.to.row.id),name:'Dönüşüm ×'+links.length}:x)};
            }
            if(tagged(s,'Polymorph')){
              const owner=await read(rows.find(r=>r.id===s.sourceRow&&r.createdAt===s.sourceStamp));
              const link=owner?.sheet.statuses?.find(x=>tagged(x,'Concentration')&&x.battleId===id&&x.linkedRows?.includes(row.id));
              if(!link||!owner){purge(state,s);continue}
              const total=roll('con');
              if(total>=12){
                purge(state,s);
                const rest=link.linkedRows!.filter(k=>k!==row.id);
                if(!rest.length)purge(owner,link);
                else owner.sheet={...owner.sheet,statuses:owner.sheet.statuses?.map(x=>x===link?{...x,linkedRows:rest,name:'Dönüşüm ×'+rest.length}:x)};
              }else skip=true;
              announce('Forced Therianthropy','CON '+total+' / 12 · '+(total>=12?'Dönüşüm bitti.':'Kurtarma başarısız, tur atlandı.'));
            }
          }
          if(has(state.sheet.statuses,'Pain')){
            const check=roll('con');skip ||= check<=10;
            announce('Ağrı','CON '+check+(check<=10?' · Tur atlandı.':' · Kurtuldu.'));
          }
          const periodic:Operation[]=(state.sheet.statuses||[]).flatMap(s=>s.active!==false&&Number.isSafeInteger(s.turnDamage)&&s.turnDamage!>0?[{kind:'damage' as const,type:s.damageType,amount:s.turnDamage}]:[]);
          if(periodic.length){
            const guard=state.sheet.statuses?.find(s=>tagged(s,'Protection')&&s.battleId===id&&s.sourceRow);
            const provider=guard&&rows.find(r=>r.id===guard.sourceRow&&r.createdAt===guard.sourceStamp);
            const hit=applyEffects(state.sheet,periodic,die,provider?{battle:id}:{battle:''});
            state.sheet=hit.sheet;
            announce(periodic.some(o=>o.type)?'Tur başı hasarı':'Kanama',hit.summary);
            if(provider&&hit.redirects.length)messages.push({row:provider,message:{title:'Divert',
              text:(row.status==='unknown'?'Korunan hedef':row.name)+' · '+hit.redirects.reduce((n,o)=>n+(o.amount||0),0)+' hasar · Koruyucu ücretsiz / yönlendir 1 Reaction AP',
              groups:[{label:'Divert',limit:1,effects:hit.redirects}]}});
          }
          if(row.status==='downed'&&row.death&&!fullDeath(row.death)){
            const result=rollDeath(state.sheet,row.death,[die(),die()]);
            state.sheet=deathBars(state.sheet,result.next);
            deathPatch={id:row.id,death:result.next};
            announce('Death Save',result.text);
            break;
          }
          if(!skip)break;
          state.sheet=progressSheet(state.sheet,'end-turn');
          next=nextEncounterTurn(rows,row.id,next.round);
          if(seen.has(next.turnId||''))next={turnId:null,round:next.round};
        }
        for(const state of states.values())if(state.sheet!==state.original){
          if(state.linked){
            writeLinkedProgress(tx,state.sheet);
            if(state.row.schemaVersion===3)writeStats(tx,id,state.row.id,combatSnapshot(state.sheet));
          }else writeTemporary(tx,id,state.row.id,state.sheet);
        }
        if(deathPatch)tx.update(rowRef(id,deathPatch.id),{death:deathPatch.death});
        for(const {row,message} of messages)log(id,uid,row,message,tx);
        tx.update(battleRef(id),next);
        return target&&!outgoing?target.name:undefined;
      });
    },
    syncDirect: (id: string, uid: string, row: string) => runTransaction(db,async tx => {
      await dm(tx,id,uid);
      const record = (await tx.get(rowRef(id,row))).data() as BattleCombatant | undefined;
      if (!record || record.instance !== null || !record.characterId || record.schemaVersion !== 3) return;
      const snapshot = await tx.get(linkedRef(record.characterId));
      if (!snapshot.exists()) return;
      const character = {...snapshot.data(),id:snapshot.id} as CharacterData;
      writeStats(tx,id,row,combatSnapshot(character));
      if (record.name !== character.name) tx.update(rowRef(id,row),{name:character.name});
    }),
    updateAp: (id: string, uid: string, row: string, type: ApType, value: number) => journal.record(id,AP_LABELS[type],async tx => {
      await dm(tx,id,uid);
      const record=(await tx.get(rowRef(id,row))).data() as BattleCombatant|undefined;
      if (!record) throw Error('Combatant no longer exists.');
      const {character,linked}=await readSheet(tx,id,{...record,id:row},uid);
      if (!character) throw Error('Character sheet unavailable.');
      if (!Number.isFinite(value) || value < 0 || value > 100000) throw Error('Enter an AP value from 0 to 100,000.');
      const updated=setBattleAp(character,type,value);
      if (linked) {
        tx.update(linkedRef(character.id),{bars:stripUndefinedDeep(updated.bars),updatedAt:Date.now()});
        writeStats(tx,id,row,combatSnapshot(updated));
      } else writeTemporary(tx,id,row,updated);
    }),
    transfer: (id: string, uid: string, viewerId: string) => runTransaction(db,async tx => {
      await dm(tx,id,uid);
      const viewer = (await tx.get(doc(viewers(id),viewerId))).data();
      if (!viewer || Date.now() - (viewer.seenAt?.toMillis?.() || 0) > VIEWER_LIFETIME)
        throw Error('That viewer is no longer present.');
      tx.update(battleRef(id),{dmId:viewer.uid,dmName:viewer.name,dmPresenceId:viewerId});
    }),
  };
}
export type EncounterStore = Awaited<ReturnType<typeof openEncounterStore>>;
