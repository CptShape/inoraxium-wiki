import { useEffect, useMemo, useState } from "react";
import type { DragEvent, FormEvent, MouseEvent } from "react";
import { ArrowLeft, ArrowRight, Folder, GripVertical, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { galleryImageUrl, matchesGalleryQuery } from "../lib/gallery";
import type { GalleryPost, GalleryTag } from "../lib/gallery";
import { addAlbumImage, moveAlbumImage } from "../lib/galleryAlbums";
import type { GalleryAlbum } from "../lib/galleryAlbums";
import {
  createGalleryAlbum,
  deleteGalleryAlbum,
  renameGalleryAlbum,
  subscribeGalleryAlbums,
  updateGalleryAlbumImages,
} from "../lib/firestore";
import { GallerySearch } from "./GalleryControls";

interface AlbumEntry {
  key: string;
  image: GalleryPost;
}

interface AlbumDrag {
  key: string;
  albumId?: string;
}

export function GalleryAlbums({
  uid, images, favorites, tags, loading, imageKey, onOpen, onContextMenu,
}: {
  uid: string;
  images: GalleryPost[];
  favorites: GalleryPost[];
  tags: GalleryTag[];
  loading: boolean;
  imageKey: (image: GalleryPost) => string | undefined;
  onOpen: (image: GalleryPost, images: GalleryPost[]) => void;
  onContextMenu: (event: MouseEvent, image: GalleryPost) => void;
}) {
  const [albums, setAlbums] = useState<GalleryAlbum[] | null>(null);
  const [pathIds, setPathIds] = useState<string[]>([]);
  const [form, setForm] = useState<"create" | "rename" | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [unalbumed, setUnalbumed] = useState(false);
  const [drag, setDrag] = useState<AlbumDrag | null>(null);
  const [dropTarget, setDropTarget] = useState("");
  const albumsById = useMemo(() => new Map(albums?.map(album => [album.id, album])), [albums]);
  const path = pathIds.flatMap(id => {
    const album = albumsById.get(id);
    return album ? [album] : [];
  });
  const activeId = path.at(-1)?.id ?? null;
  const current = activeId ? albumsById.get(activeId) : undefined;
  const children = albums?.filter(album => album.parentId === activeId) ?? [];

  useEffect(() => subscribeGalleryAlbums(
    uid,
    data => setAlbums([...data].sort((a, b) => a.createdAt - b.createdAt)),
    reason => setError(reason instanceof Error ? reason.message : "Albums could not be loaded."),
  ), [uid]);

  const entriesByKey = useMemo(() => {
    const entries = new Map<string, AlbumEntry>();
    for (const image of images) {
      const key = imageKey(image);
      if (key && !entries.has(key)) entries.set(key, { key, image });
    }
    return entries;
  }, [images, imageKey]);
  const assigned = new Set(albums?.flatMap(album => album.imageKeys));
  const searchResults = new Map<string, AlbumEntry>();
  for (const image of favorites) {
    const key = imageKey(image);
    if (key && (!unalbumed || !assigned.has(key)) && matchesGalleryQuery(image, query)) {
      if (!searchResults.has(key)) searchResults.set(key, { key, image });
    }
  }
  const favoriteEntries = [...searchResults.values()];
  const albumEntries = (current?.imageKeys ?? []).flatMap(key => {
    const entry = entriesByKey.get(key);
    return entry ? [entry] : [];
  });
  const albumPaths = useMemo(() => {
    const labels = new Map<string, string>();
    for (const album of albumsById.values()) {
      const parts = [album.name];
      const visited = new Set([album.id]);
      let parentId = album.parentId;
      while (parentId && !visited.has(parentId)) {
        const parent = albumsById.get(parentId);
        if (!parent) break;
        parts.push(parent.name);
        visited.add(parentId);
        parentId = parent.parentId;
      }
      labels.set(album.id, parts.reverse().join(" / "));
    }
    return labels;
  }, [albumsById]);

  const save = async (operation: () => Promise<void>, onSaved?: () => void) => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await operation();
      onSaved?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Album change could not be saved.");
    } finally {
      setBusy(false);
    }
  };
  const submitName = (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !form || (form === "rename" && !current)) return;
    void save(() => form === "rename" && current
      ? renameGalleryAlbum(uid, current.id, name)
      : createGalleryAlbum(uid, name, activeId), () => {
      setName("");
      setForm(null);
    });
  };
  const add = (albumId: string, key: string) =>
    void save(() => updateGalleryAlbumImages(uid, albumId, keys => addAlbumImage(keys, key)));
  const reorder = (key: string, target: string, after: boolean) => {
    if (!current) return;
    void save(() => updateGalleryAlbumImages(uid, current.id, keys => moveAlbumImage(keys, key, target, after)));
  };
  const resetDrag = () => {
    setDrag(null);
    setDropTarget("");
  };
  const startDrag = (event: DragEvent, entry: AlbumDrag) => {
    if (busy) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.setData("application/x-gallery-image", entry.key);
    event.dataTransfer.effectAllowed = entry.albumId ? "move" : "copy";
    setDrag(entry);
  };
  const albumDrop = (album: GalleryAlbum) => ({
    onDragOver: (event: DragEvent) => {
      if (!drag || drag.albumId || busy) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      setDropTarget(album.id);
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget("");
    },
    onDrop: (event: DragEvent) => {
      if (!drag || drag.albumId) return;
      event.preventDefault();
      add(album.id, drag.key);
      resetDrag();
    },
  });
  const goTo = (next: GalleryAlbum[]) => {
    setPathIds(next.map(album => album.id));
    setForm(null);
    setName("");
  };
  const thumbnail = (entry: AlbumEntry, list: GalleryPost[], albumId?: string) => (
    <button
      type="button"
      className="gallery-album-thumbnail"
      aria-label={`Open image ${entry.image.label || entry.image.id}`}
      draggable={!busy}
      onDragStart={event => startDrag(event, { key: entry.key, albumId })}
      onDragEnd={resetDrag}
      onClick={() => onOpen(entry.image, list)}
      onContextMenu={event => onContextMenu(event, entry.image)}
    >
      <img
        draggable={false}
        loading="lazy"
        src={entry.image.thumbUrl || galleryImageUrl(entry.image)}
        alt={entry.image.label || "Gallery image"}
        onError={event => {
          const full = galleryImageUrl(entry.image);
          if (event.currentTarget.getAttribute("src") !== full) event.currentTarget.src = full;
        }}
      />
      <span>{entry.image.label || "Untitled"}</span>
      <GripVertical className="gallery-album-grip" size={15} aria-hidden="true" />
    </button>
  );
  const albumImages = albumEntries.map(entry => entry.image);
  const favoriteImages = favoriteEntries.map(entry => entry.image);

  return (
    <>
      {error && <p className="gallery-error" role="alert">{error}</p>}
      <div className="gallery-albums-workspace">
        <section className="gallery-albums-panel" aria-labelledby="gallery-albums-heading">
          <div className="gallery-albums-heading">
            <h2 id="gallery-albums-heading">{current?.name ?? "Albums"}</h2>
            <div className="gallery-album-management">
              {current && (
                <>
                  <button type="button" disabled={busy} onClick={() => {
                    setName(current.name);
                    setForm("rename");
                  }}><Pencil size={15} /> Rename album</button>
                  <button type="button" disabled={busy} onClick={() => {
                    if (!window.confirm(`Delete “${current.name}” and its subalbums? Images will remain in your favorites and other albums.`)) return;
                    void save(() => deleteGalleryAlbum(uid, current.id), () => goTo(path.slice(0, -1)));
                  }}><Trash2 size={15} /> Delete album</button>
                </>
              )}
              <button type="button" disabled={!albums || busy} onClick={() => {
                setName("");
                setForm("create");
              }}><Plus size={16} /> New album</button>
            </div>
          </div>
          {path.length > 0 && (
            <nav className="gallery-album-path" aria-label="Album path">
              <button type="button" onClick={() => goTo([])}>Albums</button>
              {path.map((album, index) => (
                <button
                  key={album.id}
                  type="button"
                  aria-current={index === path.length - 1 ? "page" : undefined}
                  onClick={() => goTo(path.slice(0, index + 1))}
                >
                  {album.name}
                </button>
              ))}
            </nav>
          )}
          {form && (
            <form className="gallery-album-form" onSubmit={submitName}>
              <input
                autoFocus
                aria-label="Album name"
                placeholder="Album name"
                maxLength={80}
                value={name}
                onChange={event => setName(event.target.value)}
              />
              <button className="gallery-primary" disabled={!name.trim() || busy}>
                {form === "rename" ? "Save name" : "Create"}
              </button>
              <button type="button" aria-label="Cancel album form" onClick={() => {
                setForm(null);
                setName("");
              }}><X size={16} /></button>
            </form>
          )}
          {!albums && !error && <p className="gallery-muted">Loading albums…</p>}
          {albums?.length === 0 && !form && (
            <p className="gallery-muted">Create an album, then drag favorites onto its cover.</p>
          )}
          {children.length > 0 && (
            <div className="gallery-album-grid">
              {children.map(album => {
                const cover = album.imageKeys.map(key => entriesByKey.get(key)).find(Boolean)?.image;
                return (
                  <button
                    type="button"
                    className={`gallery-album-cover ${dropTarget === album.id ? "is-drop-target" : ""}`}
                    key={album.id}
                    aria-label={`Open album ${album.name}`}
                    onClick={() => goTo([...path, album])}
                    {...albumDrop(album)}
                  >
                    <span className="gallery-album-cover-art">
                      {cover ? (
                        <img src={galleryImageUrl(cover)} alt="" loading="lazy" />
                      ) : <Folder size={32} aria-hidden="true" />}
                    </span>
                    <span>{album.name}</span>
                  </button>
                );
              })}
            </div>
          )}
          {current && (
            <>
              <div className={`gallery-album-drop ${dropTarget === current.id ? "is-drop-target" : ""}`} {...albumDrop(current)}>
                Drop favorites here to add to {current.name}
              </div>
              <ol className="gallery-album-grid" aria-label="Album images">
                {albumEntries.map((entry, index) => (
                  <li
                    className={`gallery-album-entry ${dropTarget === entry.key ? "is-drop-target" : ""}`}
                    key={entry.key}
                    onDragOver={event => {
                      if (drag?.albumId !== current.id || drag.key === entry.key || busy) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      setDropTarget(entry.key);
                    }}
                    onDragLeave={event => {
                      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropTarget("");
                    }}
                    onDrop={event => {
                      if (drag?.albumId !== current.id) return;
                      event.preventDefault();
                      const bounds = event.currentTarget.getBoundingClientRect();
                      reorder(drag.key, entry.key, event.clientX >= bounds.left + bounds.width / 2);
                      resetDrag();
                    }}
                  >
                    {thumbnail(entry, albumImages, current.id)}
                    <div className="gallery-album-entry-actions">
                      <button type="button" aria-label={`Move ${entry.image.label || "image"} earlier`} disabled={busy || index === 0}
                        onClick={() => reorder(entry.key, albumEntries[index - 1].key, false)}><ArrowLeft size={15} /></button>
                      <button type="button" aria-label={`Move ${entry.image.label || "image"} later`} disabled={busy || index === albumEntries.length - 1}
                        onClick={() => reorder(entry.key, albumEntries[index + 1].key, true)}><ArrowRight size={15} /></button>
                      <button type="button" aria-label={`Remove ${entry.image.label || "image"} from album`} disabled={busy}
                        onClick={() => void save(() => updateGalleryAlbumImages(uid, current.id, keys => keys.filter(key => key !== entry.key)))}><X size={15} /></button>
                    </div>
                  </li>
                ))}
              </ol>
            </>
          )}
        </section>
        <section className="gallery-albums-panel" aria-labelledby="gallery-album-favorites-heading">
          <div className="gallery-albums-heading">
            <h2 id="gallery-album-favorites-heading">Favorites</h2>
            <span className="gallery-muted" role="status">{favoriteEntries.length} images</span>
          </div>
          <div className="gallery-search-row">
            <Search size={18} aria-hidden="true" />
            <GallerySearch value={query} onChange={setQuery} tags={tags} label="Search favorites by tags" />
            <button type="button" aria-label="Clear favorites search" disabled={!query} onClick={() => setQuery("")}><X size={16} /></button>
          </div>
          <label className="gallery-album-filter">
            <input type="checkbox" checked={unalbumed} disabled={!albums} onChange={event => setUnalbumed(event.target.checked)} />
            Show only un-albumed
          </label>
          {loading && <p className="gallery-muted">Loading favorites…</p>}
          {!loading && !favoriteEntries.length && (
            <p className="gallery-muted">{favorites.length ? "No favorites match these filters." : "Star images in the gallery to see them here."}</p>
          )}
          <ul className="gallery-album-grid" aria-label="Favorite images">
            {favoriteEntries.map(entry => (
              <li className="gallery-album-entry" key={entry.key}>
                {thumbnail(entry, favoriteImages)}
                {!!albums?.length && (
                  <select
                    aria-label={`Add ${entry.image.label || "image"} to album`}
                    value=""
                    disabled={busy}
                    onChange={event => add(event.target.value, entry.key)}
                  >
                    <option value="" disabled>Add to album…</option>
                    {albums.map(album => (
                      <option key={album.id} value={album.id} disabled={album.imageKeys.includes(entry.key)}>
                        {albumPaths.get(album.id)}
                      </option>
                    ))}
                  </select>
                )}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}
