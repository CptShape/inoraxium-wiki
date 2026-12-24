import {statusCategories} from '../lib/statusCategories';
import {createContext,useContext,useEffect,useMemo,useState,useRef} from 'react';
import type {CharacterData,CharacterStatus} from '../types/character';
import type {CharacterSystem} from '../lib/characterSystems';
import {ArrowLeft,Check,ChevronRight,Droplets,Flame,Hexagon,LockKeyhole,Plus,RotateCcw,Search,ShieldPlus,Swords,WandSparkles,X} from 'lucide-react';
import {traits} from '../lib/combatRules';
import {categoryOptions,statusEvents,catalogOf,effectiveTags,statusKey,instanceParams,type Catalog,type SourceLevel,type StatusPolicy,type IndexRow} from '../lib/statusCatalog';
import {getFirestore} from '../lib/firestore';

type Item=IndexRow&{policy:StatusPolicy;sourceTags:string[]};
export const StatusChoices=createContext<Item[]>([]);
export function choicesFor(index:Catalog,system?:CharacterSystem){
 const merged:Catalog={...index};
 for(const [id,p]of Object.entries(system?.statusRules||{})){
   if(p.name&&!merged[id])merged[id]={id,name:p.name,count:0,locked:false,inputs:[],tags:p.tags||[],uses:['Sistem']};
 }
 return Object.values(merged).map(r=>{const policy=system?.statusRules?.[r.id]||{};return {...r,policy,sourceTags:r.tags,tags:effectiveTags(r.tags,policy)}}).sort((a,b)=>a.id==='bleed'?-1:b.id==='bleed'?1:a.name.localeCompare(b.name,'tr'));
}
export function StatusSelect({id,choose}:{id?:string;choose:(item:Item)=>void}){
 const entries=useContext(StatusChoices);
 if(!entries.length)return null;
 return <select aria-label="Statü kütüphanesi" value={id||''} onChange={e=>{const entry=entries.find(r=>r.id===e.target.value);if(entry)choose(entry)}}>
   <option value="" disabled>Statü kütüphanesi</option>
   {entries.filter(r=>!r.locked||r.id===id).map(r=><option key={r.id} value={r.id} disabled={r.locked}>{r.name}{r.locked?' · Özel':''}</option>)}
 </select>
}
export function useSheetStatuses(sheet:CharacterData|null,characters:CharacterData[],system:CharacterSystem|undefined,manager:boolean,uid:string|null,manageAll:boolean){
 const [archive,save]=useState<{id:string;rows:Catalog}>();
 useEffect(()=>{
   let stale=false;
   if(manager&&system)void getFirestore().then(async f=>{
     if(!f)return;
     const doc=await f.getDoc(f.doc(f.db,'characterSystems',system.id,'catalog','index'));
     if(!stale)save({id:system.id,rows:doc.data()?.entries||{}});
   }).catch(()=>{if(!stale)save(undefined)});
   return ()=>{stale=true};
 },[system?.id,manager,uid]);
 return useMemo(()=>{
   if(!sheet||!system)return choicesFor(catalogOf(sheet?[sheet]:[],false,true),system);
   // Only index readable cards from the same rule set. Never reveal another player's hidden entries.
   const eligible=characters.filter(c=>c.systemId===system.id&&c.id!==sheet.id).flatMap(c=>{
     if(manageAll||uid&&c.userId===uid)return [c];
     if(c.visibility!=='public'&&!c.controlUserIds?.includes(uid||'')&&!c.viewUserIds?.includes(uid||''))return [];
     const visible=(entry:{hidden?:boolean;folderId?:string|null},folders?:{id:string;hidden?:boolean;parentId?:string|null}[])=>{
       if(entry.hidden)return false;
       let key=entry.folderId;
       const found=new Set<string>();
       while(key){
         if(found.has(key))return false;
         found.add(key);const folder=folders?.find(f=>f.id===key);
         if(!folder||folder.hidden)return false;
         key=folder.parentId;
       }
       return true;
     };
     const folders=statusCategories(c.statusFolders);
     return [{...c,inventory:c.inventory?.filter(e=>visible(e,c.inventoryFolders)),spells:c.spells?.filter(e=>visible(e,c.spellFolders)),
       statuses:c.statuses?.filter(e=>visible(e,folders)),generalItems:c.generalItems?.filter(e=>!e.hidden),scripts:[],features:c.features?.filter(e=>!e.hidden)}];
   });
   const local=catalogOf([sheet,...eligible],false,true);
   const index=manager&&archive?.id===system.id?{...local,...archive.rows}:local;
   return choicesFor(index,system);
 },[sheet,characters,system,manager,archive,uid,manageAll]);
}
export function StatusAdd({add}:{add:(s:CharacterStatus)=>void}){
 const entries=useContext(StatusChoices);
 const [id,select]=useState(''),[rounds,time]=useState(2),[damage,hit]=useState(0),[query,search]=useState(''),[filter,show]=useState('all');
 const [expanded,expand]=useState(true);
 const [roll,setRoll]=useState<number|undefined>();
 const [mods,setMods]=useState<Record<string,number>>({});
 const selected=entries.find(e=>e.id===id);
 const choose=(entry:Item)=>{
   setRoll(entry.policy.roll??entry.defaults?.roll);
   setMods({...entry.defaults?.modifiers,...entry.policy.modifiers});
   select(entry.id);time(entry.policy.rounds??entry.defaults?.rounds??(entry.id==='bleed'?2:1));hit(entry.policy.damage??entry.defaults?.damage??0);
   expand(false);
 };
 const manual=entries.filter(e=>!e.locked).length;
 const results=entries.filter(e=>(filter==='all'||(filter==='manual'?!e.locked:e.locked))&&
    fold(query).split(/\s+/).every(word=>fold([e.name,...e.tags,source(e),levelText(e)].join(' ')).includes(word)));
 return <div className="folio-catalog">
   <div className="folio-catalog-title"><h4><Hexagon size={16}/>Statü kütüphanesi</h4><small>{manual} elle uygulanabilir · {entries.length-manual} otomasyon</small></div>
   <div className="folio-catalog-lookup">
    <div className="folio-lookup"><Search size={16}/><input aria-label="Statü kütüphanesi" placeholder="Ad veya etiketle statü ara" value={query} onFocus={()=>expand(true)} onClick={()=>expand(true)} onChange={e=>{search(e.target.value);expand(true)}} onKeyDown={e=>{if(e.key==='Escape')expand(false);if(e.key==='Enter'&&results[0])choose(results[0])}}/>
    {query&&<button aria-label="Aramayı temizle" onClick={()=>{search('');expand(true)}}><X size={16}/></button>}</div>
    <select aria-label="Uygulama türü" value={filter} onChange={e=>{show(e.target.value);expand(true)}}><option value="all">Tümü ({entries.length})</option><option value="manual">Elle uygula ({manual})</option><option value="auto">Otomasyon ({entries.length-manual})</option></select>
    <button onClick={()=>expand(!expanded)} aria-expanded={expanded}>{expanded?'Gizle':'Listele'}</button>
   </div>
   {expanded&&<div className="folio-choices">
    {!results.length&&<small>Sonuç bulunamadı.</small>}
    {results.map(r=><button key={r.id} aria-label={r.name} aria-pressed={selected===r} onClick={()=>choose(r)}>
     <Emblem row={r}/><span>{r.name}<small>{[levelText(r),...r.tags].join(' · ')}</small></span>
     {r.locked?<LockKeyhole size={15}/>:<Plus size={16}/>}</button>)}
   </div>}
   {selected&&!expanded&&<div className="folio-apply">
     <div><h4>{selected.name}</h4><small>{[source(selected),levelText(selected),...selected.tags].join(' · ')}</small></div>
     {selected.locked?<small>Bu statü özel tetikleyici veya kaynak bilgisi gerektirir. İlgili aksiyon ya da karakter kuralı üzerinden uygulanır.</small>:<>
     <label>Tur<input type="number" min={1} value={rounds} onChange={e=>time(Number(e.target.value))}/></label>
     <label>Tetiklenme hasarı<input aria-label="Tur başına hasar" type="number" min={0} value={damage} onChange={e=>hit(Number(e.target.value))}/></label>
     {roll!==undefined&&<label>Zar bonusu<input type="number" value={roll} onChange={e=>setRoll(Number(e.target.value))}/></label>}
     {Object.entries(mods).map(([key,value])=><label key={key}>{key}<input type="number" value={value} onChange={e=>setMods({...mods,[key]:Number(e.target.value)})}/></label>)}
     <button className="hero-btn" disabled={[roll??0,...Object.values(mods)].some(n=>!Number.isSafeInteger(n)||Math.abs(n)>1000000)||rounds<1||damage<0||rounds>1000000||damage>1000000||!Number.isSafeInteger(rounds)||!Number.isSafeInteger(damage)} onClick={()=>{
       const level=selected.levels?.length===1?selected.levels[0]:undefined;
       const base=instanceParams({...(typeof level==='number'?{spellLevel:level}:{}),id:crypto.randomUUID(),ruleId:selected.id,name:selected.name,tags:selected.tags,durationType:'round',durationEndBehavior:'delete',duration:String(rounds),description:'',effects:[],active:true},{[selected.id]:{...selected.defaults,...selected.policy,roll,modifiers:mods}});
       add({...base,duration:String(rounds),maxDuration:String(rounds),turnDamage:damage});select('');search('');
     }}>Uygula</button>
     </>}
   </div>}
 </div>
}
const names:Record<string,string>={inventory:'Ekipman',spells:'Büyü',features:'Yetenek',generalItems:'Eşya',statuses:'Statü',scripts:'Eski script',Kod:'Otomasyon'};
const fold=(s:string)=>s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i');
const source=(r:IndexRow)=>r.uses.map(k=>names[k]||k).join(' · ')||'Sistem';
const levels=(r:Item):SourceLevel[]=>r.policy.spellLevel===undefined?r.levels||[]:r.policy.spellLevel===null?['none']:[r.policy.spellLevel];
function levelText(r:Item){
 const lv=levels(r);
 const spells=lv.filter(n=>n!=='none');
 if(!spells.length)return r.tags.includes('Magic')?'Büyülü etki':'Büyü dışı';
 const txt=spells.map(n=>n==='?'?'Seviye belirsiz':n===0?'Cantrip':'Sv. '+n).join(' / ');
 return lv.includes('none')?txt+' · Karma':txt;
}
function spell(r:Item){return levels(r).some(n=>n!=='none')||r.tags.includes('Magic')}
function Emblem({row}:{row:Item}){
 const Icon=row.id==='bleed'?Droplets:spell(row)?WandSparkles:row.tags.includes('Physical')?Swords:row.tags.includes('Buff')?ShieldPlus:row.tags.includes('Debuff')?Flame:Hexagon;
 return <span className={'cr-symbol '+(row.id==='bleed'||row.tags.includes('Debuff')?'red':spell(row)?'purple':row.tags.includes('Buff')?'green':'')}><Icon size={18}/></span>
}
type Edit=(v:StatusPolicy)=>void;
const structural=new Set(['Hook Needle','Velocis','Velocis Open','CBS','CBS Source','Pox-Seer','Pox Renewal','Infection Vision Link','Infection Preparation','Ring Exhausted','Extra Turn','Extra Active','Shield Owner','Captured Spell','Trapped Projectile','Opportunity Spent','Coils Used','Overlook','Intercept','Corpse Vessel','Corpse Critical','Blood Collapse','Protection','Transformation','Polymorph','Sandevistan','Breath','Spell Shield','Mist','Potion Roll']);
const common=['Physical','Mental','Magic','Buff','Debuff','Control','Poison','Disease','Curse','Silence','Scared','Stun','Bleed','Vision'];
function Classification({row,write,allTags}:{row:Item;write:Edit;allTags:string[]}){
 const [adding,open]=useState(false),[term,type]=useState('');
 const p=row.policy;
 const inherited=row.sourceTags;
 const touches=(t:string)=>p.addTags?.includes(t)||p.removeTags?.includes(t);
 const fixed=(t:string)=>row.locked&&inherited.includes(t)&&structural.has(t);
 const toggle=(t:string)=>{
   if(fixed(t))return;
   let on=!row.tags.includes(t);
   const add=new Set(p.addTags),remove=new Set(p.removeTags);
   add.delete(t);remove.delete(t);
   if(on&&!inherited.includes(t))add.add(t);
   if(!on&&inherited.includes(t))remove.add(t);
   write({addTags:add.size?[...add]:undefined,removeTags:remove.size?[...remove]:undefined,
    ...(t==='Magic'?{spellLevel:on?row.levels?.find((x):x is number=>typeof x==='number')??1:null}:{})});
 };
 const mode=p.spellLevel===undefined?'source':p.spellLevel===null?'no':'yes';
 const setLevel=(v:StatusPolicy['spellLevel'])=>write({spellLevel:v,
   addTags:p.addTags?.some(t=>t!=='Magic')?p.addTags.filter(t=>t!=='Magic'):undefined,
   removeTags:p.removeTags?.some(t=>t!=='Magic')?p.removeTags.filter(t=>t!=='Magic'):undefined});
 const options=allTags.filter(t=>!row.tags.includes(t)&&fold(t).includes(fold(term)));
 const custom=term.trim()&&!allTags.some(t=>fold(t)===fold(term))?term.trim():'';
 const add=(t:string)=>{toggle(t);type('');open(false)};
 return <>
   <div className="cr-block">
    <div className="cr-line"><h4>Etki türü</h4>{mode!=='source'&&<span className="cr-hint">Kaynak · {levelText({...row,tags:inherited,policy:{}})}</span>}</div>
    <div className="cr-duo">
     <div className="cr-segment" role="group" aria-label="Büyü sınıflandırması">
      <button aria-pressed={mode==='source'} onClick={()=>setLevel(undefined)}>Kaynaktan</button>
      <button aria-pressed={mode==='yes'} onClick={()=>setLevel(p.spellLevel??row.levels?.find((x):x is number=>typeof x==='number')??1)}>Büyü</button>
      <button aria-pressed={mode==='no'} onClick={()=>setLevel(null)}>Büyü değil</button>
     </div>
     {mode==='yes'?<label className="cr-level">Büyü seviyesi<input type="number" min={0} value={p.spellLevel??''} onFocus={e=>e.target.select()} onChange={e=>setLevel(Number(e.target.value))}/></label>:<small>{levelText(row)}</small>}
    </div>
    <div className="cr-facets">{[['Physical','Fiziksel'],['Mental','Zihinsel'],['Buff','Buff'],['Debuff','Debuff']].map(([t,title])=><button key={t} aria-pressed={row.tags.includes(t)} onClick={()=>toggle(t)}>{row.tags.includes(t)?<Check size={14}/>:<Plus size={14}/>}{title}</button>)}</div>
    {mode==='yes'&&<small>{p.spellLevel===0?'Seviye 0, cantrip olarak işlenir.':p.spellLevel!>=1&&p.spellLevel!<=3?'Bu seviyedeki büyüler Dispel ve arındırma ile kaldırılabilir.':'Dispel yalnızca 1–3. seviye büyüleri kaldırır.'} Aksiyonun kendi seviyesi korunur.</small>}
   </div>
   <div className="cr-block">
    <div className="cr-line"><h4>Otomasyon etiketleri <span>{row.tags.length}</span></h4>
    {(p.addTags||p.removeTags||p.spellLevel!==undefined)&&<button className="cr-link" onClick={()=>write({addTags:undefined,removeTags:undefined,spellLevel:undefined})}><RotateCcw size={13}/> Türü ve etiketleri sıfırla</button>}</div>
    {!row.tags.length&&<small>Bu statüde henüz etiket yok.</small>}<div className="cr-tags">{row.tags.map(t=><button key={t} className={touches(t)?'added':''} disabled={fixed(t)} title={fixed(t)?'Özel tetikleyici için gerekli':t+' etiketini kaldır'} aria-label={t+' etiketini kaldır'} onClick={()=>toggle(t)}>{t}{fixed(t)?<LockKeyhole size={12}/>:<X size={13}/>}</button>)}
      <button className="cr-add" aria-expanded={adding} onClick={()=>open(!adding)}><Plus size={14}/> Etiket ekle</button>
    </div>
    {adding&&<div className="cr-tagpicker">
      <div className="cr-search"><Search size={16}/><input autoFocus aria-label="Etiket ara veya oluştur" placeholder="Etiket ara veya oluştur" value={term} maxLength={200} onChange={e=>type(e.target.value)} onKeyDown={e=>{
        if(e.key==='Escape'){e.stopPropagation();open(false)}
        if(e.key==='Enter'){e.preventDefault();const t=options.find(x=>fold(x)===fold(term))||options[0]||custom;if(t)add(t)}
      }}/><button aria-label="Etiket seçimini kapat" onClick={()=>open(false)}><X size={15}/></button></div>
      <div className="cr-tags">{options.map(t=><button key={t} onClick={()=>add(t)}>+ {t}</button>)}{custom&&<button className="cr-add" onClick={()=>add(custom)}>“{custom}” oluştur</button>}
      {!custom&&!options.length&&<small>Bu etiket zaten seçili.</small>}</div>
    </div>}
    {p.removeTags?.length?<small>Kaldırılanlar · {p.removeTags.join(' · ')}</small>:null}
    {row.tags.some(fixed)&&<small>Kilitli etiketler özel tetikleyicilere bağlı.</small>}
   </div>
 </>
}
function Automation({row,write}:{row:Item;write:Edit}){
 const p=row.policy,removal=p.removal||{};
 const update=(patch:NonNullable<StatusPolicy['removal']>)=>{
   const next=Object.fromEntries(Object.entries({...removal,...patch}).filter(([,v])=>v!==undefined));
   write({removal:Object.keys(next).length?next:undefined});
 };
 const hints={separate:'Her uygulama ayrı çalışır.',refresh:'Yeni değerler ve süre eskisinin yerini alır.',extend:'Mevcut etki korunur. Aynı birimdeki süreler toplanır.',unique:'Aktif olduğu sürece tekrar uygulanmaz.',strongest:'Önceki ayar. Tur başı hasarı daha yüksek olan kanama kalır.'};
 const reset={stack:undefined,trigger:undefined,countdown:undefined,category:undefined,removal:undefined};
 return <div className="cr-block">
   <div className="cr-line"><h4>Statü otomasyonu</h4>
    {Object.keys(reset).some(k=>p[k as keyof StatusPolicy]!==undefined)&&<button className="cr-link" onClick={()=>write(reset)}>Sıfırla</button>}
   </div>
   <div className="cr-params">
    <label>Kategori<select aria-label="Kategori" value={p.category||''} onChange={e=>write({category:(e.target.value||undefined) as StatusPolicy['category']})}>
      <option value="">Otomatik{row.id==='bleed'?' · Debuff':''}</option>{categoryOptions.map(c=><option key={c}>{c}</option>)}
    </select></label>
    <label>Tekrar uygulama<select value={p.stack||'separate'} onChange={e=>write({stack:e.target.value as StatusPolicy['stack']})}>
      <option value="separate">Independent</option><option value="refresh">Refresh</option><option value="extend">Extend</option><option value="unique">Unique</option>
      {p.stack==='strongest'&&<option value="strongest">Strongest (eski)</option>}
    </select></label>
    <label>Hasar tetikleyicisi<select value={p.trigger||'turn-start'} onChange={e=>write({trigger:e.target.value as StatusPolicy['trigger']})}>
     {Object.entries(statusEvents).map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </select></label>
    <label>Tur sayacı<select value={p.countdown||'turn-end'} onChange={e=>write({countdown:e.target.value as StatusPolicy['countdown']})}>
     {Object.entries(statusEvents).filter(([k])=>!['expire','dispel'].includes(k)).map(([key,label])=><option key={key} value={key}>{label}</option>)}
    </select></label>
   </div>
   <small>{hints[p.stack||'separate']} Hasar karakterin kendisine uygulanır. Sayaç tur birimli süreler içindir.</small>
   <details><summary>Kaldırma ve koruma</summary>
    <div className="cr-params">
     {([['dispel','Dispel'],['cleanse','Cleanse'],['death','Defeated olunca kaldır'],['battle','Savaş bitince kaldır']] as const).map(([key,label])=>{
       const defaultOn=key==='dispel'||key==='cleanse';
       return <label key={key}>{label}<select aria-label={label} value={String(removal[key]??defaultOn)} onChange={e=>update({[key]:e.target.value===String(defaultOn)?undefined:!defaultOn})}>
         <option value="true">Evet</option><option value="false">Hayır</option>
       </select></label>
     })}
     <label>Minimum Dispel seviyesi<input type="number" min={0} disabled={removal.dispel===false} placeholder="Mevcut kural" value={removal.minDispel??''} onChange={e=>update({minDispel:e.target.value===''?undefined:Number(e.target.value)})}/></label>
    </div>
    <small>Yeni uygulamalara eklenir. Mevcut büyü seviyesi, bağışıklık ve konsantrasyon koşulları geçerlidir.</small>
   </details>
 </div>
}
function Parameters({row,write}:{row:Item;write:Edit}){
 const p=row.policy,bleed=row.id==='bleed';
 const editable=(field:string)=>!row.locked||row.tunable?.includes(field);
 if(row.locked&&!row.tunable?.length)return null;
 const fields=Array.from(new Set([...Object.keys(row.defaults?.modifiers||{}),'ac','ap_combat','ap_movement','ap_reaction','proficiency','hp_max','armor_max','str_mod','dex_mod','con_mod','int_mod','wis_mod','cha_mod'])).filter(k=>!row.locked||row.defaults?.modifiers?.[k]!==undefined);
 return <div className="cr-block">
    <div className="cr-line"><h4>Uygulama kuralları</h4>
    {[p.rounds,p.damage,p.roll,p.modifiers].some(x=>x!==undefined)&&<button className="cr-link" onClick={()=>write({roll:undefined,rounds:undefined,damage:undefined,modifiers:undefined})}><RotateCcw size={13}/> Sıfırla</button>}</div>
    <div className="cr-params">
      {editable('rounds')&&<label>{bleed?'Varsayılan tur':'Sabit tur'}<input type="number" min={1} placeholder={bleed?'2':String(row.defaults?.rounds??'Kaynaktan')} value={p.rounds??''} onChange={e=>write({rounds:e.target.value===''?undefined:Number(e.target.value)})}/></label>}
      {editable('damage')&&<label>Tetiklenme hasarı<input type="number" min={0} placeholder="Zar veya kaynaktan" value={p.damage??''} onChange={e=>write({damage:e.target.value===''?undefined:Number(e.target.value)})}/></label>}
      {!bleed&&editable('roll')&&<label>Zar bonusu<input type="number" value={p.roll??''} placeholder="Kaynaktan" onChange={e=>write({roll:e.target.value===''?undefined:Number(e.target.value)})}/></label>}
    </div>
    <small>{bleed?'Aksiyonda belirtilen süre önceliklidir.':'Boş alanlar kaynağın değerini kullanır.'}</small>
    {!bleed&&editable('modifiers')&&<details><summary>Stat bonusları</summary><div className="cr-params">{fields.map(key=><label key={key}>{key.replace(/_/g,' ').toUpperCase()}<input type="number" placeholder={String(row.defaults?.modifiers?.[key]??'Kaynaktan')} value={p.modifiers?.[key]??''} onChange={e=>{
          const mods={...p.modifiers};if(e.target.value==='')delete mods[key];else mods[key]=Number(e.target.value);
          write({modifiers:Object.keys(mods).length?mods:undefined})
        }}/></label>)}</div></details>}
 </div>
}
export function LibraryPanel({system,characters,change,original}:{system:CharacterSystem;characters:CharacterData[];change:(rules:Record<string,StatusPolicy>,id:string,name:string)=>void;original?:CharacterSystem}){
 const [records,load]=useState<Catalog>({});
 const [query,search]=useState(''),[id,pick]=useState('bleed'),[name,setName]=useState(''),[error,notice]=useState('');
 const [editing,keep]=useState('');
 const [filter,setFilter]=useState(''),[src,setSource]=useState(''),[lvl,setLevel]=useState('');
 const [adding,create]=useState(false),[mobileList,browse]=useState(true);
 const list=useRef<HTMLDivElement>(null),detail=useRef<HTMLDivElement>(null),input=useRef<HTMLInputElement>(null);
 useEffect(()=>{
   let stale=false;
   async function run(){
     const fs=await getFirestore();
     if(!fs)return;
     const index=await fs.getDoc(fs.doc(fs.db,'characterSystems',system.id,'catalog','index'));
     if(!stale)load(index.data()?.entries||{});
   }
   if(!system.id.startsWith('local')&&original)void run().catch(()=>{if(!stale)notice('Arşiv alınamadı. Erişilebilir kartlar gösteriliyor.')});
   return ()=>{stale=true};
 },[system.id,original]);
 const local=useMemo(()=>catalogOf(characters,false,true),[characters]);
 const entries=useMemo(()=>{
   const merged={...local,...records};
   for(const [k,r]of Object.entries(records)){
     const x=local[k];if(!x)continue;
     // A live status can already contain overrides. Its tags must not become the template on reset.
     const isTemplate=x.uses.some(u=>!['statuses','Kod','Blood'].includes(u));
     const extraLevels=isTemplate?(x.levels||[]):[];
     const extraTags=isTemplate?x.tags.filter(t=>!original?.statusRules?.[k]?.addTags?.includes(t)):[];
     merged[k]={...r,levels:r.levels?.length?[...new Set([...r.levels,...extraLevels])]:x.levels,tags:[...new Set([...r.tags,...extraTags])]};
   }
   return choicesFor(merged,system);
 },[local,records,system,original]);
 const allTags=useMemo(()=>[...new Set([...common,...entries.flatMap(r=>r.sourceTags),...traits,...entries.flatMap(r=>r.tags)])],[entries]);
 const isChanged=(r:Item)=>JSON.stringify(r.policy)!==JSON.stringify(original?.statusRules?.[r.id]||{});
 const filtered=entries.filter(r=>{
   const text=fold([r.name,...r.tags,source(r),levelText(r),...r.uses,spell(r)?'büyü':'',r.tags.includes('Physical')?'fiziksel':'',r.tags.includes('Mental')?'zihinsel':''].join(' '));
   return fold(query).split(/\s+/).every(term=>text.includes(term))&&(!src||r.uses.includes(src))&&(!lvl||levels(r).map(String).includes(lvl))&&
    (!filter||(filter==='spell'?spell(r):filter==='changed'?isChanged(r):filter==='locked'?r.locked:r.tags.includes(filter)));
 });
 // Editing a field used by a filter must not switch the form to an unrelated status mid-edit.
 const selected=(editing?entries.find(r=>r.id===editing):undefined)||filtered.find(s=>s.id===id)||filtered[0];
 useEffect(()=>{keep('')},[query,src,lvl,filter]);
 const clear=()=>{search('');setFilter('');setLevel('');setSource('')};
 const select=(key:string)=>{keep('');pick(key);browse(false);create(false)};
 const write:Edit=(v)=>{
    keep(selected.id);pick(selected.id);
    const next={...selected.policy,...v};for(const k of Object.keys(next) as (keyof StatusPolicy)[])if(next[k]===undefined)delete next[k];
    const all={...system.statusRules};if(Object.keys(next).length)all[selected.id]=next;else delete all[selected.id];change(all,selected.id,selected.name);
 };
 useEffect(()=>{if(list.current)list.current.scrollTop=0},[query,src,lvl,filter]);
 useEffect(()=>{if(detail.current)detail.current.scrollTop=0},[selected?.id]);
 const arrows=(e:React.KeyboardEvent)=>{
   if(!filtered.length)return;
   if(e.key==='Enter'&&e.target===input.current){select(selected.id);return}
   if(!['ArrowDown','ArrowUp'].includes(e.key))return;
   e.preventDefault();
   const i=Math.max(0,Math.min(filtered.length-1,filtered.indexOf(selected)+(e.key==='ArrowUp'?-1:1)));
   keep('');pick(filtered[i].id);
   const b=list.current?.querySelectorAll('button')[i];b?.scrollIntoView({block:'nearest'});
   if(e.target!==input.current)b?.focus();
 };
 const duplicate=entries.some(s=>fold(s.name)===fold(name)||s.id===statusKey(name));
 const add=()=>{if(!name.trim()||duplicate)return;const key='custom_'+crypto.randomUUID();change({...system.statusRules,[key]:{name:name.trim()}},key,name.trim());setName('');clear();select(key)};
 const p=selected?.policy;
 return <div className={'cr-library '+(mobileList?'listing':'editing')}>
   <aside className="cr-browser">
    <div className="cr-finder">
     <div className="cr-line"><h3>Statüler <span>{filtered.length}{filtered.length!==entries.length?' / '+entries.length:''}</span></h3>
       <button className="cr-link" onClick={()=>create(!adding)} aria-expanded={adding}><Plus size={15}/> Yeni statü</button></div>
     {adding&&<div><div className="cr-search"><input autoFocus placeholder="Yeni ortak statü adı" aria-label="Yeni ortak statü adı" value={name} maxLength={100} onChange={e=>setName(e.target.value)} onKeyDown={e=>{if(e.key==='Enter')add()}}/><button disabled={!name.trim()||duplicate} onClick={add}>Ekle</button></div><small>{duplicate?'Bu ad zaten kullanılıyor.':'Bu ad sistemdeki tüm karakterlere açılır.'}</small></div>}
     <div className="cr-search"><Search size={17}/><input ref={input} placeholder="Statü veya etiket ara" aria-label="Statü ara" value={query} onChange={e=>search(e.target.value)} onKeyDown={arrows}/>
       {query?<button aria-label="Aramayı temizle" onClick={()=>{search('');input.current?.focus()}}><X size={16}/></button>:<kbd>Ctrl K</kbd>}</div>
     <div className="cr-filters">
      <select aria-label="Statü filtresi" value={filter} onChange={e=>setFilter(e.target.value)}>
        <option value="">Tüm türler</option><option value="spell">Büyüler</option><option value="Physical">Fiziksel</option><option value="Mental">Zihinsel</option><option>Buff</option><option>Debuff</option><option value="locked">Özel mekanikler</option><option value="changed">Değiştirilenler</option>
      </select>
      <select aria-label="Statü kaynağı" value={src} onChange={e=>setSource(e.target.value)}>
        <option value="">Kaynak</option>{[...new Set(entries.flatMap(r=>r.uses))].map(x=><option key={x} value={x}>{names[x]||x}</option>)}
      </select>
      <select aria-label="Seviye filtresi" value={lvl} onChange={e=>setLevel(e.target.value)}>
        <option value="">Seviye</option>{[...new Set(entries.flatMap(r=>levels(r)).filter(x=>x!=='none'))].sort((a,b)=>Number(a)-Number(b)).map(x=><option value={x} key={x}>{x==='?'?'Belirsiz':x===0?'Cantrip':'Sv. '+x}</option>)}
      </select>
     </div>
     {(filter||lvl||src||query)&&<button className="cr-link" onClick={clear}><RotateCcw size={12}/> Filtreleri temizle</button>}
     {error&&<small role="alert">{error}</small>}
    </div>
    <div className="cr-results" ref={list} onKeyDown={arrows} aria-label="Statü sonuçları">
      {filtered.map(r=><button key={r.id} aria-pressed={selected===r} onClick={()=>select(r.id)} aria-label={r.name}>
       <Emblem row={r}/><span><b>{r.name}</b><small>{levelText(r)}{r.tags.includes('Physical')?' · Fiziksel':''}{r.tags.includes('Mental')?' · Zihinsel':''}{r.tags.includes('Buff')?' · Buff':r.tags.includes('Debuff')?' · Debuff':''}</small></span>
       {isChanged(r)?<i title="Değiştirildi"/>:r.locked?<LockKeyhole size={13}/>:<ChevronRight size={15}/>}
      </button>)}
      {!filtered.length&&<p className="cr-empty">Sonuç bulunamadı.</p>}
    </div>
   </aside>
   <div className="cr-detail" ref={detail}>
    <button className="cr-back" onClick={()=>{keep('');browse(true)}}><ArrowLeft size={15}/> Statü listesi</button>
    {selected?<div key={selected.id} className="cr-stack">
     {!filtered.includes(selected)&&<small>Bu statü artık etkin filtrelerle eşleşmiyor. <button className="cr-link" onClick={clear}>Tümünü göster</button></small>}
     <div className="cr-line cr-title"><Emblem row={selected}/><div><h3>{selected.name}</h3><small>{source(selected)}{selected.count?' · '+selected.count+' kayıt':''}{selected.locked?' · Özel mekanik':''}</small></div></div>
     {selected.uses.includes('Blood')&&selected.name.startsWith('Blood Level')?<div className="cr-block">Blood eşikleri doğrudan karakterin Scripts bölümünde yönetilir. Bu aşama bağımsız bir statü oluşturmaz.</div>:<>
      <Classification row={selected} write={write} allTags={allTags}/>
      <Automation row={selected} write={write}/>
      <Parameters row={selected} write={write}/>
     </>}
     {selected.inputs.length>0&&<div className="cr-sources"><h4>Kaynak değerleri</h4><div>{selected.inputs.map(x=><span key={x}>{x}</span>)}</div></div>}
     {!selected.locked&&selected.id!=='bleed'&&!selected.id.startsWith('custom_')&&<label className="cr-share"><input type="checkbox" checked={!!p.name} onChange={e=>write(e.target.checked?{name:selected.name,tags:selected.sourceTags}:{name:undefined,tags:undefined})}/>Tüm karakterlerin statü listesinde paylaş</label>}
     <small>Değişiklikler yeni uygulamalarda geçerli olur. Mevcut süreler korunur.</small>
    </div>:<div className="cr-empty"><Search size={30}/>Bir statü bulmak için aramayı veya filtreleri değiştir.</div>}
   </div>
 </div>
}
