import { it, expect } from 'vitest';
import { initializeApp, deleteApp } from 'firebase/app';
import {
  getFirestore,
  connectFirestoreEmulator,
  doc,
  collection,
  getDocs,
  updateDoc,
  getDoc,
} from 'firebase/firestore';
import { openEncounterStore, type BattleResult } from './battleEncounterStore';
import type { BattleCombatant } from './battleEncounter';
import type { Operation } from './battleEvents';

it.runIf(process.env.BATTLE_TEST_EMULATOR === '1')(
  'resolves a reaction and a passive once and rolls both back',
  async () => {
    const uid = 'spell-' + Date.now();
    const app = initializeApp({ projectId: 'demo-tracked-battles' }, uid),
      db = getFirestore(app);
    connectFirestoreEmulator(db, '127.0.0.1', 8087, { mockUserToken: { sub: uid } });
    try {
      const store = await openEncounterStore(db, () => 0),
        id = await store.create(uid, { uid, name: uid });
      const battle = doc(db, 'trackedBattles', id);
      for (const name of ['A', 'B'])
        await store.addQuick(id, uid, {
          name,
          ac: 10,
          hp: 100,
          armor: 0,
          initiative: name === 'A' ? 50 : 0,
          ap: { movement: 3, combat: 4, reaction: 2 },
          armorType: 1,
        });
      const rows = (await getDocs(collection(battle, 'combatants'))).docs.sort((a, b) =>
        a.data().name.localeCompare(b.data().name),
      );
      const [a, b] = rows;
      for (const r of rows) await store.status(id, uid, r.id, 'fighting');
      const sheet = (r: typeof a) => doc(r.ref, 'details', 'sheet');
      const current = async (r: typeof a) => (await getDoc(sheet(r))).data()!.character;
      const actor = { ...(await getDoc(a.ref)).data(), id: a.id } as BattleCombatant;
      const post = async (effect: Operation) =>
        store.post(id, uid, actor, {
          title: 'Test',
          text: 'Hit',
          groups: [{ label: 'Hedef', limit: 1, effects: [effect] }],
        });
      const all = async () =>
        (await getDocs(collection(battle, 'results'))).docs.map(
          (d) => ({ ...d.data(), id: d.id, private: false }) as BattleResult,
        );

      const find = async (key: string) => (await all()).find((r) => r.id === key)!;
      const undo = async (key: string) => store.resolve(id, uid, await find(key), 'undo');

      const bars = [
        ...(await current(b)).bars,
        { id: 'charge', name: 'Charge', currentValue: '1', maxValue: '10' },
      ];
      await updateDoc(sheet(b), {
        'character.bars': bars,
        'character.spells': [
          {
            id: 'passive',
            name: 'Focus',
            totalUsage: '2',
            usageRemaining: '2',
            trigger: { event: 'save', bar: 'charge', amount: 2, confirm: true },
          },
        ],
        'character.statuses': [
          { name: 'Swap', id: 'swap', duration: '2', tags: ['Stat Exchange'], effects: [], active: true },
        ],
      });
      const key = await post({ kind: 'damage', amount: 3, save: { stat: 'wis', dc: 10 } });
      const questions: string[] = [];
      await store.resolve(
        id,
        uid,
        await find(key),
        'apply',
        [{ targets: [b.id], combo: false }],
        async (warning) => {
          questions.push(warning.status);
          return true;
        },
      );
      expect(questions).toHaveLength(2);
      expect((await current(b)).spells[0].usageRemaining).toBe('1');
      expect((await current(b)).bars.at(-1).currentValue).toBe('3');
      await undo(key);
      expect((await current(b)).spells[0].usageRemaining).toBe('2');
      expect((await current(b)).bars.at(-1).currentValue).toBe('1');
      expect((await current(b)).statuses.some((s: { id: string }) => s.id === 'swap')).toBe(true);
    } finally {
      await deleteApp(app);
    }
  },
  60000,
);
