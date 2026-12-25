import { useEffect, useState } from 'react';
import type { QuerySnapshot } from 'firebase/firestore';
import { getFirestore, type CategoryRow } from './firestore';

export function useCategoryRoster(uid: string | null, ids: string[]) {
  const scope = JSON.stringify([uid,...ids]);
  const [state, set] = useState({ scope, rows: [] as CategoryRow[], error: false });
  useEffect(() => {
    const [, ...systems] = JSON.parse(scope) as string[];
    if (!systems.length) return;
    let active = true;
    const stop: (() => void)[] = [];
    const data = new Map<string, CategoryRow[]>();
    const errors = new Set<string>();
    function publish() {
      if (active) set({scope, rows:[...data.values()].flat(), error:errors.size > 0});
    }
    void getFirestore().then(fs => {
      if (!active) return;
      if (!fs) throw Error('Firestore unavailable');
      for (const id of systems) {
        const query = fs.query(fs.collection(fs.db,'characterCategories'),fs.where('systemId','==',id));
        stop.push(fs.onSnapshot(query,(snapshot: QuerySnapshot) => {
          data.set(id,snapshot.docs.map(doc => {
            const {name,category} = doc.data();
            return {id:doc.id,systemId:id,name,category:category ?? undefined};
          }));
          publish();
        },()=>{data.delete(id);errors.add(id);publish()}));
      }
    }).catch(()=>{errors.add('connection');publish()});
    return () => { active=false;stop.forEach(unsubscribe=>unsubscribe()) };
  },[scope]);
  return state.scope===scope ? state : {rows:[],error:false};
}
