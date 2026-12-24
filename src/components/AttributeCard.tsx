import {useState, type ReactNode} from 'react';
import {ArrowUp, ArrowDown, ArrowRight, Dices, Settings, Star, Trash2, Shield, Sparkles, Hexagon, Pencil} from 'lucide-react';
import type {SkillAttribute, CustomAttribute} from '../types/character';
import {afterResistance, resistanceLabel} from '../lib/resistance';

type Props = {
  attr: SkillAttribute;
  section: string;
  main?: CustomAttribute[];
  resistance?: {base:number; immune:boolean};
  total: number;
  output: string | number;
  editable: boolean;
  advanced: boolean;
  expanded: boolean;
  toggle: () => void;
  change: (update:Partial<SkillAttribute>) => void;
  favorite: () => void;
  up?: () => void;
  down?: () => void;
  remove: () => void;
  detail?: () => void;
  history?: ReactNode;
  options?: ReactNode;
  roll: () => void;
};

export function AttributeCard(p:Props) {
  const {attr:a,main,resistance:r,total,editable}=p;
  const [editing,edit]=useState(false);
  const Icon=main?Sparkles:r?Shield:Hexagon;
  const name=a.name||a.id;
  const result=r?resistanceLabel(total,r.immune):p.output;
  const taken=r&&(r.immune?0:afterResistance(r.base,total));
  const color=r?(r.immune||total>0?'mint':total<0?'red':'blue'):main?'gold':'blue';
  const heading=editing?<input autoFocus aria-label="Attribute name" defaultValue={a.name} onFocus={e=>e.target.select()}
    onBlur={e=>{edit(false);if(e.target.value!==a.name)p.change({name:e.target.value})}}
    onKeyDown={e=>{if(e.key==='Escape')e.currentTarget.value=a.name;if(e.key==='Enter'||e.key==='Escape')e.currentTarget.blur()}}/>:editable?
    <button className="at-name" title="Rename" onClick={()=>edit(true)}>{name}<Pencil size={12}/></button>:<span className="at-name">{name}</span>;
  return <article id={'sheet-attr-'+p.section+'-'+a.id} className="at-card" data-color={color}>
    <header>
      <Icon size={17}/>{heading}
      {editable&&<>
        <button aria-label={'Favorite '+name} aria-pressed={!!a.favorite} title="Favorite" onClick={p.favorite}>
          <Star size={16} fill={a.favorite?'currentColor':'none'}/>
        </button>
        <button aria-label={'Settings '+name} aria-expanded={p.expanded} title="Settings" onClick={p.toggle}><Settings size={16}/></button>
      </>}
    </header>
    <div className="at-fields">
      {main?<><label>Attribute
        <select disabled={!editable} aria-label={name+' attribute'} value={a.linkedMainAttributeId||''} onChange={e=>p.change({linkedMainAttributeId:e.target.value,value:a.value||'0'})}>
          <option value="">Independent</option>
          {main.map(m=><option key={m.id} value={m.id}>{m.name||m.id}</option>)}
        </select></label>
        <label>Proficiency
        <select disabled={!editable} aria-label={name+' proficiency'} value={a.proficiencyMode||'none'} onChange={e=>p.change({proficiencyMode:e.target.value as SkillAttribute['proficiencyMode']})}>
          <option value="none">None</option><option value="half">Half</option>
          <option value="proficient">Proficient</option><option value="expertise">Expertise</option>
        </select></label></>:<label>{r?'Resistance (%)':'Value or formula'}
        <input disabled={!editable} aria-label={(r?'Resistance ':'Value ')+name} type="text" value={a.value}
          placeholder={r?'0 / immune':'0'} title={r?'Yüzde, formül, immune veya immunity':a.value} onChange={e=>p.change({value:e.target.value})}/>
      </label>}
      <div className="at-result">
        <span>{r?'Effective':'Total'}</span>
        {p.detail?<button title="Bonus dökümü" aria-label={name+' bonus dökümü '+result} onClick={p.detail}>{result}</button>:<b>{result}</b>}
      </div>
      {main&&<button className="at-roll" aria-label={'Roll '+name} onClick={p.roll}><Dices size={16}/>Roll</button>}
    </div>
    {r&&<div className="at-preview"><span>After Resistance</span><span>{r.base}</span><ArrowRight size={14}/><b>{taken}</b></div>}
    {p.history}
    {editable&&p.expanded&&<div className="at-settings">
      <div className="at-tools">
        <button disabled={!p.up} onClick={p.up}><ArrowUp size={14}/>Up</button>
        <button disabled={!p.down} onClick={p.down}><ArrowDown size={14}/>Down</button>
        <button onClick={p.remove}><Trash2 size={14}/>Delete</button>
      </div>
      {p.advanced&&<label>ID<input value={a.id} aria-label={name+' ID'} onChange={e=>p.change({id:e.target.value.replace(/[^a-zA-Z0-9_-]/g,'')})}/></label>}
      {p.options}
    </div>}
  </article>;
}
