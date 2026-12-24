import {DamageFields} from './DamageFields';
import type {DamageContext,DamageSpec} from '../lib/damage';
import {StatusSelect} from './StatusLibrary';
import {traits,tagsOf} from '../lib/combatRules';
import {Plus, Trash2} from 'lucide-react';
import {STATS} from '../lib/battleEncounter';
import type {EventTemplate,TemplateOp,Stat} from '../lib/battleEventSchema';
import type {CharacterAction} from '../types/character';

const kinds={damage:'Hasar',heal:'İyileştir',healPercent:'Maks. HP %',armorPercent:'Maks. zırh %',currentHpDamage:'Mevcut HP % hasar',armor:'Zırh ekle',setArmor:'Zırh ayarla',restoreArmor:'Zırh yenile',status:'Statü',bleed:'Kanama',drainMovement:'MAP aktar',gainMovement:'MAP kazan'};
export function EventEditor({action,groups,change,manual=false,expanded=false,damageConfig}:{damageConfig?:{ctx:DamageContext;ap:number;stat:DamageSpec['stat']};manual?:boolean;expanded?:boolean;action:CharacterAction;groups:EventTemplate[];change:(g:EventTemplate[])=>void}) {
  const blank=():TemplateOp=>({kind:'damage',amount:0,...(damageConfig?{damage:{stat:damageConfig.stat}}:{})});
  const rolls=action.rollResolution?['Zar']:action.macros?.map(m=>m.name)||[];
  const options=rolls.map((name,i)=><option key={i} value={i}>{name}</option>);
  return <details className="event-builder" open={manual||expanded||undefined}>
    <summary>Battle Tracker · Hedef etkileri ({groups.length||'Otomatik'})</summary>
    {manual?<p>Yalnızca bu mesaja hedef ve etki ekler.</p>:<p>Boş bırakırsan tanınan saldırı ve iyileştirmeler otomatik kullanılır. Buraya eklenen etkiler yalnızca DM onayıyla hedefe uygulanır. Aksiyonun kendi maliyet ve statüleri ayrı kalır.</p>}
    {groups.map((group,i)=>{
      const patch=(p:Partial<EventTemplate>)=>change(groups.map((g,j)=>i===j?{...g,...p}:g));
      return <section key={i}>
        <div className="studio-line">
          <input aria-label="Hedef grubu" value={group.label} onChange={e=>patch({label:e.target.value})}/>
          <label>En fazla <input type="number" min={1} placeholder="Sınırsız" value={group.limit??''} onChange={e=>patch({limit:e.target.value?Number(e.target.value):undefined})}/></label>
          <button aria-label="Grubu kaldır" onClick={()=>change(groups.filter((_,j)=>i!==j))}><Trash2 size={15}/></button>
        </div>
        {!!group.combo?.length && <div className="studio-line">
          <input aria-label="Alternatif adı" placeholder="Alternatif adı" value={group.alternative ?? ''} onChange={e=>patch({alternative:e.target.value||undefined})}/>
          {(group.limit===1 || group.alternativeTargetTag) && <input aria-label="Alternatif hedef etiketi" placeholder="Hedef etiketi" value={group.alternativeTargetTag ?? ''} onChange={e=>patch({alternativeTargetTag:e.target.value||undefined})}/>}
        </div>}
        {(['effects','combo'] as const).map(key=>{
          const list=group[key]||[];
          return <div key={key}>
            {list.map((op,j)=>{
              const update=(v:TemplateOp)=>patch({[key]:list.map((a,k)=>k===j?v:a)});
              const set=(p:Partial<TemplateOp>)=>update({...op,...p});
              const s=op.status;
              const direct=op.kind==='damage'||op.kind==='bleed';
              const scaled=damageConfig&&op.amountRoll===undefined&&(direct||s?.turnDamage!==undefined);
              const normal={stat:damageConfig?.stat??'str'} as DamageSpec;
              return <fieldset key={j}>
                <legend>{key==='combo'?'Kombo':'Normal'} · {j+1}</legend>
                <div className="studio-line">
                  <select aria-label="Etki" value={op.kind} onChange={e=>update(e.target.value==='status'?{kind:'status',status:{name:action.name}}:{kind:e.target.value as TemplateOp['kind'],amount:e.target.value==='drainMovement'?1:0,...(damageConfig&&['damage','bleed'].includes(e.target.value)?{damage:normal}:{})})}>
                    {Object.entries(kinds).map(([value,name])=><option key={value} value={value}>{name}</option>)}
                  </select>
                  {op.kind!=='status'&&op.kind!=='restoreArmor'&&<>
                    {op.kind==='bleed'&&<span>Tur başına hasar</span>}
                    {!!rolls.length&&<select aria-label="Miktar kaynağı" value={op.amountRoll??''} onChange={e=>set({amountRoll:e.target.value===''?undefined:Number(e.target.value),damage:direct&&damageConfig&&e.target.value===''?normal:undefined})}>
                      <option value="">{direct&&damageConfig?'Base DMG':'Sabit'}</option>{options}</select>}
                    {!scaled&&op.amountRoll===undefined&&<input aria-label="Miktar" type="number" value={op.amount??''} onChange={e=>set({amount:e.target.valueAsNumber})}/>}
                  </>}
                  {op.kind==='bleed'&&<label>Kanama · Tur<input aria-label="Kanama süresi" type="number" min={1} placeholder="Sistem" value={op.rounds??''} onChange={e=>set({ruleId:'bleed',rounds:e.target.value?Number(e.target.value):undefined})}/></label>}
                  {op.kind==='damage'&&<input placeholder="Hasar türü" value={op.type||''} onChange={e=>set({type:e.target.value||undefined})}/>}
                  <button aria-label="Etkiyi kaldır" onClick={()=>patch(list.length===1&&key==='combo'?{combo:undefined,alternative:undefined,alternativeTargetTag:undefined}:{[key]:list.filter((_,k)=>k!==j)})}><Trash2 size={15}/></button>
                </div>
                {scaled&&damageConfig&&<DamageFields spec={op.damage??normal} ap={damageConfig.ap} ctx={damageConfig.ctx} change={damage=>set({damage})} title={s?'Tur başına hasar':'Hasar'}/>}
                {s&&<>
                  {!op.mechanic&&<StatusSelect id={s.ruleId} choose={r=>{
                    if(r.id==='bleed'){update({...op,status:undefined,kind:'bleed',ruleId:'bleed',amount:r.policy.damage??0,...(damageConfig?{damage:normal}:{})});return}
                    set({damage:damageConfig&&(r.policy.damage??r.defaults?.damage)!==undefined?normal:undefined,status:{name:r.name,tags:r.tags,ruleId:r.id,rounds:r.policy.rounds??r.defaults?.rounds,modifiers:r.policy.modifiers??r.defaults?.modifiers,rollModifier:r.policy.roll??r.defaults?.roll,turnDamage:r.policy.damage??r.defaults?.damage}})
                  }}/>}
                  <div className="studio-line">{damageConfig?<label><input type="checkbox" checked={s.turnDamage!==undefined} onChange={e=>set({status:{...s,turnDamage:e.target.checked?0:undefined},damage:e.target.checked?normal:undefined})}/>Tur hasarı</label>:<label>Tur hasarı<input type="number" min={0} value={s.turnDamage??''} onChange={e=>set({status:{...s,turnDamage:e.target.value?Number(e.target.value):undefined}})}/></label>}
                    {s.turnDamage!==undefined&&<input aria-label="Tur hasarı türü" placeholder="Hasar türü" value={s.damageType??''} onChange={e=>set({status:{...s,damageType:e.target.value||undefined}})}/>}</div>
                  <details><summary>Statü etiketleri · {tagsOf(s).join(', ')||'Seç'}</summary>
                    {traits.map(tag=><button className="rule-tag m-1" type="button" key={tag} aria-pressed={tagsOf(s).includes(tag)} onClick={()=>{
                      const tags=tagsOf(s);set({status:{...s,tags:tags.includes(tag)?tags.filter(t=>t!==tag):[...tags,tag]}});
                    }}>{tag}</button>)}
                  </details>
                  <div className="studio-line"><input aria-label="Statü adı" readOnly={!!s.ruleId||!!op.mechanic} value={s.name} onChange={e=>set({status:{...s,name:e.target.value}})}/>
                    <input placeholder="Tur (boş = savaş)" type="number" min={1} value={s.rounds??''} onChange={e=>set({status:{...s,rounds:e.target.value?Number(e.target.value):undefined}})}/>
                    <input placeholder="Açıklama" value={s.description||''} onChange={e=>set({status:{...s,description:e.target.value}})}/></div>
                  <div className="studio-line">
                    <label>AC değişimi<input type="number" value={s.modifiers?.ac??0} onChange={e=>set({status:{...s,modifiers:{...s.modifiers,ac:Number(e.target.value)}}})}/></label>
                    <label>Zar bonusu<input type="number" value={s.rollModifier??0} onChange={e=>set({status:{...s,rollModifier:Number(e.target.value)}})}/></label>
                  </div>
                </>}
                <div className="studio-line">
                  {manual&&op.kind==='damage'&&<label>Attack<input placeholder="AC yok" type="number" value={op.attack??''} onChange={e=>set({attack:e.target.value?Number(e.target.value):undefined})}/></label>}
                  {!!rolls.length&&<select aria-label="İsabet zarı" value={op.attackRoll??''} onChange={e=>set({attackRoll:e.target.value===''?undefined:Number(e.target.value)})}>
                    <option value="">AC kontrolü yok</option>{options}</select>}
                  <select aria-label="Kurtarma" value={op.save?.stat??''} onChange={e=>set({save:e.target.value?{stat:e.target.value as Stat,dc:10}:undefined,dcRoll:undefined})}>
                    <option value="">Kurtarma yok</option>{STATS.map(stat=><option key={stat} value={stat}>{stat.toUpperCase()}</option>)}</select>
                  {op.save&&<>
                    {!!rolls.length&&<select aria-label="DC kaynağı" value={op.dcRoll??''} onChange={e=>set({dcRoll:e.target.value===''?undefined:Number(e.target.value)})}><option value="">Sabit DC</option>{options}</select>}
                    {op.dcRoll===undefined&&<label>DC<input type="number" value={op.save.dc} onChange={e=>set({save:{...op.save!,dc:Number(e.target.value)}})}/></label>}
                  </>}
                </div>
              </fieldset>;
            })}
            <button onClick={()=>patch({[key]:[...list,blank()]})}><Plus size={14}/>{key==='combo'?'Kombo alternatifi':'Etki ekle'}</button>
          </div>;
        })}
      </section>;
    })}
    <button onClick={()=>change([...groups,{label:groups.length?'Düşmanlar':'Hedef',effects:[blank()]}])}><Plus size={14}/>Hedef grubu ekle</button>
  </details>;
}

export function DeathRuleEditor({value,change,disabled}:{value?:import('../lib/deathSave').DeathRule;change:(next?:import('../lib/deathSave').DeathRule)=>void;disabled:boolean}){
  return <details className="event-builder">
    <summary>Death Save{value?' · Özel kural':''}</summary>
    <p>Aktif statüden gelen başlangıç değerleri Downed seçildiğinde bir kez eklenir. Zar modu ve bonus her tur yeniden kontrol edilir.</p>
    <fieldset disabled={disabled}>
      <div className="studio-line">
        <label>Zar modu<select value={value?.mode??''} onChange={e=>change({...value,mode:e.target.value as import('../lib/deathSave').DeathMode||undefined})}>
          <option value="">Normal</option><option value="adv">Avantaj</option><option value="disadv">Dezavantaj</option>
          <option value="success">Oto başarı</option><option value="fail">Oto başarısızlık</option>
        </select></label>
        {([['bonus','Bonus'],['initialSuccess','İlk başarı'],['initialFail','İlk başarısızlık']] as const).map(([key,label])=>
          <label key={key}>{label}<input type="number" value={value?.[key]??0} min={key==='bonus'?-1000:0} max={key==='bonus'?1000:3}
            onChange={e=>change({...value,[key]:Math.max(Number(e.target.min),Math.min(Number(e.target.max),Math.floor(Number(e.target.value))))})}/></label>)}
      </div>
      {value&&<button onClick={()=>change()}>Özel kuralı kaldır</button>}
    </fieldset>
  </details>;
}
