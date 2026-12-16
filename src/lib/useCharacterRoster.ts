import { useEffect, useState } from 'react';
import { changeRoster, decodeRoster, emptyRoster, type RosterChange, type RosterLayout } from './characterRoster';
import { subscribeCharacterRoster, updateCharacterRoster } from './firestore';

const guestKey = 'inoraxium-character-roster:guest';

function readGuest() {
  try { return decodeRoster(JSON.parse(localStorage.getItem(guestKey) || 'null')); }
  catch { return emptyRoster; }
}

export function useCharacterRoster(uid: string | null) {
  const [state, setState] = useState<{ uid: string; layout: RosterLayout; error: string; ready: boolean }>();
  const scope = uid || 'guest';
  useEffect(() => {
    if (scope === 'guest') {
      const refresh = () => setState({ uid: scope, layout: readGuest(), error: '', ready: true });
      refresh();
      window.addEventListener('storage', refresh);
      return () => window.removeEventListener('storage', refresh);
    }
    let active = true;
    const unsubscribe = subscribeCharacterRoster(scope, layout => {
      if (active) setState({ uid: scope, layout, error: '', ready: true });
    }, () => {
      if (active) setState({ uid: scope, layout: emptyRoster, error: 'Private folders could not be loaded from Firebase.', ready: false });
    });
    return () => { active = false; unsubscribe(); };
  }, [scope]);

  const view = state?.uid === scope ? state : undefined;
  return {
    layout: view?.layout || emptyRoster,
    error: view?.error || '',
    ready: !!view?.ready,
    change: async (operation: RosterChange) => {
      if (!view?.ready) throw Error('Private folders are unavailable.');
      if (scope !== 'guest') return updateCharacterRoster(scope, operation);
      const layout = changeRoster(readGuest(), operation);
      localStorage.setItem(guestKey, JSON.stringify(layout));
      setState({ uid: scope, layout, error: '', ready: true });
    },
  };
}
