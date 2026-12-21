import type {CharacterEntryFolder} from '../types/character';

const nameIs = (folder:CharacterEntryFolder, name:string) => folder.name.trim().toLowerCase()===name.toLowerCase();

export function ensurePotionFolders(folders:CharacterEntryFolder[]=[]):CharacterEntryFolder[] {
  const result=[...folders];
  const add=(name:string,parentId:string|null,color:string)=>{
    const existing=result.find(folder=>nameIs(folder,name)&&(folder.parentId??null)===parentId);
    if(existing)return existing.id;
    const base='default_inventory_'+name.toLowerCase();
    let id=base;
    for(let suffix=2;result.some(folder=>folder.id===id);suffix++)id=base+'_'+suffix;
    result.push({id,name,parentId,color,hidden:false});
    return id;
  };
  const consumable=add('Consumable',null,'#11ff00');
  add('Potions',consumable,'#66ff00');
  return result;
}

export function isPotionFolder(folders:CharacterEntryFolder[],folderId?:string|null):boolean {
  const roots=new Set(folders.filter(folder=>nameIs(folder,'Consumable')&&!folder.parentId).map(folder=>folder.id));
  const potions=new Set(folders.filter(folder=>nameIs(folder,'Potions')&&folder.parentId&&roots.has(folder.parentId)).map(folder=>folder.id));
  const visited=new Set<string>();
  while(folderId&&!visited.has(folderId)){
    if(potions.has(folderId))return true;
    visited.add(folderId);
    folderId=folders.find(folder=>folder.id===folderId)?.parentId;
  }
  return false;
}
