import {useEffect,useState} from 'react';
import type {BattleCombatant} from '../lib/battleEncounter';
import type {EncounterStore} from '../lib/battleEncounterStore';
import type {CharacterData} from '../types/character';

export function useBattleSheet(store:EncounterStore, id:string, row:BattleCombatant|undefined, uid:string|null, isDm:boolean) {
  const [source,setSource] = useState<{key:string; character?:CharacterData; unavailable?:boolean}>();
  const temporary = !!row && (row.instance !== null || !row.characterId);
  const rowId = row?.id;
  const characterId = row?.characterId;
  const ready = row?.schemaVersion === 3;
  const grant = isDm && uid && row?.addedBy && row.addedOwner !== uid ? uid : undefined;
  const key = [id,rowId,characterId,uid,isDm,ready,row?.addedBy,row?.addedOwner].join('/');
  useEffect(() => {
    if (!rowId || !ready || (temporary && !isDm)) return;
    let active = true;
    const receive = (character?:CharacterData) => {
      if (active) setSource({key,character,unavailable:!character});
    };
    const unsubscribe = temporary ? store.temporarySheet(id,rowId,receive,()=>receive()) :
      store.linkedSheet(characterId!,receive,()=>receive(),grant ? {id,uid:grant} : undefined);
    return () => { active = false; unsubscribe(); };
  },[id,rowId,characterId,key,ready,temporary,isDm,store,grant]);
  return {
    character:source?.key === key ? source.character : undefined,
    unavailable:temporary && !isDm || (source?.key === key && source.unavailable),
    temporary,
  };
}
