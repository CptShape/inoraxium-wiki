import type {CategoryRow} from '../lib/firestore';
import {inspectPlay,spendPreview,rowKey,type PlayInput} from '../lib/play';
import {PlayConditions,PassiveList,LastAction,type PlayReceipt,type StatusControl} from './PlayPanels';
import {assignedCategory} from '../lib/statusCategories';
import {systemFor} from '../lib/characterSystems';
import {warning} from '../lib/combatRules';
import {thresholdsFor} from '../lib/personalRules';
import './playBoard.css';
import {Modal as SpellOptions} from './InventoryDesk';
import {actionKind, matchesActionKind} from '../lib/actionKind';
import {pathOf} from '../lib/inventoryFolders';
import {ResourceTrack} from './CombatTags';
import {thresholds} from '../lib/combatRules';

import { StepInputs, ComboWorkspace, type ComboDialog, type SetCombos } from './ComboWorkspace';
import { actionKey, actionTitle, fold, sourceLabels, sources, stepTitle, type ActionCombo, type ActionRef, type ActionRow } from '../lib/actionCombos';
import React, { useState } from 'react';
import {
  ArrowRight, BookOpen, ChevronRight, Dices, HeartPulse, LayoutGrid,
  List,  LockKeyhole, Pencil, Plus, RefreshCw, Search, Sparkles, Star, Swords, Trash2, Users, WandSparkles, X,
} from 'lucide-react';
import { CHARACTER_CATEGORIES, type CharacterEntryFolder, type CharacterAction, type CharacterCategory, type CharacterData } from '../types/character';
import { ALL_FOLDERS, dragCharacter, folderLabel, RosterFolders, type FolderScope } from './RosterFolders';
import { type RosterChange, type RosterLayout } from '../lib/characterRoster';
import { actionPreview } from '../lib/actionPreview';
import { prepareAction, canResonate, type instrumentEffects, apType, reactionBar, castPlan, previewAction, resolve, type Entry, type Sheet, type Source, type Target } from '../lib/actionBlueprint';
import './characterDesk.css';

export { actionTitle, actionKey, type ActionRef };

export function Portrait({ url, name }: { url: string; name: string }) {
  const [failed, setFailed] = useState('');
  return <div className="desk-portrait">
    {url && failed !== url ? <img src={url} alt="" loading="lazy" onError={() => setFailed(url)}/>
      : <span>{(name || '?').split(/\s+/).slice(0,2).map(word => word[0]).join('').toUpperCase()}</span>}
  </div>;
}

export type RosterFilter = { name: string; tag: string; tags: string[]; favorites: boolean; mine: boolean; order: string; compact: boolean };
export const defaultFilter: RosterFilter = { name: '', tag: '', tags: [], favorites: false, mine: false, order: 'default', compact: false };

function CategorySelect({value,label,save}:{
  value?:CharacterCategory;label:string;save:(value?:CharacterCategory)=>Promise<void>
}) {
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  return <label className="roster-move">Global category
    <select aria-label={label} disabled={busy} value={value??''} onChange={async e=>{
      const category=e.target.value as CharacterCategory|'';
      setBusy(true);setFailed(false);
      try {await save(category||undefined)} catch {setFailed(true)} finally {setBusy(false)}
    }}>
      <option value="">Unclassified</option>
      {Object.entries(CHARACTER_CATEGORIES).map(([id,name])=><option key={id} value={id}>{name}</option>)}
    </select>
    {busy&&<small role="status">Kaydediliyor…</small>}
    {failed&&<small role="alert">Kategori kaydedilemedi. Listeyi yenileyip tekrar dene.</small>}
  </label>;
}

export function Roster({ canClassify, classify, restricted, rosterError, characters, favorites, selected, choose, open, portrait, canDelete, isAdmin, owned, favorite, remove, battle, create, sync, filter, setFilter, folder, chooseFolder, roster, accountFolders, importCharacter, rules, children }: {
  canClassify:(c:CharacterData)=>boolean;
  classify:(c:CharacterData|CategoryRow,value?:CharacterCategory)=>Promise<void>;
  restricted:CategoryRow[];rosterError:boolean;
  characters: CharacterData[]; favorites: string[]; selected: CharacterData | null;
  choose: (c: CharacterData) => void; open: (c: CharacterData) => void; portrait: (c: CharacterData) => string;
  canDelete: (c: CharacterData) => boolean; isAdmin: boolean; owned: (c: CharacterData) => boolean;
  favorite: (e: React.MouseEvent, id: string) => void; remove: (e: React.MouseEvent, id: string) => void;
  battle: (name: string) => void; create?: () => void; sync: () => void; children: React.ReactNode;
  filter: RosterFilter; setFilter: (f: RosterFilter) => void;
  folder: FolderScope; chooseFolder: (folder: FolderScope) => void;
  roster: { layout: RosterLayout; ready: boolean; error: string; change: (op: RosterChange) => Promise<void> };
  accountFolders: boolean; rules?:()=>void; importCharacter?: () => void;
}) {
  const [category, setCategory] = useState<CharacterCategory | 'all' | 'unclassified'>('all');
  const [folderError, setFolderError] = useState('');
  const [pending, setPending] = useState(false);
  const { layout } = roster;
  const scope = folder && folder !== ALL_FOLDERS && !layout.folders.some(f => f.id === folder) ? ALL_FOLDERS : folder;
  const getFolder = (id: string) => Object.prototype.hasOwnProperty.call(layout.placements,id) ? layout.placements[id] : null;
  const move = async (op: RosterChange) => {
    setFolderError('');
    setPending(true);
    try { await roster.change(op); return true; }
    catch (error) { setFolderError(error instanceof Error ? error.message : 'Could not save your folders.'); return false; }
    finally { setPending(false); }
  };
  const change = (patch: Partial<RosterFilter>) => setFilter({ ...filter, ...patch });
  const criteria = [...filter.tags, filter.tag].map(fold).filter(Boolean);
  const query = fold(filter.name);
  const matchesCategory=(c:{category?:CharacterCategory})=>category==='all'||(category==='unclassified'?!c.category:c.category===category);
  const limited=filter.mine||filter.favorites||criteria.length||scope!==ALL_FOLDERS ? []
    : restricted.filter(c=>matchesCategory(c)&&fold(c.name).includes(query)).sort((a,b)=>a.name.localeCompare(b.name));
  const shown = characters.filter(c => {
    const tags = fold([c.race,c.className,...(c.tags || [])].join(' '));
    return fold(c.name || '').includes(query) && (!filter.favorites || favorites.includes(c.id))
      && (!filter.mine || owned(c)) && criteria.every(t => tags.includes(t))
      && matchesCategory(c)
      && (scope === ALL_FOLDERS || getFolder(c.id) === scope);
  });
  if (filter.order === 'name') shown.sort((a,b) => a.name.localeCompare(b.name));
  if (filter.order === 'recent') shown.sort((a,b) => (b.createdAt || 0) - (a.createdAt || 0));
  const focus = shown.find(c => c.id === selected?.id) || shown[0];
  const clear = () => change({ ...defaultFilter, compact: filter.compact, order: filter.order });
  const reset = () => { clear(); setCategory('all'); chooseFolder(ALL_FOLDERS); };
  return <div className="character-desk">
    <header className="roster-heading">
      <h2><Users/> Characters</h2>
      <div className="desk-tools">
        {rules&&<button onClick={rules}>Character Rules</button>}
        {importCharacter && <button onClick={importCharacter}>Import character JSON</button>}
        <button title="Sync All" aria-label="Sync All" onClick={sync}><RefreshCw size={16}/></button>
        <button disabled={!create} title={create ? 'Create Character' : 'Sign in to create a character'} className="hero-btn" onClick={() => {
          clear(); setCategory('all'); void create?.();
        }}><Plus size={17}/> Create Character</button>
      </div>
    </header>
    <nav className="desk-tools roster-categories" aria-label="Character categories">
      <button aria-pressed={category === 'all'} onClick={() => setCategory('all')}>All characters</button>
      {(Object.entries(CHARACTER_CATEGORIES) as [CharacterCategory,string][]).map(([id,label]) =>
        <button key={id} aria-pressed={category === id} onClick={() => setCategory(id)}>{label}</button>)}
      {(category==='unclassified'||characters.some(c => !c.category)||restricted.some(c=>!c.category)) && <button aria-pressed={category === 'unclassified'} onClick={() => setCategory('unclassified')}>Unclassified</button>}
    </nav>
    <RosterFolders layout={layout} scope={scope} choose={chooseFolder} ready={roster.ready && !pending}
      error={folderError || roster.error} change={move} characterIds={new Set(characters.map(c => c.id))} accountFolders={accountFolders}/>
    <div className="roster-filters">
      <label className="desk-search"><Search size={18}/><input aria-label="Search by Name" placeholder="Search by name…" value={filter.name} onChange={e => change({ name: e.target.value })}/>
        {filter.name && <button aria-label="Clear name" onClick={() => change({ name: '' })}><X size={15}/></button>}</label>
      <input aria-label="Filter by Tag" title="Press Enter to keep multiple filters" placeholder="Race, class or tag…" value={filter.tag} onChange={e => change({ tag: e.target.value })}
        onKeyDown={e => {
          if (e.key === 'Enter' && filter.tag.trim()) change({ tag: '', tags: Array.from(new Set([...filter.tags,filter.tag.trim()])) });
        }}/>
      <button aria-pressed={filter.mine} onClick={() => change({ mine: !filter.mine })}>Mine</button>
      <button aria-pressed={filter.favorites} onClick={() => change({ favorites: !filter.favorites })}><Star size={15}/> Favorites</button>
    </div>
    <div className="desk-tools roster-meta">
      <span aria-live="polite">{shown.length+limited.length} of {characters.length+restricted.length} characters</span>
      {filter.tags.map(t => <button key={t} onClick={() => change({ tags: filter.tags.filter(other => other !== t) })}>{t}<X size={13}/></button>)}
      {(query || criteria.length || filter.mine || filter.favorites) ? <button onClick={clear}>Clear filters</button> : null}
      <select aria-label="Sort roster" value={filter.order} onChange={e => change({ order: e.target.value })}>
        <option value="default">Default order</option><option value="name">Name A–Z</option><option value="recent">Newest first</option>
      </select>
      <button aria-label="Portrait grid" aria-pressed={!filter.compact} onClick={() => change({ compact: false })}><LayoutGrid size={15}/></button>
      <button aria-label="Compact list" aria-pressed={filter.compact} onClick={() => change({ compact: true })}><List size={16}/></button>
    </div>
    {rosterError&&<p role="alert">Sistem kategori listesi yüklenemedi.</p>}
    {limited.length>0&&<details className="roster-limited" open>
      <summary>Private characters · Category only ({limited.length})</summary>
      {limited.map(c=><div className="cs-between" key={c.id}>
        <strong>{c.name}</strong>
        <CategorySelect label={'Category for '+c.name} value={c.category} save={value=>classify(c,value)}/>
      </div>)}
    </details>}
    {!focus ? limited.length ? null : <div className="desk-empty"><Search/><h3>{characters.length ? 'No matching characters' : 'Your roster is empty'}</h3>
      {characters.length > 0 && <button onClick={reset}>Show all characters</button>}</div>
      : <div className="roster-split">
        <div className={'roster-tiles' + (filter.compact ? ' compact' : '')}>
          {shown.map(c => {
            const fav = favorites.includes(c.id);
            return <article key={c.id} className={focus.id === c.id ? 'chosen' : ''}
              draggable={roster.ready && !pending} onDragStart={e => dragCharacter(e, c.id)}>
              <button className="roster-select" aria-pressed={focus.id === c.id} onClick={() => choose(c)} onDoubleClick={() => open(c)}>
                <Portrait url={portrait(c)} name={c.name}/>
                <div><strong title={c.name}>{c.name}</strong><span>{[c.race,c.className].filter(Boolean).join(' · ')}</span>
                  {scope === ALL_FOLDERS && getFolder(c.id) && <small title={folderLabel(layout, getFolder(c.id)!)}>{folderLabel(layout, getFolder(c.id)!)}</small>}</div>
              </button>
              <button className="roster-star" title={fav ? 'Remove from favorites' : 'Add to favorites'} aria-pressed={fav} onClick={e => favorite(e,c.id)}><Star size={16} fill={fav ? 'currentColor' : 'none'}/></button>
              <button className="roster-open" aria-label={'Open ' + c.name} onClick={() => open(c)}><ChevronRight size={18}/></button>
            </article>;
          })}
        </div>
        <aside className="roster-profile" key={focus.id}>
          <div className="profile-cover"><Portrait url={portrait(focus)} name={focus.name}/>
            <div><h3>{focus.name}</h3><p>{[focus.race,focus.className].filter(Boolean).join(' · ')}</p></div>
          </div>
          <div className="profile-info">
            <div className="desk-tools profile-stats">
              <span><BookOpen size={15}/>{focus.spells?.length || 0} {focus.spells?.length === 1 ? 'spell' : 'spells'}</span>
              <span><HeartPulse size={15}/>{focus.statuses?.filter(s => s.active !== false).length || 0} active</span>
              <span>{focus.visibility === 'public' ? 'Public' : 'Private'}</span>
            </div>
            {canClassify(focus)&&<CategorySelect label="Global category" value={focus.category} save={value=>classify(focus,value)}/>}
            {((!canClassify(focus)&&focus.category) || focus.level) && <p className="roster-classification">{[
              !canClassify(focus) && focus.category && CHARACTER_CATEGORIES[focus.category], focus.level && 'Level ' + focus.level,
            ].filter(Boolean).join(' · ')}</p>}
            {roster.ready && <label className="roster-move">Move character to folder
              <select aria-label={'Move ' + focus.name + ' to folder'} disabled={pending} value={getFolder(focus.id) || ''}
                onChange={e => void move({ type:'place', characterId:focus.id, folderId:e.target.value || null })}>
                <option value="">Unfiled</option>
                {layout.folders.map(f => <option key={f.id} value={f.id}>{folderLabel(layout,f.id)}</option>)}
              </select>
            </label>}
            <button className="hero-btn" onClick={() => open(focus)}>Load Character Sheet <ArrowRight size={17}/></button>
            <div className="desk-tools">
              <button onClick={() => battle(focus.name)}><Swords size={15}/> Battle Tracker</button>
              {canDelete(focus) && <button title="Delete" aria-label={'Delete ' + focus.name} onClick={e => remove(e,focus.id)}><Trash2 size={15}/></button>}
            </div>
            {isAdmin && <small>Owner · {focus.ownerEmail || focus.userId || 'unclaimed'}</small>}
            <details onToggle={e => { if (e.currentTarget.open && selected?.id !== focus.id) choose(focus); }}>
              <summary>Quick editor & access</summary>
              {selected?.id === focus.id && children}
            </details>
          </div>
        </aside>
      </div>}
  </div>;
}

const actionKinds = ['Attack', 'Heal', 'Defense', 'Control', 'Utility'] as const;

export interface CastReport {
  phase?:string;
  stepId?: string;
  id: string;
  key: string;
  title: string;
  summary: string;
  instructions: string;
  details: string[];
  discord: string;
}

function TargetDialog({ effects, entry, action, choices, inCombat, cancel, confirm }: {
  effects: string[]; entry: Entry; action: CharacterAction; choices: Target[]; inCombat: boolean;
  cancel: () => void; confirm: (count: number) => void;
}) {
  const plan = action.automation!;
  const reaction = inCombat && plan.extraTargetAPType === 'reaction';
  const step = reaction ? plan.extraTargetAP! : 1;
  const min = reaction ? 0 : 1;
  const [input, setInput] = useState(String(min));
  const amount = input === '' ? NaN : Number(input);
  const count = reaction ? 1 + amount / step : amount;
  const { reason } = previewAction(entry, action, choices, inCombat, count);
  const rap = reaction ? reactionBar(choices) : undefined;
  const reactionBase = plan.costs.filter(r => apType(r, choices) === 'reaction').reduce((n,r) => n + r.amount, 0);
  const remaining = rap && Math.min(rap.base, rap.value) - reactionBase;
  const valid = Number.isSafeInteger(count) && count >= 1 && count <= 1000000;
  const costs = castPlan(plan, choices, inCombat, count).costs;
  const base = plan.costs.find(rule => apType(rule, choices) === 'combat');
  const bar = base && resolve(base, choices);
  const ap = costs.find(rule => apType(rule, choices) === 'combat')?.amount ?? 0;
  const available = bar && Math.min(bar.base, bar.value);
  return <dialog className="studio-dialog target-dialog" aria-label={actionTitle(entry, action)}
    ref={el => { if (el && !el.open) el.showModal(); }} onCancel={cancel}>
    <form onSubmit={event => { event.preventDefault(); if (!reason) confirm(count); }}>
      <h2>{actionTitle(entry, action)}</h2>
      <label htmlFor="cast-count">{reaction ? 'Kaç Reaction AP harcıyorsun?' : 'Kaç hedef seçiyorsun?'}</label>
      {reaction && <p>0 AP ile 1 hedef. Her {step} Reaction AP için +1 hedef.</p>}
      <div className="target-counter">
        <button type="button" aria-label={reaction ? 'Reaction AP azalt' : 'Hedef azalt'} disabled={!(amount > min)} onClick={() => setInput(String(Math.max(min, amount - step)))}>−</button>
        <input id="cast-count" autoFocus required type="number" min={min} max={remaining} step={step} value={input}
          onFocus={event => event.target.select()} onChange={event => setInput(event.target.value)}/>
        <button type="button" aria-label={reaction ? 'Reaction AP ekle' : 'Hedef ekle'} disabled={remaining !== undefined && amount + step > remaining}
          onClick={() => setInput(String(Number.isFinite(amount) ? amount + step : min))}>+</button>
      </div>
      <div className="cast-invoice" aria-live="polite">
        {valid && <>
          <strong>{count} hedef</strong>
          {effects.map((text, i) => <strong key={i}>{text}</strong>)}
          {inCombat && <>
            {base && <div>İlk hedef <b>{base.amount} Combat AP</b></div>}
            {reaction && <div>Ek hedefler <b>{amount} Reaction AP</b></div>}
            {!reaction && base && count > 1 && <div>{count - 1} ek hedef × {plan.extraTargetAP} AP <b>{ap - base.amount} AP</b></div>}
          </>}
          {!inCombat && <p>Savaş dışında AP harcanmaz.</p>}
          <div className="invoice-total">Toplam {costs.length ? costs.map(c => c.amount + ' ' + (resolve(c, choices)?.name || c.name)).join(' + ') : '0 AP'}</div>
          {inCombat && available !== undefined && <div>Combat AP <b>{available} → {available >= ap ? available - ap : (ap - available) + ' AP eksik'}</b></div>}
          {rap && remaining !== undefined && <div>Reaction AP <b>{Math.min(rap.base, rap.value)} → {amount <= remaining ? remaining - amount : (amount - remaining) + ' AP eksik'}</b></div>}
          {plan.gains.map((g,i) => <div key={i}>{resolve(g,choices)?.name || g.name}<b>+{g.amount}</b></div>)}
        </>}
        {reason && !(valid && remaining !== undefined && amount > remaining) && !(valid && available !== undefined && available < ap && reason.startsWith('Needs ')) &&
          <p className="studio-error">{reason}</p>}
      </div>
      <div className="desk-tools">
        <button type="button" onClick={cancel}>Vazgeç</button>
        <button className="hero-btn" disabled={!!reason} type="submit">Onayla</button>
      </div>
    </form>
  </dialog>;
}

const RowContext=React.createContext<{expanded:boolean;toggle:()=>void;editTools:React.ReactNode;inspection:ReturnType<typeof inspectPlay>;input:PlayInput;set:(v:PlayInput)=>void;sheet:Sheet}|null>(null);
export function ActionButtons({ refillSpell, reroll, instrument, values, modifier, inCombat, action:base, entry, source, choices, editable, edit, cast, report, resend, busy }: {
  refillSpell?:()=>void; reroll?: React.ReactNode; instrument: ReturnType<typeof instrumentEffects>; values: Record<string, number>; modifier: number;
  inCombat: boolean; action: CharacterAction; entry: Entry; source: Source; choices: Target[]; editable: boolean;
  edit?: (ref: ActionRef & { option?:number }) => void; cast: (ref: ActionRef, count: number,index:number,units:number,ingredients:number[],text?:string,movementAP?:number) => void;
  report?: CastReport | null; resend: () => void; busy: boolean;
}) {
  const row=React.useContext(RowContext);
  const [local,setLocal]=useState<PlayInput>({});
  const step=React.useContext(StepInputs);
  const data=row?.input||step?.value||local;
  const patch=(v:PlayInput)=>row?row.set({...data,...v}):(step?.update??setLocal)({...data,...v});
  const pick=(index:number)=>patch({index});
  const choose=(ingredients:number[])=>patch({ingredients});
  const setText=(text:string)=>patch({text});
  const change=(value:string)=>patch({units:value===''?NaN:Number(value)});
  const customText=data.text||'',ingredients=data.ingredients||[];
  const inspection=row?.inspection??inspectPlay(entry,base,choices,inCombat,data);
  const {action,index,units,reason,plan,changes,movement}=inspection;
  const mapAmount=inspection.amount;
  const setMap=(value:string)=>{
    const n=value===''?undefined:Number(value);
    patch(movement?.separate?{movementAP:n}:{units:n});
  };
  const lastReport=React.useRef(report?.id);
  React.useEffect(()=>{
    if(report?.id!==lastReport.current&&report?.key===actionKey({source,entryId:entry.id,actionId:base.id})&&movement)setMap('');
    lastReport.current=report?.id;
  },[report?.id]);
  base=inspection.base;
  const pool='magazine' in entry?entry.magazine:undefined;
  const amount=Number.isNaN(units)?'':String(units);
  const rayCharges=base.mechanic==='temptingRay'&&'loveHurts' in entry?entry.loveHurts?.charges:undefined;
  React.useEffect(()=>{if(rayCharges!==undefined&&units>rayCharges)change('0')},[rayCharges]);
  const ref = { source, entryId: entry.id, actionId: action.id };
  const sprint=choices.some(t=>t.sprint);
  const adjustedRolls=(action:CharacterAction)=>sprint?{...action,macros:action.macros?.map(m=>/@int_mod\b/i.test(m.formula)&&/d20/i.test(m.formula)?
    {...m,formula:m.formula.replace(/@int_mod\b/ig,'(@int_mod + '+(inCombat&&/^(attack|saldırı)/i.test(m.name)?3:5)+')')}:m)}:action;
  const display=adjustedRolls(action);
  const bounds=row?spendPreview(inspection,choices):undefined;
  const rollModifier=['naturalCheck','focusDie','evolution','staminaCheck'].includes(action.mechanic||'')?0:modifier;
  const summaryEffects=bounds?actionPreview(entry,adjustedRolls(bounds[0]),values,rollModifier,instrument.bonus,adjustedRolls(bounds[1])):undefined;
  const effects = actionPreview(entry, display, values, rollModifier, instrument.bonus);
  if (instrument.resonance && canResonate(entry,action)) {
    effects.unshift('Resonant Casting · ×2');
    summaryEffects?.unshift('Resonant Casting · ×2');
  }
  const brief=summaryEffects??effects;
  const hasAP=inspection.costs.some(c=>['CAP','MAP','RAP'].includes(c.name));
  const [browsing,browse]=useState(false),[query,searchModes]=useState('');
  const [selecting, setSelecting] = useState(false);
  const mixture=base.mixture;
  const adjusted=row?.sheet.bars.map(b=>changes.has('bar:'+b.id)?{...b,currentValue:String(changes.get('bar:'+b.id))}:b);
  const alerts=row&&adjusted?warning(row.sheet.bars,adjusted,row.sheet.core?.blood?thresholdsFor(row.sheet.core.blood):undefined):[];
  const gated=!!(movement||base.options?.length||base.spend||base.mixture||base.detailPrompt||['mending','blightForge','loveAttack','temptingRay'].includes(base.mechanic||''));
  const invoke=()=>{if(!plan)return;if(plan.extraTargetAP){setSelecting(true);return}
   if(base.mechanic==='sessionIncome'&&!window.confirm('Bu oturumun gelirini al? '+base.description)||base.mechanic==='freeBlade'&&!window.confirm(action.name+' · Koşul gerçekleşti mi?'))return;
   cast(ref,1,index,units,ingredients,customText,data.movementAP);
  };
  const useLabel=action.instrumentAction==='bonus-damage'?'Hesapla':source==='spells'&&action.isSpellCast!==false?'Cast':'Use';
  return <div className="action-controls">
  {row&&<div className="pp-brief"><div className="pp-info">
    {plan&&!hasAP&&<span className="pp-cost">0 AP</span>}
    {inspection.costs.map((c,i)=><span key={i} className="pp-cost">{Number.isFinite(c.amount)?c.amount:'?'} {c.name}</span>)}
    {base.options?.length?<span className="pp-effect pp-mode">{base.options[index].label}</span>:null}
    {brief.map((text,i)=><span key={i} className="pp-effect">{text}</span>)}
    {reason&&plan&&!row.expanded&&(!movement||mapAmount!==undefined||inspection.state!=='Input Required')&&<small className="pp-blocked">{reason}</small>}
    </div>
    {editable&&plan&&!row.expanded&&<button className={gated?'pp-select':'hero-btn'} disabled={busy||!gated&&!!reason} onClick={gated?row.toggle:invoke}>{gated?'Select':useLabel}</button>}
    <details className="pp-more" onClick={e=>{if((e.target as HTMLElement).closest('button'))e.currentTarget.open=false}}><summary aria-label={'Manage '+action.name}>•••</summary><div>{editable&&edit&&<button onClick={()=>edit({...ref,option:index})}>Edit</button>}{row.editTools}</div></details>
  </div>}
  <div className="pp-full" hidden={!!row&&!row.expanded}>
  {row&&<><div className="pp-line"><small>{inspection.flags.join(' · ')}</small>{action.macros?.filter(m=>!action.damageError&&!(m.damage?.stat==='movement_ap'&&mapAmount===undefined)).map(m=><code key={m.id}>{m.name} · {m.formula}</code>)}</div>
  {action.battleEvent?.map((g,i)=><small key={i}>{g.label} · {g.limit||'∞'} · {g.effects.map(e=>e.status?.name||e.type||e.kind).join(', ')}</small>)}
  {alerts.map(x=><strong className="pp-blocked" key={x}>{x}</strong>)}</>}
    {choices.filter(b=>thresholds[b.id]&&([...(action.automation?.costs||[]),...(action.automation?.gains||[])].some(r=>r.targetId===b.id)||base.mechanic==='gas'&&b.id==='bar_oxygen'||base.mechanic==='blood'&&b.id==='bar_blood')).map(b=><ResourceTrack key={b.id} bar={b}/>)}
    {'loveHurts' in entry&&entry.loveHurts&&['loveAttack','loveMode','temptingRay','lustCharge','curseSave'].includes(base.mechanic||'')&&
      <div className="action-summary"><span className="gain">Şehvet {entry.loveHurts.charges} / 10</span>
        <span>{entry.loveHurts.whip?'BDSM · Kamçı':'Kılıç'}</span>
        {entry.loveHurts.bound&&entry.equipped&&(choices.some(t=>t.id===entry.id&&t.curseImmune)?<span className="gain">Curse bağışıklığı · Serbest</span>:<span className="spend">Lanetli · Bırakılamaz</span>)}</div>}
    {['sandevistan','pressure','coilShot'].includes(base.mechanic||'')&&<small>Pressure · {values.bar_pressure_current} / 20 · Fazla {Math.max(0,values.bar_pressure_current-14)}{sprint?' · Sandevistan açık':''}</small>}
    {action.detailPrompt&&<label className="cast-choice">{action.detailPrompt}
      <input maxLength={100} value={customText} onChange={e=>setText(e.target.value)} />
    </label>}
    {(base.mechanic==='ringSpend'||base.mechanic==='carryBurden')&&<div className="action-summary">
      <span>Reaction {values.bar_rap_current??0}</span><span>Yüzük {values.bar_ferferi_current??0}/3</span>
      {plan?.costs.some(r=>r.targetId==='bar_ferferi')&&values.bar_ferferi_current===1&&<span className="spend">Son hak · +{50*values.level} zırh · Long Rest’e kadar Reaction kapanır</span>}
    </div>}
    {base.mechanic==='mending'&&<label className="cast-choice">Nesne adı
      <input maxLength={100} value={customText} onChange={e=>setText(e.target.value)}/>
      {!!base.triedObjects?.length&&<small>Bugün denendi · {base.triedObjects.join(', ')}</small>}</label>}
    {base.mechanic==='blightForge'&&<label className="cast-choice">Blight Forged · Eşya ve hedef statüsünün açıklaması
      <textarea rows={3} maxLength={1000} className="desk-search w-full p-3" value={customText} placeholder="Ürettiğin mühimmat veya hançerin etkisini yaz…" onChange={e=>setText(e.target.value)}/></label>}
    {base.mechanic==='rearRepair'&&<small>Sırt koruması · {entry.actions?.find(a=>a.id===base.rechargeActionId)?.usageRemaining}/2</small>}
    {base.note&&<span>{action.chained?'Kombo hazır · ':''}{base.noteTurns?.length?base.noteTurns.join(' / ')+' tur kaldı':'Önce Tritone kullan'}</span>}
    {pool&&base.magazine&&<small>Lumen · {Object.values(pool.loaded).reduce((n,x)=>n+x,0)} / {pool.capacity}
      {base.options?.filter(o=>o.doseId&&pool.loaded[o.doseId]).map(o=>' · '+o.label+' ×'+pool.loaded[o.doseId!])}</small>}
    {mixture&&<fieldset className="my-2 space-y-1"><legend>Karışım · {ingredients.length}/{mixture.count}</legend>
      {mixture.effects.map((label,i)=><label className="flex gap-2 items-start" key={i}>
        <input type="checkbox" checked={ingredients.includes(i)} disabled={!ingredients.includes(i)&&ingredients.length>=mixture.count}
          onChange={e=>choose(e.target.checked?[...ingredients,i]:ingredients.filter(n=>n!==i))}/>{label}</label>)}
    </fieldset>}
    {(base.options?.length||0)>6?<div className="cast-choice"><button onClick={()=>{browse(true);searchModes('')}}>{base.options?.[index]?.label} ▾</button><small>{base.options?.[index]?.description}</small>
    {browsing&&<SpellOptions name="Choose a mode" close={()=>browse(false)}><div className="iv-stack">
      <input type="search" placeholder="Search options" value={query} onChange={e=>searchModes(e.target.value)}/>
      {base.options?.map((o,i)=>{
        if(!fold(o.label+' '+(o.description||'')).includes(fold(query)))return null;
        const mode=prepareAction(base,choices,i,undefined,undefined,entry);
        const preview=actionPreview(entry,mode,values,modifier,instrument.bonus);
        const cost=mode.automation?castPlan(mode.automation,choices,inCombat).costs.map(r=>r.amount+' '+(resolve(r,choices)?.name||r.name)):[];
        const issue=previewAction(entry,mode,choices,inCombat).reason;
        return <button key={i} aria-pressed={index===i} onClick={()=>{pick(i);browse(false)}}>{o.label} · {[...cost,...preview,issue||o.description].filter(Boolean).join(' · ')}</button>
      })}
    </div></SpellOptions>}</div>:!!base.options?.length&&<label className="cast-choice">Seçenek
      <select value={index} onChange={e=>pick(Number(e.target.value))}>{base.options.map((o,i)=>{
        const item=(base.mechanic==='craftAmmo'?o.gains:o.costs)?.find(r=>r.kind==='item');
        const preview=base.mechanic==='stab'?actionPreview(entry,prepareAction(base,choices,i,undefined,undefined,entry),values,modifier,false).join(' · '):'';
        return <option key={i} value={i}>{o.label}{preview&&' · '+preview}{pool&&o.doseId?' · '+(pool.loaded[o.doseId]??0)+' doz':''}{item?' · Stok '+(resolve(item,choices)?.base??'—'):''}</option>;
      })}</select>
      <small>{base.options[index]?.description}</small></label>}
    {base.mechanic==='temptingRay'&&'loveHurts' in entry&&entry.loveHurts&&<label className="cast-choice">Harcanacak şehvet yükü
      <select value={amount} onChange={e=>change(e.target.value)}>{Array.from({length:entry.loveHurts.charges+1},(_,n)=><option key={n} value={n}>{n} · +{30*n} Psychic · Kalan {entry.loveHurts!.charges-n}</option>)}</select></label>}
    {base.mechanic==='loveAttack'&&<label className="cast-choice">Daria’ya uzaklık · DM’in düşeceği hasar
      <input type="number" min={0} value={amount} onChange={e=>change(e.target.value)}/></label>}
    {movement&&plan&&<label className="cast-choice">Harcanacak Movement AP ({movement.min}–{movement.max})
      <input aria-label="Harcanacak Movement AP" type="number" min={movement.min} max={movement.max} step={1} required
       value={mapAmount??''} placeholder={movement.min+'–'+movement.max} onChange={e=>setMap(e.target.value)}/></label>}
    {base.spend&&!movement?.reuse&&!(base.spend.bar==='bar_mutagen'&&index>0)&&<label className="cast-choice">{base.spend.label}<input type="number" min={base.spend.min} max={base.magazine==='load'?pool?.capacity:undefined} value={amount} onChange={e=>change(e.target.value)}/></label>}
    <div className="action-summary">
      {plan ? <>
        {plan.conditions.map((r,i) => <span key={'c'+i}>{resolve(r,choices)?.name || r.name} {r.operator} {r.amount}</span>)}
        {[...plan.costs,...plan.gains].map((r,i) => <span key={'r'+i} className={i < plan.costs.length ? 'spend' : 'gain'}>{i < plan.costs.length ? '−' : resolve(r,choices)?.decay?'Decay · −':'+'}{Number.isFinite(r.amount)?r.amount:'?'} {resolve(r,choices)?.name || r.name}</span>)}
        {!inCombat && action.automation?.costs.some(c => apType(c, choices)) && <span>0 AP</span>}
        {plan.extraTargetAP && <span>{inCombat ? 'Ek hedef başına ' + plan.extraTargetAP + (plan.extraTargetAPType === 'reaction' ? ' Reaction AP' : ' AP') : 'Çoklu hedef'}</span>}
        {action.forcedCritical&&<span className="gain">Corpse Vessel · Kritik isabet</span>}
        {action.speech&&<span className="gain">{action.speech==='discount'?'Speech · 2 AP indirim':'Speech · Verilen hasar kadar iyileş'}</span>}
        {!!action.storedBonus&&<span className="gain">Arcane Catcher +{action.storedBonus}</span>}
        {base.magazine==='load'&&!reason&&<span className="gain">+{units} doz</span>}
        {base.magazine==='fire'&&<span className="spend">−1 doz</span>}
        {[...plan.costs,...plan.gains].map((r,i)=>{
          const t=resolve(r,choices);
          const v=t&&changes.get(t.kind+':'+t.id);
          return t&&v!==undefined?<span key={'cap'+i}>{t.name} {t.base} → {v}</span>:null;
        })}
        {plan.statuses.map((s,i) => <span key={i} className="gain">{s.name} · {s.duration} {s.unit}{s.duration > 1 && ['minute','round','battle'].includes(s.unit) ? 's' : ''}</span>)}
      </> : action.cost && <span>{action.cost}</span>}
      {(movement&&mapAmount===undefined?brief:effects).map((text,i) => <span className="gain" key={'effect'+i}>{text}</span>)}
      {'totalUsage' in entry&&entry.totalUsage&&<span>{entry.usageRemaining || '0'} / {entry.totalUsage} uses</span>}
      {(action.maxUsage || action.usageRemaining) && <span>{action.usageRemaining || '0'}{action.maxUsage && ' / ' + action.maxUsage} uses</span>}
      {plan && action.requiresSpellSchool && action.followUpReady && !reason &&
        <span className="gain">{action.requiresSpellSchool} büyüsü kullanıldı · 1 saldırı hazır</span>}
      {action.instrumentAction === 'resonance' && action.resonanceReady && <span className="gain">Hazır · ×2</span>}
      {action.automation && reason && <small><LockKeyhole size={13}/> {reason}</small>}
    </div>
    {editable && <div className="desk-tools">
      {!row&&edit&&<button title="Edit action" aria-label={'Edit action ' + action.name} onClick={() => edit({...ref, option:index})}><Pencil size={14}/>Edit</button>}
      {plan&&<button className="hero-btn" disabled={!!reason||busy} onClick={invoke}><Sparkles size={14}/>{useLabel}</button>}
    </div>}
    {editable&&base.mechanic==='infection'&&refillSpell&&'totalUsage' in entry&&entry.totalUsage&&<button type="button" disabled={busy||Number(entry.usageRemaining)>=Number(entry.totalUsage)} onClick={refillSpell}>Üretim hakkı +1</button>}
    </div>
    {selecting && editable && plan?.extraTargetAP && <TargetDialog effects={effects} entry={entry} action={action} choices={choices} inCombat={inCombat}
      cancel={() => setSelecting(false)} confirm={count => { setSelecting(false); cast(ref, count,index,units,ingredients,customText,data.movementAP); }}/>}
    {(!row||row.expanded)&&report?.key === actionKey(ref) && <div className="cast-result" role="status">
      <strong>{report.summary}</strong>
      {report.instructions && <p>{report.instructions}</p>}
      {report.details.length > 0 && <details><summary>Hesap ve kaynaklar</summary>
        <ul>{report.details.map((line,index) => <li key={index}>{line}</li>)}</ul></details>}
      {reroll}
      <small>{report.discord}</small>
      {!report.discord && <button onClick={resend}>Send to Discord</button>}
      {report.discord.startsWith('Discord:') && <button onClick={resend}>Retry Discord</button>}
    </div>}
  </div>;
}

export function PlayDesk({status,report,receipt,reroll,layouts,layout,hover,resources,inventoryFolders,testing,pins,pin,combos, changeCombos, resistanceList, sheet, choices, renderAction, openImport, openTab, roll, visible, latest }: {
  status:StatusControl;
  report?:CastReport|null;receipt?:PlayReceipt;reroll?:React.ReactNode;
  layouts?:CharacterData['playLayouts'];layout?:(v:NonNullable<CharacterData['playLayouts']>)=>void;
  hover:(v:Map<string,number>)=>void;
  resources?:React.ReactNode; inventoryFolders:CharacterEntryFolder[];
  testing:boolean; pins:string[]; pin?:(keys:string[])=>void;
  combos: ActionCombo[]; changeCombos?: SetCombos;
  resistanceList: React.ReactNode;
  latest: string;
  sheet: Sheet; choices: Target[]; renderAction: (entry: Entry, action: CharacterAction, source: Source, stepId?:string) => React.ReactNode;
  openImport?: () => void; openTab: (source: Source | 'attributes',entry?:Entry) => void;
  roll: (entry: Entry, action: CharacterAction, source: Source, macroIndex: number) => void;
  visible: (entry: Entry, source: Source) => boolean;
}) {
 const [search,setSearch]=useState(''),[filter,setFilter]=useState('All'),[kind,setKind]=useState('All'),[state,setState]=useState('All'),[sub,setSub]=useState(''),[only,stars]=useState(false);
 const [comboSearch,setComboSearch]=useState(''),[comboDialog,showComboDialog]=useState<ComboDialog>();
 const [expanded,expand]=useState<string[]>([]),[inputs,input]=useState<Record<string,PlayInput>>({});
 const [focus,jump]=useState(''),[comboOpen,showCombo]=useState(''),[arrange,sort]=useState(false);
 const isCombo=filter==='Combo';
 const entries:ActionRow[]=sources.flatMap(source=>(sheet[source]||[]).filter(e=>visible(e,source)).flatMap(entry=>
  (entry.actions||[]).filter(a=>!['inspiration','mist','sibbir','rearArmor'].includes(a.mechanic||'')).map(action=>({source,entry,action,displaySource:source==='inventory'&&'folderId' in entry&&entry.folderId&&pathOf(inventoryFolders,entry.folderId)[0]?.name!=='Equipment'?'generalItems':source}))));
 const manualRolls=({entry,action,source}:ActionRow)=>!testing&&!('locked' in entry&&entry.locked)&&!action.automation&&(action.macros||[]).map((m,i)=><button key={m.id} onClick={()=>roll(entry,action,source,i)}><Dices size={15}/>{m.name||m.formula}</button>);
 const key=sheet.inCombat?'combat':'peace';
 const bar=layouts?.[key]??pins;
 const save=(next:string[])=>layout?.({...layouts,[key]:next});
 const pinIt=(id:string)=>{
  const star=pins.includes(id);
  pin?.(star?pins.filter(x=>x!==id):[...pins,id]);
  const other=sheet.inCombat?'peace':'combat';
  const next=star?bar.filter(x=>x!==id):[...bar.filter(x=>x!==id),id];
  layout?.({...layouts,[key]:next,[other]:layouts?.[other]??pins});
 };
 const order=(from:string,to:string)=>{
  if(!bar.includes(from)||!bar.includes(to))return;
  const next=bar.filter(x=>x!==from);next.splice(bar.indexOf(to),0,from);save(next);
 };
 const quick=new Map([...entries.map(r=>[rowKey(r),stepTitle(r)] as const),...combos.map(c=>['combo:'+c.id,c.name] as const)]);
 const slots=bar.filter(id=>quick.has(id)&&(!id.startsWith('combo:')?pins.includes(id):true));
 const [keys,shortcut]=useState(false);
 const [mobile,showMobile]=useState(false);
 const [filtersOpen,filterMobile]=useState(false);
 const clear=()=>{setSearch('');setKind('All');setSub('');setState('All');setFilter('All');stars(false)};
 const openQuick=(id:string)=>{
   clear();setComboSearch('');
   if(id.startsWith('combo:')){setFilter('Combo');showCombo(id.slice(6));return}
   expand(a=>[...new Set([...a,id])]);jump(id);
 };
 React.useEffect(()=>{if(focus){const box=Array.from(document.querySelectorAll<HTMLElement>('.play-mode[data-key]')).find(x=>x.dataset.key===focus);box?.scrollIntoView({block:'center'});box?.querySelector<HTMLButtonElement>('.pp-title')?.focus({preventScroll:true});jump('')}},[focus]);
 React.useEffect(()=>{
  if(!keys)return;
  const listen=(e:KeyboardEvent)=>{
   if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||e.repeat||e.defaultPrevented||!/^\d$/.test(e.key)||document.querySelector('dialog[open],.iv-overlay,[role=dialog]')||(e.target as HTMLElement)?.closest('input,select,textarea,[contenteditable]'))return;
   const slot=slots[Number(e.key)-1];if(slot){e.preventDefault();openQuick(slot)}
  };window.addEventListener('keydown',listen);return ()=>window.removeEventListener('keydown',listen);
 });
 const filters=['All',...Object.values(sourceLabels),'Combo'];
 const reaction=(r:ActionRow)=>r.action.automation?.costs.some(c=>c.targetId==='bar_rap')||r.action.options?.some(o=>o.costs?.some(c=>c.targetId==='bar_rap'))||r.action.automation?.extraTargetAPType==='reaction';
 const dimensions=(r:ActionRow):string[]=>{
  const {entry:e,source}=r;
  if(source==='spells'&&'level' in e)return [e.magicSchool||'',e.level||'',e.passive?'Passive':'',e.spellType||''].filter(Boolean);
  if(source==='features'&&'group' in e)return e.group.split('/').map(x=>x.trim()).filter(Boolean);
  if(source==='statuses'&&'duration' in e)return [assignedCategory(status.folders,e,systemFor(sheet)?.statusRules).name];
  return 'folderId' in e&&e.folderId?[...pathOf(inventoryFolders,e.folderId).map(f=>f.name),...('equipped' in e&&e.equipped?['Equipped']:[])]:[];
 };
 const checks=new Map(entries.map(r=>[rowKey(r),inspectPlay(r.entry,r.action,choices,!!sheet.inCombat,inputs[rowKey(r)])]));
 const category=(r:ActionRow)=>sourceLabels[r.displaySource??r.source];
 const base=entries.filter(r=>{
  const {entry:e,action:a}=r;
  const terms=fold([e.name,e.description,a.name,a.description,a.cost,...dimensions(r),...('itemTags' in e?e.itemTags||[]:[]),...('tags' in e?e.tags||[]:[]),...('grantedTraits' in e?e.grantedTraits||[]:[]),...a.options?.map(o=>o.label)||[],...a.macros?.map(m=>m.name)||[],...a.battleEvent?.flatMap(g=>g.effects.map(v=>v.type||v.status?.name))||[],...checks.get(rowKey(r))!.costs.map(v=>v.name)].join(' '));
  return (!only||pins.includes(rowKey(r)))&&fold(search).split(/\s+/).every(t=>terms.includes(t));
 });
 const from=base.filter(r=>filter==='All'||category(r)===filter);
 const paths=[...new Set(from.flatMap(dimensions))];
 const within=from.filter(r=>!sub||dimensions(r).includes(sub));
 // Keep the row being edited mounted if its input changes its own availability.
 const [editingInput,setEditingInput]=useState('');
 React.useEffect(()=>setEditingInput(''),[state,filter,sub,kind,search,only,report?.id]);
 const ready=(r:ActionRow,s:string)=>s==='All'||checks.get(rowKey(r))!.state===s||
   (state===s&&editingInput===rowKey(r)&&expanded.includes(editingInput));
 const typed=(r:ActionRow,k:string)=>k==='Reaction'?reaction(r):matchesActionKind(r.entry,r.action,k);
 const shown=within.filter(r=>typed(r,kind)&&ready(r,state)).sort((a,b)=>Number(b.entry.id===latest)-Number(a.entry.id===latest)||Number(pins.includes(rowKey(b)))-Number(pins.includes(rowKey(a))));
 const cards=new Map<string,ActionRow[]>();
 for(const r of shown){const id=r.source+'/'+r.entry.id,group=cards.get(id)||[];group.push(r);cards.set(id,group)}
 const passive=(sheet.features||[]).filter(f=>visible(f,'features')&&!f.actions?.length&&f.active!==false&&(!only||f.favorite)&&(filter==='Talent'||filter==='All'&&(only||search.trim()))&&kind==='All'&&state==='All'&&(!sub||f.group.includes(sub))&&fold(f.name+' '+f.description+' '+f.group).includes(fold(search)));
 const toggle=(id:string)=>{setEditingInput("");expand(a=>a.includes(id)?a.filter(x=>x!==id):[...a,id])};
 const side=<><PlayConditions sheet={sheet} control={status} visible={s=>visible(s,'statuses')} open={()=>openTab('statuses')}/><PassiveList sheet={sheet} visible={visible}/>{resistanceList}</>;
 return <div className="play-desk pp-board">
 <aside data-show={mobile}>
 <header><h3><HeartPulse/> Resources</h3><button aria-label="Edit resources" onClick={()=>openTab('attributes')}><Pencil size={15}/></button></header>
 <button className="pp-mini" aria-expanded={mobile} onClick={()=>showMobile(!mobile)}>
 {['bar_hp','bar_armor','ac','bar_cap','bar_map','bar_rap'].map((k,i)=><span key={k}><small>{['HP','Armor','AC','CAP','MAP','RAP'][i]}</small><b>{k==='ac'?sheet.values.ac:sheet.bars.find(b=>b.id===k)?.currentValue??'—'}</b></span>)}<b>{mobile?'▴':'▾'}</b>
 </button>
 {resources??sheet.bars.map(b=><div key={b.id} className="desk-meter">{b.name} · {b.currentValue}</div>)}
 <div className="pp-aside">{side}</div>
 <details className="pp-mobile-side"><summary>Statuses · Passives · Resistances</summary>{side}</details>
 </aside>
 <section>
 <div className="pp-between"><h3><WandSparkles/> Actions <small>{isCombo?combos.length:shown.length}</small></h3>
 {isCombo?changeCombos&&<button onClick={()=>{setComboSearch('');showComboDialog({kind:'create'})}}>+ Yeni combo</button>:<div className="pp-line">
 {layout&&<button aria-pressed={arrange} onClick={()=>sort(!arrange)}>Quick Actions</button>}{openImport&&<details className="pp-more"><summary>Manage</summary><div><button onClick={openImport}>Import JSON</button></div></details>}</div>}</div>
 {arrange&&layout&&<div className="pp-line pp-config"><small>{sheet.inCombat?'Combat':'Outside combat'}</small><button onClick={()=>shortcut(!keys)} aria-pressed={keys}>1–9 {keys?'On':'Off'}</button>
 <button onClick={()=>save(pins)}>Use favorites</button><button onClick={()=>save([])}>Hide all</button>
 <select aria-label="Pin quick action" value="" onChange={e=>save([...bar,e.target.value])}><option value="" disabled>+ Quick action</option>{[...pins,...combos.map(c=>'combo:'+c.id)].filter(id=>quick.has(id)&&!bar.includes(id)).map(id=><option key={id} value={id}>{quick.get(id)}</option>)}</select></div>}
 {!!slots.length&&<div className="pp-quick">{slots.map((id,i)=>{
 const check=checks.get(id);
 return <div key={id} draggable={!!layout} onDragStart={e=>e.dataTransfer.setData('text/plain',id)} onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();order(e.dataTransfer.getData('text/plain'),id)}}>
 <button onClick={()=>openQuick(id)}><b>{keys&&i<9?i+1+' · ':''}{id.startsWith('combo:')?'☷ ':'★ '}{quick.get(id)}</b>
 <small>{check?.reason||check?.costs.map(x=>x.amount+' '+x.name).join(' + ')||check?.state||'Combo'} {check?.action.usageRemaining&&' · ×'+check.action.usageRemaining}</small></button>
 {arrange&&<div className="pp-line"><button disabled={!i} onClick={()=>order(id,slots[i-1])}>←</button><button disabled={i===slots.length-1} onClick={()=>order(id,slots[i+1])}>→</button><button onClick={()=>save(bar.filter(v=>v!==id))}>×</button></div>}</div>
 })}</div>}
 <LastAction report={report} receipt={receipt} reroll={reroll}/>
 <div className="pp-find" data-show={filtersOpen}><div className="pp-findrow"><label className="desk-search"><Search size={15}/><input type="search" placeholder={isCombo?'Combo ara…':'Ad, etiket, hasar türü veya kaynak…'} aria-label={isCombo?'Combo ara':'Search actions'} value={isCombo?comboSearch:search} onChange={e=>isCombo?setComboSearch(e.target.value):setSearch(e.target.value)}/></label>
 <button className="pp-mobile-filter" aria-expanded={filtersOpen} onClick={()=>filterMobile(!filtersOpen)}>{filter!=='All'?filter:state!=='All'?state:'Filters'} {filtersOpen?'▴':'▾'}</button></div>
 <div className="pp-line pp-tabs">{filters.map(f=><button key={f} aria-label={f} aria-pressed={filter===f} onClick={()=>{setSub('');setFilter(f)}}>{f} <small>{f==='Combo'?combos.length:base.filter(x=>f==='All'||category(x)===f).length}</small></button>)}</div>
 {!isCombo&&<div className="pp-line pp-sorts">
 <select aria-label="Availability" value={state} onChange={e=>setState(e.target.value)}>{['All','Ready','Input Required','Unavailable','Locked','Manual'].map(s=><option key={s} value={s}>{s==='All'?'Availability':s} ({within.filter(r=>typed(r,kind)&&ready(r,s)).length})</option>)}</select>
 <select aria-label="Action type" value={kind} onChange={e=>setKind(e.target.value)}>{['All',...actionKinds,'Reaction'].map(k=><option key={k} value={k}>{k==='All'?'Action type':k} ({within.filter(r=>ready(r,state)&&typed(r,k)).length})</option>)}</select>
 {filter!=='All'&&!!paths.length&&<select aria-label="Category" value={sub} onChange={e=>setSub(e.target.value)}><option value="">Category</option>{paths.map(v=><option key={v} value={v}>{v} ({from.filter(r=>dimensions(r).includes(v)).length})</option>)}</select>}
 <button aria-pressed={only} onClick={()=>stars(!only)}>★ Favorites</button>
 </div>}</div>
 <ComboWorkspace active={isCombo} sheet={sheet} last={report} focus={comboOpen} done={()=>showCombo('')} pins={slots} pin={layout?id=>save(bar.includes(id)?bar.filter(x=>x!==id):[...bar,id]):undefined} combos={combos} rows={entries} query={comboSearch} change={changeCombos}
 dialog={comboDialog} show={showComboDialog} render={(row,stepId)=><>{manualRolls(row)}{renderAction(row.entry,row.action,row.source,stepId)}</>}/>
 {!isCombo&&<>
 {Array.from(cards,([group,rows])=><article className="play-action" key={group}>
 <div className="pp-group"><b>{rows[0].entry.name}</b><small>{category(rows[0])} · {rows.length}</small></div>
 {rows.map(r=>{
 const {entry,source,action}=r,id=rowKey(r),open=expanded.includes(id),check=checks.get(id)!;
 return <div className="play-mode" role="group" aria-label={actionTitle(entry,action)} key={id} data-key={id} data-open={open}
 onMouseEnter={()=>hover(check.changes)} onMouseLeave={()=>hover(new Map())}>
 <div className="pp-head">
 {pin&&<button className="pp-star" aria-label={'Favorite · '+actionTitle(entry,action)} aria-pressed={pins.includes(id)} onClick={()=>pinIt(id)}><Star size={16} fill={pins.includes(id)?'currentColor':'none'}/></button>}
 <button className="pp-title" aria-expanded={open} onClick={()=>toggle(id)}>
 <strong>{action.name?.trim()&&fold(action.name)!==fold(entry.name)?action.name:source==='spells'&&action.isSpellCast!==false?'Cast':'Use'} {open?'▴':'▾'}</strong>
 <small>{category(r)} · {actionKind(entry,action)} · {check.state}{check.action.usageRemaining?' · ×'+check.action.usageRemaining:''}</small></button>
 </div>
 {open&&<div className="pp-copy"><p>{action.description||entry.description}</p>{action.description&&entry.description&&!action.description.includes(entry.description)&&<details><summary>{entry.name}</summary><p>{entry.description}</p></details>}</div>}
 {manualRolls(r)}
 <RowContext.Provider value={{expanded:open,inspection:check,toggle:()=>toggle(id),input:inputs[id]||{},set:v=>{setEditingInput(id);input(old=>({...old,[id]:v}))},sheet,editTools:<>
 {changeCombos&&<button onClick={()=>{setComboSearch('');showComboDialog({kind:'quick',key:id})}}>Add to Combo</button>}
 <button onClick={()=>void navigator.clipboard.writeText(action.id)}>Copy ID</button>
 <button onClick={()=>openTab(source,entry)}>Open {category(r)}</button></>}}>
 {renderAction(entry,action,source)}</RowContext.Provider>
 </div>
 })}
 </article>)}
 {passive.map(f=><article key={f.id} className="play-action"><div className="pp-group"><b>{f.name}</b><small>{f.group} · Passive</small></div><p className="pp-passive-copy">{f.description}</p></article>)}
 {!shown.length&&!passive.length&&<div className="desk-empty"><button onClick={clear}>No matching actions · Reset filters</button></div>}</>}
 </section></div>
}