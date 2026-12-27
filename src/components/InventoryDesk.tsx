import {useState,useEffect,useRef,type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {Plus,Search,Settings2,Ellipsis,Star,Pencil,ChevronDown,ArrowRightLeft,Upload,Package,Shield,Swords,FlaskConical,KeyRound,Hammer,X,Coins,Check} from 'lucide-react';
import type {CharacterData,CharacterInventoryItem as Item,CharacterAction as Action,CharacterEntryFolder as Folder} from '../types/character';
import {actionHealth,itemDependencies,slotUsage,remapItem} from '../lib/inventoryChecks';
import {canEquip,coreFolder,pathOf,roots,slots,slotFor,destination} from '../lib/inventoryFolders';
import {boundSword} from '../lib/gearActions';
import {copyHomebrewObject} from '../lib/homebrewEntries';
import {previewAction,weaponChoices,readBlueprint,type Target} from '../lib/actionBlueprint';
import {buildRecipe,inventoryRecipes,previewCraft,type Recipe} from '../lib/inventoryCraft';
import './inventory.css';
type Money=NonNullable<CharacterData['economy']>;
type Props={
 data:Partial<CharacterData>;items:Item[];folders:Folder[];edit:boolean;immune:boolean;
 folder:string|null;go:(id:string|null)=>void;visible:(id?:string|null)=>boolean;
 config?:typeof slots;choices:Target[];values:Record<string,number>;
 change:(id:string,fn:(item:Item)=>Item)=>void;set:(fn:(items:Item[])=>Item[])=>void;
 setFolders:(next:Folder[])=>void;
 load:(raw:string,folder:string,blueprint:boolean)=>Promise<void>;
 play:(item:Item,a:Action)=>ReactNode;
 craft:(recipe:Recipe,quantity:number)=>Promise<boolean|undefined>;craftBusy:boolean;
 menu:(item:Item)=>ReactNode;tools:(item:Item,tab:string)=>ReactNode;
 library:()=>void;money:Money;pay:(next:Money)=>void;
 testing:boolean;
};
const rarity=['common','uncommon','rare','epic','legendary','mythical','unique'] as const;
const icons=[Swords,FlaskConical,Hammer,KeyRound,Package];
const tabs=['General','Properties','Effects','Actions','Resources','Advanced'];
const text=(v:string)=>v.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i');
const num=(value:string)=>Math.max(0,Math.min(Number.MAX_SAFE_INTEGER,Math.trunc(Number(value)||0)));
export function Modal({name,close,children}:{name:string;close:()=>void;children:ReactNode}){
 const ref=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  const prev=document.activeElement;ref.current?.focus();
  const old=document.body.style.overflow;document.body.style.overflow='hidden';
  return ()=>{document.body.style.overflow=old;if(prev instanceof HTMLElement)prev.focus()};
 },[]);
 return createPortal(<div className="iv iv-overlay" onKeyDown={e=>{
   if(e.key==='Escape'&&!e.defaultPrevented){e.stopPropagation();close()}
   if(e.key==='Tab'){
    const all=ref.current?.querySelectorAll<HTMLElement>('button:enabled,input:enabled:not([type=hidden]),textarea:enabled,select:enabled');
    if(!all?.length)return;
    if(e.shiftKey&&document.activeElement===all[0]){e.preventDefault();all[all.length-1].focus()}
    else if(!e.shiftKey&&document.activeElement===all[all.length-1]){e.preventDefault();all[0].focus()}
   }
 }}><div role="dialog" ref={ref} aria-label={name} aria-modal="true" tabIndex={-1} className="iv-window">
 <div className="iv-head"><h3>{name}</h3><button onClick={close} aria-label="Close"><X size={17}/></button></div>
 <div className="iv-pane">{children}</div></div></div>,document.body)
}
function Economy({money,pay,items,edit,change,values}:Props){
 const [form,show]=useState(''),[amount,setAmount]=useState(''),[name,setName]=useState(''),[from,start]=useState('gold'),[to,end]=useState('');
 const accounts=money.accounts||[];
 const all=[{id:'gold',name:'Gold',amount:money.gold,kind:'cash'},...accounts,...items.filter(i=>i.accountKind).map(i=>({id:i.id,name:i.name==='Gold'?'Gold (legacy)':i.name,amount:i.quantity,kind:i.accountKind}))];
 const open=(s:string,id='gold')=>{show(s);setAmount('');setName('');start(id);end(all.find(a=>a.id!==id)?.id||'')};
 const a=all.find(x=>x.id===from),b=all.find(x=>x.id===to),n=Number(amount);
 const adding=form==='Account'||form==='Investment';
 const transfer=form==='Transfer';
 const allowed=!!a&&Number.isSafeInteger(n)&&(adding?n>=0&&!!name.trim():n>0&&(form==='Income'||n<=a.amount))&&(!transfer||!!b&&from!==to)&&Number.isSafeInteger((transfer?b?.amount||0:form==='Income'?a.amount:0)+n);
 const apply=()=>{
  if(!edit||!allowed)return;
  if(adding)pay({...money,accounts:[...accounts,{id:crypto.randomUUID(),name:name.trim(),kind:form==='Account'?'account':'investment',amount:n}]});
  else{
   const delta=(id:string)=>id===from?(form==='Income'?n:-n):transfer&&id===to?n:0;
   for(const i of items)if(i.accountKind&&delta(i.id))change(i.id,old=>({...old,quantity:old.quantity+delta(i.id)}));
   pay({gold:money.gold+delta('gold'),accounts:accounts.map(x=>({...x,amount:x.amount+delta(x.id)}))});
  }
  show('');
 };
 const options=all.map(x=><option key={x.id} value={x.id}>{x.name} · {x.amount}</option>);
 return <div className="iv-money">{['cash','account','investment'].map((kind,i)=><section className="iv-box" key={kind}>
 <div className="iv-head"><h3>{['Gold','Accounts','Investments'][i]}</h3>{edit&&i>0&&<button onClick={()=>open(i===1?'Account':'Investment')}><Plus size={14}/> Add {i===1?'Account':'Investment'}</button>}</div>
 {all.filter(x=>x.kind===kind).map(x=><div className="iv-balance" key={x.id}><div>{i>0&&<strong>{x.name}</strong>}<b><Coins size={17}/>{!i&&edit?<input type="number" aria-label="Gold" value={money.gold} onFocus={e=>e.target.select()} onChange={e=>pay({...money,gold:Number(e.target.value)||0})}/>:x.amount.toLocaleString('tr-TR')}</b>{!i&&<small>With bonuses · {values.gold??x.amount} Gold</small>}</div>
 {edit&&<div className="iv-row"><button onClick={()=>open('Income',x.id)}>+ Income</button><button onClick={()=>open('Expense',x.id)}>− Expense</button><button disabled={all.length<2} onClick={()=>open('Transfer',x.id)}><ArrowRightLeft size={14}/> Transfer</button></div>}</div>)}
 {!all.some(x=>x.kind===kind)&&<small>No entries yet.</small>}</section>)}
 {form&&<Modal name={form} close={()=>show('')}><div className="iv-stack">
 {adding?<label>Name<input value={name} onChange={e=>setName(e.target.value)}/></label>:<label>{transfer?'From':'Balance'}<select value={from} onChange={e=>start(e.target.value)}>{options}</select></label>}
 {transfer&&<label>To<select value={to} onChange={e=>end(e.target.value)}>{options}</select></label>}
 <label>{adding?'Opening balance':'Amount'}<input type="number" min={adding?0:1} value={amount} onChange={e=>setAmount(e.target.value)}/></label>
 {amount&&!allowed&&<small className="iv-warn">Check the amount, balance and destination.</small>}
 <button className="iv-main" disabled={!allowed} onClick={apply}>Confirm</button></div></Modal>}
 </div>
}
function RecipeForm({item,items,add}:{item:Item;items:Item[];add:(action:Action)=>void}){
 const [open,show]=useState(false),[rows,setRows]=useState([{id:'',amount:'1'}]),[output,setOutput]=useState('1');
 const [error,fail]=useState('');
 if(!open)return <button onClick={()=>show(true)}><Hammer size={14}/> Add Craft Recipe</button>;
 const materials=items.filter(i=>i.id!==item.id&&!i.accountKind);
 const update=(at:number,patch:Partial<typeof rows[number]>)=>setRows(rows.map((row,i)=>at===i?{...row,...patch}:row));
 const save=()=>{
   try{
     const costs=rows.map(row=>{
       const material=materials.find(m=>m.id===row.id);
       if(!material)throw Error('Her satır için bir malzeme seç.');
       return {item:material,amount:Number(row.amount)};
     });
     add(buildRecipe(item,costs,Number(output)));
     setRows([{id:'',amount:'1'}]);setOutput('1');show(false);fail('');
   }catch(e){fail((e as Error).message)}
 };
 return <div className="iv-box iv-stack">
   <strong>Craft Recipe</strong>
   <small>Bir üretim için gereken malzemeler · Tool Discipline otomatik uygulanır.</small>
   {rows.map((row,j)=><div key={j} className="iv-recipe-row">
     <select aria-label={'Material '+(j+1)} value={row.id} onChange={e=>update(j,{id:e.target.value})}>
       <option value="">Malzeme seç</option>
       {materials.map(m=><option key={m.id} value={m.id} disabled={rows.some(r=>r!==row&&r.id===m.id)}>{m.name} · {m.quantity}</option>)}
     </select>
     <input aria-label={'Material quantity '+(j+1)} type="number" min="1" value={row.amount} onChange={e=>update(j,{amount:e.target.value})}/>
     <button aria-label="Remove material" disabled={rows.length===1} onClick={()=>setRows(rows.filter(r=>r!==row))}><X size={14}/></button>
   </div>)}
   <div className="iv-row"><button disabled={rows.length>=materials.length} onClick={()=>setRows([...rows,{id:'',amount:'1'}])}>+ Material</button>
     <ArrowRightLeft size={14}/><strong>{item.name}</strong>
     <input className="iv-yield" aria-label="Output quantity" type="number" min="1" value={output} onChange={e=>setOutput(e.target.value)}/>
   </div>
   {error&&<small role="alert" className="iv-warn">{error}</small>}
   <div className="iv-row"><button className="iv-main" onClick={save}>Save Recipe</button><button onClick={()=>{show(false);fail('')}}>Cancel</button></div>
 </div>;
}

export function InventoryDesk(p:Props){
 const {items,folders,folder,edit,go,choices}=p;
 const [q,search]=useState(''),[filter,choose]=useState('All'),[sort,order]=useState('Manual'),[level,rank]=useState('');
 const [capacity,toggleCapacity]=useState(false);
 const [open,expand]=useState(''),[menu,more]=useState(''),[select,mark]=useState<string[]>([]),[bulk,multi]=useState(false);
 const [dialog,show]=useState(''),[id,pick]=useState(''),[tab,switchTo]=useState('General');
 const [dest,target]=useState(''),[raw,input]=useState(''),[error,fail]=useState(''),[busy,lock]=useState(false);
 const [sub,label]=useState(''),[review,preview]=useState<{name:string;issues:string[];blueprint:boolean}>();
 const [dropping,drop]=useState<string[]>([]);
 const [batch,setBatch]=useState<{product:string;recipe:string;units:string}>();
 const [receipt,setReceipt]=useState<{product:string;summary:string}>();
 useEffect(()=>{
   if(!receipt)return;
   const timer=setTimeout(()=>setReceipt(undefined),4500);
   return ()=>clearTimeout(timer);
 },[receipt]);
 useEffect(()=>{setBatch(undefined);setReceipt(undefined)},[folder,p.testing]);
 const recipes=inventoryRecipes(edit?choices:choices.filter(t=>!t.gear||!t.gear.hidden&&p.visible(t.gear.folderId)));
 const main=roots.map(r=>folders.find(f=>!f.parentId&&f.name===r.name)).filter((f):f is Folder=>!!f);
 const path=(i:Item)=>pathOf(folders,i.folderId);
 const root=pathOf(folders,folder)[0];
 const list=items.filter(i=>p.visible(i.folderId));
 const children=folders.filter(f=>root&&f.parentId&&pathOf(folders,f.id)[0]===root&&p.visible(f.id));
 const count=(f:Folder)=>list.filter(i=>path(i).includes(f)).length;
 const inFolder=list.filter(i=>!folder||path(i).some(f=>f.id===folder));
 const item=items.find(i=>i.id===id);
 const bound=(i:Item)=>boundSword(i,p.immune)||!!(i.bound&&i.equipped);
 const change=(i:Item,patch:Partial<Item>)=>p.change(i.id,o=>({...o,...patch}));
 const usage=slotUsage(items,folders,p.config),over=usage.filter(x=>x.over);
 const names=(i:Item)=>path(i).map(f=>f.name).join(' / ');
 const filters:Record<string,(i:Item)=>boolean>={
  All:()=>true,Equipped:i=>!!i.equipped,Usable:i=>!!i.actions?.some(a=>{try{return !['inspiration','mist','sibbir','rearArmor'].includes(a.mechanic||'')&&!previewAction(i,weaponChoices(a,choices),choices,p.data.inCombat).reason}catch{return false}}),Passive:i=>!!(i.effects?.length||i.grantedTraits?.length),
  Craftable:i=>recipes.has(i.id),Magical:i=>!!i.magical,Empty:i=>!i.quantity,Favorites:i=>!!i.favorite
 };
 const found=inFolder.filter(i=>filters[filter](i)&&(!level||level===i.rarity||level==='common'&&!i.rarity)&&text(q).split(/\s+/).every(word=>text([i.name,i.description,names(i),i.slot,...i.itemTags||[],...i.grantedTraits||[],JSON.stringify([i.effects,i.actions],(k,v)=>/^(id|homebrewImageUrl|homebrewImageThumbUrl)$/.test(k)?undefined:v)].join(' ')).includes(word)));
 if(sort!=='Manual')found.sort((a,b)=>sort==='Rarity'?rarity.indexOf(b.rarity||'common')-rarity.indexOf(a.rarity||'common'):sort==='Quantity'?b.quantity-a.quantity:sort==='Name'?a.name.localeCompare(b.name):names(a).localeCompare(names(b)));
 const changeFolder=(v:string|null)=>{go(v);expand('');more('');mark([]);choose('All');search('');rank('')};
 const folderOptions=folders.map(f=><option key={f.id} value={f.id}>{pathOf(folders,f.id).map(v=>v.name).join(' / ')}</option>);
 const reset=()=>{show('');fail('');more('');preview(undefined);input('');label('')};
 const start=(name:string)=>{reset();target(folder||destination(folders,'Unimportant')||'');show(name)};
 const editItem=(i:Item)=>{pick(i.id);switchTo('General');start('Edit Item')};
 const add=(i:Item)=>{p.set(old=>[...old,i]);changeFolder(i.folderId||null);editItem(i)};
 const blank=()=>add({id:crypto.randomUUID(),name:'New Item',description:'',quantity:1,status:'unequipped',rarity:'common',equipped:false,folderId:dest,macros:[],actions:[],effects:[]});
 const inspect=(s:string)=>{
   input(s);fail('');preview(undefined);if(!s.trim())return;
   try{
    if(s.length>600000)throw Error('File too large');
    const obj=JSON.parse(s);
    if(obj.schema==='inoraxium-character-entry'){
     const i=obj.entry as Item;
     if(obj.version!==1||obj.kind!=='item'||typeof i?.name!=='string'||i.actions&&!Array.isArray(i.actions)||i.itemTags&&(!Array.isArray(i.itemTags)||i.itemTags.some(t=>typeof t!=='string'))||i.magazine&&(!i.magazine.loaded||typeof i.magazine.loaded!=='object')||i.quantity!=null&&(!Number.isSafeInteger(i.quantity)||i.quantity<0))throw Error('Invalid item export');
     if(!folder&&obj.folderName){const f=folders.find(v=>v.name===obj.folderName);if(f)target(f.id)}
     const available=[...choices.filter(t=>t.id!==i.id),{kind:'item' as const,id:i.id,name:i.name,base:i.quantity||1,value:i.quantity||1}];
     const issues=(i.actions||[]).flatMap(a=>{const h=actionHealth(i,a,available);return h.state==='Broken'?[a.name+' · '+h.note]:[]});
     preview({name:i.name+' × '+(i.quantity??1)+' · '+(i.actions?.length||0)+' actions',issues,blueprint:false});
    }else{
      const b=readBlueprint(s);if(b.type!=='item')throw Error('Choose an item JSON file');
      preview({name:b.name+' × '+b.quantity+' · '+b.actions.length+' actions',issues:[],blueprint:true});
    }
   }catch(e){fail(e instanceof Error?e.message:'Invalid JSON')}
 };
 const confirmImport=async()=>{
  if(!review||busy)return;
  lock(true);try{await p.load(raw,dest,review.blueprint);changeFolder(dest);reset()}catch(e){fail((e as Error).message)}finally{lock(false)}
 };
 const ask=(ids:string[])=>{drop(ids);start('Delete items')};
 const dependencies=dialog==='Delete items'?itemDependencies(p.data,new Set(dropping)):[];
 const selection=found.filter(i=>select.includes(i.id)).map(i=>i.id);
 const restricted=items.some(i=>dropping.includes(i.id)&&(bound(i)||i.accountKind&&i.quantity>0));
 return <div className="iv">
 <div className="iv-head"><h3>Inventory <small>{list.length}</small></h3><div className="iv-row">
 {edit&&<button className="iv-main" onClick={()=>{if(folder==='__economy')go(null);start('Add Item');if(folder==='__economy')target(destination(folders,'Unimportant')!)}}><Plus size={16}/> Add Item</button>}
 <button aria-label="Manage Categories" title="Manage Categories" onClick={()=>{start('Manage Categories');target(root?.id||main[0].id)}}><Settings2 size={16}/></button>
 </div></div>
 <div className="iv-tabs">
 <button aria-pressed={!folder} onClick={()=>changeFolder(null)}>Main <small>{list.length}</small></button>
 <button aria-pressed={folder==='__economy'} onClick={()=>changeFolder('__economy')}>Economy</button>
 {[...main,...folders.filter(f=>!f.parentId&&!main.includes(f))].filter(f=>p.visible(f.id)).map(f=><button key={f.id} aria-label={f.name} aria-pressed={f===root} onClick={()=>changeFolder(f.id)}>{f.name} <small>{count(f)}</small></button>)}
 </div>
 {folder==='__economy'?<Economy {...p}/>:<>
 {root&&!!children.length&&<div className="iv-tabs iv-secondary iv-scroll"><button aria-pressed={folder===root.id} onClick={()=>changeFolder(root.id)}>All</button>
 {children.map(f=><button key={f.id} aria-pressed={folder===f.id} onClick={()=>changeFolder(f.id)}>{pathOf(folders,f.id).slice(1).map(s=>s.name).join(' / ')} <small>{count(f)}</small></button>)}</div>}
 {(root?.name==='Equipment'||!!over.length)&&<div className="iv-row iv-slots"><button className="iv-caps" aria-expanded={capacity} onClick={()=>toggleCapacity(!capacity)}>Slots · {usage.reduce((n,s)=>n+s.used,0)} equipped <ChevronDown size={13}/></button>{(root?.name==='Equipment'?usage:over).map(s=><span className={s.over?'iv-warn':capacity?'':'iv-collapse'} key={s.name}>{s.name} {s.used}/{s.limit??'∞'}{s.over?' · Over limit':''}</span>)}</div>}
 <div className="iv-find"><label><Search size={15}/><input aria-label="Search inventory" placeholder="Search items, actions, tags…" value={q} onChange={e=>search(e.target.value)}/></label>
 <select aria-label="Rarity" value={level} onChange={e=>rank(e.target.value)}><option value="">All rarities</option>{rarity.map(v=><option key={v}>{v}</option>)}</select>
 <select aria-label="Sort" value={sort} onChange={e=>order(e.target.value)}>{['Manual','Name','Rarity','Quantity','Category'].map(v=><option key={v}>{v}</option>)}</select>
 {edit&&<button aria-pressed={bulk} onClick={()=>{multi(!bulk);mark([])}}><Check size={14}/> Select</button>}</div>
 <div className="iv-tabs iv-secondary iv-scroll">{Object.keys(filters).map(k=><button key={k} aria-pressed={filter===k} onClick={()=>choose(k)}>{k} <small>{inFolder.filter(filters[k]).length}</small></button>)}</div>
 {bulk&&edit&&<div className="iv-row iv-box"><button onClick={()=>mark(found.map(i=>i.id))}>Select all ({found.length})</button><button disabled={!selection.length} onClick={()=>start('Move items')}>Move {selection.length}</button><button disabled={!selection.length} onClick={()=>ask(selection)}>Delete</button></div>}
 {p.testing&&<p className="iv-warn">Play · Test Mode</p>}
 {!found.length&&<div className="iv-box">No items found.</div>}
 {found.map((i,index)=>{
   const parents=path(i),Icon=icons[main.indexOf(parents[0])]||Package;
   const expanded=i.id===open,locked=bound(i),can=canEquip(i,folders);
   const actions=i.actions||[],effects=i.effects||[];
   const health=actions.map(a=>actionHealth(i,a,choices,p.values));
   const priority=['Broken','Manual','Partial','Automated'].find(s=>health.some(h=>h.state===s));
   const move=(d:number)=>p.set(old=>{const j=old.indexOf(i),k=old.indexOf(found[index+d]);if(j<0||k<0)return old;const next=[...old];[next[j],next[k]]=[next[k],next[j]];return next});
   const toggle=()=>{expand(expanded?'':i.id);more('')};
   const amount=(n:number)=>change(i,{quantity:n});
   const routes=recipes.get(i.id)||[];
   const current=batch?.product===i.id&&routes.some(r=>r.key===batch.recipe)?batch:undefined;
   const recipe=current?routes.find(r=>r.key===current.recipe):routes[0];
   const units=current?Number(current.units):Math.max(1,recipe?.action.spend?.min??1);
   const preview=recipe&&edit?previewCraft(recipe,choices,!!p.data.inCombat,units):undefined;
   const cost=preview?.costs.map(c=>c.amount+' '+c.name).join(' · ');
   const chooseRecipe=(r:Recipe)=>setBatch({product:i.id,recipe:r.key,units:String(Math.max(1,r.action.spend?.min??1))});
   const make=async()=>{
     if(!recipe||!preview||preview.reason||p.craftBusy||!edit)return;
     if(await p.craft(recipe,units)){
       setBatch(undefined);
       setReceipt({product:i.id,summary:[(p.testing?'Test · ':'')+'+'+preview.output+' '+i.name,...preview.costs.map(c=>'−'+c.amount+' '+c.name)].join(' · ')});
     }
   };
   return <article key={i.id} id={'inventory-item-'+i.id} className={'iv-item '+(i.equipped?'iv-on ':'')+(i.rarity||'common')}>
    <div className="iv-card">
     {bulk&&edit&&<input type="checkbox" aria-label={'Select '+i.name} checked={select.includes(i.id)} onChange={e=>mark(e.target.checked?[...select,i.id]:select.filter(x=>x!==i.id))}/>}
     <button className="iv-title" aria-expanded={expanded} onClick={toggle}>
       <span className="iv-icon"><Icon size={18}/></span><span><strong>{i.name||'Untitled item'}</strong>
       <small>{[names(i),i.accountKind?'Economy':'',actions.length?actions.length+' action'+(actions.length===1?'':'s'):'',effects.length?effects.length+' effects':''].filter(Boolean).join(' · ')}</small>
       <span className="iv-meta"><b>{i.rarity||'common'}</b>{priority&&<span data-state={priority}>{priority}</span>}{locked&&'Bound'}{i.equipped&&slotFor(i,folders)}</span></span>
     </button>
     <div className="iv-controls">
      {routes.length>0&&<div className="iv-craft">
       <button aria-label={'Craft '+i.name} disabled={!edit||p.craftBusy||routes.length===1&&!current&&!!preview?.reason}
         title={!edit?'Karakter düzenleme yetkisi gerekli':current?'Üretim panelini kapat':routes.length>1?'Tarif seç':preview?.reason||cost||'Craft'}
         onClick={()=>current?setBatch(undefined):routes.length>1?chooseRecipe(routes[0]):void make()}><Hammer size={14}/> Craft</button>
       {edit&&<button aria-label={'Craft options '+i.name} aria-expanded={!!current} title="Tarif ve toplu üretim"
         onClick={()=>current?setBatch(undefined):chooseRecipe(routes[0])}><ChevronDown size={14}/></button>}
      </div>}
      {can&&<button aria-pressed={!!i.equipped} disabled={!edit||locked||!i.quantity&&!i.equipped} onClick={()=>change(i,{equipped:!i.equipped,status:i.equipped?'unequipped':'equipped'})}><Shield size={13}/>{i.equipped?'Equipped':'Equip'}</button>}
      {actions.length>0&&<button onClick={toggle}>{expanded?'Close':actions.some(a=>a.category==='Attack'||/^attack$/i.test(a.name))?'Attack':'Use'}<ChevronDown size={13}/></button>}
      <div className="iv-qty">{edit&&!i.accountKind&&<button aria-label={'Decrease '+i.name} disabled={locked||!i.quantity} onClick={()=>amount(i.quantity-1)}>−</button>}
      <input aria-label={'Quantity '+i.name} value={i.quantity} onFocus={e=>e.target.select()} disabled={locked||!edit||!!i.accountKind} type="number" min="0" onChange={e=>amount(num(e.target.value))}/>
      {edit&&!i.accountKind&&<button aria-label={'Increase '+i.name} disabled={locked} onClick={()=>amount(num(String(i.quantity+1)))}>+</button>}</div>
      {edit&&<><button aria-label={'Favorite '+i.name} aria-pressed={!!i.favorite} onClick={()=>change(i,{favorite:!i.favorite})}><Star size={14} fill={i.favorite?'currentColor':'none'}/></button>
      <button aria-label={'Edit '+i.name} onClick={()=>editItem(i)}><Pencil size={14}/></button></>}
      <button aria-label={'More '+i.name} aria-expanded={menu===i.id} onClick={()=>more(menu===i.id?'':i.id)}><Ellipsis size={16}/></button>
     </div>
    </div>
    {receipt?.product===i.id&&!current&&<div role="status" className="iv-crafted"><Check size={15}/>{receipt.summary}</div>}
    {current&&recipe&&preview&&<div className="iv-batch">
      <div className="iv-row">
        {routes.length>1?<select aria-label="Craft recipe" value={recipe.key} onChange={e=>chooseRecipe(routes.find(r=>r.key===e.target.value)!)}>
          {routes.map(r=><option key={r.key} value={r.key}>{r.entry.name} · {r.action.options?.[r.index]?.label||r.action.name}</option>)}
        </select>:<small>{recipe.entry.name} · {recipe.action.name}</small>}
        {preview.discount&&<small className="iv-discount">Tool Discipline</small>}
      </div>
      <div className="iv-row">
        {preview.costs.map((c,k)=><span className="iv-material" key={k} title="Gereken / Mevcut stok">{c.name} <b className={c.amount>c.available?'iv-warn':''}>{c.amount} / {c.available}</b></span>)}
        {!preview.costs.length&&!preview.reason&&<small>Malzeme harcanmayacak</small>}
      </div>
      <div className="iv-row">
        {recipe.action.spend&&<label>Üretim adedi <input className="iv-yield" type="number" min={preview.min} step="1" value={current.units} onFocus={e=>e.target.select()}
          onChange={e=>setBatch({...current,units:e.target.value})}/></label>}
        {!preview.reason&&<strong>{recipe.product.quantity} → {recipe.product.quantity+preview.output}</strong>}
        <button className="iv-main" disabled={p.craftBusy||!!preview.reason} onClick={()=>void make()}><Hammer size={14}/> Craft{!preview.reason&&' ×'+preview.output}</button>
      </div>
      {preview.reason&&<small className="iv-warn" role="status">{preview.reason}</small>}
    </div>}
    {menu===i.id&&<div className="iv-row iv-menu">{p.menu(i)}
     {edit&&<><button disabled={locked||!!i.accountKind} onClick={()=>{const copy=remapItem(copyHomebrewObject(i),i.id);
       for(const [j,a] of (i.actions||[]).entries())if(a.rechargeActionId){
         const ref=i.actions?.findIndex(x=>x.id===a.rechargeActionId)??-1;
         if(copy.actions&&ref>=0)copy.actions[j].rechargeActionId=copy.actions[ref].id;
       }
       add({...copy,name:i.name+' (Copy)',folderId:i.folderId,equipped:false,status:'unequipped',favorite:false})}}>Duplicate</button>
     <button disabled={sort!=='Manual'||!index} onClick={()=>move(-1)}>↑ Move up</button><button disabled={sort!=='Manual'||index===found.length-1} onClick={()=>move(1)}>↓ Move down</button>
     <button disabled={locked} onClick={()=>ask([i.id])}>Delete</button></>}</div>}
    {expanded&&<div className="iv-detail">
     {i.description&&<p>{i.description}</p>}
     <div className="iv-row">{[...i.itemTags||[],...i.grantedTraits||[],i.magical?'Magic · '+(i.magicLevel??'?'):'',i.requiresEquipped?'Requires equipped':'',i.consumable?'Consumable':'',i.magazine?'Magazine · '+Object.values(i.magazine.loaded).reduce((s,n)=>s+n,0)+' / '+i.magazine.capacity:''].filter(Boolean).map((v,k)=><small key={k}>{v}</small>)}</div>
     {effects.map((e,j)=><p key={j}>{e.statusEntry?.name||e.statusName||e.targetLabel||choices.find(t=>t.id===e.targetId)?.name||e.targetId} {e.value} {e.requiredTag&&' · '+e.requiredTag} {e.active===false?' · Off':''}</p>)}
     {actions.map((a,j)=><div className="iv-action" key={a.id}><div className="iv-row"><strong>{a.name}</strong><small data-state={health[j].state} title={health[j].note}>{health[j].state}</small>{a.maxUsage&&<small>{a.usageRemaining}/{a.maxUsage}</small>}</div>
      {health[j].state==='Broken'?<span className="iv-warn">{health[j].note} · Edit → Actions</span>:['inspiration','mist','sibbir','rearArmor'].includes(a.mechanic||'')?<small>Triggered automatically · {a.description}</small>:p.play(i,a)}
     </div>)}
    </div>}
   </article>
 })}
 </>}
 <button className="iv-library" onClick={p.library}>Share Web</button>
 {dialog&&dialog!=='Edit Item'&&<Modal name={dialog} close={()=>!busy&&reset()}><div className="iv-stack">
 {['Add Item','Import Item','Move items'].includes(dialog)&&<label>Category<select value={dest} onChange={e=>target(e.target.value)}>{folderOptions}</select></label>}
 {dialog==='Add Item'&&<><button className="iv-choice" onClick={blank}><Plus/> Create Blank Item</button><button className="iv-choice" onClick={()=>show('Import Item')}><Upload/> Import Item · Clipboard / JSON</button></>}
 {dialog==='Import Item'&&<>
 <div className="iv-row"><button onClick={async()=>{try{inspect(await navigator.clipboard.readText())}catch{fail('Paste the item into the box below.')}}}>Paste clipboard</button>
 <input aria-label="Open JSON file" type="file" accept=".json,application/json" onChange={async e=>{const f=e.target.files?.[0];if(f)f.size>600000?fail('File too large'):inspect(await f.text())}}/></div>
 <textarea placeholder="Paste item JSON…" value={raw} onChange={e=>inspect(e.target.value)}/>
 {review&&<><b>{review.name}</b>{review.issues.map((s,i)=><small key={i} className="iv-warn">{s}</small>)}<button disabled={busy} className="iv-main" onClick={confirmImport}>{review.blueprint?'Review bindings':'Import Item'}</button></>}
 </>}
 {dialog==='Move items'&&<button className="iv-main" onClick={()=>{p.set(old=>old.map(x=>selection.includes(x.id)?{...x,folderId:dest}:x));mark([]);reset();changeFolder(dest)}}>Move {selection.length} items</button>}
 {dialog==='Delete items'&&<><b>{items.filter(x=>dropping.includes(x.id)).map(x=>x.name).join(', ')}</b>
 {restricted&&<p className="iv-warn">Bound items and non-empty accounts cannot be removed.</p>}
 {!!dependencies.length&&<p className="iv-warn">Remove these links first · {dependencies.join(', ')}</p>}
 <button disabled={restricted||!!dependencies.length} onClick={()=>{p.set(old=>old.filter(x=>!dropping.includes(x.id)));reset();mark([])}}>Confirm delete</button></>}
 {dialog==='Manage Categories'&&<>
 {edit&&<><label>Parent category<select value={dest} onChange={e=>target(e.target.value)}>{folderOptions}</select></label>
 <div className="iv-row"><input placeholder="New subcategory" value={sub} onChange={e=>label(e.target.value)}/>
 <button disabled={!sub.trim()||folders.some(f=>f.parentId===dest&&text(f.name)===text(sub.trim()))} onClick={()=>{p.setFolders([...folders,{id:crypto.randomUUID(),name:sub.trim(),parentId:dest,color:'#7cbbf4'}]);label('')}}>+ Add</button></div></>}
 {folders.filter(f=>edit||p.visible(f.id)).map(f=><div className="iv-row" key={f.id}><span>{pathOf(folders,f.id).map(x=>x.name).join(' / ')} · {count(f)}</span>
 {coreFolder(f,folders)?<small>Core</small>:edit&&<><button onClick={()=>{const name=window.prompt('Category name',f.name)?.trim();if(name&&!folders.some(x=>x.parentId===f.parentId&&text(x.name)===text(name)))p.setFolders(folders.map(x=>x===f?{...x,name}:x))}}>Rename</button>
 <button disabled={items.some(i=>i.folderId===f.id)||folders.some(x=>x.parentId===f.id)} onClick={()=>{p.setFolders(folders.filter(x=>x!==f));target(main[0].id)}}>Delete</button></>}
 {edit&&<button onClick={()=>p.setFolders(folders.map(x=>x===f?{...x,hidden:!f.hidden}:x))}>{f.hidden?'Show':'Hide'}</button>}</div>)}
 </>}
 {error&&<span role="alert" className="iv-warn">{error}</span>}
 </div></Modal>}
 {edit&&dialog==='Edit Item'&&item&&<Modal name={'Edit Item · '+item.name} close={reset}>
 <div className="iv-tabs">{tabs.map(t=><button key={t} aria-pressed={t===tab} onClick={()=>switchTo(t)}>{t}</button>)}</div>
 <div className="iv-stack" key={tab}>
 {tab==='General'&&<>
 <label>Item name<input value={item.name} onFocus={e=>e.target.select()} onChange={e=>change(item,{name:e.target.value})}/></label>
 <div className="iv-grid"><label>Category<select value={item.folderId||''} onChange={e=>change(item,{folderId:e.target.value})}><option disabled value="">Uncategorised</option>{folderOptions}</select></label>
 <label>Rarity<select value={item.rarity||'common'} onChange={e=>change(item,{rarity:e.target.value as Item['rarity']})}>{rarity.map(v=><option key={v}>{v}</option>)}</select></label></div>
 <label>Description<textarea value={item.description} onChange={e=>change(item,{description:e.target.value})}/></label></>}
 {tab==='Properties'&&<>
 <div className="iv-grid">
 {(['equippable','requiresEquipped','consumable','magical','bound'] as const).map((k,i)=><label key={k}><input type="checkbox"
 disabled={k==='equippable'&&(!!item.equipped||!!item.loveHurts||!!item.requiresEquipped||!!item.bound)||k==='bound'&&!!item.loveHurts}
 checked={k==='equippable'?canEquip(item,folders):k==='bound'&&item.loveHurts?item.loveHurts.bound:!!item[k]}
 onChange={e=>change(item,{[k]:e.target.checked,...(e.target.checked&&(k==='requiresEquipped'||k==='bound')?{equippable:true}:{})})}/>
 {['Equippable','Requires equipped','Consume on use','Magical','Bound'][i]}</label>)}
 </div>
 <small>Consume on use spends one item per automated action unless it already charges this item. Bound items stay equipped until released.</small>
 {item.magical &&<label>Magic level<input type="number" min={0} value={item.magicLevel??''} onChange={e=>change(item,{magicLevel:num(e.target.value)})}/></label>}
 {canEquip(item,folders)&&<label>Equipment slot<select value={slotFor(item,folders)} onChange={e=>change(item,{slot:e.target.value})}>{usage.map(s=><option value={s.name} key={s.name}>{s.name} · {s.used}/{s.limit??'∞'}</option>)}</select></label>}
 <div className="iv-tabs">{['Ranged Weapon','Melee Weapon','Prosthetic','Scope Compatible','Upgradeable'].map(tag=><button key={tag} aria-pressed={!!item.itemTags?.includes(tag)} onClick={()=>change(item,{itemTags:item.itemTags?.includes(tag)?item.itemTags.filter(t=>t!==tag):[...item.itemTags||[],tag]})}>{tag}</button>)}</div>
 {(['itemTags','grantedTraits'] as const).map((k,i)=><label key={k}>{i?'Granted traits while equipped':'Search tags'}<input key={item[k]?.join(',')} placeholder="Separate with commas" defaultValue={item[k]?.join(', ')} onBlur={e=>change(item,{[k]:e.target.value.split(',').map(t=>t.trim()).filter(Boolean)})}/></label>)}
 </>}
 {tab==='Resources'&&<>
 <label>Quantity<input type="number" value={item.quantity} min={0} disabled={bound(item)||!!item.accountKind} onChange={e=>change(item,{quantity:num(e.target.value)})}/></label>
 {item.magazine&&<><label>Magazine capacity<input type="number" value={item.magazine.capacity} onChange={e=>change(item,{magazine:{...item.magazine!,capacity:Math.max(num(e.target.value),Object.values(item.magazine!.loaded).reduce((s,n)=>s+n,0))}})}/></label>
 {Object.entries(item.magazine.loaded).map(([k,v])=><small key={k}>{items.find(i=>i.id===k)?.name||k} × {v}</small>)}</>}
 {item.liquidId&&<small>Prepared · {items.find(i=>i.id===item.liquidId)?.name}</small>}
 {item.loveHurts&&<label>Charges<input type="number" min={0} max={10} value={item.loveHurts.charges} onChange={e=>change(item,{loveHurts:{...item.loveHurts!,charges:Math.min(10,num(e.target.value))}})}/></label>}
 </>}
 {tab==='Actions'&&!item.accountKind&&<RecipeForm item={item} items={items} add={a=>p.change(item.id,old=>({...old,actions:[...old.actions||[],a]}))}/>}
 {p.tools(item,tab)}
 <div className="iv-row"><small>Changes save automatically</small><button className="iv-main" onClick={reset}><Check size={14}/> Done</button></div>
 </div></Modal>}
 </div>
}
