import type { CharacterAction, CharacterData, CharacterInventoryItem } from '../types/character';
import type { Entry, Source } from './actionBlueprint';

export type ActionRef = { source: Source; entryId: string; actionId: string };
export type ComboStep = ActionRef & { id:string; label:string };
export type ActionCombo = { id:string; name:string; steps:ComboStep[] };
export type ActionRow = { displaySource?:Source; source:Source; entry:Entry; action:CharacterAction };
export const sources: Source[] = ['spells', 'inventory', 'generalItems', 'features', 'statuses'];
export const sourceLabels = { spells: 'Spell', inventory: 'Equipment', generalItems: 'Item', features:'Talent', statuses: 'Status' };
export const fold = (s:string) => s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').trim();
export const actionKey = ({ source, entryId, actionId }: ActionRef) => JSON.stringify([source, entryId, actionId]);

// Only the immediately preceding successful cast can enable an equipment follow-up.
export function updateFollowUps(item: CharacterInventoryItem, school = ''): CharacterInventoryItem {
  if (!item.actions?.some(a => a.requiresSpellSchool || a.followUpReady)) return item;
  return { ...item, actions: item.actions.map(action => {
    if (!action.requiresSpellSchool && !action.followUpReady) return action;
    const ready = !!school && !!item.equipped && item.quantity > 0 &&
      fold(action.requiresSpellSchool || '') === fold(school);
    return { ...action, followUpReady: ready };
  }) };
}

export function expireFollowUps(items: CharacterInventoryItem[]) {
  return items.map(item => updateFollowUps(item));
}

export function actionTitle(entry: Entry, action: CharacterAction) {
  const name = action.name?.trim();
  return !name || /^(cast|use)$/i.test(name) || fold(entry.name) === fold(name) ? entry.name : entry.name + ' · ' + name;
}

export function stepTitle({entry,action}:ActionRow) {
  const title = actionTitle(entry,action);
  return title === entry.name && (entry.actions?.length ?? 0) > 1 && action.name && action.name !== entry.name
    ? title + ' · ' + action.name : title;
}

export function newStep(row: ActionRow):ComboStep {
  return { id:crypto.randomUUID(), source:row.source, entryId:row.entry.id, actionId:row.action.id, label:stepTitle(row) };
}

export function moveStep(steps:ComboStep[], from:string, to:string) {
  const start = steps.findIndex(s=>s.id===from);
  const end = steps.findIndex(s=>s.id===to);
  if (start<0 || end<0 || start===end) return steps;
  const next = steps.slice();
  next.splice(end,0,...next.splice(start,1));
  return next;
}

// Character duplication clones each source and its actions in their original order.
function actionMap(original:CharacterData, copy:CharacterData){
  const refs = new Map<string,ActionRef>();
  for (const source of sources) {
    original[source]?.forEach((entry,i)=>{
      const target = copy[source]?.[i];
      entry.actions?.forEach((action,j)=>{
        const next = target?.actions?.[j];
        if (target && next) refs.set(actionKey({source,entryId:entry.id,actionId:action.id}),
          {source,entryId:target.id,actionId:next.id});
      });
    });
  }
  return refs;
}
export function copyPins(original:CharacterData,copy:CharacterData){
  const refs=actionMap(original,copy);
  return (original.favoriteActions||[]).flatMap(key=>refs.has(key)?[actionKey(refs.get(key)!)]:[]);
}
export function copyLayouts(original:CharacterData,copy:CharacterData):CharacterData['playLayouts']{
  if(!original.playLayouts)return;
  const map=actionMap(original,copy);
  const ids=new Map([...map].map(([key,ref])=>[key,actionKey(ref)]));
  original.combos?.forEach((combo,i)=>{
    const next=copy.combos?.[i];
    if(next)ids.set('combo:'+combo.id,'combo:'+next.id);
  });
  return Object.fromEntries(Object.entries(original.playLayouts).map(([mode,keys])=>[mode,keys.flatMap(k=>ids.has(k)?[ids.get(k)!]:[])]));
}
export function copyCombos(original:CharacterData, copy:CharacterData):ActionCombo[] {
  const refs=actionMap(original,copy);
  return (original.combos ?? []).map(combo=>({
    ...combo,id:crypto.randomUUID(),steps:combo.steps.map(step=>({...step,...refs.get(actionKey(step)),id:crypto.randomUUID()}))
  }));
}

// Temporary statuses and their actions receive fresh IDs on every cast.
// Only use a title fallback for a mode declared by a status-granting action.
export function grantedSteps(rows:ActionRow[]) {
  const grants=new Map<string,{provider:string; matches:ActionRow[]}>();
  for(const row of rows) for(const effect of row.action.effects||[]){
    const status=effect.statusEntry;
    if(effect.active===false||effect.effectType!=='status'||!status?.name)continue;
    for(const mode of status.actions||[]){
      const title=stepTitle({source:'statuses',entry:{...status,id:'',name:status.name,duration:'',description:'',effects:[]},action:mode});
      if(!grants.has(title))grants.set(title,{provider:stepTitle(row),matches:[]});
    }
  }
  for(const row of rows){
    if(row.source!=='statuses')continue;
    const title=stepTitle({...row,entry:{...row.entry,name:row.entry.name.replace(/ \([12]\)$/,'')}});
    grants.get(title)?.matches.push(row);
  }
  return (step:ComboStep)=>step.source==='statuses'?grants.get(step.label):undefined;
}
