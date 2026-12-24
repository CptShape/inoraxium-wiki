import {initializeApp,deleteApp} from 'firebase/app';
import {connectFirestoreEmulator,doc,getDoc,getFirestore,setDoc,updateDoc,writeBatch} from 'firebase/firestore';
import {expect,it} from 'vitest';
import {newSystem,type CharacterSystem} from './characterSystems';

it.runIf(process.env.BATTLE_TEST_EMULATOR==='1')('only admin assigns DMs and each system has its own immutable history',async()=>{
  const id=crypto.randomUUID(),projectId='demo-tracked-battles';
  const client=(sub:string)=>{
    const db=getFirestore(initializeApp({projectId},sub));
    connectFirestoreEmulator(db,'127.0.0.1',8087,{mockUserToken:{sub}});
    return db;
  };
  const admin=client('system-admin-'+id),dm=client('system-dm-'+id),player=client('system-player-'+id);
  const s={...newSystem(id,'A'),dmIds:['system-dm-'+id]},other=newSystem('other'+id,'B');
  const path='characterSystems/'+id;
  const denied={code:'permission-denied'};
  const publish=(db:typeof dm,before:CharacterSystem,next:CharacterSystem)=>{
    const batch=writeBatch(db),ref=doc(db,'characterSystems',before.id);
    batch.set(doc(ref,'versions',String(before.revision)),before);batch.set(ref,next);
    return batch.commit();
  };
  try{
    const seed=await fetch('http://127.0.0.1:8087/v1/projects/'+projectId+'/databases/(default)/documents/adminUsers/system-admin-'+id,{
      method:'PATCH',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:'{"fields":{}}'});
    expect(seed.ok).toBe(true);
    await expect(setDoc(doc(dm,path),s)).rejects.toMatchObject(denied);
    await setDoc(doc(admin,path),s);await setDoc(doc(admin,'characterSystems',other.id),other);
    expect((await getDoc(doc(player,path))).data()?.name).toBe('A');
    const catalog=path+'/catalog/index';
    await expect(getDoc(doc(player,catalog))).rejects.toMatchObject(denied);
    await expect(getDoc(doc(dm,catalog))).resolves.toBeDefined();
    await expect(setDoc(doc(dm,catalog),{})).rejects.toMatchObject(denied);
    const next={...s,revision:2,startPoints:10,talentLibrary:[],sessions:[{id:'day',number:1,start:'2026-12-24',participants:[]}],spellSchools:['Bard'],equipmentSlots:[{name:'Ring',limit:10}],statusRules:{bleed:{rounds:3}}};
    await expect(updateDoc(doc(dm,path),{revision:2})).rejects.toMatchObject(denied);
    await expect(publish(player,s,next)).rejects.toMatchObject(denied);
    await expect(publish(dm,s,{...next,dmIds:[]})).rejects.toMatchObject(denied);
    await expect(publish(dm,other,{...other,revision:2})).rejects.toMatchObject(denied);
    await expect(publish(dm,s,{...next,sessions:'invalid'} as unknown as CharacterSystem)).rejects.toMatchObject(denied);
    await publish(dm,s,next);
    expect((await getDoc(doc(dm,path+'/versions/1'))).data()).toEqual(s);
    await expect(getDoc(doc(player,path+'/versions/1'))).rejects.toMatchObject(denied);
    await expect(updateDoc(doc(dm,path+'/versions/1'),{name:'bad'})).rejects.toMatchObject(denied);
    await publish(dm,next,{...s,revision:3});
    await publish(admin,{...s,revision:3},{...s,dmIds:[],revision:4});
    await expect(getDoc(doc(dm,path+'/versions/1'))).rejects.toMatchObject(denied);
  }finally{await Promise.all([admin,dm,player].map(d=>deleteApp(d.app)))}
},30000);
