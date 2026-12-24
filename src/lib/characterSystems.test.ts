import {afterEach,expect,it} from 'vitest';
import {allocated,bindCore,budget,classMultiplier,newSystem,profileFor,parseRule,validateSystem,setSystems,includeLegacyClasses} from './characterSystems';
import {buildCharacterFormulaContext as context} from './characterContext';
import {combatSnapshot} from './battleEncounter';
import {applyCharacterTimeProgression} from './characterTime';
import {applyEffects} from './battleEvents';
import {fatigue} from './exhaustion';
import type {CharacterData} from '../types/character';

const s=newSystem('horaghfus','Horaghfus');
const base:CharacterData={id:'test',name:'Test',race:'Human',className:'Fighter',level:1,
  mainAttributes:[{id:'dex',name:'DEX',value:'42'},{id:'con',name:'CON',value:'10'}],
  secondaryAttributes:[{id:'level',name:'LEVEL',value:'17'}],
  bars:[{id:'bar_xp',name:'XP',currentValue:'91',maxValue:'100'},{id:'bar_hp',name:'HP',currentValue:'2140',maxValue:'@hp_max'}]};
afterEach(()=>setSystems([]));
it('migrates once, preserves HP above max, manual stats, level, XP and all custom bars',()=>{
  const hero=bindCore(base,s);
  expect(bindCore(hero,s)).toEqual(hero);
  expect(hero.mainAttributes).toHaveLength(6);
  expect(hero.level).toBe(17);
  expect(allocated(hero.mainAttributes!)).toBe(52);
  expect(budget(s,17)).toBe(57);
  expect(context(hero)).toMatchObject({dex_mod:8,level_mod:3,hp_max:2100,bar_hp_current:2140,bar_xp_current:91,ap_combat:4,ap_reaction:2,ap_movement:10,ac:18});
  expect(combatSnapshot(hero).vitals.hp).toEqual({current:2140,max:2100});
});
it('resolves the latest version in both Play and battles and isolates other systems',()=>{
  const hero=bindCore(base,s);
  const next={...s,rules:{...s.rules,modifier:'rounddown(@value / 10)',level_mod:'rounddown(@level / 3)',hp_max:'@level*@hp_base',ap_combat:'if(@level >= 10, 6, 4)'}};
  setSystems([validateSystem(next)]);
  expect(context(hero)).toMatchObject({dex_mod:4,level_mod:5,ap_combat:6,hp_max:1700});
  expect(combatSnapshot(hero).vitals.hp.max).toBe(1700);
  expect(context({...hero,systemId:'other'}).hp_max).toBe(2100);
  expect(hero.bars?.[0].currentValue).toBe('91');
});
it('supports free names, Patron, class ties and unassigned legacy levels',()=>{
  const rules=newSystem('a','A');
  includeLegacyClasses(rules,[{...base,className:'Engineer'}]);
  const p=profileFor({...base,className:'Warlock + Rogue'},rules);
  expect(p.classes.map(c=>c.level)).toEqual([0,0]);
  rules.classes.find(c=>c.id==='warlock')!.multiplier=1.5;
  expect(classMultiplier(rules,p)).toBe(1);
  p.classes.forEach(c=>c.level=3);
  expect(classMultiplier(rules,p)).toBe(1.25);
  p.classes[0].level++;
  expect(classMultiplier(rules,p)).toBe(1.5);
  p.customHP=180;p.raceId='patron';
  expect(context(bindCore(base,rules,p)).hp_max).toBe(5670);
  p.raceId='custom';p.customName='Novel';
  expect(bindCore(base,rules,p).race).toBe('Novel');
  p.raceId='wood-elf';
  expect(context(bindCore(base,rules,p)).hp_base).toBe(90);
});
it('applies proficiency from equipment even with no automatic level growth',()=>{
  const c=bindCore(base,s);
  c.inventory=[{equipped:true,quantity:1,effects:[{active:true,targetId:'proficiency',value:'3'}]}] as CharacterData['inventory'];
  c.skills=[{id:'jump',name:'Jump',value:'0',proficiencyMode:'expertise'}];
  expect(context(c)).toMatchObject({proficiency:3,jump:6});
});
it('upgrades template stat aliases without charging bonus points twice',()=>{
  const c=bindCore({...base,mainAttributes:[{id:'dexterity',name:'DEX',value:'35'}]},s);
  expect(allocated(c.mainAttributes!)).toBe(35);
  expect(context(c)).toMatchObject({dex:35,dex_mod:7,dexterity:35,dexterity_mod:7});
  expect(bindCore(c,s)).toEqual(c);
});
it('rejects unsafe, recursive and malformed shared expressions',()=>{
  for(const value of ['window.alert(1)','@hp_max + 2','@missing','1 / 0','@level +','0 || 5','1; return 1','min(1)'])
    expect(()=>parseRule('hp_max',value)).toThrow();
});
it('uses one exhaustion stage per bar with short, long and spell recovery',()=>{
  const exhausted=(n:number)=>bindCore({...base,bars:[...base.bars!,{id:'bar_exhaustion',name:'Exhaustion',currentValue:String(n),maxValue:'100'}]},s);
  expect(context(exhausted(1))).toMatchObject({ap_combat:2,ap_movement:5,ap_reaction:2});
  expect(context(exhausted(2))).toMatchObject({ap_combat:1,ap_movement:1,ap_reaction:1});
  expect(context(exhausted(3))).toMatchObject({ap_combat:0,ap_movement:0,ap_reaction:0});
  const rest=(n:number)=>applyCharacterTimeProgression(exhausted(n),'short-rest');
  expect(fatigue(rest(1))).toBe(0);expect(fatigue(rest(2))).toBe(2);
  const half=applyCharacterTimeProgression(exhausted(3),'long-rest');
  expect(fatigue(half)).toBe(3);
  expect(fatigue(applyCharacterTimeProgression(half,'long-rest'))).toBe(0);
  const heal=(stage:number,level:number)=>applyEffects(exhausted(stage),[{kind:'heal',amount:10,spell:true,level}]).sheet;
  expect(fatigue(heal(2,1))).toBe(2);
  expect(fatigue(heal(2,3))).toBe(0);
  expect(fatigue(heal(4,4))).toBe(4);
});
