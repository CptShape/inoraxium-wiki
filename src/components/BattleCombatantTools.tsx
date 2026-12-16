import { useEffect, useState } from 'react';
import { Eye, EyeOff, Shield } from 'lucide-react';
import { AP_LABELS, AP_TYPES, ARMOR_TYPES, rollInitiative, type ApType, type BattleCombatant,
  type BattleMeter, type CombatSnapshot, type InitiativeMode, type QuickCharacterInput } from '../lib/battleEncounter';
import type { EncounterStore } from '../lib/battleEncounterStore';
import { buildCharacterFormulaContext } from '../lib/characterContext';
import type { CharacterData } from '../types/character';

const AP_MODE = {default:{icon:Shield,label:'Default'},hidden:{icon:EyeOff,label:'Hidden'},revealed:{icon:Eye,label:'Revealed'}};

function Meter({name, meter}: {name:string; meter?: BattleMeter}) {
  return <meter aria-label={name} value={meter ? Math.max(0,Math.min(meter.current,meter.max)) : 1} max={meter?.max || 1}/>;
}

export function CombatantAp({row,id,store,uid,isDm,busy,cycle,edit}: {
  row:BattleCombatant; id:string; store:EncounterStore; uid:string|null; isDm:boolean; busy:boolean;
  cycle:()=>void; edit:(type:ApType,value:number)=>void;
}) {
  const mode = row.apVisibility || 'default';
  const {icon:Icon,label} = AP_MODE[mode];
  const temporary = row.instance !== null || !row.characterId;
  const canRequest = row.schemaVersion === 2 && (mode === 'revealed' || (mode === 'default' && (isDm || !temporary)));
  const accessKey = [id,row.id,uid,isDm,mode].join('/');
  const [result,setResult] = useState<{key:string; ap?:CombatSnapshot['ap']}>();
  useEffect(() => {
    if (!canRequest) return;
    let active = true;
    const unsubscribe = store.ap(id,row.id,ap => { if (active) setResult({key:accessKey,ap}); });
    return () => { active = false; unsubscribe(); };
  },[id,row.id,canRequest,accessKey,store]);
  const ap = canRequest && result?.key === accessKey ? result.ap : undefined;
  const editable = isDm && temporary;
  return <div className="battle-ap-control" data-visibility={mode} data-available={!!ap}>
    {isDm && <button type="button" className="battle-ap-cycle" disabled={busy || row.schemaVersion !== 2}
      aria-label={'AP visibility for ' + row.name + ': ' + label}
      title={label + ' · Click to cycle Default → Hidden → Revealed'} onClick={cycle}>
      <Icon size={12}/><span>{label}</span>
    </button>}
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

export function CombatantVitals({row}: {row:BattleCombatant}) {
  const vitals = row.vitals;
  const armorType = vitals?.armorType ?? 0;
  return <div className="battle-vitals">
    <div className="battle-armor-caption">
      <span className="battle-armor-type" data-encumbered={armorType === 4} aria-label={ARMOR_TYPES[armorType]}>
        {[1,2,3].map(mark => <i key={mark} aria-hidden="true" data-filled={armorType >= mark}/>)}
        <span>{ARMOR_TYPES[armorType]}</span>
      </span>
      <span>AC <b>{vitals?.ac ?? '—'}</b></span>
    </div>
    <div className="battle-ap-bar battle-vital-bar battle-armor"><span>{vitals?.armor.current ?? '—'}</span>
      <Meter name="Armor" meter={vitals?.armor}/><span>{vitals?.armor.max ?? '—'}</span><abbr title="Armor">AR</abbr></div>
    <div className="battle-ap-bar battle-vital-bar battle-hp"><span>{vitals?.hp.current ?? '—'}</span>
      <Meter name="HP" meter={vitals?.hp}/><span>{vitals?.hp.max ?? '—'}</span><abbr title="Hit points">HP</abbr></div>
  </div>;
}

export function QuickCharacterForm({busy,add}: {busy:boolean; add:(input:QuickCharacterInput)=>void}) {
  const fields = [
    {id:'ac',label:'Armor Class (AC)',value:10}, {id:'armor',label:'Armor',value:0}, {id:'hp',label:'HP',value:10},
    ...AP_TYPES.map(type => ({id:type,label:AP_LABELS[type] + ' max',value:0})),
    {id:'initiative',label:'Initiative bonus',value:0,min:-100000},
  ];
  return <form id="battle-quick-form" className="battle-quick-form" onSubmit={e => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const get = (key:string) => Number(form.get(key));
    add({name:String(form.get('name')),ac:get('ac'),armor:get('armor'),hp:get('hp'),armorType:get('armorType'),
      ap:{combat:get('combat'),movement:get('movement'),reaction:get('reaction')},initiative:get('initiative')});
  }}>
    <label className="battle-quick-name">Name<input name="name" required maxLength={100} disabled={busy} autoFocus/></label>
    <label>Armor Type<select name="armorType" defaultValue="0" disabled={busy}>
      {ARMOR_TYPES.map((type,index) => <option key={type} value={index}>{type}</option>)}
    </select></label>
    {fields.map(field => <label key={field.id}>{field.label}<input type="number" required name={field.id}
      defaultValue={field.value} min={field.min ?? 0} max={100000} step={1} disabled={busy}/></label>)}
  </form>;
}

export function AttributeRollForm({character,close}: {character:CharacterData; close:()=>void}) {
  const context = buildCharacterFormulaContext(character);
  const attributes = [
    ...(character.mainAttributes || []).map(a => ({...a,bonus:context[a.id+'_mod'] ?? 0})),
    ...[...(character.secondaryAttributes || []),...(character.skills || []),...(character.otherAttributes || []),
      ...(character.resistances || [])].map(a => ({...a,bonus:context[a.id] ?? 0})),
  ];
  const [attributeId,setAttributeId] = useState(attributes[0]?.id || '');
  const [mode,setMode] = useState<InitiativeMode>('normal');
  const [extra,setExtra] = useState('0');
  const [result,setResult] = useState<{label:string; text:string; total:number}>();
  const attribute = attributes.find(a => a.id === attributeId);
  const eligibleExtra = extra === '' || (/^[+-]?\d+$/.test(extra) && Math.abs(Number(extra)) <= 100000);
  const statusModifier = (character.statuses || []).reduce((sum,status) =>
    sum + (status.active !== false && Number.isFinite(status.rollModifier) ? status.rollModifier! : 0),0);
  const signed = (number:number) => number < 0 ? ' − '+Math.abs(number) : ' + '+number;
  return <form onSubmit={e => {
    e.preventDefault();
    if (!attribute || !eligibleExtra) return;
    const modifier = Number(extra);
    const rolled = rollInitiative({wis:attribute.bonus,initiativeBonus:modifier+statusModifier},mode);
    setResult({label:attribute.name,text:'d20 ['+rolled.dice.join(', ')+'] · kept '+rolled.kept +
      signed(attribute.bonus)+signed(modifier)+(statusModifier ? signed(statusModifier)+' (status)' : ''),total:rolled.total});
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
      {result && <output className="battle-roll-result" aria-live="polite"><strong>{result.total}</strong><span><b>{result.label}</b><br/>{result.text}</span></output>}
    </div>
    <footer><button type="button" onClick={close}>Close</button><button className="battle-primary" disabled={!attribute || !eligibleExtra}>Roll d20</button></footer>
  </form>;
}
