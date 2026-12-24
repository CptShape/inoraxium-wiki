import {StatusSelect} from './StatusLibrary';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, FileUp, Plus, Trash2, X, Download } from 'lucide-react';
import {
  bindPlan, durations, kinds, operators, readBlueprint, resolve, rules, validatePlan,
  type Automation, type Blueprint, type Rule, type Target,
} from '../lib/actionBlueprint';
import guide from '../../docs/blueprints/action-blueprints.md?url';
import { tagsOf, traits } from '../lib/combatRules';

const groupLabels = { conditions: 'Requirements', costs: 'Spend', gains: 'Restore', modifiers: 'Attribute modifiers' };
type Group = keyof typeof groupLabels;
const numeric = (input: HTMLInputElement) => input.valueAsNumber;
const fieldValue = (value: number) => Number.isFinite(value) ? value : '';
const newRule = (group: Group): Rule => ({
  name: '', kind: group === 'modifiers' ? 'attribute' : 'bar', amount: 1,
  ...(group === 'conditions' ? { operator: '>=' as const } : {}),
});

export function RuleList({ group, list, choices, change, advanced }: {
  advanced?: boolean;
  group: Group; list: Rule[]; choices: Target[]; change: (next: Rule[]) => void;
}) {
  const label = groupLabels[group];
  return <section className="rule-list">
    <div className="studio-line"><strong>{label}</strong>
      <button onClick={() => change([...list, newRule(group)])} aria-label={'Add ' + label}><Plus size={15}/> Add</button>
    </div>
    {list.map((r, i) => {
      const current = resolve(r, choices);
      const options = choices.filter(t => t.kind === r.kind);
      const update = (patch: Partial<Rule>) => change(list.map((old, index) => i === index ? { ...old, ...patch } : old));
      const prefix = label + ' ' + (i + 1);
      return <div key={i} className="rule-block">
        <div className="rule-row">
          {group !== 'modifiers' && <select aria-label={prefix + ' type'} value={r.kind}
            onChange={e => update({ kind: e.target.value as Rule['kind'], name: '', targetId: '', scale:undefined, overflow:undefined })}>
            {kinds.map(k => <option key={k}>{k}</option>)}
          </select>}
          <select className="rule-target" aria-label={prefix + ' target'} aria-invalid={!current}
            value={current?.id || ''} onChange={e => {
              const next = options.find(t => t.id === e.target.value);
              if (next) update({ targetId: next.id, name: advanced ? next.name : r.name || next.name });
            }}>
            <option value="" disabled>Choose {r.kind}…</option>
            {options.map((t, index) => <option key={index} value={t.id}>{t.name} · {t.value} [{t.id}]</option>)}
          </select>
          {group === 'conditions' && <select aria-label={prefix + ' comparison'} value={r.operator}
            onChange={e => update({ operator: e.target.value as Rule['operator'] })}>
            {operators.map(op => <option key={op}>{op}</option>)}
          </select>}
          <input aria-label={prefix + ' amount'} type="number" value={fieldValue(r.amount)} onChange={e => update({ amount: numeric(e.target) })}/>
          <button aria-label={'Remove ' + prefix} onClick={() => change(list.filter((_, index) => index !== i))}><Trash2 size={15}/></button>
        </div>
        {advanced && r.kind === 'bar' && (group === 'costs' || group === 'gains') &&
          <div className="rule-row mt-2">
            <select aria-label={prefix+' hesaplama'} value={r.scale ?? ''} onChange={e => update({scale:e.target.value as Rule['scale'] || undefined})}>
              <option value="">Sabit miktar</option><option value="percentMax">Üst sınırın yüzdesi</option>
              <option value="upToPercentMax">Mevcutla sınırlı yüzde</option><option value="all">Tamamı</option>
              <option value="halfCombat">Combat AP’nin yarısı</option>
            </select>
            {group === 'gains' && <select aria-label={prefix+' taşma'} value={r.overflow ?? ''} onChange={e => update({overflow:e.target.value as Rule['overflow'] || undefined})}>
              <option value="">Taşarsa engelle</option><option value="clamp">Üst sınırda dur</option><option value="allow">Taşabilir</option>
            </select>}
          </div>}
        {!current ? <p className="studio-error">Choose a unique {r.kind} for “{r.name || 'unassigned'}”. {!options.length && 'Create one on this sheet first.'}</p>
          : <small>{r.name} <ArrowRight size={12}/> {current.name} · current {current.value}</small>}
      </div>;
    })}
  </section>;
}

export function PlanFields({ plan, choices, change, advanced }: { plan: Automation; choices: Target[]; change: (plan: Automation) => void; advanced?:boolean }) {
  const statuses = plan.statuses;
  return <>
    {(['conditions','costs','gains'] as const).map(group => <RuleList key={group} group={group} choices={choices} list={plan[group]} advanced={advanced}
      change={list => change({ ...plan, [group]: list })}/>)}
    <label className="studio-line">AP per extra target
      <select aria-label="Extra target AP type" value={plan.extraTargetAPType ?? 'combat'}
        onChange={event => change({ ...plan, extraTargetAPType: event.target.value === 'reaction' ? 'reaction' : 'combat' })}>
        <option value="combat">Combat AP</option><option value="reaction">Reaction AP</option>
      </select>
      <input type="number" min="1" step="1" placeholder="Single target" value={plan.extraTargetAP ?? ''}
        onChange={event => change({ ...plan, extraTargetAP: event.target.value ? event.target.valueAsNumber : undefined,
          extraTargetAPType: event.target.value ? plan.extraTargetAPType : undefined })}/>
    </label>
    <section className="rule-list">
      <div className="studio-line"><strong>Apply to self</strong>
        <button onClick={() => change({ ...plan, statuses: [...statuses, { name: '', description: '', duration: 1, unit: 'round', modifiers: [] }] })}><Plus size={15}/> Status</button>
      </div>
      {statuses.map((s,i) => {
        const tags = tagsOf({name:s.name, tags:s.tags});
        const update = (patch: Partial<typeof s>) => change({ ...plan, statuses: statuses.map((old,j) => j === i ? { ...old, ...patch } : old) });
        return <div className="studio-status" key={i}>
          <StatusSelect id={s.ruleId} choose={r=>update({ruleId:r.id,name:r.name,tags:r.tags,duration:r.policy.rounds??r.defaults?.rounds??(r.id==='bleed'?2:1),unit:'round',turnDamage:r.policy.damage??r.defaults?.damage,modifiers:Object.entries(r.defaults?.modifiers||{}).map(([targetId,amount])=>({kind:'attribute' as const,targetId,name:targetId,amount}))})}/>
          <label>Tur başı hasar<input type="number" min={0} value={s.turnDamage??''} onChange={e=>update({turnDamage:e.target.value?Number(e.target.value):undefined})}/></label>
          <div className="rule-row">
            <input className="rule-target" aria-label="Status name" readOnly={!!s.ruleId} placeholder="Status name" value={s.name} onChange={e => update({ name: e.target.value })}/>
            <input type="number" aria-label="Duration" value={fieldValue(s.duration)} onChange={e => update({ duration: numeric(e.target) })}/>
            <select aria-label="Duration unit" value={s.unit} onChange={e => update({ unit: e.target.value as typeof s.unit })}>
              {durations.map(unit => <option key={unit}>{unit}</option>)}
            </select>
            <button aria-label="Remove status" onClick={() => change({ ...plan, statuses: statuses.filter((_,j) => i !== j) })}><Trash2 size={15}/></button>
          </div>
          <input aria-label="Status description" placeholder="Description" value={s.description} onChange={e => update({ description: e.target.value })}/>
          {advanced && <details><summary>Statü etiketleri · {tags.join(', ') || 'Seç'}</summary>
            {traits.map(tag => <button key={tag} className="m-1" aria-pressed={tags.includes(tag)} onClick={() => {
              update({tags:tags.includes(tag) ? tags.filter(t => t !== tag) : [...tags,tag]});
            }}>{tag}</button>)}
          </details>}
          <RuleList group="modifiers" list={s.modifiers} choices={choices} change={modifiers => update({ modifiers })}/>
        </div>;
      })}
    </section>
  </>;
}

export function ActionStudio({ choices, onImport, close, initial, expected }: {
  initial?:string;expected?:'spell'|'item';
  choices: Target[]; onImport: (blueprint: Blueprint) => void; close: () => void;
}) {
  const [json, setJson] = useState('');
  const [error, setError] = useState('');
  const [draft, setDraft] = useState<Blueprint>();
  const file = useRef<HTMLInputElement>(null);
  const parse = (text: string) => {
    try {
      const blueprint = readBlueprint(text);
      if(initial&&blueprint.type!==(expected??'item'))throw Error('Choose a '+(expected??'item')+' blueprint.');
      if (blueprint.type === 'item') for (const a of blueprint.actions) {
        for (const r of rules(a.automation!)) {
          if (r.kind === 'item' && r.name === '$self') {
            r.targetId = blueprint.id;
            r.name = blueprint.name;
          }
        }
      }
      setDraft(blueprint);
      setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Invalid JSON.'); }
  };
  useEffect(()=>{if(initial){setJson(initial);parse(initial)}},[initial]);
  const plans = draft?.actions.map(a => a.automation!) ?? [];
  const available: Target[] = draft?.type === 'item'
    ? [...choices, { id: draft.id, kind: 'item', name: draft.name, base: draft.quantity, value: draft.quantity }]
    : choices;
  const issue = draft?.actions.map(a => validatePlan(a.automation!, available,
    !!(a.maxUsage || a.usageRemaining), !!a.battleEvent?.length)).find(Boolean);
  const missing = new Map<string, Rule>();
  if (draft) for (const p of plans) for (const rule of rules(p)) {
    if (rule.name && !resolve(rule, available)) missing.set(rule.kind + ':' + rule.name, rule);
  }
  const assign = (rule: Rule, id: string) => {
    if (!draft) return;
    const next = structuredClone(draft);
    for (const a of next.actions) for (const other of rules(a.automation!)) {
      if (other.kind === rule.kind && other.name === rule.name && !resolve(other, available)) other.targetId = id;
    }
    setDraft(next);
  };
  const commit = () => {
    if (issue) return;
    if (draft) onImport({ ...draft, actions: draft.actions.map(a => ({ ...a, automation: bindPlan(a.automation!, available) })) });
  };
  return <dialog className="studio-dialog" aria-label="Action studio" ref={el => { if (el && !el.open) el.showModal(); }} onCancel={close}>
    <header className="studio-line"><h2>{draft ? draft.name : 'Import action blueprint'}</h2>
      <button aria-label="Close studio" onClick={close}><X size={18}/></button>
    </header>
    <div className="studio-scroll">
      {!draft && <>
        <div className="studio-line">
          <button onClick={() => file.current?.click()}><FileUp size={16}/> Open JSON file</button>
          <a href={guide} download="action-blueprints.md"><Download size={16}/> Codex instructions</a>
        </div>
        <input hidden ref={file} type="file" accept=".json,application/json" onChange={async e => {
          const selected = e.target.files?.[0];
          e.target.value = '';
          if (!selected) return;
          if (selected.size > 600000) return setError('File too large.');
          try { const text = await selected.text(); setJson(text); parse(text); } catch { setError('Cannot read this file.'); }
        }}/>
        <textarea placeholder="Paste spell or item JSON here…" aria-label="Blueprint JSON" value={json} onChange={e => { setJson(e.target.value); setError(''); }}/>
        {error && <p className="studio-error" role="alert">{error}</p>}
      </>}
      {draft && <>
        <p>{draft.type === 'spell' ? [draft.school, draft.level && 'Level ' + draft.level, 'Spell'].filter(Boolean).join(' · ') : 'Item × ' + draft.quantity} · {draft.description}</p>
        {!!missing.size && <section className="missing-bindings">
          <strong>Resolve missing or ambiguous resources</strong>
          <p>Each choice applies to every unresolved reference with this name and type.</p>
          {[...missing].map(([key, r]) => <label key={key}>{r.name} · {r.kind}
            <select aria-label={'Bind ' + r.name} value="" onChange={e => assign(r, e.target.value)}>
              <option disabled value="">Choose {r.kind}…</option>
              {available.filter(t => t.kind === r.kind).map((t,index) =>
                <option key={index} value={t.id}>{t.name} · {t.value} [{t.id}]</option>)}
            </select>
          </label>)}
        </section>}
        {draft.actions.map((a,i) => <article key={a.id}>
          <h3>{a.name} {a.maxUsage && ' · ' + a.maxUsage + ' uses / ' + a.replenishTrigger}</h3>
          {a.description && <p>{a.description}</p>}
          <PlanFields plan={a.automation!} choices={available} change={automation => {
            const actions = draft.actions.map((old, j) => j === i ? { ...old, automation } : old);
            setDraft({ ...draft, actions });
          }}/>
        </article>)}
      </>}
    </div>
    <footer className="studio-line">
      {issue && <div className="studio-error" role="alert">{issue}</div>}
      {draft && <button onClick={() => setDraft(undefined)}>Back to JSON</button>}
      {draft ? <button className="hero-btn" disabled={!!issue} onClick={commit}><Check size={16}/>{'Import ' + draft.type}</button>
        : <button className="hero-btn" disabled={!json.trim()} onClick={() => parse(json)}>Review bindings <ArrowRight size={16}/></button>}
    </footer>
  </dialog>;
}
