import {planCombo,type PlayInput} from '../lib/play';
import type {Sheet} from '../lib/actionBlueprint';
import { createContext, useEffect, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronRight, Copy, GripVertical, ListOrdered, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import { actionKey, grantedSteps, fold, moveStep, newStep, sourceLabels, stepTitle, type ActionCombo, type ActionRow, type ComboStep } from '../lib/actionCombos';
import './actionCombos.css';

export type ComboDialog = {kind:'create'} | {kind:'quick'; key:string} |
  {kind:'pick'|'rename'|'delete'; id:string};
export type SetCombos = Dispatch<SetStateAction<ActionCombo[]>>;
type Props = {
  sheet:Sheet;last?:{id:string;stepId?:string}|null;focus:string;done:()=>void;pins:string[];pin?:(key:string)=>void;
  combos:ActionCombo[];
  change?:SetCombos;
  rows:ActionRow[];
  dialog?:ComboDialog;
  show:(dialog?:ComboDialog)=>void;
  active:boolean;
  query:string;
  render:(row:ActionRow, stepId:string)=>ReactNode;
};

function comboMatches(query:string, names:string[]) {
  const text = fold(names.join(' '));
  return fold(query).split(/\s+/).every(word=>text.includes(word));
}

export const StepInputs=createContext<{value:PlayInput;update:(v:PlayInput)=>void}|null>(null);
export function ComboWorkspace({sheet,last,focus,done,pins,pin,combos,change,rows,dialog,show,active,query,render}:Props) {
  const [inputs,setInputs]=useState<Record<string,PlayInput>>({});
  const [run,setRun]=useState<{id:string;passed:string[];skipped:string[];seen?:string}>();
  useEffect(()=>{if(active&&focus){open(focus);done()}},[focus,active]);
  useEffect(()=>{
   if(!last?.stepId||!run||run.seen===last.id)return;
   const next=combos.find(x=>x.id===run.id)?.steps.find(s=>!run.passed.includes(s.id));
   if(next?.id===last.stepId)setRun({...run,passed:[...run.passed,next.id],seen:last.id});
  },[last?.id]);
  const [expanded,setExpanded] = useState<string[]>([]);
  const [editing,setEditing] = useState('');
  const [drag,setDrag] = useState<{combo:string; step:string; over?:string}>();
  const [notice,setNotice] = useState('');
  useEffect(()=>{
    if (!notice) return;
    const timer = window.setTimeout(()=>setNotice(''),3000);
    return ()=>window.clearTimeout(timer);
  },[notice]);
  if (!active && !dialog && !notice) return null;
  const catalog = new Map(rows.map(r=>[actionKey({source:r.source,entryId:r.entry.id,actionId:r.action.id}),r]));
  const granted=grantedSteps(rows);
  const label = (step:ComboStep)=>{
    const row = catalog.get(actionKey(step));
    return row ? stepTitle(row) : step.label;
  };
  const matches = combos.filter(c=>comboMatches(query,[c.name,...c.steps.map(label)]));
  const toggle = (id:string)=>setExpanded(prev=>prev.includes(id) ? prev.filter(x=>x!==id) : [...prev,id]);
  const open = (id:string)=>setExpanded(prev=>prev.includes(id) ? prev : [...prev,id]);
  const update = (id:string, apply:(combo:ActionCombo)=>ActionCombo)=>
    change?.(prev=>prev.map(c=>c.id===id ? apply(c) : c));
  const selected = dialog && 'id' in dialog ? combos.find(c=>c.id===dialog.id) : undefined;
  const quick = dialog?.kind==='quick' ? catalog.get(dialog.key) : undefined;
  const add = (id:string,row:ActionRow)=>{
    const step = newStep(row);
    update(id,c=>({...c,steps:[...c.steps,step]}));
    open(id);
    return step.id;
  };

  return <>
    {!active && notice && !dialog && <div className="combo-notice" role="status">{notice}
      <button aria-label="Bildirimi kapat" onClick={()=>setNotice('')}><X size={14}/></button></div>}
    {active && <div className="combo-list">
      <p className="combo-hint">Adımları istediğin sırada tek tek kullan. Listeyi açmak kaynak harcamaz.</p>
      {!matches.length && <div className="desk-empty">
        <ListOrdered/><h3>{combos.length ? 'Eşleşen combo yok' : 'Henüz combo yok'}</h3>
        <p>{combos.length ? 'Combo, büyü veya aksiyon adıyla ara.' : 'Örneğin Calming Melody → Heal → Happy Melody'}</p>
        {change && !combos.length && <button onClick={()=>show({kind:'create'})}><Plus size={16}/>İlk comboyu oluştur</button>}
      </div>}
      {matches.map(combo=>{
        const isOpen = expanded.includes(combo.id);
        const edit = !!change && editing===combo.id;
        const steps = combo.steps;
        const guided=run?.id===combo.id?run:undefined;
        const current=guided&&steps.find(s=>!guided.passed.includes(s.id));
        const plan=isOpen?planCombo(combo,rows,sheet,guided?.passed,inputs):undefined;
        const reorder = (from:string,to:string)=>update(combo.id,c=>({...c,steps:moveStep(c.steps,from,to)}));
        return <article className="combo-card" key={combo.id} aria-label={combo.name}>
          <div className="combo-bar">
            <button className="combo-toggle" aria-expanded={isOpen} onClick={()=>toggle(combo.id)}>
              <ChevronRight size={19}/><span>{combo.name}</span><small>{steps.length} adım</small>
            </button>
            {change && <div className="combo-tools">
              {pin&&<button aria-label="Pin combo" aria-pressed={pins.includes('combo:'+combo.id)} onClick={()=>pin('combo:'+combo.id)}>★</button>}
              <button title="Adım ekle" onClick={()=>{open(combo.id);show({kind:'pick',id:combo.id})}}><Plus size={16}/>Adım</button>
              <button title={edit ? 'Düzenlemeyi bitir' : 'Sırala ve düzenle'} aria-pressed={edit}
                onClick={()=>{open(combo.id);setEditing(edit ? '' : combo.id)}}>
                {edit ? <Check size={16}/> : <Pencil size={15}/>}{edit ? 'Bitti' : 'Düzenle'}
              </button>
            </div>}
          </div>
          {!isOpen && steps.length>0 && <p className="combo-preview">{steps.map(label).join(' → ')}</p>}
          {isOpen && <>
            {plan&&steps.length>0&&!edit&&<div className="pp-combo">
            <small>Kalan tahmini maliyet · {plan.total||'0 AP'}</small>
            <small>Seçim yapılana kadar varsayılan değerler kullanılır. Zar ve hedef sonuçları dahil edilmez. Engellenen adımlar kaynak tüketmez.</small>
            {!guided?<button onClick={()=>setRun({id:combo.id,passed:[],skipped:[],seen:last?.id})}>Start Combo</button>:<>
             {current?<><b>Next · {label(current)}</b>
             <button onClick={()=>document.getElementById('combo-'+current.id)?.scrollIntoView({block:'center'})}>Next Step ↓</button>
             <button onClick={()=>setRun({...guided,passed:[...guided.passed,current.id],skipped:[...guided.skipped,current.id]})}>Skip Step</button></>:<b>Combo tamamlandı</b>}
             <button onClick={()=>setRun(undefined)}>Reset Progress</button>
            </>}
            </div>}
            {edit && <div className="combo-edit">
              <span>Sürükle veya oklarla sırala</span>
              <button onClick={()=>show({kind:'rename',id:combo.id})}>Adı değiştir</button>
              <button className="combo-danger" onClick={()=>show({kind:'delete',id:combo.id})}><Trash2 size={14}/>Sil</button>
            </div>}
            {!steps.length && <p>Bu liste boş. {change && 'Adım düğmesiyle aksiyon seç.'}</p>}
            <ol>{steps.map((step,index)=>{
              const row = catalog.get(actionKey(step));
              const grant = row ? undefined : granted(step);
              const name = label(step);
              const dragging = drag?.combo===combo.id && drag.step!==step.id;
              return <li id={'combo-'+step.id} data-current={current?.id===step.id} key={step.id} className={dragging && drag.over===step.id ? 'combo-over' : ''}
                onDragOver={e=>{if (edit && dragging) {e.preventDefault(); if (drag.over!==step.id) setDrag({...drag,over:step.id})}}}
                onDrop={e=>{if (edit && dragging) {e.preventDefault();reorder(drag.step,step.id)} setDrag(undefined)}}>
                <div className="combo-step">
                  {edit && <span className="combo-grip" draggable title="Sürükle"
                    onDragStart={e=>{e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',step.id);setDrag({combo:combo.id,step:step.id})}}
                    onDragEnd={()=>setDrag(undefined)}><GripVertical size={19}/></span>}
                  <b>{index+1}</b><div><small>{sourceLabels[row?.displaySource??step.source]}</small><h4>{name}</h4></div>
                  {edit && <div className="combo-tools">
                    <button title="Yukarı taşı" disabled={!index} onClick={()=>reorder(step.id,steps[index-1].id)}><ArrowUp size={16}/></button>
                    <button title="Aşağı taşı" disabled={index===steps.length-1} onClick={()=>reorder(step.id,steps[index+1].id)}><ArrowDown size={16}/></button>
                    <button title="Adımı çoğalt" onClick={()=>{
                      const duplicate = {...step,id:crypto.randomUUID()};
                      update(combo.id,c=>({...c,steps:c.steps.flatMap(s=>s.id===step.id ? [s,duplicate] : [s])}));
                    }}><Copy size={15}/></button>
                    <button title="Listeden çıkar" onClick={()=>update(combo.id,c=>({...c,steps:c.steps.filter(s=>s.id!==step.id)}))}><X size={16}/></button>
                  </div>}
                </div>
                {!edit&&plan&&<div className="pp-line"><small>{guided?.passed.includes(step.id)?guided.skipped.includes(step.id)?'Atlandı':'✓ Kullanıldı':plan.steps[index].cost+' · '+plan.steps[index].note}</small><small className="pp-blocked">{plan.steps[index].reason&&'Sırayla kullanılırsa · '+plan.steps[index].reason}</small></div>}
                <StepInputs.Provider value={{value:inputs[step.id]||{},update:v=>setInputs(prev=>({...prev,[step.id]:v}))}}>
                {(!guided||edit||current?.id===step.id)&& (row ? !edit && render(row,step.id)
                  : !grant ? <p className="combo-danger">Aksiyon silinmiş veya gizlenmiş.</p>
                  : !grant.matches.length ? <p className="combo-hint">Önce {grant.provider} kullan.</p>
                  : !edit && grant.matches.map(match=><div key={match.action.id}>
                      {grant.matches.length>1&&<strong>{match.entry.name}</strong>}
                      {render(match,step.id)}
                    </div>))}
                </StepInputs.Provider>
              </li>
            })}</ol>
          </>}
        </article>
      })}
    </div>}
    {dialog && change && <ComboModal key={dialog.kind} dialog={dialog} combo={selected} quick={quick}
      combos={combos} rows={rows} close={()=>show()} label={label}
      pick={row=>selected && add(selected.id,row)}
      undo={id=>{if(selected)update(selected.id,c=>({...c,steps:c.steps.filter(s=>s.id!==id)}))}}
      append={combo=>{
        if (!quick) return;
        add(combo.id,quick);
        setNotice(stepTitle(quick)+' → '+combo.name+' listesine eklendi.');
        show();
      }}
      confirm={name=>{
        if (dialog.kind==='delete') change(prev=>prev.filter(c=>c.id!==dialog.id));
        else if (dialog.kind==='rename') update(dialog.id,c=>({...c,name}));
        else {
          const combo = {id:crypto.randomUUID(),name,steps:quick ? [newStep(quick)] : []};
          change(prev=>[combo,...prev]);
          open(combo.id);
          if (quick) setNotice(stepTitle(quick)+' → '+name+' listesine eklendi.');
          else {show({kind:'pick',id:combo.id});return}
        }
        show();
      }}/>}
  </>;
}

function ComboModal({dialog,combo,combos,quick,rows,label,close,confirm,append,pick,undo}:{
  dialog:ComboDialog; combo?:ActionCombo; combos:ActionCombo[]; quick?:ActionRow; rows:ActionRow[];
  label:(step:ComboStep)=>string; close:()=>void; confirm:(name:string)=>void;
  append:(combo:ActionCombo)=>void; pick:(row:ActionRow)=>string | undefined; undo:(id:string)=>void;
}) {
  const [value,setValue] = useState(dialog.kind==='rename' ? combo?.name ?? '' : '');
  const [category,setCategory] = useState('All');
  const [added,setAdded] = useState<string[]>([]);
  const name = value.trim();
  const taken = combos.some(c=>c.id!==combo?.id && fold(c.name)===fold(name));
  const last = combo?.steps[combo.steps.length-1];
  const missing = ('id' in dialog && !combo) || (dialog.kind==='quick' && !quick);
  const choices = rows.filter(row=>(category==='All' || category===(row.displaySource??row.source)) &&
    comboMatches(value,[stepTitle(row),sourceLabels[row.displaySource??row.source]]));
  const targets = combos.filter(c=>comboMatches(value,[c.name]));
  const title = {create:'Yeni combo',quick:'Combo’ya ekle',pick:'Adım ekle',delete:'Combo silinsin mi?',rename:'Adı değiştir'}[dialog.kind];
  return <dialog className="studio-dialog combo-dialog" aria-label={title}
    ref={el=>{if(el && !el.open) el.showModal()}} onCancel={close}>
    <div className="combo-bar"><h2>{title}</h2><button aria-label="Kapat" onClick={close}><X size={17}/></button></div>
    {missing ? <p>Kayıt artık mevcut değil.</p> : dialog.kind==='pick' && combo ? <>
      <div className="combo-path" aria-live="polite">
        <b>{combo.name} · {combo.steps.length} adım</b>
        {last && <div>{combo.steps.length>3 && '… → '}{combo.steps.slice(-3).map(label).join(' → ')}</div>}
      </div>
      <label className="desk-search"><Search size={16}/><input autoFocus type="search" value={value}
        placeholder="Büyü, mod veya eşya ara…" aria-label="Aksiyon ara" onChange={e=>setValue(e.target.value)}/></label>
      <div className="combo-tools">{['All',...Object.keys(sourceLabels)].map(key=>
        <button key={key} aria-pressed={category===key} onClick={()=>setCategory(key)}>
          {key==='All' ? 'All' : sourceLabels[key as ActionRow['source']]}
        </button>)}</div>
      <div className="combo-options">
        {!choices.length && <p>Uygun aksiyon bulunamadı.</p>}
        {choices.map(row=>{
          const ref = {source:row.source,entryId:row.entry.id,actionId:row.action.id};
          const count = combo.steps.filter(s=>actionKey(s)===actionKey(ref)).length;
          return <button key={actionKey(ref)} onClick={()=>{const id=pick(row); if(id)setAdded(prev=>[...prev,id])}}>
            <span><small>{sourceLabels[row.displaySource??row.source]}</small>{stepTitle(row)}</span>
            {count>0 && <b>×{count}</b>}<Plus size={17}/>
          </button>
        })}
      </div>
      <footer>{last && added.length>0 && added[added.length-1]===last.id &&
        <button onClick={()=>{undo(last.id);setAdded(added.slice(0,-1))}}>Son eklemeyi geri al</button>}
        <button className="hero-btn" onClick={close}><Check size={16}/>Bitti</button></footer>
    </> : dialog.kind==='delete' ? <>
      <p>“{combo?.name}” listesi silinecek. Aksiyonlar ve diğer combolar korunur.</p>
      <footer><button onClick={close}>Vazgeç</button><button className="combo-danger" onClick={()=>confirm('')}>Combo’yu sil</button></footer>
    </> : <>
      {quick && <b>{stepTitle(quick)}</b>}
      <form onSubmit={e=>{e.preventDefault(); if(name && !taken) confirm(name)}}>
        <input autoFocus aria-label="Combo adı" maxLength={80} placeholder={quick && combos.length ? 'Combo ara veya yeni ad yaz…' : 'Combo adı'} value={value} onChange={e=>setValue(e.target.value)}/>
        <button className="hero-btn" disabled={!name || taken}>{dialog.kind==='rename' ? 'Uygula' : quick ? 'Oluştur ve ekle' : 'Oluştur'}</button>
      </form>
      {!quick && taken && <p>Bu ad zaten kullanılıyor.</p>}
      {quick && !!combos.length && <div className="combo-options">
        {targets.map(c=><button key={c.id} onClick={()=>append(c)}>
          <span>{c.name}<small>{c.steps.length} adım</small></span><Plus size={17}/>
        </button>)}
      </div>}
    </>}
  </dialog>;
}
