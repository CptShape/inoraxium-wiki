export interface GalleryAlbum {
  id: string;
  name: string;
  parentId: string | null;
  imageKeys: string[];
  createdAt: number;
  deleted?: boolean;
}

export function visibleGalleryAlbums(albums: GalleryAlbum[]): GalleryAlbum[] {
  const children = new Map<string | null, GalleryAlbum[]>();
  for (const album of albums) {
    if (album.deleted) continue;
    const siblings = children.get(album.parentId) ?? [];
    siblings.push(album);
    children.set(album.parentId, siblings);
  }
  const visible = [...(children.get(null) ?? [])];
  for (let index = 0; index < visible.length; index++) {
    for (const child of children.get(visible[index].id) ?? []) visible.push(child);
  }
  return visible;
}

export function addAlbumImage(keys: string[], key: string): string[] {
  return keys.includes(key) ? keys : [...keys, key];
}

export function moveAlbumImage(
  keys: string[],
  key: string,
  target: string,
  after: boolean,
): string[] {
  if (key === target || !keys.includes(key) || !keys.includes(target)) return keys;
  const next = keys.filter((value) => value !== key);
  next.splice(next.indexOf(target) + Number(after), 0, key);
  return next.every((value, index) => value === keys[index]) ? keys : next;
}
