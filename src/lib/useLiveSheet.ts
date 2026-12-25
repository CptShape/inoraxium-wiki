import {ensurePotionFolders} from './inventoryFolders';
import { useEffect, useRef, useState } from 'react';
import type { CharacterData } from '../types/character';
import { commitSheetEdit, subscribeCharacterById } from './firestore';
import { sameField, type SheetEdit } from './sheetEdit';

type Key = keyof CharacterData;
const keys = (data:Partial<CharacterData>) => Object.keys(data) as Key[];
type Options = {
  selected: CharacterData | null;
  draft: Partial<CharacterData>;
  uid: string | null;
  editable: boolean;
  sheetOpen: boolean;
  admin: boolean;
  embedded?: CharacterData;
  temporary?: (edit:SheetEdit)=>Promise<CharacterData>;
  receive: (data:CharacterData, fields:Set<Key>)=>void;
  cache: (data:CharacterData)=>void;
  afterCommit: (data:CharacterData, before:CharacterData, fields:Set<Key>)=>void;
};

function session(options:Options & {status:(text:string)=>void}) {
  let current = options.selected!;
  let active = true;
  let inventoryReady=false;
  let previous:Partial<CharacterData> | undefined;
  const incoming = new Set<Key>();
  let pending:SheetEdit | undefined;
  let writing:SheetEdit | undefined;
  let timer:number | undefined;
  const local = !options.temporary && (!current.userId || current.userId==='guest');
  const idle = options.temporary ? 'Savaşta kayıtlı' : local ? 'Yerel kayıt' : 'Güncel';
  function receive(data:CharacterData, fields = keys({...current,...data})) {
    if (!active || data.id!==current.id) return;
    const changed = new Set(fields.filter(k=>!Object.prototype.hasOwnProperty.call(pending?.after ?? {},k) &&
      !Object.prototype.hasOwnProperty.call(writing?.after ?? {},k) && !sameField(current[k],data[k])));
    if (!changed.size) return;
    for (const key of changed) {
      incoming.add(key);
      Object.assign(current,{[key]:data[key]});
    }
    options.receive({...current},changed);
    options.cache({...current});
  }
  current = structuredClone(current);
  async function flush() {
    window.clearTimeout(timer);
    if (writing || !pending) return;
    const edit = writing = pending;
    pending = undefined;
    const before = {...current};
    try {
      const result = options.temporary ? await options.temporary(edit) : await commitSheetEdit(before, options.uid,edit);
      writing = undefined;
      const fields = keys(edit.after);
      if (active) {
        // Do not reapply our own edit to controlled inputs or reset open tabs.
        current = {...current,...edit.after};
        receive(result,fields);
        options.cache({...current,...pendingAfter()});
        if (!pending) options.status(idle);
      }
      if (!local && !options.temporary) options.afterCommit(result,before,new Set(fields));
      if (pending) void flush();
    } catch (error) {
      writing = undefined;
      const later = queued();
      pending = {before:{...later?.before,...edit.before},after:{...edit.after,...later?.after}};
      if (active) options.status('Kaydedilemedi');
      console.error('Sheet update failed',error);
    }
  }
  function queued() { return pending; }
  function pendingAfter() { return pending?.after; }
  function observe(draft:Partial<CharacterData>) {
    // Persist missing defaults on the first hydrated, editable sheet observation.
    const folders = current.inventoryFolders ?? [];
    const defaults = ensurePotionFolders(folders);
    const initial={...previous??draft};
    const hydrateInventory=options.sheetOpen&&!inventoryReady&&options.editable;
    if(hydrateInventory)inventoryReady=true;
    if(!sameField(defaults,folders)&&sameField(draft.inventoryFolders,defaults))initial.inventoryFolders=folders;
    // Save a legacy collection and its links as one edit, only after hydration.
    if(hydrateInventory&&current.generalItems?.length&&draft.generalItems?.length===0&&current.generalItems.every(i=>draft.inventory?.some(v=>v.id===i.id))){
      for(const key of ['inventory','generalItems','combos','favoriteActions','playLayouts','scripts','statuses'] as const)
        if(key==='inventory'||current[key]!==undefined)Object.assign(initial,{[key]:current[key]});
    }
    const base=hydrateInventory?initial:previous??draft;
    // Some legacy editors mutate a row before replacing its array. Snapshot changed fields.
    const changed = base ? keys(draft).filter(k=>!sameField(base[k],draft[k])) : [];
    previous = previous ? {...previous} : structuredClone(draft);
    for (const k of changed) Object.assign(previous,{[k]:structuredClone(draft[k])});
    const changes = changed.filter(k=>!incoming.has(k));
    incoming.clear();
    if (!options.editable || !base || !changes.length) return;
    pending ??= {before:{},after:{}};
    for (const key of changes) {
      if (!Object.prototype.hasOwnProperty.call(pending.before,key)) Object.assign(pending.before,{[key]:base[key]});
      Object.assign(pending.after,{[key]:previous[key]});
    }
    options.status('Kaydediliyor…');
    if (local) void flush();
    else {
      window.clearTimeout(timer);
      timer = window.setTimeout(flush,150);
    }
  }
  function guard(event:BeforeUnloadEvent) {
    if (!pending && !writing) return;
    void flush();
    event.preventDefault();
    event.returnValue = true;
  }
  window.addEventListener('beforeunload',guard);
  options.status(idle);
  const unsubscribe = options.embedded || local ? undefined : subscribeCharacterById(current.id, options.uid,
    data=>{if(data) receive(data); else if(active) options.status('Kayıt erişilemiyor');},
    ()=>{if(active) options.status('Bağlantı kesildi')},options.admin);
  return {options,observe,receive,flush,close(){
    active=false;
    unsubscribe?.();
    window.removeEventListener('beforeunload',guard);
    void flush();
  }};
}

export function useLiveSheet(props:Options) {
  const [status,setStatus] = useState('');
  const live = useRef<ReturnType<typeof session> | undefined>(undefined);
  useEffect(()=>{
    if (!props.selected) return;
    const state = session({...props,status:setStatus});
    live.current = state;
    return ()=>{state.close(); live.current=undefined};
  },[props.selected,props.uid,props.admin]);
  const selected = useRef<CharacterData|null>(null);
  useEffect(()=>{
    const state = live.current;
    if (!state) {selected.current=null;return}
    Object.assign(state.options,props);
    // The parent hydrates its form in an effect after changing selection.
    if (selected.current !== props.selected) {selected.current=props.selected;return}
    state.observe(props.draft);
  });
  useEffect(()=>{if(props.embedded) live.current?.receive(props.embedded)},[props.embedded,props.selected]);
  return {status,retry:()=>live.current?.flush(),
    receiveCategory:(data:CharacterData)=>live.current?.receive(data,['category'])};
}
