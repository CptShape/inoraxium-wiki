import {EventEditor} from './EventEditor';
import {validGroups,type EventGroup} from '../lib/battleEventSchema';
import {useState} from 'react';
import {Check,ChevronRight,ShieldCheck,Undo2} from 'lucide-react';
import {describeOp,validSelection,type Selection} from '../lib/battleEvents';
import {initialDeath,deathRules,fullDeath,type DeathState} from '../lib/deathSave';
import type {BattleCombatant} from '../lib/battleEncounter';
import type {BattleResult,EncounterStore} from '../lib/battleEncounterStore';
import type {CharacterData} from '../types/character';
import {fold} from '../lib/actionCombos';

const modes={auto:'Otomatik',normal:'Normal',adv:'Avantaj',disadv:'Dezavantaj',success:'Oto başarı',fail:'Oto başarısızlık'};
export function DeathPanel({sheet,current,save,cancel}:{
  sheet:CharacterData;current?:DeathState;save:(s:DeathState)=>Promise<void>;cancel:()=>void;
}) {
  const [state,set]=useState(()=>current??initialDeath(sheet));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const rule=deathRules(sheet);
  return <form onSubmit={async e=>{
    e.preventDefault();setBusy(true);
    try {await save(state);cancel();} catch(e){setError(String(e));setBusy(false);}
  }}>
    <div className="battle-dialog-body bt-adjust">
      <p>Tur başında bir kez atılır. Doğal 1 iki başarısızlık, doğal 20 iki başarı verir. Durumu DM değiştirir.</p>
      {rule.rules.map((r,i)=><div key={i}>{r.name} · {[r.mode&&modes[r.mode],r.initialSuccess&&r.initialSuccess+' başlangıç başarısı',r.initialFail&&r.initialFail+' başlangıç başarısızlığı',r.bonus&&'Bonus '+r.bonus].filter(Boolean).join(' · ')}</div>)}
      <div className="bt-save-grid">
        {([['successes','Başarı'],['failures','Başarısızlık'],['bonus','Ek bonus'],['dc','DC']] as const).map(([key,label],i)=>
          <label key={key}>{label}<input required type="number" min={i<2?0:-10000} max={i<2?3:10000}
            value={Number.isFinite(state[key])?state[key]:''} onChange={e=>set({...state,[key]:e.target.valueAsNumber})}/></label>)}
      </div>
      <label>Zar modu<select value={state.mode} onChange={e=>set({...state,mode:e.target.value as DeathState['mode']})}>
        {Object.entries(modes).map(([id,label])=><option key={id} value={id}>{label}{id==='auto'?' · '+modes[rule.mode]:''}</option>)}
      </select></label>
      <output>{fullDeath(state)?'Sayaç dolu · Zar durdu':modes[state.mode==='auto'?rule.mode:state.mode]+' · Toplam bonus '+(rule.bonus+state.bonus)+' · DC '+state.dc}</output>
      {error&&<p role="alert">{error}</p>}
    </div>
    <footer><button type="button" onClick={cancel}>Vazgeç</button><button disabled={busy} className="battle-primary">{current?'Güncelle':'Downed durumuna geçir'}</button></footer>
  </form>;
}

export function ResolvePanel({rows,entry,dm,submit,cancel,reaction}:{reaction?:number;
  rows:BattleCombatant[];entry:BattleResult;dm:boolean;
  submit:(action:Parameters<EncounterStore['resolve']>[3],choices:Selection[])=>Promise<void>;cancel:()=>void;
}) {
  const groups=entry.groups!;
  const fixedTarget=groups.length===1&&groups[0].effects[0].mechanic==='fieldHit';
  const [choices,set]=useState<Selection[]>(()=>entry.proposal?.choices.map(c=>({targets:c.targets,combo:c.combo,age:c.age,willing:c.willing,extreme:c.extreme}))??groups.map(()=>({targets:fixedTarget?[entry.row]:[],combo:false})));
  const [step,go]=useState(entry.proposal||fixedTarget?groups.length:0);
  const [search,find]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const group=groups[step],choice=choices[step];
  const redirect=!!group?.effects[0]?.redirect;
  const blocked=dm&&reaction===undefined||reaction!==undefined&&reaction<1;
  const names=(c:Selection)=>c.targets.map(id=>rows.find(r=>r.id===id)?.name??'Hedef ayrıldı').join(', ');
  const update=(index:number,value:Selection)=>set(choices.map((c,i)=>i===index?value:c));
  const send=async(action:Parameters<typeof submit>[0])=>{
    if(busy)return;
    setBusy(true);setError('');
    try {await submit(action,choices);cancel();} catch(e){setError(String(e));setBusy(false);}
  };
  const valid=choices.every((c,i)=>(!groups[i].effects.some(o=>o.mechanic==='age'||o.mechanic==='ageOutside')||Number.isSafeInteger(c.age)&&c.age!>=0)&&
    (!groups[i].effects[0].redirect||!blocked||c.targets[0]===entry.row))&&validSelection(groups,choices)&&choices.every(c=>c.targets.every(id=>rows.some(row=>row.id===id)));
  return <>
    <div className="battle-dialog-body bt-adjust">
      <strong>{entry.name} · {entry.title}</strong>
      <p>{entry.text}</p>
      {entry.applied?<p>{entry.applied} · Hedeflere uygulanan etkiler geri alınacak. Cast maliyeti değişmeyecek.</p>:
      group?<>
        <h3>{groups.length>1?(step+1)+' / '+groups.length+' · ':''}{group.label} seç {group.limit?'('+choice.targets.length+'/'+group.limit+')':'('+choice.targets.length+')'}</h3>
        <p>{group.effects.map(op=>describeOp(op,true)).join(' · ')}</p>
        {rows.length>5&&<input placeholder="Karakter ara" value={search} onChange={e=>find(e.target.value)}/>}
        {redirect&&<>
          <h4>Protector · Ücretsiz</h4>
          <button aria-pressed={choice.targets.includes(entry.row)} onClick={()=>update(step,{...choice,targets:[entry.row]})}>{entry.name}</button>
          <h4>Diğer hedefler · 1 Reaction AP {reaction!==undefined?' · Mevcut '+reaction:''}</h4>
        </>}
        {group.effects.some(o=>o.mechanic==='age'||o.mechanic==='ageOutside')&&<>
          {group.effects.some(o=>o.mechanic==='ageOutside')&&<label><input type="checkbox" checked={!!choice.willing} onChange={e=>update(step,{...choice,willing:e.target.checked})}/> İstekli · INT 9+</label>}
          <label>Yeni yaş<input type="number" min="0" value={choice.age??''} onChange={e=>update(step,{...choice,age:e.target.value===''?undefined:e.target.valueAsNumber})}/></label>
          <label><input type="checkbox" checked={!!choice.extreme} onChange={e=>update(step,{...choice,extreme:e.target.checked})}/> Çocuk veya yaşlı · WIS hariç MOD −3</label>
        </>}
        <div className="bt-targets">{rows.filter(r=>(!redirect||r.id!==entry.row)&&fold(r.name).includes(fold(search))).map(r=>{
          const selected=choice.targets.includes(r.id);
          const other=choices.some((c,i)=>i!==step&&c.targets.includes(r.id));
          return <button key={r.id} aria-pressed={selected} disabled={redirect&&blocked||other||(!selected&&group.limit!==1&&choice.targets.length===(group.limit??Infinity))}
            onClick={()=>update(step,{...choice,targets:selected?choice.targets.filter(id=>id!==r.id):group.limit===1?[r.id]:[...choice.targets,r.id]})}>
            {r.name}{r.status==='unknown'?' · DM':''}{selected&&<Check size={16}/>}</button>;
        })}</div>
      </>:<>
        {entry.proposal&&<strong>Oyuncunun hedef önerisi</strong>}
        {groups.map((g,i)=>{
          const c=choices[i];
          return <section key={i}>
            <button onClick={()=>go(i)}>{g.label} · {names(c)||'Atlandı'}</button>
            {dm&&g.effects.some(op=>op.status?.capture==='store')&&<label>Depolanacak hasar (DM)
              <input type="number" min={0} max={1000000} value={c.stored??''}
                onChange={e=>update(i,{...c,stored:e.target.value===''?undefined:e.target.valueAsNumber})}/></label>}
            {g.effects.some(o=>o.mechanic==='age'||o.mechanic==='ageOutside')&&<p>{c.willing?'İstekli · ':''}Yaş {c.age??'girilmedi'} · {c.extreme?'WIS hariç MOD −3':'Normal'}</p>}
            {!!c.targets.length&&(g.combo?<fieldset className="bt-options"><legend>{g.alternative?'Hangi etki uygulansın?':'Hangi hasar uygulansın?'}</legend>
              {[g.effects,g.combo].map((ops,k)=><button key={k} aria-pressed={c.combo===!!k} onClick={()=>update(i,{...c,combo:!!k})}>
                {k?g.alternative||'Kombo':'Normal'} · {ops.map(op=>describeOp(op,true)).join(' · ')}</button>)}</fieldset>
              :<p>{g.effects.map(op=>describeOp(op,true)).join(' · ')}</p>)}
          </section>;
        })}
        <p>{dm?'Hedeflerin güncel değerleri kullanılacak.':'DM onaylayana kadar değerler değişmez.'}</p>
      </>}
      {error&&<p role="alert">{error}</p>}
    </div>
    <footer>
      {entry.proposal&&dm&&<button disabled={busy} onClick={()=>send('reject')}>Reddet</button>}
      <button onClick={()=>{find('');if(step&&!fixedTarget&&!entry.applied)go(step-1);else cancel();}}>{step&&!fixedTarget&&!entry.applied?'Geri':'Vazgeç'}</button>
      {entry.applied?<button className="battle-primary" disabled={busy} onClick={()=>send('undo')}><Undo2 size={16}/>Geri al</button>:
      group?<button className="battle-primary" disabled={step===groups.length-1&&!valid} onClick={()=>{find('');go(step+1);}}>
        {!choice.targets.length&&groups.length>1?'Atla':group.limit===1?'Devam':'Seçimim bitti'}<ChevronRight size={16}/></button>:
      <button className="battle-primary" disabled={!valid||busy} onClick={()=>send(dm?'apply':'request')}>
        <ShieldCheck size={16}/>{dm?'Uygula':'DM onayına gönder'}</button>}
    </footer>
  </>;
}

export function DefineEvent({entry,save}:{entry:BattleResult;save:(groups:EventGroup[])=>Promise<void>}) {
  const [groups,change]=useState<EventGroup[]>([{label:'Hedef',effects:[{kind:'status',status:{name:entry.title,description:entry.text}}]}]);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  return <div className="battle-dialog-body">
    <strong>{entry.name} · {entry.title}</strong><p>{entry.text}</p>
    <EventEditor manual action={{id:entry.id,name:entry.title,cost:'',usageRemaining:'',description:''}} groups={groups} change={change}/>
    {error&&<p role="alert">{error}</p>}
    <button className="battle-primary" disabled={!validGroups(groups)||busy} onClick={async()=>{
      setBusy(true);
      try {await save(groups);} catch(e){setError(String(e));setBusy(false);}
    }}>Kaydet ve hedef seç</button>
  </div>;
}
