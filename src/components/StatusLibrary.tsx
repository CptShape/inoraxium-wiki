import {createContext,useContext,useEffect,useMemo,useState} from 'react';
import type {CharacterData,CharacterStatus} from '../types/character';
import type {CharacterSystem} from '../lib/characterSystems';
import {catalogOf,instanceParams,type Catalog,type StatusPolicy,type IndexRow} from '../lib/statusCatalog';
import {getFirestore} from '../lib/firestore';

type Item=IndexRow&{policy:StatusPolicy};
export const StatusChoices=createContext<Item[]>([]);
export function choicesFor(index:Catalog,system?:CharacterSystem){
 const merged:Catalog={...index};
 for(const [id,p]of Object.entries(system?.statusRules||{})){
   if(p.name&&!merged[id])merged[id]={id,name:p.name,count:0,locked:false,inputs:[],tags:p.tags||[],uses:['Sistem']};
 }
 return Object.values(merged).map(r=>({...r,policy:system?.statusRules?.[r.id]||{}})).sort((a,b)=>a.id==='bleed'?-1:b.id==='bleed'?1:a.name.localeCompare(b.name,'tr'));
}
export function StatusSelect({id,choose}:{id?:string;choose:(item:Item)=>void}){
 const entries=useContext(StatusChoices);
 if(!entries.length)return null;
 return <select aria-label="Statü kütüphanesi" value={id||''} onChange={e=>{const entry=entries.find(r=>r.id===e.target.value);if(entry)choose(entry)}}>
   <option value="" disabled>Statü kütüphanesi</option>
   {entries.filter(r=>!r.locked||r.id===id).map(r=><option key={r.id} value={r.id} disabled={r.locked}>{r.name}{r.locked?' · Özel':''}</option>)}
 </select>
}
export function StatusAdd({add}:{add:(s:CharacterStatus)=>void}){
 const [selected,set]=useState<Item>(),[rounds,time]=useState(2),[damage,hit]=useState(0);
 return <div className="cs-core cs-fields">
   <StatusSelect id={selected?.id} choose={entry=>{set(entry);time(entry.policy.rounds??entry.defaults?.rounds??(entry.id==='bleed'?2:1));hit(entry.policy.damage??entry.defaults?.damage??0)}}/>
   {selected&&<>
     <label>Tur<input type="number" min={1} value={rounds} onChange={e=>time(Number(e.target.value))}/></label>
     <label>Tur başına hasar<input type="number" min={0} value={damage} onChange={e=>hit(Number(e.target.value))}/></label>
     <button disabled={rounds<1||damage<0||rounds>1000000||damage>1000000||!Number.isSafeInteger(rounds)||!Number.isSafeInteger(damage)} onClick={()=>{
       const base=instanceParams({id:crypto.randomUUID(),ruleId:selected.id,name:selected.name,tags:selected.tags,durationType:'round',durationEndBehavior:'delete',duration:String(rounds),description:'',effects:[],active:true},{[selected.id]:{...selected.defaults,...selected.policy}});
       add({...base,duration:String(rounds),maxDuration:String(rounds),turnDamage:damage});set(undefined)
     }}>Uygula</button>
   </>}
 </div>
}
export function LibraryPanel({system,characters,change}:{system:CharacterSystem;characters:CharacterData[];change:(rules:Record<string,StatusPolicy>)=>void}){
 const [records,load]=useState<Catalog>({});
 const [query,search]=useState(''),[id,pick]=useState('bleed'),[name,setName]=useState(''),[error,notice]=useState('');
 useEffect(()=>{
   let stale=false;
   async function run(){
     const fs=await getFirestore();
     if(!fs)return;
     const index=await fs.getDoc(fs.doc(fs.db,'characterSystems',system.id,'catalog','index'));
     if(!stale)load(index.data()?.entries||{});
   }
   if(!system.id.startsWith('local'))void run().catch(()=>{if(!stale)notice('Arşive ulaşılamadı. Erişilebilir kartlardaki tanımlar gösteriliyor.')});
   return ()=>{stale=true};
 },[system.id]);
 const local=useMemo(()=>catalogOf(characters,false,true),[characters]);
 const entries=choicesFor({...local,...records},system);
 const filtered=entries.filter(x=>[x.name,...x.tags,...x.uses].join(' ').toLocaleLowerCase('tr').includes(query.trim().toLocaleLowerCase('tr')));
 const selected=filtered.find(s=>s.id===id)||filtered[0];
 const p=selected?.policy||{};
 const write=(v:StatusPolicy)=>{
    const next={...p,...v};for(const k of Object.keys(next) as (keyof StatusPolicy)[])if(next[k]===undefined)delete next[k];
    const all={...system.statusRules};if(Object.keys(next).length)all[selected.id]=next;else delete all[selected.id];change(all);
 };
 const bleed=selected?.id==='bleed';
 const configurable=(field:string)=>!selected?.locked||selected.tunable?.includes(field);
 const sourceNames:Record<string,string>={inventory:'Ekipman',spells:'Büyü',features:'Yetenek',generalItems:'Eşya',statuses:'Statü',scripts:'Script'};
 return <section>
   <h3>Sistem statüleri · {entries.length}</h3>
   <p>Özel mekaniklerin tetikleyicileri kodda korunur. Boş parametre kaynağın değerini kullanır. Değişiklikler yeni uygulamalara yansır.</p>
   <small>{error}</small>
   <div className="cs-fields">
    <label>Ara<input type="search" placeholder="Statü veya etiket" value={query} onChange={e=>search(e.target.value)}/></label>
    <label>Tanım ({filtered.length})<select value={selected?.id||''} onChange={e=>pick(e.target.value)}>{filtered.map(r=><option value={r.id} key={r.id}>{r.name}{r.locked?' · Özel':''}</option>)}</select></label>
   </div>
   {selected?<div className="sv-profile">
    <div className="cs-between"><h3>{selected.name}</h3><small>{selected.locked?'Korumalı mekanik':'Parametreli'} · {selected.count} kaynak kaydı</small></div>
    <p>{selected.uses.map(x=>sourceNames[x]||x).join(' · ')}</p><small>{selected.tags.join(' · ')}</small>
    <p>{selected.inputs.join(' · ')||'Kaynak tarafından belirlenir'}</p>
    {bleed&&<p>Kanama her tur başında bir kez uygulanır. Aksiyonun özel süresi sistem varsayılanından önceliklidir.</p>}
    {selected.locked&&<small>Otomatik tetikleyiciler ve etiketler kodda korunur.</small>}
    {!selected.locked&&!bleed&&!selected.id.startsWith('custom_')&&<label>
      <input type="checkbox" checked={!!p.name} onChange={e=>write(e.target.checked
       ?{name:selected.name,tags:selected.tags,...p}:{name:undefined,tags:undefined})}/>
      Adı ve etiketleri sistemde paylaş, tüm karakterlerde seçilebilsin
    </label>}
    {(!selected.locked||!!selected.tunable?.length)&&<>
      <div className="cs-fields">
        {configurable('rounds')&&<label>{bleed?'Varsayılan tur':'Sabit tur'}<input type="number" min={1} placeholder={bleed?'2':'Kaynaktan'} value={p.rounds??''} onChange={e=>write({rounds:e.target.value===''?undefined:Number(e.target.value)})}/></label>}
        {configurable('damage')&&<label>Tur başı sabit hasar<input type="number" min={0} placeholder="Zar veya kaynaktan" value={p.damage??''} onChange={e=>write({damage:e.target.value===''?undefined:Number(e.target.value)})}/></label>}
        {bleed?<label>Tekrar uygulama<select value={p.stack||'separate'} onChange={e=>write({stack:e.target.value as StatusPolicy['stack']})}><option value="separate">Ayrı ayrı işle</option><option value="refresh">Yenisiyle değiştir</option><option value="strongest">Güçlü olanı koru</option></select></label>:
        configurable('roll')&&<label>Zar bonusu<input type="number" value={p.roll??''} placeholder="Kaynaktan" onChange={e=>write({roll:e.target.value===''?undefined:Number(e.target.value)})}/></label>}
      </div>
      {!bleed&&configurable('modifiers')&&<details><summary>Stat bonusları</summary><div className="sv-grid">
        {Array.from(new Set([...Object.keys(selected.defaults?.modifiers||{}),'ac','ap_combat','ap_movement','ap_reaction','proficiency','hp_max','armor_max','str_mod','dex_mod','con_mod','int_mod','wis_mod','cha_mod'])).filter(k=>!selected.locked||selected.defaults?.modifiers?.[k]!==undefined).map(key=><label key={key}>{key}<input type="number" placeholder="Kaynaktan" value={p.modifiers?.[key]??''} onChange={e=>{
          const mods={...p.modifiers};if(e.target.value==='')delete mods[key];else mods[key]=Number(e.target.value);
          write({modifiers:Object.keys(mods).length?mods:undefined})
        }}/></label>)}
      </div></details>}
      <button onClick={()=>write({roll:undefined,rounds:undefined,damage:undefined,modifiers:undefined,stack:undefined})}>Kaynak ayarlarına dön</button>
    </>}
   </div>:<p>Eşleşme bulunamadı.</p>}
   <div className="cs-fields"><label>Yeni ortak statü adı<input value={name} maxLength={100} onChange={e=>setName(e.target.value)}/></label>
    <button disabled={!name.trim()||entries.some(s=>s.name.toLowerCase()===name.trim().toLowerCase())} onClick={()=>{
      const key='custom_'+crypto.randomUUID();change({...system.statusRules,[key]:{name:name.trim()}});search('');pick(key);setName('');
    }}>Ortak statü ekle</button></div>
   <small>Yeni ortak statü adları sistemle birlikte yayımlanır. Kartlara özel tanımların arşivini yalnızca yöneticiler ve atanmış DM’ler görebilir.</small>
 </section>
}
