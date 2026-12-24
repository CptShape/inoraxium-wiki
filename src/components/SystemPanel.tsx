import {LibraryPanel} from './StatusLibrary';
import {useEffect,useState} from 'react';
import {Settings2, X, Plus, RotateCcw} from 'lucide-react';
import {newSystem,ruleNames,ruleRefs,validateSystem,defaults,bindCore,type CharacterSystem,type RuleKey} from '../lib/characterSystems';
import {dmChoices,publishSystem,versionList} from '../lib/characterSystemStore';
import {buildCharacterFormulaContext} from '../lib/characterContext';
import type {CharacterData} from '../types/character';

const tabs=['Genel','Formüller','Irklar','Sınıflar','Geçiş ve önizleme','Geçmiş','Statüler'];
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
  const [choice,select]=useState<RuleKey>('hp_max');
  const [preview,show]=useState('hp_max');
  const [person,pick]=useState('');
  const assigned=characters.filter(c=>c.systemId===draft.id);
  const sample=assigned.find(c=>c.id===person)??assigned[0];
  const update=(v:Partial<CharacterSystem>)=>{set({...draft,...v});notice('')};
  const switchTo=(s?:CharacterSystem)=>{base(s);set(s??newSystem(crypto.randomUUID(),''));go(0);notice('');newName('')};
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
  const formulaSample=sample&&!error?compare(sample):null;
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
  return <div className="cs-overlay" onKeyDown={e=>{if(e.key==='Escape'&&!busy)close()}}>
    <section role="dialog" aria-modal="true" aria-label="Character Rules" className="cs-core cs-panel">
      <header className="cs-between">
        <h2><Settings2 size={20}/> Character Rules</h2>
        <select disabled={busy} aria-label="Kural sistemi" value={previous?.id||''} onChange={e=>switchTo(systems.find(s=>s.id===e.target.value))}>
          {!previous&&<option value="">Yeni sistem</option>}
          {systems.map(s=><option value={s.id} key={s.id}>{s.name} • v{s.revision}</option>)}
        </select>
        {admin&&<button disabled={busy} onClick={()=>switchTo()}><Plus size={15}/> Sistem</button>}
        <button aria-label="Kapat" disabled={busy} onClick={close}><X size={17}/></button>
      </header>
      <nav>{tabs.map((label,i)=><button key={i} aria-pressed={i===tab} onClick={()=>{go(i);newName('')}}>{label}</button>)}</nav>
      <main>
        {tab===0&&<>
          <h3>Sistem ve ilerleme</h3>
          <label>Sistem adı<input value={draft.name} placeholder="Sistem adı" onChange={e=>update({name:e.target.value})}/></label>
          <div className="cs-fields">{(Object.keys(settings) as (keyof typeof settings)[]).map(k=><label key={k}>{settings[k]}
            <input type="number" min={k==='startLevel'?1:0} value={draft[k]} onChange={e=>update({[k]:Number(e.target.value)})}/>
          </label>)}</div>
          <small>Seviye 1 • {draft.startPoints} puan. Seviye 10 • {draft.startPoints+9*draft.pointsPerLevel} puan. Ekipman bonusları harcanan puana dahil edilmez.</small>
          <h3>Sistem DM’leri</h3>
          {admin?<><select aria-label="DM ata" value="" onChange={e=>update({dmIds:[...dms,e.target.value]})}>
            <option disabled value="">Hesap seç</option>
            {users.filter(u=>!dms.includes(u.id)).map(u=><option value={u.id} key={u.id}>{u.label}</option>)}
          </select>{dms.map(uid=><div className="cs-between" key={uid}>{users.find(u=>u.id===uid)?.label??uid}
            <button onClick={()=>update({dmIds:dms.filter(d=>d!==uid)})}>Kaldır</button></div>)}</>:<p>Bu sistemde formülleri, ırkları ve sınıfları yönetebilir, geçiş yayımlayabilir ve eski sürümlere dönebilirsin. DM atamalarını site yöneticisi yapar.</p>}
        </>}
        {tab===1&&<>
          <div className="cs-between"><h3>Kural düzenleyici</h3>
            <select aria-label="Formül" value={choice} onChange={e=>select(e.target.value as RuleKey)}>{(Object.keys(ruleNames) as RuleKey[]).map(k=><option value={k} key={k}>{ruleNames[k]}</option>)}</select>
          </div>
          <textarea id="system-formula" aria-label={ruleNames[choice]} value={draft.rules[choice]} onChange={e=>changeRule(e.target.value)}/>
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
          {sample&&<div className="cs-between"><select aria-label="Örnek karakter" value={sample.id} onChange={e=>pick(e.target.value)}>{assigned.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select>
            {formulaSample&&<b>{choice==='modifier'?'DEX MOD • ':''}{formulaSample.old[metric]??0} → {formulaSample.next[metric]}</b>}</div>}
          {choice==='proficiency'&&<small>0 seviye katkısını kapatır. Ekipman ve diğer bonuslar etkin kalır.</small>}
        </>}
        {(tab===2||tab===3)&&<>
          <div className="cs-between"><h3>{tabs[tab]}</h3><input placeholder={tab===2?'Yeni ırk':'Yeni sınıf'} value={name} onChange={e=>newName(e.target.value)}/>
            <button disabled={!name.trim()} onClick={addEntry}><Plus size={14}/> Ekle</button>
          </div>
          <small>{tab===2?'Custom HP seçilen ırklarda Base HP karakterden girilir. Arşivlenmiş ırklar mevcut karakterlerde korunur.':'En yüksek sınıf seviyesi kullanılır. Eşit seviyelerde çarpanların ortalaması alınır.'}</small>
          {tab===2?draft.races.map((r,i)=>{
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
              <small title={c.id}>{c.id}</small>
            </div>
          })}
        </>}
        {tab===4&&<>
          <div className="cs-between"><h3>Toplu kural geçişi</h3>{menu(preview,show)}</div>
          <p>Yayın, bu sisteme bağlı tüm karakterlerde hesapları günceller. Mevcut HP, XP ve dağıtılan puanlar korunur. Aşağıda erişebildiğin {assigned.length} karakter gösteriliyor.</p>
          {!error&&<table><thead><tr><th>Karakter</th><th>Mevcut</th><th>Yeni</th><th>Fark</th></tr></thead>
            <tbody>{assigned.map(c=>{
              const {old,next}=compare(c),diff=next[preview]-(old[preview]??0);
              return <tr key={c.id}><td>{c.name}</td><td>{old[preview]??0}</td><td>{next[preview]}</td><td>{diff>0?'+':''}{diff}</td></tr>
            })}</tbody></table>}
        </>}
        {tab===6&&<LibraryPanel key={draft.id} system={draft} characters={assigned} change={statusRules=>update({statusRules})}/>}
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
      </main>
      <footer className="cs-between">
        <span role="status" className={error?'cs-over':''}>{error||info||'Değişiklikler henüz yayımlanmadı.'}</span>
        <button className="cs-primary" disabled={busy||!!error} onClick={()=>tab===4?void save():go(4)}>
          {busy?'Yayımlanıyor…':tab===4?'Sisteme yayımla':'Önizle'}
        </button>
      </footer>
    </section>
  </div>
}
