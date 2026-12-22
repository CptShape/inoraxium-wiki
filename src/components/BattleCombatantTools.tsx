import {bestStat,mentalMode,tagged} from '../lib/combatRules';
import { useEffect, useState } from 'react';
import { STATS, VITALS, type BattleVitals, type Vital } from '../lib/battleEncounter';
import { AP_LABELS, AP_TYPES, ARMOR_TYPES, rollInitiative, type ApType, type BattleCombatant,
  type BattleMeter, type CombatSnapshot, type InitiativeMode, type QuickCharacterInput } from '../lib/battleEncounter';
import type { EncounterStore } from '../lib/battleEncounterStore';
import { buildCharacterFormulaContext } from '../lib/characterContext';
import type { CharacterData } from '../types/character';


function Meter({name, meter}: {name:string; meter?: BattleMeter}) {
  return <meter aria-label={name} value={meter ? Math.max(0,Math.min(meter.current,meter.max)) : 1} max={meter?.max || 1}/>;
}

export function CombatantAp({row,id,store,uid,isDm,busy,edit}: {
  row:BattleCombatant; id:string; store:EncounterStore; uid:string|null; isDm:boolean; busy:boolean;
  edit:(type:ApType,value:number)=>void;
}) {
  const mode = row.apVisibility || 'default';

  const temporary = row.instance !== null || !row.characterId;
  const canRequest = row.schemaVersion === 3 && (isDm || mode === 'revealed' || (mode === 'default' && (isDm || !temporary)));
  const accessKey = [id,row.id,uid,isDm,mode].join('/');
  const [result,setResult] = useState<{key:string; ap?:CombatSnapshot['ap']}>();
  useEffect(() => {
    if (!canRequest) return;
    let active = true;
    const unsubscribe = store.ap(id,row.id,ap => { if (active) setResult({key:accessKey,ap}); },!isDm && mode==='default');
    return () => { active = false; unsubscribe(); };
  },[id,row.id,canRequest,accessKey,store,isDm,mode]);
  const ap = canRequest && result?.key === accessKey ? result.ap : undefined;
  const editable = isDm;
  return <div className="battle-ap-control" data-visibility={mode} data-available={!!ap}>

    <div className="battle-ap">{AP_TYPES.map(type => {
      const meter = ap?.[type];
      return <div className={'battle-ap-bar battle-ap-'+type} key={type} title={AP_LABELS[type]}>
        {editable && meter
          ? <input type="number" aria-label={row.name + ' ' + AP_LABELS[type]} min={0} max={100000} disabled={busy}
            key={meter.current} defaultValue={meter.current} onKeyDown={e => { if (e.key==='Enter') e.currentTarget.blur(); }}
            onBlur={e => {
              const value = e.currentTarget.valueAsNumber;
              if (!Number.isFinite(value) || value < 0 || value > 100000) { e.currentTarget.value=String(meter.current); return; }
              if (value !== meter.current) edit(type,value);
            }}/>
          : <span>{meter?.current ?? '?'}</span>}
        <Meter name={AP_LABELS[type]} meter={meter}/><span>{meter?.max ?? '?'}</span>
        <abbr title={AP_LABELS[type]} aria-hidden="true">{type[0].toUpperCase()}</abbr>
      </div>;
    })}</div>
  </div>;
}

export function CombatantVitals({row,store,id,isDm,uid,open}: {
  row:BattleCombatant; store:EncounterStore; id:string; isDm:boolean; uid:string|null;
  open:(key:Exclude<Vital,'armorType'>)=>void;
}) {
  const key = JSON.stringify([id,row.id,uid,isDm,row.visibility,row.characterId]);
  const [data,setData] = useState<{key:string; values:Partial<BattleVitals>}>();
  const {hp,armor,ac,armorType:armorPolicy} = row.visibility || {};
  const linked = row.instance===null && !!row.characterId;
  useEffect(()=>{
    if (!hp) return;
    const policy = {hp,armor,ac,armorType:armorPolicy};
    let active=true;
    const off = VITALS.filter(field=>isDm || policy[field]==='revealed' || (policy[field]==='default' && linked))
      .map(field=>store.vital(id,row.id,field,value=>{
        if (active) setData(prev=>({key,values:{...(prev?.key===key ? prev.values : {}),[field]:value}}));
      },!isDm && policy[field]==='default'));
    return ()=>{active=false;off.forEach(fn=>fn());};
  },[store,id,key,row.id,isDm,linked,hp,armor,ac,armorPolicy]);
  const vitals = data?.key===key ? data.values : undefined;
  const armorType = vitals?.armorType;
  const Control = isDm ? 'button' : 'div';
  return <div className="battle-vitals">
    <div className="battle-armor-caption">
      <span className="battle-armor-type" data-encumbered={armorType === 4}>
        {armorType===undefined ? 'Armor type ?' : <>
          {[1,2,3].map(mark => <i key={mark} aria-hidden="true" data-filled={armorType >= mark}/>)}
          <span>{ARMOR_TYPES[armorType]}</span></>}
      </span>
      <Control aria-label={'AC for '+row.name} onClick={()=>isDm && open('ac')}>AC <b>{vitals?.ac ?? '?'}</b></Control>
    </div>
    {(['armor','hp'] as const).map(field=>{
      const label = field==='armor'?'Armor':'HP';
      const meter = vitals?.[field];
      return <Control key={field} className={'battle-ap-bar battle-vital-bar battle-'+field}
        aria-label={label+' for '+row.name} onClick={()=>isDm && open(field)}>
        <span>{meter?.current ?? '?'}</span><Meter name={label} meter={meter}/>
        <span>{meter?.max ?? '?'}</span><abbr title={label}>{field==='armor'?'AR':'HP'}</abbr>
      </Control>;
    })}
  </div>;
}

export function QuickCharacterForm({busy,add}: {busy:boolean; add:(input:QuickCharacterInput)=>void}) {
  const fields = [
    {id:'ac',label:'Armor Class (AC)',value:10}, {id:'armor',label:'Armor',value:0}, {id:'hp',label:'HP',value:10},
    ...AP_TYPES.map(type => ({id:type,label:AP_LABELS[type] + ' max',value:0})),
    {id:'initiative',label:'Initiative bonus',value:0,min:-100000},
    ...STATS.map(id=>({id,label:id.toUpperCase(),value:10,min:0})),
  ];
  return <form id="battle-quick-form" className="battle-quick-form" onSubmit={e => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const get = (key:string) => Number(form.get(key));
    add({name:String(form.get('name')),ac:get('ac'),armor:get('armor'),hp:get('hp'),armorType:get('armorType'),
      ap:{combat:get('combat'),movement:get('movement'),reaction:get('reaction')},initiative:get('initiative'),
      stats:Object.fromEntries(STATS.map(id=>[id,get(id)]))});
  }}>
    <label className="battle-quick-name">Name<input name="name" required maxLength={100} disabled={busy} autoFocus/></label>
    <label>Armor Type<select name="armorType" defaultValue="0" disabled={busy}>
      {ARMOR_TYPES.map((type,index) => <option key={type} value={index}>{type}</option>)}
    </select></label>
    {fields.map(field => <label key={field.id}>{field.label}<input type="number" required name={field.id}
      defaultValue={field.value} min={field.min ?? 0} max={100000} step={1} disabled={busy}/></label>)}
  </form>;
}

export function AttributeRollForm({character,close,log,consume}: {consume?:(ids:string[])=>Promise<void>;log:(text:import('../lib/battleEvents').BattleMessage)=>void; character:CharacterData; close:()=>void}) {
  const context = buildCharacterFormulaContext(character);
  const attributes = [
    ...(character.mainAttributes || []).map(a => ({...a,bonus:context[a.id+'_mod'] ?? 0})),
    ...[...(character.secondaryAttributes || []),...(character.skills || []),...(character.otherAttributes || []),
      ...(character.resistances || [])].map(a => ({...a,bonus:context[a.id] ?? 0})),
  ];
  const [pending,setPending]=useState(false);
  const [problem,setProblem]=useState('');
  const [attributeId,setAttributeId] = useState(attributes[0]?.id || '');
  const [mode,setMode] = useState<InitiativeMode>('normal');
  const [extra,setExtra] = useState('0');
  const [result,setResult] = useState<{label:string; text:string; total:number}>();
  const attribute = attributes.find(a => a.id === attributeId);
  const eligibleExtra = extra === '' || (/^[+-]?\d+$/.test(extra) && Math.abs(Number(extra)) <= 100000);
  const statusModifier = (character.statuses || []).reduce((sum,status) =>
    sum + (status.active !== false && Number.isFinite(status.rollModifier) ? status.rollModifier! : 0),0);
  const signed = (number:number) => number < 0 ? ' − '+Math.abs(number) : ' + '+number;
  return <form onSubmit={async e => {
    e.preventDefault();
    if (!attribute || !eligibleExtra||pending) return;
    const modifier = Number(extra);
    let rule=mentalMode(character.statuses,/perception/i.test(attribute.name)?'perception':attribute.id,character.bars,mode);
    const spent=(character.statuses||[]).filter(s=>s.active!==false&&(s.armedMode||s.armedBonus)).map(s=>s.id);
    let bonus=attribute.bonus;
    const exchange=character.statuses?.find(s=>tagged(s,'Stat Exchange'));
    const best=bestStat(context),alt=context[best+'_mod']||0;
    const offset=modifier+statusModifier+rule.bonus;
    const alternative=mentalMode(character.statuses,best,character.bars,mode);
    const range=(x:number,{sides}=rule)=>(1+x+offset+(sides<0?-4:sides>0?1:0))+'–'+(20+x+offset+(sides>0?4:sides<0?-1:0));
    if(consume&&exchange&&window.confirm('Stat Exchange · '+attribute.name+' '+range(bonus)+' → '+best.toUpperCase()+' '+range(alt,alternative)+'\nKullanılsın mı?')){
      rule=alternative;bonus=alt;spent.push(exchange.id);
    }
    if(spent.length){
      if(!consume)return;
      setPending(true);
      try{await consume(spent)}catch(e){setProblem(String(e));return}finally{setPending(false)}
    }
    const extraDie=Math.sign(rule.sides)*(1+Math.floor(Math.random()*4));
    const rolled = rollInitiative({wis:bonus,initiativeBonus:offset+extraDie},rule.mode);
    log({title:attribute.name,text:String(Math.floor(rolled.total)),replay:{rolls:[{name:attribute.name,value:rolled.total,
      expression:(rule.mode==='adv'?'2d20kh1':rule.mode==='disadv'?'2d20kl1':'1d20')+(rule.sides>0?'+1d4':rule.sides<0?'-1d4':''),
      extra:bonus+offset}]}});
    setResult({label:attribute.name,text:'d20 ['+rolled.dice.join(', ')+'] · kept '+rolled.kept +
      signed(bonus)+signed(modifier)+signed(rule.bonus+extraDie)+(statusModifier ? signed(statusModifier)+' (status)' : ''),total:rolled.total});
  }}>
    <div className="battle-dialog-body battle-roll-form">
      {!attributes.length && <p>This character has no attributes to roll.</p>}
      <label>Attribute<select value={attributeId} onChange={e=>setAttributeId(e.target.value)} disabled={!attributes.length}>
        {attributes.map(a => <option key={a.id} value={a.id}>{a.name} ({a.bonus >= 0 ? '+' : ''}{a.bonus})</option>)}
      </select></label>
      <label>Roll mode<select value={mode} onChange={e=>setMode(e.target.value as InitiativeMode)}>
        <option value="normal">Normal</option><option value="adv">Advantage</option><option value="disadv">Disadvantage</option>
      </select></label>
      <label>Extra modifier<input type="number" step={1} min={-100000} max={100000} value={extra} onChange={e=>setExtra(e.target.value)}/></label>
      {problem&&<p role="alert">{problem}</p>}
{result && <output className="battle-roll-result" aria-live="polite"><strong>{result.total}</strong><span><b>{result.label}</b><br/>{result.text}</span></output>}
    </div>
    <footer><button type="button" onClick={close}>Close</button><button className="battle-primary" disabled={pending||!attribute || !eligibleExtra}>Roll d20</button></footer>
  </form>;
}
