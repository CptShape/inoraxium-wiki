import { describe, expect, it } from 'vitest';
import { combatSnapshot, initiativeEffects, quickCharacter } from './battleEncounter';
import { acStatuses, adjustedValue, editVital } from './battleVitals';
import { applyCharacterTimeProgression } from './characterTime';
import { battlePrompts, startPlan } from './battleStart';

const base = quickCharacter({name:'Knight',ac:16,hp:45,armor:20,armorType:2,initiative:3,
  stats:{wis:14,str:18},ap:{combat:4,reaction:2,movement:3}},'knight');

describe('live combat sheet edits',()=>{
  it('distinguishes deltas from set values and rejects partial input',()=>{
    expect(['+3','-4','0','12','-','1e3','', '++2'].map(x=>adjustedValue(10,x)))
      .toEqual([13,6,0,12,undefined,undefined,undefined,undefined]);
    expect(combatSnapshot(editVital(base,{field:'hp',input:'-8'},'a')).vitals.hp).toEqual({current:37,max:45});
    expect(combatSnapshot(editVital(base,{field:'armor',input:'+4'},'a')).vitals.armor).toEqual({current:24,max:20});
  });
  it('stacks removable AC statuses above a formula and expires them after battle',()=>{
    const sheet=structuredClone(base);
    sheet.otherAttributes![0].value='12 + @str_mod';
    const a=editVital(sheet,{field:'ac',input:'+2'},'a');
    const b=editVital(a,{field:'ac',input:'15'},'b');
    expect(acStatuses(b).map(entry=>entry.values)).toEqual(['2','-3']);
    expect(combatSnapshot(b).vitals.ac).toBe(15);
    expect(combatSnapshot(editVital(b,{remove:'b'},'c')).vitals.ac).toBe(18);
    expect(combatSnapshot(applyCharacterTimeProgression(b,'end-battle')).vitals.ac).toBe(16);
    expect(b.otherAttributes![0].value).toBe('12 + @str_mod');
  });
  it('keeps the initiative total separate from the equipment bonus, including older selections',()=>{
    const sheet=structuredClone(base);
    sheet.inventory=[{id:'coat',name:'Tunic',quantity:1,equipped:true,description:'',status:'',macros:[],
      battleStart:[{id:'mithral',kind:'choice',label:'Time',options:[
        {label:'Day',bonus:{initiative:2,reaction:1}},{label:'Night',bonus:{advantage:true,reaction:2}}]}]}];
    const prompts=battlePrompts(sheet.inventory);
    sheet.inCombat=true;
    sheet.statuses=[{id:'a',name:'Curse',description:'',duration:'-',effects:[],rollModifier:-1}];
    for (const choice of [0,1]) {
      const plan=startPlan(prompts,{[prompts[0].key]:String(choice)},sheet.bars!,2)!;
      sheet.battleResources={...plan.battle,initiative:27};
      for (const legacy of [false,true]) {
        if (legacy) {delete sheet.battleResources.initiativeBonus; delete sheet.battleResources.advantage;}
        expect(initiativeEffects(sheet).advantage).toBe(choice===1);
        expect(combatSnapshot(sheet)).toMatchObject({wis:2,initiativeBonus:choice===0?4:2});
      }
    }
  });
});
