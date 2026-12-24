import {it,afterEach,expect} from 'vitest';
import {applyEffects,makeReceipt,reverseEffects} from './battleEvents';
import {newSystem,setSystems,bindCore} from './characterSystems';
import {statusKey,checkPolicies,type StatusPolicy} from './statusCatalog';
import {assignedCategory,statusCategories} from './statusCategories';
import {applyCharacterTimeProgression} from './characterTime';
import {runStatusEvent} from './statusEvents';
import {combatSnapshot} from './battleEncounter';
import {dispellable} from './battleLinks';
import type {CharacterData} from '../types/character';

const system=newSystem('test-clock','Clock');
const base=bindCore({id:'sample',name:'Hero',race:'Human',className:'Rogue',level:5,bars:[{id:'bar_hp',name:'HP',currentValue:'100',maxValue:'1000'}]},system);
const code=statusKey('Burn');
const set=(p:StatusPolicy)=>setSystems([{...system,statusRules:{[code]:p}}]);
const burn={kind:'status' as const,status:{name:'Burn',rounds:2,turnDamage:6,tags:['Debuff']}};
const hp=(c:CharacterData)=>combatSnapshot(c).vitals.hp.current;
const cast=(s:CharacterData)=>applyEffects(s,[burn],undefined,{appliedBy:{actor:'Hero',action:'Flame',round:2}}).sheet;
afterEach(()=>setSystems([]));

it('uses independent, unique, extend and refresh across target applications and undo',()=>{
 const a=cast(base);
 expect(cast(a).statuses).toHaveLength(2);
 expect(a.statuses![0].appliedBy).toEqual({actor:'Hero',action:'Flame',round:2});
 set({stack:'unique'});expect(cast(a).statuses).toEqual(a.statuses);
 set({stack:'extend',damage:42});const b=cast(a);
 expect(b.statuses).toHaveLength(1);
 expect(b.statuses![0]).toMatchObject({id:a.statuses![0].id,turnDamage:6,duration:'4'});
 expect(reverseEffects(b,makeReceipt('x',1,a,b)).statuses).toEqual(a.statuses);
 set({stack:'refresh',damage:42});
 expect(cast(b).statuses).toMatchObject([{turnDamage:42,duration:'2'}]);
});
it('counts down independently, does not recursively trigger damage and ignores dormant entries',()=>{
 set({trigger:'damage',countdown:'round-start'});
 const a=cast(base);
 expect(hp(runStatusEvent(a,'turn-start'))).toBe(100);
 const b=runStatusEvent(a,'damage');
 expect(hp(b)).toBe(94);
 const end=applyCharacterTimeProgression(b,'end-turn',{trackerTurn:true});
 expect(end.statuses![0].duration).toBe('2');
 const next=runStatusEvent(end,'round-start');
 expect(next.statuses![0].duration).toBe('1');
 expect(runStatusEvent(next,'round-start').statuses).toHaveLength(0);
 expect(hp(runStatusEvent({...a,statuses:[{...a.statuses![0],active:false}]},'damage'))).toBe(100);
});
it('resolves expiry, dispel and removal protections only for affected instances',()=>{
 set({trigger:'expire',rounds:1});
 const end=applyCharacterTimeProgression(cast(base),'end-turn');
 expect(hp(end)).toBe(94);expect(end.statuses).toHaveLength(0);
 set({trigger:'dispel',spellLevel:2,removal:{cleanse:false,minDispel:4,death:true,battle:true}});
 const a=cast(base),s=a.statuses![0];
 expect(dispellable(s)).toBe(false);
 expect(applyEffects(a,[{kind:'heal',amount:1,mechanic:'cleanse'}],undefined,{cleanseIds:[s.id]}).sheet.statuses).toEqual(a.statuses);
 expect(runStatusEvent(a,'death').statuses).toHaveLength(0);
 expect(applyCharacterTimeProgression(a,'end-battle').statuses).toHaveLength(0);
 set({trigger:'dispel',spellLevel:2});
 const b=cast(base);
 const dispel=applyEffects(b,[{kind:'status',mechanic:'dispel',status:{name:'I.E.C.'}}],undefined,{cleanseIds:[b.statuses![0].id]});
 expect(hp(runStatusEvent(dispel.sheet,'dispel',{eligible:dispel.dispelled}))).toBe(94);
});
it('fires personal turn and rest once and ignores other events',()=>{
 const c=cast(base);
 expect(hp(applyCharacterTimeProgression(c,'end-turn'))).toBe(94);
 set({trigger:'short-rest'});
 expect(hp(applyCharacterTimeProgression(c,'short-rest'))).toBe(94);
 for(const trigger of ['round-start','round-end','turn-end','hit','heal','cast','death','kill'] as const){
   set({trigger});
   expect(hp(runStatusEvent(c,'turn-start'))).toBe(100);
   expect(hp(runStatusEvent(c,trigger))).toBe(94);
 }
});
it('prioritizes a manual choice over defaults without rewriting tags',()=>{
 const s=cast(base).statuses![0],folders=statusCategories();
 expect(assignedCategory(folders,s).name).toBe('Debuff');
 expect(assignedCategory(folders,s,{[code]:{category:'Special'}}).name).toBe('Special');
 expect(assignedCategory(folders,{...s,categoryOverride:true}).name).toBe('Uncategorised');
 expect(s.tags).toEqual(['Debuff']);
 expect(()=>checkPolicies({[code]:{countdown:'expire'} as unknown as StatusPolicy})).toThrow();
});
