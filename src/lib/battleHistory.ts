import type {Transaction,DocumentReference,DocumentData,Firestore} from 'firebase/firestore';
import type {CharacterData} from '../types/character';
import {sameField} from './sheetEdit';
import {saveVersion,versionFields} from './sheetVersions';

type Patch={path:string; before:DocumentData; after:DocumentData; fields:string[]; stamp?:number};
export type HistoryEntry={id:string;time:number;label:string;detail:string;undone?:boolean;chat?:Pick<import('./battleEncounterStore').BattleResult,'id'|'private'|'revision'>;payload:string};
type SDK=typeof import('firebase/firestore');
const derived=['wis','initiativeBonus','icons','updatedAt'];
const labels=(before:DocumentData,after:DocumentData)=>{
  const result:string[]=[];
  for(const bar of after.bars||[]){
    const old=before.bars?.find((b:{id:string})=>b.id===bar.id);
    if(old&&bar.currentValue!==old.currentValue) result.push(bar.name+' '+old.currentValue+' → '+bar.currentValue);
  }
  if(before.status!==after.status) result.push(before.status+' → '+after.status);
  if(after.initiative?.total!==undefined) result.push('Initiative '+after.initiative.total);
  if(after.round!==undefined) result.push('Round '+after.round);
  for(const s of after.statuses||[]) if(!before.statuses?.some((b:{id:string})=>b.id===s.id)) result.push('+ '+s.name);
  return result.join(' · ');
};

// Intercept just the deterministic sheet/row writes of an encounter transaction.
// Derived meters are rebuilt on undo. Permission grants are never replayed.
export function battleHistory(db:Firestore,sdk:SDK,refresh:(tx:Transaction,id:string,row:string,c:CharacterData)=>void) {
  const {doc,collection,runTransaction,deleteField,serverTimestamp}=sdk;
  const log=(id:string)=>collection(db,'trackedBattles',id,'history');
  const version=(tx:Transaction,ref:DocumentReference,data:DocumentData,keys:string[])=>
    saveVersion(tx,doc(collection(ref,'versions')),data as CharacterData,keys);
  function record<T>(id:string,label:string,work:(tx:Transaction)=>Promise<T>){
    return runTransaction(db,async tx=>{
      const reads=new Map<string,DocumentData>();
      const changes=new Map<string,Patch>();
      const messages:string[]=[];
      const names=new Set<string>();
      const capture=(ref:DocumentReference,patch:DocumentData)=>{
        const path=ref.path;
        const original=reads.get(path);
        if(!original) return;
        const row=path.includes('/combatants/')&&!path.includes('/details/');
        const fields=Object.keys(patch).filter(k=>!derived.includes(k)&&(!row||k!=='name'||patch.name!==original.name));
        if(!fields.length)return;
        const join=path.startsWith('characters/')?reads.get('trackedBattles/'+id+'/combatants/character-'+ref.id):undefined;
        const item:Patch=changes.get(path)??{path,before:{},after:{},fields:[],stamp:row?original.createdAt:join?.createdAt};
        for(const key of fields){
          const value=patch[key];
          const prev=original[key];
          const next=value instanceof sdk.FieldValue && value.isEqual(deleteField())?undefined:value;
          if(sameField(prev,next)) continue;
          item.before[key]=prev;item.after[key]=next;
          if(!item.fields.includes(key))item.fields.push(key);
        }
        if(item.fields.length){
          changes.set(path,item);
          if(original.name||original.character?.name) names.add(original.name||original.character.name);
        }
      };
      const wrapper={
        get:async (ref:DocumentReference)=>{
          const snap=await tx.get(ref);
          if(snap.exists()) reads.set(ref.path,snap.data());
          return snap;
        },
        update:(ref:DocumentReference,data:DocumentData)=>{
          capture(ref,data);tx.update(ref,data);return wrapper;
        },
        set:(ref:DocumentReference,data:DocumentData)=>{
          if(ref.path.endsWith('/details/sheet'))capture(ref,data);
          if(['results','dmResults'].includes(ref.parent.id)) messages.push(ref.path);
          tx.set(ref,data);return wrapper;
        }
      } as Transaction;
      const result=await work(wrapper);
      const patches=[...changes.values()];
      for(const p of patches) if(p.path.startsWith('characters/'))version(tx,doc(db,p.path),reads.get(p.path)!,p.fields);
      if(patches.length||messages.length){
        const detail=patches.map(p=>labels(p.before.character||p.before,p.after.character||p.after)).filter(Boolean).join(' · ');
        tx.set(doc(log(id)),{time:serverTimestamp(),label:[...names,label].join(' · '),detail,payload:JSON.stringify({patches,messages})});
      }
      return result;
    });
  }
  const undo=(id:string,uid:string,eventId:string)=>runTransaction(db,async tx=>{
    const root=doc(db,'trackedBattles',id);
    const battle=(await tx.get(root)).data();
    if(!battle||battle.closing||battle.dmId!==uid)throw Error('DM yetkisi gerekli.');
    const ref=doc(log(id),eventId);
    const entry=(await tx.get(ref)).data();
    if(!entry||entry.undone)throw Error('İşlem zaten geri alındı.');
    const {patches,messages}=JSON.parse(entry.payload) as {patches:Patch[];messages:string[]};
    const allowedPath=(path:string)=>{
      const [rootKey,battleId,branch,row,details,leaf,...rest]=path.split('/');
      if(rootKey==='characters')return path.split('/').length===2&&!!battleId;
      return rootKey==='trackedBattles'&&battleId===id&&(!branch||branch==='combatants'&&!!row&&(!details||details==='details'&&leaf==='sheet'&&!rest.length));
    };
    if(!patches.every(p=>allowedPath(p.path)&&p.fields.every(k=>!k.includes('.')&&!['__proto__','constructor','prototype'].includes(k)))
      ||!messages.every(path=>path.split('/').length===4&&['results','dmResults'].some(group=>path.startsWith(root.path+'/'+group+'/'))))
      throw Error('Geçersiz geçmiş kaydı.');
    const snapshots=await Promise.all(patches.map(p=>tx.get(doc(db,p.path))));
    const links=await Promise.all(patches.map((p,i)=>p.path.startsWith('characters/')?tx.get(doc(root,'combatants','character-'+snapshots[i].id)):undefined));
    const logs=await Promise.all(messages.map(path=>tx.get(doc(db,path))));
    if(logs.some(s=>s.data()?.applied||s.data()?.proposal))throw Error('Önce bu zara bağlı sohbet etkisini geri al.');
    patches.forEach((p,i)=>{
      const snap=snapshots[i], current=snap.data();
      if(!current || (p.stamp!==undefined&&(links[i]?.data()??current).createdAt!==p.stamp) || p.fields.some(k=>!sameField(current[k],p.after[k])))
        throw Error('Bu alan daha sonra değişti. Önce sonraki işlemi geri al.');
      const patch=Object.fromEntries(p.fields.map(k=>[k,p.before[k]===undefined?deleteField():p.before[k]]));
      if(p.path.startsWith('characters/')){
        if(!links[i]?.exists()||!p.fields.every(k=>versionFields.includes(k as keyof CharacterData)))
          throw Error('Bu değişikliği karakter sayfasından kontrol et.');
        version(tx,snap.ref,current,p.fields);
        patch.updatedAt=Date.now();
        const restored={...current,id:snap.id};
        for(const k of p.fields)Object.assign(restored,{[k]:p.before[k]});
        refresh(tx,id,'character-'+snap.id,restored as CharacterData);
      }
      if(p.before.character) refresh(tx,id,snap.ref.parent.parent!.id,p.before.character);
      tx.update(snap.ref,patch);
    });
    for(const s of logs)tx.delete(s.ref);
    tx.update(ref,{undone:true});
  });
  const listen=(id:string,receive:(rows:HistoryEntry[])=>void,fail:(e:Error)=>void)=>
    sdk.onSnapshot(sdk.query(log(id),sdk.orderBy('time','desc'),sdk.limit(100)),s=>{
      if(!s.metadata.fromCache)receive(s.docs.map(d=>({...d.data(),id:d.id,time:d.data().time?.toMillis()||Date.now()}) as HistoryEntry));
    },fail);
  return {record,undo,listen,log};
}
