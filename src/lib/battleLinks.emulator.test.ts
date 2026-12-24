import {it,expect} from 'vitest';

import {initializeApp,deleteApp} from 'firebase/app';

import {getFirestore,connectFirestoreEmulator,doc,collection,getDocs,updateDoc,getDoc} from 'firebase/firestore';

import {openEncounterStore,type BattleResult} from './battleEncounterStore';

import type {BattleCombatant} from './battleEncounter';

import {combatSnapshot} from './battleEncounter';
import {newSystem,setSystems} from './characterSystems';
import {statusKey} from './statusCatalog';
import {marker} from './battleLinks';
import type {Operation,Selection} from './battleEvents';



it.runIf(process.env.BATTLE_TEST_EMULATOR==='1')('resolves linked effects and undoes their dependent changes',async()=>{

 const uid='links-'+Date.now();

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

  const gear=(mechanic:string)=>({name:mechanic,id:mechanic,equipped:true,quantity:1,magical:true,actions:[{id:mechanic,mechanic,usageRemaining:'1'}]});

  const actor={...(await getDoc(a.ref)).data(),id:a.id} as BattleCombatant;

  const post=async(effect:Operation)=>store.post(id,uid,actor,{title:'Test',text:'Hit',groups:[{label:'Hedef',limit:1,effects:[effect]}]});

  const all=async()=>(await getDocs(collection(battle,'results'))).docs.map(d=>({...d.data(),id:d.id,private:false} as BattleResult));


  const find=async(key:string)=>(await all()).find(r=>r.id===key)!;
  const child=async(key:string)=>(await all()).find(r=>!r.applied&&r.groups?.[0].effects[0].mechanic===key)!;
  const apply=async(key:string,options:Partial<Selection>={})=>store.resolve(id,uid,await find(key),'apply',[{targets:[b.id],combo:false,...options}]);
  const undo=async(key:string)=>store.resolve(id,uid,await find(key),'undo');
  const hp=async(r:typeof a)=>combatSnapshot(await current(r)).vitals.hp.current;
  const ap=async(r:typeof a)=>combatSnapshot(await current(r)).ap;
  const attack:Operation={kind:'damage',attack:18,amount:20,type:'Piercing'};
  const status=(mechanic:string):Operation=>({kind:'status',mechanic,status:{name:mechanic,tags:[mechanic]}});
  await updateDoc(sheet(a),{'character.statuses':[marker('Kılık','Disguise')]});
  const pf=await post({...attack,mechanic:'performative'});
  await apply(pf);
  expect((await find(pf)).applied).toContain('Disguise');
  const silence=await child('silenceCheck');
  await apply(silence.id);
  expect((await current(b)).statuses.at(-1).duration).toBe('1');
  await undo(silence.id);
  await undo(pf);
  const spear={...gear('velocis'),magazine:{capacity:4,loaded:{test:1}},actions:[{id:'spear',mechanic:'velocis',options:[
    {label:'İksir',doseId:'test',battleEvent:[{effects:[status('Poison')]}]}]}]};
  await updateDoc(sheet(a),{'character.inventory':[spear,gear('cbs'),gear('coils')],'character.statuses':[]});
  const hit=await post({...attack,mechanic:'velocis'});
  await apply(hit);
  const embed=await child('spear');
  expect(embed.groups![0].effects[0].amount).toBe(10);
  await apply(embed.id,{spear:'inject',dose:'test'});
  expect((await current(a)).inventory[0].magazine.loaded.test).toBe(0);
  expect((await ap(a)).combat.current).toBe(3);
  const open=await child('spear');
  await apply(open.id,{spear:'activate'});
  expect((await current(b)).statuses[0].tags).toContain('Velocis Open');
  await expect(undo(hit)).rejects.toThrow(/bağlı/);
  await undo(open.id);
  await undo(embed.id);
  await undo(hit);
  expect((await hp(b))).toBe(100);
  expect((await ap(a)).combat.current).toBe(4);
  expect((await current(a)).inventory[0].magazine.loaded.test).toBe(1);
  const grenade=await post(status('grenade'));
  await apply(grenade);
  const loser=await child('ashes');
  await apply(loser.id);
  expect((await getDoc(b.ref)).data()?.status).toBe('defeated');
  expect(await hp(b)).toBe(0);
  await undo(loser.id);
  expect((await getDoc(b.ref)).data()?.status).toBe('fighting');
  expect(await hp(b)).toBe(100);
  await undo(grenade);
  await updateDoc(sheet(a),{'character.statuses':[marker('Tools','Tools of Banishment')]});
  await updateDoc(sheet(b),{'character.tags':['Kanıbozuk'],'character.inventory':[gear('afa')],
    'character.bars':[...(await current(b)).bars,{id:'bar_pressure',name:'Pressure',currentValue:'12',maxValue:'20'}]});
  const fatal=await post({kind:'damage',amount:110,spell:true,level:4});
  await apply(fatal);
  expect((await current(b)).bars.at(-1).currentValue).toBe('20');
  expect((await getDoc(b.ref)).data()?.status).toBe('fighting');
  const kill=await child('killCheck');
  await apply(kill.id);
  expect((await current(a)).statuses[0].duration).toBe('3');
  await undo(kill.id);
  await undo(fatal);
  const cbs=await post({...status('cbs'),status:{name:'C.B.S.',tags:['CBS']}});
  await apply(cbs);
  await store.updateAp(id,uid,b.id,'reaction',0);
  expect((await ap(a)).reaction.current).toBe(3);
  await store.updateAp(id,uid,b.id,'reaction',2);
  expect((await ap(a)).reaction.current).toBe(3);
  const enemy={...(await getDoc(b.ref)).data(),id:b.id} as BattleCombatant;
  const spell=await store.post(id,uid,enemy,{title:'Enemy spell',text:'20',groups:[{label:'Hedef',effects:[{kind:'damage',amount:20,spell:true,level:3}]}]});
  const catcher=await post({...status('catcher'),status:{name:'Capture',capture:'throw'}});
  await apply(catcher,{targets:[a.id],sourceMessage:{id:spell,revision:0}});
  await expect(apply(spell)).rejects.toThrow(/bağlı/);
  const thrown=(await all()).find(r=>r.groups?.[0].throwLink)!;
  await apply(thrown.id);
  expect(await hp(b)).toBe(80);
  expect((await ap(a)).combat.current).toBe(2);
  await undo(thrown.id);
  await undo(catcher);
  expect((await find(spell)).applied).toBeUndefined();
  const counter=await post({...status('countermelody'),amount:60});
  await apply(counter);
  expect((await find(counter)).applied).toContain('engellendi');
  const shieldSpell=await store.post(id,uid,enemy,{title:'Enemy spell 2',text:'10',groups:[{label:'Hedef',effects:[{kind:'damage',amount:10,spell:true,level:5}]}]});
  const block=await post(status('coilBlock'));
  await apply(block,{targets:[a.id],sourceMessage:{id:shieldSpell,revision:0}});
  expect((await find(shieldSpell)).applied).toContain('🔒');
  await undo(block);
  const buff={...marker('Buff','Buff'),spellLevel:3};
  await updateDoc(sheet(b),{'character.statuses':[buff,{...marker('Bad save','Curse'),rollModifier:-50}]});
  const shot=await post({...attack,mechanic:'coilShot'});
  await apply(shot);
  expect((await find(shot)).applied).toContain('I.E.C.');
  const dispel=await child('dispel');
  await expect(apply(dispel.id,{statusId:'missing'})).rejects.toThrow(/büyü seç/);
  await apply(dispel.id,{statusId:buff.id});
  expect((await current(b)).statuses).toHaveLength(1);
  await undo(dispel.id);
  await undo(shot);
  expect((await current(b)).statuses).toHaveLength(2);
  await updateDoc(sheet(a),{'character.statuses':[marker('Vision','Pox-Seer')]});
  await updateDoc(battle,{turnId:a.id,round:1});
  await store.advance(id,uid,[a.id,b.id],{turnId:a.id,round:1});
  const renew=await child('poxRenew');
  await apply(renew.id,{targets:[a.id]});
  expect(await hp(a)).toBe(90);
  const disease=(await all()).find(r=>r.title.includes('Unknown Disease'))!;
  await apply(disease.id);
  expect((await current(b)).statuses.at(-1).spellLevel).toBe(4);
  await undo(disease.id);
  await undo(renew.id);
  expect(await hp(a)).toBe(100);

  // Resolve on the recipient's own turn, once, with the original source and chat receipt.
  await updateDoc(sheet(b),{'character.statuses':[]});
  await updateDoc(battle,{turnId:a.id,round:1});
  const bleed=await post({kind:'bleed',amount:7,rounds:1});
  await apply(bleed);
  expect((await find(bleed)).applied).toContain('Kanama');
  expect((await current(b)).statuses[0].appliedBy).toEqual({actor:'A',action:'Test',round:1});
  const beforeBleed=await hp(b);
  await store.advance(id,uid,[a.id,b.id],{turnId:a.id,round:1});
  expect(await hp(b)).toBe(beforeBleed-7);
  await expect(store.advance(id,uid,[a.id,b.id],{turnId:a.id,round:1})).rejects.toThrow();
  expect((await all()).filter(m=>m.title==='Kanama')).toHaveLength(1);
  await store.advance(id,uid,[a.id,b.id],{turnId:b.id,round:1});
  expect(await hp(b)).toBe(beforeBleed-7);
  expect((await current(b)).statuses).toHaveLength(0);
  expect((await all()).some(m=>m.title==='Süre doldu'&&m.text.includes('Kanama'))).toBe(true);
  const config=newSystem('test-triggers','Triggers');
  setSystems([{...config,statusRules:{[statusKey('Risk')]:{trigger:'kill'},[statusKey('Doom')]:{trigger:'death'}}}]);
  await updateDoc(sheet(a),{'character.systemId':config.id,'character.statuses':[{...marker('Risk','Risk'),turnDamage:9}]});
  await updateDoc(sheet(b),{'character.systemId':config.id,'character.statuses':[{...marker('Doom','Doom'),turnDamage:4}]});
  const from=await hp(a),to=await hp(b);
  await store.status(id,uid,b.id,'defeated',undefined,undefined,actor);
  expect(await hp(a)).toBe(from-9);
  expect(await hp(b)).toBe(to-4);
  await store.status(id,uid,b.id,'defeated',undefined,undefined,actor);
  expect(await hp(a)).toBe(from-9);
 }finally{setSystems([]);await deleteApp(app)}
},60000);
