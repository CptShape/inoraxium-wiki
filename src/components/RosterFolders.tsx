import { useState, type DragEvent } from 'react';
import { ChevronRight, Folder, FolderInput, FolderPlus, Pencil, Trash2 } from 'lucide-react';
import { folderPath, type RosterChange, type RosterLayout } from '../lib/characterRoster';

export type FolderScope = string | null;
export const ALL_FOLDERS = 'all-folders';
const folderType = 'application/x-inoraxium-roster-folder';
const characterType = 'application/x-inoraxium-roster-character';

export function dragCharacter(event: DragEvent, id: string) {
  event.dataTransfer.setData(characterType, id);
  event.dataTransfer.effectAllowed = 'move';
}
export const folderLabel = (layout: RosterLayout, id: string) => folderPath(layout.folders, id).map(folder => folder.name).join(' / ');

export function RosterFolders({ layout, ready, error, scope, choose, characterIds, change, accountFolders }: {
  layout: RosterLayout; ready: boolean; error: string; scope: FolderScope; choose: (scope: FolderScope) => void;
  characterIds: Set<string>; change: (op: RosterChange) => Promise<boolean>; accountFolders: boolean;
}) {
  const { folders } = layout;
  const [draft, setDraft] = useState<'create' | 'rename'>();
  const [name, setName] = useState('');
  const [target, setTarget] = useState<string>();
  const current = folders.find(f => f.id === scope);
  const path = folderPath(folders, current?.id ?? null);
  const children = folders.filter(f => f.parentId === (current?.id ?? null));
  function dropzone(id: string | null) {
    return {
      onDragOver: (event: DragEvent<HTMLButtonElement>) => {
        if (!ready || !event.dataTransfer.types.some(type => type === characterType || type === folderType)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setTarget(id || 'root');
      },
      onDragLeave: () => setTarget(undefined),
      onDrop: (event: DragEvent<HTMLButtonElement>) => {
        event.preventDefault();
        setTarget(undefined);
        if (!ready) return;
        const characterId = event.dataTransfer.getData(characterType);
        const folderId = event.dataTransfer.getData(folderType);
        if (characterId && characterIds.has(characterId)) void change({ type:'place', characterId, folderId:id });
        else if (folderId && folderId !== id && folders.some(f => f.id === folderId))
          void change({ type:'reparent', id:folderId, parentId:id });
      },
    };
  }

  return <section className="roster-folders" aria-label="Private folders">
    <div className="desk-tools folder-heading">
      <strong>Private folders</strong><small>{accountFolders ? 'Only you can see these' : 'Saved on this device'}</small>
      <button disabled={!ready} onClick={() => { setDraft('create'); setName(''); }}>
        <FolderPlus size={16}/>{current ? 'New subfolder' : 'New folder'}
      </button>
    </div>
    <nav className="desk-tools folder-path" aria-label="Folder path">
      <button onClick={() => choose(ALL_FOLDERS)} aria-pressed={scope === ALL_FOLDERS}>All folders</button>
      <button {...dropzone(null)} data-drop-active={target === 'root'} aria-pressed={scope === null}
        onClick={() => choose(null)}><FolderInput size={15}/> Unfiled</button>
      {path.map(f => <span key={f.id}><ChevronRight size={14}/>
        <button {...dropzone(f.id)} data-drop-active={target === f.id} aria-pressed={scope === f.id}
          onClick={() => choose(f.id)}>{f.name}</button></span>)}
      {folders.length > 0 && <select aria-label="Jump to folder" value={current?.id || ''} onChange={e => choose(e.target.value || ALL_FOLDERS)}>
        <option value="">Jump to folder…</option>
        {folders.map(f => <option key={f.id} value={f.id}>{folderLabel(layout, f.id)}</option>)}
      </select>}
    </nav>
    {!!children.length && <div className="desk-tools folder-children">
      {children.map(f => <button key={f.id} aria-label={'Open folder ' + f.name} {...dropzone(f.id)}
        data-drop-active={target === f.id} draggable={ready} onDragStart={e => {
          e.dataTransfer.setData(folderType, f.id); e.dataTransfer.effectAllowed = 'move';
        }} onDragEnd={() => setTarget(undefined)} onClick={() => choose(f.id)}><Folder size={16}/>{f.name}</button>)}
    </div>}
    {current && ready && <div className="desk-tools folder-settings">
      <button onClick={() => { setDraft('rename'); setName(current.name); }}><Pencil size={14}/> Rename folder</button>
      <label>Move folder
        <select aria-label="Move folder" value={current.parentId || ''} onChange={e => void change({
          type:'reparent', id:current.id, parentId:e.target.value || null,
        })}>
          <option value="">Top level</option>
          {folders.filter(f => !folderPath(folders, f.id).some(part => part.id === current.id)).map(f =>
            <option key={f.id} value={f.id}>{folderLabel(layout, f.id)}</option>)}
        </select>
      </label>
      <button onClick={async () => {
        if (window.confirm('Delete this folder? Characters and subfolders move up one level.') &&
          await change({ type:'delete', id:current.id })) choose(current.parentId || ALL_FOLDERS);
      }}><Trash2 size={14}/> Delete folder</button>
    </div>}
    {draft && <form className="desk-tools" onSubmit={async e => {
      e.preventDefault();
      const operation: RosterChange = draft === 'rename' && current ? { type:'rename', id:current.id, name }
        : { type:'create', folder:{ id:crypto.randomUUID(), name, parentId:current?.id || null } };
      if (await change(operation)) setDraft(undefined);
    }}>
      <input autoFocus aria-label="Folder name" placeholder="Folder name" maxLength={80} value={name} onChange={e => setName(e.target.value)}/>
      <button className="hero-btn" disabled={!ready || !name.trim()}>{draft === 'rename' ? 'Save folder name' : 'Create folder'}</button>
      <button type="button" onClick={() => setDraft(undefined)}>Cancel</button>
    </form>}
    {error && <p className="studio-error" role="alert">{error}</p>}
    {!ready && !error && <small>Loading your folders…</small>}
  </section>;
}
