import {expect,it} from 'vitest';
import type {CharacterAction,CharacterInventoryItem,CharacterData} from '../types/character';
import {executeAction,type Sheet} from './actionBlueprint';
import {boundSword,checkCurse,equipUpdate,makeBlightGear,mentalThreat,whipTarget} from './gearActions';
import {applyEffects} from './battleEvents';
import {applyCharacterTimeProgression} from './characterTime';

function action(mechanic:string):CharacterAction{
 return {id:mechanic,name:mechanic,mechanic,description:'',usageRemaining:'',cost:'',manualOutcome:true,
   automation:{conditions:[],gains:[],statuses:[],costs:[]}};
}
function gear(...actions:CharacterAction[]):CharacterInventoryItem{
 return {id:'gear',name:'Weapon',description:'',status:'equipped',equipped:true,quantity:1,macros:[],actions};
}
function fixture(item:CharacterInventoryItem):Sheet{
 return {inCombat:true,attributes:[],values:{},statuses:[],inventory:[item],generalItems:[],spells:[],
  bars:['bar_hp','bar_cap','bar_map'].map((id,i)=>({id,name:['HP','Combat AP','Movement AP'][i],currentValue:'10',maxValue:'10'}))};
}
const use=(sheet:Sheet,id:string,units=0)=>executeAction(sheet,'inventory','gear',id,1,0,units);

it('locks in the drinker’s CON modifier on use without mutating the recipe',()=>{
 const drink=action('use');
 drink.automation!.statuses=[{name:'Potion',tags:['Boiling Blood'],description:'',duration:3,unit:'round',modifiers:[]}];
 const sheet=fixture(gear(drink));
 sheet.values.con_mod=4;
 const cast=use(sheet,'use');
 expect(cast.statuses[0].duration).toBe('7');
 expect(cast.resolvedAction.previewText).toContain('7 tur');
 expect(drink.automation!.statuses[0].duration).toBe(3);
});

it('reloads just one chamber at a time and only replaces combat cost for three turns',()=>{
 const c=fixture(gear({...action('smallChamber'),usageRemaining:'0',maxUsage:'2'},{...action('reload'),rechargeActionId:'smallChamber'},action('overlook')));
 expect(()=>use(c,'smallChamber')).toThrow(/Hazne boş/);
 const first=use(c,'reload');
 expect(first.inventory[0].actions![0].usageRemaining).toBe('1');
 expect(first.bars[1].currentValue).toBe('9');
 const marked={...c,...use({...c,...first},'overlook')};
 const full=use(marked,'reload');
 expect(full.bars[2].currentValue).toBe('9');
 expect(()=>use({...marked,...full},'reload')).toThrow(/dolu/);
 let status=marked.statuses;
 for(let i=0;i<3;i++)status=applyCharacterTimeProgression({statuses:status} as CharacterData,'end-turn').statuses!;
 expect(use({...marked,statuses:status},'reload').bars[1].currentValue).toBe('8');
});

it('makes the exit conditional and consumes the guaranteed hit on an attack only',()=>{
 const c=fixture(gear(action('vesselHide'),action('vesselExit'),action('other'),{...action('strike'),macros:[{id:'attack',name:'Attack',formula:'1d20'}]}));
 expect(()=>use(c,'vesselExit')).toThrow(/cesed/);
 const hidden={...c,...use(c,'vesselHide')};
 expect(()=>use(hidden,'vesselHide')).toThrow(/çık/);
 const out={...c,...use(hidden,'vesselExit')};
 const hit=use({...out,...use(out,'other')},'strike');
 expect(hit.resolvedAction.forcedCritical).toBe(true);
 expect(use({...out,...hit},'strike').resolvedAction.forcedCritical).toBeUndefined();
 const result=applyEffects({bars:c.bars} as CharacterData,[{kind:'damage',attack:-10,natural:1,amount:3,forcedCritical:true}]);
 expect(result.hit).toBe(true);
 expect(result.damageDealt).toBe(6);
});

it('stores independent forged descriptions, preserving one use per item',()=>{
 const c=fixture(gear());
 const item=makeBlightGear('  Karışım A  '),second=makeBlightGear('B');
 expect(()=>makeBlightGear('  ')).toThrow();
 expect(item.actions![0].battleEvent![0].effects[0].status?.description).toBe('Karışım A');
 c.generalItems=[item,second];
 const apply=()=>executeAction(c,'generalItems',item.id,item.actions![0].id);
 c.generalItems=apply().generalItems;
 expect(c.generalItems.map(i=>i.quantity)).toEqual([0,1]);
 expect(apply).toThrow(/stock/);
});

it('suppresses a bound sword under immunity, unlocks at WIS 31, and binds it again when equipped',()=>{
 const blade={...gear(),loveHurts:{bound:true,charges:5,whip:true}};
 const dropped={...blade,equipped:false};
 expect(equipUpdate(blade,dropped)).toBe(blade);
 expect(equipUpdate(blade,dropped,true)).toEqual(dropped);
 expect(boundSword(checkCurse([blade],blade.id,30)[0])).toBe(true);
 const free=checkCurse([blade],blade.id,31)[0];
 expect(boundSword(free)).toBe(false);
 expect(equipUpdate({...free,equipped:false},free).loveHurts).toEqual({bound:true,whip:false,charges:5});
});

it('caps lust and spends only chosen charges, without permitting a second ray',()=>{
 const c=fixture({...gear(action('lustCharge'),action('temptingRay'),action('loveMode'),action('loveAttack')),loveHurts:{bound:true,whip:false,charges:9}});
 const full={...c,...use(c,'lustCharge')};
 expect(()=>use(full,'lustCharge')).toThrow(/dolu/);
 expect(()=>use(full,'temptingRay',11)).toThrow();
 const cast={...full,...use(full,'temptingRay',4)};
 expect(cast.inventory[0].loveHurts?.charges).toBe(6);
 expect(()=>use(cast,'temptingRay')).toThrow(/açık/);
 const whip=use({...cast,...use(cast,'loveMode')},'loveAttack');
 expect(whip.resolvedAction.mechanic).toBe('loveWhip');
 expect(whip.resolvedAction.macros?.at(-1)?.formula).toContain('+ 300');
 expect(whip.inventory[0].loveHurts?.charges).toBe(6);
});

it('converts only intended whip hits, and classifies mental threats by spell and status',()=>{
 const target=(name:string)=>({name} as CharacterData);
 expect(whipTarget(target('Gideon Blackwood (NEW)'),target('Daria Blackwood'))).toBe(true);
 expect(whipTarget(target('Daria'),target('Gideon'))).toBe(true);
 expect(whipTarget(target('Daria'),target('Julius'))).toBe(false);
 for(const name of ['Fear','Charmed','Mad','Hypnosis','Mind Control']){
   expect(mentalThreat([{kind:'status',spell:true,status:{name,tags:['Mental']}}])).toBe(true);
   expect(mentalThreat([{kind:'status',status:{name}}])).toBe(false);
 }
 expect(mentalThreat([{kind:'status',spell:true,status:{name:'Sleep'}}])).toBe(false);
});
