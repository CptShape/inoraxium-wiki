import {applyEffects as previewEffects} from '../lib/battleEvents';
import {combatSnapshot as previewVitals} from '../lib/battleEncounter';
import {targets,previewAction} from '../lib/actionBlueprint';
import {buildCharacterFormulaContext} from '../lib/characterContext';
import {actionHealth} from '../lib/inventoryChecks';
import {pathOf} from '../lib/inventoryFolders';
import {attackPlan,targetRules} from '../lib/targetRolls';
import type {Operation,ScorchChoice,CleanseChoice,AlternativeChoice} from '../lib/battleEventSchema';
import {EventEditor} from './EventEditor';
import {alternativeTargetTag,validGroups,type EventGroup} from '../lib/battleEventSchema';
import {useBattleSheet} from './useBattleSheet';
import {cleanseDefaultReason,scorchSuggestedMultiplier,tagged,commandTargetMode} from '../lib/combatRules';
import {useEffect,useState} from 'react';
import {Check,ChevronRight,ShieldCheck,Undo2} from 'lucide-react';
import {describeOp,validSelection,type Selection} from '../lib/battleEvents';
import {initialDeath,deathRules,fullDeath,type DeathState} from '../lib/deathSave';
import type {BattleCombatant} from '../lib/battleEncounter';
import type {BattleResult,EncounterStore} from '../lib/battleEncounterStore';
import type {CharacterData} from '../types/character';
import {fold} from '../lib/actionCombos';

const modes={auto:'Otomatik',normal:'Normal',adv:'Avantaj',disadv:'Dezavantaj',success:'Oto başarı',fail:'Oto başarısızlık'};
export function DeathPanel({sheet,current,save,cancel}:{
  sheet:CharacterData;current?:DeathState;save:(s:DeathState)=>Promise<void>;cancel:()=>void;
}) {
  const [state,set]=useState(()=>current??initialDeath(sheet));
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const rule=deathRules(sheet);
  return <form onSubmit={async e=>{
    e.preventDefault();setBusy(true);
    try {await save(state);cancel();} catch(e){setError(String(e));setBusy(false);}
  }}>
    <div className="battle-dialog-body bt-adjust">
      <p>Tur başında bir kez atılır. Doğal 1 iki başarısızlık, doğal 20 iki başarı verir. Durumu DM değiştirir.</p>
      {rule.rules.map((r,i)=><div key={i}>{r.name} · {[r.mode&&modes[r.mode],r.initialSuccess&&r.initialSuccess+' başlangıç başarısı',r.initialFail&&r.initialFail+' başlangıç başarısızlığı',r.bonus&&'Bonus '+r.bonus].filter(Boolean).join(' · ')}</div>)}
      <div className="bt-save-grid">
        {([['successes','Başarı'],['failures','Başarısızlık'],['bonus','Ek bonus'],['dc','DC']] as const).map(([key,label],i)=>
          <label key={key}>{label}<input required type="number" min={i<2?0:-10000} max={i<2?3:10000}
            value={Number.isFinite(state[key])?state[key]:''} onChange={e=>set({...state,[key]:e.target.valueAsNumber})}/></label>)}
      </div>
      <label>Zar modu<select value={state.mode} onChange={e=>set({...state,mode:e.target.value as DeathState['mode']})}>
        {Object.entries(modes).map(([id,label])=><option key={id} value={id}>{label}{id==='auto'?' · '+modes[rule.mode]:''}</option>)}
      </select></label>
      <output>{fullDeath(state)?'Sayaç dolu · Zar durdu':modes[state.mode==='auto'?rule.mode:state.mode]+' · Toplam bonus '+(rule.bonus+state.bonus)+' · DC '+state.dc}</output>
      {error&&<p role="alert">{error}</p>}
    </div>
    <footer><button type="button" onClick={cancel}>Vazgeç</button><button disabled={busy} className="battle-primary">{current?'Güncelle':'Downed durumuna geçir'}</button></footer>
  </form>;
}

import {gearPower} from '../lib/battleGear';
import {hasCore} from '../lib/engineer';
import {sigilAdvantage,sigilClasses,smallChamber} from '../lib/gearActions';
import type {TargetDecision} from '../lib/battleEventSchema';
import {ammunition,dispellable,incoming,isCandidate} from '../lib/battleLinks';
import {sibbirItems} from '../lib/battleGear';
type ShieldWatchProps={store:EncounterStore;battleId:string;uid:string;dm:boolean};
function TargetEstimate({ops,row,store,battleId,uid,dm}:ShieldWatchProps&{ops:Operation[];row:BattleCombatant}){
 const {character}=useBattleSheet(store,battleId,row,uid,dm);
 if(!character||ops.some(o=>o.mechanic||o.save||o.status||o.kind!=='damage'&&o.kind!=='heal'))return null;
 try{
  const before=previewVitals(character).vitals;
  const after=previewVitals(previewEffects(structuredClone(character),structuredClone(ops),()=>10).sheet).vitals;
  return <small className="bt-shield">{row.name} · AC {before.ac} · HP {before.hp.current} → {after.hp.current} · Armor {before.armor.current} → {after.armor.current} · Tepki ve özel koşullar öncesi tahmin</small>
 }catch{return null}
}
function AttackPreview({actor,ops,row,store,battleId,uid,dm}:ShieldWatchProps&{
  actor:CharacterData;ops:Operation[];row:BattleCombatant;
}){
  const {character,unavailable}=useBattleSheet(store,battleId,row,uid,dm);
  if(!character&&!unavailable)return null;
  const rules=targetRules(actor,character);
  if(!rules.length)return null;
  const previews=[...new Set(ops.map(op=>attackPlan(op,rules)?.preview).filter(Boolean))];
  if(!previews.length)return null;
  return <div className="bt-shield"><b>{row.name}</b>
    {character?previews.map(text=><small key={text}>{text}</small>):
      <small>Hedef bilgileri gizli. Etiket koşulları uygulamada kontrol edilir.</small>}
  </div>;
}
function ScorchTarget({row,index,damage,choice,choose,store,battleId,uid,dm}:ShieldWatchProps&{
  row:BattleCombatant;index:number;damage:Operation;choice?:ScorchChoice;
  choose:(index:number,row:string,multiplier:1|3,automatic:boolean)=>void;
}){
  const {character,unavailable}=useBattleSheet(store,battleId,row,uid,dm);
  const suggestion=character?scorchSuggestedMultiplier(character):undefined;
  useEffect(()=>{
    if(suggestion!==undefined&&(!choice||choice.automatic&&choice.multiplier!==suggestion))
      choose(index,row.id,suggestion,true);
  },[suggestion,choice,index,row.id,choose]);
  return <fieldset className="bt-options bt-shield">
    <legend>{row.name} · Purifying Scorch</legend>
    <small>{suggestion===undefined
      ? (unavailable||row.schemaVersion!==3?'Hedef bilgileri gizli veya erişilemiyor. Hasarı seç.':'Hedefin etiketleri kontrol ediliyor…')
      : 'Etiket önerisi · ×'+suggestion+(choice?.automatic?' · Otomatik seçildi':' · Manuel değiştirilebilir')}</small>
    {([1,3] as const).map(value=><button key={value} type="button" aria-pressed={choice?.multiplier===value}
      onClick={()=>choose(index,row.id,value,false)}>
      {value===1?'Normal ×1':'Zehir / hastalık ×3'} · {Math.floor((damage.amount??0)*value)} {damage.type||''}
    </button>)}
  </fieldset>;
}
function TaggedAlternative({row,index,group,choice,combo,choose,store,battleId,uid,dm}:ShieldWatchProps&{
  row:BattleCombatant;index:number;group:EventGroup;choice?:AlternativeChoice;combo:boolean;
  choose:(index:number,row:string,combo:boolean,automatic:boolean)=>void;
}){
  const {character,unavailable}=useBattleSheet(store,battleId,row,uid,dm);
  const tag=alternativeTargetTag(group)!;
  const suggested=character?!!character.tags?.includes(tag):undefined;
  useEffect(()=>{
    if(suggested!==undefined&&(!choice||choice.row!==row.id||choice.automatic&&combo!==suggested))
      choose(index,row.id,suggested,true);
  },[suggested,choice,combo,index,row.id,choose]);
  return <fieldset className="bt-options bt-shield">
    <legend>{row.name} · Hasar seçimi</legend>
    <small>{suggested===undefined?(unavailable||row.schemaVersion!==3?'Etiket bilgisi erişilemiyor. Hasarı seç.':'Etiket kontrol ediliyor…'):
      'Etiket önerisi · '+(suggested?group.alternative||'Alternatif':'Normal')+(choice?.automatic?' · Otomatik seçildi':' · Değiştirilebilir')}</small>
    {[group.effects,group.combo!].map((ops,k)=><button key={k} type="button" aria-pressed={choice?.row===row.id&&combo===!!k}
      onClick={()=>choose(index,row.id,!!k,false)}>
      {k?group.alternative||'Alternatif':'Normal'} · {ops.map(op=>describeOp(op,true)).join(' · ')}
    </button>)}
  </fieldset>;
}
function CommandTarget({row,override,choose,store,battleId,uid,dm}:ShieldWatchProps&{
  row:BattleCombatant;override:boolean;choose:(enabled:boolean)=>void;
}){
  const {character,unavailable}=useBattleSheet(store,battleId,row,uid,dm);
  if(!character)return <div className="bt-shield"><b>{row.name} · Command Bad-blood</b>
    <small>{unavailable||row.schemaVersion!==3?'Etiketler uygulamada kontrol edilir.':'Hedef bilgileri yükleniyor…'}</small></div>;
  const mode=commandTargetMode(character.tags);
  const description=mode==='automatic'?'Kanıbozuk · Doğrudan diz çöker':
    mode==='contest'?'Kadim Kanıbozuk · WIS kapıştırması':
    mode==='advantage'?'Ölümcül hasta · Avantajlı WIS kapıştırması':
    override?'Ölümcül hasta olarak uygula · Avantajlı WIS kapıştırması':'Etkilenmez · Uygun etiket yok';
  return <fieldset className="bt-options bt-shield">
    <legend>{row.name} · Command Bad-blood</legend><small>{description}</small>
    {dm&&mode==='ineligible'&&<label className="bt-command-choice"><input type="checkbox" checked={override} onChange={e=>choose(e.target.checked)}/>
      Ölümcül hasta olarak uygula</label>}
  </fieldset>;
}
function CleanseTarget({row,index,choice,choose,store,battleId,uid,dm}:ShieldWatchProps&{
  row:BattleCombatant;index:number;choice?:CleanseChoice;
  choose:(index:number,choice:CleanseChoice)=>void;
}){
  const {character,unavailable}=useBattleSheet(store,battleId,row,uid,dm);
  const statuses=character?.statuses?.filter(s=>s.removal?.cleanse!==false&&(dm||!s.hidden||character.userId===uid||character.controlUserIds?.includes(uid)))||[];
  const knownIds=statuses.map(s=>s.id);
  const priorKnown=new Set(choice?.knownIds||[]);
  const selected=statuses.filter(s=>choice?.statusIds.includes(s.id)||!priorKnown.has(s.id)&&!!cleanseDefaultReason(s)).map(s=>s.id);
  useEffect(()=>{
    if(!character)return;
    if(!choice||JSON.stringify(choice.knownIds)!==JSON.stringify(knownIds)||JSON.stringify(choice.statusIds)!==JSON.stringify(selected))
      choose(index,{row:row.id,statusIds:selected,knownIds});
  },[character,choice,index,row.id,choose,JSON.stringify(knownIds),JSON.stringify(selected)]);
  return <fieldset className="bt-options bt-shield bt-cleanse"><legend>{row.name} · Statüleri kaldır</legend>
    {!character?<small>{unavailable||row.schemaVersion!==3?'Statüler erişilemiyor. DM onayda seçim yapabilir.':'Statüler yükleniyor…'}</small>:
      <>
        <small>3. seviye ve altı büyüler ile zehir/lanet/hastalık etkileri önerilir. Seçimi değiştirebilirsin.</small>
        <div className="bt-cleanse-list">
          {!statuses.length?<small>Bu hedefte statü yok.</small>:statuses.map(status=>{
            const reason=cleanseDefaultReason(status);
            return <label key={status.id}>
              <input type="checkbox" checked={selected.includes(status.id)} onChange={e=>{
                choose(index,{row:row.id,knownIds,statusIds:e.target.checked?[...selected,status.id]:selected.filter(id=>id!==status.id)});
              }}/>
              <span><b>{status.name}</b><small>{status.spellLevel!==undefined&&status.spellLevel>0?'Level '+status.spellLevel:'Büyü seviyesi bilinmiyor'}{status.active===false?' · Pasif':''}{reason&&reason!=='Seviye '+status.spellLevel+' büyüsü'?' · '+reason:''}</small></span>
            </label>;
          })}
        </div>
        <small>{selected.length} statü seçili</small>
      </>}
  </fieldset>;
}
function ShieldWatch({store,battleId,uid,dm,row,report,entry,pause,notify}:ShieldWatchProps&{
  notify:(id:string,waiting:boolean)=>void;
  entry:BattleResult;pause?:(row:string,name:string)=>void;
  row:BattleCombatant;report:(id:string,status:string|null)=>void;
}){
  const {character,unavailable}=useBattleSheet(store,battleId,row,uid,dm);
  const shield=character?.statuses?.find(s=>tagged(s,'Spell Shield'));
  const current=shield?.id??(!character&&!dm&&row.icons?.includes('🛡️✨')?'visible':null);
  useEffect(()=>{
    if(character||unavailable||row.schemaVersion!==3)report(row.id,current);
  },[character,unavailable,row.id,row.schemaVersion,current,report]);
  const [skip,skipReaction]=useState(false);
  const available=()=>{
  if(!character||!pause||skip||row.id===entry.row||!character.spells?.some(s=>s.spellType==='Reaction'||s.actions?.some(a=>a.arcaneCatcher)))return [];
  const values=buildCharacterFormulaContext(character);
  const choices=targets({...character,bars:character.bars||[],inventory:character.inventory||[],generalItems:character.generalItems||[],spells:character.spells,
    attributes:[...character.mainAttributes||[],...character.secondaryAttributes||[],...character.otherAttributes||[],...character.skills||[]],values,statuses:character.statuses||[]});
  return character.spells.flatMap(s=>s.locked||pathOf(character.spellFolders||[],s.folderId).some(f=>f.hidden)?[]:
    (s.actions||[]).filter(a=>(a.arcaneCatcher?incoming(entry.groups):s.spellType==='Reaction')&&a.automation&&
      actionHealth(s,a,choices,values).state!=='Broken'&&!previewAction(s,a,choices,true).reason).map(a=>({s,a})));
  };
  const options=available();
  useEffect(()=>{notify(row.id,!!options.length)},[notify,row.id,options.length]);
  if(!options.length||!pause)return null;
  return <fieldset className="bt-options bt-shield"><legend>{row.name} · Reaction</legend>
    <small>Önce tepkiyi Play üzerinden kullan. Bekleyen büyüye sohbetten dönebilirsin.</small>
    {options.map(({s,a})=><button key={s.id+a.id} type="button" onClick={()=>pause(row.id,s.name)}>{s.name} · {a.name}</button>)}
    <button type="button" onClick={()=>skipReaction(true)}>Atla</button></fieldset>;
}

function EquipmentDecision({store,battleId,uid,dm,row,obscura,attack,value,change}:ShieldWatchProps&{
  row:BattleCombatant;obscura:boolean;attack:boolean;value:TargetDecision;change:(d:TargetDecision)=>void;
}){
 const {character}=useBattleSheet(store,battleId,row,uid,dm);
 if(!character)return null;
 const armor=attack&&gearPower(character,'rearArmor');
 const cloak=obscura&&hasCore(character);
 if(!armor&&!cloak)return null;
 return <fieldset className="bt-options"><legend>{row.name}</legend>
   {armor&&<label><input type="checkbox" checked={!!value.rear} disabled={!Number(armor.usageRemaining)}
     onChange={e=>change({...value,rear:e.target.checked})}/> Arkadan saldırı · −%20 hasar · {armor.usageRemaining}/2 koruma</label>}
   {cloak&&<label><input type="checkbox" checked={!!value.cloak} onChange={e=>change({...value,cloak:e.target.checked})}/> PNEUMA Core · Siste görünmez ol</label>}
 </fieldset>;
}

function EffectDecision({store,battleId,uid,dm,row,kind,value,change}:ShieldWatchProps&{
 row:BattleCombatant;kind:string;value:TargetDecision;change:(d:TargetDecision)=>void;
}){
 const {character}=useBattleSheet(store,battleId,row,uid,dm);
 const adv=value.advantage??(character?sigilAdvantage(character):undefined);
 return <fieldset className="bt-options"><legend>{row.name}</legend>
   {kind==='sigil'?<>
    <small>Seal elinde ve görünür olmalı. 4 saniyeye kadar kesin etki.</small>
    <button aria-pressed={value.longLook===false} onClick={()=>change({...value,longLook:false})}>≤4 sn · Kesin</button>
    <button aria-pressed={value.longLook===true} onClick={()=>change({...value,longLook:true})}>4 sn üzeri · WIS 20+</button>
    {value.longLook&&<>
      <small>{sigilClasses.join(', ')} avantajlı atar. {value.advantage!==undefined?'Elle seçildi.':adv===undefined?'Etiketler uygulamada kontrol edilir.':'Etiketlere göre seçildi.'}</small>
      <button aria-pressed={adv===false} onClick={()=>change({...value,advantage:false})}>Normal</button>
      <button aria-pressed={adv===true} onClick={()=>change({...value,advantage:true})}>Avantajlı</button>
    </>}
   </>:<>
     <label><input type="checkbox" checked={value.beam??true} onChange={e=>change({...value,beam:e.target.checked})}/> Işında · Hasar alır</label>
     <label><input type="checkbox" checked={!!value.pull} onChange={e=>change({...value,pull:e.target.checked})}/> 5 m içinde humanoid · Çekilir ve yürüme maliyeti ikiye katlanır</label>
   </>}
 </fieldset>;
}

function SuggestedTarget({store,battleId,uid,dm,row,tag,add}:ShieldWatchProps&{row:BattleCombatant;tag:string;add:(row:string)=>void}){
  const {character}=useBattleSheet(store,battleId,row,uid,dm);
  useEffect(()=>{if(character&&isCandidate(character,tag))add(row.id)},[character,tag,add,row.id]);
  return null;
}

export function ResolvePanel({pause,rows,entry,dm,spectator,submit,cancel,reaction,store,battleId,uid}:ShieldWatchProps&{pause?:(row:string,name:string)=>void;spectator?:boolean;reaction?:number;
  rows:BattleCombatant[];entry:BattleResult;
  submit:(action:Parameters<EncounterStore['resolve']>[3],choices:Selection[])=>Promise<void>;cancel:()=>void;
}) {
  const groups=entry.groups!;
  const attacking=groups.some(g=>[...g.effects,...g.combo||[]].some(op=>op.attack!==undefined));
  const {character:actor}=useBattleSheet(store,battleId,(attacking||['spear','intercept'].includes(groups[0].effects[0].mechanic||''))&&!entry.applied?rows.find(r=>r.id===entry.row):undefined,uid,dm);
  const fixed=groups[0].fixed;
  const special=groups[0].effects[0].mechanic;
  const rollChoice=special==='doubt'||special==='confidence'||special==='hunger';
  const fixedTarget=!!fixed||groups.length===1&&(special==='hunger'||special==='equipmentFailure'||special==='fieldHit'||special==='catcher'||special==='coilBlock'||special==='intercept');
  const capture=groups[0].effects[0].status?.capture;
  const binding=rollChoice||capture==='throw'||special==='coilBlock'||special==='intercept';
  const chamber=actor&&special==='intercept'?smallChamber(actor):undefined;
  const [events,showEvents]=useState<BattleResult[]>([]);
  const [sourceError,sourceFail]=useState('');
  useEffect(()=>{
    if(!entry.applied&&(binding||special==='countermelody'))
      return store.results(battleId,entry.private,showEvents,()=>sourceFail('Sohbet yüklenemedi.'));
  },[store,battleId,entry.applied,entry.private,binding,special]);
  const sources=events.filter(e=>!e.intent&&!e.applied&&!e.proposal&&e.id!==entry.id&&(rollChoice?!!e.replay?.rolls.some(r=>r.expression)&&choices[0].targets.includes(e.row):e.row!==entry.row&&
    (binding?incoming(e.groups,special!=='catcher'):/counter\s*spell/i.test(e.title))));
  const decisions:Record<string,string[]>={
    concentrationCheck:['Aktif konsantrasyon var mı?','Evet · Dezavantajlı WIS 18+','Hayır'],
    ashes:['Kül etkisi','HP 0 · Defeated','İptal et'],
    silenceCheck:['Silence · DC 10','Başarısız · 1 tur Silence','Kurtuldu'],
    killCheck:['Kanıbozuk öldü mü?','Evet · 3 tura yenile','Hayır'],
    poxRenew:['Görüşü sürdür','1 tur uzat · −%10 maks. HP','Sona erdir']
  };
  const decision=special?decisions[special]:undefined;
  const doses=actor?ammunition(actor):undefined;
  const victim=useBattleSheet(store,battleId,(special==='sibbir'||special==='dispel')?rows.find(r=>r.id===fixed?.row):undefined,uid,dm);
  const items=victim.character?sibbirItems(victim.character):[];
  const [choices,set]=useState<Selection[]>(()=>entry.proposal?.choices.map(c=>({...c}))??groups.map(()=>({targets:fixedTarget?[fixed?.row||entry.row]:[],combo:false})));
  const [suggest]=useState(()=>{
    const seen=new Set<string>();
    return (row:string)=>{
      if(row===entry.row&&special!=='grenade'||seen.has(row))return;
      seen.add(row);
      set(old=>old.map((c,i)=>i||c.targets.includes(row)?c:{...c,targets:[...c.targets,row]}));
    };
  });
  const [step,go]=useState(entry.proposal||fixedTarget?groups.length:0);
  const [search,find]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const group=groups[step],choice=choices[step];
  const redirect=!!group?.effects[0]?.redirect;
  const blocked=dm&&reaction===undefined||reaction!==undefined&&reaction<1;
  const names=(c:Selection)=>c.targets.map(id=>rows.find(r=>r.id===id)?.name??'Hedef ayrıldı').join(', ');
  const update=(index:number,value:Selection)=>set(choices.map((c,i)=>{
    if(i!==index)return c;
    const next={...value,
      ...(value.decisions?{decisions:value.decisions.filter(d=>value.targets.includes(d.row))}:{}),
      ...(value.scorch?{scorch:value.scorch.filter(s=>value.targets.includes(s.row))}:{}),
      ...(value.cleanse?{cleanse:value.cleanse.filter(s=>value.targets.includes(s.row))}:{}),
      ...(value.commandFatal?{commandFatal:value.commandFatal.filter(row=>value.targets.includes(row))}:{})};
    if(alternativeTargetTag(groups[i])&&next.alternativeChoice&&!next.targets.includes(next.alternativeChoice.row)){
      delete next.alternativeChoice;next.combo=false;
    }
    return next;
  }));
  const [chooseAlternative]=useState(()=>(index:number,row:string,combo:boolean,automatic:boolean)=>set(current=>current.map((c,i)=>{
    if(i!==index||!c.targets.includes(row))return c;
    if(automatic&&c.alternativeChoice?.row===row&&!c.alternativeChoice.automatic)return c;
    if(c.alternativeChoice?.row===row&&c.alternativeChoice.automatic===automatic&&c.combo===combo)return c;
    return {...c,combo,alternativeChoice:{row,automatic}};
  })));
  const [chooseCleanse]=useState(()=>(index:number,choice:CleanseChoice)=>set(current=>current.map((c,i)=>
    i===index&&c.targets.includes(choice.row)?{...c,cleanse:[...(c.cleanse||[]).filter(s=>s.row!==choice.row),choice]}:c)));
  const [chooseScorch]=useState(()=>(index:number,row:string,multiplier:1|3,automatic:boolean)=>set(current=>current.map((c,i)=>{
    if(i!==index||!c.targets.includes(row))return c;
    const previous=c.scorch?.find(s=>s.row===row);
    if(automatic&&previous&&!previous.automatic)return c;
    if(previous?.multiplier===multiplier&&previous.automatic===automatic)return c;
    return {...c,scorch:[...(c.scorch||[]).filter(s=>s.row!==row),{row,multiplier,automatic}]};
  })));
  const [known,remember]=useState<Map<string,string|null>>(()=>new Map());
  const [report]=useState(()=>(row:string,status:string|null)=>remember(old=>old.get(row)===status?old:new Map(old).set(row,status)));
  const watched=choices.flatMap((c,i)=>(c.combo?groups[i].combo!:groups[i].effects).some(op=>op.spell)
    ?rows.filter(row=>c.targets.includes(row.id)).map(row=>({row,i})):[]);
  const [waiting,setWaiting]=useState<Set<string>>(()=>new Set());
  const [notify]=useState(()=>(id:string,pending:boolean)=>setWaiting(previous=>{
    if(previous.has(id)===pending)return previous;
    const next=new Set(previous);if(pending)next.add(id);else next.delete(id);return next;
  }));
  const ready=watched.every(({row,i})=>{
    if(waiting.has(row.id))return false;
    const id=known.get(row.id);
    return id===null||!!id&&choices[i].shields?.some(s=>s.row===row.id&&s.shieldId===id);
  });
  const send=async(action:Parameters<typeof submit>[0])=>{
    if(busy)return;
    setBusy(true);setError('');
    try {await submit(action,choices.map(c=>({...c,shields:(c.shields||[]).filter(s=>c.targets.includes(s.row)&&known.get(s.row)===s.shieldId)})));cancel();} catch(e){setError(String(e));setBusy(false);}
  };
  const cleanseReady=!dm||choices.every((c,i)=>!(c.combo?groups[i].combo!:groups[i].effects).some(op=>op.mechanic==='cleanse')||c.targets.every(row=>c.cleanse?.some(s=>s.row===row)));
  const alternativeReady=!dm||choices.every((c,i)=>!alternativeTargetTag(groups[i])||c.targets.every(row=>c.alternativeChoice?.row===row));
  const complete=(special!=='sigil'||choices[0].targets.every(t=>choices[0].decisions?.some(d=>d.row===t&&d.longLook!==undefined)))&&
    (special!=='temptingRay'||!choices[0].decisions?.some(d=>d.beam===false&&!d.pull))&&
    (special!=='plague'||!!choices[0].casterClass)&&
    (special!=='intercept'||!!choices[0].itemId&&Number(chamber?.action?.usageRemaining)>0)&&
    (!decision||choices[0].skip!==undefined)&&
    (!binding||sources.some(s=>s.id===choices[0].sourceMessage?.id&&s.revision===choices[0].sourceMessage?.revision))&&
    (capture!=='store'||Number.isSafeInteger(choices[0].stored))&&
    (special!=='spear'||!!choices[0].spear)&&
    (special!=='dispel'||choices[0].skip||choices[0].statusId||!dm);
  const valid=(!dm||special!=="sibbir"||choices[0].skip||items.some(i=>i.id===choices[0].itemId))&&alternativeReady&&cleanseReady&&choices.every((c,i)=>(!groups[i].effects.some(o=>o.mechanic==='age'||o.mechanic==='ageOutside')||Number.isSafeInteger(c.age)&&c.age!>=0)&&
    (!groups[i].effects[0].redirect||!blocked||c.targets[0]===entry.row))&&validSelection(groups,choices)&&choices.every(c=>c.targets.every(id=>rows.some(row=>row.id===id)));
  return <>
    <div className="battle-dialog-body bt-adjust">
      <strong>{entry.name} · {entry.title}</strong>
      <p>{entry.text}</p>
      {entry.applied?<p>{entry.applied} · Hedeflere uygulanan etkiler geri alınacak. Cast maliyeti değişmeyecek.</p>:
      group?<>
        <h3>{groups.length>1?(step+1)+' / '+groups.length+' · ':''}{group.label} seç {group.limit?'('+choice.targets.length+'/'+group.limit+')':'('+choice.targets.length+')'}</h3>
        <p>{group.effects.map(op=>describeOp(op,true)).join(' · ')}</p>
        {special==='idealSelf'&&<fieldset><legend>3 MOD puanı dağıt · Aynı niteliği tekrar seçebilirsin</legend>
          {[0,1,2].map(n=><label key={n}>+1 <select aria-label={'MOD '+(n+1)} value={choice.ideal?.[n]||''} onChange={e=>{
            const ideal=[...choice.ideal||['','','']];ideal[n]=e.target.value;update(step,{...choice,ideal});
          }}><option value="">Seç</option>{['str','con','dex','int','wis','cha'].map(k=><option key={k} value={k}>{k.toUpperCase()}</option>)}</select></label>)}
        </fieldset>}
        {group.suggestTag&&!entry.proposal&&<><small>{special==='grenade'?'Büyülü eşya taşıyan '+(group.suggestTag.includes('Humanoid')?'humanoidler':'karakterler')+' önerilir. 3 m alanı haritadan kontrol et.':group.suggestTag+' etiketli görünür hedefler önerilir. Mesafeyi haritada kontrol et.'}</small>{rows.map(row=><SuggestedTarget key={row.id} {...{row,store,battleId,uid,dm}} tag={group.suggestTag!} add={suggest}/>)}</>}
        {rows.length>5&&<input placeholder="Karakter ara" value={search} onChange={e=>find(e.target.value)}/>}
        {redirect&&<>
          <h4>Protector · Ücretsiz</h4>
          <button aria-pressed={choice.targets.includes(entry.row)} onClick={()=>update(step,{...choice,targets:[entry.row]})}>{entry.name}</button>
          <h4>Diğer hedefler · 1 Reaction AP {reaction!==undefined?' · Mevcut '+reaction:''}</h4>
        </>}
        {group.effects.some(o=>o.mechanic==='age'||o.mechanic==='ageOutside')&&<>
          {group.effects.some(o=>o.mechanic==='ageOutside')&&<label><input type="checkbox" checked={!!choice.willing} onChange={e=>update(step,{...choice,willing:e.target.checked})}/> İstekli · INT 9+</label>}
          <label>Yeni yaş<input type="number" min="0" value={choice.age??''} onChange={e=>update(step,{...choice,age:e.target.value===''?undefined:e.target.valueAsNumber})}/></label>
          <label><input type="checkbox" checked={!!choice.extreme} onChange={e=>update(step,{...choice,extreme:e.target.checked})}/> Çocuk veya yaşlı · WIS hariç MOD −3</label>
        </>}
        <div className="bt-targets">{rows.filter(r=>(!redirect||r.id!==entry.row)&&fold(r.name).includes(fold(search))).map(r=>{
          const selected=choice.targets.includes(r.id);
          const other=choices.some((c,i)=>i!==step&&c.targets.includes(r.id));
          return <button key={r.id} aria-pressed={selected} disabled={special==='plague'&&(r.id===entry.row||!!group.attempt&&group.attempt.row!==r.id)||redirect&&blocked||other||(!selected&&group.limit!==1&&choice.targets.length===(group.limit??Infinity))}
            onClick={()=>update(step,{...choice,targets:selected?choice.targets.filter(id=>id!==r.id):group.limit===1?[r.id]:[...choice.targets,r.id]})}>
            {r.name}{r.status==='unknown'?' · DM':''}{selected&&<Check size={16}/>}</button>;
        })}</div>
      </>:<>
        {entry.proposal&&<strong>Oyuncunun hedef önerisi</strong>}
        {groups.map((g,i)=>{
          const c=choices[i];
          return <section key={i}>
            {fixedTarget?<strong>{names(c)}</strong>:<button onClick={()=>go(i)}>{g.label} · {names(c)||'Atlandı'}</button>}
            {special==='plague'&&<fieldset className="bt-options"><legend>Büyü sahibinin sınıfı</legend>
              <button aria-pressed={c.casterClass==='sorcerer'} onClick={()=>update(i,{...c,casterClass:'sorcerer'})}>Sorcerer · Otomatik başarısız</button>
              <button aria-pressed={c.casterClass==='wizard'} onClick={()=>update(i,{...c,casterClass:'wizard'})}>Wizard / Witch · INT 20+</button>
              <button aria-pressed={c.casterClass==='other'} onClick={()=>update(i,{...c,casterClass:'other'})}>Diğer · Büyü geçerli</button>
            </fieldset>}
            {special==='intercept'&&<fieldset className="bt-options"><legend>Küçük hazne · {chamber?.action?.usageRemaining||0} / 2</legend>
              {!chamber?.ammo.length&&<small>Tüfek veya mühimmat bulunamadı. Karakteri yöneten kişi çözebilir.</small>}
              {Number(chamber?.action?.usageRemaining)===0&&<small>Önce Reload kullan.</small>}
              {chamber?.ammo.map(item=><button key={item.id} aria-pressed={c.itemId===item.id} onClick={()=>update(i,{...c,itemId:item.id})}>{item.name} ×{item.quantity}</button>)}
            </fieldset>}
            {decision&&<fieldset className="bt-options"><legend>{decision[0]}</legend>
              {decision.slice(1).map((label,k)=><button key={label} aria-pressed={c.skip===!!k} onClick={()=>update(i,{...c,skip:!!k})}>{label}</button>)}
            </fieldset>}
            {(binding||special==='countermelody')&&<fieldset className="bt-options">
              <legend>{rollChoice?'Henüz uygulanmamış zar sonucunu seç':special==='intercept'?'Görüşündeki projectile büyüyü doğrula':special==='coilBlock'?'Durdurulacak büyü':capture==='throw'?'Yakalanacak büyü · Seviye 1–4':'Counterspell · Rakibin en yüksek mental MOD’u ile zar atılır'}</legend>
              {special==='countermelody'&&<button aria-pressed={!c.sourceMessage} onClick={()=>update(i,{...c,sourceMessage:undefined})}>Kayıt bağlamadan karşılaştır</button>}
              {sources.filter(s=>binding||c.targets.includes(s.row)).map(s=><button key={s.id} aria-pressed={c.sourceMessage?.id===s.id} onClick={()=>update(i,{...c,sourceMessage:{id:s.id,revision:s.revision}})}>{special==='intercept'?(s.groups?.some(g=>g.effects.some(o=>o.projectile))?'Projectile · ':'Elle doğrula · '):''}{s.name} · {s.title} · {s.text}</button>)}
              {sourceError||(!sources.length&&binding&&<small>{rollChoice?'Bu karakterin bekleyen zarı yok. Uygulanan sonucu önce geri al.':'Son mesajlarda uygulanmamış, hedefli bir büyü yok.'}</small>)}
            </fieldset>}
            {special==='dispel'&&<fieldset className="bt-options"><legend>Bir büyü kapat</legend>
              {victim.character?.statuses?.filter(dispellable).map(s=><button key={s.id} aria-pressed={!c.skip&&c.statusId===s.id} onClick={()=>update(i,{...c,skip:false,statusId:s.id})}>{s.name} · Lv {s.spellLevel}</button>)}
              {!victim.character&&!dm&&<small>Gizli hedefte büyüyü DM seçer.</small>}
              <button aria-pressed={!!c.skip} onClick={()=>update(i,{...c,skip:true})}>Atla</button>
            </fieldset>}
            {special==='spear'&&<fieldset className="bt-options"><legend>Velocis · Aynı hedef</legend>
              {g.effects[0].status?.tags?.includes('Velocis Open')?
                <button aria-pressed={c.spear==='remove'} onClick={()=>update(i,{...c,spear:'remove'})}>Çıkar · 2 AP · STR 18+</button>:
                <button aria-pressed={c.spear==='activate'} onClick={()=>update(i,{...c,spear:'activate'})}>Aktifleştir · 1 AP · CON ≤14 ek hasar {g.effects[0].amount} · ≤7 Stun</button>}
              {doses?.options.map(o=><button key={o.doseId} aria-pressed={c.spear==='inject'&&c.dose===o.doseId} onClick={()=>update(i,{...c,spear:'inject',dose:o.doseId})}>Enjekte · {o.label} ×{doses.spear?.magazine?.loaded[o.doseId!]} · 1 AP</button>)}
              <button aria-pressed={c.spear==='leave'} onClick={()=>update(i,{...c,spear:'leave'})}>Bırak · 0 AP</button>
            </fieldset>}
            {special==='sibbir'&&<fieldset className="bt-options"><legend>Zemine temas ediyor mu?</legend>
              <button aria-pressed={!!c.skip} onClick={()=>update(i,{...c,skip:true})}>Temas yok / Atla</button>
              {items.map(item=><button key={item.id} aria-pressed={!c.skip&&c.itemId===item.id} onClick={()=>update(i,{...c,skip:false,itemId:item.id})}>Evet · {item.name} · {item.magicLevel==null?'Seviye ≤5 onayla':'Lv '+item.magicLevel}</button>)}
              {!items.length&&<small>{dm?'Seviyesi uygun büyülü eşya bulunamadı.':'Gizli ekipman seçimini DM tamamlar.'}</small>}
            </fieldset>}
            {special==='pull'&&<fieldset className="bt-options"><legend>Kanca</legend><button aria-pressed={!c.skip} onClick={()=>update(i,{...c,skip:false})}>Çek ve hasar ver</button><button aria-pressed={!!c.skip} onClick={()=>update(i,{...c,skip:true})}>Kancayı bırak</button></fieldset>}
            {g.effects.some(op=>op.status?.capture==='store')&&<label>Depolanacak hasar · Gelen büyü ayrıca uygulanır
              <input type="number" min={0} max={1000000} value={c.stored??''}
                onChange={e=>update(i,{...c,stored:e.target.value===''?undefined:e.target.valueAsNumber})}/></label>}
            {g.effects.some(o=>o.mechanic==='age'||o.mechanic==='ageOutside')&&<p>{c.willing?'İstekli · ':''}Yaş {c.age??'girilmedi'} · {c.extreme?'WIS hariç MOD −3':'Normal'}</p>}
            {!!c.targets.length&&(alternativeTargetTag(g)?null:g.combo?<fieldset className="bt-options"><legend>{g.alternative?'Hangi etki uygulansın?':'Hangi hasar uygulansın?'}</legend>
              {[g.effects,g.combo].map((ops,k)=><button key={k} aria-pressed={c.combo===!!k} onClick={()=>update(i,{...c,combo:!!k})}>
                {k?g.alternative||'Kombo':'Normal'} · {ops.map(op=>describeOp(op,true)).join(' · ')}</button>)}</fieldset>
              :<p>{g.effects.map(op=>describeOp(op,true)).join(' · ')}</p>)}
          </section>;
        })}
        <p>{spectator?'İzleyici · Hedeflerini DM onaylar.':dm?'Hedeflerin güncel değerleri kullanılacak.':'DM ekranı açıkken işlem otomatik uygulanır.'}</p>
      </>}
      {!entry.applied&&!group&&choices.map((c,i)=>{
        const ops=c.combo?groups[i].combo!:groups[i].effects;
        const attack=ops.some(o=>o.attack!==undefined),obscura=ops.some(o=>o.status?.tags?.includes('Obscura'));
        if(!attack&&!obscura)return null;
        return rows.filter(r=>c.targets.includes(r.id)).map(row=><EquipmentDecision key={row.id}
          {...{store,battleId,uid,dm,row,attack,obscura}} value={c.decisions?.find(d=>d.row===row.id)||{row:row.id}}
          change={value=>update(i,{...c,decisions:[...c.decisions?.filter(d=>d.row!==row.id)||[],value]})}/>);
      })}
      {!entry.applied&&(special==='sigil'||special==='temptingRay')&&rows.filter(r=>choices[0].targets.includes(r.id)).map(row=>{
        const c=choices[0],others=c.decisions?.filter(d=>d.row!==row.id)||[];
        return <EffectDecision key={row.id} {...{store,battleId,uid,dm,row}} kind={special}
          value={c.decisions?.find(d=>d.row===row.id)||{row:row.id}}
          change={value=>update(0,{...c,decisions:[...others,value]})}/>;
      })}
      {!entry.applied&&choices.map((c,i)=>{
        if(group&&step!==i||!alternativeTargetTag(groups[i]))return null;
        return rows.filter(row=>c.targets.includes(row.id)).map(row=><TaggedAlternative key={row.id}
          {...{row,index:i,group:groups[i],choice:c.alternativeChoice,combo:c.combo,choose:chooseAlternative,store,battleId,uid,dm}}/>);
      })}
      {!entry.applied&&choices.map((c,i)=>{
        if(group&&step!==i||!(c.combo?groups[i].combo!:groups[i].effects).some(op=>op.mechanic==='command'))return null;
        return rows.filter(row=>c.targets.includes(row.id)).map(row=><CommandTarget key={row.id} {...{row,store,battleId,uid,dm}}
          override={c.commandFatal?.includes(row.id)??false}
          choose={enabled=>update(i,{...c,commandFatal:enabled?[...(c.commandFatal||[]).filter(id=>id!==row.id),row.id]:(c.commandFatal||[]).filter(id=>id!==row.id)})}/>);
      })}
      {!entry.applied&&choices.map((c,i)=>{
        if(group&&step!==i||!(c.combo?groups[i].combo!:groups[i].effects).some(op=>op.mechanic==='cleanse'))return null;
        return rows.filter(row=>c.targets.includes(row.id)).map(row=><CleanseTarget key={row.id} {...{row,index:i,store,battleId,uid,dm}} choice={c.cleanse?.find(s=>s.row===row.id)} choose={chooseCleanse}/>);
      })}
      {!entry.applied&&choices.map((c,i)=>{
        if(group&&step!==i)return null;
        const ops=c.combo?groups[i].combo!:groups[i].effects;
        const damage=ops.find(op=>op.mechanic==='scorch'&&op.kind==='damage');
        if(!damage)return null;
        return rows.filter(row=>c.targets.includes(row.id)).map(row=>
          <ScorchTarget key={row.id} {...{row,damage,index:i,store,battleId,uid,dm}}
            choice={c.scorch?.find(s=>s.row===row.id)} choose={chooseScorch}/>);
      })}
      {!entry.applied&&choices.map((c,i)=>{
        const ops=c.combo?groups[i].combo!:groups[i].effects;
        if(group&&step!==i||!ops?.length)return null;
        return rows.filter(r=>c.targets.includes(r.id)&&!c.shields?.some(s=>s.row===r.id&&s.decision==='spend')).map(row=><TargetEstimate key={row.id} {...{ops,row,store,battleId,uid,dm}}/>)
      })}
      {actor&&targetRules(actor).length>0&&choices.map((c,i)=>{
        const ops=c.combo?groups[i].combo!:groups[i].effects;
        if(group&&step!==i||!ops.some(op=>op.attack!==undefined))return null;
        return rows.filter(r=>c.targets.includes(r.id)&&!c.shields?.some(s=>s.row===r.id&&s.shieldId===known.get(r.id)&&s.decision==='spend'))
          .map(row=><AttackPreview key={row.id} {...{actor,ops,row,store,battleId,uid,dm}}/>);
      })}
      {!entry.applied&&watched.map(({row,i})=>{
        const shieldId=known.get(row.id),c=choices[i];
        const decision=c.shields?.find(s=>s.row===row.id&&s.shieldId===shieldId)?.decision;
        const proposed=entry.proposal?.choices[i]?.shields?.find(s=>s.row===row.id)?.decision;
        return <div key={row.id+i}>
          <ShieldWatch notify={notify} entry={entry} pause={spectator?undefined:pause} {...{store,battleId,uid,dm,row,report}}/>
          {shieldId===undefined?<small>{row.name} · Kalkan kontrol ediliyor…</small>:shieldId&&(step===i||!group)&&
            <fieldset className="bt-options bt-shield"><legend>⚠ {row.name} üzerinde Spell Shield var</legend>
              {proposed&&<small>Oyuncunun önerisi · {proposed==='spend'?'Spell Shield harca':'Yine de uygula'}</small>}
              <small>Yine de uygularsan kalkan kalır. Harcarsan büyünün bu hedefteki tüm etkileri iptal olur.</small>
              {(['keep','spend'] as const).map(value=><button key={value} type="button" aria-pressed={decision===value}
                onClick={()=>update(i,{...c,shields:[...(c.shields||[]).filter(s=>s.row!==row.id),{row:row.id,shieldId,decision:value}]})}>
                {value==='keep'?'Yine de uygula':'Spell Shield harca'}</button>)}
            </fieldset>}
        </div>;
      })}
      {error&&<p role="alert">{error}</p>}
    </div>
    <footer>
      {entry.proposal&&dm&&<button disabled={busy} onClick={()=>send('reject')}>Reddet</button>}
      <button onClick={()=>{find('');if(step&&!fixedTarget&&!entry.applied)go(step-1);else cancel();}}>{step&&!fixedTarget&&!entry.applied?'Geri':'Vazgeç'}</button>
      {entry.applied?<button className="battle-primary" disabled={busy} onClick={()=>send('undo')}><Undo2 size={16}/>Geri al</button>:
      group?<button className="battle-primary" disabled={step===groups.length-1&&!valid} onClick={()=>{find('');go(step+1);}}>
        {!choice.targets.length&&groups.length>1?'Atla':group.limit===1?'Devam':'Seçimim bitti'}<ChevronRight size={16}/></button>:
      <button className="battle-primary" disabled={!ready||!valid||!complete||busy} onClick={()=>send(spectator?'request':'apply')}>
        <ShieldCheck size={16}/>{spectator?"DM onayına gönder":"Uygula"}</button>}
    </footer>
  </>;
}

export function DefineEvent({entry,save}:{entry:BattleResult;save:(groups:EventGroup[])=>Promise<void>}) {
  const [groups,change]=useState<EventGroup[]>([{label:'Hedef',effects:[{kind:'status',status:{name:entry.title,description:entry.text}}]}]);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  return <div className="battle-dialog-body">
    <strong>{entry.name} · {entry.title}</strong><p>{entry.text}</p>
    <EventEditor manual action={{id:entry.id,name:entry.title,cost:'',usageRemaining:'',description:''}} groups={groups} change={change}/>
    {error&&<p role="alert">{error}</p>}
    <button className="battle-primary" disabled={!validGroups(groups)||busy} onClick={async()=>{
      setBusy(true);
      try {await save(groups);} catch(e){setError(String(e));setBusy(false);}
    }}>Kaydet ve hedef seç</button>
  </div>;
}
