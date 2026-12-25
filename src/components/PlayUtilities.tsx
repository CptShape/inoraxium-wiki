import {useState} from 'react';
import {FlaskConical,History,Stethoscope,ListTree} from 'lucide-react';
import {type Sheet,type Target,prepareAction,validatePlan,isAutomation} from '../lib/actionBlueprint';
import {actionKey,actionTitle,sources,grantedSteps,type ActionRow,type ActionCombo} from '../lib/actionCombos';
import {validTemplate} from '../lib/battleEventSchema';
import {loadVersions,versionFields,type Version} from '../lib/sheetVersions';
import type {CharacterData} from '../types/character';

export function checkSheet(sheet:Sheet,choices:Target[],values:Record<string,number>,combos:ActionCombo[]) {
  const issues:string[]=[];
  const rows:ActionRow[]=[];
  const ids=new Set<string>();
  for(const source of sources) for(const entry of sheet[source]||[]) for(const a of entry.actions||[]) {
    rows.push({source,entry,action:a});
    const title=actionTitle(entry,a);
    const issue=(text:string)=>issues.push(title+' · '+text);
    const id=actionKey({source,entryId:entry.id,actionId:a.id});
    if(ids.has(id)) issue('Tekrarlanan eylem kimliği');
    ids.add(id);
    for(const [i,option] of (a.options||[]).entries()){
      if(!isAutomation(a.automation))continue;
      const prepared=prepareAction(a,choices,i,undefined,undefined,entry);
      const error=validatePlan(prepared.automation!,choices,false,true);
      if(error)issue(option.label+' · '+error);
      if(option.battleEvent&&!validTemplate(option.battleEvent,prepared.macros?.length||0))issue(option.label+' · Hedef bağlantısı hatalı');
    }
    if(a.automation) {
      const error=validatePlan(a.automation,choices,!!(a.maxUsage||a.usageRemaining),!!(a.manualOutcome||a.options?.length||a.macros?.length||a.effects?.length||a.rollResolution||a.battleEvent?.length||a.resultText));
      if(error) issue(error);
    } else if(a.cost?.trim()&&Number(a.cost)!==0)issue('Manuel maliyet · '+a.cost);else if(!a.macros?.length)issue('Manuel işlem · bağlı zar yok');
    if(a.battleEvent && !validTemplate(a.battleEvent,a.macros?.length||0)) issue('Hedef veya zar bağlantısını kontrol et');
    if(a.spend&&a.mechanic!=='craftAmmo'&&!a.magazine&&!sheet.bars.some(b=>b.id===a.spend?.bar))issue('Harcama kaynağı eksik');
    if(a.rechargeActionId&&!entry.actions?.some(s=>s.id===a.rechargeActionId&&s.id!==a.id&&Number(s.maxUsage)>0))issue('Yenilenecek hak eksik');
    if(a.magazine&&(!('magazine' in entry)||!entry.magazine))issue('Hazne eksik');
    if(a.maxUsage && (!Number.isFinite(Number(a.usageRemaining))||Number(a.usageRemaining)>Number(a.maxUsage))) issue('Kullanım sayısını kontrol et');
    for(const m of [...a.macros||[],...(a.options||[]).flatMap(o=>o.macros||[])]) {
      if(!m.formula?.trim() || (m.formula.match(/\(/g)||[]).length !== (m.formula.match(/\)/g)||[]).length) issue(m.name+' · Geçersiz formül');
      for(const [ref] of m.formula?.matchAll(/@@?[a-zA-Z0-9_-]+/g)||[]) {
        if(ref.startsWith('@@') ? !entry.localVariables?.some(v=>v.id===ref.slice(2)) : !(ref.slice(1) in values))
          issue(m.name+' · Eksik referans '+ref);
      }
    }
  }
  const granted=grantedSteps(rows);
  for(const c of combos) for(const step of c.steps) if(!ids.has(actionKey(step))&&!granted(step)) issues.push(c.name+' · Eksik adım · '+step.label);
  for(const bar of sheet.bars) if(!Number.isFinite(Number(bar.currentValue))) issues.push(bar.name+' · Geçersiz kaynak değeri');
  return [...new Set(issues)];
}

export function PlayUtilities(p:{
  edit?:(ref:import('../lib/actionCombos').ActionRef)=>void;
  quick?:()=>React.ReactNode; sheet:Sheet;choices:Target[];values:Record<string,number>;combos:ActionCombo[];immune:Set<string>;
  history:Record<string,{label:string;value:number}[]>;attributes:{name:string;id:string}[];
  character:CharacterData;testing:boolean;toggle:()=>void;editable:boolean;temporary:boolean;sync:string;
  restore:(data:CharacterData,keys:Set<keyof CharacterData>)=>void;
}) {
  const [tab,setTab]=useState('');
  const [versions,setVersions]=useState<Version[]>([]);
  const [status,setStatus]=useState('');
  const [query,search]=useState('');
  const [chosen,choose]=useState<Version>();
  const issues=checkSheet(p.sheet,p.choices,p.values,p.combos);
  const problems=issues.filter(x=>!x.includes('Manuel '));
  const jump=(message:string)=>{for(const source of sources)for(const entry of p.sheet[source]||[])for(const a of entry.actions||[])if(message.startsWith(actionTitle(entry,a)+' · '))return {source,entryId:entry.id,actionId:a.id}};
  const [tools,showTools]=useState(false);
  const open=(name:string)=>{
    setTab(tab===name?'':name);
    if(name==='Version History'){
      choose(undefined);setVersions([]);setStatus('Yükleniyor…');
      void loadVersions(p.character).then(rows=>{setVersions(rows);setStatus(rows.length?'':'Henüz kayıt yok.')})
        .catch(()=>setStatus('Geçmiş alınamadı. Erişim ve bağlantıyı kontrol et.'));
    }
  };
  return <section className="play-utilities">
    <div className="desk-tools utility-row">
      {p.editable&&<button aria-pressed={p.testing} onClick={p.toggle}><FlaskConical size={16}/>Test Mode{p.testing?' · Açık':''}</button>}
      {!p.testing&&p.quick&&<button aria-pressed={tab==='Quick Roll'} onClick={()=>open('Quick Roll')}>Quick Roll</button>}
      <button aria-expanded={tools} onClick={()=>showTools(!tools)}>Tools · {problems.length} {tools?'▴':'▾'}</button></div>
    {tools&&<div className="desk-tools utility-row">
      <button aria-pressed={tab==='Sheet Health Check'} onClick={()=>open('Sheet Health Check')}><Stethoscope size={16}/>Sheet Health Check</button>
      <button aria-pressed={tab==='Modifier Breakdown'} onClick={()=>open('Modifier Breakdown')}><ListTree size={16}/>Modifier Breakdown</button>
      {p.editable&&!p.testing&&!p.temporary&&<button aria-pressed={tab==='Version History'} onClick={()=>open('Version History')}><History size={16}/>Version History</button>}
    </div>}
    {p.testing&&<p role="status" className="text-amber-300 py-2">Test Mode · Play kullanımları test kopyasında kalır. Sohbet ve Discord kapalı. Play’den çıkınca test sıfırlanır. Tur için Next turn kullan. Üst menü canlı karakteri yönetir.</p>}
    {tab&&<div className="play-action my-2 max-h-80 overflow-auto">
      {tab==='Quick Roll'&&p.quick?.()}
      {tab==='Sheet Health Check'&&(issues.length?issues.map(t=>{const ref=jump(t);return <div key={t} className="pp-line"><small>{t.includes('Manuel ')?'Manual':'Check'}</small>{t}{p.edit&&ref&&<button onClick={()=>p.edit!(ref)}>Edit ↗</button>}</div>}):<p>Kaynak, kullanım, zar referansı ve combo kontrollerinde sorun bulunmadı.</p>)}
      {tab==='Modifier Breakdown'&&<>
        <input type="search" placeholder="AC, CHA MOD…" aria-label="Modifier ara" value={query} onChange={e=>search(e.target.value)}/>
        {p.attributes.filter(a=>a.name?.toLowerCase().includes(query.toLowerCase())).map(a=>{
          const list=p.history[a.id]||[];
          const diff=(p.values[a.id]??0)-list.reduce((n,b)=>n+b.value,0);
          return <details key={a.id} className="py-1"><summary className="cursor-pointer">{a.name} · <b>{p.immune.has(a.id)?'IMMUNE':p.values[a.id]??0}</b></summary>
            {list.map((b,i)=><div className="pl-4" key={i}>{b.label} · {b.value>0?'+':''}{b.value}</div>)}
            {(!list.length||Math.abs(diff)>0.001)&&<div className="pl-4">Formül ve kalan katkı · {diff}</div>}
          </details>})}</>}
      {tab==='Version History'&&<><p>Değişiklik öncesi oyun verileri · Medya, sahiplik ve paylaşım ayarları korunur.</p>
        {status}
        {versions.map((v,i)=><div key={i} className="desk-tools py-1">
          <button onClick={()=>choose(v)}>{new Date(v.time).toLocaleString('tr-TR')} · {v.fields.join(', ')}</button>
          {chosen===v&&<><span>{v.data.name} · {v.data.spells?.length||0} büyü · {v.data.inventory?.length||0} ekipman · {v.data.features?.length||0} talent</span>
            <button disabled={p.testing||!['Güncel','Yerel kayıt'].includes(p.sync)} onClick={()=>{
              p.restore(structuredClone(v.data),new Set(versionFields));setTab('');
            }}>Bu sürümü geri yükle</button></>}
        </div>)}</>}
    </div>}
  </section>;
}
