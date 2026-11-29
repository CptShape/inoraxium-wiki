import { useDeferredValue, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Minus, Pencil, Plus, Search, X } from "lucide-react";
import {
  GALLERY_CATEGORIES,
  GALLERY_CATEGORY_LABELS,
  galleryImageUrl,
  imageTags,
  matchesGalleryQuery,
  normalizeTag,
} from "../lib/gallery";
import type { GalleryPost, GalleryTag } from "../lib/gallery";
import { applyGalleryTagReview, renameGalleryTagEverywhere, subscribeGalleryScanRecords } from "../lib/firestore";
import type { GalleryScanRecord } from "../lib/galleryScan";
import { imageReviews, readReviewDecisions, readSuggestionNames, suggestedCategories } from "../lib/galleryTagReview";
import type { ReviewDecisions } from "../lib/galleryTagReview";
import { GalleryDialog, GallerySearch } from "./GalleryControls";

const PAGE_SIZE = 24;

export function GalleryTagReview({
  images,
  tags,
  uid,
  onClose,
}: {
  images: GalleryPost[];
  tags: GalleryTag[];
  uid: string;
  onClose: () => void;
}) {
  const storageKey = `gallery-tag-review-names-v1:${uid}`;
  const decisionsKey = `gallery-tag-review-decisions-v1:${uid}`;
  const [names, setNames] = useState(() => readSuggestionNames(storageKey));
  const [decisions, setDecisions] = useState(() => readReviewDecisions(decisionsKey));
  const [showCompleted, setShowCompleted] = useState(false);
  const [query, setQuery] = useState("");
  const [onlyPending, setOnlyPending] = useState(false);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [scanError, setScanError] = useState("");
  const [scans, setScans] = useState(new Map<string, GalleryScanRecord>());
  const [status, setStatus] = useState("");
  const [rename, setRename] = useState<{ original: string; value: string; image?: GalleryPost } | null>(null);
  const [manual, setManual] = useState<{ image: GalleryPost; value: string; category: GalleryTag["category"] } | null>(null);
  const [renameError, setRenameError] = useState("");
  const [progress, setProgress] = useState("");
  const search = useDeferredValue(query);
  useEffect(() => subscribeGalleryScanRecords(setScans, () => setScanError("Could not load scanner suggestions.")), [uid]);
  const liveTags = useMemo(() => new Map(tags.map(tag => [tag.name, tag])), [tags]);
  const searchTags = useMemo(() => {
    const result = new Map(liveTags);
    for (const [original, category] of suggestedCategories) {
      const requested = names[original]?.name ?? original;
      const name = decisions.renamedTags[requested] ?? requested;
      if (!result.has(name)) result.set(name, { name, category });
    }
    for (const scan of scans.values()) {
      for (const tag of scan.tags ?? []) {
        if (!tag || typeof tag.name !== "string" || !GALLERY_CATEGORIES.includes(tag.category)) continue;
        const requested = names[tag.name]?.name ?? tag.name;
        const name = decisions.renamedTags[requested] ?? requested;
        if (!result.has(name)) result.set(name, { name, category: tag.category });
      }
    }
    return [...result.values()];
  }, [liveTags, names, decisions.renamedTags, scans]);

  const rows = useMemo(() => images.map(image => {
    const originalReview = imageReviews.get(image.id);
    const scan = scans.get(image.id);
    const scanTags = new Map(
      (scan?.imageUrl === image.url && Array.isArray(scan.tags) ? scan.tags : [])
        .filter(tag => tag && typeof tag.name === "string" && GALLERY_CATEGORIES.includes(tag.category))
        .map(tag => [tag.name, tag.category]),
    );
    const review = originalReview || (scan?.imageUrl === image.url ? { id: image.id } : undefined);
    const current = new Set(imageTags(image));
    const dismissed = new Set(decisions.dismissed[image.id]);
    const adds = [...new Set([...(originalReview?.add ?? []), ...scanTags.keys()])].flatMap(original => {
      if (dismissed.has(`add:${original}`)) return [];
      const rename = names[original];
      const requested = rename?.name ?? original;
      const name = decisions.renamedTags[requested] ?? requested;
      const knownNames = [original, name, ...(rename?.previous ?? [])];
      if (knownNames.some(value => current.has(value) || current.has(decisions.renamedTags[value]))) return [];
      const category = liveTags.get(name)?.category ?? suggestedCategories.get(original) ?? scanTags.get(original) ?? "general";
      return [{ original, name, category }];
    });
    const removes = (originalReview?.remove ?? []).flatMap(original => {
      const name = decisions.renamedTags[original] ?? original;
      return current.has(name) && !dismissed.has(`remove:${original}`) ? [{ original, name }] : [];
    });
    return { image, current, review, adds, removes, dismissed: dismissed.size > 0 };
  }), [images, liveTags, names, decisions, scans]);

  const completed = new Set(decisions.completed);
  const pending = rows.filter(row => !completed.has(row.image.id) && (row.adds.length || row.removes.length)).length;
  const reviewed = rows.filter(row => row.review && !row.review.unavailable).length;
  const results = rows.filter(row =>
    (showCompleted || !completed.has(row.image.id)) &&
    (!onlyPending || row.adds.length || row.removes.length) &&
    matchesGalleryQuery({
      ...row.image,
      tags: [...row.current, ...row.adds.map(tag => tag.name)],
    }, search),
  );
  const totalPages = Math.max(1, Math.ceil(results.length / PAGE_SIZE));
  const activePage = Math.min(page, totalPages);
  const save = async (image: GalleryPost, action: "add" | "remove", tag: GalleryTag, onSaved?: () => void) => {
    if (busy) return;
    const key = `${image.id}:${tag.name}`;
    setBusy(key);
    setError("");
    setRenameError("");
    setStatus("");
    try {
      await applyGalleryTagReview(uid, image, action, tag);
      onSaved?.();
      setStatus(`${action === "add" ? "Added" : "Removed"} ${tag.name}.`);
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : "The tag change could not be saved.";
      if (onSaved) setRenameError(message);
      else setError(message);
    } finally {
      setBusy("");
    }
  };
  const saveDecisions = (next: ReviewDecisions) => {
    try {
      localStorage.setItem(decisionsKey, JSON.stringify(next));
      setDecisions(next);
      return true;
    } catch {
      setError("The browser could not save your review decisions.");
      return false;
    }
  };
  const dismiss = (imageId: string, action: "add" | "remove", original: string) => {
    const previous = decisions.dismissed[imageId] ?? [];
    saveDecisions({
      ...decisions,
      dismissed: { ...decisions.dismissed, [imageId]: [...previous, `${action}:${original}`] },
    });
  };
  const markCompleted = (imageId: string, done: boolean) => {
    saveDecisions({
      ...decisions,
      completed: done ? [...decisions.completed, imageId] : decisions.completed.filter(id => id !== imageId),
    });
  };
  const renameSuggestion = (original: string, name: string) => {
    setRenameError("");
    setRename({ original, value: name });
  };
  const saveName = async () => {
    if (!rename || busy) return;
    const input = rename.value.trim();
    const name = normalizeTag(input);
    if (!name || input.length > 64) {
      setRenameError("Enter a tag name of up to 64 characters.");
      return;
    }
    if (rename.image) {
      if (name === rename.original) {
        setRename(null);
        return;
      }
      setBusy("rename");
      setRenameError("");
      setProgress("Finding matching gallery records…");
      try {
        const source = liveTags.get(rename.original) ?? { name: rename.original, category: "general" as const };
        const count = await renameGalleryTagEverywhere(uid, source, name, (done, total) => {
          setProgress(`Updated ${done} of ${total} records…`);
        });
        const renamedTags = Object.fromEntries(Object.entries(decisions.renamedTags).map(([old, latest]) =>
          [old, latest === rename.original ? name : latest],
        ));
        saveDecisions({ ...decisions, renamedTags: { ...renamedTags, [rename.original]: name } });
        setRename(null);
        setStatus(`Renamed ${rename.original} to ${name} in ${count} gallery records.`);
      } catch (reason) {
        setRenameError(reason instanceof Error ? reason.message : "The tag could not be renamed.");
      } finally {
        setBusy("");
        setProgress("");
      }
      return;
    }
    const old = names[rename.original];
    if (name === (old?.name ?? rename.original)) {
      setRename(null);
      return;
    }
    const next = {
      ...names,
      [rename.original]: {
        name,
        previous: [...new Set([...(old?.previous ?? []), ...(old ? [old.name] : [])])],
      },
    };
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
      setNames(next);
      setRename(null);
      setStatus(`Pending suggestions now use ${name}.`);
    } catch {
      setRenameError("The browser could not save this suggestion name.");
    }
  };

  return (
    <div className="global-gallery gallery-tag-review">
      <header className="gallery-hero">
        <div className="gallery-title-row">
          <div>
            <h1>Tag review</h1>
            <p>Click green to add a tag or red to remove it. Right-click a green tag to rename that suggestion throughout the review.</p>
          </div>
          <div className="gallery-hero-actions">
            <button type="button" onClick={onClose}><ArrowLeft size={16} /> Back to gallery</button>
          </div>
        </div>
        <div className="gallery-search-row">
          <Search size={18} aria-hidden="true" />
          <GallerySearch value={query} onChange={value => { setQuery(value); setPage(1); }}
            tags={searchTags} label="Search review tags" placeholder="witch -portrait" />
        </div>
        <div className="gallery-review-filters">
          <label>
            <input type="checkbox" checked={onlyPending} onChange={event => {
              setOnlyPending(event.target.checked);
              setPage(1);
            }} />
            Only pending suggestions
          </label>
          <label>
            <input type="checkbox" checked={showCompleted} onChange={event => {
              setShowCompleted(event.target.checked);
              setPage(1);
            }} />
            Show completed
          </label>
          <span>{reviewed} of {rows.length} reviewed · {pending} with pending suggestions</span>
        </div>
      </header>
      <div className="gallery-review-feedback" aria-live="polite">
        {error || scanError ? <p className="gallery-error" role="alert">{error || scanError}</p> : status && <p>{status}</p>}
      </div>
      {!results.length && <p className="gallery-muted">No images match this review filter.</p>}
      <div className="gallery-review-list">
        {results.slice((activePage - 1) * PAGE_SIZE, activePage * PAGE_SIZE).map(row => {
          const { image, review, current, adds, removes } = row;
          const title = image.label || image.sourceCharacterName || "Untitled image";
          return (
            <article key={image.id} className="gallery-review-row">
              <a href={galleryImageUrl(image)} target="_blank" rel="noreferrer" aria-label={`Open original: ${title}`}>
                <img src={image.thumbUrl || galleryImageUrl(image)} alt={title} loading="lazy" onError={event => {
                  const url = galleryImageUrl(image);
                  if (event.currentTarget.getAttribute("src") !== url) event.currentTarget.src = url;
                }} />
              </a>
              <div className="gallery-review-detail">
                <div className="gallery-review-row-heading">
                  <h2>{title}</h2>
                  {completed.has(image.id) ? (
                    <button type="button" onClick={() => markCompleted(image.id, false)}>Reopen review</button>
                  ) : !adds.length && !removes.length && (
                    <button type="button" aria-label="Mark review complete" title="Mark review complete"
                      disabled={!!busy} onClick={() => markCompleted(image.id, true)}><X size={17} /></button>
                  )}
                </div>
                <div className="gallery-tag-chips" aria-label="Current tags">
                  {[...current].map(tag => {
                    const edit = () => {
                      setRenameError("");
                      setRename({ original: tag, value: tag, image });
                    };
                    return (
                      <button type="button" key={tag} disabled={!!busy} onClick={edit}
                        onContextMenu={event => { event.preventDefault(); edit(); }}
                        aria-label={`Manage current tag ${tag}`} title="Rename everywhere or remove from this image"
                      >{tag}</button>
                    );
                  })}
                  <button type="button" aria-label="Add a tag to this image" title="Add a tag"
                    disabled={!!busy} onClick={() => {
                      setRenameError("");
                      setManual({ image, value: "", category: "general" });
                    }}
                  ><Plus size={15} /></button>
                </div>
                <div className="gallery-review-changes">
                  {adds.map(tag => (
                    <span className="gallery-review-change" key={tag.original}>
                      <button type="button" data-change="add" disabled={!!busy}
                        aria-label={`Add ${tag.name}`}
                        title={GALLERY_CATEGORY_LABELS[tag.category]}
                        onContextMenu={event => { event.preventDefault(); renameSuggestion(tag.original, tag.name); }}
                        onClick={() => void save(image, "add", tag)}
                      ><Plus size={13} /> {tag.name}</button>
                      <button type="button" data-change="add" disabled={!!busy}
                        aria-label={`Rename suggestion ${tag.name}`}
                        onClick={() => renameSuggestion(tag.original, tag.name)}
                      ><Pencil size={12} /></button>
                      <button type="button" data-change="add" disabled={!!busy}
                        aria-label={`Dismiss add suggestion ${tag.name}`}
                        onClick={() => dismiss(image.id, "add", tag.original)}
                      ><X size={12} /></button>
                    </span>
                  ))}
                  {removes.map(({ original, name }) => (
                    <span className="gallery-review-change" key={original}>
                      <button type="button" data-change="remove" disabled={!!busy}
                        aria-label={`Remove ${name}`}
                        onClick={() => void save(image, "remove", { name, category: liveTags.get(name)?.category ?? "general" })}
                      ><Minus size={13} /> {name}</button>
                      <button type="button" data-change="remove" disabled={!!busy}
                        aria-label={`Dismiss remove suggestion ${name}`}
                        onClick={() => dismiss(image.id, "remove", original)}
                      ><X size={12} /></button>
                    </span>
                  ))}
                </div>
                {review?.unavailable ? <small>Original unavailable during review.</small>
                  : !review ? <small>Added since the review.</small>
                  : !adds.length && !removes.length ? <small>No pending suggestions.</small>
                  : null}
                {row.dismissed && (
                  <button type="button" className="gallery-review-restore" onClick={() => {
                    const dismissed = { ...decisions.dismissed };
                    delete dismissed[image.id];
                    saveDecisions({ ...decisions, dismissed });
                  }}>Restore dismissed suggestions</button>
                )}
              </div>
            </article>
          );
        })}
      </div>
      <nav className="gallery-pagination" aria-label="Review pages">
        <button type="button" disabled={activePage <= 1} onClick={() => setPage(activePage - 1)}>Previous</button>
        <label>Page <select aria-label="Review page" value={activePage} onChange={event => setPage(Number(event.target.value))}>
          {Array.from({ length: totalPages }, (_, index) => <option key={index} value={index + 1}>{index + 1}</option>)}
        </select> of {totalPages}</label>
        <button type="button" disabled={activePage >= totalPages} onClick={() => setPage(activePage + 1)}>Next</button>
      </nav>
      {rename && (
        <GalleryDialog title={rename.image ? `Manage ${rename.original}` : "Rename suggested tag"}
          onClose={() => { if (!busy) setRename(null); }}>
          <form className="gallery-modal-body gallery-review-rename" onSubmit={event => { event.preventDefault(); void saveName(); }}>
            <p className="gallery-muted">{rename.image
              ? "Renaming replaces the tag wherever it appears in the shared gallery. Images that already have both tags keep one copy."
              : "Updates every pending instance of this suggestion."}</p>
            <label>{rename.image ? "New tag name" : "Suggested tag"}
              <input value={rename.value} maxLength={64} onChange={event => {
                setRename({ ...rename, value: event.target.value });
                setRenameError("");
              }} disabled={!!busy} />
            </label>
            {renameError && <p className="gallery-error" role="alert">{renameError}</p>}
            {progress && <p role="status">{progress}</p>}
            <button className="gallery-primary" type="submit" disabled={!rename.value.trim() || !!busy}>
              {rename.image ? "Rename everywhere" : "Save suggestion name"}
            </button>
            {rename.image && (
              <button type="button" className="gallery-danger" disabled={!!busy} onClick={() => {
                if (!rename.image) return;
                const tag = liveTags.get(rename.original) ?? { name: rename.original, category: "general" as const };
                void save(rename.image, "remove", tag, () => setRename(null));
              }}>Remove from this image</button>
            )}
          </form>
        </GalleryDialog>
      )}
      {manual && (
        <GalleryDialog title="Add image tag" onClose={() => { if (!busy) setManual(null); }}>
          <form className="gallery-modal-body gallery-review-rename" onSubmit={event => {
            event.preventDefault();
            const name = normalizeTag(manual.value);
            if (name) void save(manual.image, "add", liveTags.get(name) ?? { name, category: manual.category }, () => setManual(null));
          }}>
            <label>Tag name
              <input value={manual.value} list="gallery-review-tag-options" maxLength={64} disabled={!!busy}
                onChange={event => setManual({ ...manual, value: event.target.value })} />
            </label>
            <datalist id="gallery-review-tag-options">
              {tags.map(tag => <option key={tag.name} value={tag.name} />)}
            </datalist>
            <label>Category
              <select value={liveTags.get(normalizeTag(manual.value))?.category ?? manual.category}
                disabled={!!busy || liveTags.has(normalizeTag(manual.value))}
                onChange={event => setManual({ ...manual, category: event.target.value as GalleryTag["category"] })}>
                {GALLERY_CATEGORIES.map(category => <option key={category} value={category}>{GALLERY_CATEGORY_LABELS[category]}</option>)}
              </select>
            </label>
            {renameError && <p className="gallery-error" role="alert">{renameError}</p>}
            <button className="gallery-primary" type="submit" disabled={!normalizeTag(manual.value) || !!busy}>Add tag</button>
          </form>
        </GalleryDialog>
      )}
    </div>
  );
}
