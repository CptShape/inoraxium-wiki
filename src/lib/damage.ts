import { rarityMultiplier, sourceRarity, type Rarity } from './rarity';
import type { CharacterAction, CharacterData, CharacterDiceMacro, ActionOption } from '../types/character';
import { damageDefaults, parseRule, systemFor, type DamageRules } from './characterSystems';
import type { Target } from './actionBlueprint';
import type { TemplateOp } from './battleEventSchema';

export const damageStats = ['str', 'dex', 'con', 'int', 'wis', 'cha', 'movement_ap'] as const;
export type DamageSpec = {
  stat: (typeof damageStats)[number];
  base?: string; // Omitted means follow the system recommendation.
  ap?: number; // Budget equivalent only. Never changes resource consumption.
  effect?: number;
  field?: boolean;
  adjust?: 'local' | 'distance';
};
export type DamageEffects = Partial<
  Record<
    'infection' | 'poison' | 'flight' | 'syringe' | 'attraction' | 'pull' | 'extract' | 'flash' | 'plague',
    DamageSpec
  >
>;
export type DamageContext = {
  rarity?: Rarity;
  rules?: Partial<DamageRules>;
  values?: Record<string, number>;
  units?: number;
  movementAP?: number;
  localMultiplier?: number;
};
export const damageContext = (choices: Target[], entry?: object) => {
  const hp = choices.find((t) => t.damageValues || t.systemId);
  const prepared = entry && 'tags' in entry && Array.isArray(entry.tags) && entry.tags.includes('Infection Preparation');
  return { rarity: sourceRarity(prepared ? hp?.infectionSpell : entry), rules: systemFor({ systemId: hp?.systemId })?.rules, values: hp?.damageValues };
};
// Use the selected mode only. A pressure/distance input must never count as movement.
export function usesMovementDamage(a: CharacterAction, option?: ActionOption) {
  const movement = (d?: DamageSpec) => d?.stat === 'movement_ap';
  const triggers = option?.damageEffects ?? a.damageEffects;
  return !!(
    (option?.macros ?? a.macros)?.some((m) => movement(m.damage)) ||
    (option?.battleEvent ?? a.battleEvent)?.some((g) =>
      [...g.effects, ...(g.combo ?? [])].some((o) => movement(o.damage)),
    ) ||
    movement(triggers?.flight) ||
    movement(triggers?.syringe) ||
    movement(triggers?.infection) ||
    movement(triggers?.poison)
  );
}

export function movementBudget(a: CharacterAction, choices: Target[], index = 0) {
  const option = a.options?.[index];
  if (!usesMovementDamage(a, option)) return;
  const bar = choices.find((t) => t.kind === 'bar' && t.id === 'bar_map');
  const reserved = [...(a.automation?.costs ?? []), ...(option?.costs ?? [])]
    .filter(
      (r) => r.kind === 'bar' && (r.targetId === 'bar_map' || (!r.targetId && /^movement ap$/i.test(r.name))),
    )
    .reduce((n, r) => n + r.amount, 0);
  const reuse = a.spend?.bar === 'bar_map' && !a.spend.gain;
  const separate = !reuse && (!!a.spend || ['loveAttack', 'temptingRay'].includes(a.mechanic || ''));
  const available =
    bar && Number.isFinite(bar.base) && Number.isFinite(bar.value) ? Math.min(bar.base, bar.value) : 0;
  return { min: reuse ? a.spend!.min : 0, max: Math.max(0, Math.floor(available - reserved)), separate, reuse };
}
export function damageAP(a: CharacterAction, option?: ActionOption) {
  const costs = [...(a.automation?.costs || []), ...(option?.costs || [])];
  const points = costs
    .filter(
      (c) =>
        c.kind === 'bar' &&
        (/^(bar_cap|bar_rap)$/.test(c.targetId || '') ||
          /^(combat ap|reaction ap|c\.?ap|r\.?ap|bar_cap|bar_rap|ap)$/i.test(String(c.name ?? '').trim())),
    )
    .reduce((n, c) => n + c.amount, 0);
  if (points > 0) return points;
  return Number(a.cost?.match(/(\d+)\s*(?:combat |reaction |[cr]\.?)?ap\b/i)?.[1]) || 1;
}
export function damagePlan(spec: DamageSpec, points: number, ctx: DamageContext = {}) {
  const rules = { ...damageDefaults, ...ctx.rules };
  const stat = spec.stat;
  const ap = spec.ap ?? points,
    effect = spec.effect ?? 0;
  if (!damageStats.includes(stat) || ![ap, effect].every((x) => Number.isFinite(x) && x >= 0))
    throw Error('Hasar statı, AP ve efekt bütçesini kontrol et.');
  const multiplier = rarityMultiplier(ctx.rarity, rules.rarityMultipliers);
  const per_ap = parseRule('damage_per_ap', rules.damage_per_ap).value * multiplier;
  if (per_ap <= 0) throw Error('DMG / AP pozitif olmalı.');
  const recommended = parseRule('base_damage', rules.base_damage, { per_ap, ap, effect }).value;
  const v = ctx.values || {},
    units = Number.isFinite(ctx.units) ? ctx.units! : 0;
  const base =
    spec.base === undefined
      ? recommended
      : parseRule('damage_override', spec.base, {
          recommended,
          per_ap,
          ap,
          effect,
          units,
          pressure: v.bar_pressure_current ?? 0,
        }).value;
  if (!Number.isFinite(base) || base < 0 || base > 1000000)
    throw Error('Base DMG 0 ile 1.000.000 arasında olmalı.');
  const movement = stat === 'movement_ap';
  const key = movement ? 'harcanan_movement_ap' : stat + '_mod',
    level = v.level ?? 1,
    level_mod = v.level_mod ?? Math.floor(level / 5),
    stat_mod = movement ? (ctx.movementAP ?? 0) : (v[key] ?? 0);
  if (movement && (!Number.isSafeInteger(stat_mod) || stat_mod < 0))
    throw Error('Movement AP için negatif olmayan bir tam sayı gir.');
  const result = parseRule('final_damage', rules.final_damage, { base, level, level_mod, stat_mod });
  const raw = result.text
    .replace(/@base\b/g, '(' + String(base) + ')')
    .replace(/@stat_mod\b/g, movement && ctx.movementAP !== undefined ? String(stat_mod) : '@' + key);
  const suffix =
    spec.adjust === 'local'
      ? ' * @@local_damage_mult'
      : spec.adjust === 'distance'
        ? ' - ' + Math.max(0, units)
        : '';
  const formula = 'rounddown(max(0, (' + raw + ')' + suffix + '))';
  // Formulas keep the live local reference. The editor also needs the adjusted numeric preview.
  const adjusted = spec.adjust === 'local' ? result.value * (ctx.localMultiplier ?? 1)
    : spec.adjust === 'distance' ? result.value - units : result.value;
  const value = Math.max(0, Math.floor(adjusted));
  if (!Number.isSafeInteger(value)) throw Error('Final DMG geçersiz.');
  return { multiplier, per_ap, ap, effect, recommended, base, formula, value };
}

export function inferStat(macros: CharacterDiceMacro[] = [], fallback: DamageSpec['stat'] = 'str') {
  const key = macros
    .map((m) => m.formula)
    .join(' ')
    .match(/@(str|dex|con|int|wis|cha)_mod\b/i)?.[1];
  return (key?.toLowerCase() as DamageSpec['stat']) || fallback;
}
export function isDamageRoll(m: CharacterDiceMacro, a: CharacterAction, index: number, mode?: ActionOption) {
  if (a.instrumentAction === 'bonus-damage' || m.resultFormat === 'percent') return false;
  return !!(
    m.damage ||
    m.bardDamage ||
    (a.mechanic === 'scorch' && m.name === 'Holy ×3') ||
    /\b(damage|dmg|hasar|kanama|yanma)\b|hasarı/i.test(m.name) ||
    (mode?.battleEvent ?? a.battleEvent)?.some((g) =>
      [...g.effects, ...(g.combo || [])].some(
        (op) => ['damage', 'bleed'].includes(op.kind) && op.amountRoll === index,
      ),
    )
  );
}
// The compact item/spell editors save each keystroke; initialize a newly named damage roll there, too.
export function renameRoll(m: CharacterDiceMacro, name: string, fallback: DamageSpec['stat']) {
  const roll = { ...m, name };
  if (!m.damage && !m.resultFormat && /^(damage|hasar|dmg)\b/i.test(name.trim()))
    roll.damage = { stat: inferStat([m], fallback) };
  return roll;
}
export function damageMacro(m: CharacterDiceMacro, ap: number, ctx: DamageContext) {
  return m.damage ? { ...m, formula: damagePlan(m.damage, ap, ctx).formula } : m;
}
export function resolveDamage(action: CharacterAction, ap: number, ctx: DamageContext) {
  const macros = action.macros?.map((m) => damageMacro(m, ap, ctx));
  const op = (input: TemplateOp): TemplateOp => {
    if (!input.damage) return input;
    const { damage, ...rest } = input;
    const n = damagePlan(damage, ap, ctx).value;
    if (rest.kind === 'status' && rest.status) return { ...rest, status: { ...rest.status, turnDamage: n } };
    if ((rest.kind === 'damage' || rest.kind === 'bleed') && rest.amountRoll === undefined)
      return { ...rest, amount: n };
    return rest;
  };
  return {
    ...action,
    ...(macros ? { macros } : {}),
    ...(action.battleEvent
      ? {
          battleEvent: action.battleEvent.map((g) => ({
            ...g,
            effects: g.effects.map(op),
            ...(g.combo ? { combo: g.combo.map(op) } : {}),
          })),
        }
      : {}),
  };
}
export function damageIssue(a: CharacterAction, choices: Target[], entry?: object) {
  try {
    const bs = a.battleSettings;
    if (bs)
      for (const op of [...bs.landed, ...bs.resisted, ...(bs.afterChecks || [])])
        if (op.damage) damagePlan(op.damage, bs.cost || 1, damageContext(choices, entry));
    for (const mode of [undefined, ...(a.options || [])]) {
      const ap = damageAP(a, mode),
        ctx = damageContext(choices, entry);
      const item = mode || a;
      for (const m of item.macros || []) if (m.damage) damagePlan(m.damage, ap, ctx);
      for (const g of item.battleEvent || [])
        for (const o of [...g.effects, ...(g.combo || [])]) if (o.damage) damagePlan(o.damage, ap, ctx);
      for (const spec of Object.values(item.damageEffects || {})) if (spec) damagePlan(spec, ap, ctx);
    }
  } catch (e) {
    return 'Base DMG · ' + (e as Error).message;
  }
  return '';
}
export function sourceDamage(
  c: Partial<CharacterData>,
  values: Record<string, number>,
  spec: DamageSpec,
  ap: number,
  source?: object,
) {
  return damagePlan(spec, ap, { rarity: sourceRarity(source), rules: systemFor(c)?.rules, values }).value;
}
export function linkedDamage(
  c: Partial<CharacterData>,
  values: Record<string, number>,
  key: keyof DamageEffects,
  stat: DamageSpec['stat'],
  points: number,
  title?: string,
) {
  const sources = [
    ...(c.inventory || []),
    ...(c.generalItems || []),
    ...(c.spells || []),
    ...(c.statuses || []),
    ...(c.features || []),
  ].filter((e) => e.actions?.some((a) => a.damageEffects?.[key]));
  const source = sources.find((e) => title?.includes(e.name)) ?? sources[0];
  const action = source?.actions?.find((a) => a.damageEffects?.[key]);
  return sourceDamage(c, values, action?.damageEffects?.[key] ?? { stat }, action ? damageAP(action) : points, source);
}
