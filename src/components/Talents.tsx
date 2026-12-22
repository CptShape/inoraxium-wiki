import {useId, useState, type ReactNode} from 'react';
import {ChevronDown, Dices, Feather, Pencil, Plus, Search, Sparkles, Trash2, X} from 'lucide-react';
import type {CharacterAction, CharacterFeature, StatusEffect} from '../types/character';
import {emptyAutomation} from '../lib/actionBlueprint';
import {actionKey, fold, type ActionCombo} from '../lib/actionCombos';
import './talents.css';

type Talent = CharacterFeature;
type Props = {
  items:Talent[];
  change:(items:Talent[])=>void;
  editable:boolean;
  testing:boolean;
  targets:{id:string;name:string}[];
  inventory:{id:string;name:string}[];
  combos:ActionCombo[];
  pins:string[];
  onRemove:(ids:string[])=>void;
  action:(item:Talent,action:CharacterAction)=>ReactNode;
  variables:(item:Talent,patch:(v:Partial<Talent>)=>void)=>ReactNode;
  usage:(a:CharacterAction,update:(fn:(current:CharacterAction)=>CharacterAction)=>void)=>ReactNode;
};

const talentGroup=(item:Talent)=>item.group.trim()||'Genel';
const id=()=>crypto.randomUUID();
const keyFor=(item:Talent,a:CharacterAction)=>actionKey({source:'features',entryId:item.id,actionId:a.id});

export function Talents(p:Props){
  const groupsId=useId();
  const [query,search]=useState('');
  const [group,filter]=useState('');
  const [kind,select]=useState('');
  const [creating,create]=useState(false);
  const [editing,edit]=useState('');
  const groups=[...new Set(p.items.map(talentGroup))];
  const current=groups.includes(group)?group:'';
  const results=p.items.filter(t=>{
    if(current&&talentGroup(t)!==current)return false;
    if(kind==='passive'&&t.actions?.length||kind==='action'&&!t.actions?.length)return false;
    return fold([t.name,t.description,t.group,...(t.actions||[]).map(a=>a.name+' '+a.description)].join(' ')).includes(fold(query));
  });
  const clear=()=>{search('');filter('');select('')};
  const reset=()=>{clear();create(false);edit('')};
  const categories=[...new Set(results.map(talentGroup))];
  const createTalent=(name:string,category:string)=>{
    const t:Talent={id:id(),name:name.trim(),group:category.trim()||'Genel',description:'',active:true,effects:[],actions:[]};
    if(!t.name)return;
    p.change([t,...p.items]);reset();edit(t.id);
  };
  return <section className="talent-book" aria-label="Talent">
    <header>
      <div><h2><Feather size={22}/> Talent <small>{p.items.length}</small></h2>
      <p>Kalıcı yetenekler ve bunlara bağlı aksiyonlar</p></div>
      {p.editable&&<button className="hero-btn" aria-expanded={creating} onClick={()=>create(!creating)}><Plus size={16}/>Talent ekle</button>}
    </header>
    {p.testing&&<p className="talent-test">Test Mode açık. Denediğin aksiyonlar kaynak harcamaz. Düzenlemeler kaydedilir.</p>}
    <datalist id={groupsId}>{groups.map(g=><option value={g} key={g}/>)}</datalist>
    {creating&&p.editable&&<form className="talent-create" onSubmit={e=>{
      e.preventDefault();
      const data=new FormData(e.currentTarget);
      createTalent(String(data.get('name')),String(data.get('group')));
    }}>
      <label>Talent adı<input name="name" autoFocus required pattern=".*\S.*" maxLength={100} placeholder="Örn. Rune Reading"/></label>
      <label>Grup<input name="group" list={groupsId} defaultValue={current} maxLength={60} placeholder="Genel"/></label>
      <button className="hero-btn" type="submit">Oluştur</button>
      <button type="button" onClick={()=>create(false)}>İptal</button>
    </form>}
    {!!p.items.length&&<div className="talent-filters">
      <label className="desk-search"><Search size={16}/><input type="search" aria-label="Talent ara" value={query}
        placeholder="Talent, açıklama veya aksiyon ara…" onChange={e=>search(e.target.value)}/></label>
      <select aria-label="Talent grubu" value={current} onChange={e=>filter(e.target.value)}>
        <option value="">Tüm gruplar</option>{groups.map(g=><option key={g}>{g}</option>)}
      </select>
      <select aria-label="Talent türü" value={kind} onChange={e=>select(e.target.value)}>
        <option value="">Tüm türler</option><option value="passive">Pasif</option><option value="action">Aksiyonlu</option>
      </select>
    </div>}
    {!results.length&&<div className="desk-empty"><Feather size={28}/>
      <h3>{p.items.length?'Eşleşen talent bulunamadı':'Henüz talent yok'}</h3>
      {p.items.length?<button onClick={clear}>Filtreleri temizle</button>:p.editable&&<p>Bir yetenek ekleyip kalıcı bonuslarını ve aksiyonlarını tanımlayabilirsin.</p>}
    </div>}
    {categories.map(g=><details className="talent-category" key={g} open>
      <summary><ChevronDown size={17}/>{g}<small>{results.filter(t=>talentGroup(t)===g).length}</small></summary>
      <div className="talent-grid">
      {results.filter(t=>talentGroup(t)===g).map(t=>{
        const actions=t.actions||[];
        const patch=(v:Partial<Talent>)=>p.change(p.items.map(other=>t.id===other.id?{...other,...v}:other));
        const changeEffect=(e:StatusEffect,v:Partial<StatusEffect>)=>patch({effects:t.effects.map(x=>x===e?{...x,...v}:x)});
        const remove=(a?:CharacterAction)=>{
          const ids=(a?[a]:actions).map(action=>keyFor(t,action));
          const used=p.combos.filter(c=>c.steps.some(s=>ids.includes(actionKey(s))));
          if(used.length){window.alert('Önce şu combolardan ilgili adımları çıkar: '+used.map(c=>c.name).join(', '));return;}
          if(!window.confirm((a||t).name+' silinsin mi?'+(ids.some(key=>p.pins.includes(key))?' Favorilerden de kaldırılacak.':'')))return;
          if(a)patch({actions:actions.filter(x=>x.id!==a.id)});
          else {p.change(p.items.filter(x=>x.id!==t.id));edit('');}
          p.onRemove(ids);
        };
        const open=p.editable&&editing===t.id;
        const enabled=t.active!==false;
        return <article key={t.id} aria-label={t.name} className="play-action talent-card" data-edit={open} data-enabled={enabled}>
          <div className="talent-top">
            <div><small>{actions.length?'Aksiyonlu':'Pasif'}{!enabled?' · Devre dışı':''}</small><h3>{t.name||'Adsız talent'}</h3></div>
            {p.editable&&<button aria-expanded={open} aria-label={(open?'Düzenlemeyi kapat · ':'Düzenle · ')+t.name}
              onClick={()=>{if(!open)clear();edit(open?'':t.id)}}>{open?<X size={16}/>:<Pencil size={15}/>}</button>}
          </div>
          {!open&&<><p>{t.description}</p>
            <div className="action-summary">
              {t.effects.filter(e=>e.active!==false).map(e=><span className="gain" key={e.id||e.targetId}>
                {p.targets.find(x=>x.id===e.targetId)?.name||e.targetId} {Number(e.value)>0?'+':''}{e.value}</span>)}
              {t.experimentRetry&&<span className="gain">∞ Deney reroll</span>}
              {(['start','end'] as const).map(phase=>t.rewards?.[phase]&&<span className="gain" key={phase}>
                {phase==='start'?'Başlangıç':'Bitiş'} · +1 {p.inventory.find(i=>i.id===t.rewards?.[phase])?.name||'Eksik eşya'}</span>)}
              {t.grantedTraits?.map(tag=><span className="gain" key={tag}>{tag}</span>)}
            </div></>}
          {open&&<div className="talent-editor">
            <div className="talent-fields">
              <label>Talent adı<input maxLength={100} value={t.name} onChange={e=>patch({name:e.target.value})}/></label>
              <label>Grup<input list={groupsId} defaultValue={t.group} maxLength={60} key={t.group} onBlur={e=>patch({group:e.target.value.trim()||'Genel'})}/></label>
              <label className="talent-toggle"><input type="checkbox" checked={enabled} onChange={e=>patch({active:e.target.checked})}/>Etkin</label>
            </div>
            <label>Açıklama<textarea rows={3} value={t.description} onChange={e=>patch({description:e.target.value})}/></label>
            <div className="talent-top"><h4>Kalıcı bonuslar</h4>
              <button disabled={!p.targets.length} onClick={()=>patch({effects:[...t.effects,{effectType:'attribute',id:id(),targetId:p.targets[0].id,value:'0',active:true}]})}><Plus size={14}/>Bonus ekle</button>
            </div>
            {t.effects.map((effect,i)=><div key={effect.id||i} className="talent-fields">
              <label>Özellik<select value={effect.targetId} onChange={e=>changeEffect(effect,{targetId:e.target.value,targetLabel:e.target.selectedOptions[0].text})}>
                {!p.targets.some(x=>x.id===effect.targetId)&&<option value={effect.targetId}>{effect.targetId} (eksik)</option>}
                {p.targets.map(x=><option value={x.id} key={x.id}>{x.name} ({x.id})</option>)}
              </select></label>
              <label>Değer veya formül<input placeholder="+2" value={effect.value} onChange={e=>changeEffect(effect,{value:e.target.value})}/></label>
              <button aria-label="Bonusu sil" onClick={()=>patch({effects:t.effects.filter(x=>x!==effect)})}><Trash2 size={15}/></button>
            </div>)}
            <details><summary>Deney zarları ve savaş ödülleri</summary>
              <label className="talent-toggle"><input type="checkbox" checked={!!t.experimentRetry} onChange={e=>patch({experimentRetry:e.target.checked})}/>Başarısız deney zarlarını sınırsız tekrar et</label>
              <div className="talent-fields">
                {(['start','end'] as const).map(phase=><label key={phase}>{phase==='start'?'Savaş başında +1':'Savaş sonunda +1'}
                  <select value={t.rewards?.[phase]||''} onChange={e=>patch({rewards:{...t.rewards,[phase]:e.target.value}})}>
                    <option value="">Ödül yok</option>
                    {t.rewards?.[phase]&&!p.inventory.some(i=>i.id===t.rewards?.[phase])&&<option value={t.rewards[phase]}>Eksik eşya</option>}
                    {p.inventory.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}
                  </select>
                </label>)}
              </div>
            </details>
            <details><summary>Yerel değişkenler ({t.localVariables?.length||0})</summary>{p.variables(t,patch)}</details>
            <div className="talent-top"><h4>Aksiyonlar</h4><button onClick={()=>patch({actions:[...actions,{id:id(),name:'Yeni aksiyon',description:'',cost:'',usageRemaining:'',category:'Utility',manualOutcome:true,automation:emptyAutomation(),macros:[]}]})}><Plus size={14}/>Aksiyon ekle</button></div>
          </div>}
          {actions.map(a=>{
            const update=(v:Partial<CharacterAction>)=>patch({actions:actions.map(x=>x.id===a.id?{...x,...v}:x)});
            return <div className="talent-action" key={a.id}>
              {open?<div className="talent-editor">
                <div className="talent-fields">
                  <label>Aksiyon adı<input value={a.name} onChange={e=>update({name:e.target.value})}/></label>
                  <label>Tür<select value={a.category||'Utility'} onChange={e=>update({category:e.target.value as CharacterAction['category']})}>
                    {['Utility','Attack','Defense','Control','Heal'].map(v=><option key={v}>{v}</option>)}
                  </select></label>
                  <button aria-label="Aksiyonu sil" onClick={()=>remove(a)}><Trash2 size={15}/></button>
                </div>
                <label>Aksiyon açıklaması<textarea rows={2} value={a.description} onChange={e=>update({description:e.target.value})}/></label>
                <div className="talent-top"><button onClick={()=>update({macros:[...a.macros||[],{id:id(),name:'Check',formula:'1d20'}]})}><Dices size={16}/>Zar ekle</button>
                  <small>AP, kaynak, hedef ve statü ayarları için alttaki kalemi kullan.</small></div>
                {a.macros?.map(m=>{
                  const change=(v:Partial<typeof m>)=>update({macros:a.macros?.map(x=>x.id===m.id?{...x,...v}:x)});
                  return <div key={m.id} className="talent-fields">
                    <label>Zar adı<input value={m.name} onChange={e=>change({name:e.target.value})}/></label>
                    <label>Formül<input value={m.formula} onChange={e=>change({formula:e.target.value})}/></label>
                    <button aria-label="Zarı sil" onClick={()=>update({macros:a.macros?.filter(x=>x.id!==m.id)})}><Trash2 size={15}/></button>
                  </div>;
                })}
                <details><summary>Kullanım ve yenilenme</summary><small>Sınırsız kullanım için boş bırak. Yenilenecek hak sayısını Gain alanına yaz.</small><div className="desk-tools">{p.usage(a,fn=>update(fn(a)))}</div></details>
              </div>:<><h4><Sparkles size={14}/>{a.name}</h4>{a.description!==t.description&&<p>{a.description}</p>}</>}
              {p.action(t,a)}
            </div>;
          })}
          {open&&<footer><button className="talent-danger" onClick={()=>remove()}><Trash2 size={14}/>Talent sil</button>
            <button onClick={()=>edit('')}>Düzenlemeyi bitir</button></footer>}
        </article>;
      })}
      </div>
    </details>)}
  </section>;
}
