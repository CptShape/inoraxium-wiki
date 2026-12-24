import {useState} from 'react';
import {coreBars,coreIds,type CoreProfile} from '../lib/characterSystems';
import {bloodDefaults,bloodState,validBlood,type BloodConfig} from '../lib/personalRules';
import {fatigueText} from '../lib/exhaustion';
import type {CharacterBar,CustomAttribute} from '../types/character';
import './sheetViews.css';

type Values=Record<string,number>;
const groups=[
 ['Vitality','bar_hp','bar_armor'],['Action Points','bar_cap','bar_map','bar_rap'],
 ['Progression','bar_xp'],['Conditions','bar_exhaustion','bar_death_success','bar_death_fail']
];
const armor=['No Armor','Light','Medium','Heavy','Encumbered'];
const labels:Record<string,string>={hp_class_multiplier:'Class HP ×',initiative_base:'Initiative',ap_combat:'Combat AP',ap_movement:'Movement AP',ap_reaction:'Reaction AP',armor_type:'Armor Type',armor_max:'Max Armor',hp_max:'Max HP',hp_base:'Base HP',level_mod:'Level MOD',bonus_points:'Bonus points'};
const label=(id:string,attrs:CustomAttribute[])=>labels[id]||attrs.find(a=>a.id===id)?.name||id.replace(/_/g,' ').toUpperCase();
const display=(id:string,v:Values)=>id==='armor_type'?armor[v[id]]??v[id]:v[id]??0;
const barMax=(b:CharacterBar,v:Values)=>v[b.id+(b.mode==='resource'?'_reset':'_max')]??Number(b.maxValue);
type View={bars:CharacterBar[];v:Values;attrs:CustomAttribute[];detail:(id:string)=>void;core:CoreProfile};
export function Resources({bars,v,attrs,detail,core}:View){
 const blood=bloodState(core,bars);
 const meter=(b:CharacterBar)=>{
   const n=v[b.id+'_current']||0,m=barMax(b,v);
   return <button className="desk-meter sv-meter" key={b.id} onClick={()=>detail(b.id)}>
     <div><span>{b.name}</span><b>{n}{Number.isFinite(m)&&' / '+m}</b></div>
     {m>0&&<progress style={{accentColor:b.color}} max={m} value={Math.max(0,n)}/>}
     {blood&&b.id==='bar_blood'&&<small>{blood.label} · {blood.effects}</small>}
   </button>
 };
 const named=(ids:string[])=>ids.map(id=>bars.find(b=>b.id===id)).filter((b):b is CharacterBar=>!!b).map(meter);
 const specials=bars.filter(b=>!coreBars.has(b.id));
 return <div className="sv-resources">
   {named(['bar_hp','bar_armor'])}
   <div className="sv-inline">{['ac','armor_type','initiative_base','proficiency'].map(k=><button key={k} onClick={()=>detail(k)}><small>{label(k,attrs)}</small><b>{display(k,v)}</b></button>)}</div>
   <div className="sv-inline">{named(['bar_cap','bar_map','bar_rap'])}</div>
   <div className="sv-inline sv-minor">{named(['bar_xp','bar_exhaustion'])}</div>
   <div className="sv-inline sv-minor">{named(['bar_death_success','bar_death_fail'])}</div>
   {!!specials.length&&<><h4>Special resources</h4>{specials.map(meter)}</>}
   <div className="desk-attributes">{attrs.filter(a=>a.favorite&&!['ac','armor_type','initiative_base','proficiency','ap_combat','ap_movement','ap_reaction','hp_max','armor_max'].includes(a.id)).map(a=>
     <button key={a.id} onClick={()=>detail(a.id)}>{a.name} <b>{v[a.id]}</b></button>)}</div>
 </div>
}
export function StatDialog({id,bars,v,attrs,detail,history,close,formula,core}:View&{id:string;close:()=>void;formula:string;history:Record<string,{label:string;value:number}[]>}){
 const bar=bars.find(b=>b.id===id);
 const key=bar?String(bar.resetValue||bar.maxValue||'').match(/^@([\w-]+)$/)?.[1]||id+'_current':id;
 const isMod=key.endsWith('_mod')&&!attrs.some(a=>a.id===key);
 const expression=isMod?formula.replace(/@value/g,'@'+key.slice(0,-4)):attrs.find(a=>a.id===key)?.value;
 const refs=Array.from(new Set(expression?.match(/@[\w-]+/g)||[]));
 const effects=[...history[key]||[]];
 const blood=bloodState(core,bars);
 if(blood?.mod&&isMod)effects.push({label:'Blood · '+blood.label,value:-blood.mod});
 if(key==='armor_max'&&v.armor_base)effects.push({label:'Armor Bonus',value:v.armor_base});
 const rest=Math.round(((v[key]||0)-effects.reduce((sum,x)=>sum+x.value,0))*10000)/10000;
 return <div className="cs-overlay" onMouseDown={e=>{if(e.target===e.currentTarget)close()}} onKeyDown={e=>{if(e.key==='Escape')close()}}>
   <section role="dialog" aria-modal="true" aria-label="Bonus dökümü" className="cs-core cs-picker">
    <div className="cs-between"><h2>{bar?.name||label(id,attrs)}</h2><button autoFocus onClick={close}>Kapat</button></div>
    {bar&&<strong>{v[id+'_current']} / {barMax(bar,v)}</strong>}
    {bar?.id==='bar_exhaustion'&&<p>{fatigueText[v.bar_exhaustion_current]}</p>}
    {bar?.id==='bar_blood'&&blood&&<p>{blood.label} · {blood.effects}</p>}
    {expression&&<code>{expression}</code>}
    <div className="cs-chips">{refs.map(ref=><button key={ref} onClick={()=>detail(ref.slice(1))}>{label(ref.slice(1),attrs)} · {v[ref.slice(1)]}</button>)}</div>
    {effects.map((a,i)=><div key={i} className="cs-between"><span>{a.label}</span><b>{a.value>0?'+':''}{a.value}</b></div>)}
    {!!rest&&<div className="cs-between"><span>{effects.length?'Kurallar ve sınırlar':'Değer'}</span><b>{rest}</b></div>}
    <div className="cs-between sv-total"><span>{bar&&key!==id+'_current'?'Kapasite':'Toplam'}</span><strong>{display(key,v)}</strong></div>
   </section>
 </div>
}
export function Overview({bars,v,attrs,detail,skills,resistances}:View&{skills:CustomAttribute[];resistances:CustomAttribute[]}){
 const secondary=new Set([...skills,...resistances].map(a=>a.id));
 const main=['str','dex','con','int','wis','cha'];
 const list=[['Main Attributes',...main.flatMap(k=>[k,k+'_mod'])],['Progression','level','level_mod','bonus_points','bar_xp'],['Vitality','hp_base','hp_class_multiplier','hp_max','bar_hp','bar_exhaustion','bar_death_success','bar_death_fail'],['Defence','ac','armor_type','armor_max','armor_base','bar_armor'],['Combat','initiative_base','bar_cap','bar_map','bar_rap','proficiency'],['Special resources',...bars.filter(b=>!coreBars.has(b.id)).map(b=>b.id)],['Skills',...skills.map(a=>a.id)],['Resistances',...resistances.map(a=>a.id)],['Other',...attrs.filter(a=>!coreIds.has(a.id)&&!secondary.has(a.id)).map(a=>a.id)]];
 return <div className="cs-core sv-overview">{list.filter(a=>a.length>1).map(([name,...keys])=><section key={name}><h3>{name}</h3><div className="sv-grid">{keys.map(id=>{
   const b=bars.find(a=>a.id===id);
   return <button className="cs-between" key={id} onClick={()=>detail(id)}><span>{b?.name||label(id,attrs)}</span><b>{b?v[id+'_current']+' / '+barMax(b,v):display(id,v)}</b></button>
 })}</div></section>)}</div>
}
export function CoreBarList({bars,v,detail,change,disabled}:{bars:CharacterBar[];v:Values;detail:(id:string)=>void;change:(id:string,value:string)=>void;disabled:boolean}){
 return <div className="cs-core sv-overview">{groups.map(([name,...ids])=><section key={name}><h3>{name}</h3><div className="sv-grid">{ids.map(id=>{
   const b=bars.find(b=>b.id===id);
   if(!b)return null;
   const m=barMax(b,v);
   return <div className="sv-bar" key={id}>
     <div className="cs-between"><label htmlFor={'v-'+id}>{b.name}</label>
     <input id={'v-'+id} disabled={disabled} type="number" min={0} value={b.currentValue} onFocus={e=>e.target.select()} onChange={e=>change(id,String(Math.max(0,Math.min(id==='bar_exhaustion'?4:id.startsWith('bar_death')?3:Infinity,Math.floor(Number(e.target.value))))))}/>
     <button onClick={()=>detail(id)}>/ {m}</button></div>
     {m>0&&<progress max={m} style={{accentColor:b.color}} value={v[id+'_current']||0}/>}
     {id==='bar_exhaustion'&&<small>{fatigueText[Number(b.currentValue)]}</small>}
   </div>
 })}</div></section>)}</div>
}
const bloodFields={weak:'Hafif zayıflık eşiği',dizzy:'Baş dönmesi eşiği',extreme:'Aşırı zayıflık eşiği',critical:'Organ yetmezliği eşiği',weakMod:'Hafif MOD kaybı',strongMod:'Ağır MOD kaybı',firstAP:'İlk C.AP kaybı',secondAP:'İkinci C.AP kaybı',firstMove:'İlk M.AP kaybı (%)',secondMove:'İkinci M.AP kaybı (%)',dc:'Bayılma DC tabanı'};
export function PersonalRules({core,bars,change,disabled,setBars,level}:{core:CoreProfile;bars:CharacterBar[];change:(p:CoreProfile)=>void;disabled:boolean;setBars:(b:CharacterBar[])=>void;level:number}){
 const [draft,edit]=useState<BloodConfig>();
 const [limit,setLimit]=useState<number>();
 const b=draft||core.blood,ring=core.ring;
 const max=limit??Number(bars.find(x=>x.id==='bar_blood')?.maxValue);
 const state=bloodState({...core,blood:b},bars);
 return <div className="cs-core sv-overview">
   <h2>Scripts</h2>
   {!b&&!ring&&<p>Bu karakter için özel otomasyon yok. Ortak kurallar otomatik çalışır.</p>}
   {b&&<section><div className="cs-between"><h3>Blood · {state?.n??0} / {max}</h3>
     <button disabled={disabled} aria-pressed={core.blood?.enabled} onClick={()=>{edit(undefined);change({...core,blood:{...core.blood!,enabled:!core.blood?.enabled}})}}>{core.blood?.enabled?'Açık':'Kapalı'}</button></div>
     {state&&<p>{state.label} · {state.effects}{state.next!==undefined?' · Sonraki eşik '+state.next:''}</p>}
     <details><summary>Etki önizlemesi ve parametreler</summary>
     {[max,b.weak,b.dizzy,b.extreme,b.critical,0].map((n,i,stages)=>{
       const s=bloodState({blood:{...b,enabled:true}},[{id:'bar_blood',name:'Blood',currentValue:String(n),maxValue:String(max)}])!;
       return <div key={i} className="cs-between"><b>{i===5?'0':(stages[i+1]+1)+'–'+n} · {s.label}</b><span>{s.effects}</span></div>
     })}
     <fieldset disabled={disabled}><div className="sv-grid">
       <label>Maximum Blood<input type="number" min={1} value={max} onChange={e=>setLimit(Number(e.target.value))}/></label>
       {(Object.keys(bloodFields) as (keyof typeof bloodFields)[]).map(k=><label key={k}>{bloodFields[k]}<input type="number" min={0} value={b[k]} onChange={e=>edit({...b,[k]:Number(e.target.value)})}/></label>)}
     </div>
     <label><span><input type="checkbox" checked={b.carry} onChange={()=>edit({...b,carry:!b.carry})}/> Dizzy aşamasında hafif MOD kaybı sürsün</span></label>
     <small>Tur sonunda d20 &lt; {b.dc} − Blood ise bayılma. Yüzde kayıpları yukarı yuvarlanır.</small>
     {(!Number.isSafeInteger(max)||!validBlood(b,max))&&<p role="alert">Eşikler azalan sırada, yüzdeler 0–100 arasında olmalı.</p>}
     <div className="cs-between"><button onClick={()=>{edit({...bloodDefaults,enabled:b.enabled});setLimit(40)}}>Varsayılanlar</button>
     <button disabled={!Number.isSafeInteger(max)||!validBlood(b,max)} onClick={()=>{change({...core,blood:b});setBars(bars.map(x=>x.id==='bar_blood'?{...x,maxValue:String(max)}:x));edit(undefined);setLimit(undefined)}}>Kaydet</button></div></fieldset></details>
   </section>}
   {ring&&<section><div className="cs-between"><h3>Ferferi · Ilgen yüzüğü</h3><button disabled={disabled} aria-pressed={ring.enabled} onClick={()=>change({...core,ring:{...ring,enabled:!ring.enabled}})}>{ring.enabled?'Açık':'Kapalı'}</button></div>
   <p>Son hakta +{ring.armor*level} zırh. {ring.legacy?'Mevcut zırh sınırı korunur.':'Long Rest’e kadar Reaction kapanır.'}</p>
   <fieldset disabled={disabled}><div className="cs-fields">{(['charges','armor'] as const).map(k=><label key={k}>{k==='armor'?'Seviye başına zırh':'Long Rest hakları'}<input type="number" min={1} value={ring[k]} onChange={e=>{const n=Math.floor(Number(e.target.value));if(n>0&&Number.isSafeInteger(n)){
      change({...core,ring:{...ring,[k]:n}});if(k==='charges')setBars(bars.map(b=>b.id==='bar_ferferi'?{...b,maxValue:String(n),resetValue:String(n)}:b))
   }}}/></label>)}</div></fieldset></section>}
 </div>
}
