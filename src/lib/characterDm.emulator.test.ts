import { expect, it } from 'vitest';
import { deleteApp, initializeApp } from 'firebase/app';
import { collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, setDoc, updateDoc } from 'firebase/firestore';
import { changeHomebrewEntry } from './homebrewEntries';
import type { CharacterData } from '../types/character';

it.runIf(process.env.BATTLE_TEST_EMULATOR === '1')('global DM can manage private characters but cannot administer users', async () => {
  const projectId = 'demo-tracked-battles';
  const id = crypto.randomUUID();
  const client = (sub: string) => {
    const db = getFirestore(initializeApp({ projectId }, sub));
    connectFirestoreEmulator(db, '127.0.0.1', 8087, { mockUserToken: { sub } });
    return db;
  };
  const uid = 'manager-' + id;
  const dm = client(uid), owner = client(id), player = client('player-' + id);
  const path = 'characters/' + id;
  const denied = { code: 'permission-denied' };
  try {
    const seed = await fetch(`http://127.0.0.1:8087/v1/projects/${projectId}/databases/(default)/documents/userPermissions/${uid}`, {
      method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields: { role: { stringValue: 'dm' } } }),
    });
    expect(seed.ok).toBe(true);
    await setDoc(doc(owner, path), { userId: id, visibility: 'private', inventory: [] });
    await expect(getDoc(doc(player, path))).rejects.toMatchObject(denied);
    await expect(updateDoc(doc(player, path), { name: 'no' })).rejects.toMatchObject(denied);
    await expect(setDoc(doc(player, 'userPermissions/player-' + id), { role: 'dm' })).rejects.toMatchObject(denied);
    const ref = doc(dm, path);
    expect((await getDocs(collection(dm, 'characters'))).docs.some(d => d.id === id)).toBe(true);
    const data = (await getDoc(ref)).data() as CharacterData;
    const item = { id: 'item', name: 'DM item', quantity: 1, description: '', status: '', macros: [] };
    expect(() => changeHomebrewEntry(data, uid, 'inventory', item)).toThrow();
    const edited = changeHomebrewEntry(data, uid, 'inventory', item, undefined, true);
    await updateDoc(ref, { inventory: edited.inventory, controlUserIds: [], viewUserIds: [] });
    expect((await getDoc(doc(owner, path))).data()?.inventory[0].name).toBe(item.name);
    await getDocs(collection(ref, 'versions'));
    await setDoc(doc(dm, 'skillTrees/' + id), { name: 'edited' });
    await expect(updateDoc(doc(dm, 'userPermissions/' + uid), { role: 'admin' })).rejects.toMatchObject(denied);
    await expect(setDoc(doc(dm, 'adminUsers/' + uid), { admin: true })).rejects.toMatchObject(denied);
    await updateDoc(ref, { userId: 'transferred' });
    await deleteDoc(ref);
  } finally {
    await Promise.all([dm, owner, player].map(db => deleteApp(db.app)));
  }
}, 30000);
