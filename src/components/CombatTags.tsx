import {rulesFor,targetTags} from '../lib/targetRolls';
import {useState} from 'react';
import {races,traits,tagsOf,suppressed,thresholds,equipmentTraits} from '../lib/combatRules';
import type {CharacterStatus,CharacterInventoryItem} from '../types/character';
import type {Target} from '../lib/actionBlueprint';
export function CombatTags(p:{tags:string[];change:(v:string[])=>void;statuses:CharacterStatus[];update:(v:CharacterStatus[])=>void;inventory:CharacterInventoryItem[];gear:(v:CharacterInventoryItem[])=>void;editable:boolean}){
 const [q,search]=useState('');
 const matches=(v:string)=>v.toLocaleLowerCase('tr').includes(q.trim().toLocaleLowerCase('tr'));
 const granted=equipmentTraits(p.inventory,p.statuses).filter(({item,tags})=>matches(item.name)||tags.some(matches));
 const buttons=(options:string[],active:string[],save:(next:string[])=>void)=><div className="flex flex-wrap gap-2 my-3">
 {options.map(t=><button type="button" key={t} disabled={!p.editable} aria-pressed={active.includes(t)} className="rule-tag"
 onClick={()=>save(active.includes(t)?active.filter(x=>x!==t):[...active,t])}>{active.includes(t)?'✓ ':'+ '}{t}</button>)}</div>;
 return <section className="play-action"><h3>Tags</h3>
 <input className="desk-search w-full p-3" type="search" placeholder="Etiket, statü veya ekipman ara…" value={q} onChange={e=>search(e.target.value)}/>
 <h4>Karakter</h4>{buttons(races.filter(matches),p.tags,p.change)}
 {granted.length>0&&<><h4>Ekipman etiketleri</h4>
 <small>Kuşanıldığında etkinleşir. Eşya çıkarıldığında veya etkisi durdurulduğunda kapanır.</small>
 {granted.map(({item,tags,active})=><div key={item.id} className="flex flex-wrap gap-2 items-center my-2">
   <strong>{item.name}</strong>
   {tags.map(tag=><span key={tag} className="rule-tag" aria-label={tag+(active?' etkin':' devre dışı')} data-active={active}>{active?'✓ ':'× '}{tag}</span>)}
 </div>)}</>}
 <h4>Statüler</h4>
 {p.statuses.filter(s=>matches(s.name)||tagsOf(s).some(matches)||traits.some(matches)).map(s=>{
 const rules=rulesFor(s);
 const patch=(x:Partial<CharacterStatus>)=>p.update(p.statuses.map(v=>v===s?{...s,...x}:v));
 return <details className="py-2" key={s.id}><summary className="cursor-pointer">{s.name} · {tagsOf(s).join(', ')||'Etiket ekle'} {suppressed(s,p.statuses,p.tags,p.inventory)?' · Devre dışı':''}</summary>
 {buttons(traits,tagsOf(s),tags=>patch({tags}))}
 <details open={rules.length>0||undefined}><summary>Hedef etiketine göre saldırı · {rules.length}</summary>
 <small>Hedefte seçili karakter etiketi, statü etiketi veya zırh türü varsa uygulanır. Bonuslar toplanır.</small>
 <fieldset disabled={!p.editable}>{rules.map((rule,index)=>{
   const edit=(change:Partial<typeof rule>)=>patch({targetRolls:rules.map((r,i)=>i===index?{...r,...change}:r)});
   return <div className="flex flex-wrap gap-2 py-2" key={index}>
     <select aria-label="Hedef etiketi" value={rule.tag} onChange={e=>edit({tag:e.target.value})}>
       {targetTags.map(tag=><option key={tag}>{tag}</option>)}</select>
     <select aria-label="Saldırı zarı" value={rule.mode} onChange={e=>edit({mode:e.target.value as typeof rule.mode})}>
       <option value="normal">Normal</option><option value="adv">Avantaj</option><option value="disadv">Dezavantaj</option>
     </select>
     <label>Attack <input type="number" className="w-20" min="-1000" max="1000" value={rule.bonus}
       onChange={e=>edit({bonus:Math.min(1000,Math.max(-1000,Math.trunc(Number(e.target.value))))})}/></label>
     <button type="button" onClick={()=>patch({targetRolls:rules.filter((_,i)=>index!==i)})}>Kaldır</button>
   </div>;
 })}
 <button type="button" className="rule-tag" onClick={()=>patch({targetRolls:[...rules,{tag:'Kanıbozuk',mode:'adv',bonus:0}]})}>+ Kural ekle</button></fieldset>
 </details>
 <details><summary>Şu etiketlerden biri varken etkisini durdur</summary>{buttons([...traits,...races],s.disabledBy||[],disabledBy=>patch({disabledBy}))}</details>
 </details>})}
 <h4 className="mt-4">Büyülü ekipman</h4><p>Vos Can Magicae alanında bu eşyaların bonus ve eylemleri durur. Kuşanma durumu korunur.</p>
 {p.inventory.filter(i=>matches(i.name)||matches('Magic')).map(i=><span key={i.id}><button className="rule-tag m-1" disabled={!p.editable} aria-pressed={!!i.magical} onClick={()=>p.gear(p.inventory.map(v=>v===i?{...v,magical:!v.magical}:v))}>{i.name}</button>{i.magical&&<input className="w-16" type="number" placeholder="Lv ?" aria-label={i.name+' büyü seviyesi'} min={0} disabled={!p.editable} value={i.magicLevel??''} onChange={e=>p.gear(p.inventory.map(v=>v===i?{...v,magicLevel:e.target.value===''?undefined:Math.max(0,Math.floor(e.target.valueAsNumber))}:v))}/>}</span>)}
 </section>
}
export function ResourceTrack({bar}:{bar:Target}){
 const max=bar.max|| (bar.id==='bar_blood'?40:500);
 return <div className="risk-track"><strong>{bar.name} · {bar.value} / {max}</strong>
 <div><span style={{width:Math.max(0,Math.min(100,100*bar.value/max))+'%'}}/>
 {thresholds[bar.id].map(([n,title])=><i key={n} style={{left:n*100/max+'%'}} title={title}>{n}</i>)}</div>
 <small>{[...thresholds[bar.id]].reverse().find(([n])=>bar.value<=n)?.[1]||'Normal'}</small></div>
}
