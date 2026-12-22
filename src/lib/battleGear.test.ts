import {equipmentTraits,hasTargetTrait} from './combatRules';
import {targetRules} from './targetRolls';
import {buildCharacterFormulaContext} from './characterContext';
import {describe,expect,it} from 'vitest';
import {applyEffects,makeReceipt,reverseEffects,validSelection,castMessage} from './battleEvents';
import {quickCharacter,combatSnapshot} from './battleEncounter';
import {ilgenInitiative,payReroll,rerollSources,sibbirItems} from './battleGear';
import {applyCharacterTimeProgression} from './characterTime';
import {replayConsequences,replayMessage,castReplay,rerollValue} from './battleReplay';
import type {CharacterAction,CharacterInventoryItem} from '../types/character';
const item=(mechanic:string)=>({id:mechanic,magical:true,name:mechanic,status:'',quantity:1,equipped:true,description:'',macros:[],
 actions:[{id:mechanic,name:'gear',mechanic,usageRemaining:'1',maxUsage:'1',replenishAmount:'1',replenishTrigger:'long-rest',cost:'',description:''}]}) as CharacterInventoryItem;
const actor=()=>({...quickCharacter({name:'Test',ac:17,hp:100,armor:50,armorType:2,ap:{reaction:1,combat:2,movement:4},initiative:0},'a'),
 inventory:[item('mist'),item('inspiration')],rerolls:2});
describe('equipment in battle',()=>{
 it('keeps passive traits and conditional bonuses on equipped, functioning gear only',()=>{
   const a=actor(),trait='Understand All Languages',region='İmparatorluk toprakları';
   a.inventory[0].grantedTraits=[trait];
   a.inventory[0].effects=[{targetId:'skill_intimidation',value:'2'},{targetId:'skill_intimidation',value:'3',requiredTag:region}];
   a.skills=[{id:'skill_intimidation',name:'Intimidation',value:'0'}];
   const source={...a,statuses:[{id:'rule',name:'Rule',description:'',duration:'1',effects:[],targetRolls:[{mode:'adv' as const,tag:trait,bonus:0}]}]};
   const value=()=>buildCharacterFormulaContext(a).skill_intimidation;
   a.inventory[0].equipped=false;
   const base=value();
   expect(hasTargetTrait(a,trait)).toBe(false);
   a.inventory[0].equipped=true;
   expect(targetRules(source,a)).toHaveLength(1);
   expect(value()).toBe(base+2);
   a.tags=[region];
   expect(value()).toBe(base+5);
   a.statuses=[{id:'field',name:'Field',description:'',duration:'1',effects:[],tags:['Anti Magic']}];
   expect(value()).toBe(base);
   expect(targetRules(source,a)).toHaveLength(0);
   expect(equipmentTraits(a.inventory,a.statuses)[0].active).toBe(false);
   a.statuses=[];
   a.inventory[0].quantity=0;
   expect(hasTargetTrait(a,trait)).toBe(false);
 });
 it('cancels a lethal strike including armor, blocks outgoing damage, undoes and replenishes once',()=>{
   const a=actor(),hit=[{kind:'damage' as const,amount:150}];
   const {sheet}=applyEffects(a,hit);
   expect(combatSnapshot(sheet).vitals).toEqual(combatSnapshot(a).vitals);
   expect(sheet.inventory![0].actions![0].usageRemaining).toBe('0');
   expect(applyEffects(a,hit,undefined,{actorStatuses:sheet.statuses}).sheet.statuses||[]).toHaveLength(0);
   const reversed=reverseEffects(sheet,makeReceipt('a',1,a,sheet));
   expect(reversed.inventory).toEqual(a.inventory);
   expect(reversed.statuses).toHaveLength(0);
   const expired=applyCharacterTimeProgression(sheet,'end-turn');
   expect(combatSnapshot(applyEffects(expired,hit).sheet).vitals.hp.current).toBe(0);
   expect(applyCharacterTimeProgression(expired,'long-rest').inventory![0].actions![0].usageRemaining).toBe('1');
 });
 it('adds specific resistance to elemental even when only general resistance exists',()=>{
   const a=actor();
   a.resistances=[{id:'resistance_elemental',name:'Elemental',value:'25'}];
   const hit=[{kind:'damage' as const,amount:100,type:'Fire'}];
   expect(combatSnapshot(applyEffects(a,hit).sheet).vitals.hp.current).toBe(75);
   a.resistances.push({id:'resistance_fire',name:'Fire',value:'25'});
   expect(combatSnapshot(applyEffects(a,hit).sheet).vitals.hp.current).toBe(100);
 });
 it('requires a real hit, a fixed target and eligible gear',()=>{
   const a=actor();
   const strike=(attack:number)=>applyEffects(a,[{kind:'status',mechanic:'grapple',attack,status:{name:'Grappled'}}]);
   expect(strike(17).statuses).toHaveLength(0);expect(strike(18).qualifyingHit).toBe(true);
   expect(validSelection([{label:'hook',fixed:{row:'a',stamp:1,sourceStamp:2},effects:[{kind:'damage',amount:10}]}],[{targets:['b'],combo:false}])).toBe(false);
   a.inventory[0].magicLevel=6;
   expect(sibbirItems(a).map(i=>i.id)).toEqual(['inspiration']);
   a.statuses=[{id:'s',disabledItemId:'inspiration',duration:'1',effects:[],description:'',name:'Sibbir'}];
   expect(rerollSources(a)).toHaveLength(2);
 });
 it('replaces a previous curse and natural-20 refresh without duplicating the bonus',()=>{
   const a=actor();
   const counter=item('counter');
   counter.actions![0].replenishOnNatural20=true;
   a.inventory.push(counter);
   a.statuses=[{name:'Curse',id:'curse',rollModifierKey:'revan',rollModifier:-2,description:'',duration:'-',effects:[]}];
   const replay={rolls:[{name:'d20',value:20,expression:'1d20'}],state:{curse:{key:'revan',amount:-1},restored:[{id:'counter',before:'0',after:'1'}]}};
   const first=replayConsequences({...a,inCombat:true},replay,replayMessage(replay,()=>0),()=>undefined);
   expect(first.next.statuses![0].rollModifier).toBe(-1);
   expect(first.next.inventory!.at(-1)!.actions![0].usageRemaining).toBe('0');
   const second=replayConsequences(first.next,{...replay,state:first.state},replayMessage(replay,()=>.99),()=>undefined);
   expect(second.next.inventory!.at(-1)!.actions![0].usageRemaining).toBe('1');
   expect(second.state.restored).toEqual(replay.state.restored);
 });
 it('uses caster advantage and opponent penalty, immobilizes only while chained',()=>{
   const a=actor(),die=()=>12;
   expect(ilgenInitiative(a,true,die).dice).toEqual([12,12]);
   expect(ilgenInitiative(a,false,die).total).toBe(ilgenInitiative(a,true,die).total-6);
   const result=applyEffects(a,[{kind:'status',status:{name:'Ilgen',tags:['Ilgen']}}]);
   expect(combatSnapshot(result.sheet).ap.movement).toMatchObject({current:0,max:0});
   const next=applyCharacterTimeProgression(result.sheet,'end-turn',{legacyTurnBarIds:['bar_map']});
   expect(combatSnapshot(next).ap.movement.current).toBe(0);
   expect(combatSnapshot({...next,statuses:[]}).ap.movement.current).toBe(4);
 });
 it('replays resolved modifiers, advantage, multi-dice and both damage choices without casting again',()=>{
   const a=actor(),paid=payReroll(a,'item:inspiration');
   expect(paid.rerolls).toBe(2);expect(rerollSources(paid).at(-1)?.count).toBe(0);
   expect(()=>payReroll(paid,'item:inspiration')).toThrow();
   const rolls=[{name:'Attack',value:21,expression:'2d20kh1 + 3',attackMode:'adv' as const},{name:'Damage',value:25},{name:'Damage+',value:50}];
   const action:CharacterAction={id:'s',name:'Strike',cost:'2',usageRemaining:'',description:''};
   const first=castMessage(a.inventory[0],action,rolls,1,'');
   const rolled=replayMessage(castReplay(a.inventory[0],action,rolls,1,false)!,()=>0);
   expect(rolled.nat1).toBe(true);
   expect(rolled.groups![0].combo![0].attack).toBe(4);
   expect(first.groups![0].combo![0].amount).toBe(rolled.groups![0].combo![0].amount);
   expect(rerollValue({...rolls[0],expression:'rounddown(1d20/5)+3d3+2'},()=>.99).value).toBe(15);
   expect(()=>rerollValue({...rolls[0],expression:'invalid(1d20)'},()=>0)).toThrow();
 });
});
