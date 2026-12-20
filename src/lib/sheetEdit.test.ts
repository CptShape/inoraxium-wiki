import { describe, expect, it } from 'vitest';
import { mergeEdit, sameField } from './sheetEdit';
import { afterResistance, immune } from './resistance';
import { buildCharacterFormulaContext } from './characterContext';
import type { CharacterData } from '../types/character';

describe('live sheet changes',()=>{
  it('does not treat reordered Firestore maps as player edits',()=>{
    expect(sameField([{id:'coat',effects:[],hidden:undefined}],[{effects:[],id:'coat'}])).toBe(true);
    expect(sameField({value:3},{value:4})).toBe(false);
  });
  it('keeps other edits inside the same entry and additions, without resurrecting deletions',()=>{
    const hp = {id:'hp',currentValue:'50',maxValue:'60'};
    const mana = {id:'mana',currentValue:'4'};
    const shield = {id:'shield',currentValue:'3'};
    expect(mergeEdit([hp,mana],[{...hp,currentValue:'30'},mana],[{...hp,maxValue:'80'},shield]))
      .toEqual([{...hp,currentValue:'30',maxValue:'80'},shield]);
    expect(mergeEdit([hp,mana],[hp],[hp,shield,mana])).toEqual([hp,shield]);
  });
  it('removes cleared optional fields, keeps unrelated server fields',()=>{
    expect(mergeEdit({battleResources:{kills:1}},{battleResources:undefined},
      {name:'Rin',battleResources:{kills:1}})).toEqual({name:'Rin'});
  });
  it('keeps explicit immunity separate from percentages and respects effect activation',()=>{
    const character = {resistances:[{id:'ice',value:'-25'}],
      statuses:[{active:true,effects:[{targetId:'ice',value:' ImmUne '},{targetId:'ice',value:'10'}]}]} as CharacterData;
    expect(buildCharacterFormulaContext(character).ice).toBe(100);
    character.statuses![0].active=false;
    expect(buildCharacterFormulaContext(character).ice).toBe(-25);
    expect(immune('IMMUNITY')).toBe(true);
    expect(immune('100')).toBe(false);
    expect(afterResistance(100,50)).toBe(50);
    expect(afterResistance(100,-25)).toBe(125);
    expect(afterResistance(100,120)).toBe(0);
  });
});
