import { battleHistory } from './battleHistory';
import { saveVersion } from './sheetVersions';
import { applySheetEdit, type SheetEdit } from './sheetEdit';
import type { Firestore, Transaction } from 'firebase/firestore';
import { getFirestore, stripUndefinedDeep } from './firestore';
import { AP_BAR_IDS, AP_LABELS, DEFAULT_VISIBILITY, VITALS, initiativeEffects, type Vital, type ApVisibility, combatSnapshot, nextEncounterTurn, quickCharacter, rollInitiative, setBattleAp, temporaryCharacter, withBattleAp, type QuickCharacterInput, type ApType, type BattleCombatant, type BattleViewer, type BattleStatus, type CombatSnapshot, type Encounter, type InitiativeMode } from './battleEncounter';
import { applyCharacterTimeProgression } from './characterTime';
import type { CharacterData } from '../types/character';

import { editVital, type VitalEdit } from './battleVitals';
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
    else return setDoc(ref,data);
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
    async resolve(id:string,uid:string,entry:Pick<BattleResult,'id'|'private'|'revision'|'name'|'title'>,action:'apply'|'undo'|'request'|'reject',choices:Selection[]=[]) {
      const ref=doc(results(id,entry.private),entry.id);
      const receiptRef=doc(receipts(id),entry.id);
      const rolls:number[]=[];
      return runTransaction(db,async tx=>{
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
          if (record.proposal) throw Error('DM onayı zaten bekleniyor.');
          tx.update(ref,{proposal:{author:uid,choices},revision});
          return '';
        }
        const previous:Receipt[]=undo?(await tx.get(receiptRef)).data()?.changes:[];
        if (!previous) throw Error('İşlem geçmişi bulunamadı.');
        const ids:string[]=undo?previous.map(p=>p.row):choices.flatMap(c=>c.targets);
        const transfer=!undo&&groups.some((g,i)=>(choices[i].combo?g.combo!:g.effects).some(op=>op.kind==='drainMovement'||op.leech));
        if(transfer){
          if(!record.row||ids.includes(record.row))throw Error('Kaynak aktarımı için başka hedef seç.');
          ids.push(record.row);
        }
        const targets=await Promise.all(ids.map(async row=>{
          const data=(await tx.get(rowRef(id,row))).data() as BattleCombatant|undefined;
          if (!data) throw Error('Hedef artık savaşta değil.');
          const source=await readSheet(tx,id,{...data,id:row},uid);
          if (!source.character) throw Error(data.name+' · Karakter sahibi Add my character ile bu savaşa karakterini bağlamalı.');
          return {row,data,character:source.character,linked:source.linked};
        }));
        let index=0;
        const die=()=>rolls[index]??(rolls[index]=Math.floor(Math.random()*20)+1);
        let stolen=0,healing=0;
        const changes:Receipt[]=[];
        const applied:string[]=[],details:string[]=[];
        for (const {row,data,character,linked} of targets) {
          let updated:CharacterData;
          if (undo) {
            const before=previous.find(p=>p.row===row)!;
            if (data.createdAt!==before.createdAt) throw Error('Hedef değişti. Geri alma durduruldu.');
            updated=reverseEffects(character,before);
          } else {
            const i=choices.findIndex(c=>c.targets.includes(row));
            if(i<0&&!stolen&&!healing)continue;
            const ops=i<0?[
              ...(stolen?[{kind:'gainMovement' as const,amount:stolen}]:[]),
              ...(healing?[{kind:'heal' as const,amount:healing}]:[]),
            ]:structuredClone(choices[i].combo?groups[i].combo!:groups[i].effects);
            for(const op of ops)if('status' in op&&op.status?.capture){
              if(row!==record.row)throw Error('Büyüyü yakalayan karakteri seç.');
              if(op.status.capture==='store'){
                const value=choices[i].stored;
                if(value===undefined||!Number.isSafeInteger(value)||value<0||value>1000000)throw Error('Depolanacak hasarı gir.');
                op.amount=value;
              }
            }
            const result=applyEffects(character,ops,()=>{const n=die();index++;return n;});
            stolen+=result.stolen;
            healing+=result.healing;
            updated=result.sheet;
            changes.push({row,createdAt:data.createdAt,bars:result.bars,statuses:result.statuses,removed:result.removed});
            details.push(data.name+' · '+result.summary);
            applied.push(data.status==='unknown'&&!entry.private?'Gizli hedef':data.name);
          }
          if (linked) {
            saveVersion(tx,doc(collection(linkedRef(character.id),'versions')),character,['bars','statuses']);
            tx.update(linkedRef(character.id),stripUndefinedDeep({bars:updated.bars,statuses:updated.statuses,updatedAt:Date.now()}) as Record<string,unknown>);
            writeStats(tx,id,row,combatSnapshot(updated));
          } else writeTemporary(tx,id,row,updated);
        }
        const historyRef=doc(journal.log(id),'chat-'+entry.id);
        if(undo) tx.set(historyRef,{undone:true},{merge:true});
        else tx.set(historyRef,{time:serverTimestamp(),label:entry.name+' · '+entry.title,detail:details.join(' / '),payload:'',chat:{id:entry.id,private:entry.private,revision}});
        if (undo) tx.delete(receiptRef);
        else tx.set(receiptRef,stripUndefinedDeep({changes}));
        tx.update(ref,{revision,proposal:deleteField(),applied:undo?deleteField():applied.join(', ')});
        return undo?'Etki geri alındı.':details.join(' / ');
      });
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
      const updated=editVital(character,edit,crypto.randomUUID());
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
    initiative: (id: string, uid: string, row: string, mode: InitiativeMode | "auto", answers?:Record<string,string>) => {
      const randomness = [Math.random(), Math.random()];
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
        const initiative = rollInitiative(combatSnapshot(sheet),resolved,() => randomness[index++]);
        if (source.character && sheet.inCombat && sheet.battleResources) {
          sheet = {...sheet,battleResources:{...sheet.battleResources,initiative:initiative.total}};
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
        const sheet = target ? await readSheet(tx,id,target,uid) : undefined;
        const next=nextEncounterTurn(rows,battle.turnId,battle.round);
        const incoming=rows.find(r=>r.id===next.turnId);
        const saving=incoming?.status==='downed'&&incoming.death&&!fullDeath(incoming.death);
        const same=target?.id===incoming?.id;
        const source=incoming ? (same?sheet:await readSheet(tx,id,incoming,uid)):undefined;
        const progressed=sheet?.character ? progressSheet(sheet.character,'end-turn') : undefined;
        const entered=same&&progressed?progressed:source?.character;
        const bleed=entered?.statuses?.reduce((sum,s)=>sum+(s.active!==false&&Number.isSafeInteger(s.turnDamage)&&s.turnDamage!>0?s.turnDamage!:0),0)??0;
        const expired=entered?.statuses?.some(s=>s.armorSuppressedUntilTurn);
        let ready=expired&&entered ? {...entered,statuses:entered.statuses?.filter(s=>!s.armorSuppressedUntilTurn)}:entered;
        if(bleed&&ready&&incoming){
          ready=applyEffects(ready,[{kind:'damage',amount:bleed}]).sheet;
          log(id,uid,incoming,{title:'Kanama',text:bleed+' hasar'},tx);
        }
        if ((expired||bleed) && !saving && ready && incoming && source) {
          if(source.linked){writeLinkedProgress(tx,ready);writeStats(tx,id,incoming.id,combatSnapshot(ready));}
          else writeTemporary(tx,id,incoming.id,ready);
        }
        if (saving && incoming?.death) {
          if (!source?.character) throw Error(incoming.name+' · Death save için düzenleme yetkisi gerekiyor.');
          const base=ready??source.character;
          const result=rollDeath(base,incoming.death,dice);
          const updated=deathBars(base,result.next);
          if (source.linked) {
            writeLinkedProgress(tx,updated);
            writeStats(tx,id,incoming.id,combatSnapshot(updated));
          } else writeTemporary(tx,id,incoming.id,updated);
          tx.update(rowRef(id,incoming.id),{death:result.next});
          log(id,uid,incoming,{title:'Death Save',text:result.text},tx);
        }
        if (target && sheet && progressed && !((saving||expired||bleed)&&same)) {
          const updated = progressed;
          if (sheet.linked) {
            writeLinkedProgress(tx,updated);
            if (target.schemaVersion === 3) writeStats(tx,id,target.id,combatSnapshot(updated));
          } else {
            writeTemporary(tx,id,target.id,updated);
          }
        }
        tx.update(battleRef(id),next);
        return target && !sheet?.character ? target.name : undefined;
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
