import {useSyncExternalStore} from 'react';
import type {QuerySnapshot,Transaction} from 'firebase/firestore';
import {getFirestore} from './firestore';
import {type CharacterSystem,validateSystem,subscribeSystems,setSystems,systemSnapshot} from './characterSystems';

export function useSystems(){
  return useSyncExternalStore(subscribeSystems,systemSnapshot);
}

export async function watchSystems(){
  const f=await getFirestore();
  if(!f)return;
  return f.onSnapshot(f.collection(f.db,'characterSystems'),(snap:QuerySnapshot)=>{
    const records:CharacterSystem[]=[];
    for(const d of snap.docs){
      try{
        const s=validateSystem({...d.data(),id:d.id} as CharacterSystem);
        records.push(s);
      }catch(error){console.error('Kural seti okunamadı',d.id,error);}
    }
    setSystems(records);
  },(error:unknown)=>console.error('Karakter kuralları alınamadı',error));
}
export async function versionList(id:string){
  const f=await getFirestore();
  if(!f)throw Error('Firestore bağlantısı yok.');
  const rows:QuerySnapshot=await f.getDocs(f.collection(f.db,'characterSystems',id,'versions'));
  return rows.docs.map(v=>v.data() as CharacterSystem).sort((a,b)=>b.revision-a.revision);
}
export async function dmChoices(){
  const f=await getFirestore();
  if(!f)throw Error('Firestore bağlantısı yok.');
  const rows:QuerySnapshot=await f.getDocs(f.collection(f.db,'users'));
  return rows.docs.map(v=>({id:v.id,label:(v.data().displayName||v.data().email||'Üye')+' • '+v.id.slice(0,6)}))
    .sort((a,b)=>a.label.localeCompare(b.label));
}
export async function publishSystem(draft:CharacterSystem,previous?:CharacterSystem){
  const f=await getFirestore();
  if(!f)throw Error('Firestore bağlantısı yok.');
  const ref=f.doc(f.db,'characterSystems',draft.id);
  const next=validateSystem({...draft,revision:(previous?.revision??0)+1});
  await f.runTransaction(f.db,async(tx:Transaction)=>{
    const prior=(await tx.get(ref)).data() as CharacterSystem|undefined;
    if(prior?.revision!==previous?.revision)throw Error('Başka bir düzenleyici yayımladı. Paneli yeniden aç.');
    if(prior){
      if(prior.classes.some(c=>!next.classes.some(v=>v.id===c.id))||prior.races.some(r=>!next.races.some(v=>v.id===r.id)))
        throw Error('Kullanımdaki sınıf ve ırk kimlikleri korunmalı.');
      tx.set(f.doc(ref,'versions',String(prior.revision)),prior);
    }
    tx.set(ref,JSON.parse(JSON.stringify(next)));
  });
  return next;
}
