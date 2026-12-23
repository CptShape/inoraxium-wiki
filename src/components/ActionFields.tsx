import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { durations, freshId, type Entry, type Target } from '../lib/actionBlueprint';
import { importBattleStatus } from '../lib/battleStatusImport';
import type { CharacterAction, CharacterStatus, StatusEffect } from '../types/character';

type Resolution = NonNullable<CharacterAction['rollResolution']>;
export function ResolutionFields({ value, change }: {value:Resolution; change:(next:Resolution) => void}) {
  const rows = value.outcomes;
  return <>
    <label className="ae-field">1d20 + @<input value={value.modifierId} onChange={e => change({...value,modifierId:e.target.value.replace(/^@/,'')})}/></label>
    {rows.map((row,i) => {
      const update = (patch:Partial<typeof row>) => change({...value,outcomes:rows.map((r,j) => i === j ? {...r,...patch} : r)});
      const curse = row.curse;
      return <div key={i} className="ae-box">
        <div className="ae-row">
          <label className="ae-field">Sonuç adı<input value={row.label} onChange={e => update({label:e.target.value})}/></label>
          <label className="ae-field">Üst sınır<input type="number" value={row.max ?? ''} placeholder="Sınırsız" onChange={e => update({max:e.target.value ? Number(e.target.value) : undefined})}/></label>
          <label className="ae-field">Temel iyileşme %<input type="number" value={row.healBase ?? ''} onChange={e => update({healBase:e.target.value ? Number(e.target.value) : undefined})}/></label>
          <button aria-label="Sonucu sil" onClick={() => change({...value,outcomes:rows.filter((_,j) => i !== j)})}><Trash2 size={15}/></button>
        </div>
        <label className="ae-field">Açıklama<textarea rows={2} value={row.description} onChange={e => update({description:e.target.value})}/></label>
        <label className="ae-check"><input type="checkbox" checked={!!curse} onChange={e => update({curse:e.target.checked ? {name:'Lanet',key:freshId(),amount:-1} : undefined})}/>Lanet uygula</label>
        {curse && <div className="ae-row">
          <label className="ae-field">Lanet adı<input value={curse.name} onChange={e => update({curse:{...curse,name:e.target.value}})}/></label>
          <label className="ae-field">Birikme anahtarı<input value={curse.key} onChange={e => update({curse:{...curse,key:e.target.value}})}/></label>
          <label className="ae-field">Miktar<input type="number" value={curse.amount} onChange={e => update({curse:{...curse,amount:Number(e.target.value)}})}/></label>
        </div>}
      </div>;
    })}
    <button onClick={() => change({...value, outcomes:[...rows,{label:'Yeni sonuç',description:''}]})}><Plus size={16}/>Sonuç ekle</button>
  </>;
}

const effectKinds = { attribute:'Nitelik', 'bar-update':'Bar', 'item-update':'Eşya', status:'Statü' } as const;
export function AttachedEffects({ effects, choices, change }: {
  effects:StatusEffect[]; choices:Target[]; change:(list:StatusEffect[]) => void;
}) {
  const [error, setError] = useState('');
  const add = (effect:StatusEffect) => change([...effects,effect]);
  return <>
    <strong>Bağlı etkiler</strong>
    <p>Etkin statüler kullanımda uygulanır. Manuel bar ve eşya işlemleri için kaynak kartını, otomatik ödeme için Otomasyon bölümünü kullan.</p>
    <div className="ae-row">
      {(Object.keys(effectKinds) as (keyof typeof effectKinds)[]).map(kind =>
        <button key={kind} onClick={() => add({id:freshId(),effectType:kind,targetId:'',value:'0',active:true,
          ...(kind === 'status' ? {statusName:'Yeni statü',statusEntry:{name:'Yeni statü',duration:'1',durationType:'round',effects:[]}} : {})})}>
          <Plus size={14}/>{effectKinds[kind]}</button>)}
      <button onClick={async () => {
        setError('');
        try {await importBattleStatus(add);} catch (e) {setError((e as Error).message);}
      }}>Statü içe aktar</button>
    </div>
    {error && <p className="studio-error" role="alert">{error}</p>}
    {effects.map((effect,i) => {
      const patch = (fields:Partial<StatusEffect>) => change(effects.map((e,j) => i === j ? {...e,...fields} : e));
      const status = effect.statusEntry;
      const editStatus = (fields:Partial<CharacterStatus>) => patch({statusEntry:{...status,...fields},statusName:fields.name ?? status?.name});
      const kind = effect.effectType ?? 'attribute';
      const targets = choices.filter(c => c.kind === (kind === 'bar-update' ? 'bar' : kind === 'item-update' ? 'item' : 'attribute'));
      return <section className="ae-box" key={effect.id || i}>
        <div className="studio-line">
          <label className="ae-check"><input type="checkbox" checked={effect.active !== false} onChange={e => patch({active:e.target.checked})}/>{effectKinds[kind]}</label>
          <button aria-label="Bağlı etkiyi sil" onClick={() => change(effects.filter((_,j) => i !== j))}><Trash2 size={15}/></button>
        </div>
        {kind === 'status' ? <>
          <div className="ae-row">
            <label className="ae-field">Statü adı<input value={status?.name ?? ''} onChange={e => editStatus({name:e.target.value})}/></label>
            <label className="ae-field">Süre<input value={status?.duration ?? ''} onChange={e => editStatus({duration:e.target.value})}/></label>
            <label className="ae-field">Süre türü<select value={status?.durationType ?? 'custom'} onChange={e => editStatus({durationType:e.target.value as CharacterStatus['durationType']})}>
              {durations.map(d => <option key={d}>{d}</option>)}</select></label>
          </div>
          <label className="ae-field">Statü açıklaması<textarea rows={2} value={status?.description ?? ''} onChange={e => editStatus({description:e.target.value})}/></label>
          <label className="ae-field">Statü klasör kimliği<input value={effect.statusFolderId ?? ''} placeholder="Genel" onChange={e => patch({statusFolderId:e.target.value || null})}/></label>
          <details><summary>Statünün etkileri · {status?.effects?.length ?? 0}</summary>
            <AttachedEffects effects={status?.effects ?? []} choices={choices} change={list => editStatus({effects:list})}/>
          </details>
        </> : <>
          <div className="ae-row">
            {effect.itemUpdateArrayMode ? <label className="ae-field">Eşya kimlikleri (virgülle ayır)
              <input value={effect.itemUpdateIds?.join(',') ?? ''} onChange={e => patch({itemUpdateIds:e.target.value.split(',').map(v => v.trim())})}/></label>
              : <label className="ae-field">Hedef<input list={'ae-target-'+effect.id} value={effect.targetId} onChange={e => patch({targetId:e.target.value,targetLabel:targets.find(t => t.id === e.target.value)?.name})}/>
                <datalist id={'ae-target-'+effect.id}>{targets.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}</datalist></label>}
            <label className="ae-field">Değer / formül<input className="ae-formula" value={effect.value} onChange={e => patch({value:e.target.value})}/></label>
          </div>
          {kind === 'attribute' && <label className="ae-field">Gerekli etiket<input value={effect.requiredTag ?? ''} onChange={e => patch({requiredTag:e.target.value || undefined})}/></label>}
          {kind === 'bar-update' && <label className="ae-check"><input type="checkbox" checked={!!effect.canOverflow} onChange={e => patch({canOverflow:e.target.checked})}/>Üst sınırı aşabilir</label>}
          {kind === 'item-update' && <label className="ae-check"><input type="checkbox" checked={!!effect.itemUpdateArrayMode} onChange={e => patch({itemUpdateArrayMode:e.target.checked})}/>Birden çok eşya</label>}
        </>}
      </section>;
    })}
  </>;
}

export function SpecialFields({action,entry,patch}:{
  action:CharacterAction; entry:Entry; patch:(fields:Partial<CharacterAction>) => void;
}) {
  return <>
    <strong>Özel kurallar ve bağlantılar</strong>
    <p>Karaktere özgü mekanikler için oyunda tanımlı anahtarları kullan. Boş alanlar devre dışı kalır.</p>
    <div className="ae-row">
      <label className="ae-field">Mekanik anahtarı<input value={action.mechanic ?? ''} onChange={e => patch({mechanic:e.target.value || undefined})}/></label>
      <label className="ae-field">Üretilen eşya<input value={action.creates ?? ''} onChange={e => patch({creates:e.target.value || undefined})}/></label>
      <label className="ae-field">Yenilenen aksiyon<select value={action.rechargeActionId ?? ''} onChange={e => patch({rechargeActionId:e.target.value || undefined})}>
        <option value="">Yok</option>{entry.actions?.filter(a => a.id !== action.id).map(a => <option key={a.id} value={a.id}>{a.name}</option>)}</select></label>
    </div>
    <label className="ae-check"><input type="checkbox" checked={!!action.requireCheck} onChange={e => patch({requireCheck:e.target.checked})}/>Hedef seçimi için başarılı DC kontrolü gerekir</label>
    <details className="ae-box"><summary>Enstrüman ve nota</summary>
      <label className="ae-field">Enstrüman eylemi<select value={action.instrumentAction ?? ''} onChange={e => patch({instrumentAction:e.target.value as CharacterAction['instrumentAction'] || undefined})}>
        <option value="">Yok</option><option value="resonance">Resonance</option><option value="countermelody">Countermelody</option><option value="bonus-damage">Bonus damage</option></select></label>
      <label className="ae-field">Nota<select value={action.note ?? ''} onChange={e => patch({note:e.target.value as CharacterAction['note'] || undefined})}>
        <option value="">Yok</option>{['Si','Re','Fa'].map(n => <option key={n}>{n}</option>)}</select></label>
      <label className="ae-check"><input type="checkbox" checked={!!action.grantNotes} onChange={e => patch({grantNotes:e.target.checked})}/>Nota hakkı ver</label>
    </details>
    <details className="ae-box"><summary>Hazne ve büyü</summary>
      <label className="ae-field">Hazne<select value={action.magazine ?? ''} onChange={e => patch({magazine:e.target.value as CharacterAction['magazine'] || undefined})}>
        <option value="">Yok</option><option value="load">Doldur</option><option value="fire">Ateşle</option></select></label>
      <label className="ae-field">Gömülü büyü seviyesi<input type="number" value={action.embeddedSpellLevel ?? ''} onChange={e => patch({embeddedSpellLevel:e.target.value ? Number(e.target.value) : undefined})}/></label>
    </details>
    <label className="ae-check"><input type="checkbox" checked={!!action.mixture} onChange={e => patch({mixture:e.target.checked ? {count:1,effects:[]} : undefined})}/>Karışım seçimi</label>
    {action.mixture && <>
      <label className="ae-field">Seçilecek adet<input type="number" min={1} value={action.mixture.count} onChange={e => patch({mixture:{...action.mixture!,count:Number(e.target.value)}})}/></label>
      <label className="ae-field">Etkiler (her satıra bir etki)<textarea rows={6} value={action.mixture.effects.join('\n')} onChange={e => patch({mixture:{...action.mixture!,effects:e.target.value.split('\n')}})}/></label>
    </>}
  </>;
}
