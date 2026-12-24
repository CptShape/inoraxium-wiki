import {policyFor,type StatusPolicy} from './statusCatalog';
import type {CharacterEntryFolder,CharacterStatus} from '../types/character';

export const fixedStatusCategories = [
  ['Passive','#ffff00'], ['Buff','#00ff00'], ['Debuff','#ff0000'],
  ['Special','#0000ff'], ['Intimacy','#ff00ff'],
] as const;
export const unassignedStatus:CharacterEntryFolder={id:'__uncategorised__',name:'Uncategorised',color:'#00ffff'};
const key=(s:string)=>s.trim().toLowerCase();
export function categoryName(name:string) {
  const normalized=key(name);
  if(normalized==='nerf')return 'Debuff';
  if(normalized==='sex')return 'Intimacy';
  return fixedStatusCategories.find(([label])=>key(label)===normalized)?.[0]??name.trim();
}
export function isFixedStatusCategory(folder:CharacterEntryFolder) {
  return fixedStatusCategories.some(([name])=>name===categoryName(folder.name));
}

// Keep existing IDs: item effects, scripts and spells can reference them directly.
export function statusCategories(stored:CharacterEntryFolder[]=[]):CharacterEntryFolder[]{
  const fixed=fixedStatusCategories.map(([name,color])=>{
    const old=stored.find(f=>!f.parentId&&categoryName(f.name)===name);
    if(!old)return {id:'status_'+key(name),name,color,parentId:null};
    return {...old,name,color,...(old.color&&old.color!==color&&!old.legacyStatusColor?{legacyStatusColor:old.color}:{})};
  });
  const ids=new Set(fixed.map(f=>f.id));
  return [...fixed,...stored.filter(f=>!ids.has(f.id))];
}
export function statusRoots(folders:CharacterEntryFolder[]){
  return folders.filter((f,i)=>!f.parentId&&(i<fixedStatusCategories.length||!isFixedStatusCategory(f)));
}
export function statusCategory(folders:CharacterEntryFolder[],id?:string|null):CharacterEntryFolder{
  const visited=new Set<string>();
  while(id&&!visited.has(id)){
    visited.add(id);
    const folder=folders.find(f=>f.id===id);
    if(!folder)break;
    if(!folder.parentId)return isFixedStatusCategory(folder)
      ?folders.find(f=>!f.parentId&&f.name===categoryName(folder.name))||folder:folder;
    id=folder.parentId;
  }
  return unassignedStatus;
}
// A manual category (even explicitly unassigned) never changes the automation tags.
export function assignedCategory(folders:CharacterEntryFolder[],status:CharacterStatus,rules?:Record<string,StatusPolicy>){
  if(status.categoryOverride||status.folderId)return statusCategory(folders,status.folderId);
  if(status.sustain||status.extraTurn||status.resumeAfter)return statusCategory(folders,statusDestination(folders,'Special'));
  const {id,p}=policyFor(status,rules);
  const category=p.category??(id==='bleed'?'Debuff':fixedStatusCategories.find(([name])=>status.tags?.includes(name))?.[0]);
  return statusCategory(folders,statusDestination(folders,category));
}
export function statusDestination(folders:CharacterEntryFolder[],name?:string|null){
  if(!name)return null;
  const label=key(categoryName(name));
  return folders.find(f=>!f.parentId&&key(f.name)===label)?.id??null;
}

// The old sheet copied the root color into each new entry. Asset Creator also wrote a default green.
export function hasCustomStatusColor(status:Pick<CharacterStatus,'color'|'customColor'>,folder:CharacterEntryFolder){
  if(!status.color||!/^#[\da-f]{6}$/i.test(status.color))return false;
  return status.customColor??!['#f59e0b','#22c55e',folder.color,folder.legacyStatusColor]
    .some(color=>color?.toLowerCase()===status.color?.toLowerCase());
}
export function statusColor(status:Pick<CharacterStatus,'color'|'customColor'>,folder:CharacterEntryFolder){
  return hasCustomStatusColor(status,folder)?status.color!:folder.color;
}
