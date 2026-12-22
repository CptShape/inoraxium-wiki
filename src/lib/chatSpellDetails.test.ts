import { describe, expect, it } from 'vitest';
import { findChatSpell } from './chatSpellDetails';
import type { CharacterSpell } from '../types/character';

const spell = (name: string): CharacterSpell => ({
  id:name,name,description:'Original explanation',level:'Level 2',resourceCost:'2 AP',usageRemaining:'',totalUsage:'',magicSchool:'Poxmaster',color:'',macros:[],
  actions:[{id:'cast',name:'Cast',description:'',cost:'2 AP',usageRemaining:''},
    {id:'note',name:'Si (Level 1)',description:'',cost:'1 AP',usageRemaining:'',options:[{label:'Extra'}]}]
});
describe('spell details from chat',()=>{
  it('resolves a plain spell, repeated result and permanent note mode',()=>{
    const spells=[spell('Tritone'),spell('Detect Tainted')];
    expect(findChatSpell(spells,'Detect Tainted')?.action?.id).toBe('cast');
    expect(findChatSpell(spells,'Reroll · Tritone · Si')?.action?.id).toBe('note');
    expect(findChatSpell(spells,'Initiative')).toBeUndefined();
  });
  it('opens a spell granted by equipment without treating regular attacks as spells',()=>{
    const inventory=[{id:'sword',name:'Sword',status:'equipped',quantity:1,description:'',macros:[],actions:[
      {...spell('A').actions![0],name:'Ray',embeddedSpellLevel:4},
      {...spell('B').actions![0],name:'Strike'}
    ]}];
    expect(findChatSpell([],'Sword · Ray',inventory)?.spell.level).toBe('Level 4');
    expect(findChatSpell([],'Sword · Strike',inventory)).toBeUndefined();
  });
  it('uses the longest matching spell name and selected option',()=>{
    const spells=[spell('Wave'),spell('Wave · Echo')];
    expect(findChatSpell(spells,'Wave · Echo · Si (Level 1) · Extra')).toMatchObject({spell:{name:'Wave · Echo'},action:{id:'note'},optionIndex:0});
  });
});
