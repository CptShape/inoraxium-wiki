import { describe, expect, it } from 'vitest';
import { emptyAutomation, previewAction, type Target } from './actionBlueprint';
import { actionIssue, bindAction, removeMacro } from './actionEditor';
import type { CharacterAction, CharacterGeneralItem } from '../types/character';

const action: CharacterAction = {
  id:'attack',name:'Shot',description:'',cost:'',usageRemaining:'',
  macros:['Unused','Attack','Damage','DC'].map(name => ({id:name,name,formula:'1d20'})),
  battleEvent:[{label:'Target',effects:[{kind:'damage',attackRoll:1,amountRoll:2}],
    combo:[{kind:'damage',amountRoll:2,dcRoll:3,save:{stat:'wis',dc:10}}]}],
  automation:emptyAutomation(),
};
const choices: Target[] = [{kind:'bar',name:'AP',id:'ap',base:3,value:3}];

describe('action editor', () => {
  it('preserves index bindings for normal, combo and option effects without mutating the original', () => {
    const input = {...action,options:[{label:'Ice',battleEvent:[{label:'Cold',effects:[{kind:'damage' as const,amountRoll:2}]}]}]};
    expect(removeMacro(input,-1,1)).toBeUndefined();
    expect(removeMacro(input,-1,3)).toBeUndefined();
    const next = removeMacro(input,-1,0)!;
    expect(next.battleEvent?.[0]).toMatchObject({effects:[{attackRoll:0,amountRoll:1}],combo:[{amountRoll:1,dcRoll:2}]});
    expect(next.options?.[0].battleEvent?.[0].effects[0].amountRoll).toBe(1);
    expect(input.macros).toHaveLength(4);
    expect(input.battleEvent?.[0].effects[0].attackRoll).toBe(1);
    expect(actionIssue(next,[],choices)).toBe('');
  });

  it('does not remap a shared event out from under a different set of rolls', () => {
    const input = {...action,options:[{label:'Ice',macros:structuredClone(action.macros)}]};
    expect(removeMacro(input,0,0)).toBeUndefined();
    expect(removeMacro(input,-1,0)).toBeUndefined();
    input.options[0].macros = [];
    expect(actionIssue(input,[],choices)).toContain('Ice');
  });

  it('binds option-only costs and checks every option even if the first one is valid', () => {
    const input:CharacterAction = {...action,battleEvent:undefined,options:[
      {label:'Ice',costs:[{kind:'bar',name:'AP',amount:1}]}, {label:'Fire',costs:[{kind:'bar',name:'Mana',amount:2}]},
    ]};
    expect(actionIssue(input,[],choices)).toContain('Fire');
    input.options!.pop();
    expect(actionIssue(input,[],choices)).toBe('');
    expect(bindAction(input,choices).options?.[0].costs?.[0].targetId).toBe('ap');
    expect(input.options![0].costs![0].targetId).toBeUndefined();
  });

  it('allows manual edits without a plan and validates a branching d20 as a single roll', () => {
    expect(bindAction({...action,automation:undefined},choices).automation).toBeUndefined();
    const entry: CharacterGeneralItem = {id:'book',name:'Book',quantity:1,macros:[],status:'unequipped',description:''};
    const branch:CharacterAction = {...action,macros:[],battleEvent:[{label:'Target',effects:[{kind:'heal',amountRoll:0}]}],
      rollResolution:{modifierId:'cha_mod',outcomes:[{label:'Heal',description:''}]}};
    expect(actionIssue(branch,[],choices)).toBe('');
    expect(previewAction(entry,branch,choices).reason).toBe('');
    branch.battleEvent![0].effects[0].amountRoll = 1;
    expect(actionIssue(branch,[],choices)).toContain('Hedefler');
    expect(previewAction(entry,branch,choices).reason).toContain('Geçersiz');
  });
});
