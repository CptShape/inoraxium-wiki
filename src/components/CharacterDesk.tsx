import {Modal as SpellOptions} from './InventoryDesk';
import {actionKind, matchesActionKind} from '../lib/actionKind';
import {pathOf} from '../lib/inventoryFolders';
import {ResourceTrack} from './CombatTags';
import {thresholds} from '../lib/combatRules';
import {weaponChoices} from '../lib/actionBlueprint';
import { ComboWorkspace, type ComboDialog, type SetCombos } from './ComboWorkspace';
import { actionKey, actionTitle, fold, sourceLabels, sources, stepTitle, type ActionCombo, type ActionRef, type ActionRow } from '../lib/actionCombos';
import React, { useState } from 'react';
import {
  ArrowRight, BookOpen, ChevronRight, CircleCheck, Dices, FlaskConical, HeartPulse, LayoutGrid,
  List, ListPlus, ListOrdered, LockKeyhole, Pencil, Plus, RefreshCw, Search, Sparkles, Star, Swords, Trash2, Users, WandSparkles, X,
} from 'lucide-react';
import { CHARACTER_CATEGORIES, type CharacterEntryFolder, type CharacterAction, type CharacterCategory, type CharacterData } from '../types/character';
import { ALL_FOLDERS, dragCharacter, folderLabel, RosterFolders, type FolderScope } from './RosterFolders';
import { type RosterChange, type RosterLayout } from '../lib/characterRoster';
import { actionPreview } from '../lib/actionPreview';
import { itemPlan, prepareAction, canResonate, type instrumentEffects, apType, reactionBar, castPlan, isAutomation, previewAction, resolve, type Entry, type Sheet, type Source, type Target } from '../lib/actionBlueprint';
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

export function Roster({ characters, favorites, selected, choose, open, portrait, canDelete, isAdmin, owned, favorite, remove, battle, create, sync, filter, setFilter, folder, chooseFolder, roster, accountFolders, importCharacter, rules, children }: {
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
  const shown = characters.filter(c => {
    const tags = fold([c.race,c.className,...(c.tags || [])].join(' '));
    return fold(c.name || '').includes(query) && (!filter.favorites || favorites.includes(c.id))
      && (!filter.mine || owned(c)) && criteria.every(t => tags.includes(t))
      && (category === 'all' || (category === 'unclassified' ? !c.category : c.category === category))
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
      {characters.some(c => !c.category) && <button aria-pressed={category === 'unclassified'} onClick={() => setCategory('unclassified')}>Unclassified</button>}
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
      <span aria-live="polite">{shown.length} of {characters.length} characters</span>
      {filter.tags.map(t => <button key={t} onClick={() => change({ tags: filter.tags.filter(other => other !== t) })}>{t}<X size={13}/></button>)}
      {(query || criteria.length || filter.mine || filter.favorites) ? <button onClick={clear}>Clear filters</button> : null}
      <select aria-label="Sort roster" value={filter.order} onChange={e => change({ order: e.target.value })}>
        <option value="default">Default order</option><option value="name">Name A–Z</option><option value="recent">Newest first</option>
      </select>
      <button aria-label="Portrait grid" aria-pressed={!filter.compact} onClick={() => change({ compact: false })}><LayoutGrid size={15}/></button>
      <button aria-label="Compact list" aria-pressed={filter.compact} onClick={() => change({ compact: true })}><List size={16}/></button>
    </div>
    {!focus ? <div className="desk-empty"><Search/><h3>{characters.length ? 'No matching characters' : 'Your roster is empty'}</h3>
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
            {(focus.category || focus.level) && <p className="roster-classification">{[
              focus.category && CHARACTER_CATEGORIES[focus.category], focus.level && 'Level ' + focus.level,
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

export function ActionButtons({ refillSpell, reroll, instrument, values, modifier, inCombat, action:base, entry, source, choices, editable, edit, cast, report, resend, busy }: {
  refillSpell?:()=>void; reroll?: React.ReactNode; instrument: ReturnType<typeof instrumentEffects>; values: Record<string, number>; modifier: number;
  inCombat: boolean; action: CharacterAction; entry: Entry; source: Source; choices: Target[]; editable: boolean;
  edit: (ref: ActionRef & { option?:number }) => void; cast: (ref: ActionRef, count: number,index:number,units:number,ingredients:number[],text?:string) => void;
  report?: CastReport | null; resend: () => void; busy: boolean;
}) {
  base=weaponChoices(base,choices);
  const pool='magazine' in entry?entry.magazine:undefined;
  const [selected,pick]=useState<number>();
  const [ingredients,choose]=useState<number[]>([]);
  const index=selected!==undefined && base.options?.[selected] ? selected : (base.mechanic==='sim'?Math.max(0,base.options?.findIndex(o=>choices.some(t=>t.potion&&t.id===o.liquidId&&t.base>0))??0):base.magazine==='fire'?Math.max(0,base.options?.findIndex(o=>o.doseId&&pool?.loaded[o.doseId])??0):0);
  const [amount,change]=useState(String(base.spend?.min??0));
  React.useEffect(()=>change(String(base.spend?.min??0)),[base.spend?.min]);
  const [customText,setText]=useState('');
  const rayCharges=base.mechanic==='temptingRay'&&'loveHurts' in entry?entry.loveHurts?.charges:undefined;
  React.useEffect(()=>{if(rayCharges!==undefined)change('0')},[rayCharges]);
  const units=amount===''?NaN:Number(amount);
  const action=prepareAction(base,choices,index,units);
  const ref = { source, entryId: entry.id, actionId: action.id };
  const sprint=choices.some(t=>t.sprint);
  const display=sprint?{...action,macros:action.macros?.map(m=>/@int_mod\b/i.test(m.formula)&&/d20/i.test(m.formula)?
    {...m,formula:m.formula.replace(/@int_mod\b/ig,'(@int_mod + '+(inCombat&&/^(attack|saldırı)/i.test(m.name)?3:5)+')')}:m)}:action;
  const effects = actionPreview(entry, display, values, ['naturalCheck','focusDie','evolution','staminaCheck'].includes(action.mechanic||'')?0:modifier, instrument.bonus);
  if (instrument.resonance && canResonate(entry,action)) effects.unshift('Resonant Casting · ×2');
  const [browsing,browse]=useState(false),[query,searchModes]=useState('');
  const [selecting, setSelecting] = useState(false);
  const plan = isAutomation(action.automation) ? castPlan(itemPlan(entry,action,choices)!, choices, inCombat) : undefined;
  const { reason:blocked,changes } = previewAction(entry, action, choices, inCombat);
  const mixture=base.mixture;
  const reason=blocked||(action.detailPrompt&&!customText.trim()?action.detailPrompt:'')||(base.mechanic==='mending'&&(!customText.trim()?'Nesneyi belirt.':base.triedObjects?.some(s=>fold(s)===fold(customText.trim()))?'Bu nesne bugün denendi.':''))||(base.mechanic==='loveAttack'&&(!Number.isSafeInteger(units)||units<0)?'Mesafe indirimini kontrol et.':'')||(base.mechanic==='blightForge'&&!customText.trim()?'Üretilecek eşyanın etkisini yaz.':'')||(mixture&&ingredients.length!==mixture.count?mixture.count+' farklı etki seç.':'');
  return <div className="action-controls">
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
    {source==='spells'&&(base.options?.length||0)>6?<div className="cast-choice"><button onClick={()=>{browse(true);searchModes('')}}>{base.options?.[index]?.label} ▾</button><small>{base.options?.[index]?.description}</small>
    {browsing&&<SpellOptions name="Choose a mode" close={()=>browse(false)}><div className="iv-stack">
      <input type="search" placeholder="Search options" value={query} onChange={e=>searchModes(e.target.value)}/>
      {base.options?.map((o,i)=>{
        if(!fold(o.label+' '+(o.description||'')).includes(fold(query)))return null;
        const mode=prepareAction(base,choices,i);
        const preview=actionPreview(entry,mode,values,modifier,instrument.bonus);
        const cost=mode.automation?castPlan(mode.automation,choices,inCombat).costs.map(r=>r.amount+' '+(resolve(r,choices)?.name||r.name)):[];
        const issue=previewAction(entry,mode,choices,inCombat).reason;
        return <button key={i} aria-pressed={index===i} onClick={()=>{pick(i);browse(false)}}>{o.label} · {[...cost,...preview,issue||o.description].filter(Boolean).join(' · ')}</button>
      })}
    </div></SpellOptions>}</div>:!!base.options?.length&&<label className="cast-choice">Seçenek
      <select value={index} onChange={e=>pick(Number(e.target.value))}>{base.options.map((o,i)=>{
        const item=(base.mechanic==='craftAmmo'?o.gains:o.costs)?.find(r=>r.kind==='item');
        const preview=base.mechanic==='stab'?actionPreview(entry,prepareAction(base,choices,i),values,modifier,false).join(' · '):'';
        return <option key={i} value={i}>{o.label}{preview&&' · '+preview}{pool&&o.doseId?' · '+(pool.loaded[o.doseId]??0)+' doz':''}{item?' · Stok '+(resolve(item,choices)?.base??'—'):''}</option>;
      })}</select>
      <small>{base.options[index]?.description}</small></label>}
    {base.mechanic==='temptingRay'&&'loveHurts' in entry&&entry.loveHurts&&<label className="cast-choice">Harcanacak şehvet yükü
      <select value={amount} onChange={e=>change(e.target.value)}>{Array.from({length:entry.loveHurts.charges+1},(_,n)=><option key={n} value={n}>{n} · +{30*n} Psychic · Kalan {entry.loveHurts!.charges-n}</option>)}</select></label>}
    {base.mechanic==='loveAttack'&&<label className="cast-choice">Daria’ya uzaklık · DM’in düşeceği hasar
      <input type="number" min={0} value={amount} onChange={e=>change(e.target.value)}/></label>}
    {base.spend&&!(base.spend.bar==='bar_mutagen'&&index>0)&&<label className="cast-choice">{base.spend.label}<input type="number" min={base.spend.min} max={base.magazine==='load'?pool?.capacity:undefined} value={amount} onChange={e=>change(e.target.value)}/></label>}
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
        {plan.gains.filter(r=>r.overflow==='clamp').map((r,i)=>{
          const t=resolve(r,choices);
          const v=t&&changes.get(t.kind+':'+t.id);
          return t&&v!==undefined?<span key={'cap'+i}>{t.name} {t.base} → {v}</span>:null;
        })}
        {plan.statuses.map((s,i) => <span key={i} className="gain">{s.name} · {s.duration} {s.unit}{s.duration > 1 && ['minute','round','battle'].includes(s.unit) ? 's' : ''}</span>)}
      </> : action.cost && <span>{action.cost}</span>}
      {effects.map((text,i) => <span className="gain" key={'effect'+i}>{text}</span>)}
      {'totalUsage' in entry&&entry.totalUsage&&<span>{entry.usageRemaining || '0'} / {entry.totalUsage} uses</span>}
      {(action.maxUsage || action.usageRemaining) && <span>{action.usageRemaining || '0'}{action.maxUsage && ' / ' + action.maxUsage} uses</span>}
      {plan && action.requiresSpellSchool && action.followUpReady && !reason &&
        <span className="gain">{action.requiresSpellSchool} büyüsü kullanıldı · 1 saldırı hazır</span>}
      {action.instrumentAction === 'resonance' && action.resonanceReady && <span className="gain">Hazır · ×2</span>}
      {action.automation && reason && <small><LockKeyhole size={13}/> {reason}</small>}
    </div>
    {editable && <div className="desk-tools">
      <button title="Edit action" aria-label={'Edit action ' + action.name} onClick={() => edit({...ref, option:index})}><Pencil size={14}/>Edit</button>
      {plan && <button className="hero-btn" disabled={!!reason || busy} onClick={() => plan.extraTargetAP ? setSelecting(true) : (base.mechanic!=='sessionIncome'||window.confirm('Bu oturumun gelirini al? '+base.description))&&(base.mechanic!=='freeBlade'||window.confirm(action.name+' · Koşul gerçekleşti mi? Lanet kaldırılacak.'))&&cast(ref, 1,index,units,ingredients,customText)}><Sparkles size={14}/>{action.instrumentAction === 'bonus-damage' ? 'Hesapla' : source === 'spells' && action.isSpellCast !== false ? 'Cast' : 'Use'}</button>}
    </div>}
    {editable&&base.mechanic==='infection'&&refillSpell&&'totalUsage' in entry&&entry.totalUsage&&<button type="button" disabled={busy||Number(entry.usageRemaining)>=Number(entry.totalUsage)} onClick={refillSpell}>Üretim hakkı +1</button>}
    {selecting && editable && plan?.extraTargetAP && <TargetDialog effects={effects} entry={entry} action={action} choices={choices} inCombat={inCombat}
      cancel={() => setSelecting(false)} confirm={count => { setSelecting(false); cast(ref, count,index,units,ingredients); }}/>}
    {report?.key === actionKey(ref) && <div className="cast-result" role="status">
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

export function PlayDesk({ resources,inventoryFolders,testing,pins,pin,combos, changeCombos, resistanceList, reportKey, sheet, choices, renderAction, openImport, openTab, roll, visible, latest }: {
  resources?:React.ReactNode; inventoryFolders:CharacterEntryFolder[];
  testing:boolean; pins:string[]; pin?:(keys:string[])=>void;
  combos: ActionCombo[]; changeCombos?: SetCombos;
  resistanceList: React.ReactNode;
  latest: string;
  reportKey?: string;
  sheet: Sheet; choices: Target[]; renderAction: (entry: Entry, action: CharacterAction, source: Source, stepId?:string) => React.ReactNode;
  openImport?: () => void; openTab: (source: Source | 'attributes') => void;
  roll: (entry: Entry, action: CharacterAction, source: Source, macroIndex: number) => void;
  visible: (entry: Entry, source: Source) => boolean;
}) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState('All');
  const [kind, setKind] = useState('All');
  const [comboSearch,setComboSearch] = useState('');
  const [comboDialog,showComboDialog] = useState<ComboDialog>();
  const isCombo = filter==='Combo';
  const filters = ['All','Ready','Favorites',...Object.values(sourceLabels),'Combo'];
  const passive=(sheet.features||[]).filter(f=>visible(f,'features')&&f.active!==false&&!f.actions?.length&&
    (filter===sourceLabels.features||filter==='Favorites'&&f.favorite||filter==='All'&&search.trim())&&kind==='All'&&fold(f.name+' '+f.group+' '+f.description).includes(fold(search)));
  const manualRolls = ({entry,action,source}:ActionRow) => !testing && !("locked" in entry&&entry.locked) && !action.automation && (action.macros || []).map((macro,i) =>
    <button key={macro.id} onClick={()=>roll(entry,action,source,i)}><Dices size={15}/>{macro.name || macro.formula}</button>);
  const entries:ActionRow[] = sources.flatMap(source => (sheet[source]||[]).filter(e => visible(e, source)).flatMap(entry =>
    (entry.actions || []).filter(a=>!['inspiration','mist','sibbir','rearArmor'].includes(a.mechanic||'')).map(action => ({ source, entry, action, displaySource:source==='inventory'&&'folderId' in entry&&entry.folderId&&pathOf(inventoryFolders,entry.folderId)[0]?.name!=='Equipment'?'generalItems':source }))));
  if (latest) entries.sort((a,b) => Number(b.entry.id === latest) - Number(a.entry.id === latest));
  const pinned = ({source,entry,action}:ActionRow)=>pins.includes(actionKey({source,entryId:entry.id,actionId:action.id}));
  if (filter==='All') entries.sort((a,b)=>Number(pinned(b))-Number(pinned(a)));
  const shown = entries.filter(({ source, entry, action,displaySource }) =>
    !('group' in entry&&entry.active===false) && (filter === 'All' || (filter==='Favorites' && pinned({source,entry,action})) || (filter === 'Ready'
      ? reportKey === actionKey({source,entryId:entry.id,actionId:action.id}) || !previewAction(entry,weaponChoices(action,choices),choices,sheet.inCombat).reason : sourceLabels[displaySource??source] === filter))
    && matchesActionKind(entry,action,kind)
    && fold([entry.name,action.name,action.description,entry.description,...(action.options||[]).map(o=>o.label)].join(' ')).includes(fold(search)));
  // One spell or equipment card, separate resource checks and reports for each mode.
  const cards = new Map<string, typeof shown>();
  for (const row of shown) {
    const {source,entry,action} = row;
    const group = source==='features'?'feature':source === 'spells' ? 'spell' : source === 'inventory' && ('groupActions' in entry&&entry.groupActions?'equipment':action.instrumentAction ? 'instrument' : actionKind(entry,action) === 'Attack' && 'attack');
    const key = JSON.stringify([source,entry.id,group || null,group ? null : action.id]);
    const card = cards.get(key);
    if (card) card.push(row);
    else cards.set(key, [row]);
  }
  return <div className="play-desk">
    <aside>
      <header><h3><HeartPulse/> Resources</h3><button aria-label="Edit resources" onClick={() => openTab('attributes')}><Pencil size={15}/></button></header>
      {resources??<>{choices.filter(t => t.kind === 'bar').map((t,i) => <div className="desk-meter" key={i}>
        <div><span>{t.name}</span><b>{t.value}{t.max !== undefined && ' / ' + t.max}</b></div>
        {t.max !== undefined && t.max > 0 && <meter min={0} max={t.max} value={t.value}/>}
      </div>)}
      {!sheet.bars.length && <button onClick={() => openTab('attributes')}>Set up bars</button>}
      <div className="desk-attributes">{sheet.attributes.filter(a => a.favorite).map((a,i) => <div key={i}>{a.name}<b>{sheet.values[a.id]}</b></div>)}</div>
      </>}
      <header><h3><FlaskConical/> Active statuses</h3><button aria-label="Open statuses" onClick={() => openTab('statuses')}><ChevronRight size={16}/></button></header>
      {sheet.statuses.filter(s => s.active !== false && visible(s,'statuses')).map(s => <div className="desk-condition" key={s.id}><b>{s.name}</b><span>{s.durationType==='long-rest'&&s.duration==='1'?'Long Rest’e kadar':s.rollModifier ? (s.rollModifier > 0 ? '+' : '') + s.rollModifier + ' to dice rolls' : s.duration} {s.rollModifier||s.durationType==='long-rest'&&s.duration==='1' ? '' : s.durationType}{Number(s.duration) > 1 && ['minute','round','battle'].includes(s.durationType || '') ? 's' : ''}</span></div>)}
      {!sheet.statuses.some(s => s.active !== false && visible(s,'statuses')) && <p>No active statuses</p>}
      {resistanceList}
    </aside>
    <section>
      <header><h3><WandSparkles/> Actions</h3>{isCombo ? changeCombos &&
        <button className="hero-btn" onClick={()=>{setComboSearch('');showComboDialog({kind:'create'})}}><Plus size={16}/>Yeni combo</button> : openImport && <button className="hero-btn" onClick={openImport}><Plus size={16}/> Import JSON</button>}</header>
      <label className={'desk-search'+(isCombo ? ' combo-search' : '')}><Search size={16}/>
        <input type={isCombo ? 'search' : 'text'} placeholder={isCombo ? 'Combo, büyü veya aksiyon ara…' : 'Find a spell, item or action…'}
          aria-label={isCombo ? 'Combo ara' : 'Search actions'} value={isCombo ? comboSearch : search}
          onChange={e => isCombo ? setComboSearch(e.target.value) : setSearch(e.target.value)}/></label>
      <select className="sheet-section-picker" aria-label="Filter actions" value={filter} onChange={e => setFilter(e.target.value)}>
        {filters.map(label => <option key={label} value={label}>{label === 'All' ? 'All actions' : label}</option>)}
      </select>
      <div className="desk-tools desk-tabs">{filters.map(label => <button key={label} aria-pressed={filter === label} onClick={() => setFilter(label)}>{label==='Combo' && <ListOrdered size={15}/>}{label === 'Ready' && <CircleCheck size={14}/>}{label}</button>)}</div>
      {filter===sourceLabels.features&&<div className="desk-tools mb-3"><button onClick={()=>openTab('features')}>Talent sayfasını aç <ChevronRight size={16}/></button></div>}
      <ComboWorkspace active={isCombo} combos={combos} rows={entries} query={comboSearch} change={changeCombos}
        dialog={comboDialog} show={showComboDialog} render={(row,stepId)=><>
          {row.action.description && <details className="action-background"><summary>Detaylar</summary><p>{row.action.description}</p></details>}
          {manualRolls(row)}
          {renderAction(row.entry,row.action,row.source,stepId)}
        </>}/>
      {!isCombo && <>
      <label className="action-kind-picker">Action type
        <select aria-label="Action type" value={kind} onChange={e => setKind(e.target.value)}>
          <option value="All">All types</option>
          {actionKinds.map(type => <option key={type}>{type}</option>)}
        </select>
      </label>
      {Array.from(cards, ([key,rows]) => {
        const first = rows[0];
        const multi = (first.source === 'spells'||first.source==='features'||'groupActions' in first.entry&&first.entry.groupActions) && rows.length > 1;
        const line = first.action.description?.split('\n')[0];
        const shared = multi && line && rows.every(r=>r.action.description?.startsWith(line+'\n')) ? line : '';
        return <article className="play-action" key={key}>
        {multi && <div className="spell-heading">
          <small>{sourceLabels[first.source]} · {rows.length} seçenek</small><h4>{first.entry.name}</h4>
          {shared && <p>{shared}</p>}
          {first.entry.description && <details className="action-background"><summary>Detaylar</summary><p>{first.entry.description}</p></details>}
        </div>}
        {rows.map(({entry,action,source,displaySource}, index) => <div className="play-mode" key={action.id} role="group" aria-label={actionTitle(entry,action)}>
        <div className="play-title"><div>
          {!multi && index === 0 && <small>{sourceLabels[displaySource??source]} · {action.instrumentAction ? 'Instrument' : actionKind(entry,action)}</small>}
          <h4>{!multi && index === 0 ? actionTitle(entry,action) : action.name}{!action.automation && <small> · Manual</small>}</h4>
        </div>
          {manualRolls({entry,action,source})}
          {pin && <button className="combo-add play-favorite" title="Favorites" aria-label={'Favorite · '+actionTitle(entry,action)} aria-pressed={pinned({entry,action,source})}
            onClick={()=>{const id=actionKey({source,entryId:entry.id,actionId:action.id});pin(pins.includes(id)?pins.filter(k=>k!==id):[...pins,id]);}}>
            <Star size={16} fill={pinned({entry,action,source})?'currentColor':'none'}/></button>}
          {changeCombos && <button className="combo-add" title="Combo’ya ekle"
            aria-label={'Combo’ya ekle · '+stepTitle({entry,action,source})}
            onClick={()=>{setComboSearch('');showComboDialog({kind:'quick',key:actionKey({source,entryId:entry.id,actionId:action.id})})}}>
            <ListPlus size={16}/>Combo</button>}
        </div>
        {shared ? <details className="action-background"><summary>Etki ayrıntıları</summary>
          <p>{action.description.slice(shared.length).trim()}</p></details>
          : (action.description || (!multi && entry.description)) && <p>{action.description || entry.description}</p>}
        {!multi && index === 0 && action.description && entry.description && !action.description.includes(entry.description) &&
          <details className="action-background"><summary>Detaylar</summary><p>{entry.description}</p></details>}
        {renderAction(entry,action,source)}
        </div>)}
      </article>})}
      {passive.map(f=><article key={f.id} className="play-action">
        <small>{f.group} · Pasif {f.experimentRetry&&' · Sınırsız deney reroll'}</small><h4>{f.name}</h4><p>{f.description}</p>
      </article>)}
      {!shown.length && !passive.length && <div className="desk-empty"><BookOpen/><h3>{entries.length ? 'No matching actions' : 'No actions yet'}</h3>
        {entries.length ? <button onClick={() => { setFilter('All'); setKind('All'); setSearch(''); }}>Show all actions</button> :
          <button onClick={() => openTab('spells')}>Open spell editor <ArrowRight size={15}/></button>}
      </div>}
      </>}
    </section>
  </div>;
}
