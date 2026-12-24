import {it,expect} from 'vitest';
import {initializeApp,deleteApp} from 'firebase/app';
import {getFirestore,connectFirestoreEmulator,doc,collection,getDocs,updateDoc,getDoc} from 'firebase/firestore';
import {openEncounterStore,type BattleResult} from './battleEncounterStore';
import type {BattleCombatant} from './battleEncounter';
import {combatSnapshot} from './battleEncounter';
import type {Operation,Selection} from './battleEvents';

it.runIf(process.env.BATTLE_TEST_EMULATOR==='1')('tracks engineer rewards, movement costs and protection through a real encounter',async()=>{
 const uid='engineer-'+Date.now();
 const app=initializeApp({projectId:'demo-tracked-battles'},uid),db=getFirestore(app);
 connectFirestoreEmulator(db,'127.0.0.1',8087,{mockUserToken:{sub:uid}});
 try{
  const store=await openEncounterStore(db,()=>0),id=await store.create(uid,{uid,name:uid});
  const battle=doc(db,'trackedBattles',id);
  for(const name of ['A','B'])await store.addQuick(id,uid,{name,ac:10,hp:100,armor:0,initiative:name==='A'?50:0,ap:{movement:3,combat:4,reaction:2},armorType:1});
  const rows=(await getDocs(collection(battle,'combatants'))).docs.sort((a,b)=>a.data().name.localeCompare(b.data().name));
  const [a,b]=rows;
  for(const r of rows)await store.status(id,uid,r.id,'fighting');
  const sheet=(r:typeof a)=>doc(r.ref,'details','sheet');
  const current=async(r:typeof a)=>(await getDoc(sheet(r))).data()!.character;
  const actor={...(await getDoc(a.ref)).data(),id:a.id} as BattleCombatant;
  const operationId=crypto.randomUUID();
  const retry=()=>store.post(id,uid,actor,{title:'Play',text:'Test duplicate delivery'},operationId);
  expect(await Promise.all([retry(),retry()])).toEqual([operationId,operationId]);
  expect((await getDocs(collection(battle,'results'))).docs.map(d=>d.id)).toEqual([operationId]);
  const post=async(effect:Operation)=>store.post(id,uid,actor,{title:'Test',text:'Hit',groups:[{label:'Hedef',limit:1,effects:[effect]}]});
  const all=async()=>(await getDocs(collection(battle,'results'))).docs.map(d=>({...d.data(),id:d.id,private:false} as BattleResult));

  const find=async(key:string)=>(await all()).find(r=>r.id===key)!;
  const apply=async(key:string,options:Partial<Selection>={})=>store.resolve(id,uid,await find(key),'apply',[{targets:[b.id],combo:false,...options}]);
  const undo=async(key:string)=>store.resolve(id,uid,await find(key),'undo');
  const hp=async(r:typeof a)=>combatSnapshot(await current(r)).vitals.hp.current;

  const inventory=[{name:'P.N.E.U.M.A. Core',id:'core',equipped:true,quantity:1},
    {name:'Tools',id:'tools',quantity:0},
    {name:'Wings',id:'w',equipped:true,quantity:1,actions:[{id:'guard',mechanic:'rearArmor',usageRemaining:'2',maxUsage:'2'}]}];
  const bars=[...(await current(b)).bars,{id:'bar_pressure',name:'Pressure',currentValue:'18',maxValue:'20'}];
  await updateDoc(sheet(b),{'character.inventory':inventory,'character.bars':bars,
    'character.features':[{id:'salvage',name:'Salvage',rewards:{start:'tools'}}]});
  await store.advance(id,uid,[a.id,b.id],{turnId:null,round:0});
  expect((await current(b)).inventory[1].quantity).toBe(1);
  const strike=await post({kind:'damage',attack:18,amount:50,type:'Physical'});
  await apply(strike,{decisions:[{row:b.id,rear:true}]});
  expect(await hp(b)).toBe(60);
  expect((await current(b)).inventory[2].actions[0].usageRemaining).toBe('1');
  await undo(strike);
  expect(await hp(b)).toBe(100);
  expect((await current(b)).inventory[2].actions[0].usageRemaining).toBe('2');
  const needle=await store.post(id,uid,actor,{title:'Hook',text:'Needle',groups:[{label:'Target',limit:1,effects:[
   {kind:'damage',attack:18,amount:31},{kind:'status',onHit:true,status:{name:'Hook',tags:['Hook Needle'],rounds:2}}
  ]}]});
  await apply(needle);
  expect(combatSnapshot(await current(b)).ap.movement).toMatchObject({max:1,current:1});
  await store.updateAp(id,uid,b.id,'movement',0);
  expect(await hp(b)).toBe(54);
  expect((await current(b)).bars.at(-1).currentValue).toBe('19');
  expect((await current(b)).inventory[1].quantity).toBe(1);
 }finally{await deleteApp(app)}
},60000);
