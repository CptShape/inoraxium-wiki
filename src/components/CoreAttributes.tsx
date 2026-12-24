import {useState} from 'react';
import {Plus, Minus, X, Sparkles, Swords, Footprints, HeartPulse, Brain, Eye, Crown, Dices, Layers} from 'lucide-react';
import {allocated,budget,classMultiplier,raceOf,type CharacterSystem,type CoreProfile} from '../lib/characterSystems';

import type {CustomAttribute,CharacterBar} from '../types/character';
import './characterSystems.css';

type Props={
  system:CharacterSystem;profile:CoreProfile;change:(value:CoreProfile)=>void;disabled:boolean;
};
function NumberBox({label,value,min=0,set}:{label:string;value:number;min?:number;set:(n:number)=>void}){
  return <div className="cs-step">
    <button type="button" aria-label={label+' azalt'} disabled={value<=min} onClick={()=>set(value-1)}><Minus size={14}/></button>
    <input aria-label={label} type="number" min={min} value={value} onFocus={e=>e.target.select()}
      onChange={e=>set(Math.max(min,Math.trunc(Number(e.target.value)||0)))}/>
    <button type="button" aria-label={label+' artır'} onClick={()=>set(value+1)}><Plus size={14}/></button>
  </div>;
}
export function Lineage({system:s,profile:p,change,disabled,part}:Props&{part?:'race'|'classes'}){
  const race=raceOf(s,p);
  return <fieldset className="cs-core cs-lineage" disabled={disabled}>
    {part!=='classes'&&<div className="cs-fields">
      <label>Irk<select aria-label="Irk" value={p.raceId} onChange={e=>change({...p,raceId:e.target.value})}>
        {s.races.filter(r=>!r.archived||r.id===p.raceId).map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
      </select></label>
      {p.raceId==='custom'&&<label>Irk adı<input required value={p.customName} placeholder="Irk adı" onChange={e=>change({...p,customName:e.target.value})}/></label>}
      {race?.hp==='custom'?<label>Base HP<input type="number" min={1} value={p.customHP} onFocus={e=>e.target.select()}
        onChange={e=>change({...p,customHP:Math.max(1,Math.trunc(Number(e.target.value)))})}/></label>:
        <label>Base HP<output>{race?.hp}</output></label>}
    </div>}
    {part!=='race'&&<><div className="cs-between"><strong>Sınıflar</strong><span title="En yüksek seviyeli sınıfların ortalaması">HP ×{+classMultiplier(s,p).toFixed(4)}</span></div>
    {p.legacyClasses?.map((name,i)=><div className="cs-between" key={i}>
      <small>{name} • Sistemde eşleşme yok</small>
      <button onClick={()=>change({...p,legacyClasses:p.legacyClasses?.filter((_,j)=>j!==i)})}>Kaldır</button>
    </div>)}
    {p.classes.map(c=><div className="cs-class" key={c.id}>
      <span>{s.classes.find(k=>k.id===c.id)?.name||c.id}</span>
      <NumberBox label={c.id+' seviye'} value={c.level} set={level=>change({...p,classes:p.classes.map(x=>x===c?{...c,level}:x)})}/>
      <button type="button" aria-label={c.id+' kaldır'} onClick={()=>change({...p,classes:p.classes.filter(x=>x!==c)})}><X size={15}/></button>
    </div>)}
    <select aria-label="Sınıf ekle" value="" onChange={e=>change({...p,classes:[...p.classes,{id:e.target.value,level:1}]})}>
      <option disabled value="">+ Sınıf ekle</option>
      {s.classes.filter(c=>!p.classes.some(x=>x.id===c.id)).map(c=><option key={c.id} value={c.id}>{c.name} • ×{c.multiplier}</option>)}
    </select>
    {p.classes.some(c=>!c.level)&&<small>0 seviyeli sınıflar HP çarpanına katılmaz. Sınıf seviyelerini buradan belirle.</small>}
    </>}
  </fieldset>;
}
const abilities:Record<string,[string,typeof Swords,string]>={
  str:['Strength',Swords,'#ef9988'], dex:['Dexterity',Footprints,'#7ad5bb'], con:['Constitution',HeartPulse,'#f0b46f'],
  int:['Intelligence',Brain,'#89bfff'], wis:['Wisdom',Eye,'#c8a5fc'], cha:['Charisma',Crown,'#ebce80']
};
export function CoreAttributes(props:Props&{
  level:number;levelChange:(n:number)=>void;stats:CustomAttribute[];bars:CharacterBar[];setBar:(id:string,value:string)=>void;
  values:Record<string,number>;assign:(id:string,v:string)=>void;detail:(id:string)=>void;roll:(id:string)=>void;
}){
  const {system:s,profile:p,change,level,levelChange,stats,bars,setBar,values:v}=props;
  const used=allocated(stats),total=budget(s,level,p.bonusPoints);
  const raw=(id:string)=>bars.find(b=>b.id===id)?.currentValue||'0';
  const xp=Number(raw('bar_xp'))||0;
  return <div className="cs-core cs-summary at-main">
    <fieldset className="at-progress" disabled={props.disabled}>
      <div className="at-level">
        <div className="cs-between"><strong><Layers size={16}/> Level</strong><span>Level MOD {v.level_mod>=0?'+':''}{v.level_mod}</span></div>
        <NumberBox label="Level" min={1} value={level} set={levelChange}/>
      </div>
      <div className="at-xp">
        <label>XP (%)<input type="number" min={0} value={raw('bar_xp')} onFocus={e=>e.target.select()} onChange={e=>setBar('bar_xp',String(Math.max(0,Number(e.target.value))))}/></label>
        <progress max={100} value={xp} aria-label="XP ilerlemesi"/>
        {xp>=100&&<button type="button" onClick={()=>{levelChange(level+1);setBar('bar_xp',String(xp-100))}}>Seviye atla • 100 XP kullan</button>}
      </div>
      <div className={'at-budget'+(used>total?' cs-over':'')} role="status">
        <div className="cs-between"><span>Dağıtılan / toplam puan</span><b>{used} / {total}</b></div>
        <div className="cs-between"><span>{used>total?'Fazla puan dağıttın • '+(used-total)+' puan fazla':(total-used)+' puan dağıtılabilir'}</span>
          <label>Bonus puan<input type="number" min={0} value={p.bonusPoints} onFocus={e=>e.target.select()} onChange={e=>change({...p,bonusPoints:Math.max(0,Math.trunc(Number(e.target.value)))})}/></label>
        </div>
      </div>
    </fieldset>
    <div className="hero-stats">{stats.map(a=>{
      const base=Number(a.value)||0,bonus=(v[a.id]||0)-base,mod=v[a.id+'_mod']||0;
      const [name,Icon,color]=abilities[a.id]||[a.name,Sparkles,'#e8c48a'];
      return <section key={a.id} id={'sheet-attr-main-'+a.id} style={{'--tone':color} as React.CSSProperties}>
        <header>
          <Icon size={18}/><strong>{a.name}</strong>{a.name!==name&&<span>{name}</span>}
          <button title="Bonus dökümü" aria-label={a.name+' bonus dökümü'} onClick={()=>props.detail(a.id)}>
            {bonus!==0&&<small>({bonus>0?'+':''}{bonus})</small>}{v[a.id]}
          </button>
        </header>
        <footer>
          <fieldset disabled={props.disabled}><NumberBox label={a.id.toUpperCase()+' puan'} value={base} set={n=>{if(Number.isSafeInteger(n))props.assign(a.id,String(n))}}/></fieldset>
          <button title="MOD dökümü" onClick={()=>props.detail(a.id+'_mod')}>MOD {mod>=0?'+':''}{mod}</button>
          <button disabled={props.disabled} title="1d20 + MOD" aria-label={a.name+' zar at'} onClick={()=>props.roll(a.id)}><Dices size={16}/>Zar</button>
        </footer>
      </section>
    })}</div>
    <Lineage {...props} part="classes"/>
  </div>
}
export function SystemPicker({systems,close,select,title}:{systems:CharacterSystem[];close:()=>void;select:(s:CharacterSystem)=>void;title:string}){
  const [busy,setBusy]=useState(false);
  return <div className="cs-overlay" onKeyDown={e=>{if(e.key==='Escape')close()}}>
    <section role="dialog" aria-modal="true" aria-label={title} className="cs-core cs-picker">
      <div className="cs-between"><h2>{title}</h2><button aria-label="Kapat" onClick={close}><X size={18}/></button></div>
      <p>Karakterin kullanacağı sistemi seç.</p>
      {systems.length===0&&<small>Henüz bir sistem yüklenmedi. Yönetici Character Rules üzerinden sistem oluşturabilir.</small>}
      {systems.map(s=><button disabled={busy} className="cs-between" key={s.id} onClick={()=>{setBusy(true);select(s)}}><b>{s.name}</b><span>{s.races.filter(r=>!r.archived).length} ırk • {s.classes.length} sınıf</span></button>)}
    </section>
  </div>
}
