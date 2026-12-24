import {compatible} from '../lib/talents';
import {isPotionFolder} from '../lib/inventoryFolders';
import {rulesFor,targetTags} from '../lib/targetRolls';
import {useState} from 'react';
import {races,traits,tagsOf,suppressed,thresholds,equipmentTraits} from '../lib/combatRules';
import type {CharacterStatus,CharacterInventoryItem} from '../types/character';
import type {Target} from '../lib/actionBlueprint';
export function CombatTags(p:{identity?:string[];features?:import('../types/character').CharacterFeature[];folders?:import('../types/character').CharacterEntryFolder[];tags:string[];change:(v:string[])=>void;statuses:CharacterStatus[];update:(v:CharacterStatus[])=>void;inventory:CharacterInventoryItem[];gear:(v:CharacterInventoryItem[])=>void;editable:boolean}){
 const [q,search]=useState('');
 const matches=(v:string)=>v.toLocaleLowerCase('tr').includes(q.trim().toLocaleLowerCase('tr'));
 const inherited=p.features?.filter(f=>f.active!==false).flatMap(f=>f.grantedTraits||[])||[];
 const granted=equipmentTraits(p.inventory,p.statuses).filter(({item,tags})=>matches(item.name)||tags.some(matches));
 const buttons=(options:string[],active:string[],save:(next:string[])=>void)=><div className="flex flex-wrap gap-2 my-3">
 {options.map(t=><button type="button" key={t} disabled={!p.editable||active===p.tags&&inherited.includes(t)} aria-pressed={active.includes(t)||active===p.tags&&inherited.includes(t)} className="rule-tag"
 onClick={()=>save(active.includes(t)?active.filter(x=>x!==t):[...active,t])}>{active===p.tags&&inherited.includes(t)?'✓ '+t+' · Talent':(active.includes(t)?'✓ ':'+ ')+t}</button>)}</div>;
 return <section className="play-action"><h3>Tags</h3>
 <input className="desk-search w-full p-3" type="search" placeholder="Etiket, statü veya ekipman ara…" value={q} onChange={e=>search(e.target.value)}/>
 {!!p.identity?.length&&<><h4>Irk ve sınıflar</h4>{p.identity.filter(matches).map((v,i)=><span key={i} className="rule-tag">{v} · Character</span>)}</>}
 {!!inherited.length&&<><h4>Talent</h4>{p.features?.filter(f=>f.active!==false).map(f=>f.grantedTraits?.filter(matches).map(t=><span className="rule-tag" key={f.id+t}>{t} · {f.name}</span>))}</>}
 <h4>Karakter</h4>{buttons(races.filter(t=>matches(t)&&!inherited.includes(t)),p.tags,p.change)}
 {p.tags.some(t=>!races.includes(t))&&<><h4>Custom Tags</h4>{buttons(p.tags.filter(t=>matches(t)&&!races.includes(t)),p.tags,p.change)}</>}
 {granted.length>0&&<><h4>Ekipman etiketleri</h4>
 <small>Kuşanıldığında etkinleşir. Eşya çıkarıldığında veya etkisi durdurulduğunda kapanır.</small>
 {granted.map(({item,tags,active})=><div key={item.id} className="flex flex-wrap gap-2 items-center my-2">
   <strong>{item.name}</strong>
   {tags.map(tag=><span key={tag} className="rule-tag" aria-label={tag+(active?' etkin':' devre dışı')} data-active={active}>{active?'✓ ':'× '}{tag}</span>)}
 </div>)}</>}
 {p.inventory.some(i=>i.actions?.some(a=>a.mechanic==='sim'))&&<details className="my-4">
  <summary>S.I.M. · Sıvıları ayarla</summary>
  <p>Consumable → Potions altına sıvı ekle. Etkisini burada ayarla ve Play üzerinden bağla. Enjekte et ile stoktan bir adet tüketilir.</p>
  {p.inventory.filter(i=>(i.injection||isPotionFolder(p.folders||[],i.folderId))&&matches(i.name)).map(i=>{
    const patch=(injection:CharacterInventoryItem['injection'])=>p.gear(p.inventory.map(v=>v===i?{...v,injection}:v));
    return <fieldset key={i.id} disabled={!p.editable} className="flex gap-2 my-2 flex-wrap items-center"><strong>{i.name}</strong>
      <select aria-label={i.name+' sıvı etkisi'} value={i.injection?.kind||''} onChange={e=>patch(e.target.value?{kind:e.target.value as NonNullable<CharacterInventoryItem['injection']>['kind'],amount:1}:undefined)}>
        <option value="">Eşyanın kendi etkisi</option><option value="heal">Can iksiri · HP</option><option value="healPercent">Can iksiri · %</option><option value="status">Açıklama · 1 tur statü</option>
      </select>
      {i.injection&&i.injection.kind!=='status'&&<input aria-label={i.name+' miktar'} type="number" min={1} value={i.injection.amount} onChange={e=>patch({...i.injection!,amount:Math.max(1,Math.trunc(Number(e.target.value)))})}/>}
    </fieldset>;
  })}
 </details>}
 <Workshop {...p} matches={matches}/>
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
 {(bar.riskThresholds??thresholds[bar.id]).map(([n,title])=><i key={n} style={{left:n*100/max+'%'}} title={title}>{n}</i>)}</div>
 <small>{[...(bar.riskThresholds??thresholds[bar.id])].reverse().find(([n])=>bar.value<=n)?.[1]||'Normal'}</small></div>
}

export function Workshop(p:Pick<Parameters<typeof CombatTags>[0],'features'|'inventory'|'editable'|'gear'>&{matches?:(s:string)=>boolean}){
 const matches=p.matches||(()=>true);
 return <> {p.features?.some(f=>(f.rule==='precision'||f.rule==='counterweight'))&&<details className="my-4">
  <summary>Atölye · Dürbün ve protezler</summary>
  <p>Ranged Weapon + Scope Compatible ve menzilli aksiyon veya Prosthetic etiketi gereklidir. Yalnızca gerçekten geliştirilmiş ekipmanı işaretle. Dürbün saldırı zarına +1, protez kuşanıldığında +2 MAP verir.</p>
  {p.inventory.filter(i=>(compatible(i,"prosthetic")||compatible(i,"scope")||i.scope||i.effects?.some(e=>e.id==='counterweight'))&&matches(i.name)).map(i=>{
    const patch=(v:Partial<CharacterInventoryItem>)=>p.gear(p.inventory.map(item=>item===i?{...item,...v}:item));
    const effect=i.effects?.some(e=>e.id==='counterweight');
    return <fieldset disabled={!p.editable} className="flex gap-2 my-2 items-center" key={i.id}><strong>{i.name}</strong>
     {(i.scope||compatible(i,'scope')&&i.actions?.some(a=>a.ranged)&&p.features?.some(f=>f.active!==false&&f.rule==='precision'))&&<button className="rule-tag" aria-pressed={!!i.scope} onClick={()=>patch({scope:!i.scope})}>Dürbün</button>}
     {(effect||compatible(i,"prosthetic")&&p.features?.some(f=>f.active!==false&&f.rule==='counterweight'))&&<button className="rule-tag" aria-pressed={!!effect} onClick={()=>patch({effects:effect?i.effects?.filter(e=>e.id!=='counterweight'):[...i.effects||[],{id:'counterweight',effectType:'attribute',targetId:'ap_movement',value:'2',active:true}]})}>Protez</button>}
    </fieldset>;
  })}
 </details>}
</>}
