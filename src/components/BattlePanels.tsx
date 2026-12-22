import { useEffect, useState } from 'react';
import { MessagesSquare, LockKeyhole, Trash2 } from 'lucide-react';
import { AP_VISIBILITY, combatSnapshot, VITALS, type ApVisibility, type BattleCombatant, type Vital } from '../lib/battleEncounter';
import { acStatuses, manualDivert, adjustedValue, type EditableVital, type VitalEdit } from '../lib/battleVitals';
import type { BattleResult, EncounterStore } from '../lib/battleEncounterStore';
import {isInformationalResult} from '../lib/battleEvents';
import type { CharacterData } from '../types/character';

export const labels = {ap:'Action Points',armor:'Armor',hp:'HP',ac:'AC',armorType:'Armor Type'};

export function VisibilityPanel({row,busy,change}:{
  row:BattleCombatant; busy:boolean; change:(key:Vital|'ap',mode:ApVisibility)=>void;
}) {
  return <div className="battle-dialog-body">
    <h3>Visibility</h3>
    <p>Default · Sheet viewers & DM<br/>Hidden · DM only<br/>Revealed · Everyone in this battle</p>
    {(['ap',...VITALS] as const).map(field=>
      <label className="bt-setting" key={field}>{labels[field]}
        <select aria-label={labels[field]} disabled={busy} value={field==='ap'?row.apVisibility:row.visibility?.[field]}
          onChange={e=>change(field,e.target.value as ApVisibility)}>
          {AP_VISIBILITY.map(mode=><option key={mode} value={mode}>{mode[0].toUpperCase()+mode.slice(1)}</option>)}
        </select>
      </label>)}
  </div>;
}

export function VitalPanel({sheet,field,apply,close}:{
  sheet:CharacterData;field:EditableVital;apply:(edit:VitalEdit)=>Promise<void>;close:()=>void;
}) {
  const [input,setInput]=useState('');
  const [label,setLabel]=useState('');
  const [error,setError]=useState('');
  const [pending,setPending]=useState(false);
  const [confirm,setConfirm]=useState('');
  const stat=combatSnapshot(sheet).vitals[field];
  const current=typeof stat==='number'?stat:stat.current;
  const [direct,bypass]=useState(false);
  const diverted=manualDivert(sheet,{field,input});
  const raw=adjustedValue(current,input);
  const next=raw===undefined?undefined:raw+(direct?0:diverted?.amount??0);
  const save=async(edit:VitalEdit)=>{
    setPending(true); setError('');
    try { await apply(edit); if ('remove' in edit) setConfirm(''); else close(); }
    catch(e) { setError(e instanceof Error?e.message:'Update failed'); }
    finally { setPending(false); }
  };
  const statuses=field==='ac'?acStatuses(sheet):[];
  return <form onSubmit={e=>{e.preventDefault();if (!pending && next!==undefined) void save({field,input,label,direct});}}>
    <div className="battle-dialog-body bt-adjust">
      {diverted&&<label><input type="checkbox" checked={!direct} onChange={e=>bypass(!e.target.checked)}/> Sing the Pain Away · {diverted.amount} hasarı Divert ile ayır</label>}
      <output>{labels[field]} <strong>{current}</strong> → <strong>{next??'…'}</strong></output>
      <label>−5 subtracts, +5 adds, 5 sets the value
        <input autoFocus autoComplete="off" aria-label="New value or change" placeholder="−5, +5, 5" value={input}
          onChange={e=>setInput(e.target.value.replace('−','-'))}/>
      </label>
      {field==='ac' && <>
        <label>Status name (optional)<input value={label} maxLength={80} placeholder="AC modifier" onChange={e=>setLabel(e.target.value)}/></label>
        <p>New modifiers expire at the end of battle.</p>
        <h3>AC statuses · {statuses.length}</h3>
        {statuses.map(({status,values})=><div className="bt-setting" key={status.id}>
          <span>{status.name} · {values}{status.active===false?' (inactive)':''}</span>
          <button type="button" disabled={pending} onClick={()=>confirm===status.id ? void save({remove:status.id}) : setConfirm(status.id)}>
            <Trash2 size={15}/>{confirm===status.id?'Delete entire status?':'Remove'}
          </button>
        </div>)}
      </>}
      {error && <p role="alert">{error}</p>}
    </div>
    <footer><button type="button" onClick={close}>Cancel</button><button className="battle-primary" disabled={pending||next===undefined||next===current}>Apply</button></footer>
  </form>;
}

import {dmDecision} from '../lib/battleLinks';
export function BattleChat({store,id,isDm,open,inspect,uid,reroll,player}:{reroll:(entry:BattleResult)=>void;player?:string;uid:string|null;open:(entry:BattleResult)=>void;inspect:(entry:BattleResult)=>void;store:EncounterStore;id:string;isDm:boolean}) {
  const [shared,setShared]=useState<BattleResult[]>([]);
  const [secret,setSecret]=useState<BattleResult[]>([]);
  const [error,setError]=useState('');
  useEffect(()=>{
    const fail=(e:Error)=>setError(e.message);
    const off=store.results(id,false,setShared,fail);
    const dmOff=isDm?store.results(id,true,setSecret,fail):undefined;
    return ()=>{off();dmOff?.();};
  },[store,id,isDm]);
  const entries=[...shared,...(isDm?secret:[])].sort((a,b)=>b.time-a.time).slice(0,60);
  return <section className="bt-chat" aria-label="Battle chat">
    <h2><MessagesSquare size={17}/> Battle chat</h2>
    <small className="bt-inspect-hint">Sağ tık · Büyü detayları</small>
    {error && <p role="alert">{error}</p>}
    <ol aria-live="polite" aria-relevant="additions">
      {!entries.length && <li>Rolls and actions will appear here.</li>}
      {entries.map(entry=>{
        const informational=isInformationalResult(entry.title);
        const manual=!informational&&!entry.groups&&isDm&&!!entry.title&&!['Initiative','Death Save'].includes(entry.title);
        const locked=entry.applied?.startsWith('🔒');
        const canAct=!!uid&&!locked&&!entry.intent&&(isDm||!!player&&!entry.proposal&&!dmDecision(entry.groups?.[0]?.effects[0]?.mechanic));
        const suggest=uid&&!entry.intent&&!entry.applied&&!entry.proposal&&!entry.groups?.[0]?.fixed;
        const actionable=(!informational||!!entry.applied)&&(canAct||suggest)&&(manual||entry.groups);
        const attacks=entry.applied?entry.groups?.[0].attackResults:undefined;
        const single=attacks?.length===1&&entry.applied===attacks[0].name;
        const summary=single?entry.text.replace(/Attack -?\d+ · /,''):entry.text;
        const content=<>
          <span className="bt-chat-head">{entry.private&&<LockKeyhole size={13} aria-label="DM only"/>}<strong>{entry.name}{entry.title?' · '+entry.title:''}</strong>
            <time>{new Date(entry.time).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time></span>
          {attacks?.map((a,i)=><span className="bt-chat-body" key={i}>
            <strong>{a.name} · Attack {a.before!==a.total&&<del>{a.before}</del>} {a.total}</strong>
            <small>{a.detail}</small>
          </span>)}
          <span className="bt-chat-body">{summary.split(' / Kombo ise ').map((part,i)=>
            i?<span key={i}> / Kombo ise {part}</span>:<span key={i}>{part}</span>)}</span>
          {entry.problem&&<small>{entry.problem}</small>}
          {entry.intent?<small>İşlem sırada · DM ekranı bekleniyor</small>:entry.applied?<small>{entry.applied}{locked||entry.applied.includes('büyü engellendi')?'':' · Uygulandı'}{canAct?' · Geri al':''}</small>:
            entry.proposal?<small>DM onayı bekliyor{isDm?' · İncele':''}</small>:manual?<small>Etki ekle +</small>:actionable?<small>{entry.groups?.[0]?.fixed?"Karar ver":['coilBlock','intercept'].includes(entry.groups?.[0]?.effects[0].mechanic||'')||entry.groups?.[0]?.effects[0].status?.capture==='throw'?'Büyü seç':entry.groups?.[0]?.effects[0].status?.capture==='store'?'Hasar gir':"Hedef seç"} →</small>:null}
        </>;
        return <li key={entry.id} onContextMenu={e=>{if(!entry.title)return;e.preventDefault();inspect(entry);}}>{actionable?<button onClick={()=>open(entry)}>{content}</button>:content}{canAct&&entry.replay&&<button className="bt-reroll" onClick={()=>reroll(entry)}>↻ Reroll</button>}</li>;
      })}
    </ol>
  </section>;
}
