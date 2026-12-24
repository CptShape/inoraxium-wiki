import {useSystems} from '../lib/characterSystemStore';
import { useEffect, useRef, useState } from 'react';
import { authProvider, type AuthState } from '../lib/auth';
import { type BattleCombatant, type BattleViewer, type Encounter } from '../lib/battleEncounter';
import { openEncounterStore, VIEWER_HEARTBEAT, VIEWER_LIFETIME, type EncounterStore } from '../lib/battleEncounterStore';

function useBattleStore() {
  const [store, setStore] = useState<EncounterStore>();
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    void openEncounterStore().then(value => { if (live) setStore(value); })
      .catch((error: Error) => { if (live) setError(error.message); });
    return () => { live = false; };
  }, []);
  return {store,error};
}

export function useBattleDirectory() {
  const [auth, setAuth] = useState<AuthState>();
  const [battles, setBattles] = useState<Encounter[]>();
  const [listError, setListError] = useState('');
  const {store,error} = useBattleStore();
  useEffect(() => authProvider.onAuthChange(setAuth), []);
  useEffect(() => store?.battles(setBattles,error => setListError(error.message)), [store]);
  const uid = auth?.uid && auth.uid !== 'guest' ? auth.uid : null;
  const name = (auth?.displayName || 'Player').trim().slice(0,80) || 'Player';
  return {store,battles,uid,name,error:listError || error};
}

export function useLiveBattle(store: EncounterStore, id: string, uid: string | null, name: string) {
  useSystems();
  const [battle, setBattle] = useState<Encounter | null>();
  const [viewers, setViewers] = useState<BattleViewer[]>([]);
  const [sourceError, setSourceError] = useState(false);
  const [error, setError] = useState('');
  const [clock, setClock] = useState(() => Date.now());
  const [roster, setRoster] = useState<{ dm: string | null; rows: BattleCombatant[] }>();
  const dm = uid && uid === battle?.dmId ? uid : null;
  const rows = roster?.dm === dm ? roster.rows : [];
  const rowsReady = !!roster && roster.dm === dm;
  useEffect(() => store.battle(id,setBattle,e => setError(e.message)), [id,store]);
  useEffect(() => {
    let live = true;
    const unsubscribe = store.rows(id,!!dm,rows => {
      if (live) { setRoster({dm,rows}); setError(''); }
    }, e => { if (live) setError(e.message); });
    return () => { live = false; unsubscribe(); };
  }, [id,store,dm]);

  useEffect(() => {
    const tick = window.setInterval(() => setClock(Date.now()), 5000);
    const unsubscribe = store.viewers(id,setViewers,e => setError(e.message));
    return () => { window.clearInterval(tick); unsubscribe(); };
  }, [id,store]);
  useEffect(() => {
    if (!uid || !battle?.id || battle.closing) return;
    const session = crypto.randomUUID();
    let active = true;
    const heartbeat = () => void store.ping(id,session,{uid,name}).then(() => {
      if (!active) return store.leave(id,session).catch(() => {});
    }).catch(e => { if (active) setError(e.message); });
    heartbeat();
    const interval = window.setInterval(heartbeat,VIEWER_HEARTBEAT);
    window.addEventListener('focus',heartbeat);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener('focus',heartbeat);
      void store.leave(id,session).catch(() => {});
    };
  }, [store,id,battle?.id,battle?.closing,uid,name]);

  const linked = JSON.stringify(rows.filter(row => row.visibility && row.instance === null && row.characterId).map(row => [row.id,row.characterId,row.addedBy ?? "",row.addedOwner ?? ""]).sort((a,b) => a[0].localeCompare(b[0])));
  useEffect(() => {
    if (!dm || battle?.closing) return;
    let active = true;
    const unavailable = new Set<string>();
    setSourceError(false);
    const links = JSON.parse(linked) as [string,string,string,string][];
    const dispose = links.map(([rowId,charId,addedBy,owner]) => {
      let version=0;
      const mark=(failed:boolean,request:number)=>{
        if (!active || version!==request) return;
        if (failed) unavailable.add(rowId);
        else unavailable.delete(rowId);
        setSourceError(unavailable.size>0);
      };
      return store.linkedSheet(charId,character=>{
        const request=++version;
        if (!active || !character) return mark(true,request);
        void store.syncDirect(id,dm,rowId).then(()=>mark(false,request),()=>mark(true,request));
      },()=>mark(true,++version),addedBy && owner!==dm ? {id,uid:dm} : undefined);
    });
    return () => { active = false; dispose.forEach(fn => fn()); };
  }, [dm,id,linked,store,battle?.closing]);

  const migrations = useRef(new Set<string>());
  useEffect(() => {
    if (!dm || battle?.closing) { migrations.current.clear(); return; }
    for (const row of rows) {
      if (row.visibility || migrations.current.has(row.id)) continue;
      migrations.current.add(row.id);
      void store.migrate(id,dm,row).catch(e => setError(e.message));
    }
  }, [rows,dm,id,store,battle?.closing]);

  const present = new Map<string,BattleViewer>();
  for (const viewer of viewers) {
    if (clock - viewer.seenAt > VIEWER_LIFETIME) continue;
    if (!present.has(viewer.uid)) present.set(viewer.uid,viewer);
  }
  return {battle,rows,rowsReady,isDm:!!dm,viewers:[...present.values()],error,sourceError};
}
