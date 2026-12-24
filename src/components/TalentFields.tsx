import { AutoDamageFields } from './DamageFields';
import {systemFor} from '../lib/characterSystems';
import type { CharacterFeature as Talent, CharacterData, StatusEffect } from '../types/character';
import { categories, category, events, parts, lowestStats, talentKind, type TalentTrigger } from '../lib/talents';
import { evalCharacterFormula, buildLocalVariableContext } from '../lib/characterContext';
type Row = { name: string; id: string };
export const hue = (t: Talent) =>
  t.color || categories[category(t) as keyof typeof categories] || categories.Uncategorised;
export const tabs = [
  'General',
  'Properties',
  'Bonuses',
  'Actions',
  'Triggers',
  'Conditions',
  'Resources',
  'Advanced',
];
export function TalentFields({
  t,
  patch,
  data = {},
  targets = [],
  tab,
  values = {},
}: {
  t: Talent;
  patch: (v: Partial<Talent>) => void;
  data?: Partial<CharacterData>;
  targets?: Row[];
  tab: string;
  values?: Record<string, number>;
}) {
  const items = data.inventory || [],
    bars = data.bars || [],
    r = t.condition || {},
    triggers = t.triggers || [];
  const condition = (p: Partial<typeof r>) => patch({ condition: { ...r, ...p } });
  const pick = (label: string, v: string | undefined, list: Row[], change: (v: string) => void) => (
    <label>
      {label}
      {list.length ? (
        <select value={v || ''} onChange={(e) => change(e.target.value)}>
          <option value="">—</option>
          {v && !list.some((x) => x.id === v) && <option value={v}>{v} ?</option>}
          {list.map((x) => (
            <option value={x.id} key={x.id}>
              {x.name} · {x.id}
            </option>
          ))}
        </select>
      ) : (
        <input value={v || ''} placeholder="ID" onChange={(e) => change(e.target.value)} />
      )}
    </label>
  );
  const num = (label: string, v: number | undefined, change: (n: number | undefined) => void, min = 0) => (
    <label>
      {label}
      <input
        type="number"
        min={min}
        value={v ?? ''}
        onChange={(e) => change(e.target.value ? Math.max(min, Math.trunc(+e.target.value)) : undefined)}
      />
    </label>
  );
  const tie = lowestStats(data, t.lowest);
  const root = category(t);
  return (
    <>
      {tab === 'General' && (
        <>
          <div className="tf-grid">
            <label>
              Name
              <input value={t.name} maxLength={100} onChange={(e) => patch({ name: e.target.value })} />
            </label>
            <label>
              Category
              <select
                value={root}
                onChange={(e) => patch({ group: [e.target.value, ...parts(t.group).slice(1)].join(' / ') })}
              >
                {[...new Set([...Object.keys(categories), root])].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
            <label>
              Subgroup
              <input
                key={root + t.id}
                defaultValue={parts(t.group).slice(1).join(' / ')}
                onChange={(e) => patch({ group: root + ' / ' + e.target.value })}
                placeholder="Artificier / Arcana"
              />
            </label>
            <label>
              Type
              <select
                value={t.kind || ''}
                onChange={(e) => patch({ kind: (e.target.value as Talent['kind']) || undefined })}
              >
                <option value="">Auto · {talentKind(t)}</option>
                {['Passive', 'Active', 'Triggered', 'Reaction', 'Hybrid'].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
            <label>
              Icon
              <input value={t.icon || ''} maxLength={5} onChange={(e) => patch({ icon: e.target.value })} />
            </label>
            <label>
              Color
              <input type="color" value={hue(t)} onChange={(e) => patch({ color: e.target.value })} />
            </label>
          </div>
          <button onClick={() => patch({ color: undefined })}>
            Reset to category · {hue({ ...t, color: undefined })}
          </button>
          <label>
            Description
            <textarea rows={4} value={t.description} onChange={(e) => patch({ description: e.target.value })} />
          </label>
          <label>
            DM reminder · Battle Chat
            <input value={t.dmPrompt || ''} maxLength={120} onChange={(e) => patch({dmPrompt:e.target.value})} />
          </label>
        </>
      )}
      {tab === 'Properties' && (
        <>
          <div className="tf-grid">
            <label>
              Source
              <input value={t.sourceLabel || ''} onChange={(e) => patch({ sourceLabel: e.target.value })} />
            </label>
            {num('Rank', t.rank, (n) => patch({ rank: n }))}
          </div>
          <label>
            Granted traits · virgülle ayır
            <input
              key={t.id}
              defaultValue={t.grantedTraits?.join(', ')}
              onChange={(e) =>
                patch({
                  grantedTraits: e.target.value
                    .split(',')
                    .map((x) => x.trim())
                    .filter(Boolean),
                })
              }
            />
          </label>
          <label>
            Special rule
            <select
              value={t.rule || ''}
              onChange={(e) =>
                patch({
                  rule: e.target.value || undefined,
                  ...(t.rule === 'lowestThree'
                    ? { effects: t.effects.filter((x) => !x.id?.startsWith('lowest:')) }
                    : {}),
                })
              }
            >
              <option value="">—</option>
              {[
                ...new Set([
                  'lowestThree',
                  'precision',
                  'counterweight',
                  'toolDiscipline',
                  'immortal',
                  'sessionIncome',
                  'salvage',
                  ...(t.rule ? [t.rule] : []),
                ]),
              ].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          {t.rule === 'toolDiscipline' &&
            num('Basic & Repair · %', t.discount ?? 10, (n) => patch({ discount: Math.min(100, n ?? 0) }))}
          {t.rule === 'lowestThree' && (
            <>
              <p>En düşük üç özellik · {tie.chosen.join(', ').toUpperCase()} MOD +1</p>
              {!!tie.tied.length && (
                <div className="iv-tabs">
                  Eşitlik önceliği · {tie.slots} seçim{' '}
                  {tie.tied.map((k) => (
                    <button
                      key={k}
                      aria-pressed={tie.chosen.includes(k)}
                      onClick={() => patch({ lowest: [k, ...(t.lowest || []).filter((x) => x !== k)] })}
                    >
                      {k.toUpperCase()}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </>
      )}
      {tab === 'Bonuses' && (
        <>
          <button
            onClick={() =>
              patch({
                effects: [
                  ...t.effects,
                  {
                    id: crypto.randomUUID(),
                    effectType: 'attribute',
                    active: true,
                    targetId: targets[0]?.id || 'str',
                    value: '1',
                  },
                ],
              })
            }
          >
            + Add bonus
          </button>
          {t.effects.map((x, i) => {
            const update = (v: Partial<StatusEffect>) =>
              patch({ effects: t.effects.map((y) => (x === y ? { ...y, ...v } : y)) });
            return x.id?.startsWith('lowest:') ? (
              <p key={x.id}>{x.targetId} +1 · Properties</p>
            ) : (
              <div className="iv-box" key={x.id || i}>
                <div className="tf-grid">
                  {pick('Target', x.targetId, targets, (targetId) =>
                    update({ targetId, targetLabel: targets.find((y) => y.id === targetId)?.name || targetId }),
                  )}
                  <label>
                    Operation
                    <select
                      value={x.operation || 'add'}
                      onChange={(e) => update({ operation: e.target.value as StatusEffect['operation'] })}
                    >
                      {['add', 'subtract', 'multiply', 'set', 'minimum', 'maximum'].map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Formula
                    <input value={x.value} onChange={(e) => update({ value: e.target.value })} />
                  </label>
                </div>
                <div className="iv-row">
                  {data.id && (
                    <small>
                      Formül{' '}
                      {evalCharacterFormula(x.value, values, buildLocalVariableContext(t.localVariables, values))}{' '}
                      · Güncel toplam {values[x.targetId] ?? '—'}
                    </small>
                  )}
                  <button onClick={() => update({ active: x.active === false })}>
                    {x.active === false ? 'Off' : 'On'}
                  </button>
                  <button onClick={() => patch({ effects: t.effects.filter((y) => y !== x) })}>Remove</button>
                </div>
              </div>
            );
          })}
        </>
      )}
      {tab === 'Conditions' && (
        <div className="tf-grid">
          {num('Minimum level', r.level, (n) => condition({ level: n }))}
          <label>
            Tag / Status
            <input value={r.tag || ''} onChange={(e) => condition({ tag: e.target.value })} />
          </label>
          {pick('Equipped', r.item, items, (item) => condition({ item }))}
          {pick('Resource', r.bar, bars, (bar) => condition({ bar }))}
          {r.bar && num('At most', r.atMost, (n) => condition({ atMost: n }))}
        </div>
      )}
      {tab === 'Triggers' && (
        <>
          <button
            onClick={() =>
              patch({
                triggers: [
                  ...triggers,
                  {
                    id: crypto.randomUUID(),
                    event: 'turn-start',
                    kind: 'bar',
                    target: bars[0]?.id || '',
                    amount: 1,
                  },
                ],
              })
            }
          >
            + Add trigger
          </button>
          {triggers.map((x) => {
            const update = (v: Partial<TalentTrigger>) =>
              patch({ triggers: triggers.map((y) => (y === x ? { ...x, ...v } : y)) });
            const kinds = [
              'bar',
              'item',
              'gold',
              'status',
              ...(['critical', 'hit'].includes(x.event) ? ['damage'] : []),
              ...(x.event === 'failed-save' ? ['reroll'] : []),
            ];
            return (
              <div className="iv-box" key={x.id}>
                <div className="tf-grid">
                  <label>
                    Event
                    <select
                      value={x.event}
                      onChange={(e) =>
                        update({
                          event: e.target.value as TalentTrigger['event'],
                          ...(['damage', 'reroll'].includes(x.kind) ? { kind: 'gold', target: '' } : {}),
                        })
                      }
                    >
                      {Object.entries(events).map(([k, v]) => (
                        <option value={k} key={k}>
                          {v}
                        </option>
                      ))}
                    </select>
                  </label>
                  {x.event === 'threshold' && (
                    <>
                      {pick('Watch', x.watch, bars, (watch) => update({ watch }))}
                      {num('Drops to', x.threshold, (n) => update({ threshold: n }))}
                    </>
                  )}
                  <label>
                    Effect
                    <select
                      value={x.kind}
                      onChange={(e) => update({ kind: e.target.value as TalentTrigger['kind'], target: '',...(e.target.value==='damage'?{amount:1,damage:{stat:'str'}}:{}) })}
                    >
                      {kinds.map((k) => (
                        <option key={k}>{k}</option>
                      ))}
                    </select>
                  </label>
                  {x.kind === 'status' ? (
                    <label>
                      Status name
                      <input
                        value={x.target}
                        placeholder="Self"
                        onChange={(e) => update({ target: e.target.value })}
                      />
                      {['hit', 'critical'].includes(x.event) && <small>Hedef için başına &gt; ekle</small>}
                    </label>
                  ) : (
                    ['bar', 'item'].includes(x.kind) &&
                    pick('Target', x.target, x.kind === 'item' ? items : bars, (target) => update({ target }))
                  )}
                  {x.kind==='damage'?<AutoDamageFields spec={x.damage??{stat:'str'}} ap={1} ctx={{rules:systemFor(data)?.rules,values}} change={damage=>update({damage,amount:1})}/>:x.kind !== 'reroll' &&
                    num(
                      x.kind === 'status' ? 'Turns' : 'Amount',
                      x.amount,
                      (n) => update({ amount: n ?? 0 }),
                      ['damage', 'status'].includes(x.kind) ? 1 : -100000,
                    )}
                  <label>
                    Required tag
                    <input value={x.tag || ''} onChange={(e) => update({ tag: e.target.value })} />
                  </label>
                  {num('Cooldown · turns', x.cooldown, (n) => update({ cooldown: n }))}
                  {num('Limit', x.limit, (n) => update({ limit: n }))}
                  {!!x.limit && (
                    <label>
                      Reset
                      <select
                        value={x.reset || ''}
                        onChange={(e) =>
                          update({ reset: (e.target.value as TalentTrigger['reset']) || undefined })
                        }
                      >
                        <option value="">Never</option>
                        {['turn-start', 'battle-start', 'session-start', 'long-rest'].map((k) => (
                          <option key={k}>{k}</option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
                <div className="iv-tabs">
                  <button aria-pressed={!!x.confirm} onClick={() => update({ confirm: !x.confirm })}>
                    Confirm first
                  </button>
                  <button aria-pressed={!x.silent} onClick={() => update({ silent: !x.silent })}>
                    Battle chat
                  </button>
                  <button onClick={() => patch({ triggers: triggers.filter((y) => y !== x) })}>Remove</button>
                  {t.progress?.[x.id] && (
                    <small>
                      ×{t.progress[x.id].count} · CD {t.progress[x.id].cooldown}
                    </small>
                  )}
                </div>
              </div>
            );
          })}
        </>
      )}
      {tab === 'Resources' && (
        <>
          <label>
            Failed experiment reroll
            <select
              value={t.experimentRetry ? t.retryType || 'any' : ''}
              onChange={(e) =>
                patch({
                  experimentRetry: !!e.target.value,
                  retryType:
                    e.target.value === 'any' ? undefined : (e.target.value as Talent['retryType']) || undefined,
                })
              }
            >
              <option value="">Off</option>
              <option value="magic">Magic</option>
              <option value="powder">Powder / Flammable</option>
              <option value="any">Any experiment</option>
            </select>
          </label>
          {(['start', 'end'] as const).map(
            (k) =>
              t.rewards?.[k] && (
                <div key={k}>
                  {pick('Legacy +1 · ' + k, t.rewards[k], items, (v) =>
                    patch({ rewards: { ...t.rewards, [k]: v } }),
                  )}
                </div>
              ),
          )}
          {t.rule === 'toolDiscipline' &&
            Object.entries(data.talentState?.credit || {}).map(([id, n]) => (
              <p key={id}>
                {items.find((i) => i.id === id)?.name} · {n}/100
              </p>
            ))}
        </>
      )}
    </>
  );
}
