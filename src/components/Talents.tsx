import { actionPreview } from '../lib/actionPreview';
import { useState, type ReactNode } from 'react';
import { Plus, Star, Feather, Pencil } from 'lucide-react';
import type {
  CharacterAction,
  CharacterFeature as Talent,
  CharacterData,
  CharacterInventoryItem,
} from '../types/character';
import type { CharacterSystem } from '../lib/characterSystems';
import { emptyAutomation, previewAction, type Target } from '../lib/actionBlueprint';
import { actionKey, fold, type ActionCombo } from '../lib/actionCombos';
import {
  blankTalent,
  categories,
  category,
  copyTalent,
  eligible,
  events,
  importTalent,
  libraryCopy,
  parts,
  sessionFor,
  talentIssues,
  talentKind,
} from '../lib/talents';
import { Modal } from './InventoryDesk';
import { Workshop } from './CombatTags';
import { TalentFields, hue, tabs } from './TalentFields';
import './talents.css';

type Props = {
  items: Talent[];
  change: (items: Talent[]) => void;
  editable: boolean;
  testing: boolean;
  targets: { id: string; name: string }[];
  inventory: CharacterInventoryItem[];
  gear: (v: CharacterInventoryItem[]) => void;
  system?: CharacterSystem;
  data: CharacterData;
  choices: Target[];
  values: Record<string, number>;
  combos: ActionCombo[];
  pins: string[];
  setPins: (v: string[]) => void;
  onRemove: (ids: string[]) => void;
  open: (t: Talent, a: CharacterAction) => void;
  action: (item: Talent, action: CharacterAction) => ReactNode;
  variables: (item: Talent, patch: (v: Partial<Talent>) => void) => ReactNode;
  usage: (a: CharacterAction, update: (fn: (current: CharacterAction) => CharacterAction) => void) => ReactNode;
};
const keyFor = (t: Talent, a: CharacterAction) => actionKey({ source: 'features', entryId: t.id, actionId: a.id });
const methods = ['Blank', 'Import', 'Copy Existing', 'Library'];
export function Talents(p: Props) {
  const [q, search] = useState(''),
    [group, filter] = useState(''),
    [sub, select] = useState(''),
    [kind, type] = useState(''),
    [mode, view] = useState('');
  const [editing, edit] = useState(''),
    [tab, go] = useState('General'),
    [add, show] = useState(''),
    [raw, input] = useState(''),
    [error, notice] = useState('');
  const latest = p.system?.sessions?.filter((s) => p.data.talentState?.claims?.includes(s.id)).slice(-1)[0];
  const session = sessionFor(p.system, p.data.id);
  const path = (x: Talent) => parts(x.group).slice(1).join(' / ');
  const inGroup = p.items.filter((x) => !group || category(x) === group);
  const groups = [...new Set(inGroup.map(path).filter(Boolean))];
  const issues = (t: Talent) =>
    talentIssues(
      t,
      p.inventory,
      p.targets.map((x) => x.id),
      p.data.bars?.map((x) => x.id) || [],
    );
  const ready = (x: Talent) =>
    x.active !== false &&
    (!x.actions?.length || x.actions.some((a) => !previewAction(x, a, p.choices, !!p.data.inCombat).reason));
  const favorite = (x: Talent) =>
    x.actions?.length ? x.actions.some((a) => p.pins.includes(keyFor(x, a))) : x.favorite;
  const matches = (x: Talent, v: string) =>
    fold(
      [
        x.name,
        x.group,
        x.description,
        x.sourceLabel,
        ...(x.grantedTraits || []),
        ...(x.actions?.map((a) => a.name + ' ' + a.description) || []),
      ].join(' '),
    ).includes(fold(v));
  const list = inGroup.filter(
    (x) =>
      (!sub || path(x) === sub || path(x).startsWith(sub + ' / ')) &&
      (!kind || talentKind(x) === kind) &&
      matches(x, q) &&
      (!mode ||
        (mode === 'Favorites'
          ? favorite(x)
          : mode === 'Ready'
            ? ready(x)
            : mode === 'Disabled'
              ? x.active === false
              : mode === 'Problems'
                ? issues(x).length
                : !!x.triggers?.length || x.actions?.some((a) => a.automation))),
  );
  const reset = () => {
    filter('');
    select('');
    search('');
    type('');
    view('');
  };
  const close = () => {
    show('');
    edit('');
    go('General');
    input('');
    notice('');
  };
  const create = (x: Talent) => {
    p.change([x, ...p.items]);
    close();
    reset();
    edit(x.id);
  };
  const change = (t: Talent, v: Partial<Talent>) => p.change(p.items.map((x) => (x === t ? { ...x, ...v } : x)));
  const t = p.items.find((x) => x.id === editing);
  const patch = (v: Partial<Talent>) => t && change(t, v);
  const remove = (t: Talent, a?: CharacterAction) => {
    const ids = (a ? [a] : t.actions || []).map((x) => keyFor(t, x));
    const used = p.combos.filter((c) => c.steps.some((s) => ids.includes(actionKey(s))));
    if (used.length)
      return window.alert('Önce ilgili combo adımlarını çıkar · ' + used.map((c) => c.name).join(', '));
    if (!window.confirm((a || t).name + ' silinsin mi?')) return;
    if (a) change(t, { actions: t.actions?.filter((x) => x !== a) });
    else {
      p.change(p.items.filter((x) => x !== t));
      close();
    }
    p.onRemove(ids);
  };
  const library = p.system?.talentLibrary || [];
  return (
    <section className="iv tf" aria-label="Talent">
      <nav className="iv-tabs">
        {['', ...new Set([...Object.keys(categories), ...p.items.map(category)])].map((g) => (
          <button
            key={g}
            aria-pressed={group === g}
            onClick={() => {
              filter(g);
              select('');
            }}
          >
            {g && <i style={{ background: categories[g as keyof typeof categories] || '#aaa' }} />}
            {g || 'Main'} <small>{p.items.filter((x) => !g || category(x) === g).length}</small>
          </button>
        ))}
      </nav>
      <div className="iv-box">
        <div className="iv-head">
          <h3>
            <Feather size={17} /> Talent · {list.length}
          </h3>
          {p.editable && (
            <button className="iv-main" onClick={() => show('Blank')}>
              <Plus size={16} /> Add Talent
            </button>
          )}
        </div>
        {p.testing && <p>Test Mode · Aksiyonlar kaynak harcamaz. Düzenlemeler kaydedilir.</p>}
        <div className="tf-tools">
          <input
            aria-label="Talent ara"
            type="search"
            placeholder="Ad, açıklama, etiket veya aksiyon…"
            value={q}
            onChange={(e) => search(e.target.value)}
          />
          <select aria-label="Type" value={kind} onChange={(e) => type(e.target.value)}>
            <option value="">All types</option>
            {['Passive', 'Active', 'Triggered', 'Reaction', 'Hybrid'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
          <select aria-label="Filter" value={mode} onChange={(e) => view(e.target.value)}>
            <option value="">All talents</option>
            {['Favorites', 'Ready', 'Automated', 'Problems', 'Disabled'].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </div>
        {!!groups.length && (
          <div className="iv-tabs iv-secondary">
            {[
              '',
              ...new Set(
                groups.flatMap((g) =>
                  parts(g).map((_, i) =>
                    parts(g)
                      .slice(0, i + 1)
                      .join(' / '),
                  ),
                ),
              ),
            ].map((g) => (
              <button key={g} aria-pressed={sub === g} onClick={() => select(g)}>
                {g || 'All'}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="tf-list">
        {list.map((x) => {
          const enabled = x.enabled ?? x.active !== false;
          const keys = (x.actions || []).map((a) => keyFor(x, a));
          const problem = issues(x);
          return (
            <article
              id={'talent-' + x.id}
              key={x.id}
              aria-label={x.name}
              className="iv-box tf-card"
              style={{ borderLeftColor: hue(x) }}
            >
              <div className="iv-head">
                <div>
                  <small>
                    {parts(x.group).join(' / ')} · {talentKind(x)} {x.rank ? ' · ' + x.rank : ''}
                  </small>
                  <h3>
                    {x.icon} {x.name}
                  </h3>
                </div>
                {p.editable && (
                  <div className="iv-row">
                    <button
                      aria-label="Play favorite"
                      aria-pressed={!!favorite(x)}
                      onClick={() => {
                        if (keys.length)
                          p.setPins(favorite(x) ? p.pins.filter((k) => !keys.includes(k)) : [...p.pins, ...keys]);
                        else change(x, { favorite: !x.favorite });
                      }}
                    >
                      <Star size={15} fill={favorite(x) ? '#fbbf24' : 'none'} />
                    </button>
                    <button
                      aria-pressed={enabled}
                      onClick={() => change(x, { enabled: !enabled, active: !enabled })}
                    >
                      {enabled ? 'On' : 'Off'}
                    </button>
                    <button aria-label={'Edit ' + x.name} onClick={() => edit(x.id)}>
                      <Pencil size={15} />
                    </button>
                  </div>
                )}
              </div>
              <details>
                <summary>{x.description || 'Details'}</summary>
                <p>{x.description}</p>
                <small>
                  {x.sourceLabel} {x.templateId && '· Library'} {x.id}
                </small>
              </details>
              <div className="tf-badges">
                {x.effects
                  .filter((v) => v.active !== false)
                  .map((v, i) => (
                    <span key={v.id || i}>
                      {v.targetId} {v.operation || '+'} {v.value}
                    </span>
                  ))}
                {x.triggers?.map((r) => (
                  <span key={r.id}>
                    {events[r.event]} · {p.inventory.find((i) => i.id === r.target)?.name || r.target || r.kind}{' '}
                    {r.amount > 0 ? '+' : ''}
                    {r.amount}
                    {r.limit ? ' · ' + (x.progress?.[r.id]?.count || 0) + '/' + r.limit : ''}
                  </span>
                ))}
                {x.grantedTraits?.map((v) => (
                  <span key={v}>{v}</span>
                ))}
                {x.experimentRetry && <span>∞ {x.retryType} reroll</span>}
                {x.rule === 'toolDiscipline' && <span>Basic & Repair −{x.discount ?? 10}%</span>}
              </div>
              {x.grantedTraits?.includes('Yaşlanmaz') && <small>Age Manipulation · yaşlanma bağışıklığı</small>}
              {x.unavailable && <small>{x.unavailable}</small>}
              {problem.map((k) => (
                <small className="tf-warn" key={k}>
                  {k}
                </small>
              ))}
              {(x.rule === 'sessionIncome' || x.actions?.some((a) => a.mechanic === 'sessionIncome')) && (
                <small>
                  {session
                    ? 'Session ' +
                      session.number +
                      (p.data.talentState?.claims?.includes(session.id) ? ' · Alındı' : ' · Bekliyor')
                    : 'Aktif katılımcı oturumu yok'}
                  {latest && ' · Son tahsilat #' + latest.number + ' · ' + latest.start}
                </small>
              )}
              {x.actions?.map((a) => (
                <div className="tf-action" key={a.id}>
                  <div>
                    <strong>{a.name}</strong>
                    {a.macros?.length ? (
                      <div>
                        <small>
                          {a.macros.map((m) => m.formula).join(' · ')} →{' '}
                          {actionPreview(x, a, p.values, 0).join(' · ')}
                        </small>
                      </div>
                    ) : null}
                    {a.experimentDC != null && <small>DC {a.experimentDC}</small>}
                  </div>
                  {p.action(x, a)}
                </div>
              ))}
              {['precision', 'counterweight'].includes(x.rule || '') && (
                <button
                  onClick={() => {
                    edit(x.id);
                    go('Resources');
                  }}
                >
                  Manage Upgrades
                </button>
              )}
            </article>
          );
        })}
      </div>
      {!list.length && (
        <div className="desk-empty">
          {p.items.length ? (
            <button onClick={reset}>Eşleşme yok · Filtreleri temizle</button>
          ) : (
            'Henüz Talent eklenmedi.'
          )}
        </div>
      )}
      {add && p.editable && (
        <Modal name="Add Talent" close={close}>
          <div className="iv-stack">
            <nav className="iv-tabs">
              {methods.map((m) => (
                <button
                  key={m}
                  aria-pressed={add === m}
                  onClick={() => {
                    show(m);
                    input('');
                    notice('');
                  }}
                >
                  {m}
                </button>
              ))}
            </nav>
            {add === 'Blank' ? (
              <>
                <label>
                  Name
                  <input autoFocus placeholder="New Talent" value={raw} onChange={(e) => input(e.target.value)} />
                </label>
                <button
                  className="iv-main"
                  onClick={() =>
                    create({
                      ...blankTalent([group || 'Uncategorised', sub].filter(Boolean).join(' / ')),
                      name: raw.trim() || 'New Talent',
                    })
                  }
                >
                  Create Talent
                </button>
              </>
            ) : add === 'Import' ? (
              <>
                <textarea
                  rows={6}
                  placeholder="Paste Talent JSON"
                  value={raw}
                  onChange={(e) => input(e.target.value)}
                />
                <input
                  type="file"
                  accept=".json"
                  onChange={async (e) => input((await e.target.files?.[0]?.text()) || '')}
                />
                <button
                  onClick={() =>
                    navigator.clipboard
                      .readText()
                      .then(input)
                      .catch(() => notice('JSON metnini elle yapıştır.'))
                  }
                >
                  Paste clipboard
                </button>
                <button
                  className="iv-main"
                  onClick={() => {
                    try {
                      create(importTalent(raw));
                    } catch (e) {
                      notice(String(e));
                    }
                  }}
                >
                  Import JSON
                </button>
              </>
            ) : (
              <>
                <input type="search" placeholder="Search…" value={raw} onChange={(e) => input(e.target.value)} />
                {add === 'Library' ? (
                  library.some((v) => !v.archived) ? (
                    library
                      .filter((v) => !v.archived && matches(v.talent, raw))
                      .map((v) => (
                        <button
                          key={v.id}
                          disabled={
                            p.items.some((f) => f.templateId === v.id) ||
                            (!!(v.raceId || v.classId) && !eligible(v, p.data))
                          }
                          onClick={() => create(libraryCopy(v, crypto.randomUUID()))}
                        >
                          {v.talent.name} · {v.talent.group}
                        </button>
                      ))
                  ) : (
                    <p>Character Rules üzerinden kütüphaneye Talent ekleyebilirsin.</p>
                  )
                ) : (
                  p.items
                    .filter((v) => matches(v, raw))
                    .map((v) => (
                      <button key={v.id} onClick={() => create(copyTalent(v))}>
                        {v.name} · {v.group}
                      </button>
                    ))
                )}
              </>
            )}
            {error && <p role="alert">{error}</p>}
          </div>
        </Modal>
      )}
      {t && (
        <Modal name={t.name || 'Talent'} close={close}>
          <div className="iv-stack">
            <nav className="iv-tabs">
              {tabs.map((k) => (
                <button key={k} aria-pressed={tab === k} onClick={() => go(k)}>
                  {k}
                </button>
              ))}
            </nav>
            {p.editable && <TalentFields {...p} t={t} patch={patch} tab={tab} />}
            {tab === 'Actions' && (
              <>
                <button
                  onClick={() =>
                    patch({
                      actions: [
                        ...(t.actions || []),
                        {
                          id: crypto.randomUUID(),
                          name: 'Yeni aksiyon',
                          description: '',
                          cost: '',
                          usageRemaining: '',
                          category: 'Utility',
                          manualOutcome: true,
                          automation: emptyAutomation(),
                          macros: [],
                        },
                      ],
                    })
                  }
                >
                  + Add action
                </button>
                {t.actions?.map((a) => (
                  <div className="iv-box" key={a.id}>
                    <div className="iv-head">
                      <strong>{a.name}</strong>
                      <button
                        onClick={() => {
                          close();
                          p.open(t, a);
                        }}
                      >
                        Edit action
                      </button>
                      <button onClick={() => remove(t, a)}>Remove</button>
                    </div>
                    <div className="desk-tools">
                      {p.usage(a, (fn) => patch({ actions: t.actions?.map((x) => (x === a ? fn(a) : x)) }))}
                    </div>
                  </div>
                ))}
              </>
            )}
            {tab === 'Resources' && (
              <>
                <Workshop {...p} features={p.items} />
                {t.actions?.map((a) => (
                  <p key={a.id}>
                    {a.name} · {a.cost || '—'} · {a.usageRemaining || '∞'}
                  </p>
                ))}
              </>
            )}
            {tab === 'Advanced' && (
              <>
                {p.variables(t, patch)}
                <textarea
                  rows={4}
                  readOnly
                  value={JSON.stringify(
                    {
                      schema: 'inoraxium-character-entry',
                      version: 1,
                      kind: 'talent',
                      entry: { ...t, templateBase: undefined, templateId: undefined, progress: undefined },
                    },
                    null,
                    2,
                  )}
                />
                <div className="iv-row">
                  <button
                    onClick={(e) => {
                      const area = e.currentTarget.parentElement!.previousElementSibling as HTMLTextAreaElement;
                      area.select();
                      void navigator.clipboard.writeText(area.value);
                    }}
                  >
                    Copy JSON
                  </button>
                  <button onClick={() => create(copyTalent(t))}>Duplicate</button>
                  {t.templateBase && (
                    <button onClick={() => patch({ ...t.templateBase, id: t.id })}>
                      Restore library defaults
                    </button>
                  )}
                  {library.some((v) => v.id === t.templateId && eligible(v, p.data)) ? (
                    <small>Otomatik verilen yeteneği karttan kapatabilirsin.</small>
                  ) : (
                    <button onClick={() => remove(t)}>Delete Talent</button>
                  )}
                </div>
              </>
            )}
            <button className="iv-main" onClick={close}>
              Done
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
