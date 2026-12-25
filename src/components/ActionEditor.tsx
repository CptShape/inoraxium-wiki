import {SpellRarity,DamageFields} from './DamageFields';
import {damageAP,damageContext,damageMacro,inferStat,isDamageRoll,type DamageEffects} from '../lib/damage';
import { useState, type ReactNode } from 'react';
import { Check, Crosshair, Dices, FileText, Layers, ListPlus, Plus, Settings2, SlidersHorizontal, TimerReset, Trash2, X } from 'lucide-react';
import { actionIssue, bindAction, removeMacro } from '../lib/actionEditor';
import { emptyAutomation, freshId, isAutomation, type Entry, type Target } from '../lib/actionBlueprint';
import { actionPreview, previewLocals } from '../lib/actionPreview';
import { sourceLabels, type ActionRef } from '../lib/actionCombos';
import { mergeEdit } from '../lib/sheetEdit';
import type { ActionOption, CharacterAction, CharacterBar, CharacterLocalVariable, CharacterSpell } from '../types/character';
import { PlanFields, RuleList } from './ActionStudio';
import { EventEditor } from './EventEditor';
import BattleSettingsEditor from './BattleSettingsEditor';
import { AttachedEffects, ResolutionFields, SpecialFields } from './ActionFields';
import './actionEditor.css';

type Props = {
  entry: Entry; target: ActionRef & { option?: number }; choices: Target[]; bars: CharacterBar[];
  values: Record<string, number>; modifier: number; bardBonus: boolean;
  usage: (action: CharacterAction, update: (fn: (a: CharacterAction) => CharacterAction) => void) => ReactNode;
  variables: (list: CharacterLocalVariable[], change: (list: CharacterLocalVariable[]) => void) => ReactNode;
  save: (update: <T extends Entry>(current: T) => T) => void; close: () => void;
};

const panels = {
  formulas: ['Formüller', Dices], general: ['Genel', FileText], usage: ['Kullanım', TimerReset],
  automation: ['Otomasyon', SlidersHorizontal], targets: ['Hedefler', Crosshair],
  options: ['Seçenekler', ListPlus], effects: ['Etkiler', Layers], special: ['Özel kurallar', Settings2],
} as const;

export function ActionEditor({ entry, target, choices, bars, values, modifier, bardBonus, usage, variables, save, close }: Props) {
  const [original] = useState(entry);
  const [action, setAction] = useState(() => original.actions!.find(a => a.id === target.actionId)!);
  const [spell, setSpell] = useState(() => target.source === 'spells' ? original as CharacterSpell : undefined);
  const spellUses = spell && {...action,usageRemaining:spell.usageRemaining ?? '',maxUsage:spell.totalUsage,
    replenishTrigger:spell.replenishTrigger,replenishAmount:spell.replenishAmount};
  const [locals, setLocals] = useState(original.localVariables);
  const [enabled, setEnabled] = useState(!!action.automation);
  const [plan, setPlan] = useState(() => isAutomation(action.automation) ? action.automation : emptyAutomation());
  const [panel, setPanel] = useState<keyof typeof panels>('formulas');
  const [index, select] = useState(action.options?.[target.option ?? 0] ? target.option ?? 0 : 0);
  const [common, setCommon] = useState(!action.options?.length);
  const [warning, warn] = useState('');
  const options = action.options ?? [];
  const option = options[index];
  const patch = (fields: Partial<CharacterAction>) => setAction(old => ({ ...old, ...fields }));
  const editOption = (fields: Partial<ActionOption>) => {
    const updated = {...option, ...fields};
    // The cast path spreads the option over the base action. Inherited fields must be absent.
    for (const key of Object.keys(fields) as (keyof ActionOption)[]) if (fields[key] === undefined) delete updated[key];
    patch({options: options.map((o,i) => i === index ? updated : o)});
  };
  const draft = { ...action, automation: enabled ? plan : undefined };
  const ctx={...damageContext(choices,spell??entry),values,localMultiplier:previewLocals({localVariables:locals},values).local_damage_mult,units:action.spend?.min??0};
  const stat=inferStat(action.macros,target.source==='spells'?'int':'str');
  const issue = actionIssue(draft, locals ?? [], choices,spell??entry) || (spell?.totalUsage && Number(spell.usageRemaining) > Number(spell.totalUsage)
    ? 'Kullanım · Büyünün kalan hakkı üst sınırı aşıyor.' : '');
  const commit = () => {
    if (issue) return;
    const sync=(list:typeof action.macros,mode?:ActionOption)=>list?.map((m,i)=>{
      if(!isDamageRoll(m,draft,i,mode))return m;
      return damageMacro({...m,damage:m.damage??{stat:inferStat([m],stat)}},damageAP(draft,mode),ctx);
    });
    const edited = bindAction({...draft,...(draft.macros?{macros:sync(draft.macros)}:{}),...(draft.options?{options:draft.options.map(o=>o.macros?{...o,macros:sync(o.macros,o)}:o)}:{})}, choices);
    const next = { ...(spell ?? original), localVariables:locals, actions:original.actions?.map(a => a.id === target.actionId ? edited : a) };
    save(current => mergeEdit(original, next, current) as typeof current);
  };
  const changeOption = (i: number) => { if (i >= 0) select(i); setCommon(i < 0); warn(''); };
  const specific = !common && option?.macros !== undefined;
  const macros = (specific ? option.macros : action.macros) ?? [];
  const current=common?undefined:option;
  const ap=damageAP(draft,current);
  const triggers=current?.damageEffects??action.damageEffects;
  const labels:Record<keyof DamageEffects,string>={infection:'Anlık zehir',poison:'Tur başına zehir',attraction:'Başarısız kurtarma başına',syringe:'Başarısız CON kontrolü',flight:'Başarısız uçuş',pull:'Kancayı çek',extract:'Mızrağı çıkar · hedef statı',flash:'Işığa hassas hedef · hedef statı',plague:'Schizophrenic Plague'};
  const updateMacros = (list: typeof macros) => {
    if (specific) editOption({macros:list});
    else patch({macros:list});
    warn('');
  };
  const preview = (macro: typeof macros[number]) => actionPreview({...(spell ?? entry),localVariables:locals},
    {...draft, macros:[macro], previewText:undefined, rollResolution:undefined}, values, modifier, bardBonus).join(' · ');
  const counts = {formulas:macros.length, options:options.length, effects:action.effects?.length, targets:action.battleEvent?.length};
  return <dialog className="studio-dialog action-editor" aria-label="Aksiyonu düzenle" onCancel={close}
    ref={el => { if (el && !el.open) el.showModal(); }}>
    <header className="studio-line">
      <div><small>{sourceLabels[target.source]} · {entry.name}</small><h2>{action.name || 'Aksiyonu düzenle'}</h2></div>
      <button aria-label="Close studio" onClick={close}><X size={18}/></button>
    </header>
    <div className="ae-body">
      <nav aria-label="Düzenleme bölümleri">
        {(Object.keys(panels) as (keyof typeof panels)[]).map(key => {
          const [label, Icon] = panels[key];
          const count = counts[key as keyof typeof counts];
          return <button key={key} aria-pressed={panel === key} onClick={() => {setPanel(key); warn('');}}>
            <Icon size={16}/>{label}{!!count && <small>{count}</small>}
          </button>;
        })}
      </nav>
      <div className="studio-scroll ae-panel" key={panel}>
        {panel === 'formulas' && <>
          {spell && <SpellRarity spell={spell} change={rarity=>setSpell({...spell,rarity})}/>}
          <div className="studio-line"><strong>Zar ve hasar formülleri</strong>
            {!action.rollResolution && <>
            <button onClick={()=>updateMacros([...macros,{id:freshId(),name:'Attack',formula:'1d20 + @'+inferStat(macros,stat)+'_mod'}])}><Plus size={15}/>Zar ekle</button>
            <button onClick={()=>updateMacros([...macros,{id:freshId(),name:'Damage',formula:'0',damage:{stat:inferStat(macros,stat)}}])}><Plus size={15}/>Hasar ekle</button></>}</div>
          {options.length > 0 && !action.rollResolution && <>
            <label className="ae-field">Formül kaynağı
              <select value={common ? -1 : index} onChange={e => changeOption(Number(e.target.value))}>
                <option value={-1}>Ortak formüller</option>
                {options.map((o,i) => <option key={i} value={i}>{o.label}{!o.macros && ' · Ortak'}</option>)}
              </select>
            </label>
            {!common && option && <label className="ae-check"><input type="checkbox" checked={specific}
              onChange={e => editOption({macros:e.target.checked ? macros.map(m => ({...m,id:freshId()})) : undefined})}/>
              Bu seçenek için ayrı formüller kullan</label>}
            {!specific && <p>Buradaki değişiklikler ortak formül kullanan tüm seçeneklere uygulanır.</p>}
          </>}
          {action.rollResolution ? <ResolutionFields value={action.rollResolution} change={rollResolution => patch({rollResolution})}/> : <>
            <p>Attack isabet zarını belirler. Damage ve Damage+ için sistemin önerdiği tabanı ya da özel bir Base DMG formülü kullan. Önizleme en düşük harcamayı kullanır.</p>
            {triggers&&(Object.keys(triggers) as (keyof DamageEffects)[]).map(key=><section className="ae-box" key={key}>
             <DamageFields allowMovement={['flight','syringe','infection','poison'].includes(key)} spec={triggers[key]!} ap={ap} ctx={ctx} title={labels[key]} change={spec=>(current?.damageEffects?editOption:patch)({damageEffects:{...triggers,[key]:spec}})}/>
            </section>)}
            {!macros.length && <p className="ae-box">Henüz zar yok. Sabit hasar ve hedefe uygulanacak diğer etkiler için <button onClick={() => setPanel('targets')}>Hedefler</button></p>}
            {macros.map((macro,i) => {
              const change = (fields: Partial<typeof macro>) => updateMacros(macros.map((m,j) => i === j ? {...m,...fields} : m));
              const isDamage=isDamageRoll(macro,draft,i,current);
              return <section className="ae-box" key={macro.id || i}>
                <div className="ae-row">
                  <label className="ae-field">Zar adı<input value={macro.name} onChange={e => change({name:e.target.value})}/></label>
                  {!isDamage&&<label className="ae-field">Sonuç<select value={macro.resultFormat ?? ''} onChange={e => change({resultFormat:e.target.value ? 'percent' : undefined})}>
                    <option value="">Sayı</option><option value="percent">Yüzde</option></select></label>}
                  <button aria-label={macro.name + ' formülünü sil'} onClick={() => {
                    const next = removeMacro(action, specific ? index : -1, i);
                    if (next) {setAction(next);warn('');}
                    else warn('Önce Hedefler veya Seçenekler bölümünde bu zara bağlı etkileri değiştir.');
                  }}><Trash2 size={15}/></button>
                </div>
                {isDamage?<DamageFields spec={macro.damage??{stat:inferStat([macro],inferStat(macros,stat))}} change={damage=>change({damage})} ap={ap} ctx={{...ctx,units:action.mechanic==='temptingRay'?1:ctx.units}}/>:<label className="ae-field">Formül<input className="ae-formula" aria-label={macro.name+' formülü'} spellCheck={false}
                  value={macro.formula} onChange={e => change({formula:e.target.value})}/></label>}
                <div className="studio-line">
                  <output>{!isDamage&&macro.formula && preview(macro)}</output>
                  <label className="ae-check"><input type="checkbox" checked={!!macro.bardDamage}
                    onChange={e => change({bardDamage:e.target.checked})}/>Bard hasarı</label>
                </div>
              </section>;
            })}
            {warning && <p role="alert" className="studio-error">{warning}</p>}
          </>}
          <details className="ae-box"><summary>Zar sonucuna göre dallanma</summary>
            <p>Etkinleştirildiğinde Cast sırasında normal formüller yerine tek d20 kullanılır.</p>
            <label className="ae-check"><input type="checkbox" checked={!!action.rollResolution}
              onChange={e => patch({rollResolution:e.target.checked ? {modifierId:'cha_mod',outcomes:[{label:'Sonuç',description:''}]} : undefined})}/>Tek zarla çöz</label>
          </details>
          <details className="ae-box"><summary>Yerel değişkenler · {locals?.length ?? 0}</summary>
            <p>@@ ile kullanılır. Değişiklikler {entry.name} içindeki tüm aksiyonlar için geçerlidir.</p>
            {variables(locals ?? [], setLocals)}
          </details>
        </>}
        {panel === 'general' && <>
          <strong>Aksiyon bilgileri</strong>
          <div className="ae-row">
            <label className="ae-field">Aksiyon adı<input value={action.name} onChange={e => patch({name:e.target.value})}/></label>
            <label className="ae-field">Deney<select value={action.experiment||''} onChange={e=>patch({experiment:e.target.value as CharacterAction['experiment']||undefined})}><option value="">Yok</option><option value="magic">Magic</option><option value="powder">Powder</option><option value="flammable">Flammable</option></select></label>
            {'group' in entry&&(!action.mechanic||action.mechanic==='sessionIncome')&&<label className="ae-field">Oturum geliri<input type="checkbox" checked={action.mechanic==='sessionIncome'} onChange={e=>patch({mechanic:e.target.checked?'sessionIncome':undefined})}/></label>}
            <label className="ae-field">Başarı DC · ilk zar<input type="number" placeholder="Elle doğrula" value={action.experimentDC??''} onChange={e=>patch({experimentDC:e.target.value?Number(e.target.value):undefined})}/></label>
            <label className="ae-field">Üretim<select value={action.craftType||''} onChange={e=>patch({craftType:e.target.value as CharacterAction['craftType']||undefined})}><option value="">Varsayılan</option><option value="basic">Basic</option><option value="repair">Repair</option><option value="other">Other</option></select></label>
            <label className="ae-field">Menzilli saldırı<input type="checkbox" checked={!!action.ranged} onChange={e=>patch({ranged:e.target.checked})}/></label>
            <label className="ae-field">Kategori<select value={action.category ?? ''} onChange={e => patch({category:e.target.value as CharacterAction['category'] || undefined})}>
              <option value="">Otomatik</option>{['Attack','Heal','Defense','Control','Utility'].map(c => <option key={c}>{c}</option>)}</select></label>
          </div>
          <label className="ae-field">Açıklama<textarea rows={4} value={action.description ?? ''} onChange={e => patch({description:e.target.value})}/></label>
          <label className="ae-field">Kart önizlemesi<input value={action.previewText ?? ''} placeholder="Kısa etki özeti" onChange={e => patch({previewText:e.target.value})}/></label>
          <label className="ae-field">Sonuç metni<textarea rows={3} value={action.resultText ?? ''} onChange={e => patch({resultText:e.target.value})}/></label>
          <label className="ae-field">Kullanmadan önce sor<input value={action.detailPrompt ?? ''} placeholder="İsteğe bağlı metin sorusu" onChange={e => patch({detailPrompt:e.target.value || undefined})}/></label>
        </>}
        {panel === 'usage' && <>
          <strong>Kullanım ve yenilenme</strong>
          <p>Sınırsız kullanım için kalan ve maksimum hakları boş bırak.</p>
          <div className="ae-row">{usage(action,setAction)}</div>
          {spell && spellUses && <details className="ae-box"><summary>Ortak büyü hakları · {spell.totalUsage || spell.usageRemaining ? (spell.usageRemaining || '0') + ' / ' + (spell.totalUsage || '—') : 'Sınırsız'}</summary>
            <p>Bu haklar {spell.name} büyüsünün tüm modlarında ortaktır.</p>
            <div className="ae-row">{usage(spellUses, fn => {
              const next = fn(spellUses);
              setSpell({...spell,usageRemaining:next.usageRemaining,totalUsage:next.maxUsage ?? '',
                replenishTrigger:next.replenishTrigger,replenishAmount:next.replenishAmount});
            })}</div>
          </details>}
          <label className="ae-field">Maliyet metni<input value={action.cost ?? ''} onChange={e => patch({cost:e.target.value})}/></label>
          <p>Bu metin manuel kullanımda gösterilir. Kaynak harcamalarını Otomasyon bölümünden ayarla.</p>
          <label className="ae-check"><input type="checkbox" checked={!!action.combatOnly} onChange={e => patch({combatOnly:e.target.checked})}/>Yalnız savaşta kullanılabilir</label>
          {target.source === 'spells' && <label className="ae-check"><input type="checkbox" checked={action.isSpellCast !== false} onChange={e => patch({isSpellCast:e.target.checked})}/>Büyü kullanımı sayılır</label>}
          {'quantity' in entry&&<label>Gerekli ekipman<select value={action.requiresGearId||''} onChange={e=>patch({requiresGearId:e.target.value||undefined})}>
            <option value="">Yok</option>{choices.filter(t=>t.gear&&t.id!==entry.id).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
          </select></label>}
          {'equipped' in entry && <label className="ae-check"><input type="checkbox" checked={!!action.requiresEquipped} onChange={e => patch({requiresEquipped:e.target.checked})}/>Kuşanılmış olmalı</label>}
          {['inventory','statuses'].includes(target.source) && <label className="ae-check"><input type="checkbox" checked={!!action.replenishOnNatural20} onChange={e => patch({replenishOnNatural20:e.target.checked})}/>Doğal 20 ile yenile</label>}
          <label className="ae-field">Öncesinde gereken büyü okulu<input value={action.requiresSpellSchool ?? ''} onChange={e => patch({requiresSpellSchool:e.target.value || undefined})}/></label>
        </>}
        {panel === 'automation' && <>
          <label className="ae-check"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)}/>Otomasyonu etkinleştir</label>
          {!enabled ? <p>Manuel modda Cast ve Use kapalıdır. Kaydedince mevcut otomasyon kuralları kaldırılır.</p> : <>
            <label className="ae-check"><input type="checkbox" checked={!!action.manualOutcome} onChange={e => patch({manualOutcome:e.target.checked})}/>Maliyet veya kullanım sınırı olmadan da çalıştır</label>
            <PlanFields plan={plan} choices={choices} change={setPlan} advanced/>
            <label className="ae-check"><input type="checkbox" checked={!!action.spend} onChange={e => patch({spend:e.target.checked ? {label:'Miktar',bar:'',min:1} : undefined})}/>Değişken miktar ($units)</label>
            {action.spend && <div className="ae-row">
              <label className="ae-field">Soru<input value={action.spend.label} onChange={e => patch({spend:{...action.spend!, label:e.target.value}})}/></label>
              <label className="ae-field">Bar<select value={action.spend.bar} onChange={e => patch({spend:{...action.spend!, bar:e.target.value}})}>
                <option value="">Bar seç</option>{bars.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}</select></label>
              <label className="ae-field">Minimum<input type="number" min={0} value={action.spend.min} onChange={e => patch({spend:{...action.spend!,min:Number(e.target.value)}})}/></label>
              <label className="ae-check"><input type="checkbox" checked={!!action.spend.gain} onChange={e => patch({spend:{...action.spend!,gain:e.target.checked}})}/>Kazanç</label>
            </div>}
          </>}
        </>}
        {panel === 'targets' && <>
          <strong>Hedefler ve savaş</strong>
          {action.mechanic==='stab'&&<label>Kanama süresi (tur)<input type="number" min={1} max={1000000} placeholder="Sistem" value={action.bleed?.rounds??''} onChange={e=>{const n=Number(e.target.value);if(!e.target.value||Number.isSafeInteger(n)&&n>=1&&n<=1000000)patch({bleed:e.target.value?{ruleId:'bleed',rounds:n}:{ruleId:'bleed'}})}}/>Tur hasarı Formüller sekmesindeki zardan alınır.</label>}
          <EventEditor damageConfig={{ctx,ap:damageAP(draft),stat}} action={action} groups={action.battleEvent ?? []} change={groups => patch({battleEvent:groups.length ? groups : undefined})} expanded/>
          <BattleSettingsEditor damageConfig={{ctx,ap:damageAP(draft),stat}} action={action} bars={bars} onChange={(battleSettings,effects) => patch({battleSettings,...(effects ? {effects} : {})})}/>
        </>}
        {panel === 'options' && <>
          <div className="studio-line"><strong>Seçenekler</strong>
            <button onClick={() => {patch({options:[...options,{label:'Yeni seçenek'}]}); changeOption(options.length);}}><Plus size={15}/>Seçenek ekle</button></div>
          <p>Seçilen modun maliyetleri ortak maliyete eklenir. Seçenekler otomasyon açıkken çalışır.</p>
          {!!options.length && <select aria-label="Düzenlenecek seçenek" value={option ? index : ''} onChange={e => changeOption(Number(e.target.value))}>
            <option value="" disabled>Seçenek seç</option>{options.map((o,i) => <option key={i} value={i}>{o.label}</option>)}</select>}
          {option && <>
            <div className="ae-row">
              <label className="ae-field">Seçenek adı<input value={option.label} onChange={e => editOption({label:e.target.value})}/></label>
              <button aria-label="Seçeneği sil" onClick={() => {patch({ options:options.length > 1 ? options.filter((_,i) => i !== index) : undefined }); changeOption(0);}}><Trash2 size={15}/></button>
            </div>
            <label className="ae-field">Açıklama<textarea rows={2} value={option.description ?? ''} placeholder={action.description} onChange={e => editOption({description:e.target.value || undefined})}/></label>
            <label className="ae-field">Sonuç metni<input value={option.resultText ?? ''} placeholder={action.resultText} onChange={e => editOption({resultText:e.target.value || undefined})}/></label>
            <button onClick={() => {setCommon(false); setPanel('formulas');}}><Dices size={16}/>Seçeneğin formülleri</button>
            {(['conditions','costs','gains'] as const).map(group => <RuleList key={group} group={group} advanced choices={choices} list={option[group] ?? []} change={list => editOption({[group]:list})}/>)}
            <EventEditor damageConfig={{ctx,ap:damageAP(draft,option),stat:inferStat(option.macros,stat)}} action={{...action, macros:option.macros ?? action.macros}} groups={option.battleEvent ?? []} change={groups => editOption({battleEvent:groups.length ? groups : undefined})}/>
            {!option.battleEvent && <p>Özel hedef yoksa ortak hedefler kullanılır.</p>}
            <details className="ae-box"><summary>Seçeneğe özel etkiler ve bağlantılar</summary>
              {(['doseId','liquidId','mechanic','creates'] as const).map(key => <label key={key} className="ae-field">{key}<input value={option[key] ?? ''} onChange={e => editOption({[key]:e.target.value || undefined})}/></label>)}
              <AttachedEffects choices={choices} effects={option.statusEffects ?? []} change={list => editOption({statusEffects:list.length ? list : undefined})}/>
            </details>
          </>}
        </>}
        {panel === 'effects' && <AttachedEffects choices={choices} effects={action.effects ?? []} change={effects => patch({effects})}/>}
        {panel === 'special' && <SpecialFields action={action} entry={entry} patch={patch}/>}
      </div>
    </div>
    <footer className="studio-line">
      {issue ? <div role="alert" className="studio-error">{issue}</div> : <small>{enabled ? 'Otomasyon açık' : 'Manuel mod'}</small>}
      <button onClick={close}>Vazgeç</button>
      <button className="hero-btn" disabled={!!issue} onClick={commit}><Check size={16}/>Kaydet</button>
    </footer>
  </dialog>;
}
