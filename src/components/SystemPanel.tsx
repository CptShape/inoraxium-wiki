import {DamageRulesPanel} from './DamageFields';
import {TalentRules} from './TalentRules';
import {slots} from '../lib/inventoryFolders';
import {createPortal} from 'react-dom';
import {LibraryPanel} from './StatusLibrary';
import {useEffect,useMemo,useRef,useState} from 'react';
import './rulesPanel.css';
import {BookOpen, Settings2, X, Plus, RotateCcw, History, Dna, Swords, ScrollText, Library, Eye, ArrowRight, Users, Check, Sparkles, ShieldCheck} from 'lucide-react';
import {newSystem,ruleNames,ruleRefs,validateSystem,defaults,bindCore,type CharacterSystem,type RuleKey} from '../lib/characterSystems';
import {dmChoices,publishSystem,versionList} from '../lib/characterSystemStore';
import {buildCharacterFormulaContext} from '../lib/characterContext';
import type {CharacterData} from '../types/character';

const tabs=['Genel','Formüller','Irklar','Sınıflar','Geçiş ve önizleme','Geçmiş','Statüler','Ekipman','Büyüler','Talent Library','Sessions','Hasar'];
const icons=[Settings2,ScrollText,Dna,Swords,Eye,History,Library,ShieldCheck,ScrollText,Library,History,Swords];
const settings={startLevel:'Başlangıç seviyesi',startPoints:'İlk seviye puanı',pointsPerLevel:'Seviye başına puan'};
const stats=['level','level_mod','hp_base','hp_max','ac','armor_max','ap_combat','ap_movement','ap_reaction','proficiency','initiative_base'];
const title:Record<string,string>={...ruleNames,level:'Seviye',hp_base:'Base HP',armor_max:'Zırh'};
type Props={admin:boolean;systems:CharacterSystem[];characters:CharacterData[];close:()=>void};
export function SystemPanel({admin,systems,characters,close}:Props){
  const [previous,base]=useState<CharacterSystem|undefined>(systems[0]);
  const [draft,set]=useState(()=>previous||newSystem(crypto.randomUUID(),''));
  const [tab,go]=useState(0);
  const [users,people]=useState<Awaited<ReturnType<typeof dmChoices>>>([]);
  const [versions,history]=useState<CharacterSystem[]>([]);
  const [info,notice]=useState('');
  const [busy,lock]=useState(false);
  const [name,newName]=useState('');
  const [slotName,setSlotName]=useState('');
  const gear=draft.equipmentSlots??slots;
  const [choice,select]=useState<RuleKey>('hp_max');
  const [preview,show]=useState('hp_max');
  const [person,pick]=useState('');
  const assigned=useMemo(()=>characters.filter(c=>c.systemId===draft.id),[characters,draft.id]);
  const dialog=useRef<HTMLElement>(null);
  const [opened,visit]=useState(false);
  const [statusNames,labels]=useState<Record<string,string>>({});
  const dirty=!previous||JSON.stringify(previous)!==JSON.stringify(draft);
  const statusChanges=[...new Set([...Object.keys(draft.statusRules||{}),...Object.keys(previous?.statusRules||{})])]
    .filter(id=>JSON.stringify(draft.statusRules?.[id])!==JSON.stringify(previous?.statusRules?.[id]));
  useEffect(()=>{
    const previous=document.activeElement,overflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    dialog.current?.focus();
    return ()=>{document.body.style.overflow=overflow;if(previous instanceof HTMLElement)previous.focus()};
  },[]);
  useEffect(()=>{
    if(tab===6)visit(true);
    dialog.current?.querySelector('main')?.scrollTo(0,0);
    const reveal=()=>dialog.current?.querySelector('nav button[aria-pressed=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
    reveal();
    window.addEventListener('resize',reveal);
    return ()=>window.removeEventListener('resize',reveal);
  },[tab]);
  const sample=assigned.find(c=>c.id===person)??assigned[0];
  const update=(v:Partial<CharacterSystem>)=>{set({...draft,...v});notice('')};
  const switchTo=(s?:CharacterSystem)=>{base(s);set(s??newSystem(crypto.randomUUID(),''));go(0);notice('');newName('');visit(false);labels({})};
  useEffect(()=>{if(admin)void dmChoices().then(people).catch(e=>notice(e.message))},[admin]);
  useEffect(()=>{
    history([]);
    let active=true;
    if(tab===5&&previous)void versionList(previous.id).then(items=>{if(active)history(items)}).catch(e=>notice(e.message));
    return ()=>{active=false};
  },[tab,previous]);
  let error='';
  try{validateSystem(draft)}catch(e){error=(e as Error).message}
  const compare=(c:CharacterData)=>{
    const old=buildCharacterFormulaContext(c,new Set(),previous);
    const next=buildCharacterFormulaContext(bindCore(c,draft),new Set(),draft);
    return {old,next};
  };
  const save=async()=>{
    if(error||busy)return;
    lock(true);
    try{
      const next=await publishSystem(draft,previous);
      switchTo(next);
      notice(next.name+' • v'+next.revision+' yayımlandı.');
    }catch(e){notice((e as Error).message)}
    finally{lock(false)}
  };
  const changeRule=(value:string)=>update({rules:{...draft.rules,[choice]:value}});
  const dms=draft.dmIds;
  const formulaSample=tab===1&&sample&&!error?compare(sample):null;
  const refs=ruleRefs(choice);
  const metric=choice==='modifier'?'dex_mod':choice;
  const addEntry=()=>{
    const id=crypto.randomUUID(),label=name.trim();
    if(!label)return;
    if(tab===2)update({races:[...draft.races,{id,name:label,hp:100}]});
    else update({classes:[...draft.classes,{id,name:label,multiplier:1}]});
    newName('');
  };
  const menu=(value:string,change:(v:string)=>void)=><select aria-label="Önizleme değeri" value={value} onChange={e=>change(e.target.value)}>
    {stats.concat(['str_mod','dex_mod','con_mod','int_mod','wis_mod','cha_mod']).map(k=><option key={k} value={k}>{title[k]||k}</option>)}
  </select>;
  return createPortal(<div className="cs-overlay cr-overlay" onKeyDown={e=>{
    if(e.key==='Escape'&&!busy)close();
    if(!e.defaultPrevented&&tab===6&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
      e.preventDefault();
      dialog.current?.querySelector<HTMLButtonElement>('.editing .cr-back')?.click();
      requestAnimationFrame(()=>dialog.current?.querySelector<HTMLInputElement>('.cr-finder input[aria-label="Statü ara"]')?.focus());
    }
    if(e.key==='Tab'){
      const focusable=Array.from(dialog.current!.querySelectorAll<HTMLElement>('button:not(:disabled),select:not(:disabled),input:not(:disabled),textarea,summary')).filter(el=>el.getClientRects().length);
      const first=focusable[0],last=focusable[focusable.length-1];
      if(e.shiftKey&&(document.activeElement===first||document.activeElement===dialog.current)){e.preventDefault();last?.focus()}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first?.focus()}
    }
  }}>
    <section ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Character Rules" className="cs-core cs-panel cr">
      <header>
        <h2><span><BookOpen size={21}/></span>Character Rules</h2>
        <select disabled={busy} aria-label="Kural sistemi" value={previous?.id||''} onChange={e=>switchTo(systems.find(s=>s.id===e.target.value))}>
          {!previous&&<option value="">Yeni sistem</option>}
          {systems.map(s=><option value={s.id} key={s.id}>{s.name} • v{s.revision}</option>)}
        </select>
        {admin&&<button disabled={busy} onClick={()=>switchTo()}><Plus size={15}/> Sistem</button>}
        <button className="cr-close" aria-label="Kapat" disabled={busy} onClick={close}><X size={17}/></button>
      </header>
      <div className="cr-body">
      <nav aria-label="Kural bölümleri">
       <span>Yönetim</span>
       {[0,1,11,2,3,6,7,8,9,10,4,5].map(i=>{
         const Icon=icons[i];
         return <button key={i} aria-pressed={i===tab} onClick={()=>{go(i);newName('')}}><Icon size={16}/>{tabs[i]}{i===6&&!!statusChanges.length&&<i/>}</button>
       })}
       <div className="cr-context"><ShieldCheck size={16}/> {admin?'Yönetici':'Sistem DM'}<small>{assigned.length} görünür karakter</small></div>
      </nav>
      <main className={tab===6?'cr-full':''} inert={busy}>
        {tab===0&&<>
          <div className="cr-banner">
            <div><small>SİSTEM AYARLARI</small><h3>{draft.name||'Yeni sistem'}</h3><p>{draft.races.filter(r=>!r.archived).length} ırk <em>·</em> {draft.classes.length} sınıf <em>·</em> {assigned.length} görünür karakter</p></div><Sparkles size={52}/>
          </div>
          <div className="cr-block">
          <h4><Settings2 size={17}/> Sistem ve ilerleme</h4>
          <label>Sistem adı<input value={draft.name} placeholder="Sistem adı" onChange={e=>update({name:e.target.value})}/></label>
          <div className="cs-fields">{(Object.keys(settings) as (keyof typeof settings)[]).map(k=><label key={k}>{settings[k]}
            <input type="number" min={k==='startLevel'?1:0} value={draft[k]} onChange={e=>update({[k]:Number(e.target.value)})}/>
          </label>)}</div>
          <div className="cr-metrics">{[1,5,10,20].map(n=><div key={n}>Seviye {n}<b>{draft.startPoints+(n-1)*draft.pointsPerLevel} puan</b></div>)}</div>
          <small>Ekipman bonusları dağıtılan puana dahil edilmez.</small>
          </div>
          <div className="cr-block"><h4><Users size={17}/> Sistem DM’leri <span>{dms.length}</span></h4>
          {admin?<><select aria-label="DM ata" value="" onChange={e=>update({dmIds:[...dms,e.target.value]})}>
            <option disabled value="">Hesap seç</option>
            {users.filter(u=>!dms.includes(u.id)).map(u=><option value={u.id} key={u.id}>{u.label}</option>)}
          </select>{dms.map(uid=><div className="cs-between" key={uid}>{users.find(u=>u.id===uid)?.label??uid}
            <button onClick={()=>update({dmIds:dms.filter(d=>d!==uid)})}>Kaldır</button></div>)}</>:<p>Bu sistemde formülleri, ırkları ve sınıfları yönetebilir, geçiş yayımlayabilir ve eski sürümlere dönebilirsin. DM atamalarını site yöneticisi yapar.</p>}</div>
        </>}
        {tab===11&&<DamageRulesPanel system={draft} change={rules=>update({rules})}/>}
        {tab===1&&<>
          <div className="cr-block"><div className="cs-between"><h3>Formüller</h3>
            <select aria-label="Formül" value={choice} onChange={e=>select(e.target.value as RuleKey)}>{(Object.keys(ruleNames) as RuleKey[]).map(k=><option value={k} key={k}>{ruleNames[k]}</option>)}</select>
          </div>
          <h4>{ruleNames[choice]}</h4><textarea id="system-formula" aria-label={ruleNames[choice]} value={draft.rules[choice]} onChange={e=>changeRule(e.target.value)}/>
          <div className="cs-chips">{refs.map(x=><button key={x} onClick={()=>{
            const el=document.getElementById('system-formula') as HTMLTextAreaElement;
            const cursor=el.selectionStart+x.length+1;
            changeRule(el.value.slice(0,el.selectionStart)+'@'+x+el.value.slice(el.selectionEnd));
            requestAnimationFrame(()=>{el.focus();el.setSelectionRange(cursor,cursor)});
          }}>@{x}</button>)}</div>
          <small>rounddown, roundup, round, min, max, if ve temel matematik işlemleri. Değişkenler @ ile başlar.</small>
          <div className="cs-between"><button onClick={()=>changeRule(defaults[choice])}><RotateCcw size={14}/> Varsayılan</button>
            {choice==='proficiency'&&<button onClick={()=>changeRule('roundup(@level / 5) + 1')}>Seviye artışı formülünü ekle</button>}
          </div>
          </div>{sample&&<div className="cr-block"><h4><Eye size={16}/> Karakter üzerinde önizle</h4><div className="cs-between"><select aria-label="Örnek karakter" value={sample.id} onChange={e=>pick(e.target.value)}>{assigned.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select>
            {formulaSample&&<b>{choice==='modifier'?'DEX MOD • ':''}{formulaSample.old[metric]??0} → {formulaSample.next[metric]}</b>}</div></div>}
          {choice==='proficiency'&&<small>0 seviye katkısını kapatır. Ekipman ve diğer bonuslar etkin kalır.</small>}
        </>}
        {(tab===2||tab===3)&&<>
          <div className="cs-between"><h3>{tabs[tab]}</h3><input placeholder={tab===2?'Yeni ırk':'Yeni sınıf'} value={name} onChange={e=>newName(e.target.value)}/>
            <button disabled={!name.trim()} onClick={addEntry}><Plus size={14}/> Ekle</button>
          </div>
          <small>{tab===2?'Custom HP seçilen ırklarda Base HP karakterden girilir. Arşivlenmiş ırklar mevcut karakterlerde korunur.':'En yüksek sınıf seviyesi kullanılır. Eşit seviyelerde çarpanların ortalaması alınır.'}</small>
          <div className="cr-table">{tab===2?draft.races.map((r,i)=>{
            const edit=(x:Partial<typeof r>)=>update({races:draft.races.map(v=>v===r?{...v,...x}:v)});
            return <div className="cs-row" key={r.id}>
              <input aria-label="Irk adı" value={r.name} disabled={!i} onChange={e=>edit({name:e.target.value})}/>
              <select aria-label={r.name+' HP türü'} value={r.hp==='custom'?'custom':'fixed'} disabled={!i} onChange={e=>edit({hp:e.target.value==='custom'?'custom':100})}><option value="fixed">Base HP</option><option value="custom">Custom</option></select>
              {r.hp==='custom'?<small>Karakterden</small>:<input aria-label={r.name+' Base HP'} type="number" min={1} value={r.hp} onChange={e=>edit({hp:Number(e.target.value)})}/>}
              {i>0&&<button onClick={()=>edit({archived:!r.archived})}>{r.archived?'Etkinleştir':'Arşivle'}</button>}
            </div>
          }):draft.classes.map(c=>{
            const edit=(x:Partial<typeof c>)=>update({classes:draft.classes.map(v=>v===c?{...v,...x}:v)});
            return <div className="cs-row" key={c.id}>
              <input aria-label="Sınıf adı" value={c.name} onChange={e=>edit({name:e.target.value})}/><span>HP çarpanı</span>
              <input aria-label={c.name+' HP çarpanı'} type="number" step="0.05" min="0.01" value={c.multiplier} onChange={e=>edit({multiplier:Number(e.target.value)})}/>
              <small>× {c.multiplier}</small>
            </div>
          })}</div>
        </>}
        {tab===4&&<>
          <div className="cs-between"><h3>Yayın önizlemesi</h3>{menu(preview,show)}</div>
          {!!statusChanges.length&&<div className="cr-block"><h4>Statü değişiklikleri <span>{statusChanges.length}</span></h4>
            {statusChanges.map(key=>{
              const p=draft.statusRules?.[key],before=previous?.statusRules?.[key];
              const fields:Record<string,string>={rounds:'Süre',damage:'Hasar',roll:'Zar',stack:'Tekrar uygulama',category:'Kategori',trigger:'Hasar tetikleyicisi',countdown:'Tur sayacı',removal:'Kaldırma ve koruma',modifiers:'Bonuslar',name:'Paylaşım',tags:'Kaynak etiketleri'};
              const changes=[p?.spellLevel!==before?.spellLevel?(p?.spellLevel===null?'Büyü değil':p?.spellLevel===undefined?'Seviye kaynaktan':'Büyü Sv. '+p.spellLevel):'',
                ...Object.keys(fields).filter(k=>JSON.stringify(p?.[k as keyof typeof p])!==JSON.stringify(before?.[k as keyof typeof before])).map(k=>fields[k]),
                ...['addTags','removeTags'].flatMap(k=>{
                  const field=k as 'addTags'|'removeTags';
                  if(JSON.stringify(p?.[field])===JSON.stringify(before?.[field]))return [];
                  return p?.[field]?.map(t=>(k==='addTags'?'+ ':'− ')+t)||['Etiketler kaynaktan'];
                })].filter(Boolean);
              return <div className="cr-line" key={key}><b>{statusNames[key]||p?.name||before?.name||key}</b><span>{changes.join(' · ')}</span></div>
            })}
            <small>Kategori ve tetikleyiciler mevcut statülerde de güncellenir. Hasar, süre, bonuslar ve korumalar yeni uygulamalara yansır.</small>
          </div>}
          <p>Yayın, bu sisteme bağlı tüm karakterlerde hesapları günceller. Mevcut HP, XP ve dağıtılan puanlar korunur. Aşağıda erişebildiğin {assigned.length} karakter gösteriliyor.</p>
          {!error&&<table><thead><tr><th>Karakter</th><th>Mevcut</th><th>Yeni</th><th>Fark</th></tr></thead>
            <tbody>{assigned.map(c=>{
              const {old,next}=compare(c),diff=next[preview]-(old[preview]??0);
              return <tr key={c.id}><td>{c.name}</td><td>{old[preview]??0}</td><td>{next[preview]}</td><td>{diff>0?'+':''}{diff}</td></tr>
            })}</tbody></table>}
        </>}
        {(tab===9||tab===10)&&<TalentRules assigned={assigned} update={update} draft={draft} sessions={tab===10}/>}
        {tab===8&&<><h3>Büyü okulları</h3><p>Her satıra bir okul gir. Mevcut büyüler kendi değerlerini korur.</p>
          <textarea className="w-full p-3" rows={10} aria-label="Büyü okulları" defaultValue={draft.spellSchools?.join('\n')} onChange={e=>update({spellSchools:[...new Set(e.target.value.split('\n').map(x=>x.trim()).filter(Boolean))]})}/></>}
        {tab===7&&<>
          <div className="cs-between"><h3>Ekipman slotları</h3>
            <input placeholder="Yeni slot" value={slotName} onChange={e=>setSlotName(e.target.value)}/>
            <button disabled={!slotName.trim()||gear.some(s=>s.name.toLowerCase()===slotName.trim().toLowerCase())} onClick={()=>{update({equipmentSlots:[...gear,{name:slotName.trim(),limit:1}]});setSlotName('')}}>+ Ekle</button>
          </div>
          <small>Kapasite aşılırsa oyuncu uyarılır. Boş kapasite sınırsızdır.</small>
          <div className="cr-table">{gear.map(s=><label key={s.name} className="cs-row"><b>{s.name}</b>
            <input type="number" min="0" aria-label={s.name+' kapasitesi'} placeholder="Sınırsız" value={s.limit??''} onChange={e=>update({equipmentSlots:gear.map(v=>v===s?{...v,limit:e.target.value===''?null:Number(e.target.value)}:v)})}/>
          </label>)}</div>
        </>}
        {(opened||tab===6)&&<div hidden={tab!==6} className="cr-screen"><LibraryPanel original={previous} key={draft.id} system={draft} characters={assigned} change={(statusRules,id,name)=>{labels(old=>({...old,[id]:name}));update({statusRules})}}/></div>}
        {tab===5&&<>
          <h3>Yayımlanan kurallar</h3>
          <p>Önceki sürüm taslak olarak açılır. Mevcut DM atamaları ve sonradan eklenen kayıtlar korunur.</p>
          {!versions.length&&<small>Henüz önceki sürüm yok.</small>}
          {versions.map(v=><div className="cs-between" key={v.revision}><b>v{v.revision} • {v.name}</b><button onClick={()=>{
            if(!previous)return;
            set({...v,revision:previous.revision,dmIds:previous.dmIds,
              races:[...v.races,...previous.races.filter(r=>!v.races.some(x=>x.id===r.id))],
              classes:[...v.classes,...previous.classes.filter(c=>!v.classes.some(x=>x.id===c.id))]});
            go(4);notice('v'+v.revision+' taslak olarak yüklendi.');
          }}>Taslağa geri yükle</button></div>)}
        </>}
      </main></div>
      <footer className="cs-between">
        <span role="status" className={error?'cs-over':''}>{error||info||(dirty?'Yayımlanmamış değişiklikler':'Yayındaki sürüm · v'+draft.revision)}</span>
        <button className="cs-primary" disabled={busy||!!error} onClick={()=>tab===4?void save():go(4)}>
          {busy?'Yayımlanıyor…':tab===4?<>Sisteme yayımla <Check size={17}/></>:<>Önizle <ArrowRight size={16}/></>}
        </button>
      </footer>
    </section>
  </div>,document.body)
}
