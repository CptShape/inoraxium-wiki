import {expect,it} from 'vitest';
import {lowestRoll,marker,rewardReaction,absorb,incoming,expireVision,renewVision} from './battleLinks';
import {quickCharacter,combatSnapshot} from './battleEncounter';
import {applyEffects,castMessage,validGroups} from './battleEvents';
import type {CharacterData,CharacterAction,CharacterSpell} from '../types/character';

const actor=()=>quickCharacter({name:'Hero',ac:10,hp:101,armor:20,armorType:1,ap:{movement:3,combat:4,reaction:2},initiative:1},'hero');
it('rerolls only the tied minimum and covers both d100 endpoints',()=>{
 const values=[1,1,10,10,11,11,20,20,11,12];
 expect(lowestRoll(['A','B','C'],()=>values.shift()!)).toEqual({row:'C',log:[
  {row:'A',score:1},{row:'B',score:100},{row:'C',score:1},{row:'A',score:100},{row:'C',score:2}]});
});
it('counts actual losses, floors half once and does not apply resistance twice',()=>{
 const c={...actor(),resistances:[{id:'resistance_piercing',name:'Piercing',value:'50'}]} as CharacterData;
 const hit=applyEffects(c,[{kind:'damage',type:'Piercing',amount:102,attack:15}]);
 expect(hit.damageDealt).toBe(51);
 const extra=applyEffects(hit.sheet,[{kind:'damage',type:'Piercing',amount:25,mechanic:'spearExtra'}]);
 expect(extra.damageDealt).toBe(25);
 expect(combatSnapshot(extra.sheet).vitals.hp.current).toBe(45);
});
it('direct and end-turn Pox-Seer extensions both offer a level four disease target',()=>{
 const cast=castMessage({name:'Pox-Seer',magicSchool:'',level:'Level 4'} as CharacterSpell,{
  name:'Uzat',mechanic:'poxExtend',isSpellCast:false,battleEvent:[{label:'Hedef',limit:1,effects:[
   {kind:'status',status:{name:'Unknown Disease',tags:['Disease','Debuff']}}]}]} as CharacterAction,[],1,'');
 const c=actor(),active={...c,statuses:[marker('Vision','Pox-Seer')]};
 expect(expireVision(active,active,'hero',1)).toBeUndefined();
 const expiry=expireVision(active,c,'hero',1)!;
 const renewed=renewVision(expiry.sheet,expiry.sheet.statuses.at(-1)!);
 expect(renewed.cost).toBe(10);
 expect(renewed.sheet.statuses).toHaveLength(1);
 for(const msg of [cast,renewed.message]){
   expect(validGroups(msg.groups)).toBe(true);
   expect(incoming(msg.groups)).toBe(true);
   expect(msg.groups![0].effects[0]).toMatchObject({spell:true,level:4,status:{name:'Unknown Disease'}});
 }
});
it('disables CBS on impaired senses and clamps AFA at twenty',()=>{
 const c={...actor(),inventory:[{equipped:true,quantity:1,actions:[{mechanic:'cbs'},{mechanic:'afa'}]}],
 bars:[{name:'Pressure',id:'bar_pressure',currentValue:'15',maxValue:'20'}]} as CharacterData;
 for(const tag of ['Silence','Stun','Dazed','Blind']){
  const disabled={...c,statuses:[marker(tag,tag)]};
  expect(rewardReaction(disabled)).toBe(disabled);
 }
 expect(absorb(c,-1,[])).toBe(c);
 expect(absorb(c,3,[]).bars![0].currentValue).toBe('17');
 expect(absorb(c,4,[]).bars![0].currentValue).toBe('20');
});
