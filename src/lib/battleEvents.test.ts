import {immunityCheck,ImmunityDecisionNeeded} from './statusImmunity';
import {alternativeTargetTag,validTemplate} from './battleEventSchema';
import {infectionEvent} from './infection';
import {scorchSuggestedMultiplier,suppressed,mentalMode,cleanseDefaultReason,commandTargetMode} from './combatRules';
import {describe,it,expect} from 'vitest';
import {combatSnapshot,quickCharacter,nextEncounterTurn,type BattleCombatant} from './battleEncounter';
import {castMessage,validSelection,applyEffects,reverseEffects,validGroups,type Operation} from './battleEvents';
import {readBlueprint} from './actionBlueprint';
import {initialDeath,deathBars,rollDeath,fullDeath} from './deathSave';
import {editVital} from './battleVitals';
import type {CharacterAction,CharacterStatus} from '../types/character';

const actor=(armorType=1)=>quickCharacter({name:'Test',ac:19,armor:100,hp:1001,armorType,initiative:0,ap:{reaction:1,movement:1,combat:1}},'x');
const entry:CharacterStatus={name:'Tritone',id:'t',description:'',effects:[],duration:'3'};
const action:CharacterAction={name:'Fa',id:'a',description:'',cost:'',usageRemaining:''};
const note=castMessage(entry,action,[{name:'Attack',value:19},{name:'Damage (Sound)',value:455,bonus:true},
  {name:'Damage+ (Psychic)',value:1885,bonus:true}],1,'');
const hit:Operation={kind:'damage',amount:455,attack:19,type:'Sound'};
const hp=(ops:Operation[],armor=1)=>combatSnapshot(applyEffects(actor(armor),ops).sheet).vitals.hp.current;

describe('chat resolution',()=>{
  it('prints and uses the same floored damage on both branches',()=>{
    expect(note.title).toBe('Tritone · Fa');
    expect(note.text).toBe('Attack 19 · Hasar 682 Ses / Kombo ise 2827 Psychic / Ses');
    expect(note.groups![0].combo![0]).toMatchObject({amount:2827,attack:19});
    expect(hp(note.groups![0].combo!,2)).toBe(-312);
    const mixed=actor(2);
    mixed.otherAttributes![0].value='15';
    mixed.resistances=[{id:'psychic',name:'Psychic',value:'50'},{id:'sound',name:'Ses',value:'25'}];
    const result=applyEffects(mixed,note.groups![0].combo!);
    expect(combatSnapshot(result.sheet).vitals.hp.current).toBe(1101-942-706);
    mixed.resistances[0].value='immune';
    expect(combatSnapshot(applyEffects(mixed,note.groups![0].combo!).sheet).vitals.hp.current).toBe(1101-706);
    mixed.resistances[1].value='immunity';
    expect(combatSnapshot(applyEffects(mixed,note.groups![0].combo!).sheet).vitals.hp.current).toBe(1001);
    expect(validSelection(note.groups!,[{targets:['a','b'],combo:false}])).toBe(false);
  });
  it('strict AC, dodge, block, critical and fumble',()=>{
    expect(hp([hit])).toBe(1001);
    expect(hp([hit],2)).toBe(874);
    expect(hp([hit],3)).toBe(874);
    expect(hp([{...hit,attack:20}])).toBe(646);
    expect(hp([{...hit,natural:20}])).toBe(191);
    expect(hp([{...hit,natural:1,attack:21}],2)).toBe(1001);
  });
  it('applies resistance after block and handles immunity',()=>{
    const sheet=actor(2);
    sheet.resistances=[{name:'Ses',id:'sound',value:'50'}];
    expect(combatSnapshot(applyEffects(sheet,[hit]).sheet).vitals.hp.current).toBe(988);
    sheet.resistances[0].value='immune';
    expect(combatSnapshot(applyEffects(sheet,[hit]).sheet).vitals.armor.current).toBe(100);
  });
  it('keeps later edits when undoing damage and a status',()=>{
    const result=applyEffects(actor(),[{...hit,attack:22},{kind:'status',status:{name:'Weakened',rounds:1,modifiers:{ac:-3}}}]);
    expect(combatSnapshot(result.sheet).vitals.ac).toBe(16);
    const after=editVital(result.sheet,{field:'hp',input:'-5'},'');
    const restore=reverseEffects(after,{...result,row:'a',createdAt:0});
    expect(restore.statuses).toEqual([]);
    expect(combatSnapshot(restore).vitals).toMatchObject({hp:{current:996},armor:{current:100},ac:19});
  });
  it('resolves typed groups, limits percent healing, and rejects invalid choices',()=>{
    const groups=[{label:'Friends',effects:[{kind:'healPercent' as const,amount:54}]},{label:'Enemies',effects:[hit]}];
    const blueprint=readBlueprint(JSON.stringify({version:1,type:'spell',name:'Song',actions:[{name:'Cast',battleEvent:groups}]}));
    expect(blueprint.actions[0].battleEvent).toEqual(groups);
    const pick={targets:['x','y'],combo:false};
    expect(validSelection(groups,[pick,pick])).toBe(false);
    expect(validSelection(groups,[pick,{targets:['z'],combo:false}])).toBe(true);
    const target=editVital(actor(),{field:'hp',input:'0'},'');
    const healed=applyEffects(target,groups[0].effects).sheet;
    expect(combatSnapshot(healed).vitals.hp.current).toBe(540);
    expect(combatSnapshot(applyEffects(healed,groups[0].effects).sheet).vitals.hp.current).toBe(1001);
    expect(validGroups([{label:'x',effects:[{kind:'damage',amount:'@arbitrary'}]}])).toBe(false);
  });
  it('restores suppressed armor on expiry and handles mixed area effects',()=>{
    const disable=castMessage({...entry,name:'Unfortissimo'},action,[{name:'CHA',value:30}],1,'');
    const after=applyEffects(actor(),disable.groups![0].effects).sheet;
    expect(combatSnapshot(after).vitals).toMatchObject({armor:{current:0},ac:9});
    expect(combatSnapshot({...after,statuses:[]}).vitals.armor.current).toBe(100);
    const mixed=castMessage(entry,{...action,battleEvent:[
      {label:'Friends',effects:[{kind:'healPercent',amountRoll:0}]},
      {label:'Enemies',effects:[{kind:'damage',amountRoll:1,attackRoll:2,type:'Sound'}]}
    ]},[{name:'Health',value:20},{name:'Damage',value:41,bonus:true},{name:'Attack',value:22}],1,'');
    expect(mixed.groups?.[1].effects[0]).toMatchObject({amount:61,attack:22});
  });
  it('saves must exceed DC, with target status applied only on failure',()=>{
    const g=castMessage({...entry,name:'Magical Melodies'},action,[{name:'CHA',value:15}],1,'').groups![0];
    expect(applyEffects(actor(),g.effects,()=>15).statuses).toHaveLength(1);
    expect(applyEffects(actor(),g.effects,()=>16).statuses).toHaveLength(0);
  });
});
describe('manual Downed status',()=>{
  const sheet=actor();
  const state=initialDeath(sheet);
  it('includes downed people in turn order and ignores stunned people',()=>{
    const rows=['fighting','stunned','downed'].map((status,i)=>({id:String(i),status,createdAt:i})) as BattleCombatant[];
    expect(nextEncounterTurn(rows,'0',1)).toEqual({turnId:'2',round:1});
  });
  it('natural 1 and 20 add two saves and totals at least 10 succeed',()=>{
    expect(rollDeath(sheet,{...state,bonus:20},[1,2]).next.failures).toBe(2);
    expect(rollDeath(sheet,{...state,bonus:-20},[20,2]).next.successes).toBe(2);
    expect(rollDeath(sheet,state,[10,2]).next.successes).toBe(1);
    expect(rollDeath(sheet,{...state,mode:'disadv'},[12,9]).next.failures).toBe(1);
    expect(rollDeath(sheet,{...state,mode:'adv'},[1,12]).next.successes).toBe(1);
  });
  it('applies initial effects once, respects ongoing changes and stops at three',()=>{
    const target={...sheet,statuses:[{...entry,deathSave:{initialSuccess:1,bonus:2,mode:'adv' as const}}]};
    const start=initialDeath(target);
    const next=rollDeath(target,start,[5,8]).next;
    expect(next.successes).toBe(2);
    const end=rollDeath(target,{...next,mode:'success'},[1,1]).next;
    expect(fullDeath(end)).toBe(true);
    expect(rollDeath(target,end,[9,1]).next).toEqual(end);
    expect(deathBars(target,end).bars.find(b=>b.id==='bar_death_success')?.currentValue).toBe('3');
  });
});

it('carries a named, explicit damage alternative through chat and DM selection',()=>{
  const msg=castMessage(entry,{...action,name:'Gümüş',battleEvent:[{
    label:'Tek hedef',limit:1,alternative:'Kanıbozuk ×2',alternativeTargetTag:'Kanıbozuk',
    effects:[{kind:'damage',attackRoll:0,amountRoll:1,type:'Slash'}],
    combo:[{kind:'damage',attackRoll:0,amountRoll:2,type:'Slash'}],
  }]},[{name:'A',value:23},{name:'B',value:180},{name:'C',value:360}],1,'');
  expect(msg.text).toContain('Kanıbozuk ×2 360');
  expect(msg.groups![0].combo![0]).toMatchObject({attack:23,amount:360});
  expect(hp(msg.groups![0].combo!)).toBe(741);
  const group=msg.groups![0];
  expect(alternativeTargetTag(group)).toBe('Kanıbozuk');
  expect(alternativeTargetTag({...group,alternativeTargetTag:undefined})).toBe('Kanıbozuk');
  expect(validGroups([{...group,limit:2}])).toBe(false);
  expect(validTemplate([{...group,combo:undefined}],3)).toBe(false);
  const manual={targets:['a'],combo:false,alternativeChoice:{row:'a',automatic:false}};
  expect(validSelection([group],[manual])).toBe(true);
  expect(validSelection([group],[{...manual,combo:true}])).toBe(true);
  expect(validSelection([group],[{...manual,targets:['b']}])).toBe(false);
});

it('calculates armor recovery and percentage damage from the target',()=>{
  const damaged=applyEffects(actor(),[{kind:'damage',amount:100}]).sheet;
  const repaired=applyEffects(damaged,[{kind:'armorPercent',amount:50}]).sheet;
  expect(combatSnapshot(repaired).vitals.armor.current).toBe(50);
  expect(hp([{kind:'currentHpDamage',amount:60}])).toBe(501);
});

describe('conditional events',()=>{
  it('checks caster thresholds before allowing target selection',()=>{
    const gated={...action,requireCheck:true,battleEvent:[{label:'Target',effects:[hit]}]};
    const cast=(value:number)=>castMessage(entry,gated,[{name:'INT',value,dc:10}],1,'');
    expect(cast(9).groups).toBeUndefined();
    expect(cast(10).groups).toHaveLength(1);
  });
  it('applies heavy armor temporarily and rolls a save only for legendary',()=>{
    const original=actor();
    const heavy=applyEffects(original,[{kind:'status',status:{name:'Pox',forceHeavy:true}}]);
    expect(combatSnapshot(heavy.sheet).vitals.armorType).toBe(3);
    const spell=castMessage({...entry,name:'Unfortissimo'},action,[{name:'CHA',value:12}],1,'').groups![0];
    expect(applyEffects(original,spell.combo!,()=>13).statuses).toHaveLength(0);
    expect(applyEffects(original,spell.combo!,()=>12).statuses).toHaveLength(1);
  });
  it('only credits available movement on a failed save and restores it on undo',()=>{
    const op:Operation={kind:'drainMovement',amount:1,save:{stat:'cha',dc:14}};
    const original=actor();
    const result=applyEffects(original,[op],()=>14);
    expect(result.stolen).toBe(1);
    expect(applyEffects(original,[op],()=>15).stolen).toBe(0);
    expect(applyEffects(result.sheet,[op],()=>1).stolen).toBe(0);
    const restored=reverseEffects(result.sheet,{...result,row:'x',createdAt:0});
    expect(combatSnapshot(restored).ap.movement.current).toBe(1);
    expect(applyEffects(original,[{kind:'bleed',amount:23}]).sheet.statuses?.at(-1)?.turnDamage).toBe(23);
  });
});

it('upgrades only after a second failed WIS save and restores the first on undo',()=>{
  const melody=castMessage({...entry,name:'Magical Melodies'},{...action,name:'Calming Melody',description:'Battle\nSLEEP\nMore'},[{name:'CHA',value:15}],1,'').groups![0];
  const one=applyEffects(actor(),melody.effects,()=>15);
  const two=applyEffects(one.sheet,melody.effects,()=>10);
  expect(two.sheet.statuses?.map(s=>s.name)).toEqual(['SLEEP']);
  expect(reverseEffects(two.sheet,{...two,row:'x',createdAt:0}).statuses).toEqual(one.sheet.statuses);
});
it('heals only actual damage after resistance and limits the heal to missing HP',()=>{
  const target=actor();
  target.resistances=[{id:'sound',name:'Sound',value:'50'}];
  const damage=castMessage(entry,{...action,speech:'heal'},[{name:'Attack',value:21},{name:'Damage (Sound)',value:455}],1,'');
  const result=applyEffects(target,damage.groups![0].effects);
  expect(result.healing).toBe(227);
  expect(combatSnapshot(result.sheet).vitals.hp.current).toBe(874);
  expect(combatSnapshot(applyEffects(result.sheet,[{kind:'heal',amount:result.healing}]).sheet).vitals.hp.current).toBe(1001);
});
it('catches on 18, otherwise stores the DM amount',()=>{
  const cast=(value:number)=>castMessage(entry,{...action,arcaneCatcher:true},[{name:'INT',value}],1,'').groups![0].effects[0];
  expect(applyEffects(actor(),[cast(18)]).sheet.statuses?.[0].actions?.[0].usageRemaining).toBe('1');
  expect(applyEffects(actor(),[{...cast(17),amount:230}]).sheet.statuses?.[0].storedDamage).toBe(230);
});

describe('status-driven combat',()=>{
  const buff=(tag:string):CharacterStatus=>({...entry,id:tag,name:tag,tags:[tag],active:true,sourceRow:'A',battleId:'battle',sourceStamp:10});
  it('splits before resistance, preserves damage types and prevents recursion',()=>{
    const target={...actor(),statuses:[buff('Protection')]};
    const op:Operation={kind:'damage',amount:151,type:'Psychic',soundBonus:51};
    const first=applyEffects(target,[op],()=>10,{battle:'battle'});
    expect(first.redirects[0]).toMatchObject({amount:75,type:'Psychic',soundBonus:25,protectorStamp:10});
    expect(combatSnapshot(first.sheet).vitals.armor.current).toBe(24);
    expect(applyEffects(target,first.redirects,()=>10,{battle:'battle'}).redirects).toEqual([]);
    expect(applyEffects(target,[op],()=>10,{battle:'other'}).redirects).toEqual([]);
  });
  it('replaces mental dice on upgrade, and reduces five modifiers for age',()=>{
    const op:Operation={kind:'status',status:{name:'Happy Melody',upgrade:'FRIEND'}};
    const first=applyEffects(actor(),[op]).sheet;
    expect(first.statuses?.at(-1)?.mental).toBe('plus');
    const second=applyEffects(first,[op]).sheet;
    expect(second.statuses?.map(s=>s.mental)).toEqual(['adv']);
    const aged=applyEffects(second,[{kind:'status',mechanic:'ageOutside',amount:9}],()=>20,{age:7,willing:true,extreme:true}).sheet;
    expect(aged.statuses?.at(-1)?.effects.map(e=>e.targetId)).toEqual(['str_mod','dex_mod','con_mod','int_mod','cha_mod']);
    const adult=applyEffects(aged,[{kind:'status',mechanic:'ageOutside',amount:9}],()=>20,{age:30,willing:true}).sheet;
    expect(adult.statuses).toHaveLength(2);
    expect(adult.statuses?.at(-1)?.effects).toHaveLength(0);
  });
  it('applies three selected infection components immediately and keeps timed poison separate',()=>{
    const result=applyEffects(actor(),infectionEvent([0,3,6],5)[0].effects,()=>10);
    expect(result.vision).toBe(true);
    expect(combatSnapshot(result.sheet).vitals.armor.current).toBe(0);
    expect(combatSnapshot(result.sheet).vitals.hp.current).toBe(1001);
    expect(result.sheet.statuses?.at(-1)).toMatchObject({turnDamage:50,duration:'2'});
  });
  it('checks Risk Analysis on the attacker, and intercepts physical projectiles with a pickup choice',()=>{
    const origin={actorStatuses:[buff('Risk Analysis')],target:'A',battle:'battle'};
    expect(applyEffects(actor(),[{...hit,attack:9}],()=>20,origin).riskWon).toBe(true);
    expect(applyEffects(actor(),[hit],()=>20,{...origin,target:'B'}).riskWon).toBe(false);
    const target={...actor(),statuses:[buff('Anti Projectile')]};
    const projectile:Operation={kind:'damage',projectile:true,amount:200};
    const result=applyEffects(target,[projectile]);
    expect(result.sheet.statuses?.at(-1)?.actions?.[0].options).toHaveLength(2);
    expect(combatSnapshot(result.sheet).vitals.armor.current).toBe(100);
    expect(combatSnapshot(applyEffects(target,[{...projectile,spell:true,level:3}]).sheet).vitals.armor.current).toBe(0);
    expect(combatSnapshot(applyEffects(target,[{...projectile,spell:true,level:4}]).sheet).vitals.hp.current).toBe(901);
  });
});

describe('Purifying Scorch per-target choice',()=>{
  const spell:Operation={kind:'damage',amount:125,type:'Holy',mechanic:'scorch',spell:true};
  const groups=[{label:'Konideki hedefler',effects:[spell]}];
  const selected={targets:['ordinary','sick'],combo:false};
  it('requires an explicit valid multiplier for every selected target',()=>{
    expect(validSelection(groups,[selected])).toBe(false);
    expect(validSelection(groups,[{...selected,scorch:[{row:'ordinary',multiplier:1}]}])).toBe(false);
    expect(validSelection(groups,[{...selected,scorch:[{row:'ordinary',multiplier:1},{row:'sick',multiplier:3}]}])).toBe(true);
    expect(validSelection(groups,[{...selected,scorch:[{row:'ordinary',multiplier:3},{row:'ordinary',multiplier:1}]}])).toBe(false);
  });
  it('suggests triples for active poison, disease or carriers, and respects cleansing',()=>{
    const poison={...entry,name:'Poison',tags:['Poison'],active:true};
    const cleansed={...entry,name:'Cleansed',tags:['Cleansed'],active:true};
    expect(scorchSuggestedMultiplier(actor())).toBe(1);
    expect(scorchSuggestedMultiplier({...actor(),statuses:[poison]})).toBe(3);
    expect(scorchSuggestedMultiplier({...actor(),statuses:[{...poison,active:false}]})).toBe(1);
    expect(scorchSuggestedMultiplier({...actor(),tags:['Hastalık taşıyıcı']})).toBe(3);
    expect(scorchSuggestedMultiplier({...actor(),tags:['Zehir taşıyıcı'],statuses:[cleansed]})).toBe(1);
    expect(scorchSuggestedMultiplier({...actor(),tags:['Zehir taşıyıcı'],statuses:[cleansed,poison]})).toBe(3);
  });
  it('honors the manual choice independently of poison or disease tags',()=>{
    const sick={...actor(),tags:['Zehir taşıyıcı'],statuses:[{...entry,name:'Poison',tags:['Poison'],active:true}]};
    const normal=applyEffects(sick,[spell],()=>10,{scorchMultiplier:1});
    const triple=applyEffects(actor(),[spell],()=>10,{scorchMultiplier:3});
    expect(combatSnapshot(normal.sheet).vitals.hp.current).toBe(976);
    expect(combatSnapshot(triple.sheet).vitals.hp.current).toBe(726);
    expect(normal.summary).toContain('DM: Zehir/hastalık');
    expect(normal.sheet.statuses?.some(s=>s.name==='Poison')).toBe(false);
    const shield={...actor(),statuses:[{...entry,name:'Spell Shield',active:true,tags:['Spell Shield']}]};
    const blocked=applyEffects(shield,[spell],()=>10,{scorchMultiplier:3,shieldDecision:'spend'});
    expect(combatSnapshot(blocked.sheet).vitals.hp.current).toBe(1001);
    expect(blocked.summary).not.toContain('arındır');
  });
});

it('posts Detect Tainted as an informational spell even with a legacy target template',()=>{
  const detect={...action,name:'Cast',mechanic:'detect',battleEvent:[{label:'Adaylar',effects:[{kind:'status' as const,status:{name:'Detected'}}]}]};
  const result=castMessage({...entry,name:'Detect Tainted'},detect,[],1,'');
  expect(result).toEqual({title:'Detect Tainted',text:'Kullanıldı · DM algılananları bildirir.'});
});

describe('Infecto Parabellum components',()=>{
  const apply=(parts:number[],sheet=actor())=>applyEffects(sheet,infectionEvent(parts,5)[0].effects,()=>10);
  it('decay reverses flat and percentage healing through armor',()=>{
    const infected=apply([1,4,7]).sheet;
    expect(infected.statuses?.map(s=>s.durationType)).toEqual(['battle','battle','battle']);
    const flat=applyEffects(infected,[{kind:'heal',amount:160}]);
    expect(combatSnapshot(flat.sheet).vitals.hp.current).toBe(941);
    const percent=applyEffects(infected,[{kind:'healPercent',amount:20}]);
    expect(combatSnapshot(percent.sheet).vitals.hp.current).toBe(901);
    expect(percent.summary).toContain('Decay');
  });
  it('limits maximum and current MAP including after refill and restores maximum on expiry',()=>{
    const c=quickCharacter({name:'MAP',hp:100,ac:10,armor:0,armorType:1,ap:{reaction:1,movement:6,combat:4},initiative:0},'m');
    const infected=apply([2,4,7],c).sheet;
    expect(combatSnapshot(infected).ap.movement).toEqual({current:4,max:4});
    const recovered={...infected,statuses:infected.statuses?.filter(s=>!s.tags?.includes('Reduced Movement'))};
    expect(combatSnapshot(recovered).ap.movement).toEqual({current:4,max:6});
  });
  it('applies vision suppression, ranged/perception and strength dice rules and two-turn poison',()=>{
    const c={...actor(),statuses:[{...entry,name:'Darkvision',tags:['Darkvision'],active:true}]};
    const afflicted=apply([4,5,7],c).sheet;
    const ss=afflicted.statuses!;
    expect(suppressed(ss[0],ss)).toBe(true);
    expect(mentalMode(ss,'str').bonus).toBe(-1);
    expect(mentalMode(ss,'perception').bonus).toBe(-1);
    expect(mentalMode(ss,'dex').bonus).toBe(0);
    expect(applyEffects(actor(),[{...hit,attack:20,projectile:true}],()=>10,{actorStatuses:ss}).summary).toContain('Iska');
    const periodic=apply([3,6,8]).sheet;
    expect(periodic.statuses?.find(s=>s.turnDamage)).toMatchObject({turnDamage:50,duration:'2',durationType:'round'});
    expect(periodic.statuses?.find(s=>s.tags?.includes('Pain'))).toMatchObject({durationType:'battle'});
  });
  it('doubles armor damage without doubling overflow HP damage and exempts dwarf metal',()=>{
    const infected=apply([1,8,9]).sheet;
    const result=applyEffects(infected,[{kind:'damage',amount:70}]);
    expect(combatSnapshot(result.sheet).vitals).toMatchObject({armor:{current:0},hp:{current:981}});
    const dwarf=apply([1,8,9],{...actor(),tags:['Cüce metali']}).sheet;
    expect(combatSnapshot(applyEffects(dwarf,[{kind:'damage',amount:70}]).sheet).vitals).toMatchObject({armor:{current:30},hp:{current:1001}});
  });
});

describe('Poxigor Bioknight’s Bless selection',()=>{
  const low={...entry,id:'low',name:'Low spell',spellLevel:3,active:true};
  const high={...entry,id:'high',name:'High spell',spellLevel:4,active:true};
  const legacy={...entry,id:'legacy',name:'Legacy effect',spellLevel:0,active:true};
  const poison={...entry,id:'poison',name:'Poison',tags:['Poison'],active:true};
  const inactive={...entry,id:'inactive',name:'Inactive spell',spellLevel:1,active:false};
  const heal:Operation={kind:'heal',mechanic:'cleanse',spell:true,amount:50};
  const c={...actor(),statuses:[low,high,legacy,poison,inactive]};
  it('recommends only known low-level active spells and explicit disease/curse/poison effects',()=>{
    expect(c.statuses.filter(cleanseDefaultReason).map(s=>s.id)).toEqual(['low','poison']);
  });
  it('removes exactly the chosen statuses, including optional higher-level effects, and reverses them',()=>{
    const result=applyEffects(c,[heal],()=>10,{cleanseIds:['high','legacy']});
    expect(result.removed.map(s=>s.id)).toEqual(['high','legacy']);
    expect(result.sheet.statuses?.map(s=>s.id)).toEqual(['low','poison','inactive']);
    expect(applyEffects(c,[heal],()=>10,{cleanseIds:[]}).removed).toEqual([]);
  });
  it('validates target-bound, unique status choices',()=>{
    const groups=[{label:'Hedef',limit:1,effects:[heal]}],base={targets:['a'],combo:false};
    expect(validSelection(groups,[{...base,cleanse:[{row:'a',statusIds:['low'],knownIds:['low','high']}]}])).toBe(true);
    expect(validSelection(groups,[{...base,cleanse:[{row:'b',statusIds:['low']}]}])).toBe(false);
    expect(validSelection(groups,[{...base,cleanse:[{row:'a',statusIds:['low','low']}]}])).toBe(false);
  });
});

describe('Command Bad-blood target types',()=>{
  const command:Operation={kind:'status',mechanic:'command',spell:true,save:{stat:'wis',dc:10},status:{name:'Command Bad-blood'}};
  const perform=(tags:string[],rolls:number[],override=false)=>{
    let count=0;
    const sheet={...actor(),tags};
    const result=applyEffects(sheet,[command],()=>rolls[count++]??20,{commandFatal:override});
    return {result,count};
  };
  it('automatically commands normal bad blood, and uses one WIS die for ancient bad blood',()=>{
    const normal=perform(['Kanıbozuk'],[20]);
    expect(normal.count).toBe(0);
    expect(normal.result.statuses).toHaveLength(1);
    const ancient=perform(['Kanıbozuk','Kadim'],[11,1],true);
    expect(ancient.count).toBe(1);
    expect(ancient.result.statuses).toHaveLength(0);
  });
  it('applies advantage to tagged or manually confirmed fatal illness and keeps tags unchanged',()=>{
    const tagged=perform(['Ölümcül hasta'],[1,20]);
    expect(tagged.count).toBe(2);
    expect(tagged.result.statuses).toHaveLength(0);
    const missing=perform([],[1,1]);
    expect(missing.count).toBe(0);
    expect(missing.result.statuses).toHaveLength(0);
    const override=perform([],[1,2],true);
    expect(override.count).toBe(2);
    expect(override.result.statuses).toHaveLength(1);
    expect(override.result.sheet.tags).toEqual([]);
    expect(commandTargetMode(['Kanıbozuk','Ölümcül hasta'],true)).toBe('automatic');
  });
  it('validates that every override is a unique selected target in a command group',()=>{
    const groups=[{label:'Alan',effects:[command]}],base={targets:['a','b'],combo:false};
    expect(validSelection(groups,[{...base,commandFatal:['b']}])).toBe(true);
    expect(validSelection(groups,[{...base,commandFatal:['c']}])).toBe(false);
    expect(validSelection(groups,[{...base,commandFatal:['b','b']}])).toBe(false);
  });
});

describe('status immunity',()=>{
  const poison:Operation={kind:'status',status:{name:'Mist',tags:['Poison','Disease'],modifiers:{ac:-5}}};
  it('distinguishes numeric 100, equipped immunity and inactive effects',()=>{
    const sheet=actor();
    sheet.resistances=[{id:'resistance_poison',name:'Zehir',value:'100'}];
    const checkImmunity=immunityCheck(new Map(),'a','Test');
    const cast=()=>applyEffects(sheet,[poison],()=>1,{checkImmunity});
    expect(cast().statuses).toHaveLength(1);
    sheet.inventory=[{id:'coat',name:'Coat',status:'equipped',macros:[],quantity:1,equipped:true,description:'',effects:[
      {id:'immune',targetId:'resistance_poison',value:'IMMUNITY',active:true}
    ]}];
    expect(cast).toThrow(ImmunityDecisionNeeded);
    sheet.inventory[0].equipped=false;
    expect(cast().statuses).toHaveLength(1);
  });
  it('checks only after saves and leaves other effects intact',()=>{
    const sheet=actor();
    sheet.resistances=[{id:'poison',name:'Poison',value:'immune'},{id:'disease',name:'Disease',value:'immune'}];
    const decisions=new Map<string,boolean>();
    const origin=()=>({checkImmunity:immunityCheck(decisions,'a','Test')});
    expect(applyEffects(sheet,[{...poison,save:{stat:'wis',dc:1}}],()=>20,origin()).statuses).toHaveLength(0);
    const cast=()=>applyEffects(sheet,[{kind:'damage',amount:10},poison],()=>1,origin());
    try{cast();throw Error('Expected prompt')}catch(error){
      if(!(error instanceof ImmunityDecisionNeeded))throw error;
      expect(error.warning.reasons).toEqual(['Poison','Disease']);
      decisions.set(error.id,true);
      expect(cast().statuses).toHaveLength(0);
      expect(combatSnapshot(cast().sheet).vitals.armor.current).toBe(90);
      decisions.set(error.id,false);
      expect(combatSnapshot(cast().sheet).vitals.ac).toBe(14);
    }
  });
  it('honors temporary Acid immunity without a pre-existing resistance row',()=>{
    const sheet=applyEffects(actor(),[{kind:'status',status:{name:'Asit Immunity',tags:['Buff','Immune'],grantsImmunity:'resistance_acid'}}]).sheet;
    const checkImmunity=immunityCheck(new Map(),'a','Test');
    expect(()=>applyEffects(sheet,[{kind:'status',status:{name:'Acid cloud',tags:['Acid']}}],()=>1,{checkImmunity})).toThrow(ImmunityDecisionNeeded);
    expect(applyEffects(sheet,[{kind:'damage',amount:40,type:'Acid'}]).bars).toHaveLength(0);
  });
  it('checks Scared against Fear and checks Taunt only on upgrade',()=>{
    const sheet=actor();
    sheet.resistances=[{id:'fear',name:'Fear',value:'immune'},{id:'taunt',name:'Taunt',value:'immune'}];
    const checkImmunity=immunityCheck(new Map(),'a','Test');
    expect(()=>applyEffects(sheet,[{kind:'status',status:{name:'Terror',tags:['Scared']}}],()=>1,{checkImmunity})).toThrow(ImmunityDecisionNeeded);
    const melody:Operation={kind:'status',status:{name:'Irritating Melody',upgrade:'TAUNT'}};
    const first=applyEffects(sheet,[melody],()=>1,{checkImmunity}).sheet;
    expect(()=>applyEffects(first,[melody],()=>1,{checkImmunity})).toThrow(ImmunityDecisionNeeded);
    expect(first.statuses?.[0].name).toBe('Irritating Melody');
  });
});
