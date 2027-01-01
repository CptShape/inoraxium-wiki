import {sourceDamage,type DamageSpec} from './damage';
import {buildCharacterFormulaContext} from './characterContext';
import { classifyStatus, withStatus, policyFor } from './statusCatalog';
import { systemFor } from './characterSystems';
export function copyTalent(t: Talent): Talent {
  const { templateBase, templateId, unavailable, progress, enabled, favorite, ...rest } = structuredClone(t);
  return { ...rest, active: enabled ?? t.active !== false, id: crypto.randomUUID() };
}
export function importTalent(raw: string) {
  const x = JSON.parse(raw),
    t = x?.entry;
  if (
    x?.schema !== 'inoraxium-character-entry' ||
    x.version !== 1 ||
    x.kind !== 'talent' ||
    !t?.name?.trim() ||
    typeof t.group !== 'string' ||
    !Array.isArray(t.effects) ||
    t.effects.some((e: StatusEffect) => !e?.targetId || typeof e.value !== 'string') ||
    !Array.isArray(t.actions || []) ||
    t.actions?.some((a: CharacterAction) => !a.id || !a.name || (a.macros && !Array.isArray(a.macros))) ||
    !Array.isArray(t.triggers || []) ||
    t.triggers?.some(
      (r: TalentTrigger) =>
        !r?.id ||
        !Object.prototype.hasOwnProperty.call(events, r.event) ||
        typeof r.target !== 'string' ||
        !Number.isInteger(r.amount),
    )
  )
    throw Error('Geçerli bir Talent JSON kaydı seç.');
  return copyTalent(t);
}
import type {
  CharacterData,
  CharacterFeature as Talent,
  CharacterInventoryItem as Item,
  CharacterAction,
  StatusEffect,
} from '../types/character';
import type { CharacterSystem } from './characterSystems';
import { mergeEdit, sameField } from './sheetEdit';

export const categories = {
  Racial: '#22c55e',
  Class: '#3b82f6',
  Profession: '#f59e0b',
  Special: '#a855f7',
  Uncategorised: '#00ffff',
};
export const events = {
  'battle-start': 'Battle Start',
  'battle-end': 'Battle End',
  'turn-start': 'Turn Start',
  'turn-end': 'Turn End',
  attack: 'On Attack',
  hit: 'On Hit',
  critical: 'On Critical',
  kill: 'On Kill',
  damage: 'On Damage Taken',
  cast: 'On Spell Cast',
  'failed-save': 'On Failed Save',
  craft: 'On Craft',
  equip: 'On Equip',
  level: 'On Level Up',
  threshold: 'Resource Threshold',
};
export type TalentEvent = keyof typeof events;
export type TalentTrigger = {
  damage?:DamageSpec;
  id: string;
  event: TalentEvent;
  kind: 'item' | 'bar' | 'gold' | 'status' | 'damage' | 'reroll';
  target: string;
  amount: number;
  threshold?: number;
  watch?: string;
  limit?: number;
  reset?: 'battle-start' | 'long-rest' | 'turn-start';
  cooldown?: number;
  confirm?: boolean;
  silent?: boolean;
  tag?: string;
};
export type TalentTemplate = {
  id: string;
  talent: Talent;
  raceId?: string;
  classId?: string;
  level: number;
  archived?: boolean;
};
export type TalentState = {
  credit?: Record<string, number>;
  level?: number;
};
export const parts = (s: string) =>
  (s || '')
    .split('/')
    .map((x) => x.trim())
    .filter(Boolean);
export const category = (f: Talent) => parts(f.group)[0] || 'Uncategorised';
export const talentKind = (f: Talent) =>
  f.kind ||
  (f.actions?.length
    ? f.effects.length || f.triggers?.length || f.grantedTraits?.length
      ? 'Hybrid'
      : 'Active'
    : f.triggers?.length || f.rewards?.start || f.rewards?.end || f.experimentRetry
      ? 'Triggered'
      : 'Passive');
export const blankTalent = (group = 'Uncategorised'): Talent => ({
  id: crypto.randomUUID(),
  name: 'New Talent',
  group,
  description: '',
  active: true,
  effects: [],
  actions: [],
});
export function validateTalents(s: CharacterSystem) {
  const library = s.talentLibrary || [];
  if (
    !Array.isArray(library) ||
    new Set(library.map((t) => t.id)).size !== library.length ||
    library.some(
      (t) =>
        !t?.id ||
        !t.talent?.name?.trim() ||
        !Number.isSafeInteger(t.level) ||
        t.level < 1 ||
        !Array.isArray(t.talent.effects),
    )
  )
    throw Error('Talent adı ve minimum seviyesi gerekli.');
}
export const talentStats = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
export function lowestStats(c: Partial<CharacterData>, tie: string[] = []) {
  const value = (k: string) => Number(c.mainAttributes?.find((a) => a.id === k)?.value) || 0;
  const priority = (k: string) => (tie.includes(k) ? tie.indexOf(k) : 100);
  const list = [...talentStats].sort((a, b) => value(a) - value(b) || priority(a) - priority(b));
  const tied = list.filter((k) => value(k) === value(list[2]));
  return {
    chosen: list.slice(0, 3),
    tied: value(list[2]) === value(list[3]) ? tied : [],
    slots: 3 - list.filter((k) => value(k) < value(list[2])).length,
  };
}
export function talentCondition(f: Talent, c: Partial<CharacterData>) {
  const r = f.condition;
  if (!r) return '';
  if (r.level && Number(c.level || 1) < r.level) return 'Level ' + r.level;
  if (
    r.tag &&
    !c.tags?.includes(r.tag) &&
    !c.statuses?.some((s) => s.active !== false && (s.name === r.tag || s.tags?.includes(r.tag!)))
  )
    return r.tag;
  if (r.item && !c.inventory?.some((i) => i.id === r.item && i.equipped && i.quantity > 0))
    return 'Ekipman gerekli';
  if (r.bar && !(Number(c.bars?.find((b) => b.id === r.bar)?.currentValue) <= (r.atMost ?? 0)))
    return 'Kaynak eşiği';
  return '';
}
export function eligible(t: TalentTemplate, c: Partial<CharacterData>) {
  return (
    !t.archived &&
    (!t.raceId || t.raceId === c.core?.raceId) &&
    (!t.classId || c.core?.classes.some((k) => k.id === t.classId && k.level >= t.level)) &&
    !!(t.raceId || t.classId)
  );
}
export function libraryCopy(t: TalentTemplate, id: string): Talent {
  const base = structuredClone(t.talent);
  return { ...base, id, templateId: t.id, templateBase: base, enabled: base.active !== false };
}
// Central changes merge at leaf level. Local counters and user overrides remain local.
export function syncTalents(c: Partial<CharacterData>, system?: CharacterSystem) {
  const items = [...(c.features || [])],
    templates = system?.talentLibrary || [];
  for (const t of templates)
    if (eligible(t, c) && !items.some((f) => f.templateId === t.id)) {
      items.push(libraryCopy(t, 'talent_' + t.id));
    }
  return items.map((original) => {
    let f = original;
    const t = templates.find((x) => x.id === f.templateId);
    if (t && f.templateBase && !sameField(t.talent, f.templateBase)) {
      const merged = mergeEdit(f.templateBase, { ...f, active: f.enabled ?? f.active }, t.talent) as Talent;
      f = { ...merged, id: f.id, enabled: f.enabled, templateId: t.id, templateBase: t.talent };
    }
    const missing = f.templateId && system && (!t || t.archived || ((t.raceId || t.classId) && !eligible(t, c)));
    const reason = missing ? 'Irk veya sınıf şartı sağlanmıyor' : talentCondition(f, c);
    if (reason || f.unavailable || f.enabled !== undefined) {
      const enabled = f.enabled ?? f.active !== false;
      f = { ...f, enabled, active: enabled && !reason, unavailable: reason };
    }
    if (f.rule === 'lowestThree') {
      const { chosen } = lowestStats(c, f.lowest);
      f = {
        ...f,
        effects: [
          ...f.effects.filter((x) => !x.id?.startsWith('lowest:')),
          ...chosen.map((k) => ({
            id: 'lowest:' + k,
            effectType: 'attribute' as const,
            targetId: k + '_mod',
            value: '1',
            active: true,
          })),
        ],
      };
    }
    return f;
  });
}
export function operate(base: number, n: number, op?: StatusEffect['operation']) {
  switch (op) {
    case 'subtract':
      return base - n;
    case 'multiply':
      return base * n;
    case 'set':
      return n;
    case 'minimum':
      return Math.max(base, n);
    case 'maximum':
      return Math.min(base, n);
    default:
      return base + n;
  }
}
export const compatible = (i: Item, kind: 'scope' | 'prosthetic') => {
  const tags = i.itemTags || [];
  return kind === 'scope'
    ? tags.includes('Ranged Weapon') && tags.includes('Scope Compatible')
    : tags.includes('Prosthetic');
};
export function retryEligible(f: Talent, experiment?: CharacterAction['experiment'], passed?: boolean) {
  return (
    !!f.experimentRetry &&
    f.active !== false &&
    passed !== true &&
    (!f.retryType ||
      (f.retryType === 'magic' ? experiment === 'magic' : experiment === 'powder' || experiment === 'flammable'))
  );
}
type Options = {
  before?: Partial<CharacterData>;
  ask?: (message: string) => boolean;
  announce?: (note: { title: string; text: string }) => void;
  damage?: (amount: number) => void;
  target?: CharacterData;
  reroll?: () => void;
};
export function runTalents(c: CharacterData, event: TalentEvent | 'long-rest', opts: Options = {}): CharacterData {
  if (!c.features?.some((f) => f.triggers?.length)) return c;
  let changed = false;
  const features = c.features.map((f) => {
    if (!f.triggers?.length) return f;
    const progress = { ...f.progress };
    for (const r of f.triggers) {
      const prev = progress[r.id] || { count: 0, cooldown: 0 };
      const count = r.reset === event ? 0 : prev.count;
      const cooldown = event === 'turn-start' ? Math.max(0, prev.cooldown - 1) : prev.cooldown;
      if (prev.count !== count || cooldown !== prev.cooldown) {
        progress[r.id] = { count, cooldown };
        changed = true;
      }
      if (
        f.active === false ||
        talentCondition(f, c) ||
        event !== r.event ||
        cooldown ||
        (r.limit && count >= r.limit) ||
        !Number.isSafeInteger(r.amount) ||
        !r.amount
      )
        continue;
      if (
        r.tag &&
        !c.tags?.includes(r.tag) &&
        !c.statuses?.some((s) => s.active !== false && (s.tags?.includes(r.tag!) || s.name === r.tag))
      )
        continue;
      if (event === 'threshold') {
        const watched = (v?: Partial<CharacterData>) =>
          Number(v?.bars?.find((b) => b.id === r.watch)?.currentValue);
        if (!(watched(opts.before) > (r.threshold ?? 0) && watched(c) <= (r.threshold ?? 0))) continue;
      }
      const actor = r.kind === 'status' && r.target.startsWith('>') ? opts.target : c;
      if (!actor) continue;
      const item = c.inventory?.find((i) => i.id === r.target),
        bar = c.bars?.find((b) => b.id === r.target);
      if (
        (r.kind === 'item' && !item) ||
        (r.kind === 'bar' && !bar) ||
        (r.kind === 'damage' && !opts.damage) ||
        (r.kind === 'reroll' && !opts.reroll) ||
        (r.kind === 'status' && !r.target.trim())
      )
        continue;
      const damage=r.kind==='damage'&&r.damage?sourceDamage(c,buildCharacterFormulaContext(c),r.damage,1):r.amount;
      const label = (item?.name || bar?.name || r.target || r.kind) + ' ' + (damage > 0 ? '+' : '') + damage;
      if (r.confirm && !opts.ask?.(f.name + ' · ' + label)) continue;
      switch (r.kind) {
        case 'item':
          c = {
            ...c,
            inventory: c.inventory!.map((i) =>
              i === item ? { ...i, quantity: Math.max(0, i.quantity + r.amount) } : i,
            ),
          };
          break;
        case 'gold':
          c = { ...c, economy: { ...c.economy, gold: Math.max(0, (c.economy?.gold || 0) + r.amount) } };
          break;
        case 'bar':
          c = {
            ...c,
            bars: c.bars!.map((b) =>
              b === bar ? { ...b, currentValue: String(Math.max(0, Number(b.currentValue || 0) + r.amount)) } : b,
            ),
          };
          break;
        case 'status': {
          const status = {
            id: crypto.randomUUID(),
            name: r.target.replace(/^>/, ''),
            description: f.name,
            durationType: 'round' as const,
            duration: String(Math.max(1, r.amount)),
            effects: [],
            active: true,
          };
          const rules = systemFor(actor)?.statusRules;
          const next = withStatus(actor.statuses || [], classifyStatus(status, rules), policyFor(status, rules).p);
          if (actor === c) c = { ...c, statuses: next };
          else actor.statuses = next;
          break;
        }
        case 'reroll':
          opts.reroll!();
          break;
        case 'damage':
          opts.damage!(damage);
          break;
        default:
          continue;
      }
      progress[r.id] = { count: count + 1, cooldown: r.cooldown || 0 };
      changed = true;
      if (!r.silent) opts.announce?.({ title: f.name, text: label });
    }
    return Object.keys(progress).length ? { ...f, progress } : f;
  });
  return changed ? { ...c, features } : c;
}

export function syncTalentLevel(c: CharacterData, opts: Options = {}) {
  const level = Number(c.level || 1);
  if (c.talentState?.level === level || !c.features?.some(f => f.triggers?.some(t => t.event === 'level'))) return c;
  const result = level > (c.talentState?.level ?? level) ? runTalents(c, 'level', opts) : c;
  return { ...result, talentState: { ...result.talentState, level } };
}
export function discountCost(cost: number, percent: number, carry = 0) {
  const saving = cost * percent + carry;
  return { amount: cost - Math.floor(saving / 100), credit: saving % 100 };
}
export function experimentResult(a: CharacterAction | undefined, value?: number) {
  return a?.experimentDC != null && value != null ? value >= a.experimentDC : undefined;
}
export function talentIssues(f: Talent, items: Item[], targets: string[], bars: string[]) {
  const issues: string[] = [];
  for (const a of f.actions || [])
    for (const rule of [
      ...(a.automation?.costs || []),
      ...(a.automation?.gains || []),
      ...(a.automation?.conditions || []),
    ]) {
      if (
        rule.targetId &&
        ((rule.kind === 'item' && !items.some((i) => i.id === rule.targetId)) ||
          (rule.kind === 'bar' && !bars.includes(rule.targetId)))
      )
        issues.push('Eksik aksiyon kaynağı · ' + rule.name);
    }
  if (
    !f.effects?.length &&
    !f.actions?.length &&
    !f.triggers?.length &&
    !f.rule &&
    !f.experimentRetry &&
    !f.grantedTraits?.length &&
    !f.rewards?.start &&
    !f.rewards?.end
  )
    issues.push('Henüz mekanik tanımlanmamış');
  for (const id of [f.rewards?.start, f.rewards?.end, f.condition?.item])
    if (id && !items.some((i) => i.id === id)) issues.push('Eksik eşya · ' + id);
  for (const e of f.effects || [])
    if (!targets.includes(e.targetId)) issues.push('Eksik bonus hedefi · ' + e.targetId);
  for (const t of f.triggers || []) {
    if (
      (t.kind === 'item' && !items.some((i) => i.id === t.target)) ||
      (t.kind === 'bar' && !bars.includes(t.target)) ||
      (t.event === 'threshold' && !bars.includes(t.watch || ''))
    )
      issues.push('Tetikleyici kaynağı eksik');
  }
  return [...new Set(issues)];
}
