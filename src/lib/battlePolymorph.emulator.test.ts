import {SustainChoice} from './sinomorph';
import {it,expect} from 'vitest';

import {initializeApp,deleteApp} from 'firebase/app';

import {getFirestore,connectFirestoreEmulator,doc,collection,getDocs,updateDoc,getDoc} from 'firebase/firestore';

import {openEncounterStore,type BattleResult} from './battleEncounterStore';

import type {BattleCombatant} from './battleEncounter';

import {combatSnapshot} from './battleEncounter';

import type {Operation,Selection} from './battleEvents';



it.runIf(process.env.BATTLE_TEST_EMULATOR==='1')('resolves Vordigor clones, tracks damage, and reverses both steps',async()=>{

 const uid='polymorph-'+Date.now();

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

  const post=async(effect:Operation)=>store.post(id,uid,actor,{title:'Test',text:'Hit',groups:[{label:'Hedef',limit:1,effects:[effect]}]});

  const all=async()=>(await getDocs(collection(battle,'results'))).docs.map(d=>({...d.data(),id:d.id,private:false} as BattleResult));



  const find=async(key:string)=>(await all()).find(r=>r.id===key)!;

  const apply=async(key:string,options:Partial<Selection>={})=>store.resolve(id,uid,await find(key),'apply',[{targets:[b.id],combo:false,...options}]);

  const undo=async(key:string)=>store.resolve(id,uid,await find(key),'undo');

  const hp=async(r:typeof a)=>combatSnapshot(await current(r)).vitals.hp.current;




  const inventory=[{name:'Sumatra',id:'armor',equipped:true,quantity:1,actions:[{id:'take',mechanic:'absorbLast',usageRemaining:'1'}]}];
  await updateDoc(sheet(b),{'character.inventory':inventory});
  const strike=await post({kind:'damage',attack:18,amount:20,type:'Slash',mechanic:'vordigor'});
  await apply(strike);
  expect(await hp(b)).toBe(80);
  expect((await current(b)).bars.some((s:any)=>s.lastHit?.hp===20)).toBe(true);
  const child=(await all()).find(m=>m.title.includes('Klon'))!;
  expect(child).toBeDefined();
  await apply(child.id);
  expect((await current(b)).statuses.some((s:any)=>s.actions?.[0]?.mechanic==='vordigor50')).toBe(true);
  await undo(child.id);
  await undo(strike);
  expect(await hp(b)).toBe(100);
  expect((await current(b)).bars.some((s:any)=>s.lastHit)).toBe(false);
  const original=await store.post(id,uid,actor,{title:'Attack',text:'Attack 9',replay:{rolls:[{name:'Attack',value:9,expression:'1d20'}]}});
  const vanity=await post({kind:'status',mechanic:'doubt',status:{name:'Doubt'}});
  await apply(vanity,{targets:[a.id],sourceMessage:{id:original,revision:0}});
  expect((await find(original)).applied).toContain('🔒');
  expect((await all()).some(e=>e.text.includes('9 / 1 → 1'))).toBe(true);
  await undo(vanity);
  expect((await find(original)).applied).toBeFalsy();
  const advance=async(answers?:Map<string,string[]>)=>{
    const data=(await getDoc(battle)).data()!;
    return store.advance(id,uid,[a.id,b.id],{turnId:data.turnId,round:data.round},answers);
  };
  const turn=async()=>(await getDoc(battle)).data()!.turnId;
  await advance();
  expect(await turn()).toBe(a.id);
  const repeat=await post({kind:'status',spell:true,status:{name:'Slow Reflexes',upkeep:1,modifiers:{ac:-1}}});
  await apply(repeat);
  await advance();
  expect(await turn()).toBe(b.id);
  const sustain=async(yes:boolean)=>{
    const prompt=await advance().catch(e=>e as SustainChoice);
    if(!(prompt instanceof SustainChoice))throw Error('Sürdürme ekranı açılmadı');
    expect(prompt.payments).toHaveLength(1);
    expect(await turn()).toBe(b.id);
    await advance(new Map([[prompt.key,yes?[prompt.payments[0].id]:[]]]));
  };
  await sustain(true);
  expect(combatSnapshot(await current(a)).ap.combat.current).toBe(3);
  expect(combatSnapshot(await current(b)).vitals.ac).toBe(9);
  await advance();await sustain(false);
  expect(combatSnapshot(await current(b)).vitals.ac).toBe(10);
  const extra=await post({kind:'status',mechanic:'extraCombat',status:{name:'Extra Turn',tags:['Extra Turn']}});
  await apply(extra);await advance();
  expect(await turn()).toBe(b.id);
  expect(combatSnapshot(await current(b)).ap.combat.current).toBe(6);
  await advance();
  expect(await turn()).toBe(b.id);
  expect(combatSnapshot(await current(b)).ap.combat.current).toBe(4);
  await advance();
  expect(await turn()).toBe(a.id);
  await apply(await post({kind:'damage',amount:110}));
  const carry=await post({kind:'status',mechanic:'carryBurden',status:{name:'Carry'}});
  await apply(carry);
  expect(await hp(b)).toBe(1);
  expect(await hp(a)).toBe(-10);
  await undo(carry);
  expect(await hp(b)).toBe(-10);
  expect(await hp(a)).toBe(100);
 }finally{await deleteApp(app)}
},60000);
