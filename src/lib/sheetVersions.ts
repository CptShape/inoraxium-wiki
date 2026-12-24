import type {CharacterData} from '../types/character';
import type {Transaction,DocumentReference} from 'firebase/firestore';

export const versionFields = ('name race className core economy level category age lifeDates bodyAge mentalAge spiritualAge alignment bio backstory notes portraitUrl tags displayStats displaySlotStates overviewSettings attributeSectionModes attributeSectionColumns mainAttributes secondaryAttributes skills otherAttributes resistances bars diceMacros diceMacroFolders scripts scriptFolders features talentState statuses statusFolders inventory generalItems inventoryFolders inCombat battleResources rerolls combos favoriteActions playLayouts spells spellFolders modifierFormula').split(' ') as (keyof CharacterData)[];
export type Version = {time:number; fields:string[]; data:CharacterData};
export function snapshot(before:CharacterData,fields:string[]):Version {
  return {time:Date.now(),fields,data:Object.fromEntries(versionFields.map(k=>[k,before[k]])) as unknown as CharacterData};
}
export function saveLocalVersion(before:CharacterData,fields:string[]) {
  const key='sheet-history:'+before.id;
  try {
    const list=[snapshot(before,fields),...JSON.parse(localStorage.getItem(key)||'[]')].slice(0,10);
    while(list.length) {
      try {localStorage.setItem(key,JSON.stringify(list));return;} catch {list.pop();}
    }
  } catch {console.warn('Local version history unavailable');}
}
export function saveVersion(tx:Transaction,ref:DocumentReference,before:CharacterData,fields:string[]) {
  const version=snapshot(before,fields);
  tx.set(ref,{time:version.time,fields,data:JSON.stringify(version.data)});
}
export async function loadVersions(character:CharacterData) {
  if (!character.userId || character.userId==='guest')
    return JSON.parse(localStorage.getItem('sheet-history:'+character.id)||'[]') as Version[];
  const {getFirestore}=await import('./firestore');
  const {collection,query,orderBy,limit,getDocs}=await import('firebase/firestore');
  const fs=await getFirestore();
  if(!fs) throw Error('Offline');
  const list=await getDocs(query(collection(fs.db,'characters',character.id,'versions'),orderBy('time','desc'),limit(30)));
  return list.docs.map(d=>({...d.data(),data:JSON.parse(d.data().data)} as Version));
}
