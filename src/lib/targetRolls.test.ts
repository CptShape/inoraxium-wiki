import {expect,it,vi} from 'vitest';
import {quickCharacter} from './battleEncounter';
import {applyEffects,castMessage,castRoll,validGroups,type Operation} from './battleEvents';
import {attackPlan,resolveAttack,targetRules} from './targetRolls';
import type {CharacterStatus,CharacterAction} from '../types/character';

const base=quickCharacter({name:'Test',ac:19,armor:0,hp:100,armorType:1,initiative:0,ap:{reaction:1,movement:2,combat:3}},'test');
const tools:CharacterStatus={id:'x',name:'Tools of Banishment',description:'',effects:[],active:true,duration:'3'};
const actor={...base,statuses:[tools]},target={...base,tags:['Kanıbozuk']};
const rules=targetRules(actor,target);
const normal:Operation={kind:'damage',attack:14,natural:4,attackDice:[4],amount:50};
it('adds one d20 only to a matching attack, preserving modifiers and recalculating AC',()=>{
  expect(targetRules(actor,base)).toEqual([]);
  expect(targetRules({...actor,statuses:[{...tools,active:false}]},target)).toEqual([]);
  expect(attackPlan({kind:'damage',amount:100},rules)).toBeUndefined();
  const second=vi.fn(()=>16),op={...normal};
  const preview=attackPlan(op,rules)!;
  expect(second).not.toHaveBeenCalled();
  expect(resolveAttack(op,preview,second)).toMatchObject({before:14,total:26});
  expect(second).toHaveBeenCalledTimes(1);
  expect(op.natural).toBe(16);
  expect(applyEffects(target,[op]).summary).toContain('İsabet');
});
it.each([['2d20kl1',4,16],['2d20kh1',16,16],['2d20kl1',4,4]] as const)('retains the original die order for %s', (notation,kept,first)=>{
 const action:CharacterAction={id:'x',name:'Attack',description:'',cost:'',usageRemaining:''};
 const roll=castRoll(tools,{id:'attack',name:'Attack',formula:notation},{total:kept+10,steps:[{label:'🎲 '+notation,value:kept,faces:[first,first===4?16:4]}]},false);
 const msg=castMessage(tools,action,[roll,{name:'Damage',value:100}],1,'');
 expect(validGroups(msg.groups)).toBe(true);
 const op=msg.groups![0].effects[0];
 const next=vi.fn(()=>20);
 resolveAttack(op,attackPlan(op,rules)!,next);
 expect(next).not.toHaveBeenCalled();
 expect(op.natural).toBe(first);
 expect(op.attack).toBe(first+10);
});
it('uses the final natural for critical checks, regardless of the modifier',()=>{
 for(const [initial,second,kept] of [[1,18,18],[7,1,7],[20,1,20],[1,20,20]]){
   const op={...normal,attack:initial+10,natural:initial,attackDice:[initial]};
   resolveAttack(op,attackPlan(op,rules)!,()=>second);
   expect(op.natural).toBe(kept);
   expect(applyEffects(base,[op]).summary.includes('Kritik')).toBe(kept===20);
 }
});
it('combines flat bonuses with opposing target conditions and cancels without a new die',()=>{
 const extra:CharacterStatus={...tools,id:'b',name:'Gear',targetRolls:[{tag:'Light Armor',mode:'disadv',bonus:0},{tag:'Poison',mode:'normal',bonus:3}]};
 const matches=targetRules({...base,statuses:[tools,extra]},{...target,statuses:[{...tools,name:'Venom',tags:['Poison']}]});
 const op={...normal};
 const plan=attackPlan(op,matches)!;
 expect(plan.mode).toBe('normal');
 expect(resolveAttack(op,plan,()=>20).total).toBe(17);
});
