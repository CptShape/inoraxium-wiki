import {budget,type CharacterSystem} from '../lib/characterSystems';
import { useRef, useState } from 'react';
import { Download, FileUp, X } from 'lucide-react';
import { applyCharacterPoints, numericMainStats, readCharacterBlueprint, type CharacterBlueprint } from '../lib/characterBlueprint';
import { CHARACTER_CATEGORIES, type CharacterData } from '../types/character';
import { downloadJsonFile } from '../lib/jsonTransfer';
import guide from '../../docs/blueprints/character-blueprints.md?url';

const normalized = (name: string) => name.trim().toLowerCase();

export function CharacterImport({ characters, close, create, system }: {
  system?:CharacterSystem;
  characters: CharacterData[];
  close: () => void;
  create: (template: CharacterData, blueprint: CharacterBlueprint, stats: NonNullable<CharacterData['mainAttributes']>) => Promise<void>;
}) {
  const [templateId, setTemplateId] = useState(() => characters.find(c => normalized(c.name) === 'base character')?.id || '');
  const [text, setText] = useState('');
  const [blueprint, setBlueprint] = useState<CharacterBlueprint>();
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const parse = (json: string) => {
    setText(json);
    setConfirmed(false);
    try {
      const draft = readCharacterBlueprint(json);
      if(system)draft.budget=budget(system,draft.level);
      setBlueprint(draft);
      const matching = characters.filter(c => normalized(c.name) === normalized(draft.template));
      if (!matching.some(c => c.id === templateId)) setTemplateId(matching.length === 1 ? matching[0].id : '');
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Invalid character JSON.');
      setBlueprint(undefined);
    }
  };
  const template = characters.find(c => c.id === templateId);
  let stats: CharacterData['mainAttributes'];
  let issue = '';
  if (blueprint) {
    if (!template || normalized(template.name) !== normalized(blueprint.template)) issue = 'Choose the template named “' + blueprint.template + '”.';
    else try { stats = applyCharacterPoints(template, blueprint); }
    catch (reason) { issue = reason instanceof Error ? reason.message : 'The template does not match this blueprint.'; }
  }
  const over = blueprint ? blueprint.total - blueprint.budget : 0;
  const commit = async () => {
    if (!template || !blueprint || !stats || issue || (over > 0 && !confirmed) || busy) return;
    setBusy(true);
    setError('');
    try { await create(template, blueprint, stats); close(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to import character.'); }
    finally { setBusy(false); }
  };
  return <dialog className="studio-dialog character-import" aria-label="Import character" ref={dialog => { if (dialog && !dialog.open) dialog.showModal(); }}
    onCancel={e => { e.preventDefault(); if (!busy) close(); }}>
    <header className="studio-line"><h2>{blueprint ? 'Review ' + blueprint.name : 'Import character'}</h2>
      <button disabled={busy} aria-label="Close import" onClick={close}><X size={18}/></button>
    </header>
    <div className="studio-scroll">
      <label className="character-template">Character template
        <select value={templateId} disabled={busy} onChange={e => { setTemplateId(e.target.value); setConfirmed(false); }}>
          <option value="">Select a template…</option>
          {characters.filter(c => !blueprint || normalized(c.name) === normalized(blueprint.template)).map(c =>
            <option key={c.id} value={c.id}>{c.name} · {[c.race,c.className].filter(Boolean).join(' / ')} [{c.id.slice(-8)}]</option>)}
        </select>
      </label>
      {!blueprint && <>
        <div className="desk-tools">
          <a href={guide} download="character-blueprints.md"><Download size={15}/> Codex instructions</a>
          <button disabled={!template} onClick={() => template && downloadJsonFile({
            template: template.name,
            mainAttributes: numericMainStats(template).map(({ id, name, value }) => ({ id, name, value: Number(value) })),
          }, 'character-template.json')}><Download size={15}/> Template stats</button>
        </div>
        <textarea aria-label="Character JSON" placeholder="Paste the JSON from Codex…" value={text} onChange={e => { setText(e.target.value); setError(''); }}/>
        <button onClick={() => file.current?.click()}><FileUp size={15}/> Open JSON file</button>
        <input hidden ref={file} type="file" accept=".json,application/json" onChange={async e => {
          const selected = e.target.files?.[0];
          e.target.value = '';
          if (!selected) return;
          if (selected.size > 256000) return setError('File too large.');
          try { parse(await selected.text()); } catch { setError('Cannot read this file.'); }
        }}/>
      </>}
      {blueprint && <>
        <p>{blueprint.race} · {blueprint.className} · Level {blueprint.level} · {CHARACTER_CATEGORIES[blueprint.category]}</p>
        <p>Age {blueprint.age} · {blueprint.alignment}</p>
        <h3>Attribute points · {blueprint.total} / {blueprint.budget}</h3>
        {stats && blueprint.points.map(({ attributeId, amount }) => {
          const attr = stats.find(a => a.id === attributeId)!;
          return <div className="character-point-row" key={attributeId}><b>{attr.name}</b><span>+{amount} → {attr.value}</span></div>;
        })}
        {over < 0 && <p>{-over} points will remain unspent.</p>}
        {over > 0 && <div className="missing-bindings">
          <p role="status">This character is {over} points over budget.</p>
          {blueprint.overspendReason && <p>{blueprint.overspendReason}</p>}
          <label className="confirm-over"><input type="checkbox" checked={confirmed} disabled={busy} onChange={e => setConfirmed(e.target.checked)}/>
            Import with {over} extra points</label>
        </div>}
        {issue && <p className="studio-error" role="alert">{issue}</p>}
      </>}
      {error && <p className="studio-error" role="alert">{error}</p>}
    </div>
    <footer className="studio-line">
      {blueprint ? <>
        <button disabled={busy} onClick={() => { setBlueprint(undefined); setConfirmed(false); }}>Back to JSON</button>
        <button className="hero-btn" disabled={busy || !!issue || (over > 0 && !confirmed)} onClick={() => void commit()}>
          {busy ? 'Creating character…' : 'Create Character'}
        </button>
      </> : <button className="hero-btn" disabled={!text.trim()} onClick={() => parse(text)}>Review character</button>}
    </footer>
  </dialog>;
}
