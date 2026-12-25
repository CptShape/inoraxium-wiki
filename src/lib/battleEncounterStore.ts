import {sourceDamage,linkedDamage} from './damage';
import {experimentResult,runTalents,assertClaim} from './talents';
import {runPassives,rememberAnswers} from './spellTriggers';
import {systemFor} from './characterSystems';
import {runStatusEvent,type StatusNotice} from './statusEvents';
import type {StatusEvent} from './statusCatalog';
import {classifyStatus} from './statusCatalog';
import {bloodCheck,collapsed} from './personalRules';
import {fatigue} from './exhaustion';
import {startRewards,hasCore,gainPressure,movementSpend,hookDamage,revealMist} from './engineer';
import {whipTarget,interceptShot,hasPlague,mentalThreat,plagueMessage,sigilAdvantage} from './gearActions';
import {contests,sinTurn,SustainChoice} from './sinomorph';
import {nextBlade,rememberHit,lastHit} from './polymorph';
import {ability,absorb,cbsLinks,dispellable,dmDecision,expireVision,incoming,lowestRoll,renewVision,rewardReaction,spendCombat,useSpear,without} from './battleLinks';
import {replayMessage,replayConsequences} from './battleReplay';
import {payReroll,rerollSources,gearPower,ilgenInitiative,mistGuard,mistText,sibbirItems} from './battleGear';
import {gearDisabled} from './combatRules';
import {initialDeath} from './deathSave';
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

export type ChatIntent={author:string;player:string;action:'apply'|'undo'|'reroll';choices:Selection[];source:string};
export interface BattleResult extends BattleMessage {intent?:ChatIntent;problem?:string;row:string;proposal?:Proposal;applied?:string;revision:number;id:string; name:string; text:string; time:number; private:boolean}
export interface BattleAccount { uid: string; name: string }
type OnError = (error: Error) => void;
export const VIEWER_LIFETIME = 55_000;
export const VIEWER_HEARTBEAT = 18_000;

export async function openEncounterStore(dbOverride?: Firestore,replayRandom= Math.random) {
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
  const log = (id:string,uid:string,row:BattleCombatant,message:BattleMessage,tx?:Transaction,operationId?:string) => {
    if(operationId&&!/^[a-zA-Z0-9_-]{8,90}$/.test(operationId))throw Error('İşlem kimliği geçersiz.');
    const channel=results(id,row.status==='unknown');
    const ref = operationId?doc(channel,operationId):doc(channel);
    const data = {author:uid,row:row.id,sourceStamp:row.createdAt,name:row.name,title:message.title.slice(0,160),revision:0,
      ...(message.replay?{replay:stripUndefinedDeep(message.replay)}:{}),...(validGroups(message.groups)?{groups:stripUndefinedDeep(message.groups)}:{}),text:message.text.replace(/\s+/g,' ').trim().slice(0,240),time:serverTimestamp()};
    if(operationId)return runTransaction(db,async transaction=>{
      const earlier=await transaction.get(ref);
      if(earlier.exists()){
        const prior=earlier.data();
        if(prior.author!==uid||prior.row!==row.id||prior.sourceStamp!==row.createdAt)throw Error('İşlem başka bir karaktere ait.');
        return ref.id;
      }
      const active=(await transaction.get(rowRef(id,row.id))).data();
      if(!active||active.createdAt!==row.createdAt||(active.status==='unknown')!==(row.status==='unknown'))throw Error('Karakter veya görünürlüğü değişti.');
      transaction.set(ref,data);return ref.id;
    });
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
  const managesCharacters = async (tx: Transaction, uid: string) =>
    (await tx.get(doc(db,'adminUsers',uid))).exists()
    || (await tx.get(doc(db,'userPermissions',uid))).data()?.role === 'dm';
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
        || await managesCharacters(tx, uid);
      return {character:editable ? character : undefined, readable:character,linked};
    } catch (error) {
      if ((error as {code?:string}).code !== 'permission-denied') throw error;
      return {linked};
    }
  };
  // Observe the last committed AP snapshot. Transaction retries or another DM tab cannot award twice.
  const observeReaction=async(tx:Transaction,id:string,uid:string,row:string,after:CharacterData,before?:CharacterData)=>{
    const links=cbsLinks(after,id);
    if(!links.length)return;
    const old=before?combatSnapshot(before).ap.reaction.current:(await tx.get(apRef(id,row))).data()?.ap?.reaction?.current;
    if(!(old>combatSnapshot(after).ap.reaction.current))return;
    const grants=[];
    for(const key of new Set(links.map(s=>s.sourceRow!))){
      if(key===row||key.includes('/'))continue;
      const info=(await tx.get(rowRef(id,key))).data() as BattleCombatant|undefined;
      if(!info||!links.some(s=>s.sourceRow===key&&s.sourceStamp===info.createdAt))continue;
      const owner={...info,id:key};
      const {character,linked}=await readSheet(tx,id,owner,uid);
      if(!character)continue;
      const next=rewardReaction(character);
      if(next!==character)grants.push({owner,next,linked});
    }
    for(const {owner,next,linked} of grants){
      if(linked){
        tx.update(linkedRef(next.id),{bars:stripUndefinedDeep(next.bars),updatedAt:Date.now()});
        writeStats(tx,id,owner.id,combatSnapshot(next));
      }else writeTemporary(tx,id,owner.id,next);
      log(id,uid,owner,{title:'C.B.S.',text:'+1 Reaction AP'},tx);
    }
  };
  const progressSheet = (character: CharacterData, action: 'end-turn' | 'end-battle',announce?:(message:StatusNotice)=>void) => {
    const names = Object.values(AP_LABELS).map(name => name.toLowerCase());
    const legacyTurnBarIds = (character.bars || []).filter(bar =>
      Object.values(AP_BAR_IDS).includes(bar.id) || names.includes(bar.name.trim().toLowerCase())).map(bar => bar.id);
    return applyCharacterTimeProgression(character,action,{legacyTurnBarIds,announce,trackerTurn:true});
  };
  const writeLinkedProgress = (tx:Transaction, sheet:CharacterData) => {
    const {bars,statuses,spells,inventory,generalItems,scripts} = sheet;
    tx.update(linkedRef(sheet.id),{...stripUndefinedDeep({bars,statuses,spells,inventory,generalItems,scripts,features:sheet.features,economy:sheet.economy,inCombat:sheet.inCombat,updatedAt:Date.now()}) as Record<string,unknown>,battleResources:sheet.battleResources ?? deleteField()});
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
      if(edit.after.talentState?.claims&&character.systemId){
 const system=(await tx.get(doc(db,'characterSystems',character.systemId))).data();
 if(!system)throw Error('Sistem bulunamadı');
 assertClaim(character,edit.before,edit.after,system as import('./characterSystems').CharacterSystem);
}
const result=applySheetEdit(character,edit);
      await observeReaction(tx,id,uid,row,result,character);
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
    async queue(id:string,uid:string,player:string,entry:BattleResult,action:ChatIntent['action'],choices:Selection[],source=''){
      if(!player)throw Error('Savaşta görünür bir karakterin olmalı.');
      if(entry.private)throw Error('Özel kayıt.');
      await sdk.updateDoc(doc(results(id,false),entry.id),{intent:stripUndefinedDeep({author:uid,action,player,choices,source}),queued:true,revision:entry.revision+1});
      return 'Sıraya alındı · DM ekranı açıkken otomatik işlenir.';
    },
    // A cached intent can be identical to the server result. Listen for the cache-to-server transition too.
    queued:(id:string,receive:(entries:BattleResult[])=>void)=>onSnapshot(query(results(id,false),where('queued','==',true)),{includeMetadataChanges:true},snap=>{
      if(!snap.metadata.fromCache)receive(snap.docs.map(d=>({...d.data(),id:d.id,private:false} as BattleResult)));
    }),
    failIntent:(id:string,entry:BattleResult)=>runTransaction(db,async tx=>{
      const ref=doc(results(id,false),entry.id);
      const old=(await tx.get(ref)).data();
      if(!old?.queued||old.revision!==entry.revision)return;
      const proposal=old.intent.action==='apply'&&validGroups(old.groups)&&validSelection(old.groups,old.intent.choices)?{author:old.intent.author,choices:old.intent.choices}:undefined;
      tx.update(ref,{revision:entry.revision+1,queued:deleteField(),intent:deleteField(),problem:proposal?'DM seçimi gerekiyor':'İşlenemedi · Kaynağı ve bağlı sonuçları kontrol et.',...(proposal?{proposal}:{})});
    }),
    async resolve(id:string,uid:string,entry:Pick<BattleResult,'id'|'private'|'revision'|'name'|'title'>,action:'apply'|'undo'|'request'|'reject'|'reroll',choices:Selection[]=[],ask?:AskImmunity,source='',remote=false) {
      const ref=doc(results(id,entry.private),entry.id);
      const receiptRef=doc(receipts(id),entry.id);
      const rolls:number[]=[],newDice:Record<string,number>={};
      const decisions=new Map<string,boolean>();
      const replayDice:number[]=[];
      const attempt=()=>runTransaction(db,async tx=>{
        const encounter=action!=='request'?await dm(tx,id,uid):undefined;
        const record=(await tx.get(ref)).data();
        if (!record || record.revision!==entry.revision) throw Error('Mesaj güncellendi. Yeniden aç.');
        const revision=entry.revision+1;
        const cleared={queued:deleteField(),intent:deleteField(),problem:deleteField()};
        if(record.applied?.startsWith('🔒'))throw Error('Önce bağlı büyüyü geri al.');
        if(remote){
          const intent=record.intent as ChatIntent;
          if(entry.private||!record.queued||!intent||intent.action!==action||!['apply','undo','reroll'].includes(action))throw Error('Geçersiz işlem.');
          const participant=(await tx.get(rowRef(id,intent.player))).data();
          if(!participant?.publicRow||participant.addedBy!==intent.author)throw Error('Oyuncu artık savaşta değil.');
          choices=intent.choices;source=intent.source;
          if(dmDecision(record.groups?.[0]?.effects?.[0]?.mechanic)||choices.some(c=>c.commandFatal?.length))throw Error('DM seçimi gerekiyor.');
        }
        if (action==='reject') {
          tx.update(ref,{...cleared,proposal:deleteField(),revision});
          return '';
        }
        const undo=action==='undo';
        const reroll=action==='reroll';
        if (!reroll&&!!record.applied!==undo) throw Error('Bu işlem zaten tamamlandı.');
        const reversing=undo||reroll&&!!record.applied;
        let cursor=0;
        const replay=reroll?replayMessage(record.replay,()=>{const i=cursor++;return replayDice[i]??(replayDice[i]=replayRandom())}):undefined;
        const groups:EventGroup[]=replay?(replay.groups||(!record.replay.cast&&record.groups)||[]):record.groups;
        if (reroll?groups.length>0&&!validGroups(groups):!validGroups(groups)||!undo&&!validSelection(groups,choices)) throw Error('Hedef seçimini kontrol et.');
        if (action==='request') {
          if(choices.some(c=>c.commandFatal?.length))throw Error('Ölümcül hasta olarak uygulama seçimi DM’e ait.');
          if (record.proposal) throw Error('DM onayı zaten bekleniyor.');
          tx.update(ref,{proposal:{author:uid,choices},revision});
          return '';
        }
        const receipt=(await tx.get(receiptRef)).data();
        const dice:Record<string,number>=reroll?{}:{...receipt?.attackDice};
        if(reroll){
          choices=record.applied&&groups.length?receipt?.choices:[];
          if(record.applied&&groups[0]?.effects[0]?.mechanic==='catcher'&&groups[0].effects[0].status?.capture!==record.groups[0].effects[0].status?.capture)choices=[];
          else if(record.applied&&groups.length&&!validSelection(groups,choices))throw Error('Önce eski etkiyi geri al. Hedef seçenekleri değişti.');
        }
        const reports:AttackResult[]=[];
        const reported=new Set<string>();
        const previous:Receipt[]=reversing?receipt?.changes:[];
        if(!previous)throw Error('İşlem geçmişi bulunamadı.');
        const ids:string[]=undo?[]:choices.flatMap(c=>c.targets);
        const removeChildren:ReturnType<typeof doc>[]=[];
        const bases=new Map<string,CharacterData>();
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
        const actor=undo&&!remote?undefined:await load(record.row,true);
        if(actor&&record.sourceStamp&&actor.data.createdAt!==record.sourceStamp)throw Error('Kaynak değişti.');
        if(remote&&(!actor||actor.data.status==='unknown'))throw Error('Sohbet kaynağı artık görünür değil.');
        const changes:Receipt[]=[], children:{id:string;private:boolean;penalty?:boolean}[]=[];
        const pending:{row:BattleCombatant;message:BattleMessage;secret:boolean}[]=[];
        let reactionIndex=0;
        const reaction=(state:NonNullable<typeof actor>)=>(message:string)=>{
          if(!ask)return false;
          const key=JSON.stringify(['reaction',state.row,state.data.createdAt,reactionIndex++,message]);
          if(!decisions.has(key))throw new ImmunityDecisionNeeded(key,{reaction:true,target:state.data.name,status:message,reasons:[]});
          return decisions.get(key)!;
        };
        const passive=(state:NonNullable<typeof actor>,event:Parameters<typeof runPassives>[1],before?:CharacterData)=>{
          state.next=runPassives(state.next,event,{before,ask:reaction(state),announce:message=>pending.push({
            row:{...state.data,id:state.row},secret:!!entry.private||state.data.status==='unknown',message
          })});
        };
        const fire=(state:NonNullable<typeof actor>,event:StatusEvent,eligible?:CharacterData['statuses'],secret=false)=>{
          state.next=runStatusEvent(state.next,event,{die,eligible,ask:reaction(state),announce:message=>pending.push({
            row:{...state.data,id:state.row},secret:secret||entry.private||state.data.status==='unknown',message
          })});
        };
        const initiatives=new Map<string,NonNullable<Receipt['initiative']>>();
        const defeated=new Map<string,BattleStatus>();
        const downs=new Map<string,NonNullable<Receipt['down']>>();
        const rowPatches=new Map<string,import('firebase/firestore').DocumentData>();
        const applied:string[]=[],details:string[]=[];
        const checkFor=(state:NonNullable<Awaited<ReturnType<typeof load>>>)=>
          immunityCheck(decisions,state.row+'-'+state.data.createdAt,state.data.name);
        let index=0;
        const die=()=>{const i=index++;return rolls[i]??(rolls[i]=Math.floor(Math.random()*20)+1)};
        if(reversing){
          for(const before of previous){
            const state=(await load(before.row))!;
            if(state.data.createdAt!==before.createdAt)throw Error('Hedef değişti.');
            state.next=reverseEffects(state.character,before);
            const patch:Record<string,unknown>={};
            if(before.initiative){
              if(JSON.stringify(state.data.initiative)!==JSON.stringify(before.initiative.after))throw Error('Initiative sonradan değişti.');
              patch.initiative=before.initiative.before;
            }
            if(before.defeated){
              if(state.data.status!=='defeated')throw Error('Hedefin durumu sonradan değişti.');
              patch.status=before.defeated;
            }
            if(before.down){
              if(state.data.status!=='downed'||JSON.stringify(state.data.death)!==JSON.stringify(before.down.after))throw Error('Death save sonradan değişti.');
              patch.status=before.down.before;patch.death=before.down.death||deleteField();
            }
            if(Object.keys(patch).length)rowPatches.set(state.row,patch);
          }
          const deps=await Promise.all((receipt?.children||[]).map((child:{id:string;private:boolean})=>tx.get(doc(results(id,child.private),child.id))));
          for(const child of deps){
            if(child.data()?.applied||child.data()?.proposal||child.data()?.queued)throw Error('Önce bağlı sohbet sonucunu geri al veya öneriyi reddet.');
            if(child.exists())removeChildren.push(child.ref);
          }
        }
        if(reroll){
          if(!actor)throw Error('Zar sahibi artık savaşta değil.');
          const key=source==='item'?rerollSources(actor.next).find(s=>s.key.startsWith('item:')&&s.count>0)?.key||'':source;
          const experimentAction=record.replay?.cast?.action;
          const paid=payReroll(actor.next,key,experimentAction?.experiment,experimentResult(experimentAction,record.replay?.rolls[0]?.value));
          const consequence=replayConsequences(paid,record.replay,replay!,checkFor(actor));
          actor.next=consequence.next;
          record.replay={...record.replay,state:consequence.state};
          if(consequence.reason)replay!.text+=' · '+consequence.reason;
          if(key.startsWith('item:')&&replay?.nat1){
            const stamp=actor.data.createdAt;
            pending.push({row:{...actor.data,id:actor.row},secret:actor.data.status==='unknown',message:{title:'Ferferie · Doğal 1',text:'DM · Downed ve 1 başarısız death save uygula',groups:[{label:'Düşme',limit:1,fixed:{row:actor.row,stamp,sourceStamp:stamp},effects:[{kind:'status',mechanic:'ferferie',status:{name:'Downed'}}]}]}});
          }
          for(const state of cache.values())bases.set(state.row,state.next);
        }
        const unlock=reversing?receipt?.locked as string|undefined:undefined;
        let lock:string|undefined;
        const messageRef=(key:string)=>doc(results(id,entry.private),key);
        if(unlock){
          const old=(await tx.get(messageRef(unlock))).data();
          if(old?.applied!=='🔒 '+record.title||old.queued)throw Error('Bağlı büyü değişti.');
        }
        const linkSource=async(c:Selection,allowSelf=false)=>{
          const source=c.sourceMessage;
          if(!source||source.id===entry.id)throw Error('Sohbetten bir büyü seç.');
          const original=(await tx.get(messageRef(source.id))).data();
          if(!original||original.queued||original.proposal||(source.id!==unlock&&(original.applied||original.revision!==source.revision)))throw Error('Büyü değişti veya zaten uygulandı.');
          const caster=await load(original.row);
          if(!caster||!allowSelf&&caster===actor||original.sourceStamp&&original.sourceStamp!==caster.data.createdAt||remote&&caster.data.status==='unknown')throw Error('Büyü sahibi değişti.');
          return original;
        };
        const thrown=groups?.[0]?.throwLink;
        if(ids.length&&thrown){
          const captured=actor?.next.statuses?.find(s=>s.id===thrown.id&&tagged(s,'Captured Spell')&&s.battleId===id);
          if(!actor||actor.data.createdAt!==thrown.stamp||!captured)throw Error('Yakalanan büyü artık yok.');
          actor.next=spendCombat(without(actor.next,captured),2);
          details.push('Fırlat · −2 AP');
        }
        if(ids.length&&groups[0]?.effects[0].mechanic==='grenade'){
          if(!actor)throw Error('Kaynak artık savaşta değil.');
          const lowest=lowestRoll(ids,die);
          for(const {row,score} of lowest.log){
            const state=(await load(row))!;
            if(remote&&state.data.status==='unknown')throw Error('Gizli hedef.');
            const line=state.data.name+' '+score;
            details.push(line);
            if(entry.private||state.data.status!=='unknown')applied.push(line);
          }
          const {row,data}=cache.get(lowest.row)!;
          pending.push({row:{...actor.data,id:actor.row},secret:entry.private||data.status==='unknown'||actor.data.status==='unknown',
            message:{title:'Apocryphal Sin Grenade · En düşük d100',text:data.name+' · DM kül etkisini onaylar.',
              groups:[{label:data.name,limit:1,fixed:{row,stamp:data.createdAt,sourceStamp:actor.data.createdAt},
                effects:[{kind:'status',mechanic:'ashes',status:{name:'Kül',tags:['Ash','Debuff']}}]}]}});
        }
        if(ids.length&&actor&&groups[0].effects[0].mechanic==='cbs'){
          if(ids.length>2)throw Error('En fazla iki hedef seç.');
          const prior=actor.next.statuses?.find(s=>s.tags?.includes('CBS Source')&&s.battleId===id);
          for(const old of prior?.linkedRows||[]){
            const former=await load(old,true);
            if(former)former.next={...former.next,statuses:former.next.statuses?.filter(s=>!(tagged(s,'CBS')&&s.sourceRow===actor.row&&s.sourceStamp===actor.data.createdAt&&s.battleId===id))};
          }
          actor.next={...actor.next,statuses:[...(actor.next.statuses||[]).filter(s=>s!==prior),classifyStatus({
            id:crypto.randomUUID(),name:'C.B.S. · Takip',description:'İşaretli bir düşman Reaction kullandığında +1 Reaction.',active:true,tags:['CBS Source'],battleId:id,linkedRows:ids,effects:[],durationType:'battle',duration:'1',durationEndBehavior:'delete'},systemFor(actor.next)?.statusRules)]};
        }
        for(const row of ids){
          const target=(await load(row))!;
          const {data}=target;
          if(remote&&data.status==='unknown')throw Error('Gizli hedef.');
          if(reroll&&receipt?.targets?.[row]!==data.createdAt)throw Error('Hedef değişti.');
          const i=choices.findIndex(c=>c.targets.includes(row)),choice=choices[i];
          let ops=structuredClone(choice.combo?groups[i].combo!:groups[i].effects);
          if(ops.some(o=>o.mechanic==='equipmentFailure')&&target!==actor)throw Error('Kontrol yalnızca kullanıcıya uygulanır.');
          if(ops.some(o=>o.reaction)&&target!==actor&&has(target.next.statuses,'Sandevistan')&&actor?.data.relations?.[row]!=='ally')throw Error('Sandevistan · Bu hedefe karşı Reaction kullanılamaz.');
          const fixed=groups[i].fixed;
          if(fixed&&(!actor||actor.data.createdAt!==fixed.sourceStamp||row!==fixed.row||target.data.createdAt!==fixed.stamp))throw Error('Bağlı hedef veya kaynak değişmiş.');
          const commandFatal=choice.commandFatal?.includes(row);
          const cleanseChoice=choice.cleanse?.find(s=>s.row===row);
          const scorchMultiplier=choice.scorch?.find(s=>s.row===row)?.multiplier;
          const decision=choice.shields?.find(s=>s.row===row);
          const shield=ops.some(op=>op.spell)&&target.next.statuses?.find(s=>tagged(s,'Spell Shield'));
          if(remote&&shield&&decision?.shieldId==='visible')decision.shieldId=shield.id;
          if((shield?shield.id:undefined)!==decision?.shieldId)throw Error(data.name+' · Spell Shield değişti. Hedefi ve kalkan kararını kontrol et.');
          const blocked=decision?.decision==='spend';
          const mechanic=blocked?undefined:ops[0].mechanic;
          if(!blocked&&ops.some(op=>op.mechanic==='cleanse')){
            if(!cleanseChoice)throw Error(data.name+' · Kaldırılacak statüleri onayla.');
            if(cleanseChoice.statusIds.some(id=>!target.next.statuses?.some(s=>s.id===id&&s.removal?.cleanse!==false)))throw Error(data.name+' · Statü listesi değişti. Seçimini tekrar kontrol et.');
          }
          const who=actor?.row;
          const actorStats=actor?buildCharacterFormulaContext(actor.next):{};
          const actorStatus=actor?.next.statuses||[];
          if(mechanic==='idealSelf'&&ops[0].status&&choice.ideal){
            const mods:Record<string,number>={};
            for(const key of choice.ideal)mods[key+'_mod']=(mods[key+'_mod']||0)+1;
            ops[0].status.modifiers=mods;
            ops[0].status.description=choice.ideal.join(' +1 · ').toUpperCase()+' +1 · Long Rest’e kadar';
          }
          const carried=mechanic==='carryBurden'?lastHit(target.next):undefined;
          if(mechanic==='carryBurden'&&(!actor||target===actor))throw Error('Başka bir hedef seç.');
          const beforeStatuses=target.next.statuses||[];
          const beforeHp=combatSnapshot(target.next).vitals.hp.current;
          if(mechanic==='grenade')continue;
          const visible=data.status!=='unknown'||entry.private;
          if((mechanic==='doubt'||mechanic==='confidence'||mechanic==='hunger')&&!has(target.next.statuses,'Untouchable')){
            if(!actor||mechanic==='hunger'&&actor!==target)throw Error('Zar sahibini kontrol et.');
            const original=await linkSource(choice,true);
            if(original.row!==row||!original.replay?.rolls?.some((r:{expression?:string})=>r.expression))
              throw Error('Seçilen hedefin bir zarını bağla.');
            lock=choice.sourceMessage!.id;
            if(mechanic!=='hunger'){
              const updated=replayMessage(original.replay,()=>{const i=cursor++;return replayDice[i]??(replayDice[i]=replayRandom())},mechanic);
              if(updated.groups&&!validGroups(updated.groups))throw Error('Zar sonucu doğrulanamadı.');
              pending.push({row:{...data,id:row},secret:entry.private||!visible,message:{
                title:record.title+' · '+original.title,text:updated.comparisonText+' · '+updated.text,
                groups:updated.groups
              }});
              applied.push(visible?data.name+' · '+updated.comparisonText:'Gizli hedef');
            }else applied.push('Hunger · Zar başarısız sayıldı');
            details.push(applied.at(-1)!);continue;
          }
          const decisionsForRow=choice.decisions?.find(d=>d.row===row);
          if(!blocked&&!groups[i].resumed&&actor&&actor!==target&&hasPlague(target.next)&&mentalThreat(ops,systemFor(target.next)?.statusRules)){
            const msg=plagueMessage({row:actor.row,stamp:actor.data.createdAt,effects:ops});
            msg.text=actor.data.name+' · '+record.title+' · '+msg.text;
            pending.push({row:{...data,id:row},secret:entry.private||actor.data.status==='unknown'||data.status==='unknown',message:msg});
            applied.push(visible?data.name+' · Schizophrenic Plague kararı bekliyor':'Gizli hedef');
            continue;
          }
          if(mechanic==='plague'){
            if(!actor||actor===target||!hasPlague(actor.next)||!choice.casterClass)throw Error('Büyü sahibini ve sınıfını seç.');
            const attempt=groups[i].attempt;
            if(attempt&&(row!==attempt.row||data.createdAt!==attempt.stamp))throw Error('Büyünün asıl sahibini seç.');
            const score=choice.casterClass==='wizard'?ability(target.next,'int',die):undefined;
            if(score!==undefined)target.next=consumeArmed(target.next);
            const success=choice.casterClass==='other'||(score!==undefined&&score>=20);
            const line=(score===undefined?'':'INT '+score+' / 20 · ')+(success?'Büyü geçerli':'Büyü başarısız');
            if(visible)applied.push(line);
            if(success){
              if(attempt){
                pending.push({row:{...data,id:row},secret:entry.private||data.status==='unknown'||actor.data.status==='unknown',
                  message:{title:'Schizophrenic Plague · Büyüyü uygula',text:actor.data.name+' · '+line,
                    groups:[{label:actor.data.name,limit:1,resumed:true,fixed:{row:actor.row,stamp:actor.data.createdAt,sourceStamp:data.createdAt},effects:attempt.effects}]}});
              }
              applied.push(visible?data.name:'Gizli hedef');continue;
            }
            const plague=actor.next.spells?.find(s=>!s.locked&&s.passive==='schizophrenicPlague');
            ops=[{kind:'damage',type:'Psychic',amount:sourceDamage(actor.next,actorStats,plague?.passiveDamage??{stat:'wis'},1,plague)}];
          }
          if(mechanic==='concentrationCheck'){
            if(!fixed)throw Error('Bağlı büyü sahibi eksik.');
            if(choice.skip){applied.push(data.name+' · Konsantrasyon yok');continue;}
            const score=d20Check(target.next,'wis',buildCharacterFormulaContext(target.next).wis_mod||0,die,'disadv');
            target.next=consumeArmed(target.next);
            const line=data.name+' · Dezavantajlı WIS '+score+' / 18 · '+(score>=18?'Konsantrasyon sürüyor':'Konsantrasyon bozuldu · DM büyüyü kapatır');
            details.push(line);applied.push(line);continue;
          }
          if(mechanic==='temptingRay'){
            if(decisionsForRow?.beam===false)ops=[];
            if(decisionsForRow?.pull)ops.push({kind:'status',spell:true,level:4,status:{name:'Tempting Ray · Çekim',description:'Işına doğru çekilirsin. Yürüme maliyeti iki kat.',tags:['Ray Pull','Debuff','Magic'],rounds:1}});
            if(!ops.length)throw Error('Her hedef için ışın veya çekim seç.');
          }
          if(mechanic==='sigil'){
            if(!decisionsForRow||typeof decisionsForRow.longLook!=='boolean')throw Error('Her hedefin bakış süresini seç.');
            const advantage=decisionsForRow.advantage??sigilAdvantage(target.next);
            if(decisionsForRow.longLook){
              const score=d20Check(target.next,'wis',buildCharacterFormulaContext(target.next).wis_mod||0,die,advantage?'adv':'normal');
              target.next=consumeArmed(target.next);
              const line=(advantage?'Avantajlı ':'')+'WIS '+score+' / 20';
              details.push(data.name+' · '+line);
              if(score>=20){applied.push(visible?data.name+' · '+line+' · Direndi':'Gizli hedef');continue;}
              if(visible)applied.push(line);
            }
          }
          if(choice.skip&&fixed&&['ashes','silenceCheck','killCheck','poxRenew','dispel'].includes(mechanic||'')){
            if(mechanic==='poxRenew'){
              const token=actorStatus.find(s=>s.id===fixed.link&&tagged(s,'Pox Renewal'));
              if(actor&&token)actor.next=without(actor.next,token);
            }
            applied.push(data.name+(mechanic==='silenceCheck'?' · Kurtuldu':' · Atlandı'));continue;
          }
          if(mechanic==='intercept'){
            if(!actor||actor!==target)throw Error('Mühür sahibini seç.');
            const original=await linkSource(choice);
            if(!validGroups(original.groups)||!incoming(original.groups,true))throw Error('Bekleyen bir projectile büyü seç.');
            const shot=interceptShot(actor.next,groups[i].token,choice.itemId);
            actor.next=shot.sheet;
            lock=choice.sourceMessage!.id;
            const text=original.title+' · Havada vuruldu · '+shot.name+' −1';
            details.push(text);applied.push(text);continue;
          }
          if(mechanic==='coilBlock'){
            if(!actor||actor!==target||!gearPower(actor.next,'coils'))throw Error('I.E.C. için aktif kol zırhı gerekir.');
            const original=await linkSource(choice);
            if(!validGroups(original.groups)||!incoming(original.groups,true))throw Error('Gelen büyüyü seç.');
            lock=choice.sourceMessage!.id;
            applied.push(original.title+' · Durduruldu');continue;
          }
          if(mechanic==='countermelody'){
            if(!actor||actor===target)throw Error('Karşı büyüyü yapan rakibi seç.');
            const values=buildCharacterFormulaContext(target.next);
            const best=['cha','int','wis'].sort((a,b)=>(values[b+'_mod']||0)-(values[a+'_mod']||0))[0];
            const score=ability(target.next,best,die);
            target.next=consumeArmed(target.next);
            if(choice.sourceMessage){
              const original=await linkSource(choice);
              if(original.row!==row||!/counter\s*spell/i.test(original.title))throw Error('Rakibin Counterspell kaydını seç.');
            }
            const win=ops[0].amount!>score;
            if(win)lock=choice.sourceMessage?.id;
            const line=data.name+' · '+ops[0].amount+' / '+best.toUpperCase()+' '+score+' · Counterspell '+(win?'engellendi':'geçerli');
            applied.push(data.status==='unknown'&&!entry.private?'Gizli hedef':line);details.push(line);continue;
          }
          if(mechanic==='catcher'&&ops[0].status?.capture==='throw'){
            if(!actor||actor!==target)throw Error('Kendini seç.');
            const original=await linkSource(choice);
            if(!validGroups(original.groups)||!incoming(original.groups))throw Error('Uygulanmamış 1–4. seviye büyü seç.');
            lock=choice.sourceMessage!.id;
            ops[0].status={name:'Yakalandı · '+original.title.slice(0,80),description:'Sohbetten 2 AP ile fırlat.',tags:['Captured Spell']};
          }
          if(mechanic==='ashes'){
            if(!fixed||data.status==='unknown'||data.status==='defeated')throw Error('Kül için görünür bir hedef gerekli.');
            defeated.set(row,data.status);
            target.next=editVital(target.next,{field:'hp',input:'0',direct:true},'');
            fire(target,'death');
            if(actor&&actor!==target)fire(actor,'kill');
            applied.push(data.name+' · HP 0 · Defeated');continue;
          }
          if(mechanic==='catcher'&&ops[0].status?.capture==='store'&&choice.stored===0&&actor===target){
            applied.push(data.name+' · Hasar depolanmadı');continue;
          }
          if(mechanic==='poxRenew'){
            const token=actorStatus.find(s=>s.id===fixed?.link&&tagged(s,'Pox Renewal'));
            if(!token||!actor||actor!==target||has(actorStatus,'Pox-Seer'))throw Error('Uzatma fırsatı sona erdi.');
            const renewed=renewVision(actor.next,token);
            actor.next=renewed.sheet;
            pending.push({row:{...data,id:row},secret:entry.private||data.status==='unknown',message:renewed.message});
            applied.push(data.name+' · +1 tur · −'+renewed.cost+' HP');continue;
          }
          if(mechanic==='killCheck'){
            const active=actorStatus.find(s=>s.id===fixed?.link&&tagged(s,'Tools of Banishment'));
            if(!actor||!active||beforeHp>0||!target.next.tags?.includes('Kanıbozuk'))throw Error('Öldürme koşulları artık geçerli değil.');
            actor.next={...actor.next,statuses:actorStatus.map(s=>s===active?{...s,duration:'3'}:s)};
            applied.push(data.name+' · Tools of Banishment 3 tura yenilendi');continue;
          }
          if(mechanic==='dispel'){
            if(!fixed||!target.next.statuses?.some(s=>s.id===choice.statusId&&dispellable(s)))throw Error('Aktif bir 1–3. seviye büyü seç.');
          }
          if(mechanic==='coils')ops=[];
          if(mechanic==='velocis'){
            if(!actor||actor===target||!gearPower(actor.next,'velocis'))throw Error('Velocis için başka hedef ve aktif silah gerekli.');
            if(ops[0].kind==='damage')ops.push({kind:'status',onHit:true,status:{name:'Velocis · Saplı',tags:['Velocis']}});
          }
          if(mechanic==='spear'){
            const embedded=target.next.statuses?.find(s=>s.id===fixed?.link&&s.sourceRow===who&&s.battleId===id&&tagged(s,'Velocis'));
            if(!actor||!embedded||target===actor)throw Error('Mızrak artık saplı değil.');
            const step=useSpear(actor.next,target.next,embedded,choice,ops[0].amount||0,die);
            actor.next=step.actor;target.next=step.target;ops=step.ops;
            details.push(step.note);applied.push(step.note);
          }
          if(mechanic==='cbs'&&(!actor||actor===target||!gearPower(actor.next,'cbs')))throw Error('C.B.S. aktif olmalı ve düşman seçilmeli.');
          if(mechanic==='ferferie'){
            if(!fixed||!actor||row!==who||data.status==='unknown'||data.status==='defeated')throw Error('Geçersiz düşme kaydı.');
            const death=data.death||initialDeath(target.next);
            const after={...death,failures:Math.min(3,death.failures+1)};
            downs.set(row,{before:data.status,death:data.death,after});
            target.next=deathBars(target.next,after);
            applied.push(data.name+' · Downed · +1 başarısızlık');continue;
          }
          if(mechanic==='pull'){
            const link=target.next.statuses?.find(s=>s.id===fixed?.link&&s.sourceRow===who&&s.battleId===id&&tagged(s,'Grappled'));
            if(!link)throw Error('Kanca artık bağlı değil.');
            target.next={...target.next,statuses:target.next.statuses?.filter(s=>s!==link)};
            if(choice.skip){applied.push(data.name+' · Kanca bırakıldı');continue}
          }
          if(mechanic==='sibbir'){
            if(!fixed||!actor||!gearPower(actor.next,'sibbir'))throw Error('Eldiven aktif değil.');
            if(choice.skip){applied.push('Terror of Sibbir atlandı');continue;}
            const item=sibbirItems(target.next).find(i=>i.id===choice.itemId);
            if(!item)throw Error('Uygun bir büyülü eşya seç.');
            ops[0].status={...ops[0].status!,name:'Terror of Sibbir · '+item.name,description:'Eşya savaş sonuna kadar devre dışı. Büyü için WIS 18+ gerekir.'};
          }
          if(mechanic==='wayfinderPulse'&&(!actor||!has(actorStatus,'Wayfinder')||!gearPower(actor.next,'wayfinder')||who===row))throw Error('Yüzüğün ışığı aktif olmalı ve başka bir hedef seçilmeli.');
          if(mechanic==='ilgen'){
            if(!actor||actor.row===row)throw Error('Ilgen için başka hedefler seç.');
            const roll=(state:typeof actor,caster:boolean)=>{
              if(!initiatives.has(state.row)){
                const after=ilgenInitiative(state.next,caster,die);
                state.next=consumeArmed(state.next);
                initiatives.set(state.row,{before:state.data.initiative,after});
              }
              return initiatives.get(state.row)!.after!.total;
            };
            const dc=roll(actor,true),score=roll(target,false);
            const title=data.name+' '+score+' / '+actor.data.name+' '+dc+(score<dc?' · Zincirlendi':' · Kurtuldu');
            details.push(title);applied.push(data.status==='unknown'&&!entry.private?'Gizli hedef':title);
            if(score>=dc)continue;
          }
          if(mechanic==='fieldHit'){
            if(!actor||row!==who)throw Error('Alan hasarı büyüyü deneyen kişiye uygulanır.');
            const field=actorStatus.find(s=>tagged(s,'Anti Magic')&&s.battleId===id);
            const caster=field?.sourceRow?await load(field.sourceRow,true):undefined;
            if(!caster||caster.data.createdAt!==field?.sourceStamp)throw Error('Alan bağlantısı sona erdi. Alan hasarını kaynak karakterden uygula.');
            const fieldSpell=caster.next.spells?.find(s=>s.actions?.some(a=>a.macros?.some(m=>m.damage?.field)));
            const fieldDamage=fieldSpell?.actions?.flatMap(a=>a.macros||[]).find(m=>m.damage?.field)?.damage;
            const base=sourceDamage(caster.next,buildCharacterFormulaContext(caster.next),fieldDamage??{stat:'int',ap:3,effect:5},3,fieldSpell);
            const sound=instrumentEffects((caster.next.inventory||[]).filter(i=>!gearDisabled(i,caster.next.statuses))).bonus?Math.floor(base/2):0;
            Object.assign(ops[0],{amount:base+sound,soundBonus:sound,type:'Magic'});
          }
          if(!blocked&&ops.some(op=>op.redirect)){
            if(!actor||actor.data.createdAt!==ops[0].protectorStamp)throw Error('Koruyucu artık savaşta değil.');
            if(row!==who){
              const ap=combatSnapshot(actor.next).ap.reaction.current;
              if(ap<1)throw Error('Koruyucu için 1 Reaction AP gerekli.');
              actor.next=setBattleAp(actor.next,'reaction',ap-1);
              details.push(actor.data.name+' −1 Reaction AP');
              const rewarded=new Set<string>();
              for(const s of cbsLinks(actor.next,id)){
                if(rewarded.has(s.sourceRow!))continue;
                const owner=await load(s.sourceRow!,true);
                if(!owner||owner===actor||owner.data.createdAt!==s.sourceStamp)continue;
                const next=rewardReaction(owner.next);
                if(next===owner.next)continue;
                owner.next=next;rewarded.add(owner.row);
                if(owner.data.status!=='unknown'||entry.private)applied.push(owner.data.name+' · C.B.S. +1 Reaction AP');
              }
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
          const whipHeal=mechanic==='loveWhip'&&actor&&actor!==target&&whipTarget(actor.next,target.next)?ops[0].whipHeal:undefined;
          const priorSheet=target.next;
          if(ops.some(o=>o.spell))passive(target,'targeted');
          const result=applyEffects(target.next,ops,die,{
            askReaction:reaction(target),
            appliedBy:entry.private||actor?.data.status==='unknown'?{action:'Gizli kaynak'}:
              {actor:actor?.data.name??record.name,action:record.title,round:encounter?.round},
            rear:decisionsForRow?.rear,cloak:decisionsForRow?.cloak,whipHeal,checkImmunity:checkFor(target),commandFatal,cleanseIds:mechanic==='dispel'?[choice.statusId!]:cleanseChoice?.statusIds,scorchMultiplier,shieldDecision:decision?.decision,battle:id,row:who,stamp:actor?.data.createdAt,age:choice.age,willing:choice.willing,extreme:choice.extreme,
            actorSheet:actor?.next,actorValues:actorStats,actorMod:actorStats.int_mod,actorLevel:actorStats.level,projectileName:entry.title,actorTags:actor?.next.tags,actorStatuses:effective,target:row,
            ally:target.next.statuses?.some(s=>tagged(s,'Project Analysis')&&s.sourceRow&&actor?.data.relations?.[s.sourceRow]==='ally')});
          target.next=absorb(result.sheet,result.spellDamageLevel,result.notices);
          if(result.statuses.length)passive(target,'status');
          if(result.saves)passive(target,'save');
          if(actor&&result.damageDealt>0)passive(actor,'deal-damage');
          passive(target,'threshold',priorSheet);
          const trigger=(state:typeof target,event:'hit'|'critical'|'threshold')=>{
            const receiver={...target.next};
            let bonus=0;
            state.next=runTalents(state.next,event,{before:priorSheet,target:state===target?undefined:receiver,ask:reaction(state),
              announce:message=>pending.push({row:{...state.data,id:state.row},secret:!!entry.private||data.status==='unknown'||state.data.status==='unknown',message}),
              damage:amount=>{bonus+=amount}});
            if(state!==target)target.next=receiver;
            if(bonus>0)target.next=applyEffects(target.next,[{kind:'damage',amount:bonus}],die,{battle:id}).sheet;
          };
          if(actor&&result.hit){
            trigger(actor,'hit');
            if(ops.some(o=>o.forcedCritical||o.natural===20))trigger(actor,'critical');
          }
          trigger(target,'threshold');
          if(result.dispelled.length)fire(target,'dispel',result.dispelled);
          if(result.damageDealt>0)fire(target,'damage',beforeStatuses);
          if(result.restored>0)fire(target,'heal',beforeStatuses);
          if(actor&&result.hit)fire(actor,'hit',actorStatus,data.status==='unknown');
          if(actor&&carried&&!lastHit(target.next)){
            const loss=applyEffects(actor.next,[{kind:'damage',mechanic:'transferredLoss',amount:carried.armor+carried.hp}],die,{battle:id});
            actor.next=loss.sheet;result.summary+=' · '+actor.data.name+' · '+loss.summary;
          }
          const effect=result.statuses[0],upkeep=ops[0]?.status?.upkeep;
          if(actor&&effect&&(upkeep||mechanic&&['extraCombat','extraMovement','extraReaction'].includes(mechanic))){
            if(upkeep&&actor===target&&ops[0].status?.tags?.some(t=>contests.some(k=>k===t)))throw Error('Karşılıklı zar için başka bir hedef seç.');
            const holder=upkeep?actor:encounter?.turnId?await load(encounter.turnId):undefined;
            if(!holder)throw Error('Extra Turn için önce savaşı başlat.');
            const link={target:row,stamp:data.createdAt,effect};
            holder.next={...holder.next,statuses:[...holder.next.statuses||[],{
              id:crypto.randomUUID(),battleId:id,name:ops[0].status!.name,description:'Savaş takibi',effects:[],
              removal:{dispel:false,cleanse:false},
              duration:'1',durationType:'battle',durationEndBehavior:'delete',hidden:true,active:true,
              ...(upkeep?{sustain:{...link,ap:upkeep}}:{extraTurn:{...link,type:mechanic==='extraCombat'?'combat' as const:mechanic==='extraMovement'?'movement' as const:'reaction' as const}})
            }]};
          }
          if(actor&&result.damageDealt>0)actor.next=revealMist(actor.next);
          if(mechanic==='catcher'&&lock&&result.statuses.length&&actor){
            const original=(await tx.get(messageRef(lock))).data()!;
            const captured=structuredClone(original.groups) as EventGroup[];
            captured[0].throwLink={id:result.statuses[0],stamp:data.createdAt};
            pending.push({row:{...data,id:row},secret:entry.private||data.status==='unknown',message:{title:'Fırlat · '+original.title,text:'2 AP · Susturulurken de kullanılabilir · '+original.text,groups:captured}});
          }
          if(mechanic==='catcher'&&lock&&!result.statuses.length)throw Error('Büyü yakalanamadı.');
          if(mechanic==='sibbir'&&result.statuses.length){
            target.next={...target.next,statuses:target.next.statuses?.map(s=>result.statuses.includes(s.id)?{...s,disabledItemId:choice.itemId}:s)};
          }
          if(actor&&who!==row){
            const follow=(title:string,text:string,op:Operation,link?:string)=>{
              const secret=entry.private||actor.data.status==='unknown'||data.status==='unknown';
              pending.push({row:{...actor.data,id:actor.row},secret,message:{title,text:data.name+' · '+text,groups:[{label:data.name,limit:1,fixed:{row,stamp:data.createdAt,sourceStamp:actor.data.createdAt,link},effects:[op]}]}});
            };
            if(mechanic==='plague')follow('Schizophrenic Plague · Konsantrasyon','Aktif konsantrasyon varsa dezavantajlı WIS 18+.',
              {kind:'status',mechanic:'concentrationCheck',status:{name:'Konsantrasyon kontrolü'}});
            if(mechanic==='performative'&&result.hit)follow('Performative Fighter · Silence','DM · DC 10 kontrolü başarısızsa 1 tur Silence uygula.',
              {kind:'status',mechanic:'silenceCheck',status:{name:'Silence',rounds:1,tags:['Silence','Debuff']}});
            if(mechanic==='velocis'||mechanic==='spear'){
              const embedded=target.next.statuses?.find(s=>tagged(s,'Velocis')&&(mechanic==='spear'?s.id===fixed?.link:result.statuses.includes(s.id)));
              if(embedded){
                const amount=mechanic==='spear'?groups[i].effects[0].amount:Math.floor(result.damageDealt/2);
                const open=tagged(embedded,'Velocis Open');
                follow('AA Velocis Spear',open?'Açık · Enjekte et, çıkar veya bırak':'Saplı · Aktifleştir veya enjekte et',
                  {kind:'status',mechanic:'spear',amount,status:{name:'Velocis',tags:open?['Velocis Open']:['Velocis']}},embedded.id);
              }
            }
            if(!blocked&&ops.some(op=>op.attack!==undefined)&&has(actorStatus,'Disguise')){
              const mine=ability(actor.next,'dex',die),other=ability(target.next,'dex',die);
              actor.next=consumeArmed(actor.next);target.next=consumeArmed(target.next);
              if(mine<other)actor.next={...actor.next,statuses:actor.next.statuses?.filter(s=>!tagged(s,'Disguise'))};
              result.notices.push('Disguise · DEX '+mine+' / '+other+(mine<other?' · Bozuldu':' · Sürüyor'));
            }
            if((result.hit&&mechanic==='coilShot'||mechanic==='coils')&&gearPower(actor.next,'coils')){
              const score=ability(target.next,'wis',die);
              target.next=consumeArmed(target.next);
              result.notices.push('I.E.C. · WIS '+score+' / DC 20 · '+(score>=20?'Kurtuldu':'Başarısız'));
              if(score<20)follow('I.E.C. · Büyü kapat','Seviye 3 veya altı aktif bir büyü seç.',
                {kind:'status',mechanic:'dispel',status:{name:'I.E.C.'}});
            }
            const tools=actorStatus.find(s=>tagged(s,'Tools of Banishment'));
            if(tools&&target.next.tags?.includes('Kanıbozuk')&&beforeHp>0&&combatSnapshot(target.next).vitals.hp.current<=0)
              follow('Tools of Banishment','DM · Öldürme gerçekleştiyse süreyi 3 tura yenile.',
                {kind:'status',mechanic:'killCheck',status:{name:'Süreyi yenile'}},tools.id);
            const base=nextBlade(mechanic);
            if(base&&result.qualifyingHit){
              pending.push({row:{...actor.data,id:actor.row},secret:entry.private||actor.data.status==='unknown'||data.status==='unknown',
                message:{title:'Vordigor · Klon',text:'Klon gücü %'+(base*2)+' · Kendini veya rastgele seçtiğin dostu işaretle.',
                  groups:[{label:'Kılıcı alan',limit:1,effects:[{kind:'status',mechanic:'bladeClone',amount:base,status:{name:'Vordigor · Klon'}}]}]}});
            }
            if(result.qualifyingHit&&gearPower(actor.next,'sibbir'))follow('Terror of Sibbir','Zemine temas varsa seviye 5 veya altı büyülü bir eşyayı sustur.',{kind:'status',mechanic:'sibbir',status:{name:'Terror of Sibbir',tags:['Equipment','Sibbir','Debuff']}});
            if(mechanic==='grapple'&&result.statuses.length){
              const amount=linkedDamage(actor.next,actorStats,'pull','dex',2);
              follow('Grappling Launcher · Çek','Çek · '+amount+' kesme hasarı veya kancayı bırak',{kind:'damage',type:'Slash',amount,mechanic:'pull'},result.statuses[0]);
            }
          }
          for(const old of result.removed)if(tagged(old,'Polymorph')&&old.sourceRow&&old.battleId===id){
            const owner=await load(old.sourceRow,true);
            if(owner&&owner.data.createdAt===old.sourceStamp){
              owner.next={...owner.next,statuses:owner.next.statuses?.flatMap(s=>{
                if(!tagged(s,'Concentration')||s.battleId!==id||!s.linkedRows?.includes(row))return [s];
                const linkedRows=s.linkedRows.filter(key=>key!==row);
                return linkedRows.length?[{...s,linkedRows,name:'Forced Therianthropy · Bağ ×'+linkedRows.length}]:[];
              })};
            }
          }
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
            if(result.biteBacklash)extras.push({kind:'damage',mechanic:'boilingBlood',amount:result.biteBacklash});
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
                classifyStatus({id:crypto.randomUUID(),folderId:null,name:link==='Shield Owner'?'Spell Shield · '+protectedName:'Forced Therianthropy · Bağ ×'+linkedRows.length,
                description:link==='Shield Owner'?protectedName+' korunuyor. Yeni kalkan önceki korumayı kaldırır.':'Bağlı hedefler',active:true,durationEndBehavior:'delete',
                tags:[link],battleId:id,linkedRows,effects:[],duration:'1',durationType:link==='Shield Owner'?'long-rest':'battle'},systemFor(actor.next)?.statusRules)]};
            }
          }
          details.push(data.name+' · '+result.summary);
          if(mechanic==='ilgen'&&!result.prevented.length)continue;
          const commandResult=mechanic==='command'&&!result.prevented.length?(' · '+(result.statuses.length?'Diz çöktü':result.summary.includes('Uygun hedef değil')?'Uygun hedef değil':'Direndi')):'';
          const alternativeResult=alternativeTargetTag(groups[i])?' · '+(choice.combo?groups[i].alternative||'Alternatif':'Normal'):'';
          applied.push(data.status==='unknown'&&!entry.private?'Gizli hedef':data.name+commandResult+(["carryBurden","mirrorcraft","devourMemory","sigil","plague","vesselExit","vesselBurst","temptingRay","blightUse","silenceCheck","spear","dispel","catcher","wayfinderPulse","grapple","pull","sibbir","tiggir"].includes(mechanic||"")?" · "+result.summary:"")+result.notices.map(n=>" · "+n).join("")+result.prevented.map(reason=>' · '+reason).join('')+(blocked?' · Spell Shield harcandı, büyü engellendi':alternativeResult+(cleanseChoice?' · '+result.removed.length+' statü kaldırıldı':'')+(scorchMultiplier?' · ×'+scorchMultiplier:'')+(shield?' · Kalkan korundu':''))+result.statusNotes.map(note=>' · '+note).join(''));
        }
        if(unlock&&unlock!==lock)tx.update(messageRef(unlock),{applied:deleteField(),revision:sdk.increment(1)});
        if(lock&&lock!==unlock)tx.update(messageRef(lock),{applied:'🔒 '+record.title,revision:sdk.increment(1)});
        for(const row of defeated.keys())tx.update(rowRef(id,row),{status:'defeated'});
        for(const child of removeChildren)tx.delete(child);
        for(const [row,patch] of rowPatches)tx.update(rowRef(id,row),patch);
        for(const [row,roll] of initiatives)tx.update(rowRef(id,row),{initiative:roll.after});
        for(const [row,down] of downs)tx.update(rowRef(id,row),{status:'downed',death:down.after});
        for(const {row,message,secret} of pending){
          const ref=doc(results(id,secret));
          tx.set(ref,{...(stripUndefinedDeep(message) as BattleMessage),title:message.title.slice(0,160),text:message.text.slice(0,240),sourceStamp:row.createdAt,row:row.id,name:row.name,author:uid,revision:0,time:serverTimestamp()});
          children.push({id:ref.id,private:secret,penalty:message.groups?.[0]?.effects[0]?.mechanic==="ferferie"});
        }
        for(const {row,data,character,next:updated,linked} of cache.values()){
          if(!undo&&(character!==updated||initiatives.has(row)||downs.has(row)||defeated.has(row)))changes.push({...makeReceipt(row,data.createdAt,bases.get(row)??character,updated),initiative:initiatives.get(row),down:downs.get(row),defeated:defeated.get(row)});
          if(character===updated)continue;
          if (linked) {
            saveVersion(tx,doc(collection(linkedRef(character.id),'versions')),character,['bars','statuses',...(character.features!==updated.features?['features']:[]),...(character.economy!==updated.economy?['economy']:[]),...(character.spells!==updated.spells?['spells']:[]),...(character.inventory!==updated.inventory?['inventory']:[]),...(reroll&&actor?.row===row?['rerolls','battleResources']:[])]);
            tx.update(linkedRef(character.id),stripUndefinedDeep({bars:updated.bars,statuses:updated.statuses,features:updated.features,economy:updated.economy,...(character.spells!==updated.spells?{spells:updated.spells}:{}),...(reroll&&actor?.row===row?{rerolls:updated.rerolls,battleResources:updated.battleResources}:{}),...(character.inventory!==updated.inventory?{inventory:updated.inventory}:{}),updatedAt:Date.now()}) as Record<string,unknown>);
            writeStats(tx,id,row,combatSnapshot(updated));
          } else writeTemporary(tx,id,row,updated);
        }
        const historyRef=doc(journal.log(id),'chat-'+entry.id);
        if(undo||!ids.length){if(record.applied)tx.set(historyRef,{undone:true},{merge:true});}
        else tx.set(historyRef,{time:serverTimestamp(),label:entry.name+' · '+entry.title,detail:details.join(' / '),payload:'',chat:{id:entry.id,private:entry.private,revision}});
        if(undo&&!Object.keys(dice).length)tx.delete(receiptRef);
        else tx.set(receiptRef,stripUndefinedDeep(undo?{attackDice:dice}:{changes,locked:lock,children:children.filter(c=>!c.penalty),choices,targets:Object.fromEntries(ids.map(row=>[row,cache.get(row)!.data.createdAt])),attackDice:dice}));
        const updatedGroups=groups.map((g:EventGroup,i:number)=>{
          const {attackResults:previousReports,...base}=g;
          return i===0&&reports.length?{...base,attackResults:reports}:base;
        });
        tx.update(ref,{...cleared,...(replay?{replay:stripUndefinedDeep(record.replay),text:('↻ '+replay.text).slice(0,240)}:{}),groups:updatedGroups.length?stripUndefinedDeep(updatedGroups):deleteField(),revision,proposal:deleteField(),applied:undo||!ids.length?deleteField():applied.join(', ')});
        if(replay)return 'Reroll · '+replay.text;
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
    readResult:async(id:string,key:string,secret:boolean)=>{
      const data=(await getDocFromServer(doc(results(id,secret),key))).data();
      if(!data?.replay||data.queued)throw Error('Sonuç artık kullanılabilir değil.');
      return {...data,id:key,private:secret} as BattleResult;
    },
    post: (id:string,uid:string,row:BattleCombatant,message:BattleMessage,operationId?:string) => log(id,uid,row,message,undefined,operationId)!,
    watchCast:(id:string,key:string,secret:boolean,receive:(event:BattleResult)=>void,fail:OnError)=>onSnapshot(doc(results(id,secret),key),{includeMetadataChanges:true},snap=>{
      if(!snap.exists()||snap.metadata.hasPendingWrites)return;
      const data=snap.data();
      receive({...data,id:key,private:secret,time:data.time?.toMillis?.()||0} as BattleResult);
    },fail),
    results: (id:string,secret:boolean,receive:(entries:BattleResult[])=>void,fail:OnError) =>
      onSnapshot(query(results(id,secret),orderBy('time','desc'),limit(60)),{includeMetadataChanges:true},snap=>{
        if (!snap.metadata.fromCache) receive(snap.docs.map(d=>{
          const data=d.data({serverTimestamps:'estimate'});
          const groups=validGroups(data.groups)?data.groups:undefined;
          const proposal=groups&&data.proposal&&validSelection(groups,data.proposal.choices)?data.proposal:undefined;
          return {id:d.id,row:data.row,name:data.name,intent:data.intent,problem:data.problem,replay:data.replay,title:typeof data.title==='string'?data.title:'',text:data.text,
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
        if (!source || !(source.userId === uid || source.controlUserIds?.includes(uid) || await managesCharacters(tx, uid)))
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
    updateVital: (id:string,uid:string,row:string,edit:VitalEdit) => {
      const ask=rememberAnswers(typeof window==='undefined'?undefined:m=>window.confirm(m));
      return journal.record(id,'field' in edit?edit.field.toUpperCase():'AC',async tx=>{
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
      const delta='field' in adjusted&&!adjusted.direct&&adjusted.field!=='ac'&&/^-\d+$/.test(adjusted.input.trim())?-Number(adjusted.input):0;
      const guard=delta>0&&'field' in adjusted&&adjusted.field==='hp'?mistGuard(character,combatSnapshot(character).vitals.hp.current,delta):undefined;
      if(delta>0&&has(character.statuses,'Mist'))throw Error('Beyaz sis · Hasar engellendi.');
      let updated=guard||editVital(character,adjusted,crypto.randomUUID());
      if(!guard&&delta>0&&'field' in adjusted)updated=rememberHit(updated,adjusted.field==='armor'?delta:0,adjusted.field==='hp'?delta:0,true);
      if(!guard&&'field' in adjusted&&!adjusted.direct){
        const healed=adjusted.field==='hp'&&/^\+\d+$/.test(adjusted.input.trim())&&Number(adjusted.input)>0;
        if(delta>0||healed)updated=runStatusEvent(updated,healed?'heal':'damage',{ask,announce:message=>log(id,uid,{...record,id:row},message,tx)});
      }
      updated=runTalents(updated,'threshold',{before:character,ask,announce:message=>log(id,uid,{...record,id:row},message,tx)});
      updated=runPassives(updated,'threshold',{before:character,ask,announce:message=>log(id,uid,{...record,id:row},message,tx)});
      if(guard)log(id,uid,{...record,id:row},{title:'Beyaz sis',text:mistText},tx);
      if (linked) {
        tx.update(linkedRef(character.id),stripUndefinedDeep({bars:updated.bars,statuses:updated.statuses,features:updated.features,economy:updated.economy,
          ...(character.spells!==updated.spells?{spells:updated.spells}:{}),inventory:updated.inventory,otherAttributes:updated.otherAttributes,updatedAt:Date.now()}) as Record<string,unknown>);
        writeStats(tx,id,row,combatSnapshot(updated));
      } else writeTemporary(tx,id,row,updated);
    })},
    saveTemporary: (id: string, uid: string, row: string, edit: SheetEdit) => journal.record(id,'Sheet',async tx => {
      await dm(tx,id,uid);
      const record = (await tx.get(rowRef(id,row))).data() as BattleCombatant | undefined;
      if (!record || (record.instance === null && record.characterId)) throw Error('Temporary combatant is unavailable.');
      const current = (await tx.get(sheetRef(id,row))).data()?.character as CharacterData | undefined;
      if (!current) throw Error('Temporary sheet is unavailable.');
      const character = applySheetEdit(current,edit);
      const sheet = temporaryCharacter(character,row,character.name);
      await observeReaction(tx,id,uid,row,sheet,current);
      writeTemporary(tx,id,row,sheet);
      tx.update(rowRef(id,row),{name:sheet.name});
      return sheet;
    }),
    async status(id: string, uid: string, row: string, status: BattleStatus, death?:DeathState, expected?:DeathState, killer?:Pick<BattleCombatant,'id'|'createdAt'>) {
      await journal.record(id,'Status', async tx => {
        const battle = await dm(tx,id,uid);
        const record=(await tx.get(rowRef(id,row))).data() as BattleCombatant;
        if(status==='defeated'&&record.status!=='defeated'){
          const combatant={...record,id:row};
          const source=await readSheet(tx,id,combatant,uid);
          const participants=[{row:combatant,source,event:'death' as StatusEvent}];
          if(killer){
            const other=(await tx.get(rowRef(id,killer.id))).data() as BattleCombatant|undefined;
            if(!other||other.createdAt!==killer.createdAt||killer.id===row)throw Error('Kaynak değişti.');
            const owner={...other,id:killer.id};
            const attacker=await readSheet(tx,id,owner,uid);
            if(!attacker.character)throw Error('On Kill için kaynak karaktere düzenleme izni gerekiyor.');
            participants.push({row:owner,source:attacker,event:'kill'});
          }
          for(const participant of participants){
            const {row:member,source,event}=participant;
            if(!source.character)continue;
            const updated=runStatusEvent(source.character,event,{announce:message=>log(id,uid,member,message,tx)});
            if(updated===source.character)continue;
            if(source.linked){writeLinkedProgress(tx,updated);writeStats(tx,id,member.id,combatSnapshot(updated))}
            else writeTemporary(tx,id,member.id,updated);
          }
        }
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
        const initial=sheet;
        const rewards={ask:rememberAnswers(ask),announce:(message:BattleMessage)=>log(id,uid,combatant,message,tx)};
        const prompts = battlePrompts(sheet.inventory || []);
        const start = !sheet.inCombat && prompts.length > 0;
        if (start) {
          if (!source.character) throw Error('Ask the sheet owner to start combat and choose equipment effects.');
          const stats = combatSnapshot(sheet);
          if (!answers) return {prompts,bars:sheet.bars || [],wis:stats.wis,modifier:stats.initiativeBonus};
          const plan = startPlan(prompts,answers,sheet.bars || [],stats.wis);
          if (!plan || plan.error) throw Error(plan?.error || 'Equipment changed. Roll again.');
          sheet=startRewards({...sheet,bars:plan.bars},rewards);
          sheet = {...sheet,inCombat:true,battleResources:plan.battle,inventory:expireFollowUps(sheet.inventory || [])};
        }
        if(source.character)sheet=startRewards(sheet,rewards);
        let index = 0;
        const resolved = mode==='auto' ? (initiativeEffects(sheet).advantage?'adv':'normal') : mode;
        const snapshot=combatSnapshot(sheet);
        const prompt=ask&&source.character?(message:string)=>{
          if(!decisions.has(message))decisions.set(message,ask(message));
          return decisions.get(message)!;
        }:undefined;
        const values=buildCharacterFormulaContext(sheet);
        const check=prepareCheck(sheet,{...values,wis_mod:values.initiative_base??values.wis_mod},'wis',snapshot.initiativeBonus,resolved,prompt);
        const {rule}=check;
        const extra=Math.sign(rule.sides)*(1+Math.floor(4*randomness[2]));
        const initiative=rollInitiative({wis:check.attribute,initiativeBonus:snapshot.initiativeBonus+extra+rule.bonus},rule.mode,()=>randomness[index++]);
        if (source.character && (sheet.inCombat && sheet.battleResources||check.sheet!==initial)) {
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
    advance: (id: string, uid: string, rowIds: string[], expected: Pick<Encounter,'turnId'|'round'>, answers=new Map<string,string[]>()) => {
      const ask=rememberAnswers(typeof window==='undefined'?undefined:m=>window.confirm(m));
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
        const messages:{row:BattleCombatant;message:BattleMessage}[]=[];
        const outgoing=await read(target);
        if(!battle.turnId)for(const row of rows){
          if(row.status!=='fighting'&&row.status!=='downed')continue;
          const state=await read(row);
          if(state)state.sheet=startRewards(state.sheet,{ask,announce:message=>messages.push({row,message})});
        }
        const resume=outgoing?.sheet.statuses?.find(s=>s.resumeAfter&&s.battleId===id)?.resumeAfter;
        let next=nextEncounterTurn(rows,resume||battle.turnId,battle.round);
        let n=0;
        const die=()=>{const i=n++;return dice[i]??(dice[i]=1+Math.floor(Math.random()*20))};
        type State=NonNullable<typeof outgoing>;
        const trigger=(state:State,event:StatusEvent)=>{
          const row=state.row;
          const guard=state.sheet.statuses?.find(s=>tagged(s,'Protection')&&s.battleId===id&&s.sourceRow);
          const provider=guard&&rows.find(r=>r.id===guard.sourceRow&&r.createdAt===guard.sourceStamp);
          state.sheet=runStatusEvent(state.sheet,event,{
            die,ask:m=>ask(row.name+' · '+m),battle:provider?id:'',announce:message=>messages.push({row,message}),
            redirect:effects=>{
              if(provider)messages.push({row:provider,message:{title:'Divert',
                text:(row.status==='unknown'?'Korunan hedef':row.name)+' · '+effects.reduce((n,o)=>n+(o.amount||0),0)+' hasar · Koruyucu ücretsiz / yönlendir 1 Reaction AP',
                groups:[{label:'Divert',limit:1,effects}]}})
            }
          });
        };
        const finishTurn=(state:State)=>{
          trigger(state,'turn-end');
          const extra=state.sheet.statuses?.find(s=>s.battleId===id&&s.extraReactionBase!==undefined);
          if(extra&&combatSnapshot(state.sheet).ap.reaction.current>extra.extraReactionBase!)state.sheet=setBattleAp(state.sheet,'reaction',extra.extraReactionBase!);
          const check=bloodCheck(state.sheet.core,state.sheet.bars,state.sheet.statuses||[],die);
          if(check)messages.push({row:state.row,message:{title:'Blood',text:check.message}});
          if(check?.status)state.sheet={...state.sheet,statuses:[...state.sheet.statuses||[],classifyStatus(check.status,systemFor(state.sheet)?.statusRules)]};
          const progressed=progressSheet(state.sheet,'end-turn',message=>messages.push({row:state.row,message}));
          const vision=expireVision(state.sheet,progressed,state.row.id,state.row.createdAt);
          if(vision)messages.push({row:state.row,message:vision.message});
          state.sheet=vision?.sheet||progressed;
        };
        if(outgoing)finishTurn(outgoing);
        let deathPatch:{id:string;death:DeathState}|undefined;
        let exhaustedRow:BattleCombatant|undefined;
        const purge=(state:NonNullable<typeof outgoing>,s:NonNullable<CharacterData['statuses']>[number])=>{
          state.sheet={...state.sheet,statuses:state.sheet.statuses?.filter(x=>x.id!==s.id)};
        };
        // Queue on the current row, then carry the original initiative cursor on the extra turn.
        const due=outgoing?.sheet.statuses?.filter(s=>s.extraTurn&&s.battleId===id)||[];
        if(outgoing)for(const s of due)purge(outgoing,s);
        let bonus:NonNullable<(typeof due)[number]['extraTurn']>|undefined;
        while(due.length){
          const link=due.shift()!.extraTurn!;
          const to=await read(rows.find(r=>r.id===link.target&&r.createdAt===link.stamp&&r.status==='fighting'));
          const token=to?.sheet.statuses?.find(x=>x.id===link.effect&&tagged(x,'Extra Turn'));
          if(!to||!token||!outgoing)continue;
          purge(to,token);
          bonus=link;
          to.sheet={...to.sheet,statuses:[...to.sheet.statuses||[],...due,classifyStatus({
            id:crypto.randomUUID(),name:'Extra Turn',description:'Tur sonunda normal sıraya dön.',active:true,
            duration:'1',durationType:'round',durationEndBehavior:'delete',battleId:id,resumeAfter:resume||outgoing.row.id,effects:[],
            ...(link.type==='reaction'?{extraReactionBase:combatSnapshot(to.sheet).ap.reaction.current}:{})
          },systemFor(to.sheet)?.statusRules)]};
          next={turnId:to.row.id,round:battle.round};break;
        }
        let currentRound=battle.round;
        const boundaries=async()=>{
          if(!next.turnId||next.round===currentRound)return;
          for(const event of (currentRound>0?['round-end','round-start']:['round-start']) as StatusEvent[]){
            for(const row of rows){
              if(row.status==='unknown'||row.status==='defeated')continue;
              const state=await read(row);
              if(state)trigger(state,event);
            }
          }
          currentRound=next.round;
        };
        const seen=new Set<string>();
        while(next.turnId&&!seen.has(next.turnId)){
          await boundaries();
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
          if(bonus&&row.id===bonus.target){
            const type=bonus.type,n=type==='combat'?2:type==='movement'?4:1;
            if(type==='reaction'&&has(state.sheet.statuses,'Ring Exhausted'))announce('Extra Turn','Ferferi · Reaction kapalı');
            else{
              state.sheet=setBattleAp(state.sheet,type,combatSnapshot(state.sheet).ap[type].current+n);
              announce('Extra Turn','+'+n+' '+AP_LABELS[type]);
            }
          }
          const activeLinks=[];
          for(const link of state.sheet.statuses||[]){
            const sustain=link.sustain;
            if(!sustain||link.battleId!==id)continue;
            const to=await read(rows.find(r=>r.id===sustain.target&&r.createdAt===sustain.stamp));
            const effect=to?.sheet.statuses?.find(s=>s.id===sustain.effect&&s.active!==false&&s.battleId===id);
            if(!to||!effect){purge(state,link);continue;}
            activeLinks.push({link,to,effect,id:link.id,name:effect.name+' · '+to.row.name,ap:sustain.ap});
          }
          if(activeLinks.length){
            const ap=combatSnapshot(state.sheet).ap.combat.current;
            const prompt=new SustainChoice(row.name,ap,activeLinks.map(({id,name,ap})=>({id,name,ap})));
            const paid=answers.get(prompt.key);
            if(!paid)throw prompt;
            const amount=activeLinks.reduce((n,item)=>n+(paid.includes(item.id)?item.ap:0),0);
            if(amount>ap)throw Error('Combat AP yetersiz.');
            for(const item of activeLinks){
              if(!paid.includes(item.id)){purge(state,item.link);purge(item.to,item.effect);}
              announce(item.effect.name, (item.to.row.status==='unknown'?'Gizli hedef':item.to.row.name)+(paid.includes(item.id)?' · Sürüyor −'+item.ap+' AP':' · Sona erdi'));
            }
            if(amount)state.sheet=setBattleAp(state.sheet,'combat',ap-amount);
          }
          const exhaustion=fatigue(state.sheet);
          let skip=exhaustion>=3||collapsed(state.sheet);
          if(collapsed(state.sheet))announce('Blood','Baygın · Tur atlandı.');
          if(exhaustion===3)announce('Exhaustion III','Baygın • Tur atlandı.');
          for(const s of state.sheet.statuses||[]){
            if(tagged(s,'Intercept')){purge(state,s);announce('Marshall’s Overlook','Havada vurma süresi bitti.');continue;}
            if(s.armorSuppressedUntilTurn)purge(state,s);
            if(s.active===false)continue;
            if(tagged(s,'Skip Turn')&&(!s.battleId||s.battleId===id)){
              skip=true;if(s.durationType!=='round'||Number(s.duration)<=1)purge(state,s);announce(s.name,'Tur atlandı.');continue;
            }
            if(s.battleId!==id)continue;
            if(s.sustained){
              const owner=await read(rows.find(r=>r.id===s.sourceRow&&r.createdAt===s.sourceStamp));
              if(!owner?.sheet.statuses?.some(link=>link.battleId===id&&link.sustain?.effect===s.id)){
                purge(state,s);announce(s.name,'Kaynak ayrıldı · Etki sona erdi');continue;
              }
            }
            if(contests.some(tag=>tagged(s,tag))){
              const owner=await read(rows.find(r=>r.id===s.sourceRow&&r.createdAt===s.sourceStamp));
              if(!owner||owner===state){purge(state,s);announce(s.name,'Kaynak yok · Etki bitti.');continue;}
              const result=sinTurn(state.sheet,owner.sheet,s,die);
              state.sheet=result.target;owner.sheet=result.owner;
              skip ||= result.skip;
              announce(s.name,result.text);
            }
            if(tagged(s,'Restraint')){
              const score=roll('wis');
              if(score>15)purge(state,s);
              announce(s.name,'WIS '+score+(score>15?' · Zincir çözüldü.':' · Zincir sürüyor.'));
            }
            if(tagged(s,'Ilgen')){
              const owner=await read(rows.find(r=>r.id===s.sourceRow&&r.createdAt===s.sourceStamp));
              if(!owner){purge(state,s);announce(s.name,'Kaynak ayrıldı · Zincir çözüldü.');continue;}
              const total=roll('wis'),dc=d20Check(owner.sheet,'wis',buildCharacterFormulaContext(owner.sheet).wis_mod||0,die,'adv');
              owner.sheet=consumeArmed(owner.sheet);
              if(total>dc)purge(state,s);
              announce(s.name,'WIS '+total+' / '+owner.row.name+' '+dc+(total>dc?' · Zincir çözüldü.':' · Zincir sürüyor.'));
            }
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
          trigger(state,'turn-start');
          if(exhaustion===4&&row.status!=='downed'&&row.status!=='unknown'){
            row.status='downed';
            row.death=initialDeath(state.sheet);
            state.sheet=deathBars(state.sheet,row.death);
            exhaustedRow=row;
            announce('Exhaustion IV','Death save başladı.');
          }
          if(row.status==='downed'&&row.death&&!fullDeath(row.death)){
            const device=state.sheet.inventory?.find(i=>i.equipped&&i.quantity>0&&i.liquidId&&!gearDisabled(i,state.sheet.statuses));
            const potion=device&&state.sheet.inventory?.find(i=>i.id===device.liquidId&&i.quantity>0&&i.injection?.kind.startsWith('heal'));
            if(potion)announce('S.I.M.',has(state.sheet.statuses,'Decay')?'Decay · Otomatik başarı yok.':potion.name+' hazır · Death save başarısını elle işaretleyin.');
            if(potion&&!has(state.sheet.statuses,'Decay')&&row.death.mode==='auto')break;
            const result=rollDeath(state.sheet,row.death,[die(),die()]);
            state.sheet=deathBars(state.sheet,result.next);
            deathPatch={id:row.id,death:result.next};
            announce('Death Save',result.text);
            break;
          }
          if(!skip)break;
          finishTurn(state);
          next=nextEncounterTurn(rows,bonus?.target===row.id?resume||battle.turnId:row.id,next.round);
          if(seen.has(next.turnId||''))next={turnId:null,round:next.round};
        }
        for(const state of states.values())if(state.sheet!==state.original){
          if(state.linked){
            writeLinkedProgress(tx,state.sheet);
            if(state.row.schemaVersion===3)writeStats(tx,id,state.row.id,combatSnapshot(state.sheet));
          }else writeTemporary(tx,id,state.row.id,state.sheet);
        }
        if(exhaustedRow)tx.update(rowRef(id,exhaustedRow.id),{status:'downed',death:exhaustedRow.death});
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
      await observeReaction(tx,id,uid,row,character);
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
      let updated=setBattleAp(character,type,value);
      if(type==='movement'){
        const spent=movementSpend(character.bars||[],updated.bars||[]);
        if(spent&&hasCore(character))updated={...updated,bars:gainPressure(updated.bars!,spent)};
        const damage=hookDamage(character.statuses,spent);
        if(damage){
          const hit=applyEffects(updated,[{kind:'damage',amount:damage,type:'Bleed',mechanic:'hookBleed'}]);
          updated=hit.sheet;
          log(id,uid,{...record,id:row},{title:'Hook Needle',text:spent+' MAP · '+hit.summary},tx);
        }
      }
      if(type==='reaction')await observeReaction(tx,id,uid,row,updated,character);
      if (linked) {
        tx.update(linkedRef(character.id),stripUndefinedDeep({bars:updated.bars,statuses:updated.statuses,features:updated.features,economy:updated.economy,inventory:updated.inventory,updatedAt:Date.now()}) as Record<string,unknown>);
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
