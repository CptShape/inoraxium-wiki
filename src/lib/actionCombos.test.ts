import { describe, expect, it } from 'vitest';
import { actionKey, grantedSteps, copyCombos, moveStep, newStep, stepTitle, type ActionRow } from './actionCombos';
import type { CharacterData, CharacterSpell } from '../types/character';

const song = (id:string):CharacterSpell=>({
  id, name:'Magical Melodies', description:'', level:'1', magicSchool:'Bard', color:'',
  resourceCost:'', usageRemaining:'', totalUsage:'', macros:[],
  actions:['Calming Melody','Happy Melody'].map((name,index)=>({
    id:id+index, name, description:'', cost:'2 AP', usageRemaining:'3',
  })),
});
const spell = song('song');
const row:ActionRow = {source:'spells', entry:spell, action:spell.actions![0]};

describe('combo references',()=>{
  it('keeps repeated steps independent without copying costs or usage',()=>{
    const first = newStep(row), second = newStep(row);
    expect(first.id).not.toBe(second.id);
    expect(actionKey(first)).toEqual(actionKey(second));
    expect(first).not.toHaveProperty('usageRemaining');
    expect(first.label).toBe('Magical Melodies · Calming Melody');
    expect(stepTitle({...row,action:{...row.action,name:'Cast'}})).toBe('Magical Melodies · Cast');
    const steps = [first,second];
    expect(moveStep(steps,second.id,first.id)).toEqual([second,first]);
    expect(moveStep(steps,'missing',first.id)).toBe(steps);
    expect(steps[0]).toBe(first);
  });
  it('rebinds repeated steps and separate modes to a duplicated character',()=>{
    const steps = [newStep(row),newStep({...row,action:spell.actions![1]}),newStep(row)];
    const original:CharacterData = {id:'a',name:'A',className:'Bard',race:'Human',spells:[spell],
      combos:[{id:'one',name:'Opener',steps}]};
    const copy = {...original,id:'b',spells:[song('copy')]};
    const [combo] = copyCombos(original,copy);
    expect(combo.id).not.toBe('one');
    expect(combo.steps.map(s=>s.actionId)).toEqual(['copy0','copy1','copy0']);
    expect(combo.steps.every(s=>s.entryId==='copy')).toBe(true);
    expect(new Set([...steps,...combo.steps].map(s=>s.id)).size).toBe(6);
  });
});

it('resolves renewed temporary combo actions only when declared by a grant',()=>{
  const mode={...row.action,name:'Si',id:'new'};
  const grant:ActionRow={...row,action:{...row.action,effects:[{id:'effect',effectType:'status',value:'',targetId:'',
    statusEntry:{name:'Tritone',actions:[mode]}}]}};
  const current:ActionRow={source:'statuses',entry:{name:'Tritone',id:'new-status',duration:'3',description:'',effects:[],actions:[mode]},action:mode};
  const expired={...newStep(current),actionId:'expired',entryId:'old-status'};
  expect(grantedSteps([current])(expired)).toBeUndefined();
  expect(grantedSteps([grant])(expired)?.matches).toEqual([]);
  expect(grantedSteps([grant,current])(expired)?.matches).toEqual([current]);
  expect(grantedSteps([grant,current])({...expired,source:'spells'})).toBeUndefined();
  const second={...current,entry:{...current.entry,name:'Tritone (2)'}};
  expect(grantedSteps([grant,current,second])(expired)?.matches).toHaveLength(2);
});
