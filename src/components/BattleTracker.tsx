import {experimentResult} from '../lib/talents';
import {systemSnapshot} from '../lib/characterSystems';
import { useCharacterManager } from '../lib/useCharacterManager';
import {hasPlague,plagueMessage,interceptMessage} from '../lib/gearActions';
import {rerollSources} from '../lib/battleGear';
import {SustainChoice} from '../lib/sinomorph';
import {askImmunity} from './ImmunityDialog';
import {useBattleSheet} from './useBattleSheet';
import {prepareCheck,tagged,d20Check} from '../lib/combatRules';
import {buildCharacterFormulaContext} from '../lib/characterContext';
import {combatSnapshot,setBattleAp} from '../lib/battleEncounter';
import {commitSheetEdit} from '../lib/firestore';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {DeathPanel,ResolvePanel,DefineEvent} from './BattleResolution';
import type {BattleMessage} from '../lib/battleEvents';
import type {BattleResult} from '../lib/battleEncounterStore';
import {ChatSpellDetails} from './ChatSpellDetails';
import { BattleChat, VisibilityPanel, VitalPanel, labels } from './BattlePanels';
import { BattleStartDialog } from './BattleStartDialog';
import type { EditableVital } from '../lib/battleVitals';
import { Settings, ArrowLeft, Check, ChevronDown, ChevronRight, Dice5, Flag, Hexagon, Plus, Search, Shield, Swords, Trash2, Users, Wrench, X } from 'lucide-react';
import { AP_LABELS, AP_TYPES, BATTLE_STATUSES, INITIATIVE_FORMULA, initiativeOrder, type BattleCombatant, type BattleStatus, type BattleViewer, type InitiativeMode, type QuickCharacterInput } from '../lib/battleEncounter';
import type { EncounterStore } from '../lib/battleEncounterStore';
import { authProvider } from '../lib/auth';
import { loadCharacters } from '../lib/firestore';
import type { CharacterData } from '../types/character';
import { LegacyBattleTracker } from './LegacyBattleTracker';
import { Portrait } from './CharacterDesk';
import { Characters } from './Characters';
import { AttributeRollForm, CombatantAp, CombatantVitals, QuickCharacterForm } from './BattleCombatantTools';
import { useBattleDirectory, useLiveBattle } from './useLiveBattle';
import './liveBattle.css';

function BattleDialog({ title, close, children }: {title:string; close:() => void; children:ReactNode}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  },[]);
  return <dialog ref={ref} className="battle-dialog" aria-label={title} onCancel={e => { e.preventDefault(); close(); }}>
    <header><h2>{title}</h2><button aria-label="Close dialog" onClick={close}><X size={18}/></button></header>
    {children}
  </dialog>;
}

const fold = (name: string) => name.toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'').replace(/ı/g,'i').trim();
const errorText = (error: unknown) => error instanceof Error ? error.message : 'Battle update failed.';

function BattleHistory({store,id,uid,close}:{store:EncounterStore;id:string;uid:string;close:()=>void}) {
  const [items,setItems]=useState<import('../lib/battleHistory').HistoryEntry[]>([]);
  const [error,setError]=useState('');
  const [pending,setPending]=useState('');
  useEffect(()=>store.history(id,setItems,e=>setError(e.message)),[store,id]);
  return <BattleDialog title="Savaş geçmişi" close={close}>
    <div className="battle-dialog-body">
      {error&&<p role="alert">{error}</p>}
      {!items.length&&<p>Henüz işlem yok.</p>}
      {items.map(item=><div key={item.id} className="border-b border-stone-700 py-3">
        <small>{new Date(item.time).toLocaleTimeString('tr-TR')}</small>
        <strong className="block">{item.label}</strong><p>{item.detail}</p>
        {item.undone?'Geri alındı':<button disabled={!!pending} onClick={async()=>{
          setPending(item.id);setError('');
          try{
            if(item.chat)await store.resolve(id,uid,{...item.chat,name:'',title:''},'undo');
            else await store.undo(id,uid,item.id);
          }catch(e){setError(errorText(e));}finally{setPending('');}
        }}>Geri al</button>}
      </div>)}
    </div>
  </BattleDialog>;
}

function AddCombatant({store,id,isDm,uid, start, close, add, addQuick}: {
  store:EncounterStore; id:string; isDm:boolean; uid:string; start:string; close:() => void; add:(character:CharacterData, count?:number) => Promise<void>;
  addQuick:(input:QuickCharacterInput)=>Promise<void>;
}) {
  const [search,setSearch] = useState(start);
  const [characters,setCharacters] = useState<CharacterData[]>();
  const [picked,setPicked] = useState<CharacterData>();
  const [link,setLink] = useState<'new'|'pending'|'linked'>();
  useEffect(()=>{
    if (!picked) return;
    let active = true;
    void store.enrollment(id,picked.id).then(state=>{ if (active) setLink(state); })
      .catch(error=>{ if (active) setError(errorText(error)); });
    return ()=>{ active=false; };
  },[picked,store,id]);
  const manageAll = useCharacterManager(uid);
  const [mode,setMode] = useState<'direct'|'instances'>('direct');
  const [quick,setQuick] = useState(false);
  const [count,setCount] = useState('1');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void loadCharacters(uid,manageAll).then(items => { if (active) setCharacters(manageAll ? items : items.filter(c=>c.userId===uid || c.controlUserIds?.includes(uid))); })
      .catch(error => { if (active) setError(errorText(error)); });
    return () => { active = false; };
  },[uid,manageAll]);
  const matches = (characters || []).filter(c => fold([c.name,c.race,c.className].join(' ')).includes(fold(search)));
  const validCount = /^[1-9]\d*$/.test(count) && Number(count)<=20;
  const submit = async (op:()=>Promise<void>) => {
    setBusy(true); setError('');
    try { await op(); close(); }
    catch(error) { setError(errorText(error)); }
    finally { setBusy(false); }
  };
  return <BattleDialog title="Add Character" close={() => { if (!busy) close(); }}>
    <div className="battle-dialog-body">
      {isDm && <div className="battle-add-tabs" aria-label="Character source">
        <button type="button" aria-pressed={!quick} disabled={busy} onClick={() => { setError(''); setQuick(false); }}>Character roster</button>
        <button type="button" aria-pressed={quick} disabled={busy} onClick={() => { setError(''); setQuick(true); }}>Quick Character</button>
      </div>}
      {quick ? <QuickCharacterForm busy={busy} add={input => void submit(() => addQuick(input))}/> : <>
      <label className="battle-search"><Search size={17}/><input autoFocus value={search} aria-label="Search characters"
        placeholder="Search by name, race or class" onChange={e => setSearch(e.target.value)}/></label>
      <div className="battle-character-results">
        {!characters && !error && <p>Loading characters…</p>}
        {characters && !matches.length && <p>No characters match this search.</p>}
        {matches.slice(0,60).map(c => <button key={c.id} type="button" className="battle-character-option"
          aria-pressed={picked?.id===c.id} onClick={() => { if (picked!==c) { setLink(undefined); setError(""); setPicked(c); } }}>
          <Portrait name={c.name} url={c.portraitUrl || ''}/><span><strong>{c.name}</strong><small>{[c.race,c.className].filter(Boolean).join(' · ')}</small></span>
          {picked?.id===c.id && <Check size={17} aria-hidden="true"/>}
        </button>)}
        {matches.length>60 && <p>Refine your search to see more results.</p>}
      </div>
      <div className="battle-add-mode" aria-label="Add mode">
        <button aria-pressed={mode==='direct'} onClick={() => setMode('direct')}>Link character</button>
        {isDm && <button aria-pressed={mode==='instances'} onClick={() => setMode('instances')}>Add instances</button>}
        <p>{mode==='direct' ? 'Karakteri eklemek veya mevcut bağlantıyı onaylamak, karakter savaşta kaldığı sürece aktif DM’e orijinal sheet’i düzenleme yetkisi verir. DM değişirse yetki devredilir.' : 'Numbered copies have independent character sheets.'}</p>
      </div>
      {mode==='direct' && picked && link==='linked' && <>
        <p>Karakter zaten bağlı. İzni geri almak karakteri listede tutar. DM’in kendi düzenleme hakları korunur.</p>
        <button type="button" disabled={busy} onClick={()=>void submit(()=>store.revoke(id,picked.id))}>DM iznini geri al</button>
      </>}
      {mode==='instances' && <label className="battle-count">Number of instances <input type="number" value={count}
        min={1} max={20} step={1} onChange={e => setCount(e.target.value)}/></label>}
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
    {quick ? <footer><span>Battle-only character</span><button className="battle-primary" form="battle-quick-form" disabled={busy}><Plus size={16}/>{busy?'Adding…':'Add Quick Character'}</button></footer> :
    <footer><span>{picked ? picked.name + (mode==='instances' && validCount ? ' × '+count : '') : 'Select a character'}</span><button className="battle-primary" disabled={!picked||busy||(mode==='instances'?!validCount:!link||link==='linked')}
      onClick={() => { if (picked) void submit(() => add(picked,mode==='instances' ? Number(count) : undefined)); }}>
      <Plus size={16}/>{busy?'Adding…':mode==='instances'?'Add instances':link==='pending'?'Bağlantıyı onayla':'Add to battle'}</button></footer>}
  </BattleDialog>;
}

function Initiative({ row, isDm, busy, roll, options }: {
  row:BattleCombatant; isDm:boolean; busy:boolean; roll:() => void; options:() => void;
}) {
  const result = row.initiative;
  const label = result
    ? 'd20: ' + result.dice.join(', ') + ' · kept ' + result.kept + ' · WIS ' + result.wis + ' · Initiative ' + result.bonus
    : INITIATIVE_FORMULA;
  if (!isDm) return <span title={label}>{result?.total ?? '—'}</span>;
  return <div className="initiative-control">
    <button disabled={busy} aria-label={(result ? 'Reroll initiative for ' : 'Roll initiative for ') + row.name}
      title={label} onClick={roll} onContextMenu={e => { e.preventDefault(); if (!busy) options(); }}>
      {result ? <b>{result.total}</b> : <span className="battle-d20" aria-hidden="true"><Hexagon size={22}/><span>20</span></span>}
    </button>
    <button disabled={busy} aria-label={'Initiative options for ' + row.name} onClick={options}><ChevronDown size={14}/></button>
  </div>;
}

function SustainDialog({prompt,done}:{prompt:SustainChoice;done:(selected?:string[])=>void}){
  const [selected,setSelected]=useState<string[]>([]);
  const cost=prompt.payments.reduce((n,p)=>n+(selected.includes(p.id)?p.ap:0),0);
  return <BattleDialog title={prompt.caster+' · Sinomorph'} close={()=>done()}>
    <div className="battle-dialog-body bt-adjust">
      <p>Bu tur sürdüreceğin etkileri işaretle. Seçmediklerin sona erer.</p>
      {prompt.payments.map(p=><label className="flex items-center gap-2 py-2" key={p.id}>
        <input type="checkbox" checked={selected.includes(p.id)} onChange={e=>setSelected(e.target.checked?[...selected,p.id]:selected.filter(x=>x!==p.id))}/>
        {p.name} · {p.ap} AP</label>)}
      <strong>{cost} / {prompt.ap} Combat AP · Kalan {prompt.ap-cost}</strong>
      <button type="button" className="battle-primary" disabled={cost>prompt.ap} onClick={()=>done(selected)}>
        {selected.length?'Seçilenleri sürdür':'Tümünü sonlandır'}</button>
    </div>
  </BattleDialog>;
}

function EncounterView({ store,id,uid,name,back,start }: {
  store:EncounterStore; id:string; uid:string|null; name:string; back:(message?:string) => void; start:string;
}) {
  const {battle,rows,rowsReady,isDm,viewers,error,sourceError} = useLiveBattle(store,id,uid,name);
  const [dialog,setDialog] = useState<'history'|'add'|'attribute'|'delete'|BattleCombatant|BattleViewer>();
  const [sustain,setSustain]=useState<{prompt:SustainChoice;done:(ids?:string[])=>void}>();
  const [relative,setRelative]=useState<string>();
  const [selectedId,setSelectedId] = useState('');
  const selected = rows.find(row => row.id === selectedId);
  const sheet = useBattleSheet(store,id,selected,uid,isDm);
  const [event,setEvent]=useState<BattleResult>();
  const [spellDetails,setSpellDetails]=useState<BattleResult>();
  const spellSource=rows.find(row=>row.id===spellDetails?.row);
  const protector=useBattleSheet(store,id,event?.groups?.[0]?.effects[0]?.redirect?rows.find(r=>r.id===event.row):undefined,uid,isDm);
  const manageAll = useCharacterManager(uid);
  const canManage=!!uid&&(manageAll||isDm||sheet.character?.userId===uid||!!sheet.character?.controlUserIds?.includes(uid));
  const updateSelected=async(patch:Partial<CharacterData>)=>{
    const c=sheet.character;
    if(!c||!uid||!selected||!canManage)throw Error('Karakteri düzenleme izni gerekli.');
    const edit={before:Object.fromEntries(Object.keys(patch).map(k=>[k,c[k as keyof CharacterData]])),after:patch};
    if(sheet.temporary)await store.saveTemporary(id,uid,selected.id,edit);
    else if(isDm)await store.saveLinked(id,uid,selected.id,edit);
    else await commitSheetEdit(c,uid,edit);
  };
  const shields=sheet.character?.statuses?.filter(s=>tagged(s,'Spell Shield')||tagged(s,'Shield Owner'))||[];
  const infectionNotices=sheet.character?.statuses?.filter(s=>tagged(s,'Infection Vision')||tagged(s,'No Darkvision'))||[];
  const pendingEffects=sheet.character?.statuses?.filter(s=>s.active!==false&&(s.pending||tagged(s,'Boiling Blood')||tagged(s,'Wayfinder')||tagged(s,'Cage')||tagged(s,'Disruptor')||tagged(s,'Disarmed')||tagged(s,'Anti Magic')||tagged(s,'Disguise')||tagged(s,'Rebalance')||tagged(s,'Tools of Banishment')))||[];
  const [panel,setPanel]=useState<{id:string;key:EditableVital|'settings'|'death'|'defeat'}>();
  const [killer,setKiller]=useState('');
  const hasKillRules=systemSnapshot().some(s=>Object.values(s.statusRules||{}).some(p=>p.trigger==='kill'||p.countdown==='kill'));
  const target=isDm && panel ? rows.find(row=>row.id===panel.id) : undefined;
  const editing=useBattleSheet(store,id,panel?.key==='settings'?undefined:target,uid,isDm);
  const [setup,setSetup]=useState<{row:string;mode:InitiativeMode|'auto';plan:NonNullable<Awaited<ReturnType<EncounterStore['initiative']>>>}>();
  const sheetAnchor = useRef<HTMLElement>(null);
  useEffect(() => {
    if (selectedId && sheetAnchor.current) sheetAnchor.current.scrollIntoView({block:'nearest'});
  },[selectedId]);
  const [busy,setBusy] = useState(false);
  const [operationError,setOperationError] = useState('');
  const [notice,setNotice] = useState('');
  const player=rows.find(r=>r.status!=='unknown'&&r.addedBy===uid)?.id;
  const [deliveries,setDeliveries]=useState<Record<string,{key:string;row:BattleCombatant;message:BattleMessage;failed?:boolean;event?:BattleResult}>>({});
  // Keep failed messages when a later action replaces the last-action card.
  // Retry only in the same battle, with the original actor and visibility.
  const [unsent,queue]=useState<Record<string,{battle:string;uid:string;row:BattleCombatant;message:BattleMessage}>>({});
  const delivery=deliveries[selectedId];
  useEffect(()=>{
   if(!delivery||!uid)return;
   const key=delivery.key;
   return store.watchCast(id,key,delivery.row.status==='unknown',event=>setDeliveries(prev=>prev[selectedId]?.key===key?{...prev,[selectedId]:{...prev[selectedId],event,failed:false}}:prev),e=>setOperationError(errorText(e)));
  },[id,selectedId,delivery?.key,uid,store]);
  const lastCast=useRef<{row:string;id:Promise<string>;private:boolean}|undefined>(undefined);
  const [reroll,setReroll]=useState<BattleResult>();
  const roller=useBattleSheet(store,id,reroll?rows.find(r=>r.id===reroll.row):undefined,uid,isDm);
  useEffect(()=>{
    if(!uid||!isDm||!rowsReady)return;
    const processing=new Set<string>();
    let serial=Promise.resolve(),active=true;
    const stop=store.queued(id,entries=>{
      for(const entry of entries){
        const key=entry.id+'/'+entry.revision;
        if(processing.has(key))continue;
        processing.add(key);
        serial=serial.then(async()=>{
          if(!active)return;
          const cmd=entry.intent!;
          try{await store.resolve(id,uid,entry,cmd.action,cmd.choices,askImmunity,cmd.source,true)}
          catch(e){await store.failIntent(id,entry);setOperationError(errorText(e))}
        }).catch(e=>setOperationError(errorText(e))).finally(()=>processing.delete(key));
      }
    });
    return ()=>{active=false;stop()};
  },[store,id,isDm,uid,rowsReady]);
  const started = useRef(false);
  const run = async (op:() => Promise<unknown>, completed?:string) => {
    if (busy) return;
    setBusy(true); setOperationError(''); setNotice('');
    try { const result = await op(); if (typeof result === 'string' || completed) setNotice(typeof result === 'string' ? result : completed!); }
    catch(error) { setOperationError(errorText(error)); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    if (uid && start && !started.current) { started.current = true; setDialog('add'); }
    setEvent(undefined);
    setSpellDetails(undefined);
    setReroll(undefined);
    if (!isDm) {setPanel(undefined);setSetup(undefined);}
    if (!isDm) setDialog(current => current === 'attribute' || current === 'add' ? current : undefined);
  },[isDm,start,uid]);
  if (!battle) return <><button onClick={() => back()}><ArrowLeft size={16}/> Battles</button>
    <p role={error?'alert':undefined}>{error || (battle===null ? 'Battle unavailable.' : 'Opening battle…')}</p></>;
  const roll=(row:string,mode:InitiativeMode|'auto',answers?:Record<string,string>)=>void run(async()=>{
    const plan=await store.initiative(id,uid!,row,mode,answers,message=>window.confirm(message));
    setSetup(plan?{plan,row,mode}:undefined);
  });
  const post=(text:BattleMessage,key?:string,retry=false)=>{
    if (!uid || !selected) return;
    const row=selected.id;
    if(key){
      queue(prev=>{if(!prev[key])return prev;const next={...prev};delete next[key];return next});
      setDeliveries(prev=>retry&&prev[row]?.key!==key?prev:{...prev,[row]:{key,row:selected,message:text}});
    }
    const saved=store.post(id,uid,selected,text,key);
    if(text.replay&&(!retry||delivery?.key===key))lastCast.current={row,id:saved,private:selected.status==='unknown'};
    void saved.catch(e=>{
      if(key)queue(prev=>({...prev,[key]:{battle:id,uid,row:selected,message:text}}));
      if(key)setDeliveries(prev=>prev[row]?.key===key?{...prev,[row]:{...prev[row],failed:true}}:prev);
      setOperationError('Battle chat · '+errorText(e));
    });
  };
  const receipt=(key:string)=>{
    if(!delivery||key!==delivery.key)return;
    const {event,failed,message}=delivery;
    const pending=event?.groups?.length&&!event.applied;
    const label=failed?'Gönderilemedi · kaynaklar işlendi':!event?'Sohbete gönderiliyor':event.problem?'İşlem bekliyor · '+event.problem:event.intent||event.proposal?'DM onayı bekleniyor':event.applied?'Uygulandı':pending?(event.groups?.some(g=>g.effects.some(o=>o.save))?'Hedef ve kurtarma zarı bekleniyor':'Hedef seçimi bekleniyor'):'Tamamlandı';
    return {label,retry:failed&&delivery.row.createdAt===selected?.createdAt&&delivery.row.status===selected.status?()=>post(message,key,true):undefined,
     open:event?.groups?.length?()=>setEvent(event):event?()=>document.getElementById('play-chat')?.scrollIntoView({block:'center'}):undefined};
  };
  const deleteBattle = () => void run(async () => {
    setDialog(undefined);
    const skipped = await store.deleteBattle(id,uid!);
    back(skipped.length ? 'Battle deleted. End Battle could not update read-only or unavailable sheets: ' + skipped.join(', ') : 'Battle deleted.');
  });
  if (battle.closing) return <div className="battle-empty">
    <h2>{battle.name}</h2>
    <p role="status">{busy ? 'Applying End Battle…' : 'Battle deletion is in progress.'}</p>
    {(operationError || error) && <p role="alert">{operationError || error}</p>}
    {isDm && !busy && <button onClick={deleteBattle}>Resume deletion</button>}
    <button onClick={() => back()}><ArrowLeft size={16}/> Battles</button>
  </div>;
  const ordered = initiativeOrder(rows);
  const current = ordered.find(row => row.id === battle.turnId);
  const audience = viewers.sort((a,b) => Number(b.uid===battle.dmId)-Number(a.uid===battle.dmId) || a.name.localeCompare(b.name));
  return <>
    {sustain&&<SustainDialog {...sustain}/>}
    <header className="battle-title">
      <div><button className="battle-back" onClick={() => back()}><ArrowLeft size={16}/> Battles</button><h1>{battle.name}</h1><p><Shield size={15}/> {battle.dmName} · DM</p></div>
      {isDm && <div>
        <button type="button" onClick={()=>setDialog('history')}>Savaş geçmişi</button>
        <button type="button" disabled={busy} aria-label="Delete battle" title="Delete battle" onClick={() => setDialog('delete')}><Trash2 size={16}/></button>
        <button className="battle-primary" onClick={() => setDialog('add')}><Plus size={17}/> Add Character</button>
      </div>}
      {!isDm && uid && <button className="battle-primary" onClick={() => setDialog('add')}><Plus size={17}/> Add my character</button>}
    </header>
    <section className="battle-viewers" aria-label="Current viewers">
      <h2><Users size={16}/> Viewing now <span>{audience.length}</span></h2>
      {audience.map(viewer => <div key={viewer.uid}>{isDm && viewer.uid!==uid
        ? <button onClick={() => setDialog(viewer)} aria-label={'Make ' + viewer.name + ' the DM'} title="Transfer DM control">{viewer.name}<ChevronRight size={12}/></button>
        : <span>{viewer.name}{viewer.uid===battle.dmId && ' · DM'}</span>}</div>)}
      {!audience.length && <span>No signed-in viewers yet</span>}
    </section>
    <div className="battle-workspace">
      <div className="battle-workspace-main">
        <section className="battle-board" aria-label="Combat order">
          <header className="battle-round"><div><Flag size={18}/><div><strong>{battle.round ? 'Round ' + battle.round : 'Before the first turn'}</strong>
            <div>{current ? 'Current turn · ' + current.name : 'No active combatant'}</div></div></div>
            {isDm && <button className="battle-primary" disabled={busy || !rowsReady || !rows.some(row=>row.status==='fighting'||row.status==='downed')}
              onClick={() => void run(async () => {
                const answers=new Map<string,string[]>();
                let skipped;
                for(;;){
                  try {skipped=await store.advance(id,uid!,rows.map(row => row.id),battle,answers);break;}
                  catch(error){
                    if(!(error instanceof SustainChoice))throw error;
                    const ids=await new Promise<string[]|undefined>(resolve=>setSustain({prompt:error,done:resolve}));
                    setSustain(undefined);
                    if(!ids)return;
                    answers.set(error.key,ids);
                  }
                }
                if (skipped) return 'Turn advanced. End Turn could not update ' + skipped + ' because the sheet is read-only or unavailable.';
              })}>
              {current ? 'Next Turn' : 'Start Turn'}<Flag size={15}/>
            </button>}
          </header>
          {(operationError || error) && <p role="alert" className="battle-error">{operationError || error}</p>}
          {notice && <p role="status">{notice}</p>}
          {sourceError && isDm && <p role="status">A linked sheet is unavailable. The tracker is using its last saved snapshot.</p>}
          {rowsReady && ordered.length > 0 && <div className="battle-ap-legend" aria-label="Action point legend">
            {AP_TYPES.map(type => <span key={type} className={'battle-ap-'+type}><b>{type[0].toUpperCase()}</b> {AP_LABELS[type]}</span>)}
          </div>}
          <div className="battle-table-wrap">
            <table className="battle-table">
              <colgroup><col className="bt-status"/><col className="bt-turn"/><col/><col className="bt-vitals"/><col className="bt-initiative"/><col className="bt-action"/></colgroup>
              <thead><tr><th scope="col">Status</th><th scope="col">Turn</th><th scope="col">Name</th><th scope="col">Armor / HP</th><th scope="col">Initiative</th><th scope="col">Action</th></tr></thead>
              <tbody>{ordered.map(row => <tr key={row.id} className={battle.turnId===row.id ? 'battle-current' : ''} data-status={row.status} aria-current={battle.turnId===row.id ? 'true' : undefined}>
                <td>{isDm ? <select aria-label={'Status for ' + row.name} value={row.status} disabled={busy}
                  onChange={e => e.target.value==='downed'?setPanel({id:row.id,key:'death'}):
                    e.target.value==='defeated'&&hasKillRules?(setKiller(''),setPanel({id:row.id,key:'defeat'})):void run(() => store.status(id,uid!,row.id,e.target.value as BattleStatus))}>
                  {Object.entries(BATTLE_STATUSES).map(([status,label]) => <option key={status} value={status}>{label}</option>)}
                </select> : <span>{BATTLE_STATUSES[row.status]}</span>}
                  {row.death && <button className="bt-death" disabled={!isDm} aria-label={'Death saves for '+row.name} onClick={()=>setPanel({id:row.id,key:'death'})}>
                    <b>✓ {row.death.successes}/3</b> <b>✕ {row.death.failures}/3</b>
                  </button>}</td>
                <td><CombatantAp key={[uid,isDm,row.apVisibility].join('/')} row={row} store={store} id={id} uid={uid} isDm={isDm} busy={busy}
                  edit={(type,value) => void run(() => store.updateAp(id,uid!,row.id,type,value))}/></td>
                <td><div className="battle-combatant">
                  {selected && selected.id!==row.id && <button className="bt-relation" type="button" title={selected.name+' → '+row.name}
                    aria-label={row.name+' · '+(selected.relations?.[row.id]||'neutral')}
                    disabled={busy||!canManage}
                    onClick={()=>setRelative(row.id)}>{selected.relations?.[row.id]==='ally'?'🟢':selected.relations?.[row.id]==='enemy'?'🔴':'🟡'}</button>}
                  <button className="battle-sheet-link" type="button"
                  aria-pressed={selectedId===row.id} aria-controls={selectedId===row.id ? 'battle-active-sheet' : undefined}
                  onClick={() => setSelectedId(row.id)}><strong>{row.name}</strong></button>
                  {!!row.icons?.length&&<div aria-label="Active effects">{row.icons.join(' ')}</div>}
                  <small>{battle.turnId===row.id ? <span className="battle-acting"><Flag size={12}/> Acting now</span>
                    : row.status==='unknown' ? 'DM only' : !row.characterId ? 'Quick character' : row.instance===null ? row.addedBy ? 'Linked sheet' : 'DM izni bekleniyor' : 'Instance'}</small>
                </div></td>
                <td><CombatantVitals row={row} store={store} id={id} isDm={isDm} uid={uid} open={key=>setPanel({id:row.id,key})}/></td>
                <td><Initiative row={row} isDm={isDm} busy={busy}
                  roll={()=>roll(row.id,'auto')} options={() => setDialog(row)}/></td>
                <td>{isDm && <div className="bt-actions">
                  <button aria-label={'Settings for '+row.name} title="Visibility" disabled={busy||!row.visibility}
                    onClick={()=>setPanel({id:row.id,key:'settings'})}><Settings size={17}/></button>
                  <button aria-label={'Remove '+row.name} disabled={busy} onClick={() => void run(async () => {
                  const skipped = await store.remove(id,uid!,row.id);
                  if (skipped) return 'Combatant removed. End Battle could not update ' + skipped + ' because the sheet is read-only or unavailable.';
                })}><Trash2 size={16}/></button></div>}</td>
              </tr>)}</tbody>
            </table>
            {!ordered.length && <div className="battle-empty"><Swords size={25}/><h2>{rowsReady ? 'No visible combatants' : 'Loading combatants…'}</h2>
              {rowsReady && isDm && <><p>Add a character, then change its status to reveal it to players.</p>
                <button className="battle-primary" onClick={() => setDialog('add')}><Plus size={16}/> Add combatant</button></>}</div>}
          </div>
        </section>
        {selected && <section className="battle-sheet-panel" id="battle-active-sheet" ref={sheetAnchor} aria-label={selected.name+' character sheet'}>
          <header><h2>{selected.name} <small>{sheet.temporary ? 'Battle-only sheet' : 'Character sheet'}</small></h2>
            <button type="button" aria-label="Close character sheet" onClick={() => { setDialog(undefined); setSelectedId(''); }}><X size={16}/></button></header>
          {sheet.character ? <div className="battle-embedded-sheet">
            <Characters battleRound={battle.round} embeddedBattleDm={isDm && !!selected.addedBy && selected.addedOwner===sheet.character.userId &&
              (selected.addedBy===sheet.character.userId || !!sheet.character.controlUserIds?.includes(selected.addedBy))} playReceipt={receipt} downed={selected.status==='downed'} onBattleResult={post} onBattleReroll={()=>void run(async()=>{
                const previous=lastCast.current;
                if(!previous||previous.row!==selected.id)throw Error('Zarı sohbetten seç.');
                setReroll(await store.readResult(id,await previous.id,previous.private));
              })} key={selected.id} embeddedMode embeddedCharacterId={sheet.character.id} embeddedSheet={sheet.character}
              saveBattleEdit={isDm && !sheet.temporary ? edit=>store.saveLinked(id,uid!,selected.id,edit) : undefined}
              saveEmbeddedTemporary={sheet.temporary ? edit => store.saveTemporary(id,uid!,selected.id,edit) : undefined}/>
          </div> : <p role="status">{sheet.unavailable ? 'This character sheet is unavailable to you.' : 'Loading character sheet…'}</p>}
        </section>}
      </div>
      <aside className="battle-toolbox" aria-label="Battle toolbox">
        <div className="battle-toolbox-inner">
          <h2><Wrench size={15}/> Toolbox</h2>
          <button type="button" disabled={!sheet.character} aria-label="Roll an attribute" onClick={() => setDialog('attribute')}>
            <Dice5 size={17}/> Attribute roll
          </button>
          {!selected && <p>Select a character.</p>}
          {selected && <p>{selected.name}</p>}
        </div>
        {selected&&sheet.character&&Object.entries(unsent).map(([key,x])=>
          x.uid===uid&&x.battle===id&&x.row.id===selected.id&&x.row.createdAt===selected.createdAt&&x.row.status===selected.status&&
          <div key={key} role="alert" className="battle-toolbox-inner">
            <p>{x.message.title} · Sohbete gönderilemedi</p>
            <button onClick={()=>post(x.message,key,true)}>Yeniden gönder · Kaynak harcanmaz</button>
          </div>)}
        <div id="play-chat"/><BattleChat player={player} reroll={setReroll} open={setEvent} inspect={setSpellDetails} uid={uid} key={[id,isDm,uid].join('/')} store={store} id={id} isDm={isDm}/>
        {selected&&sheet.character&&<section className="battle-toolbox-inner pending-effects">
          <h3>Koşullu etkiler · {selected.name}</h3>
          {shields.map(s=><div className="bt-shield" key={s.id}><b>{s.name}</b>
            <small>{tagged(s,'Shield Owner')?'Korunan hedefe büyü kullanıldığında':'Üzerinde büyü kullanıldığında'} · Long Rest’e kadar</small>
            <small>Hedef seçiminde büyüyü engelle veya kalkanı sakla.</small></div>)}
          {infectionNotices.map(s=><div className="bt-shield" key={s.id}><b>{s.name}</b><small>{s.description} · {s.durationType==='round'?s.duration+' tur':'Savaş boyunca'}</small></div>)}
          {hasPlague(sheet.character)&&<button disabled={!canManage||busy} onClick={()=>void run(async()=>{
            const msg=plagueMessage();
            const key=await store.post(id,uid!,selected,msg);
            setEvent({...msg,id:key,row:selected.id,name:selected.name,revision:0,time:Date.now(),private:selected.status==='unknown'});
          })}><b>Schizophrenic Plague</b><small>Fear, Charm, Mad, Hypnosis, Mind Control · Etiketli büyüler otomatik bildirilir. Harici deneme için tıkla.</small></button>}
          {sheet.character.statuses?.filter(s=>tagged(s,'Intercept')).map(s=><button key={s.id} disabled={!canManage||busy} onClick={()=>void run(async()=>{
            const msg=interceptMessage(s.id);
            const key=await store.post(id,uid!,selected,msg);
            setEvent({...msg,id:key,row:selected.id,name:selected.name,revision:0,time:Date.now(),private:selected.status==='unknown'});
          })}><b>Marshall’s Overlook · Havada vur</b><small>Görüşündeki projectile büyü · Yeni turuna kadar</small></button>)}
          {!hasPlague(sheet.character)&&!sheet.character.statuses?.some(s=>tagged(s,'Intercept'))&&!shields.length&&!infectionNotices.length&&!pendingEffects.length&&<small>Bekleyen etki yok.</small>}
          {pendingEffects.map(s=><button key={s.id} disabled={!canManage||busy||!!s.armedBonus||!!s.armedMode} onClick={()=>void run(async()=>{
            if(tagged(s,'Phasing')){
              const running=s.tags?.includes('Phase Run');
              const tags=running?s.tags!.filter(t=>t!=='Phase Run'):[...s.tags||[],'Phase Run'];
              const pending=running?'Koşmaya başla · Koşarken saldırılar isabet etmez':'Koşuyorsun · Durmak için tıkla';
              await updateSelected({statuses:sheet.character?.statuses?.map(x=>x.id===s.id?{...x,pending,tags}:x)});return;
            }
            if(tagged(s,'Perfection')||tagged(s,'Enthrall')||tagged(s,'Blind Rage')){
              const list=sheet.character?.statuses||[];
              let statuses=list.filter(x=>x.id!==s.id);
              if(tagged(s,'Perfection')){
                const n=Number(window.prompt('Zar bonusu · 1–'+s.pool,'1'));
                if(!n)return;
                if(!Number.isSafeInteger(n)||n<1||n>(s.pool||0))throw Error('Havuzu kontrol et.');
                const left=s.pool!-n;
                if(left)statuses.push({...s,pool:left,pending:'Sıradaki zar için puan ayır · Kalan '+left});
                statuses.push({...s,id:crypto.randomUUID(),name:'Perfection +'+n,pool:undefined,pending:undefined,tags:['Buff'],armedBonus:n});
              }else if(tagged(s,'Enthrall')&&(s.contestLosses||0)<1){
                statuses.push({...s,contestLosses:(s.contestLosses||0)+1,pending:''});
              }
              await updateSelected({statuses});return;
            }
            if(tagged(s,'Boiling Blood')){
              const input=window.prompt('Isıranın kazanacağı HP miktarı (otomatik işlenen ısırıklar için tekrar uygulama)');
              if(input===null)return;
              const amount=Number(input);
              if(!Number.isSafeInteger(amount)||amount<=0)throw Error('Pozitif tam sayı gir.');
              const msg:BattleMessage={title:s.name,text:'Isıran iyileşmek yerine '+amount+' hasar alır.',
                groups:[{label:'Isıran',limit:1,effects:[{kind:'damage',amount,mechanic:'boilingBlood'}]}]};
              const key=await store.post(id,uid!,selected,msg);
              setEvent({...msg,id:key,row:selected.id,name:selected.name,revision:0,time:Date.now(),private:selected.status==='unknown'});
              return;
            }
            if(tagged(s,'Wayfinder')){
              const msg:BattleMessage={title:'Wayfinder · Işık',text:'Yaklaşan Kanıbozuklar · CON 14 veya altı bir tur sersemler.',groups:[{label:'Yaklaşanlar',suggestTag:'Kanıbozuk',effects:[{kind:'status',mechanic:'wayfinderPulse',save:{stat:'con',dc:14},status:{name:'Wayfinder · Sersemleme',tags:['Stun','Skip Turn','Debuff']}}]}]};
              const key=await store.post(id,uid!,selected,msg);
              setEvent({...msg,id:key,row:selected.id,name:selected.name,revision:0,time:Date.now(),private:selected.status==='unknown'});
              return;
            }
            if(tagged(s,'Disguise')){
              const msg:BattleMessage={title:'Disguise',text:'Temas · DEX karşılaştır',groups:[{label:'Temas edilen kişi',limit:1,effects:[{kind:'status',mechanic:'disguise',status:{name:'DEX karşılaştır'}}]}]};
              const key=await store.post(id,uid!,selected,msg);
              setEvent({...msg,id:key,row:selected.id,name:selected.name,revision:0,time:Date.now(),private:selected.status==='unknown'});
              return;
            }
            const original=sheet.character!;
            const attempt=(attr:string)=>{
              const offset=original.statuses?.reduce((n,x)=>n+(x.active!==false?x.rollModifier||0:0),0)||0;
              const check=prepareCheck(original,buildCharacterFormulaContext(original),attr,offset,'normal',message=>window.confirm(message));
              return {statuses:check.sheet.statuses,total:d20Check(original,check.key,check.attribute,()=>1+Math.floor(Math.random()*20))};
            };
            if(tagged(s,'Cage')||tagged(s,'Disruptor')){
              const cage=tagged(s,'Cage'),attr=cage?'str':'dex',dc=cage?16:17;
              const {total,statuses}=attempt(attr);
              if(cage&&total>=dc||statuses!==original.statuses)await updateSelected({statuses:statuses?.filter(x=>!cage||total<dc||x.id!==s.id)});
              post({title:s.name,text:attr.toUpperCase()+' '+total+' / '+dc+(total>=dc?' · Başarılı':cage?' · Kafeste kaldı':' · Yere düştü, turu bitir')});return;
            }
            if(tagged(s,'Disarmed')){
              const ap=combatSnapshot(original).ap.combat.current;
              if(ap<1)throw Error('1 Combat AP gerekli.');
              await updateSelected({bars:setBattleAp(original,'combat',ap-1).bars,statuses:original.statuses?.filter(x=>x.id!==s.id)});
              post({title:s.name,text:'Silah geri alındı · 1 AP'});return;
            }
            if(tagged(s,'Anti Magic')){
              await updateSelected({statuses:original.statuses?.filter(x=>x.id!==s.id)});
              post({title:s.name,text:'Alandan çıkıldı. Büyülü eşyalar tekrar aktif.'});return;
            }
            if(s.mixtureParts){
              await updateSelected({statuses:original.statuses?.map(v=>v.mixtureParts?{...v,mixtureReady:v.id===s.id&&!s.mixtureReady}:v)});
              return;
            }
            let replacement={...s,armedBonus:s.chargeBonus,armedMode:s.chargeBonus?undefined:'adv' as const};
            if(tagged(s,'Tools of Banishment'))replacement={...s,armedBonus:undefined,armedMode:undefined,duration:'3'};
            if(tagged(s,'Rebalance')){
              const ap=combatSnapshot(original).ap.combat.current;
              if(ap<1)throw Error('1 Combat AP gerekli.');
              const {total,statuses}=attempt('str');
              await updateSelected({bars:setBattleAp(original,'combat',ap-1).bars,statuses:statuses?.filter(v=>v.id!==s.id||total<17)});
              post({title:s.name,text:'STR '+total+' / 17 · '+(total>=17?'Çıkarıldı':'Başarısız')});return;
            }
            await updateSelected({statuses:original.statuses?.map(v=>v.id===s.id?replacement:v)});
          })}><b>{s.name}</b>{s.mixtureParts&&<small>{s.description}</small>}<small>{s.mixtureReady?'Hazır · Hazırlığı iptal et':s.armedBonus||s.armedMode?'Sıradaki zara hazır':s.pending||(tagged(s,'Boiling Blood')?'Manuel ısırık · İyileşme yerine hasar uygula':tagged(s,'Wayfinder')?'Kanıbozuk yaklaştığında · CON kontrolü':tagged(s,'Cage')?'Kaçmayı dene · STR 16+':tagged(s,'Disruptor')?'Yürümeyi dene · DEX 17+':tagged(s,'Disarmed')?'Silahı geri al · 1 AP':tagged(s,'Anti Magic')?'Alandan çıktım · Etkiyi kaldır':tagged(s,'Disguise')?'Temas sonrası hedef seç · Saldırıda otomatik':tagged(s,'Rebalance')?'Çıkarmayı dene · 1 AP · STR 17+':'Kanıbozuk öldürdüm · 3 tura yenile')}</small></button>)}
        </section>}
      </aside>
    </div>
    {dialog==='history' && isDm && uid && <BattleHistory store={store} id={id} uid={uid} close={()=>setDialog(undefined)}/>}
    {relative && selected && uid && <BattleDialog title={selected.name+' → '+rows.find(r=>r.id===relative)?.name} close={()=>setRelative(undefined)}>
      <footer>{[['ally','🟢 Ally'],['neutral','🟡 Neutral'],['enemy','🔴 Enemy']].map(([value,label])=>
        <button key={value} onClick={()=>{setRelative(undefined);void run(()=>store.relation(id,uid,selected.id,relative,value,isDm));}}>{label}</button>)}</footer>
    </BattleDialog>}
    {spellDetails && <BattleDialog title="Büyü detayları" close={()=>setSpellDetails(undefined)}>
      <ChatSpellDetails entry={spellDetails} row={spellSource} store={store} id={id} uid={uid} dm={isDm}/>
    </BattleDialog>}
    {reroll&&uid&&<BattleDialog title={'Reroll · '+reroll.name} close={()=>setReroll(undefined)}>
      <div className="battle-dialog-body bt-adjust"><strong>{reroll.title}</strong><p>{reroll.text}</p>
        <p>{reroll.applied?'Eski sonuç geri alınır ve aynı hedeflere yeni sonuç uygulanır. ':''}AP ve mühimmat tekrar harcanmaz. Bir kaynak seç.</p>
        {(roller.character?rerollSources(roller.character,reroll.replay?.cast?.action.experiment,experimentResult(reroll.replay?.cast?.action,reroll.replay?.rolls[0]?.value)):[{key:'bank',label:'Karakter'},{key:'battle',label:'Savaş'},{key:'item',label:'Eşya · Doğal 1 riski'}]).map(s=>
          <button key={s.key} disabled={busy||'count' in s&&Number(s.count)<1} onClick={()=>void run(async()=>{
            if(s.key.startsWith('experiment:')&&reroll.replay?.cast?.action.experimentDC==null&&!window.confirm('Deney başarısız oldu mu?'))return '';
            const note=isDm?await store.resolve(id,uid,reroll,'reroll',[],askImmunity,s.key):await store.queue(id,uid,player||'',reroll,'reroll',[],s.key);
            setReroll(undefined);return note;
          })}>{s.label}{'count' in s&&!s.key.startsWith('experiment:')?' · '+s.count:''}</button>)}
        {operationError&&<p role="alert">{operationError}</p>}
      </div></BattleDialog>}
    {event && uid && <BattleDialog title={event.applied?'Geri al':'Etkiyi uygula'} close={()=>setEvent(undefined)}>
      {!event.groups&&isDm?<DefineEvent entry={event} save={async groups=>{
        await store.define(id,uid,event,groups);
        setEvent({...event,groups,revision:event.revision+1});
      }}/> : <ResolvePanel pause={(row,name)=>{setEvent(undefined);setSelectedId(row);setNotice(name+' · Tepkiyi kullan, sonra sohbetten bekleyen büyüyü seç.')}} spectator={!isDm&&!player} store={store} battleId={id} uid={uid} reaction={protector.character?combatSnapshot(protector.character).ap.reaction.current:undefined} entry={event} rows={ordered} dm={isDm} cancel={()=>setEvent(undefined)}
        submit={async(action,choices)=>{const result=isDm||action==='request'?await store.resolve(id,uid,event,action,choices,askImmunity):await store.queue(id,uid,player||'',event,action==='undo'?'undo':'apply',choices);setNotice(result);}}/>}
    </BattleDialog>}
    {setup && isDm && <BattleStartDialog {...setup.plan} cancel={()=>setSetup(undefined)}
      begin={plan=>{setSetup(undefined);roll(setup.row,setup.mode,plan.answers);}}/>}
    {target && panel && <BattleDialog title={(panel.key==='settings'?'Settings':panel.key==='death'?'Death Save':panel.key==='defeat'?'Defeated':labels[panel.key])+' · '+target.name} close={()=>setPanel(undefined)}>
      {panel.key==='defeat'?<>
        <div className="battle-dialog-body">
          <label>Son darbeyi vuran<select value={killer} onChange={e=>setKiller(e.target.value)}>
            <option value="">On Kill tetikleme</option>
            {rows.filter(r=>r.id!==target.id).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
          </select></label>
          {operationError&&<p role="alert">{operationError}</p>}
        </div>
        <footer><button disabled={busy} onClick={()=>setPanel(undefined)}>Vazgeç</button>
          <button className="battle-primary" disabled={busy} onClick={()=>void run(async()=>{
            await store.status(id,uid!,target.id,'defeated',undefined,undefined,rows.find(r=>r.id===killer));
            setPanel(undefined);
          })}>Defeated</button></footer>
      </>:panel.key==='settings' ? <>
        <VisibilityPanel row={target} busy={busy} change={(key,mode)=>void run(()=>store.visibility(id,uid!,target.id,key,mode))}/>
        {operationError && <p role="alert">{operationError}</p>}
        <footer><button className="battle-primary" onClick={()=>setPanel(undefined)}>Done</button></footer>
      </> : editing.character ? panel.key==='death'?<DeathPanel sheet={editing.character} current={target.death} cancel={()=>setPanel(undefined)} save={state=>store.status(id,uid!,target.id,'downed',state,target.death)}/> : <VitalPanel field={panel.key} sheet={editing.character} close={()=>setPanel(undefined)}
        apply={edit=>store.updateVital(id,uid!,target.id,edit)}/> :
        <p className="battle-dialog-body">{editing.unavailable?'Sheet unavailable.':'Loading…'}</p>}
    </BattleDialog>}
    {dialog==='delete' && isDm && <BattleDialog title="Delete battle" close={() => setDialog(undefined)}>
      <div className="battle-dialog-body"><p>Delete {battle.name}? End Battle will apply to the remaining character sheets you can edit.</p></div>
      <footer><button onClick={() => setDialog(undefined)}>Cancel</button><button onClick={deleteBattle}>Confirm deletion</button></footer>
    </BattleDialog>}
    {dialog==='attribute' && sheet.character && <BattleDialog title={'Attribute roll · '+sheet.character.name} close={() => setDialog(undefined)}>
      <AttributeRollForm consume={canManage?async ids=>updateSelected({statuses:sheet.character?.statuses?.filter(s=>!ids.includes(s.id))}):undefined} log={post} key={sheet.character.id} character={sheet.character} close={() => setDialog(undefined)}/>
    </BattleDialog>}
    {dialog==='add' && uid && <AddCombatant key={String(isDm)} store={store} id={id} isDm={isDm} uid={uid} start={start} close={() => setDialog(undefined)}
      add={async (character,count) => {
        await store.add(id,uid,character,count);
        if (!isDm) setNotice(character.name+' bağlandı. Yeni karakterler DM durumlarını değiştirene kadar gizli kalır.');
      }} addQuick={input => store.addQuick(id,uid!,input)}/>}
    {dialog && typeof dialog==='object' && 'status' in dialog && isDm &&
      <BattleDialog title={'Initiative · '+dialog.name} close={() => setDialog(undefined)}>
        <div className="battle-dialog-body"><p>{INITIATIVE_FORMULA}</p></div>
        <footer>{([['disadv','Disadvantage'],['normal','Normal'],['adv','Advantage']] as const).map(([mode,label]) =>
          <button key={mode} onClick={() => { setDialog(undefined); roll(dialog.id,mode); }}>{label}</button>)}</footer>
      </BattleDialog>}
    {dialog && typeof dialog==='object' && 'seenAt' in dialog && isDm &&
      <BattleDialog title="Transfer DM control" close={() => setDialog(undefined)}>
        <div className="battle-dialog-body"><p>{dialog.name} will manage this battle and gain access to Unknown combatants.</p></div>
        <footer><button onClick={() => setDialog(undefined)}>Cancel</button><button className="battle-primary" onClick={() => {
          setDialog(undefined); void run(()=>store.transfer(id,uid!,dialog.id),'DM control transferred.');
        }}>Make {dialog.name} DM</button></footer>
      </BattleDialog>}
  </>;
}

export function BattleTracker() {
  const {store,battles,uid,name,error} = useBattleDirectory();
  const [id,setId] = useState('');
  const [legacy,setLegacy] = useState(false);
  const [creating,setCreating] = useState(false);
  const [title,setTitle] = useState('');
  const [busy,setBusy] = useState(false);
  const [createError,setCreateError] = useState('');
  const [directoryNotice,setDirectoryNotice] = useState('');
  const [start,setStart] = useState(() => sessionStorage.getItem('battleTracker:addCharacter') || '');
  useEffect(() => { sessionStorage.removeItem('battleTracker:addCharacter'); },[]);
  return <main className="live-battles">
    {legacy ? <><button onClick={() => setLegacy(false)}><ArrowLeft size={16}/> Live Battles</button><LegacyBattleTracker/></> :
      id && store ? <EncounterView key={id} store={store} id={id} uid={uid} name={name} start={start} back={message => { setStart(''); setId(''); setDirectoryNotice(message || ''); }}/> :
      <>
        <header className="battle-title battle-lobby-title"><div><h1>Battle Tracker</h1><p>Live battles</p></div>
          <div><button onClick={() => setLegacy(true)}>Local tracker</button>
            {uid ? <button className="battle-primary" disabled={!store} onClick={() => { setTitle(''); setCreateError(''); setCreating(true); }}><Plus size={17}/> New Battle</button>
              : <button onClick={() => void authProvider.signInWithGoogle().catch(e => setCreateError(errorText(e)))}>Sign in to create a battle</button>}</div>
        </header>
        {directoryNotice && <p role="status">{directoryNotice}</p>}
        {start && <p role="status">Choose a battle you DM to add {start}.</p>}
        {(error||createError) && <p role="alert" className="battle-error">{error||createError}</p>}
        {!battles && !error && <p>Loading battles…</p>}
        {battles && battles.length===0 && <div className="battle-empty"><Swords size={30}/><h2>No battles yet</h2></div>}
        <div className="battle-list">{battles?.map(battle => <button key={battle.id} className="battle-tile" onClick={() => setId(battle.id)}>
          <span className="battle-tile-icon"><Swords size={22}/></span>
          <span><strong>{battle.name}</strong><small><Shield size={13}/> {battle.dmName}{battle.dmId===uid?' · You':''}</small></span>
          <span className="battle-tile-state">{battle.closing ? 'Deleting' : battle.round ? 'Round '+battle.round : 'Ready'}</span><ChevronRight size={18}/>
        </button>)}</div>
      </>}
    {creating && store && uid && <BattleDialog title="New Battle" close={() => { if (!busy) setCreating(false); }}>
      <form onSubmit={async e => {
        e.preventDefault(); setBusy(true); setCreateError('');
        try { setId(await store.create(title,{uid,name})); setCreating(false); }
        catch(error) { setCreateError(errorText(error)); }
        finally { setBusy(false); }
      }}>
        <div className="battle-dialog-body"><label>Battle name<input autoFocus value={title} onChange={e=>setTitle(e.target.value)} maxLength={100}/></label>
          <p>The battle is public. You start as DM.</p>{createError && <p role="alert">{createError}</p>}</div>
        <footer><button className="battle-primary" disabled={busy||!title.trim()}>{busy?'Creating…':'Create Battle'}</button></footer>
      </form>
    </BattleDialog>}
  </main>;
}

export default BattleTracker;
