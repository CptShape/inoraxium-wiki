import { rarityNames, sourceRarity } from '../lib/rarity';
import {SpellRarity, AutoDamageFields} from './DamageFields';
import {damageContext,type DamageContext} from '../lib/damage';
import { useState, type ReactNode } from 'react';
import {
  BookOpen,
  ChevronDown,
  Ellipsis,
  Lock,
  Star,
  Pencil,
  Plus,
  Settings2,
  Search,
  Copy,
  Upload,
} from 'lucide-react';
import type {
  CharacterAction as Action,
  CharacterSpell as Spell,
  CharacterEntryFolder as Folder,
  CharacterBar,
  CharacterData,
} from '../types/character';
import { spellKind, spellColor, spellGroups, inGroup, mechanic, triggerNames } from '../lib/spellBook';
import { actionKey, fold } from '../lib/actionCombos';
import {
  previewAction,
  readBlueprint,
  weaponChoices,
  castPlan,
  isAutomation,
  resolve,
  type Target,
} from '../lib/actionBlueprint';
import { actionHealth, itemDependencies } from '../lib/inventoryChecks';
import { pathOf } from '../lib/inventoryFolders';
import { Modal } from './InventoryDesk';
import './spellDesk.css';

type Props = {
  spells: Spell[];
  folders: Folder[];
  group: string | null;
  go: (id: string | null) => void;
  data: Partial<CharacterData>;
  edit: boolean;
  testing: boolean;
  visible: (id?: string | null) => boolean;
  choices: Target[];
  values: Record<string, number>;
  schools?: string[];
  bars: CharacterBar[];
  set: (fn: (all: Spell[]) => Spell[]) => void;
  pin: (list: string[]) => void;
  add: (source?: Spell) => Spell;
  remove: (id: string) => void;
  load: (raw: string, blueprint: boolean) => Promise<void>;
  categories: () => ReactNode;
  play: (s: Spell, a: Action) => ReactNode;
  tools: (s: Spell, tab: string) => ReactNode;
  open: (s: Spell, a: Action) => void;
  menu: (s: Spell, index: number) => ReactNode;
};
const tabs = ['General', 'Properties', 'Resources', 'Actions', 'Effects', 'Automation', 'Advanced'];
const key = (s: Spell, a: Action) => actionKey({ source: 'spells', entryId: s.id, actionId: a.id });
const unique = (values: string[]) =>
  [...new Set(values.filter(Boolean))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
const opts = (values: string[]) =>
  values.map((x) => (
    <option key={x} value={x}>
      {x}
    </option>
  ));
const levels = ['Cantrip', ...Array.from({ length: 9 }, (_, i) => 'Level ' + (i + 1)), 'Unknown'];
const valueLevel = (s: Spell) =>
  /^\d+$/.test(s.level) ? 'Level ' + s.level : /\?/.test(s.level) ? 'Unknown' : s.level || 'Unknown';
function info(s: Spell, p: Props) {
  const actions = s.actions || [];
  const checks = actions.map((a) => actionHealth(s, a, p.choices, p.values));
  const problem =
    checks.find((x) => x.state === 'Broken')?.note ||
    (s.trigger &&
    (!p.bars.some((b) => b.id === s.trigger?.bar) ||
      (s.trigger.conditionBar && !p.bars.some((b) => b.id === s.trigger?.conditionBar)))
      ? 'Missing trigger resource'
      : '');
  const state = problem
    ? 'Error'
    : spellKind(s) === 'Passive'
      ? 'Passive'
      : !actions.length || checks.some((x) => x.state === 'Manual')
        ? 'Manual'
        : s.dmPrompt || checks.some((x) => x.state === 'Partial')
          ? 'Assisted'
          : 'Automated';
  const reasons = actions.map((a, i) => {
    if (checks[i].state === 'Broken') return checks[i].note;
    if (!a.automation) return '';
    try {
      return previewAction(s, weaponChoices(a, p.choices), p.choices, p.data.inCombat).reason;
    } catch {
      return 'Invalid action';
    }
  });
  const reason = s.locked ? s.lockReason || 'Locked' : reasons.length && reasons.every(Boolean) ? reasons[0] : '';
  const first = actions[0];
  const cost =
    first?.automation && !problem
      ? castPlan(first.automation, p.choices, !!p.data.inCombat)
          .costs.map((c) => c.amount + ' ' + (resolve(c, p.choices)?.name || c.name))
          .join(' + ') || '0 AP'
      : first?.cost || s.resourceCost;
  const favorite = actions.length
    ? actions.some((a) => p.data.favoriteActions?.includes(key(s, a)))
    : !!s.favorite;
  return { s, actions, state, problem, reason, cost, favorite };
}

export function SpellDesk(p: Props) {
  const { go, group, folders, edit } = p;
  const [q, search] = useState(''),
    [level, rank] = useState(''),
    [school, learn] = useState(''),
    [filter, choose] = useState(''),
    [sort, order] = useState('Manual');
  const [modal, show] = useState(''),
    [id, pick] = useState(''),
    [tab, page] = useState('General'),
    [open, expand] = useState(''),
    [menu, more] = useState('');
  const [raw, input] = useState(''),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [review, reviewAs] = useState<{ title: string; details: string[]; blueprint: boolean }>();
  const [selected, mark] = useState<string[] | null>(null),
    [dest, target] = useState(''),
    [color, paint] = useState('#8866cc'),
    [copyQuery, find] = useState('');
  const all = p.spells.filter((s) => p.visible(s.folderId));
  const roots = folders.filter(
    (f) => !f.parentId && p.visible(f.id) && !Object.keys(spellGroups).includes(f.name),
  );
  const path = (s: Spell) =>
    pathOf(folders, s.folderId)
      .map((x) => x.name)
      .join(' / ');
  const schools = unique([...(p.schools || []), ...all.map((s) => s.magicSchool)]);
  const list = all.filter((s) => inGroup(s, folders, group)).map((s) => info(s, p));
  const shown = list.filter(({ s, actions, favorite, state, reason }) => {
    if ((level && valueLevel(s) !== level) || (school && school !== s.magicSchool)) return false;
    if (
      filter &&
      !(
        {
          Available: !reason && actions.length > 0,
          Unavailable: !!reason,
          Locked: s.locked,
          Favorites: favorite,
          Empty:
            (s.totalUsage && Number(s.usageRemaining) <= 0) ||
            actions.some((a) => a.maxUsage && Number(a.usageRemaining) <= 0),
          'Missing automation': state === 'Manual' || state === 'Error',
        } as Record<string, unknown>
      )[filter] &&
      filter !== state &&
      filter !== spellKind(s)
    )
      return false;
    const haystack = fold(
      [
        s.name,
        s.description,
        path(s),
        s.magicSchool, rarityNames[sourceRarity(s) ?? "common"],
        ...(s.spellTags || []),
        ...actions.flatMap((a) => [a.name, a.description, ...(a.options?.map((o) => o.label) || [])]),
      ].join(' '),
    );
    return fold(q)
      .split(/\s+/)
      .every((t) => haystack.includes(t));
  });
  if (sort !== 'Manual')
    shown.sort((a, b) =>
      sort === 'Name'
        ? a.s.name.localeCompare(b.s.name)
        : sort === 'Level'
          ? valueLevel(a.s).localeCompare(valueLevel(b.s), undefined, { numeric: true })
          : Number(b.favorite) - Number(a.favorite),
    );
  const reset = () => {
    show('');
    more('');
    fail('');
    input('');
    reviewAs(undefined);
    find('');
  };
  const move = (v: string | null) => {
    go(v);
    search('');
    rank('');
    learn('');
    choose('');
    mark(null);
    expand('');
    reset();
  };
  const change = (s: Spell, patch: Partial<Spell>) =>
    p.set((old) => old.map((v) => (v.id === s.id ? { ...v, ...patch } : v)));
  const editSpell = (s: Spell) => {
    reset();
    pick(s.id);
    page('General');
    show('Edit Spell');
  };
  const add = (source?: Spell) => {
    const s = p.add(source);
    move(group);
    editSpell(s);
  };
  const bulk = (patch: Partial<Spell>) => {
    p.set((old) => old.map((s) => (selected?.includes(s.id) ? { ...s, ...patch } : s)));
    mark(null);
    reset();
  };
  const toggle = (s: Spell, fav: boolean) => {
    const keys = (s.actions || []).map((a) => key(s, a));
    if (!keys.length) return change(s, { favorite: !fav });
    const pins = p.data.favoriteActions || [];
    p.pin(fav ? pins.filter((k) => !keys.includes(k)) : [...new Set([...pins, ...keys])]);
  };
  const remove = (s: Spell) => {
    const links = itemDependencies({ ...p.data, favoriteActions: [] }, new Set([s.id]));
    if (links.length) return window.alert('Linked to ' + links.join(', '));
    if (!window.confirm('Delete ' + s.name + '?')) return;
    p.pin((p.data.favoriteActions || []).filter((k) => !s.actions?.some((a) => key(s, a) === k)));
    p.remove(s.id);
    reset();
  };
  const inspect = (text: string) => {
    input(text);
    reviewAs(undefined);
    fail('');
    if (!text.trim()) return;
    try {
      if (text.length > 600000) throw Error('File too large');
      const v = JSON.parse(text);
      if (v.schema === 'inoraxium-character-entry') {
        const s = v.entry as Spell;
        if (
          v.kind !== 'spell' ||
          v.version !== 1 ||
          typeof s?.name !== 'string' ||
          [s.actions, s.macros, s.localVariables, s.spellTags].some((a) => a != null && !Array.isArray(a)) ||
          s.spellTags?.some((x) => typeof x !== 'string') ||
          s.actions?.some(
            (a) =>
              !a ||
              typeof a.name !== 'string' ||
              [a.options, a.macros, a.effects].some((x) => x != null && !Array.isArray(x)),
          )
        )
          throw Error('Invalid spell export');
        if (
          [
            s.mechanicId,
            s.dmPrompt,
            s.lockReason,
            s.spellType,
            s.targetType,
            s.range,
            s.durationLabel,
            s.damageType,
          ].some((v) => v != null && typeof v !== 'string') ||
          (s.trigger &&
            (!Object.keys(triggerNames).includes(s.trigger.event) ||
              typeof s.trigger.bar !== 'string' ||
              !Number.isSafeInteger(s.trigger.amount) ||
              (s.trigger.requireStatus != null && typeof s.trigger.requireStatus !== 'string'))) ||
          s.actions?.some(
            (a) =>
              (a.automation && !isAutomation(a.automation)) ||
              a.options?.some((o) => !o || typeof o.label !== 'string') ||
              a.macros?.some((m) => !m || typeof m.formula !== 'string') ||
              a.effects?.some((e) => !e),
          )
        )
          throw Error('Invalid spell bindings');
        reviewAs({
          title: s.name + ' · ' + valueLevel(s),
          details: (s.actions || []).map((a) => {
            const h = actionHealth(s, a, p.choices, p.values);
            return a.name + ' · ' + h.state + (h.state === 'Broken' ? ' · ' + h.note : '');
          }),
          blueprint: false,
        });
      } else {
        const b = readBlueprint(text);
        if (b.type !== 'spell') throw Error('Choose a spell blueprint');
        reviewAs({
          title: b.name + ' · ' + b.level,
          details: b.actions.map((a) => a.name + ' · ' + a.automation?.costs.map((c) => c.name).join(', ')),
          blueprint: true,
        });
      }
    } catch (e) {
      fail(e instanceof Error ? e.message : 'Invalid JSON');
    }
  };
  const folderOptions = folders
    .filter((f) => p.visible(f.id) && !['Passive', 'Special'].includes(f.name))
    .map((f) => (
      <option value={f.id} key={f.id}>
        {pathOf(folders, f.id)
          .map((x) => x.name)
          .join(' / ')}
      </option>
    ));
  const s = all.find((x) => x.id === id);
  const groups = [
    { id: null, name: 'Main' },
    ...Object.entries(spellGroups).map(([id, color]) => ({ id, name: id, color })),
    ...roots,
  ];
  const children = folders.filter(
    (f) => f.parentId && p.visible(f.id) && pathOf(folders, f.id).some((x) => x.id === group),
  );
  return (
    <section className="iv sp">
      <nav className="iv-tabs">
        {groups.map((f) => (
          <button key={f.id || '-'} aria-label={f.name} aria-pressed={group === f.id} onClick={() => move(f.id)}>
            {'color' in f && <i style={{ background: f.color }} />}
            {f.name} <small>{all.filter((s) => inGroup(s, folders, f.id)).length}</small>
          </button>
        ))}
      </nav>
      <div className="iv-box">
        <div className="iv-head">
          <h3>✦ Spells</h3>
          {edit && (
            <div className="iv-row">
              <button onClick={() => show('Categories')} title="Categories" aria-label="Categories">
                <Settings2 size={16} />
              </button>
              <button onClick={() => mark(selected ? null : [])}>{selected ? 'Cancel' : 'Select'}</button>
              <button className="iv-main" onClick={() => show('Add Spell')}>
                <Plus size={16} />
                Add Spell
              </button>
            </div>
          )}
        </div>
        <div className="sp-search">
          <label>
            <Search size={15} />
            <input
              aria-label="Search spells"
              type="search"
              placeholder="Search spells, actions, tags…"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <select aria-label="Level" value={level} onChange={(e) => rank(e.target.value)}>
            <option value="">All levels</option>
            {opts(unique(list.map((r) => valueLevel(r.s))))}
          </select>
          <select aria-label="School" value={school} onChange={(e) => learn(e.target.value)}>
            <option value="">All schools</option>
            {opts(schools)}
          </select>
          <select aria-label="Filter spells" value={filter} onChange={(e) => choose(e.target.value)}>
            <option value="">All spells</option>
            {opts([
              'Favorites',
              'Available',
              'Unavailable',
              'Empty',
              'Locked',
              'Active',
              'Passive',
              'Reaction',
              'Conditional',
              'Missing automation',
              'Manual',
              'Error',
              'Automated',
              'Assisted',
            ])}
          </select>
          <select aria-label="Sort spells" value={sort} onChange={(e) => order(e.target.value)}>
            {opts(['Manual', 'Name', 'Level', 'Favorites'])}
          </select>
        </div>
        {(children.length > 0 || folders.find((f) => f.id === group)?.parentId) && (
          <div className="iv-tabs iv-secondary">
            {group &&
              pathOf(folders, group)
                .slice(0, -1)
                .map((f) => (
                  <button key={f.id} onClick={() => move(f.id)}>
                    ↑ {f.name}
                  </button>
                ))}
            {children.map((f) => (
              <button key={f.id} onClick={() => move(f.id)}>
                {f.name}
              </button>
            ))}
          </div>
        )}
        <div className="iv-head">
          <small>
            {shown.length} / {list.length} spells　·　{shown.filter((r) => !r.reason && r.actions.length).length}{' '}
            available　·　{shown.filter((r) => r.reason).length} unavailable　·　
            {shown.filter((r) => r.state === 'Passive').length} passive
          </small>
          {selected && (
            <div className="iv-row">
              <button onClick={() => mark(shown.map((r) => r.s.id))}>Select visible</button>
              <button
                disabled={!selected.length}
                onClick={() => {
                  target('');
                  show('Bulk Edit');
                }}
              >
                Edit {selected.length}
              </button>
            </div>
          )}
        </div>
        {!shown.length && (
          <div className="sp-empty">
            <BookOpen size={24} />
            No spells here.<button onClick={() => move(null)}>Show all spells</button>
          </div>
        )}
        {shown.map(({ s, actions, state, problem, reason, cost, favorite }) => {
          const accent = spellColor(s, folders),
            image = s.homebrewImageThumbUrl || s.homebrewImageUrl;
          const single = actions.length === 1 ? actions[0] : undefined;
          const limit = s.totalUsage || single?.maxUsage,
            remaining = s.totalUsage ? s.usageRemaining : single?.usageRemaining;
          return (
            <article id={'spell-'+s.id} className="sp-card" key={s.id} style={{ borderLeftColor: accent }}>
              <div className="sp-row">
                {selected ? (
                  <input
                    aria-label={'Select ' + s.name}
                    type="checkbox"
                    checked={selected.includes(s.id)}
                    onChange={(e) =>
                      mark(e.target.checked ? [...selected, s.id] : selected.filter((id) => id !== s.id))
                    }
                  />
                ) : (
                  edit && (
                    <button
                      className="sp-star"
                      aria-label={'Favorite ' + s.name}
                      aria-pressed={favorite}
                      onClick={() => toggle(s, favorite)}
                    >
                      <Star size={16} fill={favorite ? 'currentColor' : 'none'} />
                    </button>
                  )
                )}
                {image ? (
                  <img src={image} alt="" />
                ) : (
                  <span className="sp-icon" style={{ background: accent + '1a' }}>
                    <BookOpen size={19} />
                  </span>
                )}
                <div className="sp-title">
                  <strong>
                    {s.locked && <Lock size={13} />} {s.name || 'Unnamed spell'}
                  </strong>
                  <small>
                    {[
                      valueLevel(s), rarityNames[sourceRarity(s) ?? "common"],
                      !path(s).split(' / ').includes(s.magicSchool) && s.magicSchool,
                      path(s),
                      s.special && 'Special',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
                <div className="sp-meta">
                  <span data-state={state} title={problem || state}>
                    {state}
                  </span>
                  {actions.length > 1 ? <small>{actions.length} actions</small> : cost && <small>{cost}</small>}
                  {limit && (
                    <small>
                      {remaining || 0}/{limit} ·{' '}
                      {(s.totalUsage ? s.replenishTrigger : single?.replenishTrigger) || 'custom'}
                    </small>
                  )}
                  {limit && edit && !single?.note && (
                    <button
                      disabled={p.testing}
                      onClick={() =>
                        s.totalUsage
                          ? change(s, { usageRemaining: s.totalUsage })
                          : change(s, {
                              actions: actions.map((a) => ({ ...a, usageRemaining: a.maxUsage || '' })),
                            })
                      }
                    >
                      Refill
                    </button>
                  )}
                </div>
                <div className="iv-row">
                  <button
                    aria-expanded={open === s.id}
                    onClick={() => {
                      expand(open === s.id ? '' : s.id);
                      more('');
                    }}
                  >
                    {actions.some((a) => a.automation) && !s.locked ? 'Cast' : 'Details'} <ChevronDown size={14} />
                  </button>
                  {edit && (
                    <button aria-label={'Edit ' + s.name} onClick={() => editSpell(s)}>
                      <Pencil size={15} />
                    </button>
                  )}
                  <button aria-label={'More ' + s.name} onClick={() => more(menu === s.id ? '' : s.id)}>
                    <Ellipsis size={16} />
                  </button>
                </div>
              </div>
              {(reason || problem) && <small className="sp-reason">{problem || reason}</small>}
              {menu === s.id && (
                <div className="iv-row sp-details">
                  {p.menu(s, p.spells.indexOf(s))}
                  {edit && (
                    <>
                      <button onClick={() => add(s)}>Duplicate</button>
                      <button onClick={() => remove(s)}>Delete</button>
                    </>
                  )}
                </div>
              )}
              {open === s.id && (
                <div className="sp-details">
                  <small>
                    {[spellKind(s), s.damageType, s.targetType, s.range, s.durationLabel, ...(s.spellTags || [])]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                  <p>{s.description}</p>
                  {s.dmPrompt && <small>DM · {s.dmPrompt}</small>}
                  {s.trigger && (
                    <p>
                      {triggerNames[s.trigger.event]} · {p.bars.find((b) => b.id === s.trigger?.bar)?.name}{' '}
                      {s.trigger.amount}
                    </p>
                  )}
                  {actions.map((a) => (
                    <section key={a.id}>
                      <div className="iv-row">
                        <b>{a.name}</b>
                        {edit && a.maxUsage && !a.note && (
                          <button
                            disabled={p.testing}
                            onClick={() =>
                              change(s, {
                                actions: actions.map((x) =>
                                  x === a ? { ...x, usageRemaining: x.maxUsage || '' } : x,
                                ),
                              })
                            }
                          >
                            Refill · {a.usageRemaining || 0}/{a.maxUsage}
                          </button>
                        )}
                      </div>
                      <p>{a.description}</p>
                      <Linked action={a} />
                      {!s.locked && p.play(s, a)}
                    </section>
                  ))}
                  {!s.locked && p.tools(s, 'Roll')}
                </div>
              )}
            </article>
          );
        })}
      </div>
      {modal && edit && (
        <Modal name={modal} close={reset}>
          <div className="iv-stack">
            {modal === 'Categories' && (
              <>
                <small>Passive and Special are permanent. Manage your folders below.</small>
                {p.categories()}
              </>
            )}
            {modal === 'Bulk Edit' && (
              <>
                <div className="iv-row">
                  <button onClick={() => bulk({ locked: true })}>Lock</button>
                  <button onClick={() => bulk({ locked: false })}>Unlock</button>
                  <button onClick={() => bulk({ special: true })}>Mark Special</button>
                  <button onClick={() => bulk({ spellType: 'Passive' })}>Mark Passive</button>
                </div>
                <div className="iv-row">
                  <select aria-label="Destination" value={dest} onChange={(e) => target(e.target.value)}>
                    <option value="">No folder</option>
                    {folderOptions}
                  </select>
                  <button onClick={() => bulk({ folderId: dest || null })}>Move</button>
                </div>
                <div className="iv-row">
                  <input aria-label="Color" type="color" value={color} onChange={(e) => paint(e.target.value)} />
                  <button onClick={() => bulk({ color, customColor: true })}>Apply color</button>
                  <button onClick={() => bulk({ color: '', customColor: false })}>Reset to default</button>
                </div>
              </>
            )}
            {modal === 'Add Spell' && (
              <>
                <button className="iv-main" onClick={() => add()}>
                  <Plus size={16} />
                  Blank Spell
                </button>
                <button onClick={() => show('Import Spell')}>
                  <Upload size={16} />
                  Import · Clipboard / JSON
                </button>
                <button disabled={!all.length} onClick={() => show('Copy Existing')}>
                  <Copy size={16} />
                  Copy Existing
                </button>
              </>
            )}
            {modal === 'Copy Existing' && (
              <>
                <input
                  type="search"
                  placeholder="Find spell"
                  value={copyQuery}
                  onChange={(e) => find(e.target.value)}
                />
                {all
                  .filter((x) => fold(x.name).includes(fold(copyQuery)))
                  .map((x) => (
                    <button key={x.id} onClick={() => add(x)}>
                      {x.name} · {path(x)}
                    </button>
                  ))}
              </>
            )}
            {modal === 'Import Spell' && (
              <>
                <button
                  onClick={() =>
                    navigator.clipboard
                      .readText()
                      .then(inspect)
                      .catch(() => fail('Paste JSON below.'))
                  }
                >
                  Paste from clipboard
                </button>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) =>
                    void e.target.files?.[0]
                      ?.text()
                      .then(inspect)
                      .catch(() => fail('Cannot read file'))
                  }
                />
                <textarea
                  placeholder="Paste spell JSON"
                  rows={5}
                  value={raw}
                  onChange={(e) => inspect(e.target.value)}
                />
                {review && (
                  <>
                    <b>
                      {review.title} · {review.details.length} actions
                    </b>
                    {review.details.map((x, i) => (
                      <small key={i}>{x}</small>
                    ))}
                    <button
                      className="iv-main"
                      disabled={busy}
                      onClick={async () => {
                        try {
                          wait(true);
                          await p.load(raw, review.blueprint);
                          move(group);
                        } catch (e) {
                          fail(String(e));
                        } finally {
                          wait(false);
                        }
                      }}
                    >
                      {review.blueprint ? 'Check bindings' : 'Import'}
                    </button>
                  </>
                )}
                {error && <p role="alert">{error}</p>}
              </>
            )}
            {modal === 'Edit Spell' && s && (
              <>
                <nav className="iv-tabs">
                  {tabs.map((t) => (
                    <button key={t} aria-pressed={tab === t} onClick={() => page(t)}>
                      {t}
                    </button>
                  ))}
                </nav>
                <small>{s.name} · Changes save automatically</small>
                <SpellForm damage={{...damageContext(p.choices,s),values:p.values}}
                  s={s}
                  patch={(x) => change(s, x)}
                  tab={tab}
                  schools={schools}
                  folders={folders}
                  bars={p.bars}
                  options={folderOptions}
                />
                {['Automation', 'Actions', 'Effects'].includes(tab) &&
                  s.actions?.map((a) => (
                    <div className="iv-box" key={a.id}>
                      <div className="iv-head">
                        <b>{a.name}</b>
                        <button
                          onClick={() => {
                            reset();
                            p.open(s, a);
                          }}
                        >
                          <Pencil size={14} />
                          Edit action
                        </button>
                      </div>
                      <Linked action={a} />
                      {tab === 'Automation' && (
                        <>
                          <label>
                            <input
                              type="checkbox"
                              checked={a.isSpellCast !== false}
                              onChange={(e) =>
                                change(s, {
                                  actions: s.actions?.map((x) =>
                                    x === a ? { ...x, isSpellCast: e.target.checked } : x,
                                  ),
                                })
                              }
                            />{' '}
                            Counts as spell cast
                          </label>
                          <small>{actionHealth(s, a, p.choices, p.values).note}</small>
                        </>
                      )}
                    </div>
                  ))}
                {p.tools(s, tab)}
              </>
            )}
          </div>
        </Modal>
      )}
    </section>
  );
}
function Linked({ action: a }: { action: Action }) {
  const rows = [
    ...(a.automation?.statuses || []),
    ...(a.effects?.flatMap((e) => (e.statusEntry ? [e.statusEntry] : [])) || []),
    ...[...(a.battleEvent || []), ...(a.options?.flatMap((o) => o.battleEvent || []) || [])].flatMap((g) =>
      g.effects.flatMap((e) => (e.status ? [e.status] : [])),
    ),
  ];
  return rows.length ? (
    <details>
      <summary>Linked statuses · {rows.length}</summary>
      {rows.map((r, i) => (
        <p key={i}>
          <b>{r.name}</b> · {r.description} {'duration' in r ? r.duration : 'rounds' in r ? r.rounds : ''}{' '}
          {'unit' in r ? r.unit : ''}
        </p>
      ))}
    </details>
  ) : null;
}
function SpellForm({damage,
  s,
  tab,
  patch,
  schools,
  folders,
  bars,
  options,
}: {
  s: Spell;
  damage:DamageContext;
  tab: string;
  patch: (value: Partial<Spell>) => void;
  schools: string[];
  folders: Folder[];
  bars: CharacterBar[];
  options: ReactNode;
}) {
  const t = s.trigger;
  const update = (v: Partial<NonNullable<Spell['trigger']>>) => t && patch({ trigger: { ...t, ...v } });
  const fields = (label: string, k: keyof Spell, type = 'text') => (
    <label>
      {label}
      <input type={type} min={0} value={String(s[k] ?? '')} onChange={(e) => patch({ [k]: e.target.value })} />
    </label>
  );
  const resources = bars.map((b) => (
    <option key={b.id} value={b.id}>
      {b.name}
    </option>
  ));
  if (tab === 'General')
    return (
      <>
        <label>
          Spell name
          <input value={s.name} onChange={(e) => patch({ name: e.target.value, mechanicId: mechanic(s) })} />
        </label>
        <label>
          Description
          <textarea value={s.description} rows={5} onChange={(e) => patch({ description: e.target.value })} />
        </label>
        <div className="sp-form">
          <label>
            Category
            <select value={s.folderId || ''} onChange={(e) => patch({ folderId: e.target.value || null })}>
              <option value="">No folder</option>
              {options}
            </select>
          </label>
          <label>
            Spell type
            <select
              disabled={!!s.passive}
              value={spellKind(s)}
              onChange={(e) => patch({ spellType: e.target.value as Spell['spellType'] })}
            >
              {opts(['Active', 'Passive', 'Reaction', 'Conditional'])}
            </select>
          </label>
          <label>
            <input type="checkbox" checked={!!s.special} onChange={(e) => patch({ special: e.target.checked })} />{' '}
            Special
          </label>
          <div className="iv-row">
            <input
              type="color"
              aria-label="Spell color"
              value={spellColor(s, folders)}
              onChange={(e) => patch({ color: e.target.value, customColor: true })}
            />
            <button onClick={() => patch({ customColor: false, color: '' })}>Reset to default</button>
          </div>
        </div>
      </>
    );
  if (tab === 'Properties')
    return (
      <div className="sp-form">
        <label>
          Level
          <select
            value={levels.includes(valueLevel(s)) ? valueLevel(s) : 'Custom'}
            onChange={(e) => patch({ level: e.target.value })}
          >
            {opts([...levels, 'Custom'])}
          </select>
        </label>
        <SpellRarity spell={s} change={(rarity) => patch({ rarity })} />
        {!levels.includes(valueLevel(s)) && fields('Custom level', 'level')}
        <label>
          Magic school
          <input
            list="spell-schools"
            value={s.magicSchool}
            onChange={(e) => patch({ magicSchool: e.target.value })}
          />
          <datalist id="spell-schools">{opts(schools)}</datalist>
        </label>
        {fields('Damage type', 'damageType')}
        {fields('Range', 'range')}
        {fields('Duration', 'durationLabel')}
        <label>
          Target
          <select value={s.targetType || ''} onChange={(e) => patch({ targetType: e.target.value })}>
            <option value="">Per action</option>
            {opts(['Self', 'Single', 'Multiple', 'Area'])}
          </select>
        </label>
        <label>
          Tags
          <input
            defaultValue={s.spellTags?.join(', ')}
            onChange={(e) =>
              patch({
                spellTags: e.target.value
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean),
              })
            }
          />
        </label>
        <label>
          <input type="checkbox" checked={!!s.locked} onChange={(e) => patch({ locked: e.target.checked })} />{' '}
          Locked
        </label>
        {s.locked && fields('Lock reason', 'lockReason')}
        <small>
          Target, range and damage here describe the card. Edit each action to change its rolls and target rules.
        </small>
      </div>
    );
  if (tab === 'Resources')
    return (
      <>
        <b>Shared uses</b>
        <div className="sp-form">
          {fields('Cost label', 'resourceCost')}
          {fields('Remaining', 'usageRemaining', 'number')}
          {fields('Maximum', 'totalUsage', 'number')}
          <label>
            Replenish on
            <select
              value={s.replenishTrigger || 'custom'}
              onChange={(e) => patch({ replenishTrigger: e.target.value as Spell['replenishTrigger'] })}
            >
              {opts(['custom', 'round', 'battle', 'short-rest', 'long-rest'])}
            </select>
          </label>
          {fields('Gain', 'replenishAmount', 'number')}
        </div>
        <small>Set actual resource costs in Edit action → Automation.</small>
        <b>Action uses</b>
      </>
    );
  if (tab === 'Automation')
    return (
      <>
        {fields('Battle chat · DM prompt', 'dmPrompt')}
        <label>
          <input
            type="checkbox"
            checked={!!t}
            onChange={(e) =>
              patch({
                trigger: e.target.checked ? { event: 'turn-start', bar: bars[0]?.id || '', amount: 1 } : undefined,
              })
            }
          />{' '}
          Passive resource effect
        </label>
        {t && (
          <div className="sp-form">
            <label>
              Trigger
              <select value={t.event} onChange={(e) => update({ event: e.target.value as typeof t.event })}>
                {Object.entries(triggerNames).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Resource
              <select value={t.bar} onChange={(e) => update({ bar: e.target.value })}>
                {resources}
              </select>
            </label>
            <label>
              Change
              <input type="number" value={t.amount} onChange={(e) => update({ amount: Number(e.target.value) })} />
            </label>
            <label>
              Required status or tag
              <input value={t.requireStatus || ''} onChange={(e) => update({ requireStatus: e.target.value })} />
            </label>
            <label>
              Condition resource
              <select value={t.conditionBar || ''} onChange={(e) => update({ conditionBar: e.target.value })}>
                <option value="">None</option>
                {resources}
              </select>
            </label>
            <label>
              At or below
              <input
                type="number"
                value={t.threshold ?? 0}
                onChange={(e) => update({ threshold: Number(e.target.value) })}
              />
            </label>
            <label>
              <input
                type="checkbox"
                checked={!!t.confirm}
                onChange={(e) => update({ confirm: e.target.checked })}
              />{' '}
              Ask before applying
            </label>
            <small>
              Uses the shared counter if limited. Threshold watches the selected resource during actions and battle
              resolution.
            </small>
          </div>
        )}
      </>
    );
  if (tab === 'Advanced') return <><small>Mechanic ID · {s.passive || mechanic(s) || '—'}</small>
    {s.passive==='schizophrenicPlague'&&<AutoDamageFields title="Psychic" spec={s.passiveDamage??{stat:'wis'}} ap={1} ctx={damage} change={passiveDamage=>patch({passiveDamage})}/>}</>;
  return null;
}
