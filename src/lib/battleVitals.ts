import {tagged} from './combatRules';
import type { CharacterData } from '../types/character';
import { combatSnapshot, type Vital } from './battleEncounter';
import { buildCharacterFormulaContext, evalCharacterFormula } from './characterContext';

export type EditableVital = Exclude<Vital,'armorType'>;
export type VitalEdit = {field:EditableVital; input:string; label?:string; direct?:boolean} | {remove:string};

export function manualDivert(sheet:CharacterData,edit:VitalEdit){
 if('remove' in edit||edit.direct||edit.field==='ac'||!/^-[0-9]+$/.test(edit.input.trim()))return;
 const guard=sheet.statuses?.find(s=>tagged(s,'Protection')&&s.sourceRow&&s.battleId);
 const amount=Math.floor(-Number(edit.input)/2);
 if(guard&&amount>0&&amount<=1e9)return {guard,amount};
}

export function adjustedValue(current:number, input:string) {
  const text = input.trim();
  if (!/^[+-]?\d+$/.test(text)) return;
  const result = (/^[+-]/.test(text) ? current : 0) + Number(text);
  return Number.isSafeInteger(result) ? result : undefined;
}

function acAttribute(sheet:CharacterData) {
  const aliases = ['ac','armor_class','armor class','armour class'];
  return [sheet.mainAttributes,sheet.secondaryAttributes,sheet.otherAttributes,sheet.skills,sheet.resistances]
    .flatMap(list=>list || []).find(a=>aliases.includes(a.id) || aliases.includes(a.name.trim().toLowerCase()));
}

export function acStatuses(sheet:CharacterData) {
  const target = acAttribute(sheet)?.id ?? 'ac';
  return (sheet.statuses || []).flatMap(status=>{
    const effects = [...(status.effects || []),...(status.actions || []).flatMap(a=>a.effects || [])]
      .filter(e=>e.targetId===target && (!e.effectType || e.effectType==='attribute'));
    return effects.length ? [{status,values:effects.map(e=>(e.active===false?'off · ':'')+e.value).join(', ')}] : [];
  });
}

export function editVital(sheet:CharacterData, edit:VitalEdit, id:string):CharacterData {
  if ('remove' in edit) {
    if (!acStatuses(sheet).some(s=>s.status.id===edit.remove)) throw Error('AC status no longer exists.');
    return {...sheet,statuses:sheet.statuses?.filter(s=>s.id!==edit.remove)};
  }
  const {field,input} = edit;
  const stat = combatSnapshot(sheet).vitals[field];
  const current = typeof stat==='number' ? stat : stat.current;
  const value = adjustedValue(current,input);
  if (value===undefined) throw Error('Use a whole number, +X or −X.');
  if (field==='ac') {
    const delta = value-current;
    if (!delta) return sheet;
    const attr = acAttribute(sheet);
    const name = edit.label?.trim() || 'AC ' + (delta>0?'+':'') + delta;
    const updated:CharacterData = {...sheet,
      otherAttributes:attr ? sheet.otherAttributes : [...(sheet.otherAttributes || []),{id:'ac',name:'AC',value:String(current)}],
      statuses:[...(sheet.statuses || []),{id,name,active:true,duration:'1',durationType:'battle',
        durationEndBehavior:'delete',description:'Battle Tracker',effects:[{id,active:true,effectType:'attribute',targetId:attr?.id ?? 'ac',value:String(delta)}]}]};
    if (combatSnapshot(updated).vitals.ac!==value) throw Error('AC formula prevents this change. Check sheet effects.');
    return updated;
  }
  const ids = field==='hp' ? ['bar_hp','hp'] : ['bar_armor','bar_armor_points','armor_points','bar_ar'];
  const names = field==='hp' ? ['hp','health','hit points'] : ['armor','armour','armor points'];
  const bars = sheet.bars || [];
  const bar = bars.find(b=>ids.includes(b.id)) ?? bars.find(b=>names.includes(b.name.trim().toLowerCase()));
  if (!bar) return {...sheet,bars:[...bars,{id:ids[0],name:field==='hp'?'HP':'Armor',
    currentValue:String(value),maxValue:String(Math.max(0,current,value))}]};
  const base = evalCharacterFormula(bar.currentValue,buildCharacterFormulaContext(sheet));
  return {...sheet,bars:bars.map(b=>b===bar ? {...b,currentValue:String(base+value-current)} : b)};
}
