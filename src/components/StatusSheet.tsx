import {useEffect,useRef,useState,type CSSProperties,type ReactNode} from 'react';
import {BookOpen,ClipboardPaste,FilePlus,ChevronDown,Clock3,Shield,Plus,RotateCcw,X,FolderCog} from 'lucide-react';
import type {CharacterEntryFolder as Folder,CharacterStatus} from '../types/character';
import {categoryName,hasCustomStatusColor,isFixedStatusCategory,statusColor,unassignedStatus} from '../lib/statusCategories';
import {StatusAdd} from './StatusLibrary';
import './statusSheet.css';

export function StatusAdder({folder,close,apply,blank,importText}:{
  folder?:Folder;close:()=>void;apply:(entry:CharacterStatus)=>void;blank:()=>void;importText:(raw:string)=>Promise<void>;
}){
 const [tab,select]=useState('library'),[raw,text]=useState(''),[error,fail]=useState(''),[busy,wait]=useState(false);
 const dialog=useRef<HTMLElement>(null);
 useEffect(()=>{
   const anchor=document.activeElement;
   dialog.current?.querySelector('input')?.focus();
   return ()=>{if(anchor instanceof HTMLElement)anchor.focus()};
 },[]);
 const paste=async()=>{
   try {const content=await navigator.clipboard.readText();text(content);fail(content.trim()?'':'Pano boş.')}
   catch{fail('Pano okunamadı. JSON metnini doğrudan kutuya yapıştırabilirsin.')}
 };
 const load=async()=>{
   wait(true);fail('');
   try{await importText(raw);close()}
   catch(err){fail(err instanceof Error?err.message:'Import failed.');wait(false)}
 };
 return <div className="st-overlay" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)close()}} onKeyDown={e=>{
   if(e.key==='Escape'&&!busy){e.stopPropagation();close()}
   if(e.key==='Tab'){
     const items=dialog.current?.querySelectorAll<HTMLElement>('button:enabled,input:enabled,textarea:enabled,select:enabled');
     if(!items?.length)return;
     const first=items[0],last=items[items.length-1];
     if(e.shiftKey&&e.target===first){e.preventDefault();last.focus()}
     if(!e.shiftKey&&e.target===last){e.preventDefault();first.focus()}
   }
 }}>
  <section ref={dialog} className="st-add" role="dialog" aria-modal="true" aria-label="Add Status">
    <header><h3>Add Status</h3><span>{folder?.name||'Main'}</span><button aria-label="Close" disabled={busy} onClick={close}><X size={18}/></button></header>
    <nav>
      <button disabled={busy} aria-pressed={tab==='library'} onClick={()=>select('library')}><BookOpen size={16}/>Library</button>
      <button disabled={busy} aria-pressed={tab==='clipboard'} onClick={()=>select('clipboard')}><ClipboardPaste size={16}/>Clipboard</button>
      <button disabled={busy} aria-pressed={tab==='blank'} onClick={()=>select('blank')}><FilePlus size={16}/>Blank</button>
    </nav>
    {tab==='library'&&<StatusAdd add={apply}/>}
    {tab==='clipboard'&&<div className="st-import">
      <div><button disabled={busy} onClick={paste}>Paste from clipboard</button>
       <label>JSON file<input type="file" disabled={busy} accept=".json,application/json" onChange={async e=>{
         const file=e.target.files?.[0];if(file)try{text(await file.text());fail('')}catch{fail('Dosya okunamadı.')}
       }}/></label>
      </div>
      <textarea aria-label="Status JSON" disabled={busy} rows={7} value={raw} placeholder="Paste exported status JSON…" onChange={e=>{text(e.target.value);fail('')}}/>
      {error&&<p role="alert">{error}</p>}
      <button className="hero-btn" disabled={!raw.trim()||busy} onClick={load}>Import Status</button>
    </div>}
    {tab==='blank'&&<div className="st-blank"><FilePlus size={28}/><h4>Boş statü</h4>
      <p>Adı, süreyi ve etkileri karakter kartında düzenle.</p>
      <button className="hero-btn" onClick={blank}><Plus size={16}/>Add Blank Status</button>
    </div>}
  </section>
 </div>
}

export function StatusCategories({roots,add,update,remove}:{
 roots:Folder[];add:(name:string,color:string)=>void;update:(id:string,patch:Partial<Folder>)=>void;remove:(id:string)=>void;
}){
 const [name,setName]=useState(''),[color,setColor]=useState('#91a7ed');
 const custom=roots.filter(f=>!isFixedStatusCategory(f));
 const valid=(value:string,id?:string)=>value.trim()&&!roots.concat(unassignedStatus).some(f=>f.id!==id&&f.name.toLowerCase()===categoryName(value).toLowerCase());
 return <details className="st-categories">
   <summary><FolderCog size={15}/>Manage categories</summary>
   <div className="st-custom">
    {custom.map(f=><div key={f.id}>
      <input aria-label={'Color '+f.name} type="color" value={f.color} onChange={e=>update(f.id,{color:e.target.value})}/>
      <input aria-label={'Rename '+f.name} defaultValue={f.name} onBlur={e=>{
        const value=e.target.value.trim();
        if(valid(value,f.id))update(f.id,{name:value});else e.target.value=f.name
      }} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/>
      <button onClick={()=>update(f.id,{hidden:!f.hidden})}>{f.hidden?'Show':'Hide'}</button>
      <button aria-label={'Delete category '+f.name} onClick={()=>{if(window.confirm('Bu kategorideki statüler Uncategorised bölümüne taşınacak. Kategori silinsin mi?'))remove(f.id)}}><X size={16}/></button>
    </div>)}
    <div><input type="color" aria-label="New category color" value={color} onChange={e=>setColor(e.target.value)}/>
      <input placeholder="New category" aria-label="New category" value={name} onChange={e=>setName(e.target.value)}/>
      <button disabled={!valid(name)} onClick={()=>{add(name.trim(),color);setName('')}}><Plus size={14}/>Add Category</button>
    </div>
   </div>
 </details>
}

export function StatusAppearance({status,category,roots,patch,editable}:{
 status:CharacterStatus;category:Folder;roots:Folder[];patch:(change:Partial<CharacterStatus>)=>void;editable:boolean;
}){
 const custom=hasCustomStatusColor(status,category);
 const color=statusColor(status,category);
 return <>
   <label>Category<select aria-label="Category" disabled={!editable} value={category.id} onChange={e=>patch({
      folderId:e.target.value===unassignedStatus.id?null:e.target.value,customColor:custom,
      ...(status.linkedStatusSourceType?{categoryOverride:true}:{})
   })}>{[...roots,unassignedStatus].map(folder=><option key={folder.id} value={folder.id}>{folder.name}</option>)}</select></label>
   <div className="st-color"><span>Color · {custom?'Custom':'Category'}</span><div>
     <input aria-label="Status color" disabled={!editable} type="color" value={color} onChange={e=>patch({color:e.target.value,customColor:true})}/>
     <code>{color.toUpperCase()}</code>
     <button disabled={!editable||!custom} onClick={()=>patch({customColor:false,color:''})} title="Use category color"><RotateCcw size={14}/>Default’a dön</button>
   </div></div>
 </>
}

type Panel='Details'|'Effects'|'Actions'|'Advanced'|'More';
export function StatusCard({status:s,category,duration,locked,editable,active,toggle,open,expand,children}:{
 status:CharacterStatus;category:Folder;duration:string;locked:boolean;editable:boolean;active:boolean;toggle:()=>void;
 open:boolean;expand:()=>void;children:(panel:Panel)=>ReactNode;
}){
 const [panel,select]=useState<Panel>('Details');
 const count=(p:Panel)=>p==='Effects'?s.effects?.length:p==='Actions'?s.actions?.length:undefined;
 const notes=[s.turnDamage?s.turnDamage+' / tur':'',s.rollModifier?'Zar '+(s.rollModifier>0?'+':'')+s.rollModifier:'',
   s.effects?.length?s.effects.length+' effect':'',s.actions?.length?s.actions.length+' action':'',
   s.linkedStatusSourceType||s.scriptSourceConditionId?'Linked':'',s.hidden&&editable?'Hidden':''].filter(Boolean);
 return <article className="st-card" id={'status-'+s.id} style={{'--st':statusColor(s,category)} as CSSProperties} data-active={active}>
   <header>
    <button className="st-toggle" disabled={!editable||locked} aria-label={'Active '+s.name} aria-pressed={active} title={locked?'Işın tur sonunda söner':active?'Active':'Inactive'} onClick={toggle}><Shield size={16}/>{active?'Active':'Off'}</button>
    <button className="st-summary" aria-expanded={open} onClick={expand} aria-label={(editable?'Edit ':'View ')+s.name}>
      <span className="st-identity"><strong>{s.name||'Unnamed Status'}</strong>
        <small><i style={{background:category.color}}/>{category.name}{notes.length?' · '+notes.join(' · '):''}</small>
      </span>
      <span className="st-duration"><Clock3 size={14}/>{duration}</span><ChevronDown size={17}/>
    </button>
   </header>
   {open&&<div className="st-editor">
     <nav>{(['Details','Effects','Actions','Advanced','More'] as const).map(p=><button key={p} aria-label={p} aria-pressed={panel===p} onClick={()=>select(p)}>
        {p}{!!count(p)&&<small>{count(p)}</small>}
     </button>)}</nav>
     {children(panel)}
   </div>}
 </article>
}
