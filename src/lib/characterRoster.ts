export interface RosterFolder {
  id: string;
  name: string;
  parentId: string | null;
}

export interface RosterLayout {
  folders: RosterFolder[];
  placements: Record<string, string>;
}

export type RosterChange =
  | { type: 'create'; folder: RosterFolder }
  | { type: 'rename'; id: string; name: string }
  | { type: 'reparent'; id: string; parentId: string | null }
  | { type: 'delete'; id: string }
  | { type: 'place'; characterId: string; folderId: string | null };

export const emptyRoster: RosterLayout = { folders: [], placements: {} };

export function folderPath(folders: RosterFolder[], id: string | null): RosterFolder[] {
  const result: RosterFolder[] = [];
  const visited = new Set<string>();
  while (id && !visited.has(id)) {
    visited.add(id);
    const folder = folders.find(f => f.id === id);
    if (!folder) break;
    result.unshift(folder);
    id = folder.parentId;
  }
  return result;
}

export function decodeRoster(raw: unknown): RosterLayout {
  if (!raw || typeof raw !== 'object') return emptyRoster;
  const { folders, placements } = raw as RosterLayout;
  const validFolders = Array.isArray(folders) ? folders.filter(f => f && typeof f.id === 'string'
    && typeof f.name === 'string' && (f.parentId === null || typeof f.parentId === 'string')) : [];
  const ids = new Set(validFolders.map(folder => folder.id));
  for (const folder of validFolders) {
    const path = folderPath(validFolders, folder.id);
    if (path[0]?.parentId !== null) ids.delete(folder.id);
  }
  return {
    folders: validFolders.filter(folder => ids.has(folder.id)),
    placements: Object.fromEntries(Object.entries(placements || {}).filter(([, id]) => ids.has(id))),
  };
}

export function changeRoster(layout: RosterLayout, change: RosterChange): RosterLayout {
  const { folders, placements } = layout;
  const requireFolder = (id: string) => {
    const folder = folders.find(f => f.id === id);
    if (!folder) throw Error('This folder no longer exists.');
    return folder;
  };
  const folderName = (name: string, parentId: string | null, exclude?: string) => {
    const clean = name.trim();
    if (!clean || clean.length > 80) throw Error('Enter a folder name with 1–80 characters.');
    if (folders.some(f => f.id !== exclude && f.parentId === parentId && f.name.toLowerCase() === clean.toLowerCase()))
      throw Error('A folder with that name already exists here.');
    return clean;
  };
  if (change.type === 'place') {
    const { characterId, folderId } = change;
    const next = { ...placements };
    if (folderId) {
      requireFolder(folderId);
      if (!Object.prototype.hasOwnProperty.call(next, characterId) && Object.keys(next).length >= 5000) throw Error('This roster has reached its placement limit.');
      Object.defineProperty(next, characterId, { value: folderId, enumerable: true, writable: true, configurable: true });
    } else delete next[characterId];
    return { folders, placements: next };
  }
  if (change.type === 'create') {
    const { folder } = change;
    if (folders.length >= 250) throw Error('This roster has reached its folder limit.');
    if (folder.parentId) requireFolder(folder.parentId);
    return { folders: [...folders, { ...folder, name: folderName(folder.name, folder.parentId) }], placements };
  }
  const folder = requireFolder(change.id);
  if (change.type === 'rename') {
    const name = folderName(change.name, folder.parentId, folder.id);
    return { folders: folders.map(f => f.id === folder.id ? { ...f, name } : f), placements };
  }
  if (change.type === 'reparent') {
    const { parentId } = change;
    if (parentId) requireFolder(parentId);
    if (folderPath(folders, parentId).some(f => f.id === folder.id)) throw Error('A folder cannot be moved into itself or one of its subfolders.');
    folderName(folder.name, parentId, folder.id);
    return { folders: folders.map(f => f.id === folder.id ? { ...f, parentId } : f), placements };
  }
  const nextFolders = folders.filter(f => f.id !== folder.id);
  const children = nextFolders.filter(f => f.parentId === folder.id);
  // Refuse to merge two differently organized branches with the same name.
  for (const child of children) folderName(child.name, folder.parentId, child.id);
  return {
    folders: nextFolders.map(f => f.parentId === folder.id ? { ...f, parentId: folder.parentId } : f),
    placements: Object.fromEntries(Object.entries(placements)
      .map(([id, parent]) => [id, parent === folder.id ? folder.parentId : parent]).filter(([, parent]) => parent !== null)),
  };
}
