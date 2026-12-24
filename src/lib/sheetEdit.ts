import {assertClaim} from './talents';
import type { CharacterData } from '../types/character';

type Dict = Record<string,unknown>;
const object = (v:unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);
const keyed = (v:unknown[]): v is (Dict & {id:string})[] =>
  v.every(x=>object(x) && typeof x.id==='string' && !!x.id) && new Set(v.map(x=>object(x) && x.id)).size === v.length;
// Firestore may reorder map keys and omits undefined properties.
export function sameField(a:unknown,b:unknown):boolean {
  if (Object.is(a,b)) return true;
  if (Array.isArray(a)) return Array.isArray(b) && a.length===b.length && a.every((v,i)=>sameField(v,b[i]));
  if (!object(a) || !object(b)) return false;
  return Object.keys(a).every(k=>sameField(a[k],b[k])) &&
    Object.keys(b).every(k=>b[k]===undefined || Object.prototype.hasOwnProperty.call(a,k));
}

// Replay only edited leaves on the latest transaction snapshot. Another editor may
// have changed a different bar, inserted a spell or removed the item being edited.
export function mergeEdit(base:unknown, draft:unknown, current:unknown):unknown {
  if (sameField(base,draft)) return current;
  if (sameField(base,current)) return draft;
  if (Array.isArray(base) && Array.isArray(draft) && Array.isArray(current)
      && keyed(base) && keyed(draft) && keyed(current)) {
    const before = new Map(base.map(x=>[x.id,x]));
    const after = new Map(draft.map(x=>[x.id,x]));
    const latest = new Map(current.map(x=>[x.id,x]));
    const reordered = !sameField([...before.keys()].filter(id=>after.has(id)),[...after.keys()].filter(id=>before.has(id)));
    const ids = reordered ? new Set([...after.keys(),...latest.keys()]) : new Set([...latest.keys(),...after.keys()]);
    return [...ids].filter(id=>!before.has(id) || (latest.has(id) && after.has(id)))
      .map(id=>mergeEdit(before.get(id),after.get(id),latest.get(id)));
  }
  if (object(base) && object(draft) && object(current)) {
    const next = {...current};
    for (const k of new Set([...Object.keys(base),...Object.keys(draft)])) {
      if (sameField(base[k],draft[k])) continue;
      if (draft[k] === undefined) delete next[k];
      else next[k] = mergeEdit(base[k],draft[k],current[k]);
    }
    return next;
  }
  return draft;
}

export type SheetEdit = { before:Partial<CharacterData>; after:Partial<CharacterData> };
export function applySheetEdit(current:CharacterData, edit:SheetEdit):CharacterData {
  assertClaim(current,edit.before,edit.after);
  return mergeEdit(edit.before,edit.after,current) as CharacterData;
}
