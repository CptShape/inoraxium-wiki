import { expect, it } from 'vitest';
import { matchesActionKind } from './actionKind';
import type { CharacterAction, CharacterGeneralItem } from '../types/character';

const item: CharacterGeneralItem = {id:'i', name:'Test', status:'', quantity:1, description:'', macros:[]};
const action: CharacterAction = {id:'a', name:'Use', description:'', cost:'', usageRemaining:'', category:'Control'};

it('finds damage in alternate outcomes, options and periodic statuses without changing the primary category',()=>{
  const actions: CharacterAction[] = [
    {...action,battleEvent:[{label:'Choice',effects:[],combo:[{kind:'damage',amount:5}]}]},
    {...action,options:[{label:'Toxin',battleEvent:[{label:'Target',effects:[
      {kind:'status',status:{name:'Poison',turnDamage:5}}]}]}]},
    {...action,options:[{label:'Blade',macros:[{id:'m',name:'Kesme Hasarı',formula:'100'}]}]},
    {...action,battleEvent:[{label:'Target',effects:[{kind:'bleed',amount:10}]}]},
  ];
  for(const candidate of actions){
    expect(matchesActionKind(item,candidate,'Attack')).toBe(true);
    expect(matchesActionKind(item,candidate,'Control')).toBe(true);
  }
});

it('does not treat HP costs or descriptive text as damage',()=>{
  expect(matchesActionKind(item,{...action,description:'Protect from attack damage',automation:{
    conditions:[],statuses:[],gains:[],costs:[{kind:'bar',name:'HP',targetId:'bar_hp',amount:10}]
  }},'Attack')).toBe(false);
});
