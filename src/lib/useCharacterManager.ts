import { useEffect, useState } from 'react';
import { canManageAllCharacters } from './firestore';

export function useCharacterManager(uid?: string | null) {
  const [manager, setManager] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setManager(null);
    if (uid) void canManageAllCharacters(uid).then(allowed => {
      if (active && allowed) setManager(uid);
    }).catch(() => {});
    return () => { active = false; };
  }, [uid]);
  return !!uid && manager === uid;
}
