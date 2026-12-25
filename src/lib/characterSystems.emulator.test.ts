import {initializeApp,deleteApp} from 'firebase/app';
import {collection,connectFirestoreEmulator,doc,getDoc,getDocs,query,where,deleteField,getFirestore,setDoc,updateDoc,writeBatch} from 'firebase/firestore';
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
    const sheet='characters/'+id, row='characterCategories/'+id;
    const create=writeBatch(player);
    create.set(doc(player,sheet),{name:'Shield',userId:'system-player-'+id,systemId:id,visibility:'private',bars:[]});
    create.set(doc(player,row),{name:'Shield',systemId:id,category:null});
    await create.commit();
    await expect(getDoc(doc(dm,sheet))).rejects.toMatchObject(denied);
    await expect(getDoc(doc(player,row))).rejects.toMatchObject(denied);
    const list=query(collection(dm,'characterCategories'),where('systemId','==',id));
    expect((await getDocs(list)).docs.map(d=>d.data())).toEqual([{name:'Shield',systemId:id,category:null}]);
    await expect(getDocs(query(collection(dm,'characterCategories'),where('systemId','==',other.id)))).rejects.toMatchObject(denied);
    const change=writeBatch(dm);
    change.update(doc(dm,sheet),{category:'monster'});
    change.set(doc(dm,row),{name:'Shield',systemId:id,category:'monster'});
    await change.commit();
    expect((await getDoc(doc(player,sheet))).data()?.category).toBe('monster');
    for(const patch of [{category:'boss'},{category:'player',name:'Changed'},{category:'npc',systemId:other.id},
      {category:'npc',controlUserIds:['system-dm-'+id]}]){
      await expect(updateDoc(doc(dm,sheet),patch)).rejects.toMatchObject(denied);
    }
    await expect(updateDoc(doc(dm,row),{category:'player'})).rejects.toMatchObject(denied);
    await expect(updateDoc(doc(dm,row),{bars:[]})).rejects.toMatchObject(denied);
    await updateDoc(doc(dm,sheet),{category:deleteField()});
    await updateDoc(doc(admin,sheet),{category:'player'});
    await setDoc(doc(admin,'characters/'+other.id),{name:'B',systemId:other.id,userId:'system-player-'+id,visibility:'public'});
    await expect(updateDoc(doc(dm,'characters/'+other.id),{category:'npc'})).rejects.toMatchObject(denied);
    await updateDoc(doc(admin,'characters/'+other.id),{controlUserIds:['system-dm-'+id]});
    await updateDoc(doc(dm,'characters/'+other.id),{category:'npc'});
    expect((await getDoc(doc(dm,path+'/versions/1'))).data()).toEqual(s);
    await expect(getDoc(doc(player,path+'/versions/1'))).rejects.toMatchObject(denied);
    await expect(updateDoc(doc(dm,path+'/versions/1'),{name:'bad'})).rejects.toMatchObject(denied);
    await publish(dm,next,{...s,revision:3});
    await publish(admin,{...s,revision:3},{...s,dmIds:[],revision:4});
    await expect(getDocs(list)).rejects.toMatchObject(denied);
    await expect(updateDoc(doc(dm,sheet),{category:'npc'})).rejects.toMatchObject(denied);
    await expect(getDoc(doc(dm,path+'/versions/1'))).rejects.toMatchObject(denied);
  }finally{await Promise.all([admin,dm,player].map(d=>deleteApp(d.app)))}
},30000);
